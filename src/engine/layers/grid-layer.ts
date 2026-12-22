import { Color } from 'three';
import { RAD } from '../../core/math/vec3.ts';
import type { FrameState, SkyLayer } from '../frame.ts';
import { createFullscreenMesh } from '../fullscreen.ts';
import grid from '../shaders/grid.frag.glsl?raw';
import { GLSL, type SkyUniforms } from '../sky-uniforms.ts';

const SPACINGS = [30, 15, 10, 5, 2, 1, 0.5, 0.25, 0.1].map((degrees) => degrees * RAD);
const TINTS = { horizontalGrid: '#8fd6b4', equatorialGrid: '#73adff' };

/** 地平或赤道坐标网格。逐像素反投影，任何视场下线宽都恒定。 */
export class GridLayer implements SkyLayer {
  readonly pass = 'overlay';
  readonly object;

  constructor(
    private readonly id: keyof typeof TINTS,
    shared: SkyUniforms,
  ) {
    this.object = createFullscreenMesh({
      fragmentShader: `${GLSL.view}\n${GLSL.atmosphere}\n${grid}`,
      transparent: true,
      uniforms: {
        ...shared,
        spacing: { value: 1 },
        equatorial: { value: id === 'equatorialGrid' },
        tint: { value: new Color().setStyle(TINTS[id], '') },
      },
    });
  }

  update({ view, layers }: FrameState) {
    this.object.visible = layers[this.id];
    this.object.material.uniforms.spacing.value =
      SPACINGS.find((s) => s < view.fov / 4) ?? SPACINGS.at(-1);
    return false;
  }

  dispose() {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
