import type { Span } from 'keshiki-engine/core/astro/passage';
import { siteOf } from 'keshiki-engine/state/scene';
import { useMemo, useState } from 'react';
import type { Scheme } from '../core/planner/meteor-plan.ts';
import { LOWEST_TILE } from '../core/planner/panorama-schedule.ts';
import { aimAt, canSplit, type Framing, type Segment, snap } from '../core/planner/segments.ts';
import {
  baseMapOf,
  colorOf,
  currentSegment,
  deleteSegment,
  isEdited,
  labelsOf,
  planEstimate,
  restorePlan,
  segmentsOf,
  sightingsIn,
  splitNow,
  swapSegments,
} from '../state/meteor-plan.ts';
import { changeAim, changePlan, planMeteorNight, selectSegment } from '../state/plan.ts';
import { useScene } from '../state/store.ts';
import { Segmented } from './controls.tsx';
import { formatAzimuth, formatDegrees, formatGrid, formatPurpose, formatRange } from './format.ts';
import { Icon } from './icons.tsx';
import { ArchOptionsForm, TileStepper } from './plan-arch.tsx';
import { ShotListDialog } from './shot-list-dialog.tsx';
import { ShowerPicker } from './shower-picker.tsx';
import { useWallClock } from './wall-clock.ts';

const SCHEMES: { id: Scheme; label: string; note: string }[] = [
  { id: 'fixed', label: '固定', note: '整晚一个带地景的构图，后期按星空对齐叠加。最简单。' },
  { id: 'tracked', label: '跟踪', note: '赤道仪跟踪辐射点所在的天区，前景在蓝调时刻单独拍。' },
  {
    id: 'panorama',
    label: '拼接',
    note: '先拍一组银河拱桥作底图，其余时间依次对准底图的各片天区等流星。',
  },
  { id: 'fisheye', label: '鱼眼', note: '鱼眼对准天顶，覆盖整个天空。数量最多，单颗较小。' },
];

function chooseScheme(scheme: Scheme) {
  changePlan({ scheme });
  planMeteorNight();
}

/** 流星雨规划：选择流星雨与方案，查看并调整各段 */
export function MeteorPlan() {
  const scheme = useScene((s) => s.plan.scheme);
  const planned = useScene((s) => segmentsOf(s).length > 0);
  return (
    <>
      <ShowerPicker />
      <Segmented label="拍摄方案" options={SCHEMES} value={scheme} onChange={chooseScheme} />
      <p className="message">{SCHEMES.find(({ id }) => id === scheme)?.note}</p>
      {planned ? (
        <Night />
      ) : (
        <p className="message warning">
          今晚天黑时没有主要流星雨的辐射点升起，可从上面选一场。画框暂按单张处理。
        </p>
      )}
    </>
  );
}

function Night() {
  const segments = useScene(segmentsOf);
  const current = useScene(currentSegment);
  const estimate = useScene(planEstimate);
  const edited = useScene(isEdited);
  const [listing, setListing] = useState(false);
  const clock = useWallClock();
  const labels = labelsOf(segments);
  return (
    <>
      <p className="grid-size">
        {estimate && <strong>{formatRange(estimate.total)} 颗</strong>}
        预计拍到
      </p>
      <p className="message">粗略估计，已计入月光、光污染、云与山，不含零散流星。</p>
      <ol className="segments">
        {segments.map((segment, i) => (
          <li key={labels[i]} data-current={segment === current}>
            <button type="button" className="segment" onClick={() => selectSegment(i)}>
              <span className="badge" style={{ backgroundColor: `rgb(${colorOf(segment)})` }}>
                {labels[i]}
              </span>
              {segment.span.map(clock).join('—')}
              <small>
                {segment.purpose === 'meteors' && estimate
                  ? `${formatRange(estimate.each[i])} 颗`
                  : formatPurpose(segment.purpose)}
              </small>
            </button>
            {segment === current && (
              <div className="segment-details">
                {segment.purpose === 'panorama' ? (
                  <BaseMapDetails segment={segment} />
                ) : (
                  <FramingDetails framing={segment} />
                )}
                <SegmentActions segments={segments} index={i} />
              </div>
            )}
          </li>
        ))}
      </ol>
      <div className="plan-actions">
        <button type="button" className="button" onClick={() => setListing(true)}>
          <Icon name="list" /> 拍摄清单
        </button>
        {edited && (
          <button type="button" className="button" onClick={restorePlan}>
            恢复自动方案
          </button>
        )}
      </div>
      {listing && <ShotListDialog onClose={() => setListing(false)} />}
    </>
  );
}

function BaseMapDetails({ segment }: { segment: Segment }) {
  const panorama = useScene((s) => baseMapOf(s, segment));
  const options = useScene((s) => s.plan.arch);
  return (
    <>
      <p className="message">
        {formatGrid(panorama)}，共 {panorama.tiles.length} 张
        {!panorama.complete && '，盖不住整条拱桥'}
      </p>
      <TileStepper />
      <ArchOptionsForm options={options} needed={panorama.needed} />
    </>
  );
}

/** 此刻的指向，以及月亮与银心何时在画面内 */
function FramingDetails({ framing }: { framing: Framing }) {
  const place = useScene((s) => s.place);
  const terrain = useScene((s) => s.terrain);
  const plan = useScene((s) => s.plan);
  const timeMs = useScene((s) => s.timeMs);
  const clock = useWallClock();
  const aim = aimAt(framing, timeMs, siteOf({ place, terrain }));
  const { moon, galacticCenter } = useMemo(
    () => sightingsIn({ place, terrain, plan }, framing),
    [place, terrain, plan, framing],
  );
  const describe = (spans: Span[]) => spans.map((span) => span.map(clock).join('—')).join('，');
  return (
    <>
      <p>
        {formatAzimuth(aim.azimuth)}，高 {formatDegrees(aim.altitude)}
        {Math.abs(aim.roll) > 1e-3 && `，倾 ${formatDegrees(aim.roll)}`}
        {framing.guide === 'tracker' && <small>此刻的指向，由赤道仪带动</small>}
      </p>
      {framing.guide === 'stars' && aim.altitude < LOWEST_TILE && (
        <p className="message warning">这片天空此时太低，多被地面与大气挡住，可换个时段。</p>
      )}
      {galacticCenter.length > 0 && (
        <p className="message">银心在画面内：{describe(galacticCenter)}</p>
      )}
      {moon.length > 0 && <p className="message warning">月亮在画面内：{describe(moon)}</p>}
      {framing.guide !== 'tracker' && Math.abs(aim.roll) > 1e-3 && (
        <button type="button" className="toggle" onClick={() => changeAim({ roll: 0 })}>
          放平
        </button>
      )}
    </>
  );
}

function SegmentActions({ segments, index }: { segments: Segment[]; index: number }) {
  const splittable = useScene((s) => canSplit(segments, index, snap(s.timeMs)));
  const clock = useWallClock();
  const at = useScene((s) => snap(s.timeMs));
  const move = (offset: 1 | -1) => {
    swapSegments(offset > 0 ? index : index - 1);
    selectSegment(index + offset);
  };
  return (
    <fieldset className="toggles" aria-label="调整这一段">
      <button type="button" className="toggle" disabled={index === 0} onClick={() => move(-1)}>
        提前
      </button>
      <button
        type="button"
        className="toggle"
        disabled={index === segments.length - 1}
        onClick={() => move(1)}
      >
        推后
      </button>
      {segments[index].purpose === 'meteors' && (
        <button
          type="button"
          className="toggle"
          disabled={!splittable}
          title="分成两段，可分别改变构图"
          onClick={() => splitNow(index)}
        >
          在 {clock(at)} 拆分
        </button>
      )}
      <button
        type="button"
        className="toggle"
        disabled={segments.length === 1}
        onClick={() => deleteSegment(index)}
      >
        删除
      </button>
    </fieldset>
  );
}
