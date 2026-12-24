import { peakTime, SHOWERS } from 'keshiki-engine/core/meteors/showers';
import { timeZoneAt, toWallClock } from 'keshiki-engine/core/time/zone';
import { useMemo } from 'react';
import { flyToShower } from '../state/meteors.ts';
import { useScene } from '../state/store.ts';

const DAY_MS = 86_400_000;

/** 跳到某场流星雨的极大夜，按极大的先后列出 */
export function ShowerPicker() {
  const place = useScene((s) => s.place);
  const day = useScene((s) => Math.floor(s.timeMs / DAY_MS));
  const peaks = useMemo(() => {
    const timeZone = timeZoneAt(place.latitude, place.longitude);
    return SHOWERS.map((shower) => ({ shower, timeMs: peakTime(shower, day * DAY_MS) }))
      .sort((a, b) => a.timeMs - b.timeMs)
      .map(({ shower, timeMs }) => ({ shower, date: toWallClock(timeMs, timeZone).date }));
  }, [place, day]);
  return (
    <label className="choice shower-picker">
      跳到极大夜
      <select
        value=""
        onChange={({ target }) => {
          const shower = SHOWERS.find(({ id }) => id === target.value);
          if (shower) flyToShower(shower);
        }}
      >
        <option value="">选择流星雨</option>
        {peaks.map(({ shower, date }) => (
          <option key={shower.id} value={shower.id}>
            {date} {shower.names[0]}
          </option>
        ))}
      </select>
    </label>
  );
}
