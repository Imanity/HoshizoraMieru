import { EXTENTS, REGION } from '../core/terrain/elevation-map.ts';
import type { SnowPattern } from '../core/terrain/snow-line.ts';
import { SNOW_CREDIT } from '../data/credits.ts';
import type { Snow } from '../data/snow.ts';
import { useScene } from '../state/scene.ts';
import { formatDates, formatElevation, formatPercent } from './format.ts';

const AROUND = `方圆 ${EXTENTS[REGION].radiusM / 1000} km 内`;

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
      {items.past ? <PastNote {...items} /> : <SourceNote {...items} />}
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
  }
}

function slopes({ northM, southM }: Extract<SnowPattern, { kind: 'line' }>) {
  const sides = [
    northM !== null && `北坡 ${formatElevation(northM)}`,
    southM !== null && `南坡 ${formatElevation(southM)}`,
  ].filter(Boolean);
  return sides.length > 0 ? `，${sides.join('，')}` : '';
}

function SourceNote({ fromMs, toMs }: Snow) {
  return `由 ${formatDates(fromMs, toMs)} 的卫星影像拼成，此后的降雪不在其中；云与阴影遮住的部分为推算。`;
}

function PastNote({ toMs, past }: Snow) {
  return (
    <>
      所选日期还没有影像，画的是 {new Date(toMs).getUTCFullYear()} 年同期的积雪，
      <strong>不是预报</strong>。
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
