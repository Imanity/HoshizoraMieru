import { nestAncestor, order2nside, pix2VecNest, queryDiscInclusiveNest } from 'healpix-ts';
import { Group } from 'three';
import { rotateInverse } from '../../core/math/mat3.ts';
import { dot, RAD, type Vec3 } from '../../core/math/vec3.ts';
import { type ViewFrame, viewRadius } from '../../core/optics/projection.ts';
import { fetchTile, type Survey, TILE_SIZE } from '../../data/hips.ts';
import type { FrameState, SkyLayer } from '../frame.ts';
import type { SkyUniforms } from '../sky-uniforms.ts';
import { MAX_LUMINANCE, SurveyTile } from './survey-tile.ts';

const MAX_CONCURRENT = 8;
const MAX_CACHED = 220;
/** 先加载低若干级的祖先，铺满画面后再补细节 */
const FALLBACK_LEVELS = 3;
/** 视场从 FADE_START 缩小到 FADE_END 时，由星表过渡到巡天影像。广角下影像的拼板色差明显，见 D12 */
const FADE_START = 12 * RAD;
const FADE_END = 4 * RAD;
/** 折射最多使天体偏移约 0.6°，查找瓦片时留出余量 */
const REFRACTION_MARGIN = 0.6 * RAD;
/** 显示值低于此数时肉眼不可见，不必下载 */
const VISIBLE = 0.004;

/** 巡天影像的不透明度，0–1 */
export const surveyWeight = (fov: number) =>
  Math.min(1, Math.max(0, (FADE_START - fov) / (FADE_START - FADE_END)));

interface TileId {
  key: string;
  order: number;
  pixel: number;
}

const tileId = (order: number, pixel: number): TileId => ({
  key: `${order}/${pixel}`,
  order,
  pixel,
});

/** 使瓦片像素不粗于屏幕像素的最低级别。 */
export function chooseOrder({ pixelAngle }: ViewFrame, { minOrder, maxOrder }: Survey) {
  const orderZeroPixel = Math.sqrt(Math.PI / 3) / TILE_SIZE;
  const order = Math.ceil(Math.log2(orderZeroPixel / pixelAngle));
  return Math.min(maxOrder, Math.max(minOrder, order));
}

/** 画面覆盖的瓦片，离中心近的在前。 */
function visibleTiles(view: ViewFrame, forward: Vec3, order: number): TileId[] {
  const nside = order2nside(order);
  const pixels: number[] = [];
  const radius = Math.min(viewRadius(view) + REFRACTION_MARGIN, Math.PI / 2 - 1e-3);
  queryDiscInclusiveNest(nside, forward, radius, (p) => pixels.push(p));
  return pixels
    .map((pixel) => ({
      id: tileId(order, pixel),
      closeness: dot(pix2VecNest(nside, pixel), forward),
    }))
    .sort((a, b) => b.closeness - a.closeness)
    .map(({ id }) => id);
}

export class SurveyLayer implements SkyLayer {
  readonly pass = 'celestial';
  readonly object = new Group();
  /** Map 的插入顺序即最近使用顺序 */
  private readonly loaded = new Map<string, SurveyTile>();
  private readonly loading = new Map<string, AbortController>();
  private readonly failed = new Set<string>();

  constructor(
    private readonly survey: Survey,
    private readonly invalidate: () => void,
    private readonly onPendingChange: (pending: number) => void,
    private readonly shared: SkyUniforms,
  ) {}

  update({ view, celestial, exposure, layers, now }: FrameState) {
    const weight = surveyWeight(view.fov);
    this.object.visible = layers.survey && weight > 0 && exposure * MAX_LUMINANCE > VISIBLE;
    if (!this.object.visible) {
      this.request([]);
      return false;
    }

    const order = chooseOrder(view, this.survey);
    const visible = visibleTiles(view, rotateInverse(celestial, view.forward), order);
    const fallback = this.ancestors(visible, order);
    this.request([...fallback, ...visible]);

    let animating = false;
    this.object.clear();
    for (const key of this.drawable(visible)) {
      const tile = this.loaded.get(key);
      if (!tile) continue;
      this.loaded.delete(key);
      this.loaded.set(key, tile);
      animating = tile.update(now, weight) || animating;
      this.object.add(tile.mesh);
    }
    this.evict();
    return animating;
  }

  private ancestors(tiles: TileId[], order: number) {
    const levels = Math.min(FALLBACK_LEVELS, order - this.survey.minOrder);
    const pixels = new Set(tiles.map(({ pixel }) => nestAncestor(pixel, levels)));
    return [...pixels].map((pixel) => tileId(order - levels, pixel));
  }

  /** 每块可见瓦片自身，外加最近的已加载祖先：祖先既是占位，也填补相邻瓦片间的舍入缝隙。 */
  private drawable(visible: TileId[]) {
    const keys = new Set<string>();
    for (const { key, order, pixel } of visible) {
      if (this.loaded.has(key)) keys.add(key);
      for (let levels = 1; levels <= order; levels++) {
        const ancestor = tileId(order - levels, nestAncestor(pixel, levels)).key;
        if (!this.loaded.has(ancestor)) continue;
        keys.add(ancestor);
        break;
      }
    }
    return keys;
  }

  private request(wanted: TileId[]) {
    const keys = new Set(wanted.map(({ key }) => key));
    for (const [key, controller] of this.loading) if (!keys.has(key)) controller.abort();

    const missing = wanted.filter(({ key }) => !this.loaded.has(key) && !this.failed.has(key));
    for (const id of missing) {
      if (this.loading.size >= MAX_CONCURRENT) break;
      if (!this.loading.has(id.key)) void this.load(id);
    }
    this.onPendingChange(missing.length);
  }

  private async load({ key, order, pixel }: TileId) {
    const controller = new AbortController();
    this.loading.set(key, controller);
    try {
      const image = await fetchTile(this.survey, order, pixel, controller.signal);
      this.loaded.set(key, new SurveyTile(order, pixel, image, this.shared));
    } catch (error) {
      if (!controller.signal.aborted) {
        this.failed.add(key);
        console.warn(`巡天瓦片 ${key} 加载失败`, error);
      }
    } finally {
      this.loading.delete(key);
      this.invalidate();
    }
  }

  private evict() {
    for (const [key, tile] of this.loaded) {
      if (this.loaded.size <= MAX_CACHED) break;
      tile.dispose();
      this.loaded.delete(key);
    }
  }

  dispose() {
    for (const controller of this.loading.values()) controller.abort();
    for (const tile of this.loaded.values()) tile.dispose();
    this.loaded.clear();
  }
}
