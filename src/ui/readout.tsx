import { type SceneState, useScene } from '../state/scene.ts';
import { formatAzimuth, formatDegrees, formatFov } from './format.ts';
import { useOnline } from './online.ts';

/** 夜空还缺什么；重要的先说 */
function loadingNote({ sources, survey }: SceneState) {
  if (sources.stars === 'loading') return '载入恒星…';
  if (sources.stars === 'unavailable') return '星表未能载入，请检查网络后刷新';
  if (survey.stalled) return '影像暂时无法载入，先显示星表';
  if (survey.pending > 0) return `载入 ${survey.pending} 块影像`;
  if (sources.milkyWay === 'loading') return '载入银河…';
  return sources.milkyWay === 'unavailable' ? '银河底图未能载入' : '';
}

/** 视线方向与视场。 */
export function Readout() {
  const { azimuth, altitude, fov } = useScene((s) => s.pointing);
  const online = useOnline();
  const note = useScene(loadingNote) || (online ? '' : '没有网络');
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
      <div className="loading" data-active={note !== ''} role="status">
        {note}
      </div>
    </dl>
  );
}
