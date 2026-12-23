import { type CatalogRow, fromRow } from '../core/astro/catalog.ts';
import { loadJson } from './assets.ts';

/** 可供搜索的深空天体与恒星，由 tools/build-catalog.ts 生成。 */
export const loadCatalog = async () => (await loadJson<CatalogRow[]>('catalog.json')).map(fromRow);

export const CATALOG_CREDIT = {
  text: 'OpenNGC、Stellarium（CC BY-SA 4.0）',
  url: 'https://github.com/mattiaverga/OpenNGC',
};
