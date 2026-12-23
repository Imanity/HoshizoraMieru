import { type Comet, cometState } from '../core/astro/comet.ts';
import {
  BODY_IDS,
  type BodyId,
  celestialToHorizontal,
  computeBodies,
} from '../core/astro/ephemeris.ts';
import { fromHorizontal, type Site, toHorizontal } from '../core/astro/horizontal.ts';
import { airDensityRatio, applyRefraction } from '../core/astro/refraction.ts';
import { SHOWPIECES } from '../core/astro/showpieces.ts';
import { rotate } from '../core/math/mat3.ts';
import { angleBetween, combine, normalize, RAD, type Vec3 } from '../core/math/vec3.ts';
import { memoizeLast } from '../core/memoize.ts';
import { cameraView } from '../core/optics/camera.ts';
import type { ViewFrame } from '../core/optics/projection.ts';
import {
  type Atmosphere,
  aerosolScaleOf,
  atmosphereAt,
  transmittance,
} from '../core/photometry/atmosphere.ts';
import { beamThroughClouds, shadeUnder } from '../core/photometry/clouds.ts';
import { fullDiscLuminance, lommelSeeligerPhase } from '../core/photometry/discs.ts';
import {
  autoExposure,
  autoWhiteBalance,
  cameraExposure,
  meterLuminance,
  whiteBalanceGains,
} from '../core/photometry/exposure.ts';
import { buildSkyglow, type Skyglow } from '../core/photometry/light-pollution.ts';
import type { Atlas } from '../core/photometry/pollution-atlas.ts';
import {
  type LightSource,
  type SkyConditions,
  skyLuminance,
} from '../core/photometry/sky-brightness.ts';
import { magnitudeToIlluminance } from '../core/photometry/units.ts';
import { flatSkyline, type Skyline, skylineAltitude } from '../core/terrain/skyline.ts';
import { cloudRises } from '../core/weather/cloud-layers.ts';
import type { Weather } from '../core/weather/forecast.ts';
import { artificialSky } from '../state/light-pollution.ts';
import { shotsOf } from '../state/plan.ts';
import { type SceneState, type SkyPointing, siteOf } from '../state/scene.ts';
import { weatherOf } from '../state/weather.ts';
import type { FrameBody, FrameComet, FrameState, Lighting, Shots } from './frame.ts';
import { createTransition, type Size, type Viewpoint, viewFrom } from './viewpoint.ts';

const PLAIN = flatSkyline(0, 2);
/** 与 shaders/ground.frag.glsl 的反照率一致 */
const GROUND_ALBEDO = 0.15;

const computeSkyglow = (
  brightness: Atlas | null,
  latitude: number,
  longitude: number,
  elevationM: number,
) => brightness && buildSkyglow(brightness, { latitude, longitude, elevationM });

function airAt(elevationM: number, weather: Weather | null): Atmosphere {
  if (!weather) return atmosphereAt(elevationM);
  const { aerosolDepth, visibilityM } = weather;
  const scale = aerosolDepth === null ? 1 : aerosolScaleOf(aerosolDepth, elevationM);
  return atmosphereAt(elevationM, scale, visibilityM ?? undefined);
}

function computeSky(
  timeMs: number,
  latitude: number,
  longitude: number,
  elevationM: number,
  skyglow: Skyglow | null,
  weather: Weather | null,
) {
  const site: Site = { latitude, longitude, elevationM };
  const celestial = celestialToHorizontal(timeMs, site);
  const airDensity = airDensityRatio(elevationM);
  const states = computeBodies(timeMs, site);
  const bodies = Object.fromEntries(
    BODY_IDS.map((id): [BodyId, FrameBody] => {
      const apparent = applyRefraction(rotate(celestial, states[id].direction), airDensity);
      return [id, { id, ...states[id], apparent }];
    }),
  ) as Record<BodyId, FrameBody>;
  const atmosphere = airAt(elevationM, weather);
  const source = ({ apparent, magnitude }: FrameBody) => ({ direction: apparent, magnitude });
  const clear: SkyConditions = {
    ...atmosphere,
    elevationM,
    sun: source(bodies.Sun),
    moon: source(bodies.Moon),
    skyglow,
    clouds: null,
  };
  const clearLighting = computeLighting(clear, atmosphere.extinction);
  const sky: SkyConditions = weather
    ? {
        ...clear,
        clouds: {
          cover: weather.cover,
          rises: cloudRises(elevationM),
          shade: shadeUnder(weather.cover),
          skylight: clearLighting.skylight,
        },
      }
    : clear;
  return {
    celestial,
    airDensity,
    bodies,
    atmosphere,
    sky,
    lighting: weather ? computeLighting(sky, atmosphere.extinction) : clearLighting,
    weather,
  };
}

const DAY_MS = 86_400_000;
const NO_COMETS: FrameComet[] = [];
/** 比这更暗的彗星在最长的焦距下也难以看到 */
const FAINTEST_COMET = 16;
/** 根数不计摄动，只在历元前后一年内使用 */
const ELEMENTS_LIFETIME_MS = 366 * DAY_MS;

/** 数百颗彗星中绝大多数极暗，按日筛选一次即可 */
const brightComets = (comets: Comet[], day: number) =>
  comets.filter(({ elements }) => {
    const timeMs = day * DAY_MS;
    if (Math.abs(timeMs - (elements.epochMs ?? timeMs)) > ELEMENTS_LIFETIME_MS) return false;
    return cometState(elements, timeMs, null).magnitude < FAINTEST_COMET;
  });

const cometsAt = (
  comets: Comet[],
  timeMs: number,
  latitude: number,
  longitude: number,
  elevationM: number,
): FrameComet[] =>
  comets
    .map((comet) => {
      const state = cometState(comet.elements, timeMs, { latitude, longitude, elevationM });
      return { comet, ...state, direction: normalize(state.position) };
    })
    .sort((a, b) => a.magnitude - b.magnitude);

/** 地面受到的光。天光取四个方位、高度 40° 处的平均亮度，近似半球平均。 */
function computeLighting(sky: SkyConditions, extinction: Vec3): Lighting {
  const samples = [0, 90, 180, 270].map((azimuth) =>
    skyLuminance(fromHorizontal(azimuth * RAD, 40 * RAD), sky),
  );
  const beam = ({ direction, magnitude }: LightSource): Vec3 => {
    if (direction[2] <= 0) return [0, 0, 0];
    const passed = sky.clouds ? beamThroughClouds(sky.clouds.cover, direction[2]) : 1;
    const illuminance = passed * magnitudeToIlluminance(magnitude);
    return transmittance(direction[2], extinction).map((t) => t * illuminance) as Vec3;
  };
  return {
    skylight: [0, 1, 2].map(
      (i) => (Math.PI * samples.reduce((sum, sample) => sum + sample[i], 0)) / samples.length,
    ) as Vec3,
    sunlight: beam(sky.sun),
    moonlight: beam(sky.moon),
  };
}

/** 测光方向不低于此高度：更低处的天空不代表整个画面 */
const LOWEST_METERING = Math.sin(10 * RAD);
/** 测光点相对画面中心的位置（右、上），以视场为单位 */
const METERING_POINTS = [
  [0, 0],
  [0.3, 0],
  [-0.3, 0],
  [0, 0.2],
  [0, -0.2],
];
/** 行星的测光圈占视场的比例：放大到能看出圆面时才对它测光 */
const PLANET_SPOT = 0.005;
const PLANETS_WITH_DISC = ['Venus', 'Mars', 'Jupiter', 'Saturn'] as const;

type Sky = ReturnType<typeof computeSky>;

/** 画面的平均亮度，cd/m²；放大到日月、行星或明亮的星云、星团时以它们为准。 */
function meter({ bodies, celestial, sky, lighting }: Sky, view: ViewFrame) {
  const { forward, right, up, fov } = view;
  const disc = ({ apparent, magnitude, angularRadius }: FrameBody, phase = 1) => ({
    luminance: fullDiscLuminance(magnitude, angularRadius, phase),
    angularRadius,
    separation: angleBetween(forward, apparent),
  });
  const scene = METERING_POINTS.map(([x, y]) => {
    const [east, north, height] = combine([1, forward], [x * fov, right], [y * fov, up]);
    const direction = normalize([east, north, Math.max(LOWEST_METERING, height)]);
    // 暗夜里的云比天空更黑，不应因此增加曝光
    const luminance = Math.max(
      ...[sky, { ...sky, clouds: null }].map(
        (conditions) => skyLuminance(direction, conditions)[1],
      ),
    );
    // 白天的地面可能比天空亮；夜里的地面很暗，不应因此增加曝光
    return height < 0 ? Math.max(luminance, groundLuminance(lighting)) : luminance;
  });
  const cores = SHOWPIECES.map(({ center, core: { angularRadius, luminance } }) => ({
    luminance: luminance + scene[0],
    angularRadius,
    separation: angleBetween(forward, rotate(celestial, center)),
  }));
  return meterLuminance(
    scene,
    [
      ...cores,
      disc(bodies.Sun),
      disc(bodies.Moon, lommelSeeligerPhase(bodies.Moon.phaseAngle)),
      ...PLANETS_WITH_DISC.map((id) => ({ ...disc(bodies[id]), spot: PLANET_SPOT })),
    ],
    fov,
  );
}

/** 地面的平均亮度，阳光按 60° 入射角计 */
const groundLuminance = ({ skylight, sunlight }: Lighting) =>
  (GROUND_ALBEDO * (skylight[1] + sunlight[1] / 2)) / Math.PI;

/** 光源在天际线以上的程度，0–1；在其升落时用约一个视直径过渡 */
function clearance({ apparent, angularRadius }: FrameBody, skyline: Skyline) {
  const [azimuth, altitude] = toHorizontal(apparent);
  const above = altitude - skylineAltitude(skyline, azimuth);
  return Math.min(1, Math.max(0, 0.5 + above / (2 * angularRadius)));
}

/** 手动曝光按相机参数，否则按测光结果。 */
const exposureOf = (state: SceneState, luminance: number) => {
  const { viewing, manualExposure, cameraSettings, exposureEv } = state;
  return viewing === 'camera' && manualExposure
    ? cameraExposure(cameraSettings)
    : autoExposure(luminance, viewing === 'eye') * 2 ** exposureEv;
};

/** 飞行目的地的视线；取景器中视场不变 */
const goalOf = (current: Viewpoint, destination: SkyPointing, size: Size) =>
  viewFrom(
    { ...current, ...destination, fov: current.k > 0 ? destination.fov : current.fov },
    size,
  );

/** 计划中每一张的画面 */
function shotsIn(state: SceneState): Shots {
  const { plan, viewfinder } = state;
  const { aims, selected } = shotsOf(state);
  const views = aims.map((aim) => cameraView(plan.camera, aim));
  return { views, selected, movable: plan.mode === 'single' && !viewfinder, viewfinder };
}

export function createFrameBuilder() {
  const skyglowAt = memoizeLast(computeSkyglow);
  const skyAt = memoizeLast(computeSky);
  const gainsAt = memoizeLast(whiteBalanceGains);
  const brightCometsOn = memoizeLast(brightComets);
  const cometsNow = memoizeLast(cometsAt);
  const transition = createTransition();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  return (
    state: SceneState,
    canvas: { width: number; height: number; pixelRatio: number },
    now: number,
  ): FrameState => {
    const { destination, layers, terrain, timeMs, viewing, cameraBody } = state;
    const site = siteOf(state);
    const { latitude, longitude, elevationM } = site;
    const skyglow = layers.lightPollution
      ? skyglowAt(artificialSky(state), latitude, longitude, elevationM)
      : null;
    const weather = layers.weather ? weatherOf(state) : null;
    const sky = skyAt(timeMs, latitude, longitude, elevationM, skyglow, weather);
    const { viewpoint, moving } = transition(state, canvas, now);
    const view = viewFrom(viewpoint, canvas);
    const skyline = terrain.skyline ?? PLAIN;
    const luminance = meter(sky, view);
    const candidates = brightCometsOn(state.comets.items, Math.round(timeMs / DAY_MS));
    return {
      ...sky,
      ...canvas,
      site,
      view,
      moving,
      destination: destination && goalOf(viewpoint, destination, canvas),
      shots: state.framing ? shotsIn(state) : null,
      skyline,
      clearance: [clearance(sky.bodies.Sun, skyline), clearance(sky.bodies.Moon, skyline)],
      viewing,
      cameraBody,
      exposure: exposureOf(state, luminance),
      whiteBalance: gainsAt(state.whiteBalanceK ?? autoWhiteBalance(luminance)),
      animateStars: viewing === 'eye' && !reducedMotion.matches,
      layers,
      comets: layers.comets
        ? cometsNow(candidates, timeMs, latitude, longitude, elevationM)
        : NO_COMETS,
      catalog: state.catalog.items,
      selection: state.selection,
      panels: state.panels,
      timeMs,
      now,
    };
  };
}
