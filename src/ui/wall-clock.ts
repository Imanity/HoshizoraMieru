import { DAY_MS } from 'keshiki-engine/core/astro/night';
import { timeZoneAt, toWallClock } from 'keshiki-engine/core/time/zone';
import { useCallback, useMemo } from 'react';
import { useScene } from '../state/store.ts';

const MINUTE_MS = 60_000;

export function useTimeZone() {
  const place = useScene((s) => s.place);
  return useMemo(() => timeZoneAt(place.latitude, place.longitude), [place]);
}

/** 把 UTC 毫秒写成机位当地的时刻，例如 21:35 */
export function useWallClock() {
  const timeZone = useTimeZone();
  return useCallback((timeMs: number) => toWallClock(timeMs, timeZone).time, [timeZone]);
}

/** 日期写成 7/22；与画面不在同一年时带上年份 */
function describeDate(date: string, today: string) {
  const [year, month, day] = date.split('-').map(Number);
  return `${date.slice(0, 4) === today.slice(0, 4) ? '' : `${year}/`}${month}/${day}`;
}

/** 四舍五入到分钟的当地时刻；与画面不在同一天时带上「次日」等或日期 */
export function useRelativeClock() {
  const timeZone = useTimeZone();
  const today = useScene((s) => toWallClock(s.timeMs, timeZone).date);
  return useCallback(
    (timeMs: number) => {
      const { date, time } = toWallClock(Math.round(timeMs / MINUTE_MS) * MINUTE_MS, timeZone);
      const days = Math.round((Date.parse(date) - Date.parse(today)) / DAY_MS);
      if (days === 0) return time;
      const day = { [-1]: '昨日', 1: '次日' }[days] ?? describeDate(date, today);
      return `${day} ${time}`;
    },
    [timeZone, today],
  );
}
