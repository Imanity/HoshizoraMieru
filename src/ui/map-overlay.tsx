import { addProtocol, type Map as MapView } from 'maplibre-gl';
import { useEffect, useState } from 'react';
import { type CloudImagery, latestCloudImagery } from '../data/cloud-imagery.ts';
import { POLLUTION_LEGEND, renderPollutionTile } from '../data/pollution-map.ts';
import { useScene } from '../state/scene.ts';
import { Segmented } from './controls.tsx';

type Overlay = 'none' | 'pollution' | 'clouds';

const OVERLAYS: { id: Overlay; label: string }[] = [
  { id: 'none', label: '底图' },
  { id: 'pollution', label: '光污染' },
  { id: 'clouds', label: '卫星云图' },
];
const ID = 'overlay';
/** 再缩小时一块地图瓦片要载入上百块图集 */
const POLLUTION_MIN_ZOOM = 3;

addProtocol('light-pollution', async ({ url }) => {
  const [zoom, x, y] = url.replace('light-pollution://', '').split('/').map(Number);
  return { data: await renderPollutionTile(zoom, x, y) };
});

interface OverlaySource {
  tiles: string;
  minzoom: number;
  maxzoom: number;
}

/** 叠在道路与地名之下，保持可读；看不出分布时缩小到 zoom。返回移除函数。 */
function addOverlay(map: MapView, { tiles, ...range }: OverlaySource, zoom: number) {
  const above = map.getStyle().layers.find(({ type }) => type === 'line' || type === 'symbol');
  map.addSource(ID, { type: 'raster', tiles: [tiles], tileSize: 256, ...range });
  map.addLayer(
    { id: ID, type: 'raster', source: ID, paint: { 'raster-opacity': 0.75 } },
    above?.id,
  );
  if (map.getZoom() > zoom) map.easeTo({ zoom });
  return () => {
    // 地图可能已先行销毁
    if (!map.style) return;
    map.removeLayer(ID);
    map.removeSource(ID);
  };
}

/** 选择叠加在地图上的内容。 */
export function MapOverlay({ map }: { map: MapView }) {
  const [overlay, setOverlay] = useState<Overlay>('none');
  const [imagery, setImagery] = useState<CloudImagery | null>(null);
  const [message, setMessage] = useState('');
  const longitude = useScene((s) => s.place.longitude);

  useEffect(() => {
    if (overlay === 'pollution')
      return addOverlay(
        map,
        { tiles: 'light-pollution://{z}/{x}/{y}', minzoom: POLLUTION_MIN_ZOOM, maxzoom: 8 },
        7,
      );
    if (overlay === 'clouds' && imagery)
      return addOverlay(map, { tiles: imagery.tiles, minzoom: 0, maxzoom: imagery.maxZoom }, 5);
  }, [map, overlay, imagery]);

  useEffect(() => {
    if (overlay !== 'clouds') return;
    let active = true;
    setImagery(null);
    setMessage('载入云图…');
    latestCloudImagery(longitude)
      .then((latest) => {
        if (!active) return;
        setImagery(latest);
        setMessage(latest ? '' : '这一带没有可用的卫星云图');
      })
      .catch((error) => {
        console.warn('卫星云图未能载入', error);
        if (active) setMessage('卫星云图暂时无法载入');
      });
    return () => {
      active = false;
    };
  }, [overlay, longitude]);

  return (
    <div className="map-overlay">
      <Segmented
        label="地图叠加"
        options={OVERLAYS}
        value={overlay}
        onChange={(id) => setOverlay(id)}
      />
      {overlay === 'pollution' && <PollutionLegend />}
      {overlay === 'clouds' && (
        <p className="message">{imagery ? <CloudCaption {...imagery} /> : message}</p>
      )}
    </div>
  );
}

function CloudCaption({ satellite, timeMs }: CloudImagery) {
  const time = new Date(timeMs).toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' });
  return `${satellite} 红外云图，拍摄于 ${time}（本机时间）。越亮云顶越高，彩色处最高。`;
}

function PollutionLegend() {
  return (
    <div className="legend">
      {POLLUTION_LEGEND.map(({ sqm, color }) => (
        <span key={sqm} style={{ borderColor: color }}>
          {sqm}
        </span>
      ))}
      <small>天顶亮度，等/角秒²，2015 年</small>
    </div>
  );
}
