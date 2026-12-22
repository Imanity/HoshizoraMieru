export const GEOCODING_CREDIT = {
  text: '© OpenStreetMap 贡献者',
  url: 'https://www.openstreetmap.org/copyright',
};

export interface FoundPlace {
  id: number;
  name: string;
  detail: string;
  latitudeDeg: number;
  longitudeDeg: number;
}

interface NominatimResult {
  place_id: number;
  lat: string;
  lon: string;
  name: string;
  display_name: string;
}

const TIMEOUT_MS = 10_000;
const cache = new Map<string, FoundPlace[]>();

/**
 * 地名搜索。Nominatim 的使用政策要求每秒至多一次、不做输入联想，
 * 因此只在用户提交时调用，并缓存结果。
 */
export async function searchPlaces(query: string): Promise<FoundPlace[]> {
  const cached = cache.get(query);
  if (cached) return cached;
  const parameters = new URLSearchParams({
    q: query,
    format: 'jsonv2',
    limit: '6',
    'accept-language': 'zh-CN',
  });
  const response = await fetch(`https://nominatim.openstreetmap.org/search?${parameters}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`地名搜索失败：${response.status}`);
  const results = ((await response.json()) as NominatimResult[]).map((place) => ({
    id: place.place_id,
    name: place.name || place.display_name.split(', ')[0],
    detail: place.display_name.split(', ').slice(1).join(' · '),
    latitudeDeg: Number(place.lat),
    longitudeDeg: Number(place.lon),
  }));
  cache.set(query, results);
  return results;
}
