import { isHeightUnknown, type Weather } from 'keshiki-engine/core/weather/forecast';
import { type LowCloud, standingOf } from 'keshiki-engine/core/weather/low-cloud';
import { formatElevation } from './format.ts';

const STANDING = {
  above: '机位在低云之上，脚下是云海；预报的能见度与降水是山下的',
  inside: '机位在云雾之中，四周看不远',
  below: '机位在低云之下，高过云底的山会没入云里',
};

/** 低云有多高、机位在它的哪一侧。预报没有直接给出，必须注明是推算 */
export function LowCloudReport({ weather, elevationM }: { weather: Weather; elevationM: number }) {
  if (isHeightUnknown(weather))
    return (
      <p className="message">
        预报的低云量与各高度上的云量<strong>互相矛盾，推不出云有多高</strong>
        ，画面按典型高度画：高山上可能本是云海，或身在云中。
      </p>
    );
  const { lowCloud } = weather;
  if (!lowCloud) return null;
  return (
    <p className="message">
      <strong>{STANDING[standingOf(lowCloud, elevationM)]}</strong>。{extent(lowCloud)}
      由各高度上的云量推算，可差数百米；云顶的起伏是示意。
    </p>
  );
}

const extent = ({ baseM, topM, fog }: LowCloud) =>
  fog > 0
    ? `云雾接到地面，顶部约 ${formatElevation(topM)}，`
    : `云底约 ${formatElevation(baseM)}，云顶约 ${formatElevation(topM)}，`;
