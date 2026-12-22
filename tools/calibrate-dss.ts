/**
 * 标定 DSS 彩色瓦片的反拉伸：对目录中有可靠总星等的天体做孔径测光，
 * 求使「影像总亮度 = 目录星等」离散最小的 a 与零点。结论见 docs/rendering.md。
 */
import { combine, cross, fromLonLat, normalize, RAD } from '../src/core/math/vec3.ts';
import { loadTiles, locate, TILE_SIZE } from './dss-sampler.ts';
import { fetchCached } from './fetch-cached.ts';

const CATALOG =
  'https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/NGC.csv';
const NAMES = [
  'NGC0224',
  'NGC0598',
  'NGC3031',
  'NGC5457',
  'NGC5194',
  'NGC4594',
  'NGC0891',
  'NGC6205',
  'NGC0104',
  'NGC5139',
  'NGC1976',
  'NGC6523',
];
const ORDER = Number(process.argv[2] ?? 6);
const PIXEL = (Math.sqrt(Math.PI / 3) / (2 ** ORDER * TILE_SIZE) / RAD) * 3600; // 角秒

const sexagesimal = (text: string) => {
  const [d, m, s] = text.replace(/[+-]/, '').split(':').map(Number);
  return (text.startsWith('-') ? -1 : 1) * (d + m / 60 + s / 3600);
};
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

const csv = (await fetchCached(CATALOG, 'NGC.csv'))?.toString('utf8') ?? '';
const rows = new Map(csv.split('\n').map((line) => [line.slice(0, 7), line.split(';')]));

async function measure(name: string) {
  const row = rows.get(name);
  if (!row) throw new Error(`目录中没有 ${name}`);
  const [ra, dec] = [sexagesimal(row[2]) * 15 * RAD, sexagesimal(row[3]) * RAD];
  const major = Number(row[5]) * 30; // 半长轴，角秒
  const minor = Number(row[6] || row[5]) * 30;
  const angle = Number(row[7] || 0) * RAD;
  const center = fromLonLat(ra, dec);
  const east = normalize(cross([0, 0, 1], center));
  const north = cross(center, east);

  const extent = major * 1.6;
  const step = Math.max(PIXEL, extent / 400);
  const samples = [];
  for (let x = -extent; x <= extent; x += step)
    for (let y = -extent; y <= extent; y += step) {
      const along = x * Math.sin(angle) + y * Math.cos(angle);
      const across = x * Math.cos(angle) - y * Math.sin(angle);
      const radius = Math.hypot(along / major, across / minor);
      const zone = radius < 1 ? 'object' : radius > 1.3 && radius < 1.6 ? 'sky' : null;
      const offset = RAD / 3600;
      if (zone)
        samples.push({
          zone,
          at: locate(
            normalize(combine([1, center], [x * offset, east], [y * offset, north])),
            ORDER,
          ),
        });
    }
  const tiles = await loadTiles(
    ORDER,
    samples.map((s) => s.at.tile),
  );
  // 直方图足以在任意反拉伸函数下求和，不必反复遍历像素
  const histogram = { object: new Float64Array(256 * 3), sky: new Float64Array(256 * 3) };
  const count = { object: 0, sky: 0 };
  for (const { zone, at } of samples) {
    const image = tiles.get(at.tile);
    if (!image) continue;
    count[zone as 'object']++;
    for (let c = 0; c < 3; c++)
      histogram[zone as 'object'][image[(at.ne * TILE_SIZE + at.nw) * 4 + c] + c * 256]++;
  }
  return { name, v: Number(row[9]), area: count.object * step * step, histogram, count };
}

const objects = await Promise.all(NAMES.map(measure));
const LUMA = [0.2126, 0.7152, 0.0722];
const average = (h: Float64Array, n: number, g: (v: number) => number) =>
  h.reduce((sum, hits, i) => sum + (hits * g((i % 256) / 255) * LUMA[Math.floor(i / 256)]) / n, 0);

const residuals = (g: (v: number) => number) =>
  objects.map(({ v, area, histogram, count }) => {
    const signal =
      average(histogram.object, count.object, g) - average(histogram.sky, count.sky, g);
    return v + 2.5 * Math.log10(Math.max(signal, 1e-9) * area); // g = 1 对应的面亮度
  });

const curves: [string, (a: number) => (v: number) => number][] = [
  ['指数 e^(av)-1', (a) => (v) => Math.expm1(a * v)],
  ['幂 v^a', (a) => (v) => v ** a],
];
for (const [label, curve] of curves) {
  console.log(`\n${label}（${ORDER} 级，${PIXEL.toFixed(1)}″/px）`);
  for (const a of [1, 1.5, 2, 2.5, 3, 4, 5]) {
    const zero = residuals(curve(a));
    const scatter = Math.sqrt(mean(zero.map((z) => (z - mean(zero)) ** 2)));
    console.log(
      `a=${a}  零点 ${mean(zero).toFixed(2)}  离散 ${scatter.toFixed(2)} mag  ${zero.map((z) => (z - mean(zero)).toFixed(1)).join(' ')}`,
    );
  }
}
console.log('\n天体  V  天空中位值 RGB  饱和像素占比');
for (const { name, v, histogram, count } of objects) {
  const median = [0, 1, 2].map((c) => {
    let seen = 0;
    return histogram.sky.subarray(c * 256, c * 256 + 256).findIndex((n) => {
      seen += n;
      return seen >= count.sky / 2;
    });
  });
  console.log(
    name,
    v,
    median.join('/'),
    `${((histogram.object.subarray(256 + 250, 512).reduce((a, b) => a + b, 0) / count.object) * 100).toFixed(1)}%`,
  );
}
