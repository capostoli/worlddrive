import citiesJson from './cities.json';
import type { CityMeta, RawCityData, WeatherNow } from '../types';
import { assetUrl } from '../utils';
import { applyStreetSurvey, loadStreetSurvey } from './streetSurvey';
import { fetchWeather } from './weather';

/** Places still waiting for their survey build are left off the atlas. */
export const CITIES = (citiesJson as (CityMeta & { pending?: boolean })[]).filter((c) => !c.pending);

export function getCityMeta(id: string): CityMeta | undefined {
  return CITIES.find((c) => c.id === id);
}

export function weatherKey(meta: { lat: number; lon: number }): string {
  return `${meta.lat.toFixed(3)},${meta.lon.toFixed(3)}`;
}

const rawCache = new Map<string, Promise<RawCityData>>();

/** Load a prefetched city snapshot (real OpenStreetMap data, bundled with the game). */
export function loadRawCity(id: string): Promise<RawCityData> {
  let p = rawCache.get(id);
  if (!p) {
    p = (async () => {
      const res = await fetch(assetUrl(`data/cities/${id}.json`), { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`Could not load city data (${res.status})`);
      const data = (await res.json()) as RawCityData;
      if (!data.roads || !data.spawn) throw new Error('City data is incomplete');
      const survey = getCityMeta(id)?.ground ? await loadStreetSurvey(id) : null;
      if (survey) applyStreetSurvey(data, survey);
      return data;
    })();
    p.catch(() => rawCache.delete(id));
    rawCache.set(id, p);
  }
  return p;
}

export function primeCityData(id: string, data: RawCityData) {
  rawCache.set(id, Promise.resolve(data));
}

/** Live weather for every city on the atlas (one batched request), keyed by city id. */
export async function loadWeatherForCities(metas: CityMeta[]): Promise<Record<string, WeatherNow>> {
  const res = await fetchWeather(metas.map((m) => ({ key: weatherKey(m), lat: m.lat, lon: m.lon, tz: m.tz })));
  const out: Record<string, WeatherNow> = {};
  for (const m of metas) out[m.id] = res[weatherKey(m)];
  return out;
}

export async function loadWeatherForCity(meta: CityMeta): Promise<WeatherNow> {
  const res = await fetchWeather([{ key: weatherKey(meta), lat: meta.lat, lon: meta.lon, tz: meta.tz }]);
  return res[weatherKey(meta)];
}

/** Pick 3 landmarks reachable from the spawn component; raw.landmarks is already ordered by preference. */
export function selectCityLandmarks(raw: RawCityData) {
  const reachable = raw.landmarks.filter((l) => l.reach !== false);
  return (reachable.length >= 3 ? reachable : raw.landmarks).slice(0, 3);
}
