import { RAD } from 'keshiki-engine/core/math/vec3';
import { hasModifier, isEditing } from 'keshiki-engine/state/keyboard';
import { toggleViewfinder } from '../state/plan.ts';
import { flyTo, useScene } from '../state/store.ts';

const FACING: Record<string, number> = { n: 0, e: 90, s: 180, w: 270 };
const DEFAULT_RATE = 600;

/** 空格播放或暂停，N、E、S、W 转向四方，Esc 退出取景器；返回停止函数。方向键与缩放由 engine 处理。 */
export function runShortcuts() {
  const onKeyDown = (event: KeyboardEvent) => {
    if (hasModifier(event) || isEditing(event) || event.repeat) return;
    const facing = FACING[event.key.toLowerCase()];
    if (facing !== undefined) {
      // 飞行途中视场会临时拉开，应以目的地为准
      const { pointing, destination } = useScene.getState();
      flyTo({ ...(destination ?? pointing), azimuth: facing * RAD });
    } else if (event.key === 'Escape' && useScene.getState().viewfinder) toggleViewfinder();
    else if (event.key === ' ' && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      useScene.setState(({ rate }) => ({ rate: rate === 0 ? DEFAULT_RATE : 0 }));
    }
  };
  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
