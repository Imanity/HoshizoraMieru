import { WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { fromHorizontal } from '../core/astro/horizontal.ts';
import { applyRefraction } from '../core/astro/refraction.ts';
import { angleBetween, normalize, RAD, type Vec3 } from '../core/math/vec3.ts';
import { atmosphereAt, MAGNITUDES_PER_DEPTH } from '../core/photometry/atmosphere.ts';
import { type SkyConditions, skyLuminance } from '../core/photometry/sky-brightness.ts';
import { evaluateGlsl } from './evaluate-glsl.ts';
import { createSkyUniforms, GLSL } from './sky-uniforms.ts';
import { SkyView } from './sky-view.ts';

const SIZE = 16;
const AIR_DENSITY = 0.7;
const ELEVATION_M = 1500;
const air = atmosphereAt(ELEVATION_M);

/** 每个像素对应一个方向：横向为方位，纵向为高度 −85° 至 85° */
const directionAt = (column: number, row: number): Vec3 =>
  fromHorizontal(((column + 0.5) / SIZE) * 2 * Math.PI, (((row + 0.5) / SIZE) * 170 - 85) * RAD);

const DIRECTION = `
  vec2 cell = gl_FragCoord.xy / ${SIZE}.0;
  float azimuth = cell.x * 2.0 * ${Math.PI};
  float altitude = radians(cell.y * 170.0 - 85.0);
  vec3 direction = vec3(cos(altitude) * sin(azimuth), cos(altitude) * cos(azimuth), sin(altitude));`;

function evaluate(expression: string, sky?: SkyConditions, exposure = 1) {
  const renderer = new WebGLRenderer();
  const uniforms = createSkyUniforms();
  const skyView = new SkyView(uniforms);
  uniforms.airDensity.value = AIR_DENSITY;
  uniforms.exposure.value = exposure;
  uniforms.rayleighDepth.value.set(...air.rayleigh).divideScalar(MAGNITUDES_PER_DEPTH);
  uniforms.aerosolDepth.value.set(...air.aerosol).divideScalar(MAGNITUDES_PER_DEPTH);
  if (sky) {
    uniforms.sunDirection.value.set(...sky.sun.direction);
    uniforms.moonDirection.value.set(...sky.moon.direction);
    skyView.render(renderer, sky, exposure);
  }
  const values = evaluateGlsl(
    renderer,
    SIZE,
    {
      declarations: GLSL.skyBrightness,
      body: `${DIRECTION} color = vec4(${expression}, 1.0);`,
    },
    uniforms,
  );
  skyView.dispose();
  renderer.dispose();
  return values.map((value, i) => ({
    direction: directionAt(i % SIZE, Math.floor(i / SIZE)),
    value,
  }));
}

// 曝光取各场景的典型值，以检验半精度查找表的量程
it.each([
  ['白天', 40, -30, 1e-4],
  ['日落', 0, -30, 1e-3],
  ['晨昏', -8, 20, 1],
  ['月夜', -50, 45, 30],
])('%s的天空亮度，查找表与 TypeScript 相差小于 3%', (_, sunAltitude, moonAltitude, exposure) => {
  const sky = {
    ...air,
    elevationM: ELEVATION_M,
    sun: { direction: fromHorizontal(1, sunAltitude * RAD), magnitude: -26.7 },
    moon: { direction: fromHorizontal(4, moonAltitude * RAD), magnitude: -11 },
  };
  for (const { direction, value } of evaluate('exposedSky(direction)', sky, exposure)) {
    const expected = skyLuminance(direction, sky);
    for (let c = 0; c < 3; c++)
      expect(Math.abs(value[c] / exposure / expected[c] - 1), `${direction}`).toBeLessThan(0.03);
  }
});

it('折射与 TypeScript 相差小于 20″，且反向变换可还原到 1′ 以内', () => {
  for (const { direction, value } of evaluate('applyRefraction(direction)'))
    expect(
      angleBetween(normalize(value), applyRefraction(direction, AIR_DENSITY)) / RAD,
    ).toBeLessThan(20 / 3600); // 软件渲染的三角函数本身有约 10″ 误差
  for (const { direction, value } of evaluate('removeRefraction(applyRefraction(direction))'))
    expect(angleBetween(normalize(value), direction) / RAD).toBeLessThan(1 / 60);
});
