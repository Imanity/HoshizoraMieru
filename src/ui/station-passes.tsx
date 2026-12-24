import { ORBIT_FRESH_MS, ORBIT_LIFETIME_MS, type Station } from 'keshiki-engine/core/astro/station';
import { isCovered, stationPasses } from 'keshiki-engine/core/astro/station-pass';
import { siteOf, townscapeOf } from 'keshiki-engine/state/scene';
import { useMemo } from 'react';
import { flyToObject, jumpTo, useScene } from '../state/store.ts';
import { formatDegrees, formatDirection, formatMagnitude } from './format.ts';
import { visibilityOf } from './targets.ts';
import { useRelativeClock } from './wall-clock.ts';

/** 每隔这么久重算一次，也长于任何一次过境 */
const REFRESH_MS = 10 * 60_000;
const LISTED = 5;

/** 此后几次看得到的过境，各列出最高的时刻与方位。点击可跳转并望向那里。 */
export function StationPasses({ station }: { station: Station }) {
  const place = useScene((s) => s.place);
  const terrain = useScene((s) => s.terrain);
  const townscape = useScene(townscapeOf);
  const slot = useScene((s) => Math.floor(s.timeMs / REFRESH_MS));
  const isKnown = useScene((s) => isCovered(station, [s.timeMs, s.timeMs]));
  const isFresh = useScene((s) => Math.abs(s.timeMs - station.epochMs) < ORBIT_FRESH_MS);
  const clock = useRelativeClock();
  const passes = useMemo(() => {
    const start = slot * REFRESH_MS;
    const end = station.epochMs + ORBIT_LIFETIME_MS;
    return stationPasses([station], [start - REFRESH_MS, end], siteOf({ place, terrain }))
      .filter(({ to }) => to > start)
      .slice(0, LISTED)
      .map((pass) => ({
        ...pass,
        seen: visibilityOf({ place, terrain, timeMs: pass.peakMs }, townscape, station),
      }));
  }, [station, place, terrain, townscape, slot]);

  if (!isKnown)
    return (
      <p className="message">
        空间站时常变轨，只能推算 {clock(station.epochMs)} 前后三天的位置。
        <button type="button" className="text-button" onClick={() => jumpTo(Date.now())}>
          回到现在
        </button>
      </p>
    );
  return (
    <>
      {passes.length === 0 ? (
        <p className="message">此后三天内没有看得到的过境</p>
      ) : (
        <ol className="crossings" aria-label="看得到的过境">
          {passes.map(({ from, peakMs, peakAltitude, magnitude, seen }) => (
            <li key={from}>
              <button
                type="button"
                onClick={() => {
                  jumpTo(peakMs);
                  flyToObject(station);
                }}
              >
                <time>{clock(peakMs)}</time>
                {seen && formatDirection(seen.azimuth)} {formatDegrees(peakAltitude, 0)}，
                {formatMagnitude(magnitude)}
                {seen?.hidden && '，被遮挡'}
              </button>
            </li>
          ))}
        </ol>
      )}
      <p className="message">
        所列为最高的时刻与高度。轨道数据取自 {clock(station.epochMs)}，亮度为估计
        {!isFresh && '；相隔已超过一天，时刻可能差出一分钟以上'}
      </p>
    </>
  );
}
