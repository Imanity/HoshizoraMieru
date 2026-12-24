import { SkyEngine } from 'keshiki-engine/engine';
import { runScene } from 'keshiki-engine/state/run-scene';
import { useEffect, useRef, useState } from 'react';
import { runClock } from './state/clock.ts';
import { restoreLanguage } from './state/language.ts';
import { runOffline } from './state/offline.ts';
import { restoreCameras, saveCameras } from './state/plan-storage.ts';
import { plannerHost } from './state/planner-host.ts';
import { useScene } from './state/store.ts';
import { syncUrl } from './state/url.ts';
import { Hud } from './ui/hud.tsx';
import { runShortcuts } from './ui/shortcuts.ts';
import { Unsupported } from './ui/unsupported.tsx';

/** 手机把标签页放到后台时常会收回显存，等页面回到前台再重建 */
function whenVisible(action: () => void) {
  if (!document.hidden) return action();
  document.addEventListener('visibilitychange', () => whenVisible(action), { once: true });
}

/** 建立星空；画面丢失后重建。浏览器不能使用 WebGL 时 supported 为 false。 */
function useSkyEngine() {
  const sky = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [supported, setSupported] = useState(true);
  const retry = () => setAttempt((count) => count + 1);

  useEffect(() => {
    if (!sky.current) return;
    try {
      const engine = new SkyEngine(sky.current, useScene, plannerHost, () => whenVisible(retry));
      setSupported(true);
      return () => engine.dispose();
    } catch (error) {
      console.error('无法绘制星空', error);
      setSupported(false);
    }
  }, [attempt]);

  return { sky, supported, retry };
}

/** 组合根：唯一同时认识 engine 与 ui 的地方。 */
export function App() {
  useEffect(() => {
    // 先恢复自己的相机与网址中的场景，再启动依赖它们的部分；链接中的相机不覆盖保存的
    restoreCameras();
    restoreLanguage();
    const stops = [
      syncUrl(),
      saveCameras(),
      runClock(),
      runScene(useScene),
      runShortcuts(),
      runOffline(),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, []);
  const { sky, supported, retry } = useSkyEngine();

  return (
    <>
      <div
        ref={sky}
        className="sky"
        role="application"
        aria-label="星空，拖动平移，滚轮或双指缩放，方向键移动"
      />
      {supported ? <Hud /> : <Unsupported onRetry={retry} />}
    </>
  );
}
