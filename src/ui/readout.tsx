import { useScene } from '../state/scene.ts';
import { formatAzimuth, formatDegrees, formatFov } from './format.ts';

/** 视线方向与视场。 */
export function Readout() {
  const { azimuth, altitude, fov } = useScene((s) => s.pointing);
  const pending = useScene((s) => s.pendingTiles);
  return (
    <dl className="readout">
      <div className="readout-main">
        <dt>视场</dt>
        <dd>{formatFov(fov)}</dd>
      </div>
      <div>
        <dt>方位</dt>
        <dd>{formatAzimuth(azimuth)}</dd>
      </div>
      <div>
        <dt>高度</dt>
        <dd>{formatDegrees(altitude)}</dd>
      </div>
      <div className="loading" data-active={pending > 0} role="status">
        {pending > 0 ? `载入 ${pending} 块影像` : ''}
      </div>
    </dl>
  );
}
