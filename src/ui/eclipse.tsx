import {
  type Eclipse,
  earthShadowAt,
  eclipsesFrom,
  solarMagnitude,
  umbralMagnitude,
} from 'keshiki-engine/core/astro/eclipse';
import { computeBody } from 'keshiki-engine/core/astro/ephemeris';
import type { Site } from 'keshiki-engine/core/astro/horizontal';
import { DAY_MS } from 'keshiki-engine/core/astro/night';
import { siteOf } from 'keshiki-engine/state/scene';
import { useMemo } from 'react';
import { jumpTo, useScene } from '../state/store.ts';
import { useRelativeClock } from './wall-clock.ts';

/** 每隔这么久重算一次，播放时不必逐帧计算 */
const REFRESH_MS = 10 * 60_000;

function caveatOf({ body, kind }: Eclipse) {
  if (body === 'Moon') return '地影中的明暗按无云、无火山灰的大气计算，实际每次不同。';
  return kind === '日全食'
    ? '日冕的形状与亮度取平均值，实际每次不同。全食阶段以外须使用专用滤镜。'
    : '全程须使用专用滤镜。';
}

/** 此刻的食分；没有食时不大于 0 */
const magnitudeAt = (body: Eclipse['body'], timeMs: number, site: Site) =>
  body === 'Sun'
    ? solarMagnitude(computeBody('Sun', timeMs, site), computeBody('Moon', timeMs, site))
    : umbralMagnitude(earthShadowAt(timeMs));

const isNear = ({ peakMs }: Eclipse, timeMs: number) => Math.abs(peakMs - timeMs) < DAY_MS / 2;

/** 肉眼几乎看不出的半影月食只在当天列出 */
function nextOf(body: Eclipse['body'], fromMs: number, site: Site) {
  for (const eclipse of eclipsesFrom(body, fromMs, site))
    if (eclipse.magnitude > 0 || isNear(eclipse, fromMs)) return eclipse;
  return null;
}

/** 例如 日全食，食分 1.03；半影月食没有进入本影 */
const describe = ({ kind, magnitude }: Eclipse) =>
  magnitude > 0 ? `${kind}，食分 ${magnitude.toFixed(2)}` : kind;

/** 正在进行或下一次看得到的日食、月食；临近时列出各阶段。点击时刻可跳转。 */
export function NextEclipse({ body }: { body: Eclipse['body'] }) {
  const place = useScene((s) => s.place);
  const terrain = useScene((s) => s.terrain);
  const timeMs = useScene((s) => s.timeMs);
  const clock = useRelativeClock();
  const site = useMemo(() => siteOf({ place, terrain }), [place, terrain]);
  const slot = Math.floor(timeMs / REFRESH_MS);
  const eclipse = useMemo(() => nextOf(body, slot * REFRESH_MS, site), [body, slot, site]);
  if (!eclipse) return null;
  if (!isNear(eclipse, timeMs))
    return (
      <p className="message">
        下次可见{describe(eclipse)}：
        <button type="button" className="text-button" onClick={() => jumpTo(eclipse.peakMs)}>
          {clock(eclipse.peakMs)}
        </button>
      </p>
    );
  const now = magnitudeAt(body, timeMs, site);
  return (
    <>
      <p className="message">
        {describe(eclipse)}
        {now > 0 && `；此刻 ${now.toFixed(2)}`}
      </p>
      <ol className="crossings" aria-label={`${eclipse.kind}的各阶段`}>
        {eclipse.contacts.map(({ name, timeMs: at, risen }) => (
          <li key={name}>
            <button type="button" onClick={() => jumpTo(at)}>
              <time>{clock(at)}</time>
              {name}
              {!risen && '（在地平线下）'}
            </button>
          </li>
        ))}
      </ol>
      <p className="message">{caveatOf(eclipse)}</p>
    </>
  );
}
