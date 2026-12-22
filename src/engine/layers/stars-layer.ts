import type { StarCatalog } from '../../data/stars.ts';
import { type FrameState, RENDER_ORDER } from '../frame.ts';
import type { SkyUniforms } from '../sky-uniforms.ts';
import { PointsLayer } from './points-layer.ts';
import { surveyWeight } from './survey-layer.ts';

export class StarsLayer extends PointsLayer {
  constructor(catalog: StarCatalog, shared: SkyUniforms) {
    super(catalog, RENDER_ORDER.stars, shared);
  }

  /** 放大后让位给巡天影像，避免同一颗星画两次。 */
  protected weight({ layers, view }: FrameState) {
    if (!layers.stars) return 0;
    return layers.survey ? 1 - surveyWeight(view.fov) : 1;
  }
}
