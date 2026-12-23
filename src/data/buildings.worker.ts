import { classifyRings, type VectorTileFeature, type VectorTileLayer } from '@mapbox/vector-tile';
import { facadeOf, type LookTags, roofColor, wallColor } from '../core/buildings/appearance.ts';
import { BuiltUpMap } from '../core/buildings/built-up.ts';
import {
  cityLikeness,
  guessHeight,
  type HeightTags,
  statedBottom,
  statedHeight,
} from '../core/buildings/height.ts';
import { areaOf, extentOf, MassBuilder } from '../core/buildings/massing.ts';
import { nameOf, type Tower, townscapeOf } from '../core/buildings/obstacles.ts';
import { clipToTile, contains, type Ring, wind } from '../core/buildings/outline.ts';
import { silhouetteOf } from '../core/buildings/silhouette.ts';
import { fromHalf } from '../core/math/half-float.ts';
import { RAD } from '../core/math/vec3.ts';
import type { Point } from '../core/photometry/pollution-atlas.ts';
import { eastNorthOf } from '../core/terrain/geodesy.ts';
import { fromMercator, metersPerPixel, toMercator, worldSize } from '../core/terrain/mercator.ts';
import { EARTH_RADIUS_M, REFRACTION_COEFFICIENT } from '../core/terrain/skyline.ts';
import { BUILDING_ZOOM, loadBuildingTile, parseTile } from './building-tiles.ts';
import type { BaseLevel, BuildingReply, BuildingRequest, Buildings } from './buildings.ts';
import { retry } from './retry.ts';

const TILES = 2 ** BUILDING_ZOOM;
/** 画出多远以内的建筑，米；更远处一栋普通的楼不到 0.1° 高 */
const RADIUS_M = 5_000;
/** 密集的城市里先画近处，瓦片解压后超过这么多就不再往外；实际下载的约为一半 */
const BUDGET_BYTES = 12e6;
/** 楼脚的高度取占地四周这么宽范围内的最低处：高程数据混有楼高，占地之内偏高，米 */
const AROUND_M = 15;
/** 地面下弯与光线弯曲合计，每米² 下沉的米数；与 shaders/terrain.glsl 的 CURVE 一致 */
const CURVE = (1 - REFRACTION_COEFFICIENT) / (2 * EARTH_RADIUS_M);

type Tags = HeightTags &
  LookTags & {
    id: string;
    '@name'?: string;
    names?: string;
    /** 部件所属的建筑 */
    building_id?: string;
    is_underground?: boolean;
    roof_shape?: string;
    roof_height?: number;
    roof_direction?: number;
    roof_orientation?: string;
  };

/** 分成部件描绘的一栋楼；owner 为它在楼的列表中的序号 */
interface Whole {
  tags: Tags;
  owner: number;
}

interface Tile {
  x: number;
  y: number;
  /** 离机位最近处，以瓦片边长计 */
  distance: number;
}

/** 瓦片的边长，米 */
const tileWidth = (latitude: number) => metersPerPixel(latitude, 0) * (worldSize(0) / TILES);

/** 机位四周的瓦片，由近到远 */
function tilesAround({ latitude, longitude, marginM }: BuildingRequest): Tile[] {
  const [cx, cy] = toMercator(latitude, longitude).map((value) => value * TILES);
  const reach = (RADIUS_M + marginM) / tileWidth(latitude);
  const tiles: Tile[] = [];
  for (let y = Math.max(0, Math.floor(cy - reach)); y <= Math.min(TILES - 1, cy + reach); y++)
    for (let x = Math.floor(cx - reach); x <= cx + reach; x++) {
      const distance = Math.hypot(Math.max(0, x - cx, cx - x - 1), Math.max(0, y - cy, cy - y - 1));
      if (distance <= reach) tiles.push({ x, y, distance });
    }
  return tiles.sort((a, b) => a.distance - b.distance);
}

/** 由近到远逐圈下载；reachM 为已载入的范围 */
async function loadTiles(request: BuildingRequest, report: (fraction: number) => void) {
  const waiting = tilesAround(request);
  const loaded: (Tile & { data: ArrayBuffer })[] = [];
  let bytes = 0;
  for (let ring = 1; waiting.length > 0 && bytes < BUDGET_BYTES; ring++) {
    const next = waiting.findIndex(({ distance }) => distance >= ring);
    const batch = waiting.slice(0, next < 0 ? waiting.length : next);
    const total = loaded.length + waiting.length;
    let finished = loaded.length;
    const loadOne = async (tile: Tile) => {
      const x = ((tile.x % TILES) + TILES) % TILES;
      const data = await retry(() => loadBuildingTile(x, tile.y, request.keepIn));
      report(++finished / total);
      return { ...tile, data };
    };
    try {
      const added = await Promise.all(batch.map(loadOne));
      loaded.push(...added);
      bytes += added.reduce((sum, { data }) => sum + data.byteLength, 0);
      waiting.splice(0, batch.length);
    } catch (error) {
      // 离线时，远处可能没有留存；近处的仍可以画
      if (loaded.length === 0 || request.keepIn) throw error;
      console.warn('远处的建筑未能载入', error);
      break;
    }
  }
  const nearest = waiting[0]?.distance ?? Number.POSITIVE_INFINITY;
  return { tiles: loaded, reachM: Math.min(RADIUS_M, nearest * tileWidth(request.latitude)) };
}

const featuresOf = (layer: VectorTileLayer | undefined) =>
  Array.from({ length: layer?.length ?? 0 }, (_, i) => (layer as VectorTileLayer).feature(i));

const tagsOf = (feature: VectorTileFeature) => feature.properties as unknown as Tags;

/** 每栋楼固定的随机数，0–1 */
function seedOf(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (Math.imul(hash, 31) + id.charCodeAt(i)) | 0;
  return ((Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d) >>> 0) % 4096) / 4096;
}

/** 某块瓦片附近的地面有多低，相对眼睛；范围以瓦片坐标给出 */
function lowestGround(level: BaseLevel, tile: Tile, extent: number, ring: Ring, latitude: number) {
  const scale = worldSize(level.zoom) / TILES / extent;
  const margin = AROUND_M / metersPerPixel(latitude, level.zoom);
  const range = (values: number[], origin: number, start: number) =>
    [Math.min(...values) * scale - margin, Math.max(...values) * scale + margin].map((value) =>
      Math.min(level.size - 1, Math.max(0, Math.floor(value + origin * scale * extent - start))),
    );
  const [x0, x1] = range(
    ring.map(({ x }) => x),
    tile.x,
    level.left,
  );
  const [y0, y1] = range(
    ring.map(({ y }) => y),
    tile.y,
    level.top,
  );
  let lowest = Number.POSITIVE_INFINITY;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      lowest = Math.min(lowest, fromHalf(level.heights[y * level.size + x]));
  return lowest;
}

/** 各栋建筑大致的占地面积，m² */
function areasOf(layer: VectorTileLayer | undefined, latitude: number) {
  return featuresOf(layer).map((feature) => {
    const [outer] = feature.loadGeometry();
    return areaOf([outer]) * (tileWidth(latitude) / feature.extent) ** 2;
  });
}

function survey(
  { tiles, reachM }: Awaited<ReturnType<typeof loadTiles>>,
  site: Point,
  level: BaseLevel,
): Buildings {
  const builder = new MassBuilder();
  const builtUp = new BuiltUpMap();
  const toLocal = eastNorthOf(site);
  const layersOf = tiles.map(({ data }) => (data.byteLength > 0 ? parseTile(data) : {}));
  const city = cityLikeness(layersOf.flatMap(({ building }) => areasOf(building, site.latitude)));
  const towers: Tower[] = [];

  /** 分成部件的楼；跨在几块瓦片上时只算一栋 */
  const wholes = new Map<string, Whole>();
  const wholeOf = (tags: Tags) => {
    const whole = wholes.get(tags.id) ?? {
      tags,
      owner: towers.push({ name: null, heightM: 0, guessed: false }) - 1,
    };
    wholes.set(tags.id, whole);
    // 部件所在的瓦片先到时，还没有整栋的名称
    Object.assign(whole.tags, tags);
    const tower = towers[whole.owner];
    tower.name ??= nameOf(tags);
    tower.heightM = Math.max(tower.heightM, statedHeight(tags) ?? 0);
    return whole;
  };

  /** whole 为部件所属的整栋建筑，部件没有注明的外观由此继承 */
  const addFeature = (tile: Tile, feature: VectorTileFeature, whole: Whole | null) => {
    const tags = tagsOf(feature);
    const looks = { ...whole?.tags, ...tags };
    const { extent } = feature;
    const seed = seedOf(tags.id ?? '');
    for (const polygon of classifyRings(feature.loadGeometry())) {
      const pieces = polygon.map((ring) =>
        // 首尾两点相同，去掉一个
        clipToTile(
          ring.slice(0, -1).map(({ x, y }) => ({ x, y })),
          extent,
        ),
      );
      if (pieces[0].length < 3) continue;
      const ground = lowestGround(level, tile, extent, pieces[0], site.latitude);
      const rings = pieces
        .filter((ring) => ring.length > 2)
        .map((ring, i) =>
          wind(
            ring.map(({ x, y, cut }) => {
              const [latitude, longitude] = fromMercator(
                (tile.x + x / extent) / TILES,
                (tile.y + y / extent) / TILES,
              );
              const [east, north] = toLocal({ latitude, longitude });
              return { x: east, y: north, cut };
            }),
            i === 0,
          ),
        );
      const [outer] = rings;
      const [{ x, y }] = outer;
      // 人站在楼里时四面是墙，不如当它不存在
      if (Math.hypot(x, y) > RADIUS_M * 1.5 || contains(outer, 0, 0)) continue;
      const areaM2 = areaOf(rings);
      const stated = statedHeight(tags);
      const topM = stated ?? guessHeight(tags.class, areaM2, city, seed);
      const bottomM = Math.min(statedBottom(tags), topM);
      const owner = whole?.owner ?? towers.length;
      if (whole) towers[owner].heightM = Math.max(towers[owner].heightM, topM);
      else towers.push({ name: nameOf(tags), heightM: topM, guessed: stated === null });
      const facade = facadeOf(looks, areaM2, bottomM, topM);
      builder.add({
        rings,
        ground: ground - (x * x + y * y) * CURVE,
        bottomM,
        topM,
        roof: {
          shape: tags.roof_shape ?? 'flat',
          heightM: tags.roof_height,
          direction: tags.roof_direction === undefined ? undefined : tags.roof_direction * RAD,
          orientation: tags.roof_orientation,
        },
        facade,
        wallColor: wallColor(looks, facade, seed),
        roofColor: roofColor(looks),
        seed,
        owner,
      });
      if (bottomM === 0) builtUp.add(x, y, areaM2);
    }
  };

  for (const [i, tile] of tiles.entries()) {
    const layers = layersOf[i];
    const parts = featuresOf(layers.building_part).filter((feature) => {
      const tags = tagsOf(feature);
      return !tags.is_underground && statedHeight(tags) !== null;
    });
    // 分成部件描绘的楼，只画部件；整体的轮廓会把它们包住
    const divided = new Set(parts.map((part) => tagsOf(part).building_id));
    for (const building of featuresOf(layers.building)) {
      const tags = tagsOf(building);
      if (tags.is_underground) continue;
      if (divided.has(tags.id)) wholeOf(tags);
      else addFeature(tile, building, null);
    }
    for (const part of parts) {
      const id = tagsOf(part).building_id ?? '';
      addFeature(tile, part, wholeOf({ id }));
    }
  }
  const { latitude, longitude } = site;
  const { wallOwners, ...massing } = builder.finish();
  return {
    ...massing,
    ...extentOf(massing.walls),
    ...townscapeOf(silhouetteOf({ ...massing, wallOwners }), towers),
    builtUp: builtUp.finish(),
    site: { latitude, longitude, eyeElevationM: level.eyeElevationM },
    reachM,
    count: towers.length,
    guessed: towers.filter(({ guessed }) => guessed).length,
  };
}

self.onmessage = async ({ data }: MessageEvent<{ id: number; request: BuildingRequest }>) => {
  const { id, request } = data;
  const post = (reply: BuildingReply, transfer: Transferable[] = []) =>
    self.postMessage(reply, { transfer });
  try {
    const tiles = await loadTiles(request, (progress) => post({ id, progress }));
    const buildings = request.level ? survey(tiles, request, request.level) : null;
    const buffers = buildings
      ? [
          buildings.walls,
          buildings.wallTints,
          buildings.roofs,
          buildings.roofNormals,
          buildings.roofTints,
          ...Object.values(buildings.silhouette),
          buildings.builtUp,
        ].map(({ buffer }) => buffer as ArrayBuffer)
      : [];
    post({ id, buildings }, buffers);
  } catch (error) {
    post({ id, error: String(error) });
  }
};
