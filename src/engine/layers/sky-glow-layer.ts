import { CustomBlending, OneFactor } from 'three';
import { RENDER_ORDER, type SkyLayer } from '../frame.ts';
import { createFullscreenMesh } from '../fullscreen.ts';
import skyGlow from '../shaders/sky-glow.frag.glsl?raw';
import { GLSL, type SkyUniforms } from '../sky-uniforms.ts';

/** 天空自身的亮度：日光与月光散射、气辉。叠加在天体之上，因此白天自然看不到星星。 */
export class SkyGlowLayer implements SkyLayer {
  readonly pass = 'celestial';
  readonly object;

  constructor(shared: SkyUniforms) {
    this.object = createFullscreenMesh({
      fragmentShader: `${GLSL.view}\n${GLSL.skyBrightness}\n${skyGlow}`,
      uniforms: { ...shared },
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      transparent: true,
    });
    this.object.renderOrder = RENDER_ORDER.skyGlow;
  }

  update() {
    return false;
  }

  dispose() {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
