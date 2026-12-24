import { useState } from 'react';
import { showFraming } from '../state/plan.ts';
import { useScene } from '../state/store.ts';
import { Icon } from './icons.tsx';
import { LayersPanel } from './layers-panel.tsx';
import { PlanPanel } from './plan-panel.tsx';
import { ShareButton } from './share.tsx';

type Tool = 'plan' | 'layers';

/** 右上角的两个面板，同一时间只展开一个 */
export function Toolbox() {
  const [open, setOpen] = useState<Tool | null>(null);
  const framing = useScene((s) => s.framing);
  // 收起规划面板后画框仍在，便于在天空中拖动；关闭画框则面板随之收起
  const planOpen = open === 'plan' && framing;
  const toggle = (tool: Tool, isOpen: boolean) => {
    if (tool === 'plan' && !isOpen) showFraming();
    setOpen(isOpen ? null : tool);
  };
  return (
    <div className="tools">
      <div className="tool-buttons">
        <ShareButton />
        <button
          type="button"
          className="button"
          data-active={framing}
          aria-expanded={planOpen}
          aria-controls="plan-panel"
          onClick={() => toggle('plan', planOpen)}
        >
          <Icon name="frame" /> 规划
        </button>
        <button
          type="button"
          className="button"
          aria-expanded={open === 'layers'}
          aria-controls="layers-panel"
          onClick={() => toggle('layers', open === 'layers')}
        >
          <Icon name="layers" /> 图层
        </button>
      </div>
      {planOpen && <PlanPanel />}
      {open === 'layers' && <LayersPanel />}
    </div>
  );
}
