import {
  type ColorSpace,
  DataTexture,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  Texture,
} from 'three';
import { loadImage } from '../../data/images.ts';

/** 贴图载入前的单色占位 */
export function placeholder(rgb: [number, number, number]) {
  const texture = new DataTexture(new Uint8Array([...rgb, 255]), 1, 1);
  texture.needsUpdate = true;
  return texture;
}

/** 经纬度贴图：首行为北极，横向首尾相接。 */
export async function loadMapTexture(name: string, colorSpace: ColorSpace = NoColorSpace) {
  const texture = new Texture(await loadImage(name));
  texture.colorSpace = colorSpace;
  texture.flipY = false;
  texture.wrapS = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
