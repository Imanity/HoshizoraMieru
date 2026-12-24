import { computeBody, illuminatedFraction } from 'keshiki-engine/core/astro/ephemeris';
import { DAY_MS, nightEvents, sampleAltitudes } from 'keshiki-engine/core/astro/night';
import type { Rate } from 'keshiki-engine/core/meteors/rates';
import {
  formatOffset,
  fromWallClock,
  nightStart,
  timeZoneAt,
  toWallClock,
} from 'keshiki-engine/core/time/zone';
import { totalCover, weatherAt } from 'keshiki-engine/core/weather/forecast';
import { siteOf } from 'keshiki-engine/state/scene';
import { useMemo, useState } from 'react';
import { planningWindow } from '../state/meteor-plan.ts';
import { eyeRatesOf } from '../state/meteors.ts';
import { jumpTo, setTime, useScene } from '../state/store.ts';
import { nearestMinute } from './format.ts';
import { Icon } from './icons.tsx';
import { PlanTrack } from './plan-track.tsx';
import { skyMarks } from './sky-marks.ts';
import { Timeline } from './timeline.tsx';

const SPEEDS = [
  { rate: 60, label: '1 分/秒' },
  { rate: 600, label: '10 分/秒' },
  { rate: 3600, label: '1 时/秒' },
];
/** 时间轴每 10 分钟一个采样 */
const SAMPLES = 145;
const NO_METEORS: Rate[] = [];

/** 选择日期与时刻、播放，以及当晚的昏影与月亮概况。 */
export function TimeDock() {
  const timeMs = useScene((s) => s.timeMs);
  const rate = useScene((s) => s.rate);
  const place = useScene((s) => s.place);
  const elevationM = useScene((s) => s.terrain.elevationM);
  const outlook = useScene((s) => s.terrain.outlook);
  const [speed, setSpeed] = useState(SPEEDS[1].rate);

  const timeZone = useMemo(() => timeZoneAt(place.latitude, place.longitude), [place]);
  const noon = nightStart(timeMs, timeZone);
  const night = useMemo(() => {
    const site = siteOf({ place, terrain: { elevationM, outlook } });
    return {
      altitudes: sampleAltitudes(noon, site, SAMPLES),
      events: nightEvents(noon, site),
      moonFraction: illuminatedFraction(computeBody('Moon', noon + DAY_MS / 2, site)),
    };
  }, [noon, place, elevationM, outlook]);

  const stations = useScene((s) => s.stations.items);
  const marks = useMemo(
    () => skyMarks(noon, siteOf({ place, terrain: { elevationM, outlook } }), stations),
    [noon, place, elevationM, outlook, stations],
  );

  const forecast = useScene((s) => (s.layers.weather ? s.forecast.items : null));
  const clouds = useMemo(
    () =>
      Array.from({ length: 25 }, (_, hour) => {
        const weather = forecast && weatherAt(forecast, noon + (hour / 24) * DAY_MS);
        return weather && totalCover(weather.cover);
      }),
    [forecast, noon],
  );

  const meteors = useScene((s) => (s.layers.meteors ? eyeRatesOf(s) : NO_METEORS));
  // 规划流星雨时只看这一夜，留出更多宽度编辑计划
  const range = useScene((s) => (s.framing ? planningWindow(s) : null));

  // 跟随真实时间时舍去秒数，与设备上的时钟一致
  const wall = (rate === 1 ? toWallClock : nearestMinute)(timeMs, timeZone);
  const change = (part: Partial<typeof wall>) => {
    const next = fromWallClock({ ...wall, ...part }, timeZone);
    if (!Number.isNaN(next)) useScene.setState({ timeMs: next, rate: 0 });
  };
  const shiftDay = (days: number) => {
    const date = new Date(Date.parse(`${wall.date}T00:00Z`) + days * DAY_MS);
    change({ date: date.toISOString().slice(0, 10) });
  };
  const playing = rate !== 0;

  return (
    <section className="dock" aria-label="时间">
      <div className="time-row">
        <div className="group">
          <button
            type="button"
            className="icon-button"
            aria-label="前一天"
            onClick={() => shiftDay(-1)}
          >
            <Icon name="previous" />
          </button>
          <input
            type="date"
            aria-label="日期"
            value={wall.date}
            onChange={(event) => event.target.value && change({ date: event.target.value })}
          />
          <button
            type="button"
            className="icon-button"
            aria-label="后一天"
            onClick={() => shiftDay(1)}
          >
            <Icon name="next" />
          </button>
        </div>
        <div className="group clock">
          <input
            type="time"
            aria-label="时刻"
            value={wall.time}
            onChange={(event) => event.target.value && change({ time: event.target.value })}
          />
          <small title={timeZone}>{formatOffset(timeMs, timeZone)}</small>
        </div>
        <div className="group">
          <button
            type="button"
            className="button"
            aria-pressed={rate === 1}
            onClick={() => useScene.setState({ timeMs: Date.now(), rate: 1 })}
          >
            现在
          </button>
          <button
            type="button"
            className="icon-button play"
            aria-label={playing ? '暂停' : '播放'}
            title="播放或暂停（空格键）"
            onClick={() => useScene.setState({ rate: playing ? 0 : speed })}
          >
            {playing ? <Icon name="pause" /> : <Icon name="play" />}
          </button>
          <select
            aria-label="播放速度"
            value={speed}
            onChange={(event) => {
              const next = Number(event.target.value);
              setSpeed(next);
              if (rate > 1) useScene.setState({ rate: next });
            }}
          >
            {SPEEDS.map(({ rate, label }) => (
              <option key={rate} value={rate}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <Timeline
        startMs={noon}
        range={range}
        timeMs={timeMs}
        timeZone={timeZone}
        {...night}
        clouds={clouds}
        meteors={meteors}
        marks={marks}
        onVisit={({ peakMs, object }) => {
          jumpTo(peakMs);
          useScene.setState({ selection: object });
        }}
        onChange={(next) => {
          if (rate !== 0) useScene.setState({ rate: 0 });
          setTime(next);
        }}
      >
        {range && <PlanTrack range={range} />}
      </Timeline>
    </section>
  );
}
