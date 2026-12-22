/**
 * 由 3 级 DSS 瓦片的统计生成影像与其他图层衔接所需的贴图：
 * - public/data/dss-plate.jpg：底片底色。各张底片的底色与颜色不同，不扣除会看到拼板；
 * - public/data/dss-resolved.jpg：影像中的恒星占银河底图亮度的比例，避免星光重复；
 * - public/data/nebulae.jpg：星云与邻近星系的亮度，广角下代替影像。
 * 原理见 docs/rendering.md。须在 build-milky-way.ts 之后运行；瓦片约 35 MB，缓存在 .cache/。
 */
import { dot, fromLonLat, RAD, type Vec3 } from '../src/core/math/vec3.ts';
import { DSS_PLATE_LIMIT, DSS_ZERO_POINT, dssLuminance } from '../src/core/photometry/dss.ts';
import { encodeLuminance } from '../src/core/photometry/luminance-map.ts';
import { loadTiles, locate, TILE_SIZE } from './dss-sampler.ts';
import { loadSkyMap, saveSkyMap, skyMapDirection } from './sky-map.ts';

const ORDER = 3;
/** 每像素约 7′，与下面的小格相当，足以贴合底片的边缘 */
const WIDTH = 3072;
/** 统计亮度的小格边长，瓦片像素；约 6.9′ */
const CELL = 8;
const CELLS = TILE_SIZE / CELL;
const GALACTIC_POLE = fromLonLat(192.8595 * RAD, 27.1283 * RAD);

const toLuminance = Float64Array.from({ length: 256 }, (_, i) => dssLuminance(i / 255));

/** 瓦片中每个小格、每个颜色通道的亮度中位数与平均值 */
function summarize(image: Uint8Array) {
  const median = new Float32Array(CELLS * CELLS * 3);
  const mean = new Float32Array(CELLS * CELLS * 3);
  const values = new Uint8Array(CELL * CELL);
  for (let i = 0; i < median.length; i++) {
    const cell = Math.floor(i / 3);
    const corner = Math.floor(cell / CELLS) * CELL * TILE_SIZE + (cell % CELLS) * CELL;
    let sum = 0;
    for (let j = 0; j < values.length; j++) {
      const at = corner + Math.floor(j / CELL) * TILE_SIZE + (j % CELL);
      values[j] = image[at * 4 + (i % 3)];
      sum += toLuminance[values[j]];
    }
    median[i] = toLuminance[values.sort()[values.length >> 1]];
    mean[i] = sum / values.length;
  }
  return { median, mean };
}

const images = await loadTiles(
  ORDER,
  Array.from({ length: 12 * 4 ** ORDER }, (_, i) => i),
);
const tiles = new Map([...images].map(([tile, image]) => [tile, summarize(image)]));
const milkyWay = await loadSkyMap('milky-way.jpg');

/** 某贴图像素处的统计值与银河底图的亮度 */
function statisticsAt(x: number, y: number) {
  const { ra, dec } = skyMapDirection(x, y, WIDTH);
  const direction = fromLonLat(ra, dec);
  const { tile, ne, nw } = locate(direction, ORDER);
  const summary = tiles.get(tile);
  if (!summary) throw new Error(`缺少瓦片 ${ORDER}/${tile}`);
  const at = (Math.floor(ne / CELL) * CELLS + Math.floor(nw / CELL)) * 3;
  const starlight = milkyWay(ra, dec);
  return [0, 1, 2].map((c) => ({
    median: summary.median[at + c],
    mean: summary.mean[at + c],
    starlight: starlight[c],
  }));
}

type Statistics = ReturnType<typeof statisticsAt>[number];
const saveStatistics = (name: string, toValue: (statistics: Statistics) => number) =>
  saveSkyMap(name, WIDTH, (x, y) => statisticsAt(x, y).map(toValue) as Vec3);

await saveStatistics('dss-plate.jpg', ({ median }) => median / DSS_PLATE_LIMIT);

/** 比例按约 20′ 见方统计：更小的范围内恒星太少，起伏很大 */
const SHARE_STEP = 3;
await saveSkyMap('dss-resolved.jpg', WIDTH / SHARE_STEP, (x, y) => {
  const block = Array.from({ length: SHARE_STEP ** 2 }, (_, i) =>
    statisticsAt(x * SHARE_STEP + (i % SHARE_STEP), y * SHARE_STEP + Math.floor(i / SHARE_STEP)),
  );
  return [0, 1, 2].map((c) => {
    const resolved = block.reduce(
      (sum, cell) => sum + cell[c].mean - Math.min(cell[c].median, DSS_PLATE_LIMIT),
      0,
    );
    const starlight = block.reduce((sum, cell) => sum + cell[c].starlight, 0);
    return resolved / Math.max(1e-7, starlight);
  }) as Vec3;
});
await saveStatistics('nebulae.jpg', ({ median, starlight }) =>
  encodeLuminance(median - DSS_PLATE_LIMIT - starlight),
);

// DSS_PLATE_LIMIT 的依据：银纬 30° 以上底色的分布
const HIGH_LATITUDE = 0.5; // sin 30°
const plates: number[] = [];
for (let y = 0; y < WIDTH / 2; y += 2)
  for (let x = 0; x < WIDTH; x += 2) {
    const { ra, dec } = skyMapDirection(x, y, WIDTH);
    if (Math.abs(dec) < 1 && Math.abs(dot(fromLonLat(ra, dec), GALACTIC_POLE)) > HIGH_LATITUDE)
      plates.push(...statisticsAt(x, y).map(({ median }) => median / DSS_ZERO_POINT));
  }
const sorted = Float32Array.from(plates).sort();
const quantiles = [0.5, 0.9, 0.97, 0.99, 0.999].map(
  (q) => `${q * 100}% ${sorted[Math.floor(q * (sorted.length - 1))].toFixed(3)}`,
);
console.log(`银纬 30° 以上的底色，以 22 等为单位：${quantiles.join('，')}`);
