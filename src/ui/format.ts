import { RAD } from 'keshiki-engine/core/math/vec3';
import type { CameraSetup, Sensor } from 'keshiki-engine/core/optics/camera';
import { toWallClock } from 'keshiki-engine/core/time/zone';
import type { Panorama } from '../core/planner/arch.ts';
import type { Segment } from '../core/planner/segments.ts';

const MINUTE_MS = 60_000;
const DIRECTIONS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];

export const formatDegrees = (radians: number, digits = 1) =>
  `${(radians / RAD).toFixed(digits).replace('-', '−')}°`;

export const formatMagnitude = (magnitude: number) =>
  `${magnitude.toFixed(1).replace('-', '−')} 等`;

/** 机位当地的日期与时刻，四舍五入到分钟。界面上的时刻都经由这里，同一刻在各处才写得一样 */
export const nearestMinute = (timeMs: number, timeZone: string) =>
  toWallClock(Math.round(timeMs / MINUTE_MS) * MINUTE_MS, timeZone);

/** 设备所在地的日期与时刻，如 12/23 14:05 */
export const formatMoment = (timeMs: number) =>
  new Date(timeMs).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/** UTC 日期范围，如 2026/11/14 至 12/19；跨年时两端都写年份 */
export function formatDates(fromMs: number, toMs: number) {
  const [from, to] = [fromMs, toMs].map((timeMs) => {
    const date = new Date(timeMs);
    return { year: date.getUTCFullYear(), day: `${date.getUTCMonth() + 1}/${date.getUTCDate()}` };
  });
  const start = `${from.year}/${from.day}`;
  if (fromMs === toMs) return start;
  return `${start} 至 ${from.year === to.year ? '' : `${to.year}/`}${to.day}`;
}

/** 推算出的海拔，取到 50 m：更细的位数没有意义 */
export const formatElevation = (elevationM: number) =>
  `${(Math.round(elevationM / 50) * 50).toLocaleString('zh-CN')} m`;

/** 眼睛离地的高度 */
export const formatEyeHeight = (eyeHeightM: number) => `离地 ${eyeHeightM} m`;

/** 潮位，相对平均海面，例如 +1.2 m */
export const formatHeight = (heightM: number) =>
  `${heightM < 0 ? '−' : '+'}${Math.abs(heightM).toFixed(1)} m`;

/** 不到 1 km 时写到 10 m：浓雾中差几百米就是两种景象 */
export const formatVisibility = (visibilityM: number) =>
  visibilityM < 1000
    ? `${Math.round(visibilityM / 10) * 10} m`
    : `${Math.round(visibilityM / 1000)} km`;

/** 例如 雨 2.4 mm/h、雪 0.7 cm/h，雨夹雪时两者都写；不足 0.1 的写作「无」，没有预报时为 null */
export function formatPrecipitation(rainMmH: number | null, snowCmH: number | null) {
  if (rainMmH === null && snowCmH === null) return null;
  const parts = [
    { name: '雨', amount: rainMmH ?? 0, unit: 'mm/h' },
    { name: '雪', amount: snowCmH ?? 0, unit: 'cm/h' },
  ].map(({ name, amount, unit }) => ({ text: `${name} ${amount.toFixed(1)} ${unit}`, amount }));
  const falling = parts.filter(({ amount }) => amount >= 0.05);
  return falling.map(({ text }) => text).join('，') || '无';
}

export const formatPercent = (fraction: number) => `${Math.round(fraction * 100)}%`;

/** 粗略的范围，保留两位有效数字，例如 120–300；上下限相同时只写一个数 */
export function formatRange(range: [number, number]) {
  const [low, high] = range.map((value) => Number(value.toPrecision(2)));
  return low === high ? `${low}` : `${low}–${high}`;
}

export const formatShutter = (seconds: number) =>
  seconds < 1 ? `1/${Math.round(1 / seconds)} 秒` : `${seconds} 秒`;

/** 例如 45 秒、2 分 25 秒、1 小时 5 分 */
export function formatDuration(seconds: number) {
  const whole = Math.round(seconds);
  const [hours, minutes, rest] = [
    Math.floor(whole / 3600),
    Math.floor(whole / 60) % 60,
    whole % 60,
  ];
  if (hours) return `${hours} 小时 ${minutes} 分`;
  return minutes ? `${minutes} 分${rest ? ` ${rest} 秒` : ''}` : `${rest} 秒`;
}

const PURPOSES = { meteors: '等流星', foreground: '前景', panorama: '银河底图' };
export const formatPurpose = (purpose: Segment['purpose']) => PURPOSES[purpose];

/** 例如 西南 */
export const formatDirection = (azimuth: number) =>
  DIRECTIONS[Math.round(azimuth / (45 * RAD)) % 8];

/** 例如 南 180.0° */
export const formatAzimuth = (azimuth: number) =>
  `${formatDirection(azimuth)} ${formatDegrees(azimuth)}`;

export function formatFov(fov: number) {
  const degrees = fov / RAD;
  return formatDegrees(fov, degrees < 10 ? 2 : degrees < 100 ? 1 : 0);
}

/** 例如 30.988°N 102.851°E */
export const formatCoordinates = (latitude: number, longitude: number) =>
  `${formatDegrees(Math.abs(latitude), 3)}${latitude < 0 ? 'S' : 'N'} ${formatDegrees(Math.abs(longitude), 3)}${longitude < 0 ? 'W' : 'E'}`;

/** 识别「30.988, 102.851」形式的坐标，纬度在前，度。 */
export function parseCoordinates(text: string) {
  const match = text.trim().match(/^(-?\d+(?:\.\d+)?)\s*[,，\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const [latitudeDeg, longitudeDeg] = [Number(match[1]), Number(match[2])];
  return Math.abs(latitudeDeg) <= 85 && Math.abs(longitudeDeg) <= 180
    ? { latitudeDeg, longitudeDeg }
    : null;
}

/** 拱顶很高时，各行列数不同 */
export const isUneven = ({ rows }: Panorama) =>
  rows.some(({ azimuths }) => azimuths.length !== rows[0].azimuths.length);

/** 例如 5 列 × 2 行；各行列数不同时为 6 + 5 + 3 */
export const formatGrid = (panorama: Panorama) =>
  isUneven(panorama)
    ? panorama.rows.map(({ azimuths }) => azimuths.length).join(' + ')
    : `${panorama.rows[0].azimuths.length} 列 × ${panorama.rows.length} 行`;

/** 常见画幅；像素数为该画幅的典型值，可另行选择 */
export const FORMATS: (Sensor & { label: string })[] = [
  { label: '全画幅', widthMm: 36, heightMm: 24, megapixels: 24 },
  { label: 'APS-C', widthMm: 23.5, heightMm: 15.6, megapixels: 26 },
  { label: '佳能 APS-C', widthMm: 22.3, heightMm: 14.8, megapixels: 32 },
  { label: 'M43', widthMm: 17.3, heightMm: 13, megapixels: 20 },
  { label: '中画幅', widthMm: 43.8, heightMm: 32.9, megapixels: 100 },
];

export const formatOf = ({ widthMm, heightMm }: Sensor) =>
  FORMATS.find((format) => format.widthMm === widthMm && format.heightMm === heightMm);

/** 例如 全画幅 24mm 横，或 全画幅 16:9 24mm 横 */
export function formatCamera({ sensor, focalLengthMm, aspect, portrait, fisheye }: CameraSetup) {
  const format = formatOf(sensor)?.label ?? `${sensor.widthMm}×${sensor.heightMm}`;
  return `${format} ${aspect ? `${aspect} ` : ''}${Math.round(focalLengthMm)}mm ${fisheye ? '鱼眼 ' : ''}${portrait ? '竖' : '横'}`;
}
