import { useState } from 'react';
import { BASE_MAP_CREDIT } from '../data/base-map.ts';
import { CATALOG_CREDIT } from '../data/catalog.ts';
import { COMETS_CREDIT } from '../data/comets.ts';
import { GEOCODING_CREDIT } from '../data/geocoding.ts';
import { DSS2_COLOR } from '../data/hips.ts';
import { FINKBEINER_CREDIT, NASA_CREDIT, NSNS_CREDIT, SDSS_CREDIT } from '../data/images.ts';
import { STARS_CREDIT } from '../data/stars.ts';
import { TERRAIN_CREDIT } from '../data/terrain.ts';

const CREDITS = [
  { label: '影像', ...DSS2_COLOR.credit },
  { label: '', ...SDSS_CREDIT },
  { label: 'Hα 星云', ...NSNS_CREDIT },
  { label: '', ...FINKBEINER_CREDIT },
  { label: '恒星', ...STARS_CREDIT },
  { label: '目录与星座连线', ...CATALOG_CREDIT },
  { label: '彗星', ...COMETS_CREDIT },
  { label: '银河与月面', ...NASA_CREDIT },
  { label: '地形', ...TERRAIN_CREDIT },
  { label: '地图', ...BASE_MAP_CREDIT },
  { label: '', ...GEOCODING_CREDIT },
];

/** 窄屏上放不下全部署名，收在一个按钮之后 */
export function Credits() {
  const [open, setOpen] = useState(false);
  return (
    <footer className="credits" data-open={open}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        数据来源与署名
      </button>
      {CREDITS.map(({ label, text, url }) => (
        <span key={url}>
          {label} <a href={url}>{text}</a>
        </span>
      ))}
    </footer>
  );
}
