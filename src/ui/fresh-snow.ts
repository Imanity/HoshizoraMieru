import { FRESH_SNOW, freshSnowLine } from 'keshiki-engine/core/weather/ground-history';
import type { Ground } from 'keshiki-engine/state/scene';

/** 四周最高的地面，海拔，米 */
export const highestGroundM = ({ levels }: Ground) =>
  Math.max(...levels.map(({ groundElevationM, highestM }) => groundElevationM + highestM));

/**
 * 四周的地面上有没有新雪，盖住一半以上地面的最低海拔是多少米；到处都不足一半时 lineM 为 null。
 * 推算的厚度一直到近 9 km 高，比最高的地面还高的雪并没有落在地上。
 */
export function freshSnowOnGround(depthsCm: number[], highestM: number) {
  // 厚度自海平面算起，更低的地方与海平面相同
  const topM = Math.max(0, highestM);
  const onGround = depthsCm.slice(0, Math.ceil(topM / FRESH_SNOW.stepM) + 1);
  if (!onGround.some((depth) => depth > 0)) return null;
  const lineM = freshSnowLine(onGround);
  return { lineM: lineM !== null && lineM <= topM ? lineM : null };
}
