import type { Span } from 'keshiki-engine/core/astro/passage';
import { type KeyboardEvent, type PointerEvent, useRef } from 'react';
import { GRAIN_MS, middleOf, type Segment } from '../core/planner/segments.ts';
import {
  colorOf,
  currentSegment,
  labelsOf,
  moveSegmentEdge,
  segmentsOf,
  swapSegments,
} from '../state/meteor-plan.ts';
import { selectSegment } from '../state/plan.ts';
import { useScene } from '../state/store.ts';
import { formatPurpose } from './format.ts';
import { positionIn } from './timeline.tsx';
import { useWallClock } from './wall-clock.ts';

/** 移动不足此距离时视为点选，CSS 像素 */
const CLICK_PX = 5;

/** 时间轴下方的计划：点选、拖动换序、拖动边界改变时长 */
export function PlanTrack({ range }: { range: Span }) {
  const segments = useScene(segmentsOf);
  const current = useScene(currentSegment);
  const track = useRef<HTMLDivElement>(null);
  const labels = labelsOf(segments);
  const timeAt = (clientX: number) => {
    const { left, width } = track.current?.getBoundingClientRect() ?? { left: 0, width: 1 };
    return range[0] + ((clientX - left) / width) * (range[1] - range[0]);
  };
  return (
    <div ref={track} className="plan-track">
      {segments.map((segment, i) => (
        <Block
          // 以序号为 key：换序时各元素留在原处，拖动才不会中断
          key={i}
          index={i}
          segment={segment}
          label={labels[i]}
          current={segment === current}
          range={range}
          timeAt={timeAt}
        />
      ))}
      {segments.flatMap(({ span }, i) => [
        // 与前一段相接时，共用前一段的终点
        segments[i - 1]?.span[1] !== span[0] && (
          <Edge key={`${labels[i]} 起`} index={i} edge={0} range={range} timeAt={timeAt} />
        ),
        <Edge key={`${labels[i]} 止`} index={i} edge={1} range={range} timeAt={timeAt} />,
      ])}
    </div>
  );
}

interface TrackProps {
  index: number;
  range: Span;
  timeAt(clientX: number): number;
}

function Block({
  index,
  segment,
  label,
  current,
  range,
  timeAt,
}: TrackProps & { segment: Segment; label: string; current: boolean }) {
  const clock = useWallClock();
  /** 按下的位置，以及被拖动的一段目前的序号；未移动时为 null */
  const drag = useRef<{ x: number; index: number | null } | null>(null);
  const { purpose, span } = segment;
  const [left, right] = span.map((time) => positionIn(range, time));

  const onPointerMove = ({ clientX }: PointerEvent) => {
    if (!drag.current) return;
    if (drag.current.index === null && Math.abs(clientX - drag.current.x) < CLICK_PX) return;
    const at = drag.current.index ?? index;
    drag.current.index = at;
    const segments = segmentsOf(useScene.getState());
    const time = timeAt(clientX);
    if (at + 1 < segments.length && time > middleOf(segments[at + 1].span)) {
      swapSegments(at);
      drag.current.index = at + 1;
    } else if (at > 0 && time < middleOf(segments[at - 1].span)) {
      swapSegments(at - 1);
      drag.current.index = at - 1;
    }
  };
  return (
    <button
      type="button"
      className="plan-block"
      aria-pressed={current}
      title={`${formatPurpose(purpose)} ${span.map(clock).join('—')}；点选查看，左右拖动可调整先后`}
      style={{
        left: `${left}%`,
        width: `${right - left}%`,
        backgroundColor: `rgb(${colorOf(segment)} / ${current ? 62 : 32}%)`,
        borderColor: `rgb(${colorOf(segment)})`,
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, index: null };
      }}
      onPointerMove={onPointerMove}
      onPointerUp={() => {
        if (drag.current) selectSegment(drag.current.index ?? index);
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      // 指针操作已在松开时处理，这里只响应键盘
      onClick={({ detail }) => detail === 0 && selectSegment(index)}
    >
      {label}
    </button>
  );
}

/** 一段的起点或终点 */
function Edge({ index, edge, range, timeAt }: TrackProps & { edge: 0 | 1 }) {
  const clock = useWallClock();
  const time = useScene((s) => segmentsOf(s)[index].span[edge]);
  const joined = useScene((s) => edge === 1 && segmentsOf(s)[index + 1]?.span[0] === time);
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    // 方向键在别处用于转动视角
    event.stopPropagation();
    moveSegmentEdge(index, edge, time + step * GRAIN_MS);
  };
  return (
    <span
      role="slider"
      tabIndex={0}
      className="plan-edge"
      data-side={joined ? 'both' : edge ? 'end' : 'start'}
      aria-label={edge ? '结束时刻' : '开始时刻'}
      aria-valuemin={range[0]}
      aria-valuemax={range[1]}
      aria-valuenow={time}
      aria-valuetext={clock(time)}
      style={{ left: `${positionIn(range, time)}%` }}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          moveSegmentEdge(index, edge, timeAt(event.clientX));
      }}
    >
      <output>{clock(time)}</output>
    </span>
  );
}
