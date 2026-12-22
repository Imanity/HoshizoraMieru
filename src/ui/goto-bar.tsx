import { useMemo } from 'react';
import { flyToCelestial, useScene } from '../state/scene.ts';
import { SearchButton } from './search.tsx';
import { FAVORITES, visibilityOf } from './targets.ts';

/** 快速前往。已落到地平线或山体之后的目标变暗，但仍可前往。 */
export function GotoBar() {
  // 每分钟重算一次即可，不必随每帧时间更新
  const minute = useScene((s) => Math.floor(s.timeMs / 60_000));
  const place = useScene((s) => s.place);
  const terrain = useScene((s) => s.terrain);
  const hidden = useMemo(() => {
    const state = { place, terrain, timeMs: minute * 60_000 };
    return FAVORITES.map((target) => visibilityOf(state, target).hidden);
  }, [minute, place, terrain]);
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
            title={hidden[i] ? `${name}此刻在地平线或山体之下` : `前往${name}`}
            onClick={() => flyToCelestial(target.directionAt(useScene.getState()), target.fov)}
          >
            {name}
          </button>
        );
      })}
    </nav>
  );
}
