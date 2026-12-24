import { townscapeOf } from 'keshiki-engine/state/scene';
import { useMemo } from 'react';
import { flyToObject, useScene } from '../state/store.ts';
import { SearchButton } from './search.tsx';
import { FAVORITES, visibilityOf } from './targets.ts';

/** 快速前往。已落到地平线、山体或建筑之后的目标变暗，但仍可前往。 */
export function GotoBar() {
  // 每分钟重算一次即可，不必随每帧时间更新
  const minute = useScene((s) => Math.floor(s.timeMs / 60_000));
  const place = useScene((s) => s.place);
  const terrain = useScene((s) => s.terrain);
  const townscape = useScene(townscapeOf);
  const hidden = useMemo(() => {
    const state = { place, terrain, timeMs: minute * 60_000 };
    return FAVORITES.map((target) => visibilityOf(state, townscape, target)?.hidden);
  }, [minute, place, terrain, townscape]);
  return (
    <nav className="chips" aria-label="前往">
      <SearchButton />
      {FAVORITES.map((target, i) => {
        const [name] = target.names;
        return (
          <button
            key={name}
            type="button"
            className="chip"
            data-hidden={hidden[i]}
            title={hidden[i] ? `${name}此刻在地平线之下，或被山与建筑挡住` : `前往${name}`}
            onClick={() => flyToObject(target)}
          >
            {name}
          </button>
        );
      })}
    </nav>
  );
}
