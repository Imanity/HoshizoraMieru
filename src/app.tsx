import { useEffect, useRef } from 'react';
import { SkyEngine } from './engine/sky-engine.ts';
import { runClock } from './state/clock.ts';
import { runLightPollution } from './state/light-pollution.ts';
import { runPlanStorage } from './state/plan-storage.ts';
import { runSkyObjects } from './state/sky-objects.ts';
import { runTerrain } from './state/terrain.ts';
import { syncUrl } from './state/url.ts';
import { runWeather } from './state/weather.ts';
import { Hud } from './ui/hud.tsx';
import { runShortcuts } from './ui/shortcuts.ts';

/** 组合根：唯一同时认识 engine 与 ui 的地方。 */
export function App() {
  const sky = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!sky.current) return;
    // 先恢复网址中的场景，再启动依赖它的部分
    const stops = [
      syncUrl(),
      runPlanStorage(),
      runClock(),
      runTerrain(),
      runLightPollution(),
      runWeather(),
      runSkyObjects(),
      runShortcuts(),
    ];
    const engine = new SkyEngine(sky.current);
    stops.push(() => engine.dispose());
    return () => {
      for (const stop of stops) stop();
    };
  }, []);

  return (
    <>
      <div
        ref={sky}
        className="sky"
        role="application"
        aria-label="星空，拖动平移，滚轮或双指缩放，方向键移动"
      />
      <Hud />
    </>
  );
}
