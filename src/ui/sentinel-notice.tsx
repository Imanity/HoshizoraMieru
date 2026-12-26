import { SENTINEL_CREDIT } from 'keshiki-engine/data/credits';

/** 法律声明要求的原文，须写明数据的年份 */
export function SentinelNotice({ takenMs }: { takenMs: number }) {
  return (
    <a href={SENTINEL_CREDIT.url} lang="en">
      Contains modified Copernicus Sentinel data [{new Date(takenMs).getUTCFullYear()}]
    </a>
  );
}
