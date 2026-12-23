import { type LayerId, toggleLayer, useScene } from '../state/scene.ts';

export function LayerSwitch({ id, label }: { id: LayerId; label: string }) {
  const checked = useScene((s) => s.layers[id]);
  return (
    <label className="switch">
      {label}
      <input type="checkbox" checked={checked} onChange={() => toggleLayer(id)} />
    </label>
  );
}
