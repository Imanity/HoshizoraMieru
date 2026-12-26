import { withAncestors } from 'keshiki-engine/core/terrain/imagery-tiles';
import { EYE_HEIGHT_RANGE_M, type Outlook, STANDING } from 'keshiki-engine/core/terrain/skyline';
import { loadBuildings } from 'keshiki-engine/data/buildings';
import { loadForest } from 'keshiki-engine/data/forest';
import { loadImagery } from 'keshiki-engine/data/ground-imagery';
import { MODEL_BUDGET_BYTES } from 'keshiki-engine/data/model-download';
import {
  forgetPlace,
  forgetUnfinished,
  KEPT_MARGIN_M,
  keepPlace,
} from 'keshiki-engine/data/place-cache';
import { retry } from 'keshiki-engine/data/retry';
import { loadRoads } from 'keshiki-engine/data/roads';
import { loadSeason } from 'keshiki-engine/data/season';
import { loadSnow } from 'keshiki-engine/data/snow';
import { loadSolarFlux } from 'keshiki-engine/data/solar-flux';
import { loadSwell } from 'keshiki-engine/data/swell';
import { loadTerrain } from 'keshiki-engine/data/terrain';
import { loadTide } from 'keshiki-engine/data/tide';
import { loadWater } from 'keshiki-engine/data/water';
import { loadForecast } from 'keshiki-engine/data/weather';
import { wantsModels } from 'keshiki-engine/state/buildings';
import type { Place } from 'keshiki-engine/state/scene';
import { seasonDateAt } from 'keshiki-engine/state/season';
import { isSnowSettled } from 'keshiki-engine/state/snow';
import { nearbySea } from 'keshiki-engine/state/water';
import {
  canWorkOffline,
  keepAppFiles,
  missingBytes,
  registerServiceWorker,
} from '../data/offline.ts';
import { isRecord, recall, remember } from './storage.ts';
import {
  changeOutlook,
  type OfflineState,
  type SavedPlace,
  type SavedScenery,
  setPlace,
  useScene,
} from './store.ts';

const KEY = 'hoshizora:places';
/** 一个机位的地形、山峰与天气；实测平原 4–8 MB，山区 12–14 MB，按山区计 */
const PLACE_BYTES = 14e6;
/** 积雪的影像，实测 0.4–3.5 MB */
const SNOW_BYTES = 3e6;
/** 当季的地表颜色，实测 1–2 MB */
const SEASON_BYTES = 2e6;
/** 地表影像，实测 0.4–2 MB */
const IMAGERY_BYTES = 2e6;
/** 水面的地图瓦片与一年的潮位 */
const WATER_BYTES = 2e6;
/** 建筑，实测山区不到 0.1 MB、县城 0.5–3.5 MB、城市 5–11 MB，按县城计 */
const BUILDING_BYTES = 3e6;
/** 道路的地图瓦片，实测山区不到 0.3 MB、县城 1–1.5 MB、东京约 19 MB，按县城计 */
const ROAD_BYTES = 1.5e6;
/** 林地范围、含树冠的高程与林型，实测 0.2–0.7 MB */
const FOREST_BYTES = 0.7e6;
const keepsModels = (place: Place) => wantsModels(useScene.getState(), place);

const sceneryBytes = (place: Place) =>
  PLACE_BYTES +
  SNOW_BYTES +
  SEASON_BYTES +
  IMAGERY_BYTES +
  WATER_BYTES +
  ROAD_BYTES +
  FOREST_BYTES +
  BUILDING_BYTES +
  (keepsModels(place) ? MODEL_BUDGET_BYTES : 0);
/** 1 Mbps 下也能下完 */
const SAVE_TIMEOUT_MS = 300_000;
/** 约 6 米，大于网址中坐标的舍入误差 */
const SAME_POSITION = 1e-6;

const update = (change: Partial<OfflineState>) =>
  useScene.setState(({ offline }) => ({ offline: { ...offline, ...change } }));

const isAt = (a: Place, b: Place) =>
  Math.abs(a.latitude - b.latitude) < SAME_POSITION &&
  Math.abs(a.longitude - b.longitude) < SAME_POSITION;

/** 已保存的机位中，与此处相同的一个 */
export const savedAs = (places: SavedPlace[], place: Place) =>
  places.find((saved) => isAt(saved, place)) ?? null;

/** 保存一个机位还需下载的字节数，约数 */
export const bytesToSave = async (place: Place) =>
  (await missingBytes(place)) + sceneryBytes(place);

const isWithin = (value: unknown, limit: number) =>
  typeof value === 'number' && Math.abs(value) <= limit;

const [LOWEST_M, HIGHEST_M] = EYE_HEIGHT_RANGE_M;
const isEyeHeight = (value: unknown) =>
  typeof value === 'number' && value >= LOWEST_M && value <= HIGHEST_M;

const isSavedPlace = (value: unknown): value is SavedPlace =>
  isRecord(value) &&
  typeof value.name === 'string' &&
  typeof value.savedAtMs === 'number' &&
  isWithin(value.latitude, Math.PI / 2) &&
  isWithin(value.longitude, Math.PI) &&
  (value.eyeHeightM === undefined || isEyeHeight(value.eyeHeightM));

/** 存储的文本 → 其中可识别的机位；内容可能来自旧版本或已损坏 */
export function parsePlaces(text: string | null): SavedPlace[] {
  try {
    const stored: unknown = JSON.parse(text ?? '[]');
    return Array.isArray(stored) ? stored.filter(isSavedPlace) : [];
  } catch {
    return [];
  }
}

function setPlaces(places: SavedPlace[]) {
  update({ places });
  remember(KEY, JSON.stringify(places));
}

/** 画面也在载入这里的积雪时，等它载完便可直接取用，不必同时下载两遍。 */
function untilSnowSettles(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (isSnowSettled(useScene.getState())) return resolve();
    const unsubscribe = useScene.subscribe((state) => {
      if (!isSnowSettled(state)) return;
      unsubscribe();
      resolve();
    });
    signal.addEventListener(
      'abort',
      () => {
        unsubscribe();
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

async function download(
  place: Place,
  outlook: Outlook,
): Promise<Pick<SavedPlace, 'savedAtMs' | 'missing'>> {
  const appBytes = await missingBytes(place);
  const total = appBytes + sceneryBytes(place);
  const report = (doneBytes: number) => update({ progress: doneBytes / total });
  await keepAppFiles(place, report);
  const signal = AbortSignal.timeout(SAVE_TIMEOUT_MS);
  // 积雪、地表影像、水面、道路、建筑与树林来自第三方的公益服务，不因它们停用而让出行前无法保存
  const missing: SavedPlace['missing'] = [];
  const attempt = async (item: SavedScenery, load: () => Promise<unknown>) => {
    try {
      await load();
    } catch (error) {
      console.warn('未能保存', item, error);
      missing.push(item);
    }
  };
  const savedAtMs = await keepPlace(place, async (keepIn) => {
    const keepTerrain = async () => {
      const request = { ...place, marginM: KEPT_MARGIN_M, outlook, keepIn };
      const terrain = await loadTerrain(request, signal, (fraction) =>
        report(appBytes + fraction * PLACE_BYTES),
      );
      if (terrain.raisedPeaks === null) throw new Error('山峰数据未能载入');
      return terrain;
    };
    // 依次进行：一项失败时，没有另一项还在写入。重试时已留存的瓦片不会重新下载
    await retry(() => loadForecast(place, signal, keepIn), signal);
    // 气辉的差别不大，没有也能照常规划，不列为缺少的内容
    await loadSolarFlux(signal, keepIn).catch((error) => console.warn('未能保存太阳活动', error));
    const terrain = await retry(keepTerrain, signal);
    await attempt('imagery', () => {
      // 更粗的瓦片供在附近移动时代替没有留存的
      const tiles = withAncestors(terrain.imagery.tiles);
      return loadImagery({ tiles, keepIn }, () => {}, signal);
    });
    report(appBytes + PLACE_BYTES + IMAGERY_BYTES);
    await attempt('water', async () => {
      const water = await loadWater({ ...place, marginM: KEPT_MARGIN_M, keepIn }, signal);
      const sea = nearbySea(water, place);
      if (!sea) return;
      await loadTide(place, sea, signal, keepIn);
      await loadSwell(place, sea, signal, keepIn);
    });
    const beforeRoads = appBytes + PLACE_BYTES + IMAGERY_BYTES + WATER_BYTES;
    await attempt('roads', () =>
      loadRoads({ ...place, marginM: KEPT_MARGIN_M, keepIn }, signal, (fraction) =>
        report(beforeRoads + fraction * ROAD_BYTES),
      ),
    );
    const beforeBuildings = beforeRoads + ROAD_BYTES;
    await attempt('buildings', () =>
      loadBuildings(
        { ...place, marginM: KEPT_MARGIN_M, detailed: keepsModels(place), keepIn },
        signal,
        {
          onProgress: (stage, fraction) =>
            report(
              stage === 'buildings'
                ? beforeBuildings + fraction * BUILDING_BYTES
                : beforeBuildings + BUILDING_BYTES + fraction * MODEL_BUDGET_BYTES,
            ),
        },
      ),
    );
    await attempt('forest', () => {
      const { latitude, longitude } = place;
      return loadForest({ latitude, longitude, keepIn }, signal);
    });
    await attempt('season', () => {
      const { dateMs } = seasonDateAt(Date.now(), Date.now());
      return loadSeason({ ...place, skyline: terrain.skyline, dateMs, keepIn }, signal);
    });
    await attempt('snow', async () => {
      await untilSnowSettles(signal);
      await loadSnow({ ...place, ...terrain, period: { kind: 'latest' }, keepIn }, signal);
    });
  });
  return { savedAtMs, missing };
}

/** 保存当前机位，供没有网络时使用；已保存的则更新。 */
export async function saveCurrentPlace() {
  const { place, outlook, offline } = useScene.getState();
  if (offline.progress !== null) return;
  // 沿用原来的坐标，新的内容才能取代旧的
  const former = savedAs(offline.places, place);
  const target = { ...(former ?? place), name: place.name };
  update({ progress: 0, failed: false });
  try {
    // 请浏览器不要在空间紧张时清除；未获准也可以继续
    await navigator.storage.persist();
    const saved = await download(target, outlook);
    const others = useScene.getState().offline.places.filter((other) => !isAt(other, place));
    setPlaces([...others, { ...target, ...saved, eyeHeightM: outlook.eyeHeightM }]);
  } catch (error) {
    console.warn('机位未能保存', error);
    update({ failed: true });
  } finally {
    update({ progress: null });
  }
}

/** 换到保存的机位，连同当时的高度 */
export function chooseSavedPlace(place: SavedPlace) {
  const { eyeHeightM = STANDING.eyeHeightM } = place;
  // 先换高度：地形随机位一起载入，只算一次天际线
  if (eyeHeightM !== useScene.getState().outlook.eyeHeightM) changeOutlook({ eyeHeightM });
  setPlace(place);
}

export async function forgetSavedPlace(place: SavedPlace) {
  setPlaces(useScene.getState().offline.places.filter((saved) => saved !== place));
  await forgetPlace(place);
}

/** 恢复保存的机位；首屏数据到齐后再留存应用本身，以免争抢带宽。返回停止函数。 */
export function runOffline() {
  if (!canWorkOffline) return () => {};
  const places = parsePlaces(recall(KEY));
  update({ available: true, places });
  forgetUnfinished(places).catch((error) => console.warn('未能清理中断的保存', error));
  const unsubscribe = useScene.subscribe(({ sources }) => {
    if (sources.milkyWay === 'loading') return;
    unsubscribe();
    registerServiceWorker().catch((error) => console.warn('未能启用离线使用', error));
  });
  return unsubscribe;
}
