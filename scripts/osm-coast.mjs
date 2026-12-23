/** Sea polygons from OpenStreetMap coastlines, and footpaths matched to the streets they run along. */

const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.8;

/** Join coastline ways end to start. Direction matters: OSM draws them with the water on the right. */
function chain(lines) {
  const open = lines.map((l) => l.slice()), out = [];
  while (open.length) {
    let cur = open.pop(), grew = true;
    while (grew && !near(cur[0], cur.at(-1))) {
      grew = false;
      for (let i = 0; i < open.length; i++) {
        if (near(cur.at(-1), open[i][0])) { cur = cur.concat(open[i].slice(1)); open.splice(i, 1); grew = true; break; }
        if (near(cur[0], open[i].at(-1))) { cur = open[i].concat(cur.slice(1)); open.splice(i, 1); grew = true; break; }
      }
    }
    out.push(cur);
  }
  return out;
}

/** Pieces of a line inside the square of half-size h, cut exactly at its border. */
function clipLine(line, h) {
  const out = [];
  let cur = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, ay] = line[i], [bx, by] = line[i + 1], dx = bx - ax, dy = by - ay;
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, ax + h], [dx, h - ax], [-dy, ay + h], [dy, h - ay]]) {
      if (p === 0) { if (q < 0) ok = false; continue; }
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    }
    if (!ok || t0 >= t1) { if (cur.length > 1) out.push(cur); cur = []; continue; }
    if (!cur.length || t0 > 0) { if (cur.length > 1) out.push(cur); cur = [[ax + dx * t0, ay + dy * t0]]; }
    cur.push([ax + dx * t1, ay + dy * t1]);
    if (t1 < 1) { out.push(cur); cur = []; }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

const signed = (r) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

/**
 * Sea polygons ([outer, ...islands]) inside the square of half-size h. Coordinates are x east, y south, so
 * "water on the right" makes a sea ring positive in signed area and an island ring negative.
 */
export function seaFromCoastline(lines, h, clipper) {
  const rings = [], cuts = [];
  for (const l of chain(lines)) {
    if (near(l[0], l.at(-1)) && l.every(([x, y]) => Math.abs(x) <= h && Math.abs(y) <= h)) { rings.push(l.slice(0, -1)); continue; }
    cuts.push(...clipLine(l, h));
  }
  // Position along the border, running east on the north side, then clockwise as seen on the map.
  const along = ([x, y]) => (y <= -h + 0.01 ? x + h : x >= h - 0.01 ? 2 * h + y + h : y >= h - 0.01 ? 4 * h + h - x : 6 * h + h - y);
  const corners = [[h, -h], [h, h], [-h, h], [-h, -h]].map((p, i) => ({ s: 2 * h * (i + 1), p }));
  const onEdge = (p) => Math.max(Math.abs(p[0]), Math.abs(p[1])) > h - 0.02;
  const todo = new Set(cuts.filter((c) => onEdge(c[0]) && onEdge(c.at(-1))));
  const starts = [...todo];
  while (todo.size) {
    const first = todo.values().next().value;
    let cur = first;
    const ring = [];
    for (let guard = 0; guard < 500; guard++) {
      ring.push(...cur);
      todo.delete(cur);
      const from = along(cur.at(-1)), ahead = (s) => (s - from + 8 * h) % (8 * h);
      const next = starts.filter((c) => c === first || todo.has(c)).sort((a, b) => ahead(along(a[0])) - ahead(along(b[0])))[0];
      const stop = ahead(along(next[0]));
      for (const c of corners.map((c) => ({ ...c, d: ahead(c.s % (8 * h)) })).filter((c) => c.d < stop).sort((a, b) => a.d - b.d)) ring.push(c.p);
      if (next === first) break;
      cur = next;
    }
    rings.push(ring);
  }
  const seas = rings.filter((r) => signed(r) > 0), islands = rings.filter((r) => signed(r) < 0);
  // Only islands in sight and the shoreline of the whole square: with no crossing line, the sea is everywhere.
  const water = seas.length ? seas : islands.length ? [[[-h, -h], [h, -h], [h, h], [-h, h]]] : [];
  if (!water.length) return [];
  const close = (r) => [[...r, r[0]]];
  const merged = clipper.union(...water.map((r) => [close(r)]));
  return islands.length ? clipper.difference(merged, ...islands.map((r) => [close(r)])) : merged;
}

/**
 * Give each street the kerbside pavement that is really there. A mapped footpath hugging the carriageway becomes
 * that street's pavement (k: bit 1 left, bit 2 right of the point order); everything else stays a path of its own.
 */
export function attachWalks(roads, walks) {
  const CELL = 30, grid = new Map();
  const put = (x, y, v) => { const k = Math.floor(x / CELL) + ',' + Math.floor(y / CELL); (grid.get(k) ?? grid.set(k, []).get(k)).push(v); };
  const step = (p, d, f) => {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], l = Math.hypot(dx, dy), n = Math.max(1, Math.round(l / d));
      if (l > 0.05) for (let k = 0; k < n; k++) f(p[i] + (dx * (k + 0.5)) / n, p[i + 1] + (dy * (k + 0.5)) / n, dx / l, dy / l);
    }
  };
  roads.forEach((r, i) => step(r.p, 6, (x, y, ux, uy) => put(x, y, { i, x, y, ux, uy })));
  const votes = roads.map(() => [0, 0]), total = roads.map((r) => { let n = 0; step(r.p, 6, () => n++); return n || 1; });
  const beside = (x, y, ux, uy) => {
    const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
    let best = null, bd = 4.2;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const s of grid.get(gx + a + ',' + (gy + b)) ?? []) {
      const dx = x - s.x, dy = y - s.y, along = dx * s.ux + dy * s.uy, off = dx * -s.uy + dy * s.ux;
      if (Math.abs(along) > 4 || Math.abs(ux * s.ux + uy * s.uy) < 0.93) continue;
      const gap = Math.abs(off) - roads[s.i].w / 2;
      if (gap > -1.5 && gap < bd) { bd = gap; best = { i: s.i, side: off > 0 ? 1 : 0 }; }
    }
    return best;
  };
  const hits = walks.map((w) => { const h = []; step(w.p, 6, (...a) => { const b = beside(...a); if (b) votes[b.i][b.side]++; h.push(b); }); return h; });
  roads.forEach((r, i) => { r.k = (votes[i][0] > total[i] * 0.4 ? 1 : 0) | (votes[i][1] > total[i] * 0.4 ? 2 : 0); });
  return walks.filter((w, i) => hits[i].filter((b) => b && roads[b.i].k & (b.side ? 2 : 1)).length < hits[i].length * 0.6);
}
