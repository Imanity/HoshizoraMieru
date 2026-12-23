import { useMemo } from 'react';
import { DAY_MS, type NightEvents } from '../core/astro/night.ts';
import { RAD } from '../core/math/vec3.ts';
import { SAMPLE_MS } from '../core/meteors/night.ts';
import { busiest, type Rate } from '../core/meteors/rates.ts';
import { toWallClock } from '../core/time/zone.ts';

/** 太阳高度（度）对应的时间轴底色，由夜到昼 */
const SKY_COLORS: [altitude: number, color: string][] = [
  [-18, '#070b18'],
  [-12, '#121c3d'],
  [-6, '#2f3f75'],
  [-0.8, '#c4785a'],
  [4, '#5a7ba6'],
  [20, '#6a90bd'],
];
const WIDTH = 1440;
const HEIGHT = 100;
const MINUTE_MS = 60_000;

/** 相邻的两个标签分别向两侧展开，避免重叠 */
const EVENTS: { key: keyof NightEvents; label: string; align: 'before' | 'after' }[] = [
  { key: 'sunset', label: '日落', align: 'before' },
  { key: 'dusk', label: '天黑', align: 'after' },
  { key: 'dawn', label: '天亮', align: 'before' },
  { key: 'sunrise', label: '日出', align: 'after' },
];

interface TimelineProps {
  /** 当地正午，UTC 毫秒；时间轴覆盖其后 24 小时 */
  startMs: number;
  timeMs: number;
  timeZone: string;
  altitudes: { sun: number[]; moon: number[] };
  events: NightEvents;
  moonFraction: number;
  /** 每小时的总云量，0–1；没有预报处为 null */
  clouds: (number | null)[];
  /** 目视流星率；不显示时为空 */
  meteors: Rate[];
  onChange: (timeMs: number) => void;
}

/** 从正午到次日正午的时间轴：底色为昼夜与晨昏，曲线为月亮高度。 */
export function Timeline(props: TimelineProps) {
  const { startMs, timeMs, timeZone, altitudes, events, moonFraction, clouds, meteors, onChange } =
    props;
  const position = (time: number) => ((time - startMs) / DAY_MS) * 100;
  const clock = (time: number) => toWallClock(time, timeZone).time;
  const best = busiest(meteors);
  const minute = Math.floor((timeMs - startMs) / MINUTE_MS);

  return (
    <div className="timeline">
      <div className="track">
        <NightSky altitudes={altitudes} moonFraction={moonFraction} />
        <CloudBand clouds={clouds} />
        <MeteorCurve startMs={startMs} meteors={meteors} />
        {Array.from({ length: 11 }, (_, i) => startMs + ((i + 1) / 12) * DAY_MS).map((time) => (
          <span key={time} className="hour" style={{ left: `${position(time)}%` }}>
            {clock(time).slice(0, 2)}
          </span>
        ))}
        <span className="cursor" style={{ left: `${position(timeMs)}%` }} />
        <input
          type="range"
          aria-label="拖动选择时刻"
          aria-valuetext={clock(timeMs)}
          min={0}
          max={1440}
          value={minute}
          onChange={(event) => onChange(startMs + event.target.valueAsNumber * MINUTE_MS)}
        />
      </div>
      <div className="events">
        {EVENTS.map(({ key, label, align }) => {
          const time = events[key];
          return (
            time !== null && (
              <button
                key={key}
                type="button"
                data-align={align}
                style={{ left: `${position(time)}%` }}
                title={key === 'dusk' || key === 'dawn' ? '太阳位于地平线下 18°' : undefined}
                onClick={() => onChange(time)}
              >
                {label} {clock(time)}
              </button>
            )
          );
        })}
      </div>
      <p className="moon-summary">
        月面 {Math.round(moonFraction * 100)}%
        {events.moonrise !== null && ` · 月出 ${clock(events.moonrise)}`}
        {events.moonset !== null && ` · 月落 ${clock(events.moonset)}`}
        {events.dusk === null && ' · 整夜没有完全天黑'}
        {clouds.some((cover) => cover !== null) && ' · 云量为预报，云形为示意'}
        {best && ` · 流星最多每小时约 ${Math.round(best.perHour)} 颗（${clock(best.timeMs)}）`}
      </p>
    </div>
  );
}

/** 底部的细条，越亮云越多 */
function CloudBand({ clouds }: Pick<TimelineProps, 'clouds'>) {
  if (clouds.every((cover) => cover === null)) return null;
  const stops = clouds.map((cover) => `rgb(222 230 246 / ${(cover ?? 0) * 0.85})`);
  return (
    <span
      className="cloud-band"
      title="预报的总云量，越亮云越多"
      style={{ background: `linear-gradient(90deg, ${stops.join(', ')})` }}
    />
  );
}

/** 每小时少于此数时，曲线不再放大 */
const FEWEST_METEORS = 20;

/** 整晚的流星率；辐射点落下或天亮时中断 */
function MeteorCurve({ startMs, meteors }: Pick<TimelineProps, 'startMs' | 'meteors'>) {
  const scale = Math.max(FEWEST_METEORS, busiest(meteors)?.perHour ?? 0);
  const path = meteors.map(({ timeMs, perHour }, i) => {
    const joined = i > 0 && timeMs - meteors[i - 1].timeMs <= SAMPLE_MS;
    const x = ((timeMs - startMs) / DAY_MS) * WIDTH;
    return `${joined ? 'L' : 'M'}${x.toFixed(1)},${(HEIGHT * (0.95 - (0.6 * perHour) / scale)).toFixed(1)}`;
  });
  if (path.length === 0) return null;
  return (
    <svg
      className="meteor-curve"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={path.join(' ')} />
    </svg>
  );
}

function NightSky({ altitudes, moonFraction }: Pick<TimelineProps, 'altitudes' | 'moonFraction'>) {
  const { stops, moonPath } = useMemo(() => {
    const last = altitudes.sun.length - 1;
    const points = altitudes.moon.map((altitude, i) => {
      const y = HEIGHT * (1 - Math.max(0, altitude) / (Math.PI / 2));
      return `${((i / last) * WIDTH).toFixed(1)},${y.toFixed(1)}`;
    });
    return {
      stops: altitudes.sun.map((altitude, i) => ({
        offset: i / last,
        color: skyColor(altitude / RAD),
      })),
      moonPath: `M0,${HEIGHT} L${points.join(' ')} L${WIDTH},${HEIGHT} Z`,
    };
  }, [altitudes]);

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="night-sky">
          {stops.map(({ offset, color }) => (
            <stop key={offset} offset={offset} stopColor={color} />
          ))}
        </linearGradient>
      </defs>
      <rect width={WIDTH} height={HEIGHT} fill="url(#night-sky)" />
      <path d={moonPath} fill="#fff4d6" fillOpacity={0.06 + 0.24 * moonFraction} />
    </svg>
  );
}

function skyColor(altitude: number) {
  const above = SKY_COLORS.findIndex(([limit]) => altitude < limit);
  if (above === 0) return SKY_COLORS[0][1];
  if (above < 0) return SKY_COLORS[SKY_COLORS.length - 1][1];
  const [[low, from], [high, to]] = [SKY_COLORS[above - 1], SKY_COLORS[above]];
  const share = Math.round(((altitude - low) / (high - low)) * 100);
  return `color-mix(in oklab, ${to} ${share}%, ${from})`;
}
