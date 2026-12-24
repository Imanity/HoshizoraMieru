import type { CameraSettings } from 'keshiki-engine/core/photometry/exposure';
import { useScene } from '../state/store.ts';
import { Choice } from './controls.tsx';
import { formatShutter } from './format.ts';

const APERTURE = [1.2, 1.4, 1.8, 2, 2.8, 3.5, 4, 5.6, 8, 11, 16];
/** 相机上可选的快门；星空常用的一段按三分之一挡列出 */
export const SHUTTER_S = [
  1 / 4000,
  1 / 1000,
  1 / 250,
  1 / 60,
  1 / 15,
  1 / 4,
  1,
  2,
  3,
  4,
  5,
  6,
  8,
  10,
  13,
  15,
  20,
  25,
  30,
  60,
  120,
  240,
];

export const changeSettings = (change: Partial<CameraSettings>) =>
  useScene.setState(({ cameraSettings }) => ({
    cameraSettings: { ...cameraSettings, ...change },
  }));

export function ShutterChoice() {
  const { shutterS } = useScene((s) => s.cameraSettings);
  return (
    <Choice
      label="快门"
      options={SHUTTER_S}
      value={shutterS}
      format={formatShutter}
      onChange={(value) => changeSettings({ shutterS: value })}
    />
  );
}

export function ApertureChoice() {
  const { aperture } = useScene((s) => s.cameraSettings);
  return (
    <Choice
      label="光圈"
      options={APERTURE}
      value={aperture}
      format={(value) => `f/${value}`}
      onChange={(value) => changeSettings({ aperture: value })}
    />
  );
}
