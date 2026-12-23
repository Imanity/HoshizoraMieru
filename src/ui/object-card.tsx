import { useMemo } from 'react';
import { constellationAt } from '../core/astro/constellations.ts';
import { findPassage, type Passage } from '../core/astro/passage.ts';
import type { SkyObject } from '../core/astro/sky-object.ts';
import { RAD } from '../core/math/vec3.ts';
import { skylineAltitude } from '../core/terrain/skyline.ts';
import { timeZoneAt, toWallClock } from '../core/time/zone.ts';
import { apparentPosition, flyToObject, setTime, siteOf, useScene } from '../state/scene.ts';
import { formatAzimuth, formatDegrees, formatMagnitude } from './format.ts';
import { Icon } from './icons.tsx';
import { visibilityOf } from './targets.ts';

const MINUTE_MS = 60_000;
/** 升落时刻每隔这么久重算一次，播放时不必逐帧计算 */
const REFRESH_MS = 10 * MINUTE_MS;

export function ObjectCard() {
  const selection = useScene((s) => s.selection);
  return selection && <Card object={selection} />;
}

function Card({ object }: { object: SkyObject }) {
  const place = useScene((s) => s.place);
  const terrain = useScene((s) => s.terrain);
  const timeMs = useScene((s) => s.timeMs);
  const now = visibilityOf({ place, terrain, timeMs }, object);
  const constellation = constellationAt(now.direction);
  const facts = [
    object.kind,
    constellation,
    now.magnitude !== null && formatMagnitude(now.magnitude),
    now.distanceAu !== null && formatDistance(now.distanceAu),
  ];
  return (
    <section className="panel object-card" aria-label={`${object.names[0]}的信息`}>
      <h2>{object.names[0]}</h2>
      <p className="message">{facts.filter(Boolean).join(' · ')}</p>
      {object.names.length > 1 && (
        <p className="message aliases">{object.names.slice(1, 5).join(' · ')}</p>
      )}
      <p className="position">
        <span>
          <small>高度</small>
          {formatDegrees(now.altitude)}
        </span>
        <span>
          <small>方位</small>
          {formatAzimuth(now.azimuth)}
        </span>
      </p>
      <PassageChart object={object} />
      {object.kind === '彗星' && (
        <p className="message">亮度为 MPC 预测值，常有一两等的偏差；彗尾形状为示意。</p>
      )}
      {object.kind === '流星雨辐射点' && (
        <p className="message">流星看似从这里向四周散开；此处没有可见的天体。</p>
      )}
      <div className="card-actions">
        <button type="button" className="button" onClick={() => flyToObject(object)}>
          对准并放大
        </button>
      </div>
      <button
        type="button"
        className="icon-button close"
        aria-label="关闭"
        onClick={() => useScene.setState({ selection: null })}
      >
        <Icon name="close" />
      </button>
    </section>
  );
}

const KM_PER_AU = 149_597_870.7;

/** 月亮用万公里，其余用天文单位 */
const formatDistance = (au: number) =>
  au < 0.05 ? `${((au * KM_PER_AU) / 1e4).toFixed(1)} 万 km` : `${au.toFixed(2)} AU`;

const [WIDTH, HEIGHT] = [240, 72];
const SAMPLES = 60;

/** 升起到落下之间的高度曲线与同方位的山脊，以及各时刻。点击时刻可跳转。 */
function PassageChart({ object }: { object: SkyObject }) {
  const place = useScene((s) => s.place);
  const terrain = useScene((s) => s.terrain);
  const timeMs = useScene((s) => s.timeMs);
  const slot = Math.floor(timeMs / REFRESH_MS);
  const { passage, from, to, path, ridge } = useMemo(() => {
    const time = slot * REFRESH_MS;
    const moment = { place, terrain, timeMs: time };
    const passage = findPassage(object, time, siteOf(moment), terrain.skyline);
    // 恒显或恒隐的天体画出中天前后各 12 小时
    const from = passage.rise ?? passage.transit - 12 * 60 * MINUTE_MS;
    const to = passage.set ?? passage.transit + 12 * 60 * MINUTE_MS;
    const samples = Array.from({ length: SAMPLES + 1 }, (_, i) => {
      const at = from + (i / SAMPLES) * (to - from);
      const { direction } = object.sight(at, siteOf(moment));
      const [azimuth, altitude] = apparentPosition({ ...moment, timeMs: at }, direction);
      return { altitude, ridge: terrain.skyline ? skylineAltitude(terrain.skyline, azimuth) : 0 };
    });
    const top = Math.max(20 * RAD, ...samples.map(({ altitude }) => altitude));
    const line = (altitudes: number[]) =>
      altitudes
        .map((altitude, i) => {
          const y = HEIGHT * (1 - Math.max(0, altitude) / (1.08 * top));
          return `${((i / SAMPLES) * WIDTH).toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' L');
    return {
      passage,
      from,
      to,
      path: line(samples.map(({ altitude }) => altitude)),
      ridge: line(samples.map((sample) => sample.ridge)),
    };
  }, [object, place, terrain, slot]);
  const timeZone = useMemo(() => timeZoneAt(place.latitude, place.longitude), [place]);

  if (passage.highest < 0) return <p className="message">在此机位永不升起</p>;
  const now = (timeMs - from) / (to - from);
  return (
    <div className="passage">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
        <path d={`M${path}`} className="passage-path" />
        <path d={`M0,${HEIGHT} L${ridge} L${WIDTH},${HEIGHT} Z`} className="passage-ridge" />
        <path d={`M${path}`} className="passage-path" opacity={0.3} />
        {now >= 0 && now <= 1 && (
          <line x1={now * WIDTH} x2={now * WIDTH} y1={0} y2={HEIGHT} className="passage-now" />
        )}
      </svg>
      <PassageTimes passage={passage} timeZone={timeZone} timeMs={timeMs} />
      {passage.rise === null && <p className="message">在此机位永不落下</p>}
    </div>
  );
}

/** 山脊参差时，低空天体可能几度隐现 */
function describeClear(
  spans: NonNullable<Passage['clear']>,
  neverSets: boolean,
  clock: (timeMs: number) => string,
) {
  if (spans.length === 0) return '全程被山遮挡';
  if (neverSets && spans[0][1] - spans[0][0] > 23.9 * 60 * MINUTE_MS) return '始终不被山遮挡';
  return `实际地形上可见 ${spans.map((span) => span.map(clock).join('—')).join('，')}`;
}

function PassageTimes(props: { passage: Passage; timeZone: string; timeMs: number }) {
  const { passage, timeZone, timeMs } = props;
  const { rise, transit, set, clear, highest } = passage;
  const events: { label: string; time: number | null; note?: string }[] = [
    { label: '升起', time: rise },
    { label: '中天', time: transit, note: `高 ${formatDegrees(highest, 0)}` },
    { label: '落下', time: set },
  ];
  const today = toWallClock(timeMs, timeZone).date;
  const clock = (time: number) => {
    const { date, time: text } = toWallClock(Math.round(time / MINUTE_MS) * MINUTE_MS, timeZone);
    const days = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
    return `${days === 0 ? '' : days > 0 ? '次日 ' : '昨日 '}${text}`;
  };
  const jump = (time: number) => {
    useScene.setState({ rate: 0 });
    setTime(time);
  };
  return (
    <>
      <div className="passage-times">
        {events.map(
          ({ label, time, note }) =>
            time !== null && (
              <button key={label} type="button" onClick={() => jump(time)}>
                <small>
                  {label} {note}
                </small>
                {clock(time)}
              </button>
            ),
        )}
      </div>
      <p className="message">{clear && describeClear(clear, rise === null, clock)}</p>
    </>
  );
}
