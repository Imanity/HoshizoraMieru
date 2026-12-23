import { loadTerrain } from '../data/terrain.ts';
import { type Place, useScene } from './scene.ts';

/** 机位变化时载入四周地形，返回停止函数。 */
export function runTerrain() {
  let controller = new AbortController();

  const load = async (place: Place) => {
    controller.abort();
    controller = new AbortController();
    const { signal } = controller;
    try {
      const { levels, imagery, ...terrain } = await loadTerrain(place, signal);
      if (!signal.aborted)
        useScene.setState({
          terrain: { status: 'ready', ground: { levels, imagery }, ...terrain },
        });
    } catch (error) {
      if (signal.aborted) return;
      console.warn('地形载入失败，退回平地', error);
      useScene.setState({
        terrain: {
          status: 'unavailable',
          elevationM: 0,
          skyline: null,
          ground: null,
          raisedPeaks: null,
        },
      });
    }
  };

  void load(useScene.getState().place);
  const unsubscribe = useScene.subscribe((state, previous) => {
    if (state.place !== previous.place) void load(state.place);
  });
  const retry = () => {
    const { place, terrain } = useScene.getState();
    if (terrain.status !== 'unavailable') return;
    useScene.setState({ terrain: { ...terrain, status: 'loading' } });
    void load(place);
  };
  window.addEventListener('online', retry);
  return () => {
    unsubscribe();
    window.removeEventListener('online', retry);
    controller.abort();
  };
}
