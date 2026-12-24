import { DAY_MS } from 'keshiki-engine/core/astro/night';
import { RAD } from 'keshiki-engine/core/math/vec3';
import {
  type Aim,
  ASPECT_RATIOS,
  type AspectRatio,
  type CameraSetup,
  FOCAL_LENGTH_RANGE_MM,
} from 'keshiki-engine/core/optics/camera';
import type { CameraSettings } from 'keshiki-engine/core/photometry/exposure';
import type { ArchOptions } from '../core/planner/arch.ts';
import type { Scheme } from '../core/planner/meteor-plan.ts';
import { type Framing, MOST_FRAMINGS, type Segment } from '../core/planner/segments.ts';
import { isEdited } from './meteor-plan.ts';
import { nightMsOf } from './night.ts';
import { type AppState, type ShootingPlan, useScene } from './store.ts';

const MODES: ShootingPlan['mode'][] = ['single', 'arch', 'meteors'];
const ASPECTS = Object.keys(ASPECT_RATIOS) as AspectRatio[];
const SCHEMES: Scheme[] = ['fixed', 'tracked', 'panorama', 'fisheye'];
const PURPOSES = { m: 'meteors', f: 'foreground', p: 'panorama' } as const;
const GUIDES = { g: 'ground', s: 'stars', t: 'tracker' } as const;
/** 底图、前景各一段，其余为等流星的画幅 */
const MOST_SEGMENTS = MOST_FRAMINGS + 2;

/** 各数值的范围；同一项的数值以 _ 相连，网址中不必转义 */
const RANGES = {
  sensor: [1, 200],
  megapixels: [1, 500],
  aperture: [0.5, 64],
  shutterS: [1 / 8000, 3600],
  iso: [25, 1_000_000],
  azimuth: [0, 360],
  altitude: [-90, 90],
  roll: [-180, 180],
  percent: [0, 90],
  margin: [0, 90],
  count: [1, 40],
  tint: [0, MOST_FRAMINGS - 1],
} as const;
type Range = readonly [min: number, max: number];

const join = (...values: (number | string)[]) =>
  values.map((value) => (typeof value === 'number' ? +value.toPrecision(7) : value)).join('_');
const inDegrees = ({ azimuth, altitude, roll }: Aim) =>
  [azimuth, altitude, roll].map((angle) => +(angle / RAD).toFixed(2));

/** 按顺序读出各数值；缺失、多余或越界时为 null */
function numbers(text: string | null, ...ranges: Range[]) {
  const values = text ? text.split('_') : [];
  if (values.length !== ranges.length) return null;
  const parsed = values.map((value) => (value.trim() ? Number(value) : Number.NaN));
  const valid = parsed.every((value, i) => value >= ranges[i][0] && value <= ranges[i][1]);
  return valid ? parsed : null;
}

const toAim = ([azimuth, altitude, roll]: number[]): Aim => ({
  azimuth: azimuth * RAD,
  altitude: altitude * RAD,
  roll: roll * RAD,
});
const AIM = [RANGES.azimuth, RANGES.altitude, RANGES.roll];

/** 网址中的内容不可信，只认自身的键 */
const lookUp = <T extends string>(names: Record<string, T>, key: string) =>
  Object.hasOwn(names, key) ? names[key] : undefined;

const keyOf = <K extends string>(names: Record<K, string>, name: string) =>
  (Object.keys(names) as K[]).find((key) => names[key] === name) ?? '';

/** 世界时的时与分，如 2145 */
const toHhmm = (timeMs: number) => new Date(timeMs).toISOString().slice(11, 16).replace(':', '');

/** 这一夜（自 nightMs 起一天之内）的某时某分 */
function fromHhmm(text: string, nightMs: number) {
  const [, hours, minutes] = text.match(/^([01]\d|2[0-3])([0-5]\d)$/) ?? [];
  if (!hours) return Number.NaN;
  const midnight = Math.floor(nightMs / DAY_MS) * DAY_MS;
  const timeMs = midnight + (Number(hours) * 60 + Number(minutes)) * 60_000;
  return timeMs < nightMs ? timeMs + DAY_MS : timeMs;
}

function formatSegment(segment: Segment) {
  const [from, to] = segment.span.map(toHhmm);
  const purpose = keyOf(PURPOSES, segment.purpose);
  if (segment.purpose === 'panorama') return join(purpose, from, to);
  const { aim, guide, tint } = segment;
  return join(purpose, from, to, ...inDegrees(aim), keyOf(GUIDES, guide), tint);
}

function parseSegment(text: string, nightMs: number): Segment | null {
  const [purposeKey, from, to, ...rest] = text.split('_');
  const purpose = lookUp(PURPOSES, purposeKey);
  const span: Framing['span'] = [fromHhmm(from ?? '', nightMs), fromHhmm(to ?? '', nightMs)];
  if (!purpose || !(span[0] < span[1])) return null;
  if (purpose === 'panorama') return { purpose, span };
  const guide = lookUp(GUIDES, rest[3] ?? '');
  const values = numbers(rest.toSpliced(3, 1).join('_'), ...AIM, RANGES.tint);
  if (!guide || !values) return null;
  return { purpose, span, guide, aim: toAim(values), tint: Math.round(values[3]) };
}

/** 有一段不合格，或互相重叠时，整份作废 */
function parseSegments(texts: string[], nightMs: number): Segment[] | null {
  if (texts.length === 0 || texts.length > MOST_SEGMENTS) return null;
  const segments = texts.map((text) => parseSegment(text, nightMs));
  const valid = segments.filter((segment) => segment !== null);
  const ordered = valid.every(({ span }, i) => i === 0 || valid[i - 1].span[1] <= span[0]);
  return ordered && valid.length === texts.length ? valid : null;
}

/** 把正在显示的拍摄计划写入网址参数。自动生成的各段不写入，打开时重新生成。 */
export function addPlan(parameters: URLSearchParams, state: AppState) {
  const { plan, cameraSettings, framing } = state;
  if (!framing) return;
  const { sensor, focalLengthMm, aspect, portrait } = plan.camera;
  parameters.set('plan', plan.mode);
  parameters.set('sensor', join(sensor.widthMm, sensor.heightMm, sensor.megapixels));
  parameters.set('f', join(focalLengthMm));
  if (aspect) parameters.set('ratio', aspect.replace(':', '_'));
  if (portrait) parameters.set('portrait', '1');
  parameters.set('exp', join(cameraSettings.aperture, cameraSettings.shutterS, cameraSettings.iso));
  if (plan.mode === 'single') parameters.set('aim', join(...inDegrees(plan.aim)));
  if (plan.mode === 'arch' || plan.scheme === 'panorama') {
    const { overlap, skyMargin, groundMargin, grid } = plan.arch;
    const size = grid ? [grid.cols, grid.rows] : [];
    parameters.set('arch', join(overlap * 100, skyMargin / RAD, groundMargin / RAD, ...size));
  }
  if (plan.mode !== 'meteors') return;
  parameters.set('scheme', plan.scheme);
  if (plan.scheme === 'fisheye') parameters.set('fisheye', join(plan.fisheyeMm));
  if (plan.edited && isEdited(state))
    for (const segment of plan.edited.segments) parameters.append('seg', formatSegment(segment));
}

function parseCamera(parameters: URLSearchParams): Partial<CameraSetup> {
  const sensor = numbers(parameters.get('sensor'), RANGES.sensor, RANGES.sensor, RANGES.megapixels);
  const focalLength = numbers(parameters.get('f'), FOCAL_LENGTH_RANGE_MM);
  return {
    ...(sensor
      ? { sensor: { widthMm: sensor[0], heightMm: sensor[1], megapixels: sensor[2] } }
      : {}),
    ...(focalLength ? { focalLengthMm: focalLength[0] } : {}),
    aspect: ASPECTS.find((aspect) => aspect.replace(':', '_') === parameters.get('ratio')),
    portrait: parameters.get('portrait') === '1',
  };
}

function parseArch(text: string | null): ArchOptions | null {
  const margins = [RANGES.percent, RANGES.margin, RANGES.margin];
  const automatic = numbers(text, ...margins);
  const values = automatic ?? numbers(text, ...margins, RANGES.count, RANGES.count);
  if (!values) return null;
  const [percent, sky, ground, cols, rows] = values;
  return {
    overlap: percent / 100,
    skyMargin: sky * RAD,
    groundMargin: ground * RAD,
    grid: automatic ? null : { cols: Math.round(cols), rows: Math.round(rows) },
  };
}

function parseSettings(text: string | null): CameraSettings | null {
  const values = numbers(text, RANGES.aperture, RANGES.shutterS, RANGES.iso);
  return values && { aperture: values[0], shutterS: values[1], iso: values[2] };
}

const oneOf = <T extends string>(options: T[], text: string | null) =>
  options.find((option) => option === text);

/** 采用网址中的拍摄计划；须在机位与时间就绪之后调用。没有或无法识别时不变。 */
export function applyPlan(parameters: URLSearchParams) {
  const mode = oneOf(MODES, parameters.get('plan'));
  if (!mode) return;
  const state = useScene.getState();
  const { plan } = state;
  const aim = numbers(parameters.get('aim'), ...AIM);
  const scheme = oneOf(SCHEMES, parameters.get('scheme')) ?? plan.scheme;
  const fisheye = numbers(parameters.get('fisheye'), FOCAL_LENGTH_RANGE_MM);
  const nightMs = nightMsOf(state);
  const segments = parseSegments(parameters.getAll('seg'), nightMs);
  useScene.setState({
    framing: true,
    cameraSettings: parseSettings(parameters.get('exp')) ?? state.cameraSettings,
    layers: { ...state.layers, meteors: state.layers.meteors || mode === 'meteors' },
    plan: {
      ...plan,
      mode,
      scheme,
      camera: { ...plan.camera, ...parseCamera(parameters) },
      aim: aim ? toAim(aim) : plan.aim,
      arch: parseArch(parameters.get('arch')) ?? plan.arch,
      fisheyeMm: fisheye ? fisheye[0] : plan.fisheyeMm,
      edited: segments && { nightMs, place: state.place, scheme, segments },
    },
  });
}
