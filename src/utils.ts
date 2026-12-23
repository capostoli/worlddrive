export const TAU = Math.PI * 2;

export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Shortest signed difference from angle a to angle b, in (-PI, PI]. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

export function lerpAngle(a: number, b: number, t: number): number {
  return a + angleDelta(a, b) * t;
}

export function dist(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

/** Frame-rate independent exponential smoothing factor. */
export function damp(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

export function hashString(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic 0..1 pseudo random from integer seeds. */
export function rand(seed: number): number {
  let t = (seed + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

let imperial = false;
export function setImperial(on: boolean): void { imperial = on; }
export const speedUnit = (): string => (imperial ? 'mph' : 'km/h');
export const toSpeed = (kmh: number): number => (imperial ? kmh * 0.621371 : kmh);
export const formatTemp = (c: number): string => (imperial ? `${Math.round(c * 1.8 + 32)}°F` : `${Math.round(c)}°C`);
/** Longer distances as a number and its unit, for the finish card. */
export const toLongDistance = (m: number): [string, string] => (imperial ? [(m / 1609.344).toFixed(2), 'mi'] : [(m / 1000).toFixed(2), 'km']);

export function formatDistance(m: number): string {
  if (imperial) {
    if (m < 304.8) return `${Math.max(0, Math.round((m * 3.28084) / 20) * 20)} ft`;
    return `${(m / 1609.344).toFixed(1)} mi`;
  }
  if (m < 1000) return `${Math.max(0, Math.round(m / 5) * 5)} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

export function normalizeName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, ' ')
    .trim();
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || './';
  return `${base.replace(/\/$/, '')}/${path.replace(/^\//, '')}`;
}

/** "14:32" style local clock for an IANA timezone. */
export function clockInZone(tz: string, date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
  }
}

export function dateInZone(tz: string, date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).format(date);
  } catch {
    return '';
  }
}

export function pad2(n: number): string {
  return String(Math.max(0, Math.round(n))).padStart(2, '0');
}

/** Local equirectangular projection used by both the prefetch script and live city fetches. */
export function project(lat: number, lon: number, lat0: number, lon0: number): [number, number] {
  const x = (lon - lon0) * 111320 * Math.cos((lat0 * Math.PI) / 180);
  const y = (lat0 - lat) * 110540;
  return [x, y];
}

export function unproject(x: number, y: number, lat0: number, lon0: number): [number, number] {
  const lat = lat0 - y / 110540;
  const lon = lon0 + x / (111320 * Math.cos((lat0 * Math.PI) / 180));
  return [lat, lon];
}
