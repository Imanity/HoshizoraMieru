import type { CameraSetup } from '../core/optics/camera.ts';
import { useScene } from './scene.ts';

const KEY = 'cameras';

const isPositive = (value: unknown) => typeof value === 'number' && value > 0 && value < 1e5;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isCamera = (value: unknown): value is CameraSetup =>
  isRecord(value) &&
  isPositive(value.focalLengthMm) &&
  typeof value.portrait === 'boolean' &&
  isRecord(value.sensor) &&
  [value.sensor.widthMm, value.sensor.heightMm, value.sensor.megapixels].every(isPositive);

/** 存储的文本 → 其中可识别的部分；内容可能来自旧版本或被改动过。 */
export function parseCameras(text: string): { current?: CameraSetup; saved: CameraSetup[] } {
  const stored: unknown = JSON.parse(text);
  if (!isRecord(stored)) return { saved: [] };
  return {
    ...(isCamera(stored.current) ? { current: stored.current } : {}),
    saved: Array.isArray(stored.saved) ? stored.saved.filter(isCamera) : [],
  };
}

function readCameras() {
  const text = localStorage.getItem(KEY);
  if (!text) return;
  const { current, saved } = parseCameras(text);
  useScene.setState(({ plan }) => ({
    savedCameras: saved,
    plan: current ? { ...plan, camera: current } : plan,
  }));
}

/** 恢复上次使用的相机与常用组合。 */
export function restoreCameras() {
  // 浏览器可能禁用存储，内容也可能损坏，此时照常使用，只是不能记住
  try {
    readCameras();
  } catch (error) {
    console.warn('未能读取保存的相机组合', error);
  }
}

/** 此后改动相机或常用组合时，保存在浏览器中；返回停止函数。 */
export function saveCameras() {
  return useScene.subscribe(({ plan, savedCameras }, previous) => {
    if (plan.camera === previous.plan.camera && savedCameras === previous.savedCameras) return;
    try {
      localStorage.setItem(KEY, JSON.stringify({ current: plan.camera, saved: savedCameras }));
    } catch (error) {
      console.warn('未能保存相机组合', error);
    }
  });
}
