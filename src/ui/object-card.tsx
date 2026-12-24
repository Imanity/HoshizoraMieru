import { constellationAt } from 'keshiki-engine/core/astro/constellations';
import { KM_PER_AU } from 'keshiki-engine/core/astro/ephemeris';
import { BODIES, type SkyObject } from 'keshiki-engine/core/astro/sky-object';
import { isStation } from 'keshiki-engine/core/astro/station';
import { townscapeOf } from 'keshiki-engine/state/scene';
import { flyToObject, useScene } from '../state/store.ts';
import { NextEclipse } from './eclipse.tsx';
import { formatAzimuth, formatDegrees, formatMagnitude } from './format.ts';
import { Icon } from './icons.tsx';
import { PassageChart } from './passage.tsx';
import { StationPasses } from './station-passes.tsx';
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
  const station = isStation(object) ? object : null;
  const facts = [
    object.kind,
    now && constellationAt(now.direction).zh,
    now && now.magnitude !== null && formatMagnitude(now.magnitude),
    now && now.distanceAu !== null && formatDistance(now.distanceAu),
  ];
  return (
    <section className="panel object-card" aria-label={`${object.names[0]}的信息`}>
      <h2>{object.names[0]}</h2>
      <p className="message">{facts.filter(Boolean).join(' · ')}</p>
      {object.names.length > 1 && (
        <p className="message aliases">{object.names.slice(1, 5).join(' · ')}</p>
      )}
      {now && (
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
      )}
      {station ? <StationPasses station={station} /> : <PassageChart object={object} />}
      {object === BODIES.Sun && <NextEclipse body="Sun" />}
      {object === BODIES.Moon && <NextEclipse body="Moon" />}
      {object.kind === '彗星' && (
        <p className="message">亮度为 MPC 预测值，常有一两等的偏差；彗尾形状为示意。</p>
      )}
      {object.kind === '流星雨辐射点' && (
        <p className="message">流星看似从这里向四周散开；此处没有可见的天体。</p>
      )}
      <div className="card-actions">
        <button
          type="button"
          className="button"
          disabled={!now}
          onClick={() => flyToObject(object)}
        >
          {station ? '对准' : '对准并放大'}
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

/** 空间站用公里，月亮用万公里，其余用天文单位 */
function formatDistance(au: number) {
  const km = au * KM_PER_AU;
  if (km < 1e5) return `${Math.round(km)} km`;
  return au < 0.05 ? `${(km / 1e4).toFixed(1)} 万 km` : `${au.toFixed(2)} AU`;
}
