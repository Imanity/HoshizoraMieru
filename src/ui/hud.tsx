import { useEffect, useRef } from 'react';
import { useScene } from '../state/scene.ts';
import { Credits } from './credits.tsx';
import { GotoBar } from './goto-bar.tsx';
import { LayersPanel } from './layers-panel.tsx';
import { ObjectCard } from './object-card.tsx';
import { PlacePanel } from './place-panel.tsx';
import { Readout } from './readout.tsx';
import { TimeDock } from './time-dock.tsx';

/** 界面内容变化时，把各面板占用的区域告知标注布局。 */
function useOccupiedRegions() {
  const hud = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = hud.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const panels = Array.from(element.querySelectorAll('.hud > * > *'), (panel) => {
        const { left, top, right, bottom } = panel.getBoundingClientRect();
        return { left, top, right, bottom };
      });
      useScene.setState({ panels });
    });
    for (const region of element.children) observer.observe(region);
    return () => observer.disconnect();
  }, []);
  return hud;
}

export function Hud() {
  const hud = useOccupiedRegions();
  return (
    <div ref={hud} className="hud">
      <h1 className="visually-hidden">HoshizoraMieru 星空预览</h1>
      <div className="side">
        <PlacePanel />
        <ObjectCard />
      </div>
      <aside className="corner">
        <Readout />
        <LayersPanel />
      </aside>
      <div className="bottom">
        <GotoBar />
        <TimeDock />
        <Credits />
      </div>
    </div>
  );
}
