import { fieldOfView } from 'keshiki-engine/core/optics/camera';
import { cameraOf } from '../state/meteor-plan.ts';
import { shotsOf, toggleViewfinder } from '../state/plan.ts';
import { useScene } from '../state/store.ts';
import { formatAzimuth, formatDegrees } from './format.ts';
import { TileStepper } from './plan-arch.tsx';

/** 取景器底部：相机的指向与视场 */
export function FinderBar() {
  const camera = useScene((s) => cameraOf(s.plan));
  const { aims, selected } = useScene(shotsOf);
  const aim = aims[selected];
  const [across, up] = fieldOfView(camera);
  return (
    <section className="dock finder-bar" aria-label="取景器">
      {aims.length > 1 ? (
        <TileStepper />
      ) : (
        <span>
          <small>指向</small>
          {formatAzimuth(aim.azimuth)}，高 {formatDegrees(aim.altitude)}
          {aim.roll !== 0 && `，倾 ${formatDegrees(aim.roll)}`}
        </span>
      )}
      <span>
        <small>焦距</small>
        {Math.round(camera.focalLengthMm)} mm · {formatDegrees(across)} × {formatDegrees(up)}
      </span>
      <button type="button" className="button" onClick={toggleViewfinder}>
        退出取景器
      </button>
    </section>
  );
}
