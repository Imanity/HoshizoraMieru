import { BODIES, type SkyObject, sightingOf } from 'keshiki-engine/core/astro/sky-object';
import { haloSource, isBowUp } from 'keshiki-engine/core/weather/sky-arcs';
import { apparentPosition, siteOf } from 'keshiki-engine/state/scene';
import { type AppState, useScene } from '../state/store.ts';

/** 彩虹与晕只标出位置，必须写明未必出现 */
export function SkyArcsNote() {
  const rainbow = useScene((s) => s.layers.labels && s.layers.rainbow);
  const halo = useScene((s) => s.layers.labels && s.layers.halo);
  return (
    <>
      {rainbow && <RainbowNote />}
      {halo && <HaloNote />}
    </>
  );
}

function altitudeOf(state: AppState, object: SkyObject) {
  const { direction } = sightingOf(object, state.timeMs, siteOf(state));
  return apparentPosition(state, direction)[1];
}

function RainbowNote() {
  const up = useScene((s) => isBowUp(altitudeOf(s, BODIES.Sun)));
  if (!up)
    return (
      <p className="message">此刻没有彩虹可标：太阳须已升起，且低于 42°，彩虹才在地平线以上。</p>
    );
  return (
    <p className="message">
      标出的是彩虹<strong>若出现会在哪里，是否出现无法预报</strong>
      。它总在太阳的正对面，须有雨落在那里，又有阳光照到雨上。
    </p>
  );
}

const HALO_NAMES = { Sun: '日晕', Moon: '月晕' };

function HaloNote() {
  const source = useScene((s) => haloSource(altitudeOf(s, BODIES.Sun), altitudeOf(s, BODIES.Moon)));
  if (!source) return <p className="message">此刻日月都在地平线以下，没有晕可标。</p>;
  return (
    <p className="message">
      标出的是{HALO_NAMES[source]}
      <strong>若出现会在哪里，是否出现无法预报</strong>
      。须有薄而高的冰晶云{source === 'Moon' && '，月光也要够亮'}。
    </p>
  );
}
