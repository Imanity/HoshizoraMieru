import { type Tide, tideAt, tideTurns } from 'keshiki-engine/core/water/tide';
import { weatherAround } from 'keshiki-engine/core/weather/cloud-layers';
import { SWELL_CREDIT, TIDE_CREDIT } from 'keshiki-engine/data/credits';
import { siteOf } from 'keshiki-engine/state/scene';
import { swellOf } from 'keshiki-engine/state/swell';
import { windOf } from 'keshiki-engine/state/water';
import { weatherOf } from 'keshiki-engine/state/weather';
import { useMemo } from 'react';
import { useScene } from '../state/store.ts';
import { Slider } from './controls.tsx';
import { formatDirection, formatHeight } from './format.ts';
import { useWallClock } from './wall-clock.ts';

/** 可手动指定的风速，m/s：由无风的镜面到八级大风，白沫约占一成 */
const WIND = { min: 0, max: 20, step: 0.5 };

/** 水面、波浪与潮汐。波浪为示意，潮位为推算，都须注明。 */
export function WaterReport() {
  const { status, items } = useScene((s) => s.water);
  const tide = useScene((s) => s.tide);
  // 最细的两级，合起来覆盖四周约 20 km
  const isNearWater = useMemo(
    () => items?.cover.slice(0, 2).some((level) => level.some((share) => share > 0)),
    [items],
  );
  if (status === 'unavailable') return <p className="message">水面未能载入，按陆地显示。</p>;
  if (!items) return <p className="message">正在载入水面…</p>;
  if (!isNearWater) return <p className="message">四周约 20 km 内没有水面。</p>;
  return (
    <>
      {tide.items && <TideReport tide={tide.items} />}
      {tide.status === 'unavailable' && (
        <p className="message">潮汐未能载入，海面按平均高度显示。</p>
      )}
      <Wind />
      <SwellReport />
    </>
  );
}

/** 雨不到这么大时，看不出水面的变化，mm/h */
const SLIGHT_RAIN = 0.1;

const WIND_NOTES = {
  manual: '按指定的风速显示。',
  forecast: '风取自预报，可拖动滑杆改变。',
  assumed: '没有这一时刻的预报，假定为微风，可拖动滑杆改变。',
};

function Wind() {
  const speed = useScene((s) => windOf(s).speed);
  const source = useScene((s) => windOf(s).source);
  const raining = useScene((s) => {
    const weather = s.layers.weather && weatherOf(s);
    if (!weather) return false;
    return (weatherAround(weather, siteOf(s).elevationM).rainMmH ?? 0) > SLIGHT_RAIN;
  });
  const setWind = (windMps: number | null) => useScene.setState({ windMps });
  return (
    <>
      <Slider
        label="水面的风"
        {...WIND}
        value={speed}
        format={(value) => (value === 0 ? '无风，如镜' : `${value.toFixed(1)} m/s`)}
        onChange={setWind}
      />
      <p className="message">
        <strong>波浪与白沫的形状为示意</strong>，起伏的程度与海面上白沫的多少按风速计算。
        {WIND_NOTES[source]}
        {raining && '雨点激起的细波按雨强推算，使倒影更模糊。'}{' '}
        {source === 'manual' && (
          <button type="button" className="text-button" onClick={() => setWind(null)}>
            恢复
          </button>
        )}
      </p>
    </>
  );
}

/** 从远处传来的涌浪，只在有海浪预报时画出 */
function SwellReport() {
  const heightM = useScene((s) => swellOf(s)?.heightM ?? 0);
  const periodS = useScene((s) => swellOf(s)?.periodS ?? 0);
  const from = useScene((s) => formatDirection((swellOf(s)?.toward ?? 0) + Math.PI));
  const failed = useScene((s) => s.layers.weather && s.swell.status === 'unavailable');
  if (failed) return <p className="message">海浪预报未能载入，海面没有涌浪。</p>;
  if (!heightM) return null;
  return (
    <p className="message">
      涌浪高 {heightM.toFixed(1)} m，周期 {periodS} 秒，从{from}方传来，取自外海的预报，
      <strong>港湾与防波堤之内会小得多</strong>。画面不画拍岸的浪花，不可据此判断岸边是否安全。
      <a href={SWELL_CREDIT.url}>数据来自 Open-Meteo 与 E.U. Copernicus Marine Service</a>
    </p>
  );
}

const MINUTE_MS = 60_000;
/** 播放时间时，隔这么久才更新一次 */
const REFRESH_MS = 5 * MINUTE_MS;

function TideReport({ tide }: { tide: Tide }) {
  const timeMs = useScene((s) => Math.round(s.timeMs / REFRESH_MS) * REFRESH_MS);
  const rising = tideAt(tide, timeMs + MINUTE_MS) > tideAt(tide, timeMs);
  return (
    <>
      <p className="message">
        <strong>
          潮位 {formatHeight(tideAt(tide, timeMs))}，正在{rising ? '上涨' : '回落'}。
        </strong>
      </p>
      <TideCurve tide={tide} timeMs={timeMs} />
      <p className="message">
        相对平均海面，由海洋模式过去一年的数据推算，不含风暴增水。海湾与河口深处的高低潮可能相差数十分钟，
        <strong>不可用于航海</strong>。
        <a href={TIDE_CREDIT.url}>数据来自 Open-Meteo 与 E.U. Copernicus Marine Service</a>
      </p>
    </>
  );
}

const HOUR_MS = 60 * MINUTE_MS;
const BEFORE_MS = 5 * HOUR_MS;
const SPAN_MS = 25 * HOUR_MS;
const SAMPLES = 100;
const SIZE = { width: 212, height: 88 };
/** 曲线上下为标注留出的高度 */
const MARGIN = 27;
/** 标注离两侧至少这么远，才不会被裁去 */
const LABEL_HALF_WIDTH = 17;

/** 此刻前后约一个潮汐日的潮位，标出高潮与低潮 */
function TideCurve({ tide, timeMs }: { tide: Tide; timeMs: number }) {
  const clock = useWallClock();
  const fromMs = timeMs - BEFORE_MS;
  const heights = Array.from({ length: SAMPLES + 1 }, (_, i) =>
    tideAt(tide, fromMs + (i / SAMPLES) * SPAN_MS),
  );
  const [low, high] = [Math.min(...heights), Math.max(...heights)];
  const x = (ms: number) => ((ms - fromMs) / SPAN_MS) * SIZE.width;
  const y = (heightM: number) =>
    MARGIN + ((high - heightM) / (high - low || 1)) * (SIZE.height - 2 * MARGIN);
  const line = heights.map((h, i) => `${(i / SAMPLES) * SIZE.width},${y(h).toFixed(1)}`).join(' ');
  const turns = tideTurns(tide, fromMs, fromMs + SPAN_MS).map((turn) => ({
    ...turn,
    label: `${turn.high ? '高潮' : '低潮'} ${clock(turn.timeMs)}，${formatHeight(turn.heightM)}`,
  }));
  return (
    <svg
      className="tide-curve"
      viewBox={`0 0 ${SIZE.width} ${SIZE.height}`}
      role="img"
      aria-label={turns.map(({ label }) => label).join('；')}
    >
      <polyline points={line} />
      {turns.map(({ timeMs: turnMs, heightM, high: isHigh }) => {
        const [left, top] = [x(turnMs), y(heightM)];
        const middle = Math.min(SIZE.width - LABEL_HALF_WIDTH, Math.max(LABEL_HALF_WIDTH, left));
        const [first, second] = isHigh ? [top - 17, top - 6] : [top + 13, top + 24];
        return (
          <g key={turnMs}>
            <text x={middle} y={first}>
              {clock(turnMs)}
            </text>
            <text x={middle} y={second} className="height">
              {formatHeight(heightM)}
            </text>
          </g>
        );
      })}
      <line x1={x(timeMs)} x2={x(timeMs)} y1={0} y2={SIZE.height} />
      <circle cx={x(timeMs)} cy={y(tideAt(tide, timeMs))} r={4} />
    </svg>
  );
}
