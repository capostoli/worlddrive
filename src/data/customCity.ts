import type { CityMeta, RawArea, RawBuilding, RawCityData, RawLandmark, RawRoad } from '../types';

/* =========================================================================
   Live "anywhere on Earth" pipeline: Nominatim geocoding + Overpass API.
   Real OpenStreetMap geometry is fetched and normalised in the browser with
   the same coordinate system and schema as the prefetched city snapshots.
   ========================================================================= */

export interface LiveFetchStatus {
  (label: string, percent: number): void;
}

interface NominatimResult {
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  category?: string;
  type?: string;
  addresstype?: string;
  address?: Record<string, string>;
}

function stripDiacritics(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
function norm(s: string): string {
  return stripDiacritics(String(s || '')).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function slug(s: string): string {
  return stripDiacritics(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'place';
}
function hashStr(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function round1(v: number): number { return Math.round(v * 10) / 10; }
function clamp(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)); }

function roughTimezone(lon: number): string {
  const off = Math.round(lon / 15);
  if (off === 0) return 'UTC';
  // IANA Etc/GMT signs are inverted relative to UTC offset
  return `Etc/GMT${off > 0 ? '-' : '+'}${Math.abs(off)}`;
}

function extractCode(name: string, cc: string): string {
  const clean = stripDiacritics(name).replace(/[^A-Za-z ]/g, '').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0].slice(0, 2) + words[1][0]).toUpperCase();
  if (clean.length >= 3) return clean.slice(0, 3).toUpperCase();
  return (cc || clean + 'XX').toUpperCase().slice(0, 3);
}

/** Geocode a free-text place using OpenStreetMap's Nominatim. */
export async function geocodePlace(query: string): Promise<CityMeta> {
  const q = query.trim();
  if (q.length < 2) throw new Error('Type a city or town name first.');
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=4&accept-language=en&q=${encodeURIComponent(q)}`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  } catch {
    throw new Error('Could not reach the place-name service. Check your connection and try again.');
  }
  if (!res.ok) throw new Error(`The place-name service is busy (HTTP ${res.status}). Try again in a moment.`);
  const list = (await res.json()) as NominatimResult[];
  if (!Array.isArray(list) || !list.length) {
    throw new Error(`No place called “${q}” turned up. Check the spelling or try a nearby larger town.`);
  }
  // Prefer an actual settlement/city over random POIs with the same name
  const preferred = list.find((r) => ['place', 'boundary'].includes(r.category || '') || ['city', 'town', 'village', 'municipality', 'administrative', 'county', 'state', 'country'].includes(r.addresstype || '')) || list[0];
  const lat = parseFloat(preferred.lat), lon = parseFloat(preferred.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('Could not work out where that place is.');
  const addr = preferred.address || {};
  const name = preferred.name || preferred.display_name.split(',')[0].trim();
  const country = addr.country || preferred.display_name.split(',').pop()?.trim() || 'Somewhere on Earth';
  const cc = (addr.country_code || '').toUpperCase();
  return {
    id: `live-${slug(name)}-${Math.round(lat * 100)}-${Math.round(lon * 100)}`,
    name,
    country,
    countryCode: cc,
    continent: addr.continent || '',
    code: extractCode(name, cc),
    lat,
    lon,
    radius: 1300,
    tz: roughTimezone(lon),
    blurb: `A live expedition to ${name}, fetched street by street from OpenStreetMap just for this drive.`,
    landmarks: [],
    custom: true,
    searchQuery: q,
  };
}

/* ---------------------------- Overpass fetch ---------------------------- */

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

interface OsmGeom {
  lat: number;
  lon: number;
}
interface OsmMember {
  type: string;
  role?: string;
  geometry?: OsmGeom[];
}
interface OsmEl {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
  geometry?: OsmGeom[];
  members?: OsmMember[];
}

async function overpassLive(query: string, timeoutMs = 52000): Promise<OsmEl[]> {
  let lastErr = '';
  for (let round = 0; round < 2; round++) {
    for (const ep of OVERPASS_ENDPOINTS) {
      try {
        const res = await fetch(ep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ data: query }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        const text = await res.text();
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        let json: { elements?: OsmEl[]; remark?: string };
        try {
          json = JSON.parse(text);
        } catch {
          throw new Error('Overpass returned a non-JSON response');
        }
        if (json.remark && /runtime error|timed out|out of memory/i.test(json.remark)) throw new Error('Overpass timed out');
        return json.elements || [];
      } catch (e) {
        lastErr = e instanceof Error ? e.message : String(e);
      }
    }
    if (round === 0) await new Promise((r) => setTimeout(r, 900));
  }
  throw new Error(`live Overpass failed (${lastErr})`);
}

/* ---------------------------- Geometry helpers ---------------------------- */

type Pt = [number, number];

function simplifyOpen(points: Pt[], tol: number): Pt[] {
  if (points.length <= 2) return points;
  const sqTol = tol * tol;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = points[a][0], ay = points[a][1], bx = points[b][0], by = points[b][1];
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy || 1e-9;
    let maxD = -1, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = points[i][0] - ax, py = points[i][1] - ay;
      const t = clamp((px * dx + py * dy) / len2, 0, 1);
      const qx = px - t * dx, qy = py - t * dy;
      const d = qx * qx + qy * qy;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > sqTol && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

function simplifyRing(ring: Pt[], tol: number): Pt[] {
  let pts = ring.slice();
  if (pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.05) pts.pop();
  if (pts.length < 3) return pts;
  let far = 0, fd = -1;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > fd) { fd = d; far = i; }
  }
  if (far > 0) pts = pts.slice(far).concat(pts.slice(0, far));
  const simp = simplifyOpen(pts.concat([pts[0]]), tol);
  const out = simp.slice();
  if (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 0.05) out.pop();
  return out;
}

function areaOf(ring: Pt[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return Math.abs(a) / 2;
}
function centroidOf(ring: Pt[]): Pt {
  let x = 0, y = 0, a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    x += (ring[j][0] + ring[i][0]) * f; y += (ring[j][1] + ring[i][1]) * f; a += f;
  }
  if (Math.abs(a) < 1e-6) {
    let sx = 0, sy = 0;
    for (const p of ring) { sx += p[0]; sy += p[1]; }
    return [sx / ring.length, sy / ring.length];
  }
  return [x / (3 * a), y / (3 * a)];
}

function clipRing(ring: Pt[], h: number): Pt[] {
  let pts = ring.slice();
  if (pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.05) pts.pop();
  const clipEdge = (input: Pt[], inside: (p: Pt) => boolean, intersect: (a: Pt, b: Pt) => Pt): Pt[] => {
    const out: Pt[] = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i], prev = input[(i + input.length - 1) % input.length];
      const ci = inside(cur), pi = inside(prev);
      if (ci) { if (!pi) out.push(intersect(prev, cur)); out.push(cur); }
      else if (pi) out.push(intersect(prev, cur));
    }
    return out;
  };
  pts = clipEdge(pts, (p) => p[0] >= -h, (a, b) => [(-h - a[0]) / (b[0] - a[0]) * (b[1] - a[1]) + a[1], -h]);
  if (pts.length < 3) return [];
  pts = clipEdge(pts, (p) => p[0] <= h, (a, b) => [h, (h - a[0]) / (b[0] - a[0]) * (b[1] - a[1]) + a[1]]);
  if (pts.length < 3) return [];
  pts = clipEdge(pts, (p) => p[1] >= -h, (a, b) => [a[0] + (-h - a[1]) / (b[1] - a[1]) * (b[0] - a[0]), -h]);
  if (pts.length < 3) return [];
  pts = clipEdge(pts, (p) => p[1] <= h, (a, b) => [a[0] + (h - a[1]) / (b[1] - a[1]) * (b[0] - a[0]), h]);
  return pts.length >= 3 ? pts : [];
}

function flat(ring: Pt[]): number[] {
  const out: number[] = [];
  for (const p of ring) out.push(round1(p[0]), round1(p[1]));
  return out;
}
function lineLength(pts: number[]): number {
  let l = 0;
  for (let i = 2; i < pts.length; i += 2) l += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  return l;
}
function lineToRuns(xy: Pt[], maxR: number, simplifyTol: number): number[][] {
  const runs: Pt[][] = [];
  let cur: Pt[] = [];
  for (const [x, y] of xy) {
    if (Math.hypot(x, y) <= maxR) cur.push([x, y]);
    else {
      if (cur.length) { cur.push([x, y]); if (cur.length >= 2) runs.push(cur); }
      cur = [];
    }
  }
  if (cur.length >= 2) runs.push(cur);
  const out: number[][] = [];
  for (let run of runs) {
    if (simplifyTol > 0) run = simplifyOpen(run, simplifyTol);
    const f = flat(run);
    if (f.length >= 4 && lineLength(f) >= 3) out.push(f);
  }
  return out;
}

function makeRings(el: OsmEl, project: (lat: number, lon: number) => Pt): Pt[][] {
  if (el.type === 'way' && Array.isArray(el.geometry)) {
    if (el.geometry.length < 4) return [];
    return [el.geometry.map((g) => project(g.lat, g.lon))];
  }
  if (el.type === 'relation' && Array.isArray(el.members)) {
    const open: Pt[][] = [];
    const closed: Pt[][] = [];
    for (const m of el.members) {
      if (m.type !== 'way' || !Array.isArray(m.geometry) || m.geometry.length < 2 || m.role === 'inner') continue;
      const g = m.geometry.map((p) => project(p.lat, p.lon));
      if (g.length >= 4 && Math.hypot(g[0][0] - g[g.length - 1][0], g[0][1] - g[g.length - 1][1]) < 0.9) closed.push(g);
      else open.push(g);
    }
    const near = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.3;
    while (open.length) {
      let chain = open.shift()!;
      let changed = true;
      while (changed) {
        changed = false;
        for (let i = 0; i < open.length; i++) {
          const seg = open[i];
          const tail = chain[chain.length - 1];
          if (near(tail, seg[0])) { chain = chain.concat(seg.slice(1)); open.splice(i, 1); changed = true; break; }
          if (near(tail, seg[seg.length - 1])) { chain = chain.concat(seg.slice(0, -1).reverse()); open.splice(i, 1); changed = true; break; }
          const head = chain[0];
          if (near(head, seg[seg.length - 1])) { chain = seg.slice(0, -1).concat(chain); open.splice(i, 1); changed = true; break; }
          if (near(head, seg[0])) { chain = seg.slice(1).reverse().concat(chain); open.splice(i, 1); changed = true; break; }
        }
      }
      if (near(chain[0], chain[chain.length - 1]) && chain.length >= 4) closed.push(chain);
    }
    return closed;
  }
  return [];
}

/* ---------------------------- Tag parsing ---------------------------- */

const ROAD_DEFAULTS = [16, 14, 13, 11, 9.5, 7.2, 5.6, 4.4, 6.5, 9.2];
const ROAD_LIMITS: [number, number][] = [[10, 30], [9, 26], [8, 24], [7, 20], [6, 17], [4.8, 13], [4, 9.5], [3.2, 8], [4.5, 11], [5, 16]];
const ROAD_FILTER = '^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|road)$';
const SKIP_SERVICE = new Set(['parking_aisle', 'driveway', 'drive-through', 'emergency_access']);
const AREA = { grass: 0, forest: 1, park: 2, garden: 3, pitch: 4, sand: 5, cemetery: 6, plaza: 7, water: 8 };

function parseMeters(v: string | undefined): number | null {
  if (v == null) return null;
  const s = String(v).replace(',', '.').trim();
  const m = s.match(/(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  let n = parseFloat(m[1]);
  if (/ft|feet|foot|'/.test(s) || (/["″]/.test(s) && !/m\b/.test(s))) n *= 0.3048;
  return Number.isFinite(n) ? n : null;
}
function roadClassOf(hw: string): number {
  switch (hw) {
    case 'motorway': return 0; case 'trunk': return 1; case 'primary': return 2; case 'secondary': return 3; case 'tertiary': return 4;
    case 'residential': return 5; case 'living_street': return 6; case 'service': return 7; case 'unclassified': case 'road': return 8;
    default: return hw.endsWith('_link') ? 9 : -1;
  }
}
function parseWidth(t: Record<string, string>, cls: number): number {
  const tw = parseMeters(t.width);
  const lanes = parseFloat(t.lanes);
  let w: number | null = tw != null && tw > 1.5 ? tw : Number.isFinite(lanes) && lanes > 0 ? lanes * 3.05 + (cls <= 4 ? 1.2 : 0.6) : null;
  if (w == null) w = ROAD_DEFAULTS[cls];
  return round1(clamp(w, ROAD_LIMITS[cls][0], ROAD_LIMITS[cls][1]));
}
function parseHeight(t: Record<string, string>, seed: number): number {
  let h = parseMeters(t.height);
  const lv = parseFloat(t['building:levels']);
  if ((h == null || h <= 0) && Number.isFinite(lv) && lv > 0) h = lv * 3.25 + 1.2;
  if (h == null || h <= 0) h = 8 + (seed % 7);
  return round1(clamp(h, 3, 120));
}

/* ---------------------------- Landmark picker ---------------------------- */

function landmarkKind(t: Record<string, string>): string {
  if (t.tourism) return t.tourism;
  if (t.historic) return t.historic;
  if (t.amenity) return t.amenity;
  if (t.leisure) return t.leisure;
  return 'attraction';
}
function landmarkBlurb(kind: string, name: string): string {
  const map: Record<string, string> = {
    attraction: `${name} is one of the city's signature sights, pulled live from OpenStreetMap.`,
    museum: `A real museum stop, fetched live from OpenStreetMap for today's route.`,
    viewpoint: `A local viewpoint with a story to tell — and a postcard to deliver.`,
    gallery: `One of the city's galleries, straight from OpenStreetMap.`,
    monument: `A monument worth a detour, mapped by OpenStreetMap contributors.`,
    memorial: `A place of remembrance on the live map of the city.`,
    castle: `A castle stop with centuries behind it, pulled live from OpenStreetMap.`,
    fort: `A fortress stop, fetched live from OpenStreetMap.`,
    theatre: `One of the city's stages — drop off the postcard at the stage door.`,
    place_of_worship: `A landmark place of worship on the city's real street map.`,
    park: `A green lung in the middle of town, pulled live from OpenStreetMap.`,
    garden: `A garden worth lingering in — postcard first, picnic second.`,
  };
  return map[kind] || `${name} is a real landmark, fetched live from OpenStreetMap.`;
}

function elementCenter(el: OsmEl): { lat: number; lon: number } | null {
  if (el.lat != null && el.lon != null) return { lat: el.lat, lon: el.lon };
  if (el.center) return el.center;
  // average geometry for plain ways (parks, squares) that lack `out center`
  if (el.type === 'way' && Array.isArray(el.geometry) && el.geometry.length) {
    // ring centroid is more accurate than vertex average
    const g = el.geometry;
    let a = 0, cx = 0, cy = 0;
    for (let i = 0, j = g.length - 1; i < g.length; j = i++) {
      const f = g[j].lon * g[i].lat - g[i].lon * g[j].lat;
      cx += (g[j].lon + g[i].lon) * f; cy += (g[j].lat + g[i].lat) * f; a += f;
    }
    if (Math.abs(a) > 1e-12) return { lat: cy / (3 * a), lon: cx / (3 * a) };
    const mid = g[Math.floor(g.length / 2)];
    return { lat: mid.lat, lon: mid.lon };
  }
  if (el.type === 'relation' && Array.isArray(el.members)) {
    const gs = el.members.filter((m) => m.type === 'way' && m.geometry?.length).flatMap((m) => m.geometry || []);
    if (gs.length) {
      let lat = 0, lon = 0;
      for (const p of gs) { lat += p.lat; lon += p.lon; }
      return { lat: lat / gs.length, lon: lon / gs.length };
    }
  }
  return null;
}

function pickLiveLandmarks(elements: OsmEl[], project: (lat: number, lon: number) => Pt, R: number): RawLandmark[] {
  interface Cand { name: string; x: number; y: number; kind: string; score: number }
  const seen = new Set<string>();
  const cands: Cand[] = [];
  for (const el of elements) {
    const t = el.tags || {};
    if (!t.name) continue;
    const center = elementCenter(el);
    if (!center) continue;
    const { lat: la, lon: lo } = center;
    const [x, y] = project(la, lo);
    const d = Math.hypot(x, y);
    if (d > R * 0.92) continue;
    const name = t.name.trim();
    if (name.length < 3 || name.length > 46) continue;
    if (/^(st\.?|saint)\s/i.test(name) && !/cathedral|basilica|abbey/i.test(name)) continue;
    if (/^(igreja|church|kapelle|chapel|gemeinde|parish|freikirche|pfarr)/i.test(name) && !/cathedral|basilica/i.test(name)) continue;
    if (/station|metro|subway|bus stop|parking|atm|bank|bureau|office|apartments|apartment|hotel|hostel|restaurant|cafe|bar|pub|shop|supermarket|pharmacy|school|kindergarten|clinic|hospital/i.test(name)) continue;
    const key = norm(name);
    if (seen.has(key)) continue;
    seen.add(key);
    let score = 0;
    if (t.wikidata) score += 28;
    if (t.tourism === 'attraction') score += 30;
    else if (t.tourism === 'museum') score += 25;
    else if (t.tourism === 'viewpoint') score += 14;
    else if (t.tourism === 'gallery') score += 10;
    if (t.historic && ['castle', 'fort', 'monument', 'ruins', 'building', 'city_gate', 'archaeological_site'].includes(t.historic)) score += 22;
    if (t.historic === 'memorial') score += 6;
    if (t.amenity === 'theatre') score += 18;
    if (t.amenity === 'place_of_worship' && /cathedral|basilica|abbey|minster|duomo|dom\b/i.test(name)) score += 16;
    else if (t.amenity === 'place_of_worship') score += 3;
    if (t.amenity === 'townhall') score += 12;
    if (t.leisure === 'park' || t.leisure === 'garden') score += 12;
    if (t.place === 'square') score += 17;
    if (d < 150) score -= 10;
    if (d > 1050) score -= 8;
    score += (hashStr(name) % 7);
    if (score < 8) continue;
    cands.push({ name, x: round1(x), y: round1(y), kind: t.place === 'square' ? 'square' : landmarkKind(t), score });
  }
  cands.sort((a, b) => b.score - a.score);
  const picked: Cand[] = [];
  // spread selection: 3 rounds with decreasing min spacing
  for (const minSpace of [360, 250, 120, 0]) {
    for (const c of cands) {
      if (picked.length >= 6) break;
      if (picked.includes(c)) continue;
      if (picked.every((p) => Math.hypot(p.x - c.x, p.y - c.y) >= minSpace)) picked.push(c);
      if (picked.length >= 3 && minSpace === 0) break;
    }
    if (picked.length >= 4) break;
  }
  return picked.slice(0, 6).map((c, i) => ({
    id: `live-lm-${i}-${slug(c.name)}`,
    n: c.name,
    k: c.kind,
    d: landmarkBlurb(c.kind, c.name),
    x: c.x,
    y: c.y,
    b: landmarkBlurb(c.kind, c.name),
  }));
}

/* ---------------------------- Main live fetch ---------------------------- */

export async function fetchLiveCityData(meta: CityMeta, onStatus: LiveFetchStatus): Promise<RawCityData> {
  const { lat: lat0, lon: lon0 } = meta;
  const R = meta.radius || 1300;
  const CLIP = R + 210;
  const around = `around:${R},${lat0},${lon0}`;
  const project = (lat: number, lon: number): Pt => [round1((lon - lon0) * 111320 * Math.cos((lat0 * Math.PI) / 180)), round1((lat0 - lat) * 110540)];

  onStatus(`Scanning the streets of ${meta.name} on OpenStreetMap…`, 12);
  const roadsQ = `[out:json][timeout:50];
(
  way(${around})["highway"~"${ROAD_FILTER}"];
  way(${around})["waterway"~"^(river|canal|stream)$"];
  way(${around})["natural"="water"];
  relation(${around})["natural"="water"];
  way(${around})["landuse"~"^(reservoir|basin)$"];
  relation(${around})["landuse"~"^(reservoir|basin)$"];
  way(${around})["place"="square"];
  way(${around})["highway"="pedestrian"]["area"="yes"];
);
out geom;`;
  const greenQ = `[out:json][timeout:50];
(
  way(${around})["leisure"~"^(park|garden|pitch|stadium|golf_course|nature_reserve)$"];
  relation(${around})["leisure"~"^(park|garden|pitch|stadium|golf_course|nature_reserve)$"];
  way(${around})["landuse"~"^(grass|forest|meadow|recreation_ground|village_green|cemetery)$"];
  relation(${around})["landuse"~"^(grass|forest|meadow|recreation_ground|village_green|cemetery)$"];
  way(${around})["natural"~"^(wood|scrub|grassland|sand|beach)$"];
  relation(${around})["natural"~"^(wood|scrub|grassland|sand|beach)$"];
  node(${around})["natural"="tree"];
);
out geom;`;
  const lmAround = `around:1150,${lat0},${lon0}`;
  const lmQ = `[out:json][timeout:40];
(
  nwr(${lmAround})["tourism"~"^(attraction|museum|viewpoint|gallery)$"]["name"];
  nwr(${lmAround})["historic"~"^(monument|castle|fort|ruins|building|city_gate)$"]["name"];
  nwr(${lmAround})["amenity"~"^(theatre|place_of_worship|townhall)$"]["name"];
);
out center tags;`;
  const buildingsQ = `[out:json][timeout:55];
(
  way(${around})["building"];
  relation(${around})["building"];
);
out geom;`;

  const roadEls = await overpassLive(roadsQ, 55000);
  onStatus('Sketching parks and finding real landmarks for your postcards…', 38);
  const [greenRes, lmRes] = await Promise.allSettled([overpassLive(greenQ, 50000), overpassLive(lmQ, 45000)]);
  const greenEls: OsmEl[] = greenRes.status === 'fulfilled' ? greenRes.value : [];
  const lmEls: OsmEl[] = lmRes.status === 'fulfilled' ? lmRes.value : [];
  onStatus('Mapping buildings from the live map…', 70);
  let buildingEls: OsmEl[] = [];
  try { buildingEls = await overpassLive(buildingsQ, 55000); } catch { buildingEls = []; }

  onStatus('Folding the map into a city you can drive…', 88);

  /* ---- Roads, waterways, water, plazas ---- */
  const roadNames: string[] = [];
  const roadNameMap = new Map<string, number>();
  const nameIdx = (name: string) => {
    if (!name) return -1;
    let idx = roadNameMap.get(name);
    if (idx === undefined) { idx = roadNames.length; roadNames.push(name); roadNameMap.set(name, idx); }
    return idx;
  };
  const roads: RawRoad[] = [];
  const areaList: { item: RawArea; area: number }[] = [];
  const addArea = (ring: Pt[], kind: number, name: string | undefined, tol: number, minArea: number, maxPts = 280) => {
    const clipped = clipRing(ring, CLIP);
    if (clipped.length < 3) return;
    let simp = simplifyRing(clipped, tol);
    if (simp.length > maxPts) simp = simplifyRing(clipped, tol * 2.5);
    if (simp.length < 3) return;
    const area = areaOf(simp);
    if (area < minArea) return;
    const item: RawArea = { p: flat(simp), k: kind };
    if (name) item.n = name;
    areaList.push({ item, area });
  };
  const waterways: RawCityData['waterways'] = [];

  for (const el of roadEls) {
    const t = el.tags || {};
    if (el.type === 'way' && t.highway) {
      const cls = roadClassOf(t.highway);
      if (cls < 0 || t.access === 'no' || t.access === 'private') continue;
      if (t.highway === 'service' && SKIP_SERVICE.has(t.service || '')) continue;
      if (t.area === 'yes' && t.highway === 'pedestrian') {
        for (const ring of makeRings(el, project)) addArea(ring, AREA.plaza, t.name, 0.5, 70);
        continue;
      }
      if (!Array.isArray(el.geometry)) continue;
      const xy = el.geometry.map((g) => project(g.lat, g.lon));
      if (t.oneway === '-1') xy.reverse(); // one-way against the drawn direction
      let nm = t.name || '';
      if (!nm && cls <= 2 && t.ref) nm = t.ref;
      const n = nameIdx(nm);
      const w = parseWidth(t, cls);
      const o: 0 | 1 = ['yes', 'true', '1', '-1'].includes(t.oneway || '') ? 1 : 0;
      for (const p of lineToRuns(xy, R + 195, 0.35)) {
        if (p.length < 4 || lineLength(p) < 5) continue;
        roads.push({ c: cls, w, n, o, p });
      }
    } else if (el.type === 'way' && t.waterway) {
      if (!Array.isArray(el.geometry)) continue;
      const xy = el.geometry.map((g) => project(g.lat, g.lon));
      let w = ({ river: 18, canal: 11, stream: 3.5 } as Record<string, number>)[t.waterway] || 4;
      const tw = parseMeters(t.width);
      if (tw != null) w = clamp(tw, 1.5, 45);
      for (const p of lineToRuns(xy, R + 190, 1.0)) waterways.push({ p, w: round1(w), ...(t.name ? { n: t.name } : {}) });
    } else if (t.natural === 'water' || t.landuse === 'reservoir' || t.landuse === 'basin') {
      for (const ring of makeRings(el, project)) addArea(ring, AREA.water, t.name, 1.0, 55, 420);
    } else if (t.place === 'square' && el.type === 'way') {
      for (const ring of makeRings(el, project)) addArea(ring, AREA.plaza, t.name, 0.5, 60);
    }
  }
  if (roads.length < 12) throw new Error(`OpenStreetMap has too little drivable road data around ${meta.name} to build a route. Try a nearby larger city.`);

  /* ---- Green areas & trees ---- */
  for (const el of greenEls) {
    const t = el.tags || {};
    if (el.type === 'node') continue;
    let kind = -1, tol = 0.7, minArea = 85, maxPts = 260;
    if (t.leisure === 'park' || t.leisure === 'nature_reserve') { kind = AREA.park; minArea = 90; }
    else if (t.leisure === 'garden') { kind = AREA.garden; minArea = 70; }
    else if (t.leisure === 'pitch' || t.leisure === 'stadium') { kind = AREA.pitch; minArea = 110; tol = 0.4; }
    else if (t.leisure === 'golf_course') { kind = AREA.grass; minArea = 250; }
    else if (t.natural === 'wood' || t.landuse === 'forest') { kind = AREA.forest; minArea = 200; }
    else if (t.landuse === 'cemetery') { kind = AREA.cemetery; minArea = 250; }
    else if (t.natural === 'sand' || t.natural === 'beach') { kind = AREA.sand; minArea = 100; tol = 1.0; }
    else if (t.natural === 'scrub' || t.natural === 'grassland' || ['grass', 'meadow', 'recreation_ground', 'village_green'].includes(t.landuse || '')) { kind = AREA.grass; minArea = 90; }
    if (kind < 0) continue;
    for (const ring of makeRings(el, project)) addArea(ring, kind, t.name, tol, minArea, maxPts);
  }
  const waterAreas = areaList.filter((a) => a.item.k === AREA.water);
  const landAreas = areaList.filter((a) => a.item.k !== AREA.water).sort((a, b) => b.area - a.area).slice(0, 380);
  const areas = landAreas.concat(waterAreas.slice(0, 50)).sort((a, b) => a.item.k - b.item.k).map((a) => a.item);

  let treePts: [number, number][] = [];
  for (const el of greenEls) {
    if (el.type !== 'node' || el.tags?.natural !== 'tree' || el.lat == null || el.lon == null) continue;
    const [x, y] = project(el.lat, el.lon);
    if (Math.hypot(x, y) <= R * 0.98) treePts.push([x, y]);
  }
  if (treePts.length > 1100) { const step = treePts.length / 1100; treePts = Array.from({ length: 1100 }, (_, i) => treePts[Math.floor(i * step)]); }
  const trees: number[] = [];
  for (const [x, y] of treePts) trees.push(x, y);

  /* ---- Buildings ---- */
  const buildings: { item: RawBuilding; d: number; area: number }[] = [];
  for (const el of buildingEls) {
    const t = el.tags || {};
    if (!t.building || t.building === 'no' || t.building === 'roof' || t.building === 'carport') continue;
    const seed = hashStr(t.name || `${el.type}${el.id}`);
    for (const ring of makeRings(el, project)) {
      const clipped = clipRing(ring, CLIP);
      if (clipped.length < 3) continue;
      const simp = simplifyRing(clipped, 0.24);
      if (simp.length < 3) continue;
      const area = areaOf(simp);
      const tiny = ['garage', 'garages', 'shed', 'hut', 'kiosk', 'toilets', 'service'].includes(t.building);
      if (area < (tiny ? 85 : 30)) continue;
      const [cx, cy] = centroidOf(simp);
      const d = Math.hypot(cx, cy);
      if (d > R * 1.02) continue;
      const pts = flat(simp);
      if (pts.length > 140) continue;
      const hasHeight = t.height || t['building:levels'];
      const item: RawBuilding = { p: pts, h: hasHeight ? parseHeight(t, seed) : round1(clamp(8 + (seed % 9) + Math.min(area / 250, 8), 7, 26)) };
      buildings.push({ item, d, area });
    }
  }
  buildings.sort((a, b) => a.d - b.d);
  const MAX_B = 2800;
  let kept = buildings.slice(0, MAX_B);
  if (buildings.length > MAX_B) kept = kept.concat(buildings.slice(MAX_B).sort((a, b) => b.area - a.area).slice(0, 200));

  /* ---- Landmarks ---- */
  // Combine proper POIs with named parks/gardens and public squares so a failed POI query never blocks a drive.
  const namedGreens = greenEls.filter((e) => e.type !== 'node' && e.tags && (e.tags.leisure === 'park' || e.tags.leisure === 'garden' || e.tags.landuse === 'cemetery') && e.tags.name);
  const namedSquares = roadEls.filter((e) => e.type === 'way' && e.tags?.place === 'square' && e.tags.name);
  let landmarks = pickLiveLandmarks([...lmEls, ...namedGreens, ...namedSquares], project, R);
  if (landmarks.length < 3) {
    // Relax the score threshold by pulling directly from named squares and parks
    const extras = pickLiveLandmarks([...namedSquares, ...namedGreens], project, R * 1.05);
    const names = new Set(landmarks.map((l) => norm(l.n)));
    for (const e of extras) { if (!names.has(norm(e.n))) { landmarks.push(e); names.add(norm(e.n)); } }
  }
  landmarks = landmarks.slice(0, 6);
  if (!landmarks.length) throw new Error(`No named landmarks turned up around ${meta.name}. Try a nearby larger city.`);

  return {
    id: meta.id,
    center: [lat0, lon0],
    radius: R,
    generated: new Date().toISOString(),
    attribution: '© OpenStreetMap contributors (ODbL)',
    roadNames,
    roads,
    buildings: kept.map((b) => b.item),
    areas,
    waterways,
    pois: [],
    landmarks,
    spawn: { x: 0, y: 0 },
    trees,
    stats: { roads: roads.length, buildings: kept.length, areas: areas.length, trees: trees.length / 2, landmarks: landmarks.length },
  };
}
