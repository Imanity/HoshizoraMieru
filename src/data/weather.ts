import { RAD } from '../core/math/vec3.ts';
import type { Point } from '../core/photometry/pollution-atlas.ts';
import type { PastCover } from '../core/weather/climate.ts';
import {
  COVER_FIELDS,
  type Forecast,
  type ForecastReply,
  parseForecast,
  WIND_LEVELS,
} from '../core/weather/forecast.ts';

/** 免费接口仅限非商业用途，每天少于 10,000 次 */
export const WEATHER_CREDIT = {
  text: 'Open-Meteo（CC BY 4.0）、CAMS、ERA5',
  url: 'https://open-meteo.com/',
};

const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const AIR_QUALITY = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
const TIMEOUT_MS = 20_000;
const DAY_MS = 86_400_000;

const date = (timeMs: number) => new Date(timeMs).toISOString().slice(0, 10);

async function request<T>(
  url: string,
  { latitude, longitude }: Point,
  parameters: Record<string, string>,
  signal: AbortSignal,
): Promise<T> {
  const query = new URLSearchParams({
    // 约 1 km，远细于预报网格
    latitude: (latitude / RAD).toFixed(2),
    longitude: (longitude / RAD).toFixed(2),
    timezone: 'GMT',
    timeformat: 'unixtime',
    ...parameters,
  });
  const response = await fetch(`${url}?${query}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
  });
  if (!response.ok) throw new Error(`天气数据加载失败：${response.status}`);
  return response.json() as Promise<T>;
}

/** 前两天至后 16 天的逐时预报。气溶胶不可用时仍返回其余部分。 */
export async function loadForecast(point: Point, signal: AbortSignal): Promise<Forecast> {
  const wind = WIND_LEVELS.flatMap((level) => [`wind_speed_${level}`, `wind_direction_${level}`]);
  const [weather, air] = await Promise.all([
    request<ForecastReply>(
      FORECAST,
      point,
      {
        hourly: [...COVER_FIELDS, 'visibility', ...wind].join(),
        wind_speed_unit: 'ms',
        past_days: '2',
        forecast_days: '16',
      },
      signal,
    ),
    request<ForecastReply>(
      AIR_QUALITY,
      point,
      { hourly: 'aerosol_optical_depth', past_days: '2', forecast_days: '7' },
      signal,
    ).catch((error) => {
      if (!signal.aborted) console.warn('气溶胶预报未能载入', error);
      return null;
    }),
  ]);
  return parseForecast(weather, air);
}

/** 各年同一时段的逐时总云量。分年请求只需约 1 秒，整段请求则要 10 秒。 */
export const loadPastCover = (
  point: Point,
  centers: number[],
  days: number,
  signal: AbortSignal,
): Promise<PastCover> =>
  Promise.all(
    centers.map(async (center) => {
      const parameters = {
        start_date: date(center - days * DAY_MS),
        end_date: date(center + days * DAY_MS),
        hourly: 'cloud_cover',
        models: 'era5',
      };
      const { hourly } = await request<{ hourly: { cloud_cover: (number | null)[] } }>(
        ARCHIVE,
        point,
        parameters,
        signal,
      );
      return hourly.cloud_cover;
    }),
  );
