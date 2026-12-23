import { classifyRings, type VectorTileFeature, type VectorTileLayer } from '@mapbox/vector-tile';
import {
  facadeOf,
  type LookTags,
  roofColor,
  seedOf,
  wallColor,
} from '../core/buildings/appearance.ts';
import { BuiltUpMap } from '../core/buildings/built-up.ts';
import { addFarTowers, FAR_M } from '../core/buildings/far-towers.ts';
import {
  cityLikeness,
  guessHeight,
  type HeightTags,
  statedBottom,
  statedHeight,
} from '../core/buildings/height.ts';
import type { HighRise } from '../core/buildings/high-rises.ts';
import { areaOf, MassBuilder } from '../core/buildings/massing.ts';
import { nameOf, type Tower, townscapeOf } from '../core/buildings/obstacles.ts';
import { clipToTile, contains, type Ring, wind } from '../core/buildings/outline.ts';
import { silhouetteOf } from '../core/buildings/silhouette.ts';
import { fromHalf } from '../core/math/half-float.ts';
import { RAD } from '../core/math/vec3.ts';
import type { Point } from '../core/photometry/pollution-atlas.ts';
import { BuildingBulk } from '../core/terrain/bare-ground.ts';
import { lowerTowns } from '../core/terrain/elevation-map.ts';
import { eastNorthOf } from '../core/terrain/geodesy.ts';
import type { LevelHeights } from '../core/terrain/ground-levels.ts';
import { fromMercator, metersPerPixel, toMercator, worldSize } from '../core/terrain/mercator.ts';
import { EARTH_CURVE } from '../core/terrain/skyline.ts';
import { BUILDING_ZOOM, loadBuildingTile, parseTile } from './building-tiles.ts';
import type { BuildingJob, BuildingReply, BuildingRequest, Town } from './buildings.ts';
import { includesBuildings } from './elevation-tiles.ts';
import { loadHighRises } from './high-rises.ts';
import { retry } from './retry.ts';

const TILES = 2 ** BUILDING_ZOOM;
/** 画出多远以内的建筑，米；更远处一栋普通的楼不到 0.1° 高 */
const RADIUS_M = 5_000;
/** 密集的城市里先画近处，瓦片解压后超过这么多就不再往外；实际下载的约为一半 */
const BUDGET_BYTES = 12e6;
/** 瓦片的一角可以更远；超出这么多的不画，米 */
const CORNER_M = RADIUS_M * 1.5;
/** 楼脚的高度取占地四周这么宽范围内的最低处：高程数据混有楼高，占地之内偏高，米 */
const AROUND_M = 15;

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

/** 瓦片中的轮廓在一级地形中的外接矩形：[西, 东, 北, 南]，单位为格 */
function boundsIn(level: LevelHeights, tile: Tile, extent: number, ring: Ring) {
  const scale = worldSize(level.zoom) / TILES / extent;
  const [x, y] = [tile.x * scale * extent - level.left, tile.y * scale * extent - level.top];
  const bounds = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  const [across, down] = [[...bounds], [...bounds]];
  for (const corner of ring) {
    across[0] = Math.min(across[0], corner.x);
    across[1] = Math.max(across[1], corner.x);
    down[0] = Math.min(down[0], corner.y);
    down[1] = Math.max(down[1], corner.y);
  }
  return [...across.map((v) => v * scale + x), ...down.map((v) => v * scale + y)];
}

/** 轮廓四周的地面有多低，相对眼睛 */
function lowestGround(level: LevelHeights, [west, east, north, south]: number[]) {
  const margin = AROUND_M / level.spacingM;
  const cell = (value: number) => Math.min(level.size - 1, Math.max(0, Math.floor(value)));
  let lowest = Number.POSITIVE_INFINITY;
  for (let y = cell(north - margin); y <= cell(south + margin); y++)
    for (let x = cell(west - margin); x <= cell(east + margin); x++)
      lowest = Math.min(lowest, fromHalf(level.heights[y * level.size + x]));
  return lowest;
}

/** 各块瓦片中的建筑，以及大致的占地面积，m² */
const footprintsOf = (tile: Tile, layer: VectorTileLayer | undefined, latitude: number) =>
  featuresOf(layer).map((feature) => {
    const [outer] = feature.loadGeometry();
    const areaM2 = areaOf([outer]) * (tileWidth(latitude) / feature.extent) ** 2;
    return { tile, feature, outer, areaM2 };
  });

/** 地形中混有楼高时将其去掉 */
function lowerTerrain(
  footprints: ReturnType<typeof footprintsOf>,
  city: number,
  levels: LevelHeights[],
  site: Point,
) {
  const [nearest] = levels;
  const bulk = new BuildingBulk(nearest);
  for (const { tile, feature, outer, areaM2 } of footprints) {
    const tags = tagsOf(feature);
    const heightM = statedHeight(tags) ?? guessHeight(tags.class, areaM2, city, 0.5);
    const [west, east, north, south] = boundsIn(nearest, tile, feature.extent, outer);
    bulk.add(west, east, north, south, areaM2 * heightM);
  }
  return lowerTowns(levels, bulk, site);
}

function survey(
  { tiles, reachM }: Awaited<ReturnType<typeof loadTiles>>,
  highRises: HighRise[],
  site: Point,
  levels: LevelHeights[],
  bumpy: boolean,
): Town {
  const builder = new MassBuilder();
  const builtUp = new BuiltUpMap();
  const toLocal = eastNorthOf(site);
  const layersOf = tiles.map(({ data }) => (data.byteLength > 0 ? parseTile(data) : {}));
  const footprints = layersOf.flatMap(({ building }, i) =>
    footprintsOf(tiles[i], building, site.latitude),
  );
  const city = cityLikeness(footprints.map(({ areaM2 }) => areaM2));
  const lowered = bumpy ? lowerTerrain(footprints, city, levels, site) : null;
  const level = { ...levels[0], ...lowered?.levels[0] };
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
      const ground = lowestGround(level, boundsIn(level, tile, extent, pieces[0]));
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
      if (Math.hypot(x, y) > CORNER_M || contains(outer, 0, 0)) continue;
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
        ground: ground - (x * x + y * y) * EARTH_CURVE,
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
  const near = {
    ...builder.extent,
    count: towers.length,
    guessed: towers.filter(({ guessed }) => guessed).length,
  };

  const loaded = new Set(tiles.map(({ x, y }) => `${x}/${y}`));
  const isDrawn = ({ latitude, longitude }: Point, distanceM: number) => {
    const [x, y] = toMercator(latitude, longitude).map((value) => Math.floor(value * TILES));
    return distanceM <= CORNER_M && loaded.has(`${x}/${y}`);
  };
  const far = addFarTowers(builder, highRises, site, levels, isDrawn, towers.length);

  const { latitude, longitude } = site;
  const { wallOwners, ...massing } = builder.finish();
  const buildings = {
    ...massing,
    ...near,
    ...townscapeOf(silhouetteOf({ ...massing, wallOwners }), [...towers, ...far]),
    builtUp: builtUp.finish(),
    site: { latitude, longitude, eyeElevationM: level.eyeElevationM },
    reachM,
    farCount: far.length,
  };
  return { buildings, lowered };
}

/** 其中的大块数据，交给主线程时不必复制 */
const buffersOf = ({ buildings, lowered }: Town) =>
  [
    buildings.walls,
    buildings.wallTints,
    buildings.roofs,
    buildings.roofNormals,
    buildings.roofTints,
    ...Object.values(buildings.silhouette),
    buildings.builtUp,
    ...(lowered?.levels ?? []).flatMap(({ heights, normals, sky }) => [
      heights,
      ...(normals && sky ? [normals, sky] : []),
    ]),
  ].map(({ buffer }) => buffer as ArrayBuffer);

self.onmessage = async ({ data }: MessageEvent<BuildingJob>) => {
  const { id, request, root } = data;
  const post = (reply: BuildingReply, transfer: Transferable[] = []) =>
    self.postMessage(reply, { transfer });
  try {
    const { latitude, longitude, levels, keepIn } = request;
    const far = loadHighRises(request, FAR_M, root).catch((error): HighRise[] => {
      console.warn('远处的高楼未能载入', error);
      return [];
    });
    const tiles = await loadTiles(request, (progress) => post({ id, progress }));
    // 旧的离线机位没有留存这一项；无从得知时不修正
    const bumpy = await includesBuildings(latitude, longitude, keepIn).catch(() => false);
    const town = levels ? survey(tiles, await far, request, levels, bumpy) : null;
    post({ id, town }, town ? buffersOf(town) : []);
  } catch (error) {
    post({ id, error: String(error) });
  }
};
