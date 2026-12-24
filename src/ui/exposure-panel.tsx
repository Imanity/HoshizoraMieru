import type { CameraBody } from 'keshiki-engine/core/photometry/h-alpha';
import type { Viewing } from 'keshiki-engine/state/scene';
import { useScene } from '../state/store.ts';
import { ApertureChoice, changeSettings, ShutterChoice } from './camera-settings.tsx';
import { Choice, Segmented, Slider } from './controls.tsx';

const VIEWINGS: { id: Viewing; label: string }[] = [
  { id: 'camera', label: '相机' },
  { id: 'eye', label: '肉眼' },
];

const CAMERA_BODIES: { id: CameraBody; label: string; note: string }[] = [
  { id: 'stock', label: '普通', note: '未改装的相机挡掉了大部分 Hα 红光，红色星云很暗。' },
  { id: 'modified', label: '改机', note: '换掉红外截止滤镜，红色星云约亮一倍半。' },
  { id: 'narrowband', label: '窄带', note: '改机照片叠加 7 nm Hα 滤镜的照片，须后期合成。' },
];

const ISO = [100, 200, 400, 800, 1600, 3200, 6400, 12800, 25600];
const WHITE_BALANCE_K = [3200, 3800, 4200, 4800, 5500, 6500];

/** 观看方式：模拟照片，或模拟肉眼在现场所见。 */
export function ExposurePanel() {
  const viewing = useScene((s) => s.viewing);
  const manual = useScene((s) => s.manualExposure);
  return (
    <div className="exposure">
      <Segmented
        label="观看方式"
        options={VIEWINGS}
        value={viewing}
        onChange={(id) => useScene.setState({ viewing: id })}
      />
      {viewing === 'eye' ? (
        <p>模拟暗适应后的双眼：只显示看得见的星，暗处几乎没有颜色。星光闪烁为示意。</p>
      ) : (
        <>
          <CameraBodyChoice />
          <label className="switch">
            手动曝光
            <input
              type="checkbox"
              checked={manual}
              onChange={() => useScene.setState({ manualExposure: !manual })}
            />
          </label>
          {manual ? <ManualExposure /> : <Compensation />}
          <WhiteBalance />
        </>
      )}
    </div>
  );
}

/** 相机对 Hα 红光的敏感程度 */
function CameraBodyChoice() {
  const body = useScene((s) => s.cameraBody);
  return (
    <div className="camera-body">
      相机类型
      <Segmented
        label="相机类型"
        options={CAMERA_BODIES}
        value={body}
        onChange={(cameraBody) => useScene.setState({ cameraBody })}
      />
      <p>{CAMERA_BODIES.find(({ id }) => id === body)?.note}亮度按典型机型模拟。</p>
    </div>
  );
}

function Compensation() {
  const ev = useScene((s) => s.exposureEv);
  return (
    <Slider
      label="曝光补偿"
      min={-5}
      max={5}
      step={0.1}
      value={ev}
      format={(value) => `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(1)} EV`}
      onChange={(exposureEv) => useScene.setState({ exposureEv })}
    />
  );
}

function ManualExposure() {
  const { iso } = useScene((s) => s.cameraSettings);
  return (
    <>
      <ShutterChoice />
      <ApertureChoice />
      <Choice
        label="ISO"
        options={ISO}
        value={iso}
        format={String}
        onChange={(value) => changeSettings({ iso: value })}
      />
    </>
  );
}

const AUTO = 0;

function WhiteBalance() {
  const kelvin = useScene((s) => s.whiteBalanceK);
  return (
    <Choice
      label="白平衡"
      options={[AUTO, ...WHITE_BALANCE_K]}
      value={kelvin ?? AUTO}
      format={(value) => (value === AUTO ? '自动' : `${value} K`)}
      onChange={(value) => useScene.setState({ whiteBalanceK: value === AUTO ? null : value })}
    />
  );
}
