import { loadBuildings } from '../data/buildings.ts';
import { isNearby, reportDownload, type SceneState, useScene } from './scene.ts';

/** 需要为之载入建筑的地形；没有地形或关闭了建筑时为 null */
const wantedGround = ({ terrain, layers }: SceneState) =>
  layers.buildings && terrain.status === 'ready' ? terrain.ground : null;

/** 地形就绪后载入四周的建筑：楼脚的高度取自地形。返回停止函数。 */
export function runBuildings() {
  let controller = new AbortController();
  /** 现有的建筑所依据的地形 */
  let built: object | null = null;

  const load = async (state: SceneState) => {
    controller.abort();
    const ground = wantedGround(state);
    // 关闭后再打开，地形没有变时原来的仍可用
    if (!ground || ground === built) return reportDownload('buildings', null);
    controller = new AbortController();
    const { signal } = controller;
    const report = (fraction: number) => reportDownload('buildings', fraction);
    report(0);
    try {
      const [{ zoom, left, top, size, heights, eyeElevationM }] = ground.levels;
      const level = { zoom, left, top, size, heights, eyeElevationM };
      const items = await loadBuildings({ ...state.place, level, marginM: 0 }, signal, report);
      if (signal.aborted) return;
      built = ground;
      useScene.setState({ buildings: { status: 'ready', items } });
    } catch (error) {
      if (signal.aborted) return;
      console.warn('建筑未能载入', error);
      useScene.setState({ buildings: { status: 'unavailable', items: null } });
    }
    if (!signal.aborted) reportDownload('buildings', null);
  };

  void load(useScene.getState());
  const unsubscribe = useScene.subscribe((state, previous) => {
    if (state.place !== previous.place)
      useScene.setState(({ buildings }) => ({
        buildings: {
          status: 'loading',
          items: isNearby(state.place, previous.place) ? buildings.items : null,
        },
      }));
    if (wantedGround(state) !== wantedGround(previous)) void load(state);
  });
  const retry = () => {
    const state = useScene.getState();
    if (state.buildings.status === 'unavailable') void load(state);
  };
  window.addEventListener('online', retry);
  return () => {
    unsubscribe();
    window.removeEventListener('online', retry);
    controller.abort();
  };
}
