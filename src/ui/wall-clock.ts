import { timeZoneAt, toWallClock } from 'keshiki-engine/core/time/zone';
import { useMemo } from 'react';
import { useScene } from '../state/store.ts';

/** 把 UTC 毫秒写成机位当地的时刻，例如 21:35 */
export function useWallClock() {
  const place = useScene((s) => s.place);
  return useMemo(() => {
    const timeZone = timeZoneAt(place.latitude, place.longitude);
    return (timeMs: number) => toWallClock(timeMs, timeZone).time;
  }, [place]);
}
