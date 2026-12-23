import type { CityWorld, Road } from './world';
import { clamp } from '../utils';

export interface CurbSink { pos: number[]; norm: number[]; uv: number[]; col: number[] }

const TOP = 0.165, FOOT = 0.02, STONE = 0.24;
interface Edge { x: number; z: number; nx: number; nz: number; gap: number; /** Surveyed filling. */ fill: string; /** The far side is a turn lane, which lays no kerb of its own. */ whole: boolean }

/**
 * Raised concrete kerbs around the medians of divided roads, with rounded noses at the openings. Narrow medians are
 * concrete all the way across, as traffic separators are in Florida. Each carriageway lays the kerb on its own left.
 */
export function buildMedianKerbs(world: CityWorld, zebras: number[][], out: CurbSink, mulch: Pick<CurbSink, 'pos' | 'norm' | 'uv'>): number {
  let metres = 0;
  for (const r of world.roads) {
    if (!r.oneway || r.lift || r.bridge || r.cls < 1 || r.cls > 4 || r.limit > 50 || (r.kerbs ?? 0) & 1 || r.width < 4.2) continue;
    let run: Edge[] = [], from = 0;
    const flush = (nose: boolean) => { metres += lay(run, openStart, nose, out, mulch, (x, z) => world.markMedian(x, z)); run = []; };
    let openStart = false, blocked = opening(world, r, 0);
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const x1 = r.pts[i], z1 = r.pts[i + 1], dx = r.pts[i + 2] - x1, dz = r.pts[i + 3] - z1, l = Math.hypot(dx, dz);
      if (l < 0.05) continue;
      const ux = dx / l, uz = dz / l, steps = Math.max(1, Math.round(l / 2.5)), last = i + 5 >= r.pts.length;
      for (let k = 0; k < steps + (last ? 1 : 0); k++) {
        const s = l * k / steps, half = r.width / 2 + world.paveWidth(r, from + s, -1) + 0.06;
        const nx = uz, nz = -ux, x = x1 + ux * s + nx * half, z = z1 + uz * s + nz * half;
        const [gap, whole] = medianGap(world, r, x, z, nx, nz, ux, uz);
        const fill = r.median[Math.floor((from + s) / 8)] ?? '-';
        // Five metres of bare tarmac between the carriageways are turn lanes, not an island.
        if (gap < 0.55 || (fill === 'c' && gap > 5) || zebras.some((q) => near(q, x, z))) { flush(true); blocked = true; continue; }
        if (!run.length) openStart = blocked;
        run.push({ x, z, nx, nz, gap, whole, fill });
        blocked = false;
      }
      from += l;
    }
    flush(opening(world, r, 1));
  }
  return metres;
}

function near(q: number[], x: number, z: number): boolean {
  const dx = x - q[0], dz = z - q[1], along = dx * q[2] + dz * q[3];
  return along > -2.5 && along < q[4] + 2.5 && Math.abs(dx * q[3] - dz * q[2]) < 1.9;
}

/** Is there a side street, rather than the next piece of the same road, past this end of the way? */
function opening(world: CityWorld, r: Road, end: 0 | 1): boolean {
  const n = r.pts.length, x = r.pts[end ? n - 2 : 0], z = r.pts[end ? n - 1 : 1];
  return !world.roads.some((o) => o.idx !== r.idx && o.nameIdx === r.nameIdx && o.oneway && o.cls === r.cls
    && Math.hypot(o.pts[end ? 0 : o.pts.length - 2] - x, o.pts[end ? 1 : o.pts.length - 1] - z) < 0.3);
}

/** Width of the island left of this kerb line, up to the opposite carriageway; 0 where there is none. */
function medianGap(world: CityWorld, r: Road, x: number, z: number, nx: number, nz: number, ux: number, uz: number): [number, boolean] {
  if (world.isInsideAnyRoad(x, z, 0.1, r.idx)) return [0, false];
  let gap = 0;
  for (let d = 0.5; d < 17; d += 0.5) {
    if (!gap && world.isInsideAnyRoad(x + nx * d, z + nz * d, 0, r.idx)) {
      gap = d;
      for (const back of [0.25, 0.125]) if (world.isInsideAnyRoad(x + nx * (gap - back), z + nz * (gap - back), 0, r.idx)) gap -= back;
    }
    if (!gap) continue;
    if (d > gap + 9) return [0, false];
    const at = world.roadFrame(x + nx * d, z + nz * d);
    if (!at || at.road.idx === r.idx) continue;
    const turn = at.dx * ux + at.dy * uz, link = at.road.cls === 9;
    return at.road.oneway && (link ? Math.abs(turn) > 0.92 : at.road.cls <= 4 && turn < -0.92) ? [gap - 0.06, link] : [0, false];
  }
  return [0, false];
}

function lay(run: Edge[], noseStart: boolean, noseEnd: boolean, out: CurbSink, mulch: Pick<CurbSink, 'pos' | 'norm' | 'uv'>, mark: (x: number, z: number) => void): number {
  if (run.length < 3) return 0;
  const whole = run.filter((e) => e.whole).length * 2 > run.length;
  const solid = (e: Edge) => e.gap < 1.1 || e.fill === 'c';
  const s = [0];
  for (let i = 1; i < run.length; i++) s.push(s[i - 1] + Math.hypot(run[i].x - run[i - 1].x, run[i].z - run[i - 1].z));
  const total = s[s.length - 1];
  if (total < 5) return 0;
  const at = (d: number): Edge => {
    let i = 0;
    while (i < run.length - 2 && s[i + 1] < d) i++;
    const a = run[i], b = run[i + 1], t = clamp((d - s[i]) / Math.max(0.01, s[i + 1] - s[i]), 0, 1), m = (p: number, q: number) => p + (q - p) * t;
    return { x: m(a.x, b.x), z: m(a.z, b.z), nx: m(a.nx, b.nx), nz: m(a.nz, b.nz), gap: m(a.gap, b.gap), whole, fill: t < 0.5 ? a.fill : b.fill };
  };
  const r0 = noseStart ? Math.min(run[0].gap / 2, 2.5, total / 3) : 0, r1 = noseEnd ? Math.min(run[run.length - 1].gap / 2, 2.5, total / 3) : 0;
  // Along the kerb, and how far it has curved in towards the middle.
  const line: { e: Edge; lat: number }[] = [];
  const arc = [1, 0.8, 0.6, 0.4, 0.2, 0];
  const curl = (e: Edge, R: number, k: number) => (R < e.gap / 2 - 0.3 && k === 1 ? e.gap / 2 : R * (1 - Math.cos(k * Math.PI / 2)));
  if (r0) for (const k of arc) { const e = at(r0 * (1 - Math.sin(k * Math.PI / 2))); line.push({ e, lat: curl(e, r0, k) }); }
  for (let i = 0; i < run.length; i++) if (s[i] > r0 + 0.05 && s[i] < total - r1 - 0.05 || (!r0 && i === 0) || (!r1 && i === run.length - 1)) line.push({ e: run[i], lat: 0 });
  if (r1) for (const k of [...arc].reverse()) { const e = at(total - r1 * (1 - Math.sin(k * Math.PI / 2))); line.push({ e, lat: curl(e, r1, k) }); }

  const P = line.map(({ e, lat }) => [e.x + e.nx * lat, e.z + e.nz * lat]);
  const N = P.map((_, i) => {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
  });
  const Q = line.map(({ e, lat }, i) => {
    const w = solid(e) ? Math.max(0, whole ? e.gap - lat * 2 : e.gap / 2 - lat) + (whole ? 0 : 0.15) : Math.min(STONE, e.gap / 2);
    return solid(e) ? [P[i][0] + e.nx * w, P[i][1] + e.nz * w] : [P[i][0] + N[i][0] * w, P[i][1] + N[i][1] * w];
  });
  const quad = (a: number[], b: number[], c: number[], d: number[], n: number[], flat: boolean) => {
    for (const v of [a, b, c, a, c, d]) {
      out.pos.push(v[0], v[1], v[2]); out.norm.push(n[0], n[1], n[2]); out.col.push(1, 1, 1);
      if (flat) out.uv.push(v[0] / 3.4, v[2] / 3.4); else out.uv.push((v[0] + v[2]) / 3.4, v[1] / 1.2);
    }
  };
  // Mulch fills the bed to just below the top of the kerb, up to the middle or right across.
  const far = line.map(({ e, lat }, i) => {
    const w = whole ? e.gap - lat * 2 : e.gap / 2 - lat + 0.1;
    return [P[i][0] + e.nx * Math.max(0, w), P[i][1] + e.nz * Math.max(0, w)];
  });
  for (let i = 0; i + 1 < P.length; i++) {
    const inner = line[i].e.fill === 'g' || line[i].e.fill === '-' ? Q : far;
    const l = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]), w = Math.hypot(inner[i][0] - P[i][0], inner[i][1] - P[i][1]);
    for (let a = 0; a < l; a += 0.4) for (let b = 0; b <= w; b += 0.4) {
      const t = a / l, f = b / Math.max(w, 0.01);
      mark(P[i][0] + (P[i + 1][0] - P[i][0]) * t + (inner[i][0] - P[i][0]) * f, P[i][1] + (P[i + 1][1] - P[i][1]) * t + (inner[i][1] - P[i][1]) * f);
    }
    if ([line[i].e, line[i + 1].e].every((e) => !solid(e) && e.gap < 9 && (e.fill === 'm' || e.fill === 'p'))) {
      for (const v of [Q[i], Q[i + 1], far[i + 1], Q[i], far[i + 1], far[i]]) { mulch.pos.push(v[0], TOP - 0.03, v[1]); mulch.norm.push(0, 1, 0); mulch.uv.push(v[0] / 1.1, v[1] / 1.1); }
    }
    const [ax, az] = P[i], [bx, bz] = P[i + 1], [cx, cz] = Q[i + 1], [dx, dz] = Q[i];
    // Travelling a to b with the island on the left: up is a, b, c, d; the face looks right, at the road.
    quad([ax, TOP, az], [bx, TOP, bz], [cx, TOP, cz], [dx, TOP, dz], [0, 1, 0], true);
    quad([bx, TOP, bz], [ax, TOP, az], [ax, FOOT, az], [bx, FOOT, bz], [-N[i][0], 0, -N[i][1]], false);
    if (whole || !solid(line[i].e) || !solid(line[i + 1].e)) quad([dx, TOP, dz], [cx, TOP, cz], [cx, FOOT - 0.02, cz], [dx, FOOT - 0.02, dz], [N[i][0], 0, N[i][1]], false);
  }
  return total;
}
