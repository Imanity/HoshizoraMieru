import { RAD } from '../core/math/vec3.ts';

const DIRECTIONS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];

export const formatDegrees = (radians: number, digits = 1) =>
  `${(radians / RAD).toFixed(digits).replace('-', '−')}°`;

export const formatMagnitude = (magnitude: number) =>
  `${magnitude.toFixed(1).replace('-', '−')} 等`;

/** 例如 南 180.0° */
export const formatAzimuth = (azimuth: number) =>
  `${DIRECTIONS[Math.round(azimuth / (45 * RAD)) % 8]} ${formatDegrees(azimuth)}`;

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
