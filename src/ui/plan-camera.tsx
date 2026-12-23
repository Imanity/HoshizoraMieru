import { useState } from 'react';
import {
  type CameraSetup,
  fieldOfView,
  npfShutterS,
  rule500ShutterS,
  type Sensor,
  trailPixels,
} from '../core/optics/camera.ts';
import { cameraOf } from '../state/meteor-plan.ts';
import { changeCamera, changePlan, FOCAL_LENGTH_RANGE_MM } from '../state/plan.ts';
import { useScene } from '../state/scene.ts';
import { ApertureChoice, changeSettings, SHUTTER_S, ShutterChoice } from './camera-settings.tsx';
import { Choice, NumberField, Segmented } from './controls.tsx';
import { FORMATS, formatCamera, formatDegrees, formatOf, formatShutter } from './format.ts';
import { Icon } from './icons.tsx';

const CUSTOM = '自定义';
const MEGAPIXELS = [12, 16, 20, 24, 26, 32, 45, 61, 100];
/** 常见的鱼眼镜头 */
const FISHEYES_MM = [8, 10, 12, 15, 16];
const ORIENTATIONS: { id: 'landscape' | 'portrait'; label: string }[] = [
  { id: 'landscape', label: '横拍' },
  { id: 'portrait', label: '竖拍' },
];

export function CameraForm() {
  const camera = useScene((s) => cameraOf(s.plan));
  const { sensor, portrait, fisheye } = camera;
  const known = formatOf(sensor);
  const [custom, setCustom] = useState(false);
  const editable = custom || !known;
  const changeSensor = (change: Partial<Sensor>) =>
    changeCamera({ sensor: { ...sensor, ...change } });
  const [across, up] = fieldOfView(camera);
  return (
    <>
      {!fisheye && <SavedCameras camera={camera} />}
      <label className="choice">
        画幅
        <select
          value={editable ? CUSTOM : known.label}
          onChange={({ target }) => {
            const format = FORMATS.find(({ label }) => label === target.value);
            setCustom(!format);
            if (!format) return;
            const { label, ...chosen } = format;
            changeSensor(chosen);
          }}
        >
          {[...FORMATS.map(({ label }) => label), CUSTOM].map((label) => (
            <option key={label}>{label}</option>
          ))}
        </select>
      </label>
      {editable && (
        <>
          <NumberField
            label="传感器宽"
            unit="mm"
            min={4}
            max={150}
            step={0.1}
            value={sensor.widthMm}
            onChange={(widthMm) => changeSensor({ widthMm })}
          />
          <NumberField
            label="传感器高"
            unit="mm"
            min={3}
            max={120}
            step={0.1}
            value={sensor.heightMm}
            onChange={(heightMm) => changeSensor({ heightMm })}
          />
        </>
      )}
      <Choice
        label="像素"
        options={MEGAPIXELS}
        value={sensor.megapixels}
        format={(megapixels) =>
          megapixels < 100 ? `${megapixels * 100} 万` : `${megapixels / 100} 亿`
        }
        onChange={(megapixels) => changeSensor({ megapixels })}
      />
      {fisheye ? (
        <Choice
          label="鱼眼焦距"
          options={FISHEYES_MM}
          value={camera.focalLengthMm}
          format={(value) => `${value} mm`}
          onChange={(fisheyeMm) => changePlan({ fisheyeMm })}
        />
      ) : (
        <FocalLength value={camera.focalLengthMm} />
      )}
      <Segmented
        label="相机方向"
        options={ORIENTATIONS}
        value={portrait ? 'portrait' : 'landscape'}
        onChange={(id) => changeCamera({ portrait: id === 'portrait' })}
      />
      <p className="message">
        视场 {formatDegrees(across)} × {formatDegrees(up)}
        {fisheye && '。按等立体角投影计算；取景器以球极投影显示，边框会略微弯曲。'}
      </p>
    </>
  );
}

/** 滑杆按对数变化，广角与长焦的手感一致 */
function FocalLength({ value }: { value: number }) {
  const [shortest, longest] = FOCAL_LENGTH_RANGE_MM;
  const change = (focalLengthMm: number) =>
    changeCamera({ focalLengthMm: Number(focalLengthMm.toPrecision(focalLengthMm < 100 ? 2 : 3)) });
  return (
    <div className="focal-length">
      <NumberField
        label="焦距"
        unit="mm"
        min={shortest}
        max={longest}
        value={Math.round(value)}
        onChange={(focalLengthMm) => changeCamera({ focalLengthMm })}
      />
      <input
        type="range"
        aria-label="焦距"
        min={Math.log(shortest)}
        max={Math.log(longest)}
        step={0.005}
        value={Math.log(value)}
        onChange={({ target }) => change(Math.exp(target.valueAsNumber))}
      />
    </div>
  );
}

const isSame = (a: CameraSetup, b: CameraSetup) =>
  formatCamera(a) === formatCamera(b) && a.sensor.megapixels === b.sensor.megapixels;

/** 常用组合：点击换用，可增删 */
function SavedCameras({ camera }: { camera: CameraSetup }) {
  const saved = useScene((s) => s.savedCameras);
  const isSaved = saved.some((other) => isSame(other, camera));
  return (
    <fieldset className="toggles" aria-label="常用组合">
      {saved.map((other) => (
        <span key={`${formatCamera(other)} ${other.sensor.megapixels}`} className="saved">
          <button
            type="button"
            className="toggle"
            aria-pressed={isSame(other, camera)}
            onClick={() => changeCamera(other)}
          >
            {formatCamera(other)}
          </button>
          <button
            type="button"
            className="remove"
            aria-label={`删除 ${formatCamera(other)}`}
            onClick={() =>
              useScene.setState({ savedCameras: saved.filter((item) => item !== other) })
            }
          >
            <Icon name="close" />
          </button>
        </span>
      ))}
      {!isSaved && (
        <button
          type="button"
          className="toggle"
          onClick={() => useScene.setState({ savedCameras: [...saved, camera] })}
        >
          ＋ 存为常用
        </button>
      )}
    </fieldset>
  );
}

/** 不超过建议值的最长一挡 */
const nearestShutter = (seconds: number) =>
  SHUTTER_S.findLast((option) => option <= seconds) ?? SHUTTER_S[0];

/** 快门建议：点击采用 */
export function ShutterAdvice() {
  const camera = useScene((s) => cameraOf(s.plan));
  const { aperture, shutterS } = useScene((s) => s.cameraSettings);
  const rules = [
    { label: 'NPF', seconds: npfShutterS(camera, aperture), note: '考虑光圈与像素大小' },
    { label: '500 法则', seconds: rule500ShutterS(camera), note: '较宽松，高像素时会拖线' },
  ];
  return (
    <>
      <ApertureChoice />
      <ShutterChoice />
      <div className="rules">
        {rules.map(({ label, seconds, note }) => {
          const shutter = nearestShutter(seconds);
          return (
            <button
              key={label}
              type="button"
              title={`${note}；点击设为 ${formatShutter(shutter)}`}
              onClick={() => changeSettings({ shutterS: shutter })}
            >
              <small>{label}</small>
              {seconds.toFixed(1)} 秒
            </button>
          );
        })}
      </div>
      <p className="message">
        不用赤道仪时，{formatShutter(shutterS)}内天赤道附近的星点最多拖出{' '}
        {trailPixels(camera, shutterS).toFixed(1)} 像素。
      </p>
    </>
  );
}
