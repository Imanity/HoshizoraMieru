import { FOREST_CREDIT } from 'keshiki-engine/data/credits';
import { useScene } from '../state/store.ts';

/** 四周的树有多高，以及哪些是推算与示意 */
export function ForestReport() {
  const { status, items } = useScene((s) => s.forest);
  const hasTerrain = useScene((s) => s.terrain.status !== 'unavailable');
  if (!hasTerrain) return null;
  if (status === 'unavailable')
    return <p className="message">树林未能载入，画面中没有树，实际的视野可能更窄。</p>;
  // 林地在远处时，说不出附近的树有多高
  const heightM = items?.heightM ?? null;
  if (!items || heightM === null)
    return (
      <p className="message">{status === 'loading' ? '正在查找四周的树林…' : '附近没有树林。'}</p>
    );
  return (
    <p className="message">
      <strong>
        附近的树约高 {Math.round(heightM)} m
        {items.measured ? '，由卫星高程推算，误差约 6 m。' : '，此处没有数据，取一般的高度。'}
      </strong>
      哪里是树林取自 2021 年的卫星影像，<strong>每棵树的位置与样子为示意</strong>
      ：在林中能看到多少天空，请以现场为准。
      <a href={FOREST_CREDIT.url}>数据来自 ESA WorldCover</a>
    </p>
  );
}
