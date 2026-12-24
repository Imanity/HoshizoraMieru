import type { LayerId } from 'keshiki-engine/state/scene';
import { toggleLayer, useScene } from '../state/store.ts';

export function LayerSwitch({ id, label }: { id: LayerId; label: string }) {
  const checked = useScene((s) => s.layers[id]);
  return (
    <label className="switch">
      {label}
      <input type="checkbox" checked={checked} onChange={() => toggleLayer(id)} />
    </label>
  );
}
