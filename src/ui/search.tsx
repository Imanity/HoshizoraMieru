import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createSearch } from '../core/astro/catalog.ts';
import { loadCatalog } from '../data/catalog.ts';
import { hasModifier, isEditing } from '../state/keyboard.ts';
import { flyToCelestial, useScene } from '../state/scene.ts';
import { formatDegrees } from './format.ts';
import { Icon } from './icons.tsx';
import {
  FAVORITES,
  GALACTIC_CENTER,
  SOLAR_SYSTEM,
  type Target,
  toTarget,
  visibilityOf,
} from './targets.ts';

const MAX_RESULTS = 8;
const BUILT_IN = [...SOLAR_SYSTEM, GALACTIC_CENTER];

export function SearchButton() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== '/' || hasModifier(event) || isEditing(event)) return;
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  return (
    <>
      <button
        type="button"
        className="chip chip-search"
        title="搜索天体（/）"
        onClick={() => setOpen(true)}
      >
        <Icon name="search" />
        搜索
      </button>
      {open && <SearchDialog onClose={() => setOpen(false)} />}
    </>
  );
}

/** 天体目录在首次打开搜索时载入；载入前及失败时只能搜索太阳系天体。 */
function useTargets() {
  const [targets, setTargets] = useState(BUILT_IN);
  const [status, setStatus] = useState('载入天体目录…');
  useEffect(() => {
    let active = true;
    loadCatalog().then(
      (objects) => {
        if (!active) return;
        setTargets([...BUILT_IN, ...objects.map(toTarget)]);
        setStatus('');
      },
      () => active && setStatus('天体目录未能载入，只能搜索太阳系天体'),
    );
    return () => {
      active = false;
    };
  }, []);
  return { targets, status };
}

function SearchDialog({ onClose }: { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { targets, status } = useTargets();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const search = useMemo(() => createSearch(targets), [targets]);
  const results = useMemo(
    () => (query.trim() ? search(query, MAX_RESULTS) : FAVORITES.slice(-MAX_RESULTS)),
    [search, query],
  );

  useEffect(() => dialog.current?.showModal(), []);

  const go = (target: Target) => {
    flyToCelestial(target.directionAt(useScene.getState()), target.fov);
    dialog.current?.close();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return; // 输入法正在选字
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && results.length > 0) {
      event.preventDefault();
      setActive((active + step + results.length) % results.length);
    } else if (event.key === 'Enter' && results[active]) {
      event.preventDefault();
      go(results[active]);
    }
  };

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: 点击空白处关闭，键盘用户可按 Esc
    <dialog
      ref={dialog}
      className="palette panel"
      aria-label="搜索天体"
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current.close()}
    >
      <div className="palette-body">
        <input
          type="search"
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls="search-results"
          aria-activedescendant={results[active] && `search-result-${active}`}
          aria-label="天体名称或编号"
          placeholder="天体名称或编号，如 仙女座星系、M31、织女星"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        <div id="search-results" className="results" role="listbox" aria-label="搜索结果">
          {results.map((target, i) => (
            <Result
              key={target.names.join()}
              id={`search-result-${i}`}
              target={target}
              selected={i === active}
              onSelect={() => go(target)}
              onHover={() => setActive(i)}
            />
          ))}
        </div>
        <p className="message" role="status">
          {status || (results.length === 0 && '没有找到，可试试 M、NGC、IC 编号或英文名')}
        </p>
      </div>
    </dialog>
  );
}

function Result(props: {
  id: string;
  target: Target;
  selected: boolean;
  onSelect(): void;
  onHover(): void;
}) {
  const { names, kind, magnitude } = props.target;
  const { altitude, hidden } = visibilityOf(useScene.getState(), props.target);
  const details = [kind, magnitude !== null && `${magnitude.toFixed(1)} 等`, ...names.slice(1, 4)];
  return (
    <button
      id={props.id}
      type="button"
      role="option"
      aria-selected={props.selected}
      tabIndex={-1}
      onClick={props.onSelect}
      onPointerMove={props.onHover}
    >
      <span>
        {names[0]}
        <small>{details.filter(Boolean).join(' · ')}</small>
      </span>
      <span className="altitude" data-hidden={hidden}>
        {altitude < 0 ? '地平线下' : hidden ? '被山遮挡' : `高度 ${formatDegrees(altitude, 0)}`}
      </span>
    </button>
  );
}
