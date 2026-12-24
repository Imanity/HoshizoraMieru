import {
  changeAim,
  changePlan,
  overlookArch,
  planMeteorNight,
  toggleViewfinder,
} from '../state/plan.ts';
import { type ShootingPlan, useScene } from '../state/store.ts';
import { Segmented } from './controls.tsx';
import { formatAzimuth, formatDegrees } from './format.ts';
import { Icon } from './icons.tsx';
import { ArchPlan } from './plan-arch.tsx';
import { CameraForm, ShutterAdvice } from './plan-camera.tsx';
import { MeteorPlan } from './plan-meteors.tsx';

const MODES: { id: ShootingPlan['mode']; label: string }[] = [
  { id: 'single', label: '单张' },
  { id: 'arch', label: '银河拱桥' },
  { id: 'meteors', label: '流星雨' },
];

function chooseMode(mode: ShootingPlan['mode']) {
  if (mode === 'meteors') return planMeteorNight();
  changePlan({ mode, tile: 0 });
  if (mode === 'arch') overlookArch();
}

export function PlanPanel() {
  const mode = useScene((s) => s.plan.mode);
  const viewfinder = useScene((s) => s.viewfinder);
  return (
    <section id="plan-panel" className="panel" aria-label="拍摄规划">
      <Segmented label="拍摄方式" options={MODES} value={mode} onChange={chooseMode} />
      {!viewfinder && (
        <button type="button" className="button primary" onClick={toggleViewfinder}>
          <Icon name="frame" /> 进入取景器
        </button>
      )}
      {mode === 'single' && <SingleShot />}
      {mode === 'arch' && <ArchPlan />}
      {mode === 'meteors' && <MeteorPlan />}
      <div className="group-of-fields">
        <CameraForm />
      </div>
      <div className="group-of-fields">
        <ShutterAdvice />
      </div>
      <label className="switch group-of-fields">
        显示画框
        <input
          type="checkbox"
          checked
          onChange={() => useScene.setState({ framing: false, viewfinder: false })}
        />
      </label>
    </section>
  );
}

function SingleShot() {
  const { azimuth, altitude, roll } = useScene((s) => s.plan.aim);
  const centerFrame = () => {
    const { pointing } = useScene.getState();
    changeAim({ azimuth: pointing.azimuth, altitude: pointing.altitude });
  };
  return (
    <>
      <p className="position aim">
        <span>
          <small>方位</small>
          {formatAzimuth(azimuth)}
        </span>
        <span>
          <small>高度</small>
          {formatDegrees(altitude)}
        </span>
        <span>
          <small>倾角</small>
          {formatDegrees(roll)}
        </span>
      </p>
      <fieldset className="toggles" aria-label="调整指向">
        <button type="button" className="toggle" onClick={centerFrame}>
          移到画面中央
        </button>
        <button
          type="button"
          className="toggle"
          disabled={roll === 0}
          onClick={() => changeAim({ roll: 0 })}
        >
          放平
        </button>
      </fieldset>
    </>
  );
}
