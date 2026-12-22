import { BASE_MAP_CREDIT } from '../data/base-map.ts';
import { GEOCODING_CREDIT } from '../data/geocoding.ts';
import { DSS2_COLOR } from '../data/hips.ts';
import { NASA_CREDIT } from '../data/images.ts';
import { TERRAIN_CREDIT } from '../data/terrain.ts';
import { GotoBar } from './goto-bar.tsx';
import { LayersPanel } from './layers-panel.tsx';
import { PlacePanel } from './place-panel.tsx';
import { Readout } from './readout.tsx';
import { TimeDock } from './time-dock.tsx';

const CREDITS = [
  { label: '影像', ...DSS2_COLOR.credit },
  {
    label: '恒星',
    text: 'HYG Database（CC BY-SA 4.0）',
    url: 'https://codeberg.org/astronexus/hyg',
  },
  { label: '银河与月面', ...NASA_CREDIT },
  { label: '地形', ...TERRAIN_CREDIT },
  { label: '地图', ...BASE_MAP_CREDIT },
  { label: '', ...GEOCODING_CREDIT },
];

export function Hud() {
  return (
    <div className="hud">
      <h1 className="visually-hidden">HoshizoraMieru 星空预览</h1>
      <PlacePanel />
      <aside className="corner">
        <Readout />
        <LayersPanel />
      </aside>
      <div className="bottom">
        <GotoBar />
        <TimeDock />
        <footer className="credits">
          {CREDITS.map(({ label, text, url }) => (
            <span key={url}>
              {label} <a href={url}>{text}</a>
            </span>
          ))}
        </footer>
      </div>
    </div>
  );
}
