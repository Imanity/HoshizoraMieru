import { nextDarkTime } from '../core/astro/night.ts';
import { RAD } from '../core/math/vec3.ts';
import { type Place, type SceneState, setPlace, siteOf, useScene } from './scene.ts';

/** 连续操作结束后再写入，浏览器会限制过于频繁的历史记录更新 */
const WRITE_DELAY_MS = 400;

const degrees = (radians: number, digits: number) => (radians / RAD).toFixed(digits);

type Shareable = Pick<SceneState, 'place' | 'timeMs' | 'rate' | 'pointing'>;

/** 场景 → 网址片段。片段不会发送给服务器，机位只留在用户手中。实时模式不写时间。 */
export function formatHash({ place, timeMs, rate, pointing }: Shareable) {
  const parameters = new URLSearchParams({
    lat: degrees(place.latitude, 5),
    lon: degrees(place.longitude, 5),
    name: place.name,
    ...(rate === 1 ? {} : { t: `${new Date(timeMs).toISOString().slice(0, 16)}Z` }),
    az: degrees(pointing.azimuth, 4),
    alt: degrees(pointing.altitude, 4),
    fov: degrees(pointing.fov, 3),
  });
  return `#${parameters}`;
}

/** 网址片段 → 场景中可识别的部分；缺失或越界的字段忽略。 */
export function parseHash(hash: string): Partial<Shareable> {
  const parameters = new URLSearchParams(hash.replace(/^#/, ''));
  const angle = (key: string, min: number, max: number) => {
    const text = parameters.get(key);
    const value = Number(text);
    return text && value >= min && value <= max ? value * RAD : null;
  };
  const [latitude, longitude] = [angle('lat', -90, 90), angle('lon', -180, 180)];
  const [azimuth, altitude] = [angle('az', 0, 360), angle('alt', -90, 90)];
  const fov = angle('fov', 0.1, 170);
  const timeMs = Date.parse(parameters.get('t') ?? '');
  return {
    ...(latitude !== null && longitude !== null
      ? { place: { latitude, longitude, name: parameters.get('name') || '未命名机位' } }
      : {}),
    ...(Number.isNaN(timeMs) ? {} : { timeMs, rate: 0 }),
    ...(azimuth !== null && altitude !== null && fov !== null
      ? { pointing: { azimuth, altitude, fov } }
      : {}),
  };
}

const samePlace = (a: Place, b: Place) =>
  a.latitude === b.latitude && a.longitude === b.longitude && a.name === b.name;

function applyHash() {
  const { place, ...rest } = parseHash(location.hash);
  if (place && !samePlace(place, useScene.getState().place)) setPlace(place);
  useScene.setState(rest);
  return rest;
}

/** 由网址恢复场景，并让网址跟随场景变化；返回停止函数。没有指定时间时，从当晚天黑开始。 */
export function syncUrl() {
  if (applyHash().timeMs === undefined) {
    const state = useScene.getState();
    useScene.setState({ timeMs: nextDarkTime(Date.now(), siteOf(state)) });
  }
  let timer = 0;
  const unsubscribe = useScene.subscribe((state, previous) => {
    const { place, timeMs, rate, pointing } = previous;
    if (
      state.place === place &&
      state.timeMs === timeMs &&
      state.rate === rate &&
      state.pointing === pointing
    )
      return;
    window.clearTimeout(timer);
    timer = window.setTimeout(
      () => history.replaceState(null, '', formatHash(useScene.getState())),
      WRITE_DELAY_MS,
    );
  });
  window.addEventListener('hashchange', applyHash);
  return () => {
    unsubscribe();
    window.clearTimeout(timer);
    window.removeEventListener('hashchange', applyHash);
  };
}
