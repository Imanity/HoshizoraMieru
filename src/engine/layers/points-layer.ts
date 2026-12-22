import {
  AdditiveBlending,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from 'three';
import { STARLIGHT } from '../../core/photometry/sky-brightness.ts';
import { FIELD_FACTOR } from '../../core/photometry/vision.ts';
import type { FrameState, SkyLayer } from '../frame.ts';
import fragmentShader from '../shaders/stars.frag.glsl?raw';
import vertexShader from '../shaders/stars.vert.glsl?raw';
import { GLSL, type SkyUniforms } from '../sky-uniforms.ts';

/** 点扩散宽度，CSS 像素 */
const SPREAD = 0.9;
/** 天顶处的闪烁幅度，随大气质量增大；只用于示意现场观感 */
const TWINKLE = 0.12;
/** 闪烁动画的周期，秒；过大的时间值会超出单精度范围 */
const TWINKLE_PERIOD = 600;

export interface PointSources {
  count: number;
  /** J2000 单位向量 */
  directions: Float32Array;
  /** 线性 RGB 照度，lx */
  illuminances: Float32Array;
}

/** 点光源图层：恒星与行星共用。 */
export abstract class PointsLayer implements SkyLayer {
  readonly pass = 'celestial';
  readonly object: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  protected readonly twinkles: boolean = true;

  constructor(
    { count, directions, illuminances }: PointSources,
    renderOrder: number,
    shared: SkyUniforms,
  ) {
    const quad = new PlaneGeometry(2, 2);
    const geometry = new InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.getAttribute('position'));
    geometry.setAttribute('direction', new InstancedBufferAttribute(directions, 3));
    geometry.setAttribute('illuminance', new InstancedBufferAttribute(illuminances, 3));
    geometry.instanceCount = count;

    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      defines: { FIELD_FACTOR: FIELD_FACTOR.toFixed(2), STARLIGHT: STARLIGHT.toExponential(4) },
      vertexShader: `${GLSL.skyBrightness}\n${vertexShader}`,
      fragmentShader,
      uniforms: {
        ...shared,
        weight: { value: 1 },
        spread: { value: SPREAD },
        twinkle: { value: 0 },
        seconds: { value: 0 },
      },
      blending: AdditiveBlending,
      premultipliedAlpha: true,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.object = new Mesh(geometry, material);
    this.object.frustumCulled = false;
    this.object.renderOrder = renderOrder;
  }

  /** 0–1，用于淡入淡出；0 时不绘制 */
  protected abstract weight(frame: FrameState): number;

  update(frame: FrameState) {
    const { uniforms } = this.object.material;
    const weight = this.weight(frame);
    this.object.visible = weight > 0;
    uniforms.weight.value = weight;
    uniforms.spread.value = SPREAD * frame.pixelRatio;
    const twinkling = this.twinkles && this.object.visible && frame.animateStars;
    uniforms.twinkle.value = twinkling ? TWINKLE : 0;
    uniforms.seconds.value = (frame.now / 1000) % TWINKLE_PERIOD;
    return twinkling;
  }

  dispose() {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
