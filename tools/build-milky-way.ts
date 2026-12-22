/**
 * 由 NASA Deep Star Maps 2020 生成 public/data/milky-way.jpg：
 * 未单独绘制的恒星（暗于 9 等）的弥散光，换算成物理亮度。标定依据见 docs/rendering.md。
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import { FloatType } from 'three';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { encodeMilkyWay } from '../src/core/photometry/milky-way.ts';
import { fetchCached } from './fetch-cached.ts';

const SOURCE =
  'https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004800/a004851';
const [WIDTH, HEIGHT] = [4096, 2048];
/** 底图数值 → cd/m²，由 49 个天区的 Gaia DR3 暗星（G > 11.5）总流量拟合，离散 0.13 等 */
const FAINT_SCALE = 1.273e-3;
/** 底图按 Gaia 的宽波段计亮度，偏红的天区须按颜色折算到 V 波段 */
const COLOR_EXPONENT = 0.71;
/** 亮星图数值 → cd/m²，由 6–9 等恒星的目录星等得到 */
const BRIGHT_SCALE = 1.25e-2;
/** 星表已收录的恒星在亮星图中占据的半径，像素 */
const STAR_RADIUS = 2;
/** 9–11.5 等恒星的光按此半径抹匀，像素；约 1° */
const BLUR_RADIUS = 6;

type Rgb = [number, number, number];
const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const wrap = (x: number) => (x + WIDTH) % WIDTH;

async function loadMap(name: string) {
  const file = await fetchCached(`${SOURCE}/${name}`, `nasa/${name}`);
  if (!file) throw new Error(`${name} 不存在`);
  const loader = new EXRLoader();
  loader.setDataType(FloatType);
  const { data } = loader.parse(new Uint8Array(file).buffer);
  return data as Float32Array;
}

/** 去掉星表中已有的恒星，返回剩余部分与有效像素的标记。 */
async function withoutCatalogStars(map: Float32Array) {
  const stars = await readFile(join(import.meta.dirname, '../public/data/stars.bin'));
  const valid = new Float32Array(WIDTH * HEIGHT).fill(1);
  for (let at = 0; at < stars.length; at += 12) {
    const [ra, dec] = [stars.readFloatLE(at), stars.readFloatLE(at + 4)];
    const x = Math.floor((0.5 - ra / (2 * Math.PI) + 1) * WIDTH);
    const y = Math.floor((dec / Math.PI + 0.5) * HEIGHT);
    const reach = Math.min(WIDTH / 2, Math.ceil(STAR_RADIUS / Math.cos(dec)));
    for (let j = -STAR_RADIUS; j <= STAR_RADIUS; j++)
      for (let i = -reach; i <= reach; i++)
        if (y + j >= 0 && y + j < HEIGHT) valid[(y + j) * WIDTH + wrap(x + i)] = 0;
  }
  const light = Float32Array.from(
    valid,
    (v, i) => v * luminance([map[i * 4], map[i * 4 + 1], map[i * 4 + 2]]),
  );
  return { light, valid };
}

/** 三次盒式模糊近似高斯；横向按纬度加宽 */
function blur(source: Float32Array) {
  let current = source;
  for (let pass = 0; pass < 3; pass++) {
    const rows = new Float32Array(source.length);
    for (let y = 0; y < HEIGHT; y++) {
      const reach = Math.min(
        WIDTH / 2 - 1,
        Math.round(BLUR_RADIUS / Math.cos(((y + 0.5) / HEIGHT - 0.5) * Math.PI)),
      );
      let sum = 0;
      for (let i = -reach; i <= reach; i++) sum += current[y * WIDTH + wrap(i)];
      for (let x = 0; x < WIDTH; x++) {
        rows[y * WIDTH + x] = sum / (2 * reach + 1);
        sum += current[y * WIDTH + wrap(x + reach + 1)] - current[y * WIDTH + wrap(x - reach)];
      }
    }
    const columns = new Float32Array(source.length);
    const clamp = (y: number) => Math.min(HEIGHT - 1, Math.max(0, y));
    for (let x = 0; x < WIDTH; x++) {
      let sum = 0;
      for (let j = -BLUR_RADIUS; j <= BLUR_RADIUS; j++) sum += rows[clamp(j) * WIDTH + x];
      for (let y = 0; y < HEIGHT; y++) {
        columns[y * WIDTH + x] = sum / (2 * BLUR_RADIUS + 1);
        sum +=
          rows[clamp(y + BLUR_RADIUS + 1) * WIDTH + x] - rows[clamp(y - BLUR_RADIUS) * WIDTH + x];
      }
    }
    current = columns;
  }
  return current;
}

const faint = await loadMap('milkyway_2020_4k.exr');
const { light, valid } = await withoutCatalogStars(await loadMap('hiptyc_2020_4k.exr'));
const [smoothLight, coverage] = [blur(light), blur(valid)];

const pixels = Buffer.alloc(WIDTH * HEIGHT * 4);
for (let y = 0; y < HEIGHT; y++)
  for (let x = 0; x < WIDTH; x++) {
    const i = y * WIDTH + x;
    const [r, g, b]: Rgb = [faint[i * 4], faint[i * 4 + 1], faint[i * 4 + 2]];
    const toVisual = (Math.max(b, 1e-6) / Math.max(r, 1e-6)) ** COLOR_EXPONENT;
    const bright = (BRIGHT_SCALE * smoothLight[i]) / Math.max(coverage[i], 1e-3);
    // EXR 解码后首行为南天极，JPEG 首行为北天极
    const at = ((HEIGHT - 1 - y) * WIDTH + x) * 4;
    [r, g, b].forEach((value, c) => {
      pixels[at + c] = Math.round(255 * encodeMilkyWay(FAINT_SCALE * toVisual * value + bright));
    });
  }
const { data } = jpeg.encode({ data: pixels, width: WIDTH, height: HEIGHT }, 88);
await writeFile(join(import.meta.dirname, '../public/data/milky-way.jpg'), data);
console.log(`银河底图 ${(data.length / 1e6).toFixed(1)} MB`);
