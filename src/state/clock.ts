import { useScene } from './store.ts';

/** 实时模式每秒更新一次即可：天空每秒只转 15″。 */
const LIVE_INTERVAL_MS = 1000;

/** 按 rate 推进时间，返回停止函数。暂停时不占用任何定时器。 */
export function runClock() {
  let cancel = () => {};
  let last = 0;

  const tick = () => {
    const now = performance.now();
    const { timeMs, rate } = useScene.getState();
    useScene.setState({ timeMs: timeMs + (now - last) * rate });
    last = now;
    schedule(rate);
  };

  const schedule = (rate: number) => {
    if (rate === 1) {
      const id = setTimeout(tick, LIVE_INTERVAL_MS);
      cancel = () => clearTimeout(id);
    } else {
      const id = requestAnimationFrame(tick);
      cancel = () => cancelAnimationFrame(id);
    }
  };

  const restart = (rate: number) => {
    cancel();
    last = performance.now();
    if (rate !== 0) schedule(rate);
  };

  restart(useScene.getState().rate);
  const unsubscribe = useScene.subscribe((state, previous) => {
    if (state.rate !== previous.rate) restart(state.rate);
  });
  return () => {
    unsubscribe();
    cancel();
  };
}
