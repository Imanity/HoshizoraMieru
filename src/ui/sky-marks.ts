import { type Eclipse, eclipseSpan, eclipsesFrom } from 'keshiki-engine/core/astro/eclipse';
import type { Site } from 'keshiki-engine/core/astro/horizontal';
import { DAY_MS } from 'keshiki-engine/core/astro/night';
import type { Span } from 'keshiki-engine/core/astro/passage';
import { BODIES, type SkyObject } from 'keshiki-engine/core/astro/sky-object';
import type { Station } from 'keshiki-engine/core/astro/station';
import { stationPasses } from 'keshiki-engine/core/astro/station-pass';
import { formatDegrees, formatMagnitude } from './format.ts';

/** 时间轴上标出的一段天象 */
export interface SkyMark {
  kind: 'eclipse' | 'pass';
  name: string;
  span: Span;
  /** 食甚，或过境最高的时刻 */
  peakMs: number;
  detail: string;
  object: SkyObject;
}

const eclipseIn = (body: Eclipse['body'], startMs: number, site: Site): SkyMark[] => {
  const eclipse = eclipsesFrom(body, startMs, site).next().value;
  if (!eclipse) return [];
  const span = eclipseSpan(eclipse);
  if (span[0] > startMs + DAY_MS) return [];
  const { kind, magnitude, peakMs } = eclipse;
  const detail = magnitude > 0 ? `食分 ${magnitude.toFixed(2)}` : '月面只略微变暗';
  return [{ kind: 'eclipse', name: kind, span, peakMs, detail, object: BODIES[body] }];
};

/** 自 startMs 起一天之内看得到的日食、月食与空间站过境 */
export const skyMarks = (startMs: number, site: Site, stations: Station[]): SkyMark[] => [
  ...eclipseIn('Sun', startMs, site),
  ...eclipseIn('Moon', startMs, site),
  ...stationPasses(stations, [startMs, startMs + DAY_MS], site).map(
    ({ station, from, to, peakMs, peakAltitude, magnitude }): SkyMark => ({
      kind: 'pass',
      name: `${station.names[0]}过境`,
      span: [from, to],
      peakMs,
      detail: `最高 ${formatDegrees(peakAltitude, 0)}，${formatMagnitude(magnitude)}`,
      object: station,
    }),
  ),
];
