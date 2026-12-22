/** 载入随应用发布的贴图，保留原始数值，不做色彩转换。 */
export async function loadImage(name: string): Promise<ImageBitmap> {
  const response = await fetch(`${import.meta.env.BASE_URL}data/${name}`);
  if (!response.ok) throw new Error(`${name} 加载失败：${response.status}`);
  return createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
}

/** 银河底图与月面贴图的来源 */
export const NASA_CREDIT = {
  text: 'NASA/GSFC Scientific Visualization Studio（Gaia DR2：ESA/Gaia/DPAC；LRO）',
  url: 'https://svs.gsfc.nasa.gov/4851/',
};

/** 替代影像（showpieces/）的来源 */
export const SDSS_CREDIT = {
  text: 'SDSS DR9（HiPS 由 CDS 制作，ODbL）',
  url: 'https://www.sdss.org/collaboration/image-use-policy/',
};
