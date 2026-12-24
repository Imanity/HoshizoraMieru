import { toSqm } from 'keshiki-engine/core/photometry/light-pollution';
import { loadAtlas } from 'keshiki-engine/data/light-pollution';

/** 地图瓦片边长，像素 */
const SIZE = 256;
/** 天顶亮度（SQM）对应的颜色与不透明度，由暗到亮；中间按比例过渡 */
const RAMP: [sqm: number, r: number, g: number, b: number, a: number][] = [
  [21.95, 40, 70, 150, 0],
  [21.76, 44, 84, 170, 90],
  [21.3, 46, 140, 130, 130],
  [20.3, 190, 170, 60, 150],
  [19.25, 214, 116, 52, 165],
  [18, 206, 70, 74, 180],
  [16.5, 236, 214, 222, 200],
];

/** 图例，由暗到亮 */
export const POLLUTION_LEGEND = RAMP.slice(1).map(([sqm, r, g, b]) => ({
  sqm,
  color: `rgb(${r} ${g} ${b})`,
}));

function colorOf(sqm: number) {
  const next = RAMP.findIndex(([limit]) => sqm >= limit);
  if (next === 0) return RAMP[0].slice(1);
  if (next < 0) return RAMP[RAMP.length - 1].slice(1);
  const [dark, bright] = [RAMP[next - 1], RAMP[next]];
  const t = (dark[0] - sqm) / (dark[0] - bright[0]);
  return dark.slice(1).map((value, i) => value + t * (bright[i + 1] - value));
}

/** 将图集绘成一张 Web 墨卡托瓦片，PNG。 */
export async function renderPollutionTile(zoom: number, x: number, y: number) {
  const span = (2 * Math.PI) / 2 ** zoom;
  const longitudeAt = (column: number) => (x + column / SIZE) * span - Math.PI;
  const latitudeAt = (row: number) => Math.atan(Math.sinh(Math.PI - (y + row / SIZE) * span));
  const [north, south] = [latitudeAt(0), latitudeAt(SIZE)];
  const center = { latitude: (north + south) / 2, longitude: longitudeAt(SIZE / 2) };
  const atlas = await loadAtlas(center, Math.max(span / 2, (north - south) / 2));
  const image = new ImageData(SIZE, SIZE);
  for (let row = 0; row < SIZE; row++) {
    const latitude = latitudeAt(row + 0.5);
    for (let column = 0; column < SIZE; column++) {
      const artificial = atlas({ latitude, longitude: longitudeAt(column + 0.5) });
      image.data.set(colorOf(toSqm(artificial)), (row * SIZE + column) * 4);
    }
  }
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  canvas.getContext('2d')?.putImageData(image, 0, 0);
  return (await canvas.convertToBlob()).arrayBuffer();
}
