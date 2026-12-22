import { useState } from 'react';
import {
  type AnnotationId,
  type GridId,
  type SceneryId,
  toggleLayer,
  useScene,
} from '../state/scene.ts';
import { ExposurePanel } from './exposure-panel.tsx';
import { Icon } from './icons.tsx';

const SCENERY: { id: SceneryId; label: string }[] = [
  { id: 'stars', label: '恒星与行星' },
  { id: 'milkyWay', label: '银河' },
  { id: 'survey', label: '深空影像' },
  { id: 'comets', label: '彗星' },
  { id: 'ground', label: '地景' },
];
const ANNOTATIONS: { id: AnnotationId; label: string }[] = [
  { id: 'compass', label: '方位' },
  { id: 'constellations', label: '星座' },
  { id: 'starNames', label: '恒星' },
  { id: 'solarSystem', label: '日月行星' },
  { id: 'deepSky', label: '深空天体' },
  { id: 'galacticPlane', label: '银道银心' },
];
const GRIDS: { id: GridId; label: string }[] = [
  { id: 'horizontalGrid', label: '地平' },
  { id: 'equatorialGrid', label: '赤道' },
  { id: 'eclipticGrid', label: '黄道' },
];

export function LayersPanel() {
  const [open, setOpen] = useState(false);
  return (
    <div className="layers">
      <button
        type="button"
        className="button"
        aria-expanded={open}
        aria-controls="layers-panel"
        onClick={() => setOpen(!open)}
      >
        <Icon name="layers" /> 图层
      </button>
      {open && (
        <section id="layers-panel" className="panel" aria-label="图层与曝光">
          {SCENERY.map((layer) => (
            <LayerSwitch key={layer.id} {...layer} />
          ))}
          <CometsNote />
          <Annotations />
          <fieldset className="toggles">
            <legend>坐标网格</legend>
            {GRIDS.map((layer) => (
              <LayerToggle key={layer.id} {...layer} />
            ))}
          </fieldset>
          <ExposurePanel />
        </section>
      )}
    </div>
  );
}

function LayerSwitch({ id, label }: { id: SceneryId | 'labels'; label: string }) {
  const checked = useScene((s) => s.layers[id]);
  return (
    <label className="switch">
      {label}
      <input type="checkbox" checked={checked} onChange={() => toggleLayer(id)} />
    </label>
  );
}

function LayerToggle(props: { id: AnnotationId | GridId; label: string; disabled?: boolean }) {
  const pressed = useScene((s) => s.layers[props.id]);
  return (
    <button
      type="button"
      className="toggle"
      aria-pressed={pressed}
      disabled={props.disabled}
      onClick={() => toggleLayer(props.id)}
    >
      {props.label}
    </button>
  );
}

/** 总开关之下逐类开关 */
function Annotations() {
  const enabled = useScene((s) => s.layers.labels);
  return (
    <div className="annotations">
      <LayerSwitch id="labels" label="标注" />
      <fieldset className="toggles" aria-label="标注的类别">
        {ANNOTATIONS.map((layer) => (
          <LayerToggle key={layer.id} {...layer} disabled={!enabled} />
        ))}
      </fieldset>
    </div>
  );
}

function CometsNote() {
  const { status } = useScene((s) => s.comets);
  const shown = useScene((s) => s.layers.comets);
  if (!shown || status !== 'unavailable') return null;
  return <p className="message">彗星轨道根数未能载入，暂不显示彗星。</p>;
}
