import { type SceneState, useScene } from '../state/scene.ts';
import { formatAzimuth, formatDegrees, formatFov } from './format.ts';
import { useOnline } from './online.ts';

/** 夜空缺了什么；重要的先说。正在载入的见 loading-status.tsx */
function missingNote({ sources, survey }: SceneState) {
  if (sources.stars === 'unavailable') return '星表未能载入，请检查网络后刷新';
  if (survey.stalled) return '影像暂时无法载入，先显示星表';
  return sources.milkyWay === 'unavailable' ? '银河底图未能载入' : '';
}

/** 视线方向与视场。 */
export function Readout() {
  const { azimuth, altitude, fov } = useScene((s) => s.pointing);
  const online = useOnline();
  const note = useScene(missingNote) || (online ? '' : '没有网络');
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
      <div className="missing" role="status">
        {note}
      </div>
    </dl>
  );
}
