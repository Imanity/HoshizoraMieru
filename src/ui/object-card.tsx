import { constellationAt } from 'keshiki-engine/core/astro/constellations';
import type { SkyObject } from 'keshiki-engine/core/astro/sky-object';
import { townscapeOf } from 'keshiki-engine/state/scene';
import { flyToObject, useScene } from '../state/store.ts';
import { formatAzimuth, formatDegrees, formatMagnitude } from './format.ts';
import { Icon } from './icons.tsx';
import { PassageChart } from './passage.tsx';
import { visibilityOf } from './targets.ts';

export function ObjectCard() {
  const selection = useScene((s) => s.selection);
  return selection && <Card object={selection} />;
}

function Card({ object }: { object: SkyObject }) {
  const place = useScene((s) => s.place);
  const terrain = useScene((s) => s.terrain);
  const timeMs = useScene((s) => s.timeMs);
  const townscape = useScene(townscapeOf);
  const now = visibilityOf({ place, terrain, timeMs }, townscape, object);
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
