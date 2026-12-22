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

/** Hα 底图的来源 */
export const NSNS_CREDIT = {
  text: 'NSNS DR0.2（S. Ziegenbalg，CC BY-NC-SA 4.0；以 WHAM 标定）',
  url: 'https://www.simg.de/nebulae3/dr0_2',
};
export const FINKBEINER_CREDIT = {
  text: 'Finkbeiner 2003（WHAM、VTSS、SHASSA）',
  url: 'https://faun.rc.fas.harvard.edu/dfink/skymaps/halpha/',
};

/** 替代影像（showpieces/）的来源 */
export const SDSS_CREDIT = {
  text: 'SDSS DR9（HiPS 由 CDS 制作，ODbL）',
  url: 'https://www.sdss.org/collaboration/image-use-policy/',
};
