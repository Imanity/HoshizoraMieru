import { createSearch } from 'keshiki-engine/core/astro/catalog';
import type { SkyObject } from 'keshiki-engine/core/astro/sky-object';
import { hasModifier, isEditing } from 'keshiki-engine/state/keyboard';
import { townscapeOf } from 'keshiki-engine/state/scene';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { flyToObject, useScene } from '../state/store.ts';
import { formatDegrees, formatMagnitude } from './format.ts';
import { Icon } from './icons.tsx';
import { BUILT_IN, FAVORITES, visibilityOf } from './targets.ts';

const MAX_RESULTS = 8;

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

/** 目录与彗星载入前及失败时，只能搜索已有的部分。 */
function useTargets() {
  const catalog = useScene((s) => s.catalog);
  const comets = useScene((s) => s.comets);
  const stations = useScene((s) => s.stations);
  const targets = useMemo(
    (): SkyObject[] => [...BUILT_IN, ...stations.items, ...catalog.items, ...comets.items],
    [catalog, comets, stations],
  );
  const status =
    catalog.status === 'loading'
      ? '载入天体目录…'
      : catalog.status === 'unavailable'
        ? '天体目录未能载入，只能搜索太阳系天体与流星雨'
        : '';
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

  const go = (target: SkyObject) => {
    useScene.setState({ selection: target });
    flyToObject(target);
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
          type="text" // search 类型会让 Esc 先清空文字，而不是关闭
          enterKeyHint="search"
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

function describeAltitude(now: ReturnType<typeof visibilityOf>) {
  if (!now) return '没有当日的轨道';
  if (now.altitude < 0) return '地平线下';
  return now.hidden ? '被山遮挡' : `高度 ${formatDegrees(now.altitude, 0)}`;
}

function Result(props: {
  id: string;
  target: SkyObject;
  selected: boolean;
  onSelect(): void;
  onHover(): void;
}) {
  const { names, kind } = props.target;
  const state = useScene.getState();
  const now = visibilityOf(state, townscapeOf(state), props.target);
  const magnitude = now?.magnitude ?? null;
  const details = [kind, magnitude !== null && formatMagnitude(magnitude), ...names.slice(1, 4)];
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
      <span className="altitude" data-hidden={now?.hidden ?? true}>
        {describeAltitude(now)}
      </span>
    </button>
  );
}
