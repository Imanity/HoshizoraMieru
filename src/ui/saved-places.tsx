import { useEffect, useState } from 'react';
import {
  bytesToSave,
  chooseSavedPlace,
  forgetSavedPlace,
  saveCurrentPlace,
  savedAs,
} from '../state/offline.ts';
import { type SavedScenery, useScene } from '../state/store.ts';
import { SavedItem } from './controls.tsx';
import { formatMoment, formatPercent } from './format.ts';
import { useOnline } from './online.ts';

const SCENERY: Record<SavedScenery, string> = {
  imagery: '地表影像',
  buildings: '建筑与桥梁',
  roads: '道路',
  forest: '树林',
  season: '季节颜色',
  snow: '积雪',
  water: '水面与潮汐',
};

/** iOS 的 Safari 特有的属性：从主屏幕打开时为 true */
const isSafariTab = 'standalone' in navigator && navigator.standalone === false;

/** 可以离线使用的机位：点击换用，可增删 */
export function SavedPlaces() {
  const { available, places, progress } = useScene((s) => s.offline);
  const place = useScene((s) => s.place);
  const current = savedAs(places, place);
  if (!available) return null;
  return (
    <div className="saved-places">
      <fieldset className="toggles" aria-label="可以离线使用的机位">
        {places.map((saved) => (
          <SavedItem
            key={saved.savedAtMs}
            label={saved.name}
            active={saved === current}
            onChoose={() => chooseSavedPlace(saved)}
            onRemove={() => forgetSavedPlace(saved)}
          />
        ))}
        {!current && (
          <button
            type="button"
            className="toggle"
            disabled={progress !== null}
            onClick={saveCurrentPlace}
          >
            ＋ 保存供离线使用
          </button>
        )}
      </fieldset>
      <p className="message" role="status">
        <SavingNote />
      </p>
    </div>
  );
}

function SavingNote() {
  const { places, progress, failed } = useScene((s) => s.offline);
  const current = useScene((s) => savedAs(s.offline.places, s.place));
  const online = useOnline();
  if (progress !== null) return `正在保存 ${formatPercent(progress)}，请不要关闭页面。`;
  if (failed) return '没有保存完整，请检查网络与剩余空间后再试；已下载的部分不必重来。';
  if (current)
    return (
      <>
        {formatMoment(current.savedAtMs)} 保存，没有网络也能使用。
        {current.missing?.length
          ? `其中${current.missing.map((item) => SCENERY[item]).join('与')}未能载入。`
          : null}
        {online && (
          <button type="button" className="text-button" onClick={saveCurrentPlace}>
            更新
          </button>
        )}
      </>
    );
  if (!online)
    return places.length > 0
      ? '没有网络，只有已保存的机位及其两公里内有山脊线、建筑、积雪与天气预报。'
      : '没有网络，也没有保存过的机位，山脊线与天气预报暂不可用。';
  return <SizeNote />;
}

/** 下载之前说明大小，用手机流量的人才好决定 */
function SizeNote() {
  const place = useScene((s) => s.place);
  const [bytes, setBytes] = useState<number | null>(null);
  useEffect(() => {
    bytesToSave(place).then(setBytes, (error) => console.warn('未能查询所需的空间', error));
  }, [place]);
  return (
    <>
      {bytes !== null && `约需下载 ${Math.round(bytes / 1e6)} MB，`}
      之后没有网络也能看这里的星空、山脊线、建筑、积雪与天气预报。
      {isSafariTab &&
        'Safari 会清除七天没有打开的网站，请先「添加到主屏幕」，再从主屏幕打开并保存。'}
    </>
  );
}
