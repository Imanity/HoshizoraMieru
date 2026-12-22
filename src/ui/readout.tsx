import { useScene } from '../state/scene.ts';
import { formatAzimuth, formatDegrees, formatFov } from './format.ts';

/** 视线方向与视场。 */
export function Readout() {
  const { azimuth, altitude, fov } = useScene((s) => s.pointing);
  const { pending, stalled } = useScene((s) => s.survey);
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
      <div className="loading" data-active={stalled || pending > 0} role="status">
        {stalled ? '影像暂时无法载入，先显示星表' : pending > 0 && `载入 ${pending} 块影像`}
      </div>
    </dl>
  );
}
