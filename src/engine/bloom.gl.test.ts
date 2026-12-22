import { DataTexture, FloatType, RGBAFormat, WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { BLOOM_LEVELS, Bloom } from './bloom.ts';
import { evaluateGlsl } from './evaluate-glsl.ts';

const SIZE = 256;

/** 把图像送入光晕，返回结果的逐像素值，已除以级数 */
function bloomOf(pixel: (x: number, y: number) => number) {
  const renderer = new WebGLRenderer();
  const data = new Float32Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++)
      data.fill(pixel(x, y), (y * SIZE + x) * 4, (y * SIZE + x + 1) * 4);
  const source = new DataTexture(data, SIZE, SIZE, RGBAFormat, FloatType);
  source.needsUpdate = true;
  const bloom = new Bloom();
  bloom.resize(SIZE, SIZE);
  bloom.render(renderer, source);
  const values = evaluateGlsl(
    renderer,
    SIZE,
    {
      declarations: 'uniform sampler2D map;',
      body: `color = texture(map, gl_FragCoord.xy / ${SIZE}.0) / ${BLOOM_LEVELS}.0;`,
    },
    { map: { value: bloom.texture } },
  );
  bloom.dispose();
  renderer.dispose();
  return values.map(([value]) => value);
}

it('均匀画面经过光晕后亮度不变', () => {
  for (const value of bloomOf(() => 0.5)) expect(value).toBeCloseTo(0.5, 2);
});

it('亮点的光晕向外单调衰减，近似与角距离的平方成反比', () => {
  const center = SIZE / 2;
  const values = bloomOf((x, y) => (Math.hypot(x + 0.5 - center, y + 0.5 - center) < 4 ? 1000 : 0));
  const at = (distance: number) => values[center * SIZE + center + distance];
  const [near, middle, far] = [12, 24, 48].map(at);
  expect(near).toBeGreaterThan(middle);
  expect(middle).toBeGreaterThan(far);
  for (const ratio of [near / middle, middle / far]) {
    expect(ratio).toBeGreaterThan(2);
    expect(ratio).toBeLessThan(8);
  }
});
