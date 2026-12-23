import { useMemo } from 'react';
import { busiest } from '../core/meteors/rates.ts';
import { peakTime, SHOWERS } from '../core/meteors/showers.ts';
import { timeZoneAt, toWallClock } from '../core/time/zone.ts';
import {
  cameraCountOf,
  eyeCountOf,
  eyeRatesOf,
  flyToShower,
  reshuffleMeteors,
  tonight,
} from '../state/meteors.ts';
import { type MeteorSpan, setTime, useScene } from '../state/scene.ts';
import { Segmented } from './controls.tsx';
import { formatRange } from './format.ts';

const DAY_MS = 86_400_000;
const SPANS: { id: MeteorSpan; label: string }[] = [
  { id: 'night', label: '整晚' },
  { id: 'hour', label: '此前一小时' },
];

const COUNT_NOTE =
  '数量是粗略估计，已计入月光、光污染、云与山，不含零散流星；画框内的数量按规划中的镜头与曝光参数、机位不动连拍整晚计。';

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

/** 按极大的先后列出 */
function ShowerPicker() {
  const place = useScene((s) => s.place);
  const day = useScene((s) => Math.floor(s.timeMs / DAY_MS));
  const peaks = useMemo(() => {
    const timeZone = timeZoneAt(place.latitude, place.longitude);
    return SHOWERS.map((shower) => ({ shower, timeMs: peakTime(shower, day * DAY_MS) }))
      .sort((a, b) => a.timeMs - b.timeMs)
      .map(({ shower, timeMs }) => ({ shower, date: toWallClock(timeMs, timeZone).date }));
  }, [place, day]);
  return (
    <label className="choice">
      跳到极大夜
      <select
        value=""
        onChange={({ target }) => {
          const shower = SHOWERS.find(({ id }) => id === target.value);
          if (shower) flyToShower(shower);
        }}
      >
        <option value="">选择流星雨</option>
        {peaks.map(({ shower, date }) => (
          <option key={shower.id} value={shower.id}>
            {date} {shower.names[0]}
          </option>
        ))}
      </select>
    </label>
  );
}

function Tonight() {
  const place = useScene((s) => s.place);
  const span = useScene((s) => s.meteorSpan);
  const samples = useScene(tonight);
  const best = busiest(useScene(eyeRatesOf));
  const eye = useScene(eyeCountOf);
  const camera = useScene(cameraCountOf);
  const clock = (timeMs: number) =>
    toWallClock(timeMs, timeZoneAt(place.latitude, place.longitude)).time;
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
          <dt>整晚，画框内拍到</dt>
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
      <p className="message">
        画面是<strong>随机模拟，不是预报</strong>。{COUNT_NOTE}{' '}
        <button type="button" className="text-button" onClick={reshuffleMeteors}>
          换一组
        </button>
      </p>
    </>
  );
}
