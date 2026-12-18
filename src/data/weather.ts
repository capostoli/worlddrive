import type { Condition, WeatherNow } from '../types';
import { clockInZone } from '../utils';

const WMO_LABEL: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Heavy drizzle',
  56: 'Freezing drizzle',
  57: 'Freezing drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  66: 'Freezing rain',
  67: 'Freezing rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Rain showers',
  81: 'Rain showers',
  82: 'Violent showers',
  85: 'Snow showers',
  86: 'Snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm & hail',
  99: 'Thunderstorm & hail',
};

export function conditionFromWmo(code: number): Condition {
  if (code === 0) return 'clear';
  if (code === 1 || code === 2) return 'partly';
  if (code === 3) return 'overcast';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'thunder';
  return 'clear';
}

export function conditionLabel(cond: Condition): string {
  return {
    clear: 'Clear',
    partly: 'Partly cloudy',
    overcast: 'Overcast',
    fog: 'Fog',
    drizzle: 'Drizzle',
    rain: 'Rain',
    snow: 'Snow',
    thunder: 'Thunderstorm',
  }[cond];
}

export function weatherGrip(w: WeatherNow | null): number {
  if (!w) return 1;
  switch (w.condition) {
    case 'snow':
      return 0.66;
    case 'thunder':
      return 0.76;
    case 'rain':
      return 0.82;
    case 'drizzle':
      return 0.9;
    case 'fog':
      return 0.94;
    default:
      return 1;
  }
}

export function weatherDrivingNote(w: WeatherNow | null): string {
  if (!w) return 'Dry roads · full grip';
  switch (w.condition) {
    case 'snow':
      return 'Snow on the road · grip −34%';
    case 'thunder':
      return 'Thunderstorms · wet roads, grip −24%';
    case 'rain':
      return 'Wet roads · grip −18%';
    case 'drizzle':
      return 'Damp roads · grip −10%';
    case 'fog':
      return 'Low visibility · take it steady';
    default:
      return 'Dry roads · full grip';
  }
}

export function estimateWeather(tz: string, lat: number, lon: number): WeatherNow {
  const date = new Date();
  const hourStr = clockInZone(tz, date);
  const hour = parseInt(hourStr.slice(0, 2), 10);
  const isDay = hour >= 7 && hour < 18;
  const month = date.getUTCMonth(); // 0..11
  const absLat = Math.abs(lat);
  const seasonal = Math.cos(((month - 6) / 12) * Math.PI * 2); // +1 in July (N), -1 in Jan (N)
  const hemisphere = lat >= 0 ? 1 : -1;
  const baseTemp = 29 - absLat * 0.36 + (absLat > 23 ? seasonal * hemisphere * 9 : seasonal * 1.5);
  const tempC = Math.round((baseTemp - (isDay ? 0 : 3)) * 10) / 10;
  let condition: Condition = 'clear';
  const seed = Math.abs(Math.round(lat * 13 + lon * 7 + month * 3 + date.getUTCDate()));
  if (absLat > 55 && (month <= 1 || month >= 10)) condition = seed % 3 === 0 ? 'snow' : 'overcast';
  else if (absLat < 15) condition = seed % 4 === 0 ? 'thunder' : seed % 2 === 0 ? 'partly' : 'overcast';
  else if (absLat > 45) condition = ['overcast', 'partly', 'drizzle', 'clear'][seed % 4] as Condition;
  else condition = ['clear', 'partly', 'overcast'][seed % 3] as Condition;
  const precip = condition === 'snow' ? 1.2 : condition === 'thunder' ? 4 : condition === 'drizzle' ? 0.3 : condition === 'overcast' ? 0 : 0;
  const surface = condition === 'snow' ? 'snowy' : ['drizzle', 'thunder'].includes(condition) ? 'wet' : 'dry';
  return {
    tempC,
    feelsC: tempC,
    condition,
    label: conditionLabel(condition),
    precip,
    windKmh: 8 + (seed % 18),
    isDay,
    code: 0,
    localTime: '',
    timezone: tz || 'UTC',
    source: 'estimate',
    surface,
  };
}

interface OpenMeteoCurrent {
  time?: string;
  temperature_2m?: number;
  apparent_temperature?: number;
  precipitation?: number;
  rain?: number;
  showers?: number;
  snowfall?: number;
  weather_code?: number;
  wind_speed_10m?: number;
  is_day?: number;
}
interface OpenMeteoResponse {
  timezone?: string;
  utc_offset_seconds?: number;
  current?: OpenMeteoCurrent;
}

function fromOpenMeteo(res: OpenMeteoResponse): WeatherNow {
  const c = res.current || {};
  const code = Number(c.weather_code ?? 0);
  const condition = conditionFromWmo(code);
  const precip = Number(c.precipitation ?? 0) + Number(c.snowfall ?? 0);
  const tz = res.timezone || 'UTC';
  const surface: WeatherNow['surface'] = condition === 'snow' ? 'snowy' : ['drizzle', 'rain', 'thunder'].includes(condition) || precip > 0.05 ? 'wet' : 'dry';
  return {
    tempC: Math.round(Number(c.temperature_2m ?? 0) * 10) / 10,
    feelsC: Math.round(Number(c.apparent_temperature ?? c.temperature_2m ?? 0) * 10) / 10,
    condition,
    label: WMO_LABEL[code] || conditionLabel(condition),
    precip: Math.round(precip * 10) / 10,
    windKmh: Math.round(Number(c.wind_speed_10m ?? 0)),
    isDay: Number(c.is_day ?? 1) === 1,
    code,
    localTime: c.time || '',
    timezone: tz,
    source: 'live',
    surface,
  };
}

const WX_CACHE_KEY = 'worlddrive.weather.v1';
const WX_TTL = 10 * 60 * 1000;

function readCache(): Record<string, { t: number; w: WeatherNow }> {
  try {
    return JSON.parse(sessionStorage.getItem(WX_CACHE_KEY) || '{}');
  } catch {
    return {};
  }
}
function writeCache(c: Record<string, { t: number; w: WeatherNow }>) {
  try {
    sessionStorage.setItem(WX_CACHE_KEY, JSON.stringify(c));
  } catch {
    /* ignore quota */
  }
}

/**
 * Fetch live weather for one or many places from Open-Meteo (no API key, CORS enabled).
 * Results are cached for 10 minutes. Falls back to a clearly-labelled offline estimate.
 */
export async function fetchWeather(places: { key: string; lat: number; lon: number; tz?: string }[]): Promise<Record<string, WeatherNow>> {
  const now = Date.now();
  const cache = readCache();
  const out: Record<string, WeatherNow> = {};
  const need: typeof places = [];
  for (const p of places) {
    const c = cache[p.key];
    if (c && now - c.t < WX_TTL) out[p.key] = c.w;
    else need.push(p);
  }
  if (need.length) {
    try {
      const lats = need.map((p) => p.lat.toFixed(4)).join(',');
      const lons = need.map((p) => p.lon.toFixed(4)).join(',');
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,apparent_temperature,precipitation,rain,showers,snowfall,weather_code,cloud_cover,wind_speed_10m,is_day&timezone=auto&wind_speed_unit=kmh`;
      const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
      if (!res.ok) throw new Error(`Weather HTTP ${res.status}`);
      const json = await res.json();
      const arr: OpenMeteoResponse[] = Array.isArray(json) ? json : [json];
      need.forEach((p, i) => {
        if (arr[i]?.current) {
          const w = fromOpenMeteo(arr[i]);
          out[p.key] = w;
          cache[p.key] = { t: now, w };
        } else {
          out[p.key] = { ...estimateWeather(p.tz || 'UTC', p.lat, p.lon), timezone: p.tz || 'UTC' };
        }
      });
      writeCache(cache);
    } catch {
      for (const p of need) out[p.key] = { ...estimateWeather(p.tz || 'UTC', p.lat, p.lon), timezone: p.tz || 'UTC' };
    }
  }
  return out;
}

export function deriveLocalClock(w: WeatherNow | null, tz: string): string {
  return clockInZone(w?.source === 'live' ? w.timezone || tz : tz);
}
