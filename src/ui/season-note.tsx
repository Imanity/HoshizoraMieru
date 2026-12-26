import { seasonDateAt } from 'keshiki-engine/state/season';
import { useScene } from '../state/store.ts';
import { formatDates } from './format.ts';
import { SentinelNotice } from './sentinel-notice.tsx';

/** 地表颜色取自哪天的影像。往年的内容必须注明。 */
export function SeasonNote() {
  const { status, items } = useScene((s) => s.season);
  const isPast = useScene((s) => seasonDateAt(s.timeMs, Date.now()).isPast);
  if (!items)
    return status === 'loading'
      ? '地表颜色取自 2020 年合成的影像，正在查找当季的颜色…'
      : `地表颜色取自 2020 年合成的影像，当季的颜色${status === 'ready' ? '没有可用的影像' : '未能载入'}。`;
  const [first, last] = [items.daysMs[0], items.daysMs[items.daysMs.length - 1]];
  return (
    <>
      地表取自 2020 年合成的影像，颜色按 {formatDates(first, last)} 的卫星影像修正。
      {status === 'loading'
        ? '正在更新…'
        : isPast && (
            <>
              所选日期还没有影像，这是往年同期的颜色，<strong>不是预报</strong>。
            </>
          )}{' '}
      <SentinelNotice takenMs={last} />{' '}
    </>
  );
}
