// Validates every prefetched city snapshot: schema, drivable spawn, connected routing to three landmarks, compact size.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const meta = JSON.parse(readFileSync(join(ROOT, 'src/data/cities.json'), 'utf8')).filter((c) => !c.pending);
const dir = join(ROOT, 'public/data/cities');
let fail = 0;

// Load the game's own world builder, so routes are checked with exactly the graph players drive on.
globalThis.Path2D ??= class { moveTo() {} lineTo() {} closePath() {} rect() {} arc() {} addPath() {} };
const vite = await createServer({
  root: ROOT, configFile: false, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
});
const { CityWorld } = await vite.ssrLoadModule('/src/game/world.ts');
/** Every mission leg must be drivable without going the wrong way up a one-way street. */
function wrongWayLegs(raw) {
  const world = new CityWorld(raw);
  const bad = [];
  let from = world.spawnNode;
  for (const stop of world.missions) {
    if (!world.findRoute(from, stop.node)) bad.push(`no legal route to ${stop.name}`);
    from = stop.node;
  }
  return bad;
}

function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const files = new Set(readdirSync(dir));
for (const m of meta) {
  const file = `${m.id}.json`;
  if (!files.has(file)) { console.log(`✗ ${m.id}: missing data file`); fail++; continue; }
  const raw = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const sizeKb = Math.round(statSync(join(dir, file)).size / 1024);
  const errs = [];
  if (!raw.roads?.length) errs.push('no roads');
  if (raw.landmarks?.length !== 3) errs.push(`expected 3 landmarks, got ${raw.landmarks?.length}`);
  if (!raw.spawn) errs.push('no spawn');

  // graph
  const key = (x, y) => `${Math.round(x * 10)},${Math.round(y * 10)}`;
  const nmap = new Map(); const xy = [];
  const nid = (x, y) => { const k = key(x, y); let i = nmap.get(k); if (i == null) { i = xy.length; nmap.set(k, i); xy.push([x, y]); } return i; };
  for (const r of raw.roads) for (let i = 0; i < r.p.length; i += 2) nid(r.p[i], r.p[i + 1]);
  const adj = Array.from({ length: xy.length }, () => []);
  for (const r of raw.roads) for (let i = 0; i + 3 < r.p.length; i += 2) {
    const a = nid(r.p[i], r.p[i + 1]), b = nid(r.p[i + 2], r.p[i + 3]);
    if (a !== b) { adj[a].push({ to: b, cls: r.c, w: r.w }); adj[b].push({ to: a, cls: r.c, w: r.w }); }
  }
  const comp = new Int32Array(xy.length).fill(-1); let cid = 0; const sizes = [];
  for (let s = 0; s < xy.length; s++) { if (comp[s] >= 0) continue; let n = 0; const st = [s]; comp[s] = cid; while (st.length) { const u = st.pop(); n++; for (const e of adj[u]) if (comp[e.to] < 0) { comp[e.to] = cid; st.push(e.to); } } sizes.push(n); cid++; }
  const main = sizes.indexOf(Math.max(...sizes));
  const spawnNode = nmap.get(key(raw.spawn.x, raw.spawn.y));
  if (spawnNode == null) errs.push('spawn not on a road node');
  else {
    if (spawnNode !== undefined && comp[spawnNode] !== main) errs.push('spawn not in main component');
    const inside = raw.buildings.some((b) => pointInPoly(raw.spawn.x, raw.spawn.y, b.p));
    if (inside) errs.push('spawn inside a building');
    const widest = Math.max(0, ...adj[spawnNode].map((e) => e.w));
    if (widest < 4.4) errs.push(`spawn on tiny road (${widest}m)`);
  }
  const reach = [];
  for (const lm of raw.landmarks || []) {
    if (lm.reach === false) { errs.push(`landmark ${lm.n} flagged unreachable`); reach.push(-1); continue; }
    // Some landmarks lie behind private roads and are visited from a stop of their own.
    const [px, py] = lm.s ?? [lm.x, lm.y];
    if (Math.hypot(px - lm.x, py - lm.y) > 700) errs.push(`stop for ${lm.n} too far from it`);
    let nd = Infinity;
    for (let i = 0; i < xy.length; i++) if (comp[i] === main) nd = Math.min(nd, Math.hypot(xy[i][0] - px, xy[i][1] - py));
    reach.push(Math.round(nd));
    if (nd > 300) errs.push(`landmark ${lm.n} ${Math.round(nd)}m from road`);
  }
  // landmarks inside radius
  for (const lm of raw.landmarks || []) if (Math.hypot(lm.x, lm.y) > raw.radius) errs.push(`landmark ${lm.n} outside radius`);
  errs.push(...wrongWayLegs(raw));
  // roads/buildings sizes
  // The rural zip codes of Lee County really have fewer buildings than a city centre.
  // FGCU is a campus in the woods: 153 buildings on the map in all.
  if (raw.buildings.length < (m.id === 'fgcu' ? 120 : m.zip ? 250 : 500)) errs.push(`few buildings (${raw.buildings.length})`);
  if (raw.roads.length < (m.ground ? 40 : 100)) errs.push(`few roads (${raw.roads.length})`);
  if (m.ground) {
    // Surveyed places: every photograph and per-point measurement the game will ask for must be there.
    const g = join(ROOT, 'public/data/ground');
    const need = [`${m.id}-near.webp`, `${m.id}-far.webp`, `${m.id}-veg.webp`, ...(raw.ground?.tiles?.have ?? []).map((k) => join(m.id, `${k}.webp`))];
    const missing = need.filter((f) => !existsSync(join(g, f)));
    if (missing.length) errs.push(`${missing.length} ground photographs missing (${missing[0]})`);
    if (raw.treeH?.length !== raw.trees.length / 2) errs.push('trees without a measured height');
    if (raw.roads.some((r) => r.z && r.z.length !== r.p.length / 2)) errs.push('deck heights out of step with the road');
    if (!raw.ground?.tiles) errs.push('no lidar pass yet');
  }
  if (errs.length) { fail++; console.log(`✗ ${m.id.padEnd(11)} ${sizeKb}KB — ${errs.join('; ')}`); }
  else console.log(`✓ ${m.id.padEnd(11)} ${String(sizeKb).padStart(4)}KB · ${raw.roads.length} roads · ${raw.buildings.length} buildings · ${raw.areas.length} areas · landmarks: ${raw.landmarks.map((l, i) => `${l.n} (${reach[i]}m)`).join(', ')}`);
}
const extra = [...files].filter((f) => !meta.some((m) => `${m.id}.json` === f));
if (extra.length) console.log('extra files:', extra.join(', '));
await vite.close();
if (fail) { console.error(`\n${fail} city snapshot(s) failed validation`); process.exit(1); }
console.log(`\nAll ${meta.length} city snapshots valid.`);
