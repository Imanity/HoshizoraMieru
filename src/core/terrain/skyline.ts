import { normalize, type Vec3 } from '../math/vec3.ts';
import { groundTrack } from './geodesy.ts';

/** 某一距离范围内使用的高程数据 */
export interface ElevationLevel {
  fromM: number;
  toM: number;
  /** 数据网格间距，决定采样步长 */
  spacingM: number;
  /** 海拔，米；没有数据时为 NaN */
  sample(latitude: number, longitude: number): number;
}

/** 从机位看到的地形全景。 */
export interface Skyline {
  azimuthCount: number;
  /** 每个方位上最近处地面的视高度，弧度 */
  foot: Float32Array;
  /** 每个方位上天际线的视高度，弧度 */
  top: Float32Array;
  /**
   * 地表浮雕，[RELIEF_ROWS × 方位 × RGBA]，首行为 foot，末行为 top，其间均匀取样：
   * R、G 为法线的东、北分量（−1..1 → 0..255），B 为距离的对数，A 为 B 舍入掉的部分（见 encodeDistance）。
   */
  relief: Uint8Array;
}

export interface Viewpoint {
  latitude: number;
  longitude: number;
  /** 眼睛的海拔，含身高 */
  eyeElevationM: number;
}

export const RELIEF_ROWS = 256;
export const NEAREST_M = 100;
export const FARTHEST_M = 400_000;
const EARTH_RADIUS_M = 6_371_000;
/** 地面附近光线弯曲的程度（地球半径与光线曲率半径之比），测量学常用值 */
const REFRACTION_COEFFICIENT = 0.13;

/** 高差与距离 → 视高度，计入地球曲率与地面大气折射。 */
export function apparentAltitude(eyeElevationM: number, elevationM: number, distanceM: number) {
  const theta = distanceM / EARTH_RADIUS_M;
  const target = EARTH_RADIUS_M + elevationM;
  const geometric = Math.atan2(
    target * Math.cos(theta) - (EARTH_RADIUS_M + eyeElevationM),
    target * Math.sin(theta),
  );
  return geometric + (REFRACTION_COEFFICIENT * theta) / 2;
}

const encodeSigned = (value: number) => Math.round((value * 0.5 + 0.5) * 255);
const LOG_RANGE = Math.log(FARTHEST_M / NEAREST_M);

/** 着色只需要第一个字节，误差约 1.6%；定位地面点还要第二个，误差在万分之一以内 */
function encodeDistance(distanceM: number) {
  const code = (255 * Math.log(distanceM / NEAREST_M)) / LOG_RANGE;
  const coarse = Math.round(code);
  return [coarse, Math.round((code - coarse + 0.5) * 255)];
}
const decodeDistance = (coarse: number, fine: number) =>
  NEAREST_M * Math.exp(((coarse + fine / 255 - 0.5) / 255) * LOG_RANGE);

interface Step {
  distance: number;
  level: ElevationLevel;
}

/** 步长略小于数据间距；所有方位共用。 */
const marchingSteps = (levels: ElevationLevel[]): Step[] =>
  levels.flatMap((level) => {
    const count = Math.ceil((level.toM - level.fromM) / (0.8 * level.spacingM));
    return Array.from({ length: count }, (_, i) => ({
      distance: level.fromM + ((i + 0.5) / count) * (level.toM - level.fromM),
      level,
    }));
  });

/** 坡面法线（东、北、上），取相邻数据点的中心差分。 */
function surfaceNormal({ sample, spacingM }: ElevationLevel, latitude: number, longitude: number) {
  const dLatitude = spacingM / EARTH_RADIUS_M;
  const dLongitude = dLatitude / Math.cos(latitude);
  const east = sample(latitude, longitude + dLongitude) - sample(latitude, longitude - dLongitude);
  const north = sample(latitude + dLatitude, longitude) - sample(latitude - dLatitude, longitude);
  const normal: Vec3 = [-east / (2 * spacingM), -north / (2 * spacingM), 1];
  return Number.isNaN(east + north) ? ([0, 0, 1] satisfies Vec3) : normalize(normal);
}

/** 沿每个方位由近及远推进，记下所有未被前方遮住的地面点，再均匀取样成浮雕。 */
export function computeSkyline(
  viewpoint: Viewpoint,
  levels: ElevationLevel[],
  azimuthCount: number,
): Skyline {
  const foot = new Float32Array(azimuthCount);
  const top = new Float32Array(azimuthCount);
  const relief = new Uint8Array(RELIEF_ROWS * azimuthCount * 4);
  const steps = marchingSteps(levels);
  const altitudes = new Float64Array(steps.length);
  const visible = new Uint32Array(steps.length);

  for (let a = 0; a < azimuthCount; a++) {
    const track = groundTrack(viewpoint, (2 * Math.PI * a) / azimuthCount);
    let count = 0;
    let highest = Number.NEGATIVE_INFINITY;
    steps.forEach(({ distance, level }, i) => {
      const altitude = apparentAltitude(
        viewpoint.eyeElevationM,
        level.sample(...track(distance)),
        distance,
      );
      // 缺少数据时为 NaN，比较结果为假，自然跳过
      if (altitude > highest) {
        highest = altitude;
        altitudes[count] = altitude;
        visible[count++] = i;
      }
    });
    if (count === 0) throw new Error('该方位没有任何高程数据');
    foot[a] = altitudes[0];
    top[a] = highest;

    let v = 0;
    let texel = [0, 0, 0, 0];
    for (let row = 0, last = -1; row < RELIEF_ROWS; row++) {
      // 不能用 foot：它舍入为单精度后可能略高于首点，使首行错取到远处
      const altitude = altitudes[0] + (row / (RELIEF_ROWS - 1)) * (highest - altitudes[0]);
      while (v < count - 1 && altitudes[v] < altitude) v++;
      if (v !== last) {
        const { distance, level } = steps[visible[v]];
        const [east, north] = surfaceNormal(level, ...track(distance));
        texel = [encodeSigned(east), encodeSigned(north), ...encodeDistance(distance)];
        last = v;
      }
      relief.set(texel, (row * azimuthCount + a) * 4);
    }
  }
  return { azimuthCount, foot, top, relief };
}

/** 逐一访问浮雕各像素对应的地面点，index 为像素序号。同一方位上相邻像素可能是同一点。 */
export function visitGround(
  { azimuthCount, relief }: Skyline,
  viewpoint: Pick<Viewpoint, 'latitude' | 'longitude'>,
  visit: (index: number, distanceM: number, latitude: number, longitude: number) => void,
) {
  for (let a = 0; a < azimuthCount; a++) {
    const track = groundTrack(viewpoint, (2 * Math.PI * a) / azimuthCount);
    for (let row = 0; row < RELIEF_ROWS; row++) {
      const index = row * azimuthCount + a;
      const distanceM = decodeDistance(relief[index * 4 + 2], relief[index * 4 + 3]);
      visit(index, distanceM, ...track(distanceM));
    }
  }
}

/** 无高程数据时的平地。 */
export const flatSkyline = (elevationM: number, eyeHeightM: number) =>
  computeSkyline(
    { latitude: 0, longitude: 0, eyeElevationM: elevationM + eyeHeightM },
    [{ fromM: NEAREST_M, toM: FARTHEST_M, spacingM: 2000, sample: () => elevationM }],
    120,
  );

/** 某方向上看到的地面在浮雕中的像素序号；在天际线以上时为 null。 */
export function groundIndexAt(skyline: Skyline, azimuth: number, altitude: number) {
  const { azimuthCount, foot, top } = skyline;
  const a = Math.floor(((azimuth / (2 * Math.PI)) % 1) * azimuthCount);
  if (altitude > top[a]) return null;
  const height = Math.max(0, altitude - foot[a]) / (top[a] - foot[a] || 1);
  return Math.round(height * (RELIEF_ROWS - 1)) * azimuthCount + a;
}

/** 某方位的天际线视高度，弧度。 */
export function skylineAltitude({ azimuthCount, top }: Skyline, azimuth: number) {
  const position = ((azimuth / (2 * Math.PI)) % 1) * azimuthCount;
  const i = Math.floor(position);
  const [a, b] = [top[i % azimuthCount], top[(i + 1) % azimuthCount]];
  return a + (position - i) * (b - a);
}
