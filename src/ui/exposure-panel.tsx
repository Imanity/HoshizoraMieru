import type { CameraSettings } from '../core/photometry/exposure.ts';
import type { CameraBody } from '../core/photometry/h-alpha.ts';
import { useScene, type Viewing } from '../state/scene.ts';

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
const APERTURE = [1.4, 1.8, 2, 2.8, 3.5, 4, 5.6, 8, 11, 16];
const SHUTTER_S = [
  1 / 4000,
  1 / 1000,
  1 / 250,
  1 / 60,
  1 / 15,
  1 / 4,
  1,
  2,
  5,
  10,
  15,
  20,
  25,
  30,
  60,
  120,
  240,
];
const WHITE_BALANCE_K = [3200, 3800, 4200, 4800, 5500, 6500];

/** 切换到手动时的起点：常见的星空曝光组合 */
const STARRY_SKY: CameraSettings = { iso: 6400, aperture: 2.8, shutterS: 20 };

const formatShutter = (seconds: number) =>
  seconds < 1 ? `1/${Math.round(1 / seconds)} 秒` : `${seconds} 秒`;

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
              checked={manual !== null}
              onChange={() => useScene.setState({ manualExposure: manual ? null : STARRY_SKY })}
            />
          </label>
          {manual ? <ManualExposure settings={manual} /> : <Compensation />}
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

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  onChange(id: T): void;
}) {
  return (
    <fieldset className="segmented" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === value}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}

function Compensation() {
  const ev = useScene((s) => s.exposureEv);
  return (
    <label className="slider">
      <span>曝光补偿</span>
      <output>{`${ev >= 0 ? '+' : '−'}${Math.abs(ev).toFixed(1)} EV`}</output>
      <input
        type="range"
        min={-5}
        max={5}
        step={0.1}
        value={ev}
        onChange={(event) => useScene.setState({ exposureEv: event.target.valueAsNumber })}
      />
    </label>
  );
}

function ManualExposure({ settings }: { settings: CameraSettings }) {
  const change = (part: Partial<CameraSettings>) =>
    useScene.setState({ manualExposure: { ...settings, ...part } });
  return (
    <>
      <Choice
        label="快门"
        options={SHUTTER_S}
        value={settings.shutterS}
        format={formatShutter}
        onChange={(shutterS) => change({ shutterS })}
      />
      <Choice
        label="光圈"
        options={APERTURE}
        value={settings.aperture}
        format={(aperture) => `f/${aperture}`}
        onChange={(aperture) => change({ aperture })}
      />
      <Choice
        label="ISO"
        options={ISO}
        value={settings.iso}
        format={String}
        onChange={(iso) => change({ iso })}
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

function Choice({
  label,
  options,
  value,
  format,
  onChange,
}: {
  label: string;
  options: number[];
  value: number;
  format(value: number): string;
  onChange(value: number): void;
}) {
  return (
    <label className="choice">
      {label}
      <select value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {options.map((option) => (
          <option key={option} value={option}>
            {format(option)}
          </option>
        ))}
      </select>
    </label>
  );
}
