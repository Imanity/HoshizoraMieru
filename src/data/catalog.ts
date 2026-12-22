import { type CatalogRow, fromRow } from '../core/astro/catalog.ts';

/** 可供搜索的深空天体与恒星，由 tools/build-catalog.ts 生成。 */
export async function loadCatalog() {
  const response = await fetch(`${import.meta.env.BASE_URL}data/catalog.json`);
  if (!response.ok) throw new Error(`天体目录加载失败：${response.status}`);
  return ((await response.json()) as CatalogRow[]).map(fromRow);
}

export const CATALOG_CREDIT = {
  text: 'OpenNGC、Stellarium 中国星官（CC BY-SA 4.0）',
  url: 'https://github.com/mattiaverga/OpenNGC',
};
