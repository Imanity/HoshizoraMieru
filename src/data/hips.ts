export interface Survey {
  /** 按优先级排列的镜像 */
  mirrors: string[];
  minOrder: number;
  maxOrder: number;
  credit: { text: string; url: string };
}

export const TILE_SIZE = 512;

export const DSS2_COLOR: Survey = {
  mirrors: [
    'https://irsa.ipac.caltech.edu/data/hips/CDS/DSS2/color',
    'https://alasky.cds.unistra.fr/DSS/DSSColor',
  ],
  minOrder: 0,
  maxOrder: 9,
  credit: {
    text: 'Digitized Sky Survey – STScI/NASA, Colored & Healpixed by CDS',
    url: 'https://archive.stsci.edu/dss/copyright.html',
  },
};

const TIMEOUT_MS = 15_000;

/** 依次尝试各镜像，全部失败时抛出最后一个错误。 */
export async function fetchTile(survey: Survey, order: number, pixel: number, signal: AbortSignal) {
  const path = `Norder${order}/Dir${Math.floor(pixel / 10_000) * 10_000}/Npix${pixel}.jpg`;
  let failure: unknown;
  for (const mirror of survey.mirrors) {
    try {
      const response = await fetch(`${mirror}/${path}`, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
      });
      if (!response.ok) throw new Error(`${response.status} ${response.url}`);
      return await createImageBitmap(await response.blob());
    } catch (error) {
      signal.throwIfAborted();
      failure = error;
    }
  }
  throw failure;
}
