import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';

export const BASE_MAP_CREDIT = { text: 'OpenFreeMap', url: 'https://openfreemap.org' };

const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
const TERRAIN_URL = 'https://tiles.mapterhorn.com/tilejson.json';
const TIMEOUT_MS = 10_000;

const CHINESE_NAME = ['coalesce', ['get', 'name:zh-Hans'], ['get', 'name:zh'], ['get', 'name']];

/** 原样式近乎全黑，山区几乎看不出内容；按图层类型提亮并统一为界面的蓝灰色调。 */
function recolor(layer: LayerSpecification): LayerSpecification {
  const paint = (values: object) =>
    ({ ...layer, paint: { ...layer.paint, ...values } }) as LayerSpecification;
  if (layer.type === 'background') return paint({ 'background-color': '#1b2438' });
  if (layer.id === 'water') return paint({ 'fill-color': '#0c1a36' });
  if (layer.id === 'waterway') return paint({ 'line-color': '#2c5488' });
  // 原样式引用了一个并不存在的图案，整体替换
  if (layer.id === 'landcover_wood')
    return {
      ...layer,
      paint: { 'fill-color': '#1f3034', 'fill-opacity': 0.6 },
    } as LayerSpecification;
  if (layer.id === 'landuse_park') return paint({ 'fill-color': '#1d2c34' });
  if (layer.id === 'landcover_glacier') return paint({ 'fill-color': '#3a4a68' });
  if (layer.type === 'line' && layer.id.startsWith('highway'))
    return paint({ 'line-color': layer.id.endsWith('casing') ? '#1b2438' : '#6d7fa6' });
  if (layer.type === 'symbol' && JSON.stringify(layer.layout?.['text-field'])?.includes('name'))
    return {
      ...paint({ 'text-color': '#ccd7f0', 'text-halo-color': '#10172a' }),
      // 城市的圆点图标并不在原样式的图集中
      layout: { ...layer.layout, 'text-field': CHINESE_NAME, 'icon-image': '' },
    } as LayerSpecification;
  return layer;
}

/** 深色底图，加上山体阴影并优先显示中文地名，便于挑选机位。 */
export async function loadBaseMapStyle(): Promise<StyleSpecification> {
  const response = await fetch(STYLE_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`底图加载失败：${response.status}`);
  const style = (await response.json()) as StyleSpecification;
  const layers = style.layers.map(recolor);
  const firstLine = layers.findIndex(({ type }) => type === 'line');
  layers.splice(firstLine, 0, {
    id: 'hillshade',
    type: 'hillshade',
    source: 'terrain',
    paint: {
      'hillshade-exaggeration': 0.5,
      'hillshade-shadow-color': '#060a14',
      'hillshade-highlight-color': '#7f93bd',
      'hillshade-accent-color': '#0c1322',
    },
  });
  return {
    ...style,
    layers,
    sources: {
      ...style.sources,
      terrain: { type: 'raster-dem', url: TERRAIN_URL, encoding: 'terrarium', tileSize: 512 },
    },
  };
}
