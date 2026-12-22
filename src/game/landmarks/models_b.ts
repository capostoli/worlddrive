import type { LandmarkBatch, Mat, ColorIn, V3, SignStyle } from './kit';
import type { LandmarkModelMap } from './index';

/* ================================================================
 *  City group B: Tokyo, Sydney, Rio de Janeiro, Rome, Singapore.
 *  Every builder works in local metres: +X east, -Z north, +Y up,
 *  local +Z is the model front when yaw = 0 (see MODELS_B.yaw).
 * ================================================================ */

const PI = Math.PI, TAU = Math.PI * 2, HPI = Math.PI / 2;

/* ------------------------------ shared helpers ------------------------------ */

/** Rotate a local (lx, lz) offset around Y (same convention as kit rot: +Z at rot=0, +X at rot=PI/2). */
function rp(lx: number, lz: number, rot: number): [number, number] {
  if (!rot) return [lx, lz];
  const c = Math.cos(rot), s = Math.sin(rot);
  return [lx * c + lz * s, -lx * s + lz * c];
}

/** Flat rectangle on the ground (or any horizontal plane) at height y. */
function hquad(b: LandmarkBatch, mat: Mat, col: ColorIn, cx: number, y: number, cz: number, w: number, d: number, rot = 0): void {
  const P = (px: number, pz: number): V3 => { const [qx, qz] = rp(px, pz, rot); return [cx + qx, y, cz + qz]; };
  b.quad(mat, col, P(-w / 2, -d / 2), P(w / 2, -d / 2), P(w / 2, d / 2), P(-w / 2, d / 2), [0, 1, 0]);
}

/** Vertical rectangle facing +Z when rot=0, with an outward offset. */
function vquad(b: LandmarkBatch, mat: Mat, col: ColorIn, cx: number, cy: number, cz: number, w: number, h: number, rot = 0, off = 0): void {
  const hw = w / 2, hh = h / 2;
  const P = (px: number, py: number): V3 => { const [qx, qz] = rp(px, off, rot); return [cx + qx, cy + py, cz + qz]; };
  b.quad(mat, col, P(-hw, -hh), P(hw, -hh), P(hw, hh), P(-hw, hh), [Math.sin(rot), 0, Math.cos(rot)]);
}

/** Double-sided vertical quad (flags, thin fins). */
function vquad2(b: LandmarkBatch, mat: Mat, col: ColorIn, cx: number, cy: number, cz: number, w: number, h: number, rot = 0): void {
  vquad(b, mat, col, cx, cy, cz, w, h, rot, 0);
  vquad(b, mat, col, cx, cy, cz, w, h, rot + PI, 0);
}

/** Vertical disc facing +Z at rot=0 (clock faces, rose windows, mosaics). */
function vdisc(b: LandmarkBatch, mat: Mat, col: ColorIn, cx: number, cy: number, cz: number, r: number, rot = 0, off = 0.05, seg = 12): void {
  const c = Math.cos(rot), s = Math.sin(rot);
  const P = (lx: number, ly: number, o = off): V3 => [cx + lx * c + o * s, cy + ly, cz - lx * s + o * c];
  const hint: V3 = [s, 0, c];
  const ctr = P(0, 0);
  for (let k = 0; k < seg; k++) {
    const a0 = (k / seg) * TAU, a1 = ((k + 1) / seg) * TAU;
    b.tri(mat, col, ctr, P(Math.cos(a0) * r, Math.sin(a0) * r), P(Math.cos(a1) * r, Math.sin(a1) * r), hint);
  }
}

/** Horizontal disc facing up (lakes, pools, oculus). */
function hdisc(b: LandmarkBatch, mat: Mat, col: ColorIn, cx: number, y: number, cz: number, r: number, seg = 12, sx = 1, sz = 1): void {
  const ctr: V3 = [cx, y, cz];
  for (let k = 0; k < seg; k++) {
    const a0 = (k / seg) * TAU, a1 = ((k + 1) / seg) * TAU;
    b.tri(mat, col, ctr, [cx + Math.cos(a0) * r * sx, y, cz + Math.sin(a0) * r * sz], [cx + Math.cos(a1) * r * sx, y, cz + Math.sin(a1) * r * sz], [0, 1, 0]);
  }
}

/** Elliptical/tapered vertical frustum side wall (and optional caps), axis along Y. */
function frustum(
  b: LandmarkBatch, mat: Mat, col: ColorIn, cx: number, y0: number, cz: number,
  rx0: number, rz0: number, rx1: number, rz1: number, h: number, seg = 16,
  opts: { top?: boolean; bottom?: boolean; phase?: number; a0?: number; a1?: number; colTop?: ColorIn } = {},
): void {
  const ph = opts.phase ?? 0, a0 = opts.a0 ?? 0, a1 = opts.a1 ?? TAU;
  const B: V3[] = [], T: V3[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = a0 + (a1 - a0) * (i / seg) + ph;
    const ca = Math.cos(a), sa = Math.sin(a);
    B.push([cx + ca * rx0, y0, cz + sa * rz0]);
    T.push([cx + ca * rx1, y0 + h, cz + sa * rz1]);
  }
  for (let i = 0; i < seg; i++) {
    const am = a0 + (a1 - a0) * ((i + 0.5) / seg) + ph;
    b.quad(mat, col, B[i], B[i + 1], T[i + 1], T[i], [Math.cos(am), 0.05, Math.sin(am)]);
  }
  if (opts.top) {
    const colT = opts.colTop ?? col;
    for (let i = 0; i < seg; i++) b.tri(mat, colT, [cx, y0 + h, cz], T[i], T[i + 1], [0, 1, 0]);
  }
  if (opts.bottom) {
    for (let i = 0; i < seg; i++) b.tri(mat, col, [cx, y0, cz], B[i], B[i + 1], [0, -1, 0]);
  }
}

/** Round-arched flat panel (bottom-centre at cx/by/cz), facing +Z when rot=0. */
function archPanel(b: LandmarkBatch, mat: Mat, col: ColorIn, cx: number, by: number, cz: number, w: number, h: number, rot = 0, off = 0.05, seg = 4): void {
  const c = Math.cos(rot), s = Math.sin(rot), hw = w / 2, r = hw, yS = Math.max(0.02, h - r);
  const P = (lx: number, ly: number): V3 => [cx + lx * c + off * s, by + ly, cz - lx * s + off * c];
  const hint: V3 = [s, 0, c];
  b.quad(mat, col, P(-hw, 0), P(hw, 0), P(hw, yS), P(-hw, yS), hint);
  const ctr = P(0, yS);
  for (let k = 0; k < seg; k++) {
    const a0 = (k / seg) * PI, a1 = ((k + 1) / seg) * PI;
    b.tri(mat, col, ctr, P(Math.cos(a0) * r, yS + Math.sin(a0) * r), P(Math.cos(a1) * r, yS + Math.sin(a1) * r), hint);
  }
}

/** Pointed Gothic lancet panel (rect + gable top), bottom-centre at cx/by/cz. */
function lancetPanel(b: LandmarkBatch, mat: Mat, col: ColorIn, cx: number, by: number, cz: number, w: number, h: number, rot = 0, off = 0.05): void {
  const c = Math.cos(rot), s = Math.sin(rot), hw = w / 2, yS = Math.max(0.02, h - w * 0.9);
  const P = (lx: number, ly: number): V3 => [cx + lx * c + off * s, by + ly, cz - lx * s + off * c];
  const hint: V3 = [s, 0, c];
  b.quad(mat, col, P(-hw, 0), P(hw, 0), P(hw, yS), P(-hw, yS), hint);
  b.tri(mat, col, P(-hw, yS), P(hw, yS), P(0, h), hint);
}

/** Plain vertical rectangle panel facing +Z at rot=0 (flat pilasters, panels, signs backing). */
function panel(b: LandmarkBatch, mat: Mat, col: ColorIn, cx: number, by: number, cz: number, w: number, h: number, rot = 0, off = 0.05): void {
  const c = Math.cos(rot), s = Math.sin(rot), hw = w / 2;
  const P = (lx: number, ly: number): V3 => [cx + lx * c + off * s, by + ly, cz - lx * s + off * c];
  b.quad(mat, col, P(-hw, 0), P(hw, 0), P(hw, h), P(-hw, h), [s, 0, c]);
}

/** Closed dome shell (ellipsoidal cap) sitting on a base ring — no geometry below y0. */
function dome(b: LandmarkBatch, mat: Mat, col: ColorIn, cx: number, y0: number, cz: number, rx: number, h: number, seg = 16, rings = 5, rz = rx): void {
  for (let j = 0; j < rings; j++) {
    const p0 = (j / rings) * HPI, p1 = ((j + 1) / rings) * HPI;
    const r0x = rx * Math.cos(p0), r0z = rz * Math.cos(p0), yy0 = y0 + h * Math.sin(p0);
    const r1x = rx * Math.cos(p1), r1z = rz * Math.cos(p1), yy1 = y0 + h * Math.sin(p1);
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU, am = (a0 + a1) / 2;
      const hint: V3 = [Math.cos(am) * 0.55, 0.8, Math.sin(am) * 0.55];
      const A: V3 = [cx + Math.cos(a0) * r0x, yy0, cz + Math.sin(a0) * r0z];
      const B: V3 = [cx + Math.cos(a1) * r0x, yy0, cz + Math.sin(a1) * r0z];
      if (j === rings - 1) {
        b.tri(mat, col, A, B, [cx, yy1, cz], hint);
      } else {
        const C: V3 = [cx + Math.cos(a1) * r1x, yy1, cz + Math.sin(a1) * r1z];
        const D: V3 = [cx + Math.cos(a0) * r1x, yy1, cz + Math.sin(a0) * r1z];
        b.quad(mat, col, A, B, C, D, hint);
      }
    }
  }
}

/** Triangular gable front facing +Z at rot=0. */
function gableFront(b: LandmarkBatch, mat: Mat, col: ColorIn, cx: number, by: number, cz: number, w: number, h: number, rot = 0, off = 0): void {
  const [ax, az] = rp(-w / 2, off, rot), [bx, bz] = rp(w / 2, off, rot), [tx, tz] = rp(0, off, rot);
  b.tri(mat, col, [cx + ax, by, cz + az], [cx + bx, by, cz + bz], [cx + tx, by + h, cz + tz], [Math.sin(rot), 0, Math.cos(rot)]);
}

/** Stone column with square plinth and capital. */
function column(b: LandmarkBatch, x: number, z: number, r: number, y0: number, h: number, col: ColorIn, seg = 8, capCol?: ColorIn, plinth = true): void {
  const cc = capCol ?? col;
  if (plinth) b.box('matte', cc, x, y0, z, r * 2.7, 0.45, r * 2.7);
  b.cyl('matte', col, x, z, r, r * 0.86, y0 + (plinth ? 0.45 : 0), h - (plinth ? 1.0 : 0.5), seg, { cap: false });
  b.box('matte', cc, x, y0 + h - 0.55, z, r * 2.6, 0.55, r * 2.6);
}

/** Coconut / date palm: curved trunk of 3 tubes + 8 two-tone fronds (double-sided tips). */
function palm(b: LandmarkBatch, x: number, z: number, h: number, leanX = 0.3, leanZ = 0.08, size = 1, trunkCol = '#7d5c3c'): void {
  const r0 = 0.2 * size + h * 0.006;
  const p1: V3 = [x + leanX * h * 0.12, h * 0.38, z + leanZ * h * 0.12];
  const p2: V3 = [x + leanX * h * 0.3, h * 0.72, z + leanZ * h * 0.3];
  const top: V3 = [x + leanX * h * 0.52, h, z + leanZ * h * 0.52];
  b.tube('matte', trunkCol, [x, 0, z], p1, r0, 4, r0 * 0.86);
  b.tube('matte', trunkCol, p1, p2, r0 * 0.86, 4, r0 * 0.72);
  b.tube('matte', trunkCol, p2, top, r0 * 0.72, 4, r0 * 0.56);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.35 + (i % 2) * 0.22;
    const L = (3.1 + (i % 3) * 0.35) * size;
    const dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx;
    const up = i % 2 === 0 ? 0.65 : 0.25;
    const drop = i % 2 === 0 ? -0.85 : -1.3;
    const P: V3 = [top[0], top[1] + 0.12, top[2]];
    const M: V3 = [top[0] + dx * L * 0.55, top[1] + up * size, top[2] + dz * L * 0.55];
    const T: V3 = [top[0] + dx * L, top[1] + drop * size, top[2] + dz * L];
    const w0 = 0.26 * size, w1 = 0.52 * size;
    const c = i % 2 ? '#3f7f3d' : '#2f6a34', c2 = i % 2 ? '#2c5e30' : '#25522b';
    const hint: V3 = [dx * 0.15, 1, dz * 0.15];
    const A: V3 = [P[0] - px * w0, P[1], P[2] - pz * w0], B: V3 = [P[0] + px * w0, P[1], P[2] + pz * w0];
    const C: V3 = [M[0] + px * w1, M[1], M[2] + pz * w1], D: V3 = [M[0] - px * w1, M[1], M[2] - pz * w1];
    b.quad('matte', c, A, B, C, D, hint);
    b.quad('matte', c2, D, C, B, A, [-hint[0], -hint[1], -hint[2]]);
    b.tri('matte', c, D, C, T, hint);
    b.tri('matte', c2, C, D, T, [-hint[0], -hint[1], -hint[2]]);
  }
}

/** Dark Japanese/umbrella pine: trunk + layered flat canopy pads. */
function pine(b: LandmarkBatch, x: number, y0: number, z: number, h: number, r: number, col = '#2c4a34'): void {
  b.tube('matte', '#5a4636', [x, y0, z], [x + r * 0.15, y0 + h * 0.66, z], 0.28 + h * 0.018, 4, 0.2);
  const pads: [number, number, number, number][] = [[0.05, 0.78, 0.0, 1.0], [0.38, 0.9, 0.22, 0.72], [-0.42, 0.86, -0.18, 0.7]];
  for (const [ox, oy, oz, k] of pads) b.sphere('matte', col, x + ox * r, y0 + oy * h, z + oz * r, r * k, r * k * 0.4, r * k, 6, 3);
}

/** Tall Italian cypress. */
function cypress(b: LandmarkBatch, x: number, z: number, h: number, r: number, col = '#2e4a34'): void {
  b.tube('matte', '#5a4a3a', [x, 0, z], [x, h * 0.15, z], r * 0.16, 4);
  b.cone('matte', col, x, z, r, h * 0.1, h * 0.9, 7);
}

/** Round evergreen tree. */
function roundTree(b: LandmarkBatch, x: number, z: number, h: number, r: number, col = '#3f7a48', col2 = '#2f6238'): void {
  b.tube('matte', '#6a523c', [x, 0, z], [x, h * 0.55, z], r * 0.13 + 0.08, 4);
  b.smoothSphere('matte', col, x, h * 0.68, z, r, r * 0.85, r, 6, 4);
  b.smoothSphere('matte', col2, x + r * 0.42, h * 0.58, z - r * 0.2, r * 0.62, r * 0.55, r * 0.62, 5, 3);
}

/** Flags on a pole. Cloth extends toward local +X of rot (double-sided). */
function flag(b: LandmarkBatch, kind: 'br' | 'au' | 'it' | 'sg', x: number, z: number, y0: number, poleH: number, w: number, hh: number, rot = 0, poleCol = '#dcdcd6'): void {
  b.tube('metal', poleCol, [x, y0, z], [x, y0 + poleH, z], 0.1, 4);
  const [ox, oz] = rp(w / 2, 0, rot);
  const cx = x + ox, cz = z + oz, cy = y0 + poleH - 0.2 - hh / 2;
  if (kind === 'br') {
    vquad2(b, 'matte', '#1f9a4a', cx, cy, cz, w, hh, rot);
    // yellow diamond + blue globe, drawn on both sides
    const c = Math.cos(rot), s = Math.sin(rot);
    for (const side of [0, PI]) {
      const r = rot + side, o = 0.03 * (side ? 1 : -1);
      const P = (lx: number, ly: number): V3 => { const [qx, qz] = rp(lx, o, r); return [cx + qx, cy + ly, cz + qz]; };
      const hint: V3 = [Math.sin(r), 0, Math.cos(r)];
      const rx = w * 0.26, ry = hh * 0.36;
      b.tri('gloss', '#f2c230', P(-rx, 0), P(0, ry), P(rx, 0), hint);
      b.tri('gloss', '#f2c230', P(-rx, 0), P(rx, 0), P(0, -ry), hint);
      b.quad('gloss', '#2456a6', P(-w * 0.11, -hh * 0.15), P(w * 0.11, -hh * 0.15), P(w * 0.11, hh * 0.15), P(-w * 0.11, hh * 0.15), hint);
    }
  } else if (kind === 'au') {
    vquad2(b, 'matte', '#1c3f8f', cx, cy, cz, w, hh, rot);
    for (const side of [0, PI]) {
      const r = rot + side, o = 0.03 * (side ? 1 : -1);
      const [ux, uz] = rp(-w * 0.27, o, r);
      vquad(b, 'matte', '#f4f4f0', cx + ux, cy + hh * 0.16, cz + uz, w * 0.28, hh * 0.12, r);
      vquad(b, 'matte', '#f4f4f0', cx + ux, cy + hh * 0.16, cz + uz, w * 0.12, hh * 0.3, r);
      vquad(b, 'matte', '#d23a34', cx + ux, cy + hh * 0.16, cz + uz, w * 0.1, hh * 0.1, r);
      const [sx, sz] = rp(w * 0.18, o, r);
      vquad(b, 'matte', '#f4f4f0', cx + sx, cy - hh * 0.18, cz + sz, w * 0.09, hh * 0.2, r + 0.6);
      const [tx, tz] = rp(w * 0.3, o, r);
      vquad(b, 'matte', '#f4f4f0', cx + tx, cy + hh * 0.05, cz + tz, w * 0.08, hh * 0.18, r - 0.4);
    }
  } else if (kind === 'sg') {
    vquad2(b, 'matte', '#d9343a', cx, cy + hh * 0.25, cz, w, hh * 0.5, rot);
    vquad2(b, 'matte', '#f4f2ec', cx, cy - hh * 0.25, cz, w, hh * 0.5, rot);
    for (const side of [0, PI]) {
      const r = rot + side, o = 0.03 * (side ? 1 : -1);
      const [ux, uz] = rp(-w * 0.3, o, r);
      vquad(b, 'matte', '#f4f2ec', cx + ux, cy + hh * 0.27, cz + uz, w * 0.2, hh * 0.2, r);
    }
  } else {
    const sw = w / 3;
    vquad2(b, 'matte', '#1f8a4c', cx - sw, cy, cz, sw * 1.02, hh, rot);
    vquad2(b, 'matte', '#f4f2ec', cx, cy, cz, sw * 1.02, hh, rot);
    vquad2(b, 'matte', '#cf2b2b', cx + sw, cy, cz, sw * 1.02, hh, rot);
  }
}

/** Wavy mosaic strip on a horizontal plane, running along Z. */
function waveBand(b: LandmarkBatch, col: ColorIn, x0: number, y: number, z0: number, z1: number, dz: number, amp: number, freq: number, phase: number, width: number): void {
  const n = Math.max(1, Math.round((z1 - z0) / dz));
  for (let i = 0; i < n; i++) {
    const za = z0 + ((z1 - z0) * i) / n, zb = z0 + ((z1 - z0) * (i + 1)) / n;
    const xa = x0 + amp * Math.sin(za * freq + phase), xb = x0 + amp * Math.sin(zb * freq + phase);
    b.quad('matte', col, [xa - width / 2, y, za], [xa + width / 2, y, za], [xb + width / 2, y, zb], [xb - width / 2, y, zb], [0, 1, 0]);
  }
}

/* ================================================================ TOKYO ================================================================ */

const MODELS_TOKYO: LandmarkModelMap = {
  /* 1. Tokyo Station Marunouchi Building — 300 m red-brick facade, three domes. */
  'tokyo-station': {
    yaw: -HPI, // local +Z (facade) faces world -X (west); local +X runs along world +Z
    build(b) {
      const brick = '#9e4632', brickD = '#8a3b2a', cream = '#e4d6bc', stone = '#c9b79a', slate = '#4a545c', copper = '#5d7c74';
      const glass = '#22313f', lit = '#ffd78a';
      const FZ = 27.5;

      b.box('matte', stone, 0, 0, 0, 306, 2.6, 62);
      b.box('matte', brick, 0, 2.6, 0, 300, 25.4, 55);
      b.box('matte', stone, 0, 2.6, 0, 302, 1.0, 57);
      for (const y of [9.4, 16.0, 22.8]) {
        b.box('matte', cream, 0, y, FZ + 0.12, 301.6, 0.62, 0.55);
        b.box('matte', cream, 0, y, -FZ - 0.12, 301.6, 0.62, 0.55);
        b.box('matte', cream, -150.12, y, 0, 0.55, 0.62, 56.4);
        b.box('matte', cream, 150.12, y, 0, 0.55, 0.62, 56.4);
      }
      b.box('matte', cream, 0, 27.9, 0, 303, 1.1, 58);
      b.hipRoof('matte', slate, -75, 29.0, 0, 100, 5.4, 48, 0, 0.72);
      b.hipRoof('matte', slate, 75, 29.0, 0, 100, 5.4, 48, 0, 0.72);
      // rear + side elevations (cheap window grids)
      b.windows(0, 15.5, -FZ - 0.06, 230, 20, 40, 3, PI, { glass, lit, litChance: 0.25, pad: 0.32, seed: 11 });
      b.windows(-150.3, 15.5, 0, 44, 19, 6, 3, -HPI, { glass, lit, litChance: 0.25, pad: 0.3, seed: 12 });
      b.windows(150.3, 15.5, 0, 44, 19, 6, 3, HPI, { glass, lit, litChance: 0.25, pad: 0.3, seed: 13 });

      // arched window bay: cream surround + glass/warm pane
      const win = (x: number, yb: number, zf: number, w: number, h: number, isLit: boolean) => {
        archPanel(b, 'matte', cream, x, yb - 0.28, zf, w + 0.62, h + 0.56, 0, 0.05, 5);
        archPanel(b, isLit ? 'emissive' : 'glass', isLit ? lit : glass, x, yb, zf, w, h, 0, 0.1, 5);
      };

      // long wings: 18 bays x 3 storeys of arched windows + pilaster strips
      for (const s of [-1, 1]) {
        for (let i = 0; i < 18; i++) {
          const x = s * (28 + 5.333 * (i + 0.5));
          const k = (i * 5 + (s > 0 ? 3 : 0)) % 9;
          win(x, 4.3, FZ, 2.6, 5.6, k === 0 || k === 4);
          win(x, 11.0, FZ, 2.3, 4.6, k === 2 || k === 7);
          win(x, 17.6, FZ, 2.1, 3.9, k === 1 || k === 5 || k === 8);
        }
        for (let i = 0; i <= 18; i++) b.box('matte', cream, s * (28 + 5.333 * i), 2.9, FZ + 0.14, 0.5, 24.8, 0.4);
        // dormers + chimneys on the slate roof
        for (const k of [-2, -1, 0, 1, 2]) {
          const dx = s * 75 + k * 17.5;
          b.box('matte', brickD, dx, 30.0, 21.6, 2.8, 2.2, 1.6);
          b.hipRoof('matte', slate, dx, 32.2, 21.6, 3.4, 1.3, 3.0, 0, 0.2);
          vquad(b, 'glass', '#2a3b4b', dx, 31.2, 22.42, 1.2, 1.3, 0, 0);
        }
        for (const cx of [46, 104]) {
          b.box('matte', brickD, s * cx, 33.2, -8, 2.2, 5.8, 1.8);
          b.box('matte', cream, s * cx, 39.0, -8, 2.8, 0.55, 2.4);
        }
      }

      // end pavilions with gables and smaller domes
      for (const s of [-1, 1]) {
        const px = s * 137;
        b.box('matte', stone, px, 0, 0.5, 27.4, 2.6, 59.4);
        b.box('matte', brick, px, 2.6, 0.5, 26, 26.9, 58);
        for (const y of [9.4, 16.0, 22.8]) b.box('matte', cream, px, y, 29.62, 26.6, 0.66, 0.5);
        b.box('matte', cream, px, 27.6, 0.5, 27.6, 1.0, 59.6);
        b.hipRoof('matte', slate, px, 29.6, 0.5, 27.4, 5.0, 58, 0, 0.3);
        for (let i = 0; i < 4; i++) {
          const x = px + (i - 1.5) * 5.6;
          const q = (i + (s > 0 ? 1 : 0)) % 4;
          win(x, 4.3, 29.5, 2.5, 5.3, q === 0);
          win(x, 11.0, 29.5, 2.3, 4.5, q === 2);
          win(x, 17.6, 29.5, 2.1, 3.9, q === 1 || q === 3);
        }
        for (let i = 0; i < 5; i++) b.box('matte', cream, px + (i - 2) * 5.6, 2.9, 29.75, 0.7, 24.6, 0.5);
        archPanel(b, 'matte', cream, px, 3.2, 29.5, 6.2, 8.6, 0, 0.06, 6);
        archPanel(b, 'emissive', '#f6cd86', px, 3.7, 29.5, 4.8, 7.6, 0, 0.11, 6);
        gableFront(b, 'matte', cream, px, 30.2, 29.5, 26.4, 5.4, 0, 0.05);
        vdisc(b, 'glass', '#2a3b4b', px, 32.0, 29.5, 1.3, 0, 0.1, 10);
        // dome stack
        b.cyl('matte', cream, px, -1, 10.2, 9.4, 31.8, 5.8, 12, { cap: false });
        b.smoothSphere('matte', copper, px, 37.6, -1, 9.4, 6.8, 9.4, 14, 6);
        b.cyl('matte', cream, px, -1, 2.6, 2.3, 43.6, 3.6, 8);
        b.smoothSphere('matte', copper, px, 47.2, -1, 2.6, 2.2, 2.6, 10, 4);
        b.cone('metal', '#c9a24a', px, -1, 0.55, 49.2, 2.8, 6);
        // entrance canopy
        b.box('matte', cream, px, 4.25, 33.4, 10.4, 0.4, 4.8);
        b.box('metal', '#3a3835', px, 4.55, 33.4, 9.8, 0.35, 4.2);
        for (const k of [-4.4, 4.4]) b.cyl('matte', stone, px + k, 35.2, 0.32, 0.28, 0, 4.25, 6);
      }

      // central pavilion with huge portal, attic sign and octagonal dome
      b.box('matte', stone, 0, 0, 2.2, 55.6, 2.6, 61.6);
      b.box('matte', brick, 0, 2.6, 2.2, 54, 28.6, 60);
      for (const y of [9.4, 16.0, 22.8]) b.box('matte', cream, 0, y, 32.32, 55.2, 0.72, 0.5);
      b.box('matte', cream, 0, 27.6, 2.2, 56, 1.15, 61.4);
      for (const x of [-24.5, -14.7, -4.9, 4.9, 14.7, 24.5]) b.box('matte', cream, x, 2.9, 32.5, 1.15, 24.8, 0.6);
      archPanel(b, 'matte', cream, 0, 3.1, 32.2, 8.8, 10.6, 0, 0.07, 6);
      archPanel(b, 'glass', '#1c2731', 0, 3.6, 32.2, 7.2, 9.8, 0, 0.11, 6);
      archPanel(b, 'emissive', lit, 0, 3.6, 32.2, 3.6, 5.2, 0, 0.15, 5);
      for (const s of [-1, 1]) {
        for (const k of [1, 2]) {
          const x = s * 9.8 * k;
          win(x, 4.4, 32.2, 2.9, 5.4, (k === 1 && s > 0) || (k === 2 && s < 0));
          win(x, 11.2, 32.2, 2.7, 4.75, (k === 2 && s > 0));
          win(x, 17.9, 32.2, 2.5, 4.05, k === 1 && s < 0);
        }
      }
      win(0, 18.0, 32.2, 3.0, 4.1, true);
      // entrance canopy + columns
      b.box('matte', cream, 0, 4.35, 34.6, 16, 0.42, 5.8);
      b.box('metal', '#3a3835', 0, 4.77, 34.6, 15, 0.32, 5.0);
      hquad(b, 'glass', '#2b3d4c', 0, 5.11, 34.6, 13.6, 3.8);
      for (const k of [-6.8, 6.8]) b.cyl('matte', stone, k, 36.7, 0.4, 0.34, 0, 4.35, 8);
      // attic + sign
      b.box('matte', cream, 0, 31.15, 28.2, 34, 4.5, 8.2);
      b.box('matte', cream, 0, 35.35, 28.2, 35.8, 0.6, 9.0);
      b.box('matte', '#3c2a20', 0, 32.0, 32.22, 28.4, 3.1, 0.24);
      b.sign('TOKYO STATION', 0, 33.55, 32.42, 27.4, 2.95, 0, {
        bg: '#4a1a12', bg2: '#2c0f0a', fg: '#f6e8c9', accent: '#d8b36a', sub: 'MARUNOUCHI · TOKYO', font: 'serif', pattern: 'stripes',
      });
      // octagonal drum + dome + cupola
      b.cyl('matte', brickD, 0, 0, 14.9, 14.4, 31.15, 1.4, 8, { cap: false });
      b.cyl('matte', cream, 0, 0, 14.5, 13.9, 32.5, 6.2, 8, { cap: false });
      b.cyl('matte', cream, 0, 0, 15.1, 15.1, 37.8, 0.85, 8, { cap: false });
      for (let i = 0; i < 8; i++) {
        const a = (i + 0.5) / 8 * TAU, r0 = 14.25;
        vquad(b, 'glass', '#243444', Math.sin(a) * r0, 35.0, Math.cos(a) * r0, 2.6, 3.6, a, 0);
      }
      b.smoothSphere('matte', copper, 0, 38.65, 0, 14.0, 10.2, 14.0, 8, 6);
      b.cyl('matte', cream, 0, 0, 3.2, 2.8, 48.4, 3.6, 8);
      b.smoothSphere('matte', copper, 0, 52.0, 0, 3.2, 2.6, 3.2, 8, 4);
      b.cone('metal', '#c9a24a', 0, 0, 0.55, 54.5, 3.4, 6);
    },
  },

  /* 2. Mitsubishi Ichigokan Museum — restored 1894 red-brick Western building. */
  ichigokan: {
    build(b) {
      const brick = '#9c4a36', cream = '#e8dfcf', stone = '#c9bca8', slate = '#566068';
      const glass = '#243444', lit = '#ffd489';
      const FZ = 19; // front face
      // building occupies lz -26..+19, forecourt +19..+31
      b.box('matte', stone, 0, 0, -3.5, 62, 1.2, 47);
      b.box('matte', brick, 0, 1.2, -3.5, 60, 11.8, 45);
      for (const y of [7.25, 12.3]) {
        b.box('matte', cream, 0, y, -3.5, 61, 0.5, 46);
      }
      b.box('matte', cream, 0, 12.85, -3.5, 62.4, 0.75, 47.4); // cornice
      b.box('matte', cream, 0, 13.6, -3.5, 60.8, 0.75, 46); // parapet coping
      // balustrade posts on the cornice
      for (let i = 0; i <= 16; i++) b.box('matte', cream, -30 + i * 3.75, 14.35, FZ + 0.45, 0.45, 0.8, 0.35);
      b.box('matte', cream, 0, 15.0, FZ + 0.45, 61, 0.25, 0.45);
      // hipped slate roof
      b.hipRoof('matte', slate, 0, 13.5, -3.5, 58.8, 4.8, 43.8, 0, 0.62);
      // central projecting bay + pediment
      b.box('matte', brick, 0, 1.2, 19.3, 12.4, 12.4, 1.0);
      b.box('matte', cream, 0, 7.25, 19.85, 12.9, 0.5, 0.4);
      b.box('matte', cream, 0, 12.85, 19.85, 13.6, 0.8, 1.2);
      gableFront(b, 'matte', cream, 0, 13.65, 19.9, 13.6, 3.8, 0, 0.02);
      gableFront(b, 'matte', brick, 0, 14.15, 19.92, 9.6, 2.6, 0, 0.06);
      // clock in the pediment
      vdisc(b, 'gloss', '#b8944a', 0, 15.2, 19.95, 1.15, 0, 0.1, 12);
      vdisc(b, 'gloss', '#f6f2e6', 0, 15.2, 19.95, 0.92, 0, 0.11, 12);
      vquad(b, 'matte', '#2b2b2b', 0.02, 15.5, 20.0, 0.1, 0.62, 0, 0.08);
      vquad(b, 'matte', '#2b2b2b', 0.24, 15.24, 20.0, 0.56, 0.09, 0, 0.08);
      // windows: white stone surrounds + arched glass on two storeys
      const win = (x: number, yb: number, w: number, h: number, isLit: boolean, zf = FZ) => {
        archPanel(b, 'matte', cream, x, yb - 0.32, zf, w + 0.7, h + 0.62, 0, 0.05, 5);
        archPanel(b, isLit ? 'emissive' : 'glass', isLit ? lit : glass, x, yb, zf, w, h, 0, 0.1, 5);
      };
      const bayX = [-27, -20.3, -13.6, 13.6, 20.3, 27];
      bayX.forEach((x, i) => {
        win(x, 2.7, 2.7, 4.9, i === 1 || i === 4);
        win(x, 8.35, 2.5, 4.1, i === 0 || i === 3 || i === 5);
      });
      // central bay: pair of arched windows + door
      for (const s of [-1, 1]) {
        win(s * 3.3, 2.7, 2.5, 4.9, false, 19.8);
        win(s * 3.3, 8.35, 2.4, 4.1, s > 0, 19.8);
      }
      archPanel(b, 'matte', cream, 0, 1.25, 19.8, 3.4, 5.1, 0, 0.05, 5);
      archPanel(b, 'gloss', '#3a2c22', 0, 1.3, 19.8, 2.5, 4.5, 0, 0.1, 5);
      // white stone pilaster strips
      for (const s of [-1, 1]) for (const x of [10.2, 16.95, 23.65, 30.05]) b.box('matte', cream, s * x, 1.4, FZ + 0.22, 0.75, 11.3, 0.4);
      // side elevations
      b.windows(30.05, 7.6, -3.5, 36, 9.4, 5, 2, HPI, { glass, lit, litChance: 0.3, pad: 0.26, frame: cream, offset: 0.06, seed: 21 });
      b.windows(-30.05, 7.6, -3.5, 36, 9.4, 5, 2, -HPI, { glass, lit, litChance: 0.3, pad: 0.26, frame: cream, offset: 0.06, seed: 22 });
      // dormers (3 each side of the pediment)
      for (const s of [-1, 1]) for (const k of [0, 1, 2]) {
        const dx = s * (11.5 + k * 8.4);
        b.box('matte', cream, dx, 14.6, 11.2, 2.9, 2.1, 2.6);
        gableFront(b, 'matte', cream, dx, 16.7, 12.55, 3.1, 1.35, 0, 0.0);
        b.hipRoof('matte', slate, dx, 16.7, 11.2, 3.4, 1.4, 3.3, 0, 0.15);
        vquad(b, 'glass', '#263646', dx, 15.75, 12.55, 1.3, 1.4, 0, 0.04);
      }
      // chimneys
      for (const cx of [-23, -9, 9, 23]) {
        b.box('matte', brick, cx, 16.2, -9 + (Math.abs(cx) > 15 ? -5 : 3), 1.7, 5.6, 1.5);
        b.box('matte', cream, cx, 21.8, -9 + (Math.abs(cx) > 15 ? -5 : 3), 2.2, 0.5, 2.0);
      }
      // forecourt paving + path + hedges
      hquad(b, 'matte', '#c9bfae', 0, 0.035, 25.2, 63, 12.6);
      hquad(b, 'matte', '#d9d1c2', 0, 0.055, 25.2, 6.8, 12.6);
      for (const s of [-1, 1]) {
        b.box('matte', '#4c7a48', s * 10.5, 0.05, 25.0, 9.5, 0.75, 1.5);
        b.box('matte', '#447042', s * 22.5, 0.05, 25.0, 9.5, 0.75, 1.5);
      }
      // black iron fence with gate gap
      const fenceZ = 29.4;
      for (const [xa, xb] of [[-31, -3.6], [3.6, 31]] as [number, number][]) {
        const len = xb - xa, cx = (xa + xb) / 2;
        b.box('matte', '#1e1f22', cx, 1.85, fenceZ, len, 0.1, 0.1);
        b.box('matte', '#1e1f22', cx, 0.35, fenceZ, len, 0.08, 0.08);
        const n = Math.round(len / 2.75);
        for (let i = 0; i <= n; i++) b.box('matte', '#1e1f22', xa + (len * i) / n, 0.1, fenceZ, 0.11, 2.05, 0.11);
      }
      // gate piers + lamps on fence posts
      for (const s of [-1, 1]) {
        b.box('matte', cream, s * 3.9, 0, fenceZ, 0.95, 2.7, 0.95);
        b.box('matte', stone, s * 3.9, 2.7, fenceZ, 1.2, 0.25, 1.2);
        b.sphere('emissive', '#ffe2a6', s * 3.9, 3.5, fenceZ, 0.34, 0.42, 0.34, 6, 4);
      }
      for (const s of [-1, 1]) for (const x of [12, 25]) {
        b.box('matte', '#1e1f22', s * x, 0, fenceZ, 0.16, 3.6, 0.16);
        b.box('matte', '#1e1f22', s * x, 3.6, fenceZ, 0.5, 0.12, 0.5);
        b.box('emissive', '#ffe2a6', s * x, 3.78, fenceZ, 0.4, 0.55, 0.4);
        b.pyramid('matte', '#1e1f22', s * x, 4.33, fenceZ, 0.6, 0.3, 0.6);
      }
      // entrance canopy (iron + glass)
      b.box('metal', '#26292c', 0, 4.1, 21.8, 7.6, 0.22, 4.6);
      hquad(b, 'glass', '#3b4c5a', 0, 4.34, 21.8, 6.8, 3.8);
      for (const s of [-1, 1]) b.cyl('matte', '#26292c', s * 3.3, 23.6, 0.1, 0.1, 0, 4.1, 6);
      // museum sign on an iron frame beside the gate
      b.box('matte', '#1f2a24', 13.2, 0.1, 29.5, 0.18, 1.5, 0.18);
      b.box('matte', '#1f2a24', 22.2, 0.1, 29.5, 0.18, 1.5, 0.18);
      b.box('matte', '#1f2a24', 17.7, 1.25, 29.48, 9.6, 2.3, 0.18);
      b.sign('MITSUBISHI ICHIGOKAN MUSEUM', 17.7, 2.4, 29.62, 9.0, 2.0, 0, {
        bg: '#1c3529', bg2: '#10241b', fg: '#f1e7cf', accent: '#c9a85c', font: 'serif', border: true,
      });
    },
  },

  /* 3. Kabuki-za Theatre — traditional pavilion with tiered tile roofs + modern tower. */
  kabukiza: {
    yaw: -HPI, // front faces world -X (toward Ginza / Showa-dori)
    build(b) {
      const tile = '#434b53', tile2 = '#373e45', white = '#f2ede2', timber = '#3a2a20', red = '#b23224', gold = '#c9a24a';
      const glass = '#26394b', lit = '#ffd28a';
      const ZC = -12; // theatre centre (front at z=+12, back at z=-36)
      // stone podium
      b.box('matte', '#bfb6a6', 0, 0, ZC, 82, 1.6, 52);
      // ground storey body (white plaster)
      b.box('matte', white, 0, 1.6, ZC, 80, 13, 48);
      // dark timber posts & beams on the front
      for (let i = 0; i <= 12; i++) b.box('matte', timber, -39 + i * 6.5, 1.6, 12.1, 0.5, 13, 0.35);
      for (const y of [6.2, 13.0]) b.box('matte', timber, 0, y, 12.1, 80.6, 0.45, 0.38);
      for (const s of [-1, 1]) {
        for (let i = 0; i <= 6; i++) b.box('matte', timber, s * 40.1, 1.6, -34 + i * 7.3, 0.4, 13, 0.45);
        b.box('matte', timber, s * 40.1, 13.0, ZC, 0.38, 0.45, 48.4);
      }
      // white ground-floor windows / shoji screens + warm glow
      for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
        const x = s * (11 + i * 4.9);
        if (i < 2 && s > 0) continue; // entrance area
        vquad(b, 'matte', '#d9d1bf', x, 9.4, 12.14, 3.2, 3.4, 0, 0);
        vquad(b, (i + (s > 0 ? 1 : 0)) % 3 === 0 ? 'emissive' : 'glass', (i + (s > 0 ? 1 : 0)) % 3 === 0 ? lit : glass, x, 9.4, 12.16, 2.5, 2.7, 0, 0.02);
        for (let k = -1; k <= 1; k++) b.box('matte', timber, x + k * 0.8, 8.0, 12.2, 0.1, 2.8, 0.08);
      }
      // side walls: timber grids + panels
      for (const s of [-1, 1]) {
        for (const z of [-30, -18, -6, 6]) vquad(b, 'glass', glass, s * 40.15, 8.6, z, 7.5, 4.2, s * HPI, 0);
        for (const y of [6.2, 13.0]) b.box('matte', timber, s * 40.15, y, ZC, 0.38, 0.45, 48);
      }
      // eave band + first sweeping roof (irimoya)
      b.box('matte', '#f2ede2', 0, 14.35, ZC + 1, 85, 0.4, 53);
      b.hipRoof('matte', tile, 0, 14.7, ZC, 90, 3.8, 57, 0, 0.78);
      // upturned eave corners (first roof)
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        b.box('matte', tile2, sx * 44.2, 15.4, ZC + sz * 27.8, 3.0, 0.5, 2.2, sx * sz * 0.28);
        b.cone('matte', gold, sx * 45.6, ZC + sz * 28.8, 0.42, 15.9, 1.7, 5);
      }
      // second storey (set back)
      b.box('matte', white, 0, 17.4, ZC, 68, 5.6, 40);
      for (let i = 0; i <= 10; i++) b.box('matte', timber, -32.5 + i * 6.5, 17.4, 8.1, 0.42, 5.6, 0.32);
      for (const y of [17.8, 22.5]) b.box('matte', timber, 0, y, 8.1, 68.4, 0.4, 0.36);
      for (let i = 0; i < 8; i++) for (const s of [-1, 1]) {
        const x = s * (4.5 + i * 7.2);
        if (Math.abs(x) < 14) continue; // karahafu bay
        vquad(b, 'emissive', lit, x, 20.3, 8.14, 4.0, 3.0, 0, 0);
        vquad(b, 'matte', red, x, 20.3, 8.17, 0.16, 3.0, 0, 0.01);
      }
      // veranda railing (vermilion) along second storey
      b.box('matte', red, 0, 18.75, 10.4, 70, 0.22, 0.22);
      b.box('matte', red, 0, 17.75, 10.4, 70, 0.14, 0.14);
      for (let i = 0; i <= 22; i++) b.box('matte', red, -35 + i * 3.18, 17.6, 10.4, 0.14, 1.1, 0.14);
      hquad(b, 'matte', '#6b4a34', 0, 17.42, 10.4, 70, 3.4);
      // second roof
      b.hipRoof('matte', tile, 0, 23.0, ZC, 79, 4.0, 50, 0, 0.72);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        b.box('matte', tile2, sx * 38.6, 23.6, ZC + sz * 24.4, 2.8, 0.45, 2.0, sx * sz * 0.28);
        b.cone('matte', gold, sx * 39.8, ZC + sz * 25.2, 0.38, 24.1, 1.5, 5);
      }
      // third tier + top roof
      b.box('matte', white, 0, 26.7, ZC, 50, 3.3, 26);
      for (let i = 0; i <= 6; i++) b.box('matte', red, -24 + i * 8, 26.7, -ZC * 0 + 1.0, 0.45, 3.3, 0.3);
      b.hipRoof('matte', tile, 0, 30.0, ZC, 60, 4.6, 36, 0, 0.6);
      b.box('matte', gold, 0, 34.4, ZC, 22, 0.5, 1.1);
      for (const sx of [-1, 1]) {
        b.box('matte', gold, sx * 10.6, 34.4, ZC, 1.6, 0.9, 1.3);
        b.sphere('matte', gold, sx * 11.2, 35.5, ZC, 0.55, 0.65, 0.55, 6, 4);
      }

      // karahafu: ornate curved bow gable over the entrance
      {
        const zk = 13.2, n = 8, x0 = -14.5, x1 = 14.5, yBase = 17.5, rise = 5.0;
        const yOf = (u: number) => yBase + rise * Math.pow(Math.max(0, Math.cos(u * HPI)), 1.25);
        for (let i = 0; i < n; i++) {
          const ua = -1 + (2 * i) / n, ub = -1 + (2 * (i + 1)) / n;
          const xa = x0 + ((ua + 1) / 2) * (x1 - x0), xb = x0 + ((ub + 1) / 2) * (x1 - x0);
          const ya = yOf(ua), yb = yOf(ub);
          // dark tile band
          b.quad('matte', tile2, [xa, ya - 0.62, zk + 0.5], [xb, yb - 0.62, zk + 0.5], [xb, yb, zk + 0.5], [xa, ya, zk + 0.5], [0, 0, 1]);
          b.quad('matte', tile2, [xa, ya, zk + 0.5], [xb, yb, zk + 0.5], [xb, yb, zk - 0.9], [xa, ya, zk - 0.9], [0, 1, 0]);
          // white plaster tympanum below the bow
          const ba = Math.max(ya - 0.62, 17.4), bb = Math.max(yb - 0.62, 17.4);
          b.quad('matte', white, [xa, ba, zk + 0.2], [xb, bb, zk + 0.2], [xb, 17.4, zk + 0.2], [xa, 17.4, zk + 0.2], [0, 0, 1]);
          // gold trim strip following the bow
          b.quad('matte', gold, [xa, ya - 0.95, zk + 0.55], [xb, yb - 0.95, zk + 0.55], [xb, yb - 0.68, zk + 0.55], [xa, ya - 0.68, zk + 0.55], [0, 0, 1]);
        }
        // central gold pendant ornament
        vdisc(b, 'matte', gold, 0, 19.6, zk + 0.3, 1.15, 0, 0.35, 10);
        vdisc(b, 'matte', red, 0, 19.6, zk + 0.3, 0.55, 0, 0.4, 8);
        b.box('matte', gold, 0, 21.9, zk + 0.05, 0.5, 1.8, 0.5);
      }

      // entrance canopy, vermilion pillars, doors
      b.box('matte', '#f2ede2', 0, 7.35, 14.6, 20, 0.4, 8.2);
      b.hipRoof('matte', tile, 0, 7.75, 15.0, 22, 2.1, 9.4, 0, 0.55);
      for (const s of [-1, 1]) {
        column(b, s * 8.4, 17.6, 0.55, 1.6, 5.85, red, 8, '#8f1f18');
        archPanel(b, 'matte', '#e9dcc2', s * 4.6, 1.8, 12.2, 3.8, 5.6, 0, 0.05, 5);
        archPanel(b, 'emissive', lit, s * 4.6, 1.9, 12.2, 3.0, 4.8, 0, 0.1, 5);
      }
      archPanel(b, 'matte', gold, 0, 1.8, 12.2, 5.6, 6.6, 0, 0.05, 6);
      archPanel(b, 'glass', '#1b242c', 0, 1.9, 12.2, 4.7, 5.9, 0, 0.1, 6);
      archPanel(b, 'emissive', '#ffcf86', 0, 1.9, 12.2, 2.2, 3.8, 0, 0.14, 5);
      // horizontal KABUKIZA sign on the canopy fascia
      b.sign('KABUKIZA', 0, 8.75, 19.25, 15, 2.0, 0, {
        bg: '#1a1918', bg2: '#0e0d0c', fg: '#f7efdc', accent: '#c9302a', font: 'serif', label: 'KABUKI-ZA', sub: '歌舞伎座 · GINZA', border: true,
      });

      // red lanterns hanging from the eave beams (emissive cylinders; deep red base so the 2.6x boost stays red)
      const lantern = (x: number, topY: number, z: number, r = 0.44, h = 1.2) => {
        b.box('matte', '#1c1b1a', x, topY - 0.38, z, 0.1, 0.38, 0.1);
        b.cyl('emissive', '#8a120c', x, z, r, r * 0.92, topY - 0.4 - h, h, 8, { cap: false });
        b.cyl('matte', '#1c1b1a', x, z, r * 0.62, r * 0.55, topY - 0.4, 0.16, 6);
        b.cyl('matte', '#1c1b1a', x, z, r * 0.55, r * 0.62, topY - 0.4 - h - 0.16, 0.16, 6);
      };
      // dark timber eave beams the lanterns hang from
      b.box('matte', timber, 0, 13.95, 14.3, 86, 0.34, 0.45);
      b.box('matte', timber, 0, 22.25, 8.7, 78, 0.32, 0.42);
      b.box('matte', timber, 0, 7.55, 18.4, 21, 0.3, 0.4);
      for (let i = 0; i < 10; i++) lantern(-36 + i * 8, 13.95, 14.3);
      for (let i = 0; i < 8; i++) lantern(-28 + i * 8, 22.25, 8.7, 0.4, 1.05);
      for (const s of [-1, 1]) { lantern(s * 8.4, 7.55, 18.4, 0.62, 1.5); lantern(s * 17.6, 13.95, 14.3, 0.52, 1.25); }
      for (let i = 0; i < 4; i++) { lantern(-6.3 + i * 4.2, 7.55, 18.4, 0.32, 0.82); }

      // modern kabukiza tower behind
      const TZ = -28.5, TF = TZ + 12.5; // front face at lz = -16
      b.box('matte', '#8c9499', 0, 0, TZ, 29, 135, 25);
      b.box('matte', '#7d858b', 0, 1.6, TZ, 31, 3.2, 27);
      // front curtain wall grid + vertical concrete fins
      b.plane('matte', '#9ba2a7', 0, 80, TF + 0.01, 27, 104, 0, 0);
      b.windows(0, 82, TF + 0.05, 25, 100, 9, 24, 0, { glass: '#2c4459', lit: '#ffe0a0', litChance: 0.3, pad: 0.16, offset: 0.06, seed: 31 });
      for (let i = 0; i <= 8; i++) b.box('matte', '#b7bdc0', -12.5 + i * 3.125, 31, TF + 0.35, 0.55, 103, 0.75);
      b.box('matte', '#b7bdc0', 0, 133.5, TF + 0.3, 29.5, 2.0, 1.0);
      // side grids
      for (const s of [-1, 1]) {
        b.windows(s * 14.56, 78, TZ, 23, 100, 6, 17, s * HPI, { glass: '#2c4459', lit: '#ffe0a0', litChance: 0.22, pad: 0.2, offset: 0.05, seed: 32 + s });
      }
      // crown + roof plant + vertical 歌舞伎座 sign
      b.box('matte', '#7d858b', 0, 135, TZ, 23, 4.5, 19);
      b.box('matte', '#6d757b', 0, 139.5, TZ, 14, 2.6, 11);
      b.tube('metal', '#c8ccce', [6, 142, TZ - 3], [6, 152, TZ - 3], 0.22, 4);
      b.box('matte', '#2c2f33', 0, 72.5, TF + 0.9, 10.6, 52, 0.6);
      b.sign('歌舞伎座', 0, 98.5, TF + 1.3, 9.6, 49, 0, {
        bg: '#f5f0e4', bg2: '#e9e1cf', fg: '#171615', accent: '#b3241a', font: 'serif', weight: 900, vertical: true, border: true,
      });
      // horizontal KABUKIZA sign on the tower podium (above the theatre roofs)
      b.box('matte', '#22262a', 0, 38.5, TF + 0.5, 21, 5.2, 0.4);
      b.sign('KABUKIZA', 0, 41.1, TF + 0.8, 19.4, 4.2, 0, {
        bg: '#15171a', bg2: '#0c0e10', fg: '#f7f2e6', accent: '#c62f22', font: 'display', sub: '歌舞伎座 · GINZA', border: true,
      });
    },
  },

  /* 4. Imperial Palace Nijubashi — double-arch stone bridge, moat walls, Fushimi Yagura. */
  'imperial-palace': {
    // registry yaw PI/2: local +X = world -Z (bridge span across the moat), local +Z = world +X (palace side)
    build(b) {
      const stone = '#b3ab9b', stoneL = '#cfc6b4', stoneD = '#8f8879';
      const wallCols = ['#b8b4a7', '#a9a596', '#bfbaac', '#b1ad9f', '#a29d8e'];
      const tile = '#3b4248', plaster = '#f1ede2', wood = '#4a382b', pineCol = '#2c4a34';
      const PT = 8.4;  // palace-side terrace height
      const ST = 2.4;  // south bank terrace height
      const GAP = 9.2; // bridge landing gap half-length along local Z

      // ---- bridge deck: gentle arch x -20..+18, width 9
      const yDeck = (x: number) => 0.12 + 0.82 * Math.max(0, 1 - (x / 20) * (x / 20));
      const N = 10, xa0 = -20, xa1 = 18;
      for (let i = 0; i < N; i++) {
        const x0 = xa0 + ((xa1 - xa0) * i) / N, x1 = xa0 + ((xa1 - xa0) * (i + 1)) / N;
        const y0 = yDeck(x0), y1 = yDeck(x1);
        b.quad('matte', '#b9b1a1', [x0, y0, -4.4], [x1, y1, -4.4], [x1, y1, 4.4], [x0, y0, 4.4], [0, 1, 0]);
        for (const s of [-1, 1]) {
          const zi = s * 4.4, zo = s * 4.78;
          b.quad('matte', stoneL, [x0, y0, zo], [x1, y1, zo], [x1, y1 + 0.95, zo], [x0, y0 + 0.95, zo], [0, 0, s]);
          b.quad('matte', stone, [x0, y0, zi], [x1, y1, zi], [x1, y1 + 0.95, zi], [x0, y0 + 0.95, zi], [0, 0, -s]);
          b.quad('matte', stoneL, [x0, y0 + 0.95, zi], [x1, y1 + 0.95, zi], [x1, y1 + 0.95, zo], [x0, y0 + 0.95, zo], [0, 1, 0]);
        }
      }
      // balustrade posts along parapets + bronze lamp newels at both ends
      for (const s of [-1, 1]) {
        for (let i = 0; i <= 9; i++) {
          const x = xa0 + 1 + i * 4.0;
          b.box('matte', stoneL, x, yDeck(x) + 0.95, s * 4.6, 0.34, 0.42, 0.5);
        }
        for (const x of [xa0 - 0.2, xa1 + 0.2]) {
          const y = yDeck(x);
          b.box('matte', stoneL, x, Math.max(0, y - 0.3), s * 4.62, 0.82, 2.1, 0.82);
          b.box('matte', stone, x, Math.max(0, y - 0.3) + 2.1, s * 4.62, 1.02, 0.2, 1.02);
          b.tube('metal', '#3a3d38', [x, y + 1.5, s * 4.62], [x, y + 2.8, s * 4.62], 0.09, 4);
          b.sphere('emissive', '#ffe0a0', x, y + 3.02, s * 4.62, 0.28, 0.32, 0.28, 6, 4);
        }
      }
      // two stone arches reflected in the moat + central pier + abutments
      for (const cxA of [-7.2, 7.2]) {
        const rA = 5.2;
        for (const s of [-1, 1]) {
          const zf = s * 4.42;
          const hint: V3 = [0, 0, s];
          const segA = 8;
          for (let k = 0; k < segA; k++) {
            const a0 = (k / segA) * PI, a1 = ((k + 1) / segA) * PI;
            const ox0 = cxA + Math.cos(a0) * rA, oy0 = 0.1 + Math.sin(a0) * rA;
            const ox1 = cxA + Math.cos(a1) * rA, oy1 = 0.1 + Math.sin(a1) * rA;
            const ix0 = cxA + Math.cos(a0) * (rA + 0.9), iy0 = 0.1 + Math.sin(a0) * (rA + 0.9);
            const ix1 = cxA + Math.cos(a1) * (rA + 0.9), iy1 = 0.1 + Math.sin(a1) * (rA + 0.9);
            b.quad('matte', stoneL, [ox0, oy0, zf], [ox1, oy1, zf], [ix1, iy1, zf], [ix0, iy0, zf], hint);
            b.tri('matte', '#343a36', [cxA, 0.1, zf], [ox0, oy0, zf], [ox1, oy1, zf], hint);
          }
        }
      }
      b.box('matte', stone, 0, -1.4, 0, 3.4, 1.55, 9.0);
      b.box('matte', stone, -14.6, -1.4, 0, 2.6, 1.7, 9.2);
      b.box('matte', stone, 14.4, -1.4, 0, 2.8, 1.75, 9.2);
      for (const s of [-1, 1]) for (const [px, py, pw] of [[-12.8, 0.7, 1.2], [-1.8, 0.7, 1.6], [12.4, 0.8, 1.5]] as [number, number, number][]) {
        panel(b, 'matte', stoneD, px, py, s * 4.44, pw, 0.4, s > 0 ? 0 : PI, 0.02);
      }

      // ---- massive sloped Edo castle walls + raised lawns (both banks, leaving the bridge landing open)
      const wallRun = (lz0: number, lz1: number, seed: number) => {
        const n = Math.max(1, Math.round((lz1 - lz0) / 8));
        for (let i = 0; i < n; i++) {
          const z0 = lz0 + ((lz1 - lz0) * i) / n, z1 = lz0 + ((lz1 - lz0) * (i + 1)) / n;
          const c = wallCols[(i + seed) % wallCols.length];
          // palace side: 9.6 m sloped stone rampart rising straight from the waterline
          b.quad('matte', c, [14.8, -1.2, z0], [14.8, -1.2, z1], [20.6, PT, z1], [20.6, PT, z0], [-1, 0.35, 0]);
          b.quad('matte', '#5a7a4e', [17.75, 3.6, z0], [17.75, 3.6, z1], [20.5, PT, z1], [20.5, PT, z0], [-1, 0.35, 0]);
          b.quad('matte', stoneL, [20.4, PT, z0], [20.4, PT, z1], [21.2, PT, z1], [21.2, PT, z0], [0, 1, 0]);
          b.quad('matte', '#4f6b45', [21.2, PT, z0], [21.2, PT, z1], [43, PT, z1], [43, PT, z0], [0, 1, 0]);
          b.quad('matte', '#54704a', [43, PT, z0], [43, PT, z1], [52, 0.05, z1], [52, 0.05, z0], [0.7, 0.6, 0]);
          // protruding ashlar blocks for scale/texture
          if (i % 2 === 0) {
            const tB = 0.3 + ((i + seed) % 3) * 0.12;
            const bx = 14.8 + (20.6 - 14.8) * tB, by = -1.2 + (PT + 1.2) * tB;
            b.box('matte', (i + seed) % 2 ? stoneD : '#c6c1b3', bx - 0.15, by - 0.9, (z0 + z1) / 2, 0.85, 1.8, 2.4, 0);
          }
          // south bank: lower sloped embankment + raised lawn
          b.quad('matte', wallCols[(i + seed + 2) % wallCols.length], [-14.8, -1.2, z0], [-14.8, -1.2, z1], [-19.8, ST, z1], [-19.8, ST, z0], [1, 0.35, 0]);
          b.quad('matte', '#5f7f52', [-17.3, 0.75, z0], [-17.3, 0.75, z1], [-19.7, ST, z1], [-19.7, ST, z0], [1, 0.35, 0]);
          b.quad('matte', stoneL, [-19.6, ST, z0], [-19.6, ST, z1], [-20.4, ST, z1], [-20.4, ST, z0], [0, 1, 0]);
          b.quad('matte', '#58754d', [-20.4, ST, z0], [-20.4, ST, z1], [-36, ST, z1], [-36, ST, z0], [0, 1, 0]);
          b.quad('matte', '#5d7a50', [-36, ST, z0], [-36, ST, z1], [-44, 0.05, z1], [-44, 0.05, z0], [-0.7, 0.6, 0]);
        }
      };
      wallRun(-84, -GAP, 0); wallRun(GAP, 84, 1);
      // vertical end faces closing the raised terraces at the landing gap edges + gate piers
      for (const s of [-1, 1]) {
        const z = s * GAP;
        b.quad('matte', stoneD, [20.6, 0, z], [43, 0, z], [43, PT, z], [20.6, PT, z], [0, 0, -s]);
        b.tri('matte', '#4f6b45', [43, 0, z], [52, 0, z], [43, PT, z], [0, 0, -s]);
        b.quad('matte', stoneD, [-20.4, 0, z], [-36, 0, z], [-36, ST, z], [-20.4, ST, z], [0, 0, -s]);
        b.tri('matte', '#58754d', [-36, 0, z], [-44, 0, z], [-36, ST, z], [0, 0, -s]);
        // palace landing gate piers + south landing gate piers
        b.box('matte', stoneD, 22.2, 0, z + s * 1.6, 9.5, 2.2, 3.2);
        b.box('matte', stone, 22.2, 2.2, z + s * 1.6, 8.8, 8.4, 2.6);
        b.box('matte', stoneL, 22.2, 10.6, z + s * 1.6, 9.6, 0.6, 3.4);
        b.box('matte', stoneD, -21.6, 0, z + s * 1.4, 7.2, 1.6, 2.8);
        b.box('matte', stone, -21.6, 1.6, z + s * 1.4, 6.6, 2.2, 2.3);
        b.box('matte', stoneL, -21.6, 3.8, z + s * 1.4, 7.2, 0.45, 2.8);
      }

      // ---- white dobei wall with tile cap along the palace terrace
      for (const [z0, z1] of [[-78, -50], [-36, -7.5], [24.5, 53], [60, 80]] as [number, number][]) {
        const len = z1 - z0, cz = (z0 + z1) / 2;
        b.box('matte', plaster, 25.8, PT, cz, 0.75, 2.2, len);
        b.box('matte', '#3f464d', 25.8, PT + 2.2, cz, 1.6, 0.4, len + 0.4);
        b.box('matte', stoneD, 25.8, PT, cz, 1.0, 0.55, len + 0.2);
        // small loophole windows
        for (let z = z0 + 4; z < z1 - 2; z += 6.5) vquad(b, 'matte', '#2d2a26', 25.38, PT + 1.25, z, 0.5, 0.7, -HPI, 0);
      }
      // ---- Fushimi Yagura corner turret on the palace terrace (near the bridge)
      const yagura = (tx: number, tz: number, baseY: number, w1: number, w2: number) => {
        b.box('matte', stone, tx, baseY, tz, w1 + 3.4, 2.6, w1 + 3.4);
        b.box('matte', stoneL, tx, baseY + 2.6, tz, w1 + 4.2, 0.5, w1 + 4.2);
        const y1 = baseY + 3.1;
        b.box('matte', plaster, tx, y1, tz, w1, 4.4, w1);
        for (const [dx, dz] of [[-w1 / 2, -w1 / 2], [0, -w1 / 2], [w1 / 2, -w1 / 2], [-w1 / 2, w1 / 2], [0, w1 / 2], [w1 / 2, w1 / 2], [-w1 / 2, 0], [w1 / 2, 0]]) b.box('matte', wood, tx + dx, y1, tz + dz, 0.44, 4.4, 0.44);
        for (const [dx, dz, r] of [[0, w1 / 2 + 0.25, 0], [0, -w1 / 2 - 0.25, PI], [w1 / 2 + 0.25, 0, HPI], [-w1 / 2 - 0.25, 0, -HPI]] as [number, number, number][]) {
          panel(b, 'matte', '#2d2a26', tx + dx, y1 + 1.3, tz + dz, w1 * 0.36, 1.8, r, 0.06);
          panel(b, 'matte', '#3b3029', tx + dx, y1 + 2.2, tz + dz, 0.3, 1.8, r, 0.08);
        }
        b.hipRoof('matte', tile, tx, y1 + 4.4, tz, w1 + 3.8, 2.6, w1 + 3.8, 0, 0.3);
        const y2 = y1 + 4.4 + 2.6 - 0.4;
        b.box('matte', plaster, tx, y2, tz, w2, 3.5, w2);
        for (const [dx, dz, r] of [[0, w2 / 2 + 0.05, 0], [0, -w2 / 2 - 0.05, PI], [w2 / 2 + 0.05, 0, HPI], [-w2 / 2 - 0.05, 0, -HPI]] as [number, number, number][]) {
          panel(b, 'matte', '#2d2a26', tx + dx, y2 + 1.1, tz + dz, w2 * 0.36, 1.5, r, 0.06);
        }
        b.hipRoof('matte', tile, tx, y2 + 3.5, tz, w2 + 3.4, 2.9, w2 + 3.4, 0, 0.25);
        b.sphere('matte', '#c9a24a', tx, y2 + 6.9, tz, 0.5, 0.6, 0.5, 6, 4);
        b.cone('matte', '#c9a24a', tx, tz, 0.45, y2 + 7.1, 2.0, 5);
      };
      yagura(29.5, 17.5, PT, 9.6, 6.8);
      yagura(29, -47, PT, 6.8, 4.6);

      // ---- stone lanterns
      const lantern = (x: number, y0: number, z: number) => {
        b.box('matte', stoneD, x, y0, z, 1.1, 0.35, 1.1);
        b.cyl('matte', stoneL, x, z, 0.32, 0.26, y0 + 0.35, 1.5, 6);
        b.box('matte', stone, x, y0 + 1.85, z, 0.95, 0.28, 0.95);
        b.box('matte', stoneL, x, y0 + 2.13, z, 0.68, 0.72, 0.68);
        panel(b, 'emissive', '#ffdd9a', x, y0 + 2.3, z + 0.35, 0.34, 0.4, 0, 0.02);
        b.pyramid('matte', stoneD, x, y0 + 2.85, z, 1.2, 0.55, 1.2);
        b.sphere('matte', stoneL, x, y0 + 3.5, z, 0.16, 0.2, 0.16, 5, 3);
      };
      lantern(-25.5, 0, 8.0); lantern(-25.5, 0, -8.0);
      lantern(24.6, PT, 33); lantern(24.6, PT, -13);
      lantern(-23.5, ST, 28); lantern(-23.5, ST, -22);
      lantern(-24, ST, 60); lantern(-24, ST, -55);

      // ---- black pines (palace terrace, south terrace, landing)
      pine(b, 33, PT, -9, 10.5, 5.0, pineCol);
      pine(b, 35, PT, -26, 9.2, 4.6, pineCol);
      pine(b, 32.5, PT, 36, 10.0, 4.8, pineCol);
      pine(b, 34, PT, 62, 9.4, 4.5, pineCol);
      pine(b, 33, PT, -66, 10.2, 4.9, pineCol);
      pine(b, 36, PT, 76, 8.6, 4.3, pineCol);
      pine(b, -25.5, ST, 24, 9.8, 4.7, pineCol);
      pine(b, -27, ST, -18, 9.0, 4.4, pineCol);
      pine(b, -26.5, ST, -40, 9.6, 4.6, pineCol);
      pine(b, -27, ST, 44, 8.6, 4.2, pineCol);
      pine(b, -26, ST, 68, 9.2, 4.4, pineCol);
      pine(b, -27.5, ST, -64, 8.4, 4.1, pineCol);
      pine(b, -28, 0, 20, 8.4, 4.2, pineCol);
      // dense tree cover on both banks (the moat sides are wooded in reality)
      let seed = 7;
      const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      for (let z = -80; z <= 80; z += 5.5) {
        if (Math.abs(z) < 13) continue;
        const j = (): number => (rnd() - 0.5) * 2.4;
        const nearTurret = Math.abs(z - 17.5) < 8 || Math.abs(z + 47) < 6.5;
        const px = 27.5 + rnd() * (nearTurret ? 0.6 : 13);
        if (rnd() < 0.55) pine(b, px, PT, z + j(), 7.5 + rnd() * 4.5, 3.6 + rnd() * 1.6, pineCol);
        else pine(b, px, PT, z + j(), 6.5 + rnd() * 4, 3.8 + rnd() * 1.8, '#3a6244');
        const sx = -22.2 - rnd() * 11;
        if (rnd() < 0.5) pine(b, sx, ST, z + j() + 2.5, 7 + rnd() * 4, 3.4 + rnd() * 1.5, pineCol);
        else pine(b, sx, ST, z + j() + 2.5, 6 + rnd() * 3.5, 3.6 + rnd() * 1.6, '#3d6848');
      }

      // ---- paved landings + wooden gate marker sign with IMPERIAL PALACE / NIJUBASHI
      hquad(b, 'matte', '#b3ada0', -30, 0.03, 0, 28, 17.5);
      hquad(b, 'matte', '#b3ada0', 28, 0.03, 0, 20, 17.5);
      for (const x of [-32.2, -31.4]) b.box('matte', '#5a4028', x, 0, 5.6, 0.26, 4.6, 0.26);
      b.box('matte', '#6b4c30', -31.8, 3.1, 5.6, 1.5, 0.3, 7.4);
      b.box('matte', '#3d2c1c', -31.8, 3.45, 5.6, 0.3, 2.8, 7.4);
      b.sign('IMPERIAL PALACE\nNIJUBASHI', -31.98, 4.9, 5.6, 7.0, 2.6, -HPI, {
        bg: '#402c1a', bg2: '#2a1c10', fg: '#f3e5c4', accent: '#d2a654', font: 'serif', sub: '皇居 · 二重橋', border: true,
      });
    },
  },

  /* 5. Ginza Wako — neoclassical corner store with clock tower (aligned to Chuo-dori / Harumi-dori). */
  'ginza-wako': {
    yaw: 0.86, // local -X faces Chuo-dori, local +Z faces Harumi-dori and the Ginza 4-chome crossing
    build(b) {
      // Footprint from the OSM outline: a 29 x 33 m block with a rounded corner (r 9 m) at the -X/+Z street corner.
      const OX = 8.26, OZ = -4.96;
      const U0 = -18, U1 = 11, W0 = -16, W1 = 16, RC = 9, UC = U0 + RC, WC = W1 - RC;
      const P = (u: number, w: number): [number, number] => [u + OX, w + OZ];
      const stone = '#d3bf9e', stoneL = '#e0cfb1', stoneD = '#b7a17e', copper = '#6c9183', glass = '#263544', bronze = '#3a3128';
      const H0 = 5.6, HT = 30.2;
      const [ax, az] = P((UC + U1) / 2, (W0 + W1) / 2), aw = U1 - UC, ad = W1 - W0;
      const [bx, bz] = P((U0 + UC) / 2, (W0 + WC) / 2), bw = UC - U0, bd = WC - W0;
      const [drx, drz] = P(UC, WC);
      // ---- massing: two blocks and the corner drum ----
      const blocks: [number, number, number, number][] = [[ax, az, aw, ad], [bx, bz, bw, bd]];
      for (const [x, z, w, d] of blocks) b.box('matte', stone, x, 0, z, w, HT, d);
      b.cyl('matte', stone, drx, drz, RC, RC, 0, HT, 20, { cap: false });
      for (const [x, z, w, d] of blocks) {
        b.box('matte', stoneD, x, 0, z, w + 0.3, 1.2, d + 0.3);
        b.box('matte', stoneL, x, H0 - 0.15, z, w + 0.5, 0.75, d + 0.5);
        b.box('matte', stoneL, x, 21.6, z, w + 0.35, 0.5, d + 0.35);
        b.box('matte', stoneL, x, HT - 1.0, z, w + 1.0, 1.0, d + 1.0);
        b.box('matte', stoneD, x, HT, z, w - 0.6, 1.4, d - 0.6);
        b.box('matte', '#6d6a62', x, HT + 0.02, z, w - 0.9, 0.06, d - 0.9);
      }
      b.cyl('matte', stoneD, drx, drz, RC + 0.15, RC + 0.15, 0, 1.2, 20, { cap: false });
      for (const [y, h, r] of [[H0 - 0.15, 0.75, RC + 0.4], [21.6, 0.5, RC + 0.32], [HT - 1.0, 1.0, RC + 0.65]] as [number, number, number][]) b.cyl('matte', stoneL, drx, drz, r, r, y, h, 20, { cap: false });
      b.cyl('matte', stoneD, drx, drz, RC - 0.3, RC - 0.3, HT, 1.4, 20, { cap: false });
      b.cyl('matte', '#6d6a62', drx, drz, RC - 0.4, RC - 0.4, HT, 0.06, 20);
      // ---- upper floors: interior-mapped windows between stone piers ----
      const FY0 = H0 + 0.75, FY1 = HT - 1.15, cyU = (FY0 + FY1) / 2, hU = FY1 - FY0;
      const face = (u: number, w: number, len: number, rot: number, seed: number): void => b.windows(u + OX, cyU, w + OZ, len, hU, Math.max(1, Math.round(len / 3.7)), 5, rot, { wall: stone, pad: 0.2, offset: 0.06, seed });
      face(U0, (W0 + WC) / 2, WC - W0, -HPI, 51);
      face((UC + U1) / 2, W1, U1 - UC, 0, 52);
      face(U1, (W0 + W1) / 2, W1 - W0, HPI, 53);
      face((U0 + U1) / 2, W0, U1 - U0, PI, 54);
      const facet = (k: number): { x: number; z: number; rot: number } => { const a = Math.PI - (k + 0.5) * (Math.PI / 8); const nx = Math.cos(a), nz = Math.sin(a); return { x: drx + nx * RC, z: drz + nz * RC, rot: Math.atan2(nx, nz) }; };
      const FW = 2 * RC * Math.sin(Math.PI / 16);
      for (let k = 0; k < 4; k++) { const f = facet(k); b.windows(f.x, cyU, f.z, FW, hU, 1, 5, f.rot, { wall: stone, pad: 0.2, offset: 0.07, seed: 60 + k }); }
      const pier = (x: number, z: number, rot: number): void => b.box('matte', stoneL, x, H0 + 0.6, z, 0.8, HT - H0 - 1.7, 0.42, rot);
      for (let i = 0; i <= 6; i++) { const [x, z] = P(U0 - 0.14, W0 + (i / 6) * (WC - W0)); pier(x, z, -HPI); }
      for (let i = 0; i <= 5; i++) { const [x, z] = P(UC + (i / 5) * (U1 - UC), W1 + 0.14); pier(x, z, 0); }
      for (let k = 0; k <= 4; k++) { const a = Math.PI - k * (Math.PI / 8); const nx = Math.cos(a), nz = Math.sin(a); pier(drx + nx * (RC + 0.14), drz + nz * (RC + 0.14), Math.atan2(nx, nz)); }
      // wrought-iron balcony on the first floor of the two street fronts
      const rail = (x0: number, z0: number, x1: number, z1: number): void => {
        const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.round(len / 0.5));
        b.tube('metal', '#1f2327', [x0, FY0 + 0.95, z0], [x1, FY0 + 0.95, z1], 0.035, 4);
        for (let i = 0; i <= n; i++) { const x = x0 + ((x1 - x0) * i) / n, z = z0 + ((z1 - z0) * i) / n; b.box('metal', '#1f2327', x, FY0 - 0.05, z, 0.035, 1.0, 0.035); }
      };
      { const [x0, z0] = P(U0 - 0.75, W0); const [x1, z1] = P(U0 - 0.75, WC); rail(x0, z0, x1, z1); b.box('matte', stoneL, (x0 + x1) / 2, FY0 - 0.3, (z0 + z1) / 2, 0.9, 0.22, WC - W0); }
      { const [x0, z0] = P(UC, W1 + 0.75); const [x1, z1] = P(U1, W1 + 0.75); rail(x0, z0, x1, z1); b.box('matte', stoneL, (x0 + x1) / 2, FY0 - 0.3, (z0 + z1) / 2, U1 - UC, 0.22, 0.9); }
      for (let k = 0; k < 4; k++) { const f0 = facet(k), f1 = facet(k + 0.5); void f1; const a = Math.PI - (k + 0.5) * (Math.PI / 8); const nx = Math.cos(a), nz = Math.sin(a); rail(f0.x + nx * 0.8 - nz * FW * 0.45, f0.z + nz * 0.8 + nx * FW * 0.45, f0.x + nx * 0.8 + nz * FW * 0.45, f0.z + nz * 0.8 - nx * FW * 0.45); }
      // ---- ground floor: shopfronts with real interiors, a stone fascia and the Wako name ----
      const fasciaY = H0 - 1.3, fasciaH = 1.0;
      const shop = (x: number, z: number, len: number, rot: number, seed: number): void => b.shopfront(x, 0.2, z, len, H0 - 1.6, rot, { bay: 4.6, wall: stoneD, seed, offset: 0.06 });
      { const [x, z] = P(U0, (W0 + WC) / 2); shop(x, z, WC - W0, -HPI, 71); const [fx, fz] = P(U0 - 0.14, (W0 + WC) / 2); b.box('matte', stoneL, fx, fasciaY, fz, 0.3, fasciaH, WC - W0 + 0.3); }
      { const [x, z] = P((UC + U1) / 2, W1); shop(x, z, U1 - UC, 0, 72); const [fx, fz] = P((UC + U1) / 2, W1 + 0.14); b.box('matte', stoneL, fx, fasciaY, fz, U1 - UC + 0.3, fasciaH, 0.3); }
      b.cyl('matte', stoneL, drx, drz, RC + 0.16, RC + 0.16, fasciaY, fasciaH, 20, { cap: false });
      for (let k = 0; k < 4; k++) { const f = facet(k); if (k === 1 || k === 2) continue; shop(f.x, f.z, FW, f.rot, 73 + k); }
      // corner entrance under a bronze-and-glass canopy
      for (const k of [1, 2]) { const f = facet(k); b.entrance(f.x, f.z, f.rot, 2.9, 3.9, { wall: stoneL, trim: stoneL, door: bronze, glass: '#1f2c36', y0: 0.2, canopy: k === 1 ? 2.4 : 0 }); }
      const wakoStyle = { bg: '#16242e', bg2: '#0d1820', fg: '#f4ecd8', accent: '#c9a24a', font: 'serif' as const, weight: 800, border: true, sub: 'GINZA · SINCE 1932' };
      { const [x, z] = P((UC + U1) / 2, W1 + 0.32); b.sign('WAKO', x, fasciaY + fasciaH / 2, z, 6.6, 0.88, 0, wakoStyle); }
      { const [x, z] = P(U0 - 0.32, (W0 + WC) / 2); b.sign('WAKO', x, fasciaY + fasciaH / 2, z, 6.6, 0.88, -HPI, wakoStyle); }
      { const f = facet(1); b.sign('WAKO', f.x + Math.cos(Math.PI - 1.5 * Math.PI / 8) * 0.34, fasciaY + fasciaH / 2, f.z + Math.sin(Math.PI - 1.5 * Math.PI / 8) * 0.34, 3.3, 0.82, f.rot, { ...wakoStyle, sub: undefined }); }
      // ---- clock tower above the corner ----
      b.box('matte', stone, drx, HT + 0.1, drz, 8.6, 10.4, 8.6, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('matte', stoneL, drx + sx * 4.1, HT + 0.1, drz + sz * 4.1, 1.2, 10.4, 1.2);
      b.box('matte', stoneL, drx, HT + 9.2, drz, 9.6, 0.8, 9.6, 0);
      b.box('matte', stone, drx, HT + 10.0, drz, 7.4, 3.2, 7.4, 0);
      b.box('matte', stoneL, drx, HT + 13.0, drz, 8.4, 0.6, 8.4, 0);
      const CY = HT + 5.2;
      for (const [r, off] of [[0, 4.35], [HPI, 4.35], [PI, 4.35], [-HPI, 4.35]] as [number, number][]) {
        const [qx, qz] = rp(0, off, r);
        vdisc(b, 'gloss', '#b8944a', drx + qx, CY, drz + qz, 2.35, r, 0.06, 14);
        vdisc(b, 'emissive', '#fff0c8', drx + qx, CY, drz + qz, 1.95, r, 0.09, 14);
        vquad(b, 'matte', '#2a2622', drx + qx, CY + 0.55, drz + qz, 0.16, 1.2, r, 0.13);
        const [hx, hz] = rp(-0.5, 0.14, r);
        vquad(b, 'matte', '#2a2622', drx + qx + hx, CY + 0.25, drz + qz + hz, 1.05, 0.14, r, 0.0);
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * TAU;
          const [tx, tz] = rp(Math.cos(a) * 1.62, 0.15, r);
          vquad(b, 'matte', '#3a3229', drx + qx + tx, CY + Math.sin(a) * 1.62, drz + qz + tz, 0.16, 0.32, r, 0.0);
        }
      }
      b.cyl('matte', stoneL, drx, drz, 4.4, 4.2, HT + 13.6, 2.6, 12, { cap: false });
      b.smoothSphere('gloss', copper, drx, HT + 16.0, drz, 4.4, 4.6, 4.4, 14, 6);
      b.cyl('metal', '#c9a24a', drx, drz, 0.32, 0.2, HT + 20.4, 2.6, 6);
      b.sphere('metal', '#d4b05a', drx, HT + 23.3, drz, 0.42, 0.5, 0.42, 6, 4);
      // lamp posts on the pavement
      for (const [u, w] of [[-15.5, W1 + 1.4], [-3.5, W1 + 1.4], [8.0, W1 + 1.4]] as [number, number][]) {
        const [px, pz] = P(u, w);
        b.tube('matte', '#23282c', [px, 0, pz], [px, 5.2, pz], 0.1, 4);
        b.sphere('emissive', '#ffe1a4', px, 5.4, pz, 0.3, 0.36, 0.3, 6, 4);
      }
    },
  },
};

/* ================================================================ SYDNEY ================================================================ */

const MODELS_SYDNEY: LandmarkModelMap = {
  /* 6. Sydney Opera House — interlocking white sails on a red-brown granite podium. */
  'opera-house': {
    // registry yaw -PI/2: local +X = world +Z (south, forecourt side), local +Z = world -X (west)
    build(b) {
      const granite = '#9b6451', graniteL = '#b59a88', white = '#f6f3ec', cream = '#efe6d2', glass = '#2b3f52', bronze = '#4a3f34';
      const PED = 9.2;
      // podium (rounded rectangle 112 x 76 x 9.2)
      b.extrude('matte', granite, roundedPts(112, 76, 9, 3), 0, PED);
      hquad(b, 'matte', graniteL, 0, PED + 0.03, 0, 94, 62);
      // upper plinth strip under the halls
      b.box('matte', '#a88d7e', 2, PED, 0, 92, 0.5, 64);
      // forecourt paving + promenade strips + monumental steps (south end = local +X)
      hquad(b, 'matte', '#b8aa9b', 60, 0.05, 0, 14, 60);
      hquad(b, 'matte', '#b3a696', 0, 0.045, 45, 146, 11);
      hquad(b, 'matte', '#b3a696', 0, 0.045, -45, 146, 11);
      for (let i = 0; i < 8; i++) {
        const h = 8.6 - i * 1.08;
        b.box('matte', '#b7a79a', 57.2 + i * 1.45, 0, 0, 1.5, h, 48 - i * 0.8);
      }
      // side cheek walls of the steps
      for (const s of [-1, 1]) b.box('matte', granite, 61, 0, s * 25.2, 12.4, 6.4, 2.2);

      // sail shell generator: broad hooded white sail. Base at x=xb, sweeps forward (-X) by L, rises H.
      const sail = (xb: number, zc: number, W: number, H: number, L: number, n = 6) => {
        const y0 = PED + 0.35;
        const R: V3[] = [], EL: V3[] = [], ER: V3[] = [];
        for (let i = 0; i <= n; i++) {
          const t = i / n, th = t * HPI;
          const fwd = 1 - Math.cos(th);
          const rx = xb - L * fwd, ry = y0 + H * Math.sin(th);
          // edges stay near the base and lower, so each shell presents a broad curved sail face from the side
          const ex = xb - L * 0.16 * fwd, ey = y0 + H * 0.6 * Math.sin(th) * (0.78 + 0.22 * Math.cos(th));
          const ez = (W / 2) * Math.pow(Math.cos(th), 0.5);
          R.push([rx, ry, zc]); EL.push([ex, ey, zc - ez]); ER.push([ex, ey, zc + ez]);
        }
        EL[n] = R[n]; ER[n] = R[n];
        for (const E of [EL, ER]) {
          const sgn = E === EL ? -1 : 1;
          const M: V3[] = [];
          for (let i = 0; i <= n; i++) {
            const t = i / n, bulge = Math.sin(t * PI);
            M.push([(R[i][0] + E[i][0]) / 2 - 0.03 * L * bulge, (R[i][1] + E[i][1]) / 2 + 0.04 * W * bulge, (R[i][2] + E[i][2]) / 2]);
          }
          for (let i = 0; i < n; i++) {
            const hint: V3 = [0.35, 0.55, sgn * 0.55];
            const uh: V3 = [-0.35, -0.55, -sgn * 0.55];
            b.quad('matte', cream, R[i], R[i + 1], M[i + 1], M[i], hint);
            b.quad('matte', '#d5cebe', R[i], R[i + 1], M[i + 1], M[i], uh);
            b.quad('matte', white, M[i], M[i + 1], E[i + 1], E[i], hint);
            b.quad('matte', '#e0dacb', M[i], M[i + 1], E[i + 1], E[i], uh);
          }
        }
        // raised crisp ridge spine following the crest
        const SL: V3[] = [], SR: V3[] = [];
        for (let i = 0; i <= n; i++) {
          const t = i / n, w = 1.15 * Math.sin(t * PI) + 0.22;
          const lift = 0.12 + 0.25 * Math.sin(t * PI);
          SL.push([R[i][0] - lift, R[i][1] + 0.22, R[i][2] - w]);
          SR.push([R[i][0] - lift, R[i][1] + 0.22, R[i][2] + w]);
        }
        for (let i = 0; i < n; i++) {
          b.quad('matte', '#fcfaf4', SL[i], SL[i + 1], SR[i + 1], SR[i], [0.3, 1, 0]);
          b.quad('matte', '#ddd6c8', SL[i], SL[i + 1], SR[i + 1], SR[i], [-0.3, -1, 0]);
        }
      };

      // hall: low base + glowing foyer glazing + cascade of 4 shells + 2 outer side shells
      const hall = (zc: number, arr: [number, number, number, number][], flip: number, outer: [number, number, number, number][]) => {
        arr.forEach(([xb, W, H, L], i) => sail(xb, zc + (i % 2 ? 1.4 * flip : -1.4 * flip), W, H, L));
        outer.forEach(([xb, W, H, L]) => sail(xb, zc + flip * 13.4, W, H, L, 5));
        // stepped plinth + glazed foyer base
        b.box('matte', '#c2b1a3', 0, PED, zc, 86, 1.1, 24.6);
        b.box('matte', '#dfd8ca', 0, PED + 1.1, zc, 80, 1.5, 20.6);
        // glowing glass foyers along both long sides (shorter strip above a pale base wall)
        for (const s of [-1, 1]) {
          b.windows(0, PED + 5.0, zc + s * 10.36, 62, 5.2, 13, 2, s > 0 ? 0 : PI, {
            glass: '#3a5468', lit: '#ffdc9c', litChance: 0.62, pad: 0.1, frame: '#efe9dc', offset: 0.06, seed: 60 + Math.round(zc + s),
          });
          b.box('matte', '#efe9dc', 0, PED + 7.9, zc + s * 10.5, 66, 1.1, 0.55);
          b.box('matte', '#d7cfc1', 0, PED + 1.1, zc + s * 10.4, 66, 1.5, 0.55);
        }
        // tall glass mouth facing north (local -X) with bronze mullions and a warm lobby strip
        const frontX = Math.min(...arr.map(([xb, , , L]) => xb - L)) - 1.2;
        const topH = arr[arr.length - 1][2];
        const gh = topH * 0.72;
        vquad(b, 'gloss', '#4d7186', frontX, PED + 1.6 + gh / 2, zc, 14.5, gh, -HPI, 0);
        for (let k = -2; k <= 2; k++) {
          b.box('metal', bronze, frontX - 0.22, PED + 1.5, zc + k * 2.9, 0.34, gh, 0.34);
        }
        vquad(b, 'emissive', '#ffd490', frontX - 0.1, PED + 3.3, zc, 10.5, 2.4, -HPI, 0);
        b.box('metal', bronze, frontX - 0.15, PED + 1.1 + gh * 0.5, zc, 0.42, 0.3, 15);
      };
      // Concert Hall (west, local +Z) — tallest shell ~68 m
      hall(16.5, [[34, 34, 58, 36], [14, 30, 46, 29], [-6, 26, 34, 21], [-25, 22, 23, 14]], 1, [[18, 13, 27, 15], [0, 11, 18, 10]]);
      // Joan Sutherland Theatre (east, local -Z)
      hall(-17.0, [[36, 32, 52, 33], [17, 28, 41, 26], [-2, 24, 30, 19], [-20, 20, 20, 12]], -1, [[20, 12, 24, 13], [3, 10, 16, 9]]);
      // Bennelong restaurant (small shell group, south-west corner)
      sail(26, 32.5, 12, 14, 10, 5); sail(12, 33.0, 10, 10, 8, 5);
      b.box('matte', bronze, 22, PED, 32.5, 18, 1.8, 9.5);
      vquad(b, 'emissive', '#ffd490', 12.6, PED + 2.8, 32.5, 9, 1.5, -HPI, 0);

      // podium signs: south forecourt face (facing local +X) and west waterfront face (local +Z)
      b.box('matte', '#1f2b33', 56.15, 5.4, 0, 0.25, 3.6, 27);
      b.sign('SYDNEY OPERA HOUSE', 56.32, 7.2, 0, 25.5, 3.1, HPI, {
        bg: '#18242c', bg2: '#0d161c', fg: '#f7f3ea', accent: '#d9a53a', font: 'serif', sub: 'BENNELONG POINT', border: true,
      });
      b.box('matte', '#1f2b33', -4, 5.5, 38.15, 27, 3.6, 0.25);
      b.sign('SYDNEY OPERA HOUSE', -4, 7.3, 38.32, 25.5, 3.1, 0, {
        bg: '#18242c', bg2: '#0d161c', fg: '#f7f3ea', accent: '#d9a53a', font: 'serif', sub: 'BENNELONG POINT', border: true,
      });
      // forecourt palms + flagpoles
      palm(b, 66, 14, 10, 0.25, 0.1, 1.05); palm(b, 66, -14, 9.2, 0.2, -0.12, 1.0);
      for (const z of [-4, 0, 4]) {
        b.tube('metal', '#e4e4e0', [49, 0, z + 30], [49, 15, z + 30], 0.1, 4);
      }
      flag(b, 'au', 49, 30, 9, 6.5, 4.4, 2.6, PI / 2 + 0.3);
      void PED;
    },
  },

  /* 7. Sydney Harbour Bridge — steel through-arch aligned with the Bradfield Highway / Cahill Expressway corridor. */
  'harbour-bridge': {
    yaw: -0.4816, // align local Z with the OSM bridge carriageways (they cross the water at ~-27.6 deg)
    build(b) {
      // Bridge frame origin in builder-local coords: world (-11.0, -788.5) relative to anchor (-95, -786).
      const OX = 73.3, OZ = -41.1;
      const steel = '#6f7a82', steelD = '#5f6a72', granite = '#b7a88d', graniteD = '#a5957b', asphalt = '#3d4044';
      // arch geometry: springs at lz=-300 and +156, crown 118 m at lz=-72; ribs at lx=+-20.5
      const Z0 = -300, Z1 = 156, ZM = (Z0 + Z1) / 2, HS = (Z1 - Z0) / 2;
      const archY = (lz: number) => 3.4 + 114.6 * (1 - ((lz - ZM) / HS) ** 2);
      const NSEG = 16;
      const nodeLz: number[] = [], nodeY: number[] = [];
      for (let i = 0; i <= NSEG; i++) { const u = -1 + (2 * i) / NSEG; const lz = ZM + u * HS; nodeLz.push(lz); nodeY.push(archY(lz)); }
      // deck strip (thin, at road level so traffic passes straight through)
      b.box('matte', asphalt, OX, 0.02, OZ + (Z0 + Z1) / 2 - 10, 45, 0.06, 520);
      // lane markings
      hquad(b, 'matte', '#e4e0d2', OX - 20.8, 0.092, OZ - 60, 0.22, 512);
      hquad(b, 'matte', '#e4e0d2', OX + 20.8, 0.092, OZ - 60, 0.22, 512);
      hquad(b, 'matte', '#e8c24a', OX + 1.2, 0.092, OZ - 60, 0.24, 512);
      for (let lz = -312; lz < 186; lz += 14) hquad(b, 'matte', '#d8d5c8', OX - 9.8, 0.092, OZ + lz, 0.18, 5.5);
      for (let lz = -312; lz < 186; lz += 14) hquad(b, 'matte', '#d8d5c8', OX + 12.4, 0.092, OZ + lz, 0.18, 5.5);
      // side girders + handrails
      for (const s of [-1, 1]) {
        b.box('metal', steelD, OX + s * 21.4, 0.1, OZ - 72, 1.0, 2.1, 500);
        b.box('metal', steel, OX + s * 21.4, 2.25, OZ - 72, 0.2, 0.2, 500);
        b.box('metal', steel, OX + s * 21.4, 1.2, OZ - 72, 0.14, 0.22, 500);
      }
      // arch ribs from tube segments
      for (const s of [-1, 1]) {
        const lx = OX + s * 20.5;
        for (let i = 0; i < NSEG; i++) {
          b.tube('metal', i % 2 ? steel : '#77828a', [lx, nodeY[i], OZ + nodeLz[i]], [lx, nodeY[i + 1], OZ + nodeLz[i + 1]], 1.55, 6);
        }
        // hangers (every node) down to deck edge
        for (let i = 1; i < NSEG; i++) {
          b.tube('metal', steelD, [lx, 0.35, OZ + nodeLz[i]], [lx, nodeY[i] - 1.0, OZ + nodeLz[i]], 0.2, 4);
        }
        // arch abutments
        b.box('matte', granite, lx, -1.4, OZ + Z0 - 2, 12.5, 9.4, 16);
        b.box('matte', granite, lx, -1.4, OZ + Z1 + 2, 12.5, 8.6, 15);
      }
      // cross bracing between the two ribs
      for (let i = 1; i < NSEG; i++) {
        const y = nodeY[i], lz = OZ + nodeLz[i];
        b.tube('metal', steel, [OX - 20.5, y + 0.3, lz], [OX + 20.5, y + 0.3, lz], 0.5, 4);
        if (i % 2 === 1 && i + 1 < NSEG) {
          const y2 = nodeY[i + 1], lz2 = OZ + nodeLz[i + 1];
          b.tube('metal', steelD, [OX - 20.5, y, lz], [OX + 20.5, y2, lz2], 0.38, 4);
          b.tube('metal', steelD, [OX + 20.5, y, lz], [OX - 20.5, y2, lz2], 0.38, 4);
        }
      }
      // four sandstone pylons (two at each shore) with stepped tops + flags
      const pylon = (lx: number, lz: number, side: number, flagKind?: 'au') => {
        const x = OX + lx, z = OZ + lz;
        b.box('matte', graniteD, x, -0.5, z, 11.6, 6.0, 12.2);
        b.box('matte', granite, x, 5.5, z, 10.4, 46.5, 11.0);
        b.box('matte', graniteD, x, 52.0, z, 8.8, 8.0, 9.4);
        b.box('matte', granite, x, 60.0, z, 10.2, 2.6, 10.8);
        b.box('matte', graniteD, x, 62.6, z, 6.2, 1.8, 6.6);
        // arched recesses on the faces toward the road (+/-X inward) and approach (+/-Z)
        archPanel(b, 'matte', '#8e8069', x - side * 5.24, 12, z, 3.4, 10.5, -side * HPI, 0.02, 5);
        archPanel(b, 'matte', '#8e8069', x, 12, z + (lz > 0 ? 5.54 : -5.54), 3.6, 11, lz > 0 ? 0 : PI, 0.02, 5);
        // buttress ribs
        for (const dz of [-3.4, 3.4]) b.box('matte', graniteD, x - side * 5.35, 5.5, z + dz, 0.7, 46.5, 1.3);
        // flagpole
        b.tube('metal', '#e2e2de', [x, 64.4, z], [x, 78.5, z], 0.13, 4);
        if (flagKind === 'au') {
          b.tube('metal', '#e2e2de', [x, 78.5, z], [x, 78.5, z], 0.1, 3);
          vquad2(b, 'matte', '#1c3f8f', x + 2.2, 76.4, z, 4.4, 2.5, 0);
          vquad2(b, 'matte', '#f4f4f0', x + 1.2, 77.1, z, 1.3, 0.55, 0);
          vquad2(b, 'matte', '#f4f4f0', x + 1.2, 77.1, z, 0.5, 1.3, 0);
          vquad2(b, 'matte', '#d23a34', x + 1.2, 77.1, z, 0.45, 0.45, 0);
        }
      };
      pylon(-28, -308, -1); pylon(28, -308, 1);
      pylon(-28, 166, -1, 'au'); pylon(28, 166, 1, 'au');
      // entrance gantry with sign across the southern approach
      for (const s of [-1, 1]) b.box('metal', steel, OX + s * 21.6, 0, OZ + 206, 1.1, 11.8, 1.1);
      b.box('metal', steelD, OX, 11.4, OZ + 206, 44.6, 0.9, 1.1);
      b.box('matte', '#1a2a35', OX, 7.2, OZ + 206.25, 27.5, 4.4, 0.3);
      b.sign('SYDNEY HARBOUR BRIDGE', OX, 9.4, OZ + 206.45, 26.5, 4.0, 0, {
        bg: '#12212c', bg2: '#0b151c', fg: '#f4f1e8', accent: '#e0b34a', font: 'display', sub: 'SYDNEY · AUSTRALIA', pattern: 'stripes', border: true,
      });
      // small pylon plaque sign facing south on the south-east pylon
      b.box('matte', '#1a2a35', OX + 28, 36.5, OZ + 166 + 5.62, 8.6, 3.4, 0.25);
      b.sign('SYDNEY HARBOUR BRIDGE', OX + 28, 38.2, OZ + 166 + 5.8, 8.2, 2.9, 0, {
        bg: '#12212c', bg2: '#0b151c', fg: '#f4f1e8', accent: '#e0b34a', font: 'display', sub: 'SYDNEY · AUSTRALIA', pattern: 'stripes', border: true,
      });
    },
  },

  /* 8. Sydney Tower Eye — 309 m shaft, golden turret and spire. */
  'sydney-tower': {
    build(b) {
      const shaftCol = '#b8b5ad', gold = '#c59a45', goldD = '#a87f33', goldL = '#d6ad57', glass = '#22313e', lit = '#ffe0a0';
      // podium base (35 x 35 x 10)
      b.box('matte', '#9d9990', 0, 0, 0, 35, 9.4, 35);
      b.box('matte', '#85827b', 0, 9.4, 0, 31.5, 0.7, 31.5);
      // glass storefront bands (front + both sides + back)
      b.windows(0, 4.6, 17.56, 29, 5.6, 9, 1, 0, { glass, lit, litChance: 0.6, pad: 0.08, offset: 0.06, seed: 81 });
      b.windows(17.56, 4.6, 0, 29, 5.6, 9, 1, HPI, { glass, lit, litChance: 0.5, pad: 0.08, offset: 0.06, seed: 82 });
      b.windows(-17.56, 4.6, 0, 29, 5.6, 9, 1, -HPI, { glass, lit, litChance: 0.5, pad: 0.08, offset: 0.06, seed: 83 });
      b.windows(0, 4.6, -17.56, 29, 5.6, 9, 1, PI, { glass, lit, litChance: 0.5, pad: 0.08, offset: 0.06, seed: 84 });
      // entry canopy
      b.box('matte', '#d8d4ca', 0, 4.9, 20.2, 15, 0.45, 5.4);
      b.box('metal', '#3b3e42', 0, 5.35, 20.2, 14, 0.28, 4.6);
      for (const sx of [-6.6, 6.6]) b.cyl('matte', '#c9c5bc', sx, 22.2, 0.32, 0.28, 0, 4.9, 6);
      // upper podium terrace elements
      b.box('matte', '#a7a39a', -9, 10.1, -6, 8, 2.6, 9);
      b.box('matte', '#a7a39a', 10, 10.1, -8, 7, 2.0, 7);
      // sign over the entrance
      b.box('matte', '#1c2832', 0, 6.0, 17.62, 22.5, 2.7, 0.25);
      b.sign('SYDNEY TOWER EYE', 0, 7.35, 17.82, 21.6, 2.3, 0, {
        bg: '#182430', bg2: '#0d1720', fg: '#f6ecd0', accent: '#e1b24c', font: 'display', sub: 'SYDNEY · 309 M', pattern: 'glow', border: true,
      });

      // main shaft (tapered 8.5 -> 250)
      b.cyl('matte', shaftCol, 0, 0, 5.8, 4.3, 10, 240.5, 12, { cap: false });
      // shaft fluting ribs (6 slim strips)
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.3;
        const cx = Math.cos(a), cz = Math.sin(a);
        b.quad('matte', '#a9a69e', [cx * 5.85, 12, cz * 5.85], [cx * 4.36, 248, cz * 4.36], [Math.cos(a + 0.16) * 4.36, 248, Math.sin(a + 0.16) * 4.36], [Math.cos(a + 0.16) * 5.85, 12, Math.sin(a + 0.16) * 5.85], [cx, 0, cz]);
      }
      // collars + glass lift strip on the shaft
      for (const [y, r] of [[92, 5.25], [176, 4.78]] as [number, number][]) {
        b.cyl('matte', '#96938c', 0, 0, r + 0.25, r + 0.25, y, 1.6, 12, { cap: false });
      }
      b.quad('glass', '#3c5060', [0.9, 12, 5.85], [-0.4, 130, 5.1], [0.6, 130, 5.1], [1.9, 12, 5.85], [0, 0, 1]);
      b.quad('glass', '#3c5060', [-0.4, 130, 5.1], [-1.3, 249, 4.38], [-0.3, 249, 4.38], [0.6, 130, 5.1], [0, 0, 1]);

      // turret from y=250
      b.cyl('matte', '#8d8b85', 0, 0, 5.0, 9.6, 250, 2.6, 16, { cap: false }); // flared collar
      // lower gold drum
      b.cyl('metal', gold, 0, 0, 12.2, 13.0, 252.6, 6.2, 16, { cap: false });
      // dark glass band 1
      b.cyl('glass', glass, 0, 0, 13.12, 13.35, 258.8, 4.0, 16, { cap: false });
      // mid gold drum
      b.cyl('metal', goldL, 0, 0, 13.35, 13.9, 262.8, 4.4, 16, { cap: false });
      // observation deck ring (glass)
      b.cyl('metal', goldD, 0, 0, 15.0, 15.2, 266.4, 0.55, 20, { cap: false });
      b.cyl('glass', '#1e2c38', 0, 0, 15.0, 15.0, 266.95, 2.3, 20, { cap: false });
      b.cyl('emissive', '#ffd98a', 0, 0, 15.14, 15.14, 267.5, 0.32, 20, { cap: false }); // warm glow line
      b.cyl('metal', goldL, 0, 0, 15.4, 14.9, 269.25, 0.75, 20, { cap: false });
      b.cyl('glass', '#24333f', 0, 0, 13.75, 13.6, 270.0, 1.5, 16, { cap: false });
      // vertical gold louver fins around the turret
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        b.box('metal', goldD, Math.cos(a) * 13.9, 258.6, Math.sin(a) * 13.9, 0.38, 9.2, 0.38, -a + 0.4);
      }
      // neck
      b.cyl('metal', goldL, 0, 0, 7.6, 5.2, 271.5, 7.6, 14, { cap: false });
      b.cyl('glass', glass, 0, 0, 6.6, 5.9, 275.0, 1.8, 14, { cap: false });
      // conical gold top
      b.cyl('metal', gold, 0, 0, 5.4, 0.5, 279.1, 12.0, 14, { cap: true });
      // spire / antenna to 309
      b.tube('metal', '#d9d6cc', [0, 290.6, 0], [0, 309, 0], 0.36, 4, 0.1);
      b.box('metal', '#d9d6cc', 0, 299.5, 0, 2.2, 0.22, 0.22);
      b.box('metal', '#d9d6cc', 0, 303.5, 0, 1.4, 0.18, 0.18);
      b.sphere('emissive', '#ff4038', 0, 309.2, 0, 0.34, 0.34, 0.34, 5, 3);
      // flag on the turret roof
      flag(b, 'au', 11.5, 0, 269.6, 10.6, 4.6, 2.8, 0);
    },
  },

  /* 9. Queen Victoria Building — Romanesque sandstone arcade with copper dome. */
  qvb: {
    // registry yaw PI/2: local +X = world -Z (long axis along world Z), local +Z = world +X (east)
    build(b) {
      const sand = '#c9a877', sandL = '#dcc194', sandD = '#a98f6a', copper = '#5f8f7e', slate = '#5b6d66', glass = '#26343f', lit = '#ffd489', gold = '#b8944a';
      const HW = 88, HD = 14;
      // plinth + main body
      b.box('matte', sandD, 0, 0, 0, 177, 1.4, 28.8);
      b.box('matte', sand, 0, 1.4, 0, 176, 18.4, 28);
      // string courses and cornices (front, back, ends)
      for (const y of [9.3, 18.3]) b.box('matte', sandL, 0, y, 0, 177.2, 0.55, 29.2);
      b.box('matte', sandL, 0, 19.7, 0, 178.2, 0.85, 30.2);
      // attic balustrade (top + bottom rails, front posts)
      b.box('matte', sandL, 0, 20.55, 0, 177.6, 0.35, 29.4);
      b.box('matte', sandL, 0, 20.55, HD + 0.2, 177.6, 0.28, 0.28);
      b.box('matte', sandL, 0, 20.55, -HD - 0.2, 177.6, 0.28, 0.28);
      for (let i = 0; i <= 16; i++) {
        b.box('matte', sandL, -88 + i * 11, 19.9, HD + 0.55, 0.4, 1.25, 0.4);
      }
      b.box('matte', sandL, 0, 20.55, HD + 0.55, 178, 0.3, 0.4);

      // 24 bays: ground arcade + upper arched windows on both long faces
      const NB = 24, pitch = 176 / NB;
      for (let i = 0; i < NB; i++) {
        const x = -HW + pitch * (i + 0.5);
        // front (+Z)
        const litA = (i * 7) % 5 === 0, litB = (i * 3 + 1) % 6 === 2;
        archPanel(b, 'matte', sandL, x, 1.55, HD, 5.9, 7.1, 0, 0.05, 6);
        archPanel(b, 'glass', '#2a3844', x, 1.55, HD, 4.6, 6.2, 0, 0.1, 6);
        panel(b, 'emissive', litA ? '#ffcf86' : '#3a4c5b', x, 1.55, HD, 3.2, 3.6, 0, 0.13);
        archPanel(b, 'matte', sandL, x, 10.35, HD, 4.9, 6.6, 0, 0.05, 6);
        archPanel(b, litB ? 'emissive' : 'glass', litB ? lit : glass, x, 10.35, HD, 3.6, 5.7, 0, 0.1, 6);
        panel(b, 'matte', '#e6d6b6', x - 1.35, 11.0, HD, 0.3, 4.5, 0, 0.06);
        panel(b, 'matte', '#e6d6b6', x + 1.35, 11.0, HD, 0.3, 4.5, 0, 0.06);
        // back (-Z)
        archPanel(b, 'matte', sandL, x, 1.55, -HD, 5.9, 7.1, PI, 0.05, 6);
        archPanel(b, 'glass', '#2a3844', x, 1.55, -HD, 4.6, 6.2, PI, 0.1, 6);
        archPanel(b, 'matte', sandL, x, 10.35, -HD, 4.9, 6.6, PI, 0.05, 6);
        archPanel(b, litA ? 'emissive' : 'glass', litA ? lit : glass, x, 10.35, -HD, 3.6, 5.7, PI, 0.1, 6);
      }
      // engaged columns along the front arcade (between bays) + capitals
      for (let i = 0; i <= NB; i++) {
        const x = -HW + pitch * i;
        b.cyl('matte', sandL, x, HD + 0.32, 0.42, 0.36, 1.45, 7.0, 6, { cap: false });
        b.box('matte', sandL, x, 8.4, HD + 0.32, 1.15, 0.42, 1.0);
        b.box('matte', sandL, x, 10.0, HD + 0.25, 0.95, 15.5, 0.5);
      }
      // Dark iron shop canopies wrap the Market Street end of the arcade.
      for (const side of [-1, 1]) {
        const rot = side * HPI;
        b.box('metal', '#34413d', side * 90.1, 4.55, 0, 3.8, .28, 32, 0, { bottom: true });
        b.box('metal', gold, side * 92, 4.73, 0, .1, .12, 32);
        for (const z of [-12, -6, 0, 6, 12]) {
          b.entrance(side * 88.6, z, rot, 4.4, 3.95, { trim: sandL, door: '#39362f', leaves: 3, y0: .08 });
          if (z) {
            archPanel(b, 'matte', sandD, side * 88.6, 10, z, 4.3, 7.5, rot, .05, 10);
            archPanel(b, 'glass', glass, side * 88.6, 10.2, z, 3.6, 6.8, rot, .1, 10);
            for (const dz of [-.65, .65]) b.box('metal', copper, side * 88.78, 10.2, z + dz, .09, 6.55, .1);
            b.box('matte', sandL, side * 88.8, 14.8, z, .26, .26, 3.8);
          }
          b.tube('metal', '#45433b', [side * 91.8, 4.75, z], [side * 88.5, 7.9, z], .05, 5);
        }
        for (const y of [9.25, 18.5]) b.box('matte', sandD, side * 88.8, y, 0, .75, .45, 29.4);
        b.box('metal', '#34413d', side * 92, 4.15, 0, .18, .5, 32);
        b.sign('QUEEN VICTORIA BUILDING', side * 92.12, 4.45, 0, 11, .6, rot, { bg: '#223530', fg: '#f5dc9a', font: 'serif' });
        b.box('metal', '#34413d', 0, 4.55, side * 15.2, 176.4, .28, 3.6, 0, { bottom: true });
        b.box('metal', gold, 0, 4.73, side * 17, 176.4, .12, .1);
      }
      // end facades (x = +-88): pale gable with arch window
      for (const s of [-1, 1]) {
        b.box('matte', sandL, s * 88.25, 1.4, 0, 0.5, 19.0, 28.6);
        gableFront(b, 'matte', sand, s * 88.4, 20.0, 0, 26, 4.6, s * HPI, 0.0);
        archPanel(b, 'matte', sandD, s * 88.55, 11.5, 0, 6.2, 8.6, s * HPI, 0.04, 6);
        archPanel(b, s > 0 ? 'glass' : 'emissive', s > 0 ? glass : lit, s * 88.55, 11.5, 0, 4.4, 7.5, s * HPI, 0.1, 6);
        b.windows(s * 88.6, 7.1, 0, 25, 4.2, 4, 1, s * HPI, { glass, lit, litChance: 0.5, pad: 0.2, offset: 0.05, seed: 90 + s });
      }
      // steep slate roofs: 3 sections
      b.hipRoof('matte', slate, 0, 20.4, 0, 60, 6.2, 26, 0, 0.6);
      b.hipRoof('matte', slate, -59, 20.4, 0, 56, 5.4, 25, 0, 0.62);
      b.hipRoof('matte', slate, 59, 20.4, 0, 56, 5.4, 25, 0, 0.62);

      // central pavilion (projecting 1.2 m) with grand arches, clock and pediment
      b.box('matte', sandL, 0, 1.4, HD + 0.55, 25, 23.4, 1.6);
      b.box('matte', sandD, 0, 0, HD + 0.7, 26.4, 1.4, 2.4);
      b.box('matte', sandL, 0, 24.4, HD + 0.7, 27, 0.8, 2.2);
      gableFront(b, 'matte', sand, 0, 25.2, HD + 1.35, 24, 3.6, 0, 0);
      for (const [cx, ww, hh] of [[-7.8, 4.6, 7.4], [0, 6.2, 8.4], [7.8, 4.6, 7.4]] as [number, number, number][]) {
        archPanel(b, 'matte', '#e6d6b6', cx, 1.5, HD + 1.35, ww + 1.2, hh + 0.8, 0, 0.05, 6);
        archPanel(b, cx === 0 ? 'emissive' : 'glass', cx === 0 ? '#ffd28a' : '#26343f', cx, 1.5, HD + 1.35, ww, hh, 0, 0.1, 6);
        archPanel(b, 'matte', sandL, cx, 10.6, HD + 1.35, ww * 0.78, 5.8, 0, 0.05, 6);
        archPanel(b, (cx === 0) ? 'glass' : 'emissive', (cx === 0) ? glass : lit, cx, 10.6, HD + 1.35, ww * 0.6, 5.0, 0, 0.1, 6);
      }
      for (const cx of [-12.1, -3.9, 3.9, 12.1]) {
        b.cyl('matte', '#e6d6b6', cx, HD + 1.6, 0.45, 0.4, 1.45, 7.8, 6, { cap: false });
        b.box('matte', '#e6d6b6', cx, 9.25, HD + 1.6, 1.2, 0.45, 1.0);
      }
      // clock above the pavilion
      vdisc(b, 'gloss', gold, 0, 22.4, HD + 1.45, 2.25, 0, 0.06, 14);
      vdisc(b, 'emissive', '#fff0c8', 0, 22.4, HD + 1.45, 1.85, 0, 0.09, 14);
      vquad(b, 'matte', '#2a2622', 0, 22.9, HD + 1.5, 0.15, 1.15, 0, 0.08);
      vquad(b, 'matte', '#2a2622', -0.48, 22.7, HD + 1.5, 1.0, 0.14, 0, 0.08);
      // signs
      b.box('matte', '#2c2a25', 0, 9.05, HD + 1.5, 21, 1.35, 0.25);
      b.sign('QUEEN VICTORIA BUILDING', 0, 9.72, HD + 1.68, 20.4, 1.2, 0, {
        bg: '#26221b', bg2: '#17140f', fg: '#f3e3bf', accent: '#d2a654', font: 'serif', weight: 800, border: true,
      });
      b.roundelSign('QVB', 88.91, 17.2, 0, 2.1, HPI, { bg: '#26221b', bg2: '#17140f', fg: '#f3e3bf', accent: '#d2a654', font: 'serif' });

      // central copper dome
      b.box('matte', sandL, 0, 20.2, 0, 23, 5.6, 19);
      for (const s of [-1, 1]) b.box('matte', sand, s * 11.6, 20.2, 0, 0.9, 5.6, 19.4);
      b.cyl('matte', sand, 0, 0, 9.4, 8.8, 25.8, 5.0, 14, { cap: false });
      // drum windows
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        archPanel(b, 'glass', '#26343f', Math.sin(a) * 9.15, 27.2, Math.cos(a) * 9.15, 2.0, 3.2, a, 0.04, 4);
      }
      b.cyl('matte', sandL, 0, 0, 10.0, 10.0, 30.4, 0.7, 14, { cap: false });
      b.smoothSphere('gloss', copper, 0, 31.1, 0, 8.9, 6.6, 8.9, 16, 6);
      b.cyl('matte', sandL, 0, 0, 2.1, 1.9, 37.2, 3.0, 8, { cap: false });
      b.cyl('gloss', copper, 0, 0, 2.1, 0.15, 40.2, 3.0, 8, { cap: false });
      b.tube('metal', '#c9a24a', [0, 43.1, 0], [0, 45.6, 0], 0.14, 4);
      // small corner domes on the central block
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        b.cyl('matte', sandL, sx * 10.4, sz * 8.2, 2.3, 2.1, 25.8, 2.6, 8, { cap: false });
        b.smoothSphere('gloss', copper, sx * 10.4, 28.4, sz * 8.2, 2.2, 2.2, 2.2, 8, 4);
        b.cone('metal', '#c9a24a', sx * 10.4, sz * 8.2, 0.3, 30.5, 1.6, 5);
      }
      // secondary domes on the wings
      for (const sx of [-1, 1]) {
        b.box('matte', sandL, sx * 57, 23.0, 0, 15, 3.2, 12);
        b.cyl('matte', sand, sx * 57, 0, 5.2, 4.9, 26.2, 3.2, 10, { cap: false });
        b.smoothSphere('gloss', copper, sx * 57, 29.4, 0, 5.0, 3.8, 5.0, 12, 5);
        b.cone('metal', '#c9a24a', sx * 57, 0, 0.28, 33.0, 2.2, 5);
      }
      // corner turrets with conical slate caps
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        b.cyl('matte', sandL, sx * 86, sz * 12.4, 2.5, 2.35, 16.4, 10.2, 8, { cap: false });
        b.cyl('matte', sandD, sx * 86, sz * 12.4, 2.85, 2.85, 26.3, 0.5, 8, { cap: false });
        b.cone('matte', slate, sx * 86, sz * 12.4, 2.7, 26.8, 4.4, 8);
        b.cone('metal', '#c9a24a', sx * 86, sz * 12.4, 0.24, 31.0, 2.2, 5);
        vquad(b, 'emissive', lit, sx * 86 - sx * 2.48, 21.6, sz * 12.4, 0.8, 3.4, -sx * HPI, 0);
      }
      // entry steps + awning on the front of the pavilion
      for (let i = 0; i < 3; i++) b.box('matte', '#cdbfa4', 0, 0, HD + 2.2 + i * 0.9, 22 - i * 1.2, 0.42 - i * 0.08, 1.0);
      for (const sx of [-12.6, 12.6]) {
        b.tube('matte', '#2a2c2e', [sx, 0, HD + 2.6], [sx, 4.6, HD + 2.6], 0.1, 4);
        b.sphere('emissive', '#ffe0a0', sx, 4.85, HD + 2.6, 0.3, 0.34, 0.3, 6, 4);
      }
    },
  },

  /* 10. St Mary's Cathedral — twin-spired Gothic Revival sandstone cathedral, west front facing -X. */
  'st-marys-cathedral': {
    yaw: -HPI, // local +Z (west front) faces world -X; local +X = world +Z (south)
    build(b) {
      const sand = '#c9a55f', sandD = '#b28c4c', sandL = '#d6b672', slate = '#3f464d', glass = '#243447', lit = '#ffcf80';
      const FZ = 29.8, RZ = -35.2;
      // west front steps
      b.box('matte', '#b8a273', 0, 0, FZ + 0.9, 38, 0.18, 2.4);
      b.box('matte', '#c2ac7d', 0, 0, FZ + 0.5, 36, 0.36, 2.2);
      // central front wall (recessed between towers) with gable
      b.box('matte', sand, 0, 0, FZ - 4.2, 15, 25.5, 4.0);
      gableFront(b, 'matte', sandL, 0, 25.5, FZ - 2.15, 15.4, 4.8, 0, 0.05);
      // three pointed portals
      lancetPanel(b, 'matte', sandL, 0, 0.3, FZ - 2.15, 5.4, 9.4, 0, 0.05);
      lancetPanel(b, 'matte', '#3a3026', 0, 0.3, FZ - 2.15, 4.0, 8.4, 0, 0.1);
      vquad(b, 'emissive', '#e9b25c', 0, 3.2, FZ - 2.15, 1.4, 3.2, 0, 0.14);
      for (const s of [-1, 1]) {
        lancetPanel(b, 'matte', sandL, s * 5.6, 0.3, FZ - 2.15, 2.4, 5.6, 0, 0.05);
        lancetPanel(b, 'matte', '#3a3026', s * 5.6, 0.3, FZ - 2.15, 1.5, 4.9, 0, 0.1);
      }
      // rose window + gable lancet
      vdisc(b, 'matte', sandL, 0, 20.6, FZ - 2.15, 4.5, 0, 0.08, 16);
      vdisc(b, 'emissive', '#e8b35a', 0, 20.6, FZ - 2.15, 3.7, 0, 0.11, 14);
      vdisc(b, 'matte', sandD, 0, 20.6, FZ - 2.15, 1.1, 0, 0.14, 10);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * PI;
        const [qx, qz] = rp(Math.cos(a) * 2.2, 0.17, 0);
        b.box('matte', sandL, qx, 20.6 + Math.sin(a) * 2.2 - 0.14, FZ - 2.15 + qz, 0.22, 0.28 + (k % 2) * 0.2, 0.14, 0);
      }
      lancetPanel(b, 'matte', sandL, 0, 26.2, FZ - 2.1, 2.2, 3.6, 0, 0.05);
      lancetPanel(b, 'glass', glass, 0, 26.2, FZ - 2.1, 1.2, 2.9, 0, 0.1);

      // twin west towers + spires
      for (const s of [-1, 1]) {
        const tx = s * 12.2, tz = FZ - 4.4; // 9.6 footprint, front at lz ~ +29.6
        b.box('matte', sand, tx, 0, tz, 9.8, 30.4, 9.8);
        // corner buttresses
        for (const bx of [-1, 1]) for (const bz of [-1, 1]) {
          b.box('matte', sandL, tx + bx * 4.9, 0, tz + bz * 4.9, 1.5, 32.0, 1.5);
          b.box('matte', sandL, tx + bx * 4.6, 32.0, tz + bz * 4.6, 1.1, 10.6, 1.1);
          b.cone('matte', sandD, tx + bx * 4.5, tz + bz * 4.5, 0.62, 42.6, 4.2, 5);
        }
        // string courses
        for (const y of [9.5, 19.5, 30.0, 41.8]) b.box('matte', sandL, tx, y, tz, 10.3, 0.55, 10.3);
        // west portal + lancet windows on the tower front
        lancetPanel(b, 'matte', sandL, tx, 0.3, tz + 4.9, 4.2, 8.6, 0, 0.05);
        lancetPanel(b, 'matte', '#3a3026', tx, 0.3, tz + 4.9, 2.9, 7.7, 0, 0.1);
        lancetPanel(b, 'matte', sandL, tx, 12.0, tz + 4.9, 2.6, 6.4, 0, 0.05);
        lancetPanel(b, s > 0 ? 'emissive' : 'glass', s > 0 ? '#e8b35a' : glass, tx, 12.0, tz + 4.9, 1.6, 5.4, 0, 0.1);
        lancetPanel(b, 'matte', sandL, tx, 22.2, tz + 4.9, 2.4, 6.0, 0, 0.05);
        lancetPanel(b, s < 0 ? 'emissive' : 'glass', s < 0 ? lit : glass, tx, 22.2, tz + 4.9, 1.5, 5.0, 0, 0.1);
        // belfry stage: 4 sides with tall open louvred lancets
        b.box('matte', sand, tx, 30.3, tz, 8.8, 11.6, 8.8);
        for (const [r, dx, dz] of [[0, 0, 4.42], [PI, 0, -4.42], [HPI, 4.42, 0], [-HPI, -4.42, 0]] as [number, number, number][]) {
          lancetPanel(b, 'matte', sandL, tx + dx, 31.8, tz + dz, 3.4, 8.6, r, 0.05);
          lancetPanel(b, 'matte', '#2b2e33', tx + dx, 31.8, tz + dz, 2.5, 7.8, r, 0.1);
          // louvre slats
          for (const yy of [33.0, 35.0, 37.0]) {
            const [ox, oz] = rp(0, 0.13, r);
            panel(b, 'matte', '#6f6652', tx + dx + ox, yy, tz + dz + oz, 2.5, 0.28, r, 0.0);
          }
        }
        // parapet + pinnacles at belfry corners
        for (const bx of [-1, 1]) for (const bz of [-1, 1]) b.cone('matte', sandL, tx + bx * 4.3, tz + bz * 4.3, 0.65, 41.9, 3.8, 5);
        // octagonal sandstone spire
        b.cyl('matte', sandD, tx, tz, 4.5, 4.3, 41.9, 2.0, 8, { cap: false });
        b.cyl('matte', sand, tx, tz, 4.3, 0.28, 43.9, 22.6, 8, { cap: false });
        // lucarnes on spire base
        for (const [r, dx, dz] of [[0, 0, 3.6], [PI, 0, -3.6], [HPI, 3.6, 0], [-HPI, -3.6, 0]] as [number, number, number][]) {
          lancetPanel(b, 'matte', sandL, tx + dx, 44.2, tz + dz, 1.4, 3.4, r, 0.1);
          lancetPanel(b, 'matte', '#33343a', tx + dx, 44.2, tz + dz, 0.8, 2.7, r, 0.14);
        }
        // cross finial
        b.tube('metal', '#c9a54a', [tx, 66.2, tz], [tx, 72.4, tz], 0.16, 4, 0.11);
        b.tube('metal', '#c9a54a', [tx - 1.2, 70.2, tz], [tx + 1.2, 70.2, tz], 0.13, 4);
      }

      // nave (clerestory body) + aisles + roofs
      b.box('matte', sand, 0, 0, -1.0, 23, 21.6, 55); // lz -28.5..+26.5
      b.gable('matte', slate, 0, 21.6, -1.5, 23.8, 9.2, 56);
      // ridge cresting
      b.box('matte', sandD, 0, 30.4, -1.5, 0.5, 0.6, 54);
      // aisles
      for (const s of [-1, 1]) {
        b.box('matte', sandD, s * 15.6, 0, -1.5, 8.2, 10.6, 50);
        // lean-to slate roof between aisle wall and nave wall
        const xo = s * 19.7, xi = s * 11.6, yO = 10.6, yI = 13.6;
        for (let k = 0; k < 5; k++) {
          const z0 = -26.5 + k * 10, z1 = z0 + 10;
          b.quad('matte', slate, [xo, yO, z0], [xo, yO, z1], [xi, yI, z1], [xi, yI, z0], [s * 0.4, 1, 0]);
        }
        // aisle lancet windows on outer walls
        for (let k = 0; k < 7; k++) {
          const z = -22 + k * 7.6;
          lancetPanel(b, 'matte', sandL, s * 19.75, 2.6, z, 2.3, 6.4, s * HPI, 0.05);
          lancetPanel(b, (k + (s > 0 ? 1 : 0)) % 3 === 0 ? 'emissive' : 'glass', (k + (s > 0 ? 1 : 0)) % 3 === 0 ? '#e8b35a' : glass, s * 19.75, 2.6, z, 1.4, 5.5, s * HPI, 0.1);
        }
        // clerestory lancets on the nave walls above the aisle roofs
        for (let k = 0; k < 8; k++) {
          const z = -23.5 + k * 7.0;
          lancetPanel(b, 'matte', sandL, s * 11.55, 14.4, z, 2.1, 6.4, s * HPI, 0.05);
          lancetPanel(b, (k * 5 + (s > 0 ? 2 : 0)) % 4 === 0 ? 'emissive' : 'glass', (k * 5 + (s > 0 ? 2 : 0)) % 4 === 0 ? lit : glass, s * 11.55, 14.4, z, 1.35, 5.5, s * HPI, 0.1);
        }
        // flying buttresses + pinnacles
        for (let k = 0; k < 6; k++) {
          const z = -22 + k * 8.6;
          b.box('matte', sand, s * 20.3, 0, z, 1.1, 12.4, 1.3);
          b.tube('matte', sandL, [s * 20.6, 12.2, z], [s * 11.9, 17.0, z], 0.36, 4);
          b.cone('matte', sandD, s * 20.3, z, 0.6, 12.4, 3.6, 5);
        }
      }
      // transept (crossing near lz=-13), gables facing +-X
      b.box('matte', sand, 0, 0, -13.5, 45, 21.6, 12.5);
      b.gable('matte', slate, 0, 21.6, -13.5, 13.4, 8.2, 46.5, HPI);
      for (const s of [-1, 1]) {
        gableFront(b, 'matte', sandL, s * 22.6, 21.6, -13.5, 12.9, 8.4, s * HPI, 0.03);
        // rose window on transept end
        vdisc(b, 'matte', sandD, s * 22.6, 19.3, -13.5, 3.1, s * HPI, 0.1, 14);
        vdisc(b, s > 0 ? 'emissive' : 'glass', s > 0 ? '#e8b35a' : glass, s * 22.6, 19.3, -13.5, 2.4, s * HPI, 0.14, 12);
        for (let k = -1; k <= 1; k++) {
          lancetPanel(b, 'matte', sandL, s * 22.6, 3.0, -13.5 + k * 3.9, 2.4, 7.6, s * HPI, 0.05);
          lancetPanel(b, k === 0 ? 'emissive' : 'glass', k === 0 ? '#e8b35a' : glass, s * 22.6, 3.0, -13.5 + k * 3.9, 1.5, 6.6, s * HPI, 0.1);
        }
        // corner pinnacles on transept
        for (const dz of [-5.8, 5.8]) b.cone('matte', sandD, s * 22.6, -13.5 + dz, 0.7, 22.0, 4.6, 5);
      }
      // sanctuary + rounded apse at the east end (lz -28..-35.2)
      b.box('matte', sand, 0, 0, -30.5, 17, 18.6, 6.4);
      b.hipRoof('matte', slate, 0, 18.6, -30.8, 18.4, 6.4, 8.0, 0, 0.35);
      b.cyl('matte', sandD, 0, -31.6, 6.6, 6.2, 0, 17.6, 12, { cap: false });
      b.smoothSphere('matte', slate, 0, 17.6, -31.6, 6.2, 4.8, 6.2, 12, 5);
      lancetPanel(b, 'emissive', '#e8b35a', 0, 5.0, -35.0, 2.0, 8.2, PI, 0.2);
      // freestanding sign board near the steps (south side of the forecourt)
      b.box('matte', '#4a3b2a', 22.5, 0, FZ - 0.4, 0.2, 1.4, 0.2);
      b.box('matte', '#4a3b2a', 22.5, 0, FZ + 3.2, 0.2, 1.4, 0.2);
      b.box('matte', '#4a3b2a', 22.5, 1.3, FZ + 1.4, 0.25, 2.5, 9.6);
      b.sign('ST MARY\'S CATHEDRAL', 22.68, 2.55, FZ + 1.4, 9.0, 2.2, HPI, {
        bg: '#2f2418', bg2: '#1d160e', fg: '#f3e3c2', accent: '#d2a654', font: 'serif', sub: 'SYDNEY · 1868', border: true,
      });
    },
  },
};

/* rounded rectangle footprint helper (delegates to kit-style ring points) */
function roundedPts(w: number, d: number, r: number, seg = 4): [number, number][] {
  const hw = w / 2, hd = d / 2, rr = Math.max(0, Math.min(r, Math.min(hw, hd)));
  const pts: [number, number][] = [];
  const corners: [number, number, number][] = [
    [hw - rr, -hd + rr, -HPI], [hw - rr, hd - rr, 0], [-hw + rr, hd - rr, HPI], [-hw + rr, -hd + rr, PI],
  ];
  for (const [cx, cz, a0] of corners) {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * HPI;
      pts.push([cx + Math.cos(a) * rr, cz + Math.sin(a) * rr]);
    }
  }
  return pts;
}

/* ================================================================ RIO DE JANEIRO ================================================================ */

/** Faceted low-poly rock / granite outcrop: stacked irregular flat-shaded strata, partly buried at y0. */
function rockOutcrop(
  b: LandmarkBatch, cx: number, cz: number, r: number, h: number, seed: number,
  cols: [string, string, string], n = 7, y0 = -0.35, leanX = 0, leanZ = 0, layers = 4,
): void {
  let s = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) | 0;
  const rnd = (): number => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return ((s >>> 8) & 0xffffff) / 0x1000000; };
  const jit: number[] = [];
  for (let i = 0; i < n; i++) jit.push(0.84 + rnd() * 0.32);
  const phase = seed * 0.41;
  for (let L = 0; L < layers; L++) {
    const t0 = L / layers, t1 = (L + 1) / layers;
    const yb = y0 + h * t0, yt = y0 + h * t1;
    const f0 = 1 - t0 * 0.54, f1 = 1 - t1 * 0.54;
    const lip = L === 0 ? 1.02 : 1.06;
    const cragX = (rnd() - 0.5) * r * 0.12 * t1, cragZ = (rnd() - 0.5) * r * 0.12 * t1;
    const ox0 = leanX * t0, oz0 = leanZ * t0, ox1 = leanX * t1 + cragX, oz1 = leanZ * t1 + cragZ;
    const r0: V3[] = [], r1: V3[] = [];
    for (let i = 0; i < n; i++) {
      const a = phase + (i / n) * TAU;
      const j0 = jit[(i + L) % n], j1 = jit[(i + L + 1) % n];
      r0.push([cx + ox0 + Math.cos(a) * r * f0 * j0 * lip, yb, cz + oz0 + Math.sin(a) * r * f0 * j0 * lip]);
      r1.push([cx + ox1 + Math.cos(a) * r * f1 * j1, yt, cz + oz1 + Math.sin(a) * r * f1 * j1]);
    }
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n;
      const am = phase + ((i + 0.5) / n) * TAU;
      // alternate two tones within the stratum so the granite reads as cracked blocks
      let col: string;
      if (L === 0) col = (i % 4 === 0) ? cols[1] : cols[0];
      else if (L === 1) col = (i % 2) ? cols[1] : cols[0];
      else col = (i % 3 === 0) ? cols[1] : cols[2];
      b.quad('matte', col, r0[i], r0[k], r1[k], r1[i], [Math.cos(am), 0.22, Math.sin(am)]);
    }
    if (L === layers - 1) {
      const px = cx + ox1 + (rnd() - 0.5) * r * 0.12, pz = cz + oz1 + (rnd() - 0.5) * r * 0.12;
      const peak: V3 = [px, yt + h * 0.04, pz];
      for (let i = 0; i < n; i++) b.tri('matte', (i % 3) ? cols[1] : cols[2], peak, r1[i], r1[(i + 1) % n], [0, 1, 0]);
    }
  }
}

/** Low-poly grass / restinga tussock: six splayed blades. */
function grassTuft(b: LandmarkBatch, x: number, z: number, s: number, col: string, seed = 1): void {
  for (let i = 0; i < 6; i++) {
    const a = seed * 0.7 + i * 1.047;
    const dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx;
    const h = (0.72 + ((seed * 7 + i * 3) % 5) * 0.13) * s;
    const w = 0.115 * s, lean = 0.42 * s;
    const p0: V3 = [x - dx * 0.12 * s, 0.03, z - dz * 0.12 * s];
    const p1: V3 = [x - dx * 0.12 * s + px * w, 0.03, z - dz * 0.12 * s + pz * w];
    const p2: V3 = [x + dx * lean, h, z + dz * lean];
    const p3: V3 = [x - dx * 0.12 * s - px * w, 0.03, z - dz * 0.12 * s - pz * w];
    b.tri('matte', i % 2 ? col : '#5d7d42', p0, p1, p2, [dx, 0.4, dz]);
    b.tri('matte', i % 2 ? '#5d7d42' : col, p0, p2, p3, [dx, 0.4, dz]);
  }
}

function umbrella(b: LandmarkBatch, x: number, z: number, col: string, y0 = 0.04, r = 1.35, poleH = 2.25): void {
  b.tube('matte', '#ece6d8', [x, y0, z], [x, y0 + poleH, z], 0.05, 4);
  b.cone('gloss', col, x, z, r, y0 + poleH - 0.05, 0.52, 8);
  b.cyl('gloss', '#f4f0e6', x, z, 0.09, 0.05, y0 + poleH + 0.42, 0.18, 5);
}

function beachKit(b: LandmarkBatch, x: number, z: number, ty: number, col: string): void {
  b.cyl('matte', '#f2eee4', x, z, 0.5, 0.5, ty, 0.07, 6);
  b.cyl('matte', '#b9b3a6', x, z, 0.08, 0.08, ty - 0.42, 0.42, 4);
  for (const [dx, dz] of [[0.85, 0.15], [-0.8, -0.25]]) b.box('matte', col, x + dx, ty, z + dz, 0.44, 0.42, 0.44, 0.3);
}

function kiosk(b: LandmarkBatch, x: number, z: number, rot: number, roofCol: string, postCol = '#7a5a3a', glowCol = '#ffd490'): void {
  const w = 4.6, d = 3.8;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const [px, pz] = rp(sx * w * 0.44, sz * d * 0.42, rot);
    b.box('matte', postCol, x + px, 0.04, z + pz, 0.2, 2.9, 0.2);
  }
  b.hipRoof('matte', roofCol, x, 2.9, z, w + 1.5, 1.6, d + 1.5, rot, 0.42);
  const [c1x, c1z] = rp(0, d * 0.34, rot);
  b.box('matte', '#8a6a45', x + c1x, 0.04, z + c1z, w * 0.82, 1.05, 0.32, rot);
  const [c2x, c2z] = rp(0, -d * 0.12, rot);
  b.box('matte', '#6f5236', x + c2x, 0.04, z + c2z, w * 0.74, 2.0, 0.3, rot);
  const [gx, gz] = rp(0, -d * 0.12 + 0.17, rot);
  vquad(b, 'emissive', glowCol, x + gx, 1.75, z + gz, w * 0.66, 0.42, rot, 0);
}

const MODELS_RIO: LandmarkModelMap = {
  /* 11. Belmond Copacabana Palace — white 1920s grand hotel facing Avenida Atlântica. */
  'copacabana-palace': {
    yaw: 0.541, // long axis parallel to Avenida Atlântica, front (+Z) faces the sea
    build(b) {
      // model coords (u along the avenue toward NE, w toward the sea); builder-local = (u - 25.5, w - 7.5)
      const OX = -25.5, OZ = -7.5;
      const P = (u: number, w: number): [number, number] => [OX + u, OZ + w];
      const ivory = '#f1ead9', ivoryL = '#fbf7ee', ivoryD = '#ddd5c2', shutter = '#a4c0bc', glass = '#233240', lit = '#ffd489';
      // main front block 105 x 17 x 27.6 (8 storeys), lz -16..+1 -> w -8.5..+8.5
      b.box('matte', ivory, OX, 0, OZ, 105, 27.6, 17);
      b.box('matte', ivoryD, OX, 27.6, OZ, 105.8, 0.75, 17.8);
      // roof parapet
      b.box('matte', ivoryL, OX, 28.35, OZ + 8.35, 105.8, 0.75, 0.45);
      b.box('matte', ivoryL, OX, 28.35, OZ - 8.35, 105.8, 0.75, 0.45);
      b.box('matte', ivoryL, OX - 52.6, 28.35, OZ, 0.45, 0.75, 17.4);
      b.box('matte', ivoryL, OX + 52.6, 28.35, OZ, 0.45, 0.75, 17.4);
      // rear wing (model u -52.5..-8.5, w -22.5..-9.5) 44 x 13 x 24.6
      b.box('matte', ivory, OX - 30.5, 0, OZ - 16, 44, 24.6, 13);
      b.box('matte', ivoryD, OX - 30.5, 24.6, OZ - 16, 44.6, 0.65, 13.6);
      for (const y of [4.7, 12.6, 20.4]) b.box('matte', ivoryL, OX - 30.5, y, OZ - 16, 44.4, 0.34, 13.4);
      b.windows(OX - 30.5, 14.0, OZ - 22.56, 40, 18.6, 9, 6, PI, { glass, lit, litChance: 0.3, pad: 0.28, offset: 0.05, seed: 111 });
      b.windows(OX - 52.56, 14.0, OZ - 16, 11, 18.6, 3, 6, -HPI, { glass, lit, litChance: 0.3, pad: 0.28, offset: 0.05, seed: 112 });

      // facades: shutters + tall windows + wrought-iron balconies (main block, bays skipping the centre pavilion)
      const winRow = (x: number, zf: number, yb: number, ww: number, hh: number, isLit: boolean, balcony: boolean) => {
        vquad(b, 'matte', ivoryL, x, yb - 0.16, zf, ww + 0.5, 0.2, 0, 0.05);
        vquad(b, isLit ? 'emissive' : 'glass', isLit ? lit : glass, x, yb + hh / 2, zf, ww, hh, 0, 0.07);
        vquad(b, 'matte', shutter, x - ww / 2 - 0.32, yb + hh / 2, zf, 0.62, hh, 0, 0.06);
        vquad(b, 'matte', shutter, x + ww / 2 + 0.32, yb + hh / 2, zf, 0.62, hh, 0, 0.06);
        // mullion
        vquad(b, 'matte', ivoryL, x, yb + hh / 2, zf, 0.1, hh, 0, 0.1);
        if (balcony) {
          b.box('matte', ivoryL, x, yb - 0.34, zf + 0.28, ww + 1.5, 0.15, 0.62);
          vquad(b, 'matte', '#30343a', x, yb + 0.14, zf + 0.58, ww + 1.4, 0.74, 0, 0);
          for (const k of [-0.5, 0, 0.5]) b.box('metal', '#30343a', x + k * (ww + 1.2), yb - 0.2, zf + 0.58, 0.06, 0.74, 0.06);
        }
      };
      const pitch = 6.25;
      for (let i = 0; i < 16; i++) {
        const u = -46.875 + i * pitch;
        if (Math.abs(u) < 9.5) continue;
        for (let f = 0; f < 7; f++) {
          const yb = 5.6 + f * 3.1;
          const rr = (i * 7 + f * 5) % 12;
          winRow(OX + u, OZ + 8.56, yb, 2.05, 2.35, rr < 3, f === 0 || f === 2 || f === 4);
        }
        // ground floor arcade behind colonnade
        archPanel(b, 'matte', ivoryD, OX + u, 0.15, OZ + 8.5, 4.7, 4.3, 0, 0.05, 5);
        archPanel(b, (i % 5 === 1) ? 'emissive' : 'glass', (i % 5 === 1) ? '#f6d08a' : '#1d2731', OX + u, 0.15, OZ + 8.5, 3.8, 3.8, 0, 0.1, 5);
        // colonnade columns at bay boundaries
        if (i > 0) {
          const cu = -50 + i * pitch;
          if (Math.abs(cu) >= 9.5) {
            b.cyl('matte', ivoryL, OX + cu, OZ + 8.72, 0.36, 0.31, 0, 4.3, 6, { cap: false });
            b.box('matte', ivoryL, OX + cu, 4.05, OZ + 8.72, 0.95, 0.32, 0.95);
          }
        }
      }
      // balcony fascia / ground-floor entablature across the main block
      b.box('matte', ivoryL, OX, 4.3, OZ + 8.95, 105.4, 0.72, 1.5);
      for (const y of [13.2, 20.3]) b.box('matte', ivoryL, OX, y, OZ, 105.5, 0.3, 17.3);
      b.box('matte', ivoryL, OX, 27.0, OZ + 8.42, 106.2, 0.8, 0.5);

      // central pavilion (u -9..+9, front w=+9.6, height 30.4) with pediment + dome
      b.box('matte', '#f5efe1', OX, 0, OZ + 0.55, 18, 30.4, 18.1);
      for (const y of [4.95, 13.4, 20.5, 29.6]) b.box('matte', ivoryL, OX, y, OZ + 0.55, 18.6, 0.62, 18.7);
      // pavilion columns
      for (const cu of [-8.2, -2.75, 2.75, 8.2]) {
        b.cyl('matte', ivoryL, OX + cu, OZ + 9.9, 0.42, 0.36, 0, 4.95, 6, { cap: false });
        b.box('matte', ivoryL, OX + cu, 4.6, OZ + 9.9, 1.05, 0.36, 1.05);
      }
      // pavilion ground-floor French doors
      for (const cu of [-5.5, 0, 5.5]) {
        archPanel(b, 'matte', ivoryD, OX + cu, 0.2, OZ + 9.62, 3.5, 4.5, 0, 0.05, 5);
        archPanel(b, cu === 0 ? 'emissive' : 'glass', cu === 0 ? lit : '#1e2832', OX + cu, 0.2, OZ + 9.62, 2.6, 4.0, 0, 0.1, 5);
      }
      // pavilion upper windows 3 bays x 6 floors + first-floor balcony
      for (let f = 0; f < 6; f++) {
        const yb = 5.8 + f * 3.12;
        for (const cu of [-5.4, 0, 5.4]) winRow(OX + cu, OZ + 9.66, yb, 2.15, 2.6, (f * 3 + (cu === 0 ? 1 : 0)) % 7 === 0, false);
      }
      b.box('matte', ivoryL, OX, 8.55, OZ + 10.25, 15.4, 0.18, 1.3);
      vquad(b, 'matte', '#30343a', OX, 9.15, OZ + 10.85, 15.0, 0.82, 0, 0);
      for (let k = -7; k <= 7; k++) b.box('metal', '#30343a', OX + k * 1.05, 8.74, OZ + 10.85, 0.06, 0.82, 0.06);
      // pediment + arched window + dome
      b.box('matte', ivoryL, OX, 30.4, OZ + 0.55, 19.2, 0.6, 19.0);
      gableFront(b, 'matte', '#f8f3e8', OX, 31.0, OZ + 9.65, 17.6, 4.2, 0, 0.02);
      vdisc(b, 'matte', ivoryD, OX, 32.4, OZ + 9.68, 1.45, 0, 0.06, 10);
      vdisc(b, 'glass', glass, OX, 32.4, OZ + 9.68, 1.1, 0, 0.09, 10);
      b.cyl('matte', ivoryL, OX, OZ, 6.8, 6.4, 31.0, 1.4, 12, { cap: false });
      b.smoothSphere('gloss', '#7c9a90', OX, 32.4, OZ, 6.4, 4.8, 6.4, 12, 5);
      b.cone('metal', '#c9a24a', OX, OZ, 0.35, 36.9, 2.4, 6);

      // entrance canopy (dark iron + glass) with warm glow strip
      b.box('metal', '#243630', OX, 4.62, OZ + 12.6, 13.4, 0.4, 5.8);
      hquad(b, 'glass', '#3d4f5e', OX, 5.03, OZ + 12.6, 12.2, 5.0);
      for (const cu of [-5.9, 5.9]) b.cyl('metal', '#2c3833', OX + cu, OZ + 15.0, 0.16, 0.14, 0, 4.62, 6);
      vquad(b, 'emissive', '#ffd58a', OX, 4.15, OZ + 9.7, 9.5, 0.26, 0, 0.02);

      // roof: terrace, pool hint, penthouse
      hquad(b, 'matte', '#e8e2d5', OX - 18, 28.4, OZ + 1.0, 22, 11);
      hquad(b, 'gloss', '#2fa9c6', OX - 18, 28.45, OZ - 0.6, 14, 4.8);
      hquad(b, 'matte', '#f6f1e5', OX - 31, 28.36, OZ - 0.6, 3.2, 1.2);
      b.box('matte', '#f0eadb', OX + 20, 27.6, OZ - 2.0, 24, 3.4, 8.5);
      b.box('matte', ivoryD, OX + 20, 31.0, OZ - 2.0, 25, 0.45, 9.2);
      b.box('matte', '#cfc9bb', OX + 38, 27.6, OZ - 1.0, 5, 2.2, 5, 0.2);

      // rooftop sign
      for (const cu of [-13.5, -4.5, 4.5, 13.5]) b.box('metal', '#343a40', OX + cu, 28.3, OZ + 7.3, 0.42, 7.2, 0.42);
      b.box('matte', '#152739', OX, 36.4, OZ + 7.35, 33.4, 4.7, 0.32);
      b.sign('COPACABANA PALACE', OX, 36.4, OZ + 7.56, 32.2, 4.2, 0, {
        bg: '#14263b', bg2: '#0c1826', fg: '#ffffff', accent: '#64b6e8', font: 'serif', sub: 'RIO DE JANEIRO', border: true, pattern: 'glow',
      });
      // flagpoles with Brazilian flags
      flag(b, 'br', OX - 34, OZ + 7.2, 28.3, 11.5, 5.2, 3.2, 0);
      flag(b, 'br', OX + 34, OZ + 7.2, 28.3, 11.5, 5.2, 3.2, 0);
      flag(b, 'br', OX - 34, OZ - 18.0, 25.2, 10.0, 4.6, 2.9, 0);

      // sidewalk + palms along Avenida Atlântica
      hquad(b, 'matte', '#d9d2c2', OX, 0.045, OZ + 10.15, 108, 2.9);
      for (const cu of [-44, -28, 28, 44]) palm(b, OX + cu, OZ + 10.3, cu % 56 === 0 ? 9.6 : 10.6, 0.12, 0.28, 1.05);
      // art-deco lamp posts
      for (const cu of [-36, -18, 18, 36]) {
        b.tube('matte', '#2c3033', [OX + cu, 0.04, OZ + 10.9], [OX + cu, 4.8, OZ + 10.9], 0.08, 4);
        b.sphere('emissive', '#ffe0a0', OX + cu, 5.0, OZ + 10.9, 0.24, 0.3, 0.24, 6, 3);
      }
    },
  },

  /* 12. Forte de Copacabana — whitewashed coastal fort, curved rampart, lighthouse, cannons. */
  'forte-copacabana': {
    yaw: 0.245, // aligns the fort's central access lane with the mapped fort road, front faces the sea
    build(b) {
      const white = '#f2eee4', whiteD = '#e6e0d3', grey = '#b0a999', roofT = '#b4553a', glass = '#2b3942';
      // forecourt / seaward terrace: open paved ground from the barracks to the rampart, with the access lane
      // marked by a slightly darker strip
      hquad(b, 'matte', '#dcd4c3', 0, 0.035, 4.5, 96, 29);
      hquad(b, 'matte', '#d3cbb9', 0, 0.04, -8.6, 92, 6.6);

      // curved seaward rampart (arc centre (0,-12), radius 46)
      const AR = 46, ACZ = -12, NSEG = 9, aA = -0.92, aB = 0.92;
      const arcP = (a: number, r: number, y: number): V3 => [Math.sin(a) * r, y, ACZ + Math.cos(a) * r];
      for (let i = 0; i < NSEG; i++) {
        const a0 = aA + ((aB - aA) * i) / NSEG, a1 = aA + ((aB - aA) * (i + 1)) / NSEG, am = (a0 + a1) / 2;
        const hint: V3 = [Math.sin(am), 0.15, Math.cos(am)];
        const ihint: V3 = [-Math.sin(am), 0.1, -Math.cos(am)];
        b.quad('matte', grey, arcP(a0, AR + 0.2, 0), arcP(a1, AR + 0.2, 0), arcP(a1, AR, 1.35), arcP(a0, AR, 1.35), hint);
        b.quad('matte', i % 2 ? white : '#ebe5d9', arcP(a0, AR, 1.35), arcP(a1, AR, 1.35), arcP(a1, AR - 2.4, 3.5), arcP(a0, AR - 2.4, 3.5), hint);
        b.quad('matte', whiteD, arcP(a0, AR - 2.4, 3.5), arcP(a1, AR - 2.4, 3.5), arcP(a1, AR - 6.4, 3.5), arcP(a0, AR - 6.4, 3.5), [0, 1, 0]);
        b.quad('matte', whiteD, arcP(a0, AR - 6.4, 3.5), arcP(a1, AR - 6.4, 3.5), arcP(a1, AR - 6.4, 0.3), arcP(a0, AR - 6.4, 0.3), ihint);
        // embrasure slits on the sloped face
        const [ex, ey, ez] = arcP(am, AR - 1.25, 2.45);
        vquad(b, 'matte', '#2f353a', ex, ey, ez, 1.45, 0.66, am, 0.08);
      }
      // black cannons on stone mounts along the rampart walk
      for (const a of [-0.46, 0, 0.46]) {
        const [bx, , bz] = arcP(a, AR - 4.3, 0);
        b.box('matte', '#a59e8e', bx, 3.5, bz, 2.2, 1.35, 2.6, a);
        const [cx, , cz] = arcP(a, AR - 4.3, 0);
        b.box('matte', '#4a3626', cx, 4.85, cz, 1.25, 0.78, 1.9, a);
        const m0 = arcP(a, AR - 4.0, 0), m1 = arcP(a, AR - 8.4, 0);
        b.tube('metal', '#23262a', [m0[0], 5.72, m0[2]], [m1[0], 5.32, m1[2]], 0.34, 6, 0.23);
        const w0 = arcP(a, AR - 4.9, 0), w1 = arcP(a, AR - 4.0, 0);
        void w0; void w1;
        // cannon wheels
        const side = 0.62;
        for (const sgn of [-1, 1]) {
          const [wx, , wz] = arcP(a, AR - 4.6, 0);
          const [ox, oz] = rp(sgn * side, 0, a);
          b.tube('matte', '#3a2d20', [wx + ox, 4.6, wz + oz], [wx + ox + Math.cos(a) * 0.12, 4.6, wz + oz - Math.sin(a) * 0.12], 0.56, 8);
        }
      }
      // white lighthouse with blue band and lantern (local 16, 25)
      const LX = 16, LZ = 25;
      b.box('matte', white, LX, 0, LZ, 6.6, 2.3, 6.6);
      b.box('matte', grey, LX, 0, LZ, 6.9, 0.6, 6.9);
      vquad(b, 'glass', glass, LX, 1.2, LZ + 3.32, 1.2, 1.8, 0, 0.02);
      b.cyl('matte', '#f6f3ec', LX, LZ, 2.7, 2.0, 2.3, 13.5, 10, { cap: false });
      b.cyl('matte', '#2f6396', LX, LZ, 2.52, 2.32, 8.7, 2.2, 10, { cap: false });
      b.cyl('matte', '#f6f3ec', LX, LZ, 2.0, 1.68, 15.8, 4.0, 10, { cap: false });
      for (const [yy, ww] of [[5.6, 0.55], [12.9, 0.5], [18.0, 0.6]] as [number, number][]) vquad(b, 'glass', glass, LX, yy, LZ + 2.56 - (yy > 14 ? 0.55 : 0.1), ww, 0.95, 0, 0.16);
      b.cyl('matte', '#343c42', LX, LZ, 2.55, 2.55, 19.8, 0.45, 12);
      b.cyl('emissive', '#ffe3a4', LX, LZ, 1.45, 1.35, 20.25, 2.65, 8);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU;
        b.box('matte', '#3a4248', LX + Math.cos(a) * 1.45, 20.25, LZ + Math.sin(a) * 1.45, 0.12, 2.65, 0.12);
      }
      b.cone('matte', '#34454f', LX, LZ, 2.0, 22.9, 2.7, 8);
      b.sphere('metal', '#c9a24a', LX, 25.8, LZ, 0.28, 0.32, 0.28, 5, 3);

      // whitewashed museum buildings with red clay tile roofs (behind the lane)
      // building A
      b.box('matte', white, -22, 0, -25.5, 30, 6.6, 13);
      b.box('matte', whiteD, -22, 6.3, -25.5, 30.5, 0.36, 13.5);
      b.gable('matte', roofT, -22, 6.7, -25.5, 13.8, 3.5, 31, HPI);
      b.box('matte', '#9c4630', -22, 10.1, -25.5, 30.4, 0.4, 0.6);
      for (let i = 0; i < 5; i++) {
        const x = -34 + i * 6;
        archPanel(b, 'matte', '#faf7f0', x, 0.1, -19.0, 4.5, 5.6, 0, 0.05, 5);
        archPanel(b, i === 2 ? 'emissive' : 'glass', i === 2 ? '#e9c27a' : '#26333c', x, 0.1, -19.0, 3.3, 4.7, 0, 0.1, 5);
      }
      // building B
      b.box('matte', white, 21, 0, -18.5, 26, 5.6, 11);
      b.box('matte', whiteD, 21, 5.4, -18.5, 26.4, 0.34, 11.4);
      b.gable('matte', '#b85a3e', 21, 5.7, -18.5, 11.8, 3.0, 27, HPI);
      for (let i = 0; i < 4; i++) {
        const x = 12 + i * 6;
        archPanel(b, 'matte', '#faf7f0', x, 0.1, -13.0, 4.2, 4.7, 0, 0.05, 5);
        archPanel(b, i === 1 ? 'emissive' : 'glass', i === 1 ? '#e9c27a' : '#26333c', x, 0.1, -13.0, 3.0, 3.9, 0, 0.1, 5);
      }
      // building C (watch house) + connecting courtyard wall with gate
      b.box('matte', white, 43, 0, -13.5, 10, 8.4, 10);
      b.hipRoof('matte', roofT, 43, 8.4, -13.5, 11.6, 2.8, 11.6, 0, 0.25);
      b.windows(43, 5.0, -8.44, 7, 2.2, 3, 1, 0, { glass, lit: '#e9c27a', litChance: 0.4, pad: 0.2, offset: 0.06, seed: 121 });
      for (const [x0, x1] of [[-7, -1.4], [2.4, 8]] as [number, number][]) {
        b.box('matte', white, (x0 + x1) / 2, 0, -7.6, x1 - x0, 2.3, 0.8);
        b.box('matte', roofT, (x0 + x1) / 2, 2.3, -7.6, x1 - x0 + 0.3, 0.22, 1.1);
      }
      archPanel(b, 'matte', white, 0.5, 0, -7.6, 3.4, 3.0, 0, 0.05, 5);
      archPanel(b, 'matte', '#2b3338', 0.5, 0, -7.6, 2.5, 2.5, 0, 0.1, 5);
      // side enclosure walls with grey base
      for (const x of [-50, 50]) {
        b.box('matte', grey, x, 0, -14, 1.3, 0.6, 32);
        b.box('matte', white, x, 0.6, -14, 1.15, 2.0, 31.8);
      }
      // flagpole with Brazilian flag
      flag(b, 'br', -26, 27, 0, 21, 5.6, 3.5, 0, '#e8e8e4');
      // palms
      palm(b, -38, 8, 9.8, 0.25, 0.1, 1.05); palm(b, 38, 8, 9.2, 0.22, 0.1, 1.0);
      palm(b, -25, 14, 8.6, -0.15, 0.15, 1.0); palm(b, 28, 15.5, 9.4, 0.15, 0.12, 1.05);
      // sign board facing the sea
      for (const x of [18.6, 31.4]) b.box('matte', '#5a4634', x, 0, 2.3, 0.24, 2.7, 0.24);
      b.box('matte', '#1d3858', 25, 2.55, 2.3, 13.2, 2.4, 0.22);
      b.sign('FORTE DE COPACABANA', 25, 3.75, 2.46, 12.4, 2.0, 0, {
        bg: '#1f3a5c', bg2: '#132840', fg: '#f7f3ea', accent: '#f0c24a', font: 'serif', sub: 'RIO DE JANEIRO', border: true,
      });
    },
  },

  /* 13. Arpoador — granite boulder headland with sunset deck, kiosk, surfboards and palms. */
  arpoador: {
    build(b) {
      const rock = '#8d857a', rockL = '#a0978a', rockD = '#6f6961', rockW = '#7c746a', wood = '#8d6b45', woodD = '#6f5335', timB = '#7a5a3a';
      // weathered earth / dry-grass apron + low rock shelves grounding the headland
      hdisc(b, 'matte', '#8e8a76', -20, 0.045, -12, 15.5, 12, 1.15, 0.82);
      hdisc(b, 'matte', '#8a8674', 22, 0.048, -15, 14.5, 12, 1.1, 0.85);
      rockOutcrop(b, -18, -11, 14.2, 1.7, 11, [rockD, rockW, rock], 9, -0.5, 0, 0, 3);
      rockOutcrop(b, 22, -14, 13.4, 1.8, 12, [rockD, rock, rockW], 9, -0.5, 0, 0, 3);
      // main granite headland masses (stacked faceted strata, partly buried, leaning tops)
      rockOutcrop(b, -21, -12, 11.6, 8.6, 3, [rockD, rock, rockL], 9, -0.5, -1.3, -0.8);
      rockOutcrop(b, -13, -22, 6.8, 6.4, 5, [rockD, rock, rockL], 8, -0.4, 0.4, -0.6);
      rockOutcrop(b, 21, -16, 11.3, 9.4, 7, [rockD, rock, rockL], 9, -0.5, 1.1, -0.9);
      rockOutcrop(b, 11, -27, 6.2, 6.4, 9, [rock, rockW, rockL], 8, -0.4, 0.2, -0.4);
      rockOutcrop(b, 32, -8, 6.6, 6.8, 13, [rockD, rock, rockL], 8, -0.4, 1.2, -0.2);
      rockOutcrop(b, 40, -20, 5.0, 4.4, 15, [rock, rockD, rockL], 7, -0.4, 0, 0);
      rockOutcrop(b, -32, -22, 5.4, 4.8, 17, [rock, rockD, rockL], 7, -0.4, -0.4, 0);
      rockOutcrop(b, -34, -4, 4.8, 4.2, 19, [rockD, rock, rockL], 7, -0.4, 0, 0);
      rockOutcrop(b, 38, 9, 4.4, 3.8, 21, [rock, rockD, rockL], 7, -0.4, 0.2, 0.3);
      rockOutcrop(b, 1, -25, 4.8, 3.8, 23, [rockD, rock, rockW], 7, -0.4, 0, 0);
      rockOutcrop(b, -4, -15, 3.4, 2.6, 25, [rock, rockD, rockL], 6, -0.3, 0, 0);
      rockOutcrop(b, 28, 2, 3.2, 2.6, 27, [rockD, rock, rockL], 6, -0.3, 0, 0);
      rockOutcrop(b, -17, 2, 2.8, 2.0, 29, [rock, rockD, rockW], 6, -0.3, 0, 0);
      rockOutcrop(b, 17, 2, 2.9, 2.1, 31, [rockD, rock, rockL], 6, -0.3, 0, 0);
      // smaller boulders and loose stones trailing out across the headland
      rockOutcrop(b, -39, 12, 2.2, 1.5, 33, [rock, rockD, rock], 5, -0.25, 0, 0);
      rockOutcrop(b, 44, 4, 2.1, 1.3, 35, [rockD, rock, rockW], 5, -0.25, 0, 0);
      rockOutcrop(b, -9, -3, 1.8, 1.2, 37, [rockL, rock, rockD], 5, -0.2, 0, 0);
      rockOutcrop(b, 9, -7, 2.2, 1.6, 39, [rockD, rock, rockL], 5, -0.25, 0, 0);
      rockOutcrop(b, -27, 6, 2.4, 1.6, 41, [rock, rockD, rockW], 5, -0.25, 0, 0);
      rockOutcrop(b, 33, 14, 1.8, 1.2, 43, [rockD, rock, rock], 5, -0.25, 0, 0);
      // stone base under the timber deck (y 0..2.1)
      b.box('matte', rockD, 0, 0, 13.4, 27, 0.5, 15.6);
      b.box('matte', '#9b9488', 0, 0.5, 13.4, 25.6, 1.55, 14.4);
      // timber deck planks
      hquad(b, 'matte', wood, 0, 2.1, 13.2, 25.0, 13.6);
      for (let k = 0; k < 7; k++) hquad(b, 'matte', '#79592f', 0, 2.13, 7.6 + k * 1.9, 25.0, 0.12);
      // deck railings (front + sides) with posts and top rail
      const rail = (x0: number, z0: number, x1: number, z1: number, n: number) => {
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0);
        b.box('matte', woodD, mx, 3.15, mz, 0.14, 0.14, len, ang);
        b.box('matte', woodD, mx, 2.62, mz, 0.09, 0.09, len, ang);
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          b.box('matte', woodD, x0 + (x1 - x0) * t, 2.1, z0 + (z1 - z0) * t, 0.13, 1.2, 0.13);
        }
      };
      rail(-12.4, 19.9, 12.4, 19.9, 11);
      rail(-12.4, 6.6, -12.4, 19.9, 6);
      rail(12.4, 6.6, 12.4, 19.9, 6);
      // steps down from the deck (both sides)
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) b.box('matte', '#a19a8d', s * (14.0 + i * 0.9), 0, 13.4, 0.95, 1.75 - i * 0.55, 4.6);
      // benches on the deck
      for (const x of [-7.5, 7.5]) {
        b.box('matte', woodD, x, 2.45, 17.8, 3.4, 0.16, 0.7);
        b.box('matte', woodD, x, 2.4, 18.05, 3.4, 0.85, 0.14);
        for (const sx of [-1.3, 1.3]) b.box('matte', rockD, x + sx, 2.1, 17.8, 0.22, 0.36, 0.62);
      }
      // kiosk on the deck (front-right)
      const kx = 8.6, kz = 11.2, ky = 2.1;
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box('matte', timB, kx + sx * 2.3, ky, kz + sz * 1.8, 0.2, 2.7, 0.2);
      b.box('matte', '#e7dfcf', kx, ky, kz - 0.4, 4.4, 2.4, 3.0);
      b.box('matte', '#4b5258', kx, ky + 2.7, kz, 6.0, 0.24, 5.0, 0.05);
      b.box('matte', '#3c4248', kx - 0.4, ky + 2.94, kz, 4.6, 0.12, 3.6, 0.05);
      b.box('matte', woodD, kx, ky + 1.0, kz + 1.25, 4.4, 0.16, 0.5);
      vquad(b, 'emissive', '#ffd28a', kx, ky + 1.85, kz + 1.14, 3.4, 0.55, 0, 0.02);
      // surfboard rack with 3 colourful boards
      for (const sx of [-1.4, 1.4]) b.box('matte', timB, -13.2 + sx, 2.1, 7.4, 0.18, 1.5, 0.18);
      b.box('matte', woodD, -13.2, 2.75, 7.4, 3.2, 0.12, 0.16);
      b.box('matte', woodD, -13.2, 3.35, 7.4, 3.2, 0.12, 0.16);
      const boards: [number, string][] = [[-14.3, '#f2c230'], [-13.2, '#2fa7a0'], [-12.1, '#ef6a5a']];
      for (const [bx, bc] of boards) {
        b.smoothSphere('gloss', bc, bx, 3.55, 7.62, 0.34, 1.85, 0.09, 8, 4);
        b.box('gloss', '#f6f3ea', bx, 2.8, 7.64, 0.08, 1.5, 0.06);
      }
      // another pair of boards leaning on the kiosk wall
      b.smoothSphere('gloss', '#3b6fd0', 6.3, 3.2, 10.9, 0.3, 1.7, 0.09, 8, 4);
      b.smoothSphere('gloss', '#f4f0e6', 11.6, 3.1, 10.9, 0.3, 1.65, 0.09, 8, 4);
      // surfer monument on a stone plinth (model's signature statue)
      const mx = -4.5, mz = 4.4;
      b.box('matte', '#a59e92', mx, 0, mz, 2.2, 2.1, 2.2);
      b.box('matte', '#b8b1a5', mx, 2.1, mz, 1.7, 0.3, 1.7);
      const bronze = '#8f8a7b';
      b.tube('matte', bronze, [mx - 0.32, 2.4, mz], [mx - 0.2, 3.8, mz + 0.05], 0.2, 5, 0.17);
      b.tube('matte', bronze, [mx + 0.3, 2.4, mz], [mx + 0.05, 3.8, mz - 0.05], 0.2, 5, 0.17);
      b.smoothSphere('matte', bronze, mx, 4.35, mz, 0.44, 0.72, 0.32, 7, 4);
      b.smoothSphere('matte', bronze, mx, 5.28, mz + 0.05, 0.28, 0.32, 0.28, 6, 4);
      b.tube('matte', bronze, [mx - 0.38, 4.75, mz], [mx - 0.72, 5.75, mz + 0.1], 0.13, 4);
      b.tube('matte', bronze, [mx + 0.38, 4.75, mz], [mx + 0.72, 5.75, mz + 0.1], 0.13, 4);
      b.smoothSphere('matte', '#c9c4b8', mx, 6.0, mz + 0.1, 2.5, 0.09, 0.46, 8, 4);
      // palms
      palm(b, -24, 0, 11, 0.22, 0.08, 1.15); palm(b, 25, -1, 12, 0.2, 0.1, 1.2); palm(b, 7, -19, 10.2, -0.15, 0.12, 1.1);
      // low coastal restinga shrubs (flat-shaded, varied greens) hugging the rock bases
      const SHR = ['#3c6a3c', '#4a7a47', '#335f39', '#55854d', '#437149'];
      const shrubs: [number, number, number][] = [
        [-10, 3, 1.7], [10, 4, 1.6], [-9, -8, 1.9], [13, -9, 1.8], [24, 4.5, 1.5], [32, 11.5, 1.6],
        [-29, 10, 1.5], [-37, 1, 1.4], [-15, -3, 1.8], [7, -10, 1.7], [-2, -6, 1.4], [20, -3, 1.6],
        [37, -5, 1.5], [43, -14, 1.3], [-40, 5, 1.3], [16, 12, 1.2], [-22, 4, 1.4], [3, -19, 1.2],
        [-44, 16, 1.5], [45, 12, 1.4], [-14, 14, 1.1], [21, 18, 1.0],
      ];
      shrubs.forEach(([sx, sz, sr], i) => {
        const c = SHR[i % SHR.length];
        b.sphere('matte', c, sx, 0.42 + sr * 0.2, sz, sr, sr * 0.64, sr * 0.92, 6, 3);
        b.sphere('matte', SHR[(i + 2) % SHR.length], sx + sr * 0.45, 0.36 + sr * 0.14, sz + sr * 0.2, sr * 0.62, sr * 0.46, sr * 0.58, 5, 3);
      });
      // coastal grass tufts around the rocks and lawn edges
      const tufts: [number, number, number][] = [
        [-38, -2, 1.5], [-30, -3, 1.3], [-8, -7, 1.5], [3, -4, 1.4], [13, -5, 1.6], [20, -7, 1.45],
        [30, -2, 1.5], [36, 2, 1.4], [42, 0, 1.55], [-42, 10, 1.45], [-35, 8, 1.3], [29, 8, 1.4],
        [40, 15, 1.5], [-18, 5, 1.2], [18, 5.5, 1.25], [6, -15, 1.35], [-4, -22, 1.4], [-24, -1, 1.3],
        [26, 14, 1.4], [-31, 15, 1.4], [45, 8, 1.4], [-12, 12, 1.15], [7, 25, 1.4], [-9, 24, 1.3],
        [22, 23, 1.35], [-21, 24, 1.25], [14, 17, 1.2], [-6, 16, 1.1], [2, 5, 1.15], [-36, 16, 1.3],
        [34, 22, 1.3], [-28, 20, 1.2], [48, 16, 1.3], [19, -1, 1.25], [-25, -4, 1.2], [40, -10, 1.35],
      ];
      tufts.forEach(([tx, tz, ts], i) => grassTuft(b, tx, tz, ts, i % 3 === 0 ? '#6a8745' : (i % 3 === 1 ? '#527540' : '#42663b'), i + 2));
      // sign at the head of the deck steps facing +Z
      for (const x of [-5.2, 1.2]) b.box('matte', timB, x + 1.8, 0, 20.6, 0.22, 3.6, 0.22);
      b.box('matte', '#14303b', 0, 3.1, 20.6, 9.8, 2.5, 0.2);
      b.sign('ARPOADOR', 0, 4.35, 20.74, 9.0, 2.1, 0, {
        bg: '#14303b', bg2: '#0c2029', fg: '#f6f1e2', accent: '#f2b13c', font: 'display', sub: 'PEDRA DO ARPOADOR · RIO', pattern: 'waves', border: true,
      });
    },
  },

  /* 14. Copacabana Beach — wave-mosaic promenade, kiosks, umbrellas, palms, beach volleyball. */
  'copacabana-beach': {
    build(b) {
      // strip runs along local Z (world Z); promenade at lx -22..-12, sand zone -12..+10, lz -56..+74
      const black = '#1e2023', cream = '#efe8d9', sandW = '#e6d6b2', wood = '#7a5a3a';
      hquad(b, 'matte', '#e9e3d5', -17, 0.04, 9, 10.4, 131);
      // three bold sinusoidal black bands + two thin echo bands
      for (const [x0, ph, wd] of [[-19.7, 0.0, 1.6], [-17.0, 0.7, 1.6], [-14.3, 1.4, 1.6], [-12.75, 2.1, 0.5], [-21.25, 2.1, 0.5]] as [number, number, number][]) {
        waveBand(b, black, x0, 0.075, -55.5, 73.5, 2.15, 0.72, TAU / 17, ph, wd);
      }
      // low curb between promenade and sand
      b.box('matte', '#cfc7b6', -11.85, 0, 9, 0.34, 0.16, 130);
      // kiosks (thatch roofs, timber posts)
      kiosk(b, -9.2, -44, 0, '#d9c48f'); kiosk(b, -9.2, -14, 0, '#d6c08a'); kiosk(b, -9.2, 22, 0, '#d9c48f'); kiosk(b, -9.2, 52, 0, '#d6c08a');
      // umbrellas + tables + chairs
      const cols = ['#f0c02c', '#ef6a52', '#2ba6a0', '#f4f0e6'];
      const umb: [number, number, number, number][] = [
        [-4.5, -50, 0, 0], [2, -40, 0, 1], [6.5, -32, 0, 2], [-2.5, -24, 0, 3],
        [3.5, -6, 0, 1], [-4.0, 2, 0, 2], [6.0, 8, 0, 0], [-1.5, 16, 0, 3],
        [4.5, 30, 0, 0], [-3.5, 38, 0, 1], [7.0, 42, 0, 2], [-2.0, 52, 0, 3], [5.5, 62, 0, 1], [-4.0, 68, 0, 0],
      ];
      umb.forEach(([x, z, _, ci], i) => {
        umbrella(b, x, z, cols[ci], 0.04, i % 3 === 0 ? 1.45 : 1.3);
        if (i % 2 === 0) beachKit(b, x + 1.25, z + 0.7, 0.04, cols[(ci + 2) % 4]);
      });
      // coconut palms along the promenade edge
      for (const [z, h] of [[-53, 8.6], [-30, 9.8], [-2, 9.0], [9, 10.4], [37, 9.2], [40.5, 0], [61, 10.0], [72, 8.4]] as [number, number][]) {
        if (h <= 0) continue;
        palm(b, -8.2, z, h, 0.3, 0.05, 1.05);
      }
      // beach volleyball net + court lines
      const vx0 = -5.5, vx1 = 6.5, vz = -20;
      b.box('matte', '#5a5f63', vx0, 0.04, vz, 0.12, 2.5, 0.12);
      b.box('matte', '#5a5f63', vx1, 0.04, vz, 0.12, 2.5, 0.12);
      vquad2(b, 'matte', '#f4f2ec', (vx0 + vx1) / 2, 2.25, vz, vx1 - vx0, 0.1, 0);
      vquad(b, 'glass', '#2e3439', (vx0 + vx1) / 2, 1.7, vz, vx1 - vx0 - 0.2, 0.95, 0);
      hquad(b, 'matte', '#f4f1e8', (vx0 + vx1) / 2, 0.056, vz + 4.2, vx1 - vx0, 0.14);
      hquad(b, 'matte', '#f4f1e8', (vx0 + vx1) / 2, 0.056, vz - 4.2, vx1 - vx0, 0.14);
      hquad(b, 'matte', '#f4f1e8', vx0, 0.056, vz, 0.14, 8.4);
      hquad(b, 'matte', '#f4f1e8', vx1, 0.056, vz, 0.14, 8.4);
      // COPACABANA sign on timber posts along the promenade
      for (const z of [30.6, 39.4]) b.box('matte', wood, -17, 0, z, 0.26, 4.4, 0.26);
      b.box('matte', '#13242f', -17, 3.9, 35, 12.6, 2.9, 0.22);
      b.sign('COPACABANA', -17, 5.3, 35.16, 12.0, 2.5, 0, {
        bg: '#13242f', bg2: '#0c3a46', fg: '#f7f2e4', accent: '#f0b93a', font: 'display', sub: 'RIO DE JANEIRO', pattern: 'waves', border: true,
      });
      // boardwalk shower post + bins for a lived-in promenade
      for (const z of [-36, 44]) {
        b.tube('metal', '#9aa0a4', [-11.3, 0.05, z], [-11.3, 2.4, z], 0.07, 4);
        b.box('metal', '#c9ccd0', -11.3, 2.4, z + 0.18, 0.42, 0.1, 0.32);
      }
      void sandW;
    },
  },

  /* 15. Ipanema Beach — pale sand-toned promenade with diagonal ripple mosaic (placed on the mapped Ipanema sand band). */
  'ipanema-beach': {
    yaw: 2.356, // local +X = seaward (NW over the open water), local +Z along the beach toward NE
    build(b) {
      // Off-anchor placement: the registered lat/lon lands ~225 m inland; this keeps the strip on the open Ipanema sand field
      // at world (-1190, 530), with ~40 m clearance to the nearest building footprint (the earlier (-1295, 612) spot clipped one).
      const OX = 226.3, OZ = -7.1;
      const P = (u: number, v: number): [number, number] => [OX + u, OZ + v];
      const black = '#202225', cream = '#f1e4c8', sandW = '#e8d9bd', wood = '#7a5a3a';
      const p0 = P(-7, 0);
      // wider pale promenade 12 m wide, v in [-62, 62]; mosaic: diagonal black/cream ripple stripes
      b.box('matte', sandW, p0[0], 0, p0[1], 12.2, 0.085, 124.4);
      hquad(b, 'matte', black, p0[0] - 5.85, 0.095, p0[1], 0.35, 124.0);
      hquad(b, 'matte', black, p0[0] + 5.85, 0.095, p0[1], 0.35, 124.0);
      // diagonal ripple bands
      for (let k = 0; k < 30; k++) {
        const v = -61 + k * 4.2;
        const [x, z] = P(-7, v);
        const sk = 2.6;
        // band quad slanted across the 11.4 m promenade width
        b.quad('matte', black, [x - 5.6, 0.097, z - sk], [x + 5.6, 0.097, z + sk], [x + 5.6, 0.097, z + sk + 1.15], [x - 5.6, 0.097, z - sk + 1.15], [0, 1, 0]);
        if (k % 2 === 0) {
          const z2 = z + 1.75;
          b.quad('matte', black, [x - 5.6, 0.097, z2 - sk], [x + 5.6, 0.097, z2 + sk], [x + 5.6, 0.097, z2 + sk + 0.42], [x - 5.6, 0.097, z2 - sk + 0.42], [0, 1, 0]);
        }
      }
      // central concentric sun mosaic (black ring, cream, black, cream)
      const [mx, mz] = P(-7, 0);
      hdisc(b, 'matte', black, mx, 0.104, mz, 3.3, 16, 1, 1);
      hdisc(b, 'matte', cream, mx, 0.109, mz, 2.6, 16, 1, 1);
      hdisc(b, 'matte', black, mx, 0.114, mz, 1.8, 14, 1, 1);
      hdisc(b, 'matte', cream, mx, 0.119, mz, 1.05, 12, 1, 1);
      hdisc(b, 'matte', black, mx, 0.124, mz, 0.45, 10, 1, 1);
      // low curb
      const [cx, cz] = P(-0.9, 0);
      b.box('matte', '#d8c9a9', cx, 0, cz, 0.32, 0.15, 122);
      // 3 kiosks (white-washed with blue trim + pale roofs)
      for (const [v, roofCol] of [[-36, '#dcc998'], [4, '#d8c38e'], [40, '#dcc998']] as [number, string][]) {
        const [kx, kz] = P(1.6, v);
        kiosk(b, kx, kz, 0, roofCol, '#e9e2d2', '#bfe2ef');
        const [bx, bz] = P(1.6, v - 2.6);
        b.box('matte', '#2f6fb2', bx, 0.04, bz, 5.4, 0.22, 0.3);
      }
      // surfboard racks (2 racks x 4 boards)
      const boardCols = ['#2f7fd0', '#f2efe6', '#f08a2c', '#2aa39a', '#f2c230', '#ef6a5a', '#3a64c8', '#f4f0e6'];
      [[-12, 0], [25, 1]].forEach(([v, r], ri) => {
        const [rx, rz] = P(3.4, v);
        for (const sx of [-1.5, 1.5]) b.box('matte', wood, rx + sx * 0.0, 0.04, rz + sx, 0.16, 1.55, 0.16);
        b.box('matte', '#6f5335', rx, 0.85, rz, 0.14, 0.12, 3.4);
        b.box('matte', '#6f5335', rx, 1.45, rz, 0.14, 0.12, 3.4);
        for (let k = 0; k < 4; k++) {
          const bz = rz - 1.15 + k * 0.78;
          b.smoothSphere('gloss', boardCols[ri * 4 + k], rx + 0.18, 1.62, bz, 0.09, 1.75, 0.32, 8, 4);
          b.box('gloss', '#f8f5ee', rx + 0.245, 0.9, bz, 0.05, 1.4, 0.07);
        }
      });
      // 5 tall palms along the sand edge
      for (const [u, v, h, lx] of [[1.0, -52, 11.5, 0.22], [1.2, -22, 12.5, 0.2], [1.0, 18, 10.8, 0.25], [1.4, 31, 12.0, 0.18], [1.0, 54, 11.2, 0.22]] as [number, number, number, number][]) {
        const [px, pz] = P(u, v);
        palm(b, px, pz, h, lx, 0.08, 1.2);
      }
      // umbrellas (orange / blue / white) + tables
      const cols = ['#f08a2c', '#2f6fd0', '#f4f0e6', '#2aa39a'];
      const umb: [number, number, number][] = [
        [7, -50, 0], [12.5, -42, 1], [8, -30, 2], [14, -22, 0], [7.5, -8, 3],
        [13.5, 2, 1], [8, 12, 0], [14.5, 20, 2], [8.5, 34, 1], [13, 46, 0], [9, 56, 2],
      ];
      umb.forEach(([u, v, ci], i) => {
        const [x, z] = P(u, v);
        umbrella(b, x, z, cols[ci], 0.04, i % 3 === 0 ? 1.42 : 1.28);
        if (i % 3 === 1) { const [tx, tz] = P(u + 1.2, v + 0.6); beachKit(b, tx, tz, 0.04, cols[(ci + 1) % 4]); }
      });
      // low beach shower post
      const [sx, sz] = P(0.4, 14);
      b.cyl('matte', '#cfc8b8', sx, sz, 0.5, 0.45, 0.04, 0.12, 8);
      b.tube('metal', '#9aa0a4', [sx, 0.05, sz], [sx, 2.65, sz], 0.08, 4);
      b.box('metal', '#c9ccd0', sx + 0.24, 2.65, sz, 0.46, 0.1, 0.34);
      b.cyl('gloss', '#3f97b0', sx, sz, 0.42, 0.42, 0.16, 0.04, 8);
      // signs: promenade boardwalk sign + kiosk sign
      const [g1x, g1z] = P(-7, 31.5);
      for (const dv of [-5.2, 5.2]) b.box('matte', wood, g1x, 0.04, g1z + dv, 0.26, 4.4, 0.26);
      b.box('matte', '#f0e4cc', g1x, 4.0, g1z, 0.22, 2.9, 11.6);
      b.sign('GAROTA DE IPANEMA', g1x + 0.16, 5.45, g1z, 11.0, 2.5, HPI, {
        bg: '#f3ead8', bg2: '#e4d5b8', fg: '#1b2a38', accent: '#2f7fd0', font: 'serif', italic: true, weight: 800, sub: 'IPANEMA · RIO DE JANEIRO', pattern: 'waves', border: true,
      });
      const [g2x, g2z] = P(-7.3, -30);
      for (const dv of [-3.4, 3.4]) b.box('matte', wood, g2x, 0.04, g2z + dv, 0.24, 3.6, 0.24);
      b.box('matte', '#1c3a5a', g2x, 3.1, g2z, 0.2, 2.0, 8.0);
      b.sign('IPANEMA', g2x + 0.15, 4.1, g2z, 7.6, 1.8, HPI, {
        bg: '#1c3a5a', bg2: '#10263e', fg: '#f7f3ea', accent: '#f2a33c', font: 'display', sub: 'RIO DE JANEIRO', border: true,
      });
      void cream;
    },
  },
};

/* ================================================================ ROME ================================================================ */

const MODELS_ROME: LandmarkModelMap = {
  /* 16. Colosseum — elliptical travertine amphitheatre, 52 bays, 3 arcade tiers, attic, ruined south-east arc. */
  colosseum: {
    build(b) {
      const tones = ['#cdbb9f', '#c5b293', '#d4c3a8', '#c9b699', '#bfab8c'];
      const travL = '#dccbb0', travD = '#b9a688', ruinTone = '#bda887', dark = '#332a21', dark2 = '#3d3328', roof = '#b7a384';
      const RX = 94, RZ = 78, RX2 = 78, RZ2 = 62, NB = 52, DA = TAU / NB;
      const pt = (a: number, rx: number, rz: number): [number, number] => [Math.cos(a) * rx, Math.sin(a) * rz];
      const rotAt = (a: number, rx = RX, rz = RZ): number => {
        const nx = Math.cos(a) / rx, nz = Math.sin(a) / rz, l = Math.hypot(nx, nz);
        return Math.atan2(nx / l, nz / l);
      };
      const level: number[] = [];
      for (let i = 0; i < NB; i++) {
        const a = (i + 0.5) * DA;
        let lv = 4;
        if (a > 0.1 && a < 1.44) lv = (a < 0.26 || a > 1.28) ? 3 : 2;
        level.push(lv);
      }
      const T1 = 16.4, T2 = 32.0, T3 = 44.4, T4 = 48.0;
      const archSpec: [number, number, number, number, number, number][] = [
        // bottom, w, h, surroundW, surroundH, topBand
        [1.9, 5.0, 9.8, 6.2, 10.4, T1], [18.2, 4.9, 10.0, 6.1, 10.6, T2], [33.4, 4.7, 9.4, 5.9, 10.0, T3],
      ];
      for (let i = 0; i < NB; i++) {
        const a0 = i * DA - DA / 2, a1 = i * DA + DA / 2, ac = i * DA;
        const lv = level[i];
        const col = lv < 4 ? ruinTone : tones[(i * 7) % 5];
        // wall shell quads per tier + roof cap
        const quadRing = (y0: number, y1: number, r0: number, r1: number, rx = RX, rz = RZ, colr = col, hintN = 1) => {
          const p0 = pt(a0, rx * r0, rz * r0), p1 = pt(a1, rx * r0, rz * r0), p2 = pt(a1, rx * r1, rz * r1), p3 = pt(a0, rx * r1, rz * r1);
          const n = pt(ac, 1, 1);
          b.quad('matte', colr, [p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p2[0], y1, p2[1]], [p3[0], y1, p3[1]], [n[0] * hintN, 0, n[1] * hintN]);
        };
        quadRing(0, T1, 1, 1);
        quadRing(T1, T2, 1, 1);
        if (lv >= 3) quadRing(T2, T3, 1, 1);
        if (lv === 4) quadRing(T3, T4, 1, 1);
        // roof cap from outer edge to inner ring
        {
          const capY = lv === 2 ? T2 + 0.05 : T3 + 0.05;
          const A = pt(a0, RX - 0.5, RZ - 0.5), B = pt(a1, RX - 0.5, RZ - 0.5), C = pt(a1, RX2, RZ2), D = pt(a0, RX2, RZ2);
          b.quad('matte', roof, [A[0], capY, A[1]], [B[0], capY, B[1]], [C[0], capY, C[1]], [D[0], capY, D[1]], [0, 1, 0]);
          // inner face of the upper outer ring above the inner ring (visible from the arena / drone)
          if (lv >= 3) {
            const nx = -Math.cos(ac) / RX2, nz = -Math.sin(ac) / RZ2;
            b.quad('matte', '#a8946f', [D[0], T2, D[1]], [C[0], T2, C[1]], [C[0], T3 + 0.03, C[1]], [D[0], T3 + 0.03, D[1]], [nx, 0, nz]);
          }
        }
        // cornice strips at tier tops
        const corn: [number, number][] = [];
        if (lv >= 1) corn.push([T1 - 0.42, 1]);
        if (lv >= 2) corn.push([T2 - 0.42, 2]);
        if (lv >= 3) corn.push([T3 - 0.42, 3]);
        if (lv === 4) corn.push([T4 - 0.42, 4]);
        for (const [cy, ck] of corn) {
          const k = 1.008 + (ck === 4 ? 0.014 : 0);
          quadRing(cy, cy + 0.8, k, k, RX, RZ, travL);
          const A = pt(a0, RX * k, RZ * k), B = pt(a1, RX * k, RZ * k), C = pt(a1, RX, RZ), D = pt(a0, RX, RZ);
          b.quad('matte', travL, [A[0], cy + 0.8, A[1]], [B[0], cy + 0.8, B[1]], [C[0], cy + 0.8, C[1]], [D[0], cy + 0.8, D[1]], [0, 1, 0]);
        }
        // arches on the outer wall
        const rot = rotAt(ac);
        const c = pt(ac, RX, RZ);
        for (let t = 0; t < 3; t++) {
          if (t >= lv) break;
          const [yb, w, h, sw, sh] = archSpec[t];
          archPanel(b, 'matte', t === 2 ? ruinTone : travL, c[0], yb - 0.25, c[1], sw, sh, rot, 0.2, 5);
          archPanel(b, 'matte', t === 0 ? dark : dark2, c[0], yb, c[1], w, h, rot, 0.26, 5);
        }
        // attic rectangular window + small pilaster strips
        if (lv === 4) {
          panel(b, 'matte', '#2c251e', c[0], 45.7, c[1], 1.5, 1.85, rot, 0.24);
          panel(b, 'matte', travL, c[0], T3 + 0.2, c[1], 0.95, 3.5, rot, 0.3);
        }
        // engaged pilaster strip at the left boundary (height = max of neighbours)
        {
          const al = a0, lvB = Math.max(lv, level[(i + NB - 1) % NB]);
          const topY = lvB === 4 ? T4 : lvB === 3 ? T3 : T2;
          const pc = pt(al, RX, RZ), pr = rotAt(al);
          panel(b, 'matte', travL, pc[0], 1.2, pc[1], 1.2, T1 - 1.6, pr, 0.3);
          panel(b, 'matte', travL, pc[0], T1, pc[1], 1.15, T2 - T1 - 0.8, pr, 0.3);
          if (lvB >= 3) panel(b, 'matte', travL, pc[0], T2, pc[1], 1.1, T3 - T2 - 0.8, pr, 0.3);
          if (lvB === 4) panel(b, 'matte', travL, pc[0], T3, pc[1], 1.0, 3.0, pr, 0.32);
          void topY;
        }
      }
      // inner ring (2 arcade tiers, 36 segments) + top walkway
      const N2 = 36, DA2 = TAU / N2, H2 = 32.0;
      for (let i = 0; i < N2; i++) {
        const a0 = i * DA2, a1 = (i + 1) * DA2, ac = (a0 + a1) / 2;
        const p0 = pt(a0, RX2, RZ2), p1 = pt(a1, RX2, RZ2);
        const nx = -Math.cos(ac) / RX2, nz = -Math.sin(ac) / RZ2;
        b.quad('matte', i % 3 === 0 ? '#b5a182' : '#c0ac8d', [p0[0], 0, p0[1]], [p1[0], 0, p1[1]], [p1[0], H2, p1[1]], [p0[0], H2, p0[1]], [nx, 0, nz]);
        // cap walkway
        const q0 = pt(a0, RX2 - 5.5, RZ2 - 5.5), q1 = pt(a1, RX2 - 5.5, RZ2 - 5.5);
        b.quad('matte', '#a99576', [p0[0], H2 + 0.05, p0[1]], [p1[0], H2 + 0.05, p1[1]], [q1[0], H2 + 0.05, q1[1]], [q0[0], H2 + 0.05, q0[1]], [0, 1, 0]);
        // two tiers of dark arches facing inward
        for (const [yb, w, h] of [[2.0, 4.2, 8.6], [17.8, 4.0, 9.2]] as [number, number, number][]) {
          const pc = pt(ac, RX2, RZ2);
          const rIn = Math.atan2(nx, nz);
          archPanel(b, 'matte', dark, pc[0], yb, pc[1], w, h, rIn, 0.1, 4);
        }
      }
      // arena sand floor + hypogeum (exposed service corridors)
      hdisc(b, 'matte', '#d6bd8e', 0, 0.3, 0, 1, 18, 42.5, 30.5);
      hdisc(b, 'matte', '#5f4636', 0, 0.34, 0, 1, 14, 24, 14.5);
      frustum(b, 'matte', '#b7a283', 0, 0.35, 0, 23.5, 14.2, 23.0, 13.8, 1.3, 16, {});
      for (const x of [-11, 0, 11]) b.box('matte', '#b7a283', x, 0.35, 0, 1.2, 1.25, 26);
      for (const z of [-5, 5]) b.box('matte', '#a8946f', 0, 0.35, z, 44, 1.0, 1.0);
      // exposed radial walls in the ruined arc
      for (const [a, hh] of [[0.45, 9.5], [0.72, 11.5], [0.98, 8.5], [1.22, 10.5]] as [number, number][]) {
        const px = Math.cos(a) * 60, pz = Math.sin(a) * 47;
        b.box('matte', '#b29a78', px, 0.3, pz, 17, hh, 1.7, -a + PI / 2 - 0.28);
      }
      // ground plinth ring (travertine base slabs) — subtle, flat ring of thin boxes skipped; entrance sign instead
      // COLOSSEUM sign on a modest board near the north-west entrance
      b.box('matte', '#b3a184', -3.4, 0, -85.2, 1.1, 3.6, 1.1);
      b.box('matte', '#b3a184', 3.4, 0, -85.2, 1.1, 3.6, 1.1);
      b.box('matte', '#8f7c60', 0, 3.4, -85.1, 9.0, 0.7, 1.3);
      b.box('matte', '#241d16', 0, 4.0, -85.2, 8.0, 2.7, 0.35);
      b.sign('COLOSSEUM', 0, 5.35, -85.45, 7.4, 2.3, PI, {
        bg: '#241d16', bg2: '#15100b', fg: '#f3e7cf', accent: '#c9a55a', font: 'serif', sub: 'AMPHITHEATRUM FLAVIUM · ROMA', border: true,
      });
    },
  },

  /* 17. Pantheon — Corinthian portico with pediment, massive brick rotunda and lead-grey dome with oculus. */
  pantheon: {
    // registry yaw PI: portico faces north (local +Z); rotunda centre at local z = -14
    build(b) {
      const trav = '#d3c8b4', travL = '#e0d6c3', travD = '#bcae97', rotCol = '#b3a58f', rotCol2 = '#a59680', brickBand = '#9f907a', lead = '#8d8c86', granite = '#8f8d88', bronze = '#5a4a34', gold = '#c2a05a';
      const RZ0 = -14, RR = 21.5;
      // rotunda drum with brick/concrete banding + cornice rings
      b.cyl('matte', '#9f9483', 0, RZ0, 22.1, 22.1, 0, 1.5, 22, { cap: false });
      b.cyl('matte', rotCol, 0, RZ0, RR, RR - 0.15, 1.5, 21.0, 22, { cap: false });
      b.cyl('matte', rotCol2, 0, RZ0, RR + 0.1, RR - 0.05, 8.4, 0.9, 22, { cap: false });
      b.cyl('matte', rotCol2, 0, RZ0, RR - 0.12, RR - 0.25, 14.6, 0.8, 22, { cap: false });
      b.cyl('matte', travD, 0, RZ0, RR + 0.12, RR + 0.12, 22.5, 0.65, 22, { cap: false });
      b.cyl('matte', trav, 0, RZ0, RR + 0.45, RR + 0.45, 23.15, 0.75, 22, { cap: false });
      // shallow stepped dome (lead-grey) + oculus rim/dark hole
      b.cyl('matte', '#93928c', 0, RZ0, RR - 0.7, RR - 2.3, 23.9, 2.2, 22, { cap: false });
      b.smoothSphere('matte', lead, 0, 26.1, RZ0, RR - 2.9, 8.9, RR - 2.9, 20, 7);
      b.cyl('matte', '#7e7d78', 0, RZ0, 4.1, 3.7, 34.2, 0.9, 12, { cap: false });
      hdisc(b, 'matte', '#252528', 0, 35.12, RZ0, 3.7, 12);
      // subtle dome ribs (8)
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + 0.2;
        const ca = Math.cos(a), sa = Math.sin(a);
        b.tube('matte', '#83827c', [ca * (RR - 2.4), 24.1, RZ0 + sa * (RR - 2.4)], [ca * 3.2, 34.5, RZ0 + sa * 3.2], 0.22, 3);
      }
      // intermediate block between portico and rotunda
      b.box('matte', travD, 0, 0, 1.6, 35, 21.6, 10.5);
      b.box('matte', trav, 0, 21.6, 1.6, 36, 1.0, 11.0);
      // portico podium steps (y 0..1.5), floor z -6.5..+21
      b.box('matte', travL, 0, 0, 12.2, 38.5, 0.5, 19.5);
      b.box('matte', travL, 0, 0.5, 12.6, 37.2, 0.5, 18.2);
      b.box('matte', trav, 0, 1.0, 13.0, 36.0, 0.5, 17.0);
      // columns: 8 front (z=19.2) + 8 back (z=10.8) + 2 pairs on the sides
      const colZ = [19.4, 10.6];
      for (const cz of colZ) {
        for (let i = 0; i < 8; i++) {
          const x = -14.7 + i * 4.2;
          column(b, x, cz, 0.74, 1.5, 12.4, granite, 10, '#cdbf9f');
          b.box('matte', gold, x, 13.45, cz, 1.8, 0.22, 1.8);
        }
      }
      for (const s of [-1, 1]) for (const cz of [13.4, 16.4]) column(b, s * 15.0, cz, 0.7, 1.5, 12.4, granite, 8, '#cdbf9f');
      // entablature + frieze + cornice + pediment + roof
      b.box('matte', trav, 0, 13.9, 12.5, 35.4, 2.0, 16.4);
      b.box('matte', travL, 0, 14.25, 13.0, 34.8, 1.15, 15.6);
      b.box('matte', travL, 0, 15.9, 12.6, 37.2, 0.6, 17.8);
      b.gable('matte', lead, 0, 16.5, 12.5, 35.2, 5.3, 15.8);
      gableFront(b, 'matte', travL, 0, 16.55, 20.45, 35.2, 5.3, 0, 0.04);
      // pediment raking cornice strips
      for (const s of [-1, 1]) {
        b.tube('matte', travL, [s * 17.4, 16.6, 20.5], [0, 21.75, 20.5], 0.28, 4);
      }
      // bronze doors + marble door frame + gilded rosettes
      b.box('matte', travL, 0, 1.5, 6.75, 8.6, 12.0, 0.7);
      vquad(b, 'metal', bronze, 0, 7.4, 7.14, 7.0, 11.2, 0, 0);
      for (const x of [-1.75, 0, 1.75]) vquad(b, 'metal', '#3e3224', x, 7.4, 7.2, 0.14, 11.2, 0, 0);
      for (const y of [4.6, 7.4, 10.2]) vquad(b, 'metal', '#3e3224', 0, y, 7.2, 7.0, 0.14, 0, 0);
      for (const x of [-4.3, 4.3]) b.box('matte', '#c9b896', x, 1.5, 7.1, 1.4, 12.2, 1.4);
      // bronze ceiling beams hint inside the portico
      for (const z of [12.5, 15.5, 18.0]) b.box('metal', '#7a6a4a', 0, 13.75, z, 30, 0.16, 0.5);
      // portico side walls (marble-clad)
      for (const s of [-1, 1]) b.box('matte', trav, s * 16.8, 1.5, 12.5, 1.4, 12.4, 16.0);
      // inscription on the frieze: M·AGRIPPA·L·F·COS·TERTIVM·FECIT
      b.sign('M·AGRIPPA·L·F·COS·TERTIVM·FECIT', 0, 14.82, 20.86, 28, 1.25, 0, {
        bg: '#d6cab6', bg2: '#cfc2ad', fg: '#453a2b', accent: '#8a7a60', font: 'serif', weight: 700, border: false,
      });
      /* --- Piazza della Rotonda: paved apron, fountain basin and central obelisk --- */
      hquad(b, 'matte', '#b3a893', 0, 0.045, 34.5, 46, 25);
      hquad(b, 'matte', '#c1b7a2', 0, 0.052, 34.5, 39, 19);
      hquad(b, 'matte', '#a2967f', 0, 0.056, 22.7, 46, 0.9);
      hquad(b, 'matte', '#a2967f', 0, 0.056, 46.3, 46, 0.9);
      for (const sx of [-1, 1]) hquad(b, 'matte', '#a2967f', sx * 22.8, 0.056, 34.5, 0.9, 24);
      {
        const fx = 2, fz = 34;
        // low travertine basin: stone surround, outer wall, rim, water and inner glow
        hdisc(b, 'matte', '#a79b84', fx, 0.058, fz, 6.2, 16);
        b.cyl('matte', '#cfc4ae', fx, fz, 5.3, 5.3, 0.06, 0.7, 16, { cap: false });
        b.cyl('matte', '#d9cfba', fx, fz, 5.5, 5.5, 0.72, 0.14, 16, { cap: false });
        hdisc(b, 'matte', '#d9cfba', fx, 0.86, fz, 5.5, 16);
        hdisc(b, 'gloss', '#3f9bb4', fx, 0.88, fz, 4.6, 16);
        hdisc(b, 'gloss', '#6cc3d4', fx, 0.9, fz, 2.4, 12);
        // central pedestal, upper bowl, water jet and four low spouts
        b.cyl('matte', '#c3b8a2', fx, fz, 1.55, 1.35, 0.06, 2.4, 10, { cap: true });
        b.cyl('matte', '#d2c7b1', fx, fz, 1.65, 1.65, 2.46, 0.24, 10, { cap: true });
        b.cyl('matte', '#c9bea8', fx, fz, 0.9, 2.15, 2.7, 0.85, 12, { cap: false });
        b.cyl('gloss', '#bfe3ee', fx, fz, 2.1, 1.9, 2.6, 0.14, 12, { cap: false });
        b.cyl('gloss', '#a9dbe6', fx, fz, 1.85, 2.2, 3.56, 0.05, 12, { cap: false });
        b.cyl('gloss', '#d6eef5', fx, fz, 0.1, 0.06, 3.5, 1.9, 5, { cap: false });
        b.sphere('gloss', '#e6f5fa', fx, 5.5, fz, 0.5, 0.34, 0.5, 6, 3);
        for (let k = 0; k < 4; k++) {
          const a = k * HPI + 0.6;
          b.tube('gloss', '#cfeaf3', [fx + Math.cos(a) * 0.55, 3.1, fz + Math.sin(a) * 0.55], [fx + Math.cos(a) * 2.6, 2.2, fz + Math.sin(a) * 2.6], 0.08, 4);
        }
        // obelisk rising from the fountain: pedestal, tapered granite shaft, pyramidion and gilt cross
        b.box('matte', '#c9bea8', fx, 3.56, fz, 1.8, 1.15, 1.8);
        b.box('matte', '#b7aa92', fx, 4.71, fz, 1.35, 0.3, 1.35);
        b.cyl('matte', '#b68e5e', fx, fz, 1.05, 0.78, 5.0, 4.6, 4, { rot: Math.PI / 4, cap: false });
        b.cyl('matte', '#ab8456', fx, fz, 0.78, 0.42, 9.6, 3.9, 4, { rot: Math.PI / 4, cap: false });
        b.cone('matte', '#b68e5e', fx, fz, 0.42, 13.5, 1.25, 4, { rot: Math.PI / 4 });
        b.sphere('metal', '#c9a85a', fx, 14.9, fz, 0.17, 0.17, 0.17, 6, 3);
        b.box('metal', '#c9a85a', fx, 15.05, fz, 0.1, 1.15, 0.1);
        b.box('metal', '#c9a85a', fx, 15.55, fz, 0.62, 0.1, 0.1);
      }
      // travertine bollards marking the piazza edge
      for (const bx of [-19, -10, 10, 19]) {
        b.cyl('matte', '#c6bba5', bx, 45.3, 0.36, 0.28, 0.05, 0.95, 6);
        b.sphere('matte', '#d2c7b1', bx, 1.05, 45.3, 0.3, 0.24, 0.3, 6, 2);
      }
    },
  },

  /* 18. Fontana di Trevi — Baroque travertine facade, Oceanus on his shell chariot, turquoise basin. */
  trevi: {
    build(b) {
      const trav = '#d8c7a8', travL = '#e3d4b7', travD = '#bfae90', niche = '#463e32', marble = '#efe9db', rockC = ['#a89b84', '#b9ad96', '#9c907b'], water = '#2f9db8', waterGlow = '#62d8e8';
      const FZ = -12; // facade front plane (facade occupies z -22..-12)
      // palazzo facade backdrop + cornices + balustrade
      b.box('matte', trav, 0, 0, -17, 46, 25.6, 10);
      for (const y of [20.6, 24.6]) b.box('matte', travL, 0, y, -11.75, 47.4, 0.9, 1.2);
      b.box('matte', trav, 0, 25.5, -11.6, 46.8, 1.1, 1.0);
      b.box('matte', trav, 0, 26.6, -17, 46.4, 0.3, 10.2);
      // rooftop statues on pedestals
      for (const x of [-20, -10, 0, 10, 20]) {
        b.box('matte', travL, x, 26.6, -12.0, 1.5, 1.1, 1.5);
        b.tube('matte', marble, [x, 27.7, -12.0], [x + (x > 0 ? 0.25 : -0.25), 30.6, -12.0], 0.36, 5, 0.24);
        b.sphere('matte', marble, x + (x > 0 ? 0.28 : -0.28), 31.1, -12.0, 0.3, 0.36, 0.3, 6, 3);
      }
      // giant order: 4 columns + 2 pilasters + entablature
      for (const x of [-21.4, -7.5, 7.5, 21.4]) {
        column(b, x, -11.15, 0.82, 3.0, 18.6, '#e0d0b4', 8, '#d3c2a4');
        b.box('matte', '#c9b694', x, 3.0, -11.15, 2.2, 0.9, 2.2);
      }
      for (const x of [-14.2, 14.2]) b.box('matte', travL, x, 2.6, -11.55, 1.9, 18.4, 0.9);
      b.box('matte', travL, 0, 2.5, -11.5, 46.6, 0.7, 1.1);
      b.box('matte', travL, 0, 21.5, -11.4, 47.2, 3.0, 1.6);
      // cornice under the inscription + inscription band
      b.box('matte', '#e6d8bd', 0, 24.2, -10.9, 41, 0.45, 0.5);
      b.sign('FONTANA DI TREVI', 0, 23.0, -10.55, 17.5, 1.65, 0, {
        bg: '#d6c5a6', bg2: '#cebb9b', fg: '#4a3d2b', accent: '#8f7c5c', font: 'serif', weight: 800, border: false,
      });
      // central triumphal arch niche
      archPanel(b, 'matte', '#c9b795', 0, 0.5, FZ, 13.6, 17.2, 0, 0.08, 8);
      archPanel(b, 'matte', travL, 0, 0.6, FZ, 12.2, 16.2, 0, 0.12, 8);
      archPanel(b, 'matte', niche, 0, 0.6, FZ, 10.8, 15.2, 0, 0.16, 8);
      // side niches with reclining figures
      for (const s of [-1, 1]) {
        archPanel(b, 'matte', travL, s * 14.3, 1.4, FZ, 8.4, 12.2, 0, 0.08, 6);
        archPanel(b, 'matte', niche, s * 14.3, 1.4, FZ, 7.0, 11.2, 0, 0.12, 6);
        // reclining river god
        b.smoothSphere('matte', marble, s * 14.3, 4.9, FZ + 0.9, 1.3, 0.62, 0.62, 8, 4);
        b.sphere('matte', marble, s * 14.3 - s * 1.35, 5.45, FZ + 1.0, 0.42, 0.44, 0.42, 7, 4);
        b.tube('matte', marble, [s * 14.3 + s * 0.5, 5.15, FZ + 1.2], [s * 14.3 + s * 1.4, 5.3, FZ + 1.5], 0.24, 4, 0.18);
        b.box('matte', '#b3a58c', s * 14.3 + s * 0.2, 0.2, FZ + 0.8, 0.5, 3.0, 1.2); // rock seat
        // arch keystone heads
        b.box('matte', travL, s * 14.3, 13.3, FZ + 0.3, 1.1, 1.3, 0.6);
      }
      // faceted travertine rockwork cascade (stacked low-poly strata instead of smooth boulders)
      const rocks2: [number, number, number, number][] = [
        [-17, -9.0, 2.6, 4.2], [-11.5, -8.3, 2.7, 4.8], [-5.6, -8.6, 2.4, 4.0], [0, -8.9, 3.0, 4.8],
        [5.8, -8.4, 2.4, 4.2], [11.8, -8.3, 2.7, 5.0], [17.2, -9.0, 2.5, 4.0],
        [-8.6, -6.4, 1.9, 2.7], [8.8, -6.4, 1.9, 2.9], [0, -6.6, 2.2, 2.8], [-15.5, -6.7, 1.8, 2.3], [15.5, -6.7, 1.8, 2.3],
      ];
      rocks2.forEach(([rx, rz, rr, rh], i) => rockOutcrop(b, rx, rz, rr, rh, 50 + i * 3, [rockC[2], rockC[0], rockC[1]], 6, 0.3, 0, 0, 3));
      // white water cascades spilling over the rocks into the basin
      const casc: [number, number, number, number][] = [[-12.5, 4.6, 1.6, 3.6], [-5.2, 4.0, 1.5, 3.0], [0, 4.9, 2.0, 4.2], [5.2, 4.0, 1.5, 3.0], [12.5, 4.6, 1.6, 3.6]];
      for (const [cx, topY, w, h] of casc) {
        b.quad('emissive', '#bfe6f2', [cx - w / 2, 0.62, -6.0], [cx + w / 2, 0.62, -6.0], [cx + w / 2 * 0.7, topY, -7.4], [cx - w / 2 * 0.7, topY, -7.4], [0, 0.5, 1]);
        b.quad('gloss', '#e8f6fa', [cx - w / 3, 0.62, -5.8], [cx + w / 3, 0.62, -5.8], [cx + w / 4, topY - 0.6, -7.1], [cx - w / 4, topY - 0.6, -7.1], [0, 0.5, 1]);
      }
      for (const s of [-1, 1]) b.quad('emissive', '#bfe6f2', [s * 14.3 - 1.2, 3.9, -9.2], [s * 14.3 + 1.2, 3.9, -9.2], [s * 14.3 + 1.2, 3.3, -6.2], [s * 14.3 - 1.2, 3.3, -6.2], [s * 0.2, 0.6, 1]);

      // Oceanus + shell chariot + trident (centre of the triumphal arch)
      const zc = -10.2;
      b.smoothSphere('matte', '#e9e2d2', 0, 4.5, zc - 0.5, 3.7, 2.7, 1.5, 10, 5); // shell chariot
      for (let k = -2; k <= 2; k++) b.tube('matte', '#d9d0bd', [k * 1.1, 4.1, zc + 0.55], [k * 1.5, 6.6, zc + 0.75], 0.22, 4, 0.12); // shell flutes
      b.smoothSphere('matte', marble, 0, 7.2, zc + 0.2, 1.15, 1.65, 0.9, 10, 5); // torso
      b.smoothSphere('matte', marble, 0, 9.15, zc + 0.28, 0.62, 0.68, 0.62, 8, 4); // head
      b.tube('matte', marble, [-0.9, 8.0, zc + 0.2], [-1.75, 7.25, zc + 0.7], 0.36, 5, 0.28); // left arm
      b.tube('matte', marble, [0.9, 8.05, zc + 0.2], [1.95, 7.9, zc + 0.95], 0.36, 5, 0.28); // right arm
      b.tube('metal', '#b99a52', [2.15, 6.4, zc + 1.1], [1.65, 13.6, zc + 1.0], 0.1, 4, 0.08); // trident shaft
      for (const dx of [-0.55, 0, 0.55]) b.tube('metal', '#c9a85a', [1.65, 13.2, zc + 1.0], [1.65 + dx, 14.3, zc + 1.0], 0.08, 4, 0.03);
      b.box('metal', '#c9a85a', 1.65, 13.0, zc + 1.0, 1.3, 0.16, 0.16);
      // tritons + winged sea-horses flanking Oceanus
      for (const s of [-1, 1]) {
        // triton
        const tx = s * 4.7, tz = -10.3;
        b.smoothSphere('matte', marble, tx, 4.5, tz, 0.62, 0.92, 0.52, 8, 4);
        b.sphere('matte', marble, tx + s * 0.15, 5.6, tz + 0.05, 0.4, 0.42, 0.4, 7, 4);
        b.tube('matte', marble, [tx + s * 0.4, 5.0, tz + 0.3], [tx + s * 1.25, 5.9, tz + 0.9], 0.22, 4, 0.16);
        b.tube('matte', marble, [tx + s * 0.4, 4.8, tz + 0.2], [tx + s * 1.1, 3.7, tz + 0.75], 0.22, 4, 0.16);
        // winged sea-horse
        const hx = s * 8.6, hy = 3.6, hz = -9.2;
        b.smoothSphere('matte', '#e7e0d0', hx, hy + 0.8, hz, 1.65, 0.85, 0.72, 9, 4);
        b.tube('matte', '#e7e0d0', [hx + s * 0.9, hy + 1.25, hz + 0.35], [hx + s * 1.55, hy + 2.45, hz + 0.85], 0.42, 5, 0.3); // neck
        b.sphere('matte', '#e7e0d0', hx + s * 1.72, hy + 2.62, hz + 1.05, 0.4, 0.36, 0.52, 7, 4); // head
        b.tube('matte', '#e7e0d0', [hx + s * 0.9, hy + 0.4, hz + 0.5], [hx + s * 1.5, hy - 0.5, hz + 1.35], 0.24, 4, 0.17); // foreleg
        // swept-back wing
        b.tri('matte', '#e2dbc9', [hx - s * 0.3, hy + 1.45, hz], [hx - s * 1.2, hy + 1.2, hz], [hx - s * 1.9, hy + 2.7, hz - 0.15], [0, 0.3, 1]);
        b.tri('matte', '#e2dbc9', [hx - s * 0.3, hy + 1.45, hz], [hx - s * 1.9, hy + 2.7, hz - 0.15], [hx - s * 0.9, hy + 2.2, hz - 0.1], [0, 0.3, 1]);
        b.tri('matte', '#cfc7b4', [hx - s * 0.3, hy + 1.45, hz], [hx - s * 1.9, hy + 2.7, hz - 0.15], [hx - s * 1.2, hy + 1.2, hz], [0, -0.3, -1]);
        // tail curl
        b.tube('matte', '#e7e0d0', [hx - s * 1.5, hy + 0.7, hz], [hx - s * 2.4, hy + 1.5, hz + 0.2], 0.32, 4, 0.14);
      }

      // semicircular basin rim (outer rx 20, rz 15.4; inner 18.6, 14.0), centre z=1.2
      const BCZ = 1.2, BOX = 20.0, BOZ = 15.4, BIX = 18.6, BIZ = 14.0, N = 16;
      const bp = (a: number, rx: number, rz: number, y: number): V3 => [Math.cos(a) * rx, y, BCZ + Math.sin(a) * rz];
      for (let i = 0; i < N; i++) {
        const a0 = (i / N) * PI, a1 = ((i + 1) / N) * PI, am = (a0 + a1) / 2;
        const outN: V3 = [Math.cos(am), 0, Math.sin(am)], inN: V3 = [-Math.cos(am), 0, -Math.sin(am)];
        b.quad('matte', travL, bp(a0, BOX, BOZ, 0.05), bp(a1, BOX, BOZ, 0.05), bp(a1, BOX, BOZ, 0.95), bp(a0, BOX, BOZ, 0.95), outN);
        b.quad('matte', '#e8dcc4', bp(a0, BOX, BOZ, 0.95), bp(a1, BOX, BOZ, 0.95), bp(a1, BIX, BIZ, 0.95), bp(a0, BIX, BIZ, 0.95), [0, 1, 0]);
        b.quad('matte', travD, bp(a0, BIX, BIZ, 0.95), bp(a1, BIX, BIZ, 0.95), bp(a1, BIX, BIZ, 0.3), bp(a0, BIX, BIZ, 0.3), inN);
      }
      // water surface (half ellipse) with glowing turquoise core + gold coins
      const wc: V3 = [0, 0.64, BCZ];
      for (let i = 0; i < N; i++) {
        const a0 = (i / N) * PI, a1 = ((i + 1) / N) * PI;
        b.tri('gloss', water, wc, bp(a1, BIX - 0.1, BIZ - 0.1, 0.64), bp(a0, BIX - 0.1, BIZ - 0.1, 0.64), [0, 1, 0]);
      }
      for (let i = 0; i < 12; i++) {
        const a0 = (i / 12) * PI, a1 = ((i + 1) / 12) * PI;
        b.tri('emissive', waterGlow, [0, 0.67, BCZ + 2.0], [Math.cos(a1) * 9.5, 0.67, BCZ + 2.0 + Math.sin(a1) * 6.4], [Math.cos(a0) * 9.5, 0.67, BCZ + 2.0 + Math.sin(a0) * 6.4], [0, 1, 0]);
      }
      for (let i = 0; i < 10; i++) {
        const a = 0.25 + i * 0.27, r = 0.45 + (i % 3) * 0.2;
        hquad(b, 'emissive', '#ffd76a', Math.cos(a) * 15.5 * r, 0.7, BCZ + Math.sin(a) * 11.5 * r, 0.42, 0.42, a);
      }
      // edge end caps of the basin + piazza paving
      for (const s of [-1, 1]) b.box('matte', travL, s * 19.3, 0.05, BCZ, 1.5, 0.9, 2.0);
      hquad(b, 'matte', '#bdb3a2', 0, 0.03, 12.4, 52, 18.0);
      // two stone bollards / small posts at the piazza edge
      for (const x of [-16, -8, 8, 16]) {
        b.cyl('matte', travD, x, 21.2, 0.32, 0.28, 0.03, 0.85, 6);
        b.sphere('matte', travL, x, 1.0, 21.2, 0.34, 0.3, 0.34, 6, 3);
      }
    },
  },

  /* 19. Roman Forum — Arch of Septimius Severus, Temple of Saturn, Temple of Antoninus & Faustina, Curia Julia, House of the Vestals. */
  'roman-forum': {
    build(b) {
      const trav = '#b59f83', travL = '#cbb796', travD = '#93795c', brick = '#9a6b50', brickD = '#7f5642', colG = '#8d8a84', colO = '#b3a184', marble = '#e6dfd0', marbleD = '#cfc7b6', roofT = '#8d6a52', grass = '#74814f', grassD = '#66744a', pave = '#8f8880';
      // archaeological ground: grass patches + Via Sacra paved road
      hquad(b, 'matte', grass, -26, 0.02, -20, 44, 30, 0.05);
      hquad(b, 'matte', grassD, 26, 0.02, -16, 40, 26, -0.04);
      hquad(b, 'matte', grass, 2, 0.02, 30, 46, 22, 0.02);
      hquad(b, 'matte', '#c4b291', -2, 0.03, 6, 60, 26, -0.2);
      hquad(b, 'matte', pave, 0, 0.04, 2, 120, 6.2, -0.33);
      hquad(b, 'matte', pave, -34, 0.04, 10, 6.0, 30, -0.05);
      // ---- Arch of Septimius Severus (west end, lx -34, lz +14)
      {
        const AX = -34, AZ = 14;
        b.box('matte', travL, AX, 0, AZ, 25.0, 1.2, 12.6);
        b.box('matte', trav, AX, 1.2, AZ, 23.0, 10.4, 11.0);
        b.box('matte', travL, AX, 11.6, AZ, 24.4, 1.3, 12.2);
        b.box('matte', trav, AX, 12.9, AZ, 23.0, 2.7, 11.2);
        b.box('matte', travL, AX, 15.6, AZ, 24.0, 0.5, 12.0);
        for (const side of [1, -1]) {
          const rot = side > 0 ? 0 : PI, zf = AZ + side * 5.5;
          // 3 openings: centre + 2 sides
          archPanel(b, 'matte', travL, AX, 0.3, zf, 7.9, 11.2, rot, 0.06, 6);
          archPanel(b, 'matte', '#3a3026', AX, 0.3, zf, 6.4, 10.2, rot, 0.12, 6);
          for (const s of [-1, 1]) {
            archPanel(b, 'matte', travL, AX + s * 7.7, 1.1, zf, 4.4, 7.8, rot, 0.06, 5);
            archPanel(b, 'matte', '#3a3026', AX + s * 7.7, 1.1, zf, 3.2, 6.9, rot, 0.12, 5);
            // engaged columns on pedestals
            const cz = AZ + side * 5.95;
            b.box('matte', travD, AX + s * 10.7, 0, cz, 1.7, 3.0, 1.2);
            b.cyl('matte', colO, AX + s * 10.7, cz, 0.56, 0.48, 3.0, 7.6, 7, { cap: false });
            b.box('matte', travL, AX + s * 10.7, 10.6, cz, 1.35, 0.6, 1.35);
            b.box('matte', travD, AX + s * 3.9, 0, cz, 1.6, 2.6, 1.1);
            b.cyl('matte', colO, AX + s * 3.9, cz, 0.52, 0.46, 2.6, 8.0, 7, { cap: false });
            b.box('matte', travL, AX + s * 3.9, 10.6, cz, 1.25, 0.6, 1.25);
          }
          // inscription panel (S·P·Q·R) on the attic
          panel(b, 'matte', '#d8c8ab', AX, 13.15, zf + side * 0.1, 15.5, 2.2, rot, 0.05);
          b.sign('S·P·Q·R', AX, 14.25, AZ + side * 5.88, 13.6, 1.85, rot, {
            bg: '#d3c1a2', bg2: '#c9b695', fg: '#4a3c2a', accent: '#8f7c5c', font: 'serif', weight: 800, border: false,
          });
        }
        // broken top fragments / fallen blocks beside the arch
        b.box('matte', travD, AX + 13.6, 0, AZ - 3, 2.4, 1.6, 1.8, 0.4);
        b.box('matte', trav, AX + 14.6, 0, AZ + 2.4, 1.8, 1.1, 1.5, -0.25);
      }
      // ---- Temple of Saturn (lx -8, lz -22): high podium, 6+2 granite columns, fragmentary entablature
      {
        const TX = -8, TZ = -22;
        b.box('matte', trav, TX, 0, TZ, 22, 5.2, 14);
        b.box('matte', travD, TX, 0, TZ, 22.8, 0.7, 14.8);
        b.box('matte', travL, TX, 5.2, TZ, 22.8, 0.5, 14.8);
        // front stairs
        for (let i = 0; i < 4; i++) b.box('matte', travL, TX, 0, TZ + 8.6 + i * 1.0, 10, 4.4 - i * 1.05, 1.0);
        for (let i = 0; i < 6; i++) {
          const x = TX - 8.25 + i * 3.3;
          column(b, x, TZ + 4.6, 0.62, 5.7, 11.4, colG, 8, travL);
        }
        for (const x of [TX - 5.2, TX - 1.7, TX + 1.7, TX + 5.2]) column(b, x, TZ - 0.6, 0.6, 5.7, 11.0, colG, 8, travL);
        // entablature across the portico + broken rear section + pediment
        b.box('matte', travL, TX, 17.1, TZ + 3.4, 21.4, 2.0, 6.4);
        b.box('matte', trav, TX, 17.1, TZ - 3.2, 15.0, 1.4, 3.4); // broken lower fragment
        gableFront(b, 'matte', travL, TX, 19.1, TZ + 6.65, 21.4, 3.8, 0, 0.02);
        b.gable('matte', roofT, TX, 19.1, TZ + 0.6, 21.2, 3.7, 12.6);
        // cella wall fragment
        b.box('matte', travD, TX, 5.7, TZ - 3.0, 14, 8.5, 6.0);
      }
      // ---- Temple of Antoninus and Faustina (lx +25, lz -16): 6 columns, pediment, later Baroque attic behind
      {
        const TX = 25, TZ = -16;
        b.box('matte', trav, TX, 0, TZ, 26, 4.6, 15);
        b.box('matte', travD, TX, 0, TZ, 26.8, 0.6, 15.8);
        for (let i = 0; i < 5; i++) b.box('matte', travL, TX, 0, TZ + 9.3 + i * 1.05, 24, 4.0 - i * 0.82, 1.05);
        for (let i = 0; i < 6; i++) column(b, TX - 10.5 + i * 4.2, TZ + 5.6, 0.72, 5.0, 12.4, colO, 8, '#d2c0a0');
        b.box('matte', travL, TX, 17.4, TZ + 3.2, 26.6, 2.2, 8.2);
        gableFront(b, 'matte', travL, TX, 19.6, TZ + 7.3, 26.8, 5.0, 0, 0.03);
        b.gable('matte', roofT, TX, 19.6, TZ + 0.2, 26.2, 4.9, 14.2);
        // cella + later church attic (Baroque insertion)
        b.box('matte', travD, TX, 4.6, TZ - 3.4, 21, 13.5, 7.0);
        b.box('matte', '#d9d2c2', TX, 13.5, TZ - 4.6, 15, 11.5, 5.0);
        b.box('matte', marble, TX, 25.0, TZ - 4.6, 16.2, 0.7, 5.8);
        archPanel(b, 'matte', '#bdb5a4', TX, 15.5, TZ - 2.05, 4.4, 6.4, 0, 0.06, 5);
        archPanel(b, 'glass', '#2b2f36', TX, 15.5, TZ - 2.05, 3.0, 5.5, 0, 0.1, 5);
        // left side wall of the standing cella fragment
        b.box('matte', trav, TX - 10.5, 4.6, TZ - 2.0, 1.2, 12.4, 12.0);
        b.box('matte', trav, TX + 10.5, 4.6, TZ - 2.0, 1.2, 12.4, 12.0);
      }
      // ---- Curia Julia (east side, lx +43, lz +4): brick senate house with bronze-tiled roof
      {
        const CX = 44, CZ = 3;
        b.box('matte', brick, CX, 0, CZ, 22, 19.0, 27);
        // brick pilaster strips on the west (forum-facing) wall
        for (let i = 0; i < 6; i++) panel(b, 'matte', '#ab7c60', CX - 11.06, 1.4, CZ - 11.0 + i * 4.4, 1.5, 16.6, -HPI, 0.05);
        // high windows on the brick wall
        for (const z of [CZ - 7.5, CZ + 7.5]) {
          panel(b, 'matte', '#2f2924', CX - 11.12, 12.5, z, 1.8, 3.0, -HPI, 0.06);
        }
        // bronze doors + porch
        archPanel(b, 'matte', travL, CX - 11.1, 0.2, CZ, 5.8, 8.0, -HPI, 0.06, 6);
        archPanel(b, 'metal', '#3f4d3e', CX - 11.1, 0.2, CZ, 4.4, 7.2, -HPI, 0.12, 6);
        b.box('matte', trav, CX - 12.8, 0, CZ, 3.2, 0.7, 9.5);
        b.box('matte', trav, CX - 13.6, 0, CZ, 1.8, 0.4, 9.0);
        // bronze-tiled roof + gable
        b.hipRoof('gloss', '#7a8a70', CX, 19.0, CZ, 24.4, 5.2, 29.4, 0, 0.72);
        gableFront(b, 'matte', brick, CX - 11.05, 19.0, CZ, 22.4, 4.6, -HPI, 0.04);
        b.box('matte', brickD, CX, 19.0, CZ, 22.6, 0.4, 27.6);
      }
      // ---- House of the Vestals (south-centre, lx -1, lz +27): low walls, colonnade stumps, pool hint
      {
        const VX = -1, VZ = 28;
        b.box('matte', brick, VX - 17, 0, VZ, 1.1, 2.6, 13);
        b.box('matte', brick, VX + 17, 0, VZ, 1.1, 2.2, 13);
        b.box('matte', brick, VX, 0, VZ - 6.5, 35, 2.0, 1.1);
        b.box('matte', trav, VX - 10, 0, VZ + 6.5, 11, 1.3, 1.0);
        b.box('matte', trav, VX + 10, 0, VZ + 6.5, 12, 1.0, 1.0);
        // colonnade stumps (alternating heights)
        for (let i = 0; i < 7; i++) {
          const x = VX - 13.5 + i * 4.5;
          b.box('matte', travL, x, 0, VZ - 4.6, 1.4, 0.5, 1.4);
          b.cyl('matte', colO, x, VZ - 4.6, 0.46, 0.44, 0.5, 2.6 + ((i * 3) % 3) * 1.1, 7, { cap: true });
        }
        // circular pool basin hint
        b.cyl('matte', travD, VX + 4, VZ + 2, 3.6, 3.6, 0.05, 0.95, 12, { cap: false });
        hdisc(b, 'gloss', '#3f7f8a', VX + 4, 0.6, VZ + 2, 3.2, 12);
        for (const dx of [-3.4, 0, 3.4]) b.box('matte', trav, VX + dx, 0, VZ + 4.2, 0.5, 0.6, 6.5);
      }
      // ---- Basilica Aemilia remains (lx +18, lz +29): column stumps, low walls, broken entablature blocks
      {
        const BX = 20, BZ = 29;
        for (let i = 0; i < 6; i++) {
          b.box('matte', travL, BX - 12.5 + i * 4.6, 0, BZ - 4, 1.6, 0.5, 1.6);
          b.cyl('matte', colG, BX - 12.5 + i * 4.6, BZ - 4, 0.55, 0.52, 0.5, 1.8 + ((i * 5) % 4) * 0.9, 7, { cap: true });
        }
        b.box('matte', brick, BX, 0, BZ + 2.4, 28, 1.7, 1.0, 0.04);
        b.box('matte', trav, BX - 4, 0, BZ - 5.6, 7.5, 0.9, 1.3, -0.06);
        b.box('matte', travD, BX + 6.5, 0.62, BZ - 1.0, 2.4, 1.1, 1.4, 0.5);
      }
      // ---- scattered column drums, blocks and column bases
      const drums: [number, number, number, string][] = [
        [-22, -10, 4.2, '#8f8c86'], [-30, -36, 2.2, '#b3a184'], [4, 36, 3.6, trav], [34, 28, 2.0, '#8f8c86'],
        [-46, 4, 1.6, travD], [12, 30, 2.6, travL], [52, -22, 3.2, '#b3a184'], [-44, -20, 2.0, travD],
      ];
      for (const [x, z, h, c] of drums) {
        b.box('matte', c, x, 0, z, 1.35, 0.35, 1.35);
        b.cyl('matte', c, x, z, 0.55, 0.55, 0.35, h, 8, { cap: true });
      }
      const blocks: [number, number, number, number, number, string][] = [
        [-16, 14, 2.6, 1.1, 1.5, trav], [3, 12, 2.0, 0.9, 1.2, travL], [-42, -2, 2.2, 1.0, 1.4, travD], [8, -36, 2.8, 1.2, 1.6, trav],
        [38, 20, 1.8, 0.8, 1.1, travD], [30, -38, 2.4, 1.0, 1.3, travL], [-14, -4, 1.6, 0.7, 1.0, travL], [52, -20, 2.2, 0.9, 1.4, trav],
      ];
      blocks.forEach(([x, z, w, h, d, c], i) => b.box('matte', c, x, 0, z, w, h, d, i * 0.55));
      // ---- trees: cypresses + umbrella pines
      cypress(b, -52, -14, 13, 1.7); cypress(b, -47, 34, 12, 1.6); cypress(b, 6, -40, 14, 1.7); cypress(b, 54, -34, 12.5, 1.6);
      pine(b, 54, 0, 24, 11.5, 5.2, '#35553a');
      pine(b, 34, 0, 36, 11.0, 5.0, '#3a5a3c');
      pine(b, -20, 0, -38, 10.5, 4.8, '#35553a');
      pine(b, -52, 0, 6, 9.5, 4.4, '#3a5a3c');
      // ---- ROMAN FORUM sign on a bronze board at the south edge
      b.box('matte', '#3d3428', -4, 0, 40.6, 0.3, 2.4, 0.3);
      b.box('matte', '#3d3428', 9, 0, 40.6, 0.3, 2.4, 0.3);
      b.box('matte', '#3a2a1c', 2.5, 2.3, 40.6, 15.2, 3.0, 0.25);
      b.sign('ROMAN FORUM', 2.5, 3.8, 40.78, 14.4, 2.6, 0, {
        bg: '#3a2a1c', bg2: '#241810', fg: '#f0dfbf', accent: '#c9a55a', font: 'serif', sub: 'FORO ROMANO · ROMA', border: true,
      });
    },
  },

  /* 20. Vittoriano / Altare della Patria — white marble monument with colonnade, propylaea, quadrigae and equestrian statue. */
  vittoriano: {
    build(b) {
      const marble = '#e6e1d5', marbleL = '#f2efe7', marbleD = '#cfc9bb', bronze = '#3c4a3d', bronzeD = '#2f3b32', gold = '#c9a24a', glass = '#2c3a48', lit = '#ffd489';
      // piazza paving in front
      hquad(b, 'matte', '#d6cfc0', 0, 0.035, 35, 116, 20);
      // rear stepped masses
      b.box('matte', marbleD, 0, 0, -37, 88, 36, 16);
      b.box('matte', marble, 0, 36, -37, 70, 6, 12);
      // main body 112 x 46 x 30 (lz -32..+14)
      b.box('matte', marble, 0, 0, -9, 112, 30, 46);
      for (const y of [11.2, 29.3]) b.box('matte', marbleL, 0, y, -9, 113.4, 0.8, 47.4);
      // side wings front faces (left/right of the central terraces): tall arched windows + relief panels
      for (const s of [-1, 1]) {
        for (let k = 0; k < 3; k++) {
          const x = s * (27 + k * 8.5);
          archPanel(b, 'matte', marbleD, x, 15.0, 14.05, 5.0, 10.5, 0, 0.05, 6);
          archPanel(b, k === 1 ? 'emissive' : 'glass', k === 1 ? lit : glass, x, 15.0, 14.05, 3.6, 9.4, 0, 0.1, 6);
          panel(b, 'matte', marbleL, x, 5.2, 14.05, 5.6, 6.2, 0, 0.05);
        }
      }
      // monumental staircase (lz +45 -> +31, width 26, y 0..12) + flanking cheek walls
      for (let i = 0; i < 8; i++) {
        b.box('matte', marbleL, 0, 0, 44.0 - i * 1.75, 26 + i * 0.35, 1.5 * (i + 1), 1.72);
      }
      for (const s of [-1, 1]) {
        b.box('matte', marble, s * 15.6, 0, 38.0, 5.2, 7.2, 14.2);
        b.box('matte', marble, s * 15.6, 7.2, 37.0, 4.4, 3.2, 10.6);
        b.box('matte', marbleL, s * 15.6, 10.4, 36.4, 4.8, 1.1, 9.4);
        // stair lamps
        b.box('matte', marbleD, s * 13.6, 0, 44.6, 1.0, 2.2, 1.0);
        b.sphere('emissive', '#ffe0a0', s * 13.6, 2.6, 44.6, 0.36, 0.42, 0.36, 6, 4);
      }
      // lower terrace (Altar of the Fatherland) at y=12, lz +22..+31, width 56
      b.box('matte', marbleL, 0, 0, 26.5, 56, 12, 9);
      b.box('matte', marble, 0, 12, 26.5, 57.2, 0.5, 10.0);
      // balustrade along terrace edge
      b.box('matte', marbleL, 0, 12.5, 30.5, 57, 0.9, 0.5);
      for (let i = 0; i <= 18; i++) if (Math.abs(-28 + i * 3.1) > 14) b.box('matte', marbleL, -28 + i * 3.1, 13.3, 30.5, 0.45, 1.1, 0.45);
      // upper block behind terrace (lz +12..+22, y 0..30, width 44) carrying the equestrian statue + Roma niche
      b.box('matte', marble, 0, 0, 17, 44, 30, 10);
      b.box('matte', marbleL, 0, 29.6, 17, 45.4, 0.8, 11.4);
      // gold mosaic apse + statue of Roma on the upper block front (z = +22)
      vdisc(b, 'gloss', gold, 0, 19.6, 22.05, 4.3, 0, 0.05, 16);
      vdisc(b, 'emissive', '#e8c062', 0, 19.6, 22.05, 3.6, 0, 0.08, 16);
      archPanel(b, 'matte', marbleL, 0, 13.0, 22.0, 8.8, 11.6, 0, 0.1, 8);
      archPanel(b, 'matte', '#bfb6a2', 0, 13.0, 22.0, 7.6, 10.8, 0, 0.14, 8);
      vdisc(b, 'gloss', gold, 0, 19.8, 22.2, 3.4, 0, 0.04, 14);
      // statue of Roma (white marble, gold accents, spear)
      b.smoothSphere('matte', marbleL, 0, 17.8, 23.0, 1.05, 1.7, 0.85, 9, 5);
      b.sphere('matte', marbleL, 0, 20.0, 23.1, 0.56, 0.62, 0.56, 8, 4);
      b.tube('matte', marbleL, [-0.85, 18.6, 23.0], [-1.7, 17.6, 23.4], 0.34, 5, 0.26);
      b.tube('matte', marbleL, [0.85, 18.6, 23.0], [1.75, 18.1, 23.5], 0.34, 5, 0.26);
      b.tube('metal', gold, [1.95, 14.2, 23.5], [1.95, 23.0, 23.5], 0.1, 4, 0.08);
      b.sphere('matte', gold, 1.95, 23.2, 23.5, 0.24, 0.28, 0.24, 6, 3);
      b.sphere('matte', gold, -1.5, 17.2, 23.5, 0.7, 0.9, 0.16, 8, 4);
      // relief panels flanking the niche
      for (const s of [-1, 1]) {
        panel(b, 'matte', marbleD, s * 14.5, 14.2, 22.05, 11.5, 4.4, 0, 0.05);
        panel(b, 'matte', marbleL, s * 14.5, 14.55, 22.05, 10.5, 3.7, 0, 0.08);
        panel(b, 'matte', marbleD, s * 14.5, 15.7, 22.05, 7.5, 1.2, 0, 0.11);
      }
      // eternal flame on bronze brazier (terrace, in front of Roma)
      b.box('matte', marbleD, 0, 12.5, 27.6, 2.2, 1.4, 2.2);
      b.cyl('metal', bronzeD, 0, 27.6, 0.75, 1.2, 13.9, 0.95, 8);
      b.cone('emissive', '#ff7a22', 0, 27.6, 0.62, 14.8, 2.1, 6);
      b.cone('emissive', '#ffd35a', 0, 27.6, 0.32, 14.9, 1.5, 5);
      // equestrian statue of Victor Emmanuel II on pedestal atop the upper block (y 30..)
      b.box('matte', marbleL, 0, 30.4, 17.5, 7.0, 5.0, 11.5);
      b.box('matte', marble, 0, 35.4, 17.5, 8.0, 0.6, 12.5);
      {
        const hz = 17.8, hy = 36.0;
        // horse body, neck, head, legs, tail
        b.smoothSphere('metal', bronze, 0, hy + 2.2, hz, 1.15, 1.25, 2.35, 9, 5);
        b.tube('metal', bronze, [0, hy + 2.8, hz + 1.5], [0, hy + 4.5, hz + 2.25], 0.62, 5, 0.44);
        b.box('metal', bronze, 0, hy + 4.25, hz + 2.55, 0.62, 0.95, 1.15);
        b.box('metal', bronze, -0.2, hy + 5.15, hz + 2.35, 0.14, 0.45, 0.2);
        b.box('metal', bronze, 0.2, hy + 5.15, hz + 2.35, 0.14, 0.45, 0.2);
        b.box('metal', bronze, -0.55, hy + 1.35, hz + 1.6, 0.34, 1.35, 0.38);
        b.box('metal', bronze, 0.55, hy + 1.75, hz + 1.8, 0.34, 1.2, 0.38);
        b.box('metal', bronze, -0.55, hy + 0.4, hz - 1.5, 0.36, 2.3, 0.4);
        b.box('metal', bronze, 0.55, hy + 0.4, hz - 1.25, 0.36, 2.3, 0.4);
        b.tube('metal', bronzeD, [0, hy + 2.4, hz - 2.2], [0, hy + 0.9, hz - 3.2], 0.3, 4, 0.14);
        // rider
        b.smoothSphere('metal', bronzeD, 0, hy + 4.35, hz - 0.1, 0.78, 1.2, 0.62, 8, 4);
        b.sphere('metal', bronzeD, 0, hy + 5.75, hz + 0.05, 0.42, 0.46, 0.42, 7, 4);
        b.tube('metal', bronzeD, [0.7, hy + 4.6, hz], [1.5, hy + 4.3, hz + 0.9], 0.26, 4, 0.2);
        b.tube('metal', bronzeD, [-0.7, hy + 4.6, hz], [-0.7, hy + 4.1, hz + 0.8], 0.26, 4, 0.2);
        // raised sword
        b.tube('metal', bronze, [1.55, hy + 4.3, hz + 1.0], [2.4, hy + 6.0, hz + 1.5], 0.08, 4, 0.05);
      }

      // portico: 16 columns (y 30..47, z=+11), back wall, entablature, attic, balustrade + statues
      for (let i = 0; i < 16; i++) {
        const x = -37.5 + i * 5.0;
        column(b, x, 11.0, 0.92, 30.0, 17.0, marbleL, 8, marble);
      }
      b.box('matte', marbleD, 0, 30.0, 1.5, 78, 19.0, 3.0);
      for (let k = -2; k <= 2; k++) archPanel(b, 'metal', '#5c4a34', k * 7.5, 30.2, 3.1, 4.6, 11.0, 0, 0.05, 5);
      b.box('matte', marbleL, 0, 46.6, 7.5, 86, 3.4, 13.5);
      b.box('matte', marbleL, 0, 50.0, 7.5, 90, 1.0, 16.5);
      b.box('matte', marble, 0, 51.0, 7.5, 80, 5.2, 12.0);
      b.box('matte', marbleL, 0, 56.2, 7.5, 82, 0.7, 13.0);
      // balustrade + 7 small statues on the attic
      b.box('matte', marbleL, 0, 56.9, 13.6, 82, 1.2, 0.6);
      for (const x of [-36, -24, -12, 0, 12, 24, 36]) {
        b.box('matte', marbleL, x, 58.1, 13.6, 1.6, 0.8, 1.6);
        b.tube('matte', marble, [x, 58.9, 13.6], [x, 61.6, 13.6], 0.42, 4, 0.3);
        b.smoothSphere('matte', marble, x, 62.2, 13.6, 0.34, 0.4, 0.34, 5, 3);
      }
      // main sign on the attic frieze
      b.box('matte', '#cfc8b9', 0, 51.7, 13.56, 46, 4.0, 0.3);
      b.sign('VITTORIANO\nALTARE DELLA PATRIA', 0, 53.7, 13.82, 44, 3.7, 0, {
        bg: '#e3ded2', bg2: '#d8d2c4', fg: '#3f3a30', accent: '#8f8776', font: 'serif', weight: 800, border: false, pattern: undefined,
      });

      // propylaea (left & right columned gateways, top at 60) with bronze quadrigae (top ~72)
      for (const s of [-1, 1]) {
        const PX = s * 44;
        b.box('matte', marble, PX, 30.0, 3.0, 18, 28.0, 22);
        b.box('matte', marbleL, PX, 58.0, 3.0, 20, 1.2, 25);
        b.box('matte', marble, PX, 59.2, 3.0, 17.2, 2.4, 21.0);
        for (let k = 0; k < 4; k++) column(b, PX - 6.45 + k * 4.3, 13.6, 0.88, 30.0, 20.0, marbleL, 8, marble);
        b.box('matte', marbleL, PX, 50.0, 13.4, 19.6, 3.0, 4.6);
        b.box('matte', marbleL, PX, 53.0, 13.2, 20.6, 0.7, 5.6);
        // bronze doors at the back of each propylaeum
        archPanel(b, 'metal', '#5c4a34', PX, 30.0, 14.05, 5.2, 12.0, 0, 0.06, 5);
        // quadriga: 4 horses side by side facing +Z, chariot + winged Victory behind
        const baseY = 61.6, qz = 6.0;
        for (let h = 0; h < 4; h++) {
          const hx = PX + (h - 1.5) * 2.35;
          const hz = qz + (h % 2 === 0 ? 0.35 : -0.35);
          const col = h % 2 === 0 ? bronze : '#465647';
          // body
          b.smoothSphere('metal', col, hx, baseY + 1.75, hz, 0.58, 0.66, 1.2, 7, 4);
          // neck + head
          b.tube('metal', col, [hx, baseY + 2.2, hz + 0.85], [hx, baseY + 3.25, hz + 1.35], 0.33, 4, 0.24);
          b.box('metal', col, hx, baseY + 3.15, hz + 1.55, 0.4, 0.68, 0.72);
          // legs (front raised high, hind planted)
          b.box('metal', col, hx - 0.28, baseY + 1.35, hz + 0.9, 0.2, 0.95, 0.22);
          b.box('metal', col, hx + 0.28, baseY + 1.65, hz + 1.0, 0.2, 0.9, 0.22);
          b.box('metal', col, hx - 0.27, baseY, hz - 0.85, 0.22, 1.35, 0.24);
          b.box('metal', col, hx + 0.27, baseY, hz - 0.7, 0.22, 1.35, 0.24);
          // tail
          b.tube('metal', bronzeD, [hx, baseY + 1.85, hz - 1.15], [hx, baseY + 0.9, hz - 1.65], 0.15, 4, 0.07);
        }
        // chariot body + wheels
        b.box('metal', bronzeD, PX, baseY + 1.3, qz - 2.3, 2.9, 1.0, 1.4);
        for (const sx of [-1, 1]) {
          vdisc(b, 'metal', '#55654f', PX + sx * 1.55, baseY + 1.0, qz - 2.1, 0.92, sx * HPI, 0, 12);
        }
        // Victory: body, head, wings
        b.tube('metal', '#4a5b4b', [PX, baseY + 2.2, qz - 2.3], [PX, baseY + 4.4, qz - 2.2], 0.42, 5, 0.3);
        b.sphere('metal', '#4a5b4b', PX, baseY + 4.85, qz - 2.2, 0.32, 0.36, 0.32, 6, 3);
        for (const sx of [-1, 1]) {
          b.tri('metal', '#55654f', [PX + sx * 0.3, baseY + 4.1, qz - 2.3], [PX + sx * 2.3, baseY + 5.7, qz - 3.0], [PX + sx * 2.9, baseY + 4.1, qz - 2.6], [0, 0.2, 1]);
          b.tri('metal', '#3a473b', [PX + sx * 0.3, baseY + 4.1, qz - 2.3], [PX + sx * 2.9, baseY + 4.1, qz - 2.6], [PX + sx * 2.3, baseY + 5.7, qz - 3.0], [0, -0.2, -1]);
        }
        b.tube('metal', '#4a5b4b', [PX + 0.3, baseY + 4.2, qz - 2.1], [PX + 1.3, baseY + 5.6, qz - 1.6], 0.16, 4, 0.07);
      }

      // curved colonnade wings sweeping back on both sides
      for (const s of [-1, 1]) {
        const steps = 4;
        for (let k = 0; k < steps; k++) {
          const t0 = k / steps, t1 = (k + 1) / steps, tm = (t0 + t1) / 2;
          const x0 = s * 52, x1 = s * 60, z0 = -4, z1 = -42;
          const qx = (t: number) => x0 + (x1 - x0) * t + s * 2.2 * Math.sin(t * PI);
          const qz = (t: number) => z0 + (z1 - z0) * t;
          const px = (qx(t0) + qx(t1)) / 2, pz = (qz(t0) + qz(t1)) / 2;
          const segLen = Math.hypot(qx(t1) - qx(t0), qz(t1) - qz(t0));
          const ang = Math.atan2(qx(t1) - qx(t0), qz(t1) - qz(t0));
          // base wall
          b.box('matte', marble, px, 0, pz, 3.8, 13.0, segLen + 0.3, ang);
          b.box('matte', marbleL, px, 12.6, pz, 4.6, 0.8, segLen + 0.4, ang);
          // two columns per segment
          for (const f of [0.28, 0.74]) {
            const cxs = qx(t0) + (qx(t1) - qx(t0)) * f - Math.sin(ang) * 2.0 * 0;
            const czs = qz(t0) + (qz(t1) - qz(t0)) * f;
            b.cyl('matte', marbleL, cxs, czs, 0.62, 0.54, 13.4, 10.6, 6, { cap: false });
            b.box('matte', marble, cxs, 13.4, czs, 1.5, 0.5, 1.5);
            b.box('matte', marble, cxs, 23.6, czs, 1.5, 0.6, 1.5);
          }
          // entablature + balustrade
          b.box('matte', marbleL, px, 24.0, pz, 5.0, 2.0, segLen + 0.5, ang);
          b.box('matte', marble, px, 26.0, pz, 4.2, 1.3, segLen + 0.4, ang);
        }
        // low curved backdrop wall + terrace
        b.box('matte', marbleD, s * 54, 0, -24, 5.0, 12.0, 32);
      }

      // fountains at the base flanking the stairs
      for (const s of [-1, 1]) {
        const fx = s * 27.5, fz = 38.0;
        b.cyl('matte', marble, fx, fz, 4.2, 4.5, 0, 1.3, 12, { cap: false });
        b.cyl('matte', marbleL, fx, fz, 4.55, 4.55, 1.3, 0.22, 12, { cap: false });
        hdisc(b, 'gloss', '#3f97b0', fx, 1.05, fz, 3.9, 12);
        hdisc(b, 'emissive', '#7fdcf0', fx, 1.12, fz, 1.7, 10);
        b.cyl('matte', marbleD, fx, fz, 1.2, 0.7, 1.1, 1.4, 8, { cap: false });
        b.cyl('matte', marbleL, fx, fz, 0.6, 1.7, 2.5, 0.45, 8, { cap: true });
        b.tube('emissive', '#bfe8f5', [fx, 2.9, fz], [fx, 5.2, fz], 0.2, 4, 0.08);
        b.smoothSphere('matte', marbleD, fx, 5.4, fz, 0.55, 0.45, 0.55, 7, 3);
        // water basin around the foot of the stairs
        b.box('matte', marble, s * 22.2, 0, 41.5, 5.6, 0.5, 7.0);
        hquad(b, 'gloss', '#3f97b0', s * 22.2, 0.52, 41.5, 5.0, 6.4);
      }
      // flagpoles + Italian flags flanking the stairs
      for (const s of [-1, 1]) flag(b, 'it', s * 31.5, 42.5, 0, 19, 5.6, 3.5, HPI * s + 0.25, '#dedcd6');
    },
  },
};

/* ================================================================ SINGAPORE ================================================================ */

const MODELS_SINGAPORE: LandmarkModelMap = {
  /* 21. Chinatown — Peranakan shophouse lane with lantern strings + Buddha Tooth Relic Temple. */
  chinatown: {
    yaw: 0.5, // align the shophouse lane with the mapped service alley running through the anchor
    build(b) {
      const pal = ['#f2d78a', '#e98f7c', '#7fc7bd', '#a9d6b0', '#4f7fbf', '#f1e6cf', '#e9b0c0', '#f0c06a'];
      const tileC = '#b5533a', tileD = '#8e3f2c';
      // lane paving + darker wave strips
      hquad(b, 'matte', '#b6a791', 0, 0.04, 0, 96, 7.2);
      hquad(b, 'matte', '#a3947e', 0, 0.05, -1.7, 93, 0.9);
      hquad(b, 'matte', '#a3947e', 0, 0.05, 1.7, 93, 0.9);
      // shophouses: 16 modules per side, 5.75 m wide
      for (const side of [1, -1]) {
        for (let i = 0; i < 16; i++) {
          const x = -46 + 5.75 * (i + 0.5);
          // The lane lies at local z=0, so the +Z row's facade must face −Z (rot=PI) and the −Z row's facade +Z (rot=0).
          const rot = side > 0 ? PI : 0;
          const col = pal[(i * 5 + (side > 0 ? 0 : 3)) % pal.length];
          const H = ((i * 7 + (side > 0 ? 1 : 4)) % 5 < 2) ? 13.6 : 11.2;
          const cz = side * 9.75; // full depth 12.5, street line at |lz| = 3.5
          const front = side * 3.5;
          // ground floor recessed for the five-foot-way + upper floors overhanging to the street line
          b.box('matte', '#e9e2d4', x, 0, cz - side * 0.58, 5.72, 4.2, 11.3);
          b.box('matte', col, x, 4.2, cz, 5.72, H - 4.2, 12.5);
          // slim arcade column + white fascia beam
          b.box('matte', '#f5f0e4', x - 2.72, 0.04, front + side * 0.22, 0.34, 4.1, 0.34);
          b.box('matte', '#f5f0e4', x, 4.05, front + side * 0.06, 5.76, 0.3, 0.34);
          hquad(b, 'matte', '#cbc0aa', x, 0.06, front - side * 0.56, 5.6, 1.12);
          // five-foot-way ceiling shade
          hquad(b, 'matte', '#8d8272', x, 4.02, front - side * 0.56, 5.6, 1.1);
          // shopfront inside the arcade
          const sz = front - side * 1.14;
          vquad(b, 'matte', '#3a2c22', x, 2.0, sz, 4.7, 3.6, rot, 0.04);
          vquad(b, (i + (side > 0 ? 0 : 1)) % 3 === 0 ? 'emissive' : 'glass', (i + (side > 0 ? 0 : 1)) % 3 === 0 ? '#ffcf86' : '#2a3a46', x, 2.05, sz, 3.9, 2.8, rot, 0.07);
          panel(b, 'gloss', side > 0 ? '#8f1f18' : '#1f5a52', x, 3.42, sz, 4.5, 0.56, rot, 0.1);
          // upper storey windows with louvered shutters
          const rows = H > 12 ? [5.7, 9.7] : [7.3];
          for (const wy of rows) {
            for (const wx of [-1.42, 1.42]) {
              vquad(b, (i + rowSeedInt(wx, wy, side)) % 4 === 0 ? 'emissive' : 'glass', (i + rowSeedInt(wx, wy, side)) % 4 === 0 ? '#ffd48c' : '#27394a', x + wx, wy, front, 1.16, 2.2, rot, 0.08);
              vquad(b, 'matte', '#f3eee3', x + wx - 0.8, wy, front, 0.46, 2.25, rot, 0.07);
              vquad(b, 'matte', '#f3eee3', x + wx + 0.8, wy, front, 0.46, 2.25, rot, 0.07);
              vquad(b, 'matte', '#f3eee3', x + wx, wy + 1.29, front, 2.3, 0.2, rot, 0.06);
            }
          }
          // terracotta gable roof (ridge along depth) + ridge cap + gable vent
          b.gable('matte', tileC, x, H, cz, 5.95, 2.8, 12.9);
          b.box('matte', tileD, x, H + 2.72, cz, 0.5, 0.24, 13.0);
          vquad(b, 'gloss', '#e9c46a', x, H + 0.82, front - side * 0.16, 1.25, 0.95, rot, 0.02);
          vquad(b, 'matte', '#6b3a24', x, H + 0.82, front - side * 0.16, 0.32, 0.95, rot, 0.05);
        }
      }
      // selected shop signs (shared atlas designs)
      const shopSign = (text: string, lx: number, side: number, style: SignStyle, w = 5.2, hh = 1.15) => {
        const rot = side > 0 ? PI : 0;
        b.box('matte', '#2a2520', lx, 4.42, side * 3.72, w + 0.2, hh + 0.14, 0.16, rot);
        b.sign(text, lx, 4.42 + hh / 2, side * (3.5 + 0.34), w, hh, rot, style);
      };
      const st1: SignStyle = { bg: '#142c3a', bg2: '#0c1e28', fg: '#f7edc9', accent: '#e7b04a', font: 'serif', border: true, weight: 800 };
      const st2: SignStyle = { bg: '#7a1b14', bg2: '#4f110c', fg: '#f8e8c2', accent: '#e0b04a', font: 'serif', border: true, weight: 800 };
      const st3: SignStyle = { bg: '#12463e', bg2: '#0b2c27', fg: '#f6efd8', accent: '#e0b04a', font: 'serif', border: true, weight: 800 };
      shopSign('TEA CHAPTER', -46 + 5.75 * 2.5, 1, st3);
      shopSign('MAXWELL FOOD CENTRE', -46 + 5.75 * 7.5, 1, st2, 5.3, 1.25);
      shopSign('CHINATOWN', -46 + 5.75 * 12.5, 1, st1);
      shopSign('SINGAPORE CHINATOWN', -46 + 5.75 * 4.5, -1, st1, 5.3, 1.3);
      shopSign('TEA CHAPTER', -46 + 5.75 * 9.5, -1, st3);
      shopSign('CHINATOWN', -46 + 5.75 * 14.5, -1, st2);
      // red lanterns strung across the lane + entrance gate at the Tanjong Pagar end
      for (const lx of [-34, -17, 0, 17, 34]) {
        b.tube('matte', '#2a2622', [lx, 7.0, -3.5], [lx, 7.2, 0], 0.05, 3);
        b.tube('matte', '#2a2622', [lx, 7.2, 0], [lx, 7.0, 3.5], 0.05, 3);
        for (const lz of [-2.7, -1.65, -0.55, 0.55, 1.65, 2.7]) {
          const hang = 7.15 - Math.abs(lz) * 0.045;
          b.box('matte', '#2a2622', lx, hang - 0.22, lz, 0.06, 0.24, 0.06);
          b.cyl('emissive', '#e8402a', lx, lz, 0.25, 0.23, hang - 0.82, 0.62, 6, { cap: false });
          b.cyl('matte', '#d4a53a', lx, lz, 0.1, 0.14, hang - 1.0, 0.2, 5);
        }
      }
      // paifang gate across the lane near lx = +45
      for (const lz of [-3.9, 3.9]) {
        b.cyl('matte', '#9c2a22', 45.0, lz, 0.3, 0.26, 0.05, 7.0, 8, { cap: false });
        b.box('matte', '#c9c0ad', 45.0, 0.05, lz, 1.0, 0.55, 1.0);
      }
      b.box('matte', '#8f1f18', 45.0, 6.3, 0, 0.7, 0.6, 9.4);
      b.box('matte', '#8f1f18', 45.0, 5.35, 0, 0.45, 0.4, 8.2);
      b.hipRoof('gloss', '#2f7a5a', 45.0, 6.9, 0, 2.6, 0.75, 10.6, 0, 0.7);
      b.box('matte', '#142c3a', 45.4, 5.8, 0, 0.22, 1.6, 7.2);
      b.sign('CHINATOWN', 45.54, 6.6, 0, 6.8, 1.35, HPI, st1);

      // ---- Buddha Tooth Relic Temple at builder-local (133.7, -119.7), aligned with its OSM footprint axis
      const TX = 133.7, TZ = -119.7, TR = -0.99, tc = Math.cos(TR), ts = Math.sin(TR);
      const tp = (u: number, v: number): [number, number] => [TX + u * tc + v * ts, TZ - u * ts + v * tc];
      const ROT_U = Math.atan2(tc, -ts), ROT_MV = Math.atan2(-ts, -tc); // +u face, -v face
      const red = '#a8322a', redD = '#8c251e', white = '#ece6d8', goldT = '#e0b23c', goldD = '#c4972c';
      const t0 = tp(0, 0);
      // base platform + forecourt + steps
      b.box('matte', '#cbbfa9', t0[0], 0, t0[1], 68, 1.3, 50, TR);
      const fc = tp(42, 0);
      hquad(b, 'matte', '#d2c6b0', fc[0], 0.045, fc[1], 16, 26, TR);
      const st1p = tp(34.4, 0), st2p = tp(33.0, 0);
      b.box('matte', '#c3b7a1', st1p[0], 0, st1p[1], 2.6, 0.42, 24, TR);
      b.box('matte', '#cbc0aa', st2p[0], 0, st2p[1], 2.0, 0.88, 24, TR);
      // main hall body (encloses the 30 m OSM block)
      b.box('matte', white, t0[0], 1.3, t0[1], 56, 29.2, 40, TR);
      // red pillars on both long sides and both ends
      for (let su = -3; su <= 3; su++) {
        for (const sv of [-20.4, 20.4]) {
          const p = tp(su * 9, sv);
          b.box('matte', red, p[0], 1.3, p[1], 1.5, 29.2, 0.8, TR);
        }
      }
      for (let sv = -2; sv <= 2; sv++) {
        for (const su of [-28.4, 28.4]) {
          const p = tp(su, sv * 8);
          b.box('matte', red, p[0], 1.3, p[1], 0.8, 29.2, 1.5, TR);
        }
      }
      // horizontal red beams + window panels (alternating dark glass / warm glow)
      for (const y of [8.6, 16.9, 25.1, 30.3]) {
        const pv = tp(0, 0);
        b.box('matte', redD, pv[0], y, pv[1], 57.6, 0.75, 41.8, TR);
      }
      for (let f = 0; f < 2; f++) {
        const sgn = f === 0 ? 1 : -1; // +v and -v faces
        const srot = f === 0 ? TR : ROT_MV;
        for (let bay = 0; bay < 6; bay++) {
          const u = -22.5 + bay * 9;
          for (let row = 0; row < 3; row++) {
            const y = [10.0, 18.3, 26.3][row];
            const p = tp(u, sgn * 20.12);
            const glow = (bay * 7 + row * 3 + f * 5) % 4 === 0;
            vquad(b, glow ? 'emissive' : 'glass', glow ? '#ffcf7c' : '#2c3a44', p[0], y + 1.65, p[1], 6.6, 3.3, srot, 0.05);
            vquad(b, 'matte', redD, p[0], y + 1.65, p[1], 0.4, 3.3, srot, 0.07);
            vquad(b, 'matte', redD, p[0], y + 1.65, p[1], 6.6, 0.3, srot, 0.07);
          }
        }
      }
      // front (+u) face: 3 glowing red portals + upper window bands
      for (const v of [-9, 0, 9]) {
        const p = tp(28.45, v);
        archPanel(b, 'matte', '#d9b25a', p[0], 1.35, p[1], 7.2, 10.6, ROT_U, 0.04, 6);
        archPanel(b, 'matte', redD, p[0], 1.35, p[1], 5.9, 9.6, ROT_U, 0.09, 6);
        archPanel(b, 'emissive', '#ffcf7c', p[0], 1.6, p[1], 4.2, 7.8, ROT_U, 0.14, 5);
        // portal columns
        for (const du of [-3.5, 3.5]) { const q = tp(28.8, v + du); b.cyl('matte', red, q[0], q[1], 0.36, 0.32, 1.3, 9.4, 6, { cap: false }); }
      }
      for (const v of [-13, 0, 13]) {
        for (let row = 0; row < 3; row++) {
          const y = [12.6, 20.6, 27.2][row];
          const p = tp(28.28, v);
          const glow = (v === 0 && row !== 1) || (v === 13 && row === 2);
          vquad(b, glow ? 'emissive' : 'glass', glow ? '#ffcf7c' : '#2c3a44', p[0], y, p[1], 7.4, 3.4, ROT_U, 0.05);
          vquad(b, 'matte', redD, p[0], y, p[1], 0.42, 3.4, ROT_U, 0.07);
        }
      }
      // rear (-u) windows
      for (const v of [-11, 0, 11]) for (let row = 0; row < 3; row++) {
        const y = [11.8, 19.8, 26.8][row];
        const p = tp(-28.2, v);
        vquad(b, (row === 1 && v === 0) ? 'emissive' : 'glass', (row === 1 && v === 0) ? '#ffcf7c' : '#2c3a44', p[0], y, p[1], 6.2, 3.3, ROT_U + PI, 0.05);
      }
      // tiered golden roofs with upturned corner ornaments
      b.box('matte', redD, t0[0], 30.3, t0[1], 65, 0.45, 49, TR);
      b.hipRoof('gloss', goldT, t0[0], 30.7, t0[1], 66, 3.7, 49.5, TR, 0.82);
      for (const su of [-1, 1]) for (const sv of [-1, 1]) {
        const p = tp(su * 33.6, sv * 25.2);
        b.cone('gloss', goldD, p[0], p[1], 0.6, 33.9, 2.0, 5);
      }
      // tier 2
      b.box('matte', white, t0[0], 30.8, t0[1], 43, 5.4, 28.5, TR);
      b.box('matte', redD, t0[0], 35.5, t0[1], 48, 0.6, 33.5, TR);
      b.hipRoof('gloss', goldT, t0[0], 36.1, t0[1], 50, 3.3, 36, TR, 0.78);
      for (const su of [-1, 1]) for (const sv of [-1, 1]) {
        const p = tp(su * 25.6, sv * 18.4);
        b.cone('gloss', goldD, p[0], p[1], 0.52, 38.6, 1.7, 5);
      }
      {
        const p = tp(21.7, 0);
        vquad(b, 'emissive', '#ffcf7c', p[0], 33.6, p[1], 20, 1.7, ROT_U, 0.03);
        for (const su of [-1, 1]) for (const sv of [-1, 1]) { const q = tp(su * 21.2, sv * 14.0); b.box('matte', red, q[0], 30.8, q[1], 1.2, 5.4, 1.2, TR); }
      }
      // tier 3 + finial
      b.box('matte', white, t0[0], 36.2, t0[1], 27, 5.1, 17, TR);
      b.box('matte', redD, t0[0], 41.0, t0[1], 32, 0.55, 22, TR);
      b.hipRoof('gloss', goldT, t0[0], 41.55, t0[1], 34, 4.7, 24, TR, 0.5);
      {
        const p = tp(13.4, 0);
        vquad(b, 'emissive', '#ffcf7c', p[0], 38.8, p[1], 11, 1.4, ROT_U, 0.03);
      }
      b.cyl('gloss', goldD, t0[0], t0[1], 1.4, 1.0, 46.0, 1.8, 8);
      b.sphere('metal', '#e8bd45', t0[0], 48.6, t0[1], 1.0, 1.1, 1.0, 8, 4);
      b.cone('metal', '#e8bd45', t0[0], t0[1], 0.62, 49.5, 2.8, 6);

      // temple signs: horizontal name + vertical 佛牙寺 (reused on two facades)
      const stT: SignStyle = { bg: '#8f1f18', bg2: '#5e130f', fg: '#f8e8c4', accent: '#e2b33f', font: 'serif', weight: 800, border: true };
      const stV: SignStyle = { bg: '#f3ead6', bg2: '#e7dcc2', fg: '#1e1a16', accent: '#b52a20', font: 'serif', weight: 900, vertical: true, border: true };
      for (const [u, v, rot] of [[28.95, 0, ROT_U], [0, -20.95, ROT_MV]] as [number, number, number][]) {
        const p = tp(u, v);
        b.box('matte', redD, p[0], 26.3, p[1], 21.0, 2.9, 0.3, rot);
        b.sign('BUDDHA TOOTH RELIC TEMPLE', p[0], 27.7, p[1], 20, 2.4, rot, { ...stT, sub: '佛牙寺 · SINGAPORE' });
      }
      for (const [u, v, rot] of [[29.02, -13.2, ROT_U], [19, -21.05, ROT_MV], [18.5, 21.05, TR]] as [number, number, number][]) {
        const p = tp(u, v);
        b.box('matte', '#3a2018', p[0], 14.4, p[1], 4.3, 13.2, 0.3, rot);
        b.sign('佛牙寺', p[0], 21.0, p[1], 3.9, 13.2, rot, stV);
      }
      // incense burner in the forecourt
      {
        const p = tp(41.5, 0);
        b.cyl('metal', '#8a6a3a', p[0], p[1], 1.3, 1.1, 0.75, 1.5, 8);
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * TAU;
          b.box('matte', '#5a4a34', p[0] + Math.cos(a) * 0.85, 0.04, p[1] + Math.sin(a) * 0.85, 0.28, 0.75, 0.28);
        }
        b.cone('metal', '#c9a24a', p[0], p[1], 1.65, 2.25, 1.25, 6);
        b.sphere('metal', '#d4b05a', p[0], 3.65, p[1], 0.3, 0.36, 0.3, 5, 3);
      }
    },
  },

  /* 22. Merlion Park — 8.6 m white Merlion spouting into Marina Bay, cub, esplanade deck, palms. */
  merlion: {
    yaw: 2.2, // local +Z (spout) faces ENE across Marina Bay
    build(b) {
      const white = '#f4f4f1', whiteD = '#e3e6e8', water = '#bfe6f7';
      // esplanade viewing deck (landward side, local -Z) + railings
      b.box('matte', '#b7b0a2', 0, 0, -5.6, 24, 0.42, 10.4);
      b.box('matte', '#c9c1b0', 0, 0.42, -5.6, 23.4, 0.12, 9.8);
      // dark tile strips on the deck
      for (const x of [-7.5, 0, 7.5]) hquad(b, 'matte', '#9d9587', x, 0.56, -5.8, 3.6, 8.4);
      // railings along the water edge (gap for the statue)
      for (const [x0, x1] of [[-11.6, -4.6], [4.6, 11.6]] as [number, number][]) {
        const len = x1 - x0, cx = (x0 + x1) / 2;
        b.box('metal', '#d8d5ce', cx, 1.5, -0.62, len, 0.08, 0.09);
        b.box('metal', '#c9c6bf', cx, 0.95, -0.62, len, 0.05, 0.06);
        b.box('metal', '#c9c6bf', cx, 0.72, -0.62, len, 0.05, 0.06);
        const n = 3;
        for (let i = 0; i <= n; i++) b.box('metal', '#d8d5ce', x0 + (len * i) / n, 0.54, -0.62, 0.09, 1.05, 0.09);
      }
      // side railings
      for (const s of [-1, 1]) {
        b.box('metal', '#d8d5ce', s * 11.7, 1.5, -5.6, 0.09, 0.08, 10.0);
        for (let i = 0; i < 5; i++) b.box('metal', '#d8d5ce', s * 11.7, 0.54, -1.4 - i * 2.1, 0.09, 1.05, 0.09);
      }
      // wave-themed base: curved blue/white crests around the plinth
      for (const [cx, cz, r, c] of [[0, 4.4, 3.9, '#3f7fb5'], [-2.9, 3.6, 2.6, '#eef1f3'], [2.9, 3.6, 2.6, '#4d8fc4']] as [number, number, number, string][]) {
        const pts: V3[] = [];
        for (let k = 0; k <= 8; k++) { const a = PI * (k / 8); pts.push([cx + Math.cos(a) * r, 2.1 + Math.sin(a) * 1.1 - (k === 0 || k === 8 ? 1.2 : 0), cz - 1.2 + Math.sin(a) * 0.9]); }
        for (let k = 0; k < 8; k++) b.tube('gloss', c, pts[k], pts[k + 1], 0.3, 5, 0.26);
        void 0;
      }
      // dark stone plinth (two tiers)
      b.box('matte', '#4a4d53', 0, 0, 1.4, 6.4, 1.3, 6.4);
      b.box('matte', '#5d6067', 0, 1.3, 1.4, 5.0, 0.95, 5.0);
      b.box('matte', '#3e4146', 0, 2.25, 1.4, 4.2, 0.12, 4.2);
      // Merlion body (curved leaping fish spine, rising 8.6 m above the plinth top at y=2.37)
      const segs: [number, number, number, number, number, number][] = [
        [0, 3.0, 1.25, 1.0, 0.85, 1.15], [0, 4.1, 1.15, 1.16, 0.92, 1.24], [0, 5.2, 1.35, 1.22, 1.0, 1.28],
        [0, 6.3, 1.72, 1.16, 1.04, 1.22], [0, 7.35, 2.08, 1.02, 0.96, 1.06], [0, 8.25, 2.32, 0.86, 0.86, 0.9],
      ];
      segs.forEach(([x, y, z, rx, ry, rz], i) => b.smoothSphere('gloss', i < 2 ? whiteD : white, x, y, z, rx, ry, rz, 9, 5));
      // tail curl + fins at the back
      b.smoothSphere('gloss', white, -0.1, 3.4, 0.05, 0.68, 0.72, 0.8, 8, 4);
      b.smoothSphere('gloss', whiteD, -0.15, 4.35, -0.4, 0.5, 0.62, 0.62, 7, 4);
      b.smoothSphere('gloss', white, -0.15, 5.15, -0.72, 0.42, 0.6, 0.34, 7, 4);
      // tail fan fins
      b.tri('gloss', whiteD, [-0.15, 5.5, -0.85], [-0.15, 6.15, -1.55], [-0.15, 5.1, -1.6], [0, 0.2, -1]);
      b.tri('gloss', white, [-0.15, 5.5, -0.85], [-0.15, 5.1, -1.6], [-0.15, 6.15, -1.55], [0, -0.2, 1]);
      b.tri('gloss', whiteD, [-0.1, 4.8, -0.75], [-0.1, 5.25, -1.45], [-0.1, 4.45, -1.3], [0, 0.2, -1]);
      b.tri('gloss', white, [-0.1, 4.8, -0.75], [-0.1, 4.45, -1.3], [-0.1, 5.25, -1.45], [0, -0.2, 1]);
      // dorsal fin crest along the back
      for (const [y, z, h] of [[4.6, 0.08, 0.75], [5.6, 0.16, 0.85], [6.6, 0.42, 0.8]] as [number, number, number][]) {
        b.tri('gloss', '#dfe3e5', [0, y, z - 0.15], [0, y - 0.45, z - 0.95], [0, y + h, z - 0.95], [0, 0.2, -1]);
        b.tri('gloss', white, [0, y, z - 0.15], [0, y + h, z - 0.95], [0, y - 0.45, z - 0.95], [0, -0.2, 1]);
      }
      // lion head, muzzle, open mouth, lower jaw, eyes, ears, mane
      b.smoothSphere('gloss', white, 0, 9.15, 2.55, 1.08, 1.12, 1.18, 10, 6);
      b.smoothSphere('gloss', white, 0, 9.0, 3.42, 0.64, 0.52, 0.72, 8, 4);
      // open mouth: dark cavity + teeth hints
      b.smoothSphere('gloss', '#3b3030', 0, 8.72, 3.72, 0.42, 0.28, 0.42, 7, 3);
      b.smoothSphere('gloss', white, 0, 8.42, 3.48, 0.5, 0.24, 0.56, 8, 4);
      for (const sx of [-0.28, 0.28]) b.box('gloss', '#faf8f2', sx, 8.82, 3.86, 0.1, 0.22, 0.1);
      b.smoothSphere('gloss', white, 0, 9.2, 3.95, 0.26, 0.22, 0.22, 6, 3);
      // eyes + brows
      for (const sx of [-0.52, 0.52]) {
        b.sphere('gloss', '#22262a', sx, 9.52, 3.12, 0.14, 0.15, 0.14, 6, 3);
        b.box('gloss', white, sx, 9.7, 3.02, 0.42, 0.14, 0.22, -sx * 0.5);
      }
      // ears
      for (const sx of [-0.74, 0.74]) b.smoothSphere('gloss', whiteD, sx, 10.05, 2.12, 0.3, 0.36, 0.24, 6, 3);
      // swept-back mane ridges (tubes from the back of the head)
      const mane: [number, number, number][] = [[0, 10.3, 1.2], [0.6, 10.05, 1.25], [-0.6, 10.05, 1.25], [0.95, 9.45, 1.35], [-0.95, 9.45, 1.35], [0.8, 8.85, 1.4], [-0.8, 8.85, 1.4], [0.35, 8.4, 1.35], [-0.35, 8.4, 1.35]];
      for (const [ex, ey, ez] of mane) b.tube('gloss', ex === 0 ? whiteD : white, [ex * 0.35, 9.3, 1.75], [ex * 1.55, ey, ez - 0.9], 0.3, 4, 0.07);
      // front paws resting on a wave crest pedestal
      b.smoothSphere('gloss', '#dfe4e7', 0, 4.05, 3.05, 1.55, 1.0, 1.15, 9, 4);
      for (const sx of [-0.62, 0.62]) {
        b.tube('gloss', white, [sx * 0.8, 6.6, 2.75], [sx * 1.12, 5.0, 3.55], 0.4, 5, 0.32);
        b.smoothSphere('gloss', white, sx * 1.12, 4.72, 3.85, 0.45, 0.28, 0.6, 7, 3);
        for (const dz of [-0.1, 0.22]) b.sphere('gloss', whiteD, sx * 1.12 + (sx > 0 ? 0.3 : -0.3), 4.62, 4.1 + dz, 0.14, 0.12, 0.16, 5, 3);
      }
      // luminous water spout arcing from the mouth out into the bay (reaches the mapped waterline at local z ~ 26)
      const sp: V3[] = [[0, 8.55, 4.0], [0, 9.0, 6.4], [0, 8.55, 9.4], [0, 7.4, 12.6], [0, 5.7, 16.0], [0, 3.5, 19.6], [0, 1.3, 23.2], [0, 0.05, 26.6]];
      for (let k = 0; k < sp.length - 1; k++) {
        // A slender sky-reflecting water jet reads as spray; an emissive one bloomed into a solid white laser beam.
        b.tube('gloss', k < 3 ? '#d7eef8' : '#bfe3f1', sp[k], sp[k + 1], 0.085 - k * 0.005, 5, 0.1 + k * 0.014);
      }
      // splash at the water surface + a few spray droplets
      b.sphere('gloss', '#d9eef6', 0, 0.4, 26.8, 1.5, 0.6, 1.1, 8, 3);
      for (const [dx, dz, r] of [[-1.0, 26.1, 0.36], [0.9, 26.4, 0.3], [0.2, 27.6, 0.42]] as [number, number, number][]) b.sphere('gloss', '#e6f4f8', dx, 1.1, dz, r, r, r, 5, 3);
      // the small Merlion cub on the deck (right of the statue)
      b.box('matte', '#5d6067', 4.6, 0.54, -2.0, 1.8, 0.55, 1.8);
      b.smoothSphere('gloss', white, 4.6, 1.75, -2.15, 0.42, 0.6, 0.46, 7, 4);
      b.smoothSphere('gloss', white, 4.6, 2.5, -1.85, 0.46, 0.46, 0.5, 7, 4);
      b.smoothSphere('gloss', white, 4.6, 2.38, -1.4, 0.24, 0.2, 0.3, 6, 3);
      b.sphere('gloss', '#22262a', 4.4, 2.6, -1.52, 0.07, 0.07, 0.07, 5, 3);
      b.sphere('gloss', '#22262a', 4.8, 2.6, -1.52, 0.07, 0.07, 0.07, 5, 3);
      b.smoothSphere('gloss', whiteD, 4.6, 1.7, -2.8, 0.3, 0.5, 0.3, 6, 3);
      b.tube('gloss', '#cfeaf5', [4.6, 2.3, -1.15], [4.6, 1.2, -0.2], 0.045, 4);
      // palms on the landward side
      palm(b, -10.5, -9.5, 11.5, 0.25, 0.08, 1.15); palm(b, 9.5, -10.5, 10.6, 0.2, 0.1, 1.1); palm(b, 12.6, -3.2, 9.8, 0.22, 0.12, 1.05);
      // lamp posts on the deck
      for (const lx of [-10.6, 10.6]) {
        b.tube('matte', '#2e3236', [lx, 0.54, -1.0], [lx, 4.0, -1.0], 0.08, 4);
        b.sphere('emissive', '#ffe0a0', lx, 4.18, -1.0, 0.24, 0.3, 0.24, 6, 3);
      }
      // MERLION PARK sign board on the deck
      for (const lx of [-9.4, -2.4]) b.box('matte', '#3b3f45', lx, 0.54, -1.15, 0.18, 2.8, 0.18);
      b.box('matte', '#0f2c3c', -5.9, 3.0, -1.15, 8.2, 2.1, 0.2);
      b.sign('MERLION PARK', -5.9, 4.05, -1.0, 7.6, 1.75, 0, {
        bg: '#0f2c3c', bg2: '#0a1e2a', fg: '#f7f2e6', accent: '#f0b93f', font: 'display', sub: 'SINGAPORE', pattern: 'waves', border: true,
      });
    },
  },

  /* 23. Gardens by the Bay — Supertree Grove, skyway, Flower Dome, Cloud Forest and a lake edge. */
  'gardens-bay': {
    build(b) {
      // --- Supertree generator: open steel-lattice trunk with living-wall panels, flared branching struts,
      //     and an open canopy frame of radial ribs + hanging green planting panels with sky visible between.
      const ST_GREENS = ['#2c7b58', '#3a9569', '#246a53', '#4aa474', '#2f8360'];
      const supertree = (x: number, z: number, h: number, R: number, rim: string, ph: number, detail = true) => {
        const steel = '#51406a', steelL = '#6a5886', fuchsia = '#c72e66', fuchsiaL = '#df4a85';
        const ribs = 4, NR = 8;
        const yJ = h * 0.55, yR = h - 0.2, rT = Math.max(1.2, R * 0.16);
        // central trunk + flared foot + fuchsia accent band + warm base uplight ring
        b.cyl('matte', '#3a2f4b', x, z, R * 0.25, rT, 0.05, yJ, 8, { cap: false });
        b.cyl('matte', steelL, x, z, R * 0.275, R * 0.19, 0.05, 2.6, 8, { cap: false });
        b.cyl('gloss', fuchsia, x, z, R * 0.185, R * 0.175, yJ * 0.68, 1.2, 8, { cap: false });
        b.cyl('emissive', '#ffb45e', x, z, R * 0.31, R * 0.27, 0.1, 0.32, 8, { cap: false });
        // living-wall planting panels hugging the flared lower trunk (steel shows in the gaps)
        const wallH = yJ * 0.62;
        for (let k = 0; k < 6; k++) {
          const a = ph + (k / 6) * TAU + 0.3, ca = Math.cos(a), sa = Math.sin(a);
          const w0 = R * 0.095, w1 = R * 0.058;
          const P = (rad: number, yy: number, tg: number): V3 => [x + ca * rad - sa * tg, yy, z + sa * rad + ca * tg];
          b.quad('matte', ST_GREENS[k % ST_GREENS.length], P(R * 0.258, 0.5, -w0), P(R * 0.258, 0.5, w0), P(rT + 0.24, wallH, w1), P(rT + 0.24, wallH, -w1), [ca, 0, sa]);
        }
        // flared branching lattice struts: node -> mid -> rim, plus a few lower outrigger braces
        for (let k = 0; k < ribs; k++) {
          const a = ph + (k / ribs) * TAU, ca = Math.cos(a), sa = Math.sin(a);
          const p0: V3 = [x + ca * rT * 0.92, yJ, z + sa * rT * 0.92];
          const p1: V3 = [x + ca * R * 0.42, yJ + (yR - yJ) * 0.44, z + sa * R * 0.42];
          const p2: V3 = [x + ca * R * 0.94, yR - 0.3, z + sa * R * 0.94];
          b.tube('metal', k % 2 ? steel : steelL, p0, p1, 0.25 + R * 0.011, 3);
          b.tube('metal', k % 2 ? fuchsia : steelL, p1, p2, 0.19 + R * 0.009, 3);
          if (detail ? k < 4 : k < 2) {
            const a2 = ph + ((k + 0.5) / ribs) * TAU;
            const q0: V3 = [x + Math.cos(a2) * R * 0.2, yJ * 0.7, z + Math.sin(a2) * R * 0.2];
            const q1: V3 = [x + Math.cos(a2) * R * 0.42, yJ + (yR - yJ) * 0.44, z + Math.sin(a2) * R * 0.42];
            b.tube('metal', steel, q0, q1, 0.13, 3);
          }
        }
        // open canopy frame: outer fascia, rim lip, hanging green curtains and sloped radial ribs
        const yI = yR + 1.8, Ri = R * 0.36, rimH = 1.7;
        for (let i = 0; i < NR; i++) {
          const a0 = ph + (i / NR) * TAU, a1 = ph + ((i + 1) / NR) * TAU;
          const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
          // outer fascia band (fuchsia / dark steel alternating) + top rim lip
          b.quad(i % 2 ? 'gloss' : 'matte', i % 2 ? rim : fuchsia, [x + c0 * R, yR - rimH, z + s0 * R], [x + c1 * R, yR - rimH, z + s1 * R], [x + c1 * R, yR + 0.25, z + s1 * R], [x + c0 * R, yR + 0.25, z + s0 * R], [c0, 0.1, s0]);
          b.quad('matte', steelL, [x + c0 * R, yR + 0.25, z + s0 * R], [x + c1 * R, yR + 0.25, z + s1 * R], [x + c1 * (R - 0.8), yR + 0.25, z + s1 * (R - 0.8)], [x + c0 * (R - 0.8), yR + 0.25, z + s0 * (R - 0.8)], [0, 1, 0]);
          // vertical living-wall curtain hanging from every other rim bay (open slots between let sky show)
          if (i % 2 === 0) {
            const ra = R * 0.92, rb = R * 0.84, yb = yR - rimH - 3.2;
            const A: V3 = [x + c0 * ra, yR - rimH + 0.1, z + s0 * ra], B: V3 = [x + c1 * ra, yR - rimH + 0.1, z + s1 * ra];
            const C: V3 = [x + c1 * rb, yb, z + s1 * rb], D: V3 = [x + c0 * rb, yb, z + s0 * rb];
            const gc = ST_GREENS[(i / 2 + 1) % ST_GREENS.length];
            b.quad('matte', gc, A, B, C, D, [c0, -0.08, s0]);
            b.quad('matte', gc, B, A, D, C, [-c0, 0.08, -s0]);
          }
        }
        // radial frame ribs + planted wedge cushions on alternate bays (open sky gaps between wedges)
        for (let i = 0; i < NR; i++) {
          const a = ph + (i / NR) * TAU, ca = Math.cos(a), sa = Math.sin(a);
          const pO: V3 = [x + ca * R, yR + 0.12, z + sa * R], pI: V3 = [x + ca * Ri, yI, z + sa * Ri];
          const nx = -sa * 0.32, nz = ca * 0.32;
          b.quad('matte', steel, [pO[0] - nx, pO[1] + 0.1, pO[2] - nz], [pO[0] + nx, pO[1] + 0.1, pO[2] + nz], [pI[0] + nx, pI[1] + 0.1, pI[2] + nz], [pI[0] - nx, pI[1] + 0.1, pI[2] - nz], [0, 1, 0]);
          b.quad('matte', steelL, [pO[0] + nx, pO[1] - 0.12, pO[2] + nz], [pO[0] - nx, pO[1] - 0.12, pO[2] - nz], [pI[0] - nx, pI[1] - 0.12, pI[2] - nz], [pI[0] + nx, pI[1] - 0.12, pI[2] + nz], [0, -1, 0]);
          if (i % 2 === 0) {
            const a1 = ph + ((i + 1) / NR) * TAU, c1 = Math.cos(a1), s1 = Math.sin(a1);
            const oA: V3 = [x + ca * R * 0.87, yR + 0.02, z + sa * R * 0.87], oB: V3 = [x + c1 * R * 0.87, yR + 0.02, z + s1 * R * 0.87];
            const iA: V3 = [x + ca * Ri * 0.94, yI - 0.06, z + sa * Ri * 0.94], iB: V3 = [x + c1 * Ri * 0.94, yI - 0.06, z + s1 * Ri * 0.94];
            const gc = ST_GREENS[(i / 2) % ST_GREENS.length];
            b.quad('matte', gc, oA, oB, iB, iA, [0, 1, 0]);
            b.quad('matte', gc, oB, oA, iA, iB, [0, -1, 0]);
          }
        }
        // inner crown ring around the trunk head with fuchsia trim + green hub
        for (let i = 0; i < 6; i++) {
          const a0 = ph + (i / 6) * TAU, a1 = ph + ((i + 1) / 6) * TAU;
          const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
          b.quad('gloss', fuchsiaL, [x + c0 * Ri, yI - 0.5, z + s0 * Ri], [x + c1 * Ri, yI - 0.5, z + s1 * Ri], [x + c1 * Ri, yI + 0.1, z + s1 * Ri], [x + c0 * Ri, yI + 0.1, z + s0 * Ri], [c0, 0.15, s0]);
        }
        hdisc(b, 'matte', '#2f7d5a', x, yI + 0.12, z, Ri * 0.92, 6);
      };
      // 14 Supertrees (h, canopy radius)
      const ST: [number, number, number, number][] = [
        [-48, -38, 42, 10.0], [12, -44, 48, 10.6], [44, -36, 38, 9.4], [-60, 8, 36, 9.4], [-28, 4, 54, 12.4],
        [6, -6, 46, 11.2], [38, 10, 36, 9.4], [70, 24, 42, 10.6], [-42, 44, 40, 10.0], [-8, 34, 32, 8.8],
        [26, 48, 45, 11.2], [58, 62, 34, 9.4], [88, 84, 38, 10.0], [104, 34, 30, 8.2],
      ];
      const rims = ['#c2185b', '#d12f6b', '#a81b55', '#c93a5a'];
      ST.forEach(([x, z, h, R], i) => supertree(x, z, h, R, rims[i % rims.length], i * 0.7, i < 11));
      // lush underplanting: green/flower beds ringing each trunk + low tropical shrubs
      const UNDER = ['#2f6d47', '#3d7d4f', '#48704a', '#6a3d63'];
      const FLOWER = ['#e2478a', '#f06aa0', '#7c4fb0', '#e86a5a', '#f2b04a'];
      ST.forEach(([x, z, h, R], i) => {
        hdisc(b, 'matte', UNDER[i % UNDER.length], x, 0.042, z, R * 0.68, 8);
        for (let k = 0; k < 2; k++) {
          const a = i * 1.7 + k * 2.6 + 0.4, rr = R * (0.52 + k * 0.13);
          b.sphere('matte', ST_GREENS[(i + k) % ST_GREENS.length], x + Math.cos(a) * rr, 0.55, z + Math.sin(a) * rr, 2.0, 1.2, 2.0, 5, 2);
          if ((i + k) % 2 === 0) b.sphere('gloss', FLOWER[(i + k) % FLOWER.length], x + Math.cos(a + 0.9) * rr * 0.9, 0.8, z + Math.sin(a + 0.9) * rr * 0.9, 0.9, 0.65, 0.9, 5, 2);
        }
      });
      // low banana / fan-palm clumps filling the beds between the trunks
      for (const [bx, bz, bs, bi] of [[-18, -28, 1.5, 0], [22, -20, 1.4, 1], [-46, -16, 1.45, 2], [0, 16, 1.35, 3], [30, 26, 1.45, 4], [-26, 30, 1.4, 5], [50, 42, 1.45, 6], [-14, 56, 1.5, 7]] as [number, number, number, number][]) {
        for (let k = 0; k < 6; k++) {
          const a = bi * 0.8 + k * 1.047, ca = Math.cos(a), sa = Math.sin(a);
          const px = -sa, pz = ca, L = (2.0 + (k % 3) * 0.35) * bs;
          const base: V3 = [bx, 0.2, bz], mid: V3 = [bx + ca * L * 0.5, 1.5 * bs, bz + sa * L * 0.5], tip: V3 = [bx + ca * L, 0.95 * bs + (k % 2) * 0.5, bz + sa * L];
          const col = k % 2 ? '#2f7a4c' : '#3f8f58';
          b.quad('matte', col, [base[0] - px * 0.14, base[1], base[2] - pz * 0.14], [base[0] + px * 0.14, base[1], base[2] + pz * 0.14], [mid[0] + px * 0.38, mid[1], mid[2] + pz * 0.38], [mid[0] - px * 0.38, mid[1], mid[2] - pz * 0.38], [ca * 0.2, 1, sa * 0.2]);
          b.tri('matte', col, [mid[0] - px * 0.38, mid[1], mid[2] - pz * 0.38], [mid[0] + px * 0.38, mid[1], mid[2] + pz * 0.38], tip, [ca * 0.2, 1, sa * 0.2]);
        }
      }
      // --- curved skyway at y=22 linking the 46 m tree (6,-6) and the 36 m tree (38,10)
      {
        const pts: [number, number][] = [[6, -6], [11, 2.5], [19, 7.5], [28, 9.5], [38, 10]];
        for (let k = 0; k < pts.length - 1; k++) {
          const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
          const mx = (ax + bx) / 2, mz = (az + bz) / 2, len = Math.hypot(bx - ax, bz - az) + 0.4, ang = Math.atan2(bx - ax, bz - az);
          b.box('matte', '#d2d6d8', mx, 21.7, mz, 3.0, 0.42, len, ang);
          for (const s of [-1, 1]) {
            const [ox, oz] = rp(s * 1.45, 0, ang);
            b.box('matte', '#f0f2f2', mx + ox, 22.1, mz + oz, 0.22, 1.25, len, ang);
            b.box('emissive', '#8fd8ff', mx + ox, 22.05, mz + oz, 0.08, 0.14, len - 0.4, ang);
          }
        }
        for (const [cx, cz] of [[11, 2.5], [19, 7.5], [28, 9.5]] as [number, number][]) {
          b.cyl('matte', '#e7e9e9', cx, cz, 0.62, 0.5, 0.05, 21.6, 8, { cap: false });
        }
      }
      // --- Flower Dome (local +130, -130): shallow ribbed glass dome, 50 m wide, 30 m high
      {
        const cx = 130, cz = -130;
        b.cyl('matte', '#d7d4ca', cx, cz, 26.5, 26.2, 0.05, 2.2, 20, { cap: false });
        b.cyl('glass', '#7fb0b8', cx, cz, 26.0, 25.6, 2.25, 7.2, 20, { cap: false });
        b.cyl('matte', '#eef0ee', cx, cz, 26.1, 25.9, 9.35, 0.5, 20, { cap: false });
        dome(b, 'gloss', '#bcd6dc', cx, 9.6, cz, 25.4, 20.4, 18, 5);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * TAU;
          const ca = Math.cos(a), sa = Math.sin(a);
          b.tube('matte', '#f2f4f3', [cx + ca * 25.9, 9.8, cz + sa * 25.9], [cx + ca * 17.5, 21.6, cz + sa * 17.5], 0.3, 3);
          b.tube('matte', '#f2f4f3', [cx + ca * 17.5, 21.6, cz + sa * 17.5], [cx + ca * 2.2, 29.6, cz + sa * 2.2], 0.24, 3);
        }
        // entrance pod on the grove side
        b.box('matte', '#eef0ee', cx - 24, 0, cz + 10, 8, 7.5, 14);
        b.windows(cx - 19.95, 3.6, cz + 10, 11, 5.2, 5, 1, HPI, { glass: '#3d7d92', lit: '#ffe0a0', litChance: 0.4, pad: 0.12, offset: 0.06, seed: 231 });
      }
      // --- Cloud Forest (local +165, -95): taller glass dome with mist/waterfall hint
      {
        const cx = 165, cz = -95;
        b.cyl('matte', '#cfd3d0', cx, cz, 19.0, 18.6, 0.05, 2.0, 18, { cap: false });
        b.cyl('glass', '#6da2a4', cx, cz, 18.4, 17.8, 2.05, 8.5, 18, { cap: false });
        b.cyl('matte', '#eef0ee', cx, cz, 18.0, 17.9, 10.6, 0.45, 18, { cap: false });
        dome(b, 'gloss', '#a9cfd2', cx, 10.9, cz, 17.6, 32.4, 16, 6);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * TAU;
          const ca = Math.cos(a), sa = Math.sin(a);
          b.tube('matte', '#f2f4f3', [cx + ca * 18.0, 11.0, cz + sa * 18.0], [cx + ca * 12.5, 27.2, cz + sa * 12.5], 0.28, 3);
          b.tube('matte', '#f2f4f3', [cx + ca * 12.5, 27.2, cz + sa * 12.5], [cx + ca * 1.8, 42.2, cz + sa * 1.8], 0.22, 3);
        }
        // waterfall + mist hint through the front glazing
        vquad(b, 'emissive', '#d7eef5', cx - 9.5, 19.5, cz + 13.2, 3.4, 21, 0, 0.6);
        vquad(b, 'gloss', '#eef7f9', cx - 9.5, 12.4, cz + 13.6, 5.0, 2.2, 0, 0.7);
        b.cyl('matte', '#3f7a48', cx - 9.5, cz + 11.5, 3.4, 1.8, 11.1, 3.0, 8, { cap: false });
      }
      // connecting path + entrance plaza between the domes
      const path1 = [-104, -62];
      hquad(b, 'matte', '#cfc6b4', path1[0], 0.04, path1[1], 46, 4.2, 0.55);
      hquad(b, 'matte', '#cfc6b4', 146, 0.04, -108, 34, 4.2, 1.15);
      // --- lake edge + lakeside trees
      hdisc(b, 'matte', '#cfc8b6', -88, 0.04, 74, 23, 14, 1, 0.8);
      hdisc(b, 'gloss', '#3f8f9e', -88, 0.055, 74, 20.5, 14, 1, 0.76);
      hdisc(b, 'emissive', '#59b8c6', -92, 0.065, 72, 7.5, 10, 1, 0.6);
      roundTree(b, -66, 68, 8.5, 3.2, '#3f7a48'); roundTree(b, -70, 82, 7.2, 2.6, '#356e42');
      roundTree(b, 92, -112, 7.5, 2.8, '#3f7a48'); roundTree(b, 56, 78, 8.0, 3.0, '#356e42');
      // signs: GARDENS BY THE BAY (grove entrance) + SUPERTREE GROVE
      for (const sx of [-38, -22]) b.box('matte', '#2c2f33', sx, 0, 92, 0.35, 4.0, 0.35);
      b.box('matte', '#0e2c27', -30, 4.0, 92, 19.2, 3.5, 0.3);
      b.sign('GARDENS BY THE BAY', -30, 5.75, 92.2, 18.4, 3.1, 0, {
        bg: '#0e2c27', bg2: '#08201c', fg: '#f2f6e8', accent: '#e94f9a', font: 'display', sub: 'SUPERTREE GROVE · SINGAPORE', pattern: 'dots', border: true,
      });
      for (const sx of [6, 14]) b.box('matte', '#2c2f33', sx, 0, 84, 0.25, 3.0, 0.25);
      b.box('matte', '#113a47', 10, 2.9, 84, 12.2, 2.2, 0.22);
      b.sign('SUPERTREE GROVE', 10, 4.0, 84.14, 11.6, 1.9, 0, {
        bg: '#113a47', bg2: '#0a2830', fg: '#f5f2e6', accent: '#7fe0c4', font: 'display', border: true,
      });
    },
  },

  /* 24. Marina Bay Sands — three 198 m glass towers + boat-shaped SkyPark with cantilever, infinity pool and gardens. */
  'marina-bay-sands': {
    // registry yaw PI/2: local +X along world -Z (tower row), local +Z = world +X (east); bay side is local -Z
    build(b) {
      const glassA = '#4d6a84', glassB = '#56758f', glassC = '#60809b', fin = '#d6d9d6', band = '#cfd3d0', glassW = '#3c5a75', lit = '#ffe0a4';
      const towerDefs: [number, number][] = [[-75, -1], [0, 0], [75, 1]];
      const tLev = [0, 0.2, 0.4, 0.6, 0.8, 1];
      const yOf = (t: number): number => 10 + 187.2 * t;
      const macro: [number, number][] = [[0, 2], [2, 4], [4, 5]];
      for (const [tx, sgn] of towerDefs) {
        // Curved lean profile: gentle waist, concave bay-facing face (local -Z) and outward lean at the top.
        const cxOff = (t: number): number => sgn * (0.9 + 3.8 * Math.pow(t, 1.7));
        const halfW = (t: number): number => 25.0 - 0.9 * t - 0.6 * Math.sin(PI * t);
        const zF = (t: number): number => -11.8 + 1.7 * Math.sin(PI * t);
        const zB = (t: number): number => 11.4 + 0.9 * t - 0.7 * Math.sin(PI * t);
        // base podium (2 storeys) + lobby glass + lobby fins (bay and inland sides)
        b.box('matte', '#a9ada9', tx, 0, 0, 52, 10.2, 26.5);
        vquad(b, 'glass', '#22384a', tx, 5.2, -13.31, 40, 6.2, PI, 0.0);
        vquad(b, 'glass', '#22384a', tx, 5.2, 13.31, 40, 6.2, 0, 0.0);
        for (let k = -2; k <= 2; k++) {
          b.box('matte', fin, tx + k * 8.4, 0.5, -13.45, 1.0, 9.2, 0.5);
          b.box('matte', fin, tx + k * 8.4, 0.5, 13.45, 1.0, 9.2, 0.5);
        }
        // six-level curved slab tower (rounded-corner footprint swept along the lean profile)
        const rings: V3[][] = [];
        const ringC: [number, number][] = [];
        for (let k = 0; k < tLev.length; k++) {
          const t = tLev[k], w = 2 * halfW(t), d = zB(t) - zF(t), cz = (zF(t) + zB(t)) / 2;
          const ox = tx + cxOff(t);
          rings.push(roundedPts(w, d, 3.3, 2).map(([px, pz]) => [ox + px, yOf(t), cz + pz] as V3));
          ringC.push([ox, cz]);
        }
        const spanCols = [glassA, '#506d88', glassB, '#5b7b96', glassC];
        for (let k = 0; k < tLev.length - 1; k++) {
          const A = rings[k], B = rings[k + 1], cxm = (ringC[k][0] + ringC[k + 1][0]) / 2, czm = (ringC[k][1] + ringC[k + 1][1]) / 2;
          for (let i = 0; i < A.length; i++) {
            const j = (i + 1) % A.length;
            const mx = (A[i][0] + A[j][0] + B[i][0] + B[j][0]) / 4, mz = (A[i][2] + A[j][2] + B[i][2] + B[j][2]) / 4;
            b.quad('gloss', spanCols[k], A[i], A[j], B[j], B[i], [mx - cxm, 0, mz - czm]);
          }
        }
        // roof cap just below the SkyPark
        const topR = rings[rings.length - 1];
        for (let i = 0; i < topR.length; i++) b.tri('matte', '#9aa4a8', [ringC[tLev.length - 1][0], 197.25, ringC[tLev.length - 1][1]], topR[i], topR[(i + 1) % topR.length], [0, 1, 0]);
        // window panes following the curved bay-facing and inland faces
        for (const front of [true, false]) {
          const sign = front ? -1 : 1, zG = front ? zF : zB;
          for (const xf of [-16.6, -8.3, 0, 8.3, 16.6]) {
            for (let r = 0; r < 10; r++) {
              const y = 16.0 + r * 18.4, t = (y - 10) / 187.2;
              const px = tx + cxOff(t) + xf * (halfW(t) / 25.0), pz = zG(t) + sign * 0.16;
              const glow = ((r * 7 + Math.round(xf * 2) + (front ? 1 : 0) + Math.round(tx / 5)) % 31) === 0;
              b.quad(glow ? 'emissive' : 'glass', glow ? lit : glassW,
                [px - 3.2, y - 5.4, pz], [px + 3.2, y - 5.4, pz], [px + 3.2, y + 5.4, pz], [px - 3.2, y + 5.4, pz], [0, 0, sign]);
            }
          }
        }
        // pale vertical fins following the curved profile on both broad faces (three chord spans)
        const finStrip = (xf: number, front: boolean, w: number, out: number, col: string): void => {
          const sign = front ? -1 : 1, zG = front ? zF : zB;
          for (const [ka, kb] of macro) {
            const ta = tLev[ka], tb = tLev[kb], ya = yOf(ta), yb = yOf(tb);
            const xca = tx + cxOff(ta), xcb = tx + cxOff(tb), wa = halfW(ta) / 25, wb = halfW(tb) / 25;
            const xa0 = xca + (xf - w / 2) * wa, xb0 = xca + (xf + w / 2) * wa;
            const xa1 = xcb + (xf - w / 2) * wb, xb1 = xcb + (xf + w / 2) * wb;
            const zg0 = zG(ta), zg1 = zG(tb), zo0 = zg0 + sign * out, zo1 = zg1 + sign * out;
            b.quad('matte', col, [xa0, ya, zo0], [xb0, ya, zo0], [xb1, yb, zo1], [xa1, yb, zo1], [0, 0, sign]);
            b.quad('matte', col, [xa0, ya, zg0], [xa1, yb, zg1], [xa1, yb, zo1], [xa0, ya, zo0], [-1, 0, 0]);
            b.quad('matte', col, [xb0, ya, zo0], [xb1, yb, zo1], [xb1, yb, zg1], [xb0, ya, zg0], [1, 0, 0]);
          }
        };
        for (const fx of [-20.8, -12.5, -4.2, 4.2, 12.5, 20.8]) {
          finStrip(fx, true, 1.4, 0.95, fin);
          finStrip(fx, false, 1.4, 0.95, fin);
        }
        // corner mega-columns wrapping the slab corners
        for (const fx of [-22.7, 22.7]) {
          finStrip(fx, true, 2.3, 1.15, '#dfe1de');
          finStrip(fx, false, 2.3, 1.15, '#dfe1de');
        }
        // horizontal concrete sky-garden bands at the podium, mid break, upper break and roof
        const bandCol = '#c2c8c5';
        b.box('matte', band, tx, 9.4, 0, 52.2, 0.95, 27.6);
        for (const k of [2, 4, 5]) {
          const t = tLev[k], y = yOf(t), bw = 2 * (halfW(t) - 3.1) + 1.2;
          b.box('matte', bandCol, tx + cxOff(t), y - 0.7, zF(t) - 0.35, bw, 1.4, 1.6);
          b.box('matte', bandCol, tx + cxOff(t), y - 0.7, zB(t) + 0.35, bw, 1.4, 1.6);
          for (const sx of [-1, 1]) b.box('matte', bandCol, tx + cxOff(t) + sx * (halfW(t) + 0.15), y - 0.7, (zF(t) + zB(t)) / 2, 1.6, 1.4, zB(t) - zF(t) - 7.2);
        }
      }

      // ---- SkyPark: boat-shaped hull spanning x -155..+145 at y 197..213 (cantilevers ~55 m / 45 m)
      const st: [number, number, number, number][] = [
        // x, halfWidth, yBot, yTop
        [-155, 3.0, 204.5, 211.2], [-138, 9.5, 200.5, 212.0], [-112, 18.5, 198.2, 212.2],
        [-75, 23.0, 197.2, 212.2], [-30, 23.0, 197.0, 212.2], [20, 23.0, 197.0, 212.2],
        [75, 23.0, 197.2, 212.2], [112, 19.0, 198.4, 212.2], [132, 11.0, 200.6, 212.0], [145, 3.5, 204.0, 211.2],
      ];
      const ring = (i: number): V3[] => {
        const [x, w, yb, yt] = st[i], wb = Math.max(1.5, w - 2.8);
        return [[x, yt, -w], [x, yt, w], [x, yb, wb], [x, yb, -wb]];
      };
      // hull side half-width at a given height (side slopes inward from yTop to yBot)
      const sideZ = (k: number, y: number): number => {
        const [x, w, yb, yt] = st[k];
        void x;
        return w - ((yt - y) / (yt - yb)) * 2.8;
      };
      for (let i = 0; i < st.length - 1; i++) {
        const A = ring(i), B = ring(i + 1);
        // top deck, bottom, left (-Z, bay side), right (+Z)
        b.quad('matte', '#d6d9d6', A[0], B[0], B[1], A[1], [0, 1, 0]);
        b.quad('matte', '#b9bdba', A[3], A[2], B[2], B[3], [0, -1, 0]);
        b.quad('gloss', '#e4e6e2', A[0], A[3], B[3], B[0], [0, 0, -1]);
        b.quad('gloss', '#e4e6e2', A[1], B[1], B[2], A[2], [0, 0, 1]);
        // dark glazing / louver strip along both hull sides (leaves white hull above & below)
        if (i >= 1 && i <= st.length - 3) {
          const ya = st[i][3] - 2.2, yb2 = st[i][3] - 6.6, yc = st[i + 1][3] - 2.2, yd = st[i + 1][3] - 6.6;
          for (const side of [-1, 1]) {
            const p0: V3 = [st[i][0], ya, side * (sideZ(i, ya) + 0.08)];
            const p1: V3 = [st[i + 1][0], yc, side * (sideZ(i + 1, yc) + 0.08)];
            const p2: V3 = [st[i + 1][0], yd, side * (sideZ(i + 1, yd) + 0.08)];
            const p3: V3 = [st[i][0], yb2, side * (sideZ(i, yb2) + 0.08)];
            b.quad('gloss', '#2f4a5e', p0, p1, p2, p3, [0, 0, side]);
          }
        }
      }
      // roof gardens (green strips), infinity pool + glow, deck rim
      for (const [gx, gw] of [[-78, 38], [-22, 40], [40, 44], [86, 30]] as [number, number][]) {
        hquad(b, 'matte', '#4f8a52', gx, 212.26, -12.5, gw, 14.5);
        hquad(b, 'matte', '#3f7448', gx, 212.3, -12.5, gw * 0.72, 9.5);
      }
      // infinity pool along the bay-facing edge (local -Z)
      hquad(b, 'matte', '#e8ebe8', -6, 212.28, -17.6, 196, 1.0);
      hquad(b, 'gloss', '#2fc0de', -6, 212.32, -19.9, 190, 3.8);
      hquad(b, 'emissive', '#7fe8ff', -6, 212.36, -20.2, 178, 1.6);
      hquad(b, 'matte', '#e8ebe8', -6, 212.3, -21.9, 198, 0.85);
      // trees on the roof gardens + antennas
      for (const [tx, tz, tr] of [[-92, -10, 2.0], [-76, -14, 1.7], [-64, -8, 1.9], [-34, -13, 1.8], [-14, -9, 2.1], [22, -14, 1.9], [36, -8, 1.7], [52, -13, 2.0], [62, -9, 1.8], [82, -13, 1.7], [94, -9, 1.9]] as [number, number, number][]) {
        b.tube('matte', '#5a4634', [tx, 212.3, tz], [tx, 212.3 + tr * 1.3, tz], 0.16, 4);
        b.smoothSphere('matte', tz < -11 ? '#3f7d4a' : '#4a8a52', tx, 212.4 + tr * 1.4 + tr * 0.8, tz, tr, tr * 0.85, tr, 6, 3);
      }
      b.tube('metal', '#d9dbdc', [-44, 212.3, 4], [-44, 225, 4], 0.22, 4);
      b.tube('metal', '#d9dbdc', [48, 212.3, 2], [48, 223, 2], 0.2, 4);
      b.tube('metal', '#d9dbdc', [-128, 212.2, 0], [-128, 219, 0], 0.16, 4);
      // SkyPark signs (bay-facing hull side + inland side reuse the same design)
      const signStyleS: SignStyle = { bg: '#0f1f2b', bg2: '#09141c', fg: '#ffffff', accent: '#d9b25c', font: 'serif', sub: 'SINGAPORE', pattern: 'glow', border: true };
      b.box('matte', '#0d1a24', 0, 203.2, -23.25, 54, 5.8, 0.3);
      b.sign('MARINA BAY SANDS', 0, 206.1, -23.45, 52, 5.2, PI, signStyleS);
      b.box('matte', '#0d1a24', 0, 203.4, 23.25, 48, 5.2, 0.3);
      b.sign('MARINA BAY SANDS', 0, 206.0, 23.45, 46, 4.6, 0, signStyleS);

      // ---- waterfront podium, entrance canopy, promenade, palms and reflecting pools
      b.box('matte', '#c9c6bd', 0, 0, -16, 210, 11, 16); // z -24..-8
      b.box('matte', '#dedbd2', 0, 11, -15.5, 212, 0.7, 17);
      vquad(b, 'glass', '#283e50', 0, 5.4, -24.08, 196, 6.0, PI, 0);
      for (let k = -8; k <= 8; k++) b.box('matte', '#e3e1da', k * 11.5, 0, -24.25, 0.55, 10.8, 0.55);
      // entrance canopy + framed sign
      b.box('matte', '#e6e3da', 0, 7.6, -28.6, 56, 0.8, 9.2);
      hquad(b, 'glass', '#354a5b', 0, 8.42, -28.6, 52, 7.6);
      for (const sx of [-25, -12.5, 12.5, 25]) b.cyl('matte', '#d2cfc6', sx, -32.4, 0.42, 0.36, 0, 7.6, 6);
      b.box('matte', '#0d1a24', 0, 8.2, -24.3, 38, 3.8, 0.3);
      b.sign('MARINA BAY SANDS', 0, 10.1, -24.5, 36.4, 3.3, PI, signStyleS);
      // promenade + pools + palms
      hquad(b, 'matte', '#cfc9bb', 0, 0.04, -29.6, 236, 11.2);
      for (const sx of [-62, -20, 20, 62]) hquad(b, 'gloss', '#3a93ad', sx, 0.055, -29.6, 16, 4.6);
      for (const sx of [-84, -42, 0, 42, 84]) palm(b, sx, -31.4, 9.4, 0.2, 0.1, 1.1);
      for (const [lx, lz] of [[-88, -22], [-36, -34], [36, -34], [88, -22]] as [number, number][]) {
        b.tube('matte', '#2e3236', [lx, 0.04, lz], [lx, 4.6, lz], 0.09, 4);
        b.sphere('emissive', '#ffe0a0', lx, 4.85, lz, 0.26, 0.32, 0.26, 6, 3);
      }
    },
  },

  /* 25. Singapore Flyer — 165 m observation wheel, blue LED ring, 28 glass capsules, A-frame and terminal. */
  'singapore-flyer': {
    // registry yaw PI/2: local X = world -Z, local Z = world +X; wheel plane = local X-Y at z=0
    build(b) {
      const white = '#eef0f2', steel = '#d7dadd', blue = '#2f86d6', podGlass = '#3f90bb', lit = '#ffe1a0', dark = '#26323c';
      const CY = 90, R = 82.5;
      // ---- wheel rim (40 segments)
      const NR = 40;
      for (let i = 0; i < NR; i++) {
        const a0 = (i / NR) * TAU, a1 = ((i + 1) / NR) * TAU;
        b.tube('matte', i % 2 ? white : '#e3e6e8', [Math.cos(a0) * R, CY + Math.sin(a0) * R, 0], [Math.cos(a1) * R, CY + Math.sin(a1) * R, 0], 0.95, 4);
      }
      // blue LED accent ring (slightly larger radius, offset on the +Z side)
      const NL = 24;
      for (let i = 0; i < NL; i++) {
        const a0 = (i / NL) * TAU, a1 = ((i + 1) / NL) * TAU;
        b.tube('emissive', '#36b6ff', [Math.cos(a0) * (R + 1.1), CY + Math.sin(a0) * (R + 1.1), 1.05], [Math.cos(a1) * (R + 1.1), CY + Math.sin(a1) * (R + 1.1), 1.05], 0.36, 3);
      }
      // inner stiffening ring
      const NI = 20;
      for (let i = 0; i < NI; i++) {
        const a0 = (i / NI) * TAU, a1 = ((i + 1) / NI) * TAU;
        b.tube('metal', steel, [Math.cos(a0) * (R - 3.2), CY + Math.sin(a0) * (R - 3.2), 0], [Math.cos(a1) * (R - 3.2), CY + Math.sin(a1) * (R - 3.2), 0], 0.3, 3);
      }
      // hub + blue hub caps
      b.tube('metal', steel, [0, CY, -3.4], [0, CY, 3.4], 3.9, 10);
      vdisc(b, 'gloss', blue, 0, CY, 3.45, 2.6, 0, 0.02, 10);
      vdisc(b, 'gloss', blue, 0, CY, -3.45, 2.6, PI, 0.02, 10);
      // spokes + glass capsules + brackets (28 each)
      const NP = 28;
      for (let i = 0; i < NP; i++) {
        const a = (i / NP) * TAU + 0.08;
        const ca = Math.cos(a), sa = Math.sin(a);
        b.tube('metal', steel, [ca * 4.0, CY + sa * 4.0, 0], [ca * (R - 1.0), CY + sa * (R - 1.0), 0], 0.17, 3);
        // capsule hanging just inside the rim
        const px = ca * (R - 0.6), py = CY + sa * (R - 0.6);
        b.box('metal', steel, px, py - 0.95, 0, 0.34, 0.5, 0.9, 0);
        b.smoothSphere('glass', podGlass, px, py, 0, 1.55, 1.4, 1.5, 6, 4);
        // warm capsule interior hint
        b.smoothSphere('emissive', (i % 3 === 0) ? '#ffe0a0' : '#9fd4ee', px, py - 0.15, 0, 0.72, 0.55, 0.78, 5, 3);
      }
      // ---- A-frame support legs + backstays + footings
      for (const sz of [-4.6, 4.6]) {
        b.tube('matte', white, [0, CY - 1.5, sz * 0.8], [17, 0.4, sz * 1.18], 1.15, 6, 1.35);
        b.tube('matte', white, [0, CY - 1.5, sz * 0.8], [-17, 0.4, sz * 1.18], 1.15, 6, 1.35);
        b.tube('matte', steel, [-11.5, 28, sz * 1.1], [11.5, 28, sz * 1.1], 0.42, 5);
        b.tube('matte', steel, [-22.5, 0.4, sz * 1.42], [-4, CY - 6, sz * 0.5], 0.55, 5);
      }
      for (const sx of [-17.4, 17.4]) for (const sz of [-5.6, 5.6]) b.box('matte', '#bdbab2', sx, 0, sz, 4.2, 1.2, 3.6);
      for (const sx of [-2.2, 2.2]) b.box('matte', '#bdbab2', sx, 0, 0, 3.6, 1.0, 12);
      // loading platform under the wheel
      b.box('matte', '#d6d3ca', 0, 0.15, 0, 46, 1.5, 26);
      hquad(b, 'gloss', '#3f86b5', 0, 1.68, 0, 40, 2.4);
      // ---- 3-storey terminal building (local x = +44), glass + white + blue trim
      const TX = 44;
      b.box('matte', white, TX, 0, 0, 28, 10.6, 24);
      b.box('gloss', blue, TX, 10.6, 0, 29.0, 1.0, 25.0);
      b.box('matte', '#dde0e2', TX, 11.6, 0, 27.0, 1.1, 23.0);
      b.box('matte', '#9aa4aa', TX - 5, 12.7, 0, 10, 1.5, 8);
      // glazing grids: front/back + ends
      b.windows(TX, 5.0, 12.06, 25, 8.4, 9, 2, 0, { glass: '#2f5d7a', lit, litChance: 0.55, pad: 0.1, frame: '#e7ecef', offset: 0.06, seed: 251 });
      b.windows(TX, 5.0, -12.06, 25, 8.4, 9, 2, PI, { glass: '#2f5d7a', lit, litChance: 0.45, pad: 0.1, frame: '#e7ecef', offset: 0.06, seed: 252 });
      b.windows(TX + 14.06, 5.0, 0, 21, 8.4, 7, 2, HPI, { glass: '#2f5d7a', lit, litChance: 0.5, pad: 0.1, frame: '#e7ecef', offset: 0.06, seed: 253 });
      b.windows(TX - 14.06, 5.0, 0, 21, 8.4, 7, 2, -HPI, { glass: '#2f5d7a', lit, litChance: 0.5, pad: 0.1, frame: '#e7ecef', offset: 0.06, seed: 254 });
      // blue vertical fins on the long faces
      for (const lx of [-9, -3, 3, 9]) for (const sz of [-1, 1]) b.box('gloss', blue, TX + lx, 0.2, sz * 12.3, 0.55, 10.3, 0.4);
      // entrance canopy facing the promenade (local +Z)
      b.box('matte', white, TX, 4.4, 14.6, 15, 0.55, 5.2);
      b.box('gloss', blue, TX, 4.95, 17.0, 15.4, 0.3, 0.5);
      for (const lx of [-6.6, 6.6]) b.cyl('matte', white, TX + lx, 16.8, 0.3, 0.26, 0, 4.4, 6);
      // terminal signs front & back
      const signStyleF: SignStyle = { bg: '#0e2540', bg2: '#081a2e', fg: '#ffffff', accent: '#35b4f2', font: 'display', sub: 'OBSERVATION WHEEL · SINGAPORE', pattern: 'glow', border: true };
      for (const sz of [-1, 1]) {
        b.box('matte', '#0b1c2e', TX, 12.2, sz * 10.6, 24.4, 3.4, 0.35);
        b.sign('SINGAPORE FLYER', TX, 13.9, sz * 10.82, 23.4, 3.0, sz > 0 ? 0 : PI, signStyleF);
      }
      // promenade paving + flagpoles + small trees
      hquad(b, 'matte', '#cfc9bb', 30, 0.04, 24, 70, 16);
      for (const lx of [-24, -30, -36]) flag(b, 'sg', lx, 28.5, 0.04, 13, 3.4, 2.2, 0.4, '#e2e2de');
      void dark;
    },
  },
};

/** deterministic little hash used for shuttered-window glow variation. */
function rowSeedInt(wx: number, wy: number, side: number): number {
  return Math.abs(Math.round(wx * 3 + wy * 5 + side * 2)) % 4;
}

export const MODELS_B: LandmarkModelMap = {
  ...MODELS_TOKYO,
  ...MODELS_SYDNEY,
  ...MODELS_RIO,
  ...MODELS_ROME,
  ...MODELS_SINGAPORE,
};

export default MODELS_B;
