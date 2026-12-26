import { BODIES } from 'keshiki-engine/core/astro/sky-object';
import { type KpKind, kpLabel } from 'keshiki-engine/core/aurora/kp';
import { type AuroraView, auroraView } from 'keshiki-engine/core/aurora/oval';
import { RAD } from 'keshiki-engine/core/math/vec3';
import { AURORA_CREDIT } from 'keshiki-engine/data/credits';
import { kpOf } from 'keshiki-engine/state/aurora';
import { useMemo } from 'react';
import { useScene } from '../state/store.ts';
import { Slider } from './controls.tsx';
import { formatDegrees, formatDirection } from './format.ts';
import { altitudeOf } from './targets.ts';

const KP = { min: 0, max: 9, step: 1 / 3 };
/** 太阳高于此处时天还亮，看不出极光 */
const TWILIGHT = -6 * RAD;

const SOURCES: Record<KpKind, string> = {
  observed: 'NOAA 的实测值。',
  estimated: 'NOAA 的初步估计。',
  predicted: 'NOAA 的三天预报。',
  outlook: 'NOAA 的 27 天展望，为当天的最大值，只能看个大概。',
};

/** 地磁活动、能否看到极光。位置与平均亮度是推算，形状是示意，都须注明。 */
export function AuroraReport() {
  const status = useScene((s) => s.kpForecast.status);
  const manual = useScene((s) => s.kp !== null);
  const kp = useScene((s) => kpOf(s)?.kp ?? null);
  const kind = useScene((s) => kpOf(s)?.span?.kind ?? null);
  const setKp = (value: number | null) => useScene.setState({ kp: value });
  return (
    <div className="condition">
      <Slider
        label="地磁活动"
        {...KP}
        value={kp ?? 0}
        format={() => (kp === null ? '未知' : `Kp ${kpLabel(kp)}`)}
        onChange={setKp}
      />
      <p className="message">
        {manual && '按指定的数值显示。'}
        {kind && `${SOURCES[kind]}可拖动滑杆改变。`}
        {kp === null && MISSING[status]}{' '}
        {manual && (
          <button type="button" className="text-button" onClick={() => setKp(null)}>
            恢复预报
          </button>
        )}
      </p>
      {kp !== null && <Visibility kp={kp} />}
      <p className="message">
        极光带的位置、高度与平均亮度由 Kp 推算，<strong>弧与褶皱的形状是示意</strong>
        ；实际时强时弱，变化很大。预报来自 <a href={AURORA_CREDIT.url}>NOAA SWPC</a>
      </p>
    </div>
  );
}

const MISSING = {
  loading: '正在载入地磁活动的预报…',
  unavailable: '地磁活动的预报未能载入，画面不画极光。可拖动滑杆指定。',
  ready: '所选时间没有地磁活动的预报（只到今后 27 天），画面不画极光。可拖动滑杆指定。',
};

const MINUTE_MS = 60_000;

function Visibility({ kp }: { kp: number }) {
  const place = useScene((s) => s.place);
  const timeMs = useScene((s) => Math.round(s.timeMs / MINUTE_MS) * MINUTE_MS);
  const isBright = useScene((s) => altitudeOf(s, BODIES.Sun) > TWILIGHT);
  const view = useMemo(() => auroraView(place, timeMs, kp), [place, timeMs, kp]);
  return (
    <p className="message">
      <strong>{describe(view)}</strong>
      {view.kind !== 'none' && isBright && '不过此刻天还亮，看不出来。'}
    </p>
  );
}

function describe({ kind, top, azimuth, neededKp }: AuroraView) {
  const toward = `${formatDirection(azimuth)}方`;
  if (kind === 'overhead') return '极光带已到头顶。';
  if (kind === 'low') return `极光在${toward}低空，顶高约 ${formatDegrees(top, 0)}。`;
  if (kind === 'horizon')
    return `极光贴近${toward}的地平线，顶高约 ${formatDegrees(top, 0)}，须没有遮挡，多半只有相机拍得到。`;
  return neededKp === null
    ? '此时此地即使 Kp 9 也看不到极光。'
    : `此时此地看不到极光，Kp 至少要到 ${kpLabel(neededKp)}。`;
}
