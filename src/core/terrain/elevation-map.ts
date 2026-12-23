import { ElevationGrid, type Peak, type TileLoader } from './elevation-grid.ts';
import {
  type MapWindow,
  metersPerPixel,
  TERRAIN_TILE_SIZE as SIZE,
  toPixel,
  windowAround,
  windowAxes,
} from './mercator.ts';
import {
  computeSkyline,
  type ElevationLevel,
  FARTHEST_M,
  NEAREST_M,
  type Skyline,
} from './skyline.ts';

/** 12 级是全球覆盖的最高一级，约 30 m 数据 */
const NEAREST_ZOOM = 12;
const FARTHEST_ZOOM = 6;
/** 每一级覆盖的半径，以瓦片边长计。越大越清晰，下载量按平方增长 */
const RING_RADIUS_TILES = 1;
const EYE_HEIGHT_M = 2;
const AZIMUTH_COUNT = 3600;
/** 死海湖岸；更低的数值是海底地形 */
const LOWEST_LAND_M = -430;

/**
 * 判断积雪所用的三幅高程图，由近到远逐幅放粗，间距与卫星影像的各级分辨率一致。
 * 更远的山大多已融入空气透视。
 */
export const EXTENTS = [
  { radiusM: 6_000, spacingM: 20 },
  { radiusM: 24_000, spacingM: 80 },
  { radiusM: 160_000, spacingM: 320 },
];
/** 其中用来分析雪线的一幅：范围足以包含各种海拔与坡向，又不至于跨越不同的气候 */
export const REGION = 1;

/** 由近到远逐级放粗，使各处的角分辨率大致相同。 */
function rings(latitude: number) {
  const result: { zoom: number; fromM: number; toM: number; spacingM: number }[] = [];
  let fromM = NEAREST_M;
  for (let zoom = NEAREST_ZOOM; zoom >= FARTHEST_ZOOM; zoom--) {
    const spacingM = metersPerPixel(latitude, zoom);
    const toM = zoom === FARTHEST_ZOOM ? FARTHEST_M : RING_RADIUS_TILES * SIZE * spacingM;
    if (toM > fromM) result.push({ zoom, fromM, toM: Math.min(toM, FARTHEST_M), spacingM });
    fromM = Math.max(fromM, toM);
  }
  return result;
}

/** 圆环内墨卡托比例相对机位处的最小与最大倍数。 */
function scaleRange(latitude: number, radiusM: number) {
  const extent = radiusM / 6.37e6;
  const scale = (lat: number) => Math.cos(latitude) / Math.max(0.05, Math.cos(lat));
  return [scale(Math.max(0, Math.abs(latitude) - extent)), scale(Math.abs(latitude) + extent)];
}

/** 瓦片与圆环 [from, to] 是否相交，单位为像素。 */
function touchesRing(dx: number, dy: number, from: number, to: number) {
  const near = Math.hypot(Math.max(0, dx, -dx - SIZE), Math.max(0, dy, -dy - SIZE));
  const far = Math.hypot(
    Math.max(Math.abs(dx), Math.abs(dx + SIZE)),
    Math.max(Math.abs(dy), Math.abs(dy + SIZE)),
  );
  return near <= to && far >= from;
}

/** 一幅高程图，逐行排列，单位为米 */
export interface ElevationWindow extends MapWindow {
  spacingM: number;
  heights: Int16Array;
}

export interface Terrain {
  /** 机位地面海拔，米 */
  elevationM: number;
  skyline: Skyline;
  /** 机位四周的高程图，由近到远 */
  surroundings: ElevationWindow[];
  /** 按实测海拔抬高的山峰数；山峰数据不可用时为 null */
  raisedPeaks: number | null;
}

/** 由各级高程数据绘制一幅高程图，每格取覆盖它的最精细的一级。 */
function drawElevations(
  latitude: number,
  longitude: number,
  { radiusM, spacingM }: (typeof EXTENTS)[number],
  levels: ElevationLevel[],
): ElevationWindow {
  const window = windowAround(latitude, longitude, radiusM, spacingM);
  const { longitudes, latitudes } = windowAxes(window);
  const { size } = window;
  const heights = new Int16Array(size * size);
  latitudes.forEach((lat, y) => {
    longitudes.forEach((lon, x) => {
      const distance = Math.hypot(x - size / 2, y - size / 2) * spacingM;
      for (const { toM, sample } of levels) {
        // 墨卡托比例随纬度略有变化，留出余量
        if (distance > 1.2 * toM) continue;
        const elevationM = sample(lat, lon);
        if (Number.isNaN(elevationM)) continue;
        heights[y * size + x] = Math.round(elevationM);
        return;
      }
    });
  });
  return { ...window, spacingM, heights };
}

/**
 * 载入机位四周的高程，用已知山峰修正后计算天际线。
 * marginM 为多载入的宽度：保存供离线使用时，在这个范围内移动机位也不缺瓦片。
 */
export async function surveyTerrain(
  latitude: number,
  longitude: number,
  loader: TileLoader,
  peaks: Promise<Peak[] | null>,
  marginM = 0,
): Promise<Terrain> {
  const levels = rings(latitude).map((ring) => ({ ...ring, grid: new ElevationGrid(ring.zoom) }));
  await Promise.all(
    levels.flatMap(({ zoom, fromM, toM, spacingM, grid }, i) => {
      const [cx, cy] = toPixel(latitude, longitude, zoom);
      // 墨卡托比例随纬度变化，两侧留出余量；另加 2 像素供双线性插值。最近一级还要覆盖机位自身
      const [narrow, wide] = scaleRange(latitude, toM);
      const [from, to] = [
        i === 0 ? 0 : (narrow * fromM - marginM) / spacingM - 2,
        (wide * toM + marginM) / spacingM + 2,
      ];
      const [tx, ty] = [Math.floor(cx / SIZE), Math.floor(cy / SIZE)];
      const reach = Math.ceil(to / SIZE);
      const loads: Promise<void>[] = [];
      for (let y = ty - reach; y <= ty + reach; y++)
        for (let x = tx - reach; x <= tx + reach; x++)
          if (touchesRing(x * SIZE - cx, y * SIZE - cy, from, to))
            loads.push(grid.load(x, y, loader));
      return loads;
    }),
  );

  // 逐级修正，每一级都要抬高，不能在首个成功后停下
  const raise = (peak: Peak) => levels.filter(({ grid }) => grid.raise(peak)).length > 0;
  const raisedPeaks = (await peaks)?.filter(raise).length ?? null;

  const raw = levels[0].grid.sample(latitude, longitude);
  const elevationM = raw < LOWEST_LAND_M ? 0 : raw;
  if (Number.isNaN(elevationM)) throw new Error('机位处没有高程数据');
  // 海面以海拔 0 计；机位本身在洼地时保留负海拔
  const floor = Math.min(0, elevationM);
  const elevationLevels: ElevationLevel[] = levels.map(({ fromM, toM, spacingM, grid }) => ({
    fromM,
    toM,
    spacingM,
    sample: (lat, lon) => Math.max(floor, grid.sample(lat, lon)),
  }));
  const viewpoint = { latitude, longitude, eyeElevationM: elevationM + EYE_HEIGHT_M };
  const skyline = computeSkyline(viewpoint, elevationLevels, AZIMUTH_COUNT);
  const surroundings = EXTENTS.map((extent) =>
    drawElevations(latitude, longitude, extent, elevationLevels),
  );
  return { elevationM, skyline, surroundings, raisedPeaks };
}
