#!/usr/bin/env node
/**
 * WorldDrive real-city data builder.
 * Pulls streets, buildings, parks, water and landmarks from OpenStreetMap via the Overpass API,
 * projects them into compact local-metre game coordinates and writes public/data/cities/<id>.json.
 *
 * Usage: node scripts/fetch-cities.mjs [--only paris,london] [--skip-buildings] [--cached] [--refresh-detail]
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import polygonClipping from 'polygon-clipping';
import { attachWalks, seaFromCoastline } from './osm-coast.mjs';
import { coverage, parseColour, parseMaterial, parseMinHeight, parseRoof, parseRoofDirection, parseRoofHeight, parseSurface, parseTopHeight, pointInRing } from './osm-detail.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'public', 'data', 'cities');
mkdirSync(OUT_DIR, { recursive: true });

const CITIES = JSON.parse(readFileSync(join(ROOT, 'src', 'data', 'cities.json'), 'utf8'));
const args = process.argv.slice(2);
const onlyArg = args.find((a) => a.startsWith('--only=')) || (args.includes('--only') ? `--only=${args[args.indexOf('--only') + 1]}` : '');
const ONLY = onlyArg ? onlyArg.split('=')[1].split(',').map((s) => s.trim()).filter(Boolean) : null;
const SKIP_BUILDINGS = args.includes('--skip-buildings');
/** Reuse the raw Overpass answers saved by the previous run (scripts/out/raw), to iterate on processing offline. */
const USE_CACHE = args.includes('--cached');
const RAW_DIR = join(ROOT, 'scripts', 'out', 'raw');

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const ROAD_CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'living_street', 'service', 'unclassified', 'link'];
const CLASS_INDEX = Object.fromEntries(ROAD_CLASSES.map((c, i) => [c, i]));
const ROAD_DEFAULTS = [16, 14, 13, 11, 9.5, 7.2, 5.6, 4.4, 6.5, 9.2];
const ROAD_LIMITS = [
  [10, 30], [9, 26], [8, 24], [7, 20], [6, 17], [4.8, 13], [4, 9.5], [3.2, 8], [4.5, 11], [5, 16],
];
// Area kinds: 0 grass, 1 forest, 2 park, 3 garden, 4 pitch, 5 sand, 6 cemetery, 7 plaza, 8 water
const AREA = { grass: 0, forest: 1, park: 2, garden: 3, pitch: 4, sand: 5, cemetery: 6, plaza: 7, water: 8, parking: 9 };
const ROAD_FILTER = '^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|road)$';
const SKIP_SERVICE = new Set(['parking_aisle', 'driveway', 'drive-through', 'emergency_access']);

/** Half-extent in metres of the far aerial photograph, and of the sea drawn around a coastal place. */
const FAR = 7400;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function project(lat, lon, lat0, lon0) {
  const x = (lon - lon0) * 111320 * Math.cos((lat0 * Math.PI) / 180);
  const y = (lat0 - lat) * 110540;
  return [round1(x), round1(y)];
}

/* ------------------------------ Overpass ------------------------------ */

async function overpass(query, label, timeoutMs = 210000) {
  let lastErr = '';
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < ENDPOINTS.length; i++) {
      const ep = ENDPOINTS[i];
      const t0 = Date.now();
      try {
        const res = await fetch(ep, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': 'WorldDriveGame/1.0 (open-source browser driving game; data prefetch)',
          },
          body: new URLSearchParams({ data: query }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        const text = await res.text();
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 80).replace(/\s+/g, ' ')}`);
        let data;
        try {
          data = JSON.parse(text);
        } catch {
          throw new Error('non-JSON response: ' + text.slice(0, 80).replace(/\s+/g, ' '));
        }
        if (data.remark && /runtime error|timed out|out of memory/i.test(data.remark)) {
          throw new Error('Overpass remark: ' + data.remark);
        }
        console.log(`    · ${label} via ${new URL(ep).hostname}: ${data.elements?.length ?? 0} elements in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
        return data;
      } catch (e) {
        lastErr = `${new URL(ep).hostname}: ${e.message}`;
        console.log(`    ! ${label} failed (${lastErr})`);
        await sleep(1500);
      }
    }
    await sleep(4000 * (round + 1));
  }
  throw new Error(`Overpass failed for ${label}: ${lastErr}`);
}

/* --------------------------- Geometry helpers --------------------------- */

/** Simplify a line but never drop the points where keep(x, y) holds, such as junctions shared with other streets. */
function simplifyKeeping(points, tol, keep) {
  const out = [];
  let from = 0;
  for (let i = 1; i < points.length; i++) {
    if (i < points.length - 1 && !keep(points[i])) continue;
    out.push(...simplifyOpen(points.slice(from, i + 1), tol).slice(out.length ? 1 : 0));
    from = i;
  }
  return out.length ? out : points;
}

function simplifyOpen(points, tol) {
  if (points.length <= 2) return points;
  const sqTol = tol * tol;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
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
    if (maxD > sqTol && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function ringPoints(ring) {
  // Expects closed ring [[x,y],...]; returns open simplified ring.
  let pts = ring.slice();
  if (pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.05) pts.pop();
  return pts;
}

/** Simplify a closed ring while keeping it closed for area checks, returning open vertices. */
function simplifyRing(ring, tol) {
  let pts = ringPoints(ring);
  if (pts.length < 3) return pts;
  // Rotate start to the point farthest from the first to make Douglas-Peucker stable on rings.
  let far = 0, fd = -1;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > fd) { fd = d; far = i; }
  }
  if (far > 0) pts = pts.slice(far).concat(pts.slice(0, far));
  const closed = pts.concat([pts[0].slice()]);
  const simp = simplifyOpen(closed, tol);
  const out = ringPoints(simp);
  return out;
}

function areaOf(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return Math.abs(a) / 2;
}

function centroidOf(ring) {
  let x = 0, y = 0, a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    x += (ring[j][0] + ring[i][0]) * f;
    y += (ring[j][1] + ring[i][1]) * f;
    a += f;
  }
  if (Math.abs(a) < 1e-6) {
    let sx = 0, sy = 0;
    for (const p of ring) { sx += p[0]; sy += p[1]; }
    return [sx / ring.length, sy / ring.length];
  }
  return [x / (3 * a), y / (3 * a)];
}

/** Sutherland–Hodgman clip of a closed/open polygon to [-h,h]². Returns open ring. */
function clipRing(ring, h) {
  let pts = ringPoints(ring);
  const clipEdge = (input, inside, intersect) => {
    const out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i], prev = input[(i + input.length - 1) % input.length];
      const ci = inside(cur), pi = inside(prev);
      if (ci) {
        if (!pi) out.push(intersect(prev, cur));
        out.push(cur);
      } else if (pi) {
        out.push(intersect(prev, cur));
      }
    }
    return out;
  };
  pts = clipEdge(pts, (p) => p[0] >= -h, (a, b) => [-h, (-h - a[0]) / (b[0] - a[0]) * (b[1] - a[1]) + a[1]]);
  if (pts.length < 3) return [];
  pts = clipEdge(pts, (p) => p[0] <= h, (a, b) => [h, (h - a[0]) / (b[0] - a[0]) * (b[1] - a[1]) + a[1]]);
  if (pts.length < 3) return [];
  pts = clipEdge(pts, (p) => p[1] >= -h, (a, b) => [(a[0] + (-h - a[1]) / (b[1] - a[1]) * (b[0] - a[0])), -h]);
  if (pts.length < 3) return [];
  pts = clipEdge(pts, (p) => p[1] <= h, (a, b) => [(a[0] + (h - a[1]) / (b[1] - a[1]) * (b[0] - a[0])), h]);
  return pts.length >= 3 ? pts : [];
}

function flat(ring) {
  const out = [];
  for (const p of ring) out.push(round1(p[0]), round1(p[1]));
  return out;
}

function lineLength(pts) {
  let l = 0;
  for (let i = 2; i < pts.length; i += 2) l += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  return l;
}

/** Trim an open polyline to runs staying within maxR of origin. Returns array of flat point arrays. */
function trimRuns(pts, maxR) {
  const runs = [];
  let cur = [];
  const d = (i) => Math.hypot(pts[i * 2], pts[i * 2 + 1]);
  for (let i = 0; i < pts.length / 2 - 1; i++) {
    const a = i, b = i + 1;
    const da = d(a), db = d(b);
    const ok = da <= maxR || db <= maxR;
    if (ok) {
      if (cur.length === 0) cur.push([pts[a * 2], pts[a * 2 + 1]]);
      cur.push([pts[b * 2], pts[b * 2 + 1]]);
    } else if (cur.length >= 2) {
      runs.push(cur); cur = [];
    } else cur = [];
  }
  if (cur.length >= 2) runs.push(cur);
  // Join consecutive runs that share an endpoint (happens only when an outside segment broke; skip join).
  return runs;
}

function lineToRuns(xy, maxR, simplifyTol = 0, keep = null) {
  const runs = [];
  let cur = [];
  for (let i = 0; i < xy.length; i++) {
    const [x, y] = xy[i];
    const ok = Math.hypot(x, y) <= maxR;
    if (ok) {
      cur.push([x, y]);
    } else {
      // keep the boundary edge connected by including the first outside point then stopping
      if (cur.length >= 1) { cur.push([x, y]); if (cur.length >= 2) runs.push(cur); }
      cur = [];
    }
  }
  if (cur.length >= 2) runs.push(cur);
  const result = [];
  for (let run of runs) {
    if (simplifyTol > 0) run = keep ? simplifyKeeping(run, simplifyTol, keep) : simplifyOpen(run, simplifyTol);
    const f = flat(run);
    if (f.length >= 4 && lineLength(f) >= 3) result.push(f);
  }
  return result;
}

/** Extract polygon rings (outer only) in projected coordinates from an Overpass element with `out geom`. */
function ringsFromElement(el, lat0, lon0, role = 'outer') {
  const projectGeom = (g) => g.map((p) => project(p.lat, p.lon, lat0, lon0));
  if (el.type === 'way' && Array.isArray(el.geometry)) {
    if (role === 'inner') return [];
    const ring = projectGeom(el.geometry);
    if (ring.length < 4) return [];
    return [ring];
  }
  if (el.type === 'relation' && Array.isArray(el.members)) {
    const outers = [];
    const closed = [];
    for (const m of el.members) {
      if (m.type !== 'way' || !Array.isArray(m.geometry) || m.geometry.length < 2) continue;
      // type=building relations also list their parts; those are imported on their own.
      if (m.role === 'part' || (m.role === 'inner') !== (role === 'inner')) continue;
      const g = projectGeom(m.geometry);
      if (g.length >= 4 && Math.hypot(g[0][0] - g[g.length - 1][0], g[0][1] - g[g.length - 1][1]) < 0.8) closed.push(g);
      else outers.push(g);
    }
    const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.2;
    while (outers.length) {
      let chain = outers.shift();
      let changed = true;
      while (changed) {
        changed = false;
        for (let i = 0; i < outers.length; i++) {
          const seg = outers[i];
          const tail = chain[chain.length - 1];
          if (near(tail, seg[0])) { chain = chain.concat(seg.slice(1)); outers.splice(i, 1); changed = true; break; }
          if (near(tail, seg[seg.length - 1])) { chain = chain.concat(seg.slice(0, -1).reverse()); outers.splice(i, 1); changed = true; break; }
          const head = chain[0];
          if (near(head, seg[seg.length - 1])) { chain = seg.slice(0, -1).concat(chain); outers.splice(i, 1); changed = true; break; }
          if (near(head, seg[0])) { chain = seg.slice(1).reverse().concat(chain); outers.splice(i, 1); changed = true; break; }
        }
      }
      if (near(chain[0], chain[chain.length - 1]) && chain.length >= 4) closed.push(chain);
    }
    return closed;
  }
  return [];
}

/** Posted limits in mph, copied from the ways each drawn road was built from. */
function speedLimits(roads, elements, lat, lon) {
  const ways = elements.filter((e) => e.geometry && e.tags?.highway && /^\d+ mph$/.test(e.tags.maxspeed || ''))
    .map((e) => ({ v: parseInt(e.tags.maxspeed), l: e.geometry.map((g) => project(g.lat, g.lon, lat, lon)) }));
  const off = (x, y, l) => { let d = Infinity; for (let i = 0; i + 1 < l.length; i++) { const [ax, ay] = l[i], dx = l[i + 1][0] - ax, dy = l[i + 1][1] - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1); d = Math.min(d, Math.hypot(ax + dx * t - x, ay + dy * t - y)); } return d; };
  let n = 0;
  for (const r of roads) {
    delete r.v;
    const votes = new Map();
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const x = (r.p[i] + r.p[i + 2]) / 2, y = (r.p[i + 1] + r.p[i + 3]) / 2, len = Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
      const w = ways.find((e) => off(x, y, e.l) < 1.2);
      votes.set(w?.v ?? 0, (votes.get(w?.v ?? 0) ?? 0) + len);
    }
    const [v] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? [0];
    if (v) { r.v = v; n++; }
  }
  console.log(`    speed limits: ${n} of ${roads.length} roads posted`);
}

/** Road tunnels run below the streets we draw; a passage through a building does not. */
const underground = (t) => !!t.tunnel && !['no', 'building_passage', 'avalanche_protector'].includes(t.tunnel);

/** Cut the islands of a mapped river or lake (inner rings of its relation) out of the water areas they lie in. */
function cutIslands(areas, elements, lat0, lon0, clip) {
  let n = 0;
  for (const el of elements) {
    if (el.type !== 'relation' || el.tags?.natural !== 'water') continue;
    // Smaller ones are mostly bridge piers.
    for (const ring of ringsFromElement(el, lat0, lon0, 'inner')) {
      const hole = simplifyRing(clipRing(ring, clip), 0.8);
      if (hole.length < 3 || areaOf(hole) < 400) continue;
      const pts = flat(hole);
      for (const a of areas) {
        if (a.k !== AREA.water) continue;
        const outer = []; for (let i = 0; i < a.p.length; i += 2) outer.push([a.p[i], a.p[i + 1]]);
        if (hole.filter(([x, y]) => pointInRing(x, y, outer)).length < hole.length * 0.6) continue;
        if (a.i?.some((h) => h[0] === pts[0] && h[1] === pts[1])) continue;
        (a.i ??= []).push(pts); n++;
      }
    }
  }
  if (n) console.log(`    islands: ${n} cut out of the water`);
  return n;
}

/* ------------------------------ Tag parsing ------------------------------ */

function parseMeters(v) {
  if (v == null) return null;
  const s = String(v).replace(',', '.').trim();
  const m = s.match(/(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  let n = parseFloat(m[1]);
  if (/ft|feet|foot|'/.test(s) || (/["″]/.test(s) && !/m\b/.test(s))) n *= 0.3048;
  return Number.isFinite(n) ? n : null;
}

function roadClassOf(tags) {
  const hw = tags.highway;
  if (hw === 'motorway') return 0;
  if (hw === 'trunk') return 1;
  if (hw === 'primary') return 2;
  if (hw === 'secondary') return 3;
  if (hw === 'tertiary') return 4;
  if (hw === 'residential') return 5;
  if (hw === 'living_street') return 6;
  if (hw === 'service') return 7;
  if (hw === 'unclassified' || hw === 'road') return 8;
  if (hw.endsWith('_link')) return 9;
  return -1;
}

function parseWidth(tags, cls) {
  const tagW = parseMeters(tags.width);
  const lanes = parseFloat(tags.lanes);
  let w = null;
  if (tagW != null && tagW > 1.5) w = tagW;
  else if (Number.isFinite(lanes) && lanes > 0) w = lanes * 3.05 + (cls <= 4 ? 1.2 : 0.6);
  if (w == null) w = ROAD_DEFAULTS[cls];
  if (tags.oneway === 'yes' && cls <= 4 && Number.isFinite(lanes) && lanes <= 1) w = Math.max(w * 0.72, ROAD_LIMITS[cls][0]);
  return round1(clamp(w, ROAD_LIMITS[cls][0], ROAD_LIMITS[cls][1]));
}

function parseHeight(tags, seed) {
  let h = parseMeters(tags.height);
  const lv = parseFloat(tags['building:levels']);
  if ((h == null || h <= 0) && Number.isFinite(lv) && lv > 0) h = lv * 3.25 + 1.2;
  if (h == null || h <= 0) {
    const min = parseFloat(tags['building:min_level']);
    const base = { house: 7, detached: 7, residential: 12, apartments: 18, commercial: 16, office: 22, retail: 11, industrial: 9, church: 20, cathedral: 28, hotel: 24, hospital: 22, school: 11, university: 16, government: 18, civic: 15, train_station: 18, transit_station: 16 }[tags.building];
    h = base ?? 8 + (seed % 7);
    if (Number.isFinite(min) && min > 0) h += min * 3;
  }
  return round1(clamp(h, 3, 180));
}

function stripDiacritics(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
function norm(s) {
  return stripDiacritics(String(s || '')).toLowerCase().replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, ' ').trim();
}
function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/* ------------------------------ Query builders ------------------------------ */

function landmarkRegex(landmarks) {
  const names = new Set();
  for (const lm of landmarks) {
    for (const a of [lm.name, lm.local, ...(lm.aka || [])].filter(Boolean)) {
      // strip parenthetical suffixes for matching, still keep originals
      names.add(a);
    }
  }
  return Array.from(names).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/"/g, '.')).join('|'); // a quote would end the query's string
}

function buildQueries(city) {
  const { lat, lon, radius: R, landmarks } = city;
  const around = `around:${R},${lat},${lon}`;
  const rx = landmarkRegex(landmarks);
  const landmarkQ = `[out:json][timeout:90];
(
  nwr(${around})["name"~"^(${rx})$",i];
);
out center tags;`;
  const roadsQ = `[out:json][timeout:150];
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
  const buildingsQ = `[out:json][timeout:240];
(
  way(${around})["building"];
  relation(${around})["building"];
  way(${around})["building:part"];
  relation(${around})["building:part"];
);
out geom;`;
  const greenQ = `[out:json][timeout:150];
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
  // Street objects and named businesses.
  const detailQ = `[out:json][timeout:120];
(
  node(${around})["highway"~"^(traffic_signals|crossing|street_lamp)$"];
  node(${around})["emergency"="fire_hydrant"];
  nwr(${around})["shop"]["name"];
  nwr(${around})["amenity"~"^(restaurant|cafe|bar|pub|fast_food|bank|pharmacy|theatre|cinema)$"]["name"];
);
out center tags;`;
  const dy = FAR / 110540, dx = FAR / (111320 * Math.cos((lat * Math.PI) / 180));
  const box = [lat - dy, lon - dx, lat + dy, lon + dx].map((v) => v.toFixed(5)).join(',');
  const coastQ = `[out:json][timeout:120];
(
  way(${box})["natural"="coastline"];
  way(${around})["highway"~"^(footway|cycleway|path)$"];
  way(${around})["amenity"="parking"];
  way(${around})["highway"="service"]["service"="parking_aisle"];
);
out geom;`;
  return { landmarkQ, roadsQ, buildingsQ, greenQ, detailQ, coastQ };
}

/* --------------------------- Landmark resolution --------------------------- */

function scoreLandmarkCandidate(el, lm) {
  const t = el.tags || {};
  let score = 0;
  const names = new Set([lm.name, lm.local, ...(lm.aka || [])].filter(Boolean).map(norm));
  if (names.has(norm(t.name))) score += 40;
  if (t.railway === 'station' || t.railway === 'subway_entrance' || t.public_transport === 'station') score -= 60;
  if (t.tourism && t.tourism !== 'artwork' && t.tourism !== 'information') score += 25;
  if (t.tourism === 'artwork') score += 2;
  if (t.historic && t.historic !== 'memorial' && t.historic !== 'yes') score += 22;
  if (t.historic === 'memorial') score += 6;
  if (t.amenity && ['theatre', 'place_of_worship', 'townhall', 'marketplace', 'ferry_terminal', 'university'].includes(t.amenity)) score += 20;
  if (t.leisure && ['park', 'garden', 'stadium', 'marina'].includes(t.leisure)) score += 20;
  if (t.man_made === 'bridge' || (t.bridge && t.highway)) score += 30;
  if (t.place === 'square' || t.place === 'neighbourhood') score += 24;
  if (t.natural === 'beach' || t.natural === 'water' || t.tourism === 'hotel') score += 18;
  if (t.building && !t.tourism && !t.historic && !t.amenity && !t.leisure) score += 8;
  if (t.wikidata) score += 6;
  if (t.name && norm(t.name).startsWith(norm(lm.name.split('(')[0]))) score += 8;
  if (el.type === 'node') score -= 1; // slight preference for area features
  return score;
}

function resolveLandmarks(city, data) {
  const lat0 = city.lat, lon0 = city.lon;
  const elements = data.elements || [];
  const out = [];
  for (const lm of city.landmarks) {
    const aliases = new Set([lm.name, lm.local, ...(lm.aka || [])].filter(Boolean).map(norm));
    // allow matching names with parentheticals removed
    const stripped = new Set(Array.from(aliases).map((a) => a.replace(/\([^)]*\)/g, '').trim()));
    const candidates = [];
    for (const el of elements) {
      const t = el.tags || {};
      if (!t.name) continue;
      const n = norm(t.name);
      const match = aliases.has(n) || stripped.has(n) || Array.from(stripped).some((s) => s.length > 5 && n === s);
      if (!match) continue;
      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      if (lat == null || lon == null) continue;
      const [x, y] = project(lat, lon, lat0, lon0);
      if (Math.hypot(x, y) > city.radius * 1.02) continue;
      candidates.push({ el, x, y, score: scoreLandmarkCandidate(el, lm) });
    }
    candidates.sort((a, b) => b.score - a.score);
    if (!candidates.length) {
      console.log(`    ⚠ landmark NOT FOUND in OSM: ${lm.name} (${lm.id}) aliases=${[lm.name, lm.local, ...(lm.aka || [])].join(' | ')}`);
      continue;
    }
    const best = candidates[0];
    const t = best.el.tags || {};
    const kind = t.tourism ? `tourism=${t.tourism}` : t.historic ? `historic=${t.historic}` : t.amenity ? `amenity=${t.amenity}` : t.leisure ? `leisure=${t.leisure}` : t.man_made ? `man_made=${t.man_made}` : t.natural ? `natural=${t.natural}` : t.railway ? `railway=${t.railway}` : t.bridge ? 'bridge' : t.place ? `place=${t.place}` : 'feature';
    console.log(`    ★ ${lm.name} → "${t.name}" [${kind}] (${best.x}, ${best.y}) score=${best.score} alt=${candidates.length - 1}`);
    out.push({ id: lm.id, n: lm.name, l: lm.local, k: lm.kind || kind.replace(/^\w+=/, ''), d: lm.blurb, x: best.x, y: best.y, b: lm.blurb, ...(lm.stop ? { s: project(...lm.stop, city.lat, city.lon).map(round1) } : {}) });
  }
  return out;
}

/* ------------------------------ City processing ------------------------------ */

function processCity(city, raw) {
  const { lat: lat0, lon: lon0, radius: R } = city;
  const CLIP = R + 230;
  const lmNames = new Set();
  for (const lm of city.landmarks) for (const a of [lm.name, lm.local, ...(lm.aka || [])].filter(Boolean)) lmNames.add(norm(a));

  /* ---- Roads, waterways, water, plazas ---- */
  const roadNameMap = new Map();
  const roadNames = [];
  const nameIdx = (name) => {
    if (!name) return -1;
    if (roadNameMap.has(name)) return roadNameMap.get(name);
    const idx = roadNames.length;
    roadNames.push(name);
    roadNameMap.set(name, idx);
    return idx;
  };
  const roads = [];
  const areas = [];
  const waterways = [];

  const addArea = (ring, kind, name, tol, minArea, maxPts = 300) => {
    let clipped = clipRing(ring, CLIP);
    if (clipped.length < 3) return false;
    let simp = simplifyRing(clipped, tol);
    if (simp.length < 3 || simp.length > maxPts) {
      if (simp.length > maxPts) simp = simplifyRing(clipped, tol * 2.5);
    }
    if (simp.length < 3) return false;
    const area = areaOf(simp);
    if (area < minArea) return false;
    const item = { p: flat(simp), k: kind };
    if (name) item.n = name;
    areas.push({ item, area });
    return true;
  };

  // Points used by more than one street are junctions: they must survive simplification or side streets fall off the network.
  const uses = new Map();
  for (const el of raw.roads.elements || []) {
    if (el.type === 'way' && el.tags?.highway) for (const g of el.geometry || []) { const k = project(g.lat, g.lon, lat0, lon0).join(); uses.set(k, (uses.get(k) || 0) + 1); }
  }
  const junction = (p) => uses.get(p.join()) > 1;

  for (const el of raw.roads.elements || []) {
    const t = el.tags || {};
    if (el.type === 'way' && t.highway) {
      const cls = roadClassOf(t);
      if (cls < 0) continue;
      if (t.access === 'no' || t.access === 'private') continue;
      if (underground(t)) continue;
      if (t.highway === 'service' && SKIP_SERVICE.has(t.service)) continue;
      if (t.area === 'yes' && t.highway === 'pedestrian') {
        for (const ring of ringsFromElement(el, lat0, lon0)) addArea(ring, AREA.plaza, t.name, 0.5, 70);
        continue;
      }
      if (!Array.isArray(el.geometry)) continue;
      const xy = el.geometry.map((g) => project(g.lat, g.lon, lat0, lon0));
      if (xy.length < 2) continue;
      if (t.oneway === '-1') xy.reverse(); // one-way against the drawn direction
      let nm = t.name || '';
      if (!nm && cls <= 2 && t.ref) nm = t.ref;
      const n = nameIdx(nm);
      const w = parseWidth(t, cls);
      // Roundabouts run one way round whether or not the map spells it out.
      const o = ['yes', 'true', '1', '-1'].includes(t.oneway) || (/^(roundabout|circular)$/.test(t.junction) && t.oneway !== 'no') ? 1 : 0;
      const runs = lineToRuns(xy, R + 210, 0.35, junction);
      for (const p of runs) {
        if (p.length < 4 || lineLength(p) < 5) continue;
        const road = { c: cls, w, n, o, p };
        const surface = parseSurface(t.surface);
        if (surface != null) road.s = surface;
        if (city.ground && t.bridge && t.bridge !== 'no') road.br = 1;
        const lanes = parseInt(t.lanes, 10);
        if (lanes > 0 && lanes < 10) road.l = lanes;
        roads.push(road);
      }
    } else if (el.type === 'way' && t.waterway) {
      if (!Array.isArray(el.geometry)) continue;
      const xy = el.geometry.map((g) => project(g.lat, g.lon, lat0, lon0));
      let w = { river: 18, canal: 11, stream: 3.5 }[t.waterway] || 4;
      const tw = parseMeters(t.width);
      if (tw != null) w = clamp(tw, 1.5, 45);
      const n = t.name || '';
      for (const p of lineToRuns(xy, R + 200, 1.0)) waterways.push({ p, w: round1(w), ...(n ? { n } : {}) });
    } else if (t.natural === 'water' || t.landuse === 'reservoir' || t.landuse === 'basin') {
      for (const ring of ringsFromElement(el, lat0, lon0)) addArea(ring, AREA.water, t.name, 1.0, 55, 500);
    } else if (t.place === 'square') {
      for (const ring of ringsFromElement(el, lat0, lon0)) addArea(ring, AREA.plaza, t.name, 0.5, 60);
    }
  }

  /* ---- Sea, footpaths and parking lots ---- */
  let walks = [], aisles = [];
  if (city.ground) {
    const els = raw.coast.elements || [];
    const line = (el) => el.geometry.map((g) => project(g.lat, g.lon, lat0, lon0));
    for (const poly of seaFromCoastline(els.filter((e) => e.tags?.natural === 'coastline').map(line), FAR, polygonClipping)) {
      const [outer, ...holes] = poly.map((r) => simplifyRing(r, 0.6)).filter((r) => r.length >= 3);
      if (!outer || areaOf(outer) < 60) continue;
      const item = { p: flat(outer), k: AREA.water };
      const inner = holes.filter((h) => areaOf(h) > 40).map(flat);
      if (inner.length) item.i = inner;
      areas.push({ item, area: 1e9 });
    }
    for (const el of els) {
      const t = el.tags || {};
      if (t.amenity === 'parking' && !['underground', 'multi-storey', 'rooftop'].includes(t.parking)) for (const ring of ringsFromElement(el, lat0, lon0)) addArea(ring, AREA.parking, '', 0.4, 60);
    }
    const paths = els.filter((e) => ['footway', 'cycleway', 'path'].includes(e.tags?.highway) && !['crossing', 'traffic_island', 'access_aisle'].includes(e.tags.footway) && !/^(ground|dirt|sand|grass|unpaved)$/.test(e.tags.surface || ''));
    walks = attachWalks(roads, paths.flatMap((e) => lineToRuns(line(e), R + 200, 0.2).map((p) => ({ p, w: round1(clamp(parseMeters(e.tags.width) || (e.tags.highway === 'footway' ? 1.7 : 2.6), 1.2, 5)) }))));
    aisles = els.filter((e) => e.tags?.service === 'parking_aisle').flatMap((e) => lineToRuns(line(e), R + 200, 0.2));
    for (const r of roads) r.k ??= 0;
    console.log(`    ground: ${walks.length} footpaths, ${aisles.length} parking aisles, ${roads.filter((r) => r.k).length} streets with kerbside pavement`);
  }

  /* ---- Buildings ---- */
  const { buildings: keptBuildings, parts } = processBuildings(raw.buildings.elements || [], { lat0, lon0, R, CLIP, lmNames });

  /* ---- Green areas, plaza & trees ---- */
  for (const el of raw.green.elements || []) {
    const t = el.tags || {};
    if (el.type === 'node') {
      if (t.natural === 'tree') (processCity._trees ||= []).push(el);
      continue;
    }
    let kind = -1, tol = 0.7, minArea = 85, maxPts = 280;
    if (t.leisure === 'park' || t.leisure === 'nature_reserve') { kind = AREA.park; minArea = 90; }
    else if (t.leisure === 'garden') { kind = AREA.garden; minArea = 70; }
    else if (t.leisure === 'pitch' || t.leisure === 'stadium') { kind = AREA.pitch; minArea = 110; tol = 0.4; }
    else if (t.leisure === 'golf_course') { kind = AREA.grass; minArea = 250; }
    else if (t.natural === 'wood' || t.landuse === 'forest') { kind = AREA.forest; minArea = 200; }
    else if (t.landuse === 'cemetery') { kind = AREA.cemetery; minArea = 250; }
    else if (t.natural === 'sand' || t.natural === 'beach') { kind = AREA.sand; minArea = 100; tol = 1.0; }
    else if (t.natural === 'scrub' || t.natural === 'grassland' || ['grass', 'meadow', 'recreation_ground', 'village_green'].includes(t.landuse)) { kind = AREA.grass; minArea = 90; }
    if (kind < 0) continue;
    for (const ring of ringsFromElement(el, lat0, lon0)) addArea(ring, kind, t.name, tol, minArea, maxPts);
  }

  /* ---- Landmarks ---- */
  const landmarks = resolveLandmarks(city, raw.landmarks);

  /* ---- Limit/select areas ---- */
  const waterAreas = areas.filter((a) => a.item.k === AREA.water);
  const landAreas = areas.filter((a) => a.item.k !== AREA.water).sort((a, b) => b.area - a.area).slice(0, 420);
  cutIslands(waterAreas.map((a) => a.item), raw.roads.elements || [], lat0, lon0, CLIP);
  const finalAreas = landAreas.concat(waterAreas.slice(0, city.ground ? 400 : 60))
    .sort((a, b) => a.item.k - b.item.k)
    .map((a) => a.item);

  /* ---- Trees ---- */
  const treeNodes = (raw.green.elements || []).filter((e) => e.type === 'node' && e.tags?.natural === 'tree');
  let trees = [];
  for (const el of treeNodes) {
    const [x, y] = project(el.lat, el.lon, lat0, lon0);
    if (Math.hypot(x, y) <= R * 0.99) trees.push([x, y]);
  }
  if (trees.length > MAX_TREES) {
    const step = trees.length / MAX_TREES;
    trees = Array.from({ length: MAX_TREES }, (_, i) => trees[Math.floor(i * step)]);
  }
  const flatTrees = [];
  for (const [x, y] of trees) flatTrees.push(x, y);

  /* ---- Graph, spawn, connectivity ---- */
  const nodeKey = (x, y) => `${Math.round(x * 10)},${Math.round(y * 10)}`;
  const nodeMap = new Map();
  const nodeOf = (x, y) => {
    const k = nodeKey(x, y);
    let id = nodeMap.get(k);
    if (id == null) { id = nodeMap.size; nodeMap.set(k, id); }
    return id;
  };
  const nodeXY = [];
  for (const r of roads) {
    for (let i = 0; i < r.p.length; i += 2) {
      const k = nodeKey(r.p[i], r.p[i + 1]);
      if (!nodeMap.has(k)) { nodeMap.set(k, nodeXY.length); nodeXY.push([r.p[i], r.p[i + 1]]); }
    }
  }
  const adj = Array.from({ length: nodeXY.length }, () => []);
  let edgeCount = 0;
  for (const r of roads) {
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const a = nodeOf(r.p[i], r.p[i + 1]), b = nodeOf(r.p[i + 2], r.p[i + 3]);
      if (a === b) continue;
      const len = Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
      adj[a].push({ to: b, len, cls: r.c, w: r.w });
      adj[b].push({ to: a, len, cls: r.c, w: r.w });
      edgeCount++;
    }
  }
  const comp = new Int32Array(nodeXY.length).fill(-1);
  let compId = 0;
  const compSizes = [];
  for (let s = 0; s < nodeXY.length; s++) {
    if (comp[s] >= 0) continue;
    let size = 0;
    const stack = [s];
    comp[s] = compId;
    while (stack.length) {
      const u = stack.pop(); size++;
      for (const e of adj[u]) if (comp[e.to] < 0) { comp[e.to] = compId; stack.push(e.to); }
    }
    compSizes.push(size);
    compId++;
  }
  const spawnLatLon = city.spawn || { lat: lat0, lon: lon0 };
  const [sx, sy] = project(spawnLatLon.lat, spawnLatLon.lon, lat0, lon0);
  // Pick a wide, building-free, well-connected node in the largest component near the curated spawn point.
  const bldIndex = keptBuildings.map((b) => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < b.p.length; i += 2) { minX = Math.min(minX, b.p[i]); maxX = Math.max(maxX, b.p[i]); minY = Math.min(minY, b.p[i + 1]); maxY = Math.max(maxY, b.p[i + 1]); }
    return { p: b.p, minX, minY, maxX, maxY };
  });
  const clearance = (x, y) => {
    let min = 1e9;
    for (const b of bldIndex) {
      if (x < b.minX - 8 || x > b.maxX + 8 || y < b.minY - 8 || y > b.maxY + 8) continue;
      let inside = false;
      let dmin = 1e9;
      for (let i = 0, j = b.p.length - 2; i < b.p.length; j = i, i += 2) {
        const x1 = b.p[j], y1 = b.p[j + 1], x2 = b.p[i], y2 = b.p[i + 1];
        if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
        const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy || 1;
        const t = clamp(((x - x1) * dx + (y - y1) * dy) / l2, 0, 1);
        dmin = Math.min(dmin, Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)));
      }
      min = Math.min(min, inside ? 0 : dmin);
      if (min < 1.9) break;
    }
    return min;
  };
  const mainComp = compSizes.indexOf(Math.max(...compSizes));
  let spawnNode = -1, bestSpawnScore = Infinity;
  for (let i = 0; i < nodeXY.length; i++) {
    if (comp[i] !== mainComp || adj[i].length === 0) continue;
    const [x, y] = nodeXY[i];
    const d = Math.hypot(x - sx, y - sy);
    if (d > 320) continue;
    let score = d;
    const widest = adj[i].reduce((a, b) => (b.w > a.w ? b : a));
    if (widest.cls >= 7) score += 75;
    else if (widest.cls === 6) score += 35;
    if (widest.w < 5.5) score += 40;
    else if (widest.w < 7) score += 18;
    else if (widest.w >= 11) score -= 34;
    else if (widest.w >= 9) score -= 18;
    if (adj[i].length < 2) score += 160;
    const clr = clearance(x, y);
    if (clr < 1.9) score += 120;
    else if (clr < 2.6) score += 25;
    if (score < bestSpawnScore) { bestSpawnScore = score; spawnNode = i; }
  }
  if (spawnNode < 0) throw new Error('No suitable spawn road found for ' + city.id);
  const finalComp = mainComp;
  const [spX, spY] = nodeXY[spawnNode];
  let targetDir = null;
  if (spawnLatLon.to) {
    const [tx, ty] = project(spawnLatLon.to[0], spawnLatLon.to[1], lat0, lon0);
    targetDir = Math.atan2(ty - spY, tx - spX);
  }
  let bestEdge = null, bestScore = -Infinity;
  const facing = adj[spawnNode].map((e) => {
    const [ex, ey] = nodeXY[e.to];
    return { e, align: targetDir != null ? Math.cos(Math.atan2(ey - spY, ex - spX) - targetDir) : 1 };
  });
  const edgePool = facing.some((f) => f.align > 0.2) ? facing.filter((f) => f.align > 0.2) : facing;
  for (const f of edgePool) {
    const sc = f.align * 26 + f.e.w * 10 - f.e.cls * 3;
    if (sc > bestScore) { bestScore = sc; bestEdge = f.e; }
  }
  let heading = 0;
  if (bestEdge) {
    const [ex, ey] = nodeXY[bestEdge.to];
    heading = Math.atan2(ey - spY, ex - spX);
  }
  console.log(`    graph: ${nodeXY.length} nodes, ${edgeCount} edges, components=${compSizes.length} (main ${compSizes[finalComp]}), spawn (${spX}, ${spY}) heading ${(heading * 180 / Math.PI).toFixed(0)}°`);

  // Check landmarks against graph
  const nearestInComp = (x, y) => {
    let ni = -1, nd = Infinity;
    for (let i = 0; i < nodeXY.length; i++) {
      if (comp[i] !== finalComp || adj[i].length === 0) continue;
      const d = Math.hypot(nodeXY[i][0] - x, nodeXY[i][1] - y);
      if (d < nd) { nd = d; ni = i; }
    }
    return { ni, nd, p: ni >= 0 ? nodeXY[ni] : null };
  };
  const spawnNear = nearestInComp(spX, spY);
  for (const lm of landmarks) {
    const near = nearestInComp(...(lm.s ?? [lm.x, lm.y]));
    lm.reach = near.nd <= 260;
    if (!lm.reach) console.log(`    ⚠ landmark far from road: ${lm.n} nearest drivable node ${Math.round(near.nd)}m`);
    else if (near.nd > 120) console.log(`    · landmark ${lm.n}: road ${Math.round(near.nd)}m away`);
  }
  // Warn if another large component exists (potential disconnected hotspot)
  const compStats = compSizes.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s).slice(0, 4);
  console.log(`    components: ${compStats.map((c) => c.s).join(', ')}`);

  const stats = {
    roads: roads.length,
    roadKm: round1(roads.reduce((s, r) => s + lineLength(r.p), 0) / 1000),
    buildings: keptBuildings.length,
    parts: parts.length,
    areas: finalAreas.length,
    waterways: waterways.length,
    trees: flatTrees.length / 2,
    landmarks: landmarks.length,
    nodes: nodeXY.length,
    edges: edgeCount,
  };

  const out = {
    id: city.id,
    center: [lat0, lon0],
    radius: R,
    generated: new Date().toISOString(),
    attribution: '© OpenStreetMap contributors (ODbL)',
    roadNames,
    roads,
    buildings: keptBuildings,
    parts,
    ...processStreetObjects(raw.detail?.elements || [], lat0, lon0, R),
    areas: finalAreas,
    waterways,
    pois: [],
    landmarks,
    spawn: { x: spX, y: spY, a: heading },
    trees: flatTrees,
    ...(city.ground ? { walks, aisles } : {}),
    stats,
  };
  return out;
}

/* ------------------------------ Buildings & street objects ------------------------------ */

const MAX_BUILDINGS = 12000;
const MAX_TREES = 6000;
const MAX_CORNERS = 120;

/** Simplify just enough to keep very detailed outlines instead of dropping them. */
function outline(ring, clip) {
  const clipped = clipRing(ring, clip);
  if (clipped.length < 3) return null;
  let tol = 0.22, simp = simplifyRing(clipped, tol);
  while (simp.length > MAX_CORNERS && tol < 4) { tol *= 1.6; simp = simplifyRing(clipped, tol); }
  return simp.length >= 3 && simp.length <= MAX_CORNERS ? simp : null;
}

/** Appearance tags shared by buildings and their parts. */
function appearance(t) {
  const out = {};
  const c = parseColour(t['building:colour'] ?? t['building:color']), rc = parseColour(t['roof:colour'] ?? t['roof:color']);
  const mt = parseMaterial(t['building:material'] ?? t['building:facade:material'] ?? t['building:cladding']), r = parseRoof(t['roof:shape']);
  if (c) out.c = c;
  if (rc) out.rc = rc;
  if (mt != null) out.mt = mt;
  if (r != null) out.r = r;
  const rh = parseRoofHeight(t);
  if (r && rh != null && rh > 0) out.rh = round1(rh);
  const rd = r ? parseRoofDirection(t['roof:direction']) : undefined;
  if (rd != null) out.rd = rd;
  if (r && t['roof:orientation'] === 'across') out.ra = 1;
  return out;
}

function processBuildings(elements, { lat0, lon0, R, CLIP, lmNames }) {
  const buildings = [], parts = [];
  for (const el of elements) {
    const t = el.tags || {};
    const isPart = t['building:part'] && t['building:part'] !== 'no' && !t.building;
    if (!isPart && (!t.building || t.building === 'no')) continue;
    if (t.location === 'underground') continue;
    const isLandmark = !isPart && t.name && lmNames.has(norm(t.name));
    if (!isPart && (t.building === 'roof' || t.building === 'carport') && !isLandmark) continue;
    const seed = hashStr(t.name || `${el.type}${el.id}`);
    const holes = ringsFromElement(el, lat0, lon0, 'inner').map((h) => outline(h, CLIP)).filter((h) => h && areaOf(h) >= 12);
    for (const ring of ringsFromElement(el, lat0, lon0)) {
      const simp = outline(ring, CLIP);
      if (!simp) continue;
      const area = areaOf(simp);
      const tinyKind = ['garage', 'garages', 'shed', 'hut', 'kiosk', 'toilets', 'service'].includes(t.building);
      if (area < (isPart ? 3 : tinyKind && !isLandmark ? 40 : 14)) continue;
      const [cx, cy] = centroidOf(simp);
      const d = Math.hypot(cx, cy);
      if (d > R * 1.03) continue;
      const item = { p: flat(simp), ...appearance(t) };
      const top = parseTopHeight(t), base = parseMinHeight(t);
      if (top != null) item.h = round1(clamp(top, 2.4, 900));
      if (base > 0.4) item.m = round1(base);
      if (item.h != null && base >= item.h - 0.3) continue;
      const inner = holes.filter((h) => pointInRing(h[0][0], h[0][1], simp));
      if (inner.length) item.i = inner.map(flat);
      const rec = { item, d, area, ring: simp, cx, cy, landmark: Boolean(isLandmark), kind: t.building, seed };
      if (isPart) { if (item.h != null) parts.push(rec); continue; }
      const levels = Number(t['building:levels']);
      if (Number.isInteger(levels) && levels > 0 && levels <= 200) item.lv = levels;
      const use = t['building:use'] || t.building;
      if (t.shop || use === 'retail') item.use = 'retail';
      else if (/^(civic|public|government|school|college|university|church|cathedral|hospital|museum|theatre|library|religious)$/.test(use)
        || /^(police|theatre|townhall|courthouse|library|school|place_of_worship)$/.test(t.amenity)
        || t.tourism === 'museum') item.use = 'civic';
      else if (/^(house|residential|apartments|terrace|detached|dormitory|semidetached_house)$/.test(use)) item.use = 'home';
      else if (use === 'hotel' || t.tourism === 'hotel' || /\bhotel\b/i.test(t.name)) item.use = 'hotel';
      else if (use === 'office' || use === 'commercial' || t.office) item.use = 'office';
      if (isLandmark) { item.k = 1; item.n = t.name; }
      // A bridge or overhanging block is scenery you can drive under, never a footprint you crash into.
      if (base >= 3.5 && item.h != null) parts.push(rec); else buildings.push(rec);
    }
  }

  // Unmapped heights follow the mapped neighbours; only fall back to the building type when there are too few.
  const known = buildings.filter((b) => b.item.h != null);
  for (const b of buildings) {
    if (b.item.h != null) continue;
    const near = known.filter((k) => Math.abs(k.cx - b.cx) < 90 && Math.abs(k.cy - b.cy) < 90).map((k) => k.item.h).sort((p, q) => p - q);
    const typed = parseHeight({ building: b.kind }, b.seed);
    const h = near.length >= 4 ? near[near.length >> 1] * (0.88 + (b.seed % 25) / 100) : typed;
    b.item.h = round1(clamp(h, 3.4, b.area < 60 ? 9 : b.area < 200 ? 26 : 45));
  }

  buildings.sort((a, b) => (Number(b.landmark) - Number(a.landmark)) || (a.d - b.d));
  const kept = buildings.slice(0, MAX_BUILDINGS);
  if (buildings.length > MAX_BUILDINGS) console.log(`    ! ${buildings.length - MAX_BUILDINGS} outermost buildings over the cap were dropped`);

  // Attach parts to the outline they sit in. Where parts describe a building, they replace its plain block.
  const byOutline = kept.map(() => []);
  for (const p of parts) {
    let best = -1;
    // A part's centroid can fall in a notch of an L-shaped part, so any corner nudged inwards also counts.
    const probes = [[p.cx, p.cy], ...p.ring.map(([x, y]) => [x + (p.cx - x) * 0.05, y + (p.cy - y) * 0.05])];
    let votes = 0;
    for (let i = 0; i < kept.length; i++) {
      if (Math.abs(kept[i].cx - p.cx) > 260 || Math.abs(kept[i].cy - p.cy) > 260) continue;
      const v = probes.reduce((n, [x, y]) => n + (pointInRing(x, y, kept[i].ring) ? 1 : 0), 0);
      if (v > votes || (v === votes && v > 0 && kept[i].area < kept[best].area)) { votes = v; best = i; }
    }
    if (best >= 0 && votes >= probes.length * 0.4 && !p.kind) { p.item.b = best; byOutline[best].push(p); }
  }
  let replaced = 0;
  kept.forEach((b, i) => {
    if (!byOutline[i].length) return;
    if (coverage(b.ring, byOutline[i].map((p) => p.ring)) >= 0.7) { b.item.o = 1; replaced++; }
  });
  console.log(`    buildings: ${kept.length} footprints, ${known.length} with mapped heights, ${parts.length} parts shaping ${replaced} of them`);
  return { buildings: kept.map((b) => b.item), parts: parts.map((p) => p.item) };
}

/** Mapped signals, crossings, lamps, hydrants and named businesses as flat coordinate lists. */
function processStreetObjects(elements, lat0, lon0, R) {
  const props = { signals: [], crossings: [], lamps: [], hydrants: [] };
  const shopNames = [], shops = [], index = new Map();
  for (const el of elements) {
    const t = el.tags || {}, at = el.center || el;
    if (!Number.isFinite(at.lat)) continue;
    const [x, y] = project(at.lat, at.lon, lat0, lon0);
    if (Math.hypot(x, y) > R) continue;
    if (t.highway === 'traffic_signals') props.signals.push(x, y);
    // A signal that stands on a crossing is tagged as the signal, with the crossing noted on it.
    if (t.highway === 'crossing' || (t.highway === 'traffic_signals' && t.crossing)) {
      const mark = t['crossing:markings'] ?? t.crossing;
      if (mark === 'no' || t.crossing === 'unmarked') continue;
      // 0 = zebra stripes, 1 = two plain lines.
      props.crossings.push(x, y, /^(lines|dashes|dots|surface)$/.test(mark || '') ? 1 : 0);
    } else if (t.highway === 'street_lamp') props.lamps.push(x, y);
    else if (t.emergency === 'fire_hydrant') props.hydrants.push(x, y);
    else if (t.name) {
      const name = String(t.brand && t.brand.length < t.name.length ? t.brand : t.name).trim().slice(0, 28);
      let n = index.get(name);
      if (n == null) { n = shopNames.length; shopNames.push(name); index.set(name, n); }
      shops.push(x, y, n);
    }
  }
  console.log(`    street objects: ${props.signals.length / 2} signals, ${props.crossings.length / 3} crossings, ${props.lamps.length / 2} lamps, ${props.hydrants.length / 2} hydrants, ${shops.length / 3} businesses`);
  return { props, shopNames, shops };
}

/* ---------------------------------- Main ---------------------------------- */

async function fetchCity(city) {
  const t0 = Date.now();
  console.log(`\n━━━ ${city.name}, ${city.country} (${city.id}) r=${city.radius}m ━━━`);
  const q = buildQueries(city);
  if (args.includes('--refresh-detail')) {
    // Upgrade a snapshot in place without rerouting missions or moving the spawn.
    const path = join(OUT_DIR, city.id + '.json');
    const prev = JSON.parse(readFileSync(path, 'utf8'));
    const { lat: lat0, lon: lon0, radius: R } = city;
    if (prev.center[0] !== lat0 || prev.center[1] !== lon0 || prev.radius !== R)
      throw new Error('Map projection changed. Rebuild the entire snapshot.');
    const cache = join(RAW_DIR, city.id + '-detail.json');
    let raw;
    if (USE_CACHE && existsSync(cache)) raw = JSON.parse(readFileSync(cache, 'utf8'));
    else {
      const detail = await overpass(q.detailQ, 'street objects', 150000);
      await sleep(1800);
      const buildings = await overpass(q.buildingsQ, 'buildings', 300000);
      raw = { detail, buildings };
      mkdirSync(RAW_DIR, { recursive: true });
      writeFileSync(cache, JSON.stringify(raw));
    }
    const lmNames = new Set(city.landmarks.flatMap(lm => [lm.name, lm.local, ...(lm.aka || [])]).filter(Boolean).map(norm));
    const { buildings, parts } = processBuildings(raw.buildings.elements, { lat0, lon0, R, CLIP: R + 230, lmNames });
    const street = processStreetObjects(raw.detail.elements, lat0, lon0, R);
    if (buildings.length < .85 * prev.buildings.length || !street.shops.length)
      throw new Error('Incomplete response, keeping existing snapshot');
    const stats = { ...prev.stats, buildings: buildings.length, parts: parts.length };
    return writeOut(city, { ...prev, buildings, parts, ...street, stats, detailGenerated: raw.buildings.osm3s?.timestamp_osm_base }, t0, buildings.length);
  }
  if (args.includes('--tunnels')) {
    // Drop the road tunnels an older snapshot still draws at street level.
    const { lat, lon, radius: R } = city, path = join(OUT_DIR, city.id + '.json'), prev = JSON.parse(readFileSync(path, 'utf8'));
    const { elements } = await overpass(`[out:json][timeout:120];way(around:${R},${lat},${lon})["highway"~"${ROAD_FILTER}"]["tunnel"];out geom;`, 'tunnels', 130000);
    const lines = elements.filter((e) => underground(e.tags)).map((e) => e.geometry.map((g) => project(g.lat, g.lon, lat, lon)));
    const off = (x, y, l) => { let d = Infinity; for (let i = 0; i + 1 < l.length; i++) { const [ax, ay] = l[i], dx = l[i + 1][0] - ax, dy = l[i + 1][1] - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1); d = Math.min(d, Math.hypot(x - ax - dx * t, y - ay - dy * t)); } return d; };
    const isTunnel = (r) => lines.some((l) => { for (let i = 0; i < r.p.length; i += 2) { if (off(r.p[i], r.p[i + 1], l) > 0.6) return false; if (i && off((r.p[i] + r.p[i - 2]) / 2, (r.p[i + 1] + r.p[i - 1]) / 2, l) > 1) return false; } return true; });
    const gone = prev.roads.filter(isTunnel);
    console.log(`    tunnels: ${gone.length} of ${prev.roads.length} roads dropped: ${[...new Set(gone.map((r) => prev.roadNames[r.n]).filter(Boolean))].join(', ')}`);
    if (!gone.length) return prev;
    return writeOut(city, { ...prev, roads: prev.roads.filter((r) => !gone.includes(r)), stats: { ...prev.stats, roads: prev.roads.length - gone.length } }, t0, prev.buildings.length);
  }
  if (args.includes('--speeds')) {
    // Add posted speed limits to an existing snapshot, from the cached map answer where there is one.
    const { lat, lon, radius: R } = city, prev = JSON.parse(readFileSync(join(OUT_DIR, city.id + '.json'), 'utf8')), cache = join(RAW_DIR, city.id + '.json');
    const { elements } = USE_CACHE && existsSync(cache) ? JSON.parse(readFileSync(cache, 'utf8')).roads
      : await overpass(`[out:json][timeout:120];way(around:${R},${lat},${lon})["highway"~"${ROAD_FILTER}"]["maxspeed"];out geom;`, 'speeds', 130000);
    speedLimits(prev.roads, elements, lat, lon);
    return writeOut(city, prev, t0, prev.buildings.length);
  }
  if (args.includes('--water')) {
    // Redraw only the rivers, lakes and their islands in an existing snapshot.
    const { lat, lon, radius: R } = city, path = join(OUT_DIR, city.id + '.json'), prev = JSON.parse(readFileSync(path, 'utf8'));
    if (city.ground) throw new Error('Surveyed places take their water from the lidar pass.');
    const { elements } = await overpass(`[out:json][timeout:120];nwr(around:${R},${lat},${lon})["natural"="water"];out geom;`, 'water', 130000);
    const water = [];
    for (const el of elements) for (const ring of ringsFromElement(el, lat, lon)) {
      const p = simplifyRing(clipRing(ring, R + 230), 1);
      if (p.length < 3 || areaOf(p) < 55) continue;
      water.push({ p: flat(p), k: AREA.water, ...(el.tags.name ? { n: el.tags.name } : {}) });
    }
    if (!water.length) throw new Error('No water in the answer, keeping existing snapshot');
    cutIslands(water, elements, lat, lon, R + 230);
    return writeOut(city, { ...prev, areas: prev.areas.filter((a) => a.k !== AREA.water).concat(water) }, t0, prev.buildings.length);
  }
  const rawPath = join(RAW_DIR, `${city.id}.json`);
  let raw = {};
  if (USE_CACHE && existsSync(rawPath)) {
    raw = JSON.parse(readFileSync(rawPath, 'utf8'));
  } else {
    raw.landmarks = await overpass(q.landmarkQ, 'landmarks', 120000);
    await sleep(900);
    raw.roads = await overpass(q.roadsQ, 'roads/water', 200000);
    await sleep(900);
    raw.green = await overpass(q.greenQ, 'parks/POIs/trees', 200000);
    await sleep(900);
    raw.detail = await overpass(q.detailQ, 'street objects', 150000);
    await sleep(900);
    if (city.ground) { raw.coast = await overpass(q.coastQ, 'coast/paths', 150000); await sleep(900); }
    // A city without buildings is never worth writing: let a failure here keep the previous snapshot.
    raw.buildings = SKIP_BUILDINGS ? { elements: [] } : await overpass(q.buildingsQ, 'buildings', 300000);
    if (!SKIP_BUILDINGS) {
      mkdirSync(RAW_DIR, { recursive: true });
      writeFileSync(rawPath, JSON.stringify(raw));
    }
  }
  if (SKIP_BUILDINGS && args.includes('--keep-buildings') && existsSync(join(OUT_DIR, `${city.id}.json`))) {
    const prev = JSON.parse(readFileSync(join(OUT_DIR, `${city.id}.json`), 'utf8'));
    const out = processCity(city, raw);
    Object.assign(out, { buildings: prev.buildings, parts: prev.parts || [] });
    out.stats.buildings = prev.buildings.length;
    return writeOut(city, out, t0, prev.buildings.length);
  }
  const out = processCity(city, raw);
  speedLimits(out.roads, raw.roads.elements, city.lat, city.lon);
  return writeOut(city, out, t0, out.buildings.length);
}

function writeOut(city, out, t0, buildingCount) {
  const path = join(OUT_DIR, `${city.id}.json`);
  const json = JSON.stringify(out);
  writeFileSync(path, json);
  console.log(`    ✓ ${city.id}.json: ${(json.length / 1024).toFixed(0)} KB · ${out.stats.roads} roads (${out.stats.roadKm} km) · ${buildingCount} buildings + ${out.stats.parts ?? 0} parts · ${out.stats.areas} areas · ${out.stats.trees} trees · ${out.stats.landmarks} landmarks · ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  return out;
}

const targets = CITIES.filter((c) => !ONLY || ONLY.includes(c.id));
const summary = [];
for (const city of targets) {
  try {
    const out = await fetchCity(city);
    summary.push({ id: city.id, ok: true, stats: out.stats, kb: Math.round(JSON.stringify(out).length / 1024) });
  } catch (e) {
    console.error(`✗ ${city.id} FAILED: ${e.message}`);
    summary.push({ id: city.id, ok: false, error: e.message });
  }
  if (!USE_CACHE) await sleep(1500);
}
writeFileSync(join(ROOT, 'scripts', 'out', `fetch-summary-${Date.now()}.json`), JSON.stringify(summary, null, 2));
console.log('\nDONE:', summary.map((s) => `${s.id}:${s.ok ? s.kb + 'KB' : 'FAIL'}`).join(' '));
