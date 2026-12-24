import { findPassage, type Passage, SIDEREAL_DAY_MS } from 'keshiki-engine/core/astro/passage';
import type { SkyObject } from 'keshiki-engine/core/astro/sky-object';
import {
  type Contact,
  contactAt,
  obstacleAt,
  type Tower,
} from 'keshiki-engine/core/buildings/obstacles';
import { RAD } from 'keshiki-engine/core/math/vec3';
import { timeZoneAt, toWallClock } from 'keshiki-engine/core/time/zone';
import { apparentPosition, siteOf, townscapeOf } from 'keshiki-engine/state/scene';
import { useMemo, useState } from 'react';
import { setTime, useScene } from '../state/store.ts';
import { formatDegrees } from './format.ts';

const MINUTE_MS = 60_000;
/** 升落时刻每隔这么久重算一次，播放时不必逐帧计算 */
const REFRESH_MS = 10 * MINUTE_MS;
const [WIDTH, HEIGHT] = [240, 72];
/** 约每 3 分钟一处，高楼才不会漏掉 */
const SAMPLES = 240;
/** 楼群之间一闪而过的空隙不列出 */
const BRIEFEST_MS = MINUTE_MS;
/** 先列出最初与最后的几次，其余点开再看 */
const SHOWN_AT_EACH_END = 2;

/** 露出或隐没的一刻，以及越过的是什么 */
interface Crossing extends Contact {
  timeMs: number;
  appears: boolean;
}

/** 可见时段的两端各越过了什么 */
function crossingsOf(
  { clear, transit }: Passage,
  contact: (timeMs: number, outward: -1 | 1) => Contact,
): Crossing[] {
  const spans = (clear ?? []).filter(([from, to]) => to - from >= BRIEFEST_MS);
  return (
    spans
      .flatMap(([from, to]) => [
        { timeMs: from, appears: true, ...contact(from, -1) },
        { timeMs: to, appears: false, ...contact(to, 1) },
      ])
      // 恒显的天体只算到中天前后各半天，那里没有越过任何东西
      .filter(({ timeMs }) => Math.abs(timeMs - transit) < SIDEREAL_DAY_MS / 2 - BRIEFEST_MS)
  );
}

/** 升起到落下之间的高度曲线与同方位的山脊、建筑，以及各时刻。点击时刻可跳转。 */
export function PassageChart({ object }: { object: SkyObject }) {
  const place = useScene((s) => s.place);
  const terrain = useScene((s) => s.terrain);
  const timeMs = useScene((s) => s.timeMs);
  const townscape = useScene(townscapeOf);
  const slot = Math.floor(timeMs / REFRESH_MS);
  const { passage, crossings, from, to, path, ridge, towers } = useMemo(() => {
    const time = slot * REFRESH_MS;
    const { skyline } = terrain;
    const site = siteOf({ place, terrain });
    const positionAt = (at: number) =>
      apparentPosition({ place, terrain, timeMs: at }, object.sight(at, site).direction);
    const obstacle = (azimuth: number) => obstacleAt(skyline, townscape, azimuth);
    const passage = findPassage(
      object,
      time,
      site,
      skyline && ((azimuth) => obstacle(azimuth).altitude),
    );
    const crossings = crossingsOf(passage, (at, outward) =>
      contactAt(at, outward, (moment) => positionAt(moment)[0], obstacle),
    );
    // 恒显或恒隐的天体画出中天前后各 12 小时
    const from = passage.rise ?? passage.transit - 12 * 60 * MINUTE_MS;
    const to = passage.set ?? passage.transit + 12 * 60 * MINUTE_MS;
    const samples = Array.from({ length: SAMPLES + 1 }, (_, i) => {
      const [azimuth, altitude] = positionAt(from + (i / SAMPLES) * (to - from));
      return {
        altitude,
        ridge: obstacleAt(skyline, null, azimuth).altitude,
        tower: obstacle(azimuth).altitude,
      };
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
      crossings,
      from,
      to,
      path: line(samples.map(({ altitude }) => altitude)),
      ridge: line(samples.map((sample) => sample.ridge)),
      towers: townscape && line(samples.map((sample) => sample.tower)),
    };
  }, [object, place, terrain, townscape, slot]);
  const timeZone = useMemo(() => timeZoneAt(place.latitude, place.longitude), [place]);

  if (passage.highest < 0) return <p className="message">在此机位永不升起</p>;
  const now = (timeMs - from) / (to - from);
  const filled = (outline: string) => `M0,${HEIGHT} L${outline} L${WIDTH},${HEIGHT} Z`;
  return (
    <div className="passage">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
        <path d={`M${path}`} className="passage-path" />
        {towers && <path d={filled(towers)} className="passage-towers" />}
        <path d={filled(ridge)} className="passage-ridge" />
        <path d={`M${path}`} className="passage-path" opacity={0.3} />
        {now >= 0 && now <= 1 && (
          <line x1={now * WIDTH} x2={now * WIDTH} y1={0} y2={HEIGHT} className="passage-now" />
        )}
      </svg>
      <PassageTimes {...{ passage, crossings, timeZone, timeMs }} />
      {passage.rise === null && <p className="message">在此机位永不落下</p>}
    </div>
  );
}

const describeTower = ({ name, heightM, guessed }: Tower) =>
  `${name ?? '一栋楼'}（${guessed ? '估计 ' : ''}${Math.round(heightM)} m）`;

function describeCrossing({ building, overTop, appears }: Crossing) {
  if (!building) return appears ? '越过山脊' : '没入山脊';
  const edge = `${describeTower(building)}${overTop ? '顶端' : '侧面'}`;
  return appears ? `从${edge}露出` : `没入${edge}`;
}

interface TimesProps {
  passage: Passage;
  crossings: Crossing[];
  timeZone: string;
  timeMs: number;
}

function PassageTimes({ passage, crossings, timeZone, timeMs }: TimesProps) {
  const { rise, transit, set, highest } = passage;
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
  return (
    <>
      <div className="passage-times">
        {events.map(
          ({ label, time, note }) =>
            time !== null && (
              <button key={label} type="button" onClick={() => jumpTo(time)}>
                <small>
                  {label} {note}
                </small>
                {clock(time)}
              </button>
            ),
        )}
      </div>
      <Obstructions {...{ passage, crossings, clock }} />
    </>
  );
}

function jumpTo(time: number) {
  useScene.setState({ rate: 0 });
  setTime(time);
}

/** 何时被山与建筑遮挡 */
function Obstructions(props: Pick<TimesProps, 'passage' | 'crossings'> & { clock: Clock }) {
  const { passage, crossings, clock } = props;
  const [expanded, setExpanded] = useState(false);
  if (!passage.clear) return null;
  if (crossings.length === 0)
    return (
      <p className="message">
        {passage.clear.length === 0 ? '全程被山或建筑遮挡' : '始终不被遮挡'}
      </p>
    );
  if (crossings.every(({ building }) => !building))
    return <p className="message">实际地形上可见 {describeSpans(crossings, clock)}</p>;
  const hidden = expanded ? 0 : Math.max(0, crossings.length - 2 * SHOWN_AT_EACH_END);
  const shown =
    hidden > 0
      ? [...crossings.slice(0, SHOWN_AT_EACH_END), ...crossings.slice(-SHOWN_AT_EACH_END)]
      : crossings;
  return (
    <ol className="crossings" aria-label="被山与建筑遮挡的时刻">
      {shown.flatMap((crossing, i) => [
        hidden > 0 && i === SHOWN_AT_EACH_END && (
          <li key="more">
            <button type="button" onClick={() => setExpanded(true)}>
              其间还有 {hidden} 次隐现
            </button>
          </li>
        ),
        <li key={crossing.timeMs}>
          <button type="button" onClick={() => jumpTo(crossing.timeMs)}>
            <time>{clock(crossing.timeMs)}</time>
            {describeCrossing(crossing)}
          </button>
        </li>,
      ])}
    </ol>
  );
}

type Clock = (timeMs: number) => string;

/** 山脊参差时，低空天体可能几度隐现 */
const describeSpans = (crossings: Crossing[], clock: Clock) =>
  crossings
    .map(({ timeMs, appears }, i) => {
      if (!appears) return clock(timeMs) + (i < crossings.length - 1 ? '，' : '');
      return `${clock(timeMs)}—`;
    })
    .join('');
