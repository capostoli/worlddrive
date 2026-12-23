import * as THREE from 'three';
import { sidewalkWidthFor, type CityWorld, type Road } from './world';
import type { CityArchStyle } from './cityStyle';
import { styleId } from './cityStyle';
import { buildStreetProps2 } from './streetProps2';

/* ================================================================
 *  WorldDrive — Street furniture layer
 *
 *  A self-contained, deterministic builder for ground-level street
 *  realism: mast-arm traffic signals + street-name blades at real
 *  geometric road crossings, and city-specific pavement props
 *  (subway entrances, Morris columns, phone boxes, vending machines…).
 *
 *  Everything is merged into a handful of vertex-coloured meshes plus
 *  one canvas-texture sign atlas, so a whole city costs ~6 draw calls.
 *  No external assets, no imports from the landmark kit.
 * ================================================================ */

export interface StreetFurnitureOptions {
  streetTrees?: number[];
  /** Cast sun shadows from solid props (default true). */
  shadows?: boolean;
  /** Override the deterministic seed (defaults to a hash of the city id). */
  seed?: number;
  /** Max traffic-signal pole assemblies city-wide (default 260). */
  maxSignals?: number;
  /** Set false to skip the city-specific pavement props. */
  props?: boolean;
  /** Set false to skip traffic signals / street blades. */
  signals?: boolean;
  /** Set false to skip flat ground decals (manholes, grates, tactile paving, tree grates). */
  decals?: boolean;
  /** Density multiplier for the generic "filler" props (default 1). */
  density?: number;
}

/** State of one signal axis. */
export type SignalState = 'green' | 'amber' | 'red';

export interface SignalController {
  /** Advance phases to `time` (seconds) and refresh lens colours. Cheap; call once per frame. */
  update(time: number): void;
  /** State of the signal governing a vehicle at (x, z) travelling with `heading` (radians, atan2(dz, dx) in world XZ),
   *  or null when no signal controls that approach within `range` metres. */
  stateFor(x: number, z: number, heading: number, range?: number): SignalState | null;
  readonly count: number;
}

/* ================================================================ Small utilities ================================================================ */

const TAU = Math.PI * 2;
export const SIDEWALK_Y = 0.16; // top of the raised pavements built by CityScene

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function hashStr(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Deterministic PRNG (mulberry32). */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type RGB = [number, number, number];
export type Col = string | RGB;
export type V3 = [number, number, number];

const _tmpCol = new THREE.Color();
const colCache = new Map<string, RGB>();
/** Linear-space RGB triple for a hex colour, optionally multiplied by a gain (>1 for emissive glow). */
export function C(hex: string, scale = 1): RGB {
  const key = scale === 1 ? hex : `${hex}*${scale}`;
  let c = colCache.get(key);
  if (!c) {
    _tmpCol.set(hex);
    c = [_tmpCol.r * scale, _tmpCol.g * scale, _tmpCol.b * scale];
    colCache.set(key, c);
  }
  return c;
}
function resolveCol(c: Col): RGB { return typeof c === 'string' ? C(c) : c; }
/** sRGB hex shade (for canvas painting). */
export function tint(hex: string, k: number): string {
  _tmpCol.set(hex); _tmpCol.multiplyScalar(k);
  return '#' + _tmpCol.getHexString();
}

/* ================================================================ Merged geometry buckets ================================================================ */

/**
 * Vertex-coloured triangle buffer with a movable local frame. All primitives take local
 * coordinates (x right, y up, z forward when yaw = 0) and emit counters-clockwise faces
 * viewed from outside.
 *
 * Backed by growable typed arrays: emitting ~200k triangles with plain JS arrays and
 * per-vertex temporaries costs ~80 ms, this costs a fraction of that.
 */
export class FB {
  pos = new Float32Array(1 << 14);
  nrm = new Float32Array(1 << 14);
  col = new Float32Array(1 << 14);
  /** Floats in use (3 per vertex). */
  n = 0;
  private ox = 0; private oy = 0; private oz = 0; private fz = 1; private fx = 0;

  get tris(): number { return this.n / 9; }

  frame(x: number, y: number, z: number, yaw: number): void {
    this.ox = x; this.oy = y; this.oz = z; this.fx = Math.cos(yaw); this.fz = Math.sin(yaw);
  }
  private grow(): void {
    const cap = this.pos.length * 2;
    const p = new Float32Array(cap); p.set(this.pos); this.pos = p;
    const n = new Float32Array(cap); n.set(this.nrm); this.nrm = n;
    const c = new Float32Array(cap); c.set(this.col); this.col = c;
  }
  private v(p: V3, n: V3, c: RGB): void {
    const i = this.n;
    if (i + 3 > this.pos.length) this.grow();
    const fx = this.fx, fz = this.fz;
    const pos = this.pos, nrm = this.nrm, col = this.col;
    pos[i] = this.ox + p[0] * fx + p[2] * fz; pos[i + 1] = this.oy + p[1]; pos[i + 2] = this.oz - p[0] * fz + p[2] * fx;
    nrm[i] = n[0] * fx + n[2] * fz; nrm[i + 1] = n[1]; nrm[i + 2] = -n[0] * fz + n[2] * fx;
    col[i] = c[0]; col[i + 1] = c[1]; col[i + 2] = c[2];
    this.n = i + 3;
  }
  private triN(c: RGB, a: V3, b: V3, d: V3, na: V3, nb: V3, nd: V3): void {
    this.v(a, na, c); this.v(b, nb, c); this.v(d, nd, c);
  }

  /** Flat triangle; front face is the winding order (CCW). */
  tri(col: Col, a: V3, b: V3, d: V3): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l;
    const c = resolveCol(col); const n: V3 = [nx, ny, nz];
    this.v(a, n, c); this.v(b, n, c); this.v(d, n, c);
  }

  /** Flat quad a,b,c,d (CCW from the front). */
  quad(col: Col, a: V3, b: V3, c: V3, d: V3): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l;
    const cc = resolveCol(col); const n: V3 = [nx, ny, nz];
    this.v(a, n, cc); this.v(b, n, cc); this.v(c, n, cc);
    this.v(a, n, cc); this.v(c, n, cc); this.v(d, n, cc);
  }

  /** Vertical quad facing local horizontal normal (nx, nz); (x, z) is the bottom centre. */
  vquad(col: Col, x: number, y0: number, z: number, w: number, h: number, nx: number, nz: number): void {
    const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    const rx = nz, rz = -nx, hw = w / 2;
    this.quad(col,
      [x - rx * hw, y0, z - rz * hw], [x + rx * hw, y0, z + rz * hw],
      [x + rx * hw, y0 + h, z + rz * hw], [x - rx * hw, y0 + h, z - rz * hw]);
  }

  /** Box: bottom-centre at (x, y0, z); rot rotates around its own Y axis. */
  box(col: Col, x: number, y0: number, z: number, w: number, h: number, d: number, rot = 0, bottom = false): void {
    const c = resolveCol(col);
    const hw = w / 2, hd = d / 2, cr = Math.cos(rot), sr = Math.sin(rot);
    const base: [number, number][] = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    const rb: [number, number][] = base.map(([px, pz]) => [x + px * cr + pz * sr, z - px * sr + pz * cr]);
    const topY = y0 + h;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const mx = (base[i][0] + base[j][0]) / 2, mz = (base[i][1] + base[j][1]) / 2;
      const ml = Math.hypot(mx, mz) || 1;
      const n: V3 = [(mx * cr + mz * sr) / ml, 0, (-mx * sr + mz * cr) / ml];
      const A: V3 = [rb[i][0], y0, rb[i][1]], B: V3 = [rb[i][0], topY, rb[i][1]];
      const Cc: V3 = [rb[j][0], topY, rb[j][1]], D: V3 = [rb[j][0], y0, rb[j][1]];
      this.v(A, n, c); this.v(B, n, c); this.v(Cc, n, c);
      this.v(A, n, c); this.v(Cc, n, c); this.v(D, n, c);
    }
    const up: V3 = [0, 1, 0];
    const T = (k: number): V3 => [rb[k][0], topY, rb[k][1]];
    this.v(T(3), up, c); this.v(T(2), up, c); this.v(T(1), up, c);
    this.v(T(3), up, c); this.v(T(1), up, c); this.v(T(0), up, c);
    if (bottom) {
      const dn: V3 = [0, -1, 0];
      const Bm = (k: number): V3 => [rb[k][0], y0, rb[k][1]];
      this.v(Bm(0), dn, c); this.v(Bm(1), dn, c); this.v(Bm(2), dn, c);
      this.v(Bm(0), dn, c); this.v(Bm(2), dn, c); this.v(Bm(3), dn, c);
    }
  }

  /** Vertical cylinder / truncated cone from y0 to y0 + h, smooth radial normals, top cap. */
  cyl(col: Col, x: number, z: number, rb: number, rt: number, y0: number, h: number, seg = 8, cap = true): void {
    const c = resolveCol(col);
    const slope = rb - rt;
    const nl = Math.hypot(h, slope) || 1;
    const ny = slope / nl, nr = h / nl;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const b0: V3 = [x + c0 * rb, y0, z + s0 * rb], b1: V3 = [x + c1 * rb, y0, z + s1 * rb];
      const t0: V3 = [x + c0 * rt, y0 + h, z + s0 * rt], t1: V3 = [x + c1 * rt, y0 + h, z + s1 * rt];
      const n0: V3 = [c0 * nr, ny, s0 * nr], n1: V3 = [c1 * nr, ny, s1 * nr];
      if (rt > 1e-4) {
        this.triN(c, b0, t0, t1, n0, n0, n1);
        this.triN(c, b0, t1, b1, n0, n1, n1);
      } else {
        this.v(b0, n0, c); this.v(t0, [0, 1, 0], c); this.v(b1, n1, c);
      }
    }
    if (cap && rt > 1e-4) {
      const up: V3 = [0, 1, 0];
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
        this.v([x, y0 + h, z], up, c);
        this.v([x + Math.cos(a1) * rt, y0 + h, z + Math.sin(a1) * rt], up, c);
        this.v([x + Math.cos(a0) * rt, y0 + h, z + Math.sin(a0) * rt], up, c);
      }
    }
  }

  /** Hemispherical dome: base ring radius r (x) / rz (z) at y0, apex at y0 + h. */
  dome(col: Col, x: number, z: number, r: number, y0: number, h: number, seg = 8, rings = 3, rz = r): void {
    const c = resolveCol(col);
    const ringIdx: number[] = [];
    for (let j = 0; j < rings; j++) ringIdx.push(j);
    for (let j = 0; j < rings; j++) {
      const p0 = (j / rings) * (Math.PI / 2), p1 = ((j + 1) / rings) * (Math.PI / 2);
      const c0 = Math.cos(p0), s0 = Math.sin(p0), c1 = Math.cos(p1), s1 = Math.sin(p1);
      const apex = j === rings - 1;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
        const ca0 = Math.cos(a0), sa0 = Math.sin(a0), ca1 = Math.cos(a1), sa1 = Math.sin(a1);
        const nrm = (ca: number, sa: number, cf: number, sf: number): V3 => {
          const nx = (ca * cf) / r, ny = sf / h, nz = (sa * cf) / rz;
          const l = Math.hypot(nx, ny, nz) || 1;
          return [nx / l, ny / l, nz / l];
        };
        const b0: V3 = [x + ca0 * r * c0, y0 + h * s0, z + sa0 * rz * c0];
        const b1: V3 = [x + ca1 * r * c0, y0 + h * s0, z + sa1 * rz * c0];
        const n0 = nrm(ca0, sa0, c0, s0), n1 = nrm(ca1, sa1, c0, s0);
        if (!apex) {
          const t0: V3 = [x + ca0 * r * c1, y0 + h * s1, z + sa0 * rz * c1];
          const t1: V3 = [x + ca1 * r * c1, y0 + h * s1, z + sa1 * rz * c1];
          const m0 = nrm(ca0, sa0, c1, s1), m1 = nrm(ca1, sa1, c1, s1);
          this.triN(c, b0, t0, t1, n0, m0, m1);
          this.triN(c, b0, t1, b1, n0, m1, n1);
        } else {
          const ap: V3 = [x, y0 + h, z];
          const an: V3 = [0, 1, 0];
          this.triN(c, b0, ap, b1, n0, an, n1);
        }
      }
    }
  }

  /** Low-poly ellipsoid (full sphere) centred at (x, y, z). */
  ball(col: Col, x: number, y: number, z: number, rx: number, ry: number, rz: number, seg = 7, rings = 4): void {
    const c = resolveCol(col);
    const ringP = (j: number, a: number): { p: V3; n: V3 } => {
      const ph = -Math.PI / 2 + (j / rings) * Math.PI;
      const cf = Math.cos(ph), sf = Math.sin(ph);
      const ca = Math.cos(a), sa = Math.sin(a);
      const nx = (ca * cf) / rx, ny = sf / ry, nz = (sa * cf) / rz;
      const l = Math.hypot(nx, ny, nz) || 1;
      return { p: [x + ca * rx * cf, y + ry * sf, z + sa * rz * cf], n: [nx / l, ny / l, nz / l] };
    };
    const bot = { p: [x, y - ry, z] as V3, n: [0, -1, 0] as V3 };
    const top = { p: [x, y + ry, z] as V3, n: [0, 1, 0] as V3 };
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
      const p0 = ringP(1, a0), p1 = ringP(1, a1);
      this.triN(c, bot.p, p0.p, p1.p, bot.n, p0.n, p1.n);
    }
    for (let j = 1; j < rings - 1; j++) {
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
        const b0 = ringP(j, a0), b1 = ringP(j, a1), t0 = ringP(j + 1, a0), t1 = ringP(j + 1, a1);
        this.triN(c, b0.p, t0.p, t1.p, b0.n, t0.n, t1.n);
        this.triN(c, b0.p, t1.p, b1.p, b0.n, t1.n, b1.n);
      }
    }
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
      const p0 = ringP(rings - 1, a0), p1 = ringP(rings - 1, a1);
      this.triN(c, p0.p, top.p, p1.p, p0.n, top.n, p1.n);
    }
  }

  /** Flat disc facing local horizontal normal (nx, nz) — lenses, pedestrian icons. */
  disc(col: Col, x: number, y: number, z: number, r: number, nx: number, nz: number, seg = 8): void {
    const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    const rx = nz, rz = -nx;
    const c = resolveCol(col); const n: V3 = [nx, 0, nz];
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
      this.v([x, y, z], n, c);
      this.v([x + rx * Math.cos(a0) * r, y + Math.sin(a0) * r, z + rz * Math.cos(a0) * r], n, c);
      this.v([x + rx * Math.cos(a1) * r, y + Math.sin(a1) * r, z + rz * Math.cos(a1) * r], n, c);
    }
  }

  /** Horizontal cylinder along local X centred at (x, y, z) — cart wheels, pipes. */
  cylX(col: Col, x: number, y: number, z: number, r: number, len: number, seg = 8): void {
    const c = resolveCol(col);
    const h = len / 2, x0 = x - h, x1 = x + h;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const n0: V3 = [0, c0, s0], n1: V3 = [0, c1, s1];
      const a0p: V3 = [x0, y + c0 * r, z + s0 * r], a1p: V3 = [x0, y + c1 * r, z + s1 * r];
      const b0p: V3 = [x1, y + c0 * r, z + s0 * r], b1p: V3 = [x1, y + c1 * r, z + s1 * r];
      this.triN(c, a0p, a1p, b1p, n0, n1, n1);
      this.triN(c, a0p, b1p, b0p, n0, n1, n0);
    }
    const nx1: V3 = [1, 0, 0], nx0: V3 = [-1, 0, 0];
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
      const p0: V3 = [x1, y + Math.cos(a0) * r, z + Math.sin(a0) * r];
      const p1: V3 = [x1, y + Math.cos(a1) * r, z + Math.sin(a1) * r];
      this.v([x1, y, z], nx1, c); this.v(p0, nx1, c); this.v(p1, nx1, c);
      const q0: V3 = [x0, y + Math.cos(a0) * r, z + Math.sin(a0) * r];
      const q1: V3 = [x0, y + Math.cos(a1) * r, z + Math.sin(a1) * r];
      this.v([x0, y, z], nx0, c); this.v(q1, nx0, c); this.v(q0, nx0, c);
    }
  }
}

/* ================================================================ Sign atlas ================================================================ */

const ATLAS_SIZE = 2048;
const CELL_W = 256;
const CELL_H = 64;
/** Shelf heights the packer rounds cells up to (keeps shelf waste small with mixed sign shapes). */
const ATLAS_BUCKETS = [64, 96, 128, 192, 256];
const ATLAS_MAX_PAGES = 3;
const ATLAS_PAD = 2;

const FONT_LATIN = '"Arial Narrow", "Helvetica Neue", Arial, "Segoe UI", sans-serif';
const FONT_JP = '"Yu Gothic", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Meiryo", "MS Gothic", sans-serif';

export interface SignDesign {
  text: string;
  bg: string;
  bg2?: string;
  fg: string;
  border?: string;
  accent?: string;
  sub?: string;
  /** World w/h aspect of horizontal sign quads that sample this cell (text is pre-compensated). */
  aspect?: number;
  /** 'h' = horizontal text, 'v' = upright glyphs stacked along cell X (for vertical blade signs). */
  mode?: 'h' | 'v';
  jp?: boolean;
  weight?: number;
  /** Cell size in pixels (default 256×64). */
  cw?: number;
  ch?: number;
  /** Custom painter (ctx is translated to the cell origin, clipped to cw×ch). Overrides text rendering. */
  art?: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

/** Abbreviate long English street names only when auto-shrink would get too small to read. */
function abbrEn(s: string): string {
  let t = s;
  t = t.replace(/\bStreet\b/g, 'St').replace(/\bAvenue\b/g, 'Ave').replace(/\bBoulevard\b/g, 'Blvd')
    .replace(/\bRoad\b/g, 'Rd').replace(/\bDrive\b/g, 'Dr').replace(/\bLane\b/g, 'Ln')
    .replace(/\bPlace\b/g, 'Pl').replace(/\bCrescent\b/g, 'Cres').replace(/\bTerrace\b/g, 'Tce')
    .replace(/\bSquare\b/g, 'Sq');
  t = t.replace(/^West\s+/i, 'W ').replace(/^East\s+/i, 'E ').replace(/^North\s+/i, 'N ').replace(/^South\s+/i, 'S ');
  return t;
}

function paintCell(ctx: CanvasRenderingContext2D, d: SignDesign, W: number, H: number): void {
  if (d.art) { ctx.clearRect(0, 0, W, H); ctx.save(); d.art(ctx, W, H); ctx.restore(); return; }
  const bg2 = d.bg2 ?? tint(d.bg, 0.86);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, d.bg); g.addColorStop(1, bg2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // Soft top sheen so signs read as painted metal / lit plastic rather than flat blocks.
  const sheen = ctx.createLinearGradient(0, 0, 0, H * 0.5);
  sheen.addColorStop(0, 'rgba(255,255,255,0.10)'); sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen; ctx.fillRect(0, 0, W, H * 0.5);
  if (d.accent) {
    const a = Math.max(3, Math.round(H * 0.09));
    ctx.fillStyle = d.accent; ctx.fillRect(0, H - a, W, a); ctx.fillRect(0, 0, W, Math.max(2, a >> 1));
  }
  if (d.border) {
    ctx.strokeStyle = d.border; ctx.lineWidth = Math.max(2, Math.round(Math.min(W, H) * 0.045));
    ctx.strokeRect(ctx.lineWidth / 2 + 1, ctx.lineWidth / 2 + 1, W - ctx.lineWidth - 2, H - ctx.lineWidth - 2);
  }

  const stack = d.jp ? FONT_JP : FONT_LATIN;
  const weight = d.weight ?? 800;
  const fg = d.fg;

  if (d.mode === 'v') {
    // Upright glyphs stacked along cell X; first glyph sits near the cell's right edge so it lands at the top of a vertical blade.
    const chars = Array.from(d.text).slice(0, 10);
    const n = Math.max(1, chars.length);
    const pad = Math.max(6, W * 0.04);
    const span = W - pad * 2;
    const spacing = span / n;
    const fontPx = Math.min(H * 0.72, spacing * 0.96);
    ctx.font = `${weight} ${fontPx}px ${stack}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = fg;
    for (let i = 0; i < n; i++) {
      const cx = W - pad - spacing * (i + 0.5);
      ctx.save();
      ctx.translate(cx, H / 2 + 1);
      ctx.rotate(Math.PI / 2);
      ctx.fillText(chars[i], 0, 0);
      ctx.restore();
    }
    return;
  }

  // The cell's own pixel aspect; text is squeezed horizontally so glyphs come out undistorted on the quad.
  const pixAspect = W / H;
  const aspect = d.aspect ?? pixAspect;
  const sx = Math.max(0.25, Math.min(4, pixAspect / aspect));
  const maxW = (W - 18) / sx;
  let text = d.text;
  // Integer, even font sizes: Chrome re-rasterises glyph runs for every new size, which costs ~1 ms per sign.
  let fontPx = Math.round(((d.sub ? 0.56 : 0.67) * H) / 2) * 2;
  const setFont = (px: number) => { ctx.font = `${weight} ${px}px ${stack}`; return ctx.measureText(text).width; };
  let tw = setFont(fontPx);
  if (tw > maxW) {
    const ab = abbrEn(text);
    if (ab !== text) {
      const abW = ctx.measureText(ab).width;
      if (fontPx * maxW / tw < 30 && abW < tw) { text = ab; tw = abW; }
    }
  }
  if (tw > maxW) {
    fontPx = Math.max(10, Math.round((fontPx * maxW / tw) / 2) * 2);
    tw = setFont(fontPx);
  }
  while (tw > maxW && text.length > 4) {
    text = text.slice(0, -2).trimEnd() + '…';
    tw = setFont(fontPx);
  }
  const hasSub = !!d.sub;
  const cy = hasSub ? H * 0.385 : H * 0.52;
  // One draw per line (a second, offset pass for a soft drop shadow doubles the text cost).
  ctx.save();
  ctx.translate(W / 2, cy);
  ctx.scale(sx, 1);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = fg;
  ctx.fillText(text, 0, 0);
  ctx.restore();
  if (hasSub && d.sub) {
    ctx.save();
    ctx.translate(W / 2, H * 0.8);
    ctx.scale(sx, 1);
    ctx.font = `700 ${Math.round(H * 0.22)}px ${stack}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = d.fg; ctx.globalAlpha = 0.92;
    ctx.fillText(d.sub, 0, 0);
    ctx.restore();
  }
}

interface AtlasPage { w: number; h: number; nextY: number; shelves: Map<number, { x: number; y: number; h: number }>; }
interface AtlasRect { page: number; x: number; y: number; w: number; h: number; }

/**
 * Shelf-packs sign cells of mixed sizes into a 2048² canvas (plus up to two 2048×1024 overflow pages).
 * Designs dedupe by key and the allocator politely refuses when every page is full.
 */
export class Atlas {
  readonly designs: SignDesign[] = [];
  private readonly map = new Map<string, number>();
  private readonly rects: AtlasRect[] = [];
  private readonly pages: AtlasPage[] = [];

  add(key: string, d: SignDesign): number {
    const hit = this.map.get(key);
    if (hit !== undefined) return hit;
    const w = Math.min(ATLAS_SIZE, d.cw ?? CELL_W), h = Math.min(256, d.ch ?? CELL_H);
    const bucket = ATLAS_BUCKETS.find((b) => b >= h) ?? 256;
    const tryPlace = (pg: AtlasPage, page: number): AtlasRect | null => {
      let sh = pg.shelves.get(bucket);
      if (sh && sh.x + w + ATLAS_PAD > pg.w) sh = undefined; // this shelf is full
      if (!sh) {
        if (pg.nextY + bucket + ATLAS_PAD > pg.h) return null;
        sh = { x: 0, y: pg.nextY, h: bucket };
        pg.shelves.set(bucket, sh);
        pg.nextY += bucket + ATLAS_PAD;
      }
      const r: AtlasRect = { page, x: sh.x, y: sh.y, w, h };
      sh.x += w + ATLAS_PAD;
      return r;
    };
    for (let pi = 0; pi < this.pages.length; pi++) {
      const r = tryPlace(this.pages[pi], pi);
      if (r) return this.commit(key, d, r);
    }
    if (this.pages.length >= ATLAS_MAX_PAGES) return -1;
    const pg: AtlasPage = { w: ATLAS_SIZE, h: this.pages.length === 0 ? ATLAS_SIZE : ATLAS_SIZE / 2, nextY: 0, shelves: new Map() };
    this.pages.push(pg);
    const r = tryPlace(pg, this.pages.length - 1);
    return r ? this.commit(key, d, r) : -1;
  }

  private commit(key: string, d: SignDesign, r: AtlasRect): number {
    const idx = this.designs.length;
    this.designs.push(d);
    this.rects.push(r);
    this.map.set(key, idx);
    return idx;
  }

  get count(): number { return this.designs.length; }
  get pageCount(): number { return this.pages.length; }
  pageSize(page: number): { w: number; h: number } {
    const pg = this.pages[Math.max(0, Math.min(this.pages.length - 1, page))];
    return pg ? { w: pg.w, h: pg.h } : { w: ATLAS_SIZE, h: ATLAS_SIZE };
  }

  rect(cell: number): { page: number; u0: number; u1: number; vBot: number; vTop: number } {
    const r = this.rects[cell];
    const pg = this.pages[r.page];
    const iu = 1.2 / pg.w, iv = 1.2 / pg.h;
    return {
      page: r.page,
      u0: r.x / pg.w + iu,
      u1: (r.x + r.w) / pg.w - iu,
      vTop: 1 - r.y / pg.h - iv,
      vBot: 1 - (r.y + r.h) / pg.h + iv,
    };
  }

  /** One canvas texture per page (empty array when nothing was registered or there is no DOM). */
  buildTextures(): (THREE.CanvasTexture | null)[] {
    if (!this.designs.length || typeof document === 'undefined') return [];
    const out: (THREE.CanvasTexture | null)[] = [];
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    let paint = 0;
    for (let pi = 0; pi < this.pages.length; pi++) {
      const pg = this.pages[pi];
      const canvas = document.createElement('canvas');
      canvas.width = pg.w; canvas.height = pg.h;
      const ctx = canvas.getContext('2d');
      if (!ctx) { out.push(null); continue; }
      // Left transparent: sign cells with `art` painters cut their own outline (round / octagonal / triangular plates).
      const p0 = typeof performance !== 'undefined' ? performance.now() : 0;
      for (let i = 0; i < this.designs.length; i++) {
        const r = this.rects[i];
        if (r.page !== pi) continue;
        // No clip: per-cell save/clip/restore costs ~0.3 ms each in Chrome's canvas and the
        // painters already stay inside their rect (text is width-fitted, plates are inset).
        ctx.save();
        ctx.translate(r.x, r.y);
        try { paintCell(ctx, this.designs[i], r.w, r.h); } catch { /* keep atlas robust even if a font call fails */ }
        ctx.restore();
      }
      paint += (typeof performance !== 'undefined' ? performance.now() : 0) - p0;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = 8;
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.needsUpdate = true;
      tex.name = `street-furniture-atlas-${pi}`;
      out.push(tex);
    }
    this.paintMs = paint;
    this.totalMs = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
    return out;
  }

  paintMs = 0;
  totalMs = 0;
}

/* ================================================================ Geo: buckets + sign quads + pose ================================================================ */

interface SignBuf { pos: number[]; nrm: number[]; uv: number[]; }
type SignKind = 'sign' | 'lit' | 'decal';

export class Geo {
  readonly atlas: Atlas;
  readonly metal = new FB();
  readonly matte = new FB();
  readonly glow = new FB();
  readonly steam = new FB();
  /** Sign quads per atlas page (lit signs and ground decals get their own buffers). */
  readonly signs: SignBuf[] = [];
  readonly signsLit: SignBuf[] = [];
  readonly decals: SignBuf[] = [];
  private px = 0; private py = 0; private pz = 0; private pyaw = 0; private pc = 1; private ps = 0;

  constructor(atlas: Atlas) { this.atlas = atlas; }

  private buf(kind: SignKind, page: number): SignBuf {
    const arr = kind === 'lit' ? this.signsLit : kind === 'decal' ? this.decals : this.signs;
    let b = arr[page];
    if (!b) { b = { pos: [], nrm: [], uv: [] }; arr[page] = b; }
    return b;
  }

  /** Set the local frame used by both primitive buckets and sign quads. */
  setPose(x: number, y: number, z: number, yaw: number): void {
    this.px = x; this.py = y; this.pz = z; this.pyaw = yaw; this.pc = Math.cos(yaw); this.ps = Math.sin(yaw);
    this.metal.frame(x, y, z, yaw); this.matte.frame(x, y, z, yaw);
    this.glow.frame(x, y, z, yaw); this.steam.frame(x, y, z, yaw);
  }
  world(): void { this.setPose(0, 0, 0, 0); }
  /** Move the current frame to a child offset (local X/Z, local Y, extra yaw) of the current pose. */
  sub(lx: number, ly: number, lz: number, rot = 0): void {
    const wx = this.px + lx * this.pc + lz * this.ps, wy = this.py + ly, wz = this.pz - lx * this.ps + lz * this.pc;
    this.setPose(wx, wy, wz, this.pyaw + rot);
  }
  /** Current pose as world position + yaw. */
  pose(): { x: number; y: number; z: number; yaw: number } { return { x: this.px, y: this.py, z: this.pz, yaw: this.pyaw }; }

  /** Box-backed double-sided sign panel: quads sit just proud of both faces of a `thick` slab. */
  signPanel(cell: number, lit: boolean, lx: number, ly: number, lz: number, w: number, h: number, thick: number, lnx: number, lnz: number, vertical = false): void {
    if (cell < 0) return;
    const l = Math.hypot(lnx, lnz) || 1; const ux = lnx / l, uz = lnz / l;
    const d = thick * 0.5 + 0.006;
    this.sign(cell, lit, lx + ux * d, ly, lz + uz * d, w, h, ux, uz, vertical);
    this.sign(cell, lit, lx - ux * d, ly, lz - uz * d, w, h, -ux, -uz, vertical);
  }

  /** World-space atlas quad facing horizontal normal (nx, nz). */
  signWorld(cell: number, lit: boolean, cx: number, cy: number, cz: number, w: number, h: number, nx: number, nz: number, vertical = false): void {
    if (cell < 0) return;
    const r = this.atlas.rect(cell);
    const sb = this.buf(lit ? 'lit' : 'sign', r.page);
    const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    const rx = nz, rz = -nx, hw = w / 2, hh = h / 2;
    const A: V3 = [cx - rx * hw, cy - hh, cz - rz * hw];
    const B: V3 = [cx + rx * hw, cy - hh, cz + rz * hw];
    const Cc: V3 = [cx + rx * hw, cy + hh, cz + rz * hw];
    const D: V3 = [cx - rx * hw, cy + hh, cz - rz * hw];
    const push = (p: V3, u: number, v: number) => {
      sb.pos.push(p[0], p[1], p[2]); sb.nrm.push(nx, 0, nz); sb.uv.push(u, v);
    };
    if (!vertical) {
      push(A, r.u0, r.vBot); push(B, r.u1, r.vBot); push(Cc, r.u1, r.vTop);
      push(A, r.u0, r.vBot); push(Cc, r.u1, r.vTop); push(D, r.u0, r.vTop);
    } else {
      push(A, r.u0, r.vTop); push(B, r.u0, r.vBot); push(Cc, r.u1, r.vBot);
      push(A, r.u0, r.vTop); push(Cc, r.u1, r.vBot); push(D, r.u1, r.vTop);
    }
  }

  /** Sign quad in the current pose frame: (lx, ly, lz) is the centre, (lnx, lnz) the local facing normal. */
  sign(cell: number, lit: boolean, lx: number, ly: number, lz: number, w: number, h: number, lnx: number, lnz: number, vertical = false): void {
    if (cell < 0) return;
    const cx = this.px + lx * this.pc + lz * this.ps, cy = this.py + ly, cz = this.pz - lx * this.ps + lz * this.pc;
    const nx = lnx * this.pc + lnz * this.ps, nz = -lnx * this.ps + lnz * this.pc;
    this.signWorld(cell, lit, cx, cy, cz, w, h, nx, nz, vertical);
  }

  /** Double-sided sign quad (readable from both sides). */
  sign2(cell: number, lit: boolean, lx: number, ly: number, lz: number, w: number, h: number, lnx: number, lnz: number, vertical = false): void {
    if (cell < 0) return;
    this.sign(cell, lit, lx, ly, lz, w, h, lnx, lnz, vertical);
    this.sign(cell, lit, lx, ly, lz, w, h, -lnx, -lnz, vertical);
  }

  /** Flat atlas decal lying on the ground: w along local X, d along local Z, texture top toward local +Z. */
  decal(cell: number, cx: number, cz: number, w: number, d: number, yaw: number, y: number): void {
    if (cell < 0) return;
    const r = this.atlas.rect(cell);
    const sb = this.buf('decal', r.page);
    const c = Math.cos(yaw), s = Math.sin(yaw), hw = w / 2, hd = d / 2;
    const P = (lx: number, lz: number): V3 => [cx + lx * c + lz * s, y, cz - lx * s + lz * c];
    const A = P(-hw, -hd), B = P(hw, -hd), Cc = P(hw, hd), D = P(-hw, hd);
    const push = (p: V3, u: number, v: number) => {
      sb.pos.push(p[0], p[1], p[2]); sb.nrm.push(0, 1, 0); sb.uv.push(u, v);
    };
    // Looking along +Z from above, local +X is on the left, so u runs backwards to keep lettering readable.
    push(A, r.u1, r.vBot); push(D, r.u1, r.vTop); push(Cc, r.u0, r.vTop);
    push(A, r.u1, r.vBot); push(Cc, r.u0, r.vTop); push(B, r.u0, r.vBot);
  }

  get tris(): number {
    let n = this.metal.tris + this.matte.tris + this.glow.tris + this.steam.tris;
    for (const arr of [this.signs, this.signsLit, this.decals]) for (const b of arr) if (b) n += b.pos.length / 9;
    return n;
  }
}

/* ================================================================ City style tables ================================================================ */

interface BladeStyle { bg: string; fg: string; border?: string; accent?: string; }

/** Enamel street-name blade conventions per city. */
const BLADE_STYLES: Record<string, BladeStyle> = {
  'new-york': { bg: '#0d6a3e', fg: '#f5f3e9', border: '#f5f3e9' },
  florida: { bg: '#0b6b3f', fg: '#ffffff', border: '#ffffff' },
  paris: { bg: '#193d60', fg: '#f3f0e6', border: '#2e6b50' },
  london: { bg: '#eeeae0', fg: '#16181b', border: '#1b1d20' },
  tokyo: { bg: '#1a4c8c', fg: '#ffffff', border: '#ffffff' },
  sydney: { bg: '#f0eee7', fg: '#13253b', border: '#1b4e8f' },
  rio: { bg: '#1d5da3', fg: '#ffffff', border: '#ffffff' },
  reykjavik: { bg: '#f0f0ec', fg: '#16314e', border: '#16314e' },
  'cape-town': { bg: '#1e4b77', fg: '#ffffff', border: '#ffffff' },
  rome: { bg: '#efeade', fg: '#23252d', border: '#6f2c26' },
  singapore: { bg: '#16674a', fg: '#ffffff', border: '#ffffff' },
  generic: { bg: '#143a52', fg: '#ffffff', border: '#ffffff' },
};

const POLE_COLORS: Record<string, string> = {
  'new-york': '#242a26', florida: '#8d9291', paris: '#272b2e', london: '#2a2d30', tokyo: '#34383b', sydney: '#2f3336',
  rio: '#343a3f', reykjavik: '#363d41', 'cape-town': '#2e3336', rome: '#2b2f32', singapore: '#2f3538',
  generic: '#2c3033',
};

/** Cities that drive on the left (mirrors CityWorld.buildParkedCars). */
export const LEFT_HAND_CITIES = new Set(['london', 'tokyo', 'sydney', 'singapore', 'cape-town']);

const BLADE_ASPECT = 1.7 / 0.34;

export function bladeCell(atlas: Atlas, cityId: string, name: string): number {
  const clean = name.replace(/\s+/g, ' ').trim();
  if (!clean) return -1;
  const st = BLADE_STYLES[cityId] || BLADE_STYLES.generic;
  const isJP = /[\u3000-\u9fff\uff00-\uffef]/.test(clean);
  return atlas.add(`blade|${cityId}|${clean}`, {
    text: clean, bg: st.bg, fg: st.fg, border: st.border, accent: st.accent,
    aspect: BLADE_ASPECT, jp: isJP, weight: 800, cw: 192, ch: 64,
  });
}

/* ================================================================ Traffic signals ================================================================ */

/** Road names that are almost certainly grade-separated (tunnels, expressways, ramps) and never get a surface signal. */
const SKIP_ROAD_RE = /tunnel|túnel|tunel|expressway|freeway|motorway|flyover|overpass|underpass|on[\s-]?ramp|off[\s-]?ramp|\bramp\b|高速|高架|首都高/i;

interface Seg {
  road: Road; ri: number; x1: number; z1: number; x2: number; z2: number;
  ux: number; uz: number; len: number;
}

export interface CrossCand {
  x: number; z: number;
  ax: number; az: number; nx: number; nz: number;
  sinT: number; cosT: number;
  wA: number; wB: number; clsA: number; clsB: number;
  nameA: string; nameB: string; roadA: number; roadB: number;
  score: number; tier: number;
}

interface CornerPlan {
  x: number; z: number;
  armDx: number; armDz: number; armLen: number;
  headNx: number; headNz: number; headX: number; headZ: number;
  axis: 'A' | 'B';
  centerDx: number; centerDz: number;
}

export interface PlannedPole extends CornerPlan {
  /** 1 = alternate housing colour (e.g. NYC yellow heads), 0 = standard. */
  headVariant: number;
  /** Extra repeater head mounted on the pole itself. */
  poleHead: boolean;
  bladeA: number; bladeB: number;
  ax: number; az: number; bx: number; bz: number;
}

export interface PlannedInter {
  cand: CrossCand;
  poles: PlannedPole[];
  cycle: number; offset: number;
  gA: number; gB: number; amber: number; allRed: number;
  /** Crossings of one junction (a divided road makes two or four) share a number and a cycle. */
  group: number;
}

/* ------------------------------ Signal hardware per city ------------------------------ */

export interface SignalStyle {
  housing: string; housingAlt: string; altChance: number;
  /** '' = no backplate. */
  backplate: string; backplateBorder: string;
  lensR: number; headW: number; headH: number; headD: number;
  /** Vertical spacing between lens centres (horizontal heads: lateral spacing). */
  section: number;
  horizontal: boolean;
  /** Arms span the whole approach with a head over every lane and the cross street's name beside the pole. */
  perLane: boolean;
  armY: number; armMin: number; armMax: number;
  /** Chance of an extra repeater head on the pole. */
  poleHead: number;
  pedWalk: string; pedStop: string;
  pedW: number; pedH: number; pedY: number; pedLensR: number;
  amber: number; allRed: number;
}

const SIGNAL_STYLES: Record<string, Partial<SignalStyle>> = {
  // US: 300 mm lenses, 3-section heads with black backplates; yellow housings on a good share of approaches.
  'new-york': { housing: '#1b1f21', housingAlt: '#d3a01f', altChance: 0.42, backplate: '#0c0e0f', lensR: 0.15, headW: 0.38, headH: 1.12, headD: 0.26, section: 0.36, armY: 5.0, armMax: 7.2, poleHead: 0.4, pedWalk: '#f2f6ff', pedStop: '#ff5a1e', pedW: 0.38, pedH: 0.42, pedY: 2.4, pedLensR: 0.115, amber: 3.6 },
  // Florida DOT: long galvanised mast arms, black heads, backplates with a yellow reflective border.
  florida: { housing: '#17191a', backplate: '#0c0e0f', backplateBorder: '#d8b521', lensR: 0.15, headW: 0.38, headH: 1.12, headD: 0.26, section: 0.36, armY: 6.1, armMax: 17, armMin: 4, perLane: true, poleHead: 0, pedWalk: '#f2f6ff', pedStop: '#ff5a1e', pedW: 0.42, pedH: 0.46, pedY: 2.5, pedLensR: 0.12, amber: 4 },
  paris: { housing: '#23282b', housingAlt: '#2c3a33', altChance: 0.3, backplate: '', lensR: 0.1, headW: 0.28, headH: 0.9, headD: 0.22, section: 0.29, armY: 4.6, armMax: 5.4, armMin: 2.6, poleHead: 0.8, pedWalk: '#22e86b', pedStop: '#ff2b1c', pedW: 0.3, pedH: 0.56, pedY: 2.2, pedLensR: 0.1, amber: 3.0 },
  london: { housing: '#141618', backplate: '#0f1113', backplateBorder: '#e8e8e2', lensR: 0.1, headW: 0.3, headH: 0.92, headD: 0.22, section: 0.3, armY: 4.7, armMax: 5.8, armMin: 2.8, poleHead: 0.7, pedWalk: '#22e86b', pedStop: '#ff2b1c', pedW: 0.3, pedH: 0.56, pedY: 2.2, pedLensR: 0.1, amber: 3.0 },
  // Japan: horizontal 3-lamp heads on long arms; "green" is a blue-green.
  tokyo: { housing: '#6f7376', housingAlt: '#d7d2c4', altChance: 0.3, backplate: '', lensR: 0.125, headW: 0.34, headH: 0.34, headD: 0.22, section: 0.32, horizontal: true, armY: 5.3, armMax: 7.2, armMin: 3.2, poleHead: 0.35, pedWalk: '#19e6b4', pedStop: '#ff2b1c', pedW: 0.3, pedH: 0.56, pedY: 2.25, pedLensR: 0.1, amber: 3.0 },
  sydney: { housing: '#17191b', backplate: '', lensR: 0.1, headW: 0.3, headH: 0.92, headD: 0.22, section: 0.3, armY: 4.8, armMax: 6.2, armMin: 2.8, poleHead: 0.5, pedWalk: '#22e86b', pedStop: '#ff2b1c', pedW: 0.3, pedH: 0.56, pedY: 2.2, pedLensR: 0.1, amber: 3.0 },
  rio: { housing: '#1a1d1f', housingAlt: '#d3a01f', altChance: 0.2, backplate: '#0f1113', lensR: 0.1, headW: 0.3, headH: 0.92, headD: 0.22, section: 0.3, armY: 4.8, armMax: 6.2, armMin: 2.8, poleHead: 0.4, pedWalk: '#22e86b', pedStop: '#ff2b1c', pedW: 0.3, pedH: 0.56, pedY: 2.2, pedLensR: 0.1, amber: 3.0 },
  reykjavik: { housing: '#d3a01f', housingAlt: '#1b1f21', altChance: 0.5, backplate: '#0f1113', lensR: 0.1, headW: 0.3, headH: 0.92, headD: 0.22, section: 0.3, armY: 4.7, armMax: 6.0, armMin: 2.8, poleHead: 0.6, pedWalk: '#22e86b', pedStop: '#ff2b1c', pedW: 0.3, pedH: 0.56, pedY: 2.2, pedLensR: 0.1, amber: 3.0 },
  'cape-town': { housing: '#17191b', backplate: '#0f1113', lensR: 0.1, headW: 0.3, headH: 0.92, headD: 0.22, section: 0.3, armY: 4.7, armMax: 6.0, armMin: 2.8, poleHead: 0.5, pedWalk: '#22e86b', pedStop: '#ff2b1c', pedW: 0.3, pedH: 0.56, pedY: 2.2, pedLensR: 0.1, amber: 3.0 },
  rome: { housing: '#22262a', housingAlt: '#37473c', altChance: 0.25, backplate: '', lensR: 0.1, headW: 0.28, headH: 0.9, headD: 0.22, section: 0.29, armY: 4.6, armMax: 5.4, armMin: 2.6, poleHead: 0.8, pedWalk: '#22e86b', pedStop: '#ff2b1c', pedW: 0.3, pedH: 0.56, pedY: 2.2, pedLensR: 0.1, amber: 3.0 },
  singapore: { housing: '#17191b', backplate: '#0f1113', lensR: 0.1, headW: 0.3, headH: 0.92, headD: 0.22, section: 0.3, armY: 4.8, armMax: 6.2, armMin: 2.8, poleHead: 0.5, pedWalk: '#22e86b', pedStop: '#ff2b1c', pedW: 0.3, pedH: 0.56, pedY: 2.2, pedLensR: 0.1, amber: 3.0 },
};

const SIGNAL_STYLE_DEFAULT: SignalStyle = {
  housing: '#1b1f21', housingAlt: '#d3a01f', altChance: 0, backplate: '#0c0e0f', backplateBorder: '',
  lensR: 0.12, headW: 0.33, headH: 1.0, headD: 0.24, section: 0.33, horizontal: false, perLane: false,
  armY: 4.8, armMin: 3.0, armMax: 6.6, poleHead: 0.5,
  pedWalk: '#22e86b', pedStop: '#ff2b1c', pedW: 0.32, pedH: 0.5, pedY: 2.25, pedLensR: 0.1,
  amber: 3.2, allRed: 1.6,
};

function signalStyleFor(cityId: string): SignalStyle {
  return { ...SIGNAL_STYLE_DEFAULT, ...(SIGNAL_STYLES[cityId] || {}) };
}

export function normName(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, ' ').trim();
}

/** Arm length so the hanging head ends up over the carriageway of the road it spans. */
function armLenFor(roadW: number, sb: number, st: SignalStyle, oneway: boolean): number {
  // The tip hangs over the middle of the farthest lane that is being signalled.
  if (st.perLane) return clamp((oneway ? roadW : roadW * 0.5) + sb - 1.7, st.armMin, st.armMax);
  const r = clamp(roadW * 0.28, 1.0, 4.6);
  return clamp(roadW * 0.5 + sb - r, st.armMin, st.armMax);
}

/** Find real geometric road crossings (roads rarely share graph nodes in the clipped OSM data). */
export function findCrossCandidates(world: CityWorld): CrossCand[] {
  const segs: Seg[] = [];
  for (let ri = 0; ri < world.roads.length; ri++) {
    const r = world.roads[ri];
    if (r.cls === 0 || r.cls === 7 || r.cls === 9 || r.width < 4.2) continue;
    if (SKIP_ROAD_RE.test(r.name)) continue;
    if (r.length < 6) continue;
    const pts = r.pts;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const x1 = pts[i], z1 = pts[i + 1], x2 = pts[i + 2], z2 = pts[i + 3];
      const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
      if (len < 2.5) continue;
      segs.push({ road: r, ri, x1, z1, x2, z2, ux: dx / len, uz: dz / len, len });
    }
  }
  if (!segs.length) return [];

  const CELL = 72;
  const grid = new Map<number, number[]>();
  const keyOf = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096);
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const c0 = Math.floor(Math.min(s.x1, s.x2) / CELL), c1 = Math.floor(Math.max(s.x1, s.x2) / CELL);
    const r0 = Math.floor(Math.min(s.z1, s.z2) / CELL), r1 = Math.floor(Math.max(s.z1, s.z2) / CELL);
    for (let cx = c0; cx <= c1; cx++) for (let cz = r0; cz <= r1; cz++) {
      const k = keyOf(cx, cz);
      let arr = grid.get(k);
      if (!arr) { arr = []; grid.set(k, arr); }
      arr.push(i);
    }
  }

  const maxR = world.contentRadius - 8;
  const cands: CrossCand[] = [];
  const seen = new Set<number>();
  const impCls = (c: number) => (c <= 2 ? 16 : c <= 3 ? 12 : c <= 4 ? 8 : c <= 5 ? 4 : 1);

  for (const arr of grid.values()) {
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const ia = arr[i], ib = arr[j];
        const pk = ia < ib ? ia * 65536 + ib : ib * 65536 + ia;
        if (seen.has(pk)) continue;
        seen.add(pk);
        const sa = segs[ia], sb = segs[ib];
        if (sa.ri === sb.ri) continue;
        const dax = sa.x2 - sa.x1, daz = sa.z2 - sa.z1, dbx = sb.x2 - sb.x1, dbz = sb.z2 - sb.z1;
        const den = dax * dbz - daz * dbx;
        const sinRaw = Math.abs(den) / (sa.len * sb.len);
        if (sinRaw < 0.5) continue; // ignore near-parallel overlaps / dual carriageways
        const t = ((sb.x1 - sa.x1) * dbz - (sb.z1 - sa.z1) * dbx) / den;
        const u = ((sb.x1 - sa.x1) * daz - (sb.z1 - sa.z1) * dax) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const px = sa.x1 + dax * t, pz = sa.z1 + daz * t;
        if (Math.hypot(px, pz) > maxR) continue;

        // Primary road = better class, then wider, then the longer segment at the crossing.
        let A = sa, B = sb;
        const better = (p: Seg, q: Seg) => p.road.cls !== q.road.cls ? p.road.cls < q.road.cls : p.road.width !== q.road.width ? p.road.width > q.road.width : p.len >= q.len;
        if (!better(A, B)) { const tmp = A; A = B; B = tmp; }
        const ra = A.road, rb = B.road;
        const nA = ra.name.trim(), nB = rb.name.trim();
        if (!nA && !nB) continue;
        if (nA && nB && normName(nA) === normName(nB)) continue;
        const wA = ra.width, wB = rb.width, cA = ra.cls, cB = rb.cls;
        const maxW = Math.max(wA, wB), minW = Math.min(wA, wB), minC = Math.min(cA, cB), maxC = Math.max(cA, cB);

        let tier: number;
        if ((minC <= 2 && maxW >= 11) || (maxW >= 13 && minC <= 4) || (minC <= 4 && minW >= 8.5)) tier = 0;
        else if (minC <= 4 && maxW >= 8.5) tier = 1;
        else {
          // Minor crossing: both roads should be at least proper two-way-sized streets; unnamed alleys are skipped.
          if (maxW < 6.2 || (minW < 4.6)) continue;
          if (!nA || !nB) { if (maxW < 8) continue; }
          tier = 2;
        }

        const ax = A.ux, az = A.uz;
        const bx = B.ux, bz = B.uz;
        // n = perpendicular to A, oriented so dot(b, n) > 0.
        let nx = -az, nz = ax;
        if (bx * nx + bz * nz < 0) { nx = -nx; nz = -nz; }
        const sinT = bx * nx + bz * nz;
        const cosT = clamp(ax * bx + az * bz, -1, 1);
        if (sinT < 0.5) continue;

        const jitter = (Math.sin(px * 12.9898 + pz * 78.233) * 43758.5453) % 1;
        const score = impCls(cA) + impCls(cB) + 0.55 * (Math.min(wA, 20) + Math.min(wB, 20))
          + (cA <= 4 && cB <= 4 ? 6 : 0) + (cA <= 2 && wA >= 10 ? 4 : 0) + Math.abs(jitter) * 3 - tier * 2;
        cands.push({
          x: px, z: pz, ax, az, nx, nz, sinT, cosT, wA, wB, clsA: cA, clsB: cB, nameA: nA, nameB: nB,
          roadA: ra.idx, roadB: rb.idx, score, tier,
        });
      }
    }
  }
  cands.sort((p, q) => q.score - p.score || p.x - q.x || p.z - q.z);
  return cands;
}

function tryCorner(world: CityWorld, cand: CrossCand, sideA: 1 | -1, sideB: 1 | -1, sb: number, occ: Occupancy, st: SignalStyle, spans?: 'A' | 'B'): CornerPlan | null {
  const { x: ox, z: oz, ax, az, nx, nz, sinT, cosT, wA, wB } = cand;
  const yOff = sideA * (wA * 0.5 + sb);
  const xOff = (yOff * cosT - sideB * (wB * 0.5 + sb)) / sinT;
  const px = ox + ax * xOff + nx * yOff;
  const pz = oz + az * xOff + nz * yOff;
  if (Math.hypot(px, pz) > world.contentRadius - 6) return null;
  if (occ && !occ.free(px, pz, 0.3, 0.3)) return null;
  if (world.isPointBlocked(px, pz, 0.42)) return null;
  if (world.isInsideAnyRoad(px, pz, 0.2)) return null;
  if (world.isWaterAt(px, pz)) return null;

  const sideU = xOff >= 0 ? 1 : -1;
  const axis: 'A' | 'B' = spans ?? (sideA === sideB ? 'A' : 'B');
  let armDx: number, armDz: number, armLen: number, headNx: number, headNz: number;
  if (axis === 'A') {
    armDx = -sideA * nx; armDz = -sideA * nz;
    armLen = armLenFor(wA, sb, st, world.roads[cand.roadA].oneway);
    headNx = -sideU * ax; headNz = -sideU * az;
  } else {
    const mx = -sinT * ax + cosT * nx, mz = -sinT * az + cosT * nz; // normal to road B pointing to +sideB
    armDx = -sideB * mx; armDz = -sideB * mz;
    armLen = armLenFor(wB, sb, st, world.roads[cand.roadB].oneway);
    const bx = cosT * ax + sinT * nx, bz = cosT * az + sinT * nz;
    headNx = -sideB * bx; headNz = -sideB * bz;
  }
  const headX = px + armDx * armLen, headZ = pz + armDz * armLen;
  // The hanging head must actually sit over some carriageway (sanity check against odd geometry).
  if (!world.isInsideAnyRoad(headX, headZ, -0.25)) return null;
  const cdx = ox - px, cdz = oz - pz;
  const cl = Math.hypot(cdx, cdz) || 1;
  return { x: px, z: pz, armDx, armDz, armLen, headNx, headNz, headX, headZ, axis, centerDx: cdx / cl, centerDz: cdz / cl };
}

/**
 * Pick signalised intersections (greedy by importance, spaced out) and plan 2-4 corner pole
 * assemblies on each. Street-name cells are reserved in the atlas in the same priority order.
 */
function planSignals(world: CityWorld, atlas: Atlas, cityId: string, maxPoles: number, rnd: () => number, occ: Occupancy, st: SignalStyle, cands: CrossCand[]): PlannedInter[] {
  const selected: PlannedInter[] = [];
  let polesUsed = 0, fourUsed = 0;
  const fourCap = Math.floor(maxPoles * 0.5);
  // Where the map records traffic signals, only signalise the junctions that really have them.
  const real = world.raw.props?.signals ?? [];
  const isSignalised = (x: number, z: number): boolean => {
    if (real.length < 40 && !st.perLane) return true;
    for (let i = 0; i + 1 < real.length; i += 2) if (Math.hypot(real[i] - x, real[i + 1] - z) < 24) return true;
    return false;
  };

  for (const cand of cands) {
    if (polesUsed >= maxPoles) break;
    // Spacing keeps dense grids from turning into a forest of poles and dedupes multi-road junctions.
    let tooClose = false;
    let main: PlannedInter | null = null;
    const minSep = cand.tier === 0 ? 46 : 36;
    for (const s of selected) {
      const d = Math.hypot(s.cand.x - cand.x, s.cand.z - cand.z);
      if (d < (s.cand.tier === 0 ? Math.max(minSep, 46) : minSep)) {
        // The other carriageway of a divided road belongs to the same junction, with arms of its own.
        if (st.perLane && d > 7 && sameJunction(s.cand, cand)) { main ??= s; continue; }
        tooClose = true; break;
      }
    }
    if (tooClose || !isSignalised(cand.x, cand.z)) continue;

    // Corner order alternates parity (A, B, A, B) so a 2-pole set covers one approach on each road.
    const plans: CornerPlan[] = [];
    const order: [1 | -1, 1 | -1][] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
    if (st.perLane) plans.push(...farSideArms(world, cand, order, occ, st, cands.filter((o) => o !== cand && Math.hypot(o.x - cand.x, o.z - cand.z) < 46 && sameJunction(o, cand))));
    else for (const [sa, sb] of order) {
      let plan: CornerPlan | null = null;
      for (const off of [1.75, 2.2, 1.4, 2.65]) { plan = tryCorner(world, cand, sa, sb, off, occ, st); if (plan) break; }
      if (plan) plans.push(plan);
    }
    if (plans.length < (st.perLane ? 1 : 2)) continue;

    let take: CornerPlan[];
    if (st.perLane) take = plans;
    else if (cand.tier === 0 && plans.length >= 3 && fourUsed + plans.length <= fourCap) {
      take = plans;
      fourUsed += plans.length;
    } else {
      take = plans.slice(0, 2);
    }
    if (polesUsed + take.length > maxPoles) {
      if (polesUsed + 2 > maxPoles) continue;
      take = take.slice(0, 2);
      if (take.length < 2) continue;
    }

    // Reserve street-name cells now so important intersections always get their blades.
    const cellA = cand.nameA ? bladeCell(atlas, cityId, cand.nameA) : -1;
    const cellB = cand.nameB ? bladeCell(atlas, cityId, cand.nameB) : -1;

    // Deterministic phase plan: 30–60 s cycle, the wider road gets the longer green.
    const cycle = 30 + Math.floor(rnd() * 31);
    const amber = st.amber, allRed = st.allRed;
    const share = cand.wA >= cand.wB * 1.25 ? 0.58 : cand.wB >= cand.wA * 1.25 ? 0.42 : 0.5;
    const green = cycle - 2 * (amber + allRed);
    const gA = Math.max(6, green * share), gB = Math.max(6, green - gA);
    const total = gA + gB + 2 * (amber + allRed);

    // Road B direction (oriented so dot(b, n) > 0).
    const bx = cand.cosT * cand.ax + cand.sinT * cand.nx, bz = cand.cosT * cand.az + cand.sinT * cand.nz;

    const poles: PlannedPole[] = take.map((p) => ({
      ...p,
      headVariant: rnd() < st.altChance ? 1 : 0,
      poleHead: rnd() < st.poleHead,
      bladeA: cellA, bladeB: cellB,
      ax: cand.ax, az: cand.az, bx, bz,
    }));
    const plan: PlannedInter = { cand, poles, cycle: total, offset: rnd() * total, gA, gB, amber, allRed, group: selected.length };
    if (main) {
      // Same clock as the first crossing; when the roads swap roles, so do the greens.
      const swapped = Math.abs(cand.ax * main.cand.ax + cand.az * main.cand.az) < 0.7;
      plan.group = main.group; plan.cycle = main.cycle;
      plan.gA = swapped ? main.gB : main.gA; plan.gB = swapped ? main.gA : main.gB;
      plan.offset = swapped ? main.offset - (main.gA + main.amber + main.allRed) : main.offset;
    }
    selected.push(plan);
    polesUsed += poles.length;
    for (const p of poles) occ.add(p.x, p.z, 0.45);
  }
  if (!st.perLane) return selected;
  // Drivers look at the far side: where one approach meets two crossings in a row, only the last keeps its arm.
  for (const s of selected) {
    s.poles = s.poles.filter((p) => !selected.some((o) => {
      if (o === s || o.group !== s.group) return false;
      const dx = o.cand.x - s.cand.x, dz = o.cand.z - s.cand.z;
      const ahead = -(dx * p.headNx + dz * p.headNz), side = Math.abs(dx * p.headNz - dz * p.headNx);
      return ahead > 6 && side < 6 && o.poles.some((q) => q.headNx * p.headNx + q.headNz * p.headNz > 0.8);
    }));
  }
  return selected;
}

/** One arm per approach, on whichever far corner has room, the driver's right-hand side first. */
function farSideArms(world: CityWorld, cand: CrossCand, corners: [1 | -1, 1 | -1][], occ: Occupancy, st: SignalStyle, siblings: CrossCand[]): CornerPlan[] {
  const out: CornerPlan[] = [];
  // Where two divided roads meet, the space between their four crossings is open tarmac: no poles in there.
  const all = [cand, ...siblings], mx = all.reduce((n, o) => n + o.x, 0) / all.length, mz = all.reduce((n, o) => n + o.z, 0) / all.length;
  const inner = siblings.length > 2 ? Math.hypot(cand.x - mx, cand.z - mz) : 0;
  for (const spans of ['A', 'B'] as const) {
    const found: CornerPlan[] = [];
    for (const off of [1.75, 2.4, 3.4, 4.6, 6]) for (const [sa, sb] of corners) {
      const p = tryCorner(world, cand, sa, sb, off, occ, st, spans);
      if (p && Math.hypot(p.x - mx, p.z - mz) >= inner && hasApproach(world, cand, p)) found.push(p);
    }
    // Facing the driver, their right is the head's left.
    const right = (p: CornerPlan) => (p.x - cand.x) * p.headNz - (p.z - cand.z) * p.headNx;
    for (const dir of [1, -1]) {
      const same = found.filter((p) => (p.headNx * found[0].headNx + p.headNz * found[0].headNz) * dir > 0);
      const pick = same.find((p) => right(p) > 0 && !out.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 1.2))
        ?? same.find((p) => !out.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 1.2));
      if (pick) out.push(pick);
    }
  }
  return out;
}

/** Two crossings are one junction when they share a street name. */
function sameJunction(a: CrossCand, b: CrossCand): boolean {
  const names = [a.nameA, a.nameB].filter(Boolean).map(normName);
  return [b.nameA, b.nameB].some((n) => n !== '' && names.includes(normName(n)));
}

/** Whether anyone drives towards the face of this head: one-way roads are only seen from one end. */
function hasApproach(world: CityWorld, c: CrossCand, p: CornerPlan): boolean {
  if (!world.roads[p.axis === 'A' ? c.roadA : c.roadB].oneway) return true;
  const dx = p.axis === 'A' ? c.ax : c.cosT * c.ax + c.sinT * c.nx;
  const dz = p.axis === 'A' ? c.az : c.cosT * c.az + c.sinT * c.nz;
  return dx * p.headNx + dz * p.headNz < 0;
}

/* ------------------------------ Dynamic lenses ------------------------------ */

/** Per-instance data for the two instanced meshes that carry every live lamp (lens + soft additive halo). */
export class LensBuf {
  readonly pos: number[] = [];
  readonly yaw: number[] = [];
  readonly rad: number[] = [];
  readonly col: number[] = [];
  readonly glow: number[] = [];
  get count(): number { return this.pos.length / 3; }
  add(x: number, y: number, z: number, yaw: number, r: number, col: RGB, glow: RGB): number {
    const i = this.pos.length / 3;
    this.pos.push(x, y, z); this.yaw.push(yaw); this.rad.push(r);
    this.col.push(col[0], col[1], col[2]); this.glow.push(glow[0], glow[1], glow[2]);
    return i;
  }
}

interface HeadRef { r: number; a: number; g: number; axis: 0 | 1; }
interface PedRef { stop: number; walk: number; axis: 0 | 1; }

export interface SigInter {
  x: number; z: number;
  ax: number; az: number; bx: number; bz: number;
  hwA: number; hwB: number; group: number;
  cycle: number; offset: number;
  /** Phase boundaries: [0, gA, +amber, +allRed, +gB, +amber, +allRed] (last entry = cycle). */
  cum: number[];
  heads: HeadRef[]; peds: PedRef[];
  pedOn: [RGB, RGB]; pedOff: [RGB, RGB];
  phase: number; flash: boolean;
  stA: SignalState; stB: SignalState;
}

const LENS_ON: Record<'red' | 'amber' | 'green', RGB> = {
  red: C('#ff2416', 1.85), amber: C('#ffa614', 1.7), green: C('#12f070', 1.65),
};
const LENS_OFF: Record<'red' | 'amber' | 'green', RGB> = {
  red: C('#2b1210'), amber: C('#2c200f'), green: C('#0f2b1d'),
};
const LENS_GLOW: Record<'red' | 'amber' | 'green', RGB> = {
  red: C('#ff2416', 0.22), amber: C('#ffa614', 0.2), green: C('#12f070', 0.18),
};
const BLACK: RGB = [0, 0, 0];
/** Seconds before the end of a green phase during which the pedestrian "don't walk" lamp flashes. */
const PED_FLASH_T = 4;

export function localToWorld(px: number, pz: number, yaw: number, lx: number, lz: number): [number, number] {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [px + lx * c + lz * s, pz - lx * s + lz * c];
}

/** One signal head (housing + backplate + visors) with its three live lenses registered in the lens buffer. */
function emitSignalHead(g: Geo, L: LensBuf, si: SigInter, axis: 0 | 1, hx: number, hz: number, yaw: number, headY: number, st: SignalStyle, housing: string): void {
  const metal = g.metal;
  const visor = '#22272a';
  const hw = st.headW, hh = st.headH, hd = st.headD;
  const lensZ = hd / 2 + 0.008;
  g.setPose(hx, 0, hz, yaw);
  const idx: Record<'red' | 'amber' | 'green', number> = { red: 0, amber: 0, green: 0 };
  if (st.horizontal) {
    const W = st.section * 3 + 0.06;
    if (st.backplate) metal.box(st.backplate, 0, headY - hh / 2 - 0.09, -hd / 2 - 0.03, W + 0.18, hh + 0.18, 0.03);
    metal.box(housing, 0, headY - hh / 2, 0, W, hh, hd);
    const names: ('red' | 'amber' | 'green')[] = ['green', 'amber', 'red']; // left → right as the driver sees it
    for (let i = 0; i < 3; i++) {
      const lx = (i - 1) * st.section;
      const [wx, wz] = localToWorld(hx, hz, yaw, lx, lensZ);
      idx[names[i]] = L.add(wx, headY, wz, yaw, st.lensR, LENS_OFF[names[i]], BLACK);
      metal.box(visor, lx, headY + st.lensR + 0.012, hd / 2 + 0.075, st.lensR * 2.3, 0.026, 0.16);
    }
  } else {
    if (st.backplate) {
      metal.box(st.backplate, 0, headY - hh / 2 - 0.1, -hd / 2 - 0.03, hw + 0.26, hh + 0.2, 0.03);
      if (st.backplateBorder) {
        // Thin reflective border frame (London style): four slim boxes just proud of the backplate.
        const bw = hw + 0.26, bh = hh + 0.2, t = 0.035, y0 = headY - bh / 2, z = -hd / 2 - 0.012;
        metal.box(st.backplateBorder, 0, y0, z, bw, t, 0.012);
        metal.box(st.backplateBorder, 0, y0 + bh - t, z, bw, t, 0.012);
        metal.box(st.backplateBorder, -bw / 2 + t / 2, y0, z, t, bh, 0.012);
        metal.box(st.backplateBorder, bw / 2 - t / 2, y0, z, t, bh, 0.012);
      }
    }
    metal.box(housing, 0, headY - hh / 2, 0, hw, hh, hd);
    const names: ('red' | 'amber' | 'green')[] = ['red', 'amber', 'green']; // top → bottom
    for (let i = 0; i < 3; i++) {
      const ly = headY + (1 - i) * st.section;
      const [wx, wz] = localToWorld(hx, hz, yaw, 0, lensZ);
      idx[names[i]] = L.add(wx, ly, wz, yaw, st.lensR, LENS_OFF[names[i]], BLACK);
      metal.box(visor, 0, ly + st.lensR + 0.012, hd / 2 + 0.075, st.lensR * 2.3, 0.026, 0.16);
    }
  }
  si.heads.push({ r: idx.red, a: idx.amber, g: idx.green, axis });
}

/** Emit one planned intersection: poles, mast arms, signal heads + live lenses, ped boxes and street blades. */
function emitSignalIntersection(g: Geo, inter: PlannedInter, st: SignalStyle, poleCol: string, L: LensBuf, sigs: SigInter[]): void {
  const metal = g.metal;
  const armY = st.armY;
  const headY = armY - st.headH / 2 - 0.2;
  const c = inter.cand;
  const cum = [0, inter.gA, inter.gA + inter.amber, inter.gA + inter.amber + inter.allRed];
  cum.push(cum[3] + inter.gB, cum[4] + inter.amber, cum[5] + inter.allRed);
  const si: SigInter = {
    x: c.x, z: c.z, ax: c.ax, az: c.az, bx: c.cosT * c.ax + c.sinT * c.nx, bz: c.cosT * c.az + c.sinT * c.nz, group: inter.group,
    hwA: c.wA / 2, hwB: c.wB / 2, cycle: inter.cycle, offset: inter.offset, cum,
    heads: [], peds: [],
    pedOn: [C(st.pedStop, 1.9), C(st.pedWalk, 1.7)],
    pedOff: [C(st.pedStop, 0.085), C(st.pedWalk, 0.07)],
    phase: -1, flash: false, stA: 'red', stB: 'red',
  };

  for (const p of inter.poles) {
    const axis: 0 | 1 = p.axis === 'A' ? 0 : 1;
    const housing = p.headVariant ? st.housingAlt : st.housing;
    /* ---- pole ---- */
    g.world();
    metal.cyl(poleCol, p.x, p.z, 0.2, 0.16, SIDEWALK_Y, 0.26, 6);
    metal.cyl(poleCol, p.x, p.z, 0.135, 0.095, SIDEWALK_Y + 0.2, armY - SIDEWALK_Y - 0.1, 6, false);
    metal.cyl(poleCol, p.x, p.z, 0.115, 0.06, armY + 0.08, 0.09, 6);

    /* ---- mast arm toward the junction ---- */
    const armRot = Math.atan2(p.armDx, p.armDz);
    const acx = p.x + p.armDx * p.armLen * 0.5, acz = p.z + p.armDz * p.armLen * 0.5;
    g.world();
    const thick = st.perLane ? 0.17 : 0.09;
    metal.box(poleCol, acx, armY - thick / 2, acz, thick, thick, p.armLen, armRot);
    if (st.perLane) metal.cyl(poleCol, p.x, p.z, 0.2, 0.15, SIDEWALK_Y + 0.2, armY - SIDEWALK_Y + 0.1, 8);
    // small gusset where the arm meets the pole
    const gx = p.x + p.armDx * 0.32, gz = p.z + p.armDz * 0.32;
    metal.box(poleCol, gx, armY + 0.045, gz, 0.06, 0.06, 0.62, armRot);
    // hanger down to the head
    const hangerTop = armY - 0.045, hangerH = Math.max(0.05, hangerTop - (headY + st.headH / 2));
    metal.box(poleCol, p.headX, headY + st.headH / 2, p.headZ, 0.075, hangerH, 0.075, Math.atan2(p.headNx, p.headNz));

    /* ---- signal head hanging from the arm ---- */
    emitSignalHead(g, L, si, axis, p.headX, p.headZ, Math.atan2(p.headNx, p.headNz), headY, st, housing);

    if (st.perLane) {
      const face = Math.atan2(p.headNx, p.headNz);
      for (let back = 3.5; p.armLen - back > 2.6; back += 3.5) {
        const hx = p.headX - p.armDx * back, hz = p.headZ - p.armDz * back;
        g.world();
        metal.box(poleCol, hx, headY + st.headH / 2, hz, 0.075, hangerH, 0.075, face);
        emitSignalHead(g, L, si, axis, hx, hz, face, headY, st, housing);
      }
      // The name of the street being crossed hangs from the arm next to the pole.
      const cell = p.axis === 'A' ? p.bladeB : p.bladeA, sw = Math.min(2.5, p.armLen - 1.2);
      if (cell >= 0 && sw > 1.6) {
        const at = 0.45 + sw / 2, bx = p.x + p.armDx * at, bz = p.z + p.armDz * at, y = armY - 0.5;
        g.world();
        metal.box(poleCol, bx, y - 0.26, bz, sw + 0.06, 0.52, 0.05, Math.atan2(p.headNx, p.headNz));
        g.signWorld(cell, false, bx + p.headNx * 0.03, y, bz + p.headNz * 0.03, sw, 0.47, p.headNx, p.headNz, false);
      }
    }

    /* ---- optional repeater head on the pole itself ---- */
    if (p.poleHead) {
      const py = Math.min(3.15, headY - st.headH / 2 - 0.35);
      const ox = p.headNx * 0.26, oz = p.headNz * 0.26;
      g.world();
      metal.box(poleCol, p.x + ox * 0.5, py - 0.03, p.z + oz * 0.5, 0.06, 0.06, 0.3, Math.atan2(p.headNx, p.headNz));
      emitSignalHead(g, L, si, axis, p.x + ox, p.z + oz, Math.atan2(p.headNx, p.headNz), py, st, housing);
    }

    /* ---- pedestrian signal on the pole, facing the junction ---- */
    const pedYaw = Math.atan2(p.centerDx, p.centerDz);
    g.setPose(p.x, 0, p.z, pedYaw);
    const pw = st.pedW, ph = st.pedH;
    metal.box(st.housing, 0, st.pedY - ph / 2, 0.17, pw, ph, 0.15);
    metal.box('#22272a', 0, st.pedY + ph / 2, 0.24, pw + 0.05, 0.03, 0.2);
    const [sx, sz] = localToWorld(p.x, p.z, pedYaw, 0, 0.251);
    const stop = L.add(sx, st.pedY + ph * 0.24, sz, pedYaw, st.pedLensR, si.pedOff[0], BLACK);
    const walk = L.add(sx, st.pedY - ph * 0.24, sz, pedYaw, st.pedLensR, si.pedOff[1], BLACK);
    si.peds.push({ stop, walk, axis });

    /* ---- street-name blades on top of the pole ---- */
    g.world();
    const blades: { cell: number; dirX: number; dirZ: number; y: number }[] = [
      { cell: p.bladeA, dirX: p.ax, dirZ: p.az, y: 3.06 },
      { cell: p.bladeB, dirX: p.bx, dirZ: p.bz, y: 3.4 },
    ];
    for (const bl of blades) {
      if (bl.cell < 0) continue;
      // Thin metal backing whose long axis (+X of the rotated box) follows the named road.
      const boxRot = Math.atan2(-bl.dirZ, bl.dirX); // local +X → (cos rot, -sin rot) = (dirX, dirZ)
      metal.box(poleCol, p.x, bl.y - 0.175, p.z, 1.72, 0.35, 0.045, boxRot);
      // Front & back enamel faces, normals perpendicular to the road heading.
      const nx = -bl.dirZ, nz = bl.dirX;
      g.signWorld(bl.cell, false, p.x + nx * 0.025, bl.y, p.z + nz * 0.025, 1.68, 0.32, nx, nz, false);
      g.signWorld(bl.cell, false, p.x - nx * 0.025, bl.y, p.z - nz * 0.025, 1.68, 0.32, -nx, -nz, false);
    }
  }
  sigs.push(si);
}

/* ------------------------------ Signal controller ------------------------------ */

const SIG_GRID = 64;

class SignalControllerImpl implements SignalController {
  readonly count: number;
  private readonly inters: SigInter[];
  private readonly grid = new Map<number, number[]>();
  private readonly lens: THREE.InstancedMesh | null;
  private readonly halo: THREE.InstancedMesh | null;
  private readonly lensCol: Float32Array | null;
  private readonly haloCol: Float32Array | null;
  private lastTime = -1;

  constructor(inters: SigInter[], lens: THREE.InstancedMesh | null, halo: THREE.InstancedMesh | null) {
    this.inters = inters;
    this.count = inters.length;
    this.lens = lens; this.halo = halo;
    this.lensCol = lens ? (lens.instanceColor!.array as Float32Array) : null;
    this.haloCol = halo ? (halo.instanceColor!.array as Float32Array) : null;
    for (let i = 0; i < inters.length; i++) {
      const it = inters[i];
      const k = this.key(Math.floor(it.x / SIG_GRID), Math.floor(it.z / SIG_GRID));
      let arr = this.grid.get(k);
      if (!arr) { arr = []; this.grid.set(k, arr); }
      arr.push(i);
    }
  }

  private key(cx: number, cz: number): number { return (cx + 4096) * 8192 + (cz + 4096); }

  private phaseAt(it: SigInter, t: number): number {
    const c = it.cum;
    for (let p = 0; p < 5; p++) if (t < c[p + 1]) return p;
    return 5;
  }

  update(time: number): void {
    if (time === this.lastTime || !this.lensCol || !this.haloCol) return;
    this.lastTime = time;
    const lc = this.lensCol, hc = this.haloCol;
    let dirty = false;
    for (let i = 0; i < this.inters.length; i++) {
      const it = this.inters[i];
      const cyc = it.cycle;
      let t = (time + it.offset) % cyc;
      if (t < 0) t += cyc;
      const p = this.phaseAt(it, t);
      const c = it.cum;
      // Pedestrian flashing window: the last few seconds of the *other* axis's green.
      const flash = (p === 0 && t >= c[1] - PED_FLASH_T) || (p === 3 && t >= c[4] - PED_FLASH_T);
      if (p === it.phase && flash === it.flash) continue;
      it.phase = p; it.flash = flash;
      dirty = true;
      const stA: SignalState = p === 0 ? 'green' : p === 1 ? 'amber' : 'red';
      const stB: SignalState = p === 3 ? 'green' : p === 4 ? 'amber' : 'red';
      it.stA = stA; it.stB = stB;
      const on = (k: 'red' | 'amber' | 'green') => (k === 'red' ? stA === 'red' : k === 'amber' ? stA === 'amber' : stA === 'green');
      const onB = (k: 'red' | 'amber' | 'green') => (k === 'red' ? stB === 'red' : k === 'amber' ? stB === 'amber' : stB === 'green');
      for (const h of it.heads) {
        const f = h.axis === 0 ? on : onB;
        this.paint(lc, hc, h.r, f('red'), 'red');
        this.paint(lc, hc, h.a, f('amber'), 'amber');
        this.paint(lc, hc, h.g, f('green'), 'green');
      }
      // Pedestrian head on a pole whose arm spans road X shows WALK while X is red (i.e. the other road runs).
      const blink = flash && Math.floor((t - (p === 0 ? c[1] : c[4]) + PED_FLASH_T) * 2) % 2 === 0;
      for (const pd of it.peds) {
        const otherGreen = pd.axis === 0 ? p === 3 : p === 0;
        const walking = otherGreen && !flash;
        const stopped = !otherGreen || blink;
        this.paintPed(lc, hc, pd.stop, stopped, it.pedOn[0], it.pedOff[0]);
        this.paintPed(lc, hc, pd.walk, walking, it.pedOn[1], it.pedOff[1]);
      }
    }
    if (dirty) {
      this.lens!.instanceColor!.needsUpdate = true;
      this.halo!.instanceColor!.needsUpdate = true;
    }
  }

  private paint(lc: Float32Array, hc: Float32Array, i: number, lit: boolean, k: 'red' | 'amber' | 'green'): void {
    const c = lit ? LENS_ON[k] : LENS_OFF[k], g = lit ? LENS_GLOW[k] : BLACK;
    const o = i * 3;
    lc[o] = c[0]; lc[o + 1] = c[1]; lc[o + 2] = c[2];
    hc[o] = g[0]; hc[o + 1] = g[1]; hc[o + 2] = g[2];
  }

  private paintPed(lc: Float32Array, hc: Float32Array, i: number, lit: boolean, on: RGB, off: RGB): void {
    const c = lit ? on : off;
    const o = i * 3;
    lc[o] = c[0]; lc[o + 1] = c[1]; lc[o + 2] = c[2];
    const gl = lit ? 0.2 : 0;
    hc[o] = c[0] * gl; hc[o + 1] = c[1] * gl; hc[o + 2] = c[2] * gl;
  }

  stateFor(x: number, z: number, heading: number, range = 60): SignalState | null {
    if (!this.inters.length) return null;
    const hx = Math.cos(heading), hz = Math.sin(heading);
    let best: SigInter | null = null;
    let bestScore = Infinity;
    let bestAxis: 0 | 1 = 0;
    const consider = (it: SigInter) => {
      const dx = it.x - x, dz = it.z - z;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 0.5) return;
      // Must be heading toward the junction.
      if (dx * hx + dz * hz <= 0.15 * d) return;
      // Lateral distance from each road's centreline, normalised by its half width.
      const latA = Math.abs(dx * it.az - dz * it.ax), latB = Math.abs(dx * it.bz - dz * it.bx);
      const alA = Math.abs(hx * it.ax + hz * it.az), alB = Math.abs(hx * it.bx + hz * it.bz);
      const sA = alA > 0.6 ? latA / (it.hwA + 2.2) : Infinity;
      const sB = alB > 0.6 ? latB / (it.hwB + 2.2) : Infinity;
      const s = Math.min(sA, sB);
      if (s > 1) return;
      if (s < bestScore) { bestScore = s; best = it; bestAxis = sA <= sB ? 0 : 1; }
    };
    const cx = Math.floor(x / SIG_GRID), cz = Math.floor(z / SIG_GRID);
    const reach = Math.ceil(range / SIG_GRID);
    if (reach <= 2) {
      for (let ox = -reach; ox <= reach; ox++) for (let oz = -reach; oz <= reach; oz++) {
        const arr = this.grid.get(this.key(cx + ox, cz + oz));
        if (arr) for (const i of arr) consider(this.inters[i]);
      }
    } else {
      for (const it of this.inters) consider(it);
    }
    if (!best) return null;
    // Between two crossings of one junction: keep going and clear it.
    for (const it of this.inters) {
      if (it === best || it.group !== (best as SigInter).group) continue;
      const dx = it.x - x, dz = it.z - z;
      if (dx * hx + dz * hz < 0 && Math.hypot(dx, dz) < 46 && Math.abs(dx * hz - dz * hx) < Math.max(it.hwA, it.hwB) + 2.2) return null;
    }
    return bestAxis === 0 ? (best as SigInter).stA : (best as SigInter).stB;
  }
}

/** Controller returned when signals are disabled or unavailable. */
const NULL_SIGNALS: SignalController = { count: 0, update() { /* no-op */ }, stateFor() { return null; } };

/* ================================================================ Sidewalk placement helpers ================================================================ */

/** Spatial hash of occupied discs so props never overlap each other or signal poles. */
export class Occupancy {
  private readonly cell = 14;
  private readonly grid = new Map<number, { x: number; z: number; r: number }[]>();
  private key(cx: number, cz: number): number { return (cx + 4096) * 8192 + (cz + 4096); }
  free(x: number, z: number, r: number, gap = 0.45): boolean {
    const reach = r + gap + 3.5;
    const c0 = Math.floor((x - reach) / this.cell), c1 = Math.floor((x + reach) / this.cell);
    const r0 = Math.floor((z - reach) / this.cell), r1 = Math.floor((z + reach) / this.cell);
    for (let cx = c0; cx <= c1; cx++) for (let cz = r0; cz <= r1; cz++) {
      const arr = this.grid.get(this.key(cx, cz));
      if (!arr) continue;
      for (const o of arr) {
        if (Math.hypot(o.x - x, o.z - z) < o.r + r + gap) return false;
      }
    }
    return true;
  }
  add(x: number, z: number, r: number): void {
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    const k = this.key(cx, cz);
    let arr = this.grid.get(k);
    if (!arr) { arr = []; this.grid.set(k, arr); }
    arr.push({ x, z, r });
  }
}

export { sidewalkWidthFor };

/** Top of the raised pavement belonging to `road` (CityScene staggers it per road to avoid z-fighting). */
export function sidewalkYFor(r: Road): number {
  return 0.16 + (r.idx % 89) * 0.00032;
}
/** Carriageway surface height for a road class (mirrors CityScene.roadY). */
export function roadSurfaceY(cls: number): number {
  return 0.04 + (8 - clamp(cls, 0, 8)) * 0.0008;
}

/**
 * Reserve the street-lamp posts CityScene places along every road (same deterministic walk) so props never
 * end up standing inside a lamp column.
 */
function reserveLamps(world: CityWorld, occ: Occupancy): void {
  for (const p of world.lampSites()) occ.add(p.x, p.y, 0.34);
}

/** A point on the pavement at the kerb line; props pick their own depth behind it. */
export interface Station {
  kx: number; kz: number;         // kerb point (carriageway edge)
  tx: number; tz: number;         // road tangent
  nx: number; nz: number;         // facing normal, pointing toward the carriageway
  yaw: number;
  road: Road;
  sw: number;                     // pavement width of this road
  dist: number;                   // distance from the focus point
  side: 1 | -1;
  /** No other road corridor within ~3.5 m, so props here can skip the (expensive) road-overlap tests. */
  clear: boolean;
}

export interface StationOptions {
  r?: number;
  step?: number;
  /** Coarser step beyond `farAt` metres from the focus point (keeps the far city cheap). */
  stepFar?: number;
  farAt?: number;
  minWidth?: number;
  maxCls?: number;
  maxCount?: number;
  require?: (r: Road) => boolean;
  prefer?: (r: Road) => number;
}

/** Walk the pavements once and collect candidate stations (kerb points) — far cheaper than one pass per prop type. */
export function collectStations(world: CityWorld, rnd: () => number, o: StationOptions = {}): Station[] {
  const fx = world.spawnX, fz = world.spawnY;
  const maxR = Math.min(o.r ?? world.contentRadius - 20, world.contentRadius - 12);
  const stepNear = o.step ?? 7;
  const stepFar = o.stepFar ?? stepNear;
  const farAt = o.farAt ?? Infinity;
  const minW = o.minWidth ?? 6.5, maxCls = o.maxCls ?? 5;
  const maxCount = o.maxCount ?? 9000;

  interface RoadCand { r: Road; pri: number; }
  const roads: RoadCand[] = [];
  for (const r of world.roads) {
    if (r.cls > maxCls || r.cls === 0 || r.cls === 7 || r.cls === 9) continue;
    if (r.width < minW || r.length < 16) continue;
    if (o.require && !o.require(r)) continue;
    let best = Infinity;
    for (let i = 0; i + 1 < r.pts.length; i += 2) {
      const d = Math.hypot(r.pts[i] - fx, r.pts[i + 1] - fz);
      if (d < best) best = d;
    }
    if (best > maxR) continue;
    const pri = (o.prefer ? o.prefer(r) : 0) + (r.cls <= 2 ? 11 : r.cls <= 4 ? 7 : 3) + Math.min(r.width, 18) * 0.55 - best * 0.012;
    roads.push({ r, pri });
  }
  roads.sort((a, b) => b.pri - a.pri || a.r.idx - b.r.idx);

  const out: Station[] = [];
  for (const { r } of roads) {
    if (out.length >= maxCount) break;
    const sw = sidewalkWidthFor(r.cls);
    const pts = r.pts;
    let end = 0;
    for (let i = 0; i + 3 < pts.length && out.length < maxCount; i += 2) {
      const x1 = pts[i], z1 = pts[i + 1], x2 = pts[i + 2], z2 = pts[i + 3];
      const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz), from = end;
      end += len;
      if (len < 6) continue;
      const ux = dx / len, uz = dz / len;
      const lx = -uz, lz = ux; // left normal
      let along = Math.min(len * 0.5, 3 + rnd() * stepNear);
      let side: 1 | -1 = rnd() < 0.5 ? 1 : -1;
      let step = stepNear;
      for (; along < len - 2.5; along += step * (0.7 + rnd() * 0.6)) {
        const px = x1 + ux * along, pz = z1 + uz * along;
        // The kerb lies beyond any surveyed shoulder or turn lane.
        const half = r.width * 0.5 + world.paveWidth(r, from + along, side);
        const kx = px + lx * side * half, kz = pz + lz * side * half;
        // Reference point a little way into the pavement: must be pavement, not road or building.
        const rx = px + lx * side * (half + 0.55), rz = pz + lz * side * (half + 0.55);
        const dist = Math.hypot(rx - fx, rz - fz);
        step = dist < farAt ? stepNear : stepFar;
        if (dist > maxR) { side = side === 1 ? -1 : 1; continue; }
        // Surveyed streets only have furniture where they have a pavement.
        if (r.kerbs != null && !(r.kerbs & (side === 1 ? 2 : 1))) { side = side === 1 ? -1 : 1; continue; }
        if (!world.isPointBlocked(rx, rz, 0.2) && !world.isInsideAnyRoad(rx, rz, 0.1, r.idx)) {
          const nx = -lx * side, nz = -lz * side;
          out.push({ kx, kz, tx: ux, tz: uz, nx, nz, yaw: Math.atan2(nx, nz), road: r, sw, dist, side, clear: !world.isInsideAnyRoad(rx, rz, 3.6, r.idx) });
        }
        side = side === 1 ? -1 : 1;
      }
    }
  }
  return out;
}

/**
 * True when an oriented rectangle (half extents halfW along the local X / road tangent, halfD along the
 * local Z / facing normal) clears buildings, carriageways and water. Sample centre, corners and edge mids.
 */
export function canPlaceShape(world: CityWorld, x: number, z: number, nx: number, nz: number, halfW: number, halfD: number, clear = 0.14, skipRoad = false): boolean {
  const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
  // local +Z = (nx, nz), local +X = (nz, -nx)
  const tx = nz, tz = -nx;
  const maxR = world.contentRadius - 8;
  // Small props: the centre and four corners are enough (nine samples for anything with a real footprint).
  const small = Math.max(halfW, halfD) < 0.5;
  const pts: [number, number][] = small
    ? [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]
    : [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [a, b] of pts) {
    const px = x + tx * halfW * a + nx * halfD * b;
    const pz = z + tz * halfW * a + nz * halfD * b;
    if (px * px + pz * pz > maxR * maxR) return false;
    if (world.isPointBlocked(px, pz, clear)) return false;
    if (skipRoad) continue;
    if (world.isInsideAnyRoad(px, pz, 0.16)) return false;
    if (!small && world.isWaterAt(px, pz)) return false;
  }
  return true;
}

export interface SideSpot {
  x: number; z: number;
  tx: number; tz: number;       // road tangent
  nx: number; nz: number;       // facing normal, pointing toward the carriageway
  yaw: number;                  // atan2(nx, nz)
  road: Road;
  lateral: number;              // centre distance from carriageway edge
}

export interface SpotOptions {
  count: number;
  halfW: number; halfD: number;
  offMin: number; offMax?: number;
  clear?: number;
  minWidth?: number; maxCls?: number;
  minGap?: number;
  focus?: { x: number; z: number; r: number };
  prefer?: (r: Road) => number;
  require?: (r: Road) => boolean;
  step?: number;
  maxPerRoad?: number;
  /** Pavement width, where it is wider than the street class suggests. */
  walk?: number;
  /** Max instances of this prop type on roads sharing one name (spreads props across different streets). */
  maxPerName?: number;
}

/** Sample pavement spots along the main roads nearest the focus point (spawn), widest & most important first. */
export function placeSpots(world: CityWorld, occ: Occupancy, rnd: () => number, o: SpotOptions): SideSpot[] {
  const fx = o.focus?.x ?? world.spawnX, fz = o.focus?.z ?? world.spawnY;
  const fr = o.focus?.r ?? 760;
  const focus = { x: fx, z: fz, r: fr };
  const minW = o.minWidth ?? 7.0, maxCls = o.maxCls ?? 5;
  const clear = o.clear ?? 0.14;
  const minGap = o.minGap ?? 9;
  const step = o.step ?? 9;

  interface RoadCand { r: Road; pri: number; }
  const roads: RoadCand[] = [];
  for (const r of world.roads) {
    if (r.cls > maxCls || r.cls === 0 || r.cls === 7 || r.cls === 9) continue;
    if (r.width < minW || r.length < 18) continue;
    if (o.require && !o.require(r)) continue;
    // Nearest vertex of the road to the focus point.
    let best = Infinity;
    for (let i = 0; i + 1 < r.pts.length; i += 2) {
      const d = Math.hypot(r.pts[i] - focus.x, r.pts[i + 1] - focus.z);
      if (d < best) best = d;
    }
    if (best > focus.r) continue;
    const sw = o.walk ?? sidewalkWidthFor(r.cls);
    if (sw - 0.3 - o.halfD < o.offMin) continue;
    const pri = (o.prefer ? o.prefer(r) : 0) + (r.cls <= 2 ? 11 : r.cls <= 4 ? 7 : 3)
      + Math.min(r.width, 18) * 0.55 - best * 0.014 + rnd() * 4;
    roads.push({ r, pri });
  }
  roads.sort((a, b) => b.pri - a.pri);

  const placed: SideSpot[] = [];
  const rcap = Math.max(o.halfW, o.halfD);
  const perRoadCap = o.maxPerRoad ?? Math.max(2, Math.ceil(o.count * 0.45));
  const perNameCap = o.maxPerName ?? Math.max(1, Math.ceil(o.count * 0.34));
  const nameCount = new Map<string, number>();

  for (const { r } of roads) {
    if (placed.length >= o.count) break;
    const sw = o.walk ?? sidewalkWidthFor(r.cls);
    const maxOff = Math.min(o.offMax ?? 99, sw - 0.26 - o.halfD);
    if (maxOff < o.offMin) continue;
    const nameKey = normName(r.name) || `#${r.idx}`;
    if ((nameCount.get(nameKey) ?? 0) >= perNameCap) continue;
    let onThisRoad = 0;
    const pts = r.pts;
    let from = 0, before = 0;
    for (let i = 0; i + 3 < pts.length && placed.length < o.count && onThisRoad < perRoadCap; i += 2) {
      const x1 = pts[i], z1 = pts[i + 1], x2 = pts[i + 2], z2 = pts[i + 3];
      const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
      from = before; before += len;
      if (len < 6) continue;
      const ux = dx / len, uz = dz / len;
      const lx = -uz, lz = ux; // left normal
      // Start a little way into the segment so junction corners stay clear.
      let along = Math.min(len * 0.5, 4 + rnd() * step);
      const sides: (1 | -1)[] = rnd() < 0.5 ? [1, -1] : [-1, 1];
      for (; along < len - 3 && placed.length < o.count && onThisRoad < perRoadCap && (nameCount.get(nameKey) ?? 0) < perNameCap; along += step * (0.75 + rnd() * 0.5)) {
        for (const side of sides) {
          const off = o.offMin + rnd() * (maxOff - o.offMin);
          const lat = r.width * 0.5 + off + world.paveWidth(r, from + along, side);
          const px = x1 + ux * along + lx * side * lat;
          const pz = z1 + uz * along + lz * side * lat;
          const nx = -lx * side, nz = -lz * side; // facing the road
          if (px * px + pz * pz > (world.contentRadius - 10) ** 2) continue;
          if (!occ.free(px, pz, rcap, 0.55)) continue;
          // Keep same-type props apart along the street network.
          let bad = false;
          for (const q of placed) {
            if (Math.hypot(q.x - px, q.z - pz) < minGap) { bad = true; break; }
          }
          if (bad) continue;
          if (!canPlaceShape(world, px, pz, nx, nz, o.halfW, o.halfD, clear)) continue;
          const spot: SideSpot = { x: px, z: pz, tx: ux, tz: uz, nx, nz, yaw: Math.atan2(nx, nz), road: r, lateral: off };
          placed.push(spot);
          occ.add(px, pz, rcap);
          onThisRoad++;
          nameCount.set(nameKey, (nameCount.get(nameKey) ?? 0) + 1);
          break; // one prop per station; alternate sides on the next station
        }
        // Alternate which side is tried first.
        if (sides[0] === 1) { sides[0] = -1; sides[1] = 1; } else { sides[0] = 1; sides[1] = -1; }
      }
    }
  }
  return placed;
}

/* ================================================================ Shared prop builders ================================================================ */

export interface PropCtx {
  occ: Occupancy;
  rnd: () => number;
  focus: { x: number; z: number; r: number };
  counts: Record<string, number>;
  sites: Record<string, { x: number; z: number; yaw: number; road: string }[]>;
  /** placeSpots bound to this context, recording where (and how many) instances of each prop type landed. */
  place(label: string, o: SpotOptions): SideSpot[];
}

export function hCell(atlas: Atlas, cityId: string, key: string, text: string, bg: string, fg: string, aspect: number, extra: Partial<SignDesign> = {}): number {
  return atlas.add(`${cityId}|h|${key}`, { text, bg, fg, aspect, ...extra });
}
export function vCell(atlas: Atlas, cityId: string, key: string, text: string, bg: string, fg: string, extra: Partial<SignDesign> = {}): number {
  return atlas.add(`${cityId}|v|${key}`, { text, bg, fg, mode: 'v', jp: /[\u3000-\u9fff\uff00-\uffef]/.test(text), ...extra });
}

/** Cylindrical cast-iron / painted street bollard with base ring and domed cap. */
export function roundBollard(g: Geo, b: FB, col: Col, r: number, h: number, seg = 6, capCol?: Col): void {
  b.cyl(col, 0, 0, r * 1.28, r * 1.12, 0, h * 0.13, seg);
  b.cyl(col, 0, 0, r, r * 0.9, h * 0.13, h * 0.79, seg);
  b.dome(capCol ?? col, 0, 0, r * 0.92, h * 0.92, r * 0.85, seg, 2);
}

/** Open-topped cylindrical mesh litter bin. */
export function trashRound(g: Geo, col: Col, rimCol: Col): void {
  const m = g.metal;
  m.cyl(col, 0, 0, 0.22, 0.27, 0, 0.06, 8);
  m.cyl(col, 0, 0, 0.28, 0.3, 0.06, 0.76, 8, false);
  m.cyl(rimCol, 0, 0, 0.325, 0.325, 0.82, 0.07, 8, false);
  m.cyl('#0d0f11', 0, 0, 0.27, 0.27, 0.845, 0.03, 8);
}

/** Square street litter bin with lid and optional recycling colour band. */
export function trashBox(g: Geo, col: Col, lidCol: Col, bandCol?: Col): void {
  const m = g.metal;
  m.box(col, 0, 0.06, 0, 0.56, 0.86, 0.56);
  m.box(lidCol, 0, 0.92, 0, 0.62, 0.08, 0.62);
  m.box(lidCol, 0, 0, 0, 0.6, 0.07, 0.6);
  if (bandCol) g.matte.vquad(bandCol, 0, 0.44, 0.283, 0.42, 0.2, 0, 1);
}

/** Slatted wooden park bench; faces local +Z. */
export function benchWood(g: Geo, woodCol: Col, legCol: Col, w = 1.7): void {
  const m = g.metal, t = g.matte;
  for (const sx of [-1, 1]) {
    m.box(legCol, sx * (w / 2 - 0.2), 0, 0, 0.08, 0.43, 0.5);
    m.box(legCol, sx * (w / 2 - 0.2), 0.43, -0.26, 0.06, 0.5, 0.06);
  }
  t.box(woodCol, 0, 0.43, 0.17, w, 0.045, 0.14);
  t.box(woodCol, 0, 0.43, 0, w, 0.045, 0.14);
  t.box(woodCol, 0, 0.43, -0.17, w, 0.045, 0.14);
  t.box(woodCol, 0, 0.62, -0.25, w, 0.11, 0.04);
  t.box(woodCol, 0, 0.77, -0.28, w, 0.11, 0.04);
}

/** Striped parasol: centre pole at (lx, lz) and a faceted canopy. */
export function umbrella(g: Geo, lx: number, lz: number, r: number, poleH: number, canopyH: number, cols: Col[], segs = 8, poleCol = '#34383c'): void {
  g.metal.cyl(poleCol, lx, lz, 0.032, 0.026, 0, poleH, 6);
  g.metal.cyl(poleCol, lx, lz, 0.055, 0.02, poleH, 0.13, 6);
  const rimY = poleH - canopyH;
  const apex: V3 = [lx, poleH + 0.01, lz];
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * TAU, a1 = ((i + 1) / segs) * TAU;
    const p0: V3 = [lx + Math.cos(a0) * r, rimY - (i % 2) * 0.025, lz + Math.sin(a0) * r];
    const p1: V3 = [lx + Math.cos(a1) * r, rimY - ((i + 1) % 2) * 0.025, lz + Math.sin(a1) * r];
    g.matte.tri(cols[i % cols.length], apex, p1, p0);
  }
}

/** Bistro chair facing local +Z. */
export function seatChair(g: Geo, col: Col, frameCol: Col = '#2b3034'): void {
  g.metal.box(frameCol, -0.2, 0, 0.01, 0.035, 0.43, 0.4);
  g.metal.box(frameCol, 0.2, 0, 0.01, 0.035, 0.43, 0.4);
  g.matte.box(col, 0, 0.43, 0.01, 0.43, 0.045, 0.42);
  g.matte.box(col, 0, 0.475, -0.2, 0.43, 0.4, 0.04);
  g.metal.box(frameCol, -0.2, 0.45, -0.2, 0.035, 0.46, 0.035);
  g.metal.box(frameCol, 0.2, 0.45, -0.2, 0.035, 0.46, 0.035);
}

/** Round bistro table centred on the local origin. */
export function cafeTable(g: Geo, topCol: Col, frameCol: Col = '#2b3034'): void {
  g.metal.cyl(frameCol, 0, 0, 0.25, 0.2, 0, 0.035, 8);
  g.metal.cyl(frameCol, 0, 0, 0.035, 0.03, 0.035, 0.68, 6);
  g.matte.cyl(topCol, 0, 0, 0.42, 0.42, 0.715, 0.035, 10);
}

/** Café terrace: two parasols, two bistro tables and five chairs within a ~3.3 × 2.2 m footprint. */
export function cafeCluster(g: Geo, s: SideSpot, rnd: () => number, par1: Col[], par2: Col[], tableTop: Col, chairCols: Col[], frameCol: Col = '#2b3034'): void {
  const base = () => g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
  const flip = rnd() < 0.5 ? 1 : -1;
  base();
  umbrella(g, -0.55 * flip, -0.12, 1.18, 2.52, 0.42, par1, 8);
  g.sub(-0.55 * flip, 0, -0.12, 0); cafeTable(g, tableTop, frameCol);
  const chairAngles = [1.15, 2.2, 3.35];
  for (let k = 0; k < 3; k++) {
    const a = chairAngles[k] + (rnd() - 0.5) * 0.5;
    const dx = Math.cos(a), dz = Math.sin(a);
    g.sub(-0.55 * flip + dx * 0.84, 0, -0.12 + dz * 0.84, Math.atan2(-dx, -dz));
    seatChair(g, chairCols[k % chairCols.length], frameCol);
  }
  base();
  umbrella(g, 1.06 * flip, 0.02, 0.9, 2.4, 0.36, par2, 8);
  g.sub(1.06 * flip, 0, 0.02, 0); cafeTable(g, tableTop, frameCol);
  for (const a0 of [Math.PI / 2 + 0.2, -Math.PI / 2 - 0.25]) {
    const a = a0 + (rnd() - 0.5) * 0.35;
    const dx = Math.cos(a), dz = Math.sin(a);
    g.sub(1.06 * flip + dx * 0.82, 0, 0.02 + dz * 0.82, Math.atan2(-dx, -dz));
    seatChair(g, chairCols[(chairCols.length + 1) % chairCols.length], frameCol);
  }
  base();
}

/** Trapezoid traffic cone with reflective white band. */
export function trafficCone(g: Geo, orange: Col = '#f0641f', band: Col = '#f1ede4'): void {
  const m = g.matte;
  m.box(tint('#d8481f', 0.82), 0, 0, 0, 0.36, 0.035, 0.36);
  m.cyl(orange, 0, 0, 0.155, 0.11, 0.035, 0.3, 7, false);
  m.cyl(band, 0, 0, 0.112, 0.075, 0.335, 0.14, 7, false);
  m.cyl(orange, 0, 0, 0.076, 0.0, 0.475, 0.27, 7, false);
}

/** Classic US collection mailbox (rounded top, blue) with atlas label plate. */
export function buildMailbox(g: Geo, cell: number): void {
  const blue = '#1d55a8', dark = '#163f80';
  g.metal.box(dark, 0, 0, 0, 0.5, 0.24, 0.46);
  g.metal.box(blue, 0, 0.24, 0, 0.64, 0.72, 0.56);
  g.metal.dome(blue, 0, 0, 0.32, 0.96, 0.24, 8, 2, 0.28);
  g.matte.vquad('#0e141b', 0, 0.84, 0.283, 0.42, 0.05, 0, 1);
  g.sign(cell, false, 0, 0.62, 0.284, 0.44, 0.16, 0, 1);
  g.sign(cell, false, 0, 0.62, -0.284, 0.44, 0.16, 0, -1);
}

/** Fire hydrant: flanged base, barrel, bonnet and capped hose nozzles. */
export function buildHydrant(g: Geo, body: Col = '#b23a2b', cap: Col = '#c9c4b8'): void {
  const m = g.metal;
  m.cyl(body, 0, 0, 0.17, 0.14, 0, 0.1, 8);
  m.cyl(body, 0, 0, 0.11, 0.105, 0.1, 0.42, 8, false);
  m.cyl(cap, 0, 0, 0.145, 0.145, 0.5, 0.06, 8);
  m.dome(cap, 0, 0, 0.12, 0.56, 0.17, 8, 2);
  m.cyl(cap, 0, 0, 0.04, 0.04, 0.72, 0.07, 6);
  m.cylX(body, 0, 0.42, 0, 0.062, 0.42, 6);
  m.cylX(cap, -0.21, 0.42, 0, 0.075, 0.05, 6);
  m.cylX(cap, 0.21, 0.42, 0, 0.075, 0.05, 6);
  m.box(body, 0, 0.34, 0.08, 0.14, 0.14, 0.12);
  m.box(cap, 0, 0.335, 0.135, 0.16, 0.16, 0.04);
}

/** Magazine covers share the same atlas as the street signs. */
function periodical(atlas: Atlas, title: string, ink: string, i: number): number {
  return atlas.add('press-' + title, {
    text: title, bg: '#efeada', fg: ink, cw: 80, ch: 96,
    art(c, w, h) {
      c.fillStyle = '#efeada';
      c.fillRect(0, 0, w, h);
      c.fillStyle = ink;
      c.fillRect(0, 0, w, 22);
      c.fillStyle = '#fffaf1';
      c.font = '900 18px Arial, sans-serif';
      c.textAlign = 'center';
      c.fillText(title, w / 2, 18, w - 6);
      const sky = c.createLinearGradient(0, 25, 0, 72);
      sky.addColorStop(0, '#779cba'); sky.addColorStop(1, '#f9d092');
      c.fillStyle = sky; c.fillRect(4, 25, w - 8, 47);
      c.fillStyle = '#fff5cc';
      c.beginPath(); c.arc(15 + (i * 19) % 48, 38, 8, 0, Math.PI * 2); c.fill();
      for (let k = 0; k < 9; ++k) {
        const height = 7 + (k * 13 + i * 11) % 32;
        c.fillStyle = k % 2 ? ink : '#24333d';
        c.fillRect(4 + 8 * k, 72 - height, 8, height);
      }
      c.fillStyle = '#343639';
      for (let k = 0; k < 4; ++k) c.fillRect(4, 76 + k * 4, k === 3 ? 35 : w - 8, 2);
    },
  });
}

/** Sidewalk newsstand with a recessed sales hatch between two magazine racks. */
export function buildNewsstand(g: Geo, cell: number, bodyCol: Col, awningCol: Col, trimCol: Col, rnd: () => number, italian = false): void {
  g.matte.box(bodyCol, 0, 0, -0.14, 2.2, 2.08, 0.97);
  g.matte.box(bodyCol, 0, 0, 0.48, 2.2, 0.94, 0.29);
  g.matte.box(bodyCol, 0, 1.8, 0.48, 2.2, 0.28, 0.29);
  g.matte.vquad('#171d20', 0, 0.94, 0.35, 1.02, 0.86, 0, 1);
  g.metal.box('#828681', 0, 0.94, 0.53, 2.24, 0.055, 0.38);
  g.matte.box(tint(typeof bodyCol === 'string' ? bodyCol : '#3d4a3c', 0.84), 0, 2.08, 0, 2.32, 0.14, 1.36);
  g.matte.box(awningCol, 0, 2.2, 0.82, 2.36, 0.07, 0.62);
  g.matte.box(trimCol, 0, 2.14, 1.11, 2.38, 0.13, 0.05);
  const titles = italian ? ['SERA', 'VIAGGI', 'CITTÀ', 'SPORT'] : ['DAILY', 'TRIPS', 'CITY', 'SPORT'];
  const covers = titles.map((title, i) => periodical(g.atlas, title, ['#ad302c', '#12675b', '#222f48', '#d58224'][i], i));
  const seed = Math.floor(rnd() * 4);
  for (const side of [-1, 1]) {
    g.matte.box(bodyCol, side * 0.77, 0.99, 0.48, 0.66, 0.82, 0.29);
    for (let row = 0; row < 2; row++) {
      for (let j = 0; j < 2; j++) {
        g.sign(covers[(seed + row * 2 + j + side + 1) % 4], false, side * (0.62 + j * 0.3), 1.19 + row * 0.39, 0.638, 0.28, 0.34, 0, 1);
      }
      g.metal.box(trimCol, side * 0.77, 1.01 + row * 0.39, 0.645, 0.66, 0.037, 0.045);
    }
    g.sign(covers[(seed + side + 1) % 4], false, side * 1.112, 1.17, -0.1, 0.72, 0.88, side, 0);
  }
  g.metal.box('#14191b', 0, 1.82, 0.63, 1.3, 0.34, 0.045);
  g.signPanel(cell, false, 0, 1.99, 0.63, 1.24, 0.29, 0.045, 0, 1);
}

/** Stylised area diagram for the shelter information case. */
function areaBoard(atlas: Atlas, singapore: boolean): number {
  const places = singapore ? ['Orchard', 'Dhoby Ghaut', 'City Hall', 'Marina Bay'] : ['The Rocks', 'Circular Quay', 'Town Hall', 'Central'];
  return atlas.add('area-board', {
    text: '', bg: '#eeede1', fg: '#13293f', cw: 128, ch: 192,
    art(c, w, h) {
      c.fillStyle = '#eeede1'; c.fillRect(0, 0, w, h);
      c.fillStyle = singapore ? '#236551' : '#184985'; c.fillRect(0, 0, w, 28);
      c.fillStyle = '#ffffff'; c.font = 'bold 16px Arial, sans-serif';
      c.fillText(singapore ? 'SINGAPORE' : 'SYDNEY', 8, 20, w - 16);
      c.lineWidth = 4; c.strokeStyle = '#2874a0';
      c.beginPath(); c.moveTo(19, 46); c.lineTo(19, 124); c.stroke();
      c.font = 'bold 12px Arial, sans-serif';
      places.forEach((place, i) => {
        const y = 46 + i * 26;
        c.fillStyle = '#fff'; c.beginPath(); c.arc(19, y, 5, 0, Math.PI * 2); c.fill(); c.stroke();
        c.fillStyle = '#24333d'; c.fillText(place, 32, y + 4, w - 36);
      });
      c.fillStyle = '#e39b31'; c.fillRect(7, 139, 114, 6);
      c.fillStyle = '#77776e';
      for (let i = 0; i < 6; ++i) for (const x of [7, 66]) c.fillRect(x, 151 + i * 6, i % 3 ? 54 : 39, 2);
    },
  });
}

/** Glass-and-steel bus shelter with bench and atlas flag sign. */
export function buildBusShelter(g: Geo, cell: number, frameCol: Col, roofCol: Col, glassCol: Col, flagCol: Col, benchCol: Col, singapore = false): void {
  const m = g.metal, t = g.matte;
  // posts
  for (const sx of [-1, 1]) {
    m.box(frameCol, sx * 1.68, 0, -0.5, 0.075, 2.52, 0.075);
    m.box(frameCol, sx * 1.68, 0, 0.36, 0.075, 2.52, 0.075);
    m.box(frameCol, sx * 1.68, 2.45, -0.07, 0.065, 0.07, 0.95);
  }
  // canopy + fascia rails
  t.box(roofCol, 0, 2.52, -0.06, 3.72, 0.06, 1.48);
  m.box(frameCol, 0, 2.47, 0.6, 3.74, 0.09, 0.08);
  m.box(frameCol, 0, 2.47, -0.72, 3.74, 0.09, 0.08);
  // The transparent bucket already has depth writes disabled. Separate the
  // rear panes with mullions and mark eye height with a broken safety stripe.
  for (const x of [-1.12, 0, 1.12]) {
    g.steam.vquad(glassCol, x, 0.25, -0.5, 1.08, 2.2, 0, 1);
    for (let i = -2; i <= 2; ++i) t.vquad('#eeeae0', x + i * 0.21, 1.4, -0.49, 0.15, 0.055, 0, 1);
  }
  for (const x of [-0.56, 0.56]) m.box(frameCol, x, 0.2, -0.5, 0.042, 2.32, 0.042);
  for (const y of [0.2, 1.25]) m.box(frameCol, 0, y, -0.5, 3.36, 0.05, 0.06);
  const board = areaBoard(g.atlas, singapore);
  m.box(frameCol, 1.68, 0.66, -0.07, 0.08, 1.26, 0.84);
  g.signPanel(board, false, 1.68, 1.29, -0.07, 0.78, 1.17, 0.08, 1, 0);
  // bench
  m.box(benchCol, 0, 0.42, -0.24, 1.9, 0.06, 0.36);
  m.box(frameCol, -0.72, 0, -0.24, 0.09, 0.42, 0.32);
  m.box(frameCol, 0.72, 0, -0.24, 0.09, 0.42, 0.32);
  // flag sign perched on the roof edge
  m.box(flagCol, 1.38, 2.6, 0.5, 0.62, 0.38, 0.05);
  m.box(frameCol, 1.69, 2.56, 0.5, 0.06, 0.24, 0.06);
  g.sign(cell, false, 1.38, 2.79, 0.53, 0.58, 0.34, 0, 1);
  g.sign(cell, false, 1.38, 2.79, 0.47, 0.58, 0.34, 0, -1);
}

/** Pole-mounted parking sign facing along the road (±X) so approaching drivers read it. */
export function buildParkingSign(g: Geo, cell: number, poleCol: Col, frameCol: Col): void {
  g.metal.cyl(poleCol, 0, 0, 0.04, 0.032, 0, 2.66, 6);
  g.metal.ball(poleCol, 0, 2.68, 0, 0.05, 0.05, 0.05, 6, 3);
  g.metal.box(frameCol, 0, 2.24, 0, 0.05, 0.38, 0.64);
  g.signPanel(cell, false, 0, 2.43, 0, 0.6, 0.33, 0.05, 1, 0);
}

/** Round planter with a small palm. */
export function buildPalmPlanter(g: Geo, rnd: () => number, planterCol: Col, trunkCol: Col, areca = false): void {
  if (areca) {
    // A glazed round pot of areca palm: many slim arching fronds from the soil, no trunk.
    g.matte.cyl(planterCol, 0, 0, 0.34, 0.52, 0, 0.42, 12);
    g.matte.cyl(planterCol, 0, 0, 0.56, 0.56, 0.42, 0.09, 12);
    g.matte.cyl('#3a3026', 0, 0, 0.48, 0.48, 0.5, 0.02, 12);
    const leaf: Col[] = ['#5d8c3a', '#4b7d34', '#74994a', '#3f6f33'];
    for (let k = 0; k < 15; k++) {
      const a = k * 2.4 + rnd() * 0.5, dx = Math.cos(a), dz = Math.sin(a), reach = 0.45 + rnd() * 0.65, top = 1.35 + rnd() * 0.75 - reach * 0.25;
      const at = (t: number): V3 => [dx * reach * t * t, 0.5 + (top - 0.5) * (1.7 * t - 0.75 * t * t), dz * reach * t * t], col = leaf[k % 4];
      for (let j = 0; j < 7; j++) {
        // Leaflets in pairs along the arching stem, shortest at the tip.
        const t = 0.4 + j * 0.095, p = at(t), q = at(t + 0.05), l = 0.36 * (1.15 - t);
        for (const s of [-1, 1]) {
          const tip: V3 = [p[0] - dz * l * s + dx * 0.16, p[1] - 0.1 * t, p[2] + dx * l * s + dz * 0.16];
          g.matte.tri(col, p, q, tip); g.matte.tri(col, p, tip, q);
        }
      }
      const b0 = at(0), b1 = at(0.55), b2 = at(1), w = 0.012;
      for (const [u, v] of [[b0, b1], [b1, b2]] as [V3, V3][]) {
        const m: V3 = [u[0] - dz * w * 2, u[1], u[2] + dx * w * 2];
        g.matte.tri('#8a9a4a', u, v, m); g.matte.tri('#8a9a4a', u, m, v);
      }
    }
    return;
  }
  g.matte.cyl(planterCol, 0, 0, 0.56, 0.64, 0, 0.5, 8);
  g.matte.cyl(tint('#b8ad9c', 1.06), 0, 0, 0.68, 0.68, 0.5, 0.08, 8);
  g.matte.cyl('#3a3026', 0, 0, 0.55, 0.55, 0.575, 0.025, 8);
  g.matte.cyl(trunkCol, 0, 0, 0.09, 0.065, 0.55, 1.5, 6);
  const greens: Col[] = ['#3e7a3c', '#4d8a45', '#356c37'];
  g.matte.ball('#3e7a3c', 0, 2.08, 0, 0.17, 0.14, 0.17, 6, 3);
  const n = 11;
  const rot0 = rnd() * TAU;
  for (let k = 0; k < n; k++) {
    const a = rot0 + (k / n) * TAU + (rnd() - 0.5) * 0.25;
    const dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx;
    const L = 1.0 + rnd() * 0.28, w = 0.16 + rnd() * 0.04;
    const apex: V3 = [0, 2.1, 0];
    const mx = dx * L * 0.48, mz = dz * L * 0.48, my = 2.28 + rnd() * 0.08;
    const tip: V3 = [dx * L, 2.1 - 0.5 - rnd() * 0.2, dz * L];
    const l: V3 = [mx + px * w, my, mz + pz * w], r: V3 = [mx - px * w, my, mz - pz * w];
    const col = greens[k % greens.length];
    g.matte.tri(col, apex, r, l);
    g.matte.tri(col, l, tip, r);
  }
}

/* ================================================================ City prop sets ================================================================ */

function propsNewYork(g: Geo, world: CityWorld, P: PropCtx): void {
  const A = g.atlas, rnd = P.rnd;
  /* 1 — Subway entrances: green railings, twin globe lamps and a SUBWAY fascia near Broadway / 7th Ave / 42nd St. */
  {
    const cell = hCell(A, 'new-york', 'subway', 'SUBWAY', '#101315', '#f5f3e9', 1.42 / 0.34, { accent: '#1f8f55' });
    const spots = P.place('newyork-1', {
      count: 4, halfW: 0.9, halfD: 0.82, offMin: 1.04, offMax: 1.26, minGap: 60, minWidth: 9, maxCls: 4, step: 8, maxPerName: 1, focus: P.focus,
      prefer: (r) => (/broadway|7th avenue|avenue of the americas|42nd|34th|5th avenue|lexington|8th avenue|park avenue|canal|chambers|fulton|herald|union square|grand central|times square|columbus|23rd|14th|west 57th|east 57th/i.test(r.name) ? 140 : 0),
    });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      const rail = '#1d4a34', railDark = '#163b2a';
      g.matte.box('#0b0d0f', 0, 0.004, -0.04, 1.32, 0.014, 1.22); // stairwell opening
      for (const sx of [-1, 1]) {
        g.metal.box(rail, sx * 0.7, 0, -0.68, 0.07, 1.08, 0.07);
        g.metal.box(rail, sx * 0.7, 0.92, 0, 0.055, 0.065, 1.44);
        g.metal.box(railDark, sx * 0.7, 0.52, 0, 0.045, 0.05, 1.44);
        g.metal.box(rail, sx * 0.7, 0, 0.7, 0.075, 2.5, 0.075);
        g.metal.cyl(railDark, sx * 0.7, 0.7, 0.07, 0.085, 2.5, 0.12, 6);
        g.glow.ball(C('#fff0cc', 1.55), sx * 0.7, 2.74, 0.7, 0.135, 0.14, 0.135, 7, 4);
      }
      g.metal.box(rail, 0, 0.9, -0.7, 1.47, 0.065, 0.06);
      g.metal.box(railDark, 0, 0.5, -0.7, 1.47, 0.05, 0.05);
      g.metal.box('#15191b', 0, 2.02, 0.7, 1.5, 0.42, 0.07);
      g.metal.box('#1f8f55', 0, 1.975, 0.7, 1.54, 0.05, 0.08);
      g.signPanel(cell, false, 0, 2.23, 0.7, 1.42, 0.34, 0.07, 0, 1);
    }
  }
  /* 2 — Orange/white Con Edison steam stacks with low-poly steam cones. */
  {
    const spots = P.place('newyork-2', {
      count: 8, halfW: 0.4, halfD: 0.4, offMin: 0.78, offMax: 1.3, minGap: 42, minWidth: 9, maxCls: 4, focus: P.focus,
    });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      const bands = ['#db6423', '#ece7dd', '#db6423', '#ece7dd'];
      g.metal.cyl('#2c2f31', 0, 0, 0.4, 0.37, 0, 0.08, 8);
      let y = 0.08;
      for (let i = 0; i < bands.length; i++) {
        g.matte.cyl(bands[i], 0, 0, 0.33, 0.32, y, 0.28, 8, i === bands.length - 1);
        y += 0.28;
      }
      g.steam.cyl(C('#eef3f7', 0.95), 0, 0, 0.2, 0.62, y, 2.5, 7, false);
      g.steam.cyl(C('#eef3f7', 0.9), 0, 0, 0.1, 0.34, y, 1.6, 6, false);
    }
  }
  /* 3 — Classic blue USPS collection boxes. */
  {
    const cell = hCell(A, 'new-york', 'usmail', 'U.S. MAIL', '#1c4f9e', '#ffffff', 0.44 / 0.16, { border: '#ffffff' });
    const spots = P.place('newyork-3', { count: 6, halfW: 0.36, halfD: 0.32, offMin: 0.72, offMax: 1.02, minGap: 42, minWidth: 7.5, focus: P.focus });
    for (const s of spots) { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); buildMailbox(g, cell); }
  }
  /* 4 — Fire hydrants. */
  {
    const mapped = world.raw.props?.hydrants ?? [];
    for (let i = 0; i + 1 < mapped.length; i += 2) {
      const k = world.kerbSpot(mapped[i], mapped[i + 1], 0.66);
      if (!k || world.isPointBlocked(k.x, k.y, 0.3) || world.isInsideAnyRoad(k.x, k.y, 0.2) || !P.occ.free(k.x, k.y, 0.3, 0.3)) continue;
      P.occ.add(k.x, k.y, 0.3);
      g.setPose(k.x, SIDEWALK_Y, k.y, k.angle);
      buildHydrant(g, rnd() < 0.7 ? '#b23a2b' : '#c7a22c', '#c9c4b8');
    }
    const spots = P.place('newyork-4', { count: mapped.length ? 0 : 8, halfW: 0.3, halfD: 0.28, offMin: 0.52, offMax: 0.82, minGap: 34, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      buildHydrant(g, rnd() < 0.7 ? '#b23a2b' : '#c7a22c', '#c9c4b8');
    }
  }
  /* 5 — Dark green NYC litter baskets. */
  {
    const spots = P.place('newyork-5', { count: 10, halfW: 0.34, halfD: 0.34, offMin: 0.55, offMax: 0.92, minGap: 28, focus: P.focus });
    for (const s of spots) { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); trashRound(g, '#20402f', '#16291f'); }
  }
  /* 6 — Sidewalk newsstand kiosks near the busiest streets. */
  {
    const cell = hCell(A, 'new-york', 'news', 'NEWSSTAND', '#1c4634', '#f5f2e4', 1.24 / 0.29, { accent: '#d9b04a' });
    const spots = P.place('newyork-6', { count: 2, halfW: 1.2, halfD: 0.72, offMin: 0.98, offMax: 1.15, minGap: 320, minWidth: 10, maxCls: 4, step: 7, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      buildNewsstand(g, cell, '#214a37', '#d9ccb2', '#2c5c44', rnd);
    }
  }
}

function propsParis(g: Geo, world: CityWorld, P: PropCtx): void {
  const A = g.atlas, rnd = P.rnd;
  /* 1 — Colonnes Morris with stacked-letter theatre posters. */
  {
    const posters = [
      vCell(A, 'paris', 'poster1', 'THÉÂTRE', '#a5261f', '#f4e6c2', { border: '#f4e6c2' }),
      vCell(A, 'paris', 'poster2', 'EXPOSITION', '#1c3f6e', '#f2efe4', { border: '#f2efe4' }),
      vCell(A, 'paris', 'poster3', 'OPÉRA', '#d9a62c', '#26180c', { border: '#26180c' }),
      vCell(A, 'paris', 'poster4', 'CINÉMA', '#e9dfc8', '#1c1c1c', { border: '#1c1c1c' }),
    ];
    const spots = P.place('paris-1', { count: 5, halfW: 0.84, halfD: 0.84, offMin: 0.95, offMax: 1.16, minGap: 65, minWidth: 10, maxCls: 4, focus: P.focus });
    spots.forEach((s, idx) => {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      const green = '#1f3a2d', greenHi = '#274a3b';
      g.metal.cyl(green, 0, 0, 0.8, 0.74, 0, 0.1, 10);
      g.metal.cyl(green, 0, 0, 0.68, 0.68, 0.1, 0.18, 10, false);
      g.matte.cyl('#1b3328', 0, 0, 0.61, 0.61, 0.28, 2.36, 10, false);
      g.metal.cyl(greenHi, 0, 0, 0.69, 0.69, 2.64, 0.13, 10);
      g.metal.dome(greenHi, 0, 0, 0.7, 2.77, 0.42, 10, 3);
      g.metal.cyl(green, 0, 0, 0.085, 0.06, 3.16, 0.16, 8);
      g.metal.ball(greenHi, 0, 3.38, 0, 0.11, 0.12, 0.11, 7, 3);
      for (let k = 0; k < 3; k++) {
        const ang = k * (TAU / 3) + 0.35 + (idx % 2) * 0.3;
        const nx = Math.sin(ang), nz = Math.cos(ang);
        g.sign(posters[(idx + k) % posters.length], false, nx * 0.635, 1.54, nz * 0.635, 0.8, 1.86, nx, nz, true);
      }
    });
  }
  /* 2 — Café terraces with red/cream striped parasols on wide boulevards. */
  {
    const spots = P.place('paris-2', { count: 6, halfW: 1.68, halfD: 1.16, offMin: 1.52, offMax: 1.74, minGap: 38, minWidth: 9.5, maxCls: 4, focus: P.focus });
    const parasols: string[][] = [['#a52a24', '#efe4cf'], ['#efe4cf', '#a52a24'], ['#2f5a4a', '#f0e8d6']];
    const chairs = ['#8f2f25', '#2f5a4a', '#2b3644', '#7a3b2e'];
    const tables = ['#e8e2d5', '#d9d2c4', '#2f3438'];
    spots.forEach((s, i) => cafeCluster(g, s, rnd, parasols[i % parasols.length], parasols[(i + 1) % parasols.length], tables[i % tables.length], [chairs[i % chairs.length], chairs[(i + 2) % chairs.length]]));
  }
  /* 3 — Wallace fountains in dark green cast iron. */
  {
    const spots = P.place('paris-3', { count: 4, halfW: 0.68, halfD: 0.68, offMin: 0.92, offMax: 1.12, minGap: 70, minWidth: 9, maxCls: 4, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      const green = '#1e4837', greenHi = '#285742';
      g.metal.cyl(green, 0, 0, 0.62, 0.56, 0, 0.26, 8);
      g.metal.cyl(green, 0, 0, 0.34, 0.28, 0.26, 0.26, 8, false);
      g.metal.cyl(green, 0, 0, 0.2, 0.2, 0.52, 1.12, 8, false);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        g.metal.cyl(greenHi, sx * 0.42, sz * 0.24, 0.06, 0.05, 0.52, 1.12, 6);
      }
      g.metal.dome(greenHi, 0, 0, 0.62, 1.64, 0.42, 8, 3, 0.54);
      g.metal.cyl(green, 0, 0, 0.055, 0.045, 2.02, 0.2, 6);
      g.metal.ball(greenHi, 0, 2.28, 0, 0.08, 0.09, 0.08, 6, 3);
      g.glow.vquad(C('#a6dcea', 1.05), 0, 0.9, 0.205, 0.16, 0.34, 0, 1);
    }
  }
  /* 4 — Parisian dark green bollards. */
  {
    const spots = P.place('paris-4', { count: 12, halfW: 0.2, halfD: 0.2, offMin: 0.5, offMax: 0.78, minGap: 14, minWidth: 8, focus: { ...P.focus, r: 520 } });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      roundBollard(g, g.metal, '#214233', 0.12, 0.92, 6, '#2a5340');
    }
  }
  /* 5 — Green pharmacy crosses on slim posts with PHARMACIE panels. */
  {
    const cell = hCell(A, 'paris', 'pharma', 'PHARMACIE', '#0f7a3f', '#ffffff', 1.16 / 0.28, { accent: '#19e070' });
    const spots = P.place('paris-5', { count: 4, halfW: 0.68, halfD: 0.18, offMin: 0.7, offMax: 0.95, minGap: 80, minWidth: 8, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      g.metal.cyl('#2d3134', 0, 0, 0.07, 0.055, 0, 3.3, 8);
      g.metal.box('#143024', 0, 2.0, 0, 1.24, 0.36, 0.05);
      g.signPanel(cell, false, 0, 2.18, 0, 1.18, 0.3, 0.05, 0, 1);
      const cx = 0, cy = 3.62;
      g.glow.box(C('#19e070', 1.65), cx, cy - 0.34, 0, 0.2, 0.68, 0.09);
      g.glow.box(C('#19e070', 1.65), cx, cy - 0.1, 0, 0.68, 0.2, 0.09);
    }
  }
}

function propsLondon(g: Geo, world: CityWorld, P: PropCtx): void {
  const A = g.atlas, rnd = P.rnd;
  /* 1 — Red K6 telephone boxes. */
  {
    const cell = hCell(A, 'london', 'tel', 'TELEPHONE', '#b0191c', '#f6f1e4', 0.62 / 0.155, { border: '#7d0f12' });
    const spots = P.place('london-1', { count: 5, halfW: 0.52, halfD: 0.52, offMin: 0.82, offMax: 1.02, minGap: 70, minWidth: 8, focus: P.focus });
    for (const s of spots) {
      const red = '#b0191c', redDark = '#8f1417', glass = '#22303a';
      const face = (k: number, fn: () => void) => { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); g.sub(0, 0, 0, k * (Math.PI / 2)); fn(); };
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      g.metal.box('#151719', 0, 0, 0, 0.96, 0.14, 0.96);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.metal.box(red, sx * 0.44, 0.14, sz * 0.44, 0.095, 2.12, 0.095);
      // Each of the four identical faces is modelled in the +Z frame and rotated into place.
      for (let k = 0; k < 4; k++) {
        face(k, () => {
          g.metal.box(red, 0, 0.16, 0.41, 0.78, 0.46, 0.07);                  // lower door / kick panel
          g.matte.vquad(glass, 0, 0.64, 0.4, 0.74, 1.22, 0, 1);                // glazing
          for (const gy of [0.64, 1.03, 1.44]) g.metal.box(redDark, 0, gy, 0.415, 0.8, 0.045, 0.05);
          for (const gx of [-0.125, 0.125]) g.metal.box(redDark, gx, 0.64, 0.415, 0.045, 1.22, 0.05);
          g.sign(cell, false, 0, 2.09, 0.474, 0.62, 0.155, 0, 1);              // illuminated TELEPHONE strip
        });
      }
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      g.metal.box(red, 0, 1.86, 0, 0.94, 0.38, 0.94);
      g.metal.box(redDark, 0, 2.24, 0, 0.98, 0.06, 0.98);
      g.metal.dome(redDark, 0, 0, 0.46, 2.3, 0.22, 8, 2, 0.46);
      g.metal.box(redDark, 0, 2.5, 0, 0.3, 0.06, 0.3);
    }
  }
  /* 2 — Red pillar post boxes. */
  {
    const cell = hCell(A, 'london', 'post', 'POST', '#f1ede1', '#17181a', 0.27 / 0.13, { border: '#17181a' });
    const spots = P.place('london-2', { count: 5, halfW: 0.36, halfD: 0.36, offMin: 0.72, offMax: 0.98, minGap: 55, minWidth: 7.5, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      const red = '#b0191c', dark = '#7f1114';
      g.metal.cyl(red, 0, 0, 0.35, 0.3, 0, 0.1, 10);
      g.metal.cyl(dark, 0, 0, 0.292, 0.292, 0.26, 0.035, 10, false);
      g.metal.cyl(red, 0, 0, 0.28, 0.28, 0.1, 1.14, 10, false);
      g.metal.cyl(red, 0, 0, 0.335, 0.335, 1.24, 0.07, 10);
      g.metal.dome(dark, 0, 0, 0.33, 1.31, 0.2, 10, 2);
      g.metal.cyl(red, 0, 0, 0.16, 0.13, 1.5, 0.07, 8);
      g.metal.ball(dark, 0, 1.63, 0, 0.085, 0.09, 0.085, 6, 3);
      g.metal.box('#141618', 0, 1.02, 0.272, 0.3, 0.11, 0.04);
      g.metal.box('#d9d5cb', 0, 1.045, 0.29, 0.22, 0.05, 0.02);
      g.sign(cell, false, 0, 0.86, 0.284, 0.27, 0.13, 0, 1);
    }
  }
  /* 3 — London bus stop flags with timetable cases. */
  {
    const cell = hCell(A, 'london', 'bus', 'BUS STOP', '#c21f24', '#ffffff', 0.74 / 0.4, { border: '#ffffff' });
    const spots = P.place('london-3', { count: 5, halfW: 0.52, halfD: 0.18, offMin: 0.6, offMax: 0.88, minGap: 70, minWidth: 9, maxCls: 4, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      const pole = '#3a3f44', red = '#b0191c';
      g.metal.cyl(pole, 0, 0, 0.045, 0.036, 0, 3.06, 6);
      g.metal.ball(pole, 0, 3.08, 0, 0.055, 0.055, 0.055, 6, 3);
      // flag faces along the road (±X) and projects toward the kerb so approaching buses/traffic read it
      g.metal.box(red, 0, 2.62, 0.35, 0.055, 0.44, 0.72);
      g.sign(cell, false, 0.031, 2.84, 0.35, 0.68, 0.4, 1, 0);
      g.sign(cell, false, -0.031, 2.84, 0.35, 0.68, 0.4, -1, 0);
      g.metal.box('#2b3034', 0, 1.1, 0.02, 0.34, 0.46, 0.055);
      g.matte.vquad('#e7e2d4', 0, 1.14, 0.052, 0.27, 0.38, 0, 1);
    }
  }
  /* 4 — Red/white traffic cones. */
  {
    const spots = P.place('london-4', { count: 8, halfW: 0.22, halfD: 0.22, offMin: 0.5, offMax: 0.88, minGap: 15, minWidth: 7, focus: { ...P.focus, r: 520 } });
    for (const s of spots) { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); trafficCone(g, '#f0641f', '#f1ede4'); }
  }
}

function propsTokyo(g: Geo, world: CityWorld, P: PropCtx): void {
  const A = g.atlas, rnd = P.rnd;
  // Low, planted kerb guards between the trees on Marunouchi Naka-dori.
  const guards = P.place('nakadori', {
    count: 96, maxPerName: 96, maxPerRoad: 64, halfW: 1.24, halfD: .29, offMin: .58,
    offMax: .68, minGap: 3.2, step: 3.6, minWidth: 4, focus: P.focus,
    require: r => r.name === '丸の内仲通り',
  });
  for (const s of guards) {
    g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
    g.matte.box('#494744', 0, .05, 0, 1.88, .37, .46);
    g.metal.box('#292a25', 0, .39, 0, 1.94, .06, .5);
    for (const x of [-1.1, 1.1]) {
      g.metal.cyl('#3c3732', x, 0, .086, .08, 0, .77, 8);
      g.metal.cyl('#9a968d', x, 0, .083, .083, .73, .05, 8);
    }
    for (let j = 0; j < 6; j++) {
      const x = j * .29 - .725;
      g.matte.dome(j % 2 ? '#415628' : '#53693d', x, 0, .26, .43, .19 + rnd() * .15, 6, 2);
    }
  }
  /* 1 — Lit vending machines along the pavements. */
  {
    const spots = P.place('tokyo-1', { count: 14, halfW: 0.52, halfD: 0.38, offMin: 0.68, offMax: 0.96, minGap: 15, minWidth: 7, focus: P.focus });
    const bodies = ['#e6e9ec', '#c9282d', '#22559a', '#e9e4d8', '#2b7a52', '#e6e9ec', '#c9282d', '#dfe3e6'];
    const items = ['#ff5a4f', '#ffd23f', '#4fc3f7', '#7ee081', '#ff9f43', '#f78fb3', '#ffffff', '#b388ff'];
    spots.forEach((s, idx) => {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      const col = bodies[(idx + Math.floor(rnd() * 3)) % bodies.length];
      g.metal.box('#2a2e32', 0, 0, 0, 0.98, 0.08, 0.7);
      g.metal.box(col, 0, 0.08, 0, 0.95, 1.76, 0.66);
      g.metal.box(tint(col, 0.84), 0, 1.84, 0.02, 0.97, 0.06, 0.72);
      g.matte.vquad('#1d2329', 0, 0.98, 0.333, 0.86, 0.72, 0, 1);
      for (let row = 0; row < 3; row++) for (let cidx = 0; cidx < 5; cidx++) {
        const c = items[(cidx * 3 + row * 5 + idx * 2) % items.length];
        g.glow.vquad(C(c, 1.12), -0.31 + cidx * 0.155, 1.05 + row * 0.215, 0.337, 0.115, 0.155, 0, 1);
      }
      g.matte.vquad('#191d21', 0, 0.25, 0.333, 0.7, 0.16, 0, 1);
      g.matte.vquad(tint(col, 0.9), 0, 0.6, 0.333, 0.78, 0.22, 0, 1);
    });
  }
  /* 2 — Vertical backlit izakaya / ramen blade signs on slim posts. */
  {
    const labels = ['ラーメン', 'カフェ', '居酒屋', '寿司', '焼肉', '薬', '本', '酒', '定食', '喫茶'];
    const bgs = ['#c8261f', '#e07a1f', '#1d2a4a', '#f1e6cf', '#8f1f24', '#1d7a46', '#2b5ea8', '#3a2a22', '#d9a021', '#2e6d63'];
    const cells = labels.map((t, i) => vCell(A, 'tokyo', `neon${i}`, t, bgs[i], bgs[i] === '#f1e6cf' || bgs[i] === '#d9a021' ? '#2a1a0c' : '#fff7e8', { border: bgs[i] === '#f1e6cf' || bgs[i] === '#d9a021' ? '#2a1a0c' : '#fff7e8' }));
    const spots = P.place('tokyo-2', { count: 10, halfW: 0.3, halfD: 0.16, offMin: 0.55, offMax: 0.78, minGap: 26, minWidth: 7, focus: P.focus });
    spots.forEach((s, idx) => {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      g.metal.cyl('#34383b', 0, 0, 0.06, 0.05, 0, 4.02, 6);
      g.metal.box('#1a1d20', 0, 2.25, 0.09, 0.56, 1.66, 0.07);
      g.metal.box('#2c3134', 0, 3.91, 0.09, 0.6, 0.06, 0.11);
      g.metal.box('#1a1d20', 0, 2.28, 0.0, 0.5, 0.06, 0.2);
      g.signPanel(cells[(idx * 3 + Math.floor(rnd() * 2)) % cells.length], true, 0, 3.08, 0.09, 0.52, 1.6, 0.07, 0, 1, true);
    });
  }
  /* 3 — Traffic cones. */
  {
    const spots = P.place('tokyo-3', { count: 10, halfW: 0.22, halfD: 0.22, offMin: 0.45, offMax: 0.85, minGap: 13, minWidth: 7, focus: { ...P.focus, r: 550 } });
    for (const s of spots) { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); trafficCone(g, '#ff6a1f', '#f3efe6'); }
  }
  /* 4 — Bicycle racks (three inverted-U hoops). */
  {
    const spots = P.place('tokyo-4', { count: 4, halfW: 1.15, halfD: 0.32, offMin: 0.62, offMax: 0.86, minGap: 90, minWidth: 8, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      g.metal.box('#5c6268', 0, 0, 0, 2.1, 0.045, 0.14);
      for (const hx of [-0.7, 0, 0.7]) {
        g.metal.box('#9ba2a8', hx - 0.3, 0, 0, 0.045, 0.82, 0.045);
        g.metal.box('#9ba2a8', hx + 0.3, 0, 0, 0.045, 0.82, 0.045);
        g.metal.box('#9ba2a8', hx, 0.8, 0, 0.68, 0.045, 0.045);
      }
    }
  }
}

function propsSydney(g: Geo, world: CityWorld, P: PropCtx): void {
  const A = g.atlas, rnd = P.rnd;
  /* 1 — Glass-roofed bus shelters. */
  {
    const cell = hCell(A, 'sydney', 'bus', 'BUS STOP', '#1b4f9c', '#ffffff', 0.58 / 0.34, { border: '#ffffff' });
    const spots = P.place('sydney-1', { count: 5, halfW: 1.86, halfD: 0.74, offMin: 1.04, offMax: 1.22, minGap: 80, minWidth: 9, maxCls: 4, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      buildBusShelter(g, cell, '#474e54', '#9db7c6', '#8aa7b8', '#1b4f9c', '#7b858c');
    }
  }
  /* 2 — Blue / green / red parking signs facing traffic. */
  {
    const cells = [
      hCell(A, 'sydney', 'p1', '2P PARKING', '#1b4f9c', '#ffffff', 0.6 / 0.33, { border: '#ffffff' }),
      hCell(A, 'sydney', 'p2', 'NO STOPPING', '#c8261f', '#ffffff', 0.6 / 0.33, { border: '#ffffff' }),
      hCell(A, 'sydney', 'p3', '1P TICKET', '#1c7a4a', '#ffffff', 0.6 / 0.33, { border: '#ffffff' }),
    ];
    const spots = P.place('sydney-2', { count: 8, halfW: 0.34, halfD: 0.14, offMin: 0.55, offMax: 0.82, minGap: 42, minWidth: 7.5, focus: P.focus });
    spots.forEach((s, idx) => {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      buildParkingSign(g, cells[idx % cells.length], '#5b6268', '#1b4f9c');
    });
  }
  /* 3 — Concrete eucalyptus planters. */
  {
    const spots = P.place('sydney-3', { count: 8, halfW: 0.7, halfD: 0.38, offMin: 0.7, offMax: 0.92, minGap: 26, minWidth: 7, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      g.matte.box('#8f8b82', 0, 0, 0, 1.35, 0.52, 0.66);
      g.matte.box('#9a968d', 0, 0.5, 0, 1.4, 0.06, 0.71);
      g.matte.box('#3c3329', 0, 0.55, 0, 1.2, 0.03, 0.52);
      g.matte.cyl('#8a7a66', 0, 0, 0.065, 0.045, 0.55, 1.2, 6);
      g.matte.ball('#6f8f6a', 0, 1.95, 0, 0.55, 0.78, 0.38, 6, 4);
      g.matte.ball('#7c9a78', 0.26, 2.4, 0.04, 0.38, 0.46, 0.3, 6, 3);
      g.matte.ball('#5f8263', -0.3, 2.2, -0.04, 0.36, 0.42, 0.28, 6, 3);
    }
  }
  /* 4 — Wheelie-style litter bins. */
  {
    const spots = P.place('sydney-4', { count: 8, halfW: 0.32, halfD: 0.3, offMin: 0.55, offMax: 0.88, minGap: 30, minWidth: 7, focus: P.focus });
    for (const s of spots) { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); trashBox(g, '#3d4a44', '#2b3531', '#3f7fb5'); }
  }
}

function propsRio(g: Geo, world: CityWorld, P: PropCtx): void {
  const A = g.atlas, rnd = P.rnd;
  /* 1 — Colourful concrete bollards. */
  {
    const cols = ['#e8b229', '#e2603c', '#2f8f8a', '#3a6fb0', '#f0e6d2'];
    const spots = P.place('rio-1', { count: 14, halfW: 0.22, halfD: 0.22, offMin: 0.55, offMax: 0.88, minGap: 13, minWidth: 7, focus: { ...P.focus, r: 520 } });
    spots.forEach((s, i) => {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      roundBollard(g, g.matte, cols[i % cols.length], 0.15, 0.94, 7, tint(cols[i % cols.length], 0.86));
    });
  }
  /* 2 — Portuguese-mosaic style benches in bright ceramic colours. */
  {
    const cols = ['#2f6fb0', '#ece5d6', '#e8b229', '#2f8f8a', '#e2603c'];
    const spots = P.place('rio-2', { count: 6, halfW: 0.95, halfD: 0.34, offMin: 0.66, offMax: 0.88, minGap: 48, minWidth: 7.5, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      g.matte.box('#d8d2c4', -0.72, 0, 0, 0.16, 0.42, 0.52);
      g.matte.box('#d8d2c4', 0.72, 0, 0, 0.16, 0.42, 0.52);
      for (let k = 0; k < 5; k++) {
        const x = -0.72 + k * 0.36, c = cols[(k + Math.floor(rnd() * 3)) % cols.length];
        g.matte.box(c, x, 0.42, 0.02, 0.35, 0.07, 0.56);
        g.matte.box(tint(c, 0.9), x, 0.56, -0.25, 0.35, 0.16, 0.05);
      }
    }
  }
  /* 3 — Terracotta planters with small palms. */
  {
    const spots = P.place('rio-3', { count: 6, halfW: 0.66, halfD: 0.66, offMin: 0.92, offMax: 1.12, minGap: 42, minWidth: 8, focus: P.focus });
    for (const s of spots) { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); buildPalmPlanter(g, rnd, '#c2a389', '#8f7b63'); }
  }
  /* 4 — Beach juice kiosks with yellow roofs and green SUCO sign. */
  {
    const cell = hCell(A, 'rio', 'suco', 'SUCO • ÁGUA', '#1f7a5a', '#fff7e6', 1.5 / 0.26, { border: '#fff7e6' });
    const spots = P.place('rio-4', { count: 4, halfW: 1.0, halfD: 0.64, offMin: 0.92, offMax: 1.08, minGap: 65, minWidth: 8.5, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      g.matte.box('#e9e0ce', 0, 0, 0, 1.7, 0.95, 1.0);
      g.metal.box('#2f6b5a', 0, 0.95, 0.03, 1.8, 0.06, 1.08);
      g.matte.box('#2f8f8a', -0.42, 0.08, 0.505, 0.7, 0.82, 0.03);
      g.matte.box('#e8b229', 0.42, 0.08, 0.505, 0.7, 0.82, 0.03);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.metal.box('#3a4448', sx * 0.86, 1.01, sz * 0.52, 0.055, 1.1, 0.055);
      g.matte.box('#e8b229', 0, 2.11, 0, 1.94, 0.07, 1.26);
      g.metal.box('#173f33', 0, 1.93, 0.57, 1.62, 0.31, 0.05);
      g.signPanel(cell, false, 0, 2.085, 0.57, 1.54, 0.27, 0.05, 0, 1);
    }
  }
  /* 5 — Round litter bins. */
  {
    const spots = P.place('rio-5', { count: 8, halfW: 0.34, halfD: 0.34, offMin: 0.55, offMax: 0.9, minGap: 30, minWidth: 7, focus: P.focus });
    for (const s of spots) { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); trashRound(g, '#3a5a6a', '#24343d'); }
  }
}

function propsReykjavik(g: Geo, world: CityWorld, P: PropCtx): void {
  const A = g.atlas, rnd = P.rnd;
  /* 1 — Coloured corrugated-metal bollards. */
  {
    const cols = ['#b9483e', '#3f6482', '#d2a63f', '#4f7670', '#e6e2da'];
    const spots = P.place('reykjavik-1', { count: 12, halfW: 0.2, halfD: 0.2, offMin: 0.55, offMax: 0.88, minGap: 13, minWidth: 7, focus: { ...P.focus, r: 520 } });
    spots.forEach((s, i) => {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      const c = cols[i % cols.length];
      roundBollard(g, g.metal, c, 0.13, 0.94, 6, tint(c, 0.86));
    });
  }
  /* 2 — Geothermal steam vent pipes. */
  {
    const spots = P.place('reykjavik-2', { count: 6, halfW: 0.46, halfD: 0.32, offMin: 0.74, offMax: 0.98, minGap: 38, minWidth: 7.5, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      g.matte.cyl('#9a9c9e', 0, 0, 0.25, 0.23, 0, 0.12, 8);
      g.metal.cyl('#b9bfc4', -0.1, -0.05, 0.115, 0.11, 0.12, 0.95, 8);
      g.metal.cyl('#8e969c', -0.1, -0.05, 0.155, 0.155, 0.36, 0.07, 8);
      g.metal.cylX('#b3b9be', 0.16, 1.06, -0.05, 0.11, 0.52, 8);
      g.metal.cyl('#c2c8cc', 0.42, -0.05, 0.09, 0.08, 1.06, 0.42, 8);
      g.metal.cyl('#8e969c', 0.42, -0.05, 0.12, 0.12, 1.34, 0.05, 8);
      g.metal.cyl('#b83a30', -0.1, -0.05, 0.16, 0.16, 1.08, 0.035, 8);
      g.steam.cyl(C('#f1f5f8', 0.98), 0.42, -0.05, 0.1, 0.64, 1.48, 3.0, 7, false);
      g.steam.cyl(C('#f1f5f8', 0.92), 0.42, -0.05, 0.06, 0.36, 1.48, 2.0, 6, false);
    }
  }
  /* 3 — Icelandic hot-dog carts (pylsa) with red/white parasols. */
  {
    const cell = hCell(A, 'reykjavik', 'pylsa', 'PYLSA', '#b9382f', '#f7efe0', 1.14 / 0.31, { sub: 'HOT DOG', border: '#f7efe0' });
    const spots = P.place('reykjavik-3', { count: 4, halfW: 1.0, halfD: 0.66, offMin: 0.94, offMax: 1.1, minGap: 75, minWidth: 8.5, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      g.metal.box('#f0ede6', 0, 0.34, 0, 1.52, 0.76, 0.8);
      g.metal.box('#b9382f', 0, 0.62, 0, 1.53, 0.16, 0.81);
      g.metal.box('#c9ccd0', 0, 1.1, 0, 1.62, 0.05, 0.9);
      g.metal.cylX('#1c1f22', -0.83, 0.27, -0.06, 0.27, 0.09, 8);
      g.metal.cylX('#1c1f22', 0.83, 0.27, -0.06, 0.27, 0.09, 8);
      g.metal.cylX('#8f979d', -0.865, 0.27, -0.06, 0.12, 0.02, 6);
      g.metal.cylX('#8f979d', 0.835, 0.27, -0.06, 0.12, 0.02, 6);
      // push handle
      g.metal.cyl('#8f979d', -0.6, -0.62, 0.03, 0.03, 1.1, 0.42, 6);
      g.metal.cyl('#8f979d', 0.6, -0.62, 0.03, 0.03, 1.1, 0.42, 6);
      g.metal.box('#8f979d', 0, 1.49, -0.62, 1.26, 0.05, 0.05);
      // menu board on posts behind the counter
      g.metal.box('#3a2b24', 0, 1.42, -0.32, 1.26, 0.38, 0.05);
      g.metal.box('#3a2b24', -0.48, 1.15, -0.32, 0.05, 0.3, 0.05);
      g.metal.box('#3a2b24', 0.48, 1.15, -0.32, 0.05, 0.3, 0.05);
      g.signPanel(cell, false, 0, 1.61, -0.32, 1.18, 0.32, 0.05, 0, 1);
      umbrella(g, 0.15, -0.2, 1.04, 2.46, 0.42, ['#b9382f', '#f1ece0'], 8);
    }
  }
  /* 4 — Wooden slatted benches. */
  {
    const spots = P.place('reykjavik-4', { count: 6, halfW: 0.92, halfD: 0.34, offMin: 0.64, offMax: 0.88, minGap: 48, minWidth: 7, focus: P.focus });
    for (const s of spots) { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); benchWood(g, '#8a5a38', '#2f3336'); }
  }
}

function propsCapeTown(g: Geo, world: CityWorld, P: PropCtx): void {
  const A = g.atlas, rnd = P.rnd;
  /* 1 — Bo-Kaap coloured bollards. */
  {
    const cols = ['#e8788a', '#3aa6a0', '#e8c23a', '#8fc24a', '#4f93c9', '#8f66ad', '#f08a4b'];
    const spots = P.place('capetown-1', { count: 14, halfW: 0.22, halfD: 0.22, offMin: 0.55, offMax: 0.88, minGap: 13, minWidth: 7, focus: { ...P.focus, r: 520 } });
    spots.forEach((s, i) => {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      const c = cols[i % cols.length];
      roundBollard(g, g.metal, c, 0.15, 0.94, 7, tint(c, 0.85));
    });
  }
  /* 2 — Wooden benches. */
  {
    const spots = P.place('capetown-2', { count: 6, halfW: 0.92, halfD: 0.34, offMin: 0.64, offMax: 0.88, minGap: 48, minWidth: 7, focus: P.focus });
    for (const s of spots) { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); benchWood(g, '#9a6a3e', '#33383c'); }
  }
  /* 3 — Street vendor stalls with striped parasols and produce crates. */
  {
    const designs = [
      hCell(A, 'cape-town', 'fruit', 'FRUIT', '#d9a12c', '#2a1c0c', 1.24 / 0.3, { border: '#2a1c0c' }),
      hCell(A, 'cape-town', 'crafts', 'CRAFTS', '#1f6a5a', '#fff7e2', 1.24 / 0.3, { border: '#fff7e2' }),
      hCell(A, 'cape-town', 'curios', 'CURIOS', '#b23a3a', '#fff3df', 1.24 / 0.3, { border: '#fff3df' }),
    ];
    const cloths = ['#f0e6d2', '#e8c23a', '#3aa6a0'];
    const parasols: string[][] = [['#e8c23a', '#f4eee0'], ['#e2603c', '#f4eee0'], ['#3aa6a0', '#f4eee0']];
    const spots = P.place('capetown-3', { count: 5, halfW: 1.02, halfD: 0.66, offMin: 0.92, offMax: 1.06, minGap: 58, minWidth: 8, focus: P.focus });
    spots.forEach((s, idx) => {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      const cloth = cloths[idx % cloths.length];
      g.matte.box('#8a5a34', 0, 0, 0, 1.7, 0.82, 0.8);
      g.matte.vquad(cloth, 0, 0.04, 0.405, 1.68, 0.76, 0, 1);
      g.matte.box(cloth, 0, 0.82, 0.02, 1.74, 0.03, 0.86);
      const produce = ['#e2603c', '#8fc24a', '#e8c23a'];
      for (let k = 0; k < 3; k++) {
        const px = -0.56 + k * 0.56;
        g.matte.box('#a9793f', px, 0.85, 0.05, 0.44, 0.15, 0.5);
        g.matte.box(produce[(k + idx) % 3], px, 1.0, 0.05, 0.4, 0.045, 0.46);
      }
      // sign board on posts at the back
      g.metal.box('#4a3524', -0.55, 0.82, -0.34, 0.055, 1.16, 0.055);
      g.metal.box('#4a3524', 0.55, 0.82, -0.34, 0.055, 1.16, 0.055);
      g.metal.box('#2a2018', 0, 1.63, -0.34, 1.32, 0.36, 0.05);
      g.signPanel(designs[idx % designs.length], false, 0, 1.81, -0.34, 1.25, 0.3, 0.05, 0, 1);
      umbrella(g, 0.28, -0.08, 1.08, 2.86, 0.46, parasols[idx % parasols.length], 8);
    });
  }
  /* 4 — Table Mountain trail signs. */
  {
    const cell = hCell(A, 'cape-town', 'trail', 'TABLE MOUNTAIN', '#5a3d22', '#f3e7cd', 1.34 / 0.29, { sub: 'HIKING TRAIL  ↑', border: '#f3e7cd' });
    const spots = P.place('capetown-4', { count: 3, halfW: 0.74, halfD: 0.16, offMin: 0.55, offMax: 0.78, minGap: 110, minWidth: 8, focus: { ...P.focus, r: 620 } });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      g.matte.box('#6b4a2c', 0, 0, -0.03, 0.12, 2.42, 0.12);
      g.matte.box('#5a3d22', 0, 1.94, 0, 1.42, 0.36, 0.05);
      g.signPanel(cell, false, 0, 2.12, 0, 1.34, 0.29, 0.05, 0, 1);
    }
  }
  /* 5 — Dark green litter bins. */
  {
    const spots = P.place('capetown-5', { count: 8, halfW: 0.33, halfD: 0.33, offMin: 0.55, offMax: 0.9, minGap: 30, minWidth: 7, focus: P.focus });
    for (const s of spots) { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); trashBox(g, '#2f4a3a', '#20332a', '#d9a12c'); }
  }
}

function propsRome(g: Geo, world: CityWorld, P: PropCtx): void {
  const A = g.atlas, rnd = P.rnd;
  /* 1 — Travertine stone bollards. */
  {
    const cols = ['#d2c8b4', '#c2b7a2', '#d8cfbd'];
    const spots = P.place('rome-1', { count: 12, halfW: 0.26, halfD: 0.26, offMin: 0.55, offMax: 0.88, minGap: 14, minWidth: 7, focus: { ...P.focus, r: 520 } });
    spots.forEach((s, i) => {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      const c = cols[i % cols.length];
      roundBollard(g, g.matte, c, 0.19, 0.82, 8, tint(c, 0.92));
    });
  }
  /* 2 — Cast-iron nasone drinking fountains with a water trickle. */
  {
    const spots = P.place('rome-2', { count: 5, halfW: 0.44, halfD: 0.44, offMin: 0.74, offMax: 0.98, minGap: 60, minWidth: 7.5, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      const iron = '#4a5054', ironDark = '#3a3f42';
      g.metal.cyl(ironDark, 0, 0, 0.3, 0.26, 0, 0.08, 8);
      g.metal.cyl(iron, 0, 0, 0.17, 0.155, 0.08, 0.82, 10, false);
      g.metal.cyl(ironDark, 0, 0, 0.2, 0.2, 0.9, 0.06, 10);
      g.metal.dome(iron, 0, 0, 0.19, 0.96, 0.14, 8, 2);
      g.metal.box('#3f4549', 0, 0.67, 0.26, 0.06, 0.06, 0.28);
      g.metal.box('#2f3437', 0, 0.64, 0.4, 0.055, 0.1, 0.05);
      g.glow.vquad(C('#a8d8e8', 1.05), 0, 0.03, 0.41, 0.026, 0.62, 0, 1);
    }
  }
  /* 3 — Roman café terraces with cream/gold parasols. */
  {
    const spots = P.place('rome-3', { count: 5, halfW: 1.68, halfD: 1.16, offMin: 1.52, offMax: 1.74, minGap: 40, minWidth: 9, maxCls: 4, focus: P.focus });
    const parasols: string[][] = [['#efe6d2', '#c9a25a'], ['#c9a25a', '#efe6d2'], ['#8a3a2a', '#efe6d2']];
    const chairs = ['#7a3b2e', '#33413a', '#2b3038'];
    const tables = ['#e8e2d6', '#d9d2c4'];
    spots.forEach((s, i) => cafeCluster(g, s, rnd, parasols[i % parasols.length], parasols[(i + 1) % parasols.length], tables[i % tables.length], [chairs[i % chairs.length], chairs[(i + 1) % chairs.length]], '#33373a'));
  }
  /* 4 — Green/brown edicola newsstand kiosks. */
  {
    const cell = hCell(A, 'rome', 'edi', 'EDICOLA', '#2f5a3a', '#f4efdf', 1.24 / 0.29, { accent: '#d9b04a' });
    const spots = P.place('rome-4', { count: 3, halfW: 1.2, halfD: 0.72, offMin: 0.98, offMax: 1.14, minGap: 100, minWidth: 9, maxCls: 4, step: 7, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      buildNewsstand(g, cell, '#3d4a3c', '#7a2f25', '#5a4634', rnd, true);
    }
  }
}

function propsSingapore(g: Geo, world: CityWorld, P: PropCtx): void {
  const A = g.atlas, rnd = P.rnd;
  /* 1 — White-framed bus shelters. */
  {
    const cell = hCell(A, 'singapore', 'bus', 'BUS STOP', '#1b5fa8', '#ffffff', 0.58 / 0.34, { border: '#ffffff' });
    const spots = P.place('singapore-1', { count: 4, halfW: 1.86, halfD: 0.74, offMin: 1.04, offMax: 1.22, minGap: 95, minWidth: 9, maxCls: 4, focus: P.focus });
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      buildBusShelter(g, cell, '#d8dde0', '#c3d0d6', '#9db6bf', '#1b5fa8', '#8d979c', true);
    }
  }
  /* 2 — Lush tropical planters outside shophouses. */
  {
    const spots = P.place('singapore-2', { count: 10, halfW: 0.74, halfD: 0.42, offMin: 0.72, offMax: 0.94, minGap: 26, minWidth: 7, focus: P.focus });
    const greens = ['#3f7d3a', '#4f9245', '#2f6b3f', '#5aa14e'];
    for (const s of spots) {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      g.matte.box('#9a9a92', 0, 0, 0, 1.35, 0.55, 0.66);
      g.matte.box('#a8a8a0', 0, 0.5, 0, 1.42, 0.07, 0.72);
      g.matte.box('#3a3026', 0, 0.56, 0, 1.2, 0.03, 0.52);
      g.matte.ball(greens[0], -0.38, 0.98, 0.02, 0.38, 0.44, 0.34, 6, 3);
      g.matte.ball(greens[1], 0.08, 1.1, -0.02, 0.42, 0.5, 0.35, 6, 3);
      g.matte.ball(greens[2], 0.46, 0.94, 0.03, 0.3, 0.38, 0.28, 6, 3);
      // broad tropical leaves, kept within a ~0.75 m radius of the planter so they do not pierce facades
      for (let k = 0; k < 5; k++) {
        const bx = -0.38 + k * 0.19, a = (k - 2) * 0.3 + (rnd() - 0.5) * 0.12;
        const dx = Math.sin(a), dz = Math.cos(a) * 0.42;
        const w = 0.14, L = 0.62 + rnd() * 0.18;
        const apex: V3 = [bx, 0.6, 0];
        const l: V3 = [bx + dx * L * 0.55 - dz * w, 1.2 + rnd() * 0.08, dz * L * 0.55 + dx * w];
        const r: V3 = [bx + dx * L * 0.55 + dz * w, 1.2 + rnd() * 0.08, dz * L * 0.55 - dx * w];
        const tip: V3 = [bx + dx * L, 1.54 + rnd() * 0.14, dz * L];
        const c = greens[1 + (k % 2)];
        g.matte.tri(c, apex, r, l);
        g.matte.tri(c, l, tip, r);
      }
    }
  }
  /* 3 — Litter bins with blue recycling band. */
  {
    const spots = P.place('singapore-3', { count: 8, halfW: 0.32, halfD: 0.3, offMin: 0.55, offMax: 0.88, minGap: 30, minWidth: 7, focus: P.focus });
    for (const s of spots) { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); trashBox(g, '#55605a', '#3a433f', '#2f6fb0'); }
  }
  /* 4 — Rainbow bollards. */
  {
    const cols = ['#d94f4f', '#e8a23a', '#e8d24a', '#4f9d5a', '#3f7fb5'];
    const spots = P.place('singapore-4', { count: 10, halfW: 0.2, halfD: 0.2, offMin: 0.55, offMax: 0.86, minGap: 12, minWidth: 7, focus: { ...P.focus, r: 520 } });
    spots.forEach((s, i) => {
      g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw);
      roundBollard(g, g.metal, cols[i % cols.length], 0.13, 0.92, 6, tint(cols[i % cols.length], 0.86));
    });
  }
}

/** First Street, Fort Myers: glazed pots of palms, white iron benches, café tables under market umbrellas. */
function propsRiverDistrict(g: Geo, P: PropCtx): void {
  const rnd = P.rnd, street = { walk: 4.6, maxCls: 8, minWidth: 6, maxPerRoad: 40, maxPerName: 60, require: (r: Road) => r.cls === 8 && r.cobbled === true };
  const plain = (c: string): string[] => [c, c];
  const umbrellas = [plain('#e9b32c'), plain('#2f6b52'), plain('#e9b32c'), plain('#efe8d8'), plain('#9c2f2a')];
  const cafes = P.place('river-cafe', { ...street, count: 26, halfW: 1.65, halfD: 0.85, offMin: 1.75, offMax: 2.5, minGap: 17, step: 11, focus: P.focus });
  cafes.forEach((s, i) => { const u = umbrellas[i % umbrellas.length]; cafeCluster(g, s, rnd, u, u, '#d9d5ca', ['#2b3034', '#3a3f44']); });
  const pots = ['#c9a04a', '#b5653f', '#c9a04a', '#3f6f78'];
  const palms = P.place('river-pot', { ...street, count: 40, halfW: 0.66, halfD: 0.66, offMin: 0.85, offMax: 1.0, minGap: 13, step: 8, focus: P.focus });
  palms.forEach((s, i) => { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); buildPalmPlanter(g, rnd, pots[i % pots.length], '#7a6650', true); });
  for (const s of P.place('river-bench', { ...street, count: 30, halfW: 0.92, halfD: 0.34, offMin: 0.64, offMax: 0.9, minGap: 18, step: 9, focus: P.focus })) {
    g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); benchWood(g, '#e9e8e3', '#dcdbd6');
  }
}

/** Neutral fallback set for live-fetched cities without a bespoke prop list. */
function propsGeneric(g: Geo, world: CityWorld, P: PropCtx): void {
  const rnd = P.rnd;
  if (world.raw.id === 'fort-myers') propsRiverDistrict(g, P);
  {
    const spots = P.place('generic-1', { count: 8, halfW: 0.33, halfD: 0.33, offMin: 0.55, offMax: 0.9, minGap: 30, minWidth: 7, focus: P.focus });
    for (const s of spots) { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); trashBox(g, '#3f4a46', '#2b3431'); }
  }
  {
    const spots = P.place('generic-2', { count: 8, halfW: 0.2, halfD: 0.2, offMin: 0.55, offMax: 0.86, minGap: 14, minWidth: 7, focus: { ...P.focus, r: 520 } });
    for (const s of spots) { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); roundBollard(g, g.metal, '#5b6166', 0.13, 0.9, 6, '#474c50'); }
  }
  {
    const spots = P.place('generic-3', { count: 5, halfW: 0.92, halfD: 0.34, offMin: 0.64, offMax: 0.88, minGap: 48, minWidth: 7, focus: P.focus });
    for (const s of spots) { g.setPose(s.x, SIDEWALK_Y, s.z, s.yaw); benchWood(g, '#8a6a48', '#33373a'); }
  }
}

function buildCityProps(g: Geo, world: CityWorld, cityId: string, occ: Occupancy, rnd: () => number, counts: Record<string, number>, sites: PropCtx['sites']): void {
  // world.spawnY is the world Z coordinate of the spawn point (CityWorld names its planar Y "Y").
  const focus = { x: world.spawnX, z: world.spawnY, r: 800 };
  const P: PropCtx = {
    occ, rnd, focus, counts, sites,
    place(label, o) {
      // Lee County has bins and benches along its few walkable main streets, and no bollards.
      if (cityId === 'florida' && label === 'generic-2') return [];
      const spots = placeSpots(world, occ, rnd, cityId === 'florida' ? { ...o, require: (r) => r.cls >= 4 && r.kerbs === 3 && (o.require?.(r) ?? true) } : o);
      counts[label] = spots.length;
      sites[label] = spots.map((s) => ({ x: +s.x.toFixed(1), z: +s.z.toFixed(1), yaw: +s.yaw.toFixed(3), road: s.road.name || '(unnamed)' }));
      return spots;
    },
  };
  switch (cityId) {
    case 'new-york': propsNewYork(g, world, P); break;
    case 'paris': propsParis(g, world, P); break;
    case 'london': propsLondon(g, world, P); break;
    case 'tokyo': propsTokyo(g, world, P); break;
    case 'sydney': propsSydney(g, world, P); break;
    case 'rio': propsRio(g, world, P); break;
    case 'reykjavik': propsReykjavik(g, world, P); break;
    case 'cape-town': propsCapeTown(g, world, P); break;
    case 'rome': propsRome(g, world, P); break;
    case 'singapore': propsSingapore(g, world, P); break;
    default: propsGeneric(g, world, P); break;
  }
}

/* ================================================================ Finalize ================================================================ */

function makeMesh(name: string, buf: FB, mat: THREE.Material, cast: boolean, receive: boolean): THREE.Mesh | null {
  if (!buf.n) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(buf.pos.subarray(0, buf.n), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(buf.nrm.subarray(0, buf.n), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(buf.col.subarray(0, buf.n), 3));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.castShadow = cast; mesh.receiveShadow = receive;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

function makeSignMesh(name: string, buf: SignBuf | undefined, mat: THREE.Material): THREE.Mesh | null {
  if (!buf || !buf.pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(buf.nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Soft radial falloff used by the additive lamp halos. */
function makeHaloTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const S = 64;
  const canvas = document.createElement('canvas');
  canvas.width = S; canvas.height = S;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.22, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.14)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.name = 'street-furniture-halo';
  return tex;
}

/** Instanced disc (lens) or quad (halo) mesh carrying every live lamp of the city. */
function makeLampMesh(name: string, L: LensBuf, quad: boolean, scale: number, mat: THREE.Material): THREE.InstancedMesh | null {
  const n = L.count;
  if (!n) return null;
  const geo = quad ? new THREE.PlaneGeometry(2, 2) : new THREE.CircleGeometry(1, 6);
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  mesh.name = name;
  const m = mesh.instanceMatrix.array as Float32Array;
  const col = new Float32Array(n * 3);
  const glow = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const c = Math.cos(L.yaw[i]), s = Math.sin(L.yaw[i]);
    const r = L.rad[i] * scale;
    const o = i * 16;
    m[o] = c * r; m[o + 1] = 0; m[o + 2] = -s * r; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = r; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = s * r; m[o + 9] = 0; m[o + 10] = c * r; m[o + 11] = 0;
    // Halos sit a hair in front of the lens so they never z-fight with it.
    const hz = quad ? 0.012 : 0;
    m[o + 12] = L.pos[i * 3] + hz * s; m[o + 13] = L.pos[i * 3 + 1]; m[o + 14] = L.pos[i * 3 + 2] + hz * c; m[o + 15] = 1;
    col[i * 3] = L.col[i * 3]; col[i * 3 + 1] = L.col[i * 3 + 1]; col[i * 3 + 2] = L.col[i * 3 + 2];
    glow[i * 3] = L.glow[i * 3]; glow[i * 3 + 1] = L.glow[i * 3 + 1]; glow[i * 3 + 2] = L.glow[i * 3 + 2];
  }
  mesh.instanceColor = new THREE.InstancedBufferAttribute(quad ? glow : col, 3);
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Dispose every geometry, material and atlas texture owned by a street-furniture group. */
export function disposeStreetFurniture(group: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) geos.add(mesh.geometry);
    const inst = obj as THREE.InstancedMesh;
    if (inst.isInstancedMesh) inst.dispose();
    const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
    const list = Array.isArray(m) ? m : m ? [m] : [];
    for (const mat of list) {
      mats.add(mat);
      const mm = mat as THREE.MeshStandardMaterial;
      if (mm.map) texs.add(mm.map);
      if (mm.emissiveMap) texs.add(mm.emissiveMap);
    }
  });
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
  for (const t of texs) t.dispose();
}

/** Everything the second prop module needs, handed over as values so the two files never import each other at runtime. */
export interface PropKit {
  cityId: string;
  world: CityWorld;
  g: Geo;
  occ: Occupancy;
  atlas: Atlas;
  rnd: () => number;
  lens: LensBuf;
  sigs: SigInter[];
  inters: PlannedInter[];
  cands: CrossCand[];
  focus: { x: number; z: number; r: number };
  counts: Record<string, number>;
  sites: PropCtx['sites'];
  density: number;
  decals: boolean;
  leftHand: boolean;
  poleCol: string;
  SIDEWALK_Y: number;
  C: typeof C;
  tint: typeof tint;
  clamp: typeof clamp;
  normName: typeof normName;
  hCell: typeof hCell;
  vCell: typeof vCell;
  bladeCell: typeof bladeCell;
  sidewalkWidthFor: typeof sidewalkWidthFor;
  sidewalkYFor: typeof sidewalkYFor;
  roadSurfaceY: typeof roadSurfaceY;
  canPlaceShape: typeof canPlaceShape;
  placeSpots: typeof placeSpots;
  collectStations: typeof collectStations;
  localToWorld: typeof localToWorld;
  roundBollard: typeof roundBollard;
  trashRound: typeof trashRound;
  trashBox: typeof trashBox;
  benchWood: typeof benchWood;
  umbrella: typeof umbrella;
  seatChair: typeof seatChair;
  cafeTable: typeof cafeTable;
  cafeCluster: typeof cafeCluster;
  trafficCone: typeof trafficCone;
  buildMailbox: typeof buildMailbox;
  buildHydrant: typeof buildHydrant;
  buildNewsstand: typeof buildNewsstand;
  buildBusShelter: typeof buildBusShelter;
  buildParkingSign: typeof buildParkingSign;
  buildPalmPlanter: typeof buildPalmPlanter;
}

/**
 * Build the merged street-furniture layer for a city: live traffic signals, street-name blades and a dense
 * city-specific prop layer. Deterministic for a given city + seed; ~9 draw calls.
 */
export function buildStreetFurniture(world: CityWorld, arch: CityArchStyle, opts: StreetFurnitureOptions = {}): { group: THREE.Group; signals: SignalController } {
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  const cityId = styleId(world.raw.id) || 'generic';
  const shadows = opts.shadows !== false;
  const seed = (opts.seed ?? hashStr(cityId || 'worlddrive')) >>> 0;
  const rnd = makeRng(seed ^ 0x9e3779b9);
  const maxPoles = Math.max(0, Math.min(340, Math.floor(opts.maxSignals ?? 260)));
  // Signal pole tint: known city palette, else follow the city's lamp character (classic cast iron / modern grey / cobra).
  const poleCol = POLE_COLORS[cityId] || (arch.lamp === 'classic' ? '#2c3330' : arch.lamp === 'modern' ? '#474d51' : POLE_COLORS.generic);
  const style = signalStyleFor(cityId);

  const atlas = new Atlas();
  const occ = new Occupancy();
  const timings: Record<string, number> = {};
  const mark = (k: string) => { timings[k] = Math.round((typeof performance !== 'undefined' ? performance.now() : 0) - t0); };
  // Reserve existing street-tree trunks so pavement props and signal poles keep clear of them.
  for (const trees of [world.trees, opts.streetTrees ?? []]) for (let i = 0; i + 1 < trees.length; i += 2) {
    const tx = trees[i], tz = trees[i + 1];
    if (Number.isFinite(tx) && Number.isFinite(tz) && tx * tx + tz * tz < (world.contentRadius - 8) ** 2) occ.add(tx, tz, 0.42);
  }
  if (opts.props !== false) reserveLamps(world, occ);

  /* 1 — signals & street blades (also reserves blade cells in the atlas first). */
  const L = new LensBuf();
  const sigs: SigInter[] = [];
  let inters: PlannedInter[] = [];
  let cands: CrossCand[] = [];
  mark('reserved');
  if (opts.signals !== false && maxPoles >= 2) {
    cands = findCrossCandidates(world);
    mark('candidates');
    inters = planSignals(world, atlas, cityId, maxPoles, rnd, occ, style, cands);
    mark('planned');
  }

  /* 2 — city-specific props: register their sign cells, then emit geometry. */
  const g = new Geo(atlas);
  g.world();
  for (const it of inters) emitSignalIntersection(g, it, style, poleCol, L, sigs);
  mark('signals');
  const propCounts: Record<string, number> = {};
  const propSites: PropCtx['sites'] = {};
  const focus = { x: world.spawnX, z: world.spawnY, r: 800 };
  if (opts.props !== false) buildCityProps(g, world, cityId, occ, rnd, propCounts, propSites);
  mark('heroProps');

  /* 2b — dense filler props, junction signage and ground decals. */
  if (opts.props !== false) {
    const kit: PropKit = {
      cityId, world, g, occ, atlas, rnd, lens: L, sigs, inters, cands, focus,
      counts: propCounts, sites: propSites,
      density: opts.density ?? 1, decals: opts.decals !== false,
      leftHand: LEFT_HAND_CITIES.has(cityId), poleCol, SIDEWALK_Y,
      C, tint, clamp, normName, hCell, vCell, bladeCell,
      sidewalkWidthFor, sidewalkYFor, roadSurfaceY, canPlaceShape, placeSpots, collectStations, localToWorld,
      roundBollard, trashRound, trashBox, benchWood, umbrella, seatChair, cafeTable, cafeCluster, trafficCone,
      buildMailbox, buildHydrant, buildNewsstand, buildBusShelter, buildParkingSign, buildPalmPlanter,
    };
    buildStreetProps2(kit);
    Object.assign(timings, (kit as unknown as { timings?: Record<string, number> }).timings || {});
    mark('props2');
  }

  /* 3 — atlas textures + merged meshes. */
  const textures = atlas.buildTextures();
  mark('atlas');
  timings.atlasPaint = Math.round(atlas.paintMs);
  timings.atlasTotal = Math.round(atlas.totalMs);
  const group = new THREE.Group();
  group.name = 'street-furniture';

  const metalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.5, envMapIntensity: 0.85 });
  const matteMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.87, metalness: 0.0, envMapIntensity: 0.4, side: THREE.DoubleSide });
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: true });
  const steamMat = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true, transparent: true, opacity: 0.27, depthWrite: false, side: THREE.DoubleSide, fog: true });

  const meshes: (THREE.Mesh | null)[] = [
    makeMesh('furniture-metal', g.metal, metalMat, shadows, true),
    makeMesh('furniture-matte', g.matte, matteMat, shadows, true),
    makeMesh('furniture-glow', g.glow, glowMat, false, false),
    makeMesh('furniture-steam', g.steam, steamMat, false, false),
  ];
  const pageMats: THREE.Material[] = [];
  const pageTexs: THREE.Texture[] = [];
  for (let p = 0; p < textures.length; p++) {
    const tex = textures[p];
    if (!tex) continue;
    const signMat = new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.58, metalness: 0.04, envMapIntensity: 0.45, alphaTest: 0.4,
      emissive: new THREE.Color('#ffffff'), emissiveMap: tex, emissiveIntensity: 0.26,
    });
    const signLitMat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.22, 1.22, 1.22), fog: true, toneMapped: false, alphaTest: 0.4 });
    const decalMat = new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.78, metalness: 0.05, envMapIntensity: 0.3, alphaTest: 0.4,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    pageMats.push(signMat, signLitMat, decalMat);
    pageTexs.push(tex);
    meshes.push(makeSignMesh(`furniture-signs${p ? p + 1 : ''}`, g.signs[p], signMat));
    meshes.push(makeSignMesh(`furniture-signs-lit${p ? p + 1 : ''}`, g.signsLit[p], signLitMat));
    meshes.push(makeSignMesh(`furniture-decals${p ? p + 1 : ''}`, g.decals[p], decalMat));
  }

  // Live lamps: instanced discs for the lenses, additive quads for the glow.
  const lensMat = new THREE.MeshBasicMaterial({ toneMapped: false, fog: true });
  const haloTex = makeHaloTexture();
  const haloMat = new THREE.MeshBasicMaterial({
    map: haloTex, toneMapped: false, fog: false, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const lensMesh = makeLampMesh('furniture-lenses', L, false, 1, lensMat);
  const haloMesh = haloTex ? makeLampMesh('furniture-lamp-glow', L, true, 2.7, haloMat) : null;

  const used = new Set<THREE.Material>();
  const addMesh = (m: THREE.Mesh | null, order = 0) => {
    if (!m) return;
    m.updateMatrix();
    m.matrixAutoUpdate = false;
    m.renderOrder = order;
    group.add(m);
    used.add(m.material as THREE.Material);
  };
  for (const m of meshes) addMesh(m, m && m.name === 'furniture-steam' ? 1 : 0);
  addMesh(lensMesh, 0);
  addMesh(haloMesh, 2);

  for (const mat of [metalMat, matteMat, glowMat, steamMat, lensMat, haloMat, ...pageMats]) {
    if (!used.has(mat)) mat.dispose();
  }
  if (!haloTex || !used.has(haloMat)) haloTex?.dispose();
  const texUsed = new Set<THREE.Texture>();
  for (const mat of used) {
    const mm = mat as THREE.MeshStandardMaterial;
    if (mm.map) texUsed.add(mm.map);
    if (mm.emissiveMap) texUsed.add(mm.emissiveMap);
  }
  for (const t of [...pageTexs, ...(haloTex ? [haloTex] : [])]) if (!texUsed.has(t)) t.dispose();

  const signals: SignalController = sigs.length
    ? new SignalControllerImpl(sigs, lensMesh, haloMesh)
    : NULL_SIGNALS;
  signals.update(0);

  group.userData.dispose = () => disposeStreetFurniture(group);
  group.userData.signalController = signals;
  group.userData.stats = {    intersections: inters.length,
    signals: inters.reduce((n, it) => n + it.poles.length, 0),
    drawCalls: group.children.length,
    triangles: g.tris + (lensMesh ? L.count * 6 : 0) + (haloMesh ? L.count * 2 : 0),
    atlasCells: atlas.count,
    atlasPages: textures.length,
    lenses: L.count,
    buildMs: Math.round((typeof performance !== 'undefined' ? performance.now() : 0) - t0),
    timings,
    props: propCounts,
    propSites,
    signalSites: inters.map((it) => ({
      x: Math.round(it.cand.x), z: Math.round(it.cand.z),
      a: it.cand.nameA, b: it.cand.nameB, poles: it.poles.length,
    })),
  };
  // The returned object *is* the group (so legacy `group.add(furniture)` call sites keep working) and also
  // destructures as `{ group, signals }` for the new API.
  const out = group as unknown as { group: THREE.Group; signals: SignalController };
  out.group = group;
  out.signals = signals;
  return out;
}
