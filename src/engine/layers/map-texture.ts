import {
  type ColorSpace,
  DataTexture,
  LinearMipmapLinearFilter,
  NoColorSpace,
  type PixelFormat,
  RepeatWrapping,
  RGBAFormat,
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
export async function loadMapTexture(
  name: string,
  {
    colorSpace = NoColorSpace,
    format = RGBAFormat,
  }: { colorSpace?: ColorSpace; format?: PixelFormat } = {},
) {
  const image = await loadImage(name);
  const texture = new Texture(image);
  texture.colorSpace = colorSpace;
  texture.format = format;
  texture.flipY = false;
  texture.wrapS = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  // 上传到显存后即可释放，8K 贴图解码后占 134 MB
  texture.onUpdate = () => image.close();
  texture.needsUpdate = true;
  return texture;
}
