import {
  type MapMouseEvent,
  Map as MapView,
  Marker,
  NavigationControl,
  setWorkerUrl,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { RAD } from 'keshiki-engine/core/math/vec3';
import type { Place } from 'keshiki-engine/state/scene';
import { useEffect, useRef, useState } from 'react';
import { loadBaseMapStyle } from '../data/base-map.ts';
import { setPlace, useScene } from '../state/store.ts';
import { MapOverlay } from './map-overlay.tsx';

setWorkerUrl(workerUrl);

const ZOOM = 10;

const toLngLat = ({ latitude, longitude }: Place): [number, number] => [
  longitude / RAD,
  latitude / RAD,
];

const pick = ({ lngLat }: MapMouseEvent) => {
  const { lat, lng } = lngLat.wrap();
  setPlace({ name: '地图选点', latitude: lat * RAD, longitude: lng * RAD });
};

/** 建立地图并让标记跟随机位；底图就绪后交给 onReady，返回清理函数。 */
function showMap(
  container: HTMLElement,
  style: Awaited<ReturnType<typeof loadBaseMapStyle>>,
  onReady: (map: MapView) => void,
) {
  const center = toLngLat(useScene.getState().place);
  const map = new MapView({
    container,
    style,
    center,
    zoom: ZOOM,
    attributionControl: { compact: true },
  });
  map.addControl(new NavigationControl({ showCompass: false }));
  map.on('click', pick);
  map.once('load', () => onReady(map));
  const marker = new Marker({ color: '#ffd9a0' }).setLngLat(center).addTo(map);
  const unsubscribe = useScene.subscribe(({ place }, previous) => {
    if (place === previous.place) return;
    const position = toLngLat(place);
    marker.setLngLat(position);
    if (!map.getBounds().contains(position)) map.flyTo({ center: position, zoom: ZOOM });
  });
  return () => {
    unsubscribe();
    map.remove();
  };
}

/** 机位地图：点击选点，机位在别处改变时自动移动过去。 */
export default function PlaceMap() {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [map, setMap] = useState<MapView | null>(null);

  useEffect(() => {
    let cancelled = false;
    let cleanUp = () => {};
    loadBaseMapStyle()
      .then((style) => {
        if (!cancelled && container.current) cleanUp = showMap(container.current, style, setMap);
      })
      .catch((error) => {
        console.warn('底图加载失败', error);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      cleanUp();
    };
  }, []);

  if (failed)
    return (
      <p className="map-loading">
        {navigator.onLine ? '底图加载失败，仍可搜索' : '没有网络，地图不可用。仍可使用定位'}
        或输入坐标
      </p>
    );
  return (
    <>
      <div ref={container} className="map" />
      {map && <MapOverlay map={map} />}
    </>
  );
}
