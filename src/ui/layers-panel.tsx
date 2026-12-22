import { useState } from 'react';
import { type LayerId, toggleLayer, useScene } from '../state/scene.ts';
import { ExposurePanel } from './exposure-panel.tsx';
import { Icon } from './icons.tsx';

const LAYERS: { id: LayerId; label: string }[] = [
  { id: 'stars', label: '恒星与行星' },
  { id: 'milkyWay', label: '银河' },
  { id: 'survey', label: '深空影像' },
  { id: 'ground', label: '地景' },
  { id: 'labels', label: '标注' },
  { id: 'horizontalGrid', label: '地平网格' },
  { id: 'equatorialGrid', label: '赤道网格' },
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
          <LayerSwitches />
          <ExposurePanel />
        </section>
      )}
    </div>
  );
}

function LayerSwitches() {
  const layers = useScene((s) => s.layers);
  return LAYERS.map(({ id, label }) => (
    <label key={id} className="switch">
      {label}
      <input type="checkbox" checked={layers[id]} onChange={() => toggleLayer(id)} />
    </label>
  ));
}
