import {
  celestialToHorizontal,
  computeBody,
  illuminatedFraction,
} from 'keshiki-engine/core/astro/ephemeris';
import { fromHorizontal, type Site } from 'keshiki-engine/core/astro/horizontal';
import { nightEvents } from 'keshiki-engine/core/astro/night';
import type { Span } from 'keshiki-engine/core/astro/passage';
import { rotateInverse } from 'keshiki-engine/core/math/mat3';
import { RAD, toLonLat } from 'keshiki-engine/core/math/vec3';
import { type Aim, type CameraSetup, fieldOfView } from 'keshiki-engine/core/optics/camera';
import type { CameraSettings } from 'keshiki-engine/core/photometry/exposure';
import { STANDING } from 'keshiki-engine/core/terrain/skyline';
import { formatOffset, toWallClock } from 'keshiki-engine/core/time/zone';
import type { Place } from 'keshiki-engine/state/scene';
import type { Panorama } from '../core/planner/arch.ts';
import type { MeteorNight } from '../core/planner/meteor-night.ts';
import type { Scheme } from '../core/planner/meteor-plan.ts';
import { aimAt, type Framing, type Segment } from '../core/planner/segments.ts';
import { framesIn, suppliesFor } from '../core/planner/supplies.ts';
import {
  formatAzimuth,
  formatCamera,
  formatCoordinates,
  formatDegrees,
  formatEyeHeight,
  formatGrid,
  formatPercent,
  formatPurpose,
  formatRange,
  formatShutter,
  nearestMinute,
} from './format.ts';

interface ShotListInput {
  place: Place;
  timeZone: string;
  night: MeteorNight;
  /** 眼睛离地的高度；night.site 的海拔已包含在内 */
  eyeHeightM: number;
  scheme: Scheme;
  camera: CameraSetup;
  settings: CameraSettings;
  segments: Segment[];
  /** 各段的编号 */
  labels: string[];
  /** 预计数量的范围 */
  estimate: { each: [number, number][]; total: [number, number] };
  /** 底图的拼接方案；没有底图时为 null */
  panorama: Panorama | null;
}

interface Entry {
  label: string;
  title: string;
  time: string;
  lines: string[];
}

interface ShotList {
  title: string;
  facts: [name: string, value: string][];
  entries: Entry[];
  notes: string[];
}

const formatAim = ({ azimuth, altitude, roll }: Aim) =>
  `方位 ${formatAzimuth(azimuth)}，高 ${formatDegrees(altitude)}${Math.abs(roll) > 1e-3 ? `，倾 ${formatDegrees(roll)}` : ''}`;

/** 例如 赤经 3h 12m，赤纬 58° */
function formatTarget(framing: Framing, { site }: MeteorNight) {
  const [from] = framing.span;
  const { azimuth, altitude } = aimAt(framing, from, site);
  const direction = rotateInverse(
    celestialToHorizontal(from, site),
    fromHorizontal(azimuth, altitude),
  );
  const [longitude, latitude] = toLonLat(direction);
  const minutes = Math.round((((longitude / RAD + 360) % 360) * 1440) / 360) % 1440;
  return `赤经 ${Math.floor(minutes / 60)}h ${minutes % 60}m，赤纬 ${formatDegrees(latitude, 0)}`;
}

/** 前景与底图之外，连拍的张数 */
const burstOf = ({ purpose, span }: Segment, shutterS: number) =>
  purpose === 'meteors' ? framesIn(span, shutterS) : 0;

function describeFraming(framing: Framing, input: ShotListInput, count: [number, number]) {
  const { night, settings } = input;
  if (framing.purpose === 'foreground')
    return [formatAim(framing.aim), '按现场光线另定曝光，低 ISO 拍几张'];
  const burst = `连拍 ${burstOf(framing, settings.shutterS)} 张，预计 ${formatRange(count)} 颗`;
  return framing.guide === 'tracker'
    ? [
        `赤道仪对准 ${formatTarget(framing, night)}`,
        `开始时 ${formatAim(aimAt(framing, framing.span[0], night.site))}`,
        burst,
      ]
    : [formatAim(framing.aim), burst];
}

function describeTiles(panorama: Panorama | null) {
  if (!panorama) return [];
  return [
    `${formatGrid(panorama)}，共 ${panorama.tiles.length} 张，依次为`,
    ...panorama.tiles.map((aim, i) => `${i + 1}. ${formatAim(aim)}`),
  ];
}

function notesFor(scheme: Scheme, { refraction }: Site) {
  return [
    '方位以真北为准。用指南针时，先按当地磁偏角换算。',
    ...(refraction === false ? ['推算没有计入大气折射，地平附近与实际所见不同。'] : []),
    '关闭长时间曝光降噪，否则每张之后都要停顿同样长的时间。',
    ...(scheme === 'tracked' ? ['天黑后先对极轴，再开始跟踪。'] : []),
    ...(scheme === 'panorama' ? ['每段开始时重新对准，之后机位不动，直到下一段。'] : []),
    '夜里镜头容易结露，备好加热带；低温会缩短电池续航。',
    '数量是粗略估计，不是预报。',
  ];
}

/** 把计划写成可以带到现场的清单 */
export function buildShotList(input: ShotListInput): ShotList {
  const {
    place,
    eyeHeightM,
    timeZone,
    night,
    camera,
    settings,
    segments,
    labels,
    estimate,
    panorama,
  } = input;
  const { noonMs, site, shower } = night;
  const clock = (timeMs: number) => nearestMinute(timeMs, timeZone).time;
  const period = (span: Span) => span.map(clock).join('—');
  const { moonrise, moonset } = nightEvents(noonMs, site);
  const moonFraction = illuminatedFraction(
    computeBody('Moon', (night.dark[0] + night.dark[1]) / 2, site),
  );
  const moon = [
    `月面 ${formatPercent(moonFraction)}`,
    ...(moonrise === null ? [] : [`月出 ${clock(moonrise)}`]),
    ...(moonset === null ? [] : [`月落 ${clock(moonset)}`]),
  ];
  const [across, up] = fieldOfView(camera);
  const frames =
    segments.reduce((sum, segment) => sum + burstOf(segment, settings.shutterS), 0) +
    (panorama?.tiles.length ?? 0);
  const hours = segments.reduce((sum, { span }) => sum + span[1] - span[0], 0) / 3_600_000;
  const { gigabytes, batteries } = suppliesFor(frames, camera.sensor.megapixels, hours);
  return {
    title: `${shower.names[0]}拍摄清单`,
    facts: [
      [
        '日期',
        `${toWallClock(noonMs, timeZone).date} 傍晚至次日清晨，当地时间 ${formatOffset(noonMs, timeZone)}`,
      ],
      [
        '机位',
        `${place.name}，${formatCoordinates(place.latitude, place.longitude)}，海拔 ${Math.round(site.elevationM - eyeHeightM)} 米${eyeHeightM === STANDING.eyeHeightM ? '' : `，${formatEyeHeight(eyeHeightM)}`}`,
      ],
      ['天黑', `${period(night.dark)}，${moon.join('，')}`],
      [
        '器材',
        `${formatCamera(camera)}，视场 ${formatDegrees(across, 0)} × ${formatDegrees(up, 0)}`,
      ],
      ['曝光', `f/${settings.aperture}，${formatShutter(settings.shutterS)}，ISO ${settings.iso}`],
      ['预计拍到', `${formatRange(estimate.total)} 颗`],
      ['张数', `约 ${frames} 张 RAW，${Math.ceil(gigabytes)} GB`],
      ['电池', `至少 ${batteries} 块，或外接供电`],
    ],
    entries: segments.map((segment, i) => ({
      label: labels[i],
      title: formatPurpose(segment.purpose),
      time: period(segment.span),
      lines:
        segment.purpose === 'panorama'
          ? describeTiles(panorama)
          : describeFraming(segment, input, estimate.each[i]),
    })),
    notes: notesFor(input.scheme, site),
  };
}

/** 纯文本，供复制与下载 */
export const shotListText = ({ title, facts, entries, notes }: ShotList) =>
  [
    title,
    '',
    ...facts.map(([name, value]) => `${name}：${value}`),
    ...entries.flatMap((entry) => [
      '',
      `${entry.time}  [${entry.label}] ${entry.title}`,
      ...entry.lines.map((line) => `  ${line}`),
    ]),
    '',
    ...notes.map((note) => `· ${note}`),
    '',
  ].join('\n');
