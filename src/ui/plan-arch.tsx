import { useMemo, useState } from 'react';
import { RAD } from '../core/math/vec3.ts';
import { type ArchOptions, captureCost, type Panorama } from '../core/planner/arch.ts';
import { findArchNight, nextArchNight } from '../core/planner/arch-night.ts';
import { nightStart, timeZoneAt, toWallClock } from '../core/time/zone.ts';
import { changePlan, overlookArch, panoramaOf, shotsOf } from '../state/plan.ts';
import { siteOf, useScene } from '../state/scene.ts';
import { NumberField, Slider } from './controls.tsx';
import { formatAzimuth, formatDegrees, formatDuration } from './format.ts';
import { Icon } from './icons.tsx';

/** 拱顶更高时，各行列数不同 */
const isUneven = ({ rows }: Panorama) =>
  rows.some(({ azimuths }) => azimuths.length !== rows[0].azimuths.length);

/** 银河拱桥：拼接方案、每张指向与参数 */
export function ArchPlan() {
  const plan = useScene((s) => s.plan);
  const place = useScene((s) => s.place);
  const terrain = useScene((s) => s.terrain);
  const timeMs = useScene((s) => s.timeMs);
  const shutterS = useScene((s) => s.cameraSettings.shutterS);
  const panorama = panoramaOf({ plan, place, terrain, timeMs });
  const { arch, rows, tiles, needed, complete } = panorama;
  const cost = captureCost(tiles.length, shutterS);
  const uneven = isUneven(panorama);
  return (
    <>
      <p className="grid-size">
        <strong>
          {uneven
            ? rows.map(({ azimuths }) => azimuths.length).join(' + ')
            : `${rows[0].azimuths.length} 列 × ${rows.length} 行`}
        </strong>
        共 {tiles.length} 张
      </p>
      <p className="message">
        拱顶高 {formatDegrees(arch.altitude, 0)}，朝{formatAzimuth(arch.azimuth)}。整组约{' '}
        {formatDuration(cost.seconds)}，其间天空转过 {formatDegrees(cost.rotation)}。
      </p>
      {!complete && (
        <p className="message warning">
          盖不住整条拱桥，至少需要 {needed.cols} 列 × {needed.rows} 行。
        </p>
      )}
      {uneven && (
        <p className="message warning">拱顶很高，越往上所需列数相差越大，已逐行分别计算。</p>
      )}
      <ol className="rows">
        {rows.map(({ altitude, azimuths, stepAzimuth }, i) => (
          <li key={altitude}>
            <span>第 {i + 1} 行</span>
            <span>仰角 {formatDegrees(altitude)}</span>
            <span>{azimuths.length > 1 ? `每步 ${formatDegrees(stepAzimuth)}` : '一张'}</span>
          </li>
        ))}
      </ol>
      <TileStepper />
      <ArchNightHint />
      <ArchOptionsForm options={plan.arch} needed={needed} />
    </>
  );
}

/** 按拍摄顺序逐张查看 */
export function TileStepper() {
  const plan = useScene((s) => s.plan);
  const place = useScene((s) => s.place);
  const terrain = useScene((s) => s.terrain);
  const timeMs = useScene((s) => s.timeMs);
  const { aims, selected } = shotsOf({ plan, place, terrain, timeMs });
  const { azimuth, altitude } = aims[selected];
  const step = (offset: number) =>
    changePlan({ tile: (selected + offset + aims.length) % aims.length });
  return (
    <div className="stepper">
      <button type="button" className="icon-button" aria-label="上一张" onClick={() => step(-1)}>
        <Icon name="previous" />
      </button>
      <span>
        <small>
          第 {selected + 1} / {aims.length} 张
        </small>
        {formatAzimuth(azimuth)}，高 {formatDegrees(altitude)}
      </span>
      <button type="button" className="icon-button" aria-label="下一张" onClick={() => step(1)}>
        <Icon name="next" />
      </button>
    </div>
  );
}

function ArchOptionsForm({
  options,
  needed,
}: {
  options: ArchOptions;
  needed: Panorama['needed'];
}) {
  const change = (part: Partial<ArchOptions>) => changePlan({ arch: { ...options, ...part } });
  const degrees = (label: string, key: 'skyMargin' | 'groundMargin', max: number) => (
    <Slider
      label={label}
      min={0}
      max={max}
      step={1}
      value={Math.round(options[key] / RAD)}
      format={(value) => `${value}°`}
      onChange={(value) => change({ [key]: value * RAD })}
    />
  );
  const { grid } = options;
  return (
    <details className="more">
      <summary>拼接参数</summary>
      <Slider
        label="相邻重叠"
        min={10}
        max={60}
        step={5}
        value={Math.round(options.overlap * 100)}
        format={(value) => `${value}%`}
        onChange={(percent) => change({ overlap: percent / 100 })}
      />
      {degrees('银河外侧余量', 'skyMargin', 30)}
      {degrees('地平线下的地景', 'groundMargin', 30)}
      <label className="switch">
        锁定行列
        <input
          type="checkbox"
          checked={grid !== null}
          onChange={() => change({ grid: grid ? null : needed })}
        />
      </label>
      {grid && (
        <>
          <NumberField
            label="列"
            unit=""
            min={1}
            max={40}
            value={grid.cols}
            onChange={(cols) => change({ grid: { ...grid, cols } })}
          />
          <NumberField
            label="行"
            unit=""
            min={1}
            max={10}
            value={grid.rows}
            onChange={(rows) => change({ grid: { ...grid, rows } })}
          />
        </>
      )}
    </details>
  );
}

function jump(timeMs: number) {
  useScene.setState({ timeMs, rate: 0 });
  overlookArch();
}

/** 今晚何时拍；拍不到时可跳到下一个合适的夜晚 */
function ArchNightHint() {
  const place = useScene((s) => s.place);
  const terrain = useScene((s) => s.terrain);
  const timeMs = useScene((s) => s.timeMs);
  const timeZone = useMemo(() => timeZoneAt(place.latitude, place.longitude), [place]);
  const noon = nightStart(timeMs, timeZone);
  const site = useMemo(() => siteOf({ place, terrain }), [place, terrain]);
  const { spans, moonless, best } = useMemo(
    () => findArchNight(noon, site, terrain.skyline),
    [noon, site, terrain],
  );
  /** 搜索过全年仍没有结果的机位 */
  const [hopeless, setHopeless] = useState<typeof site | null>(null);

  const clock = (time: number) => toWallClock(time, timeZone).time;
  const describe = (list: typeof spans) => list.map((span) => span.map(clock).join('—')).join('，');
  const findNext = () => {
    const next = nextArchNight(noon, site, terrain.skyline);
    if (next?.best) jump(next.best);
    else setHopeless(site);
  };
  return (
    <div className="arch-night">
      {best !== null && (
        <button type="button" className="button" onClick={() => jump(best)}>
          今晚最佳 {clock(best)}
        </button>
      )}
      <p className="message">
        {moonless.length > 0
          ? `银心清晰可见且无月：${describe(moonless)}。最佳时刻拱顶最低，所需张数最少。`
          : spans.length > 0
            ? `${describe(spans)} 可见银心，但一直有月光。`
            : '今晚天黑时银心没有升到足够高度。'}
        {terrain.skyline && spans.length > 0 && '已计入山体遮挡。'}
      </p>
      {moonless.length === 0 &&
        (hopeless === site ? (
          <p className="message warning">此机位全年都看不到升得足够高的银心。</p>
        ) : (
          <button type="button" className="button" onClick={findNext}>
            下一个合适的夜晚
          </button>
        ))}
    </div>
  );
}
