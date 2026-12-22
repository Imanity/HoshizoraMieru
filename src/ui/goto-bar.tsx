import { useMemo } from 'react';
import { type BodyId, bodyDirection } from '../core/astro/ephemeris.ts';
import { BODY_NAMES } from '../core/astro/names.ts';
import { RAD, type Vec3 } from '../core/math/vec3.ts';
import { skylineAltitude } from '../core/terrain/skyline.ts';
import { apparentPosition, flyToCelestial, type Moment, siteOf, useScene } from '../state/scene.ts';
import { DEEP_SKY_TARGETS } from './targets.ts';

const BODIES: { id: BodyId; fov: number }[] = [
  { id: 'Sun', fov: 60 * RAD },
  { id: 'Moon', fov: 2 * RAD },
  { id: 'Venus', fov: 0.1 * RAD },
  { id: 'Mars', fov: 0.1 * RAD },
  { id: 'Jupiter', fov: 0.3 * RAD },
  { id: 'Saturn', fov: 0.1 * RAD },
];

interface Target {
  name: string;
  fov: number;
  directionAt(state: Moment): Vec3;
}

const TARGETS: Target[] = [
  ...BODIES.map(({ id, fov }) => ({
    name: BODY_NAMES[id],
    fov,
    directionAt: (state: Moment) => bodyDirection(id, state.timeMs, siteOf(state)).direction,
  })),
  ...DEEP_SKY_TARGETS.map(({ name, direction, fov }) => ({
    name,
    fov,
    directionAt: () => direction,
  })),
];

const isHidden = (state: Moment, target: Target) => {
  const [azimuth, altitude] = apparentPosition(state, target.directionAt(state));
  const { skyline } = state.terrain;
  return altitude < (skyline ? skylineAltitude(skyline, azimuth) : 0);
};

/** 快速前往。已落到地平线或山体之后的目标变暗，但仍可前往。 */
export function GotoBar() {
  // 每分钟重算一次即可，不必随每帧时间更新
  const minute = useScene((s) => Math.floor(s.timeMs / 60_000));
  const place = useScene((s) => s.place);
  const terrain = useScene((s) => s.terrain);
  const hidden = useMemo(() => {
    const state = { place, terrain, timeMs: minute * 60_000 };
    return TARGETS.map((target) => isHidden(state, target));
  }, [minute, place, terrain]);
  return (
    <nav className="chips" aria-label="前往">
      {TARGETS.map((target, i) => (
        <button
          key={target.name}
          type="button"
          className="chip"
          data-hidden={hidden[i]}
          title={hidden[i] ? `${target.name}此刻在地平线或山体之下` : `前往${target.name}`}
          onClick={() => flyToCelestial(target.directionAt(useScene.getState()), target.fov)}
        >
          {target.name}
        </button>
      ))}
    </nav>
  );
}
