import {
  DataTexture,
  FloatType,
  HalfFloatType,
  LinearFilter,
  OrthographicCamera,
  RGBAFormat,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { TRANSMITTANCE } from '../core/photometry/light-path.ts';
import { MULTIPLE_SCATTERING } from '../core/photometry/scattering.ts';
import type { LightSource, SkyConditions } from '../core/photometry/sky-brightness.ts';
import type { Table } from '../core/photometry/table.ts';
import { magnitudeToIlluminance } from '../core/photometry/units.ts';
import { createFullscreenMesh } from './fullscreen.ts';
import skyView from './shaders/sky-view.frag.glsl?raw';
import { GLSL, SKY_VIEW_SIZE, type SkyUniforms } from './sky-uniforms.ts';

function toTexture({ width, height, data }: Table) {
  const texture = new DataTexture(data, width, height, RGBAFormat, FloatType);
  texture.needsUpdate = true;
  return texture;
}

const createTarget = () =>
  new WebGLRenderTarget(...SKY_VIEW_SIZE, {
    count: 2,
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  });

/**
 * 日光与月光各一张散射查找表。积分在低分辨率下完成，图层只需取值，
 * 因此画面分辨率再高也不增加积分开销。
 */
export class SkyView {
  private readonly targets = { sun: createTarget(), moon: createTarget() };
  private readonly tables = [toTexture(TRANSMITTANCE), toTexture(MULTIPLE_SCATTERING)];
  private readonly camera = new OrthographicCamera();
  private readonly pass = createFullscreenMesh({
    fragmentShader: `${GLSL.scattering}\n${skyView}`,
    uniforms: {
      transmittanceTable: { value: this.tables[0] },
      multipleTable: { value: this.tables[1] },
      altitude: { value: 0 },
      sinSource: { value: 0 },
      strength: { value: 0 },
    },
  });

  constructor(shared: SkyUniforms) {
    [shared.sunSmooth.value, shared.sunAerosol.value] = this.targets.sun.textures;
    [shared.moonSmooth.value, shared.moonAerosol.value] = this.targets.moon.textures;
  }

  render(renderer: WebGLRenderer, { sun, moon, elevationM }: SkyConditions, exposure: number) {
    this.pass.material.uniforms.altitude.value = elevationM / 1000;
    this.renderSource(renderer, this.targets.sun, sun, exposure);
    this.renderSource(renderer, this.targets.moon, moon, exposure);
  }

  private renderSource(
    renderer: WebGLRenderer,
    target: WebGLRenderTarget,
    { direction, magnitude }: LightSource,
    exposure: number,
  ) {
    const { uniforms } = this.pass.material;
    uniforms.sinSource.value = direction[2];
    uniforms.strength.value = magnitudeToIlluminance(magnitude) * exposure;
    renderer.setRenderTarget(target);
    renderer.render(this.pass, this.camera);
  }

  dispose() {
    for (const target of Object.values(this.targets)) target.dispose();
    for (const table of this.tables) table.dispose();
    this.pass.geometry.dispose();
    this.pass.material.dispose();
  }
}
