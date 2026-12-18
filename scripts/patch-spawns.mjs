// Re-picks each city's spawn point on a wide, well-connected, building-free street near the curated spawn coordinates.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CITIES = JSON.parse(readFileSync(join(ROOT, 'src/data/cities.json'), 'utf8'));
const CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'living_street', 'service', 'unclassified', 'link'];

function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

for (const city of CITIES) {
  const p = join(ROOT, 'public/data/cities', `${city.id}.json`);
  const raw = JSON.parse(readFileSync(p, 'utf8'));
  const [lat0, lon0] = raw.center;
  const proj = (lat, lon) => [(lon - lon0) * 111320 * Math.cos(lat0 * Math.PI / 180), (lat0 - lat) * 110540];
  const target = proj(city.spawn.lat, city.spawn.lon);
  const to = city.spawn.to ? proj(city.spawn.to[0], city.spawn.to[1]) : null;

  // nodes
  const key = (x, y) => `${Math.round(x * 10)},${Math.round(y * 10)}`;
  const map = new Map(); const xy = [];
  const nid = (x, y) => { const k = key(x, y); let i = map.get(k); if (i == null) { i = xy.length; map.set(k, i); xy.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10]); } return i; };
  for (const r of raw.roads) for (let i = 0; i < r.p.length; i += 2) nid(r.p[i], r.p[i + 1]);
  const adj = Array.from({ length: xy.length }, () => []);
  for (let ri = 0; ri < raw.roads.length; ri++) {
    const r = raw.roads[ri];
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const a = nid(r.p[i], r.p[i + 1]), b = nid(r.p[i + 2], r.p[i + 3]);
      if (a === b) continue;
      const len = Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
      adj[a].push({ to: b, len, cls: r.c, w: r.w, roadName: raw.roadNames[r.n] || '' });
      adj[b].push({ to: a, len, cls: r.c, w: r.w, roadName: raw.roadNames[r.n] || '' });
    }
  }
  // components
  const comp = new Int32Array(xy.length).fill(-1); const sizes = []; let cid = 0;
  for (let s = 0; s < xy.length; s++) { if (comp[s] >= 0) continue; let n = 0; const st = [s]; comp[s] = cid; while (st.length) { const u = st.pop(); n++; for (const e of adj[u]) if (comp[e.to] < 0) { comp[e.to] = cid; st.push(e.to); } } sizes.push(n); cid++; }
  const main = sizes.indexOf(Math.max(...sizes));

  // building polygons for clearance check (bbox prefilter; kept separate so the written JSON stays clean)
  const blds = raw.buildings.map(b => {
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (let i = 0; i < b.p.length; i += 2) { minX = Math.min(minX, b.p[i]); maxX = Math.max(maxX, b.p[i]); minY = Math.min(minY, b.p[i + 1]); maxY = Math.max(maxY, b.p[i + 1]); }
    return { p: b.p, bb: [minX, minY, maxX, maxY] };
  });
  const clearance = (x, y, r) => {
    let min = 1e9;
    for (const b of blds) {
      const [minX, minY, maxX, maxY] = b.bb;
      if (x < minX - 8 || x > maxX + 8 || y < minY - 8 || y > maxY + 8) continue;
      // rough: check point inside or near vertices/edges
      let d = 1e9;
      for (let i = 0, j = b.p.length - 2; i < b.p.length; j = i, i += 2) {
        const x1 = b.p[j], y1 = b.p[j + 1], x2 = b.p[i], y2 = b.p[i + 1];
        const dx = x2 - x1, dy = y2 - y1; const l2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l2));
        d = Math.min(d, Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)));
      }
      if (pointInPoly(x, y, b.p)) d = 0;
      min = Math.min(min, d);
    }
    return min;
  };

  let best = -1, bestScore = Infinity;
  for (let i = 0; i < xy.length; i++) {
    if (comp[i] !== main || adj[i].length === 0) continue;
    const [x, y] = xy[i];
    const d = Math.hypot(x - target[0], y - target[1]);
    if (d > 320) continue;
    let score = d;
    // best road at node
    let widest = adj[i].reduce((a, b) => (b.w > a.w ? b : a));
    if (widest.cls >= 7) score += 75;
    else if (widest.cls === 6) score += 35;
    if (widest.w < 5.5) score += 40;
    else if (widest.w < 7) score += 18;
    else if (widest.w >= 11) score -= 34;
    else if (widest.w >= 9) score -= 18;
    if (adj[i].length < 2) score += 160;
    const clr = clearance(x, y, 2);
    if (clr < 1.9) score += 120;
    else if (clr < 2.6) score += 25;
    if (score < bestScore) { bestScore = score; best = i; }
  }
  if (best < 0) { console.log(city.id, 'NO CANDIDATE'); continue; }
  const [sx, sy] = xy[best];
  // heading: toward curated "to" point if given, else along the widest/best aligned edge
  const dst = to ? Math.atan2(to[1] - sy, to[0] - sx) : (() => { const e = adj[best].reduce((a, b) => (b.w > a.w ? b : a)); return Math.atan2(xy[e.to][1] - sy, xy[e.to][0] - sx); })();
  let bestEdge = null, bs = -Infinity;
  const facing = adj[best].map((e) => ({ e, align: Math.cos(Math.atan2(xy[e.to][1] - sy, xy[e.to][0] - sx) - dst) }));
  const pool = facing.filter((f) => f.align > 0.2);
  for (const f of (pool.length ? pool : facing)) {
    const sc = f.align * 26 + f.e.w * 10 - f.e.cls * 3;
    if (sc > bs) { bs = sc; bestEdge = f.e; }
  }
  const ang = Math.atan2(xy[bestEdge.to][1] - sy, xy[bestEdge.to][0] - sx);
  raw.spawn = { x: sx, y: sy, a: Math.round(ang * 1000) / 1000 };
  writeFileSync(p, JSON.stringify(raw));
  const names = [...new Set(adj[best].map(e => `${e.roadName || '?'}(${CLASSES[e.cls]},${e.w}m)`))].join(' / ');
  console.log(city.id.padEnd(12), '→', CLASSES[bestEdge.cls].padEnd(12), bestEdge.w + 'm', String(bestEdge.roadName || '-').padEnd(26), `movedFromTarget=${Math.hypot(sx - target[0], sy - target[1]).toFixed(0)}m`, '| edges:', names.slice(0, 90));
}
