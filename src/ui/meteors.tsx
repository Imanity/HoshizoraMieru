import { busiest } from 'keshiki-engine/core/meteors/rates';
import type { MeteorAlignment } from 'keshiki-engine/state/scene';
import { segmentsOf } from '../state/meteor-plan.ts';
import { cameraCountOf, eyeCountOf, eyeRatesOf, reshuffleMeteors } from '../state/meteors.ts';
import { tonight } from '../state/night.ts';
import { type MeteorSpan, setTime, useScene } from '../state/store.ts';
import { Segmented } from './controls.tsx';
import { formatRange } from './format.ts';
import { ShowerPicker } from './shower-picker.tsx';
import { useWallClock } from './wall-clock.ts';

const SPANS: { id: MeteorSpan; label: string }[] = [
  { id: 'night', label: '整晚' },
  { id: 'hour', label: '此前一小时' },
];

const ALIGNMENTS: { id: MeteorAlignment; label: string }[] = [
  { id: 'stars', label: '对齐星空' },
  { id: 'ground', label: '固定地景' },
];

const COUNT_NOTE = '数量是粗略估计，已计入月光、光污染、云与山，不含零散流星；';

/** 流星雨堆栈的设置与数量估计 */
export function MeteorReport() {
  const active = useScene((s) => tonight(s).length > 0);
  return (
    <div className="condition">
      <ShowerPicker />
      {active ? (
        <Tonight />
      ) : (
        <p className="message">今晚没有辐射点升起的主要流星雨，可从上面选一场。</p>
      )}
    </div>
  );
}

function Tonight() {
  const clock = useWallClock();
  const span = useScene((s) => s.meteorSpan);
  const alignment = useScene((s) => s.meteorAlignment);
  const planned = useScene((s) => segmentsOf(s).length > 0);
  const samples = useScene(tonight);
  const best = busiest(useScene(eyeRatesOf));
  const eye = useScene(eyeCountOf);
  const camera = useScene(cameraCountOf);
  /** 各流星雨今晚的最大 ZHR */
  const showers = new Map<string, number>();
  for (const { shower, zhr } of samples.flatMap(({ streams }) => streams))
    showers.set(shower.names[0], Math.max(zhr, showers.get(shower.names[0]) ?? 0));
  return (
    <>
      <p>{Array.from(showers, ([name, zhr]) => `${name} ZHR ${Math.round(zhr)}`).join('，')}</p>
      <dl className="meteor-counts">
        <div>
          <dt>整晚，一人目视</dt>
          <dd>{formatRange(eye)} 颗</dd>
        </div>
        <div>
          <dt>{planned ? '整晚，按计划拍到' : '整晚，画框内拍到'}</dt>
          <dd>{formatRange(camera)} 颗</dd>
        </div>
      </dl>
      {best && (
        <p className="message">
          目视最多时每小时约 {Math.round(best.perHour)} 颗，在{' '}
          <button
            type="button"
            className="text-button"
            onClick={() => {
              useScene.setState({ rate: 0 });
              setTime(best.timeMs);
            }}
          >
            {clock(best.timeMs)}
          </button>
          。
        </p>
      )}
      <Segmented
        label="堆栈的时段"
        options={SPANS}
        value={span}
        onChange={(meteorSpan) => useScene.setState({ meteorSpan })}
      />
      <Segmented
        label="堆栈的对齐方式"
        options={ALIGNMENTS}
        value={alignment}
        onChange={(meteorAlignment) => useScene.setState({ meteorAlignment })}
      />
      <p className="message">
        画面是<strong>随机模拟，不是预报</strong>。{COUNT_NOTE}
        {planned
          ? '拍到的数量按流星雨计划计。'
          : '画框内的数量按规划中的镜头与曝光参数、机位不动连拍整晚计。'}{' '}
        <button type="button" className="text-button" onClick={reshuffleMeteors}>
          换一组
        </button>
      </p>
    </>
  );
}
