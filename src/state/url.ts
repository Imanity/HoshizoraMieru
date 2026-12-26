import { nextDarkTime } from 'keshiki-engine/core/astro/night';
import { RAD } from 'keshiki-engine/core/math/vec3';
import { EYE_HEIGHT_RANGE_M, type Outlook, STANDING } from 'keshiki-engine/core/terrain/skyline';
import { type Place, siteOf } from 'keshiki-engine/state/scene';
import { addPlan, applyPlan } from './plan-url.ts';
import { recall, remember } from './storage.ts';
import { type AppState, setPlace, useScene } from './store.ts';

/** 连续操作结束后再写入，浏览器会限制过于频繁的历史记录更新 */
const WRITE_DELAY_MS = 400;
const SESSION_KEY = 'hoshizora:session';
/** 拍摄计划的时间过去这么久后，不再停留在那一夜 */
const PLAN_EXPIRES_MS = 12 * 3_600_000;
/** 早先的默认机位，在树林里。没有换过机位的人，本机记着的仍是它 */
const FORMER_DEFAULT = { lat: '30.98790', lon: '102.85120' };

const degrees = (radians: number, digits: number) => (radians / RAD).toFixed(digits);

type Shareable = Pick<AppState, 'place' | 'outlook' | 'timeMs' | 'rate' | 'pointing'>;
/** 写入网址的部分 */
const WRITTEN = [
  'place',
  'outlook',
  'timeMs',
  'rate',
  'pointing',
  'framing',
  'plan',
  'cameraSettings',
] as const satisfies (keyof AppState)[];

/** 秒数为零时省略；过境与食既等差几秒，画面就不同 */
const formatTime = (timeMs: number) =>
  `${new Date(timeMs).toISOString().slice(0, 19).replace(/:00$/, '')}Z`;

/**
 * 场景 → 网址片段。片段不会发送给服务器，机位只留在用户手中。
 * 实时模式不写时间；但拍摄计划离不开日期，显示画框时总是写入。
 */
export function formatHash(state: AppState) {
  const { place, outlook, timeMs, rate, pointing, framing } = state;
  const parameters = new URLSearchParams({
    lat: degrees(place.latitude, 5),
    lon: degrees(place.longitude, 5),
    name: place.name,
    ...(outlook.eyeHeightM === STANDING.eyeHeightM ? {} : { h: `${outlook.eyeHeightM}` }),
    ...(outlook.refraction ? {} : { refraction: '0' }),
    ...(rate === 1 && !framing ? {} : { t: formatTime(timeMs) }),
    az: degrees(pointing.azimuth, 4),
    alt: degrees(pointing.altitude, 4),
    fov: degrees(pointing.fov, 3),
  });
  addPlan(parameters, state);
  return `#${parameters}`;
}

/** 可以分享的完整网址 */
export const shareUrl = () =>
  `${location.origin}${location.pathname}${formatHash(useScene.getState())}`;

/** 网址中省略的部分为默认值 */
function parseOutlook(parameters: URLSearchParams): Outlook {
  const [lowest, highest] = EYE_HEIGHT_RANGE_M;
  const height = Number(parameters.get('h'));
  return {
    eyeHeightM: height >= lowest && height <= highest ? height : STANDING.eyeHeightM,
    refraction: parameters.get('refraction') !== '0',
  };
}

const sameOutlook = (a: Outlook, b: Outlook) =>
  a.eyeHeightM === b.eyeHeightM && a.refraction === b.refraction;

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
      ? {
          place: { latitude, longitude, name: parameters.get('name') || '未命名机位' },
          outlook: parseOutlook(parameters),
        }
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
  const { place, outlook, ...rest } = parseHash(location.hash);
  const current = useScene.getState();
  // 先换高度：地形随机位一起载入，只算一次天际线
  if (outlook && !sameOutlook(outlook, current.outlook)) useScene.setState({ outlook });
  if (place && !samePlace(place, current.place)) setPlace(place);
  useScene.setState(rest);
  applyPlan(new URLSearchParams(location.hash.slice(1)));
  return rest;
}

/**
 * 上次离开时的网址片段 → 这次打开的起点。从主屏幕打开时没有网址参数，机位与计划由此恢复。
 * 时间只为尚未结束的计划保留，否则会停在过去的某一夜。
 */
export function resumeFrom(session: string, nowMs: number) {
  const parameters = new URLSearchParams(session.replace(/^#/, ''));
  const planned = parameters.has('plan') && Date.parse(parameters.get('t') ?? '');
  if (!planned || planned < nowMs - PLAN_EXPIRES_MS)
    for (const key of ['t', 'seg']) parameters.delete(key);
  if (Object.entries(FORMER_DEFAULT).every(([key, value]) => parameters.get(key) === value))
    for (const key of ['lat', 'lon', 'name', 'az', 'alt', 'fov']) parameters.delete(key);
  return `#${parameters}`;
}

/** 由网址恢复场景，并让网址跟随场景变化；返回停止函数。没有指定时间时，从当晚天黑开始。 */
export function syncUrl() {
  const session = recall(SESSION_KEY);
  if (session && location.hash.length <= 1)
    history.replaceState(null, '', resumeFrom(session, Date.now()));
  if (applyHash().timeMs === undefined) {
    const state = useScene.getState();
    useScene.setState({ timeMs: nextDarkTime(Date.now(), siteOf(state)) });
  }
  remember(SESSION_KEY, formatHash(useScene.getState()));
  let timer = 0;
  const unsubscribe = useScene.subscribe((state, previous) => {
    if (WRITTEN.every((key) => state[key] === previous[key])) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const hash = formatHash(useScene.getState());
      history.replaceState(null, '', hash);
      remember(SESSION_KEY, hash);
    }, WRITE_DELAY_MS);
  });
  window.addEventListener('hashchange', applyHash);
  return () => {
    unsubscribe();
    window.clearTimeout(timer);
    window.removeEventListener('hashchange', applyHash);
  };
}
