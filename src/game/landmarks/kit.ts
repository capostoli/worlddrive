import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getProcTextures } from '../procTextures';
import { hookFacadeShader, lampLightChunk, LAMP_FRAG_PARS, type FacadeUniformSet } from '../facadeShader';

/* ================================================================
 *  Landmark kit — a tiny merged-geometry scene builder.
 *
 *  Every landmark model in WorldDrive is built from a handful of
 *  primitives into FIVE city-wide material buckets (matte, metal,
 *  gloss, glass, emissive) plus page(s) of a canvas sign atlas.
 *  The whole 50-landmark layer therefore costs ~6 draw calls per
 *  city instead of 200+.
 * ================================================================ */

export type Mat = 'matte' | 'metal' | 'gloss' | 'glass' | 'shell' | 'emissive';
export type ColorIn = string | [number, number, number] | THREE.Color;
export type V3 = [number, number, number];
export type V2 = [number, number];

export interface SignStyle {
  bg?: string;
  bg2?: string;
  fg?: string;
  accent?: string;
  sub?: string;
  label?: string;
  pattern?: 'glow' | 'stripes' | 'dots' | 'waves' | 'sunburst' | 'grid' | 'city';
  font?: 'sans' | 'display' | 'serif' | 'mono';
  italic?: boolean;
  weight?: number;
  border?: boolean;
  vertical?: boolean;
  /** Optional custom canvas painter (runs after background, before text). */
  art?: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

export interface LandmarkCtx {
  /** World-space anchor (local kit coordinates are relative to this). */
  x: number;
  y: number;
  /** Rotation applied to the whole landmark (radians, around Y). Local +Z faces south at yaw 0; +X east. */
  yaw: number;
  city: string;
  id: string;
  name: string;
}

export interface ClearZone {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

const _c = new THREE.Color();
function rgbOf(c: ColorIn): [number, number, number] {
  if (typeof c === 'string') { _c.set(c); return [_c.r, _c.g, _c.b]; }
  if (Array.isArray(c)) return c;
  return [c.r, c.g, c.b];
}
function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed: number): () => number {
  let s = (seed | 0) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return ((s >>> 8) & 0xffffff) / 0x1000000; };
}

interface BucketBuf { pos: number[]; nrm: number[]; col: number[]; }
interface SignQuad { led?: number; corners: V3[]; key: string; }

const BUCKET_SCALE: Record<Mat, number> = { matte: 1, metal: 1, gloss: 1, glass: 1, shell: 1, emissive: 2.6 };
const MAX_SIGN_CELLS = 64;
const ATLAS_GRID = 8;
const ATLAS_SIZE = 2048;
const CELL = ATLAS_SIZE / ATLAS_GRID;

export class LandmarkBatch {
  readonly city: string;
  readonly zones: ClearZone[] = [];
  private originX = 0;
  private originZ = 0;
  private yaw = 0;
  private cosY = 1;
  private sinY = 0;
  private readonly bufs: Record<Mat, BucketBuf> = {
    matte: { pos: [], nrm: [], col: [] },
    metal: { pos: [], nrm: [], col: [] },
    gloss: { pos: [], nrm: [], col: [] },
    glass: { pos: [], nrm: [], col: [] },
    /** Smooth glazed ceramic (Opera House shells): no masonry texture. */
    shell: { pos: [], nrm: [], col: [] },
    emissive: { pos: [], nrm: [], col: [] },
  };
  /** Palms requested by the models, in world metres: x, z, height. */
  readonly palms: [number, number, number][] = [];
  private readonly signQuads: SignQuad[] = [];
  private readonly signDesigns = new Map<string, { text: string; style: SignStyle }>();
  private triCount = 0;
  /** Wall panels shaded by the city facade shader (interior-mapped windows, shopfronts). */
  private readonly facadeBuf = { pos: [] as number[], nrm: [] as number[], col: [] as number[], fac: [] as number[], bld: [] as number[], tan: [] as number[], aux: [] as number[] };
  /** Colour of the last large masonry surface drawn; the default wall colour for window panels that do not name one. */
  private lastWall: [number, number, number] = [0.72, 0.69, 0.63];
  private emissiveMat: THREE.MeshBasicMaterial | null = null;

  constructor(city: string) {
    this.city = city;
  }

  /** Start feeding one landmark: coordinates passed to primitives are local to (x,z) and rotated by yaw. */
  /** Fit the authored frontage to the width of its surveyed footprint. */
  frontageScale = 1;

  begin(x: number, y: number, yaw: number): LandmarkCtx {
    this.frontageScale = 1;
    this.originX = x; this.originZ = y; this.yaw = yaw;
    this.cosY = Math.cos(yaw); this.sinY = Math.sin(yaw);
    return { x, y, yaw, city: this.city, id: '', name: '' };
  }

  /** Reserve an elliptical area of generic OSM buildings to hide under this bespoke model. */
  clear(x: number, y: number, rx: number, ry = rx): void {
    this.zones.push({ x, y, rx, ry });
  }

  palmAt(x: number, z: number, h: number): void {
    const [wx, , wz] = this.toWorld(x, 0, z);
    this.palms.push([wx, wz, h]);
  }

  /* ----------------------------- transforms ----------------------------- */

  private toWorld(lx: number, ly: number, lz: number): V3 {
    lx *= this.frontageScale;
    return [
      this.originX + lx * this.cosY + lz * this.sinY,
      ly,
      this.originZ - lx * this.sinY + lz * this.cosY,
    ];
  }

  private nrmWorld(nx: number, ny: number, nz: number): V3 {
    if (this.frontageScale !== 1) {
      nx /= this.frontageScale;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
    }
    return [nx * this.cosY + nz * this.sinY, ny, -nx * this.sinY + nz * this.cosY];
  }

  /** Rotate a local point around its own Y axis (rot: 0 faces +Z; +PI/2 faces +X). */
  private rp(x: number, z: number, rot: number): [number, number] {
    if (!rot) return [x, z];
    const c = Math.cos(rot), s = Math.sin(rot);
    return [x * c + z * s, -x * s + z * c];
  }
  /** Rotate a local direction/normal around Y. */
  private rn(nx: number, nz: number, rot: number): [number, number] {
    if (!rot) return [nx, nz];
    const c = Math.cos(rot), s = Math.sin(rot);
    return [nx * c + nz * s, -nx * s + nz * c];
  }
  private h2(nx: number, nz: number, rot = 0): V3 { const [x, z] = this.rn(nx, nz, rot); return [x, 0, z]; }

  private pushTri(mat: Mat, col: [number, number, number], a: V3, b: V3, c: V3, hint?: V3, normals?: [V3, V3, V3]): void {
    // Orient the triangle to agree with the hint normal (if provided) in local space.
    if (hint) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      if (cx * hint[0] + cy * hint[1] + cz * hint[2] < 0) {
        const t = b; b = c; c = t;
        if (normals) { const n = normals[1]; normals[1] = normals[2]; normals[2] = n; }
      }
    }
    const buf = this.bufs[mat];
    const s = BUCKET_SCALE[mat];
    let nrm: V3[];
    if (normals) {
      nrm = normals;
    } else {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      nrm = [[nx, ny, nz], [nx, ny, nz], [nx, ny, nz]];
    }
    const pts = [a, b, c];
    for (let i = 0; i < 3; i++) {
      const w = this.toWorld(pts[i][0], pts[i][1], pts[i][2]);
      const wn = this.nrmWorld(nrm[i][0], nrm[i][1], nrm[i][2]);
      buf.pos.push(w[0], w[1], w[2]);
      buf.nrm.push(wn[0], wn[1], wn[2]);
      buf.col.push(col[0] * s, col[1] * s, col[2] * s);
    }
    this.triCount++;
  }

  private pushQuad(mat: Mat, col: [number, number, number], a: V3, b: V3, c: V3, d: V3, hint?: V3, norms?: [V3, V3, V3, V3]): void {
    if (norms) {
      this.pushTri(mat, col, a, b, c, hint, [norms[0], norms[1], norms[2]]);
      this.pushTri(mat, col, a, c, d, hint, [norms[0], norms[2], norms[3]]);
    } else {
      this.pushTri(mat, col, a, b, c, hint);
      this.pushTri(mat, col, a, c, d, hint);
    }
  }

  /* ----------------------------- primitives ----------------------------- */

  /** Box with bottom centre at (x, y0, z). rot rotates around the box's own centre. */
  box(mat: Mat, color: ColorIn, x: number, y0: number, z: number, w: number, h: number, d: number, rot = 0, opts: { top?: boolean; bottom?: boolean } = {}): void {
    const col = rgbOf(color);
    if ((mat === 'matte' || mat === 'gloss') && Math.max(w * h, d * h, w * d) >= 40) this.lastWall = col;
    const hw = w / 2, hd = d / 2;
    const corners: V2[] = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([px, pz]) => this.rp(px, pz, rot));
    const bot = corners.map(([px, pz]) => [x + px, y0, z + pz] as V3);
    const top = corners.map(([px, pz]) => [x + px, y0 + h, z + pz] as V3);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      // Outward normal from edge midpoint relative to centre.
      const mx = (corners[i][0] + corners[j][0]) / 2, mz = (corners[i][1] + corners[j][1]) / 2;
      const [nx, nz] = this.rn(mx, mz, rot);
      const hint: V3 = [nx, 0, nz];
      this.pushQuad(mat, col, bot[i], bot[j], top[j], top[i], hint);
    }
    if (opts.top !== false) this.pushQuad(mat, col, top[0], top[1], top[2], top[3], [0, 1, 0]);
    if (opts.bottom) this.pushQuad(mat, col, bot[0], bot[1], bot[2], bot[3], [0, -1, 0]);
  }

  /** Vertical cylinder / truncated cone from y0 to y0+h. */
  cyl(mat: Mat, color: ColorIn, x: number, z: number, rb: number, rt: number, y0: number, h: number, seg = 12, opts: { rot?: number; cap?: boolean; bottom?: boolean; sx?: number; sz?: number } = {}): void {
    const col = rgbOf(color);
    const rot = opts.rot ?? 0, sx = opts.sx ?? 1, sz = opts.sz ?? 1, n = Math.max(3, seg | 0);
    const ringB: V3[] = [], ringT: V3[] = [], ringN: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const [px, pz] = this.rp(Math.cos(a) * sx, Math.sin(a) * sz, rot);
      ringB.push([x + px * rb, y0, z + pz * rb]);
      ringT.push([x + px * rt, y0 + h, z + pz * rt]);
      const [nx, nz] = this.rn(Math.cos(a), Math.sin(a), rot);
      ringN.push([nx, nz]);
    }
    for (let i = 0; i < n; i++) {
      const hint: V3 = [(ringN[i][0] + ringN[i + 1][0]) / 2, 0, (ringN[i][1] + ringN[i + 1][1]) / 2];
      this.pushQuad(mat, col, ringB[i], ringB[i + 1], ringT[i + 1], ringT[i], hint);
    }
    if (opts.cap !== false && rt > 0.001) {
      const topCentre: V3 = [x, y0 + h, z];
      const topHint: V3 = [0, 1, 0];
      for (let i = 0; i < n; i++) this.pushTri(mat, col, topCentre, ringT[i], ringT[i + 1], topHint);
    }
    if (opts.bottom) {
      const botCentre: V3 = [x, y0, z];
      for (let i = 0; i < n; i++) this.pushTri(mat, col, botCentre, ringB[i], ringB[i + 1], [0, -1, 0]);
    }
  }

  cone(mat: Mat, color: ColorIn, x: number, z: number, r: number, y0: number, h: number, seg = 12, opts: { rot?: number } = {}): void {
    this.cyl(mat, color, x, z, r, 0, y0, h, seg, { rot: opts.rot, cap: false });
  }

  /** Ellipsoid (sphere when rx=ry=rz). Great for domes, globes, statues and decorative finials. */
  sphere(mat: Mat, color: ColorIn, x: number, y: number, z: number, rx: number, ry: number, rz: number, seg = 12, rings = 8): void {
    const col = rgbOf(color);
    const n = Math.max(4, seg | 0), m = Math.max(2, rings | 0);
    const P = (i: number, j: number): V3 => {
      const th = (i / n) * Math.PI * 2, ph = (j / m) * Math.PI;
      return [x + Math.sin(ph) * Math.cos(th) * rx, y + Math.cos(ph) * ry, z + Math.sin(ph) * Math.sin(th) * rz];
    };
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < n; i++) {
        const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
        const hi: V3 = [(a[0] + c[0]) / 2 - x, ((a[1] + c[1]) / 2 - y) * (rx / Math.max(0.001, ry)), (a[2] + c[2]) / 2 - z];
        // Skip the zero-area triangles that collapse onto the two poles.
        if (j > 0) this.pushTri(mat, col, a, b, c, hi);
        if (j < m - 1) this.pushTri(mat, col, a, c, d, hi);
      }
    }
  }

  /** Smooth-shaded sphere (for polished domes / globes). */
  smoothSphere(mat: Mat, color: ColorIn, x: number, y: number, z: number, rx: number, ry: number, rz: number, seg = 16, rings = 10): void {
    const col = rgbOf(color);
    const n = Math.max(4, seg | 0), m = Math.max(2, rings | 0);
    const P = (i: number, j: number): V3 => {
      const th = (i / n) * Math.PI * 2, ph = (j / m) * Math.PI;
      return [x + Math.sin(ph) * Math.cos(th) * rx, y + Math.cos(ph) * ry, z + Math.sin(ph) * Math.sin(th) * rz];
    };
    const N = (i: number, j: number): V3 => {
      const th = (i / n) * Math.PI * 2, ph = (j / m) * Math.PI;
      const nx = Math.sin(ph) * Math.cos(th) / Math.max(0.001, rx), ny = Math.cos(ph) / Math.max(0.001, ry), nz = Math.sin(ph) * Math.sin(th) / Math.max(0.001, rz);
      const l = Math.hypot(nx, ny, nz) || 1;
      return [nx / l, ny / l, nz / l];
    };
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < n; i++) {
        const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
        const na = N(i, j), nb = N(i + 1, j), nc = N(i + 1, j + 1), nd = N(i, j + 1);
        // Skip degenerate pole triangles at both ends.
        if (j > 0) this.pushTri(mat, col, a, b, c, undefined, [na, nb, nc]);
        if (j < m - 1) this.pushTri(mat, col, a, c, d, undefined, [na, nc, nd]);
      }
    }
  }

  /** Four-sided pyramid roof with apex at (x, y0+h, z). */
  pyramid(mat: Mat, color: ColorIn, x: number, y0: number, z: number, w: number, h: number, d: number, rot = 0, opts: { topY?: number; capColor?: ColorIn } = {}): void {
    const col = rgbOf(color);
    const hw = w / 2, hd = d / 2;
    const base: V3[] = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([px, pz]) => {
      const [qx, qz] = this.rp(px, pz, rot);
      return [x + qx, y0, z + qz] as V3;
    });
    const apexY = y0 + h;
    const [ax, az] = this.rp(0, 0, rot);
    const apex: V3 = [x + ax, apexY, z + az];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const [nx, nz] = this.rn((base[i][0] + base[j][0]) / 2 - x, (base[i][2] + base[j][2]) / 2 - z, rot);
      this.pushTri(mat, col, base[i], base[j], apex, [nx, 0.4, nz]);
    }
    if (opts.topY !== undefined) {
      const topY = opts.topY;
      const tipCol = opts.capColor ? rgbOf(opts.capColor) : col;
      this.box(mat, tipCol, x, apexY, z, 0.25, topY - apexY, 0.25, rot);
    }
  }

  /** Hip roof: a rectangular base rising to a ridge (longer axis) at y0+h. */
  hipRoof(mat: Mat, color: ColorIn, x: number, y0: number, z: number, w: number, h: number, d: number, rot = 0, ridgeFrac = 0.55): void {
    const col = rgbOf(color);
    const hw = w / 2, hd = d / 2, alongX = w >= d;
    const ridgeHalf = (alongX ? w : d) * 0.5 * ridgeFrac;
    // local base corners and ridge endpoints (in unrotated space)
    const B: V2[] = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    const R0: V3 = alongX ? [-ridgeHalf, y0 + h, 0] : [0, y0 + h, -ridgeHalf];
    const R1: V3 = alongX ? [ridgeHalf, y0 + h, 0] : [0, y0 + h, ridgeHalf];
    const rp3 = (p: V3): V3 => { const [qx, qz] = this.rp(p[0], p[2], rot); return [x + qx, p[1], z + qz]; };
    const base = B.map(([px, pz]) => rp3([px, y0, pz]));
    const r0 = rp3(R0), r1 = rp3(R1);
    if (alongX) {
      this.pushQuad(mat, col, base[0], base[1], r1, r0, this.h2(0, -1, rot));
      this.pushQuad(mat, col, base[2], base[3], r0, r1, this.h2(0, 1, rot));
      this.pushTri(mat, col, base[1], base[2], r1, this.h2(1, 0, rot));
      this.pushTri(mat, col, base[3], base[0], r0, this.h2(-1, 0, rot));
    } else {
      this.pushQuad(mat, col, base[1], base[2], r1, r0, this.h2(1, 0, rot));
      this.pushQuad(mat, col, base[3], base[0], r0, r1, this.h2(-1, 0, rot));
      this.pushTri(mat, col, base[2], base[3], r1, this.h2(0, 1, rot));
      this.pushTri(mat, col, base[0], base[1], r0, this.h2(0, -1, rot));
    }
  }

  /** Gable roof with ridge running along local Z. Ridge height = y0+h. */
  gable(mat: Mat, color: ColorIn, x: number, y0: number, z: number, w: number, h: number, d: number, rot = 0): void {
    const col = rgbOf(color);
    const hw = w / 2, hd = d / 2;
    const rp3 = (px: number, py: number, pz: number): V3 => { const [qx, qz] = this.rp(px, pz, rot); return [x + qx, py, z + qz]; };
    const a = rp3(-hw, y0, -hd), b = rp3(hw, y0, -hd), c = rp3(hw, y0, hd), d0 = rp3(-hw, y0, hd);
    const r0 = rp3(0, y0 + h, -hd), r1 = rp3(0, y0 + h, hd);
    const nR = this.rn(1, 0, rot), nL = this.rn(-1, 0, rot);
    this.pushTri(mat, col, a, b, r0, this.h2(0, -1, rot));
    this.pushTri(mat, col, d0, c, r1, this.h2(0, 1, rot));
    this.pushQuad(mat, col, b, c, r1, r0, [nR[0], 0.5, nR[1]]);
    this.pushQuad(mat, col, d0, a, r0, r1, [nL[0], 0.5, nL[1]]);
  }

  /** Extrude any simple polygon footprint ([x,z] rings, local coords). */
  extrude(mat: Mat, color: ColorIn, pts: V2[], y0: number, h: number, opts: { rot?: number; capTop?: boolean; capBottom?: boolean } = {}): void {
    const col = rgbOf(color);
    const rot = opts.rot ?? 0;
    if (pts.length < 3) return;
    const rotated = pts.map(([px, pz]) => this.rp(px, pz, rot));
    const contour = rotated.map(([px, pz]) => new THREE.Vector2(px, pz));
    let faces: number[][] = [];
    try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch { faces = []; }
    const topPts = rotated.map(([px, pz]) => [px, y0 + h, pz] as V3);
    const botPts = rotated.map(([px, pz]) => [px, y0, pz] as V3);
    if (opts.capTop !== false) for (const f of faces) this.pushTri(mat, col, topPts[f[0]], topPts[f[1]], topPts[f[2]], [0, 1, 0]);
    if (opts.capBottom) for (const f of faces) this.pushTri(mat, col, botPts[f[0]], botPts[f[1]], botPts[f[2]], [0, -1, 0]);
    // Side walls. For small/non-convex polygons, edge outward determined from signed area orientation.
    let area = 0;
    for (let i = 0; i < rotated.length; i++) { const a = rotated[i], b = rotated[(i + 1) % rotated.length]; area += a[0] * b[1] - b[0] * a[1]; }
    const sgn = area >= 0 ? 1 : -1;
    for (let i = 0; i < rotated.length; i++) {
      const j = (i + 1) % rotated.length;
      const ax = rotated[i][0], az = rotated[i][1], bx = rotated[j][0], bz = rotated[j][1];
      const ex = bx - ax, ez = bz - az;
      const len = Math.hypot(ex, ez) || 1;
      // In x-z plane with +z south: for positive signed area (clockwise when viewed from above?) normal (ez, -ex) points outside.
      const nx = (ez / len) * sgn, nz = (-ex / len) * sgn;
      this.pushQuad(mat, col, botPts[i], botPts[j], topPts[j], topPts[i], [nx, 0, nz]);
    }
  }

  /** Cylinder connecting two arbitrary points (bridge cables, wheel spokes, statues, masts). */
  tube(mat: Mat, color: ColorIn, a: V3, b: V3, r: number, seg = 6, rEnd?: number): void {
    const col = rgbOf(color);
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return;
    const ux = dx / len, uy = dy / len, uz = dz / len;
    // basis perpendicular to axis
    let px = 0, py = 1, pz = 0;
    if (Math.abs(uy) > 0.92) { px = 1; py = 0; pz = 0; }
    let bx = uy * pz - uz * py, by = uz * px - ux * pz, bz = ux * py - uy * px;
    let bl = Math.hypot(bx, by, bz) || 1; bx /= bl; by /= bl; bz /= bl;
    let cx = uy * bz - uz * by, cy = uz * bx - ux * bz, cz = ux * by - uy * bx;
    const cl = Math.hypot(cx, cy, cz) || 1; cx /= cl; cy /= cl; cz /= cl;
    const n = Math.max(3, seg | 0), r2 = rEnd ?? r;
    const ringA: V3[] = [], ringB: V3[] = [], nrm: V3[] = [];
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * Math.PI * 2, co = Math.cos(t), si = Math.sin(t);
      const nx = bx * co + cx * si, ny = by * co + cy * si, nz = bz * co + cz * si;
      ringA.push([a[0] + nx * r, a[1] + ny * r, a[2] + nz * r]);
      ringB.push([b[0] + nx * r2, b[1] + ny * r2, b[2] + nz * r2]);
      nrm.push([nx, ny, nz]);
    }
    for (let i = 0; i < n; i++) {
      const hint: V3 = [(nrm[i][0] + nrm[i + 1][0]) / 2, (nrm[i][1] + nrm[i + 1][1]) / 2, (nrm[i][2] + nrm[i + 1][2]) / 2];
      this.pushQuad(mat, col, ringA[i], ringA[i + 1], ringB[i + 1], ringB[i], hint);
    }
    // bevel/round caps: tiny top fan keeps ends from looking hollow at close range
    for (const [ring, centre, flip] of [[ringB, b, 1], [ringA, a, -1]] as [V3[], V3, number][]) {
      const capCentre: V3 = [centre[0] + ux * 0.02 * flip, centre[1] + uy * 0.02 * flip, centre[2] + uz * 0.02 * flip];
      for (let i = 0; i < n; i++) this.pushTri(mat, col, capCentre, ring[i], ring[i + 1], [ux * flip, uy * flip, uz * flip]);
    }
  }

  /** Wall with a round-arched opening, centered at (x, z), facing +Z when rot=0. */
  archWall(mat: Mat, color: ColorIn, x: number, y0: number, z: number, span: number, wallH: number, depth: number, rot = 0, opts: { side?: number; top?: number } = {}): void {
    const col = rgbOf(color);
    const side = opts.side ?? span * 0.28;
    const totalW = span + side * 2;
    const topBand = opts.top ?? Math.max(0.45, wallH * 0.16);
    const radius = span / 2;
    const maxRadius = Math.max(0.2, Math.min(radius, wallH - topBand - 0.15));
    const springY = Math.max(maxRadius + 0.05, wallH - topBand - maxRadius);
    const shape = new THREE.Shape();
    shape.moveTo(-totalW / 2, 0); shape.lineTo(totalW / 2, 0); shape.lineTo(totalW / 2, wallH); shape.lineTo(-totalW / 2, wallH); shape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-maxRadius, 0.03);
    hole.lineTo(-maxRadius, springY);
    hole.absarc(0, springY, maxRadius, Math.PI, 0, true);
    hole.lineTo(maxRadius, 0.03);
    hole.closePath();
    shape.holes.push(hole);
    let geo: THREE.ExtrudeGeometry;
    try { geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 10, steps: 1 }); } catch { return; }
    geo.translate(0, 0, -depth / 2);
    const pos = geo.getAttribute('position');
    const nrm = geo.getAttribute('normal');
    if (!nrm) geo.computeVertexNormals();
    const norm = geo.getAttribute('normal');
    for (let i = 0; i < pos.count; i += 3) {
      const pts: V3[] = [];
      for (let k = 0; k < 3; k++) {
        const lx = pos.getX(i + k), ly = pos.getY(i + k) + y0, lz = pos.getZ(i + k);
        const [qx, qz] = this.rp(lx, lz, rot);
        pts.push([x + qx, ly, z + qz]);
      }
      const nn: V3[] = [];
      for (let k = 0; k < 3; k++) {
        const nx0 = norm.getX(i + k), ny0 = norm.getY(i + k), nz0 = norm.getZ(i + k);
        const [nx, nz] = this.rn(nx0, nz0, rot);
        nn.push([nx, ny0, nz]);
      }
      // Push with normals; orient using the first vertex normal as hint.
      this.pushTriNormal(mat, col, pts[0], pts[1], pts[2], nn[0], nn[1], nn[2]);
    }
    geo.dispose();
  }

  private pushTriNormal(mat: Mat, col: [number, number, number], a: V3, b: V3, c: V3, na: V3, nb: V3, nc: V3): void {
    const buf = this.bufs[mat];
    const s = BUCKET_SCALE[mat];
    const pts = [a, b, c], ns = [na, nb, nc];
    // Orient by averaged vertex normals (local space).
    const hx = na[0] + nb[0] + nc[0], hy = na[1] + nb[1] + nc[1], hz = na[2] + nb[2] + nc[2];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const order = cx * hx + cy * hy + cz * hz >= 0 ? [0, 1, 2] : [0, 2, 1];
    for (const k of order) {
      const w = this.toWorld(pts[k][0], pts[k][1], pts[k][2]);
      const wn = this.nrmWorld(ns[k][0], ns[k][1], ns[k][2]);
      buf.pos.push(w[0], w[1], w[2]);
      buf.nrm.push(wn[0], wn[1], wn[2]);
      buf.col.push(col[0] * s, col[1] * s, col[2] * s);
    }
    this.triCount++;
  }

  /** Flat rectangle facing +Z when rot=0, rotated around its own centre. */
  plane(mat: Mat, color: ColorIn, cx: number, cy: number, cz: number, w: number, h: number, rot = 0, offset = 0): void {
    const col = rgbOf(color);
    const hw = w / 2, hh = h / 2;
    const corners: V3[] = [[-hw, -hh, offset], [hw, -hh, offset], [hw, hh, offset], [-hw, hh, offset]].map(([px, py, pz]) => {
      const [qx, qz] = this.rp(px, pz, rot);
      return [cx + qx, cy + py, cz + qz] as V3;
    });
    const [nx, nz] = this.rn(0, 1, rot);
    this.pushQuad(mat, col, corners[0], corners[1], corners[2], corners[3], [nx, 0, nz]);
  }

  /** Triangle with local vertices (front face chosen from hint). */
  tri(mat: Mat, color: ColorIn, a: V3, b: V3, c: V3, hint: V3 = [0, 0, 1]): void {
    this.pushTri(mat, rgbOf(color), a, b, c, hint);
  }
  /** Quad with local vertices a,b,c,d in winding order; hint is the desired front normal. */
  quad(mat: Mat, color: ColorIn, a: V3, b: V3, c: V3, d: V3, hint: V3 = [0, 0, 1]): void {
    this.pushQuad(mat, rgbOf(color), a, b, c, d, hint);
  }

  /** Brightness of the emissive bucket (lit windows, lanterns, lamps): dim by day, full at night. */
  setGlow(k: number): void { if (this.emissiveMat) this.emissiveMat.color.setScalar(k); }

  /** Remember the wall colour that window panels should match (call after drawing the wall, before windows()). */
  wall(color: ColorIn): void { this.lastWall = rgbOf(color); }

  /**
   * A wall panel shaded by the city facade shader: interior-mapped rooms behind real window openings with
   * reveals, sills and lit rooms at night. (cx,cy,cz) is the panel centre, rot=0 faces +Z. Two triangles.
   * style: 0 stone, 1 brick, 2 glass curtain wall, 3 ribbon office, 4 stucco, 5 tile, 7 dark brick, 8 piers.
   */
  facade(cx: number, cy: number, cz: number, w: number, h: number, rot: number, o: {
    cols: number; rows: number; wall?: ColorIn; style?: number; gH?: number; pad?: number; hFrac?: number; seed?: number; offset?: number;
  }): void {
    const col = rgbOf(o.wall ?? this.lastWall);
    const off = o.offset ?? 0.05;
    const hw = w / 2, hh = h / 2;
    const [nx, nz] = this.rn(0, 1, rot);
    const [tx, tz] = this.rn(1, 0, rot);
    const cols = Math.max(1, Math.round(o.cols)), rows = Math.max(1, Math.round(o.rows));
    const pad = o.pad ?? 0.18;
    const seed = (((o.seed ?? hashStr(`${this.city}:${Math.round(cx * 3)}:${Math.round(cy * 3)}:${Math.round(cz * 3)}:${Math.round(rot * 10)}`)) % 1024) + 1024) % 1024;
    const aux0 = Math.max(0.05, 1 - 2 * pad);
    const aux1 = o.hFrac ?? Math.max(0.2, Math.min(0.79, (1 - 2 * pad) * 0.9));
    const gH = o.gH ?? 0;
    const bay = w / cols, fH = h / rows;
    const n = this.nrmWorld(nx, 0, nz), t = this.nrmWorld(tx, 0, tz);
    const corner = (lx: number, ly: number, u: number, v: number) => {
      const [qx, qz] = this.rp(lx, off, rot);
      const p = this.toWorld(cx + qx, cy + ly, cz + qz);
      this.facadeBuf.pos.push(p[0], p[1], p[2]);
      this.facadeBuf.nrm.push(n[0], n[1], n[2]);
      this.facadeBuf.col.push(col[0], col[1], col[2]);
      this.facadeBuf.fac.push(u, v, seed, o.style ?? 0);
      this.facadeBuf.bld.push(gH, fH, bay, 0);
      this.facadeBuf.tan.push(t[0], t[2]);
      this.facadeBuf.aux.push(aux0, aux1);
    };
    corner(-hw, -hh, 0, 0); corner(hw, -hh, w, 0); corner(hw, hh, w, h);
    corner(-hw, -hh, 0, 0); corner(hw, hh, w, h); corner(-hw, hh, 0, h);
    this.triCount += 2;
  }

  /**
   * Draw a window grid on a facade plane. (cx,cy,cz) is the panel centre, rot=0 faces +Z.
   * The panel is shaded by the city facade shader, so the windows get interior-mapped rooms, reveals, sills
   * and night lighting. `frame` / `wall` is the panel's masonry colour (default: the last large wall drawn);
   * `pad` is the fraction of each cell left as wall around the opening. `lit` / `litChance` / `glass` are
   * accepted for older models and ignored (the shader decides which rooms are lit).
   */
  windows(cx: number, cy: number, cz: number, w: number, h: number, cols: number, rows: number, rot = 0, opts: {
    glass?: ColorIn; frame?: ColorIn; wall?: ColorIn; lit?: ColorIn; litChance?: number; seed?: number; pad?: number; frameOn?: boolean; offset?: number; paneMat?: Mat;
    style?: number; hFrac?: number; gH?: number;
  } = {}): void {
    this.facade(cx, cy, cz, w, h, rot, {
      cols, rows, wall: opts.wall ?? opts.frame, style: opts.style ?? 0, gH: opts.gH ?? 0,
      pad: opts.pad, hFrac: opts.hFrac, seed: opts.seed, offset: opts.offset ?? 0.05,
    });
  }

  /** A ground-floor row of shopfronts (glazing, shelves, a named fascia from the city sign atlas). (cx,y0,cz) is the bottom centre. */
  shopfront(cx: number, y0: number, cz: number, w: number, h: number, rot = 0, o: { bay?: number; wall?: ColorIn; style?: number; seed?: number; offset?: number } = {}): void {
    this.facade(cx, y0 + h / 2, cz, w, h, rot, { cols: Math.max(1, Math.round(w / (o.bay ?? 4.4))), rows: 1, gH: h, wall: o.wall, style: o.style ?? 0, seed: o.seed, offset: o.offset ?? 0.06, pad: 0.2 });
  }

  /** Shopfronts on the ground floor with window floors above, as one panel. (cx,y0,cz) is the bottom centre. */
  shopRow(cx: number, y0: number, cz: number, w: number, h: number, rot = 0, o: { gH?: number; floorH?: number; bay?: number; wall?: ColorIn; style?: number; seed?: number; offset?: number; pad?: number } = {}): void {
    const gH = Math.min(h, o.gH ?? 4.2), floorH = o.floorH ?? 3.4;
    this.facade(cx, y0 + h / 2, cz, w, h, rot, {
      cols: Math.max(1, Math.round(w / (o.bay ?? 4.4))), rows: Math.max(1, Math.round((h - gH) / floorH)), gH, wall: o.wall, style: o.style ?? 0, seed: o.seed, offset: o.offset ?? 0.06, pad: o.pad ?? 0.2,
    });
  }

  /**
   * A modelled entrance: a projecting stone surround, door leaves with glass, a transom light, an optional
   * canopy and steps. (x,z) is the wall point at the threshold, rot=0 faces +Z; y0 the ground level there.
   */
  entrance(x: number, z: number, rot: number, w: number, h: number, o: {
    y0?: number; wall?: ColorIn; trim?: ColorIn; door?: ColorIn; glass?: ColorIn; steps?: number; canopy?: number; leaves?: number; seed?: number;
  } = {}): void {
    const y0 = o.y0 ?? 0;
    const trim = o.trim ?? o.wall ?? this.lastWall;
    const door = o.door ?? '#2a211a';
    const glass = o.glass ?? '#1d2a35';
    const at = (u: number, d: number): [number, number] => { const [qx, qz] = this.rp(u, d, rot); return [x + qx, z + qz]; };
    const leaves = Math.max(1, o.leaves ?? (w > 1.8 ? 2 : 1));
    const pw = Math.min(0.5, w * 0.16);
    // surround: pilasters and lintel standing proud of the wall
    for (const s of [-1, 1]) { const [px, pz] = at(s * (w / 2 + pw / 2), 0.16); this.box('matte', trim, px, y0, pz, pw, h + 0.5, 0.34, rot); }
    { const [lx, lz] = at(0, 0.17); this.box('matte', trim, lx, y0 + h, lz, w + pw * 2 + 0.24, 0.55, 0.38, rot); }
    // door leaves: dark joinery with a glazed panel each, and a transom light above
    { const [dx, dz] = at(0, 0.03); this.plane('matte', door, dx, y0 + h / 2, dz, w, h, rot, 0.03); }
    const lw = w / leaves;
    for (let i = 0; i < leaves; i++) {
      const u = -w / 2 + (i + 0.5) * lw;
      const [gx, gz] = at(u, 0.05);
      this.plane('glass', glass, gx, y0 + (h - 0.55) / 2 + 0.08, gz, lw - 0.22, h - 0.75, rot, 0.05);
      const [hx, hz] = at(u + (i % 2 === 0 ? 1 : -1) * (lw / 2 - 0.13), 0.09);
      this.box('metal', '#8d8f8c', hx, y0 + 0.95, hz, 0.035, 0.5, 0.05, rot);
    }
    { const [tx, tz] = at(0, 0.05); this.plane('glass', '#24323d', tx, y0 + h - 0.27, tz, w - 0.2, 0.4, rot, 0.05); }
    if (o.canopy) {
      const [cx2, cz2] = at(0, o.canopy / 2 + 0.1);
      this.box('metal', '#23272b', cx2, y0 + h + 0.62, cz2, w + 1.3, 0.14, o.canopy, rot, { bottom: true });
      for (const s of [-1, 1]) { const [rx, rz] = at(s * (w / 2 + 0.3), o.canopy * 0.72); this.tube('metal', '#23272b', [rx, y0 + h + 0.76, rz], [at(s * (w / 2 + 0.3), 0.2)[0], y0 + h + 1.9, at(s * (w / 2 + 0.3), 0.2)[1]], 0.025, 4); }
    }
    const steps = o.steps ?? 0;
    for (let i = 0; i < steps; i++) {
      const [sx, sz] = at(0, 0.34 + (steps - i - 0.5) * 0.34);
      this.box('matte', trim, sx, y0 + i * 0.17, sz, w + 1.1 + (steps - i) * 0.3, 0.17, 0.34, rot);
    }
    void rng; void o.seed;
  }

  /* --------------------------------- Signs --------------------------------- */

  /**
   * Add a lit billboard / shop sign. Facing +Z when rot=0 (south), +X when rot=PI/2, -X when rot=-PI/2.
   * (x,y,z) is the centre of the sign. Unique designs share one atlas page per 64 signs.
   */
  sign(text: string, x: number, y: number, z: number, w: number, h: number, rot = 0, style: SignStyle = {}): void {
    const key = `${text}|${JSON.stringify({ ...style, art: undefined })}`;
    if (!this.signDesigns.has(key)) this.signDesigns.set(key, { text, style });
    const hw = w / 2, hh = h / 2;
    const local: V3[] = [[-hw, -hh, 0], [hw, -hh, 0], [hw, hh, 0], [-hw, hh, 0]];
    const corners = local.map(([px, py, pz]) => {
      const [qx, qz] = this.rp(px, pz, rot);
      const wld = this.toWorld(x + qx, y + py, z + qz);
      return wld;
    }) as V3[];
    this.signQuads.push({ corners, key });
  }

  private readonly clock = { value: 0 };
  setTime(t: number): void { this.clock.value = t; }

  ledWall(x: number, z: number, rot: number, width: number, top: number, seed: number): void {
    const ads = [
      ['BROADWAY', '#91115d', '#340381'], ['MIDNIGHT', '#002777', '#109db2'],
      ['LIVE', '#bd0025', '#ff4924'], ['SKYLINE', '#162043', '#462198'],
      ['MATINEE', '#ff9326', '#c52e28'], ['ENCORE', '#03282e', '#00856f'],
    ];
    const nx = Math.sin(rot), nz = Math.cos(rot);
    const rows = Math.max(1, Math.round((top - 5) / 9)), h = (top - 5) / rows;
    const cols = Math.max(1, Math.round(width / (h * 2))), w = width / cols;
    this.box('metal', '#171926', x + nx * .21, 5, z + nz * .21, width + .38, top - 5, .42, rot);
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const [name, bg, bg2] = ads[(seed + i + j * 3) % ads.length];
      const d = (j + .5) * w - width / 2;
      this.sign(name, x + nx * .45 + nz * d, 5 + (i + .5) * h, z + nz * .45 - nx * d,
        w - .08, h - .18, rot, { bg, bg2, fg: '#ffffff', pattern: i % 2 ? 'waves' : 'city', font: 'display' });
      this.signQuads[this.signQuads.length - 1].led = 1 + (seed + i) % 7;
    }
  }

  /** A small pylon / roundel-style sign with icon and short text (uses the same atlas). */
  roundelSign(text: string, x: number, y: number, z: number, r: number, rot = 0, style: SignStyle = {}): void {
    const key = `◉|${text}|${JSON.stringify({ ...style, art: undefined })}`;
    if (!this.signDesigns.has(key)) this.signDesigns.set(key, { text, style: { ...style, pattern: style.pattern ?? 'dots' } });
    const local: V3[] = [[-r, -r, 0], [r, -r, 0], [r, r, 0], [-r, r, 0]];
    const corners = local.map(([px, py, pz]) => {
      const [qx, qz] = this.rp(px, pz, rot);
      return this.toWorld(x + qx, y + py, z + qz);
    }) as V3[];
    this.signQuads.push({ corners, key });
  }

  /* -------------------------------- Finalize -------------------------------- */

  getTriCount(): number { return this.triCount; }
  getSignCount(): number { return this.signQuads.length; }

  addGeometry(mat: Mat, color: ColorIn, geo: THREE.BufferGeometry, hintNormal?: V3): void {
    const col = rgbOf(color);
    const pos = geo.getAttribute('position');
    if (!pos) return;
    const idx = geo.getIndex();
    const n = geo.getAttribute('normal');
    const getI = (i: number) => (idx ? idx.getX(i) : i);
    const count = idx ? idx.count : pos.count;
    const p = (i: number): V3 => [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const nn = (i: number): V3 => (n ? [n.getX(i), n.getY(i), n.getZ(i)] : [hintNormal?.[0] ?? 0, hintNormal?.[1] ?? 1, hintNormal?.[2] ?? 0]);
    for (let i = 0; i + 2 < count; i += 3) {
      const ia = getI(i), ib = getI(i + 1), ic = getI(i + 2);
      if (n) this.pushTriNormal(mat, col, p(ia), p(ib), p(ic), nn(ia), nn(ib), nn(ic));
      else this.pushTri(mat, col, p(ia), p(ib), p(ic), hintNormal);
    }
  }

  /** Finalise and attach all landmark meshes to a parent group. */
  build(parent: THREE.Group, opts: { shadows?: boolean; facadeUniforms?: FacadeUniformSet; lampUniforms?: FacadeUniformSet } = {}): THREE.Object3D[] {
    const meshes: THREE.Object3D[] = [];
    const shadows = opts.shadows !== false;
    const lampUniforms: FacadeUniformSet = opts.lampUniforms ?? { uLampMap: { value: null }, uLampSpan: { value: 4000 }, uLampOn: { value: 0 }, uLampColor: { value: new THREE.Color(4.4, 3.1, 1.75) } };
    const stdMat = (roughness: number, metalness: number, env: number, stone = false) => {
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness, envMapIntensity: env });
      if (stone) {
        const P = getProcTextures();
        m.onBeforeCompile = (shader) => {
          shader.uniforms.uStone = { value: P.walkSlabs.map };
          shader.uniforms.uStain = { value: P.concrete.map };
          Object.assign(shader.uniforms, lampUniforms);
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vLmW;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLmW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vLmW;\nuniform sampler2D uStone;\nuniform sampler2D uStain;\n${LAMP_FRAG_PARS}`)
            .replace('#include <lights_fragment_end>', lampLightChunk('vLmW'))
            .replace('#include <color_fragment>', `#include <color_fragment>
  // Weathered masonry in world space: coursed stone blocks plus broad staining, so large walls are never flat plastic.
  vec3 lmN = abs(normalize(cross(dFdx(vLmW), dFdy(vLmW))));
  vec2 lmUv = lmN.y > 0.6 ? vLmW.xz : (lmN.x > lmN.z ? vLmW.zy : vLmW.xy);
  vec3 lmA = texture2D(uStone, lmUv / 4.2).rgb;
  vec3 lmB = texture2D(uStain, lmUv * 0.11 + 0.37).rgb;
  vec3 lmC = texture2D(uStain, lmUv * 0.021 + 0.11).rgb;
  diffuseColor.rgb *= (0.60 + 1.3 * lmA) * (0.8 + 0.45 * lmB) * (0.84 + 0.36 * lmC);`);
        };
        m.customProgramCacheKey = () => 'worlddrive-landmark-stone-v2';
      }
      return m;
    };
    const mats: Record<Exclude<Mat, 'emissive'>, THREE.Material> = {
      matte: stdMat(0.84, 0.0, 0.45, true),
      gloss: stdMat(0.32, 0.22, 0.95, true),
      metal: stdMat(0.3, 0.82, 1.15),
      glass: stdMat(0.07, 0.88, 1.45),
      shell: stdMat(0.3, 0.0, 0.8),
    };
    for (const key of ['matte', 'gloss', 'metal', 'glass', 'shell', 'emissive'] as Mat[]) {
      const buf = this.bufs[key];
      if (!buf.pos.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(buf.nrm, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      let mat: THREE.Material;
      if (key === 'emissive') {
        mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true });
        this.emissiveMat = mat as THREE.MeshBasicMaterial;
      } else {
        mat = mats[key];
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `landmarks-${key}`;
      mesh.castShadow = shadows && key !== 'emissive';
      mesh.receiveShadow = key !== 'emissive';
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
      meshes.push(mesh);
    }

    // Facade panels: the same shader as the generic buildings, so landmark walls get interior-mapped windows,
    // shopfronts with real shop names, night lighting and the baked street-lamp light.
    if (this.facadeBuf.pos.length) {
      const fb = this.facadeBuf;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(fb.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(fb.nrm, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(fb.col, 3));
      geo.setAttribute('aFacade', new THREE.Float32BufferAttribute(fb.fac, 4));
      geo.setAttribute('aBldg', new THREE.Float32BufferAttribute(fb.bld, 4));
      geo.setAttribute('aTangent', new THREE.Float32BufferAttribute(fb.tan, 2));
      geo.setAttribute('aAux', new THREE.Float32BufferAttribute(fb.aux, 2));
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      const blank = new THREE.DataTexture(new Uint8Array([200, 190, 170, 255]), 1, 1, THREE.RGBAFormat);
      blank.colorSpace = THREE.SRGBColorSpace; blank.needsUpdate = true;
      const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
      black.needsUpdate = true;
      const facadeUniforms: FacadeUniformSet = opts.facadeUniforms ?? {
        uNight: { value: 0 }, uSnow: { value: 0 }, uWinGlow: { value: 1 }, uBump: { value: 1.15 },
        uShopA: { value: new THREE.Color('#8f2f25') }, uShopB: { value: new THREE.Color('#1f4e4b') }, uShopC: { value: new THREE.Color('#b37b26') }, uShopD: { value: new THREE.Color('#2e3f5c') },
        uShopAtlas: { value: blank }, uShopGrid: { value: new THREE.Vector2(1, 1) }, uFresh: { value: 0 }, uCanyon: { value: new THREE.Color(0.2, 0.19, 0.18) }, uCanyonAmt: { value: 0.85 }, uCanyonRoof: { value: new THREE.Vector2(14, 14) },
      };
      const lamp = { ...lampUniforms };
      if (!lamp.uLampMap || !lamp.uLampMap.value) lamp.uLampMap = { value: black };
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.65 });
      hookFacadeShader(mat, facadeUniforms, lamp, 'worlddrive-buildings-v3');
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'landmarks-facade';
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
      meshes.push(mesh);
    }

    // Sign atlas pages.
    if (this.signQuads.length) {
      const designs = [...this.signDesigns.entries()];
      const indexOf = new Map<string, number>();
      designs.forEach(([k], i) => indexOf.set(k, i));
      const pages = Math.ceil(designs.length / MAX_SIGN_CELLS);
      for (let page = 0; page < pages; page++) {
        const pageDesigns = designs.slice(page * MAX_SIGN_CELLS, (page + 1) * MAX_SIGN_CELLS);
        const canvas = document.createElement('canvas');
        canvas.width = ATLAS_SIZE; canvas.height = ATLAS_SIZE;
        const ctx = canvas.getContext('2d')!;
        ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
        pageDesigns.forEach(([, d], idx) => {
          const col = idx % ATLAS_GRID, row = Math.floor(idx / ATLAS_GRID);
          ctx.save();
          ctx.translate(col * CELL, row * CELL);
          ctx.beginPath(); ctx.rect(0, 0, CELL, CELL); ctx.clip();
          this.paintSign(ctx, CELL, CELL, d.text, d.style);
          ctx.restore();
        });
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        tex.needsUpdate = true;

        const pos: number[] = [], uv: number[] = [], led: number[] = [];
        const inset = 0.6 / ATLAS_SIZE;
        for (const q of this.signQuads) {
          const gi = indexOf.get(q.key);
          if (gi === undefined) continue;
          const pg = Math.floor(gi / MAX_SIGN_CELLS);
          if (pg !== page) continue;
          const cell = gi % MAX_SIGN_CELLS;
          const cc = cell % ATLAS_GRID, cr = Math.floor(cell / ATLAS_GRID);
          const u0 = cc / ATLAS_GRID + inset, u1 = (cc + 1) / ATLAS_GRID - inset;
          const vTop = 1 - cr / ATLAS_GRID - inset, vBot = 1 - (cr + 1) / ATLAS_GRID + inset;
          const [bl, br, tr, tl] = q.corners;
          const push = (p: V3, u: number, v: number) => { pos.push(p[0], p[1], p[2]); uv.push(u, v); led.push(q.led ?? 0); };
          push(bl, u0, vBot); push(br, u1, vBot); push(tr, u1, vTop);
          push(bl, u0, vBot); push(tr, u1, vTop); push(tl, u0, vTop);
        }
        if (!pos.length) continue;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geo.computeBoundingSphere();
        const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, fog: true, toneMapped: true, color: new THREE.Color(1.22, 1.22, 1.22) });
        if (led.some(Boolean)) {
          geo.setAttribute('led', new THREE.Float32BufferAttribute(led, 1));
          mat.onBeforeCompile = shader => {
            shader.uniforms.uTime = this.clock;
            shader.vertexShader = 'attribute float led; varying float vLed;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLed = led;');
            shader.fragmentShader = 'uniform float uTime; varying float vLed;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
              #include <map_fragment>
              if (vLed > 0.0) {
                vec2 cell = vMapUv * ${ATLAS_GRID}.0;
                vec2 p = fract(cell);
                float t = uTime * .14 + vLed * .37;
                float wipe = smoothstep(.68,.95,fract(t));
                vec2 ad = vec2(fract(p.x + wipe), p.y);
                vec3 art = texture2D(map, (floor(cell) + .008 + ad * .984) / ${ATLAS_GRID}.0).rgb;
                float sweep = pow(max(0.,cos(6.283 * (p.x + .3*p.y - t*2.))), 12.);
                diffuseColor.rgb = mix(art, art.brg, .34 * (1. - cos(t * 3.14159))) * (1.65 + sweep);
              }`);
          };
          mat.customProgramCacheKey = () => 'animated-led';
        }
        mat.userData.ownTextures = [tex];
        const mesh = new THREE.Mesh(geo, mat);
        mesh.name = `landmarks-signs-${page}`;
        mesh.castShadow = false; mesh.receiveShadow = false;
        mesh.matrixAutoUpdate = false;
        mesh.renderOrder = 3;
        parent.add(mesh);
        meshes.push(mesh);
      }
    }
    return meshes;
  }

  private paintSign(ctx: CanvasRenderingContext2D, w: number, h: number, text: string, st: SignStyle): void {
    const bg = st.bg ?? '#101820', bg2 = st.bg2 ?? bg, fg = st.fg ?? '#ffffff', accent = st.accent ?? '#ffbd3a';
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, bg); g.addColorStop(1, bg2);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);

    // Decorative background pattern.
    ctx.save();
    if (st.pattern === 'stripes') {
      ctx.globalAlpha = 0.22; ctx.fillStyle = accent;
      for (let x = -h; x < w + h; x += w * 0.13) { ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x + h * 0.55, 0); ctx.lineTo(x + h * 0.55 + w * 0.05, 0); ctx.lineTo(x + w * 0.05, h); ctx.fill(); }
    } else if (st.pattern === 'dots') {
      ctx.globalAlpha = 0.25; ctx.fillStyle = accent;
      for (let y = h * 0.1; y < h; y += h * 0.18) for (let x = w * 0.05 + ((Math.round(y / (h * 0.18)) % 2) * w * 0.08); x < w; x += w * 0.16) { ctx.beginPath(); ctx.arc(x, y, h * 0.035, 0, Math.PI * 2); ctx.fill(); }
    } else if (st.pattern === 'waves') {
      ctx.globalAlpha = 0.36; ctx.strokeStyle = accent; ctx.lineWidth = h * 0.045;
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        for (let x = 0; x <= w; x += 8) { const y = h * (0.22 + k * 0.19) + Math.sin((x / w) * Math.PI * 4 + k * 1.2) * h * 0.055; if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
        ctx.stroke();
      }
    } else if (st.pattern === 'sunburst') {
      ctx.globalAlpha = 0.32; ctx.fillStyle = accent; ctx.translate(w * 0.5, h * 1.08);
      for (let i = 0; i < 16; i++) { const a0 = -Math.PI + (i / 16) * Math.PI, a1 = a0 + Math.PI / 32; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a0) * w, Math.sin(a0) * w); ctx.lineTo(Math.cos(a1) * w, Math.sin(a1) * w); ctx.fill(); }
    } else if (st.pattern === 'grid') {
      ctx.globalAlpha = 0.18; ctx.strokeStyle = accent; ctx.lineWidth = Math.max(1, h * 0.012);
      for (let x = w / 10; x < w; x += w / 10) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      for (let y = h / 5; y < h; y += h / 5) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    } else if (st.pattern === 'city') {
      ctx.globalAlpha = 0.34; ctx.fillStyle = accent;
      const r = rng(hashStr(text));
      let x = 0;
      while (x < w) { const bw = w * (0.045 + r() * 0.055), bh = h * (0.16 + r() * 0.34); ctx.fillRect(x, h - bh, bw * 0.86, bh); x += bw; }
    } else if (st.pattern === 'glow') {
      const a6 = /^#[0-9a-fA-F]{6}$/.test(accent);
      const rg = ctx.createRadialGradient(w * 0.5, h * 0.48, 0, w * 0.5, h * 0.5, w * 0.62);
      rg.addColorStop(0, a6 ? accent + 'aa' : accent); rg.addColorStop(0.5, a6 ? accent + '33' : accent); rg.addColorStop(1, a6 ? accent + '00' : accent);
      ctx.fillStyle = rg; ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
    if (st.art) {
      ctx.save();
      try { st.art(ctx, w, h); } catch { /* custom art is optional */ }
      ctx.restore();
    }
    if (st.border !== false) {
      ctx.strokeStyle = accent; ctx.lineWidth = Math.max(2, h * 0.028); ctx.strokeRect(ctx.lineWidth * 0.7, ctx.lineWidth * 0.7, w - ctx.lineWidth * 1.4, h - ctx.lineWidth * 1.4);
    }

    const fam = st.font === 'serif' ? 'Georgia, "Times New Roman", serif' : st.font === 'display' ? 'Impact, "Arial Narrow", "Helvetica Neue", sans-serif' : st.font === 'mono' ? '"Courier New", monospace' : '"Segoe UI", Arial, Helvetica, sans-serif';
    const weight = st.weight ?? (st.font === 'display' ? 400 : 800);
    const italic = st.italic ? 'italic ' : '';
    const padX = w * 0.075;
    const maxW = w - padX * 2;
    const topPad = st.label ? h * 0.18 : h * 0.07;
    const botPad = st.sub ? h * 0.2 : h * 0.07;
    const areaTop = topPad, areaH = h - topPad - botPad;

    const renderText = (txt: string, xPos: number, yPos: number, size: number, color: string, glow = false) => {
      ctx.font = `${italic}${weight} ${size}px ${fam}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      if (glow) { ctx.shadowColor = color; ctx.shadowBlur = h * 0.035; }
      ctx.fillText(txt, xPos, yPos);
      ctx.shadowBlur = 0;
    };

    let value = (text || '').replace(/^◉\|/, '').trim();
    ctx.save();
    if (st.vertical) {
      const chars = [...value];
      const lineH = Math.min(areaH / Math.max(chars.length, 1) * 0.88, w * 0.46);
      const fs = Math.min(lineH * 0.86, w * 0.38);
      const startY = areaTop + (areaH - chars.length * lineH) / 2 + lineH / 2;
      chars.forEach((ch, i) => renderText(ch, w / 2, startY + i * lineH, fs, fg, true));
    } else {
      // Auto-fit single or two lines.
      let lines = value.split('\n');
      if (lines.length === 1 && value.length > 15 && value.includes(' ')) {
        const words = value.split(' ');
        let best = 1, bestScore = 1e9;
        for (let i = 1; i < words.length; i++) {
          const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
          const score = Math.abs(a.length - b.length) + (Math.max(a.length, b.length) > 11 ? 8 : 0);
          if (score < bestScore) { bestScore = score; best = i; }
        }
        lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')];
      }
      if (lines.length > 2) lines = [lines[0], lines.slice(1).join(' ')];
      let fs = areaH / lines.length * (lines.length === 1 ? 0.72 : 0.64);
      ctx.font = `${italic}${weight} ${fs}px ${fam}`;
      let widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
      if (widest > maxW) { fs *= maxW / widest; ctx.font = `${italic}${weight} ${fs}px ${fam}`; }
      fs = Math.max(10, Math.min(fs, areaH * 0.86));
      const lineH = fs * 1.08;
      const cy = areaTop + areaH / 2;
      lines.forEach((ln, i) => renderText(ln, w / 2, cy + (i - (lines.length - 1) / 2) * lineH, fs, fg, true));
    }
    ctx.restore();

    if (st.label) {
      ctx.font = `700 ${h * 0.11}px ${fam}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = accent;
      ctx.fillText(st.label.toUpperCase(), padX * 0.8, h * 0.1);
    }
    if (st.sub) {
      ctx.font = `600 ${h * 0.105}px ${fam}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = accent;
      ctx.fillText(st.sub.toUpperCase(), w / 2, h - botPad * 0.55);
    }
  }
}

/** Convenience helpers shared by landmark builders. */
export const DEG = Math.PI / 180;
export const TAU = Math.PI * 2;

/** Make a rounded-rectangle footprint ring (for extruded stadiums, pavilions, blocks). */
export function roundedRectPts(w: number, d: number, r: number, seg = 4): V2[] {
  const hw = w / 2, hd = d / 2, rr = Math.max(0, Math.min(r, Math.min(hw, hd)));
  const pts: V2[] = [];
  const corners: [number, number, number][] = [
    [hw - rr, -hd + rr, -Math.PI / 2], [hw - rr, hd - rr, 0], [-hw + rr, hd - rr, Math.PI / 2], [-hw + rr, -hd + rr, Math.PI],
  ];
  for (const [cx, cz, a0] of corners) {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * rr, cz + Math.sin(a) * rr]);
    }
  }
  return pts;
}

/** Build a regular n-gon ring. */
export function ngonPts(n: number, r: number, phase = 0): V2[] {
  const pts: V2[] = [];
  for (let i = 0; i < n; i++) { const a = phase + (i / n) * TAU; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
  return pts;
}

/** Rotation helper for placing repeated modules around a circle: returns [x,z,rot] facing outward. */
export function radial(i: number, n: number, r: number, phase = 0): [number, number, number] {
  const a = phase + (i / n) * TAU;
  return [Math.cos(a) * r, Math.sin(a) * r, Math.PI / 2 - a];
}

/** Yaw (radians, same convention as kit rot) needed for local +Z to face from (x,z) toward (tx,tz). */
export function yawToward(x: number, z: number, tx: number, tz: number): number {
  return Math.atan2(tx - x, tz - z);
}
