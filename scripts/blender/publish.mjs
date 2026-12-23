// publish.mjs <place>: checks the finished models and writes public/data/blender/<place>/index.json, which the game reads.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
const id = process.argv[2] ?? 'bonita-springs', D = `public/data/blender/${id}`, S = 'scripts/blender/sites', raw = JSON.parse(readFileSync(`public/data/cities/${id}.json`, 'utf8'));
const json = (f) => JSON.parse(readFileSync(f, 'utf8')), key = (p) => `${p[0]},${p[1]},${p[2]},${p[3]},${p.length}`, problems = [];
const stats = (f) => { const b = readFileSync(f), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()); let t = 0; for (const m of j.meshes ?? []) for (const p of m.primitives) t += (p.indices != null ? j.accessors[p.indices].count : j.accessors[p.attributes.POSITION].count) / 3; return { MB: +(b.length / 1e6).toFixed(2), tris: Math.round(t), mats: j.materials?.length ?? 0, inst: (j.nodes ?? []).filter((n) => /^inst:/.test(n.name)).length }; };
const centre = (p) => { let a = 0, x = 0, y = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length, c = p[i] * p[j + 1] - p[j] * p[i + 1]; a += c; x += (p[i] + p[j]) * c; y += (p[i + 1] + p[j + 1]) * c; } return a ? [x / 3 / a, y / 3 / a] : [p[0], p[1]]; };
const sites = [];
for (const s of readdirSync(S)) {
  if (!existsSync(`${S}/${s}/site.json`) || !existsSync(`${D}/${s}.glb`)) { problems.push(`${s}: not finished`); continue; }
  const j = json(`${S}/${s}/site.json`), st = stats(`${D}/${s}.glb`); console.log(s.padEnd(16), JSON.stringify(st), 'boxes', j.boxes.length);
  if (st.MB > (j.maxMB ?? 4) || st.tris > (j.maxTris ?? 130000)) problems.push(`${s}: over budget`);
  // A box over a carriageway would hide lane furniture and lay a car park across the road.
  for (const b of j.boxes) for (const r of raw.roads) for (let i = 2; i < r.p.length; i += 2) { const [ax, az, bx, bz] = r.p.slice(i - 2, i + 2), n = Math.ceil(Math.hypot(bx - ax, bz - az)) || 1; let hit = 0; for (let k = 0; k <= n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n, dx = Math.max(b[0] - x, 0, x - b[2]), dz = Math.max(b[1] - z, 0, z - b[3]); if (Math.hypot(dx, dz) < r.w / 2 - 0.4) hit++; } if (hit > 3) problems.push(`${s}: box ${b} covers ${hit} m of ${raw.roadNames[r.n] ?? 'a side road'} near ${ax},${az}`); }
  sites.push({ id: s, at: j.at, boxes: j.boxes });
}
const out = { sites };
if (existsSync(`${D}/town/index.json`)) {
  const t = json(`${D}/town/index.json`), tiles = {}; let n = 0, tris = 0, bytes = 0;
  for (const [k, list] of Object.entries(t.tiles)) {
    const f = `${D}/town/${k}.glb`; if (!existsSync(f)) { problems.push(`town ${k} missing`); continue; }
    const st = stats(f); tris += st.tris; bytes += statSync(f).size;
    tiles[k] = list.filter((i) => { const [x, z] = centre(raw.buildings[i].p); return !sites.some((s) => s.boxes.some((b) => x > b[0] && x < b[2] && z > b[1] && z < b[3])); }).map((i) => key(raw.buildings[i].p)); n += tiles[k].length;
  }
  out.town = { size: t.size, tiles, cages: t.cages !== false }; console.log(`town ${Object.keys(tiles).length} tiles, ${n} buildings, ${tris} triangles, ${(bytes / 1e6).toFixed(1)} MB`);
}
writeFileSync(`${D}/index.json`, JSON.stringify(out));
const places = readdirSync('public/data/blender').filter((p) => existsSync(`public/data/blender/${p}/index.json`)); writeFileSync('public/data/blender/index.json', JSON.stringify(places));
console.log(problems.length ? 'PROBLEMS\n' + problems.join('\n') : 'ok'); process.exit(problems.length ? 1 : 0);
