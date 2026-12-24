import { DAY_MS, type NightEvents } from 'keshiki-engine/core/astro/night';
import type { Span } from 'keshiki-engine/core/astro/passage';
import { RAD } from 'keshiki-engine/core/math/vec3';
import { SAMPLE_MS } from 'keshiki-engine/core/meteors/night';
import { busiest, type Rate } from 'keshiki-engine/core/meteors/rates';
import { toWallClock } from 'keshiki-engine/core/time/zone';
import { type ReactNode, useMemo } from 'react';
import type { SkyMark } from './sky-marks.ts';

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
const HOUR_MS = 3_600_000;

const EVENTS: { key: keyof NightEvents; label: string }[] = [
  { key: 'sunset', label: '日落' },
  { key: 'dusk', label: '天黑' },
  { key: 'dawn', label: '天亮' },
  { key: 'sunrise', label: '日出' },
];

interface TimelineProps {
  /** 当地正午，UTC 毫秒；各项数据覆盖其后 24 小时 */
  startMs: number;
  /** 只显示其中一段；null 为全部 */
  range: Span | null;
  timeMs: number;
  timeZone: string;
  altitudes: { sun: number[]; moon: number[] };
  events: NightEvents;
  moonFraction: number;
  /** 每小时的总云量，0–1；没有预报处为 null */
  clouds: (number | null)[];
  /** 目视流星率；不显示时为空 */
  meteors: Rate[];
  marks: SkyMark[];
  onChange: (timeMs: number) => void;
  /** 点击一段天象 */
  onVisit: (mark: SkyMark) => void;
  /** 与时间轴对齐的附加内容 */
  children?: ReactNode;
}

/** 时刻在时间轴上的位置，占宽度的百分比 */
export const positionIn = ([from, to]: Span, timeMs: number) =>
  ((timeMs - from) / (to - from)) * 100;

/** 从正午到次日正午，或其中一段的时间轴：底色为昼夜与晨昏，曲线为月亮高度。 */
export function Timeline(props: TimelineProps) {
  const { startMs, timeMs, timeZone, altitudes, events, moonFraction, clouds, meteors, onChange } =
    props;
  const range: Span = props.range ?? [startMs, startMs + DAY_MS];
  const position = (time: number) => positionIn(range, time);
  const isShown = (time: number) => time >= range[0] && time <= range[1];
  const clock = (time: number) =>
    toWallClock(Math.round(time / MINUTE_MS) * MINUTE_MS, timeZone).time;
  const best = busiest(meteors);
  const minuteOf = (time: number) => Math.floor((time - startMs) / MINUTE_MS);
  // 以正午为起点，图形按同一坐标绘制，再裁出要显示的一段
  const [left, right] = range.map((time) => ((time - startMs) / DAY_MS) * WIDTH);
  const viewBox = `${left} 0 ${right - left} ${HEIGHT}`;
  const hourStep = props.range ? 1 : 2;
  const hours = Array.from(
    { length: 24 / hourStep - 1 },
    (_, i) => startMs + (i + 1) * hourStep * HOUR_MS,
  );

  return (
    <div className="timeline" data-zoomed={props.range !== null}>
      <div className="track">
        <NightSky altitudes={altitudes} moonFraction={moonFraction} viewBox={viewBox} />
        <CloudBand clouds={clouds} position={(hour) => position(startMs + hour * HOUR_MS)} />
        <MeteorCurve startMs={startMs} meteors={meteors} viewBox={viewBox} />
        {hours.filter(isShown).map((time) => (
          <span key={time} className="hour" style={{ left: `${position(time)}%` }}>
            {clock(time).slice(0, 2)}
          </span>
        ))}
        {isShown(timeMs) && <span className="cursor" style={{ left: `${position(timeMs)}%` }} />}
        <input
          type="range"
          aria-label="拖动选择时刻"
          aria-valuetext={clock(timeMs)}
          min={minuteOf(range[0])}
          max={minuteOf(range[1])}
          value={minuteOf(timeMs)}
          onChange={(event) => onChange(startMs + event.target.valueAsNumber * MINUTE_MS)}
        />
        {props.marks
          .filter(({ span: [from, to] }) => to > range[0] && from < range[1])
          .map((mark) => {
            const title = `${mark.name} ${clock(mark.peakMs)}，${mark.detail}`;
            const [start, end] = mark.span.map((time) =>
              Math.min(100, Math.max(0, position(time))),
            );
            return (
              <button
                key={mark.span[0]}
                type="button"
                className="sky-mark"
                data-kind={mark.kind}
                style={{ left: `${start}%`, width: `${end - start}%` }}
                title={title}
                aria-label={title}
                onClick={() => props.onVisit(mark)}
              >
                {mark.kind === 'eclipse' && mark.name}
              </button>
            );
          })}
      </div>
      {props.children}
      <div className="events">
        {EVENTS.map(({ key, label }) => {
          const time = events[key];
          return (
            time !== null &&
            isShown(time) && (
              <button
                key={key}
                type="button"
                data-event={key}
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
        {props.marks
          .filter(({ kind }) => kind === 'eclipse')
          .map(({ name, peakMs }) => ` · ${name}，${clock(peakMs)} 食甚`)}
        {clouds.some((cover) => cover !== null) && ' · 云量为预报，云形为示意'}
        {best && ` · 流星最多每小时约 ${Math.round(best.perHour)} 颗（${clock(best.timeMs)}）`}
      </p>
    </div>
  );
}

/** 底部的细条，越亮云越多 */
function CloudBand({
  clouds,
  position,
}: Pick<TimelineProps, 'clouds'> & { position(hour: number): number }) {
  if (clouds.every((cover) => cover === null)) return null;
  const stops = clouds.map(
    (cover, hour) => `rgb(222 230 246 / ${(cover ?? 0) * 0.85}) ${position(hour)}%`,
  );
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
function MeteorCurve({
  startMs,
  meteors,
  viewBox,
}: Pick<TimelineProps, 'startMs' | 'meteors'> & { viewBox: string }) {
  const scale = Math.max(FEWEST_METEORS, busiest(meteors)?.perHour ?? 0);
  const path = meteors.map(({ timeMs, perHour }, i) => {
    const joined = i > 0 && timeMs - meteors[i - 1].timeMs <= SAMPLE_MS;
    const x = ((timeMs - startMs) / DAY_MS) * WIDTH;
    return `${joined ? 'L' : 'M'}${x.toFixed(1)},${(HEIGHT * (0.95 - (0.6 * perHour) / scale)).toFixed(1)}`;
  });
  if (path.length === 0) return null;
  return (
    <svg className="meteor-curve" viewBox={viewBox} preserveAspectRatio="none" aria-hidden="true">
      <path d={path.join(' ')} />
    </svg>
  );
}

function NightSky({
  altitudes,
  moonFraction,
  viewBox,
}: Pick<TimelineProps, 'altitudes' | 'moonFraction'> & { viewBox: string }) {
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
    <svg viewBox={viewBox} preserveAspectRatio="none" aria-hidden="true">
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
