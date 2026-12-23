import type { Buildings } from '../data/buildings.ts';
import { BUILDING_CREDIT } from '../data/credits.ts';
import { useScene } from '../state/scene.ts';
import { formatPercent } from './format.ts';

/** 画出了多少建筑，其中多少的高度是估计的。估计与示意的内容必须注明。 */
export function BuildingReport() {
  const { status, items } = useScene((s) => s.buildings);
  const hasTerrain = useScene((s) => s.terrain.status !== 'unavailable');
  if (!hasTerrain) return null;
  if (status === 'unavailable') return <p className="message">建筑未能载入，画面中没有建筑。</p>;
  if (!items) return <p className="message">正在载入建筑…</p>;
  const { count, farCount } = items;
  if (count + farCount === 0)
    return <p className="message">四周 {formatReach(items)}内没有建筑。</p>;
  return (
    <p className="message">
      <strong>
        四周 {formatReach(items)}内 {count.toLocaleString('zh-CN')} 栋{heightNote(items)}
        {farCount > 0 && `；更远处的高楼 ${farCount.toLocaleString('zh-CN')} 栋`}。
      </strong>
      轮廓取自地图，外墙、窗户与灯光为示意。{' '}
      <a href={BUILDING_CREDIT.url}>数据来自 Overture Maps 与 OpenStreetMap</a>
    </p>
  );
}

const formatReach = ({ reachM }: Buildings) => `${Math.max(1, Math.round(reachM / 1000))} km `;

function heightNote({ count, guessed }: Buildings) {
  if (guessed === 0) return '';
  if (guessed === count) return '，高度均为估计';
  // 接近全部时不能写成 100%
  const percent = Math.min(0.99, Math.max(0.01, guessed / count));
  return `，其中 ${formatPercent(percent)} 的高度为估计`;
}
