import { loadSnow } from '../data/snow.ts';
import { preloadTerrain } from '../data/terrain.ts';
import { loadWater } from '../data/water.ts';
import { NEARBY_M, type Place, reportDownload, type SceneState, useScene } from './scene.ts';
import { isSnowSettled, snowPeriodAt } from './snow.ts';

/** 画面需要的内容都载入后，再等这么久才开始 */
const IDLE_MS = 1_500;

const isIdle = (state: SceneState) =>
  state.terrain.status === 'ready' &&
  isSnowSettled(state) &&
  state.survey.pending === 0 &&
  Object.keys(state.downloads).length === 0;

/** 部分浏览器没有这一接口 */
interface NetworkInformation {
  /** 用户在系统或浏览器中要求节省流量 */
  saveData?: boolean;
  type?: string;
}

/** 使用手机流量或要求节省流量时，只下载看得见的 */
function savesData() {
  const { connection } = navigator as Navigator & { connection?: NetworkInformation };
  return connection?.saveData === true || connection?.type === 'cellular';
}

/** 补全四周眼下看不见的积雪，移动后不必再找影像 */
async function completeSnow(signal: AbortSignal, onProgress: (fraction: number) => void) {
  const { place, terrain, snow, layers, timeMs } = useScene.getState();
  const { skyline, ground } = terrain;
  if (!layers.snow || !snow.items || !skyline || !ground) return;
  const { latitude, longitude } = place;
  const items = await loadSnow(
    {
      latitude,
      longitude,
      skyline,
      levels: ground.levels,
      period: snowPeriodAt(timeMs, Date.now()),
      former: snow.items.source,
      everywhere: true,
    },
    signal,
    { onProgress },
  );
  // 其间可能换了日期
  if (useScene.getState().snow.items === snow.items)
    useScene.setState({ snow: { status: 'ready', items } });
}

/** 空闲时下载四周的地形、水面与积雪，此后在附近移动不必等待。返回停止函数。 */
export function runPreload() {
  let controller = new AbortController();
  let waiting = 0;
  /** 已经预载过的机位 */
  let done: Place | null = null;

  const stop = () => {
    controller.abort();
    window.clearTimeout(waiting);
    waiting = 0;
    reportDownload('surroundings', null);
  };

  const preload = async () => {
    const { place } = useScene.getState();
    done = place;
    controller = new AbortController();
    const { signal } = controller;
    const report = (fraction: number) => reportDownload('surroundings', fraction);
    try {
      const around = { ...place, marginM: NEARBY_M };
      await preloadTerrain(around, signal, (fraction) => report(fraction / 2));
      // 结果不用，只为把瓦片留在浏览器的缓存中
      await loadWater(around, signal, (fraction) => report(0.5 + 0.1 * fraction));
      await completeSnow(signal, (fraction) => report(0.6 + 0.4 * fraction));
    } catch (error) {
      if (signal.aborted) return;
      console.warn('四周的内容未能预载，移动时再下载', error);
    }
    reportDownload('surroundings', null);
  };

  const unsubscribe = useScene.subscribe((state, previous) => {
    if (state.place !== previous.place) stop();
    if (state.place === done || savesData()) return;
    // 播放时间时状态每帧都在变，不能每次重新计时
    if (!isIdle(state)) {
      window.clearTimeout(waiting);
      waiting = 0;
    } else waiting ||= window.setTimeout(preload, IDLE_MS);
  });
  return () => {
    unsubscribe();
    stop();
  };
}
