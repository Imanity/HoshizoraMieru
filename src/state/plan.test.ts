import { beforeEach, expect, it } from 'vitest';
import { aimOf, changeAim, changePlan, isMovable, selectShot, toggleViewfinder } from './plan.ts';
import { plannerHost } from './planner-host.ts';
import { useScene } from './store.ts';

beforeEach(() => useScene.setState(useScene.getInitialState(), true));

it('退出取景器后画框位于画面中央，浏览的视场不变', () => {
  const { fov } = useScene.getState().pointing;
  toggleViewfinder();
  changeAim({ azimuth: 1, altitude: 0.4 });
  toggleViewfinder();
  expect(useScene.getState().pointing).toEqual({ azimuth: 1, altitude: 0.4, fov });
});

it('拱桥各张的指向由求解得出，不能调整', () => {
  expect(isMovable(useScene.getState())).toBe(true);
  changePlan({ mode: 'arch' });
  expect(isMovable(useScene.getState())).toBe(false);
});

it('引擎拿到的各张与计划一致，计划不变时是同一份', () => {
  changePlan({ mode: 'arch' });
  selectShot(2);
  const shots = plannerHost.shots();
  expect(shots.group).toBe('arch');
  expect(shots.aims.length).toBeGreaterThan(3);
  expect(shots.aims[shots.selected]).toBe(aimOf(useScene.getState()));
  expect(plannerHost.shots()).toBe(shots);
});
