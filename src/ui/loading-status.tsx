import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { type AppState, useScene } from '../state/store.ts';
import { formatPercent } from './format.ts';

/** 很快就能载完的不显示，例如平移时补上的几块影像 */
const APPEAR_MS = 500;
/** 全部载完后停留片刻，看得清结果 */
const LINGER_MS = 1_200;
/** 与 theme.css 中淡出的时长一致 */
const FADE_MS = 300;

interface Item {
  label: string;
  /** 完成的比例；不知道时为 null */
  fraction: number | null;
  /** 代替百分比的说明 */
  detail?: string;
  done?: true;
}

type Watched = Pick<
  AppState,
  'sources' | 'survey' | 'downloads' | 'catalog' | 'comets' | 'atlas' | 'forecast' | 'layers'
>;

const watch = (state: AppState): Watched => ({
  sources: state.sources,
  survey: state.survey,
  downloads: state.downloads,
  catalog: state.catalog,
  comets: state.comets,
  atlas: state.atlas,
  forecast: state.forecast,
  layers: state.layers,
});

/** 正在载入的各类资源 */
function loadingItems(state: Watched): Item[] {
  const { sources, survey, downloads, layers } = state;
  const unknown = (label: string, loading: boolean) => (loading ? [{ label, fraction: null }] : []);
  const known = (label: string, fraction: number | undefined) =>
    fraction === undefined ? [] : [{ label, fraction }];
  return [
    ...unknown('恒星', sources.stars === 'loading'),
    ...(sources.milkyWay === 'loading'
      ? [{ label: '银河', fraction: downloads.milkyWay ?? null }]
      : []),
    ...(survey.pending > 0
      ? [{ label: '深空影像', fraction: null, detail: `${survey.pending} 块` }]
      : []),
    ...unknown('天体目录', state.catalog.status === 'loading'),
    ...unknown('彗星', layers.comets && state.comets.status === 'loading'),
    ...known('地形', downloads.terrain),
    ...unknown('准备地景', sources.ground === 'loading'),
    ...unknown('水中倒影', sources.groundDetail === 'loading'),
    ...known('地表影像', downloads.imagery),
    ...known('建筑', downloads.buildings),
    ...known('道路', downloads.roads),
    ...known('实景外观', downloads.models),
    ...known('树林', downloads.forest),
    ...known('季节颜色', downloads.season),
    ...known('积雪', downloads.snow),
    ...known('水面', downloads.water),
    ...unknown('光污染', layers.lightPollution && state.atlas.status === 'loading'),
    ...unknown('天气', layers.weather && state.forecast.status === 'loading'),
    ...known('预载四周', downloads.surroundings),
  ];
}

/** 各类资源的载入进度，载完后自行消失。换到别处时重新开始，中断了的才不会当成载完。 */
export function LoadingStatus() {
  const { latitude, longitude } = useScene((s) => s.home);
  return <Batch key={`${latitude},${longitude}`} />;
}

function Batch() {
  const watched = useScene(useShallow(watch));
  const loading = useMemo(() => loadingItems(watched), [watched]);
  /** 这一批出现过的各项；载完的留在原处，直到整批结束，清单才不会跳动 */
  const [labels, setLabels] = useState<string[]>([]);
  const [shown, setShown] = useState(false);
  const busy = loading.length > 0;
  const added = loading.map(({ label }) => label).filter((label) => !labels.includes(label));
  if (added.length > 0) setLabels([...labels, ...added]);

  useEffect(() => {
    const timer = window.setTimeout(() => setShown(busy), busy ? APPEAR_MS : LINGER_MS);
    return () => window.clearTimeout(timer);
  }, [busy]);
  useEffect(() => {
    if (busy || shown) return;
    const timer = window.setTimeout(() => setLabels([]), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [busy, shown]);

  if (labels.length === 0) return null;
  const items = labels.map(
    (label): Item =>
      loading.find((item) => item.label === label) ?? { label, fraction: 1, done: true },
  );
  return (
    <section className="downloads" data-shown={shown} aria-label="载入进度">
      <Row {...summaryOf(items)} summary />
      {items.map((item) => (
        <Row key={item.label} {...item} />
      ))}
    </section>
  );
}

/** 合成一行的总进度；只有一项时就是那一项。样式决定何时以它代替逐项的清单 */
function summaryOf(items: Item[]): Item {
  if (items.length === 1) return items[0];
  const finished = items.filter(({ done }) => done).length;
  const total = items.reduce((sum, { fraction }) => sum + (fraction ?? 0), 0);
  return {
    label: '载入',
    fraction: total / items.length,
    detail: `${finished}/${items.length}`,
    ...(finished === items.length && { done: true }),
  };
}

function Row({ label, fraction, detail, done, summary }: Item & { summary?: true }) {
  return (
    <div className="download" data-done={done} data-summary={summary}>
      <span>{label}</span>
      <span>{done ? '✓' : (detail ?? (fraction === null ? '…' : formatPercent(fraction)))}</span>
      <div
        className="bar"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={fraction ?? undefined}
        data-unknown={fraction === null}
      >
        <i style={{ scale: `${fraction ?? 1} 1` }} />
      </div>
    </div>
  );
}
