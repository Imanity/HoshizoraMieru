import { mayHaveModels } from 'keshiki-engine/core/buildings/model-tiles';
import type { Buildings } from 'keshiki-engine/data/buildings';
import { BUILDING_CREDIT, LANDMARK_CREDIT, MODEL_CREDIT } from 'keshiki-engine/data/credits';
import { savesData } from 'keshiki-engine/state/saves-data';
import { useScene } from '../state/store.ts';
import { formatPercent } from './format.ts';

/** 画出了多少建筑，其中多少的高度是估计的。估计与示意的内容必须注明。 */
export function BuildingReport() {
  const { status, items } = useScene((s) => s.buildings);
  const hasTerrain = useScene((s) => s.terrain.status !== 'unavailable');
  const lacksModels = useScene(
    ({ layers, place, downloads, buildings: { items } }) =>
      layers.models &&
      mayHaveModels(place) &&
      items?.modelled === 0 &&
      downloads.models === undefined,
  );
  if (!hasTerrain) return null;
  const landmarks = items?.landmarks.length ?? 0;
  if (status === 'unavailable')
    return (
      <p className="message">
        建筑未能载入，画面中{landmarks > 0 ? '只有地标的精细模型' : '没有建筑'}。
      </p>
    );
  /** 包括地标 */
  const drawn = items ? items.count + items.farCount : 0;
  // 地标先画出来，这时地图上的建筑还在载入
  if (!items || (status === 'loading' && drawn === landmarks))
    return <p className="message">正在载入建筑…</p>;
  const { count, farCount, modelled } = items;
  if (drawn === 0) return <p className="message">四周 {formatReach(items)}内没有建筑。</p>;
  return (
    <p className="message">
      <strong>
        四周 {formatReach(items)}内 {count.toLocaleString('zh-CN')} 栋{heightNote(items)}
        {farCount > 0 && `；更远处的高楼 ${farCount.toLocaleString('zh-CN')} 栋`}。
      </strong>
      {modelled > 0 &&
        `${modelled.toLocaleString('zh-CN')} 栋换成了实测的模型，外墙取自航拍照片，近处的与窗灯仍为示意。其余的`}
      轮廓取自地图，外墙、窗户与灯光为示意；路宽、标线、桥的高度与桥塔、缆索为推算。
      <strong>路灯的位置由道路推算</strong>，大桥与楼顶的灯也是示意。
      {landmarks > 0 &&
        `${landmarks} 座地标换成了精细模型，颜色与夜间照明为示意：日落点亮，午夜熄灭，灯塔亮到日出。`}{' '}
      <a href={BUILDING_CREDIT.url}>数据来自 Overture Maps 与 OpenStreetMap</a>
      {modelled > 0 && (
        <>
          ，<a href={MODEL_CREDIT.url}>模型由国土交通省 PLATEAU 的数据加工而成</a>
        </>
      )}
      {landmarks > 0 && (
        <>
          ，<a href={LANDMARK_CREDIT.url}>地标模型来自 Tamatamatori 与渲染库</a>
        </>
      )}
      {lacksModels &&
        (savesData()
          ? '。为节省流量，没有下载实测的模型。'
          : '。这一带没有实测的模型，或是未能载入。')}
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
