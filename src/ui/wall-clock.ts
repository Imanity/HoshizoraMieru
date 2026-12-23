import { useMemo } from 'react';
import { timeZoneAt, toWallClock } from '../core/time/zone.ts';
import { useScene } from '../state/scene.ts';

/** 把 UTC 毫秒写成机位当地的时刻，例如 21:35 */
export function useWallClock() {
  const place = useScene((s) => s.place);
  return useMemo(() => {
    const timeZone = timeZoneAt(place.latitude, place.longitude);
    return (timeMs: number) => toWallClock(timeMs, timeZone).time;
  }, [place]);
}
