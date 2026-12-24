import { GARAGE, US_CARS } from './garage.ts';
import * as THREE from 'three';
import type { BodyStyle, GeneratedBody, RackStyle, RimStyle, StripeStyle, WingStyle } from '../settings';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/* ====================================================================== *
 *  vehicleGen.ts — procedural road-vehicle geometry                        *
 *                                                                         *
 *  Everything here is generated from numbers: no textures, no assets.     *
 *  A vehicle is described by a CarSpec (plan outline, side profile,       *
 *  cross-section profiles, wheel arches, greenhouse) and is meshed as a   *
 *  handful of smooth grid patches that are split into material buckets.   *
 *  Forward is +X, up is +Y, right is +Z, origin on the ground.            *
 * ====================================================================== */

export type RGB = readonly [number, number, number];
export type Bucket =
  | 'body' | 'roof' | 'glass' | 'trim' | 'dark' | 'head' | 'tail'
  | 'amber' | 'lens' | 'interior' | 'stripe' | 'sign' | 'tire' | 'rim' | 'caliper';
export const BUCKETS: readonly Bucket[] = [
  'body', 'roof', 'glass', 'trim', 'dark', 'head', 'tail',
  'amber', 'lens', 'interior', 'stripe', 'sign', 'tire', 'rim', 'caliper',
];

const WHITE: RGB = [1, 1, 1];
export const C = {
  white: [1, 1, 1] as RGB,
  chrome: [0.86, 0.88, 0.9] as RGB,
  chromeDark: [0.5, 0.52, 0.55] as RGB,
  gloss: [0.022, 0.024, 0.027] as RGB,
  satin: [0.05, 0.053, 0.058] as RGB,
  plastic: [0.045, 0.047, 0.05] as RGB,
  well: [0.012, 0.012, 0.013] as RGB,
  under: [0.02, 0.02, 0.022] as RGB,
  amber: [1.0, 0.42, 0.03] as RGB,
  red: [0.75, 0.03, 0.03] as RGB,
  /** Tinted tail-lamp lens: a deep red that still mirrors the sky. */
  lensRed: [0.2, 0.01, 0.012] as RGB,
  clear: [0.92, 0.94, 0.96] as RGB,
  alloy: [0.74, 0.76, 0.79] as RGB,
  alloyDark: [0.2, 0.21, 0.23] as RGB,
  disc: [0.33, 0.34, 0.36] as RGB,
  rubber: [0.04, 0.04, 0.045] as RGB,
  seat: [0.17, 0.145, 0.125] as RGB,
  seatDark: [0.12, 0.105, 0.095] as RGB,
  dash: [0.045, 0.045, 0.05] as RGB,
  caliper: [0.72, 0.05, 0.04] as RGB,
};

const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const sstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/* ---------------------------------------------------------------------- *
 *  1D curves                                                             *
 * ---------------------------------------------------------------------- */

/** Monotone cubic (Fritsch–Carlson) interpolation through sorted keys. */
export class Curve {
  private readonly xs: number[] = [];
  private readonly ys: number[] = [];
  private readonly ms: number[] = [];
  constructor(keys: readonly (readonly [number, number])[]) {
    const k = keys.slice().sort((a, b) => a[0] - b[0]);
    for (const p of k) {
      if (this.xs.length && p[0] - this.xs[this.xs.length - 1] < 1e-6) continue;
      this.xs.push(p[0]); this.ys.push(p[1]);
    }
    const n = this.xs.length;
    if (n === 1) { this.ms.push(0); return; }
    const h: number[] = [], d: number[] = [];
    for (let i = 0; i < n - 1; i++) { h.push(this.xs[i + 1] - this.xs[i]); d.push((this.ys[i + 1] - this.ys[i]) / h[i]); }
    this.ms.push(d[0]);
    for (let i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] <= 0) this.ms.push(0);
      else {
        const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
        this.ms.push((w1 + w2) / (w1 / d[i - 1] + w2 / d[i]));
      }
    }
    this.ms.push(d[n - 2]);
  }
  at(x: number): number {
    const xs = this.xs, n = xs.length;
    if (n === 1 || x <= xs[0]) return this.ys[0];
    if (x >= xs[n - 1]) return this.ys[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= x) lo = mid; else hi = mid; }
    const h = xs[hi] - xs[lo], t = (x - xs[lo]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * this.ys[lo] + (t3 - 2 * t2 + t) * h * this.ms[lo]
      + (-2 * t3 + 3 * t2) * this.ys[hi] + (t3 - t2) * h * this.ms[hi];
  }
}

/** Piecewise-linear curve (crisp creases). */
export class Lin {
  private readonly xs: number[] = [];
  private readonly ys: number[] = [];
  constructor(keys: readonly (readonly [number, number])[]) {
    const k = keys.slice().sort((a, b) => a[0] - b[0]);
    for (const p of k) { this.xs.push(p[0]); this.ys.push(p[1]); }
  }
  at(x: number): number {
    const xs = this.xs, n = xs.length;
    if (x <= xs[0]) return this.ys[0];
    if (x >= xs[n - 1]) return this.ys[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= x) lo = mid; else hi = mid; }
    return lerp(this.ys[lo], this.ys[hi], (x - xs[lo]) / (xs[hi] - xs[lo]));
  }
}

/** Polyline with rounded corners (quadratic Béziers) as a smooth x→y curve. */
export function roundedProfile(
  keys: readonly (readonly [number, number])[],
  radius: number | readonly number[],
): Curve {
  const pts: [number, number][] = [];
  const n = keys.length;
  for (let i = 0; i < n; i++) {
    const P = keys[i];
    if (i === 0 || i === n - 1) { pts.push([P[0], P[1]]); continue; }
    const A = keys[i - 1], B = keys[i + 1];
    const r = typeof radius === 'number' ? radius : radius[i];
    const la = Math.hypot(A[0] - P[0], A[1] - P[1]), lb = Math.hypot(B[0] - P[0], B[1] - P[1]);
    const d = Math.min(r, la * 0.45, lb * 0.45);
    const p0: [number, number] = [P[0] + ((A[0] - P[0]) / la) * d, P[1] + ((A[1] - P[1]) / la) * d];
    const p1: [number, number] = [P[0] + ((B[0] - P[0]) / lb) * d, P[1] + ((B[1] - P[1]) / lb) * d];
    for (let k = 0; k <= 14; k++) {
      const t = k / 14, u = 1 - t;
      pts.push([u * u * p0[0] + 2 * u * t * P[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * P[1] + t * t * p1[1]]);
    }
  }
  return new Curve(pts);
}

type P2 = [number, number];

/** Closed Catmull-Rom resample of a 2D outline. */
function smoothClosed(pts: readonly P2[], sub: number): P2[] {
  const n = pts.length, out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let k = 0; k < sub; k++) {
      const t = k / sub, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  return out;
}

/** Open Catmull-Rom resample of a 2D path (keeps both end points). */
function smoothOpen(pts: readonly P2[], sub: number): P2[] {
  const n = pts.length, out: P2[] = [];
  if (n < 3) return pts.slice();
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    for (let k = 0; k < sub; k++) {
      const t = k / sub, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  out.push(pts[n - 1]);
  return out;
}

function signedArea(pts: readonly P2[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a * 0.5;
}

/* ---------------------------------------------------------------------- *
 *  Geo — indexed triangle accumulator with position / normal / uv / rgb  *
 * ---------------------------------------------------------------------- */

const _v = new THREE.Vector3();
const _nm = new THREE.Matrix3();
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

/** Compose a transform: translate · rotate(YXZ euler) · scale. */
export function M(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  m.scale(_v.set(sx, sy, sz));
  m.setPosition(x, y, z);
  return m;
}
const MIRROR_Z = new THREE.Matrix4().makeScale(1, 1, -1);

export interface GridOpts {
  wrapU?: boolean;
  wrapV?: boolean;
  flip?: boolean;
  /** Reference outward vector: when given, the winding is chosen automatically. */
  out?: readonly [number, number, number];
  col?: RGB | ((i: number, j: number) => RGB);
  /** Per-target colour (used when a patch is split between materials). */
  tcol?: (t: number) => RGB;
  uv?: (x: number, y: number, z: number) => [number, number];
}

export class Geo {
  readonly p: number[] = [];
  readonly n: number[] = [];
  readonly u: number[] = [];
  readonly c: number[] = [];
  readonly i: number[] = [];
  get vcount(): number { return this.p.length / 3; }
  get tris(): number { return this.i.length / 3; }

  private pushVert(x: number, y: number, z: number, nx: number, ny: number, nz: number, col: RGB, uv?: [number, number]): number {
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.c.push(col[0], col[1], col[2]);
    if (uv) this.u.push(uv[0], uv[1]); else this.u.push(0, 0);
    return this.p.length / 3 - 1;
  }

  /**
   * Emit a quad grid with smooth vertex normals. `pick(i, j)` chooses the target Geo for the quad
   * (index into `targets`, or -1 to skip); normals are shared across all targets so a patch that is
   * split between materials still shades as one continuous surface.
   */
  grid(targets: Geo | Geo[], nu: number, nv: number, pos: ArrayLike<number>, o: GridOpts = {}, pick?: (i: number, j: number) => number): void {
    const tg = Array.isArray(targets) ? targets : [targets];
    const wrapU = !!o.wrapU, wrapV = !!o.wrapV;
    const iu = wrapU ? nu : nu - 1, jv = wrapV ? nv : nv - 1;
    const nor = new Float32Array(nu * nv * 3);
    const quads: number[][] = tg.map(() => []);
    let flip = !!o.flip;
    const quadNormal = (i: number, j: number): [number, number, number] | null => {
      const i2 = (i + 1) % nu, j2 = (j + 1) % nv;
      const a = (i * nv + j) * 3, b = (i2 * nv + j) * 3, c = (i2 * nv + j2) * 3, d = (i * nv + j2) * 3;
      const e1x = pos[c] - pos[a], e1y = pos[c + 1] - pos[a + 1], e1z = pos[c + 2] - pos[a + 2];
      const e2x = pos[d] - pos[b], e2y = pos[d + 1] - pos[b + 1], e2z = pos[d + 2] - pos[b + 2];
      const x = e1y * e2z - e1z * e2y, y = e1z * e2x - e1x * e2z, z = e1x * e2y - e1y * e2x;
      return Math.hypot(x, y, z) < 1e-10 ? null : [x, y, z];
    };
    if (o.out) {
      flip = false;
      for (let i = 0; i < iu && !flip; i++) {
        for (let j = 0; j < jv; j++) {
          const n = quadNormal(i, j);
          if (n) { flip = n[0] * o.out[0] + n[1] * o.out[1] + n[2] * o.out[2] < 0; break; }
        }
      }
    }
    const sgn = flip ? -1 : 1;
    for (let i = 0; i < iu; i++) {
      for (let j = 0; j < jv; j++) {
        const t = pick ? pick(i, j) : 0;
        if (t < 0) continue;
        const n = quadNormal(i, j);
        if (!n) continue;
        const i2 = (i + 1) % nu, j2 = (j + 1) % nv;
        const a = i * nv + j, b = i2 * nv + j, c = i2 * nv + j2, d = i * nv + j2;
        const nx = n[0] * sgn, ny = n[1] * sgn, nz = n[2] * sgn;
        nor[a * 3] += nx; nor[a * 3 + 1] += ny; nor[a * 3 + 2] += nz;
        nor[b * 3] += nx; nor[b * 3 + 1] += ny; nor[b * 3 + 2] += nz;
        nor[c * 3] += nx; nor[c * 3 + 1] += ny; nor[c * 3 + 2] += nz;
        nor[d * 3] += nx; nor[d * 3 + 1] += ny; nor[d * 3 + 2] += nz;
        // split along the diagonal that keeps the two triangles most coplanar (hides twisted quads)
        const A = a * 3, B = b * 3, C = c * 3, D = d * 3;
        const ux = pos[B] - pos[A], uy = pos[B + 1] - pos[A + 1], uz = pos[B + 2] - pos[A + 2];
        const vx = pos[C] - pos[A], vy = pos[C + 1] - pos[A + 1], vz = pos[C + 2] - pos[A + 2];
        const wx = pos[D] - pos[A], wy = pos[D + 1] - pos[A + 1], wz = pos[D + 2] - pos[A + 2];
        const ex = pos[D] - pos[B], ey = pos[D + 1] - pos[B + 1], ez = pos[D + 2] - pos[B + 2];
        const fx = pos[C] - pos[B], fy = pos[C + 1] - pos[B + 1], fz = pos[C + 2] - pos[B + 2];
        const n1x = uy * vz - uz * vy, n1y = uz * vx - ux * vz, n1z = ux * vy - uy * vx;
        const n2x = vy * wz - vz * wy, n2y = vz * wx - vx * wz, n2z = vx * wy - vy * wx;
        const n3x = uy * wz - uz * wy, n3y = uz * wx - ux * wz, n3z = ux * wy - uy * wx;
        const n4x = fy * ez - fz * ey, n4y = fz * ex - fx * ez, n4z = fx * ey - fy * ex;
        const l1 = Math.hypot(n1x, n1y, n1z), l2 = Math.hypot(n2x, n2y, n2z), l3 = Math.hypot(n3x, n3y, n3z), l4 = Math.hypot(n4x, n4y, n4z);
        const sAC = l1 > 1e-12 && l2 > 1e-12 ? (n1x * n2x + n1y * n2y + n1z * n2z) / (l1 * l2) : 2;
        const sBD = l3 > 1e-12 && l4 > 1e-12 ? (n3x * n4x + n3y * n4y + n3z * n4z) / (l3 * l4) : 2;
        quads[t].push(a, b, c, d, sBD > sAC + 1e-4 ? 1 : 0);
      }
    }
    const colFn = typeof o.col === 'function' ? o.col : null;
    const flatCol: RGB = typeof o.col === 'function' || !o.col ? WHITE : o.col;
    for (let t = 0; t < tg.length; t++) {
      const q = quads[t];
      if (!q.length) continue;
      const g = tg[t];
      const map = new Int32Array(nu * nv).fill(-1);
      for (let k = 0; k < q.length; k += 5) {
        for (let m = 0; m < 4; m++) {
          const vtx = q[k + m];
          if (map[vtx] >= 0) continue;
          const i = (vtx / nv) | 0, j = vtx % nv;
          let nx = nor[vtx * 3], ny = nor[vtx * 3 + 1], nz = nor[vtx * 3 + 2];
          const l = Math.hypot(nx, ny, nz) || 1;
          nx /= l; ny /= l; nz /= l;
          const x = pos[vtx * 3], y = pos[vtx * 3 + 1], z = pos[vtx * 3 + 2];
          const vc = colFn ? colFn(i, j) : o.tcol ? o.tcol(t) : flatCol;
          map[vtx] = g.pushVert(x, y, z, nx, ny, nz, vc, o.uv ? o.uv(x, y, z) : undefined);
        }
        const a = map[q[k]], b = map[q[k + 1]], c = map[q[k + 2]], d = map[q[k + 3]];
        if (q[k + 4] === 1) {
          if (flip) g.i.push(a, d, b, b, d, c); else g.i.push(a, b, d, b, c, d);
        } else if (flip) g.i.push(a, c, b, a, d, c); else g.i.push(a, b, c, a, c, d);
      }
    }
  }

  /** Append a three.js geometry (transformed, with a flat colour). */
  add(src: THREE.BufferGeometry, m?: THREE.Matrix4, col: RGB = WHITE): void {
    const P = src.getAttribute('position'), Nn = src.getAttribute('normal'), U = src.getAttribute('uv');
    const base = this.vcount;
    const flip = m ? m.determinant() < 0 : false;
    if (m) _nm.getNormalMatrix(m);
    for (let k = 0; k < P.count; k++) {
      _v.set(P.getX(k), P.getY(k), P.getZ(k));
      if (m) _v.applyMatrix4(m);
      const x = _v.x, y = _v.y, z = _v.z;
      _v.set(Nn.getX(k), Nn.getY(k), Nn.getZ(k));
      if (m) _v.applyMatrix3(_nm).normalize();
      this.pushVert(x, y, z, _v.x, _v.y, _v.z, col, U ? [U.getX(k), U.getY(k)] : undefined);
    }
    const I = src.index;
    const cnt = I ? I.count : P.count;
    for (let k = 0; k < cnt; k += 3) {
      const a = base + (I ? I.getX(k) : k), b = base + (I ? I.getX(k + 1) : k + 1), c = base + (I ? I.getX(k + 2) : k + 2);
      if (flip) this.i.push(a, c, b); else this.i.push(a, b, c);
    }
  }

  /** Append another accumulator (transformed). */
  append(o: Geo, m?: THREE.Matrix4): void {
    const base = this.vcount;
    const flip = m ? m.determinant() < 0 : false;
    if (m) _nm.getNormalMatrix(m);
    const cnt = o.p.length / 3;
    for (let k = 0; k < cnt; k++) {
      _v.set(o.p[k * 3], o.p[k * 3 + 1], o.p[k * 3 + 2]);
      if (m) _v.applyMatrix4(m);
      const x = _v.x, y = _v.y, z = _v.z;
      _v.set(o.n[k * 3], o.n[k * 3 + 1], o.n[k * 3 + 2]);
      if (m) _v.applyMatrix3(_nm).normalize();
      this.pushVert(x, y, z, _v.x, _v.y, _v.z, [o.c[k * 3], o.c[k * 3 + 1], o.c[k * 3 + 2]], [o.u[k * 2], o.u[k * 2 + 1]]);
    }
    for (let k = 0; k < o.i.length; k += 3) {
      const a = base + o.i[k], b = base + o.i[k + 1], c = base + o.i[k + 2];
      if (flip) this.i.push(a, c, b); else this.i.push(a, b, c);
    }
  }

  box(sx: number, sy: number, sz: number, m: THREE.Matrix4, col: RGB = WHITE, mirror = false): void {
    const mm = new THREE.Matrix4().copy(m);
    mm.scale(_v.set(sx, sy, sz));
    this.add(UNIT_BOX, mm, col);
    if (mirror) this.add(UNIT_BOX, new THREE.Matrix4().multiplyMatrices(MIRROR_Z, mm), col);
  }

  rbox(sx: number, sy: number, sz: number, rad: number, seg: number, m: THREE.Matrix4, col: RGB = WHITE, mirror = false): void {
    const g = new RoundedBoxGeometry(sx, sy, sz, seg, Math.min(rad, Math.min(sx, sy, sz) * 0.49));
    this.add(g, m, col);
    if (mirror) this.add(g, new THREE.Matrix4().multiplyMatrices(MIRROR_Z, m), col);
    g.dispose();
  }

  /** Cylinder along local Y. */
  cyl(r0: number, r1: number, h: number, seg: number, m: THREE.Matrix4, col: RGB = WHITE, mirror = false, open = false): void {
    const g = new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
    this.add(g, m, col);
    if (mirror) this.add(g, new THREE.Matrix4().multiplyMatrices(MIRROR_Z, m), col);
    g.dispose();
  }

  sphere(r: number, ws: number, hs: number, m: THREE.Matrix4, col: RGB = WHITE, mirror = false): void {
    const g = new THREE.SphereGeometry(r, ws, hs);
    this.add(g, m, col);
    if (mirror) this.add(g, new THREE.Matrix4().multiplyMatrices(MIRROR_Z, m), col);
    g.dispose();
  }

  torus(R: number, r: number, rs: number, ts: number, m: THREE.Matrix4, col: RGB = WHITE, mirror = false): void {
    const g = new THREE.TorusGeometry(R, r, rs, ts);
    this.add(g, m, col);
    if (mirror) this.add(g, new THREE.Matrix4().multiplyMatrices(MIRROR_Z, m), col);
    g.dispose();
  }

  /** Surface of revolution around the Z axis; profile is a list of [z, radius]. */
  lathe(profile: readonly (readonly [number, number])[], seg: number, m: THREE.Matrix4 | null, col: RGB, flip = false, wrapV = false): void {
    const nv = profile.length;
    const pos = new Float32Array(seg * nv * 3);
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      for (let j = 0; j < nv; j++) {
        const r = profile[j][1], z = profile[j][0], k = (i * nv + j) * 3;
        pos[k] = r * ca; pos[k + 1] = r * sa; pos[k + 2] = z;
      }
    }
    const tmp = new Geo();
    tmp.grid(tmp, seg, nv, pos, { wrapU: true, wrapV, flip, col });
    if (m) this.append(tmp, m); else this.append(tmp);
  }

  build(o: { uv?: boolean; color?: boolean; index?: boolean } = {}): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    if (o.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    if (o.color) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    let out = g;
    g.setIndex(this.i);
    if (o.index === false) {
      // The index has to exist before expanding, otherwise toNonIndexed() just returns the vertex soup unchanged.
      out = g.toNonIndexed();
      g.dispose();
    }
    out.computeBoundingBox();
    out.computeBoundingSphere();
    return out;
  }
}

/* ---------------------------------------------------------------------- *
 *  Plan-view outline (right half: rear centre → front centre)            *
 * ---------------------------------------------------------------------- */

export interface OutlineSpec {
  xR: number; xF: number; hw: number;
  hwKeys: readonly (readonly [number, number])[];
  cornerR: number; cornerF: number; bowR: number; bowF: number;
}

export class Outline {
  readonly px: Float64Array; readonly pz: Float64Array;
  readonly nx: Float64Array; readonly nz: Float64Array;
  readonly sl: Float64Array;
  readonly n: number; readonly S: number;
  readonly sRearFaceEnd: number; readonly sFlankStart: number;
  readonly sFlankEnd: number; readonly sFrontFaceStart: number;
  readonly xFlankStart: number; readonly xFlankEnd: number;
  private readonly iA: number; private readonly iB: number; private readonly iC: number; private readonly iD: number;
  readonly xR: number; readonly xF: number; readonly hw: number;
  readonly q = { x: 0, z: 0, nx: 0, nz: 0 };

  constructor(sp: OutlineSpec) {
    const hwC = new Curve(sp.hwKeys);
    const { xR, xF, cornerR, cornerF } = sp;
    this.xR = xR; this.xF = xF; this.hw = sp.hw;
    const pts: number[] = [];
    const push = (x: number, z: number): void => { pts.push(x, z); };
    const zr = hwC.at(xR) - cornerR, zf = hwC.at(xF) - cornerF;
    for (let k = 0; k < 24; k++) push(xR, (zr * k) / 24);
    const iA = pts.length / 2;
    {
      const x1 = xR + cornerR, z1 = hwC.at(x1), h = 0.55 * cornerR;
      const sl = (hwC.at(x1 + 0.01) - hwC.at(x1 - 0.01)) / 0.02, tl = Math.hypot(1, sl);
      for (let k = 0; k < 28; k++) {
        const t = k / 28, u = 1 - t;
        push(
          u * u * u * xR + 3 * u * u * t * xR + 3 * u * t * t * (x1 - h / tl) + t * t * t * x1,
          u * u * u * zr + 3 * u * u * t * (zr + h) + 3 * u * t * t * (z1 - (h * sl) / tl) + t * t * t * z1,
        );
      }
    }
    const iB = pts.length / 2;
    for (let k = 0; k < 240; k++) { const x = lerp(xR + cornerR, xF - cornerF, k / 240); push(x, hwC.at(x)); }
    const iC = pts.length / 2;
    {
      const x0 = xF - cornerF, z0 = hwC.at(x0), h = 0.55 * cornerF;
      const sl = (hwC.at(x0 + 0.01) - hwC.at(x0 - 0.01)) / 0.02, tl = Math.hypot(1, sl);
      for (let k = 0; k < 28; k++) {
        const t = k / 28, u = 1 - t;
        push(
          u * u * u * x0 + 3 * u * u * t * (x0 + h / tl) + 3 * u * t * t * xF + t * t * t * xF,
          u * u * u * z0 + 3 * u * u * t * (z0 + (h * sl) / tl) + 3 * u * t * t * (zf + h) + t * t * t * zf,
        );
      }
    }
    const iD = pts.length / 2;
    for (let k = 0; k <= 24; k++) push(xF, zf * (1 - k / 24));

    const n = pts.length / 2;
    this.n = n;
    this.px = new Float64Array(n); this.pz = new Float64Array(n);
    this.nx = new Float64Array(n); this.nz = new Float64Array(n);
    this.sl = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const x = pts[i * 2], z = pts[i * 2 + 1];
      const q = Math.pow(1 - Math.min(1, z / sp.hw) ** 2, 2);
      this.px[i] = x + (x > (xR + xF) * 0.5
        ? sp.bowF * q * sstep(xF - cornerF - 0.3, xF - cornerF + 0.1, x)
        : -sp.bowR * q * sstep(xR + cornerR + 0.3, xR + cornerR - 0.1, x));
      this.pz[i] = z;
    }
    for (let i = 1; i < n; i++) {
      this.sl[i] = this.sl[i - 1] + Math.hypot(this.px[i] - this.px[i - 1], this.pz[i] - this.pz[i - 1]);
    }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      const tx = this.px[b] - this.px[a], tz = this.pz[b] - this.pz[a], l = Math.hypot(tx, tz) || 1;
      this.nx[i] = -tz / l; this.nz[i] = tx / l;
    }
    // exact symmetry at the centre line
    this.nx[0] = -1; this.nz[0] = 0; this.nx[n - 1] = 1; this.nz[n - 1] = 0;
    this.iA = iA; this.iB = iB; this.iC = iC; this.iD = iD;
    this.S = this.sl[n - 1];
    this.sRearFaceEnd = this.sl[iA]; this.sFlankStart = this.sl[iB];
    this.sFlankEnd = this.sl[iC]; this.sFrontFaceStart = this.sl[iD];
    this.xFlankStart = xR + cornerR; this.xFlankEnd = xF - cornerF;
  }

  /** Point + outward plan normal at arc length s (right half). */
  at(s: number): { x: number; z: number; nx: number; nz: number } {
    const q = this.q, sl = this.sl, n = this.n;
    if (s <= 0) { q.x = this.px[0]; q.z = this.pz[0]; q.nx = this.nx[0]; q.nz = this.nz[0]; return q; }
    if (s >= this.S) { const e = n - 1; q.x = this.px[e]; q.z = this.pz[e]; q.nx = this.nx[e]; q.nz = this.nz[e]; return q; }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (sl[mid] <= s) lo = mid; else hi = mid; }
    const t = (s - sl[lo]) / (sl[hi] - sl[lo]);
    q.x = lerp(this.px[lo], this.px[hi], t); q.z = lerp(this.pz[lo], this.pz[hi], t);
    const nx = lerp(this.nx[lo], this.nx[hi], t), nz = lerp(this.nz[lo], this.nz[hi], t), l = Math.hypot(nx, nz) || 1;
    q.nx = nx / l; q.nz = nz / l;
    return q;
  }

  /** Arc length of the flank / corner station with the given x. */
  sAtX(x: number): number {
    const lo0 = this.iA, hi0 = this.iD;
    const px = this.px;
    if (x <= px[lo0]) return this.sl[lo0];
    if (x >= px[hi0]) return this.sl[hi0];
    let lo = lo0, hi = hi0;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (px[mid] <= x) lo = mid; else hi = mid; }
    return lerp(this.sl[lo], this.sl[hi], (x - px[lo]) / Math.max(1e-9, px[hi] - px[lo]));
  }

  /** Arc length of the rear / front face station with the given |z|. */
  sAtZ(z: number, front: boolean): number {
    const pz = this.pz;
    if (front) {
      const lo0 = this.iC, hi0 = this.n - 1;
      if (z >= pz[lo0]) return this.sl[lo0];
      if (z <= pz[hi0]) return this.sl[hi0];
      let lo = lo0, hi = hi0;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pz[mid] >= z) lo = mid; else hi = mid; }
      return lerp(this.sl[lo], this.sl[hi], (pz[lo] - z) / Math.max(1e-9, pz[lo] - pz[hi]));
    }
    const lo0 = 0, hi0 = this.iB;
    if (z <= pz[lo0]) return this.sl[lo0];
    if (z >= pz[hi0]) return this.sl[hi0];
    let lo = lo0, hi = hi0;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pz[mid] <= z) lo = mid; else hi = mid; }
    return lerp(this.sl[lo], this.sl[hi], (z - pz[lo]) / Math.max(1e-9, pz[hi] - pz[lo]));
  }
}

/* ---------------------------------------------------------------------- *
 *  CarSpec                                                               *
 * ---------------------------------------------------------------------- */

export interface ArchSpec { x: number; r: number; yc: number }
export type ProfileKey = readonly [number, number, number?];

export interface GhSpec {
  /** Windscreen base at the centre line, and rear-window base at the centre line. */
  xFront: number; xRear: number;
  /** Rise above the body shoulder, at the centre line and at the roof rail. */
  riseC: readonly (readonly [number, number])[];
  riseR: readonly (readonly [number, number])[];
  riseRad: number | readonly number[];
  /** Inward lean of the side glass (rail half-width = shoulder half-width − tumble). */
  tumble: readonly (readonly [number, number])[];
  /** Plan-view bow of the windscreen / rear window. */
  bowF: number; bowR: number; bowX: number;
  topPow: number; fillet: number; bulge: number; pillarW: number;
  step: number;
  /** x positions that must become stations (pillar and window edges). */
  features: readonly number[];
  /** Move the shared glass/pillar edge continuously across the side rows. */
  quarter?: (s: number) => number;
  /** Material for each quad: x = station, kind/param = row. */
  zone: (x: number, kind: 'wall' | 'fillet' | 'top', p: number, w: number) => Bucket;
}

export interface WheelSpec {
  zr?: number;
  r: number; w: number; z: number;
  xf: number; xr: number;
  kind: 'car' | 'truck' | 'bus';
  /** Extra inner rear tyres (drawn as one wide tyre). */
  rearWide?: number;
  caliper?: boolean;
}

export interface CarSpec {
  name: string;
  /** Tessellation scale: 1 = hero, ~0.5 = traffic. */
  lod: number;
  xR: number; xF: number; hw: number;
  hwKeys: readonly (readonly [number, number])[];
  cornerR: number; cornerF: number; bowR: number; bowF: number;
  flankTop: readonly (readonly [number, number])[];
  faceTopF: readonly (readonly [number, number])[];
  faceTopR: readonly (readonly [number, number])[];
  flankBot: readonly (readonly [number, number])[];
  faceBotF: readonly (readonly [number, number])[];
  faceBotR: readonly (readonly [number, number])[];
  profFlank: readonly ProfileKey[];
  profFaceF: readonly ProfileKey[];
  profFaceR: readonly ProfileKey[];
  crown: number;
  arches: readonly ArchSpec[];
  /** [innerX, outerX] ranges where the body has a closed top (bonnet, boot lid). */
  caps: readonly (readonly [number, number])[];
  /** Cabin / load-bed tub between two x positions. */
  tub?: { x0: number; x1: number; floor: number; lid?: boolean; railBody?: boolean };
  /** Rows below this normalised height are painted in the dark bucket (cladding). */
  claddingT: number;
  wellDepth: number;
  /** Width of the black wheel-arch cladding (0 = body colour arch). */
  archTrim: number;
  rowsT?: readonly number[];
  flankAnchors?: readonly number[];
  faceAnchorsF?: readonly number[];
  faceAnchorsR?: readonly number[];
  wallZone?: (side: 1 | -1, s: number, x: number, z: number, y: number, t: number) => Bucket | null;
  greenhouse?: GhSpec;
  wheel: WheelSpec;
}

/* ---------------------------------------------------------------------- *
 *  CarBuilder                                                            *
 * ---------------------------------------------------------------------- */

export type SurfFn = (a: number, b: number, off: number, o: Float64Array) => void;

export interface DecalOpts {
  to: Bucket;
  col?: RGB;
  off?: number;
  bulge?: number;
  rings?: number;
  smooth?: number;
  mirror?: boolean;
}
export interface RibbonOpts {
  to: Bucket;
  col?: RGB;
  off?: number;
  smooth?: number;
  mirror?: boolean;
}

function fillSorted(vals: number[], step: number): number[] {
  const v = vals.slice().sort((a, b) => a - b);
  const out: number[] = [];
  for (let i = 0; i < v.length; i++) {
    if (i > 0) {
      const gap = v[i] - v[i - 1];
      if (gap < 0.004) continue;
      const n = Math.max(1, Math.ceil(gap / step - 1e-6));
      for (let k = 1; k < n; k++) out.push(v[i - 1] + (gap * k) / n);
    }
    out.push(v[i]);
  }
  return out;
}

export class CarBuilder {
  readonly spec: CarSpec;
  readonly out: Outline;
  readonly g: Record<Bucket, Geo>;
  stations: number[] = [];
  rowsT: number[] = [];
  readonly capW: number[] = [];
  /** Body top-edge (x, z, y) at every right-half station — used by the bonnet / boot decals. */
  readonly edgeX: Float64Array;
  readonly edgeZ: Float64Array;
  readonly edgeY: Float64Array;
  xNoseTop = 0;
  xTailTop = 0;
  private readonly cFlankTop: Curve; private readonly cFaceTopF: Curve; private readonly cFaceTopR: Curve;
  private readonly cFlankBot: Curve; private readonly cFaceBotF: Curve; private readonly cFaceBotR: Curve;
  private readonly pFlank: Lin; private readonly pFaceF: Lin; private readonly pFaceR: Lin;
  private readonly mid: number;
  private readonly W = new Float64Array(5);
  private readonly tA = new Float64Array(5);
  private readonly tB = new Float64Array(5);
  private readonly P = new Float64Array(6);
  private readonly N = new Float64Array(6);

  /** Height of the front and rear number plates, for bodies dressed by dressCar. */
  plateY: [number, number] = [0.487, 0.7];

  constructor(spec: CarSpec) {
    this.spec = spec;
    this.out = new Outline(spec);
    this.g = {} as Record<Bucket, Geo>;
    for (const b of BUCKETS) this.g[b] = new Geo();
    this.cFlankTop = new Curve(spec.flankTop); this.cFaceTopF = new Curve(spec.faceTopF); this.cFaceTopR = new Curve(spec.faceTopR);
    this.cFlankBot = new Curve(spec.flankBot); this.cFaceBotF = new Curve(spec.faceBotF); this.cFaceBotR = new Curve(spec.faceBotR);
    const strip = (k: readonly ProfileKey[]): Lin => new Lin(k.map((q) => [q[0], q[1]] as [number, number]));
    this.pFlank = strip(spec.profFlank); this.pFaceF = strip(spec.profFaceF); this.pFaceR = strip(spec.profFaceR);
    this.mid = (spec.xR + spec.xF) * 0.5;
    this.buildRows();
    this.buildStations();
    this.capW = spec.lod >= 0.9
      ? [-0.94, -0.84, -0.68, -0.48, -0.25, 0, 0.25, 0.48, 0.68, 0.84, 0.94]
      : [-0.78, -0.42, 0, 0.42, 0.78];
    const n = this.stations.length;
    this.edgeX = new Float64Array(n); this.edgeZ = new Float64Array(n); this.edgeY = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      this.wall(this.stations[i], 1e3, this.W);
      this.edgeX[i] = this.W[0]; this.edgeZ[i] = this.W[2]; this.edgeY[i] = this.W[1];
    }
    this.xTailTop = this.edgeX[0];
    this.xNoseTop = this.edgeX[n - 1];
  }

  /* ----------------------------- surface functions ----------------------------- */

  /** Body wall point on the right half at perimeter position s and height y: [x, y, z, planNx, planNz]. */
  wall(s: number, y: number, o: Float64Array): void {
    const q = this.out.at(s);
    const w = sstep(0.02, 0.92, Math.abs(q.nx));
    const front = q.x > this.mid;
    const yT = lerp(this.cFlankTop.at(q.x), (front ? this.cFaceTopF : this.cFaceTopR).at(q.z), w);
    const yB = lerp(this.cFlankBot.at(q.x), (front ? this.cFaceBotF : this.cFaceBotR).at(q.z), w);
    const t = clamp((y - yB) / Math.max(1e-4, yT - yB), 0, 1);
    const ins = lerp(this.pFlank.at(t), (front ? this.pFaceF : this.pFaceR).at(t), w);
    o[0] = q.x - q.nx * ins; o[1] = yB + t * (yT - yB); o[2] = q.z - q.nz * ins; o[3] = q.nx; o[4] = q.nz;
  }

  /** Wall point pushed out along the true surface normal: [x, y, z, nx, ny, nz]. */
  wallOff(s: number, y: number, off: number, o: Float64Array): void {
    const e = 0.006, A = this.tA, B = this.tB, S = this.out.S;
    this.wall(Math.max(0, s - e), y, A); this.wall(Math.min(S, s + e), y, B);
    const tx = B[0] - A[0], ty = B[1] - A[1], tz = B[2] - A[2];
    this.wall(s, y + e, A); this.wall(s, y - e, B);
    const ux = A[0] - B[0], uy = A[1] - B[1], uz = A[2] - B[2];
    const nx = ty * uz - tz * uy, ny = tz * ux - tx * uz, nz = tx * uy - ty * ux;
    const l = Math.hypot(nx, ny, nz) || 1;
    this.wall(s, y, A);
    o[0] = A[0] + (nx / l) * off; o[1] = A[1] + (ny / l) * off; o[2] = A[2] + (nz / l) * off;
    o[3] = nx / l; o[4] = ny / l; o[5] = nz / l;
  }

  /** Local frame on the wall: x = along the perimeter, y = up the wall, z = outward. */
  wallFrame(s: number, y: number, off: number, extraYaw = 0): THREE.Matrix4 {
    const e = 0.006, A = this.tA, B = this.tB, S = this.out.S;
    this.wall(Math.max(0, s - e), y, A); this.wall(Math.min(S, s + e), y, B);
    const tx = B[0] - A[0], ty = B[1] - A[1], tz = B[2] - A[2], tl = Math.hypot(tx, ty, tz) || 1;
    this.wallOff(s, y, off, this.N);
    const zA = new THREE.Vector3(this.N[3], this.N[4], this.N[5]);
    const xA = new THREE.Vector3(tx / tl, ty / tl, tz / tl);
    const yA = new THREE.Vector3().crossVectors(zA, xA).normalize();
    const m = new THREE.Matrix4().makeBasis(xA, yA, zA).setPosition(this.N[0], this.N[1], this.N[2]);
    if (extraYaw) m.multiply(new THREE.Matrix4().makeRotationZ(extraYaw));
    return m;
  }

  /** Top edge of the body on the right side at plan position x: [z, y]. */
  edgeAtX(x: number, o: Float64Array): void {
    this.wall(this.out.sAtX(x), 1e3, this.W);
    o[0] = this.W[2]; o[1] = this.W[1];
  }

  archY(x: number): number {
    let y = -1;
    for (const a of this.spec.arches) {
      const d = Math.abs(x - a.x);
      if (d < a.r) y = Math.max(y, a.yc + Math.sqrt(a.r * a.r - d * d));
    }
    return y;
  }

  private capAt(x: number): boolean {
    for (const c of this.spec.caps) {
      if ((c[0] > this.mid ? x >= c[0] - 1e-4 : x <= c[0] + 1e-4)) return true;
    }
    return false;
  }

  private crownAt(xTop: number, front: boolean): number {
    const d = front ? this.xNoseTop - xTop : xTop - this.xTailTop;
    return this.spec.crown * sstep(0, 0.5, d);
  }

  /** Half-width of the bonnet / boot surface at x. */
  capEdgeZ(x: number): number {
    const n = this.stations.length, ex = this.edgeX;
    let lo = 0, hi = 0;
    if (x > this.mid) {
      lo = n - 1; hi = n - 1;
      for (let i = n - 2; i >= 0; i--) { if (ex[i] <= x) { lo = i; hi = i + 1; break; } }
    } else {
      for (let i = 1; i < n; i++) { if (ex[i] >= x) { lo = i - 1; hi = i; break; } }
    }
    const t = clamp((x - ex[lo]) / Math.max(1e-6, ex[hi] - ex[lo]), 0, 1);
    return lerp(this.edgeZ[lo], this.edgeZ[hi], t);
  }

  /** Height of the bonnet / boot surface at (x, z). */
  capY(x: number, z: number): number {
    const w = clamp(z / Math.max(1e-4, this.capEdgeZ(x)), -1, 1);
    return this.capTopY(x) + this.crownAt(x, x > this.mid) * (1 - w * w);
  }

  /** Height of the body top edge (bonnet / boot shoulder) at x. */
  capTopY(x: number): number {
    const n = this.stations.length, ex = this.edgeX;
    let lo = 0, hi = 0;
    if (x > this.mid) {
      lo = n - 1; hi = n - 1;
      for (let i = n - 2; i >= 0; i--) { if (ex[i] <= x) { lo = i; hi = i + 1; break; } }
    } else {
      for (let i = 1; i < n; i++) { if (ex[i] >= x) { lo = i - 1; hi = i; break; } }
    }
    const t = clamp((x - ex[lo]) / Math.max(1e-6, ex[hi] - ex[lo]), 0, 1);
    return lerp(this.edgeY[lo], this.edgeY[hi], t);
  }

  readonly capSurf: SurfFn = (x, z, off, o) => {
    o[0] = x; o[1] = this.capY(x, z) + off; o[2] = z; o[3] = 0; o[4] = 1; o[5] = 0;
  };
  readonly wallSurf: SurfFn = (s, y, off, o) => { this.wallOff(s, y, off, o); };

  /* ----------------------------- tessellation ----------------------------- */

  private buildRows(): void {
    const sp = this.spec;
    if (sp.rowsT) { this.rowsT = sp.rowsT.slice(); return; }
    const ts = new Set<number>([0, 1]);
    const delta = 0.013;
    for (const prof of [sp.profFlank, sp.profFaceF]) {
      for (const k of prof) {
        if (!k[2]) continue;
        for (const d of [-delta, 0, delta]) { const t = k[0] + d; if (t > 0.002 && t < 0.998) ts.add(t); }
      }
    }
    const sorted = [...ts].sort((a, b) => a - b);
    const maxGap = 0.085 / sp.lod;
    const out: number[] = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i], b = sorted[i + 1];
      const n = Math.max(1, Math.ceil((b - a) / maxGap));
      for (let k = 0; k < n; k++) out.push(a + ((b - a) * k) / n);
    }
    out.push(1);
    this.rowsT = out.filter((t, i) => i === 0 || t - out[i - 1] > 0.004);
  }

  private buildStations(): void {
    const o = this.out, sp = this.spec, lod = sp.lod;
    const stepFlank = 0.17 / lod;
    const nCorner = Math.max(4, Math.round(11 * lod));
    const nFace = Math.max(3, Math.round(5 * lod));
    const anchors: number[] = [...(sp.flankAnchors || [])];
    for (const a of sp.arches) {
      const nA = Math.max(8, Math.round(20 * lod));
      for (let k = 0; k <= nA; k++) anchors.push(a.x + a.r * Math.cos((k / nA) * Math.PI));
      anchors.push(a.x + a.r + 0.006, a.x - a.r - 0.006);
    }
    for (const c of sp.caps) anchors.push(c[0]);
    const xa = anchors.filter((x) => x > o.xFlankStart + 0.015 && x < o.xFlankEnd - 0.015).sort((a, b) => a - b);
    const rear = fillSorted([0, ...(sp.faceAnchorsR || []).map((z) => o.sAtZ(z, false)), o.sRearFaceEnd], o.sRearFaceEnd / nFace);
    const cornerR = fillSorted([o.sRearFaceEnd, o.sFlankStart], (o.sFlankStart - o.sRearFaceEnd) / nCorner);
    const flank = fillSorted([o.sFlankStart, ...xa.map((x) => o.sAtX(x)), o.sFlankEnd], stepFlank);
    const cornerF = fillSorted([o.sFlankEnd, o.sFrontFaceStart], (o.sFrontFaceStart - o.sFlankEnd) / nCorner);
    const front = fillSorted([o.sFrontFaceStart, ...(sp.faceAnchorsF || []).map((z) => o.sAtZ(z, true)), o.S], (o.S - o.sFrontFaceStart) / nFace);
    const all = [...rear, ...cornerR.slice(1), ...flank.slice(1), ...cornerF.slice(1), ...front.slice(1)];
    this.stations = all.filter((s, i) => i === 0 || s - all[i - 1] > 0.003);
  }

  /* ----------------------------- body shell ----------------------------- */

  buildBody(): void {
    const sp = this.spec, o = this.out, st = this.stations, rowsT = this.rowsT, capW = this.capW;
    // One column pair per right-half station (left wall = mirrored right wall), so the loop over the
    // right half already covers both flanks and both fascias without duplicate faces.
    const N = st.length;
    const MW = rowsT.length, MC = capW.length, R = 2 * MW + MC;
    const pos = new Float32Array(N * R * 3);
    const inCap = new Uint8Array(N);
    const W = this.W;
    for (let i = 0; i < N; i++) {
      const s = st[i];
      const q = o.at(s), x = q.x;
      this.wall(s, 1e3, W); const yT = W[1], xTop = W[0], zTop = W[2];
      this.wall(s, -1e3, W); const yB = W[1];
      const ay = this.archY(x);
      inCap[i] = this.capAt(x) ? 1 : 0;
      const crown = this.crownAt(xTop, x > this.mid);
      for (let j = 0; j < MW; j++) {
        this.wall(s, Math.max(yB + rowsT[j] * (yT - yB), ay), W);
        let k = (i * R + j) * 3;
        pos[k] = W[0]; pos[k + 1] = W[1]; pos[k + 2] = -W[2];
        k = (i * R + (R - 1 - j)) * 3;
        pos[k] = W[0]; pos[k + 1] = W[1]; pos[k + 2] = W[2];
      }
      for (let k2 = 0; k2 < MC; k2++) {
        const w = capW[k2], k = (i * R + MW + k2) * 3;
        pos[k] = xTop; pos[k + 1] = yT + crown * (1 - w * w); pos[k + 2] = zTop * w;
      }
    }
    const body = this.g.body, dark = this.g.dark;
    const pick = (i: number, j: number): number => {
      if (j >= MW - 1 && j < MW + MC - 1) return inCap[i] && inCap[i + 1] ? 0 : -1;
      const left = j < MW - 1;
      const jj = left ? j : R - 2 - j;
      const t = (rowsT[jj] + rowsT[jj + 1]) * 0.5;
      if (sp.wallZone) {
        const s = (st[i] + st[i + 1]) * 0.5;
        const q = o.at(s);
        this.wall(s, -1e3, W); const yB = W[1];
        this.wall(s, 1e3, W); const yT = W[1];
        const r = sp.wallZone(left ? -1 : 1, s, q.x, q.z, yB + t * (yT - yB), t);
        if (r === null) return -1;
        if (r === 'dark') return 1;
        if (r === 'glass') return 2;
        if (r === 'trim') return 3;
        if (r === 'head' || r === 'sign') return 4;
        if (r === 'tail') return 5;
        if (r === 'lens') return 6;
        return 0;
      }
      return t < sp.claddingT ? 1 : 0;
    };
    body.grid([body, dark, this.g.glass, this.g.trim, this.g.head, this.g.tail, this.g.lens], N, R, pos, {
      flip: true,
      tcol: (t) => (t === 1 ? C.plastic : t === 3 ? C.gloss : t === 6 ? C.amber : C.white),
      uv: (x, y, z) => [(x + z) * 14, (y + z * 0.9) * 14],
    }, pick);

    // Underbody floor (dark), drawn as one strip across the right half.
    const fl = new Float32Array(N * 2 * 3);
    for (let i = 0; i < N; i++) {
      const s = st[i], q = o.at(s), x = q.x;
      this.wall(s, -1e3, W);
      const yB = W[1];
      let zf = W[2];
      const ay = this.archY(x);
      if (ay > 0) {
        this.wall(s, ay, W);
        zf = Math.max(0.02, W[2] - W[4] * sp.wellDepth);
      }
      fl[i * 6] = x; fl[i * 6 + 1] = yB; fl[i * 6 + 2] = -zf;
      fl[i * 6 + 3] = x; fl[i * 6 + 4] = yB; fl[i * 6 + 5] = zf;
    }
    dark.grid(dark, N, 2, fl, { out: [0, -1, 0], col: C.under });
  }

  /* ----------------------------- wheel arches ----------------------------- */

  buildArches(): void {
    const sp = this.spec, o = this.out, W = this.W;
    const nA = Math.max(10, Math.round(24 * sp.lod));
    const lipD = 0.028;
    const emit = (g: Geo, pos: Float32Array, m: number, nv: number, out: readonly [number, number, number], col: RGB): void => {
      g.grid(g, m, nv, pos, { out, col });
      const mir = new Float32Array(pos.length);
      for (let k = 0; k < pos.length; k += 3) { mir[k] = pos[k]; mir[k + 1] = pos[k + 1]; mir[k + 2] = -pos[k + 2]; }
      g.grid(g, m, nv, mir, { out: [out[0], out[1], -out[2]], col });
    };
    for (const a of sp.arches) {
      const pts: P2[] = [];
      const yF = this.wall(o.sAtX(a.x + a.r), -1e3, W), yFr = W[1];
      const yR = this.wall(o.sAtX(a.x - a.r), -1e3, W), yRr = W[1];
      pts.push([a.x + a.r, yFr]);
      for (let k = 0; k <= nA; k++) { const th = (k / nA) * Math.PI; pts.push([a.x + a.r * Math.cos(th), a.yc + a.r * Math.sin(th)]); }
      pts.push([a.x - a.r, yRr]);
      const m = pts.length;
      const lip = new Float32Array(m * 2 * 3), tube = new Float32Array(m * 2 * 3), back = new Float32Array(m * 2 * 3);
      const cl = new Float32Array(m * 3 * 3);
      this.wall(o.sAtX(a.x), a.yc, W);
      const zBack = W[2] - W[4] * sp.wellDepth;
      for (let k = 0; k < m; k++) {
        const x = pts[k][0], y = pts[k][1];
        const s = o.sAtX(x);
        this.wall(s, y, W);
        const px = W[0], py = W[1], pz = W[2], nx = W[3], nz = W[4];
        const lx = px - nx * lipD, lz = pz - nz * lipD, bx = px - nx * sp.wellDepth, bz = pz - nz * sp.wellDepth;
        lip.set([px, py, pz, lx, py, lz], k * 6);
        tube.set([lx, py, lz, bx, py, bz], k * 6);
        back.set([bx, py, bz, a.x, a.yc, zBack], k * 6);
        if (sp.archTrim > 0) {
          // outward direction in the side view
          let dx = x - a.x, dy = y - a.yc;
          const dl = Math.hypot(dx, dy);
          if (dl < 1e-4 || k === 0 || k === m - 1) { dx = k === 0 ? 1 : -1; dy = 0; } else { dx /= dl; dy /= dl; }
          const t1 = sp.archTrim - 0.012, t2 = sp.archTrim;
          const s1 = o.sAtX(x + dx * t1), s2 = o.sAtX(x + dx * t2);
          this.wallOff(s, y, 0.002, this.P); cl.set([this.P[0], this.P[1], this.P[2]], k * 9);
          this.wallOff(s1, y + dy * t1, 0.009, this.P); cl.set([this.P[0], this.P[1], this.P[2]], k * 9 + 3);
          this.wallOff(s2, y + dy * t2, 0.0008, this.P); cl.set([this.P[0], this.P[1], this.P[2]], k * 9 + 6);
        }
      }
      const inw: [number, number, number] = [a.x - pts[1][0], a.yc - pts[1][1], 0];
      emit(sp.archTrim > 0 ? this.g.dark : this.g.body, lip, m, 2, inw, sp.archTrim > 0 ? C.plastic : C.white);
      emit(this.g.dark, tube, m, 2, inw, C.well);
      emit(this.g.dark, back, m, 2, [0, 0, 1], C.well);
      if (sp.archTrim > 0) emit(this.g.dark, cl, m, 3, [this.P[3], this.P[4], this.P[5]], C.plastic);
    }
  }

  /* ----------------------------- cabin / bed tub ----------------------------- */

  buildTub(): void {
    const sp = this.spec, tub = sp.tub;
    if (!tub) return;
    const o = this.out, st = this.stations, W = this.W, g = this.g.dark;
    const idx: number[] = [];
    for (let i = 0; i < st.length; i++) { const x = o.at(st[i]).x; if (x >= tub.x0 - 1e-4 && x <= tub.x1 + 1e-4) idx.push(i); }
    if (idx.length < 2) return;
    if (tub.lid) {
      const pos = new Float32Array(idx.length * 2 * 3);
      idx.forEach((si, k) => {
        this.wall(st[si], 1e3, W);
        pos.set([W[0], W[1] - 0.012, -W[2], W[0], W[1] - 0.012, W[2]], k * 6);
      });
      g.grid(g, idx.length, 2, pos, { out: [0, 1, 0], col: C.under });
      return;
    }
    const rows = 9;
    const pos = new Float32Array(idx.length * rows * 3);
    idx.forEach((si, k) => {
      this.wall(st[si], 1e3, W);
      const x = W[0], yT = W[1], zE = W[2], f = tub.floor;
      const z1 = Math.max(0.05, zE - 0.05), z2 = Math.max(0.04, zE - 0.075), z3 = Math.max(0.03, zE - 0.09);
      const prof: [number, number][] = [
        [-zE, yT], [-z1, yT - 0.004], [-z2, f + 0.05], [-z3, f], [0, f],
        [z3, f], [z2, f + 0.05], [z1, yT - 0.004], [zE, yT],
      ];
      for (let j = 0; j < rows; j++) pos.set([x, prof[j][1], prof[j][0]], (k * rows + j) * 3);
    });
    const rail = tub.railBody ? this.g.body : g;
    g.grid([g, rail], idx.length, rows, pos, { flip: true, tcol: (t) => (t === 1 ? C.white : C.under) }, (_i, j) => (j === 0 || j === rows - 2 ? 1 : 0));
    // end walls
    for (const end of [0, idx.length - 1]) {
      const si = idx[end];
      this.wall(st[si], 1e3, W);
      const x = W[0], yT = W[1], zE = W[2], f = tub.floor;
      const z1 = Math.max(0.05, zE - 0.05), z3 = Math.max(0.03, zE - 0.09);
      const q = new Float32Array([x, yT, -z1, x, yT, z1, x, f, -z3, x, f, z3]);
      g.grid(g, 2, 2, q, { out: [end === 0 ? 1 : -1, 0, 0], col: C.under });
    }
  }

  /* ----------------------------- greenhouse ----------------------------- */

  private ghC: Curve | null = null;
  private ghR: Curve | null = null;
  private ghT: Curve | null = null;

  private ghBow(gh: GhSpec, x: number): number {
    const a = sstep(gh.bowX - 0.35, gh.bowX + 0.35, x);
    const b = sstep(gh.bowX + 0.35, gh.bowX - 0.35, x);
    return gh.bowF * a - gh.bowR * b;
  }

  /** Height of the greenhouse top surface (windscreen / roof / rear window) at (x, z). */
  ghTopY(x: number, z: number): number {
    const gh = this.spec.greenhouse!;
    const e = this.tA;
    this.edgeAtX(x, e);
    const zR = Math.max(0.001, e[0] - this.ghT!.at(x));
    const u = clamp(z / zR, 0, 1);
    const cC = this.ghC!.at(x), cR = this.ghR!.at(x);
    return e[1] + this.crownAt(x, x > this.mid) * (1 - u * u) + cC + (cR - cC) * Math.pow(u, gh.topPow);
  }

  readonly ghSurf: SurfFn = (x, z, off, o) => {
    o[0] = x; o[1] = this.ghTopY(x, z) + off; o[2] = z; o[3] = 0; o[4] = 1; o[5] = 0;
  };

  buildGreenhouse(): void {
    const gh = this.spec.greenhouse;
    if (!gh) return;
    this.ghC = roundedProfile(gh.riseC, gh.riseRad);
    this.ghR = roundedProfile(gh.riseR, gh.riseRad);
    this.ghT = new Curve(gh.tumble);
    const lod = this.spec.lod, f = gh.fillet, pw = gh.pillarW;
    type HalfRow = { k: 'w' | 'f' | 't'; p: number };
    const half: HalfRow[] = [];
    const wallS = lod >= 0.9 ? [0, 0.05, 0.17, 0.34, 0.52, 0.7, 0.86, 0.95, 1] : [0, 0.07, 0.3, 0.62, 0.92, 1];
    for (const s of wallS) half.push({ k: 'w', p: s });
    for (const v of lod >= 0.9 ? [0.3, 0.62] : [0.5]) half.push({ k: 'f', p: v });
    const topD = lod >= 0.9
      ? [0.9 * f, pw, pw + 0.04, 0.17, 0.28, 0.41, 0.56, 0.73, 0.89, 1e9]
      : [0.9 * f, pw, 0.22, 0.48, 0.75, 1e9];
    for (const d of topD) half.push({ k: 't', p: d });
    const H = half.length, R = 2 * H - 1;

    const xs = fillSorted([gh.xRear, ...gh.features, gh.xFront], gh.step);
    const n = xs.length;
    const pos = new Float32Array(n * R * 3);
    const zRs = new Float64Array(n);
    const sec = new Float64Array(H * 3), e = this.tA;
    for (let i = 0; i < n; i++) {
      const x = xs[i];
      const bow = this.ghBow(gh, x);
      const xr = x - bow;
      this.edgeAtX(x, e);
      const Bx = e[0], By = e[1];
      this.edgeAtX(xr, e);
      const zR = Math.max(0.002, e[0] - this.ghT.at(xr)), Ry = e[1] + this.ghR.at(xr), Rx = zR;
      zRs[i] = zR;
      const wx = Rx - Bx, wy = Ry - By, wl = Math.hypot(wx, wy) || 1;
      const W1x = Rx - (wx / wl) * f, W1y = Ry - (wy / wl) * f;
      const T1z = Math.max(0, zR - 0.9 * f), T1y = this.ghTopY(xr, T1z);
      const T1x = x - bow * (T1z / zR) * (T1z / zR);
      for (let h = 0; h < H; h++) {
        const row = half[h];
        let px: number, py: number, pz: number;
        if (row.k === 'w') {
          const s = row.p;
          const bend = gh.quarter ? gh.quarter(s) * sstep(-.56, -1, x) * sstep(gh.xRear, gh.xRear + .52, x) : 0;
          const xs2 = x - bow * Math.pow(s, 1.5) + bend;
          this.edgeAtX(xs2, e);
          const tx = W1x - e[0], ty = W1y - e[1];
          px = xs2; py = e[1] + ty * s; pz = e[0] + tx * s + gh.bulge * Math.sin(Math.PI * s);
        } else if (row.k === 'f') {
          const v = row.p, u = 1 - v;
          px = u * u * xr + 2 * u * v * xr + v * v * T1x;
          py = u * u * W1y + 2 * u * v * Ry + v * v * T1y;
          pz = u * u * W1x + 2 * u * v * Rx + v * v * T1z;
        } else {
          const d = Math.min(row.p, zR), z = zR - d;
          px = x - bow * (z / zR) * (z / zR);
          py = this.ghTopY(px, z); pz = z;
        }
        sec[h * 3] = px; sec[h * 3 + 1] = py; sec[h * 3 + 2] = pz;
      }
      for (let h = 0; h < H; h++) {
        const jl = h, jr = R - 1 - h;
        pos.set([sec[h * 3], sec[h * 3 + 1], -sec[h * 3 + 2]], (i * R + jl) * 3);
        pos.set([sec[h * 3], sec[h * 3 + 1], sec[h * 3 + 2]], (i * R + jr) * 3);
      }
    }
    const targets = [this.g.glass, this.g.body, this.g.roof, this.g.trim];
    const pick = (i: number, j: number): number => {
      const h = j < H - 1 ? j : 2 * H - 3 - j;
      const r0 = half[h], r1 = half[h + 1];
      const xm = (xs[i] + xs[Math.min(n - 1, i + 1)]) * 0.5;
      let p: number, w = 0;
      if (r0.k === 'w') p = (r0.p + r1.p) * 0.5;
      else if (r0.k === 'f') p = r0.k === r1.k ? (r0.p + r1.p) * 0.5 : (r0.p + 1) * 0.5;
      else {
        const d0 = Math.min(r0.p, zRs[i]), d1 = Math.min(r1.p, zRs[i]);
        p = (d0 + d1) * 0.5; w = zRs[i] > 0.01 ? 1 - p / zRs[i] : 1;
      }
      const b = gh.zone(xm, r0.k === 'w' ? 'wall' : r0.k === 'f' ? 'fillet' : 'top', p, w);
      return b === 'glass' ? 0 : b === 'body' ? 1 : b === 'roof' ? 2 : 3;
    };
    this.g.glass.grid(targets, n, R, pos, { flip: true, tcol: (t) => (t === 3 ? C.gloss : C.white) }, pick);
  }

  /* ----------------------------- decals ----------------------------- */

  /** Star-shaped patch lying on a surface. pts are (a, b) surface coordinates. */
  decalOn(surf: SurfFn, pts: readonly P2[], o: DecalOpts): void {
    let outline = o.smooth ? smoothClosed(pts, o.smooth) : pts.slice();
    // keep every chord short so the patch hugs curved panels instead of cutting through them
    const fine: P2[] = [];
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i], b = outline[(i + 1) % outline.length];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.035));
      for (let k = 0; k < n; k++) fine.push([lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]);
    }
    outline = fine;
    if (signedArea(outline) < 0) outline.reverse();
    const n = outline.length;
    let cx = 0, cy = 0;
    for (const p of outline) { cx += p[0]; cy += p[1]; }
    cx /= n; cy /= n;
    const rings = o.rings ?? 3, R = rings + 1;
    const pos = new Float32Array(n * R * 3);
    const P = this.P;
    surf(cx, cy, 0, P);
    const out: [number, number, number] = [P[3], P[4], P[5]];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < R; k++) {
        const fr = k / rings;
        surf(cx + (outline[i][0] - cx) * fr, cy + (outline[i][1] - cy) * fr, (o.off ?? 0.003) + (o.bulge ?? 0) * (1 - fr * fr), P);
        pos.set([P[0], P[1], P[2]], (i * R + k) * 3);
      }
    }
    const g = this.g[o.to], col = o.col || C.white;
    g.grid(g, n, R, pos, { wrapU: true, out, col });
    if (o.mirror) {
      for (let k = 2; k < pos.length; k += 3) pos[k] = -pos[k];
      g.grid(g, n, R, pos, { wrapU: true, out: [out[0], out[1], -out[2]], col });
    }
  }

  decal(pts: readonly P2[], o: DecalOpts): void { this.decalOn(this.wallSurf, pts, o); }
  capDecal(pts: readonly P2[], o: DecalOpts): void { this.decalOn(this.capSurf, pts, o); }
  ghDecal(pts: readonly P2[], o: DecalOpts): void { this.decalOn(this.ghSurf, pts, o); }

  /** Strip of the given width following a path on a surface. */
  ribbonOn(surf: SurfFn, path: readonly P2[], width: number, o: RibbonOpts): void {
    const raw = o.smooth ? smoothOpen(path, o.smooth) : path.slice();
    const pts: P2[] = [raw[0]];
    for (let i = 1; i < raw.length; i++) {
      const a = raw[i - 1], b = raw[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.03));
      for (let k = 1; k <= n; k++) pts.push([lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]);
    }
    const n = pts.length;
    const pos = new Float32Array(n * 2 * 3);
    const P = this.P;
    surf(pts[n >> 1][0], pts[n >> 1][1], 0, P);
    const out: [number, number, number] = [P[3], P[4], P[5]];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const l = Math.hypot(dx, dy) || 1;
      const px = (-dy / l) * width * 0.5, py = (dx / l) * width * 0.5;
      surf(pts[i][0] - px, pts[i][1] - py, o.off ?? 0.002, P); pos.set([P[0], P[1], P[2]], i * 6);
      surf(pts[i][0] + px, pts[i][1] + py, o.off ?? 0.002, P); pos.set([P[0], P[1], P[2]], i * 6 + 3);
    }
    const g = this.g[o.to], col = o.col || C.white;
    g.grid(g, n, 2, pos, { out, col });
    if (o.mirror) {
      for (let k = 2; k < pos.length; k += 3) pos[k] = -pos[k];
      g.grid(g, n, 2, pos, { out: [out[0], out[1], -out[2]], col });
    }
  }

  ribbon(path: readonly P2[], width: number, o: RibbonOpts): void { this.ribbonOn(this.wallSurf, path, width, o); }
  capRibbon(path: readonly P2[], width: number, o: RibbonOpts): void { this.ribbonOn(this.capSurf, path, width, o); }
  ghRibbon(path: readonly P2[], width: number, o: RibbonOpts): void { this.ribbonOn(this.ghSurf, path, width, o); }

  /* ----------------------------- helpers ----------------------------- */

  /** Perimeter position of a flank x / face |z|. */
  sx(x: number): number { return this.out.sAtX(x); }
  sz(z: number, front: boolean): number { return this.out.sAtZ(z, front); }

  /** Wall point (with offset) on the right side, mirrored to the left when asked. */
  wallPt(s: number, y: number, off = 0): [number, number, number] {
    this.wallOff(s, y, off, this.N);
    return [this.N[0], this.N[1], this.N[2]];
  }

  stats(): Record<string, number> {
    const o: Record<string, number> = {};
    for (const b of BUCKETS) o[b] = this.g[b].tris;
    return o;
  }
}

/* ---------------------------------------------------------------------- *
 *  Lamp clusters                                                         *
 *  A lamp is described by its lower and upper edge in wall coordinates   *
 *  (s, y). Internals are placed in lamp coordinates: t runs 0..1 along    *
 *  the lamp, v runs 0..1 from the lower to the upper edge, so one layout  *
 *  fits every body style.                                                 *
 * ---------------------------------------------------------------------- */

interface LampShape {
  lo: P2[]; hi: P2[];
  /** Mean length of the two edges / mean height of the lamp. */
  len: number; hgt: number;
  at(t: number, v: number): P2;
}

function lampShape(lower: readonly P2[], upper: readonly P2[]): LampShape {
  const dense = (keys: readonly P2[]): { pts: P2[]; len: number } => {
    const d = smoothOpen(keys, 5);
    const acc: number[] = [0];
    for (let i = 1; i < d.length; i++) acc.push(acc[i - 1] + Math.hypot(d[i][0] - d[i - 1][0], d[i][1] - d[i - 1][1]));
    const len = acc[acc.length - 1], n = 64, pts: P2[] = [];
    let k = 0;
    for (let i = 0; i <= n; i++) {
      const s = (len * i) / n;
      while (k < d.length - 2 && acc[k + 1] < s) k++;
      const f = clamp((s - acc[k]) / Math.max(1e-9, acc[k + 1] - acc[k]), 0, 1);
      pts.push([lerp(d[k][0], d[k + 1][0], f), lerp(d[k][1], d[k + 1][1], f)]);
    }
    return { pts, len };
  };
  const L = dense(lower), U = dense(upper), n = L.pts.length;
  let h = 0;
  for (let i = 0; i < n; i++) h += Math.hypot(U.pts[i][0] - L.pts[i][0], U.pts[i][1] - L.pts[i][1]);
  return {
    lo: L.pts, hi: U.pts, len: (L.len + U.len) * 0.5, hgt: h / n,
    at(t, v) {
      const f = clamp(t, 0, 1) * (n - 1), i = Math.min(n - 2, Math.floor(f)), u = f - i;
      const a = L.pts[i], b = L.pts[i + 1], c = U.pts[i], d = U.pts[i + 1];
      return [lerp(lerp(a[0], b[0], u), lerp(c[0], d[0], u), v), lerp(lerp(a[1], b[1], u), lerp(c[1], d[1], u), v)];
    },
  };
}

interface LampPatchOpts {
  to: Bucket;
  col?: RGB;
  /** Height above the body surface (plus a bulge across the patch). */
  off?: number; bulge?: number;
  /** Offset as a function of the position inside the patch (overrides off / bulge). */
  prof?: (t: number, v: number) => number;
  step?: number;
  /** Force the number of rows across the patch. */
  rows?: number;
  mirror?: boolean;
}

/** Structured patch of a lamp (t0..t1 along, v0..v1 across) that hugs the body with short chords. */
function lampPatch(b: CarBuilder, L: LampShape, t0: number, t1: number, v0: number, v1: number, o: LampPatchOpts): void {
  const step = o.step ?? 0.03;
  const nt = Math.max(2, Math.ceil(((t1 - t0) * L.len) / step) + 1);
  const nv = o.rows ?? Math.max(2, Math.ceil(((v1 - v0) * L.hgt) / step) + 1);
  const pos = new Float32Array(nt * nv * 3);
  const P = new Float64Array(6);
  let ox = 0, oy = 0, oz = 0;
  for (let i = 0; i < nt; i++) {
    const t = lerp(t0, t1, i / (nt - 1));
    for (let j = 0; j < nv; j++) {
      const v = lerp(v0, v1, j / (nv - 1));
      const q = L.at(t, v), w = (v - v0) / (v1 - v0);
      const off = o.prof ? o.prof((t - t0) / (t1 - t0), w) : (o.off ?? 0.003) + (o.bulge ?? 0) * (1 - (2 * w - 1) * (2 * w - 1));
      b.wallOff(q[0], q[1], off, P);
      pos.set([P[0], P[1], P[2]], (i * nv + j) * 3);
      ox += P[3]; oy += P[4]; oz += P[5];
    }
  }
  const out: [number, number, number] = [ox, oy, oz];
  const g = b.g[o.to], col = o.col || C.white;
  g.grid(g, nt, nv, pos, { out, col });
  if (o.mirror) {
    for (let k = 2; k < pos.length; k += 3) pos[k] = -pos[k];
    g.grid(g, nt, nv, pos, { out: [out[0], out[1], -out[2]], col });
  }
}

/** Patch made of horizontal rows: each row runs from s0 to s1 at height y (openings with a shaped side). */
function wallRows(b: CarBuilder, rows: readonly (readonly [number, number, number])[], nu: number, o: { to: Bucket; col?: RGB; off?: number; mirror?: boolean }): void {
  const nv = rows.length, pos = new Float32Array(nu * nv * 3), P = new Float64Array(6);
  let ox = 0, oy = 0, oz = 0;
  for (let i = 0; i < nu; i++) {
    const u = i / (nu - 1);
    for (let j = 0; j < nv; j++) {
      const [y, s0, s1] = rows[j];
      b.wallOff(lerp(s0, s1, u), y, o.off ?? 0.002, P);
      pos.set([P[0], P[1], P[2]], (i * nv + j) * 3);
      ox += P[3]; oy += P[4]; oz += P[5];
    }
  }
  const out: [number, number, number] = [ox, oy, oz];
  const g = b.g[o.to], col = o.col || C.white;
  g.grid(g, nu, nv, pos, { out, col });
  if (o.mirror) {
    for (let k = 2; k < pos.length; k += 3) pos[k] = -pos[k];
    g.grid(g, nu, nv, pos, { out: [out[0], out[1], -out[2]], col });
  }
}

/** Rows for wallRows: an opening between the centre line and a side outline, with rows at every corner height. */
function openingRows(y0: number, y1: number, corners: readonly number[], halfW: (y: number) => number, fz: (z: number) => number, S: number): [number, number, number][] {
  return fillSorted([y0, ...corners, y1], 0.03).map((y): [number, number, number] => [y, S, fz(halfW(y))]);
}

/** Round element (lens, badge) lying on the wall. */
function wallDisc(b: CarBuilder, s: number, y: number, r: number, o: { to: Bucket; col?: RGB; off?: number; bulge?: number; seg?: number; rings?: number; mirror?: boolean }): void {
  const n = o.seg ?? 8, pts: P2[] = [];
  for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; pts.push([s + Math.cos(a) * r, y + Math.sin(a) * r]); }
  b.decal(pts, { to: o.to, col: o.col, off: o.off ?? 0.006, bulge: o.bulge ?? 0, rings: o.rings ?? 1, mirror: o.mirror });
}

/** Faceted reflector cell: four flat facets dished towards the middle of the cell. */
function lampCell(b: CarBuilder, L: LampShape, t0: number, t1: number, v0: number, v1: number, o: { to: Bucket; col: RGB; lo?: number; hi?: number; mirror?: boolean }): void {
  const tm = (t0 + t1) * 0.5, vm = (v0 + v1) * 0.5, lo = o.lo ?? 0.0045, hi = o.hi ?? 0.0095;
  for (const [ta, tb, tc] of [[t0, tm, 1], [tm, t1, 0]] as const) {
    for (const [va, vb, vc] of [[v0, vm, 1], [vm, v1, 0]] as const) {
      // the corner nearest the cell centre sits lowest
      lampPatch(b, L, ta, tb, va, vb, { to: o.to, col: o.col, rows: 2, step: 1e9, mirror: o.mirror, prof: (t, v) => (t === tc && v === vc ? lo : hi) });
    }
  }
}

/** Tilted blade (grille / intake slat): its upper edge stands prouder than the lower one, so it catches the sky. */
function wallBlade(b: CarBuilder, path: readonly P2[], w: number, offTop: number, offBot: number, o: { to: Bucket; col: RGB; step?: number; mirror?: boolean }): void {
  const step = o.step ?? 0.03;
  const pts: P2[] = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], c = path[i], n = Math.max(1, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / step));
    for (let k = 1; k <= n; k++) pts.push([lerp(a[0], c[0], k / n), lerp(a[1], c[1], k / n)]);
  }
  const n = pts.length, pos = new Float32Array(n * 2 * 3), P = new Float64Array(6);
  let ox = 0, oy = 0, oz = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], c = pts[Math.min(n - 1, i + 1)];
    const dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1;
    const px = (-dy / l) * w * 0.5, py = (dx / l) * w * 0.5;
    // (s - p) is the lower edge when py > 0, i.e. when the path runs towards increasing s
    const up = py > 0;
    b.wallOff(pts[i][0] - px, pts[i][1] - py, up ? offBot : offTop, P); pos.set([P[0], P[1], P[2]], i * 6);
    b.wallOff(pts[i][0] + px, pts[i][1] + py, up ? offTop : offBot, P); pos.set([P[0], P[1], P[2]], i * 6 + 3);
    ox += P[3]; oy += P[4]; oz += P[5];
  }
  const out: [number, number, number] = [ox, oy, oz];
  const g = b.g[o.to];
  g.grid(g, n, 2, pos, { out, col: o.col });
  if (o.mirror) {
    for (let k = 2; k < pos.length; k += 3) pos[k] = -pos[k];
    g.grid(g, n, 2, pos, { out: [out[0], out[1], -out[2]], col: o.col });
  }
}

/** Projector module: chrome bezel, reflector dish and a lens dome, built in the wall frame at (s, y). */
function lampModule(b: CarBuilder, s: number, y: number, r: number, o: { rim?: number; depth?: number; seg?: number; dish?: RGB; lens?: Bucket; mirror?: boolean } = {}): void {
  const fr = b.wallFrame(s, y, 0), m2 = new THREE.Matrix4().multiplyMatrices(MIRROR_Z, fr);
  const seg = o.seg ?? 16, rim = o.rim ?? 0.012, depth = o.depth ?? 0.008, rl = r * 0.58, zf = rim - depth;
  const T = b.g.trim, H = b.g[o.lens || 'head'];
  const lseg = Math.max(8, seg - 4);
  for (const m of o.mirror ? [fr, m2] : [fr]) {
    T.lathe([[rim - 0.004, r + 0.003], [rim, r], [rim, r * 0.86]], seg, m, C.chrome);
    T.lathe([[rim, r * 0.86], [zf, rl]], seg, m, o.dish || C.chromeDark);
    H.lathe([[zf, rl], [zf + depth * 0.8, rl * 0.7], [zf + depth * 1.15, 0.0004]], lseg, m, C.white);
  }
}

/* ---------------------------------------------------------------------- *
 *  Wheels (axle along Z, outer face +Z, centred on the origin)           *
 * ---------------------------------------------------------------------- */

function spoke(g: Geo, ang: number, r0: number, r1: number, z0: number, z1: number, d0: number, d1: number, w0: number, w1: number, col: RGB): void {
  const nu = 4, nv = 8;
  const pos = new Float32Array(nu * nv * 3);
  const ca = Math.cos(ang), sa = Math.sin(ang);
  for (let i = 0; i < nu; i++) {
    const t = i / (nu - 1);
    const r = lerp(r0, r1, t), zf = lerp(z0, z1, Math.pow(t, 1.6));
    const w = lerp(w0, w1, t) * 0.5, d = lerp(d0, d1, t);
    const sec: [number, number][] = [[-w, zf], [w, zf], [w, zf], [w, zf - d], [w, zf - d], [-w, zf - d], [-w, zf - d], [-w, zf]];
    for (let j = 0; j < nv; j++) {
      const tt = sec[j][0], zz = sec[j][1], k = (i * nv + j) * 3;
      pos[k] = r * ca - tt * sa; pos[k + 1] = r * sa + tt * ca; pos[k + 2] = zz;
    }
  }
  g.grid(g, nu, nv, pos, { wrapV: true, out: [0, 0, 1], col });
}

export interface WheelOpts {
  r: number; w: number; lod: number;
  kind: 'car' | 'truck' | 'bus';
  /** Brake caliper (fixed to the upright, does not spin). */
  caliper?: Geo | null;
  caliperCol?: RGB;
  /** Hero wheel design (high-detail car wheels only). */
  style?: RimStyle;
  /** Where the dark barrel / brake backing goes (traffic); defaults to the rim with a dark colour. */
  dark?: Geo | null;
}

export function buildWheel(tire: Geo, rim: Geo, o: WheelOpts): void {
  const R = o.r, hw = o.w * 0.5;
  const hi = o.lod >= 0.9;
  const rimR = o.kind === 'car' ? R * 0.66 : R * 0.58;
  const seg = hi ? 56 : o.kind === 'car' ? 18 : 16;
  const sw = R - rimR;
  const prof: [number, number][] = [];
  if (hi) {
    prof.push([-hw * 0.84, rimR - 0.004], [-hw * 0.96, rimR + sw * 0.14], [-hw, rimR + sw * 0.45], [-hw * 0.97, rimR + sw * 0.74],
      [-hw * 0.87, R - sw * 0.2], [-hw * 0.72, R - sw * 0.06], [-hw * 0.52, R]);
    for (const [a, b] of [[0.38, 0.3], [0.06, -0.06], [-0.3, -0.38]]) {
      prof.push([hw * a, R], [hw * (a - 0.014), R - 0.008], [hw * (b + 0.014), R - 0.008], [hw * b, R]);
    }
    prof.push([hw * 0.52, R], [hw * 0.72, R - sw * 0.06], [hw * 0.87, R - sw * 0.2], [hw * 0.97, rimR + sw * 0.74], [hw, rimR + sw * 0.45],
      [hw * 0.96, rimR + sw * 0.14], [hw * 0.84, rimR - 0.004]);
  } else {
    prof.push([-hw * 0.84, rimR - 0.004], [-hw * 0.98, rimR + sw * 0.3], [-hw * 0.96, rimR + sw * 0.72], [-hw * 0.8, R - sw * 0.1], [-hw * 0.5, R],
      [hw * 0.5, R], [hw * 0.8, R - sw * 0.1], [hw * 0.96, rimR + sw * 0.72], [hw * 0.98, rimR + sw * 0.3], [hw * 0.84, rimR - 0.004]);
  }
  tire.lathe(prof, seg, null, C.rubber);
  const dark = o.dark || rim, darkCol: RGB = o.dark ? C.well : C.alloyDark;
  const H = Math.PI / 2;
  if (o.kind === 'car') {
    rim.lathe([[hw * 0.9, rimR + 0.004], [hw * 0.86, rimR - 0.006], [hw * 0.76, rimR - 0.02]], seg, null, C.alloy);
    dark.lathe([[hw * 0.76, rimR - 0.02], [hw * 0.62, rimR - 0.032], [-hw * 0.8, rimR - 0.036]], seg, null, darkCol);
    if (hi) {
      const style = o.style ?? 'twin';
      if (style === 'twin') {
        for (let k = 0; k < 5; k++) {
          for (const off of [-0.19, 0.19]) {
            spoke(rim, (k / 5) * Math.PI * 2 + off, 0.058, rimR - 0.02, hw * 0.5, hw * 0.75, 0.032, 0.022, 0.04, 0.027, C.alloy);
          }
        }
      } else if (style === 'five') {
        for (let k = 0; k < 5; k++) spoke(rim, (k / 5) * Math.PI * 2, 0.05, rimR - 0.018, hw * 0.46, hw * 0.76, 0.04, 0.026, 0.062, 0.088, C.alloy);
      } else if (style === 'multi') {
        for (let k = 0; k < 15; k++) spoke(rim, (k / 15) * Math.PI * 2, 0.056, rimR - 0.018, hw * 0.5, hw * 0.76, 0.028, 0.02, 0.017, 0.015, C.alloy);
      } else if (style === 'aero') {
        // A nearly closed, gently domed cover with a vent ring at the edge.
        rim.lathe([[hw * 0.7, rimR * 0.9], [hw * 0.8, rimR * 0.86], [hw * 0.84, rimR * 0.5], [hw * 0.74, 0.066]], seg, null, C.alloy);
        for (let k = 0; k < 20; k++) spoke(rim, (k / 20) * Math.PI * 2, rimR * 0.86, rimR - 0.012, hw * 0.74, hw * 0.76, 0.02, 0.02, 0.016, 0.02, C.alloy);
      } else {
        // Pressed steel: a dished disc with round vent holes.
        rim.lathe([[hw * 0.76, rimR - 0.02], [hw * 0.5, rimR * 0.86], [hw * 0.42, rimR * 0.62], [hw * 0.56, rimR * 0.4], [hw * 0.52, 0.066]], seg, null, C.alloy);
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2;
          rim.cyl(0.017, 0.017, 0.008, 12, M(Math.cos(a) * rimR * 0.74, Math.sin(a) * rimR * 0.74, hw * 0.47, H, 0, 0), C.well);
        }
      }
      rim.cyl(0.056, 0.068, hw * 0.44, 24, M(0, 0, hw * 0.35, H, 0, 0), C.alloy);
      rim.cyl(0.03, 0.03, 0.012, 16, M(0, 0, hw * 0.576, H, 0, 0), C.alloyDark);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + Math.PI / 5;
        rim.cyl(0.0075, 0.0075, 0.016, 8, M(Math.cos(a) * 0.044, Math.sin(a) * 0.044, hw * 0.572, H, 0, 0), C.chrome);
      }
      rim.cyl(rimR * 0.8, rimR * 0.8, 0.022, 36, M(0, 0, 0.012, H, 0, 0), C.disc);
      rim.cyl(0.086, 0.086, 0.05, 20, M(0, 0, 0.036, H, 0, 0), C.alloyDark);
    } else {
      const zf = hw * 0.72;
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2, rm = (rimR + 0.03) * 0.5;
        rim.box(rimR - 0.07, 0.045, 0.02, M(Math.cos(a) * rm, Math.sin(a) * rm, zf, 0, 0, a), C.alloy);
      }
      rim.cyl(0.05, 0.062, 0.03, 10, M(0, 0, zf, H, 0, 0), C.alloy);
      dark.cyl(rimR - 0.03, rimR - 0.03, 0.01, seg, M(0, 0, zf - 0.05, H, 0, 0), darkCol);
    }
  } else {
    rim.lathe([[hw * 0.9, rimR + 0.004], [hw * 0.84, rimR - 0.012], [hw * 0.62, rimR - 0.03], [hw * 0.5, rimR * 0.6],
      [hw * 0.44, rimR * 0.34], [hw * 0.5, 0.08]], seg, null, C.alloy);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      dark.cyl(0.032, 0.032, 0.014, 8, M(Math.cos(a) * rimR * 0.66, Math.sin(a) * rimR * 0.66, hw * 0.53, H, 0, 0), darkCol);
    }
    rim.cyl(0.078, 0.09, 0.07, 10, M(0, 0, hw * 0.52, H, 0, 0), C.alloy);
    dark.lathe([[hw * 0.62, rimR - 0.03], [-hw * 0.8, rimR - 0.036]], seg, null, darkCol);
  }
  if (o.caliper) {
    const g = o.caliper, zc = 0.012, hz = 0.05, rIn = rimR * 0.52, rOut = rimR * 0.87, a0 = -0.55, a1 = 0.55, nu = 6, nv = 8;
    const pos = new Float32Array(nu * nv * 3);
    for (let i = 0; i < nu; i++) {
      const a = lerp(a0, a1, i / (nu - 1)), ca = Math.cos(a), sa = Math.sin(a);
      const sec: [number, number][] = [[rOut, zc + hz], [rIn, zc + hz], [rIn, zc + hz], [rIn, zc - hz], [rIn, zc - hz], [rOut, zc - hz], [rOut, zc - hz], [rOut, zc + hz]];
      for (let j = 0; j < nv; j++) pos.set([sec[j][0] * ca, sec[j][0] * sa, sec[j][1]], (i * nv + j) * 3);
    }
    const col = o.caliperCol || C.caliper;
    g.grid(g, nu, nv, pos, { wrapV: true, out: [0, 0, 1], col });
    for (const i of [0, nu - 1]) {
      const a = i === 0 ? a0 : a1, ca = Math.cos(a), sa = Math.sin(a);
      const q = new Float32Array([rOut * ca, rOut * sa, zc + hz, rIn * ca, rIn * sa, zc + hz, rIn * ca, rIn * sa, zc - hz, rOut * ca, rOut * sa, zc - hz]);
      g.grid(g, 2, 2, q, { out: [i === 0 ? sa : -sa, i === 0 ? -ca : ca, 0], col });
    }
  }
}

/* ---------------------------------------------------------------------- *
 *  Hero hatchback / crossover                                            *
 * ---------------------------------------------------------------------- */

const HERO: CarSpec = {
  name: 'hero',
  lod: 1,
  xR: -2.17, xF: 2.17, hw: 0.915,
  hwKeys: [[-2.17, 0.845], [-1.37, 0.913], [0, 0.915], [1.33, 0.905], [2.17, 0.8]],
  cornerR: 0.27, cornerF: 0.32, bowR: 0.035, bowF: 0.055,
  flankTop: [[-2.17, 1.03], [-1.37, 1.012], [-0.3, 0.99], [0.75, 0.958], [1.33, 0.905], [2.17, 0.795]],
  faceTopF: [[0, 0.775], [0.9, 0.8]],
  faceTopR: [[0, 1.02], [0.9, 1.03]],
  flankBot: [[-2.17, 0.27], [-1.37, 0.21], [0, 0.205], [1.33, 0.205], [2.17, 0.22]],
  faceBotF: [[0, 0.245], [0.9, 0.215]],
  faceBotR: [[0, 0.33], [0.9, 0.27]],
  profFlank: [[0, 0.078], [0.06, 0.046], [0.14, 0.022, 1], [0.24, 0.01], [0.42, 0], [0.62, 0.004], [0.78, 0.012], [0.88, 0.022, 1], [0.94, 0.036], [0.975, 0.052], [1, 0.072]],
  profFaceF: [[0, 0.062], [0.08, 0.03], [0.2, 0.008], [0.42, 0], [0.62, 0.006], [0.8, 0.016], [0.9, 0.03, 1], [0.96, 0.048], [1, 0.07]],
  profFaceR: [[0, 0.05], [0.1, 0.02], [0.3, 0], [0.6, 0.004], [0.82, 0.014], [0.92, 0.028, 1], [0.97, 0.045], [1, 0.065]],
  crown: 0.055,
  arches: [{ x: 1.33, r: 0.395, yc: 0.35 }, { x: -1.37, r: 0.395, yc: 0.35 }],
  caps: [[0.86, 2.17]],
  tub: { x0: -2.2, x1: 0.84, floor: 0.36 },
  claddingT: 0.115,
  wellDepth: 0.34,
  archTrim: 0.045,
  wheel: { r: 0.345, w: 0.235, z: 0.785, xf: 1.33, xr: -1.37, kind: 'car', caliper: true },
  greenhouse: {
    xFront: 0.86, xRear: -2.27,
    riseC: [[0.86, 0], [0.1, 0.395], [-0.75, 0.41], [-1.62, 0.348], [-2.27, 0]],
    riseR: [[0.69, 0], [-0.07, 0.4], [-0.75, 0.412], [-1.54, 0.306], [-2.15, 0]],
    riseRad: [0, 0.17, 1.4, 0.13, 0],
    tumble: [[0.69, 0], [-0.07, 0.135], [-0.75, 0.15], [-1.54, 0.166], [-2.15, 0.035], [-2.27, 0]],
    bowF: 0.17, bowR: 0.12, bowX: -0.8,
    topPow: 2.3, fillet: 0.04, bulge: 0.012, pillarW: 0.05,
    step: 0.075,
    quarter: s => .15 * sstep(.42, .03, s) - .06 * Math.sin(s * Math.PI),
    features: [0.83, 0.6, 0.14, -0.25, -0.33, -0.99, -1.03, -1.4, -1.62, -1.67, -2.22],
    zone: (x, kind, p) => {
      if (kind === 'top') {
        if (x > 0.1) {
          if (p < 0.05) return 'body';
          if (x > 0.83 || x < 0.14) return 'trim';
          return 'glass';
        }
        if (x < -1.62) {
          if (p < 0.075) return 'body';
          if (x > -1.67 || x < -2.22) return 'body';
          return 'glass';
        }
        return 'roof';
      }
      if (kind === 'fillet') return x > 0.1 || x < -1.62 ? 'body' : 'trim';
      if (p > 0.945 || p < 0.055) return 'trim';
      if (x > 0.6 || x < -1.4) return 'body';
      if ((x < -0.25 && x > -0.33) || (x < -0.99 && x > -1.03)) return 'trim';
      return 'glass';
    },
  },
};

function dressHero(b: CarBuilder): void {
  const sx = (x: number): number => b.sx(x);
  const fz = (z: number): number => b.sz(z, true);
  const rz = (z: number): number => b.sz(z, false);
  const S = b.out.S;
  const T = b.g.trim, D = b.g.dark, I = b.g.interior;
  const shut = (path: P2[], mirror = true): void => b.ribbon(path, 0.007, { to: 'trim', col: C.gloss, off: 0.0016, mirror });

  /* --- panel gaps --- */
  shut([[sx(0.72), 0.3], [sx(0.72), 0.945]]);
  shut([[sx(-0.29), 0.3], [sx(-0.29), 0.975]]);
  {
    const a = b.spec.arches[1], r = a.r + 0.055;
    const path: P2[] = [[sx(-0.925), 0.3]];
    for (let k = 0; k <= 8; k++) { const th = (6 + (52 * k) / 8) * (Math.PI / 180); path.push([sx(a.x + r * Math.cos(th)), a.yc + r * Math.sin(th)]); }
    path.push([sx(a.x + r * Math.cos(58 * Math.PI / 180)), 0.985]);
    shut(path, true);
  }
  shut([[sx(0.72), 0.3], [sx(-0.925), 0.3]]);
  b.ribbon([[sx(1.725), 0.5], [sx(1.9), 0.497], [sx(2.0), 0.492], [fz(0.6), 0.487], [S, 0.487]], 0.007, { to: 'trim', col: C.gloss, off: 0.0016, mirror: true, smooth: 3 });
  b.ribbon([[sx(-1.765), 0.56], [sx(-1.95), 0.56], [sx(-2.03), 0.562], [rz(0.6), 0.565], [0, 0.565]], 0.007, { to: 'trim', col: C.gloss, off: 0.0016, mirror: true, smooth: 3 });
  shut([[rz(0.66), 1.0], [rz(0.66), 0.565]]);
  {
    const path: P2[] = [];
    for (let k = 0; k <= 20; k++) { const a = (k / 20) * Math.PI * 2; path.push([sx(-1.84 + Math.cos(a) * 0.075), 0.8 + Math.sin(a) * 0.075]); }
    b.ribbon(path, 0.006, { to: 'trim', col: C.gloss, off: 0.0016 });
  }
  // bonnet: sides + leading edge + cowl strip
  {
    const side: P2[] = [];
    for (let x = 0.9; x <= 1.96; x += 0.106) side.push([x, b.capEdgeZ(x) - 0.085]);
    b.capRibbon(side, 0.007, { to: 'trim', col: C.gloss, off: 0.0016, mirror: true });
    const ze = b.capEdgeZ(1.96) - 0.085;
    b.capRibbon([[1.96, -ze], [1.96, ze]], 0.007, { to: 'trim', col: C.gloss, off: 0.0016 });
    b.capRibbon([[0.875, -0.74], [0.875, 0.74]], 0.05, { to: 'dark', col: C.plastic, off: 0.002 });
  }
  /* --- front fascia --- */
  // grille: gloss-black opening, chrome frame, four tilted blades over a mesh of thin uprights, badge
  {
    const outline: P2[] = [[S, 0.552], [fz(0.33), 0.552], [fz(0.37), 0.6], [fz(0.37), 0.69], [fz(0.33), 0.722], [S, 0.722]];
    const halfW = (y: number): number => (y < 0.6 ? lerp(0.33, 0.37, (y - 0.552) / 0.048) : y > 0.69 ? lerp(0.37, 0.33, (y - 0.69) / 0.032) : 0.37);
    wallRows(b, openingRows(0.552, 0.722, [0.6, 0.69], halfW, fz, S), 14, { to: 'trim', col: C.gloss, off: 0.002, mirror: true });
    for (let z = 0.055; z < 0.34; z += 0.055) b.ribbon([[fz(z), 0.56], [fz(z), 0.714]], 0.006, { to: 'trim', col: C.satin, off: 0.0055, mirror: true });
    for (const y of [0.58, 0.619, 0.658, 0.697]) wallBlade(b, [[fz(halfW(y) - 0.014), y], [S, y]], 0.017, 0.011, 0.004, { to: 'trim', col: C.satin, mirror: true });
    b.ribbon(outline, 0.012, { to: 'trim', col: C.chrome, off: 0.01, mirror: true });
    // badge: a black boss with a chamfered chrome ring and a chrome diamond (all of it faces straight out,
    // so the headlight spot that sits inside the nose cannot pick it out at night)
    {
      const fr = b.wallFrame(S, 0.637, 0);
      T.lathe([[0.002, 0.047], [0.013, 0.047]], 18, fr, C.gloss);
      T.lathe([[0.013, 0.047], [0.017, 0.042], [0.017, 0.034]], 18, fr, C.chrome);
      T.lathe([[0.0145, 0.034], [0.0145, 0.0004]], 18, fr, C.gloss);
      T.lathe([[0.0165, 0.017], [0.0165, 0.0004]], 4, fr, C.chrome);
    }
  }
  // lower intake: black opening with a satin frame and three tilted blades
  {
    const outline: P2[] = [[S, 0.295], [fz(0.5), 0.295], [fz(0.57), 0.35], [fz(0.53), 0.432], [S, 0.432]];
    const halfW = (y: number): number => (y < 0.35 ? lerp(0.5, 0.57, (y - 0.295) / 0.055) : lerp(0.57, 0.53, (y - 0.35) / 0.082));
    wallRows(b, openingRows(0.295, 0.432, [0.35], halfW, fz, S), 20, { to: 'dark', col: C.well, off: 0.002, mirror: true });
    for (let z = 0.1; z < 0.5; z += 0.1) b.ribbon([[fz(z), 0.3], [fz(z), 0.427]], 0.006, { to: 'trim', col: C.satin, off: 0.0055, mirror: true });
    for (const y of [0.325, 0.364, 0.403]) wallBlade(b, [[fz(halfW(y) - 0.014), y], [S, y]], 0.016, 0.011, 0.004, { to: 'trim', col: C.satin, mirror: true });
    b.ribbon(outline, 0.012, { to: 'trim', col: C.satin, off: 0.009, mirror: true });
  }
  // side air curtains + fog lamps
  b.decal([[fz(0.63), 0.31], [fz(0.79), 0.325], [fz(0.8), 0.45], [fz(0.66), 0.46]], { to: 'dark', col: C.gloss, off: 0.002, bulge: 0.002, rings: 4, mirror: true, smooth: 3 });
  lampModule(b, fz(0.715), 0.4, 0.03, { mirror: true, seg: 16 });
  // splitter lip
  b.ribbon([[fz(0.86), 0.262], [fz(0.5), 0.255], [S, 0.252]], 0.03, { to: 'dark', col: C.plastic, off: 0.004, mirror: true, smooth: 3 });

  /* --- headlights --- */
  // Black housing under a clear lens; behind it two projector modules, a row of reflector cells and the
  // indicator, with the daytime-running strip along the top edge.
  {
    const hl = lampShape(
      [[fz(0.405), 0.613], [fz(0.432), 0.5985], [fz(0.56), 0.59], [sx(1.99), 0.612], [sx(1.8), 0.662], [sx(1.735), 0.705]],
      [[fz(0.405), 0.691], [fz(0.432), 0.7045], [fz(0.56), 0.714], [sx(1.99), 0.73], [sx(1.8), 0.737], [sx(1.735), 0.705]],
    );
    const lens = (t: number, v: number): number => 0.0035 + 0.0125 * Math.min(1 - (2 * v - 1) ** 4, 1 - (2 * t - 1) ** 10);
    const step = 0.022;
    lampPatch(b, hl, 0, 1, 0, 1, { to: 'trim', col: C.gloss, off: 0.002, bulge: 0.001, step, mirror: true });
    lampPatch(b, hl, 0, 1, 0, 1, { to: 'glass', prof: lens, step, mirror: true });
    lampPatch(b, hl, 0.03, 0.85, 0.8, 0.955, {
      to: 'head', rows: 3, step, mirror: true,
      prof: (t, v) => lens(lerp(0.03, 0.85, t), lerp(0.8, 0.955, v)) + 0.0015,
    });
    for (const [t, r, seg] of [[0.17, 0.031, 20], [0.335, 0.025, 16]] as const) {
      const q = hl.at(t, 0.46);
      lampModule(b, q[0], q[1], r, { mirror: true, seg });
    }
    for (let k = 0; k < 4; k++) lampCell(b, hl, 0.455 + k * 0.1, 0.535 + k * 0.1, 0.4, 0.74, { to: 'trim', col: C.chromeDark, mirror: true });
    lampPatch(b, hl, 0.44, 0.9, 0.12, 0.27, { to: 'lens', col: C.amber, off: 0.0055, step: 0.03, mirror: true });
  }

  /* --- tail lights --- */
  // Black bezel around a tinted red lens, with two red light guides, the indicator and the reversing lamp.
  {
    const tl = lampShape(
      [[rz(0.36), 0.864], [rz(0.385), 0.851], [rz(0.62), 0.843], [sx(-1.93), 0.863], [sx(-1.77), 0.905], [sx(-1.745), 0.955]],
      [[rz(0.36), 0.966], [rz(0.385), 0.979], [rz(0.62), 0.987], [sx(-1.93), 0.977], [sx(-1.745), 0.955]],
    );
    const step = 0.022;
    lampPatch(b, tl, 0, 1, 0, 1, { to: 'trim', col: C.gloss, off: 0.002, bulge: 0.001, step, mirror: true });
    lampPatch(b, tl, 0.025, 0.97, 0.07, 0.93, { to: 'trim', col: C.lensRed, off: 0.0035, bulge: 0.002, step, mirror: true });
    lampPatch(b, tl, 0.045, 0.93, 0.66, 0.88, { to: 'tail', off: 0.008, bulge: 0.002, step, mirror: true });
    lampPatch(b, tl, 0.045, 0.76, 0.12, 0.32, { to: 'tail', off: 0.008, bulge: 0.002, step, mirror: true });
    lampPatch(b, tl, 0.06, 0.34, 0.42, 0.56, { to: 'lens', col: C.amber, off: 0.007, step: 0.03, mirror: true });
    lampPatch(b, tl, 0.39, 0.64, 0.43, 0.55, { to: 'lens', col: C.clear, off: 0.007, step: 0.03, mirror: true });
    for (let k = 0; k < 3; k++) lampCell(b, tl, 0.69 + k * 0.075, 0.745 + k * 0.075, 0.34, 0.64, { to: 'lens', col: C.red, lo: 0.0045, hi: 0.0085, mirror: true });
  }
  b.ribbon([[rz(0.34), 0.94], [0, 0.94]], 0.016, { to: 'trim', col: C.chrome, off: 0.005, mirror: true });
  // reflectors + rear diffuser + exhausts
  b.ribbon([[rz(0.5), 0.45], [rz(0.72), 0.45]], 0.022, { to: 'lens', col: C.red, off: 0.004, mirror: true });
  b.decal([[0, 0.34], [rz(0.5), 0.34], [rz(0.55), 0.4], [rz(0.48), 0.435], [0, 0.435]], { to: 'dark', col: C.plastic, off: 0.004, rings: 3, mirror: true });
  for (const z of [0.53]) {
    T.cyl(0.04, 0.04, 0.13, 14, M(-2.1, 0.385, z, 0, 0, Math.PI / 2), C.chrome, true);
    D.cyl(0.031, 0.031, 0.134, 12, M(-2.102, 0.385, z, 0, 0, Math.PI / 2), C.well, true);
  }
  // side markers: a dark base with the lens set into it
  for (const [x, y, col] of [[1.62, 0.726, C.amber], [-1.66, 0.79, C.red]] as const) {
    b.decal([[sx(x - 0.052), y - 0.02], [sx(x + 0.052), y - 0.02], [sx(x + 0.052), y + 0.02], [sx(x - 0.052), y + 0.02]], { to: 'trim', col: C.gloss, off: 0.002, rings: 1, mirror: true });
    b.decal([[sx(x - 0.042), y - 0.012], [sx(x + 0.042), y - 0.012], [sx(x + 0.042), y + 0.012], [sx(x - 0.042), y + 0.012]], { to: 'lens', col, off: 0.0045, bulge: 0.002, rings: 1, mirror: true });
  }

  /* --- mirrors, handles --- */
  {
    const e = new Float64Array(2);
    b.edgeAtX(0.6, e);
    const y = e[1], z = e[0];
    b.g.body.rbox(0.105, 0.115, 0.17, 0.045, 3, M(0.6, y + 0.1, z + 0.115), C.white, true);
    T.rbox(0.085, 0.045, 0.13, 0.02, 2, M(0.61, y + 0.04, z + 0.04), C.gloss, true);
    T.box(0.006, 0.085, 0.14, M(0.546, y + 0.1, z + 0.115), C.gloss, true);
    for (const hx of [0.04, -0.8]) {
      T.rbox(0.17, 0.026, 0.03, 0.012, 2, b.wallFrame(sx(hx), hx > 0 ? 0.886 : 0.89, 0.012), C.chrome, true);
      D.rbox(0.12, 0.03, 0.012, 0.005, 1, b.wallFrame(sx(hx), hx > 0 ? 0.886 : 0.89, 0.003), C.gloss, true);
    }
  }

  /* --- roof furniture --- */
  {
    // rear spoiler: continues the roof over the tailgate glass
    const gh = b.spec.greenhouse!;
    const xr = -1.62, zr = 0.61, nu = 11, nv = 4;
    const pos = new Float32Array(nu * nv * 3);
    for (let i = 0; i < nu; i++) {
      const z = lerp(-zr, zr, i / (nu - 1));
      const xe = xr + gh.bowR * (z / 0.7) * (z / 0.7);
      const y0 = b.ghTopY(xe, Math.abs(z)) + 0.004;
      pos.set([xe + 0.03, y0, z], (i * nv) * 3);
      pos.set([xe - 0.1, y0 - 0.012, z], (i * nv + 1) * 3);
      pos.set([xe - 0.1, y0 - 0.036, z], (i * nv + 2) * 3);
      pos.set([xe + 0.02, y0 - 0.03, z], (i * nv + 3) * 3);
    }
    b.g.roof.grid(b.g.roof, nu, nv, pos, { out: [0, 1, 0] });
    T.box(0.012, 0.012, 0.42, M(xr - 0.1, b.ghTopY(xr, 0) - 0.026, 0), C.gloss);
    b.g.tail.box(0.008, 0.008, 0.36, M(xr - 0.107, b.ghTopY(xr, 0) - 0.026, 0), C.white);
    // shark fin
    T.cyl(0.004, 0.04, 0.12, 8, M(-1.36, b.ghTopY(-1.36, 0) + 0.045, 0, 0, 0, -0.5, 1.5, 1, 0.35), C.gloss);
    // wipers
    for (const [z0, z1] of [[-0.62, -0.08], [0.06, 0.6]]) {
      const xw = 0.775, yw = b.ghTopY(xw, (z0 + z1) * 0.5);
      T.box(0.02, 0.016, z1 - z0, M(xw, yw + 0.014, (z0 + z1) * 0.5, 0, 0, 0.55), C.gloss);
    }
    // rear wiper: a blade lying across the tailgate glass at a constant height, on a pivot at the glass base
    {
      const y0 = b.ghTopY(-2.12, 0.05);
      const path: P2[] = [];
      for (let z = -0.12; z <= 0.3001; z += 0.06) {
        let lo = -2.24, hi = -1.98;
        for (let k = 0; k < 20; k++) { const mid = (lo + hi) * 0.5; if (b.ghTopY(mid, z) > y0) hi = mid; else lo = mid; }
        path.push([(lo + hi) * 0.5, z]);
      }
      b.ghRibbon(path, 0.018, { to: 'trim', col: C.gloss, off: 0.006 });
      T.box(0.03, 0.02, 0.03, M(-2.2, b.ghTopY(-2.2, 0) + 0.008, 0), C.gloss);
    }
  }

  /* --- interior --- */
  I.rbox(0.4, 0.2, 1.5, 0.06, 2, M(0.6, 0.83, 0, 0, 0, -0.12), C.dash);
  I.rbox(0.16, 0.07, 0.34, 0.03, 2, M(0.5, 0.945, -0.37), C.dash);
  I.box(0.012, 0.13, 0.26, M(0.47, 0.93, 0, 0, 0, -0.2), C.gloss);
  I.rbox(0.9, 0.2, 0.2, 0.04, 2, M(-0.05, 0.47, 0), C.dash);
  I.torus(0.18, 0.016, 8, 22, M(0.36, 0.875, -0.37, 0, -Math.PI / 2, -0.436), C.gloss);
  I.cyl(0.03, 0.03, 0.22, 8, M(0.45, 0.835, -0.37, 1.138, -Math.PI / 2, 0), C.dash);
  for (const z of [-0.37, 0.37]) {
    I.rbox(0.5, 0.13, 0.5, 0.05, 2, M(-0.1, 0.5, z, 0, 0, -0.06), C.seat);
    I.rbox(0.13, 0.6, 0.48, 0.05, 2, M(-0.4, 0.82, z, 0, 0, 0.3), C.seat);
    I.rbox(0.09, 0.19, 0.26, 0.04, 2, M(-0.52, 1.19, z, 0, 0, 0.3), C.seat);
  }
  I.rbox(0.48, 0.13, 1.32, 0.05, 2, M(-1.02, 0.5, 0, 0, 0, -0.05), C.seatDark);
  I.rbox(0.13, 0.56, 1.32, 0.05, 2, M(-1.3, 0.8, 0, 0, 0, 0.28), C.seatDark);
  for (const z of [-0.36, 0.36]) I.rbox(0.09, 0.17, 0.24, 0.04, 2, M(-1.4, 1.14, z, 0, 0, 0.28), C.seatDark);
  I.box(0.72, 0.03, 1.3, M(-1.72, 0.985, 0), C.dash);
}

/* ---------------------------------------------------------------------- *
 *  Ambient traffic variants                                              *
 * ---------------------------------------------------------------------- */

interface CarDress {
  headY: [number, number]; headZ: number; headX: number;
  tailY: [number, number]; tailZ: number; tailX: number;
  grille: [number, number, number];
  intake: [number, number, number];
  doors: number[]; handles: number[];
  mirror: number;
  plateF: number; plateR: number;
  sill: number; bumperF: number; bumperR: number;
  exhaust?: number;
  taxi?: boolean;
  archDoor?: number;
  bonnet?: boolean;
}

function dressCar(b: CarBuilder, d: CarDress): void {
  b.plateY = [d.plateF, d.plateR];
  const o = b.out, S = o.S, xe = o.xFlankEnd, xr = o.xFlankStart;
  const sx = (x: number): number => o.sAtX(x);
  const fz = (z: number): number => o.sAtZ(z, true);
  const rz = (z: number): number => o.sAtZ(z, false);
  const T = b.g.trim, D = b.g.dark;
  const e = new Float64Array(2);
  const shut = (path: P2[], w = 0.009): void => b.ribbon(path, w, { to: 'trim', col: C.gloss, off: 0.002, mirror: true });

  // lamps: glossy housing, daytime-running strip and projector lenses in front, two red light guides behind
  const step = 0.025;
  const [h0, h1] = d.headY;
  const head = lampShape(
    [[fz(d.headZ), h0 + 0.012], [fz(d.headZ + 0.16), h0], [sx(xe), h0 + 0.012], [sx(d.headX), h0 + 0.05]],
    [[fz(d.headZ), h1 - 0.012], [fz(d.headZ + 0.16), h1], [sx(xe), h1 - 0.008], [sx(d.headX), h1 - 0.045]],
  );
  lampPatch(b, head, 0, 1, 0, 1, { to: 'glass', off: 0.003, bulge: 0.002, step, mirror: true });
  lampPatch(b, head, 0.05, 0.86, 0.74, 0.94, { to: 'head', off: 0.008, step, mirror: true });
  for (const [t, k] of [[0.26, 1], [0.45, 0.85], [0.62, 0.7]] as const) {
    const q = head.at(t, 0.4);
    wallDisc(b, q[0], q[1], (h1 - h0) * 0.2 * k, { to: 'head', off: 0.009, bulge: 0.002, seg: 10, rings: 2, mirror: true });
  }
  const [t0, t1] = d.tailY;
  const tail = lampShape(
    [[rz(d.tailZ), t0 + 0.012], [rz(d.tailZ + 0.2), t0], [sx(xr), t0 + 0.012], [sx(d.tailX), t0 + 0.045]],
    [[rz(d.tailZ), t1 - 0.012], [rz(d.tailZ + 0.2), t1], [sx(xr), t1 - 0.008], [sx(d.tailX), t1 - 0.045]],
  );
  if (b.spec.lod < .9) {
    lampPatch(b, tail, 0, 1, 0, 1, { to: 'glass', off: 0.003, bulge: 0.002, step, mirror: true });
    lampPatch(b, tail, 0.05, 0.93, 0.6, 0.9, { to: 'tail', off: 0.008, step, mirror: true });
    lampPatch(b, tail, 0.05, 0.8, 0.1, 0.36, { to: 'tail', off: 0.008, step, mirror: true });
  } else if (b.spec.name !== 'van') {
    lampPatch(b, tail, 0, 1, 0, 1, { to: 'glass', off: 0.003, bulge: 0.002, step, mirror: true });
    lampPatch(b, tail, .02, .97, .08, .94, { to: 'trim', col: C.lensRed, off: .006, step, mirror: true });
    lampPatch(b, tail, .15, .68, .39, .51, { to: 'lens', col: C.clear, off: .009, step, mirror: true });
  }

  // grille (glossy panel, raised slats over thin uprights, frame, badge), lower intake, plates
  const [gz, g0, g1] = d.grille;
  if (gz > 0 && b.spec.lod < .9) {
    const outline: P2[] = [[S, g0], [fz(gz), g0], [fz(gz + 0.03), (g0 + g1) * 0.5], [fz(gz), g1], [S, g1]];
    b.decal(outline, { to: 'glass', off: 0.003, rings: 2, mirror: true });
    const n = g1 - g0 > 0.16 ? 3 : 2;
    for (let z = gz * 0.28; z < gz - 0.03; z += gz * 0.28) b.ribbon([[fz(z), g0 + 0.006], [fz(z), g1 - 0.006]], 0.006, { to: 'dark', off: 0.0055, mirror: true });
    for (let k = 0; k < n; k++) {
      const y = g0 + ((k + 0.5) / n) * (g1 - g0);
      b.ribbon([[fz(gz - 0.012), y], [S, y]], 0.016, { to: 'dark', off: 0.007, mirror: true });
    }
    b.ribbon(outline, 0.012, { to: 'trim', off: 0.009, mirror: true });
    const p = b.wallPt(S, (g0 + g1) * 0.5, 0.012);
    // Not in the rim bucket on the player's car: that one is drawn once per wheel.
    (b.spec.lod >= 0.9 ? b.g.trim : b.g.rim).cyl(0.036, 0.036, 0.008, b.spec.lod >= 0.9 ? 24 : 10, M(p[0], p[1], 0, 0, 0, Math.PI / 2), C.alloy);
  }
  const [iz, i0, i1] = d.intake;
  b.decal([[S, i0], [fz(iz), i0], [fz(iz + 0.05), (i0 + i1) * 0.5], [fz(iz), i1], [S, i1]], { to: 'dark', col: C.gloss, off: 0.003, bulge: 0.003, rings: 3, mirror: true });
  for (const y of [i0 + (i1 - i0) * 0.33, i0 + (i1 - i0) * 0.67]) b.ribbon([[fz(iz - 0.02), y], [S, y]], 0.014, { to: 'trim', col: C.satin, off: 0.007, mirror: true });
  {
    const p = b.wallPt(S, d.plateF, 0.008);
    D.box(0.02, 0.13, 0.5, M(p[0], p[1], 0), C.satin);
    const q = b.wallPt(0, d.plateR, 0.008);
    D.box(0.02, 0.13, 0.5, M(q[0], q[1], 0), C.satin);
  }

  // doors, handles, bumpers
  for (const x of d.doors) {
    b.edgeAtX(x, e);
    shut([[sx(x), d.sill], [sx(x), e[1] - 0.01]]);
  }
  if (d.archDoor !== undefined) {
    const a = b.spec.arches.find((q) => q.x < 0)!;
    const r = a.r + 0.05;
    const path: P2[] = [[sx(a.x + r + 0.01), d.sill]];
    for (let k = 0; k <= 6; k++) { const th = (8 + (50 * k) / 6) * (Math.PI / 180); path.push([sx(a.x + r * Math.cos(th)), a.yc + r * Math.sin(th)]); }
    b.edgeAtX(d.archDoor, e);
    path.push([sx(d.archDoor), e[1] - 0.01]);
    shut(path);
  }
  if (d.doors.length) shut([[sx(d.doors[0]), d.sill], [sx(d.doors[d.doors.length - 1]), d.sill]]);
  const fx0 = b.spec.arches[0].x + b.spec.arches[0].r, rx0 = b.spec.arches[b.spec.arches.length - 1].x - b.spec.arches[b.spec.arches.length - 1].r;
  b.ribbon([[sx(fx0 + 0.005), d.bumperF + 0.03], [sx(xe), d.bumperF + 0.01], [fz(0.6), d.bumperF], [S, d.bumperF]], 0.009, { to: 'trim', col: C.gloss, off: 0.002, mirror: true, smooth: 2 });
  b.ribbon([[sx(rx0 - 0.005), d.bumperR + 0.03], [sx(xr), d.bumperR + 0.01], [rz(0.6), d.bumperR], [0, d.bumperR]], 0.009, { to: 'trim', col: C.gloss, off: 0.002, mirror: true, smooth: 2 });
  for (const hx of d.handles) {
    b.edgeAtX(hx, e);
    T.rbox(0.16, 0.028, 0.03, 0.012, 1, b.wallFrame(sx(hx), e[1] - 0.085, 0.012), C.gloss, true);
  }
  // mirrors
  b.edgeAtX(d.mirror, e);
  b.g.body.rbox(0.11, 0.12, 0.19, 0.045, 2, M(d.mirror, e[1] + 0.1, e[0] + 0.125), C.white, true);
  T.rbox(0.09, 0.05, 0.14, 0.02, 1, M(d.mirror + 0.01, e[1] + 0.04, e[0] + 0.04), C.gloss, true);
  // bonnet shut lines
  if (d.bonnet !== false) {
    const cap = b.spec.caps[0];
    const side: P2[] = [];
    for (let x = cap[0] + 0.06; x < xe - 0.1; x += 0.16) side.push([x, b.capEdgeZ(x) - 0.09]);
    if (side.length > 1) b.capRibbon(side, 0.009, { to: 'trim', col: C.gloss, off: 0.002, mirror: true });
  }
  // wipers
  if (b.spec.greenhouse) {
    const gh = b.spec.greenhouse;
    const xw = gh.xFront - 0.1;
    for (const [z0, z1] of [[-0.6, -0.06], [0.08, 0.62]]) {
      const yw = b.ghTopY(xw, (z0 + z1) * 0.5);
      const slope = Math.atan2(b.ghTopY(xw - 0.15, 0) - b.ghTopY(xw + 0.15, 0), 0.3);
      T.box(0.02, 0.016, z1 - z0, M(xw, yw + 0.014, (z0 + z1) * 0.5, 0, 0, slope), C.gloss);
    }
  }
  if (d.exhaust !== undefined && b.spec.lod < .9) {
    T.cyl(0.036, 0.036, 0.12, 10, M(b.spec.xR + 0.06, d.exhaust, 0.42, 0, 0, Math.PI / 2), C.chrome, true);
  }
  if (d.taxi) {
    const gh = b.spec.greenhouse!;
    const x = (gh.riseC[2][0] + gh.riseC[1][0]) * 0.5 - 0.1, y = b.ghTopY(x, 0);
    b.g.sign.rbox(0.2, 0.13, 0.52, 0.035, 2, M(x, y + 0.07, 0), C.white);
    T.box(0.24, 0.02, 0.56, M(x, y + 0.012, 0), C.gloss);
  }
}

const HATCH: CarSpec = {
  name: 'hatchback', lod: 0.5,
  xR: -2.05, xF: 2.05, hw: 0.89,
  hwKeys: [[-2.05, 0.82], [-1.33, 0.885], [0, 0.89], [1.25, 0.88], [2.05, 0.78]],
  cornerR: 0.25, cornerF: 0.3, bowR: 0.03, bowF: 0.05,
  flankTop: [[-2.05, 1.0], [-1.33, 0.985], [-0.2, 0.96], [0.7, 0.93], [1.25, 0.88], [2.05, 0.775]],
  faceTopF: [[0, 0.76], [0.9, 0.78]], faceTopR: [[0, 0.99], [0.9, 1.0]],
  flankBot: [[-2.05, 0.26], [-1.33, 0.2], [0, 0.195], [1.25, 0.195], [2.05, 0.21]],
  faceBotF: [[0, 0.235], [0.9, 0.205]], faceBotR: [[0, 0.31], [0.9, 0.26]],
  profFlank: [[0, 0.07], [0.08, 0.035], [0.2, 0.012], [0.42, 0], [0.7, 0.008], [0.88, 0.022], [0.95, 0.04], [1, 0.068]],
  profFaceF: [[0, 0.055], [0.1, 0.022], [0.4, 0], [0.7, 0.01], [0.9, 0.03], [0.96, 0.048], [1, 0.068]],
  profFaceR: [[0, 0.045], [0.12, 0.016], [0.35, 0], [0.7, 0.008], [0.9, 0.026], [0.96, 0.044], [1, 0.062]],
  crown: 0.05,
  arches: [{ x: 1.25, r: 0.375, yc: 0.33 }, { x: -1.33, r: 0.375, yc: 0.33 }],
  caps: [[0.82, 2.05], [-1.86, -2.05]],
  tub: { x0: -1.9, x1: 0.8, floor: 0.9, lid: true },
  claddingT: 0.1, wellDepth: 0.3, archTrim: 0,
  wheel: { r: 0.325, w: 0.215, z: 0.765, xf: 1.25, xr: -1.33, kind: 'car' },
  greenhouse: {
    xFront: 0.82, xRear: -1.96,
    riseC: [[0.82, 0], [0.12, 0.385], [-0.7, 0.4], [-1.55, 0.365], [-1.96, 0]],
    riseR: [[0.67, 0], [-0.03, 0.345], [-0.7, 0.355], [-1.48, 0.33], [-1.84, 0]],
    riseRad: [0, 0.16, 1.2, 0.12, 0],
    tumble: [[0.67, 0], [-0.03, 0.13], [-0.7, 0.14], [-1.48, 0.135], [-1.84, 0.03], [-1.96, 0]],
    bowF: 0.15, bowR: 0.12, bowX: -0.7,
    topPow: 2.3, fillet: 0.04, bulge: 0.01, pillarW: 0.055,
    step: 0.16,
    features: [0.79, 0.58, 0.16, -0.24, -0.32, -0.95, -1.3, -1.52, -1.9],
    zone: (x, kind, p) => {
      if (kind === 'top') {
        if (x > 0.12) return p < 0.055 ? 'body' : x > 0.79 || x < 0.16 ? 'trim' : 'glass';
        if (x < -1.55) return p < 0.075 || x > -1.52 || x < -1.9 ? 'body' : 'glass';
        return 'roof';
      }
      if (kind === 'fillet') return x > 0.12 || x < -1.55 ? 'body' : 'trim';
      if (p > 0.94 || p < 0.06) return 'trim';
      if (x > 0.58 || x < -1.3) return 'body';
      if (x < -0.24 && x > -0.32) return 'trim';
      return 'glass';
    },
  },
};

const SALOON: CarSpec = {
  name: 'saloon', lod: 0.5,
  xR: -2.35, xF: 2.35, hw: 0.925,
  hwKeys: [[-2.35, 0.8], [-1.38, 0.92], [0, 0.925], [1.42, 0.915], [2.35, 0.8]],
  cornerR: 0.3, cornerF: 0.34, bowR: 0.04, bowF: 0.06,
  flankTop: [[-2.35, 1.06], [-1.9, 1.055], [-1.38, 1.0], [-0.2, 0.97], [0.85, 0.945], [1.42, 0.905], [2.35, 0.8]],
  faceTopF: [[0, 0.78], [0.9, 0.8]], faceTopR: [[0, 1.05], [0.9, 1.06]],
  flankBot: [[-2.35, 0.28], [-1.38, 0.2], [0, 0.195], [1.42, 0.195], [2.35, 0.215]],
  faceBotF: [[0, 0.24], [0.9, 0.21]], faceBotR: [[0, 0.32], [0.9, 0.27]],
  profFlank: [[0, 0.075], [0.08, 0.038], [0.2, 0.012], [0.42, 0], [0.7, 0.008], [0.88, 0.022], [0.95, 0.04], [1, 0.068]],
  profFaceF: [[0, 0.058], [0.1, 0.024], [0.4, 0], [0.7, 0.01], [0.9, 0.03], [0.96, 0.048], [1, 0.068]],
  profFaceR: [[0, 0.048], [0.12, 0.018], [0.35, 0], [0.7, 0.008], [0.9, 0.026], [0.96, 0.044], [1, 0.062]],
  crown: 0.05,
  arches: [{ x: 1.42, r: 0.385, yc: 0.34 }, { x: -1.38, r: 0.385, yc: 0.34 }],
  caps: [[0.95, 2.35], [-1.62, -2.35]],
  tub: { x0: -1.6, x1: 0.92, floor: 0.9, lid: true },
  claddingT: 0.1, wellDepth: 0.3, archTrim: 0,
  wheel: { r: 0.335, w: 0.225, z: 0.795, xf: 1.42, xr: -1.38, kind: 'car' },
  greenhouse: {
    xFront: 0.95, xRear: -1.62,
    riseC: [[0.95, 0], [0.22, 0.36], [-0.55, 0.375], [-1.15, 0.35], [-1.62, 0]],
    riseR: [[0.8, 0], [0.07, 0.32], [-0.55, 0.335], [-1.05, 0.31], [-1.48, 0]],
    riseRad: [0, 0.16, 1.2, 0.14, 0],
    tumble: [[0.8, 0], [0.07, 0.14], [-0.55, 0.15], [-1.05, 0.14], [-1.48, 0.03], [-1.62, 0]],
    bowF: 0.15, bowR: 0.14, bowX: -0.45,
    topPow: 2.3, fillet: 0.04, bulge: 0.01, pillarW: 0.055,
    step: 0.16,
    quarter: s => -.15 * (1 - s) - .064 * Math.sin(1.5 * Math.PI * s) * (1 - s),
    features: [0.92, 0.72, 0.26, -0.26, -0.34, -1.0, -1.12, -1.56],
    zone: (x, kind, p) => {
      if (kind === 'top') {
        if (x > 0.22) return p < 0.055 ? 'body' : x > 0.92 || x < 0.26 ? 'trim' : 'glass';
        if (x < -1.15) return p < 0.08 || x > -1.12 || x < -1.56 ? 'body' : 'glass';
        return 'roof';
      }
      if (kind === 'fillet') return x > 0.22 || x < -1.15 ? 'body' : 'trim';
      if (p > 0.94 || p < 0.06) return 'trim';
      if (x > 0.72 || x < -1.0) return 'body';
      if (x < -0.26 && x > -0.34) return 'trim';
      return 'glass';
    },
  },
};

const SUV: CarSpec = {
  name: 'suv', lod: 0.5,
  xR: -2.4, xF: 2.4, hw: 0.975,
  hwKeys: [[-2.4, 0.87], [-1.4, 0.97], [0, 0.975], [1.45, 0.965], [2.4, 0.85]],
  cornerR: 0.26, cornerF: 0.32, bowR: 0.035, bowF: 0.06,
  flankTop: [[-2.4, 1.18], [-1.4, 1.16], [-0.2, 1.12], [0.85, 1.08], [1.45, 1.03], [2.4, 0.93]],
  faceTopF: [[0, 0.91], [0.95, 0.93]], faceTopR: [[0, 1.16], [0.95, 1.18]],
  flankBot: [[-2.4, 0.34], [-1.4, 0.27], [0, 0.26], [1.45, 0.26], [2.4, 0.29]],
  faceBotF: [[0, 0.31], [0.95, 0.28]], faceBotR: [[0, 0.4], [0.95, 0.34]],
  profFlank: [[0, 0.07], [0.08, 0.035], [0.2, 0.012], [0.45, 0], [0.75, 0.01], [0.9, 0.024], [0.96, 0.042], [1, 0.066]],
  profFaceF: [[0, 0.055], [0.1, 0.022], [0.4, 0], [0.72, 0.012], [0.9, 0.03], [0.96, 0.048], [1, 0.066]],
  profFaceR: [[0, 0.045], [0.12, 0.016], [0.35, 0], [0.72, 0.01], [0.9, 0.028], [0.96, 0.044], [1, 0.062]],
  crown: 0.06,
  arches: [{ x: 1.45, r: 0.44, yc: 0.385 }, { x: -1.4, r: 0.44, yc: 0.385 }],
  caps: [[0.95, 2.4], [-2.08, -2.4]],
  tub: { x0: -2.2, x1: 0.92, floor: 1.0, lid: true },
  claddingT: 0.16, wellDepth: 0.32, archTrim: 0.055,
  wheel: { r: 0.375, w: 0.255, z: 0.835, xf: 1.45, xr: -1.4, kind: 'car' },
  greenhouse: {
    xFront: 0.95, xRear: -2.2,
    riseC: [[0.95, 0], [0.2, 0.44], [-0.7, 0.455], [-1.54, 0.388], [-2.2, 0]],
    riseR: [[0.79, 0], [0.04, 0.4], [-0.7, 0.41], [-1.47, 0.342], [-2.08, 0]],
    riseRad: [0, 0.16, 1.2, 0.12, 0],
    tumble: [[0.79, 0], [0.04, 0.13], [-0.7, 0.14], [-1.47, 0.155], [-2.08, 0.03], [-2.2, 0]],
    bowF: 0.16, bowR: 0.12, bowX: -0.8,
    topPow: 2.4, fillet: 0.045, bulge: 0.01, pillarW: 0.06,
    step: 0.17,
    quarter: s => -.18 * (1 - s),
    features: [0.92, 0.68, 0.24, -0.28, -0.36, -1.0, -1.4, -1.54, -1.6, -2.14],
    zone: (x, kind, p) => {
      if (kind === 'top') {
        if (x > 0.2) return p < 0.06 ? 'body' : x > 0.92 || x < 0.24 ? 'trim' : 'glass';
        if (x < -1.54) return p < 0.08 || x > -1.6 || x < -2.14 ? 'body' : 'glass';
        return 'roof';
      }
      if (kind === 'fillet') return x > 0.2 || x < -1.54 ? 'body' : 'trim';
      if (p > 0.94 || p < 0.06) return 'trim';
      if (x > 0.68 || x < -1.4) return 'body';
      if ((x < -0.28 && x > -0.36) || (x < -0.96 && x > -1.0)) return 'trim';
      return 'glass';
    },
  },
};

const VAN: CarSpec = {
  name: 'van', lod: 0.5,
  xR: -2.7, xF: 2.7, hw: 1.0,
  hwKeys: [[-2.7, 0.96], [-1.55, 0.995], [0, 1.0], [1.75, 0.99], [2.7, 0.88]],
  cornerR: 0.12, cornerF: 0.32, bowR: 0.015, bowF: 0.07,
  flankTop: [[-2.7, 1.22], [-1.55, 1.21], [0, 1.19], [1.2, 1.16], [1.75, 1.1], [2.7, 0.98]],
  faceTopF: [[0, 0.96], [0.95, 0.98]], faceTopR: [[0, 1.21], [0.95, 1.22]],
  flankBot: [[-2.7, 0.32], [-1.55, 0.26], [0, 0.25], [1.75, 0.25], [2.7, 0.28]],
  faceBotF: [[0, 0.3], [0.95, 0.27]], faceBotR: [[0, 0.36], [0.95, 0.31]],
  profFlank: [[0, 0.05], [0.06, 0.022], [0.2, 0.006], [0.5, 0], [0.85, 0.008], [0.95, 0.028], [1, 0.06]],
  profFaceF: [[0, 0.05], [0.1, 0.02], [0.4, 0], [0.75, 0.012], [0.92, 0.032], [0.97, 0.05], [1, 0.07]],
  profFaceR: [[0, 0.02], [0.1, 0.006], [0.4, 0], [0.9, 0.008], [0.97, 0.03], [1, 0.055]],
  crown: 0.05,
  arches: [{ x: 1.75, r: 0.42, yc: 0.36 }, { x: -1.55, r: 0.42, yc: 0.36 }],
  caps: [[1.62, 2.7], [-2.58, -2.7]],
  tub: { x0: -2.6, x1: 1.6, floor: 1.1, lid: true },
  claddingT: 0.14, wellDepth: 0.32, archTrim: 0.05,
  wheel: { r: 0.355, w: 0.235, z: 0.86, xf: 1.75, xr: -1.55, kind: 'car' },
  greenhouse: {
    xFront: 1.62, xRear: -2.69,
    riseC: [[1.62, 0], [0.85, 0.73], [-2.66, 0.74], [-2.69, 0]],
    riseR: [[1.5, 0], [0.73, 0.72], [-2.66, 0.73], [-2.69, 0]],
    riseRad: [0, 0.16, 0.06, 0],
    tumble: [[1.5, 0], [0.73, 0.07], [-2.69, 0.06]],
    bowF: 0.12, bowR: 0, bowX: 0,
    topPow: 2.6, fillet: 0.05, bulge: 0.008, pillarW: 0.07,
    step: 0.19,
    features: [1.58, 1.42, 0.9, 0.5, -2.6, -2.66, -2.675],
    zone: (x, kind, p) => {
      if (kind === 'top') {
        if (x > 0.85) return p < 0.07 ? 'body' : x > 1.58 || x < 0.9 ? 'trim' : 'glass';
        if (x < -2.6) return p < 0.16 ? 'body' : 'glass';
        return 'roof';
      }
      if (kind === 'fillet') return 'body';
      if (p > 0.94 || p < 0.06) return 'trim';
      if (x > 1.42 || x < 0.5) return 'body';
      return 'glass';
    },
  },
};

const PICKUP: CarSpec = {
  name: 'pickup', lod: 0.5,
  xR: -2.7, xF: 2.7, hw: 1.0,
  hwKeys: [[-2.7, 0.97], [-1.53, 0.995], [0, 1.0], [1.72, 0.99], [2.7, 0.9]],
  cornerR: 0.1, cornerF: 0.3, bowR: 0.01, bowF: 0.06,
  flankTop: [[-2.7, 1.3], [-0.45, 1.3], [-0.35, 1.24], [1.0, 1.2], [1.72, 1.12], [2.7, 1.02]],
  faceTopF: [[0, 1.0], [1.0, 1.02]], faceTopR: [[0, 1.3], [1.0, 1.3]],
  flankBot: [[-2.7, 0.36], [-1.53, 0.3], [0, 0.29], [1.72, 0.29], [2.7, 0.32]],
  faceBotF: [[0, 0.34], [1.0, 0.31]], faceBotR: [[0, 0.4], [1.0, 0.36]],
  profFlank: [[0, 0.06], [0.07, 0.03], [0.2, 0.01], [0.45, 0], [0.75, 0.008], [0.9, 0.02], [0.97, 0.035], [1, 0.055]],
  profFaceF: [[0, 0.05], [0.1, 0.02], [0.4, 0], [0.75, 0.012], [0.92, 0.03], [0.97, 0.045], [1, 0.06]],
  profFaceR: [[0, 0.02], [0.1, 0.006], [0.4, 0], [0.9, 0.008], [0.97, 0.025], [1, 0.04]],
  crown: 0.06,
  arches: [{ x: 1.72, r: 0.46, yc: 0.4 }, { x: -1.53, r: 0.46, yc: 0.4 }],
  caps: [[1.33, 2.7]],
  tub: { x0: -2.6, x1: -0.45, floor: 0.84, railBody: true },
  claddingT: 0.15, wellDepth: 0.34, archTrim: 0.05,
  wheel: { r: 0.39, w: 0.265, z: 0.855, xf: 1.72, xr: -1.53, kind: 'car' },
  greenhouse: {
    xFront: 1.45, xRear: -0.44,
    riseC: [[1.45, 0], [0.85, 0.5], [-0.1, 0.53], [-0.41, 0.52], [-0.44, 0]],
    riseR: [[1.32, 0], [0.72, 0.48], [-0.1, 0.51], [-0.41, 0.5], [-0.44, 0]],
    riseRad: [0, 0.14, 1, 0.04, 0],
    tumble: [[1.32, 0], [0.72, 0.12], [-0.44, 0.09]],
    bowF: 0.13, bowR: 0, bowX: 0.2,
    topPow: 2.4, fillet: 0.045, bulge: 0.01, pillarW: 0.06,
    step: 0.17,
    features: [1.42, 1.2, 0.9, 0.36, 0.28, -0.2, -0.41],
    zone: (x, kind, p) => {
      if (kind === 'top') {
        if (x > 0.85) return p < 0.06 ? 'body' : x > 1.42 || x < 0.9 ? 'trim' : 'glass';
        if (x < -0.3) return 'body';
        return 'roof';
      }
      if (kind === 'fillet') return 'body';
      if (p > 0.94 || p < 0.06) return 'trim';
      if (x > 1.2 || x < -0.2) return 'body';
      if (x < 0.36 && x > 0.28) return 'trim';
      return 'glass';
    },
  },
};

/* ----------------------------- city bus ----------------------------- */

const BUS_WIN_R: [number, number][] = [[5.3, 4.25], [4.0, 2.9], [2.75, 1.65], [1.5, 0.4], [0.15, -0.95], [-1.2, -2.3], [-2.45, -3.55], [-3.7, -4.8], [-4.95, -5.5]];
const BUS_WIN_L: [number, number][] = [[5.3, 4.1], [3.95, 2.85], [2.7, 1.6], [1.45, 0.35], [0.2, -0.9], [-1.05, -2.15], [-2.3, -3.4], [-3.55, -4.65], [-4.8, -5.5]];
const BUS_DOORS: [number, number][] = [[5.3, 4.25], [0.15, -0.95]];
const inRanges = (x: number, r: readonly (readonly [number, number])[]): boolean => r.some(([a, b]) => x < a && x > b);

const BUS: CarSpec = {
  name: 'city bus', lod: 0.5,
  xR: -6, xF: 6, hw: 1.275,
  hwKeys: [[-6, 1.25], [0, 1.275], [6, 1.25]],
  cornerR: 0.2, cornerF: 0.32, bowR: 0.02, bowF: 0.06,
  flankTop: [[-6, 2.86], [6, 2.86]], faceTopF: [[0, 2.8], [1.27, 2.86]], faceTopR: [[0, 2.84], [1.27, 2.86]],
  flankBot: [[-6, 0.36], [0, 0.34], [6, 0.36]], faceBotF: [[0, 0.38], [1.27, 0.36]], faceBotR: [[0, 0.4], [1.27, 0.36]],
  profFlank: [[0, 0.03], [0.04, 0.008], [0.5, 0], [0.86, 0.006], [0.95, 0.03], [1, 0.085]],
  profFaceF: [[0, 0.05], [0.05, 0.012], [0.3, 0], [0.9, 0.008], [0.96, 0.04], [1, 0.085]],
  profFaceR: [[0, 0.04], [0.05, 0.01], [0.3, 0], [0.9, 0.006], [0.96, 0.035], [1, 0.08]],
  crown: 0.14,
  arches: [{ x: 3.55, r: 0.58, yc: 0.5 }, { x: -3.45, r: 0.58, yc: 0.5 }],
  caps: [[-6, 6]],
  claddingT: 0.075, wellDepth: 0.42, archTrim: 0,
  rowsT: [0, 0.03, 0.075, 0.16, 0.255, 0.275, 0.4, 0.455, 0.485, 0.55, 0.68, 0.7, 0.74, 0.85, 0.93, 0.97, 1],
  flankAnchors: (() => {
    const a: number[] = [];
    for (const r of [...BUS_WIN_R, ...BUS_WIN_L]) a.push(r[0], r[1]);
    for (const r of BUS_DOORS) a.push((r[0] + r[1]) * 0.5 - 0.035, (r[0] + r[1]) * 0.5 + 0.035);
    return a;
  })(),
  faceAnchorsF: [0.8, 0.98], faceAnchorsR: [0.6, 0.95, 0.98],
  wallZone: (side, _s, x, z, _y, t) => {
    if (t < 0.075) return 'dark';
    const band = t > 0.275 && t < 0.7;
    const bar = t > 0.455 && t < 0.485;
    if (x > 5.72) {
      if (band) return bar ? 'dark' : 'glass';
      if (x > 5.9 && t > 0.74 && t < 0.93 && Math.abs(z) < 0.8) return 'sign';
      return 'body';
    }
    if (x < -5.72) {
      if (t > 0.4 && t < 0.68 && Math.abs(z) < 0.95) return 'glass';
      if (t > 0.1 && t < 0.32 && Math.abs(z) < 0.6) return 'dark';
      if (t > 0.16 && t < 0.38 && Math.abs(z) > 0.98) return 'tail';
      return 'body';
    }
    if (side === 1 && BUS_DOORS.some(([a, b]) => x < a && x > b)) {
      if (t > 0.16 && t < 0.7) return bar || Math.abs(x - (BUS_DOORS.find(([a, b]) => x < a && x > b)![0] + BUS_DOORS.find(([a, b]) => x < a && x > b)![1]) * 0.5) < 0.04 ? 'dark' : 'glass';
      return t < 0.16 ? 'dark' : 'body';
    }
    if (band && inRanges(x, side === 1 ? BUS_WIN_R : BUS_WIN_L)) return bar ? 'dark' : 'glass';
    return 'body';
  },
  wheel: { r: 0.5, w: 0.3, z: 1.09, xf: 3.55, xr: -3.45, kind: 'bus', rearWide: 0.54 },
};

function dressBus(b: CarBuilder): void {
  const o = b.out, S = o.S;
  const fz = (z: number): number => o.sAtZ(z, true);
  const T = b.g.trim, D = b.g.dark;
  // front lamps, grille, plate, wipers
  const head = lampShape(
    [[fz(0.7), 0.58], [fz(1.0), 0.58], [fz(1.06), 0.66]],
    [[fz(0.72), 0.75], [fz(0.98), 0.75], [fz(1.06), 0.66]],
  );
  lampPatch(b, head, 0, 1, 0, 1, { to: 'glass', off: 0.003, bulge: 0.002, step: 0.06, mirror: true });
  lampPatch(b, head, 0.06, 0.82, 0.72, 0.93, { to: 'head', off: 0.008, step: 0.06, mirror: true });
  for (const t of [0.3, 0.56]) {
    const q = head.at(t, 0.38);
    wallDisc(b, q[0], q[1], 0.036, { to: 'head', off: 0.009, mirror: true });
  }
  {
    const outline: P2[] = [[S, 0.57], [fz(0.5), 0.57], [fz(0.56), 0.66], [fz(0.5), 0.79], [S, 0.79]];
    b.decal(outline, { to: 'glass', off: 0.003, rings: 2, mirror: true });
    for (const y of [0.63, 0.72]) b.ribbon([[fz(0.48), y], [S, y]], 0.016, { to: 'dark', off: 0.007, mirror: true });
    b.ribbon(outline, 0.012, { to: 'trim', off: 0.009, mirror: true });
    const p = b.wallPt(S, 0.675, 0.012);
    b.g.rim.cyl(0.04, 0.04, 0.008, 10, M(p[0], p[1], 0, 0, 0, Math.PI / 2), C.alloy);
  }
  const pf = b.wallPt(S, 0.49, 0.01), pr = b.wallPt(0, 0.62, 0.01);
  D.box(0.02, 0.13, 0.5, M(pf[0], pf[1], 0), C.satin);
  D.box(0.02, 0.13, 0.5, M(pr[0], pr[1], 0), C.satin);
  for (const z of [-0.42, 0.3]) T.box(0.03, 0.02, 0.72, M(pf[0] + 0.02, 1.12, z, 0, 0, 0.16), C.gloss);
  // mirrors on arms
  T.rbox(0.1, 0.44, 0.2, 0.04, 1, M(5.92, 2.22, 1.5), C.gloss, true);
  T.box(0.34, 0.035, 0.035, M(5.78, 2.5, 1.36, 0, 0.35, 0), C.gloss, true);
  T.box(0.34, 0.035, 0.035, M(5.78, 2.0, 1.36, 0, 0.35, 0), C.gloss, true);
  // roof units
  D.rbox(2.4, 0.2, 1.7, 0.08, 2, M(-1.0, 3.0, 0), C.satin);
  D.rbox(0.8, 0.08, 0.8, 0.03, 1, M(2.6, 3.0, 0), C.satin);
  // side markers, rear bumper
  for (const x of [-5.2, -2.2, 1.2, 3.0, 5.4]) b.g.lens.box(0.12, 0.04, 0.014, M(x, 0.6, 1.272), C.amber, true);
  D.rbox(0.16, 0.2, 2.4, 0.05, 1, M(-6.0, 0.5, 0), C.plastic);
  D.rbox(0.16, 0.2, 2.4, 0.05, 1, M(6.0, 0.5, 0), C.plastic);
  for (const [a, c] of BUS_DOORS) {
    T.box(0.03, 1.9, 0.03, M((a + c) * 0.5, 1.55, 1.283), C.gloss);
    D.box(0.05, 0.08, 0.03, M(a - 0.03, 1.2, 1.283), C.satin);
  }
}

/* ----------------------------- box truck ----------------------------- */

const TRUCK_CAB: CarSpec = {
  name: 'box truck', lod: 0.5,
  xR: 1.42, xF: 3.75, hw: 1.12,
  hwKeys: [[1.42, 1.1], [2.6, 1.12], [3.75, 1.02]],
  cornerR: 0.07, cornerF: 0.3, bowR: 0, bowF: 0.06,
  flankTop: [[1.42, 1.56], [2.6, 1.53], [3.75, 1.4]],
  faceTopF: [[0, 1.38], [1.1, 1.4]], faceTopR: [[0, 1.56], [1.1, 1.56]],
  flankBot: [[1.42, 0.66], [2.6, 0.64], [3.75, 0.66]],
  faceBotF: [[0, 0.66], [1.1, 0.66]], faceBotR: [[0, 0.66], [1.1, 0.66]],
  profFlank: [[0, 0.03], [0.05, 0.008], [0.5, 0], [0.88, 0.012], [0.96, 0.035], [1, 0.06]],
  profFaceF: [[0, 0.04], [0.08, 0.012], [0.4, 0], [0.85, 0.012], [0.95, 0.035], [1, 0.06]],
  profFaceR: [[0, 0.012], [1, 0.012]],
  crown: 0.05,
  arches: [{ x: 2.72, r: 0.55, yc: 0.46 }],
  caps: [[3.55, 3.75]],
  tub: { x0: 1.5, x1: 3.5, floor: 1.4, lid: true },
  claddingT: 0.3, wellDepth: 0.36, archTrim: 0.05,
  wheel: { r: 0.46, w: 0.28, z: 0.98, xf: 2.72, xr: -2.1, kind: 'truck', rearWide: 0.5 },
  greenhouse: {
    xFront: 3.58, xRear: 1.44,
    riseC: [[3.58, 0], [3.28, 0.8], [1.9, 0.82], [1.46, 0.8], [1.44, 0]],
    riseR: [[3.47, 0], [3.17, 0.8], [1.9, 0.82], [1.46, 0.8], [1.44, 0]],
    riseRad: [0, 0.1, 1, 0.05, 0],
    tumble: [[3.47, 0], [3.17, 0.07], [1.44, 0.05]],
    bowF: 0.11, bowR: 0, bowX: 2.4,
    topPow: 2.6, fillet: 0.05, bulge: 0.008, pillarW: 0.07,
    step: 0.17,
    features: [3.53, 3.2, 2.15, 1.5, 1.46],
    zone: (x, kind, p) => {
      if (kind === 'top') {
        if (x > 3.28) return p < 0.07 ? 'body' : x > 3.53 || x < 3.2 ? 'trim' : 'glass';
        return 'body';
      }
      if (kind === 'fillet') return 'body';
      if (p > 0.94 || p < 0.06) return 'trim';
      if (x > 3.2 || x < 2.15) return 'body';
      return 'glass';
    },
  },
};

function dressTruck(b: CarBuilder): void {
  const D = b.g.dark, T = b.g.trim;
  dressCar(b, {
    headY: [0.93, 1.13], headZ: 0.5, headX: 3.3, tailY: [0.9, 1.1], tailZ: 0.9, tailX: 1.5,
    grille: [0.42, 0.93, 1.2], intake: [0.5, 0.72, 0.85], doors: [3.22, 2.1], handles: [2.26], mirror: 3.26,
    plateF: 0.78, plateR: 0.6, sill: 0.74, bumperF: 0.88, bumperR: 0.9, bonnet: false,
  });
  // cab bumper + steps
  D.rbox(0.34, 0.3, 2.16, 0.07, 2, M(3.62, 0.52, 0), C.plastic);
  D.box(0.42, 0.04, 0.5, M(3.15, 0.5, 0.9), C.plastic, true);
  // cargo box
  const bx0 = -3.75, bx1 = 1.3, by0 = 1.08, by1 = 3.2;
  b.g.body.rbox(bx1 - bx0, by1 - by0, 2.4, 0.045, 2, M((bx0 + bx1) * 0.5, (by0 + by1) * 0.5, 0), C.white);
  D.box(bx1 - bx0 - 0.06, 0.08, 2.3, M((bx0 + bx1) * 0.5, by0 - 0.03, 0), C.under);
  for (const z of [-0.42, 0.42]) D.box(5.2, 0.22, 0.12, M(-1.2, 0.9, z), C.under);
  for (const x of [-3.4, -2.6, -1.4, -0.2, 1.0]) D.box(0.1, 0.14, 0.84, M(x, 0.88, 0), C.under);
  D.cyl(0.09, 0.09, 1.9, 10, M(-2.1, 0.46, 0, Math.PI / 2, 0, 0), C.under);
  D.sphere(0.2, 10, 8, M(-2.1, 0.46, 0), C.under);
  D.box(0.1, 0.1, 1.9, M(2.72, 0.46, 0), C.under);
  D.cyl(0.26, 0.26, 0.9, 12, M(0.3, 0.68, -0.86, 0, 0, Math.PI / 2), C.satin);
  D.rbox(0.7, 0.42, 0.45, 0.04, 1, M(0.3, 0.68, 0.82), C.satin);
  // rear under-run bar, lamps, plate
  D.box(0.12, 0.14, 2.3, M(-3.7, 0.6, 0), C.satin);
  D.box(0.1, 0.5, 0.1, M(-3.68, 0.85, 1.0), C.under, true);
  b.g.tail.rbox(0.04, 0.12, 0.3, 0.02, 1, M(-3.765, 0.6, 0.95), C.white, true);
  D.box(0.02, 0.13, 0.5, M(-3.77, 0.6, 0), C.satin);
  // mudguards over the rear wheels
  for (const side of [1, -1]) {
    const nu = 9, pos = new Float32Array(nu * 2 * 3);
    for (let i = 0; i < nu; i++) {
      const a = (15 + (150 * i) / (nu - 1)) * (Math.PI / 180);
      pos.set([-2.1 + Math.cos(a) * 0.57, 0.46 + Math.sin(a) * 0.57, side * 0.72], i * 6);
      pos.set([-2.1 + Math.cos(a) * 0.57, 0.46 + Math.sin(a) * 0.57, side * 1.24], i * 6 + 3);
    }
    D.grid(D, nu, 2, pos, { out: [0, 1, 0], col: C.plastic });
    D.grid(D, nu, 2, pos, { out: [0, -1, 0], col: C.under });
  }
  // rear doors: seam, lock rods, hinges; lower rail; side markers
  D.box(0.012, 2.0, 0.02, M(bx0 - 0.004, 2.14, 0), C.gloss);
  T.box(0.014, 1.9, 0.026, M(bx0 - 0.005, 2.14, 0.36), C.chrome, true);
  for (const y of [1.4, 2.14, 2.88]) D.box(0.02, 0.09, 0.06, M(bx0 - 0.004, y, 1.15), C.satin, true);
  D.box(bx1 - bx0 - 0.1, 0.07, 0.02, M((bx0 + bx1) * 0.5, by0 + 0.05, 1.203), C.satin, true);
  for (const x of [-3.2, -1.2, 0.8]) b.g.lens.box(0.1, 0.035, 0.014, M(x, by0 + 0.05, 1.215), C.amber, true);
}

/* ---------------------------------------------------------------------- *
 *  Entry points                                                          *
 * ---------------------------------------------------------------------- */

export interface VehicleGeo {
  name: string;
  g: Record<Bucket, Geo>;
  length: number; width: number; height: number;
  wheel: WheelSpec;
  lettering?: number[];
  plates: { x: number; y: number; z: number; ry: number }[];
}

function finish(b: CarBuilder, plates: VehicleGeo['plates'] = []): VehicleGeo {
  let minX = 1e9, maxX = -1e9, maxY = -1e9, maxZ = 0;
  for (const k of BUCKETS) {
    const p = b.g[k].p;
    for (let i = 0; i < p.length; i += 3) {
      if (p[i] < minX) minX = p[i];
      if (p[i] > maxX) maxX = p[i];
      if (p[i + 1] > maxY) maxY = p[i + 1];
      const az = Math.abs(p[i + 2]);
      if (az > maxZ) maxZ = az;
    }
  }
  return { name: b.spec.name, g: b.g, length: maxX - minX, width: maxZ * 2, height: maxY, wheel: b.spec.wheel, plates };
}

function bakeWheels(b: CarBuilder, w = b.spec.wheel): void {
  const lod = b.spec.lod;
  const t = new Geo(), r = new Geo(), d = new Geo();
  buildWheel(t, r, { r: w.r, w: w.w, lod, kind: w.kind, dark: d });
  let tw = t, rw = r, dw = d, zw = w.z;
  if (w.rearWide) {
    tw = new Geo(); rw = new Geo(); dw = new Geo();
    buildWheel(tw, rw, { r: w.r, w: w.rearWide, lod, kind: w.kind, dark: dw });
    zw = w.z - (w.rearWide - w.w) * 0.5;
  }
  for (const [x, src, srcR, srcD, z] of [[w.xf, t, r, d, w.z], [w.xr, tw, rw, dw, zw]] as const) {
    const m = M(x, w.r, z), f = M(x, w.r, -z, 0, Math.PI, 0);
    b.g.tire.append(src, m); b.g.rim.append(srcR, m); b.g.dark.append(srcD, m);
    b.g.tire.append(src, f); b.g.rim.append(srcR, f); b.g.dark.append(srcD, f);
  }
}

export interface PlayerGeoOptions {
  body: BodyStyle;
  stripes: StripeStyle;
  rims: RimStyle;
  wing: WingStyle;
  rack: RackStyle;
}

/** Traffic body used for each player body; the crossover has its own fully detailed shell. */
const PLAYER_VARIANT: Record<Exclude<GeneratedBody, 'crossover'>, number> = { hatch: 0, saloon: 1, suv: 2, van: 3, pickup: 7 };

function addStripes(b: CarBuilder, style: StripeStyle): void {
  if (style === 'none') return;
  const sp = b.spec, gh = sp.greenhouse!;
  if (style === 'rocker') {
    const front = sp.arches[0], rear = sp.arches[1];
    const x0 = rear.x + rear.r + 0.09, x1 = front.x - front.r - 0.09;
    const y = sp.flankBot[2][1] + 0.27;
    for (const [dy, w] of [[0, 0.085], [0.075, 0.018]]) {
      const path: P2[] = [];
      for (let k = 0; k <= 16; k++) path.push([b.sx(lerp(x0, x1, k / 16)), y + dy]);
      b.ribbon(path, w, { to: 'stripe', off: 0.0036, mirror: true });
    }
    return;
  }
  const lanes: [number, number][] = style === 'twin' ? [[-0.16, 0.115], [0.16, 0.115]]
    : style === 'single' ? [[0, 0.34]] : [[0.3, 0.2], [0.445, 0.035]];
  const hood0 = sp.caps[0][0] + 0.05, hood1 = sp.caps[0][1] - 0.215;
  const roof0 = gh.riseC[1][0] - 0.04, roof1 = gh.riseC[gh.riseC.length - 2][0] + 0.05;
  for (const [z, w] of lanes) {
    const hood: P2[] = [], roof: P2[] = [];
    for (let k = 0; k <= 20; k++) hood.push([lerp(hood0, hood1, k / 20), z]);
    for (let k = 0; k <= 24; k++) roof.push([lerp(roof0, roof1, k / 24), z]);
    b.capRibbon(hood, w, { to: 'stripe', off: 0.0026 });
    b.ghRibbon(roof, w, { to: 'stripe', off: 0.0026 });
  }
}

function addWing(b: CarBuilder, body: BodyStyle, style: WingStyle): void {
  if (style === 'none') return;
  const gh = b.spec.greenhouse!;
  const edge = new Float64Array(2);
  // Saloons carry it on the boot, pickups on the tailgate, everything else on the back of the roof.
  const onDeck = body === 'saloon' || body === 'pickup';
  const x = body === 'saloon' ? b.spec.xR + 0.2 : body === 'pickup' ? b.spec.xR + 0.06 : gh.riseC[gh.riseC.length - 2][0] + (body === 'van' ? 0.1 : 0.03);
  b.edgeAtX(x, edge);
  const y = body === 'saloon' ? b.capY(x, 0) : body === 'pickup' ? edge[1] : b.ghTopY(x, 0);
  const span = onDeck ? edge[0] * 2 - 0.22 : 1.18;
  mountWing(b.g, style, x, y, span, onDeck);
}

export function mountWing(g: VehicleGeo['g'], style: WingStyle, x: number, y: number, span: number, onDeck: boolean) {
  if (style === 'none') return;
  if (style === 'lip') {
    g.body.rbox(0.16, 0.03, span, 0.013, 2, M(x - 0.07, y + 0.035, 0, 0, 0, -0.32), C.white);
    g.dark.rbox(0.07, 0.045, span * 0.86, 0.01, 1, M(x - 0.01, y + 0.012, 0), C.satin);
    return;
  }
  const h = onDeck ? 0.27 : 0.15, back = onDeck ? 0.03 : 0.16;
  for (const z of [-0.36, 0.36]) g.dark.rbox(0.15, h + 0.06, 0.016, 0.007, 1, M(x - back * 0.55, y + h / 2 - 0.02, z, 0, 0, onDeck ? 0.1 : 0.45), C.satin);
  g.dark.rbox(0.27, 0.022, span + 0.1, 0.01, 2, M(x - back, y + h, 0, 0, 0, -0.13), C.gloss);
  g.body.rbox(0.05, 0.018, span + 0.1, 0.008, 1, M(x - back - 0.125, y + h + 0.03, 0, 0, 0, -0.5), C.white);
  for (const z of [-1, 1]) g.body.rbox(0.31, 0.13, 0.014, 0.006, 1, M(x - back, y + h - 0.005, z * (span / 2 + 0.05)), C.white);
}

function addRack(b: CarBuilder, style: RackStyle): void {
  if (style === 'none') return;
  const gh = b.spec.greenhouse!;
  const x1 = gh.riseC[1][0] - 0.12, x0 = Math.max(gh.riseC[gh.riseC.length - 2][0] + 0.32, x1 - 2);
  mountRack(b.g, style, x0, x1, .56, (x, z) => b.ghTopY(x, z));
}

export function mountRack(g: VehicleGeo['g'], style: RackStyle, x0: number, x1: number, half: number, top: (x: number, z: number) => number, fixed = false) {
  if (style === 'none') return;
  const mid = (x0 + x1) / 2;
  if (style === 'lights') {
    const y = top(x1, 0) + 0.085;
    for (const z of [-half + .06, half - .06]) g.dark.box(0.03, 0.1, 0.03, M(x1, top(x1, z) + 0.035, z), C.satin);
    g.dark.rbox(0.085, 0.085, 1.16, 0.02, 2, M(x1, y, 0), C.gloss);
    for (let k = 0; k < 8; k++) g.head.rbox(0.012, 0.056, 0.118, 0.005, 1, M(x1 + 0.043, y, -0.4725 + k * 0.135), C.white);
    return;
  }
  const bars = fixed ? [x0, x1] : [mid + (x1 - x0) * 0.3, mid - (x1 - x0) * 0.3];
  const barY = Math.max(fixed ? top(mid, 0) : 0, ...bars.map((x) => top(x, 0))) + 0.075;
  for (const x of bars) {
    g.trim.rbox(0.07, 0.026, half * 2 + 0.06, 0.011, 2, M(x, barY, 0), C.chromeDark);
    for (const z of [-half + 0.04, half - 0.04]) {
      const foot = top(x, z);
      g.dark.rbox(0.1, barY - foot + 0.02, 0.05, 0.01, 1, M(x, (barY + foot) / 2 - 0.008, z), C.satin);
    }
  }
  if (style === 'box') {
    const len = Math.min(1.75, (x1 - x0) * 1.05);
    g.dark.rbox(len, 0.17, 0.74, 0.07, 4, M(mid, barY + 0.1, 0.08), C.satin);
    g.dark.rbox(len * 0.93, 0.16, 0.68, 0.075, 4, M(mid - 0.02, barY + 0.185, 0.08), C.gloss);
    g.trim.box(len * 0.86, 0.007, 0.745, M(mid, barY + 0.135, 0.08), C.chromeDark);
  }
}

/** Player-only detailing, following each curved bumper in surface coordinates. */
function modelTrim(b: CarBuilder, body: BodyStyle): void {
  const front = (z: number) => b.out.sAtZ(z, true);
  const rear = (z: number) => b.out.sAtZ(z, false);
  const strip = (path: P2[], width: number, col: RGB) =>
    b.ribbon(path, width, { to: 'trim', col, off: 0.014, mirror: true });
  const led = (path: P2[], width: number) =>
    b.ribbon(path, width, { to: 'tail', off: 0.013, mirror: true });
  if (body === 'hatch' || body === 'saloon' || body === 'suv') {
    const y = body === 'suv' ? .454 : .355;
    b.decal([[0, y - .059], [rear(.67), y - .059], [rear(.74), y + .046],
      [rear(.62), y + .107], [0, y + .105]], { to: 'dark', col: C.plastic, mirror: true, off: .008, rings: 5 });
    for (const z of body === 'suv' ? [.48, .59] : [.553]) {
      const x = b.wallPt(rear(z), y, .034)[0];
      b.g.trim.cyl(.052, .052, .072, 22, M(x, y, z, 0, 0, Math.PI / 2), C.chrome, true);
      b.g.dark.cyl(.043, .043, .074, 22, M(x - .003, y, z, 0, 0, Math.PI / 2), C.well, true);
    }
    b.ribbon([[rear(.526), y + .155], [rear(.746), y + .17]], .027, { to:'lens', col:C.red, off:.01, mirror:true });
  }
  // A row of grilles and intakes following the curvature of the nose.
  // Each station specifies height, inner edge, outer edge, in metres.
  const grille = (keys: [number, number, number][], rim: RGB, vertical = false) => {
    const inside = new Lin(keys.map(([y, z]) => [y, z]));
    const outside = new Lin(keys.map(([y, , z]) => [y, z]));
    const rows = fillSorted(keys.map(([y]) => y), .022);
    wallRows(b, rows.map(y => [y, front(inside.at(y)), front(outside.at(y))]), 22,
      { to: 'dark', col: [.004, .005, .007], off: .009, mirror: true });
    const edge: P2[] = keys.map(([y, , z]) => [front(z), y]);
    edge.unshift([front(keys[0][1]), keys[0][0]]);
    if (keys[0][1] > 0) {
      for (const [y, z] of [...keys].reverse()) edge.push([front(z), y]);
    } else edge.push([front(0), rows[rows.length - 1]]);
    strip(edge, .014, rim);
    const first = rows[0], last = rows[rows.length - 1];
    if (vertical) {
      for (let z = .046; z < .31; z += .031)
        strip([[front(z), first + .017], [front(z), last - .015]], .009, C.chromeDark);
    } else {
      for (let y = first + .032; y < last - .01; y += .044)
        strip([[front(inside.at(y)), y], [front(outside.at(y) - .01), y]], .011, C.plastic);
    }
  };
  switch (body) {
    case 'crossover':
      // Sweep the bright lower grille surround into the lamps.
      strip([[front(0), .541], [front(.29), .548], [front(.396), .631], [front(.57), .65]], .026, C.chrome);
      // Circular rear light guides.
      led(Array.from({ length: 33 }, (_, i) => {
        const a = i * Math.PI / 16;
        return [rear(0.575 + 0.062 * Math.cos(a)), 0.915 + 0.055 * Math.sin(a)];
      }), 0.014);
      break;
    case 'hatch':
      grille([[.578,0,.34],[.66,0,.36]], C.gloss);
      grille([[.26,0,.73],[.32,0,.76],[.49,0,.616],[.513,0,.52]], C.gloss);
      for (let i = 0; i < 5; i++) {
        const z = .523 + .059 * (i % 3), y = .336 + .062 * Math.floor(i / 3);
        wallDisc(b, front(z), y, .024, { to: 'head', off: .015, seg: 8, rings: 2, mirror: true });
      }
      led([[rear(.39), .922], [rear(.62), .922], [rear(.748), .91]], .018);
      strip([[front(0.04), 0.65], [front(0.31), 0.65], [front(0.61), 0.667]], 0.016, C.red);
      for (const z of [0.44, 0.51, 0.58]) led([[rear(z), 0.84], [rear(z + 0.03), 0.919]], 0.018);
      break;
    case 'saloon':
      // Brightwork along the base of the side windows.
      strip([[b.sx(-1.08), .98], [b.sx(-.73), .97], [b.sx(.66), .926]], .009, C.chrome);
      grille([[.54,.036,.279],[.57,.022,.316],[.684,.012,.346],[.723,.031,.298]], C.chrome, true);
      grille([[.29,.56,.767],[.41,.592,.787],[.468,.71,.775]], C.gloss);
      led([[rear(0.43), 0.88], [rear(0.65), 0.88], [rear(0.69), 0.962]], 0.022);
      break;
    case 'suv': {
      grille([[.37,0,.454],[.47,0,.514],[.703,0,.454],[.758,0,.353]], C.gloss);
      for (const y of [.451, .50, .549]) strip([[front(.54), y], [front(.817), y]], .029, C.gloss);
      b.decal([[front(.54), .39], [front(.84), .42], [front(.82), .686], [front(.55), .66]],
        { to: 'dark', col: C.well, off: .005, mirror: true, rings: 4, smooth: 2 });
      for (const z of [.51, .63]) for (const y of [.812, .864])
        wallDisc(b, front(z), y, .017, { to: 'head', off: .02, seg: 12, rings: 2, mirror: true });
      const bar: P2[] = Array.from({ length: 20 }, (_, i) => [rear(i * 0.04), 1.072 + .015 * sstep(10, 19, i)]);
      strip(bar, 0.068, C.lensRed);
      b.ribbon(bar, 0.022, { to: 'tail', off: 0.017, mirror: true });
      break;
    }
    case 'pickup':
      grille([[.59,0,.416],[.692,0,.526],[.928,0,.526],[.976,0,.445]], C.plastic);
      // Rear cab glazing and the high-mounted stop lamp.
      b.g.body.box(.095, .164, 1.73, M(-.453, 1.284, 0), C.white);
      b.g.glass.rbox(.032, .349, 1.39, .015, 2, M(-.456, 1.536, 0), C.white);
      b.g.tail.box(.022, .027, .31, M(-.464, 1.762, 0), C.white);
      b.g.trim.box(.014, .35, .024, M(-.478, 1.536, .219), C.gloss, true);
      // Running boards and raised ribs in the load bed.
      b.g.dark.rbox(2.14, .065, .16, .02, 2, M(.1, .296, .975), C.plastic, true);
      for (let i = -6; i <= 6; i++)
        b.g.dark.box(1.94, .024, .045, M(-1.53, .85, i * .094), C.satin);
      b.ribbon([[front(.55), .935], [front(.77), .935], [front(.79), .727], [front(.66), .727]],
        .031, { to: 'head', off: .019, mirror: true });
      strip([[front(0.05), 0.82], [front(0.49), 0.82]], 0.052, C.chromeDark);
      led([[rear(0.76), 0.89], [rear(0.815), 0.89], [rear(0.815), 1.19], [rear(0.76), 1.19]], 0.027);
      break;
    case 'van':
      grille([[.456,0,.368],[.57,0,.437],[.792,0,.448],[.841,0,.38]], C.chromeDark);
      strip([[b.sx(-2.31), 1.14], [b.sx(-1.01), 1.14], [b.sx(-.82), 1.17]], .037, C.gloss);
      strip([[b.sx(-.88), 1.19], [b.sx(-.88), .42], [b.sx(.4), .42]], .009, C.gloss);
      b.g.trim.box(.018, .75, .016, M(-2.699, 1.573, 0), C.gloss);
      b.g.trim.rbox(.06, .416, .119, .025, 2, M(-2.713, .967, .83), C.lensRed, true);
      b.g.tail.box(.012, .322, .034, M(-2.748, .967, .842), C.white, true);
      strip([[rear(0.006), 0.81], [rear(0.006), 1.21]], 0.008, C.gloss);
      b.g.tail.box(.016, .026, .32, M(-2.704, 1.918, 0), C.white);
      break;
  }
}

/** The player's car. Every body shares the same buckets, so one set of materials paints them all. */
export function buildPlayerGeo(o: PlayerGeoOptions): VehicleGeo {
  const body = GARAGE[o.body].base;
  let b: CarBuilder;
  if (body === 'crossover') {
    b = new CarBuilder(HERO);
    b.buildBody();
    b.buildArches();
    b.buildTub();
    b.buildGreenhouse();
    dressHero(b);
  } else {
    b = buildVariant(PLAYER_VARIANT[body], true);
  }
  modelTrim(b, body);
  if (body === 'hatch' || body === 'suv') {
    // Roof extension with a shaded underside and recessed third brake light.
    const x = body === 'hatch' ? -1.55 : -1.54;
    const y = b.ghTopY(x, 0);
    b.g.roof.rbox(.222, .042, 1.228, .019, 2, M(x - .073, y - .014, 0), C.white);
    b.g.dark.rbox(.18, .045, 1.202, .018, 2, M(x - .08, y - .052, 0), C.gloss);
    b.g.tail.box(.012, .014, .48, M(x - .174, y - .046, 0), C.white);
  }
  const w = b.spec.wheel;
  buildWheel(b.g.tire, b.g.rim, { r: w.r, w: w.w, lod: 1, kind: 'car', caliper: b.g.caliper, caliperCol: C.white, style: o.rims === 'factory' ? GARAGE[body].rims : o.rims });
  const [yf, yr] = b.plateY;
  const pf = b.wallPt(b.out.S, yf, 0.02), pr = b.wallPt(0, yr, 0.02);
  b.g.trim.box(0.02, 0.19, 0.54, M(pf[0] - 0.012, pf[1], 0), C.gloss);
  b.g.trim.box(0.02, 0.19, 0.54, M(pr[0] + 0.012, pr[1], 0), C.gloss);
  const plates = [{ x: pf[0], y: pf[1], z: 0, ry: 0 }, { x: pr[0], y: pr[1], z: 0, ry: Math.PI }];
  // Measure the bare body: accessories must not lengthen the collision hull or lift the bonnet camera.
  return fitModel(b, finish(b, plates), o);
}

/** Fit the body to the measured envelope. Leave a rigid region around each
 * axle so the wheel arches and tyres remain circular, even on the L2 van. */
function fitModel(b: CarBuilder, geo: VehicleGeo, options: PlayerGeoOptions): VehicleGeo {
  const m = GARAGE[options.body], body = m.base, w = geo.wheel;
  const min = -m.length / 2, max = m.length / 2;
  let lo = Infinity, hi = -Infinity;
  for (const name of BUCKETS) {
    if (name === 'tire' || name === 'rim' || name === 'caliper') continue;
    const p = b.g[name].p;
    for (let i = 0; i < p.length; i += 3) {
      lo = Math.min(lo, p[i]);
      hi = Math.max(hi, p[i]);
    }
  }
  addStripes(b, options.stripes);
  if (!m.glb || body !== 'pickup') addWing(b, body, options.wing);
  if (options.body !== 'corvette') addRack(b, options.rack);
  const mid = ((w.xf + w.xr) / 2 - lo) * m.length / (hi - lo) + min;
  const xf = mid + m.wheelbase / 2, xr = mid - m.wheelbase / 2;
  const r = w.r + .075;
  const X = new Lin([[lo - 1, min - 1], [lo, min], [w.xr-r, xr-r], [w.xr+r, xr+r],
    [w.xf-r, xf-r], [w.xf+r, xf+r], [hi, max], [hi + 1, max + 1]]);
  const shoulder = w.r * 2 + .08;
  const sy = (m.height - shoulder) / (geo.height - shoulder);
  const sz = m.width / (2 * b.spec.hw);
  const Y = (y: number) => y <= shoulder ? y : shoulder + (y - shoulder) * sy;

  // Project the nameplate onto the curved tailgate, including the crease
  // above the licence plate. Each pair is bottom/top at a fixed lateral offset.
  const [z, y, width, height] = {
    crossover: [-.472, .718, .29, .057], hatch: [0, .791, .17, .048],
    saloon: [.51, .769, .235, .056], suv: [0, .967, .84, .058],
    pickup: [0, .968, 1.17, .115], van: [-.474, .813, .34, .055],
  }[body];
  const lettering: number[] = [];
  for (let i = 0; i <= 24; i++) for (const dy of [-.5, .5]) {
    const lateral = z + (i / 24 - .5) * width;
    const point = b.wallPt(b.sz(Math.abs(lateral), false), y + height * dy, .018);
    lettering.push(X.at(point[0]), Y(point[1]), Math.sign(lateral) * point[2] * sz);
  }
  for (const k of BUCKETS) {
    if (k === 'tire' || k === 'rim' || k === 'caliper') continue;
    const { p, n } = b.g[k];
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i+1];
      const sx = Math.max(.1, (X.at(x + .001) - X.at(x - .001)) * 500);
      p[i] = X.at(x); p[i+1] = Y(y); p[i+2] *= sz;
      const nx = n[i] / sx, ny = n[i+1] / (y > shoulder ? sy : 1), nz = n[i+2] / sz;
      const len = Math.hypot(nx, ny, nz) || 1;
      n[i] = nx / len; n[i+1] = ny / len; n[i+2] = nz / len;
    }
  }
  for (const plate of geo.plates) {
    plate.x = X.at(plate.x);
    plate.y = Y(plate.y);
  }
  return { ...geo, name: m.name, lettering, length: m.length, width: geo.width * sz, height: m.height,
    wheel: { ...w, xf, xr, z: w.z * sz } };
}

export const TRAFFIC_VARIANT_COUNT = 8 + US_CARS.length;
export const TRAFFIC_VARIANT_INFO: { name: string; length: number; width: number; height: number }[] = [
  { name: 'Hatchback', length: 4.1, width: 1.78, height: 1.45 },
  { name: 'Saloon', length: 4.7, width: 1.85, height: 1.45 },
  { name: 'SUV', length: 4.8, width: 1.95, height: 1.7 },
  { name: 'Van', length: 5.4, width: 2.0, height: 2.0 },
  { name: 'Taxi', length: 4.7, width: 1.85, height: 1.6 },
  { name: 'City bus', length: 12.0, width: 2.55, height: 3.1 },
  { name: 'Box truck', length: 7.5, width: 2.4, height: 3.2 },
  { name: 'Pickup', length: 5.4, width: 2.0, height: 1.85 },
  ...US_CARS.map(id => GARAGE[id]),
];

/** Shell and trim of one traffic body, without wheels. `hero` tessellates it finely enough for the chase camera. */
function buildVariant(kind: number, hero = false): CarBuilder {
  const k = ((Math.round(kind) % TRAFFIC_VARIANT_COUNT) + TRAFFIC_VARIANT_COUNT) % TRAFFIC_VARIANT_COUNT;
  let b: CarBuilder;
  const std = (sp: CarSpec): CarBuilder => {
    const c = new CarBuilder(hero ? { ...sp, lod: 1, greenhouse: sp.greenhouse && { ...sp.greenhouse, step: sp.greenhouse.step * 0.5 } } : sp);
    c.buildBody(); c.buildArches(); c.buildTub(); c.buildGreenhouse();
    return c;
  };
  switch (k) {
    case 0:
      b = std(HATCH);
      dressCar(b, {
        headY: [0.585, 0.7], headZ: 0.36, headX: 1.6, tailY: [0.82, 0.94], tailZ: 0.38, tailX: -1.72,
        grille: [0.3, 0.55, 0.67], intake: [0.46, 0.29, 0.42], doors: [0.68, -0.26], handles: [-0.08, -0.95], archDoor: -1.12,
        mirror: 0.56, plateF: 0.49, plateR: 0.66, sill: 0.29, bumperF: 0.47, bumperR: 0.52, exhaust: 0.36,
      });
      break;
    case 1:
      b = std(SALOON);
      dressCar(b, {
        headY: [0.6, 0.72], headZ: 0.36, headX: 1.78, tailY: [0.86, 0.99], tailZ: 0.4, tailX: -1.85,
        grille: [0.32, 0.56, 0.68], intake: [0.48, 0.3, 0.43], doors: [0.82, -0.3], handles: [-0.12, -0.92], archDoor: -1.12,
        mirror: 0.7, plateF: 0.5, plateR: 0.7, sill: 0.3, bumperF: 0.48, bumperR: 0.55, exhaust: 0.38,
      });
      break;
    case 2:
      b = std(SUV);
      dressCar(b, {
        headY: [0.78, 0.9], headZ: 0.4, headX: 1.92, tailY: [0.98, 1.12], tailZ: 0.42, tailX: -1.95,
        grille: [0.36, 0.72, 0.86], intake: [0.5, 0.4, 0.56], doors: [0.8, -0.3], handles: [-0.12, -0.95], archDoor: -1.14,
        mirror: 0.68, plateF: 0.64, plateR: 0.8, sill: 0.4, bumperF: 0.62, bumperR: 0.66, exhaust: 0.46,
      });
      break;
    case 3:
      b = std(VAN);
      dressCar(b, {
        headY: [0.74, 0.88], headZ: 0.45, headX: 2.25, tailY: [0.95, 1.18], tailZ: 0.7, tailX: -2.6,
        grille: [0.34, 0.66, 0.8], intake: [0.5, 0.36, 0.52], doors: [1.36, 0.42], handles: [0.56],
        mirror: 1.3, plateF: 0.58, plateR: 0.7, sill: 0.4, bumperF: 0.56, bumperR: 0.6,
      });
      break;
    case 4:
      b = std(SALOON);
      dressCar(b, {
        headY: [0.6, 0.72], headZ: 0.36, headX: 1.78, tailY: [0.86, 0.99], tailZ: 0.4, tailX: -1.85,
        grille: [0.32, 0.56, 0.68], intake: [0.48, 0.3, 0.43], doors: [0.82, -0.3], handles: [-0.12, -0.92], archDoor: -1.12,
        mirror: 0.7, plateF: 0.5, plateR: 0.7, sill: 0.3, bumperF: 0.48, bumperR: 0.55, exhaust: 0.38, taxi: true,
      });
      break;
    case 5:
      b = std(BUS);
      dressBus(b);
      break;
    case 6:
      b = std(TRUCK_CAB);
      dressTruck(b);
      break;
    default:
      b = std(PICKUP);
      dressCar(b, {
        headY: [0.8, 0.94], headZ: 0.45, headX: 2.25, tailY: [0.84, 1.24], tailZ: 0.74, tailX: -2.5,
        grille: [0.5, 0.7, 0.94], intake: [0.55, 0.42, 0.58], doors: [1.3, 0.42], handles: [0.56],
        mirror: 1.2, plateF: 0.64, plateR: 0.78, sill: 0.44, bumperF: 0.6, bumperR: 0.64, exhaust: 0.42,
      });
      b.ribbon([[b.sx(-0.45), 0.44], [b.sx(-0.45), 1.29]], 0.012, { to: 'trim', col: C.gloss, off: 0.002, mirror: true });
      b.ribbon([[b.sz(0.86, false), 1.28], [b.sz(0.86, false), 0.66]], 0.009, { to: 'trim', col: C.gloss, off: 0.002, mirror: true });
      b.ribbon([[b.sz(0.86, false), 0.66], [0, 0.66]], 0.009, { to: 'trim', col: C.gloss, off: 0.002 });
      b.g.trim.rbox(0.03, 0.05, 0.2, 0.012, 1, M(-2.69, 1.14, 0), C.chrome);
      b.g.dark.rbox(0.18, 0.15, 1.94, 0.04, 1, M(-2.74, 0.52, 0), C.satin);
      break;
  }
  return b;
}

export function buildVariantGeo(kind: number): VehicleGeo {
  const id = US_CARS[kind - 8];
  if (id) {
    const base = GARAGE[id].base;
    let b: CarBuilder;
    if (base === 'crossover') {
      b = new CarBuilder({ ...HERO, lod: .5, greenhouse: { ...HERO.greenhouse!, step: .15 } });
      b.buildBody(); b.buildArches(); b.buildTub(); b.buildGreenhouse();
      dressCar(b, {
        headY: [.65, .78], headZ: .36, headX: 1.7, tailY: [.86, 1], tailZ: .39, tailX: -1.78,
        grille: [.34, .63, .7], intake: [.47, .3, .47], doors: [.65, -.29], handles: [-.08, -.95], archDoor: -1.12,
        mirror: .59, plateF: .51, plateR: .69, sill: .31, bumperF: .49, bumperR: .53, exhaust: .37,
      });
    } else b = buildVariant(PLAYER_VARIANT[base]);
    const geo = fitModel(b, finish(b), { body: id, rims: 'factory', rack: 'none', wing: 'none', stripes: 'none' });
    bakeWheels(b, geo.wheel);
    return geo;
  }
  const b = buildVariant(kind);
  bakeWheels(b);
  return finish(b);
}

/** Merge several buckets into one accumulator (used to map buckets onto material sets). */
export function mergeBuckets(g: Record<Bucket, Geo>, names: readonly Bucket[]): Geo {
  const o = new Geo();
  for (const n of names) o.append(g[n]);
  return o;
}



