import type { RawCityData, StreetSurvey } from '../types';
import { assetUrl } from '../utils';

/** Street-checked corrections for one place, or null where nobody has looked yet. */
export async function loadStreetSurvey(id: string): Promise<StreetSurvey | null> {
  try {
    const res = await fetch(assetUrl(`data/lee/${id}.json`), { signal: AbortSignal.timeout(15000) });
    return res.ok ? (await res.json()) as StreetSurvey : null;
  } catch (e) {
    console.warn('Street survey unavailable', e);
    return null;
  }
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function inside(x: number, y: number, p: number[]): boolean {
  let c = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
    if ((p[i + 1] > y) !== (p[j + 1] > y) && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
  return c;
}

/** Fold the survey into the map snapshot: closed shops go, new ones arrive, buildings take their real colours. */
export function applyStreetSurvey(raw: RawCityData, s: StreetSurvey): void {
  const [lat0, lon0] = raw.center, kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const local = (at: [number, number]): [number, number] => [(at[1] - lon0) * kx, (lat0 - at[0]) * 110540];
  const names = raw.shopNames ??= [], old = raw.shops ?? [], kept: number[] = [];
  const gone = new Set((s.gone ?? []).map(norm)), fresh = (s.shops ?? []).map((q) => ({ q, at: local(q.at), k: norm(q.n) }));
  for (let i = 0; i + 2 < old.length; i += 3) {
    const k = norm(names[old[i + 2]] ?? '');
    if (gone.has(k) || fresh.some((f) => (f.k === k || norm(f.q.was ?? '') === k) && Math.hypot(f.at[0] - old[i], f.at[1] - old[i + 1]) < 150)) continue;
    kept.push(old[i], old[i + 1], old[i + 2]);
  }
  for (const { q, at } of fresh) {
    let n = names.indexOf(q.n);
    if (n < 0) n = names.push(q.n) - 1;
    q.i = kept.length;
    kept.push(at[0], at[1], n);
  }
  raw.shops = kept;
  for (const p of [...(s.pylons ?? []), ...(s.canopies ?? [])]) [p.x, p.z] = local(p.at);
  for (const { at, ...look } of s.buildings ?? []) {
    const [x, y] = local(at), b = raw.buildings.find((q) => inside(x, y, q.p));
    if (b) Object.assign(b, look, look.c || look.trim || look.mansard || look.front || look.portal || look.mt != null ? { seen: 1 } : null); else console.warn(`Survey: no building at ${at}`);
  }
  if (!raw.parts?.length) for (const at of s.drop ?? []) {
    const [x, y] = local(at), k = raw.buildings.findIndex((q) => inside(x, y, q.p));
    if (k >= 0) raw.buildings.splice(k, 1); else console.warn(`Survey: nothing to drop at ${at}`);
  }
  for (const [name, lat, lon, reach] of s.brick ?? []) {
    const [x, y] = local([lat, lon]);
    let n = 0;
    for (const r of raw.roads) {
      if (raw.roadNames[r.n] !== name) continue;
      const p = r.p, l = p.length;
      if (Math.hypot((p[0] + p[l - 2]) / 2 - x, (p[1] + p[l - 1]) / 2 - y) <= reach) { r.s = 1; n++; }
    }
    if (!n) console.warn(`Survey: no stretch of ${name} within ${reach} m to pave`);
  }
  raw.survey = s;
}
