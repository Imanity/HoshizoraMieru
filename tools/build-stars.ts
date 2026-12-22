/** 由 HYG 星表生成 public/data/stars.bin，记录格式见 src/data/stars.ts。 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fetchCached } from './fetch-cached.ts';

const SOURCE =
  'https://codeberg.org/astronexus/hyg/media/branch/main/data/hyg/CURRENT/hyg_v44.csv.gz';
const LIMITING_MAGNITUDE = 9;
/** 自行归算到的历元；几十年内的误差远小于 1″。 */
const EPOCH = 2027;
const RECORD_BYTES = 12;

const archive = await fetchCached(SOURCE, 'hyg_v44.csv.gz');
if (!archive) throw new Error('HYG 星表不存在');

const [header, ...rows] = gunzipSync(archive)
  .toString('utf8')
  .trim()
  .split('\n')
  .map((line) => line.trim().replaceAll('"', '').split(','));
const column = (name: string) => {
  const index = header.indexOf(name);
  if (index < 0) throw new Error(`HYG 缺少列 ${name}`);
  return index;
};
const [RA, DEC, MAG, CI, PM_RA, PM_DEC, NAME] = [
  'rarad',
  'decrad',
  'mag',
  'ci',
  'pmrarad',
  'pmdecrad',
  'proper',
].map(column);

const stars = rows
  .filter((row) => row[NAME] !== 'Sol' && Number(row[MAG]) <= LIMITING_MAGNITUDE)
  .map((row) => {
    const dec = Number(row[DEC]);
    const years = EPOCH - 2000;
    return {
      ra: Number(row[RA]) + (Number(row[PM_RA]) * years) / Math.cos(dec),
      dec: dec + Number(row[PM_DEC]) * years,
      mag: Number(row[MAG]),
      bv: Number(row[CI]), // 缺失时为 0，按白色处理
    };
  })
  .sort((a, b) => a.mag - b.mag);

const buffer = Buffer.alloc(stars.length * RECORD_BYTES);
stars.forEach(({ ra, dec, mag, bv }, i) => {
  const at = i * RECORD_BYTES;
  buffer.writeFloatLE(ra, at);
  buffer.writeFloatLE(dec, at + 4);
  buffer.writeInt16LE(Math.round(mag * 1000), at + 8);
  buffer.writeInt16LE(Math.round(bv * 1000), at + 10);
});
await writeFile(join(import.meta.dirname, '../public/data/stars.bin'), buffer);
console.log(`${stars.length} 颗恒星，${(buffer.length / 1024).toFixed(0)} KB`);
