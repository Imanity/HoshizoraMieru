import { REGION_RADIUS_M, type SnowPattern } from 'keshiki-engine/core/terrain/snow-line';
import { SNOW_CREDIT, SNOW_DEPTH_CREDIT } from 'keshiki-engine/data/credits';
import type { Snow } from 'keshiki-engine/data/snow';
import { freshSnowOf, isBeyondForecast } from 'keshiki-engine/state/weather';
import { useScene } from '../state/store.ts';
import { formatDates, formatElevation, formatPercent } from './format.ts';
import { freshSnowOnGround, highestGroundM } from './fresh-snow.ts';

const AROUND = `方圆 ${REGION_RADIUS_M / 1000} km 内`;

/** 雪线与所依据的影像。推算与往年的内容必须注明。 */
export function SnowReport() {
  const { status, items } = useScene((s) => s.snow);
  const hasTerrain = useScene((s) => s.terrain.status !== 'unavailable');
  if (!hasTerrain) return null;
  if (status === 'unavailable') return <p className="message">积雪未能载入，地面按没有雪显示。</p>;
  if (!items)
    return (
      <p className="message">
        {status === 'loading'
          ? '正在由卫星影像查找积雪…'
          : '这段时间没有可用的卫星影像，地面按没有雪显示。'}
      </p>
    );
  return (
    <p className="message">
      <strong>{summarize(items)}</strong>
      {items.source.past ? <PastNote {...items} /> : <SourceNote {...items} />}
      {status === 'loading' && '正在更新…'} <Notice {...items} />
    </p>
  );
}

function summarize({ pattern, share }: Snow) {
  switch (pattern.kind) {
    case 'none':
      return `${AROUND}没有积雪。`;
    case 'everywhere':
      return `${AROUND}几乎都有积雪。`;
    case 'scattered':
      return `${AROUND}约 ${formatPercent(share)} 的地面有雪，没有明显的雪线。`;
    case 'line':
      return `雪线约 ${formatElevation(pattern.elevationM)}${slopes(pattern)}。`;
    case 'unseen':
      return '近来的卫星影像都看不清地面。';
  }
}

function slopes({ northM, southM }: Extract<SnowPattern, { kind: 'line' }>) {
  const sides = [
    northM !== null && `北坡 ${formatElevation(northM)}`,
    southM !== null && `南坡 ${formatElevation(southM)}`,
  ].filter(Boolean);
  return sides.length > 0 ? `，${sides.join('，')}` : '';
}

function SourceNote(snow: Snow) {
  const { pattern, fromMs, toMs, source } = snow;
  // 雪深只推算到此刻
  const isAhead = useScene((s) => s.timeMs > Date.now());
  return (
    <>
      {pattern.kind !== 'unseen' &&
        `由 ${formatDates(fromMs, toMs)} 的卫星影像拼成，云与阴影遮住的部分为推算。`}
      <ChangeNote {...snow} />
      {(isAhead || !source.depths) && <FreshSnowNote />}
    </>
  );
}

/** 影像之后的变化只画在画面中，不改变雪线的读数 */
function ChangeNote({ pattern, currentShare }: Snow) {
  if (currentShare === null) return null;
  return (
    <>
      {pattern.kind === 'unseen' ? '积雪全' : '拍摄之后的变化'}按{' '}
      <a href={SNOW_DEPTH_CREDIT.url}>Open-Meteo</a> 的雪深补画，
      <strong>是推算的示意{pattern.kind !== 'unseen' && '，不计入上面的读数'}</strong>：约{' '}
      {formatPercent(currentShare)} 的地面有雪，包括林下。
    </>
  );
}

/** 此后的新雪同样只画在画面中 */
function FreshSnowNote() {
  const weather = useScene((s) => s.layers.weather);
  const known = useScene((s) => !isBeyondForecast(s) && Boolean(s.forecast.items?.ground));
  const depthsCm = useScene(freshSnowOf);
  const highestM = useScene(({ terrain: { ground } }) => ground && highestGroundM(ground));
  if (!weather) return '此后的降雪不在其中，打开「天气」可按预报补画。';
  if (!known || highestM === null) return '此后的降雪不在其中。';
  const snow = depthsCm && freshSnowOnGround(depthsCm, highestM);
  if (!snow) return '按预报推算，此后没有新的积雪。';
  return (
    <>
      此后的新雪按预报补画，<strong>是推算的示意，不计入上面的读数</strong>：
      {describeFreshSnow(snow.lineM)}。
    </>
  );
}

function describeFreshSnow(lineM: number | null) {
  if (lineM === null) return '只有薄薄一层，各处都盖不住一半地面';
  return `${lineM > 0 ? `约 ${formatElevation(lineM)} 以上` : '各处'}盖住一半以上的地面`;
}

function PastNote(snow: Snow) {
  const {
    toMs,
    source: { past },
  } = snow;
  return (
    <>
      所选日期还没有影像，画的是 {new Date(toMs).getUTCFullYear()} 年同期的积雪，
      <strong>不是预报</strong>。
      <ChangeNote {...snow} />
      {past?.lines &&
        `过去 ${past.years} 年同期，雪线在 ${past.lines.map(formatElevation).join(' 至 ')} 之间。`}
    </>
  );
}

/** 法律声明要求的原文，须写明数据的年份 */
function Notice({ toMs }: Snow) {
  return (
    <a href={SNOW_CREDIT.url} lang="en">
      Contains modified Copernicus Sentinel data [{new Date(toMs).getUTCFullYear()}]
    </a>
  );
}
