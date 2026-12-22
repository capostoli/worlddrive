import type { LandmarkBatch, LandmarkCtx, SignStyle, Mat, ColorIn, V2, V3 } from './kit';
import { TAU, radial } from './kit';
import type { LandmarkModelMap } from './index';

/* ================================================================
 *  models_a.ts — City group A
 *  New York · Paris · London · Reykjavik · Cape Town
 *
 *  All builders work in LOCAL metres relative to the landmark anchor:
 *  +X east, -Z north, +Z south (model "front" at yaw 0), +Y up.
 * ================================================================ */

/* ------------------------------ shared helpers ------------------------------ */

type P2 = [number, number];

/** Point in a facade-local frame: (u,v) in the facade plane, off = outward offset. rot=0 faces +Z, +PI/2 faces +X. */
function fpt(x: number, y: number, z: number, rot: number, u: number, v: number, off = 0): V3 {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [x + u * c + off * s, y + v, z - u * s + off * c];
}
function fhint(rot: number): V3 { return [Math.sin(rot), 0, Math.cos(rot)]; }

/** Filled convex polygon in a facade plane (fan triangulation). */
function fpoly(b: LandmarkBatch, mat: Mat, col: ColorIn, x: number, y: number, z: number, rot: number, pts: P2[], off = 0): void {
  if (pts.length < 3) return;
  const hint = fhint(rot);
  const p0 = fpt(x, y, z, rot, pts[0][0], pts[0][1], off);
  for (let i = 1; i + 1 < pts.length; i++) {
    b.tri(mat, col, p0, fpt(x, y, z, rot, pts[i][0], pts[i][1], off), fpt(x, y, z, rot, pts[i + 1][0], pts[i + 1][1], off), hint);
  }
}
function frect(b: LandmarkBatch, mat: Mat, col: ColorIn, x: number, y: number, z: number, rot: number, u0: number, v0: number, u1: number, v1: number, off = 0): void {
  fpoly(b, mat, col, x, y, z, rot, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], off);
}
function disc(b: LandmarkBatch, mat: Mat, col: ColorIn, x: number, y: number, z: number, rot: number, r: number, seg = 20, off = 0, ry = 1): void {
  const hint = fhint(rot);
  const c = fpt(x, y, z, rot, 0, 0, off);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
    b.tri(mat, col, c, fpt(x, y, z, rot, Math.cos(a0) * r, Math.sin(a0) * r * ry, off), fpt(x, y, z, rot, Math.cos(a1) * r, Math.sin(a1) * r * ry, off), hint);
  }
}
function annulus(b: LandmarkBatch, mat: Mat, col: ColorIn, x: number, y: number, z: number, rot: number, r0: number, r1: number, seg = 20, off = 0, a0 = 0, a1 = TAU): void {
  const hint = fhint(rot);
  const n = Math.max(3, seg | 0);
  for (let i = 0; i < n; i++) {
    const t0 = a0 + ((a1 - a0) * i) / n, t1 = a0 + ((a1 - a0) * (i + 1)) / n;
    b.quad(mat, col,
      fpt(x, y, z, rot, Math.cos(t0) * r0, Math.sin(t0) * r0, off), fpt(x, y, z, rot, Math.cos(t0) * r1, Math.sin(t0) * r1, off),
      fpt(x, y, z, rot, Math.cos(t1) * r1, Math.sin(t1) * r1, off), fpt(x, y, z, rot, Math.cos(t1) * r0, Math.sin(t1) * r0, off), hint);
  }
}

/** Flat horizontal rectangle / disc / ring (facing up) for paving, water and plazas. */
function flatRect(b: LandmarkBatch, mat: Mat, col: ColorIn, x: number, z: number, w: number, d: number, y: number, rot = 0): void {
  const c = Math.cos(rot), s = Math.sin(rot);
  const P = (u: number, v: number): V3 => [x + u * c + v * s, y, z - u * s + v * c];
  b.quad(mat, col, P(-w / 2, -d / 2), P(w / 2, -d / 2), P(w / 2, d / 2), P(-w / 2, d / 2), [0, 1, 0]);
}
function flatDisc(b: LandmarkBatch, mat: Mat, col: ColorIn, x: number, z: number, r: number, y: number, seg = 20): void {
  const c: V3 = [x, y, z];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
    b.tri(mat, col, c, [x + Math.cos(a0) * r, y, z + Math.sin(a0) * r], [x + Math.cos(a1) * r, y, z + Math.sin(a1) * r], [0, 1, 0]);
  }
}
function flatRing(b: LandmarkBatch, mat: Mat, col: ColorIn, x: number, z: number, r0: number, r1: number, y: number, seg = 20): void {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
    const P = (r: number, a: number): V3 => [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
    b.quad(mat, col, P(r0, a0), P(r1, a0), P(r1, a1), P(r0, a1), [0, 1, 0]);
  }
}

/** Outline of a round-arched or pointed-arch opening (origin at bottom centre). */
function archPts(w: number, h: number, pointed = false, seg = 8): P2[] {
  const hw = w / 2;
  if (pointed && h < hw * 1.65) pointed = false;
  if (h <= hw + 0.12) return [[-hw, 0], [hw, 0], [hw, h], [-hw, h]];
  const pts: P2[] = [[-hw, 0], [hw, 0]];
  if (!pointed) {
    const spring = h - hw;
    for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI; pts.push([Math.cos(a) * hw, spring + Math.sin(a) * hw]); }
  } else {
    const c = hw * 0.55, R = hw + c, hs = Math.sqrt(R * R - c * c), spring = h - hs;
    const amax = Math.atan2(hs, c), n = Math.max(3, Math.floor(seg / 2));
    for (let i = 0; i <= n; i++) { const a = (i / n) * amax; pts.push([-c + R * Math.cos(a), spring + R * Math.sin(a)]); }
    for (let i = n - 1; i >= 0; i--) { const a = (i / n) * amax; pts.push([c - R * Math.cos(a), spring + R * Math.sin(a)]); }
  }
  return pts;
}

/** Arched window on a facade with optional stone surround. */
function archWin(b: LandmarkBatch, x: number, y0: number, z: number, rot: number, w: number, h: number, col: ColorIn, mat: Mat = 'glass', off = 0.06, pointed = false, frame?: ColorIn, frameW = 0.3, seg = 8): void {
  if (frame) fpoly(b, 'matte', frame, x, y0 - frameW, z, rot, archPts(w + frameW * 2, h + frameW, pointed, seg), off - 0.025);
  fpoly(b, mat, col, x, y0, z, rot, archPts(w, h, pointed, seg), off);
}

/** Gothic lancet window: stone surround, coloured glass, mullions and a quatrefoil in the head. */
function gothicWin(b: LandmarkBatch, x: number, y0: number, z: number, rot: number, w: number, h: number, col: ColorIn, frame: ColorIn, mat: Mat = 'emissive', off = 0.06, mull = 2): void {
  archWin(b, x, y0, z, rot, w, h, col, mat, off, true, frame, 0.3, 8);
  for (let i = 0; i < mull; i++) {
    const u = -w / 2 + ((i + 0.5) / mull) * w;
    frect(b, 'matte', frame, x, y0, z, rot, u - 0.07, 0, u + 0.07, h * 0.7, off + 0.015);
  }
  frect(b, 'matte', frame, x, y0, z, rot, -w / 2, h * 0.64, w / 2, h * 0.64 + 0.16, off + 0.015);
  disc(b, 'matte', frame, x, y0 + h - w * 0.4, z, rot, Math.max(0.15, w * 0.17), 6, off + 0.015);
}

/** Rose window with stone tracery. */
function roseWin(b: LandmarkBatch, x: number, y: number, z: number, rot: number, r: number, stone: ColorIn, glassCol: ColorIn, off = 0.06, glassMat: Mat = 'emissive'): void {
  annulus(b, 'matte', stone, x, y, z, rot, r * 0.84, r * 1.16, 16, off - 0.02);
  disc(b, glassMat, glassCol, x, y, z, rot, r * 0.88, 16, off);
  annulus(b, 'matte', stone, x, y, z, rot, r * 0.82, r * 0.9, 16, off + 0.02);
  annulus(b, 'matte', stone, x, y, z, rot, r * 0.34, r * 0.42, 12, off + 0.02);
  disc(b, 'matte', stone, x, y, z, rot, r * 0.17, 8, off + 0.02);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU, ca = Math.cos(a), sa = Math.sin(a), px = -sa * r * 0.035, py = ca * r * 0.035;
    fpoly(b, 'matte', stone, x, y, z, rot, [
      [ca * r * 0.17 - px, sa * r * 0.17 - py], [ca * r * 0.17 + px, sa * r * 0.17 + py],
      [ca * r * 0.9 + px, sa * r * 0.9 + py], [ca * r * 0.9 - px, sa * r * 0.9 - py],
    ], off + 0.022);
  }
}

/** Clock face with rim, ticks and hands (angles clockwise from 12 o'clock). */
function clockFace(b: LandmarkBatch, x: number, y: number, z: number, rot: number, r: number, faceCol: ColorIn, rimCol: ColorIn, hourAng: number, minAng: number, off = 0.08, rimMat: Mat = 'metal'): void {
  annulus(b, rimMat, rimCol, x, y, z, rot, r * 0.86, r * 1.14, 20, off - 0.01);
  disc(b, 'emissive', faceCol, x, y, z, rot, r * 0.88, 20, off);
  annulus(b, 'matte', '#3a3226', x, y, z, rot, r * 0.8, r * 0.835, 14, off + 0.012);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU, dx = Math.cos(a), dy = Math.sin(a), px = -dy, py = dx;
    const wp = (i % 3 === 0) ? 0.085 : 0.042, r0 = r * 0.6, r1 = r * 0.79;
    fpoly(b, 'matte', '#2b2318', x, y, z, rot, [
      [dx * r0 + px * wp * r, dy * r0 + py * wp * r], [dx * r0 - px * wp * r, dy * r0 - py * wp * r],
      [dx * r1 - px * wp * r * 1.35, dy * r1 - py * wp * r * 1.35], [dx * r1 + px * wp * r * 1.35, dy * r1 + py * wp * r * 1.35],
    ], off + 0.014);
  }
  const hand = (ang: number, len: number, wd: number): void => {
    const dx = Math.sin(ang), dy = Math.cos(ang), px = dy * wd, py = -dx * wd;
    fpoly(b, 'matte', '#1d1812', x, y, z, rot, [
      [-px - dx * r * 0.12, -py - dy * r * 0.12], [px - dx * r * 0.12, py - dy * r * 0.12],
      [px * 0.45 + dx * len, py * 0.45 + dy * len], [-px * 0.45 + dx * len, -py * 0.45 + dy * len],
    ], off + 0.028);
  };
  hand(hourAng, r * 0.5, r * 0.062);
  hand(minAng, r * 0.76, r * 0.042);
  disc(b, 'matte', '#1d1812', x, y, z, rot, r * 0.075, 8, off + 0.034);
}

/** Warm-globe street lamp. */
function lampPost(b: LandmarkBatch, x: number, z: number, h = 5, y0 = 0, col: ColorIn = '#1b1e21', globe: ColorIn = '#ffdca6', r = 0.28): void {
  b.cyl('matte', '#26282b', x, z, r * 1.45, r * 0.95, y0, 0.45, 6);
  b.cyl('metal', col, x, z, r * 0.5, r * 0.34, y0 + 0.45, h - 0.5, 5);
  b.cyl('metal', col, x, z, r * 0.72, r * 0.36, y0 + h - 0.08, 0.22, 5, { cap: false });
  b.sphere('emissive', globe, x, y0 + h + r * 0.9, z, r, r * 1.18, r, 7, 5);
  b.cone('metal', col, x, z, r * 0.52, y0 + h + r * 1.95, r * 0.75, 5);
}

/** Framed billboard sign. With baseY the dark backing becomes a full-height slab/tower from baseY up. */
function billboard(b: LandmarkBatch, text: string, x: number, y: number, z: number, w: number, h: number, rot: number, style: SignStyle, frame: ColorIn = '#0f1216', baseY?: number): void {
  const nx = Math.sin(rot), nz = Math.cos(rot);
  if (baseY !== undefined) {
    b.box('matte', frame, x - nx * 0.64, baseY, z - nz * 0.64, w + 0.7, y + h / 2 + 0.32 - baseY, 1.24, rot);
  } else {
    b.box('matte', frame, x - nx * 0.29, y - h / 2 - 0.25, z - nz * 0.29, w + 0.5, h + 0.5, 0.5, rot);
  }
  b.sign(text, x, y, z, w, h, rot, style);
}

/** Stone balustrade run between two ground points. */
function balustrade(b: LandmarkBatch, x0: number, z0: number, x1: number, z1: number, y: number, h: number, spacing: number, col: ColorIn, w = 0.36, mat: Mat = 'matte'): void {
  const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
  if (len < 0.5) return;
  const rot = Math.atan2(dx, dz), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  b.box(mat, col, cx, y, cz, w * 1.25, 0.24, len, rot); // base rail
  b.box(mat, col, cx, y + h - 0.2, cz, w * 1.45, 0.24, len, rot); // top rail
  const n = Math.max(2, Math.round(len / spacing));
  for (let i = 0; i <= n; i++) {
    const t = i / n, px = x0 + dx * t, pz = z0 + dz * t;
    b.box(mat, col, px, y + 0.24, pz, w, h - 0.44, w * 0.9, rot);
  }
}

/** Multi-face windowed tower tier (box + window grids on 4 faces + cornice). */
function gridTier(b: LandmarkBatch, w: number, d: number, y0: number, h: number, wall: ColorIn, colsX: number, colsZ: number, rows: number, opts: { glass?: ColorIn; lit?: ColorIn; litChance?: number; pad?: number; capCol?: ColorIn; mx?: number; mz?: number; marginY?: number; style?: number } = {}): void {
  b.box('matte', wall, 0, y0, 0, w, h, d);
  const g = opts.glass ?? '#26313c', lit = opts.lit ?? '#ffdf9f', lc = opts.litChance ?? 0.22;
  const mx = opts.mx ?? 1.4, mz = opts.mz ?? 1.4, my = opts.marginY ?? 1.2;
  const cy = y0 + h / 2, pad = opts.pad ?? 0.24;
  const st = { glass: g, lit, litChance: lc, pad, offset: 0.05, wall, style: opts.style };
  b.windows(0, cy, d / 2, w - mx * 2, h - my * 2, colsX, rows, 0, st);
  b.windows(0, cy, -d / 2, w - mx * 2, h - my * 2, colsX, rows, Math.PI, st);
  b.windows(w / 2, cy, 0, d - mz * 2, h - my * 2, colsZ, rows, Math.PI / 2, st);
  b.windows(-w / 2, cy, 0, d - mz * 2, h - my * 2, colsZ, rows, -Math.PI / 2, st);
  if (opts.capCol) b.box('matte', opts.capCol, 0, y0 + h - 0.7, 0, w + 0.9, 0.7, d + 0.9);
}

/** Axis-aligned reclining lion statue (fx,fz = facing axis: (0,1),(0,-1),(1,0),(-1,0)). */
function lionStatue(b: LandmarkBatch, x: number, y: number, z: number, fx: number, fz: number, col: ColorIn, mat: Mat = 'matte', s = 1, dark?: ColorIn): void {
  const sx = fz !== 0 ? 1 : 0, sz = fx !== 0 ? 1 : 0;
  const P = (side: number, fwd: number, up: number): V3 => [x + (side * sx + fwd * fx) * s, y + up * s, z + (side * sz + fwd * fz) * s];
  const R = (rw: number, rl: number): [number, number] => (fz !== 0 ? [rw * s, rl * s] : [rl * s, rw * s]);
  const man = dark ?? col;
  let [ax, az] = R(0.95, 1.9); let c = P(0, -0.3, 1.12);
  b.smoothSphere(mat, col, c[0], c[1], c[2], ax, 0.9 * s, az, 8, 5);
  [ax, az] = R(0.85, 0.92); c = P(0, 0.95, 1.5);
  b.smoothSphere(mat, col, c[0], c[1], c[2], ax, 0.95 * s, az, 8, 5);
  [ax, az] = R(0.84, 0.66); c = P(0, 1.14, 2.2);
  b.smoothSphere(mat, man, c[0], c[1], c[2], ax, 0.88 * s, az, 8, 4);
  [ax, az] = R(0.52, 0.58); c = P(0, 1.46, 2.52);
  b.smoothSphere(mat, col, c[0], c[1], c[2], ax, 0.54 * s, az, 8, 5);
  for (const side of [-0.46, 0.46]) {
    const a = P(side, 1.62, 1.38), a2 = P(side * 0.92, 1.42, 0.5), a3 = P(side * 0.92, 1.85, 0.3);
    b.tube(mat, col, a, a2, 0.27 * s, 5);
    b.tube(mat, col, a2, a3, 0.23 * s, 5);
    [ax, az] = R(0.52, 0.85); c = P(side * 1.02, -1.0, 0.78);
    b.smoothSphere(mat, col, c[0], c[1], c[2], ax, 0.8 * s, az, 7, 4);
  }
  const t0 = P(0.3, -2.1, 0.4), t1 = P(1.0, -1.95, 0.28), t2 = P(1.0, -1.1, 0.26);
  b.tube(mat, col, t0, t1, 0.09 * s, 4);
  b.tube(mat, col, t1, t2, 0.08 * s, 4);
}

/* ================================================================
 *  NEW YORK
 * ================================================================ */

// --- Times Square billboard artwork (14 unique LED designs, reused across the canyon) ---
const S_TSQ: SignStyle = { bg: '#070b1c', bg2: '#1a2450', fg: '#ffffff', accent: '#ffcc33', pattern: 'stripes', font: 'display' };
const S_BWAY: SignStyle = { bg: '#c4006e', bg2: '#5a009e', fg: '#ffffff', accent: '#ffd1f0', pattern: 'glow', font: 'display' };
const S_NYC: SignStyle = { bg: '#003b8e', bg2: '#00a6ff', fg: '#ffffff', accent: '#ffe14d', pattern: 'city', font: 'display' };
const S_LION: SignStyle = { bg: '#ffb400', bg2: '#ff5a00', fg: '#1a0a00', accent: '#fff3b0', pattern: 'sunburst', font: 'display' };
const S_WICKED: SignStyle = { bg: '#0b6e3f', bg2: '#0aa06a', fg: '#ffffff', accent: '#d9ffe8', pattern: 'glow', font: 'display' };
const S_HAM: SignStyle = { bg: '#1a130c', bg2: '#3a2a14', fg: '#ffd35a', accent: '#ffd35a', pattern: 'glow', font: 'serif' };
const S_COKE: SignStyle = { bg: '#d4001a', bg2: '#8c0010', fg: '#ffffff', accent: '#ffd9d9', pattern: 'waves', font: 'sans', italic: true };
const S_SAM: SignStyle = { bg: '#0a1e6e', bg2: '#1763ff', fg: '#ffffff', accent: '#7fb4ff', pattern: 'dots', font: 'sans' };
const S_MM: SignStyle = { bg: '#ffcf00', bg2: '#ff8a00', fg: '#7a1200', accent: '#fff6d0', pattern: 'dots', font: 'display' };
const S_NDQ: SignStyle = { bg: '#00a896', bg2: '#005b8f', fg: '#ffffff', accent: '#c9fff5', pattern: 'waves', font: 'display' };
const S_SONY: SignStyle = { bg: '#0c0d10', bg2: '#1c2026', fg: '#ff2b2b', accent: '#ff2b2b', pattern: 'grid', font: 'display' };
const S_MARQ: SignStyle = { bg: '#160a2e', bg2: '#3a105e', fg: '#ffd84a', accent: '#ff4fd8', pattern: 'glow', font: 'display' };
const S_TKTS: SignStyle = { bg: '#d40f1a', bg2: '#8f0710', fg: '#ffffff', accent: '#ffb3b3', pattern: 'glow', font: 'display' };
const S_OTS: SignStyle = { bg: '#06080f', bg2: '#101a33', fg: '#ffffff', accent: '#3fd0ff', pattern: 'grid', font: 'display' };

interface BB { t: string; s: SignStyle; w: number; h: number; y: number }

function buildTimesSquare(b: LandmarkBatch): void {
  const DARK = '#11141a';
  /* --- plaza paving & sidewalks --- */
  flatRect(b, 'matte', '#8a8680', 2, -6, 30, 36, 0.04); // central bowtie plaza apron
  flatRect(b, 'matte', '#7d7974', 21, -44, 23, 46, 0.04); // Duffy Square
  flatRect(b, 'matte', '#8f4d46', 20.8, -64, 9.4, 22, 0.055); // red TKTS terrace
  flatRect(b, 'matte', '#a3917f', 20.8, -64, 1.0, 22, 0.06);
  flatRect(b, 'matte', '#7b7873', 17.0, -72, 1.4, 90, 0.05); // sidewalk strips along the canyon walls
  flatRect(b, 'matte', '#7b7873', 31.8, -24, 1.6, 74, 0.05);
  flatRect(b, 'matte', '#7b7873', -16.8, 4, 1.5, 78, 0.05);
  flatRect(b, 'matte', '#7b7873', 1.9, 38, 1.5, 44, 0.05);

  /* --- TKTS red steps at Duffy Square (facing south, +Z) --- */
  {
    const cx = 20.8, w = 8.8, zFront = -65.6, rise = 0.42, tread = 1.0, n = 10;
    for (let i = 0; i < n; i++) {
      const top = (i + 1) * rise, zf = zFront - i * tread;
      b.box('gloss', '#c81f2c', cx, 0, zf - 0.56, w, top, 1.12);
      // glowing step nosing
      b.box('emissive', '#a0121a', cx, top - 0.03, zf - 0.03, w, 0.07, 0.1);
    }
    b.box('gloss', '#c01c29', cx, 0, -80.2, w, 4.2, 9.4); // top platform
    b.box('matte', '#8b8781', cx - w / 2 - 0.35, 0, -70.6, 0.7, 5.6, 10.4);
    b.box('matte', '#8b8781', cx + w / 2 + 0.35, 0, -70.6, 0.7, 5.6, 10.4);
    // rear wall with planter strip
    b.box('gloss', '#a91a25', cx, 0, -84.6, w + 1.4, 6.4, 0.5);
    b.box('matte', '#2c2f33', cx, 6.4, -84.6, w + 1.6, 0.35, 0.7);
    // TKTS front sign
    billboard(b, 'TKTS', cx, 2.35, -65.3, 6.8, 3.5, 0, S_TKTS, '#5a0a10');
    // rooftop TKTS sign on two posts
    b.box('metal', '#23262b', cx - 2.6, 4.2, -80.2, 0.32, 2.6, 0.32);
    b.box('metal', '#23262b', cx + 2.6, 4.2, -80.2, 0.32, 2.6, 0.32);
    billboard(b, 'TKTS', cx, 9.1, -80.2, 7.2, 3.7, 0, S_TKTS, '#3a070c');
  }

  // The canyon screens follow actual street edges in CityScene.buildBuildings.

  /* --- One Times Square style slender tower (stacked screens + NYE ball) --- */
  {
    const tx = 10.5, tz = 21.8, tw = 8.6, td = 8.6, th = 86;
    b.box('matte', '#262b33', tx, 0, tz, tw, th, td);
    b.box('metal', '#8f959d', tx, th, tz, tw + 0.5, 0.8, td + 0.5);
    b.box('metal', '#5d636b', tx, th - 4.5, tz, tw + 0.3, 0.35, td + 0.3);
    // vertical frame rails
    for (const s of [-1, 1]) {
      b.box('metal', '#7d848c', tx + s * (tw / 2 + 0.08), 25, tz - td / 2 + 0.1, 0.3, 58, 0.3);
      b.box('metal', '#7d848c', tx + s * (tw / 2 + 0.08), 25, tz + td / 2 - 0.1, 0.3, 58, 0.3);
    }
    // north face (-Z, facing the plaza)
    const zn = tz - td / 2;
    const north: [string, SignStyle, number, number, number][] = [
      ['ONE TIMES\nSQUARE', S_OTS, 7.4, 3.7, 66.5],
      ['TIMES\nSQUARE', S_TSQ, 7.4, 3.4, 58.6],
      ['M&M\'S\nWORLD', S_MM, 7.4, 5.2, 51.8],
      ['WICKED', S_WICKED, 7.4, 2.0, 47.4],
      ['BROADWAY\nLIVE', S_BWAY, 7.4, 4.15, 42.8],
      ['THE LION\nKING', S_LION, 7.4, 4.15, 37.5],
      ['NEW YORK\nCITY', S_NYC, 7.4, 3.2, 32.7],
      ['NASDAQ', S_NDQ, 7.4, 2.6, 29.2],
    ];
    for (const [t, s, w, h, y] of north) billboard(b, t, tx, y, zn - 0.06, w, h, Math.PI, s, DARK);
    // west face (-X, facing Broadway)
    const xw = tx - tw / 2;
    const west: [string, SignStyle, number, number, number][] = [
      ['ONE TIMES\nSQUARE', S_OTS, 7.4, 3.7, 66.5],
      ['BROADWAY\nTHEATRE', S_MARQ, 7.4, 3.35, 58.8],
      ['SONY', S_SONY, 7.4, 3.0, 53.6],
      ['M&M\'S\nWORLD', S_MM, 7.4, 5.2, 47.4],
      ['COCA-\nCOLA', S_COKE, 7.4, 5.2, 41.4],
      ['HAMILTON', S_HAM, 7.4, 1.62, 37.1],
      ['SAMSUNG', S_SAM, 7.4, 1.75, 33.4],
      ['NASDAQ', S_NDQ, 7.4, 2.6, 29.6],
    ];
    for (const [t, s, w, h, y] of west) billboard(b, t, xw - 0.06, y, tz, w, h, -Math.PI / 2, s, DARK);
    // south face (+Z, facing 42nd St)
    const zs = tz + td / 2;
    const south: [string, SignStyle, number, number, number][] = [
      ['THE LION\nKING', S_LION, 7.4, 4.15, 40.5],
      ['NEW YORK\nCITY', S_NYC, 7.4, 3.2, 35.6],
      ['COCA-\nCOLA', S_COKE, 7.4, 5.2, 30.5],
    ];
    for (const [t, s, w, h, y] of south) billboard(b, t, tx, y, zs + 0.06, w, h, 0, s, DARK);
    const xe = tx + tw / 2;
    billboard(b, 'BROADWAY\nLIVE', xe + 0.06, 31, tz, 7.4, 4.15, Math.PI / 2, S_BWAY, DARK);
    billboard(b, 'NASDAQ', xe + 0.06, 41, tz, 7.4, 2.6, Math.PI / 2, S_NDQ, DARK);
    // NYE ball pole and glowing ball
    b.cyl('metal', '#c9ced4', tx, tz, 0.42, 0.22, th + 0.6, 13.5, 6);
    b.box('metal', '#9aa1a9', tx, th + 2.2, tz, 2.4, 0.25, 0.25);
    b.smoothSphere('emissive', '#8fb8dc', tx, th + 10.2, tz, 2.35, 2.35, 2.35, 12, 8);
    b.sphere('metal', '#dfe4ea', tx, th + 12.9, tz, 0.5, 0.5, 0.5, 6, 4);
  }

  /* --- Freestanding LED "spectacular" corner tower on the south-west plaza edge --- */
  {
    const cx = -16.5, cz = 57.5, s = 6.0, hgt = 24.6;
    b.box('gloss', '#15181d', cx, 0, cz, s, hgt, s);
    b.box('metal', '#3c4148', cx, hgt, cz, s + 0.4, 0.4, s + 0.4);
    const fz = cz + s / 2;
    const front: [string, SignStyle, number, number, number][] = [
      ['COCA-\nCOLA', S_COKE, 5.3, 3.7, 21.7],
      ['THE LION\nKING', S_LION, 5.3, 2.95, 17.8],
      ['NEW YORK\nCITY', S_NYC, 5.3, 2.3, 14.6],
      ['WICKED', S_WICKED, 5.3, 1.45, 12.0],
      ['SONY', S_SONY, 5.3, 1.9, 9.6],
    ];
    for (const [t, st, w, h, y] of front) billboard(b, t, cx, y, fz + 0.05, w, h, 0, st, DARK);
    const fx = cx + s / 2;
    const side: [string, SignStyle, number, number, number][] = [
      ['M&M\'S\nWORLD', S_MM, 5.3, 3.7, 21.7],
      ['BROADWAY\nTHEATRE', S_MARQ, 5.3, 2.4, 18.1],
      ['NASDAQ', S_NDQ, 5.3, 1.9, 15.4],
      ['SAMSUNG', S_SAM, 5.3, 1.25, 13.1],
      ['BROADWAY\nLIVE', S_BWAY, 5.3, 3.0, 8.6],
    ];
    for (const [t, st, w, h, y] of side) billboard(b, t, fx + 0.05, y, cz, w, h, Math.PI / 2, st, DARK);
    const bz = cz - s / 2;
    billboard(b, 'NEW YORK\nCITY', cx, 21.5, bz - 0.05, 5.3, 2.3, Math.PI, S_NYC, DARK);
    billboard(b, 'HAMILTON', cx, 18.0, bz - 0.05, 5.3, 1.16, Math.PI, S_HAM, DARK);
    billboard(b, 'THE LION\nKING', cx, 13.0, bz - 0.05, 5.3, 2.95, Math.PI, S_LION, DARK);
  }

  /* --- TIMES SQUARE gateway at the south entrance to the plaza pocket --- */
  {
    const gz = 12.4, px1 = 4.1, px2 = 31.3;
    for (const px of [px1, px2]) {
      b.box('gloss', '#1a1e25', px, 0, gz, 1.25, 20.0, 1.25);
      b.box('metal', '#5d646d', px, 19.9, gz, 1.6, 0.5, 1.6);
      b.box('metal', '#5d646d', px, 0, gz, 1.7, 0.9, 1.7);
    }
    b.box('gloss', '#191d24', 17.7, 17.5, gz, px2 - px1 - 1.2, 2.3, 1.5);
    b.box('gloss', '#151920', 17.7, 12.9, gz, 10.9, 5.0, 1.5);
    // side lattice beams
    b.box('metal', '#4a515a', 11.0, 15.6, gz, 5.2, 0.5, 0.5);
    b.box('metal', '#4a515a', 24.4, 15.6, gz, 5.2, 0.5, 0.5);
    b.sign('TIMES\nSQUARE', 17.7, 15.4, gz - 0.82, 9.8, 4.5, Math.PI, S_TSQ);
    b.sign('TIMES\nSQUARE', 17.7, 15.4, gz + 0.82, 9.8, 4.5, 0, S_TSQ);
    b.sphere('emissive', '#ffe6a8', 17.7, 20.3, gz, 0.42, 0.42, 0.42, 6, 4);
  }
}

/* ------------------------------ Grand Central Terminal ------------------------------ */
function buildGrandCentral(b: LandmarkBatch): void {
  const STONE = '#d9cbab', STONE_L = '#e5d8ba', STONE_D = '#c3b391', TRIM = '#e9ddc2';
  // rear concourse block + oxidized copper roof
  b.box('matte', STONE_D, 0, 0, -14.5, 82, 27.5, 25, 0);
  b.hipRoof('matte', '#5f9e8a', 0, 27.5, -14.5, 84, 8.4, 26, 0, 0.72);
  b.box('matte', '#4f8a76', 0, 35.6, -14.5, 30, 1.1, 2.2);
  // copper ridge cresting
  b.box('metal', '#8fbfae', 0, 36.6, -14.5, 56, 0.35, 0.5);
  // little copper dormers on the roof
  for (const dx of [-28, 28]) {
    b.box('matte', '#d2c4a4', dx, 29.2, -8.5, 3.2, 2.2, 3.0);
    b.hipRoof('matte', '#5b9884', dx, 31.4, -8.5, 3.6, 1.2, 3.4, 0, 0.3);
  }
  // main street facade mass
  b.box('matte', STONE, 0, 0, 11, 95, 27.2, 28);
  // rusticated ground base
  b.box('matte', STONE_D, 0, 0, 11.2, 95.8, 5.0, 28.4);
  for (const y of [1.7, 3.4]) b.box('matte', '#b3a382', 0, y, 11.4, 96.0, 0.16, 28.6);
  // main cornice & attic storey (arch wall front is at z=26.55, top y=28.2)
  b.box('matte', STONE_D, 0, 27.65, 11.2, 97.2, 0.55, 31.6);
  b.box('matte', TRIM, 0, 28.2, 11.2, 98.0, 1.4, 32.0);
  b.box('matte', STONE_L, 0, 29.6, 11.8, 93.0, 5.8, 28.6);
  // balustrade along the attic top
  balustrade(b, -46.5, 25.8, -11.8, 25.8, 35.4, 1.5, 2.3, TRIM, 0.34);
  balustrade(b, 11.8, 25.8, 46.5, 25.8, 35.4, 1.5, 2.3, TRIM, 0.34);
  balustrade(b, -46.5, -2.2, -46.5, 25.8, 35.4, 1.5, 2.3, TRIM, 0.34);
  balustrade(b, 46.5, -2.2, 46.5, 25.8, 35.4, 1.5, 2.3, TRIM, 0.34);
  // attic pilasters (front)
  for (let i = -5; i <= 5; i++) {
    if (Math.abs(i) <= 1) continue;
    b.box('matte', TRIM, i * 7.6, 29.9, 26.25, 1.3, 5.4, 0.5);
  }

  /* --- three colossal arched windows --- */
  const archCx = [-24.5, 0, 24.5], span = 13.4, wallH = 28.2, archD = 2.4, zA = 25.35;
  for (const cx of archCx) {
    b.archWall('matte', STONE, cx, 0, zA, span, wallH, archD, 0, { side: 3.78, top: 4.4 });
    // recessed window wall (block face at z=25) : lower grid + arched glass head
    const zg = 25.04;
    b.windows(cx, 8.6, 25.0, 12.2, 16.4, 5, 5, 0, { glass: '#26333f', lit: '#ffdca0', litChance: 0.42, frame: '#9d8f73', pad: 0.14, offset: 0.05, seed: 77 + cx });
    // arched head glass & fan tracery
    disc(b, 'glass', '#2a3947', cx, 16.9, 25.0, 0, 6.55, 16, 0.07, 1.0);
    annulus(b, 'matte', '#9d8f73', cx, 16.9, 25.0, 0, 5.95, 6.5, 16, 0.09, 0, Math.PI);
    disc(b, 'emissive', '#7a6136', cx, 16.9, 25.0, 0, 1.1, 10, 0.09);
    frect(b, 'matte', '#9d8f73', cx, 16.9, 25.0, 0, -0.13, 0.0, 0.13, 6.55, 0.1);
    for (let i = 1; i < 6; i++) {
      const a = (i / 6) * Math.PI;
      // fan spoke
      const ca = Math.cos(a), sa = Math.sin(a), px = -sa * 0.14, py = ca * 0.14;
      b.quad('matte', '#9d8f73',
        fpt(cx, 16.9, 25.0, 0, px * 0.5, py * 0.5, 0.1), fpt(cx, 16.9, 25.0, 0, -px * 0.5, -py * 0.5, 0.1),
        fpt(cx, 16.9, 25.0, 0, ca * 6.5 - px, sa * 6.5 - py, 0.1), fpt(cx, 16.9, 25.0, 0, ca * 6.5 + px, sa * 6.5 + py, 0.1), fhint(0));
    }
    // keystone + archivolt trim
    b.box('matte', TRIM, cx, 24.0, 26.5, 1.5, 2.3, 0.5);
    annulus(b, 'matte', TRIM, cx, 16.9, zA + archD / 2 - 0.02, 0, 6.62, 7.25, 12, 0.05, 0.05, Math.PI - 0.05);
    // bronze doors & warm transom light at the bottom of each arch
    b.box('matte', '#3a3427', cx, 0.2, 25.12, 9.6, 0.55, 0.45);
    b.box('gloss', '#2c2a22', cx - 2.6, 0.75, 25.08, 3.3, 4.4, 0.3);
    b.box('gloss', '#2c2a22', cx + 2.6, 0.75, 25.08, 3.3, 4.4, 0.3);
    b.box('glass', '#3a3226', cx, 5.1, 25.08, 9.4, 0.7, 0.3);
  }
  // paired colossal pilasters between arches (proud of the arch wall front)
  for (const px of [-12.2, 12.2]) {
    for (const off of [-1.15, 1.15]) {
      b.cyl('matte', TRIM, px + off, 26.25, 0.8, 0.72, 1.6, 24.7, 14, { cap: false });
      b.box('matte', STONE_L, px + off, 26.6, 26.3, 1.95, 1.15, 1.1);
      b.box('matte', STONE_D, px + off, 0, 26.25, 1.85, 1.6, 1.2);
    }
  }
  // outer corner pavilions with tall windows
  for (const s of [-1, 1]) {
    const cx = s * 41.1;
    b.box('matte', STONE_L, cx, 0, 25.9, 11.2, 28.2, 2.2);
    b.box('matte', STONE_D, cx, 0, 26.2, 11.7, 5.2, 2.4);
    b.box('matte', TRIM, cx, 25.2, 26.6, 12.2, 1.4, 2.9);
    for (const wy of [8.0, 14.8]) {
      b.windows(cx, wy, 27.0, 6.8, 5.4, 2, 1, 0, { glass: '#273440', lit: '#ffdca0', litChance: 0.35, frame: '#b7a785', pad: 0.12, offset: 0.03 });
    }
    // giant engaged pilasters on corner pavilions
    for (const ox of [-4.6, 0, 4.6]) b.box('matte', TRIM, cx + ox, 5.4, 27.15, 1.2, 19.6, 0.45);
    // cornice-top urns / finials
    for (const ox of [-5, 5]) {
      b.cyl('matte', TRIM, cx + ox, 28.2, 0.5, 0.25, 28.9, 1.0, 6);
      b.sphere('matte', TRIM, cx + ox, 30.2, 26.4, 0.48, 0.55, 0.48, 7, 4);
    }
  }
  // side facade windows (along the avenue)
  b.windows(-47.56, 16.0, 8.0, 30.0, 14.5, 7, 3, -Math.PI / 2, { glass: '#273440', lit: '#ffdca0', litChance: 0.3, frame: '#b7a785', pad: 0.14, offset: 0.04 });
  b.windows(47.56, 16.0, 8.0, 30.0, 14.5, 7, 3, Math.PI / 2, { glass: '#273440', lit: '#ffdca0', litChance: 0.3, frame: '#b7a785', pad: 0.14, offset: 0.04 });
  b.windows(0, 16.0, -27.06, 30.0, 14.0, 7, 3, Math.PI, { glass: '#273440', lit: '#ffdca0', litChance: 0.3, frame: '#b7a785', pad: 0.14, offset: 0.04 });

  /* --- central attic pavilion with plaque, clock and sculptural group --- */
  b.box('matte', STONE_L, 0, 29.6, 11.6, 23.6, 12.4, 29.6); // z -3.2..26.4, y 29.6..42.0
  b.box('matte', STONE_D, 0, 29.9, 11.6, 24.2, 0.5, 30.0);
  b.box('matte', TRIM, 0, 41.6, 11.6, 25.2, 1.1, 30.8);
  // stepped crowning block behind the sculpture
  b.box('matte', STONE_L, 0, 42.7, 8.5, 14.0, 3.2, 15.0);
  b.box('matte', TRIM, 0, 45.9, 8.5, 15.0, 0.7, 16.0);
  // name plaque
  billboard(b, 'GRAND CENTRAL\nTERMINAL', 0, 33.75, 26.62, 13.6, 7.2, 0, { bg: '#d5c7a7', bg2: '#c9ba98', fg: '#463a25', accent: '#a89366', font: 'serif', border: true }, '#8e7e5f');
  // clock
  clockFace(b, 0, 39.45, 26.46, 0, 1.8, '#ddd2b4', '#c9a24a', (10 / 12) * TAU, (10 / 60) * TAU, 0.06, 'metal');
  // sculptural group: pedestal + winged Mercury flanked by two figures
  b.box('matte', TRIM, 0, 42.7, 25.6, 7.0, 0.95, 3.6);
  const SC = '#c7b998';
  // Mercury
  b.cyl('matte', SC, 0, 25.6, 0.72, 0.48, 43.65, 3.1, 8);
  b.sphere('matte', SC, 0, 47.2, 25.6, 0.48, 0.52, 0.48, 8, 5);
  b.tube('matte', SC, [0.32, 46.3, 25.6], [1.7, 49.25, 25.6], 0.19, 5, 0.13); // raised arm
  b.tube('matte', SC, [-0.3, 46.15, 25.6], [-1.2, 44.25, 25.6], 0.19, 5, 0.14);
  // wings
  fpoly(b, 'matte', SC, 0, 46.3, 25.32, 0, [[-0.3, 0], [0.3, 0], [-1.7, 4.1], [-2.7, 3.6]]);
  fpoly(b, 'matte', SC, 0, 46.3, 25.32, 0, [[-0.3, 0], [0.3, 0], [1.7, 4.1], [2.7, 3.6]]);
  // flanking reclining figures
  for (const s of [-1, 1]) {
    b.box('matte', SC, s * 3.3, 43.65, 25.6, 3.5, 1.0, 2.0);
    b.sphere('matte', SC, s * 3.3, 45.05, 25.7, 1.35, 1.0, 0.95, 8, 5);
    b.sphere('matte', SC, s * 2.4, 45.95, 25.8, 0.52, 0.56, 0.52, 7, 4);
    b.tube('matte', SC, [s * 4.0, 44.95, 25.7], [s * 5.2, 45.75, 25.7], 0.3, 5, 0.2);
  }

  /* --- flagpoles with flags on the attic --- */
  const flagCols = ['#b22234', '#f2ede4', '#b22234', '#f2ede4', '#b22234'];
  for (const px of [-30, 30, -16.5, 16.5]) {
    b.cyl('metal', '#d8d2c2', px, 25.8, 0.17, 0.1, 35.3, 11.4, 5);
    b.sphere('metal', '#d9b35a', px, 46.85, 25.8, 0.22, 0.22, 0.22, 6, 4);
    for (let ci = 0; ci < 5; ci++) {
      // 5 stripes (red / white alternating) = simplified Stars & Stripes
      frect(b, 'gloss', flagCols[ci], px, 42.55 + ci * 0.55, 26.0, 0, 0.17, 0, 3.95, 0.5, 0);
    }
    // blue canton with white star dots
    frect(b, 'gloss', '#3c3b6e', px, 44.05, 26.03, 0, 0.17, 0, 1.75, 1.25, 0);
    for (const [sx, sy] of [[0.55, 1.0], [1.0, 1.0], [1.4, 1.0], [0.78, 0.62], [1.22, 0.62], [0.55, 0.25], [1.0, 0.25], [1.4, 0.25]] as [number, number][]) {
      frect(b, 'gloss', '#f2ede4', px, 44.05 + sy, 26.05, 0, 0.17 + sx - 0.08, -0.07, 0.17 + sx + 0.08, 0.07, 0);
    }
  }

  /* --- steps & sidewalk apron --- */
  b.box('matte', '#c9c1b0', 0, 0, 27.4, 78, 0.12, 6.2);
  for (let i = 0; i < 3; i++) b.box('matte', '#cfc7b6', 0, 0, 26.9 + i * 0.7 + 0.3, 72 - i * 6, 0.14 + (2 - i) * 0.12, 0.8 + (2 - i) * 0.35);
  lampPost(b, -36, 29.6, 4.6); lampPost(b, 36, 29.6, 4.6); lampPost(b, -12, 29.8, 4.6); lampPost(b, 12, 29.8, 4.6);
}

/* ------------------------------ Empire State Building ------------------------------ */
function buildEmpireState(b: LandmarkBatch): void {
  const WALL = ['#c8c2b2', '#c6c0b0', '#cbc5b5', '#cfc9ba', '#d3cdbe', '#d7d1c3'];
  const TRIM = '#ddd7c9', METAL = '#8f959d', GLASS = '#27323d';
  // ---- Base podium: 125 x 25 x 60 ----
  b.box('matte', WALL[0], 0, 0, 0, 125, 25, 60);
  b.box('matte', '#d4cec0', 0, 22.9, 0, 126.2, 1.2, 61.2);
  b.box('matte', '#b7b1a2', 0, 0, 0, 126.0, 1.2, 61.0);
  for (const y of [6.6, 12.8, 19.0]) b.box('matte', '#b2ac9d', 0, y, 0, 126.1, 0.5, 61.1);
  // storefront glass and mezzanine window bands
  b.windows(-33, 3.2, 30.05, 46, 4.6, 12, 1, 0, { glass: '#222d37', lit: '#ffdca0', litChance: 0.45, pad: 0.1, offset: 0.04, seed: 11 });
  b.windows(33, 3.2, 30.05, 46, 4.6, 12, 1, 0, { glass: '#222d37', lit: '#ffdca0', litChance: 0.45, pad: 0.1, offset: 0.04, seed: 12 });
  b.windows(0, 13.8, 30.05, 118, 12.0, 34, 3, 0, { glass: GLASS, lit: '#ffe1a8', litChance: 0.3, pad: 0.24, offset: 0.04, seed: 5, wall: WALL[0] });
  b.windows(0, 13.8, -30.05, 118, 12.0, 34, 3, Math.PI, { glass: GLASS, lit: '#ffe1a8', litChance: 0.3, pad: 0.24, offset: 0.04, seed: 6, wall: WALL[0] });
  b.windows(62.55, 13.6, 0, 54, 12.4, 16, 3, Math.PI / 2, { glass: GLASS, lit: '#ffe1a8', litChance: 0.28, pad: 0.24, offset: 0.04, seed: 7, wall: WALL[0] });
  b.windows(-62.55, 13.6, 0, 54, 12.4, 16, 3, -Math.PI / 2, { glass: GLASS, lit: '#ffe1a8', litChance: 0.28, pad: 0.24, offset: 0.04, seed: 8, wall: WALL[0] });
  // proud vertical piers on the 34th St front
  for (let i = -6; i <= 6; i++) {
    if (Math.abs(i) <= 2) continue;
    b.box('matte', '#cfc9bb', i * 8.6, 1.2, 30.12, 1.3, 21.5, 0.35);
  }
  // ---- main entrance on 34th St (+Z) : stepped portal, bronze doors, canopy, name sign ----
  b.box('matte', '#b9b3a4', 0, 0, 30.3, 30, 21.6, 1.2);
  b.box('matte', '#cfc9bc', 0, 21.4, 30.45, 32, 1.3, 1.6);
  b.box('matte', '#dcd6c8', 0, 17.2, 30.55, 25, 1.1, 1.7);
  // three tall bronze-and-glass portals
  for (const px of [-8.6, 0, 8.6]) {
    b.box('matte', '#6f6a60', px, 0, 30.62, 6.0, 15.4, 0.5);
    b.box('glass', '#1e2830', px, 0.4, 30.9, 4.6, 13.6, 0.25);
    b.box('glass', '#3a2f1c', px, 1.0, 31.05, 3.4, 11.0, 0.12);
    for (let k = -1; k <= 1; k++) b.box('metal', '#b99c56', px + k * 1.15, 1.0, 31.13, 0.16, 11.0, 0.12);
    for (let k = 1; k <= 4; k++) b.box('metal', '#b99c56', px, 1.0 + k * 2.4, 31.13, 3.6, 0.16, 0.12);
  }
  // entrance piers / pylons
  for (const px of [-14.5, -4.4, 4.4, 14.5]) {
    b.box('matte', '#d2ccbe', px, 0, 30.9, 2.6, 19.0, 0.9);
    b.box('metal', '#9a9fa5', px, 19.0, 31.0, 2.2, 1.4, 0.8);
  }
  // canopy & revolving-door lintel
  b.box('metal', '#7c8188', 0, 6.3, 32.3, 16, 0.5, 3.4);
  b.box('emissive', '#c9a35c', 0, 6.18, 32.6, 14, 0.14, 2.6);
  // name sign over the entrance
  billboard(b, 'EMPIRE\nSTATE', 0, 23.2, 31.0, 9.6, 5.2, 0, { bg: '#1b1916', bg2: '#2b2620', fg: '#f6e4b8', accent: '#d8b56a', pattern: 'glow', font: 'serif', border: true }, '#11100e');
  // Fifth Avenue (-X) entrances + marquee
  for (const pz of [-9, 9]) {
    b.box('matte', '#6f6a60', -62.65, 0, pz, 0.5, 15, 7.2);
    b.box('glass', '#1e2830', -62.92, 0.4, pz, 0.25, 13.2, 5.6);
    b.box('glass', '#3a2f1c', -63.07, 1.0, pz, 0.12, 10.6, 4.0);
  }
  b.box('metal', '#7c8188', -64.0, 6.3, 0, 2.8, 0.5, 30);
  b.box('emissive', '#c9a35c', -64.24, 6.18, 0, 2.0, 0.14, 27);
  b.cyl('metal', '#c9a24a', -63.6, 0, 0.9, 0.9, 6.8, 0.25, 10);

  // ---- stepped tower tiers ----
  const tiers: [number, number, number, number, number, number, number, number][] = [
    // w, d, y0, y1, colsX, colsZ, rows, wallIdx
    [85, 48, 25, 90, 42, 23, 17, 1],
    [60, 40, 90, 160, 30, 19, 18, 2],
    [42, 32, 160, 260, 21, 15, 26, 3],
    [28, 24, 260, 330, 14, 11, 18, 4],
    [18, 16, 330, 381, 9, 7, 13, 5],
  ];
  tiers.forEach(([w, d, y0, y1, cx, cz, rows, wi], idx) => {
    gridTier(b, w, d, y0, y1 - y0, WALL[wi], cx, cz, rows, { glass: GLASS, lit: '#ffe3ad', litChance: 0.24, pad: 0.22, capCol: TRIM, mx: 1.9, mz: 1.9, marginY: 1.6, style: 8 });
    // metal spandrel band at the base of each tier + slender silver corner fins
    b.box('metal', METAL, 0, y0 + 0.1, 0, w + 0.5, 0.75, d + 0.5);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      b.box('metal', METAL, sx * (w / 2 - 0.45), y0, sz * (d / 2 - 0.45), 1.0, y1 - y0 - 1.2, 1.0);
    }
    // centre vertical accent piers
    for (const off of [-w * 0.22, w * 0.22]) {
      b.box('matte', TRIM, off, y0, d / 2 + 0.12, 1.15, y1 - y0 - 2.6, 0.3);
      b.box('matte', TRIM, off, y0, -d / 2 - 0.12, 1.15, y1 - y0 - 2.6, 0.3);
    }
    for (const off of [-d * 0.22, d * 0.22]) {
      b.box('matte', TRIM, w / 2 + 0.12, y0, off, 0.3, y1 - y0 - 2.6, 1.15);
      b.box('matte', TRIM, -w / 2 - 0.12, y0, off, 0.3, y1 - y0 - 2.6, 1.15);
    }
    // Art Deco shoulder blocks flanking the next tier
    if (idx < tiers.length - 1) {
      const nw = tiers[idx + 1][0], nd = tiers[idx + 1][1];
      const sw = Math.max(3.2, (w - nw) * 0.34), sh = Math.min(14, (y1 - y0) * 0.24), sd = nd * 0.7;
      for (const sx of [-1, 1]) {
        b.box('matte', WALL[wi], sx * (nw / 2 + sw / 2 + 0.6), y1, 0, sw, sh + 2.2, sd);
        b.box('matte', TRIM, sx * (nw / 2 + sw / 2 + 0.6), y1 + sh + 2.2, 0, sw + 0.6, 0.8, sd + 0.6);
        b.box('metal', METAL, sx * (nw / 2 + sw / 2 + 0.6), y1 + 0.6, 0, sw + 0.25, 0.5, sd + 0.25);
      }
    }
  });
  // subtle warm/cool crown lighting: luminous bands near the top of the shaft
  b.box('emissive', '#6f7d8c', 0, 378.2, 0, 18.3, 0.45, 16.3);
  b.box('emissive', '#7d838a', 0, 329.0, 0, 28.6, 0.4, 24.6);

  // ---- Art Deco crown, mooring mast and antenna ----
  b.cyl('metal', '#c2c6ca', 0, 0, 6.6, 5.2, 381, 4.0, 8);
  b.cyl('matte', '#d6d0c2', 0, 0, 5.4, 4.4, 384.6, 1.6, 8);
  // tripod-style struts and mast
  b.cyl('metal', '#bfc4c9', 0, 0, 4.2, 2.5, 386, 14, 8);
  b.cyl('metal', '#b3b8be', 0, 0, 2.5, 1.4, 400, 10, 8);
  b.cyl('metal', '#a9aeb4', 0, 0, 1.4, 0.55, 410, 8, 6);
  b.cyl('metal', '#9aa0a7', 0, 0, 0.55, 0.14, 418, 25, 5);
  // stepped aluminium fins around the mast base
  for (let i = 0; i < 8; i++) {
    const [rx, rz, rot] = radial(i, 8, 5.6, Math.PI / 8);
    b.box('metal', '#cfd3d7', rx, 385.6, rz, 1.3, 8 - (i % 2) * 1.5, 0.7, rot);
  }
  // beacon lights (subtle glow)
  b.sphere('emissive', '#d7e6f2', 0, 404.5, 0, 1.25, 1.25, 1.25, 8, 5);
  b.box('emissive', '#fff0c8', 0, 423.5, 0, 2.4, 0.4, 0.4);
  b.sphere('emissive', '#ffd9a0', 0, 443.2, 0, 0.55, 0.55, 0.55, 6, 4);
}

/* ------------------------------ Chrysler Building ------------------------------ */
function buildChrysler(b: LandmarkBatch): void {
  const BRICK = '#d9d4c6', BRICK_L = '#e5e0d3', DARK = '#5e636a', STEEL = '#cfd6de', STEEL_D = '#aab3bd', GLASS = '#232f3b';
  // ---- street base ----
  b.box('matte', '#8a8a86', 0, 0, 0, 48, 31, 43);
  b.box('matte', '#b9b5aa', 0, 29.6, 0, 49, 1.4, 44);
  b.box('matte', '#6f6f6e', 0, 0, 0, 48.6, 1.4, 43.6);
  // entrances on 42nd St (+Z) and Lexington (+X)
  for (const px of [-10, 0, 10]) {
    b.box('metal', '#6d7076', px, 0, 21.55, 7.2, 12.6, 0.6);
    b.box('glass', '#1d2730', px, 0.4, 21.9, 5.6, 10.8, 0.2);
    b.box('glass', '#3a2f1c', px, 1.0, 22.02, 4.2, 8.4, 0.12);
    for (let k = -1; k <= 1; k++) b.box('metal', '#c9ad66', px + k * 1.3, 1.0, 22.09, 0.16, 8.4, 0.1);
  }
  b.box('metal', '#9aa0a6', 0, 11.6, 22.4, 22, 0.5, 2.4);
  b.box('emissive', '#cfd8e0', 0, 11.48, 22.7, 20, 0.12, 1.8);
  for (const pz of [-9, 9]) {
    b.box('glass', '#1d2730', 24.12, 0.4, pz, 0.2, 10.5, 6.2);
    b.box('glass', '#3a2f1c', 24.24, 1.0, pz, 0.12, 8.2, 4.6);
  }
  b.windows(0, 22.0, 21.55, 40, 5.0, 14, 1, 0, { glass: GLASS, lit: '#ffe0a4', litChance: 0.3, pad: 0.22, offset: 0.04 });
  b.windows(0, 22.0, -21.55, 40, 5.0, 14, 1, Math.PI, { glass: GLASS, lit: '#ffe0a4', litChance: 0.3, pad: 0.22, offset: 0.04 });
  b.windows(24.05, 22.0, 0, 35, 5.0, 10, 1, Math.PI / 2, { glass: GLASS, lit: '#ffe0a4', litChance: 0.3, pad: 0.22, offset: 0.04 });
  b.windows(-24.05, 22.0, 0, 35, 5.0, 10, 1, -Math.PI / 2, { glass: GLASS, lit: '#ffe0a4', litChance: 0.3, pad: 0.22, offset: 0.04 });
  billboard(b, 'CHRYSLER\nBUILDING', 0, 15.6, 22.05, 12.4, 6.9, 0, { bg: '#15171c', bg2: '#23262d', fg: '#eef2f6', accent: '#c9ced6', pattern: 'glow', font: 'display', border: true }, '#0d0e11');

  // ---- brick shaft tiers with dark spandrels and vertical window strips ----
  const tiers: [number, number, number, number, number, number, number][] = [
    [45, 40, 31, 110, 19, 17, 21],
    [41, 36, 110, 160, 17, 15, 13],
    [35, 31, 160, 190, 15, 13, 8],
    [29, 27, 190, 214, 12, 11, 6],
    [24, 22, 214, 235, 10, 9, 6],
  ];
  tiers.forEach(([w, d, y0, y1, colsX, colsZ, rows], idx) => {
    gridTier(b, w, d, y0, y1 - y0, BRICK, colsX, colsZ, rows, { glass: GLASS, lit: '#ffe1a8', litChance: 0.22, pad: 0.2, capCol: '#c9c4b7', mx: 1.5, mz: 1.5, marginY: 1.4, style: 8 });
    const h = y1 - y0;
    // dark grey spandrel band at tier base and top
    b.box('matte', DARK, 0, y0 + 0.05, 0, w + 0.35, 0.8, d + 0.35);
    b.box('matte', DARK, 0, y1 - 1.0, 0, w + 0.3, 0.5, d + 0.3);
    // white-brick vertical piers
    const np = Math.max(2, Math.round(colsX / 2));
    for (let k = 1; k < np; k++) {
      const u = -w / 2 + (k / np) * w + 0.6;
      b.box('matte', BRICK_L, u, y0 + 0.8, d / 2 + 0.12, 0.85, h - 2.0, 0.3);
      b.box('matte', BRICK_L, u, y0 + 0.8, -d / 2 - 0.12, 0.85, h - 2.0, 0.3);
    }
    const npz = Math.max(1, Math.round(colsZ / 2));
    for (let k = 1; k < npz; k++) {
      const u = -d / 2 + (k / npz) * d + 0.6;
      b.box('matte', BRICK_L, w / 2 + 0.12, y0 + 0.8, u, 0.3, h - 2.0, 0.85);
      b.box('matte', BRICK_L, -w / 2 - 0.12, y0 + 0.8, u, 0.3, h - 2.0, 0.85);
    }
    // brick corner piers
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      b.box('matte', BRICK_L, sx * (w / 2 - 0.3), y0, sz * (d / 2 - 0.3), 1.2, h - 0.8, 1.2);
    }
    // dark spandrel stripes across the faces (thin bands every few floors)
    const bands = Math.max(2, Math.floor(rows / 5));
    for (let k = 1; k <= bands; k++) {
      const yy = y0 + (h * k) / (bands + 1);
      b.box('matte', DARK, 0, yy, 0, w + 0.22, 0.34, d + 0.22);
    }
    if (idx === tiers.length - 1) {
      // iconic dark triangular windows beneath the crown
      for (let f = 0; f < 4; f++) {
        const rot = f * (Math.PI / 2);
        for (let k = -1; k <= 1; k++) {
          fpoly(b, 'glass', '#1a232c', 0, y1 - 7.0, 0, rot, [[k * 6 - 2.4, 0], [k * 6 + 2.4, 0], [k * 6, 5.2]], d / 2 + 0.07);
        }
      }
    }
  });
  // stainless eagle gargoyles projecting at the corners near the crown base (y ~ 218)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const ex = sx * 12.6, ez = sz * 11.6, ey = 222;
    b.box('metal', STEEL, ex, ey, ez, 2.0, 1.1, 2.0, Math.atan2(sx, sz));
    // swept-back wing triangles
    const rot = Math.atan2(sx, sz);
    fpoly(b, 'metal', '#dde3ea', ex + sx * 1.0, ey + 0.4, ez + sz * 1.0, rot, [[-1.6, 0], [1.6, 0], [0.4, 2.6], [-0.6, 2.2]], 0);
    b.tube('metal', '#c3cbd4', [ex + sx * 0.9, ey + 0.9, ez + sz * 0.9], [ex + sx * 2.6, ey + 1.1, ez + sz * 2.6], 0.32, 5, 0.12);
  }

  // ---- the stainless crown: 7 radiating sunburst tiers ----
  const crownBase = 235;
  for (let k = 0; k < 7; k++) {
    const hs = 13.4 - k * 1.78, yb = crownBase + k * 6.6, th = 6.6, R = hs * 0.94;
    b.box('metal', k % 2 === 0 ? '#c6ced8' : '#d3dae2', 0, yb, 0, hs * 2, th, hs * 2);
    b.box('glass', '#1c2732', 0, yb + th - 1.5, 0, hs * 2 + 0.12, 1.3, hs * 2 + 0.12);
    b.box('metal', '#e2e7ec', 0, yb + th - 0.3, 0, hs * 2 + 0.8, 0.5, hs * 2 + 0.8);
    if (k === 6) break;
    for (let f = 0; f < 4; f++) {
      const rot = f * (Math.PI / 2);
      const zf = hs + 0.12;
      // arched fan plate (half-disc) in bright steel
      const pts: P2[] = [];
      const n = 10;
      for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI; pts.push([Math.cos(a) * R, Math.sin(a) * R]); }
      // draw as disc centred at bottom edge (fan from bottom centre)
      fpoly(b, 'metal', '#dbe1e8', 0, yb + 0.3, 0, rot, pts, zf);
      // dark sunburst window band (annular half-ring): outer arc dark -> drawn as slightly smaller dark half-disc, with bright spokes over it
      const R2 = R * 0.68, R3 = R * 0.34;
      const ring = (r: number, col: ColorIn, mat: Mat, off: number): void => {
        const arc: P2[] = [];
        for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI; arc.push([Math.cos(a) * r, Math.sin(a) * r]); }
        fpoly(b, mat, col, 0, yb + 0.3, 0, rot, arc, off);
      };
      ring(R2, '#1d2833', 'glass', zf + 0.04);
      ring(R3, '#d5dce4', 'metal', zf + 0.07);
      // radial steel spokes cutting the dark band
      for (let s = 1; s < 8; s++) {
        const a = (s / 8) * Math.PI, ca = Math.cos(a), sa = Math.sin(a), w = 0.075;
        fpoly(b, 'metal', '#e8edf2', 0, yb + 0.3, 0, rot, [
          [ca * R3 - sa * w * R, sa * R3 + ca * w * R], [ca * R3 + sa * w * R, sa * R3 - ca * w * R],
          [ca * R2 + sa * w * R, sa * R2 - ca * w * R], [ca * R2 - sa * w * R, sa * R2 + ca * w * R],
        ], zf + 0.1);
      }
    }
  }
  // needle and spire
  b.cyl('metal', '#cfd6de', 0, 0, 2.5, 1.5, 276, 5.5, 8);
  b.box('metal', '#d9dfe6', 0, 281.2, 0, 4.6, 0.6, 4.6);
  b.cyl('metal', '#d5dbe2', 0, 0, 1.35, 0.75, 281.8, 9.0, 8);
  b.sphere('metal', '#e4e9ee', 0, 291.4, 0, 1.1, 1.1, 1.1, 8, 5);
  b.cyl('metal', '#c9d1d9', 0, 0, 0.72, 0.07, 291.8, 27.2, 6);
  b.sphere('emissive', '#dfeaf4', 0, 302, 0, 0.5, 0.5, 0.5, 6, 4);
}

/* ------------------------------ New York Public Library ------------------------------ */
function buildNYPL(b: LandmarkBatch): void {
  const MARBLE = '#e4ddcc', MARBLE_L = '#ece6d7', MARBLE_D = '#cfc6b2', TRIM = '#e9e2d2', BRONZE = '#4c4638';
  /* --- sidewalk & building masses --- */
  b.box('matte', '#bdb6a6', 0, 0, 19, 84, 0.1, 24);
  b.box('matte', MARBLE, 0, 0, -4, 70, 23.3, 32); // x -35..35, z -20..12
  b.box('matte', MARBLE_D, 0, 0, -3.6, 70.8, 5.2, 32.6); // rusticated base
  for (const y of [1.75, 3.5]) b.box('matte', '#bfb59f', 0, y, -3.5, 71.0, 0.14, 32.8);
  // attic storey & cornice
  b.box('matte', MARBLE_L, 0, 23.3, -3.4, 70.4, 3.0, 31.2);
  b.box('matte', TRIM, 0, 26.2, -3.2, 72.4, 1.15, 33.4);
  // frieze band
  b.box('matte', MARBLE_D, 0, 24.0, 11.95, 71.0, 0.35, 32.6);
  // balustrade along the roof front & sides
  balustrade(b, -35.5, 11.4, 35.5, 11.4, 27.35, 1.5, 2.3, TRIM, 0.34);
  balustrade(b, -35.5, -19.6, -35.5, 11.4, 27.35, 1.5, 2.3, TRIM, 0.34);
  balustrade(b, 35.5, -19.6, 35.5, 11.4, 27.35, 1.5, 2.3, TRIM, 0.34);

  /* --- podium, grand steps, terrace --- */
  b.box('matte', MARBLE_D, 0, 0, 13.6, 52, 1.8, 6.4);
  for (let i = 0; i < 6; i++) {
    const zf = 22.6 - i * 0.86, y0 = i * 0.27;
    b.box('matte', i % 2 ? MARBLE_D : MARBLE, 0, y0, (zf + 16.4) / 2, 46, 0.3, zf - 16.4);
  }
  b.box('matte', '#b9b2a2', 0, 0, 25.6, 50, 0.1, 5.6);

  /* --- portico: 6 Corinthian columns, entablature, frieze plaque --- */
  const colX = [-18, -11.2, -4.5, 4.5, 11.2, 18];
  for (const cx of colX) {
    b.box('matte', TRIM, cx, 1.8, 14.9, 1.9, 1.3, 1.9);
    b.cyl('matte', MARBLE_L, cx, 14.9, 0.76, 0.66, 3.1, 12.1, 10);
    b.cyl('gloss', '#d8cfb9', cx, 14.9, 0.78, 0.84, 14.5, 0.72, 10);
    b.box('matte', TRIM, cx, 15.22, 14.9, 1.95, 1.15, 1.95);
    // corner volutes hint
    for (const s of [-1, 1]) b.sphere('matte', TRIM, cx + s * 0.84, 16.08, 15.5, 0.28, 0.28, 0.28, 6, 4);
  }
  // tall entablature (portico) carrying the inscription plaque
  b.box('matte', MARBLE, 0, 16.37, 13.9, 44, 7.2, 5.6); // y 16.37..23.57, z 11.1..16.7
  b.box('matte', TRIM, 0, 23.3, 13.8, 46.8, 1.15, 6.8); // cornice y 23.3..24.45
  b.box('matte', MARBLE_D, 0, 16.6, 16.66, 43.6, 0.38, 0.25);
  b.box('matte', MARBLE_D, 0, 22.95, 16.72, 45.0, 0.34, 0.25);
  // dentil course
  for (let i = -10; i <= 10; i++) b.box('matte', TRIM, i * 2.05, 22.7, 16.6, 0.8, 0.5, 0.4);
  // name plaque centred on the tall frieze
  billboard(b, 'NEW YORK\nPUBLIC LIBRARY', 0, 19.85, 16.86, 12.6, 6.9, 0, { bg: '#ddd5c2', bg2: '#cfc6b0', fg: '#392e1e', accent: '#a8946c', pattern: 'glow', font: 'serif', border: true }, '#a79c84');

  /* --- three great arched portals behind the colonnade --- */
  for (const cx of [-11.4, 0, 11.4]) {
    const zP = 12.05;
    // stone surround + glowing bronze grille + dark transom arch
    archWin(b, cx, 1.8, zP, 0, 6.2, 11.6, '#b4823f', 'emissive', 0.07, false, MARBLE_D, 0.55);
    archWin(b, cx, 2.0, zP, 0, 4.9, 10.2, '#2a2c2c', 'glass', 0.1 + 0.01, false);
    // bronze door mullions
    for (const ox of [-1.6, 0, 1.6]) frect(b, 'metal', BRONZE, cx, 1.9, zP, 0, ox - 0.09, 0, ox + 0.09, 8.4, 0.14);
    for (const oy of [3.6, 5.6, 7.6]) frect(b, 'metal', BRONZE, cx, 1.9, zP, 0, -2.5, oy, 2.5, oy + 0.15, 0.14);
    // lit lunette inside the arch head
    disc(b, 'emissive', '#a47a41', cx, 8.2, zP, 0, 2.25, 12, 0.135);
    for (let i = 1; i < 5; i++) {
      const a = (i / 5) * Math.PI, ca = Math.cos(a), sa = Math.sin(a);
      b.quad('metal', BRONZE, fpt(cx, 8.2, zP, 0, -sa * 0.06, ca * 0.06, 0.15), fpt(cx, 8.2, zP, 0, sa * 0.06, -ca * 0.06, 0.15),
        fpt(cx, 8.2, zP, 0, ca * 2.2 + sa * 0.06, sa * 2.2 - ca * 0.06, 0.15), fpt(cx, 8.2, zP, 0, ca * 2.2 - sa * 0.06, sa * 2.2 + ca * 0.06, 0.15), fhint(0));
    }
  }
  // outer bay tall windows & end pavilions
  for (const s of [-1, 1]) {
    const cx = s * 27.2;
    archWin(b, cx, 6.4, 12.08, 0, 4.0, 13.2, '#2c3b47', 'glass', 0.07, false, MARBLE_D, 0.42);
    archWin(b, cx, 6.9, 12.08, 0, 3.2, 11.4, '#8a6c3c', 'emissive', 0.1, false);
    for (const ox of [-0.55, 0.55]) frect(b, 'matte', TRIM, cx, 6.4, 12.08, 0, ox - 0.09, 0, ox + 0.09, 11.0, 0.13);
    for (const oy of [4.2, 7.2, 10.0]) frect(b, 'matte', TRIM, cx, 6.4, 12.08, 0, -1.6, oy, 1.6, oy + 0.16, 0.13);
    // end pavilion: slightly proud with pilasters and windows
    b.box('matte', MARBLE_L, s * 32.6, 0, 11.8, 6.4, 25.8, 1.8);
    b.box('matte', MARBLE_D, s * 32.6, 0, 12.0, 6.8, 5.2, 2.0);
    b.box('matte', TRIM, s * 32.6, 25.2, 12.2, 7.4, 1.0, 2.6);
    for (const ox of [-2.3, 2.3]) b.box('matte', TRIM, s * 32.6 + ox, 5.4, 12.8, 1.0, 19.6, 0.4);
    archWin(b, s * 32.6, 7.2, 12.75, 0, 2.5, 9.6, '#2b3a46', 'glass', 0.03, false, MARBLE_D, 0.32);
    // side facade windows (facing the avenues, ±X)
    for (const rot of [Math.PI / 2, -Math.PI / 2]) {
      const sx = rot > 0 ? 35.0 : -35.0;
      b.windows(sx, 13.4, -4, 26, 13.6, 6, 2, rot, { glass: '#2a3844', lit: '#ffdc9f', litChance: 0.25, frame: '#d3cab6', pad: 0.22, offset: 0.06, seed: rot > 0 ? 3 : 4 });
      for (let k = 0; k < 7; k++) {
        const zz = -17 + k * 4.33;
        b.box('matte', TRIM, Math.sign(sx) * 35.2, 5.2, zz, 0.5, 19.8, 1.05);
      }
    }
  }
  // portico cheek walls / statue plinths
  for (const s of [-1, 1]) {
    b.box('matte', MARBLE_D, s * 21.4, 1.8, 14.4, 2.4, 3.4, 4.6);
    b.sphere('matte', TRIM, s * 21.4, 6.4, 15.4, 1.05, 1.25, 0.9, 8, 5);
  }

  /* --- Patience & Fortitude: two monumental reclining marble lions on tall plinths --- */
  const LION = '#ded5bf', LION_D = '#c4b89c', LION_DD = '#9f9379';
  for (const s of [-1, 1]) {
    const lx = s * 10.6, lz = 23.7;
    // stepped plinth: base slab, die with inscription plaque, projecting cornice
    b.box('matte', '#c5bca6', lx, 0.1, lz, 4.7, 0.5, 4.5);
    b.box('matte', '#d0c7b1', lx, 0.6, lz, 3.9, 2.0, 3.8);
    b.box('matte', TRIM, lx, 2.6, lz, 4.35, 0.28, 4.25);
    frect(b, 'matte', '#b5ab92', lx, 0.95, lz, 0, 1.6, 0, -1.6, 0.75, 1.93);
    frect(b, 'matte', '#bfb59d', lx, 0.95, lz, 0, -1.55, 0.08, 1.55, 0.62, 1.935);
    const y0 = 2.88;
    // rump + haunches + barrel torso + raised chest
    b.smoothSphere('matte', LION, lx, y0 + 1.02, lz - 1.15, 1.08, 1.02, 1.32, 8, 4);
    for (const ox of [-0.66, 0.66]) b.smoothSphere('matte', LION, lx + ox, y0 + 0.98, lz - 1.0, 0.78, 1.06, 1.28, 8, 4);
    b.smoothSphere('matte', LION, lx, y0 + 1.38, lz - 0.08, 1.02, 0.96, 1.72, 10, 5);
    b.smoothSphere('matte', LION, lx, y0 + 1.66, lz + 0.92, 1.03, 1.06, 0.98, 8, 5);
    // layered mane: main hood, side ruffs, chest cascade and tufts
    b.smoothSphere('matte', LION_D, lx, y0 + 2.18, lz + 1.28, 1.1, 1.04, 0.98, 10, 5);
    for (const ox of [-0.76, 0.76]) {
      b.smoothSphere('matte', LION_D, lx + ox, y0 + 1.76, lz + 1.26, 0.54, 0.82, 0.74, 6, 4);
      b.sphere('matte', LION_D, lx + ox * 1.05, y0 + 2.58, lz + 1.02, 0.3, 0.36, 0.38, 6, 3);
    }
    b.smoothSphere('matte', LION_D, lx, y0 + 1.56, lz + 1.8, 0.6, 0.8, 0.5, 7, 4);
    b.sphere('matte', LION_D, lx, y0 + 3.06, lz + 1.18, 0.4, 0.28, 0.42, 6, 3);
    // head, muzzle, ears, eyes and nose
    b.smoothSphere('matte', LION, lx, y0 + 2.48, lz + 1.84, 0.68, 0.68, 0.72, 8, 5);
    b.smoothSphere('matte', LION, lx, y0 + 2.24, lz + 2.4, 0.43, 0.35, 0.4, 6, 4);
    b.sphere('matte', LION_D, lx, y0 + 2.5, lz + 2.52, 0.36, 0.2, 0.24, 5, 3);
    for (const ox of [-0.47, 0.47]) b.sphere('matte', LION_D, lx + ox, y0 + 2.98, lz + 1.62, 0.21, 0.24, 0.17, 5, 3);
    for (const ox of [-0.25, 0.25]) b.sphere('matte', LION_DD, lx + ox, y0 + 2.6, lz + 2.4, 0.085, 0.075, 0.07, 4, 2);
    b.sphere('matte', LION_DD, lx, y0 + 2.33, lz + 2.75, 0.14, 0.11, 0.12, 5, 3);
    // forelegs stretched forward onto the plinth front, with broad paws
    for (const ox of [-0.6, 0.6]) {
      b.tube('matte', LION, [lx + ox, y0 + 1.45, lz + 1.36], [lx + ox * 1.04, y0 + 0.66, lz + 1.78], 0.36, 5, 0.31);
      b.tube('matte', LION, [lx + ox * 1.04, y0 + 0.66, lz + 1.78], [lx + ox * 1.04, y0 + 0.38, lz + 2.58], 0.3, 5, 0.26);
      b.smoothSphere('matte', LION, lx + ox * 1.05, y0 + 0.31, lz + 2.82, 0.46, 0.31, 0.64, 7, 4);
      for (const tx of [-0.2, 0.2]) b.sphere('matte', LION_D, lx + ox * 1.05 + tx, y0 + 0.23, lz + 3.28, 0.16, 0.13, 0.2, 5, 3);
    }
    // hind paws tucked beside the haunches
    for (const ox of [-1.06, 1.06]) b.smoothSphere('matte', LION, lx + ox, y0 + 0.33, lz - 0.36, 0.36, 0.29, 0.74, 6, 3);
    // tail curling round the right flank with a tuft
    const t0: V3 = [lx + 0.36, y0 + 0.98, lz - 2.16], t1: V3 = [lx + 1.24, y0 + 0.58, lz - 2.08];
    const t2: V3 = [lx + 1.62, y0 + 0.3, lz - 1.32], t3: V3 = [lx + 1.58, y0 + 0.26, lz - 0.58];
    b.tube('matte', LION, t0, t1, 0.15, 4, 0.13);
    b.tube('matte', LION, t1, t2, 0.13, 4, 0.11);
    b.tube('matte', LION, t2, t3, 0.11, 4, 0.1);
    b.sphere('matte', LION_D, lx + 1.57, y0 + 0.34, lz - 0.38, 0.21, 0.21, 0.36, 6, 3);
  }

  /* --- bronze-green roof/dome hint behind the attic --- */
  b.box('matte', MARBLE_D, 0, 22.2, -12, 48, 3.2, 14);
  b.hipRoof('matte', '#5f9583', 0, 25.4, -12, 44, 4.2, 13, 0, 0.7);
  b.smoothSphere('matte', '#6aa08d', 0, 25.0, -12, 9.5, 8.5, 9.5, 14, 7);
  b.cyl('metal', '#b9a268', 0, -12, 1.2, 0.25, 33.2, 2.8, 6);
  b.sphere('metal', '#c9b277', 0, 36.2, -12, 0.55, 0.55, 0.55, 6, 4);
  // low flanking roofs
  for (const s of [-1, 1]) b.hipRoof('matte', '#5d8d7c', s * 27, 25.0, -8, 16, 2.6, 20, 0, 0.6);

  /* --- lampposts with warm globes --- */
  lampPost(b, -21.5, 24.6, 5.2, 0.1, '#1c2321', '#ffdca6', 0.3);
  lampPost(b, 21.5, 24.6, 5.2, 0.1, '#1c2321', '#ffdca6', 0.3);
  lampPost(b, -38.5, 15.5, 5.2, 0.1, '#1c2321', '#ffdca6', 0.3);
  lampPost(b, 38.5, 15.5, 5.2, 0.1, '#1c2321', '#ffdca6', 0.3);
}

/* ================================================================
 *  PARIS
 * ================================================================ */

/** Offset point in a facade plane: (u along facade, off outward) → [x, z]. */
function fu(x: number, z: number, rot: number, u: number, off = 0): [number, number] {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [x + u * c + off * s, z - u * s + off * c];
}

/** Axis-aligned flat square ring (for pyramid bases, moats). */
function squareRing(b: LandmarkBatch, mat: Mat, col: ColorIn, cx: number, cz: number, rIn: number, rOut: number, y: number): void {
  const q = (p: [number, number], r: number): V3 => [cx + p[0] * r, y, cz + p[1] * r];
  const cs: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < 4; i++) {
    const a = cs[i], c = cs[(i + 1) % 4];
    b.quad(mat, col, q(a, rIn), q(a, rOut), q(c, rOut), q(c, rIn), [0, 1, 0]);
  }
}

/** Glass pyramid with white steel lattice (Louvre). */
function glassPyramid(b: LandmarkBatch, cx: number, cz: number, B: number, H: number, y0: number, glassCol: ColorIn, detail: boolean): void {
  const apex: V3 = [cx, y0 + H, cz];
  const C: V3[] = [[cx - B, y0, cz - B], [cx + B, y0, cz - B], [cx + B, y0, cz + B], [cx - B, y0, cz + B]];
  const faces: [number, number, V3][] = [[3, 2, [0, 0.5, 1]], [1, 0, [0, 0.5, -1]], [2, 1, [1, 0.5, 0]], [0, 3, [-1, 0.5, 0]]];
  const STEEL = '#e9eef2';
  for (let i = 0; i < 4; i++) {
    b.tube('metal', STEEL, C[i], C[(i + 1) % 4], detail ? 0.2 : 0.12, 5);
    b.tube('metal', STEEL, C[i], apex, detail ? 0.2 : 0.11, 5);
  }
  const nV = detail ? 5 : 3, ts = detail ? [0.28, 0.52, 0.74, 0.9] : [0.42, 0.76];
  const rCable = detail ? 0.065 : 0.05;
  for (const [i, j, hint] of faces) {
    b.tri('glass', glassCol, C[i], C[j], apex, hint);
    const P = (u: number, t: number): V3 => [
      (C[i][0] * (1 - u) + C[j][0] * u) * (1 - t) + cx * t,
      y0 + H * t,
      (C[i][2] * (1 - u) + C[j][2] * u) * (1 - t) + cz * t,
    ];
    for (let k = 0; k < nV; k++) {
      const u = (k + 1) / (nV + 1);
      b.tube('metal', STEEL, P(u, 0), P(u, 0.985), rCable, 3);
    }
    for (const t of ts) b.tube('metal', STEEL, P(0, t), P(1, t), rCable, 3);
  }
}

/* ------------------------------ Notre-Dame ------------------------------ */
function buildNotreDame(b: LandmarkBatch): void {
  const ST = '#cfc5b0', ST_L = '#dcd2bd', ST_D = '#b8ad97', LEAD = '#59636f', GLASS_D = '#2a3542';
  const STAIN = ['#1e2f6e', '#6e1420', '#6a4a16', '#124a2e', '#3b2478', '#1e2f6e', '#6e1420', '#2a3f86'];
  const zF = 12;
  // Stone quay + lawn strips of the Île de la Cité. The coarse OSM water polygon covers the whole island, so without
  // this base the cathedral (and its parvis) would look like it is floating in the Seine.
  flatRect(b, 'matte', '#c3bcac', 0, -35, 92, 152, 0.035);
  flatRect(b, 'matte', '#8fa477', -39, -40, 12, 126, 0.045);
  flatRect(b, 'matte', '#8fa477', 39, -40, 12, 126, 0.045);
  flatRect(b, 'matte', '#b4ad9d', 0, -109, 96, 6, 0.05); // apse garden lip
  flatRect(b, 'matte', '#c6bead', 0, 21.5, 52, 19, 0.05); // parvis
  flatRect(b, 'matte', '#b9b1a1', 0, 21.5, 1.4, 19, 0.06);

  /* --- west towers --- */
  for (const s of [-1, 1]) {
    const cx = s * 14.2, w = 15.6, d = 22, zc = 1;
    b.box('matte', ST, cx, 0, zc, w, 69, d);
    // corner buttresses with set-offs
    for (const ox of [-1, 1]) for (const oz of [-1, 1]) {
      const bx = cx + ox * (w / 2 - 0.2), bz = zc + oz * (d / 2 - 0.2);
      b.box('matte', ST_L, bx, 0, bz, 2.9, 34, 2.9);
      b.box('matte', ST_L, bx, 34, bz, 2.4, 24, 2.4);
      b.box('matte', ST_L, bx, 58, bz, 2.0, 11, 2.0);
    }
    // string courses
    for (const y of [19.6, 38.5, 51.0, 59.8]) b.box('matte', ST_L, cx, y, zc, w + 0.7, 0.95, d + 0.7);
    // paired tall lancet windows + lower lancets on the west front
    for (const ox of [-2.7, 2.7]) {
      gothicWin(b, cx + ox, 42.0, zF, 0, 3.1, 15.5, GLASS_D, ST_L, 'glass', 0.07, 1);
      gothicWin(b, cx + ox, 24.0, zF, 0, 2.7, 9.6, '#222c37', ST_L, 'glass', 0.07, 1);
      // small upper lancets
      archWin(b, cx + ox, 62.2, zF, 0, 1.9, 4.6, '#222c37', 'glass', 0.07, true, ST_L, 0.25);
    }
    // tower side (outer) windows
    const rotS = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    const xs = cx + s * (w / 2);
    gothicWin(b, xs, 43.0, zc, rotS, 4.6, 14.0, GLASS_D, ST_L, 'glass', 0.07, 2);
    archWin(b, xs, 25.0, zc, rotS, 3.6, 8.0, '#222c37', 'glass', 0.07, true, ST_L, 0.28);
    // top cornice, crenellated parapet & corner pinnacles
    b.box('matte', ST_L, cx, 69.0, zc, w + 1.5, 0.9, d + 1.5);
    for (const ox of [-5.6, -2.0, 2.0, 5.6]) {
      b.box('matte', ST_L, cx + ox, 69.9, zF + 0.35, 1.5, 1.5, 0.7);
      b.box('matte', ST_L, cx + ox, 69.9, zc - d / 2 - 0.35, 1.5, 1.5, 0.7);
    }
    for (const ox of [-1, 1]) for (const oz of [-1, 1]) {
      const px = cx + ox * (w / 2 + 0.1), pz = zc + oz * (d / 2 + 0.1);
      b.box('matte', ST_L, px, 69.9, pz, 2.0, 5.2, 2.0);
      b.pyramid('matte', ST, px, 75.1, pz, 2.3, 6.2, 2.3, 0, { topY: 82.4, capColor: '#6d6a60' });
    }
    // central front gable pinnacle between towers
    b.box('matte', ST_L, s * 6.4, 69.9, zF - 0.6, 1.5, 5.0, 1.5);
    b.cone('matte', ST, s * 6.4, zF - 0.6, 1.1, 74.9, 5.5, 4);
  }

  /* --- central west front between the towers --- */
  b.box('matte', ST, 0, 0, 1.0, 12.6, 45.0, 18.4); // z -8.2..10.2
  const zC = 10.2;
  fpoly(b, 'matte', ST_L, 0, 45.0, zC + 0.05, 0, [[-6.4, 0], [6.4, 0], [4.4, 3.6], [0, 7.0], [-4.4, 3.6]]);
  disc(b, 'glass', '#283340', 0, 48.6, zC + 0.1, 0, 1.1, 12);
  // gable crockets / cross
  b.box('metal', '#57534a', 0, 52.0, zC + 0.05, 0.28, 3.6, 0.28);
  b.box('metal', '#57534a', 0, 53.5, zC + 0.05, 1.6, 0.28, 0.28);
  // blind arcade on the gable
  for (let i = -3; i <= 3; i++) frect(b, 'matte', ST_D, i * 1.5, 37.0, zC + 0.08, 0, -0.38, 0, 0.38, 3.8, 0);
  for (let i = -3; i <= 3; i++) disc(b, 'matte', ST_D, i * 1.5, 40.8, zC + 0.09, 0, 0.38, 6);

  /* --- Gallery of Kings --- */
  b.box('matte', ST_L, 0, 13.7, zF + 0.25, 44.9, 4.6, 1.0);
  b.box('matte', ST_D, 0, 18.3, zF + 0.45, 45.4, 0.5, 1.3);
  b.box('matte', ST_D, 0, 13.2, zF + 0.45, 45.4, 0.5, 1.3);
  for (let i = 0; i < 28; i++) {
    const u = -21.4 + i * 1.585;
    frect(b, 'matte', i % 2 ? '#b7ab93' : '#c6bba4', 0, 14.1, zF + 0.77, 0, u - 0.5, 0, u + 0.5, 3.5, 0);
    frect(b, 'matte', i % 2 ? '#9d9079' : '#a99c84', 0, 14.55, zF + 0.8, 0, u - 0.22, 0, u + 0.22, 2.7, 0);
    disc(b, 'matte', '#b3a68d', u, 17.45, zF + 0.81, 0, 0.24, 6);
  }

  /* --- three pointed portals (layered orders, tympanum, doors) --- */
  const portal = (cx: number, w: number, h: number): void => {
    const zp = zC + 0.06;
    fpoly(b, 'matte', ST_L, cx, 0, zp, 0, archPts(w, h, true, 10), 0);
    fpoly(b, 'matte', ST_D, cx, 0, zp, 0, archPts(w * 0.86, h * 0.94, true, 10), 0.05);
    fpoly(b, 'gloss', '#2f2b26', cx, 0.05, zp, 0, archPts(w * 0.72, h * 0.87, true, 10), 0.1);
    // tympanum with relief bands
    fpoly(b, 'matte', ST_L, cx, h * 0.5, zp, 0, archPts(w * 0.6, h * 0.33, true, 8), 0.15);
    frect(b, 'matte', ST_D, cx, h * 0.56, zp, 0, -w * 0.3, 0, w * 0.3, 0.22, 0.18);
    disc(b, 'matte', ST_D, cx, h * 0.7, zp + 0.19, 0, w * 0.08, 8);
    // dark wood doors + trumeau
    frect(b, 'matte', '#4c3524', cx, 0.1, zp + 0.13, 0, -w * 0.3, 0, w * 0.3, h * 0.42, 0);
    frect(b, 'matte', ST_D, cx, 0.1, zp + 0.16, 0, -w * 0.055, 0, w * 0.055, h * 0.42, 0);
    for (const ox of [-w * 0.17, w * 0.17]) frect(b, 'matte', '#33261a', cx, 0.1, zp + 0.15, 0, ox - 0.06, 0, ox + 0.06, h * 0.4, 0);
    // gable over the portal
    fpoly(b, 'matte', ST_L, cx, h * 0.96, zp - 0.02, 0, [[-w * 0.52, 0], [w * 0.52, 0], [0, w * 0.36]]);
  };
  portal(0, 8.6, 13.0);
  portal(-10.4, 5.6, 10.6);
  portal(10.4, 5.6, 10.6);

  /* --- rose window & name plaque --- */
  roseWin(b, 0, 29.5, zC + 0.08, 0, 5.0, ST_L, '#2b448e', 0.06, 'emissive');
  billboard(b, 'NOTRE-\nDAME', 0, 21.2, zC + 0.1, 8.6, 4.75, 0, { bg: '#bfb298', bg2: '#b3a68c', fg: '#3d3020', accent: '#8a7a5c', pattern: 'glow', font: 'serif', border: true }, '#8f8269');

  /* --- nave: central vessel, aisles, lead roofs --- */
  b.box('matte', ST, 0, 0, -40, 17, 22, 76);
  b.box('matte', ST_D, 0, 0, -40, 17.4, 2.2, 76.4);
  for (const s of [-1, 1]) {
    b.box('matte', ST, s * 14.2, 0, -40, 11.6, 14.8, 76);
    b.hipRoof('matte', LEAD, s * 14.2, 14.8, -40, 12.0, 2.7, 76.4, 0, 0.95);
    b.box('matte', ST_D, s * 20.1, 13.9, -40, 0.5, 0.6, 76.3);
  }
  b.gable('matte', LEAD, 0, 22, -40, 17.6, 11.2, 76.8);
  b.tube('metal', '#7f8a94', [0, 33.4, -1.5], [0, 33.4, -78.5], 0.22, 4);

  /* --- aisles & clerestory stained glass + flying buttresses --- */
  const bays = 9;
  for (let k = 0; k < bays; k++) {
    const z = -10 - k * 8.0;
    for (const s of [-1, 1] as const) {
      const rot = s > 0 ? Math.PI / 2 : -Math.PI / 2;
      const col = STAIN[(k * 3 + (s > 0 ? 0 : 2)) % STAIN.length];
      gothicWin(b, s * 20.0, 4.0, z, rot, 2.9, 8.8, col, ST_L, 'emissive', 0.07, 2);
      const col2 = STAIN[(k * 5 + (s > 0 ? 4 : 1)) % STAIN.length];
      gothicWin(b, s * 8.52, 15.8, z + 0.6, rot, 2.5, 5.4, col2, ST_L, 'emissive', 0.07, 1);
      // buttress pier + pinnacle + flyer
      const bx = s * 22.7;
      b.box('matte', ST_L, bx, 0, z, 1.5, 15.2, 2.2);
      b.box('matte', ST_L, bx, 15.2, z, 1.6, 2.0, 2.0);
      b.cone('matte', ST, bx, z, 1.0, 17.2, 4.4, 4);
      b.tube('matte', ST_L, [s * 22.4, 14.8, z], [s * 8.9, 20.9, z], 0.46, 4);
      b.tube('matte', ST_L, [s * 22.4, 12.4, z], [s * 8.9, 17.3, z], 0.3, 4);
    }
  }

  /* --- apse, radiating chapels & roofs --- */
  b.cyl('matte', ST, 0, -78, 12.3, 12.3, 0, 22.0, 10);
  b.cyl('matte', LEAD, 0, -78, 13.0, 0.2, 22.0, 9.6, 10);
  for (let k = 0; k < 4; k++) {
    const a = Math.PI + (k - 1.5) * 0.52;
    const wx = Math.cos(a) * 12.35, wz = -78 + Math.sin(a) * 12.35, rot = Math.PI / 2 - a;
    gothicWin(b, wx, 5.0, wz, rot, 2.7, 9.2, STAIN[(k * 2 + 1) % STAIN.length], ST_L, 'emissive', 0.1, 2);
  }
  for (let k = 0; k < 3; k++) {
    const a = Math.PI + (k - 1) * 0.62;
    const cx = Math.cos(a) * 13.6, cz = -78 + Math.sin(a) * 13.6, rot = Math.PI / 2 - a;
    b.box('matte', ST, cx, 0, cz, 5.4, 9.2, 4.4, rot);
    b.cone('matte', LEAD, cx, cz, 3.2, 9.2, 3.6, 4, { rot: rot + Math.PI / 4 });
  }

  /* --- flèche spire over the crossing --- */
  b.cyl('matte', LEAD, 0, -42, 2.7, 2.2, 31.5, 9.5, 8);
  b.cyl('metal', '#7c8996', 0, -42, 1.9, 0.06, 41.0, 55.0, 8, { cap: false });
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * (Math.PI / 2);
    const px = Math.cos(a) * 3.1, pz = -42 + Math.sin(a) * 3.1;
    b.box('matte', LEAD, px, 32.2, pz, 1.1, 4.6, 1.1);
    b.cone('metal', '#7c8996', px, pz, 0.8, 36.8, 5.2, 4);
  }
  b.sphere('metal', '#b59d5c', 0, 96.6, -42, 0.45, 0.6, 0.45, 6, 4);
  b.cyl('metal', '#b59d5c', 0, -42, 0.12, 0.02, 96.4, 2.6, 4);
}

/* ------------------------------ The Louvre ------------------------------ */
function buildLouvre(b: LandmarkBatch): void {
  const STONE = '#d8c8af', STONE_P = '#dccab4', STONE_L = '#e2d5bd', STONE_D = '#c6b496', SLATE = '#5a6370', GLASS = '#2e3c4b', LIT = '#8a6a38';
  // courtyard paving
  b.box('matte', '#c9c2b2', -28, 0, 0, 250, 0.07, 176);
  flatRect(b, 'matte', '#bdb5a4', 0, 0, 150, 1.2, 0.085); // subtle centre line

  // --- pavilions ---
  const pavilion = (cx: number, cz: number, w: number, d: number, h: number, roofH: number, ridgeFrac: number, col: ColorIn = STONE_L): void => {
    b.box('matte', col, cx, 0, cz, w, h, d);
    b.box('matte', STONE_D, cx, 0, cz, w + 0.5, 3.2, d + 0.5);
    b.box('matte', STONE_L, cx, h - 1.0, cz, w + 1.1, 1.0, d + 1.1);
    b.hipRoof('matte', SLATE, cx, h, cz, w + 1.0, roofH, d + 1.0, 0, ridgeFrac);
  };

  // --- three palace wings (U opening to -X / west) ---
  // The OSM outline puts the pyramid 46 m from the west edge of the palace block and 60 m from the Sully wing,
  // with the two long wings 94 m apart (inner faces) and 22 m deep.
  const WI = 47, WO = 67, WZ = (WI + WO) / 2, WW = WO - WI, XW = -46, XE = 60, XL = XE - XW, XC = (XW + XE) / 2;
  // East wing (Sully): x 60..94
  b.box('matte', STONE, XE + 17, 0, 0, 34, 22, WO * 2);
  b.hipRoof('matte', SLATE, XE + 17, 22, 0, 34.6, 7.4, WO * 2 + 0.6, 0, 0.72);
  b.box('matte', STONE_D, XE + 17, 0, 0, 34.4, 3.0, WO * 2 + 0.4);
  b.box('matte', STONE_L, XE + 17, 21.0, 0, 35.2, 1.2, WO * 2 + 1.2);
  // North wing (Richelieu) and south wing (Denon)
  for (const s of [-1, 1]) {
    b.box('matte', STONE_P, XC, 0, s * WZ, XL, 21, WW);
    b.hipRoof('matte', SLATE, XC, 21, s * WZ, XL + 0.6, 6.8, WW + 0.6, 0, 0.86);
    b.box('matte', STONE_D, XC, 0, s * WZ, XL + 0.4, 3.0, WW + 0.4);
    b.box('matte', STONE_L, XC, 20.0, s * WZ, XL + 1.0, 1.15, WW + 1.0);
    // the long wings carry on west around the Place du Carrousel, stepping outward to the Marsan / Flore pavilions
    b.box('matte', STONE_P, XW - 26, 0, s * (WZ + 12), 52, 20, WW);
    b.hipRoof('matte', SLATE, XW - 26, 20, s * (WZ + 12), 52.6, 6.2, WW + 0.6, 0, 0.86);
    b.box('matte', STONE_P, XW - 76, 0, s * (WZ + 28), 52, 20, WW);
    b.hipRoof('matte', SLATE, XW - 76, 20, s * (WZ + 28), 52.6, 6.2, WW + 0.6, 0, 0.86);
    pavilion(XW - 104, s * (WZ + 30), 25, 25, 23.5, 8.2, 0.5);
    b.windows(XW - 26, 10.6, s * (WZ + 12 - WW / 2 - 0.06), 50, 14, 12, 3, s > 0 ? Math.PI : 0, { glass: GLASS, lit: LIT, litChance: 0.3, frame: STONE_D, pad: 0.2, offset: 0.05, seed: 31 + s });
    b.windows(XW - 76, 10.6, s * (WZ + 28 - WW / 2 - 0.06), 50, 14, 12, 3, s > 0 ? Math.PI : 0, { glass: GLASS, lit: LIT, litChance: 0.3, frame: STONE_D, pad: 0.2, offset: 0.05, seed: 33 + s });
  }

  // west corner pavilions (both wings)
  pavilion(XW + 11.5, -WZ, 23, 23.5, 23.5, 8.2, 0.5);
  pavilion(XW + 11.5, WZ, 23, 23.5, 23.5, 8.2, 0.5);
  // Projecting west pavilions face both the Carrousel and the courtyard.
  for (const side of [-1, 1]) {
    for (const [x, z, rot] of [[XW, side * WZ, -Math.PI / 2], [XW + 11.5, side * (WZ - 11.75), side > 0 ? Math.PI : 0]]) {
      b.windows(x, 16, z, 21, 11.8, 5, 2, rot, { wall: STONE_L, pad: .2 });
      for (let k = -2; k <= 2; k++) {
        const [px, pz] = fu(x, z, rot, k * 4.2, .32);
        archWin(b, px, .35, pz, rot, 2.8, 7.8, GLASS, 'glass', .06, false, STONE_D);
      }
      b.entrance(x + Math.sin(rot) * .42, z + Math.cos(rot) * .42, rot, 2.6, 4.4, { trim: STONE_L, y0: .1 });
      b.box('matte', STONE_D, x, 9, z, 23.2, .55, .88, rot);
      for (let k = -2.5; k <= 2.5; k++) {
        const [px, pz] = fu(x, z, rot, k * 4.2, .19);
        b.box('matte', STONE_P, px, .2, pz, .65, 22, .65, rot);
      }
    }
  }
  // east wing central pavilion (Sully) with pediment & sign
  pavilion(XE - 2.5, 0, 13, 28, 25.5, 9.0, 0.55, STONE_L);
  fpoly(b, 'matte', STONE_L, XE - 9.05, 25.5, 0, -Math.PI / 2, [[-8.4, 0], [8.4, 0], [0, 4.4]], 0.02);
  disc(b, 'matte', STONE_D, XE - 9.1, 27.3, 0, -Math.PI / 2, 1.1, 12, 0.03);
  archWin(b, XE - 9.1, 0.2, 0, -Math.PI / 2, 6.4, 10.6, '#3a2f22', 'gloss', 0.08, false, STONE_D, 0.5);
  archWin(b, XE - 9.14, 0.6, 0, -Math.PI / 2, 4.6, 9.0, '#b98d4a', 'emissive', 0.12);
  for (const bz of [-8.6, 8.6]) b.windows(XE - 9.1, 17.6, bz, 5.6, 4.6, 2, 1, -Math.PI / 2, { glass: GLASS, lit: LIT, litChance: 0.5, frame: STONE_D, pad: 0.16, offset: 0.06 });
  // North wing central pavilion (Richelieu)
  const PF = WI - 2.9; // pavilion front face
  pavilion(-3, -(WI - 0.6), 27, 4.6, 24.0, 7.6, 0.5);
  fpoly(b, 'matte', STONE_L, -3, 24.0, -PF - 0.04, 0, [[-9.0, 0], [9.0, 0], [0, 4.4]], 0.02);
  disc(b, 'matte', STONE_D, -3, 25.8, -PF + 0.01, 0, 1.1, 12, 0.03);
  for (const ox of [-7.8, 7.8]) {
    archWin(b, -3 + ox, 4.6, -PF - 0.08, 0, 3.2, 7.6, GLASS, 'glass', 0.04, false, STONE_D, 0.35);
    archWin(b, -3 + ox, 14.2, -PF - 0.08, 0, 3.2, 5.6, LIT, 'emissive', 0.04, false, STONE_D, 0.35);
  }
  // South wing central pavilion (Denon) with pediment & dome
  pavilion(-5, WI - 0.6, 27, 4.6, 25.0, 4.2, 0.6);
  b.cyl('matte', STONE_L, -5, WZ, 8.0, 8.0, 28.6, 3.6, 12);
  b.smoothSphere('matte', '#5e6874', -5, 32.2, WZ, 8.4, 7.6, 8.4, 14, 7);
  b.cyl('metal', '#b8a26a', -5, WZ, 1.1, 0.3, 39.4, 2.4, 6);
  b.sphere('metal', '#c9b277', -5, 42.2, WZ, 0.5, 0.5, 0.5, 6, 4);
  fpoly(b, 'matte', STONE_L, -5, 25.0, PF + 0.04, Math.PI, [[-9.0, 0], [9.0, 0], [0, 4.4]], 0.02);
  for (const ox of [-7.8, 0, 7.8]) {
    archWin(b, -5 + ox, 4.6, PF + 0.08, Math.PI, 3.2, 7.4, ox === 0 ? LIT : GLASS, ox === 0 ? 'emissive' : 'glass', 0.04, false, STONE_D, 0.35);
  }

  // --- repeating classical bays with pilasters & arched windows ---
  const bays = (cx: number, cz: number, rot: number, halfLen: number, bay: number, wallY: number, skip?: (u: number) => boolean, seed = 1): void => {
    const n = Math.floor((halfLen * 2) / bay);
    for (let i = 0; i < n; i++) {
      const u = -halfLen + (i + 0.5) * bay;
      if (skip && skip(u)) continue;
      const lit = ((i * 7 + seed * 3) % 6) === 0;
      // ground-floor tall arched window
      const [ax, az] = fu(cx, cz, rot, u, 0.03);
      archWin(b, ax, 5.4, az, rot, 2.9, 6.6, lit ? LIT : GLASS, lit ? 'emissive' : 'glass', 0.04, false, STONE_D, 0.36, 6);
      // upper rectangular window
      const [ux, uz] = fu(cx, cz, rot, u, 0.06);
      frect(b, 'matte', STONE_D, ux, 14.4, uz, rot, -1.65, -2.25, 1.65, 2.25, 0);
      frect(b, lit ? 'emissive' : 'glass', lit ? '#9a7840' : '#33414f', ux, 14.4, uz, rot, -1.35, -1.95, 1.35, 1.95, 0.03);
      frect(b, 'matte', STONE_L, ux, 14.4, uz, rot, -0.08, -1.95, 0.08, 1.95, 0.05);
      // pilaster between bays
      const [px, pz] = fu(cx, cz, rot, u + bay / 2, 0.16);
      if (Math.abs(u + bay / 2) < halfLen - 0.3) b.box('matte', STONE_L, px, 3.6, pz, 0.85, wallY - 4.4, 0.38, rot);
      // balustrade block above cornice
      const [bx, bz] = fu(cx, cz, rot, u, 0.0);
      b.box('matte', STONE_L, bx, wallY + 0.1, bz, 1.4, 0.95, 0.25, rot);
    }
  };
  bays(XE, 0, -Math.PI / 2, WI, 6.6, 21.0, (u) => Math.abs(u) < 14.4 || Math.abs(u) > 40, 1); // east wing court face
  bays(XC, -WI, 0, XL / 2, 6.8, 20.0, (u) => (u > -18 && u < 12) || (u < -XL / 2 + 23), 2); // north wing court face
  bays(XC, WI, Math.PI, XL / 2, 6.8, 20.0, (u) => (u > -17 && u < 7) || (u < -XL / 2 + 23), 3); // south wing court face
  // outer faces (simpler window grids)
  b.windows(XE + 34.1, 11.2, 0, WO * 2 - 4, 15, 28, 3, Math.PI / 2, { glass: GLASS, lit: LIT, litChance: 0.3, frame: STONE_D, pad: 0.2, offset: 0.05, seed: 23 });
  b.windows(XC, 11.2, -WO - 0.1, XL - 2, 14, 22, 3, Math.PI, { glass: GLASS, lit: LIT, litChance: 0.3, frame: STONE_D, pad: 0.22, offset: 0.05, seed: 24 });
  b.windows(XC, 11.2, WO + 0.1, XL - 2, 14, 22, 3, 0, { glass: GLASS, lit: LIT, litChance: 0.3, frame: STONE_D, pad: 0.22, offset: 0.05, seed: 25 });

  // --- signs ---
  billboard(b, 'LOUVRE', XE - 9.3, 21.6, 0, 8.8, 4.1, -Math.PI / 2, { bg: '#241d15', bg2: '#352b1e', fg: '#f4e3c0', accent: '#d9b36a', pattern: 'glow', font: 'serif', border: true }, '#15110c');
  billboard(b, 'LOUVRE', -5, 21.2, PF - 0.14, 8.4, 3.9, Math.PI, { bg: '#241d15', bg2: '#352b1e', fg: '#f4e3c0', accent: '#d9b36a', pattern: 'glow', font: 'serif', border: true }, '#15110c');

  // --- I. M. Pei glass pyramid + two smaller pyramids ---
  const PG = '#8fc2e8';
  // central pyramid on a low stone curb with a water moat
  squareRing(b, 'gloss', '#2f6f9a', 0, 0, 17.5, 18.2, 0.12);
  squareRing(b, 'matte', '#d2cab9', 0, 0, 18.2, 20.4, 0.16);
  glassPyramid(b, 0, 0, 17.5, 21.6, 0.55, PG, true);
  b.sphere('emissive', '#a87830', 0, 3.2, 0, 1.5, 1.5, 1.5, 8, 5);
  // smaller pyramids flanking the central one to the west
  for (const sz of [-1, 1]) {
    squareRing(b, 'gloss', '#2f6f9a', -21.5, sz * 15.2, 6.5, 7.4, 0.115);
    squareRing(b, 'matte', '#d2cab9', -21.5, sz * 15.2, 7.4, 8.6, 0.15);
    glassPyramid(b, -21.5, sz * 15.2, 6.5, 8.6, 0.55, '#9ccbe9', false);
  }
  // triangular reflecting pools
  for (const sz of [-1, 1]) {
    const tri: [number, number][] = [[-24, sz * 28.6], [12, sz * 28.6], [-5, sz * 23.2]];
    const ct = [-5.7, sz * 26.8];
    const P = (p: [number, number], k: number): V3 => [ct[0] + (p[0] - ct[0]) * k, 0, ct[1] + (p[1] - ct[1]) * k];
    b.tri('matte', '#d6cebd', [P(tri[0], 1.07)[0], 0.105, P(tri[0], 1.07)[2]], [P(tri[1], 1.07)[0], 0.105, P(tri[1], 1.07)[2]], [P(tri[2], 1.07)[0], 0.105, P(tri[2], 1.07)[2]], [0, 1, 0]);
    b.tri('gloss', '#2f6f9e', [tri[0][0], 0.13, tri[0][1]], [tri[1][0], 0.13, tri[1][1]], [tri[2][0], 0.13, tri[2][1]], [0, 1, 0]);
  }
  // small "PYRAMIDE" plaque
  b.box('matte', '#2a2f35', -14.6, 0.07, 20.4, 0.3, 1.25, 0.3);
  billboard(b, 'PYRAMIDE', -14.6, 1.5, 20.6, 5.0, 1.02, 0, { bg: '#141b24', bg2: '#1f2a38', fg: '#eef4fa', accent: '#8fc0e6', font: 'sans', border: true }, '#0d1117');
}

/* ------------------------------ Musée d'Orsay ------------------------------ */
function buildOrsay(b: LandmarkBatch): void {
  const ST = '#d8cbb2', ST_L = '#e3d8c1', ST_D = '#c2b398', IRON = '#2c3138', GLASS = '#3a5165', LIT = '#8a6a38', SLATE = '#59636f';
  flatRect(b, 'matte', '#c6bdac', 0, 24, 178, 26, 0.05); // parvis
  // --- long flanking wings ---
  for (const s of [-1, 1]) {
    const wx = s * 65.5; // x 46..85 (length 39)
    b.box('matte', ST, wx, 0, 0, 39, 21.5, 44);
    b.box('matte', ST_D, wx, 0, 0, 39.4, 3.2, 44.4);
    b.box('matte', ST_L, wx, 19.6, 0, 40.2, 1.2, 45.0);
    b.hipRoof('matte', SLATE, wx, 21.5, 0, 39.6, 4.4, 43.0, 0, 0.9);
    // balustrade along the roofline
    balustrade(b, wx - 19.4, 12.8, wx + 19.4, 12.8, 22.6, 1.1, 2.2, ST_L, 0.3);
    // facade bays: 2 rows of arched windows + pilasters
    for (let k = 0; k < 6; k++) {
      const u = -16.25 + k * 6.5;
      const [ax, az] = fu(wx, 22.0, 0, u, 0.03);
      const lit = (k + (s > 0 ? 1 : 0)) % 4 === 1;
      archWin(b, ax, 3.3, az, 0, 3.5, 6.2, lit ? LIT : GLASS, lit ? 'emissive' : 'glass', 0.04, false, ST_D, 0.38, 7);
      archWin(b, ax, 11.4, az, 0, 3.5, 6.0, lit ? '#9a7840' : '#41566a', lit ? 'emissive' : 'glass', 0.04, false, ST_D, 0.38, 7);
      // mullion cross
      frect(b, 'matte', IRON, ax, 3.3, az, 0, -0.08, 0, 0.08, 9.2, 0.07);
      const [px, pz] = fu(wx, 22.0, 0, u + 3.25, 0.16);
      b.box('matte', ST_L, px, 3.2, pz, 0.95, 16.6, 0.42);
    }
    // outer side windows
    b.windows(s * 85.08, 11.2, 0, 36, 13, 8, 3, s > 0 ? Math.PI / 2 : -Math.PI / 2, { glass: GLASS, lit: LIT, litChance: 0.3, frame: ST_D, pad: 0.18, offset: 0.05, seed: s > 0 ? 31 : 32 });
  }
  // --- intermediate pavilions & clock towers flanking the central arch ---
  for (const s of [-1, 1]) {
    const cx = s * 35.0;
    b.box('matte', ST_L, cx, 0, 1.5, 22, 31, 27); // x 24..46, z -12..15
    b.box('matte', ST_D, cx, 0, 1.7, 22.5, 3.4, 27.4);
    b.box('matte', ST_L, cx, 28.4, 1.5, 23.2, 1.6, 28.0);
    b.box('matte', ST, cx, 30.0, 0.0, 20.0, 2.4, 22.0);
    // stepped parapet & corner finials
    b.box('matte', ST_L, cx, 32.4, 1.6, 16.0, 1.2, 25.0);
    for (const ox of [-10, 10]) {
      b.box('matte', ST_L, cx + ox, 31.6, 14.0, 1.6, 3.4, 1.6);
      b.sphere('matte', ST_L, cx + ox, 35.6, 14.0, 0.6, 0.7, 0.6, 6, 4);
    }
    // huge arched windows at the lower level
    archWin(b, cx, 3.0, 15.08, 0, 9.2, 12.4, GLASS, 'glass', 0.04, false, ST_D, 0.55, 9);
    frect(b, 'matte', IRON, cx, 3.0, 15.09, 0, -0.1, 0, 0.1, 14.2, 0.08);
    frect(b, 'matte', IRON, cx, 9.2, 15.09, 0, -4.4, -0.1, 4.4, 0.1, 0.08);
    // big round clock
    clockFace(b, cx, 25.4, 15.12, 0, 3.7, '#d8cfb8', '#b08c44', (10 / 12) * TAU, (10 / 60) * TAU, 0.07, 'metal');
    // pediment over the clock stage
    fpoly(b, 'matte', ST_L, cx, 32.8, 14.6, 0, [[-9.6, 0], [9.6, 0], [0, 4.2]], 0.05);
    disc(b, 'matte', ST_D, cx, 34.2, 14.72, 0, 0.9, 10, 0.02);
  }
  // --- central pavilion with the great arched window ---
  b.box('matte', ST, 0, 0, 2.0, 48, 31, 29); // x -24..24, z -12.5..16.5
  b.box('matte', ST_D, 0, 0, 2.2, 48.6, 3.6, 29.4);
  b.box('matte', ST_D, 0, 26.2, 2.0, 48.5, 0.45, 29.4);
  b.box('matte', ST_L, 0, 31.0, 2.0, 49.6, 1.4, 30.1);
  // great arch window
  archWin(b, 0, 4.6, 16.55, 0, 19.6, 21.6, GLASS, 'glass', 0.05, false, ST_D, 1.0, 12);
  // iron mullions
  for (let i = -3; i <= 3; i++) frect(b, 'matte', IRON, i * 2.75, 4.6, 16.56, 0, -0.11, 0, 0.11, 17.6, 0.1);
  for (const y of [8.4, 12.2, 16.0, 19.8]) frect(b, 'matte', IRON, 0, 4.6, 16.56, 0, -9.4, y, 9.4, y + 0.2, 0.1);
  // radial fan in the arch head
  disc(b, 'emissive', '#7d6638', 0, 16.4, 16.6, 0, 2.2, 12, 0.08);
  for (let i = 1; i < 8; i++) {
    const a = (i / 8) * Math.PI, ca = Math.cos(a), sa = Math.sin(a), w = 0.1;
    fpoly(b, 'matte', IRON, 0, 16.4, 16.6, 0, [[ca * 2.2 - sa * w, sa * 2.2 + ca * w], [ca * 2.2 + sa * w, sa * 2.2 - ca * w], [ca * 9.6 + sa * w, sa * 9.6 - ca * w], [ca * 9.6 - sa * w, sa * 9.6 + ca * w]], 0.08);
  }
  // colonnade / pilasters flanking the arch
  for (const ox of [-12.2, -10.4, 10.4, 12.2]) {
    b.box('matte', ST_L, ox, 3.0, 17.0, 1.1, 22.4, 1.1);
    b.box('matte', ST_L, ox, 25.2, 17.05, 1.6, 0.9, 1.5);
    b.box('matte', ST_D, ox, 2.7, 17.0, 1.5, 1.4, 1.5);
  }
  // big name sign on the frieze above the great arch
  billboard(b, 'MUSEE\nD\'ORSAY', 0, 28.55, 16.56, 11.2, 4.7, 0, { bg: '#231f1a', bg2: '#342d23', fg: '#f6e8c6', accent: '#e0b96a', pattern: 'glow', font: 'serif', border: true }, '#14110d');
  // triangular pediment with sculptural relief (sits on the cornice at y=32.4)
  fpoly(b, 'matte', ST_L, 0, 32.4, 16.86, 0, [[-23.6, 0], [23.6, 0], [0, 8.4]]);
  fpoly(b, 'matte', ST_D, 0, 32.9, 16.92, 0, [[-20.2, 0], [20.2, 0], [0, 6.8]]);
  // relief group: central allegorical figure with flanking figures
  const RL = '#d2c5aa';
  b.cyl('matte', RL, 0, 17.1, 0.85, 0.5, 34.1, 3.0, 7);
  b.sphere('matte', RL, 0, 37.7, 17.1, 0.62, 0.65, 0.55, 8, 5);
  for (const s of [-1, 1]) {
    b.sphere('matte', RL, s * 5.2, 35.1, 17.1, 1.7, 0.9, 0.6, 8, 5);
    b.sphere('matte', RL, s * 3.8, 36.1, 17.15, 0.55, 0.58, 0.5, 7, 4);
    b.sphere('matte', RL, s * 9.6, 34.5, 17.05, 1.6, 0.75, 0.55, 8, 4);
  }
  // flagpoles with French tricolour flags
  const FR = ['#1f3a8a', '#f2efe8', '#c8202a'];
  for (const s of [-1, 1]) {
    b.cyl('metal', '#d8d2c2', s * 9.5, 15.0, 0.17, 0.1, 37.2, 11.6, 5);
    b.sphere('metal', '#d9b35a', s * 9.5, 48.95, 15.0, 0.2, 0.2, 0.2, 6, 4);
    for (let ci = 0; ci < 3; ci++) frect(b, 'gloss', FR[ci], s * 9.5, 46.0, 15.22, 0, 0.17 + ci * 1.25, 0, 0.17 + (ci + 1) * 1.25, 2.7, 0);
  }
  // --- glass-vaulted great nave roof behind ---
  const VX0 = -64, VX1 = 64, VZ = -21, VR = 13.5, VY = 20.5, VH = 12.0, N = 8;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI, a1 = ((i + 1) / N) * Math.PI;
    const z0 = VZ + Math.cos(a0) * VR, y0 = VY + Math.sin(a0) * VH;
    const z1 = VZ + Math.cos(a1) * VR, y1 = VY + Math.sin(a1) * VH;
    const hint: V3 = [0, Math.sin((a0 + a1) / 2) + 0.3, Math.cos((a0 + a1) / 2)];
    b.quad('glass', '#7fa3bd', [VX0, y0, z0], [VX1, y0, z0], [VX1, y1, z1], [VX0, y1, z1], hint);
  }
  // metal ribs, purlins & end walls
  for (let r = 0; r <= 6; r++) {
    const rx = VX0 + (r / 6) * (VX1 - VX0);
    let prev: V3 = [rx, VY, VZ + VR];
    for (let i = 1; i <= N; i++) {
      const a = (i / N) * Math.PI;
      const p: V3 = [rx, VY + Math.sin(a) * VH, VZ + Math.cos(a) * VR];
      b.tube('metal', IRON, prev, p, r === 0 || r === 6 ? 0.42 : 0.3, 4);
      prev = p;
    }
  }
  for (const a of [0.35, 0.8, 1.25, 1.9, 2.35, 2.8]) {
    b.tube('metal', '#3a4048', [VX0, VY + Math.sin(a) * VH, VZ + Math.cos(a) * VR], [VX1, VY + Math.sin(a) * VH, VZ + Math.cos(a) * VR], 0.16, 4);
  }
  // north range along the quay (the building is 74-88 m deep in reality; this side faces the Seine)
  b.box('matte', ST, 0, 0, -30, 170, 21.5, 18.0);
  b.box('matte', ST_D, 0, 0, -30, 170.4, 3.2, 18.4);
  b.box('matte', ST_L, 0, 20.4, -30, 171.2, 1.1, 19.0);
  balustrade(b, -84, -39.2, 84, -39.2, 21.5, 1.1, 2.2, ST_L, 0.3);
  // --- north (Seine) facade: tall arched windows with iron canopies over the doors ---
  for (let k = 0; k < 9; k++) {
    const u = -72 + k * 18;
    const lit = k % 4 === 1;
    archWin(b, u, 3.4, -39.06, Math.PI, 9.6, 13.4, lit ? '#8f7440' : GLASS, lit ? 'emissive' : 'glass', 0.05, false, ST_D, 0.62, 9);
    for (const i of [-1, 0, 1]) frect(b, 'matte', IRON, u + i * 2.3, 3.4, -39.12, Math.PI, -0.08, 0, 0.08, 15.6, 0.08);
    for (const y of [7.4, 11.0, 14.4]) frect(b, 'matte', IRON, u, y, -39.12, Math.PI, -4.6, -0.08, 4.6, 0.08, 0.08);
    b.entrance(u, -39.28, Math.PI, 7.6, 4.3, { trim: ST_L, door: IRON, leaves: 5, y0: .04 });
    for (const side of [-1, 1]) {
      b.box('matte', ST_L, u + side * 5.7, .12, -39.2, 1.05, 20.2, .92);
      b.box('matte', ST_D, u + side * 5.7, 16.2, -39.2, 1.42, .8, 1.3);
    }
    b.box('metal', IRON, u, 5.3, -40.7, 10.6, 0.14, 3.1, 0, { bottom: true });
    b.box('glass', '#6a879c', u, 5.44, -40.7, 10.2, 0.06, 2.8);
    for (const sd of [-1, 1]) b.tube('metal', IRON, [u + sd * 5.0, 5.4, -42.1], [u + sd * 5.0, 7.9, -39.1], 0.07, 4);
  }
  // end gables under the vault
  for (const s of [-1, 1]) {
    const ex = s * VX1;
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI, a1 = ((i + 1) / N) * Math.PI;
      fpoly(b, 'matte', ST_D, ex, VY, VZ, s > 0 ? Math.PI / 2 : -Math.PI / 2, [[Math.cos(a0) * VR, Math.sin(a0) * VH], [Math.cos(a1) * VR, Math.sin(a1) * VH], [0, 0]], 0);
    }
    disc(b, 'emissive', '#6a5630', ex + s * 0.5, VY + 4.5, VZ, s > 0 ? Math.PI / 2 : -Math.PI / 2, 2.4, 12, 0.02);
  }
}

/* ------------------------------ Sainte-Chapelle ------------------------------ */
function buildSainteChapelle(b: LandmarkBatch): void {
  const ST = '#d4cab4', ST_L = '#e1d8c4', ST_D = '#b9ae97', LEAD = '#56606b', LEAD_D = '#48525d';
  const JEWEL = ['#1c2f78', '#7a1226', '#7c5a14', '#0f5a3a', '#4a1f86'];
  // Palais de Justice island terrace under the chapel (keeps it from floating on the coarse Seine polygon).
  flatRect(b, 'matte', '#c7bfae', 0, -2, 58, 56, 0.035);
  flatRect(b, 'matte', '#8fa477', -24, -2, 8, 48, 0.045);
  flatRect(b, 'matte', '#8fa477', 24, -2, 8, 48, 0.045);
  flatRect(b, 'matte', '#c8c0ae', 0, 20.5, 26, 12, 0.05); // parvis
  /* --- west facade block (z +10.5..+16) --- */
  const zF = 16;
  b.box('matte', ST, 0, 0, 13.2, 17, 20.5, 5.6); // z 10.4..16
  b.box('matte', ST_D, 0, 0, 13.75, 17.5, 2.4, 4.9);
  // gable
  fpoly(b, 'matte', ST_L, 0, 20.5, zF + 0.06, 0, [[-8.6, 0], [8.6, 0], [5.6, 5.2], [0, 10.2], [-5.6, 5.2]]);
  b.box('matte', ST_D, 0, 20.5, zF + 0.12, 18.0, 0.55, 0.4);
  // gallery arcade band
  b.box('matte', ST_L, 0, 16.3, zF + 0.15, 17.6, 0.5, 0.7);
  for (let i = -3; i <= 3; i++) {
    archWin(b, i * 2.25, 16.9, zF + 0.3, 0, 1.25, 2.9, '#3a4654', 'glass', 0.0, true);
  }
  // portal (layered pointed arches)
  fpoly(b, 'matte', ST_L, 0, 0, zF + 0.07, 0, archPts(5.6, 9.4, true, 10));
  fpoly(b, 'matte', ST_D, 0, 0, zF + 0.07, 0, archPts(4.7, 8.7, true, 10), 0.05);
  fpoly(b, 'gloss', '#2d2925', 0, 0.05, zF + 0.07, 0, archPts(3.8, 7.8, true, 10), 0.1);
  fpoly(b, 'matte', ST_L, 0, 4.7, zF + 0.07, 0, archPts(3.2, 3.0, true, 8), 0.15);
  frect(b, 'matte', '#4b3524', 0, 0.1, zF + 0.07, 0, -1.35, 0, 1.35, 4.4, 0.14);
  disc(b, 'matte', ST_D, 0, 4.45, zF + 0.25, 0, 0.5, 8, 0);
  fpoly(b, 'matte', ST_L, 0, 9.1, zF + 0.05, 0, [[-3.3, 0], [3.3, 0], [0, 3.2]]);
  // rose window in gable
  roseWin(b, 0, 23.6, zF + 0.1, 0, 2.35, ST_L, JEWEL[0], 0.04, 'emissive');
  // corner buttresses & pinnacles
  for (const s of [-1, 1]) {
    b.box('matte', ST_L, s * 8.4, 0, zF - 0.3, 1.8, 25.5, 1.8);
    b.box('matte', ST_L, s * 8.4, 25.5, zF - 0.3, 1.5, 3.4, 1.5);
    b.cone('matte', ST_D, s * 8.4, zF - 0.3, 1.1, 28.9, 5.4, 4);
    b.sphere('metal', '#b59d5c', s * 8.4, 34.5, zF - 0.3, 0.22, 0.3, 0.22, 5, 4);
  }

  /* --- nave: stone core with tall stained-glass lancets & buttress piers --- */
  b.box('matte', ST, 0, 0, -0.8, 13.2, 25.5, 22.6); // z -12.1..+10.5
  b.box('matte', ST_D, 0, 0, -0.8, 13.6, 2.0, 23.0);
  b.box('matte', ST_L, 0, 23.4, -0.8, 13.6, 0.9, 23.0);
  // parapet cresting
  for (let i = 0; i < 8; i++) frect(b, 'matte', ST_L, 6.5, 25.2, -11 + i * 3.0, Math.PI / 2, -0.5, 0, 0.5, 1.1, 0);
  // side lancets (4 bays per side)
  const bayZ = [8.6, 2.9, -2.8, -8.5];
  for (const s of [-1, 1] as const) {
    const rot = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    bayZ.forEach((z, i) => {
      const col = JEWEL[(i + (s > 0 ? 0 : 2)) % JEWEL.length];
      gothicWin(b, s * 6.6, 5.2, z, rot, 3.3, 16.8, col, ST_L, 'emissive', 0.07, 2);
      // bright inner panes for depth
      gothicWin(b, s * 6.6, 6.0, z, rot, 1.2, 13.0, JEWEL[(i + 1) % JEWEL.length], col, 'emissive', 0.085, 1);
    });
    // buttress piers between bays with tall pinnacles
    for (const z of [10.4, 5.75, 0.05, -5.65, -11.4]) {
      const px = s * 7.25;
      b.box('matte', ST_L, px, 0, z, 1.4, 26.4, 1.15);
      b.box('matte', ST_D, px, 0, z, 1.8, 4.6, 1.5);
      b.box('matte', ST_L, px, 26.4, z, 1.25, 2.4, 1.0);
      b.cone('matte', ST, px, z, 0.9, 28.8, 5.2, 4);
      b.sphere('metal', '#b59d5c', px, 34.2, z, 0.18, 0.26, 0.18, 5, 4);
    }
  }
  // steep lead roof
  b.gable('matte', LEAD, 0, 25.4, -0.6, 14.2, 9.4, 22.4);
  b.tube('metal', '#8b97a3', [0, 34.6, 10.2], [0, 34.6, -11.2], 0.24, 4);
  // small roof dormers / lucarnes
  for (const z of [4.4, -2.4, -8.2]) for (const s of [-1, 1]) {
    b.box('matte', ST_L, s * 3.4, 28.4, z, 0.9, 2.4, 1.6);
    b.cone('matte', LEAD_D, s * 3.4, z, 0.9, 30.8, 1.6, 4);
    fpoly(b, 'emissive', JEWEL[0], s * 3.4 + s * 0.47, 28.8, z, s > 0 ? Math.PI / 2 : -Math.PI / 2, [[-0.35, 0], [0.35, 0], [0, 1.4]], 0);
  }

  /* --- apse (z -12..-17) with stained glass & conical roof --- */
  const az = -12;
  b.cyl('matte', ST, 0, az, 6.6, 6.6, 0, 25.5, 8);
  b.cyl('matte', ST_D, 0, az, 6.95, 6.95, 0, 2.0, 8);
  b.cyl('matte', LEAD, 0, az, 7.1, 0.3, 25.4, 9.3, 8);
  for (let k = 0; k < 3; k++) {
    const a = Math.PI + (k - 1) * 0.72;
    const wx = Math.cos(a) * 6.62, wz = az + Math.sin(a) * 6.62, rot = Math.PI / 2 - a;
    gothicWin(b, wx, 5.2, wz, rot, 2.9, 16.4, JEWEL[(k + 1) % JEWEL.length], ST_L, 'emissive', 0.08, 2);
    const bx = Math.cos(a + 0.36) * 7.3, bz = az + Math.sin(a + 0.36) * 7.3;
    b.box('matte', ST_L, bx, 0, bz, 1.2, 26.4, 1.0, rot);
    b.cone('matte', ST, bx, bz, 0.8, 26.4, 5.4, 4);
  }
  /* --- slender flèche spire to 75 m --- */
  b.cyl('matte', LEAD_D, 0, -3, 1.75, 1.4, 33.2, 8.4, 8);
  b.cyl('metal', '#7c8996', 0, -3, 1.3, 0.05, 41.4, 33.6, 8, { cap: false });
  for (const [ox, oz] of [[2.7, -0.7], [-2.7, -0.7], [2.7, -5.3], [-2.7, -5.3]]) {
    b.box('matte', LEAD_D, ox, 33.4, oz, 0.95, 3.8, 0.95);
    b.cone('metal', '#7c8996', ox, oz, 0.6, 37.2, 4.6, 4);
  }
  b.sphere('metal', '#c9b277', 0, 75.4, -3, 0.3, 0.42, 0.3, 6, 4);
  b.box('metal', '#c9b277', 0, 75.0, -3, 0.16, 1.9, 0.16);
  // gallery of small arches at spire base
  b.cyl('matte', ST_L, 0, -3, 2.15, 2.15, 33.2, 0.5, 8);

  /* --- name plaque on a small parvis lectern --- */
  b.box('matte', '#8f897e', -4.0, 0.05, 19.6, 0.35, 1.0, 0.35);
  b.box('matte', '#8f897e', 4.0, 0.05, 19.6, 0.35, 1.0, 0.35);
  billboard(b, 'SAINTE-\nCHAPELLE', 0, 3.0, 19.6, 8.4, 3.85, 0, { bg: '#1c1a17', bg2: '#2b2721', fg: '#f3e3c2', accent: '#d8b56a', pattern: 'glow', font: 'serif', border: true }, '#6c6558');
}

/* ------------------------------ Centre Pompidou ------------------------------ */
function buildPompidou(b: LandmarkBatch): void {
  const WHITE = '#e9ecef', STEEL = '#c9ced4', GLASS = '#2c4256', LIT = '#6e5830';
  flatRect(b, 'matte', '#c2bfb8', 0, 45, 156, 34, 0.06); // plaza
  flatRect(b, 'matte', '#b3b0aa', 0, 45, 1.6, 34, 0.07);

  /* --- main raised glass box: x -76..76, z -24..26, y 4..42 --- */
  b.box('matte', '#bfc3c8', 0, 0, 0, 154, 4.2, 51); // podium / recessed ground floor
  b.windows(0, 2.1, 25.56, 144, 3.4, 22, 1, 0, { glass: '#22303c', lit: '#9c7a46', litChance: 0.32, pad: 0.08, offset: 0.04, seed: 51 });
  const floors = [4.2, 10.4, 18.6, 26.8, 35.0, 42.0];
  for (const y of floors) b.box('matte', WHITE, 0, y - 0.42, 0.5, 155, 0.84, 52.4); // white floor slabs
  // glass curtain wall bands on the front (+Z at z=25.6)
  for (let f = 0; f < 4; f++) {
    const y0 = floors[f + 1] + 0.0, y1 = floors[f + 2] - 0.42, cy = (y0 + y1) / 2, hh = y1 - y0;
    b.windows(0, cy, 25.6, 148, hh, 24, 2, 0, { glass: GLASS, lit: LIT, litChance: 0.13, frame: WHITE, pad: 0.05, offset: 0.03, seed: 60 + f });
  }
  // sides & back glass
  for (const s of [-1, 1]) {
    const rot = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    for (let f = 0; f < 4; f++) {
      const y0 = floors[f + 1], y1 = floors[f + 2] - 0.42, cy = (y0 + y1) / 2, hh = y1 - y0;
      b.windows(s * 74.3, cy, 1, 45, hh, 7, 2, rot, { glass: GLASS, lit: LIT, litChance: 0.12, frame: WHITE, pad: 0.06, offset: 0.03, seed: 70 + f });
    }
  }
  b.windows(0, 23, -25.75, 152, 37, 44, 6, Math.PI, { style: 2, wall: STEEL, pad: .04, seed: 81 });
  for (let i = -3; i <= 3; i++) {
    b.entrance(i * 22, -25.56, Math.PI, 5.8, 3.3, { trim: STEEL, door: GLASS, leaves: 4, y0: .06 });
  }

  /* --- giant white structural columns (poteaux) + gerberette brackets + facade beams --- */
  const colX = [-77, -55, -33, -11, 11, 33, 55, 77];
  for (const cx of colX) {
    for (const cz of [30.4, -23.8]) {
      b.cyl('gloss', WHITE, cx, cz, 0.95, 0.8, 0, 44.2, 8);
      b.box('metal', '#aeb4bb', cx, 0, cz, 2.4, 0.5, 2.4);
    }
    // brackets (gerberettes) reaching from the front column back to the floor slabs
    b.tube('gloss', WHITE, [cx, 39.6, 30.4], [cx, 42.4, 26.2], 0.34, 5);
    b.tube('gloss', WHITE, [cx, 35.2, 30.4], [cx, 37.6, 26.2], 0.3, 5);
    b.tube('gloss', WHITE, [cx, 26.8, 30.4], [cx, 26.8, 26.2], 0.26, 5);
  }
  // horizontal white facade beams over the columns (the iconic "cage")
  for (const y of [10.2, 18.4, 26.6, 34.8, 42.0]) {
    b.box('gloss', WHITE, 0, y, 31.0, 158, 0.72, 1.15);
  }
  for (const y of [10.2, 26.6, 42.0]) b.box('gloss', WHITE, 0, y, -24.2, 158, 0.72, 1.15);

  /* --- external mechanical services: blue air, green water, yellow electricity, red escalator --- */
  const RED = '#d92b2b', BLUE = '#1f6fd9', GREEN = '#2e9e58', YEL = '#f2c11d', CYAN = '#22a7c9';
  // Rue Beaubourg looks onto the service side. Carry the exposed structure
  // across this elevation too, with supply risers behind steel X braces.
  const services = [BLUE, BLUE, CYAN, GREEN, BLUE];
  for (let i = 0; i < colX.length - 1; i++) {
    const x = colX[i];
    for (let j = 0; j < 5; j++) {
      const px = x + 2 + j * 3.8 + (j > 2 ? 2 : 0), top = 42 - (j % 3) * 8;
      const color = services[(i + j) % services.length];
      const radius = j === 0 ? 1.05 : .4;
      b.tube('gloss', color, [px, j === 2 ? 4 : .2, -26.9], [px, top, -26.9], radius, 8);
      b.tube('gloss', color, [px, top, -26.9], [px, top, -23], radius, 8);
      for (const y of [4, 12, 20]) b.cyl('metal', STEEL, px, -26.9, radius + .09, radius + .09, y, .24, 8);
    }
    // Paired air intakes bend back up from a low return on the street side.
    for (const offset of [3.6, 14.6]) {
      const mid = x + offset;
      const pipe = (a: number, h: number, c: number, t: number) =>
        b.tube('gloss', BLUE, [mid + a, h, -29.7], [mid + c, t, -29.7], .63, 10);
      for (const side of [-1, 1]) {
        const px = mid + side * 1.55, top = side < 0 ? 17 : 11;
        pipe(side * 1.55, 6, side * 1.55, top);
        b.cyl('metal', STEEL, px, -29.7, .72, .72, top - .22, .24, 12);
        b.cyl('matte', '#1e3340', px, -29.7, .57, .57, top + .02, .02, 12);
      }
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 8, c = (k + 1) * Math.PI / 8;
        pipe(1.55 * Math.cos(a), 6 - 1.55 * Math.sin(a), 1.55 * Math.cos(c), 6 - 1.55 * Math.sin(c));
      }
    }
    for (let k = 0; k < floors.length - 1; k++) {
      const y = floors[k], top = floors[k + 1];
      for (const side of [-1, 1]) {
        b.tube('gloss', WHITE, [x + 11 - side * 11, y, -28.3], [x + 11 + side * 11, top, -28.3], .14, 5);
      }
    }
  }
  for (const x of colX) b.cyl('gloss', WHITE, x, -28.5, .54, .54, 0, 43, 8);
  for (const y of floors) b.box('gloss', WHITE, 0, y, -28.5, 155, .52, .82);
  // Blue air ducts (left)
  b.tube('gloss', BLUE, [-70.5, 4.4, 28.0], [-70.5, 43.2, 28.0], 1.15, 7);
  b.tube('gloss', BLUE, [-70.5, 41.0, 28.0], [-52, 41.0, 28.0], 1.05, 7);
  b.tube('gloss', BLUE, [-52, 41.0, 28.0], [-52, 30.5, 28.0], 1.0, 7);
  b.tube('gloss', BLUE, [-70.5, 17.0, 28.0], [-61, 17.0, 28.0], 0.9, 7);
  for (const y of [9, 21, 33]) b.tube('metal', '#b7c0ca', [-70.5, y, 28.0], [-70.5, y + 0.5, 28.0], 1.28, 7);
  // Blue ventilation cowls on top
  for (const bx of [-72, -66, -60]) {
    b.cyl('metal', '#9aa3ad', bx, 2.0, 1.0, 0.85, 43.4, 1.5, 7);
    b.cyl('gloss', BLUE, bx, 2.0, 0.9, 1.25, 44.9, 1.3, 7);
  }
  // Green water pipes (centre-left, lower)
  for (const gx of [-46, -43.6, -41.2, -38.8]) {
    b.tube('gloss', GREEN, [gx, 4.4, 28.4], [gx, 43.0, 28.4], 0.42, 5);
  }
  b.tube('gloss', GREEN, [-46, 13.0, 28.4], [-38.8, 13.0, 28.4], 0.42, 5);
  b.tube('gloss', GREEN, [-46, 30.5, 28.4], [-38.8, 30.5, 28.4], 0.42, 5);
  // Yellow electricity conduits (right-centre) with horizontal runs
  for (const yx of [-1, 2.4, 5.8]) b.tube('gloss', YEL, [yx, 4.4, 28.2], [yx, 43.4, 28.2], 0.44, 5);
  for (const yy of [14.2, 22.4, 30.6, 38.8]) b.tube('gloss', YEL, [-14, yy, 28.2], [22, yy, 28.2], 0.36, 5);
  b.box('gloss', YEL, 14, 6.2, 28.6, 7, 2.6, 1.0); // switchgear cabinet
  // Cyan flexible duct loop
  b.tube('gloss', CYAN, [64, 4.6, 28.0], [64, 22.0, 28.0], 0.7, 6);
  b.tube('gloss', CYAN, [64, 21.4, 28.0], [56, 30.0, 28.4], 0.6, 6);
  // Red circulation escalator tube (glass tube with red joints and inner red handrail)
  const R0: V3 = [-59, 2.6, 33.0], R1: V3 = [-22, 21.2, 33.4], R2: V3 = [-8, 21.2, 33.4], R3: V3 = [28, 42.8, 33.4], R4: V3 = [42, 42.8, 33.4], R5: V3 = [62, 43.6, 32.8];
  const legs: [V3, V3][] = [[R0, R1], [R1, R2], [R2, R3], [R3, R4], [R4, R5]];
  for (const [a, c] of legs) {
    b.tube('glass', '#a9d4ea', a, c, 2.15, 8);
    b.tube('gloss', RED, [a[0], a[1] - 0.4, a[2] + 0.9], [c[0], c[1] - 0.4, c[2] + 0.9], 0.35, 4);
  }
  for (const p of [R0, R1, R2, R3, R4, R5]) b.smoothSphere('gloss', RED, p[0], p[1], p[2], 2.35, 2.35, 2.35, 8, 5);
  b.tube('gloss', RED, R0, [R0[0], 0.4, R0[2]], 1.9, 8); // entrance drum to the escalator

  /* --- rooftop plant, ducts and antenna --- */
  b.box('metal', '#b9bfc6', -30, 42.4, -8, 16, 2.6, 9);
  b.cyl('metal', '#a9b0b8', -36, -8, 2.0, 1.6, 45.0, 1.4, 8);
  b.cyl('metal', '#a9b0b8', -24, -8, 2.0, 1.6, 45.0, 1.4, 8);
  b.box('gloss', BLUE, 10, 42.4, -10, 12, 2.2, 6);
  b.cyl('gloss', GREEN, 26, -4, 0.9, 0.9, 42.4, 4.2, 7);
  b.cyl('metal', '#9aa1a8', 48, -4, 1.4, 1.0, 42.4, 2.6, 7);
  b.cyl('metal', '#cfd4da', 56, 6, 0.24, 0.1, 42.4, 19.0, 5);
  b.box('metal', '#cfd4da', 56, 55.2, 6, 2.2, 0.18, 0.18);
  b.sphere('emissive', '#ff5a4a', 56, 61.7, 6, 0.38, 0.38, 0.38, 6, 4);
  // yellow crane beam on the roof silhouette
  b.box('gloss', WHITE, -52, 42.4, 2, 0.9, 6.0, 0.9);
  b.box('gloss', YEL, -44, 47.6, 2, 17, 0.7, 0.7);

  /* --- sign fascia + signs --- */
  // big white sign panel raised over the roof centre
  b.box('gloss', WHITE, 0, 40.3, 26.7, 22.4, 8.2, 1.2);
  b.box('metal', '#9aa1a8', 0, 40.3, 27.0, 23.2, 0.35, 1.5);
  b.box('metal', '#9aa1a8', 0, 48.15, 27.0, 23.2, 0.35, 1.5);
  b.sign('CENTRE\nPOMPIDOU', 0, 44.3, 27.36, 19.6, 8.3, 0, { bg: '#f1f3f5', bg2: '#dfe3e8', fg: '#16191d', accent: '#c8102e', pattern: 'glow', font: 'sans', weight: 800, border: false });
  // blue BEAUBOURG banner on the right edge of the facade
  billboard(b, 'BEAUBOURG', 69.6, 22.4, 28.0, 11.4, 2.1, 0, { bg: '#0b4fc4', bg2: '#0a3a8f', fg: '#ffffff', accent: '#8fc0ff', pattern: 'grid', font: 'sans', border: true }, '#082a66');

  /* --- Stravinsky-inspired kinetic fountain on the plaza --- */
  {
    const fx = 22, fz = 50;
    b.cyl('matte', '#d9d6cf', fx, fz, 6.4, 6.4, 0.06, 0.42, 16);
    flatDisc(b, 'gloss', '#3c9cc4', fx, fz, 5.8, 0.49, 16);
    b.sphere('gloss', '#e23b3b', fx - 2.2, 2.1, fz - 1.2, 1.1, 1.1, 1.1, 8, 5);
    b.tube('gloss', '#e23b3b', [fx - 2.6, 0.6, fz - 1.0], [fx - 2.0, 3.2, fz - 1.4], 0.22, 5);
    b.tube('gloss', '#2f7fd8', [fx + 2.2, 0.5, fz + 1.6], [fx + 0.6, 2.6, fz + 0.2], 0.3, 5);
    b.tube('gloss', '#35b06a', [fx + 0.1, 0.5, fz + 1.8], [fx - 0.8, 2.0, fz + 2.6], 0.26, 5);
    b.tube('gloss', '#f2c21c', [fx + 0.6, 0.5, fz - 2.2], [fx + 1.8, 2.4, fz - 1.4], 0.24, 5);
    b.tube('gloss', '#e84d8f', [fx - 0.8, 0.5, fz - 0.4], [fx - 1.6, 2.6, fz + 0.8], 0.26, 5);
    b.tube('gloss', '#f2c21c', [fx + 1.8, 2.4, fz - 1.4], [fx + 2.8, 3.0, fz - 0.2], 0.2, 5);
    b.sphere('gloss', '#1d1f22', fx + 2.8, 3.1, fz - 0.2, 0.5, 0.5, 0.5, 7, 4);
    b.smoothSphere('metal', '#dfe3e7', fx + 0.8, 1.4, fz - 0.6, 0.7, 0.7, 0.7, 8, 5);
    // white water jets (emissive pale blue)
    for (let i = 0; i < 4; i++) {
      const a = i * (Math.PI / 2) + 0.6, px = fx + Math.cos(a) * 3.8, pz = fz + Math.sin(a) * 3.8;
      b.tube('emissive', '#7fb8d8', [px, 0.5, pz], [px, 2.4 + (i % 2) * 0.8, pz], 0.16, 4);
      b.sphere('emissive', '#9fd0ea', px, 2.5 + (i % 2) * 0.8, pz, 0.3, 0.25, 0.3, 6, 4);
    }
  }
  // second slim water basin
  b.cyl('matte', '#d4d1ca', -38, 49, 4.4, 4.4, 0.06, 0.4, 14);
  flatDisc(b, 'gloss', '#3c9cc4', -38, 49, 3.9, 0.47, 14);
  for (let i = 0; i < 3; i++) {
    const px = -40.4 + i * 2.4;
    b.tube('emissive', '#7fb8d8', [px, 0.5, 49], [px, 1.7 + (i === 1 ? 1.0 : 0), 49], 0.13, 4);
  }
  // small trees / planters along the plaza edge
  for (const [tx, tz] of [[-66, 56], [-52, 58], [52, 56], [66, 57]] as [number, number][]) {
    b.cyl('matte', '#b6b2a8', tx, tz, 1.2, 1.05, 0.06, 0.7, 8);
    b.cyl('matte', '#5c4630', tx, tz, 0.16, 0.12, 0.7, 2.4, 5);
    b.sphere('matte', '#5f8a4e', tx, 4.0, tz, 1.9, 2.0, 1.9, 8, 5);
  }
}

/* ================================================================
 *  LONDON
 * ================================================================ */

/* ------------------------------ Big Ben (Elizabeth Tower) ------------------------------ */
function buildBigBen(b: LandmarkBatch): void {
  const ST = '#bf9c6c', ST_D = '#a8855a', ST_L = '#cfae7e', GOLD = '#d9ae52', SLATE = '#4c5763', GLASS_D = '#26313c';
  const S_BB: SignStyle = { bg: '#1c1610', bg2: '#2e2418', fg: '#f6dda0', accent: '#d8ac56', pattern: 'glow', font: 'serif', border: true };

  /* --- Palace of Westminster wing hint to the west (-X) --- */
  b.box('matte', ST_D, -20, 0, 0, 28, 14.6, 9);
  b.box('matte', ST_L, -20, 13.9, 0, 28.5, 0.6, 9.5);
  b.hipRoof('matte', SLATE, -20, 14.6, 0, 28.4, 3.8, 9.6, 0, 0.86);
  for (let i = 0; i < 6; i++) {
    const px = -32 + i * 4.8;
    for (const sz of [-1, 1]) {
      b.box('matte', ST_L, px, 13.9, sz * 4.25, 0.9, 2.4, 0.9);
      b.cone('matte', ST_D, px, sz * 4.25, 0.55, 16.3, 2.5, 4);
    }
  }
  for (let i = 0; i < 5; i++) {
    const wx = -30.2 + i * 4.9, lit = i % 2 === 1;
    gothicWin(b, wx, 3.4, 4.52, 0, 2.3, 8.6, lit ? '#8f6c38' : GLASS_D, ST_L, lit ? 'emissive' : 'glass', 0.05, 2);
  }
  for (let i = 0; i < 5; i++) {
    const wx = -30.2 + i * 4.9, lit = i % 3 === 0;
    gothicWin(b, wx, 3.4, -4.52, Math.PI, 2.3, 8.6, lit ? '#8f6c38' : GLASS_D, ST_L, lit ? 'emissive' : 'glass', 0.05, 2);
  }
  // small Victoria-tower-like end block
  b.box('matte', ST, -35.2, 0, 0, 7.6, 22, 8.6);
  b.box('matte', ST_L, -35.2, 21.5, 0, 8.3, 0.8, 9.3);
  b.pyramid('matte', SLATE, -35.2, 22.3, 0, 7.6, 4.6, 7.6, 0, { topY: 28.2, capColor: ST_L });
  for (const ox of [-3.1, 3.1]) for (const oz of [-3.6, 3.6]) {
    b.box('matte', ST_L, -35.2 + ox, 21.5, oz, 0.9, 2.0, 0.9);
    b.cone('matte', ST_D, -35.2 + ox, oz, 0.55, 23.5, 2.8, 4);
  }
  gothicWin(b, -35.2, 8.0, 4.32, 0, 2.2, 9.6, '#8f6c38', ST_L, 'emissive', 0.05, 2);
  gothicWin(b, -35.2, 8.0, -4.32, Math.PI, 2.2, 9.6, GLASS_D, ST_L, 'glass', 0.05, 2);

  /* --- Elizabeth Tower: base stage y 0..14 --- */
  b.box('matte', ST, 0, 0, 0, 12, 14, 12);
  b.box('matte', ST_D, 0, 0, 0, 12.7, 1.3, 12.7);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.box('matte', ST_D, sx * 5.65, 0, sz * 5.65, 1.8, 14.4, 1.8);
    b.box('matte', ST_L, sx * 5.65, 14.4, sz * 5.65, 1.5, 40.0, 1.5);
  }
  // shaft y 14..54
  b.box('matte', ST, 0, 14, 0, 11.6, 40, 11.6);
  for (const y of [14, 24, 34, 44, 53.5]) b.box('matte', ST_L, 0, y, 0, 12.4, 0.62, 12.4);
  // base portals/lancets + shaft panelled windows on all 4 faces
  for (let f = 0; f < 4; f++) {
    const rot = f * (Math.PI / 2), fx = Math.sin(rot) * 6.0, fz = Math.cos(rot) * 6.0;
    if (f === 0) {
      // pointed entrance doorway on the front (+Z)
      fpoly(b, 'matte', ST_L, 0, 0, 6.06, 0, archPts(3.4, 5.4, true, 8));
      fpoly(b, 'matte', '#3f2c1c', 0, 0.12, 6.06, 0, archPts(2.5, 4.6, true, 8), 0.05);
      frect(b, 'matte', ST_D, 0, 0.1, 6.06, 0, -0.08, 0.3, 0.08, 3.8, 0.08);
      gothicWin(b, 0, 8.85, 6.06, 0, 1.9, 4.0, '#8f6c38', ST_L, 'emissive', 0.04, 2);
    } else {
      gothicWin(b, fx, 2.2, fz, rot, 2.2, 5.8, f % 2 ? '#8f6c38' : GLASS_D, ST_L, f % 2 ? 'emissive' : 'glass', 0.04, 2);
      gothicWin(b, fx, 8.6, fz, rot, 2.0, 4.2, GLASS_D, ST_L, 'glass', 0.04, 1);
    }
    // vertical panel ribs and rows of tall windows
    for (const u of [-3.4, 3.4]) {
      const [qx, qz] = fu(fx, fz, rot, u, 0.1);
      b.box('matte', ST_L, qx, 14.5, qz, 0.55, 39.0, 0.42, rot);
    }
    for (let lv = 0; lv < 4; lv++) {
      const y0 = 16.1 + lv * 9.75;
      for (const u of [-1.55, 1.55]) {
        const [wx, wz] = fu(fx, fz, rot, u, 0.04);
        const lit = ((lv * 2 + (u > 0 ? 1 : 0) + f) % 5) === 0;
        gothicWin(b, wx, y0, wz, rot, 1.3, 7.5, lit ? '#9a743c' : GLASS_D, ST_L, lit ? 'emissive' : 'glass', 0.03, 1);
      }
    }
  }

  /* --- clock stage y 54..66.2 with four opal-glass faces --- */
  b.box('matte', ST_D, 0, 54.0, 0, 12.4, 12.2, 12.4);
  b.box('metal', GOLD, 0, 53.55, 0, 13.0, 0.55, 13.0);
  b.box('metal', GOLD, 0, 65.85, 0, 13.0, 0.55, 13.0);
  for (let f = 0; f < 4; f++) {
    const rot = f * (Math.PI / 2), fx = Math.sin(rot) * 6.22, fz = Math.cos(rot) * 6.22;
    clockFace(b, fx, 60.0, fz, rot, 4.5, '#d6ccb4', '#d9ae52', (10 / 12) * TAU, (10 / 60) * TAU, 0.07, 'metal');
    // gilded corner ornaments around each dial
    for (const u of [-5.25, 5.25]) for (const v of [-5.25, 5.25]) {
      const [ox, oz] = fu(fx, fz, rot, u, 0.04);
      disc(b, 'metal', GOLD, ox, 60.0 + v, oz, rot, 0.42, 6, 0);
    }
  }
  // corner turrets
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.box('matte', ST_D, sx * 6.25, 42.0, sz * 6.25, 1.5, 27.4, 1.5);
    b.box('metal', GOLD, sx * 6.25, 69.4, sz * 6.25, 1.85, 0.5, 1.85);
    b.pyramid('matte', SLATE, sx * 6.25, 69.9, sz * 6.25, 1.7, 4.6, 1.7, 0, { topY: 75.3, capColor: GOLD });
  }

  /* --- belfry y 66.4..73.8 with louvred arches --- */
  b.box('matte', ST_L, 0, 66.4, 0, 10.4, 7.4, 10.4);
  for (let f = 0; f < 4; f++) {
    const rot = f * (Math.PI / 2), fx = Math.sin(rot) * 5.2, fz = Math.cos(rot) * 5.2;
    for (const u of [-3.05, -1.02, 1.02, 3.05]) {
      const [lx, lz] = fu(fx, fz, rot, u, 0.05);
      fpoly(b, 'matte', '#6a5228', lx, 68.3, lz, rot, archPts(1.55, 4.4, true, 6), 0);
      fpoly(b, 'gloss', '#201a12', lx, 68.5, lz, rot, archPts(1.15, 3.9, true, 6), 0.04);
      for (let k = 0; k < 3; k++) frect(b, 'metal', '#b8924a', lx, 68.9, lz, rot, -0.55, k * 0.95, 0.55, k * 0.95 + 0.15, 0.07);
    }
  }

  /* --- steep slate roof, dormers & golden finial --- */
  b.box('metal', GOLD, 0, 73.8, 0, 11.3, 0.65, 11.3);
  b.pyramid('matte', SLATE, 0, 74.45, 0, 11.0, 14.1, 11.0);
  for (let f = 0; f < 4; f++) {
    const rot = f * (Math.PI / 2), fx = Math.sin(rot) * 3.4, fz = Math.cos(rot) * 3.4;
    b.box('metal', GOLD, fx, 77.6, fz, 1.35, 2.2, 1.35, rot);
    b.pyramid('matte', SLATE, fx, 79.8, fz, 1.45, 2.3, 1.45, rot);
  }
  b.box('metal', GOLD, 0, 88.2, 0, 2.1, 0.6, 2.1);
  b.cyl('metal', GOLD, 0, 0, 0.44, 0.3, 88.8, 2.3, 6);
  b.smoothSphere('metal', '#e2b955', 0, 91.7, 0, 0.78, 0.78, 0.78, 8, 5);
  b.cone('metal', GOLD, 0, 0, 0.3, 92.3, 2.6, 6);

  /* --- name sign above the entrance --- */
  billboard(b, 'BIG BEN', 0, 6.85, 6.1, 7.2, 3.2, 0, S_BB, '#3a2816');
}

/* ------------------------------ London Eye ------------------------------ */
function buildLondonEye(b: LandmarkBatch): void {
  const WHITE = '#eef1f4', STEEL = '#cfd5db', POD = '#a9cfe6';
  const S_EYE: SignStyle = { bg: '#101c2c', bg2: '#1c3450', fg: '#ffffff', accent: '#4fb4ff', pattern: 'glow', font: 'sans', weight: 800, border: true };
  const zW = 3.0, hubY = 70.0, RIM = 64.5, RLED = 62.3, RPOD = 65.85, N = 32;
  // riverside promenade
  flatRect(b, 'matte', '#bdb7aa', 0, -10, 36, 62, 0.05);
  flatRect(b, 'matte', '#aaa498', 0, -10, 1.2, 62, 0.06);

  /* --- terminal pavilion + boarding platform --- */
  b.box('glass', '#26394a', 0, 0.2, -12, 25, 4.2, 9.6);
  b.box('gloss', '#eef1f4', 0, 4.4, -12, 27.6, 0.7, 11.6);
  b.box('metal', '#aeb5bc', 0, 5.1, -12, 22.4, 0.25, 8.0);
  b.box('matte', '#c4c0b8', 0, 0, -12, 27.2, 0.25, 11.2);
  for (let i = -5; i <= 5; i++) {
    const mz = i * 2.35;
    b.box('gloss', WHITE, mz, 0.3, -7.14, 0.22, 4.1, 0.22);
    b.box('gloss', WHITE, mz, 0.3, -16.86, 0.22, 4.1, 0.22);
  }
  for (const s of [-1, 1]) b.box('gloss', '#8a6a38', s * 6.6, 1.1, -7.2, 4.6, 2.2, 0.1);
  billboard(b, 'LONDON EYE', 0, 2.35, -17.2, 9.6, 4.0, Math.PI, S_EYE, '#1a222c');
  // boarding deck under the wheel + steps
  b.box('gloss', '#dfe3e7', 0, 1.55, zW, 20, 0.3, 5.4);
  for (const s of [-1, 1]) {
    b.box('metal', '#b9c0c7', s * 8.5, 0, zW, 0.5, 1.55, 0.5);
    b.box('metal', '#b9c0c7', s * 4.0, 0, zW - 2.2, 0.45, 1.55, 0.45);
    b.box('gloss', WHITE, s * 9.8, 1.85, zW, 0.22, 0.95, 5.2);
    b.box('metal', '#b9c0c7', s * 9.8, 2.72, zW, 0.16, 0.12, 5.2);
  }
  for (let i = 0; i < 3; i++) b.box('matte', '#c9c5bd', 0, i * 0.52, -4.4 + i * 2.0, 11, 0.52, 2.1);
  // rail on the river side of the platform
  billboard(b, 'LONDON EYE', 0, 3.75, zW + 2.75, 9.2, 3.7, 0, S_EYE, '#1a222c', 1.8);

  /* --- A-frame legs, braces, backstays --- */
  const legA: [number, number, number][] = [[-10.4, 0.45, -24.5], [10.4, 0.45, -24.5], [-13.2, 0.45, -30.5], [13.2, 0.45, -30.5]];
  const hubL: V3 = [0, 68.8, zW - 1.0], hubR: V3 = [0, 68.8, zW - 2.4];
  b.tube('metal', '#dfe4e8', [0, hubY, zW - 2.7], [0, hubY, zW + 2.7], 1.75, 10);
  b.tube('metal', '#b9c0c7', [0, hubY, zW - 3.1], [0, hubY, zW - 2.7], 2.05, 10);
  b.tube('metal', '#b9c0c7', [0, hubY, zW + 2.7], [0, hubY, zW + 3.1], 2.05, 10);
  legA.forEach((p, i) => {
    const hub = i < 2 ? hubL : hubR;
    b.tube('gloss', WHITE, [hub[0], hub[1], hub[2]], p, 0.82, 7);
    b.box('matte', '#b6b1a6', p[0], 0, p[2], 3.4, 0.75, 3.4);
  });
  // cross ties between the legs
  const mid = (i: number, j: number, t = 0.45): V3 => {
    const hi = i < 2 ? hubL : hubR, hj = j < 2 ? hubL : hubR;
    return [hi[0] + (legA[i][0] - hi[0]) * t, hi[1] + (legA[i][1] - hi[1]) * t, hi[2] + (legA[i][2] - hi[2]) * t];
  };
  b.tube('gloss', WHITE, mid(0, 2), mid(1, 3), 0.42, 6);
  b.tube('gloss', WHITE, mid(0, 2, 0.8), mid(1, 3, 0.8), 0.36, 6);
  b.tube('gloss', WHITE, mid(0, 2, 0.8), mid(1, 3, 0.45), 0.24, 5);
  // backstay cables to landward anchors
  for (const [ax, az] of [[-8.5, -45], [8.5, -45], [-4.0, -46.5], [4.0, -46.5]] as [number, number][]) {
    b.tube('metal', '#c9d0d7', [Math.sign(ax) * 1.5, 68.6, zW - 2.9], [ax, 0.55, az], 0.14, 4);
    b.box('matte', '#b6b1a6', ax, 0, az, 2.2, 0.7, 2.2);
  }

  /* --- wheel: white rim, blue LED ring, 32 spokes & glass capsules --- */
  let prev: V3 = [RIM, hubY, zW];
  for (let i = 1; i <= N; i++) {
    const a = (i / N) * TAU, p: V3 = [Math.cos(a) * RIM, hubY + Math.sin(a) * RIM, zW];
    b.tube('metal', WHITE, prev, p, 0.44, 4);
    prev = p;
  }
  prev = [RLED, hubY, zW];
  for (let i = 1; i <= N; i++) {
    const a = (i / N) * TAU, p: V3 = [Math.cos(a) * RLED, hubY + Math.sin(a) * RLED, zW];
    b.tube('emissive', '#2456b4', prev, p, 0.22, 3);
    prev = p;
  }
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU + 0.03, ca = Math.cos(a), sa = Math.sin(a);
    const hz = zW + (i % 2 ? 0.55 : -0.55);
    b.tube('metal', STEEL, [ca * 1.9, hubY + sa * 1.9, hz], [ca * RLED, hubY + sa * RLED, zW], 0.125, 3);
    b.tube('metal', STEEL, [ca * RLED, hubY + sa * RLED, zW], [ca * RIM, hubY + sa * RIM, zW], 0.12, 3);
    const px = ca * RPOD, py = hubY + sa * RPOD;
    b.tube('metal', '#c3cad1', [ca * RIM, hubY + sa * RIM, zW], [px, py, zW], 0.13, 3);
    b.smoothSphere('glass', POD, px, py, zW, 1.72, 1.4, 1.32, 6, 4);
  }
  // hub cap accent (glowing eye at the centre)
  b.smoothSphere('emissive', '#2a5fb8', 0, hubY, zW - 2.95, 0.55, 0.55, 0.25, 8, 4);
  b.smoothSphere('emissive', '#2a5fb8', 0, hubY, zW + 2.95, 0.55, 0.55, 0.25, 8, 4);
}

/* ------------------------------ Buckingham Palace ------------------------------ */
function buildBuckingham(b: LandmarkBatch): void {
  const ST = '#cfc8b8', ST_L = '#dcd6c7', ST_D = '#bdb5a4', TRIM = '#e4ded0', IRON = '#1a1c1f', GOLD = '#d9ae4e', SLATE = '#7b7f84';
  const S_BP: SignStyle = { bg: '#c8c1b1', bg2: '#bdb6a5', fg: '#3a3227', accent: '#a48b5a', pattern: 'glow', font: 'serif', border: true };
  // forecourt paving
  b.box('matte', '#c8c2b4', 0, 0, 25, 84, 0.07, 46);
  flatRect(b, 'matte', '#b9b2a3', 0, 25, 12, 46, 0.08);

  /* --- palace body --- */
  b.box('matte', ST, 0, 0, -11, 104, 20, 26); // z -24..2
  // rusticated ground floor (proud) with horizontal grooves
  b.box('matte', ST_D, 0, 0, 2.0, 104.7, 5.0, 26.6);
  for (const y of [1.7, 3.4]) b.box('matte', '#aca493', 0, y, 2.32, 104.9, 0.14, 26.7);
  // main cornice & attic
  b.box('matte', TRIM, 0, 20.0, -11, 105.6, 1.25, 27.4);
  b.box('matte', ST_L, 0, 21.25, -11, 103.4, 0.5, 25.4);
  b.hipRoof('matte', SLATE, 0, 20.5, -13.5, 98, 3.4, 18.5, 0, 0.86);
  // balustrade along the roof (split around the central pavilion)
  balustrade(b, -51.6, 1.8, -14.4, 1.8, 21.8, 1.5, 3.1, TRIM, 0.34);
  balustrade(b, 14.4, 1.8, 51.6, 1.8, 21.8, 1.5, 3.1, TRIM, 0.34);
  balustrade(b, -51.6, -23.6, -51.6, 1.8, 21.8, 1.5, 3.2, TRIM, 0.34);
  balustrade(b, 51.6, -23.6, 51.6, 1.8, 21.8, 1.5, 3.2, TRIM, 0.34);

  // wing bays: arched ground-floor + tall first-floor windows
  for (const s of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const bx = s * (17.6 + i * 4.55), lit = ((i * 3 + (s > 0 ? 1 : 0)) % 5) < 2;
      archWin(b, bx, 2.1, 2.04, 0, 2.3, 5.4, lit ? '#a47c40' : '#2a3540', lit ? 'emissive' : 'glass', 0.04, false, ST_D, 0.32, 6);
      // upper window with pediment lintel
      const z = 2.06;
      frect(b, 'matte', ST_L, bx, 12.6, z, 0, -1.4, -2.85, 1.4, 2.85, 0);
      frect(b, lit ? 'emissive' : 'glass', lit ? '#9a7840' : '#2c3844', bx, 12.6, z, 0, -1.1, -2.55, 1.1, 2.55, 0.03);
      frect(b, 'matte', ST_L, bx, 12.6, z, 0, -0.08, -2.55, 0.08, 2.55, 0.05);
      frect(b, 'matte', ST_L, bx, 12.6, z, 0, -1.1, -0.08, 1.1, 0.08, 0.05);
      b.box('matte', ST_L, bx, 15.6, z + 0.12, 3.1, 0.35, 0.3);
      // slender pilaster between bays
      if (i > 0) b.box('matte', ST_L, bx - s * 2.275, 5.2, 2.12, 0.85, 14.6, 0.34);
    }
    // end pavilion (proud)
    const px = s * 49.7;
    b.box('matte', ST_L, px, 0, 2.6, 6.6, 21.3, 1.6);
    b.box('matte', ST_D, px, 0, 2.7, 7.1, 5.0, 1.9);
    b.box('matte', TRIM, px, 21.0, 2.6, 7.2, 0.9, 2.2);
    for (const ox of [-2.4, 0, 2.4]) b.box('matte', TRIM, px + ox, 5.2, 3.45, 0.75, 15.6, 0.3);
    for (const ox of [-1.2, 1.2]) {
      frect(b, 'glass', '#2a3541', px + ox, 12.4, 3.44, 0, -0.75, -2.6, 0.75, 2.6, 0);
      frect(b, 'glass', '#2a3541', px + ox, 4.4, 3.44, 0, -0.7, -1.9, 0.7, 1.9, 0);
    }
    // side & rear windows
    b.windows(s * 52.06, 12.0, -11, 19, 14, 4, 2, s > 0 ? Math.PI / 2 : -Math.PI / 2, { glass: '#2a3541', lit: '#9c7a40', litChance: 0.3, frame: ST_D, pad: 0.22, offset: 0.05, seed: s > 0 ? 41 : 42 });
  }

  /* --- central pavilion, portico, pediment & name sign --- */
  b.box('matte', ST_L, 0, 0, 2.3, 28.8, 20.9, 2.4); // x -14.4..14.4, front z=3.5
  b.box('matte', TRIM, 0, 20.2, 2.6, 29.6, 0.9, 3.0);
  // podium & steps
  b.box('matte', ST_D, 0, 0, 4.7, 24.4, 5.0, 3.2); // z 3.1..6.3
  for (const y of [1.7, 3.4]) b.box('matte', '#aca493', 0, y, 4.75, 24.8, 0.14, 3.3);
  // broad flight of steps up to the portico podium
  for (let i = 0; i < 8; i++) {
    const top = (i + 1) * 0.56, zf = 6.3 + (8 - i) * 0.56;
    b.box('matte', i % 2 ? ST_L : ST, 0, 0, zf - 0.3, 15.5, top, 0.6);
  }
  // three arched doorways
  for (const ox of [-6.2, 0, 6.2]) {
    archWin(b, ox, 0.3, 6.36, 0, 3.3, 4.5, '#2a3340', 'glass', 0.04, false, ST_L, 0.38, 8);
    archWin(b, ox, 0.5, 6.4, 0, 2.5, 3.8, '#a47c40', 'emissive', 0.04, false);
  }
  // 4 Corinthian columns
  for (const ox of [-9.8, -3.4, 3.4, 9.8]) {
    b.box('matte', TRIM, ox, 5.0, 5.75, 1.85, 0.65, 1.85);
    b.cyl('matte', ST_L, ox, 5.75, 0.74, 0.62, 5.65, 12.55, 10);
    b.cyl('gloss', '#d8cfb9', ox, 5.75, 0.8, 0.86, 17.5, 0.55, 10);
    b.box('matte', TRIM, ox, 18.05, 5.75, 1.9, 0.95, 1.9);
  }
  // entablature over the columns
  b.box('matte', '#d6cfbf', 0, 19.0, 4.75, 27.8, 5.7, 5.3); // z 2.1..7.4, y 19..24.7
  b.box('matte', TRIM, 0, 24.45, 4.95, 28.8, 0.55, 6.2);
  // pediment (rises from y = 25.0)
  fpoly(b, 'matte', '#d6cfbf', 0, 25.0, 7.44, 0, [[-13.3, 0], [13.3, 0], [0, 5.4]]);
  fpoly(b, 'matte', '#c1baa9', 0, 25.6, 7.5, 0, [[-10.9, 0], [10.9, 0], [0, 3.9]]);
  disc(b, 'matte', '#d2cbb9', 0, 27.05, 7.56, 0, 1.05, 10);
  for (const ox of [-5.2, 5.2]) b.sphere('matte', '#d2cbb9', ox, 26.85, 7.58, 1.35, 0.75, 0.4, 7, 4);
  billboard(b, 'BUCKINGHAM\nPALACE', 0, 21.8, 7.5, 10.6, 5.3, 0, S_BP, '#8f8876');

  // Royal Standard flagpole on the pediment
  b.box('matte', '#c9c2b2', 0, 30.4, 4.9, 1.6, 1.2, 1.6);
  b.cyl('metal', '#d8d2c4', 0, 4.9, 0.18, 0.09, 31.5, 11.0, 5);
  b.sphere('metal', GOLD, 0, 42.7, 4.9, 0.24, 0.24, 0.24, 6, 4);
  // waving quadrants of the Royal Standard (2x2)
  for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) {
    const col = (r + c) % 2 === 0 ? '#f2c230' : (r === 0 ? '#c8202a' : '#1f3f8f');
    const zoff = (c === 1 ? 0.25 : 0);
    frect(b, 'gloss', col, 0.2, 39.85 + r * 1.5, 5.15, 0, c * 2.15, 0, (c + 1) * 2.15, 1.45, zoff);
  }

  /* --- black & gold railings and central gates (z = 15.5) --- */
  const rz = 15.5;
  for (const s of [-1, 1]) {
    const x0 = s * 7.2, x1 = s * 46.5, len = x1 - x0, cx = (x0 + x1) / 2;
    b.box('matte', '#bdb6a6', cx, 0.07, rz, Math.abs(len), 0.55, 0.55);
    b.box('metal', IRON, cx, 2.85, rz, Math.abs(len), 0.2, 0.24);
    const n = Math.round(Math.abs(len) / 2.7);
    for (let i = 0; i <= n; i++) {
      const px = x0 + (len * i) / n;
      const main = i % 4 === 0;
      b.box('metal', IRON, px, 0.55, rz, main ? 0.36 : 0.15, main ? 2.9 : 2.35, main ? 0.36 : 0.15);
      if (main) {
        b.box('metal', GOLD, px, 3.45, rz, 0.42, 0.16, 0.42);
        b.cone('metal', GOLD, px, rz, 0.2, 3.6, 0.44, 4);
      }
    }
  }
  // gate piers with golden urns + ornate gates
  for (const s of [-1, 1]) {
    const px = s * 6.4;
    b.box('matte', ST, px, 0.07, rz, 1.55, 4.9, 1.55);
    b.box('matte', TRIM, px, 4.97, rz, 1.95, 0.42, 1.95);
    b.cyl('metal', GOLD, px, rz, 0.34, 0.5, 5.4, 0.55, 7);
    b.smoothSphere('metal', '#e2b955', px, 6.3, rz, 0.48, 0.5, 0.48, 7, 4);
    b.cone('metal', GOLD, px, rz, 0.2, 6.78, 0.55, 6);
    // gate leaf
    const gx = s * (6.4 - 0.78 - 2.55);
    b.box('metal', IRON, gx, 0.75, rz, 5.1, 0.16, 0.2);
    b.box('metal', IRON, gx, 3.55, rz, 5.1, 0.18, 0.24);
    for (let k = -2; k <= 2; k++) b.box('metal', IRON, gx + k * 1.0, 0.75, rz, 0.13, 3.4, 0.13);
    b.box('metal', GOLD, gx, 3.05, rz, 5.1, 0.12, 0.26);
    disc(b, 'metal', GOLD, gx, 4.05, rz + 0.13, 0, 0.45, 8, 0, 1.15);
  }

  /* --- Queen Victoria Memorial (z = 36) --- */
  const mz = 36;
  // circular stepped base
  b.cyl('matte', '#dcd8ce', 0, mz, 14.0, 14.0, 0.07, 0.36, 20);
  b.cyl('matte', '#e3dfd5', 0, mz, 12.4, 12.4, 0.43, 0.34, 20);
  b.cyl('matte', '#eae6dc', 0, mz, 10.8, 10.8, 0.77, 0.34, 20);
  // marble pedestal
  b.box('matte', '#e8e4d8', 0, 1.11, mz, 9.2, 1.8, 9.2);
  b.box('matte', '#e5e0d3', 0, 2.91, mz, 6.9, 5.0, 6.9);
  b.box('matte', '#eeeae0', 0, 7.91, mz, 8.1, 0.8, 8.1);
  b.box('matte', '#e5e0d3', 0, 8.71, mz, 5.3, 1.15, 5.3);
  for (const f of [0, 1, 2, 3]) {
    const rot = f * (Math.PI / 2), wx = Math.sin(rot) * 3.5, wz = mz + Math.cos(rot) * 3.5;
    frect(b, 'matte', '#cfc9bb', wx, 3.6, wz, rot, -2.4, 0, 2.4, 3.2, 0.03);
    frect(b, 'matte', '#dad4c6', wx, 4.3, wz, rot, -1.7, 0, 1.7, 1.8, 0.06);
  }
  // golden winged Victory on a globe
  const GD = '#e2b23c', GD_L = '#eec257';
  b.smoothSphere('matte', GD, 0, 10.45, mz, 0.95, 0.95, 0.95, 9, 5);
  b.cyl('gloss', GD, 0, mz, 0.72, 0.46, 11.3, 2.7, 8);
  b.box('gloss', GD, 0, 13.7, mz, 1.5, 0.55, 0.9);
  b.smoothSphere('gloss', GD_L, 0, 14.5, mz, 0.42, 0.46, 0.42, 8, 5);
  b.tube('gloss', GD, [0.45, 13.5, mz], [1.55, 16.2, mz], 0.16, 5, 0.11);
  b.tube('gloss', GD, [-0.4, 13.4, mz], [-1.2, 12.2, mz + 0.3], 0.16, 5, 0.11);
  // wings (spread laterally, facing forward)
  fpoly(b, 'gloss', GD_L, 0, 13.4, mz + 0.3, 0, [[0.1, 0], [1.8, 0.2], [3.0, 2.6], [2.2, 3.3], [0.7, 1.2]]);
  fpoly(b, 'gloss', GD_L, 0, 13.4, mz + 0.3, 0, [[-0.1, 0], [-1.8, 0.2], [-3.0, 2.6], [-2.2, 3.3], [-0.7, 1.2]]);
  fpoly(b, 'gloss', GD, 0.35, 13.4, mz - 0.3, Math.PI / 2, [[0, 0], [1.6, 0.3], [2.6, 2.6], [1.6, 3.1], [0.4, 1.1]]);
  fpoly(b, 'gloss', GD, -0.35, 13.4, mz - 0.3, -Math.PI / 2, [[0, 0], [1.6, 0.3], [2.6, 2.6], [1.6, 3.1], [0.4, 1.1]]);
  // white marble allegorical groups around the pedestal
  for (const [gx, gz] of [[-7.4, mz + 5.4], [7.4, mz + 5.4], [-7.4, mz - 5.4], [7.4, mz - 5.4]] as [number, number][]) {
    b.box('matte', '#e2ded2', gx, 1.11, gz, 2.8, 0.85, 2.3);
    b.box('matte', '#ebe7dc', gx - 0.45, 1.96, gz, 1.15, 2.0, 1.05);
    b.sphere('matte', '#ebe7dc', gx - 0.45, 4.3, gz, 0.4, 0.44, 0.4, 6, 4);
    b.tube('matte', '#e2ded2', [gx + 0.25, 2.3, gz], [gx + 1.35, 3.3, gz + 0.15], 0.62, 6, 0.42);
    b.sphere('matte', '#ebe7dc', gx + 1.45, 3.72, gz + 0.2, 0.36, 0.38, 0.36, 6, 4);
  }
  // circular fountain basins flanking the memorial
  for (const s of [-1, 1]) {
    const fx = s * 21.5;
    b.cyl('matte', '#d6d2c8', fx, mz, 7.0, 7.0, 0.07, 0.82, 16);
    flatRing(b, 'matte', '#e2ded4', fx, mz, 6.25, 7.0, 0.9, 16);
    flatDisc(b, 'gloss', '#3fa2c4', fx, mz, 6.3, 0.915, 16);
    b.cyl('matte', '#d6d2c8', fx, mz, 1.3, 0.9, 0.9, 1.15, 7);
    b.cyl('matte', '#e2ded4', fx, mz, 2.2, 2.85, 2.15, 0.5, 9);
    flatDisc(b, 'gloss', '#55b6d2', fx, mz, 2.6, 2.66, 9);
    b.cyl('emissive', '#7fb8d8', fx, mz, 0.28, 0.08, 2.6, 2.5, 5, { cap: false });
    b.sphere('emissive', '#9fd0ea', fx, 5.25, mz, 0.42, 0.32, 0.42, 6, 4);
    for (let i = 0; i < 3; i++) {
      const a = i * ((Math.PI * 2) / 3) + 0.4, ca = Math.cos(a), sa = Math.sin(a);
      b.tube('emissive', '#6fa8c8', [fx + ca * 2.7, 2.55, mz + sa * 2.7], [fx + ca * 4.0, 1.05, mz + sa * 4.0], 0.1, 3);
    }
  }
  // flower beds
  for (const [bx, bz] of [[-13.5, 24], [13.5, 24], [-13.5, 46], [13.5, 46], [-33, 46], [33, 46]] as [number, number][]) {
    b.box('matte', '#3f7040', bx, 0.07, bz, 6.0, 0.32, 2.6);
    b.box('matte', '#c93a55', bx, 0.39, bz, 5.4, 0.16, 2.0);
    b.box('matte', '#e8b23a', bx - 1.6, 0.55, bz, 1.2, 0.1, 1.2);
    b.box('matte', '#f0e6e0', bx + 1.5, 0.55, bz, 1.2, 0.1, 1.2);
  }
  // lamps
  lampPost(b, -9.8, 19.5, 4.8, 0.07, '#17191c', '#ffe0ab', 0.3);
  lampPost(b, 9.8, 19.5, 4.8, 0.07, '#17191c', '#ffe0ab', 0.3);
  lampPost(b, -34, 19.5, 4.8, 0.07, '#17191c', '#ffe0ab', 0.3);
  lampPost(b, 34, 19.5, 4.8, 0.07, '#17191c', '#ffe0ab', 0.3);
}

/* ------------------------------ Westminster Abbey ------------------------------ */
function buildWestminsterAbbey(b: LandmarkBatch): void {
  const ST = '#c2b7a2', ST_L = '#cfc5b1', TRIM = '#d7cdbb', ST_D = '#ada28e', LEAD = '#57616c', WOOD = '#4a3524';
  const STAIN = ['#2c3f6e', '#1f2f5a', '#5e1f2c', '#26355f', '#6a5220'];
  const S_WA: SignStyle = { bg: '#1e1c19', bg2: '#2e2a24', fg: '#f1e6cd', accent: '#c9a55c', pattern: 'glow', font: 'serif', border: true };
  // forecourt paving & west steps
  flatRect(b, 'matte', '#c5beaf', 0, 25.5, 30, 9, 0.05);
  for (let i = 0; i < 4; i++) b.box('matte', i % 2 ? ST_D : ST, 0, i * 0.22, 23.9 - i * 0.55, 13.0 - i * 0.5, 0.22 + 0.0, 1.15);

  /* --- twin west towers (x = ±7.6, z = 12..22, top ~70 m) --- */
  for (const s of [-1, 1]) {
    const cx = s * 7.6, zc = 17;
    b.box('matte', ST, cx, 0, zc, 10, 58, 10);
    // corner buttresses with set-offs
    for (const ox of [-1, 1]) for (const oz of [-1, 1]) {
      const bx = cx + ox * 4.95, bz = zc + oz * 4.95;
      b.box('matte', TRIM, bx, 0, bz, 1.55, 28, 1.55);
      b.box('matte', ST_L, bx, 28, bz, 1.25, 24, 1.25);
      b.box('matte', TRIM, bx, 27.4, bz, 1.8, 0.7, 1.8);
    }
    // string courses
    for (const y of [12.5, 26.5, 40.0, 50.8]) b.box('matte', TRIM, cx, y, zc, 10.6, 0.75, 10.6);
    // west front windows (z = 22.05)
    const zf = zc + 5.0;
    gothicWin(b, cx, 14.2, zf, 0, 2.3, 9.4, '#303d52', ST_L, 'glass', 0.05, 2);
    for (const ox of [-2.25, 2.25]) {
      gothicWin(b, cx + ox, 29.0, zf, 0, 2.3, 9.6, STAIN[(ox > 0 ? 1 : 0) + (s > 0 ? 2 : 0)], ST_L, 'emissive', 0.05, 2);
      gothicWin(b, cx + ox, 42.6, zf, 0, 2.0, 6.5, '#33415a', ST_L, 'glass', 0.05, 2);
    }
    // outer side windows
    const rotS = s > 0 ? Math.PI / 2 : -Math.PI / 2, xs = cx + s * 5.0;
    gothicWin(b, xs, 30.0, zc, rotS, 2.8, 10.0, STAIN[s > 0 ? 0 : 3], ST_L, 'emissive', 0.05, 2);
    gothicWin(b, xs, 15.0, zc, rotS, 2.4, 8.2, '#303d52', ST_L, 'glass', 0.05, 2);
    // top cornice + battlements
    b.box('matte', TRIM, cx, 58.0, zc, 11.0, 0.8, 11.0);
    for (const ox of [-4.1, -1.4, 1.4, 4.1]) {
      b.box('matte', ST_L, cx + ox, 58.8, zf + 0.2, 1.35, 1.35, 0.7);
      b.box('matte', ST_L, cx + ox, 58.8, zf - 10.2, 1.35, 1.35, 0.7);
    }
    for (const oz of [-3.6, 0, 3.6]) {
      b.box('matte', ST_L, cx + s * 5.2, 58.8, zc + oz, 0.7, 1.35, 1.35);
      b.box('matte', ST_L, cx - s * 5.2, 58.8, zc + oz, 0.7, 1.35, 1.35);
    }
    // four corner pinnacles (square base + stone spirelet)
    for (const ox of [-1, 1]) for (const oz of [-1, 1]) {
      const px = cx + ox * 4.95, pz = zc + oz * 4.95;
      b.box('matte', TRIM, px, 58.8, pz, 1.45, 5.0, 1.45);
      b.pyramid('matte', ST_L, px, 63.8, pz, 1.55, 6.6, 1.55, 0, { topY: 71.2, capColor: '#b8a26a' });
    }
    // octagonal stair turret at the rear outer corner
    b.cyl('matte', ST, cx + s * 3.9, zc - 5.0, 1.55, 1.45, 0, 60.5, 8);
    b.cyl('matte', TRIM, cx + s * 3.9, zc - 5.0, 1.75, 1.75, 60.3, 0.7, 8);
    b.cone('matte', ST_L, cx + s * 3.9, zc - 5.0, 1.55, 61.0, 6.2, 8);
  }

  /* --- central west front between the towers (z front = 21.3) --- */
  b.box('matte', ST, 0, 0, 16.5, 5.4, 34, 9.6); // z 11.7..21.3
  const zc0 = 21.35;
  fpoly(b, 'matte', ST_L, 0, 34.0, zc0, 0, [[-2.8, 0], [2.8, 0], [1.6, 4.6], [0, 8.8], [-1.6, 4.6]]);
  b.box('metal', '#9a8b62', 0, 42.5, zc0 - 0.15, 0.26, 3.4, 0.26);
  b.box('metal', '#9a8b62', 0, 44.3, zc0 - 0.15, 1.5, 0.26, 0.26);
  roseWin(b, 0, 28.4, zc0 + 0.06, 0, 2.25, TRIM, '#31446e', 0.05, 'emissive');
  // west portal (layered pointed arches + doors)
  fpoly(b, 'matte', TRIM, 0, 0, zc0 + 0.05, 0, archPts(4.6, 8.6, true, 10));
  fpoly(b, 'matte', ST_D, 0, 0, zc0 + 0.05, 0, archPts(3.8, 7.8, true, 10), 0.05);
  fpoly(b, 'gloss', '#2d2925', 0, 0.05, zc0 + 0.05, 0, archPts(3.1, 7.0, true, 10), 0.1);
  fpoly(b, 'matte', TRIM, 0, 4.2, zc0 + 0.05, 0, archPts(2.6, 2.8, true, 8), 0.15);
  frect(b, 'matte', WOOD, 0, 0.1, zc0 + 0.05, 0, -1.1, 0, 1.1, 4.0, 0.14);
  fpoly(b, 'matte', ST_L, 0, 8.4, zc0 + 0.05, 0, [[-2.9, 0], [2.9, 0], [0, 3.0]]);
  // blind arcade gallery
  for (let i = -2; i <= 2; i++) archWin(b, i * 0.95, 15.4, zc0 + 0.06, 0, 0.62, 2.6, '#3a4250', 'glass', 0.0, true);

  /* --- nave (z 0..12) & choir (z -30..-12) with aisles, lead roofs --- */
  b.box('matte', ST, 0, 0, 6, 13, 27, 12);
  b.box('matte', ST_D, 0, 0, 6, 13.4, 2.2, 12.4);
  b.gable('matte', LEAD, 0, 27, 6, 13.6, 9.5, 12.5);
  b.box('matte', ST, 0, 0, -21, 13, 27, 18);
  b.box('matte', ST_D, 0, 0, -21, 13.4, 2.2, 18.4);
  b.gable('matte', LEAD, 0, 27, -21, 13.6, 9.2, 18.5);
  for (const s of [-1, 1]) {
    b.box('matte', ST, s * 9.0, 0, 6, 5.0, 14.6, 12);
    b.hipRoof('matte', LEAD, s * 9.0, 14.6, 6, 5.3, 2.3, 12.3, 0, 0.92);
    b.box('matte', ST, s * 9.0, 0, -21, 5.0, 14.6, 18);
    b.hipRoof('matte', LEAD, s * 9.0, 14.6, -21, 5.3, 2.3, 18.3, 0, 0.92);
  }

  /* --- crossing tower & low lead cap --- */
  b.box('matte', ST, 0, 0, -6, 11.2, 40, 11.6);
  b.box('matte', ST_D, 0, 0, -6, 11.6, 2.2, 12.0);
  for (const y of [25, 32.6]) b.box('matte', TRIM, 0, y, -6, 11.9, 0.7, 12.3);
  b.box('matte', TRIM, 0, 39.6, -6, 12.2, 0.85, 12.6);
  for (let f = 0; f < 4; f++) {
    const rot = f * (Math.PI / 2), fx = Math.sin(rot) * 5.6, fz = -6 + Math.cos(rot) * 5.8;
    for (const u of [-2.1, 2.1]) {
      const [wx, wz] = fu(fx, fz, rot, u, 0.06);
      gothicWin(b, wx, 33.6, wz, rot, 2.3, 5.4, '#2f3c52', ST_L, 'glass', 0.03, 2);
    }
    // battlements
    for (const u of [-4, -1.3, 1.3, 4]) {
      const [bx, bz] = fu(fx, fz, rot, u, -0.2);
      b.box('matte', ST_L, bx, 40.45, bz, 1.4, 1.25, 0.7, rot);
    }
  }
  b.pyramid('matte', LEAD, 0, 40.9, -6, 9.2, 4.4, 9.6);
  for (const ox of [-1, 1]) for (const oz of [-1, 1]) {
    b.box('matte', TRIM, ox * 5.3, 40.45, -6 + oz * 5.5, 1.25, 3.0, 1.25);
    b.pyramid('matte', ST_L, ox * 5.3, 43.45, -6 + oz * 5.5, 1.35, 4.5, 1.35);
  }

  /* --- transepts: north (local -X, with rose & portal) and south (+X) --- */
  for (const s of [-1, 1] as const) {
    const cx = s * 12.2; // x 5.6..18.8
    b.box('matte', ST, cx, 0, -6, 13.4, 27.5, 12);
    b.box('matte', ST_D, cx, 0, -6, 13.8, 2.2, 12.4);
    b.gable('matte', LEAD, cx, 27.5, -6, 12.4, 7.4, 14.2, Math.PI / 2);
    const ex = s * 18.9, rotE = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    // gable end wall
    fpoly(b, 'matte', ST_L, s * 18.92, 27.5, -6, rotE, [[-6.0, 0], [6.0, 0], [0, 7.2]], 0);
    b.box('matte', TRIM, s * 18.95, 27.2, -6, 0.4, 0.6, 12.2);
    // rose window
    roseWin(b, ex, 22.0, -6, rotE, 3.1, TRIM, s < 0 ? '#2d4480' : '#5a2030', 0.06, 'emissive');
    // corner buttresses + pinnacles
    for (const oz of [-1, 1]) {
      const bz = -6 + oz * 5.7;
      b.box('matte', TRIM, s * 18.7, 0, bz, 1.5, 27.5, 1.5);
      b.box('matte', ST_L, s * 18.7, 27.5, bz, 1.25, 2.6, 1.25);
      b.pyramid('matte', ST_L, s * 18.7, 30.1, bz, 1.35, 4.6, 1.35);
    }
    if (s < 0) {
      // north transept gabled portal
      fpoly(b, 'matte', TRIM, ex, 0, 0, rotE, archPts(4.8, 9.2, true, 10), 0.04);
      fpoly(b, 'matte', ST_D, ex, 0, 0, rotE, archPts(3.8, 8.2, true, 10), 0.08);
      fpoly(b, 'gloss', '#2d2925', ex, 0.05, 0, rotE, archPts(3.0, 7.2, true, 10), 0.12);
      frect(b, 'matte', WOOD, ex, 0.1, 0, rotE, -1.05, 0, 1.05, 4.2, 0.15);
      fpoly(b, 'matte', ST_L, s * 18.9, 9.4, -6, rotE, [[-3.1, 0], [3.1, 0], [0, 3.4]], 0.04);
      // flanking lancets
      for (const oz of [-4.1, 4.1]) gothicWin(b, ex, 4.0, -6 + oz, rotE, 1.5, 6.0, STAIN[2], ST_L, 'emissive', 0.05, 1);
    } else {
      for (const oz of [-3.6, 0, 3.6]) gothicWin(b, ex, 4.2, -6 + oz, rotE, 1.7, 6.6, STAIN[1], ST_L, 'emissive', 0.05, 1);
    }
  }

  /* --- apse --- */
  b.cyl('matte', ST, 0, -30, 6.8, 6.8, 0, 27.0, 8);
  b.cyl('matte', ST_D, 0, -30, 7.1, 7.1, 0, 2.2, 8);
  b.cyl('matte', LEAD, 0, -30, 7.45, 0.25, 27.0, 8.7, 8);
  for (let k = 0; k < 3; k++) {
    const a = Math.PI + (k - 1) * 0.72;
    const wx = Math.cos(a) * 6.86, wz = -30 + Math.sin(a) * 6.86, rot = Math.PI / 2 - a;
    gothicWin(b, wx, 5.0, wz, rot, 2.5, 9.2, STAIN[(k + 1) % STAIN.length], ST_L, 'emissive', 0.07, 2);
  }

  /* --- flying buttresses & aisle / clerestory windows --- */
  const stations = [2.0, 8.0, -16.0, -22.0, -28.0];
  for (const s of [-1, 1] as const) {
    const rot = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    stations.forEach((z, i) => {
      // aisle window
      const col = STAIN[(i + (s > 0 ? 0 : 2)) % STAIN.length];
      gothicWin(b, s * 11.5, 3.6, z + 0.8, rot, 2.5, 8.2, col, ST_L, 'emissive', 0.05, 2);
      gothicWin(b, s * 6.5, 19.4, z, rot, 2.2, 5.2, i % 2 ? '#303e58' : col, ST_L, i % 2 ? 'glass' : 'emissive', 0.05, 1);
      // buttress pier + pinnacle + flyer
      b.box('matte', TRIM, s * 12.35, 0, z, 1.0, 15.0, 1.7);
      b.box('matte', TRIM, s * 12.35, 15.0, z, 1.05, 2.0, 1.3);
      b.cone('matte', ST, s * 12.35, z, 0.75, 17.0, 4.0, 4);
      b.tube('matte', ST_L, [s * 12.15, 14.6, z], [s * 6.85, 21.2, z], 0.38, 4);
      b.tube('matte', ST_L, [s * 12.15, 12.2, z], [s * 6.85, 17.5, z], 0.26, 4);
    });
  }

  /* --- name sign on the forecourt --- */
  b.box('matte', '#bdb6a6', 0, 0, 26.8, 14.0, 0.25, 1.7);
  for (const s of [-1, 1]) {
    b.box('matte', TRIM, s * 5.75, 0.25, 26.8, 0.8, 5.9, 0.8);
    b.box('matte', ST_L, s * 5.75, 6.15, 26.8, 1.0, 0.3, 1.0);
  }
  billboard(b, 'WESTMINSTER\nABBEY', 0, 3.55, 26.8, 9.6, 4.7, 0, S_WA, '#6f6656');
}

/* ------------------------------ Trafalgar Square ------------------------------ */
function buildTrafalgar(b: LandmarkBatch): void {
  const STN = '#b6b0a5', STN_D = '#a29c91', STN_L = '#cbc5b9', GRAN = '#98938b', BRONZE = '#474a40', BRONZE_D = '#35382f', GOLD = '#c9a24a';
  const S_TS: SignStyle = { bg: '#141c26', bg2: '#223142', fg: '#f5e9cf', accent: '#d4ad5c', pattern: 'glow', font: 'serif', border: true };
  /* --- paved terrace with subtle diagonal pattern --- */
  flatRect(b, 'matte', STN, 0, 0, 86, 66, 0.07);
  for (let k = -5; k <= 5; k++) {
    const off = k * 4.3 * 0.7071;
    flatRect(b, 'matte', k % 2 === 0 ? '#a8a297' : '#aca69b', off, off, 47, 0.62, 0.08, Math.PI / 4);
  }
  // central medallion rings under the column
  flatRing(b, 'matte', STN_L, 0, 0, 12.0, 12.9, 0.085, 24);
  flatRing(b, 'matte', STN_D, 0, 0, 13.5, 14.0, 0.085, 24);

  /* --- Nelson's Column --- */
  b.box('matte', STN_D, 0, 0.07, 0, 11.8, 0.34, 11.8);
  b.box('matte', STN, 0, 0.41, 0, 10.4, 0.34, 10.4);
  b.box('matte', STN_L, 0, 0.75, 0, 8.9, 0.34, 8.9);
  b.box('matte', '#928d85', 0, 1.09, 0, 5.3, 1.0, 5.3);
  b.box('matte', GRAN, 0, 2.09, 0, 4.4, 5.5, 4.4);
  b.box('matte', STN_L, 0, 7.59, 0, 5.2, 0.55, 5.2);
  // bronze relief panels (4 faces)
  for (let f = 0; f < 4; f++) {
    const rot = f * (Math.PI / 2);
    const px = Math.sin(rot) * 2.24, pz = Math.cos(rot) * 2.24;
    b.box('metal', BRONZE, px, 3.0, pz, 3.1, 2.8, 0.14, rot);
    b.box('metal', BRONZE_D, px * 1.02, 3.5, pz * 1.02, 2.2, 1.7, 0.1, rot);
  }
  // column shaft, capital & statue
  b.cyl('matte', STN_L, 0, 0, 2.85, 2.4, 8.14, 0.9, 12);
  b.cyl('matte', GRAN, 0, 0, 2.35, 2.05, 9.0, 33.6, 12);
  b.cyl('gloss', '#b08d4c', 0, 0, 2.05, 2.7, 42.6, 1.15, 12);
  b.box('gloss', '#b08d4c', 0, 43.75, 0, 5.3, 0.85, 5.3);
  // statue (bronze, dark)
  b.box('matte', '#3c463d', 0, 44.6, 0, 1.6, 1.7, 1.15);
  b.cyl('matte', '#3c463d', 0, 0, 0.86, 0.6, 46.2, 3.0, 8);
  b.box('matte', '#3c463d', 0, 48.4, 0, 1.7, 0.7, 1.0);
  b.sphere('matte', '#3c463d', 0, 49.55, 0, 0.42, 0.44, 0.42, 8, 5);
  b.sphere('matte', '#3c463d', 0, 49.95, 0.02, 0.62, 0.2, 0.42, 7, 4); // bicorne hat
  b.tube('matte', '#3c463d', [0.5, 48.3, 0.1], [1.2, 46.8, 0.25], 0.2, 5, 0.15);
  b.tube('matte', '#3c463d', [-0.5, 48.3, 0.1], [-1.1, 47.2, -0.1], 0.2, 5, 0.15);
  b.tube('metal', '#8a8f96', [1.22, 46.75, 0.25], [1.35, 44.7, 0.3], 0.07, 4); // sword

  /* --- four bronze lions on plinths facing outwards --- */
  const lions: [number, number, number, number][] = [[0, 7.0, 0, 1], [0, -7.0, 0, -1], [7.0, 0, 1, 0], [-7.0, 0, -1, 0]];
  for (const [lx, lz, fx, fz] of lions) {
    const w = fz !== 0 ? 3.2 : 2.3, d = fz !== 0 ? 2.3 : 3.2;
    b.box('matte', STN_L, lx, 0.07, lz, w, 0.9, d);
    b.box('matte', STN_D, lx, 0.97, lz, w + 0.25, 0.16, d + 0.25);
    lionStatue(b, lx, 1.13, lz, fx, fz, '#4d4d42', 'matte', 1.0, '#3c3c33');
  }

  /* --- two circular fountains --- */
  const fountain = (fx: number, fz: number): void => {
    b.cyl('matte', '#c9c3b6', fx, fz, 9.2, 9.2, 0.07, 0.82, 18);
    flatRing(b, 'matte', '#d8d2c6', fx, fz, 8.25, 9.2, 0.885, 18);
    flatDisc(b, 'gloss', '#3fb4c8', fx, fz, 8.3, 0.9, 18);
    b.cyl('matte', '#cfc9bd', fx, fz, 2.2, 1.5, 0.9, 1.5, 10);
    b.cyl('matte', '#d8d2c6', fx, fz, 2.4, 3.5, 2.4, 0.62, 12);
    flatDisc(b, 'gloss', '#5cc2d8', fx, fz, 3.3, 3.03, 12);
    // central jet
    b.cyl('emissive', '#6fa9c9', fx, fz, 0.42, 0.16, 3.02, 3.7, 6);
    b.sphere('emissive', '#94c8e2', fx, 6.95, fz, 0.56, 0.42, 0.56, 6, 4);
    // crown of water arcs
    for (let i = 0; i < 6; i++) {
      const a = i * (Math.PI / 3) + 0.3, ca = Math.cos(a), sa = Math.sin(a);
      b.tube('emissive', '#5f9cbc', [fx + ca * 3.2, 3.02, fz + sa * 3.2], [fx + ca * 4.7, 3.95, fz + sa * 4.7], 0.13, 4);
      b.tube('emissive', '#5f9cbc', [fx + ca * 4.7, 3.95, fz + sa * 4.7], [fx + ca * 5.8, 1.12, fz + sa * 5.8], 0.11, 4);
    }
  };
  fountain(-21.5, -7);
  fountain(21.5, -7);

  /* --- ornamental lamp posts --- */
  lampPost(b, -36, -26, 5.6, 0.07, '#181b1e', '#ffe0ab', 0.36);
  lampPost(b, 36, -26, 5.6, 0.07, '#181b1e', '#ffe0ab', 0.36);
  lampPost(b, -36, 24, 5.6, 0.07, '#181b1e', '#ffe0ab', 0.36);
  lampPost(b, 36, 24, 5.6, 0.07, '#181b1e', '#ffe0ab', 0.36);
  for (const s of [-1, 1]) {
    b.box('matte', '#9f998e', s * 36, 0.07, -26, 1.3, 0.55, 1.3);
    b.box('matte', '#9f998e', s * 36, 0.07, 24, 1.3, 0.55, 1.3);
  }

  /* --- low stone balustrades along the north & south terraces --- */
  for (const sz of [-1, 1]) {
    balustrade(b, -42, sz * 32.4, -9.5, sz * 32.4, 0.07, 1.15, 3.8, '#c9c3b6', 0.42);
    balustrade(b, 9.5, sz * 32.4, 42, sz * 32.4, 0.07, 1.15, 3.8, '#c9c3b6', 0.42);
    for (const px of [-42.3, -9.2, 9.2, 42.3]) {
      b.box('matte', STN_L, px, 0.07, sz * 32.4, 1.15, 1.75, 1.15);
      b.box('matte', STN_D, px, 1.82, sz * 32.4, 1.3, 0.22, 1.3);
      b.sphere('matte', STN_L, px, 2.35, sz * 32.4, 0.42, 0.46, 0.42, 7, 4);
    }
  }

  /* --- gateway sign on the south edge --- */
  const gz = 35.4;
  for (const s of [-1, 1]) {
    b.box('matte', STN_L, s * 5.9, 0.07, gz, 1.15, 6.9, 1.15);
    b.box('matte', STN_D, s * 5.9, 0.07, gz, 1.6, 0.9, 1.6);
    b.box('matte', STN_D, s * 5.9, 6.97, gz, 1.45, 0.4, 1.45);
    b.smoothSphere('metal', GOLD, s * 5.9, 7.75, gz, 0.45, 0.5, 0.45, 7, 4);
  }
  b.box('gloss', '#15202b', 0, 3.95, gz + 0.15, 10.8, 5.0, 0.42);
  b.box('metal', GOLD, 0, 8.95, gz + 0.15, 11.2, 0.26, 0.55);
  b.box('metal', GOLD, 0, 3.8, gz + 0.15, 11.2, 0.3, 0.55);
  b.sign('TRAFALGAR\nSQUARE', 0, 6.45, gz + 0.38, 10.0, 4.8, 0, S_TS);
  b.sign('TRAFALGAR\nSQUARE', 0, 6.45, gz - 0.08, 10.0, 4.8, Math.PI, S_TS);
}

/* ================================================================
 *  REYKJAVIK
 * ================================================================ */

/** Harpa honeycomb: staggered hexagonal glass cells (gloss + emissive) on a facade plane. */
const HARPA_PAL: [ColorIn, ColorIn][] = [
  ['#e2a232', '#a8681c'], ['#35bdb4', '#1c7c78'], ['#27a56b', '#14704a'], ['#2c5fd6', '#1a3c92'],
  ['#8246d0', '#4e2a8a'], ['#d040a4', '#8a2568'], ['#ecc85c', '#a88532'], ['#a8d0de', '#5f8a9c'],
];
function honeycomb(b: LandmarkBatch, x: number, z: number, rot: number, w: number, h: number, cw: number, ch: number, seed: number): void {
  const rowH = ch * 0.88;
  const rows = Math.max(1, Math.floor(h / rowH));
  const cols = Math.ceil(w / cw) + 2;
  const rx = cw * 0.46, ry = ch * 0.47;
  const padV = (h - rows * rowH) / 2, padU = (w - (cols - 2) * cw) / 2;
  const hex: P2[] = [];
  for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; hex.push([Math.cos(a) * rx, Math.sin(a) * ry]); }
  for (let j = 0; j < rows; j++) {
    const v = padV + (j + 0.5) * rowH;
    const stagger = (j % 2) * cw * 0.5;
    for (let i = 0; i < cols; i++) {
      const u = -w / 2 + padU + (i - 0.5) * cw + stagger;
      if (u < -w / 2 + rx * 0.55 || u > w / 2 - rx * 0.55) continue;
      const h1 = ((Math.imul(i + 7, 73856093) ^ Math.imul(j + 3, 19349663) ^ Math.imul(seed + 1, 83492791)) >>> 0);
      if (h1 % 14 === 0) continue; // recessed dark cell
      const pi = (h1 >>> 4) % HARPA_PAL.length;
      const useEm = ((h1 >>> 9) % 100) < 50;
      const col = useEm ? HARPA_PAL[pi][1] : HARPA_PAL[pi][0];
      const off = 0.1 + ((h1 >>> 13) % 3) * 0.04;
      const [cx, cz] = fu(x, z, rot, u, 0);
      fpoly(b, useEm ? 'emissive' : 'gloss', col, cx, v, cz, rot, hex, off);
    }
  }
}

/* ------------------------------ Harpa Concert Hall ------------------------------ */
function buildHarpa(b: LandmarkBatch): void {
  const GLASS_A = '#1b2835', GLASS_B = '#202e3b', GLASS_C = '#253646', ROOF = '#2c3a46', ROOF_L = '#384a5a';
  const S_HARPA: SignStyle = { bg: '#0c1118', bg2: '#18222e', fg: '#ffffff', accent: '#e8b84a', pattern: 'glow', font: 'sans', weight: 800, border: true };
  // waterfront apron
  flatRect(b, 'matte', '#8f9498', 0, 42, 46, 8, 0.05);
  flatRect(b, 'matte', '#a39d92', -56, 2, 6, 44, 0.05);

  /* --- crystalline dark-glass volumes --- */
  b.extrude('glass', GLASS_A, [[-54, -22], [-44, -34], [-12, -34], [-4, -22], [-4, 20], [-14, 26], [-38, 26], [-54, 6]], 0, 26, { capTop: true });
  b.extrude('glass', GLASS_B, [[4, -20], [14, -35], [42, -32], [52, -16], [52, 14], [40, 18], [10, 18], [4, 8]], 0, 34, { capTop: true });
  b.extrude('glass', GLASS_C, [[-30, 6], [-32, 20], [-22, 38], [18, 38], [32, 24], [30, 8], [20, 2], [-20, 2]], 0, 30, { capTop: true });

  /* --- faceted roof prisms --- */
  b.extrude('gloss', ROOF, [[-24, 10], [-26, 22], [-16, 34], [14, 34], [24, 22], [22, 12]], 30, 5.0, { capTop: true });
  b.extrude('gloss', ROOF, [[8, -18], [16, -31], [40, -28], [47, -15], [47, 10], [38, 14], [12, 14]], 34, 5.0, { capTop: true });
  b.extrude('gloss', ROOF, [[-50, -19], [-42, -30], [-14, -30], [-8, -20], [-8, 16], [-16, 22], [-36, 22], [-50, 4]], 26, 5.0, { capTop: true });
  // glowing skylight strips on the roof terraces
  flatRect(b, 'emissive', '#3f5f78', 0, 24, 24, 2.2, 35.08);
  flatRect(b, 'emissive', '#3f5f78', 0, 18, 16, 2.0, 35.08);
  flatRect(b, 'emissive', '#36536a', 26, -2, 20, 2.2, 39.08);
  flatRect(b, 'emissive', '#36536a', -26, -4, 18, 2.2, 31.08);
  // a few faceted roof edge wedges for a sharper crystal silhouette
  b.tri('gloss', ROOF_L, [-16, 35.0, 34], [14, 35.0, 34], [0, 38.2, 24], [0, 1, 0.3]);
  b.tri('gloss', ROOF_L, [16, 39.0, -31], [40, 39.0, -28], [28, 42.2, -16], [0, 1, 0.2]);
  b.tri('gloss', ROOF_L, [-42, 31.0, -30], [-14, 31.0, -30], [-28, 34.6, -14], [0, 1, 0.2]);
  b.tri('gloss', ROOF_L, [-32, 30.0, 20], [-22, 30.0, 38], [-18, 34.2, 28], [0, 1, 0.2]);
  void GLASS_C;

  /* --- honeycomb glass facades --- */
  honeycomb(b, 0, 38.05, 0, 39.0, 29.6, 2.9, 3.3, 3); // V3 main front (+Z)
  // angled V3 facets (west & east)
  honeycomb(b, -27.25, 29.0, -0.75, 18.6, 29.2, 2.9, 3.3, 11);
  honeycomb(b, 25.3, 31.1, 0.68, 17.6, 29.2, 2.9, 3.3, 13);
  honeycomb(b, 30, 18.05, 0, 38.0, 33.4, 3.0, 3.4, 5); // V2 front
  honeycomb(b, -26, 26.05, 0, 23.0, 25.4, 2.8, 3.2, 7); // V1 front
  honeycomb(b, -54.05, -8, -Math.PI / 2, 26.0, 25.4, 2.8, 3.2, 9); // V1 west (-X) face
  honeycomb(b, -46.35, 16.2, -1.24, 22.6, 25.4, 2.8, 3.2, 15); // V1 south-west angled facet

  /* --- entrance, canopy & sign --- */
  b.box('glass', '#0e1a24', 0, 0.1, 38.3, 13.0, 5.3, 0.3);
  b.box('matte', '#121a21', 0, 0.1, 38.5, 13.6, 0.35, 0.5);
  for (const dx of [-4.6, -2.3, 0, 2.3, 4.6]) b.box('metal', '#9aa1a8', dx, 0.1, 38.52, 0.18, 5.2, 0.2);
  b.box('emissive', '#8f6f3c', 0, 4.7, 38.52, 12.2, 0.25, 0.14);
  b.box('metal', '#2b3640', 0, 5.75, 39.7, 17.0, 0.34, 2.8);
  b.box('emissive', '#b08d52', 0, 5.62, 39.9, 14.0, 0.1, 1.8);
  billboard(b, 'HARPA', 0, 9.0, 38.72, 10.4, 4.35, 0, S_HARPA, '#0c1218');
  // low warm light line at the base
  b.box('emissive', '#7f6335', 0, 0.06, 40.6, 30, 0.1, 0.28);
  // rooftop vents & north-side annex hint
  b.box('metal', '#7d858d', 22, 34.0, -24, 5.0, 2.2, 4.0);
  b.box('metal', '#6f777f', -30, 26.0, -24, 6.0, 2.6, 5.0);
}

/* ------------------------------ Sólfar / Sun Voyager ------------------------------ */
function buildSunVoyager(b: LandmarkBatch): void {
  const STEEL = '#ccd2d8', STEEL_L = '#e3e8ed', STEEL_D = '#a9b1b9';
  const S_SOL: SignStyle = { bg: '#15181c', bg2: '#232a31', fg: '#f0f2f4', accent: '#9fd0e8', pattern: 'waves', font: 'sans', border: true };
  // two-step granite plinth
  b.box('matte', '#85888c', 0, 0, 0, 21.8, 0.34, 6.9);
  b.box('matte', '#9a9da1', 0, 0.34, 0, 19.8, 0.34, 5.9);
  b.box('matte', '#7b7e82', 0, 0.68, 0, 18.6, 0.1, 4.9);
  const y0 = 0.78;
  const L = 18.2, x0 = -8.9, N = 10;
  const X = (t: number): number => x0 + L * t;
  const W = (t: number): number => 1.62 * Math.pow(Math.sin(Math.PI * (0.12 + 0.84 * t)), 0.7);
  const YD = (t: number): number => y0 + 1.35 + 2.08 * Math.pow(t, 2.4);
  const YK = y0 + 0.12;
  // keel spine
  for (let i = 0; i < 6; i++) {
    const t0 = i / 6, t1 = (i + 1) / 6;
    b.tube('metal', STEEL_D, [X(t0), YK + 0.12, 0], [X(t1), YK + 0.12, 0], 0.14, 5);
  }
  // hull strakes (3 per side) + ribs
  for (const s of [-1, 1]) {
    const rails: { y: (t: number) => number; z: (t: number) => number; r: number }[] = [
      { y: (t) => YD(t), z: (t) => s * W(t), r: 0.115 },
      { y: (t) => YD(t) * 0.55 + YK * 0.45, z: (t) => s * W(t) * 1.03, r: 0.095 },
      { y: (t) => YK + 0.18 + 0.45 * Math.pow(1 - t, 1.5), z: (t) => s * W(t) * 0.52, r: 0.085 },
    ];
    for (const rl of rails) {
      let prev: V3 = [X(0), rl.y(0), rl.z(0)];
      for (let i = 1; i <= N; i++) {
        const t = i / N, p: V3 = [X(t), rl.y(t), rl.z(t)];
        b.tube('metal', STEEL, prev, p, rl.r, 4);
        prev = p;
      }
    }
    // ribs at 9 stations
    for (let k = 0; k < 9; k++) {
      const t = 0.05 + (k / 8) * 0.9, x = X(t), w = W(t), yd = YD(t), ym = yd * 0.55 + YK * 0.45, yc = YK + 0.18 + 0.45 * Math.pow(1 - t, 1.5);
      const p1: V3 = [x, yd, s * w], p2: V3 = [x, ym, s * w * 1.03], p3: V3 = [x, yc, s * w * 0.52], p4: V3 = [x, YK + 0.12, 0];
      b.tube('metal', STEEL_D, p1, p2, 0.07, 3);
      b.tube('metal', STEEL_D, p2, p3, 0.07, 3);
      b.tube('metal', STEEL_D, p3, p4, 0.07, 3);
    }
    // oar-like rays sweeping up and back from the gunwale
    const raySt = [0.03, 0.14, 0.26, 0.38, 0.52, 0.68];
    raySt.forEach((t, i) => {
      const a: V3 = [X(t), YD(t), s * W(t)];
      const back = 1.5 + (i < 4 ? (3 - i) * 0.35 : -0.6);
      const up = 1.15 + (i < 4 ? (3 - i) * 0.22 : 0.1);
      const out = 0.62 + (i < 4 ? (3 - i) * 0.12 : 0.05);
      const tip: V3 = [a[0] - back, Math.min(y0 + 4.15, a[1] + up), s * (W(t) + out)];
      b.tube('metal', STEEL_L, a, tip, 0.055, 3);
    });
  }
  // deck beams
  for (const t of [0.22, 0.45, 0.66, 0.86]) {
    b.tube('metal', STEEL_D, [X(t), YD(t) - 0.14, -W(t)], [X(t), YD(t) - 0.14, W(t)], 0.065, 3);
  }
  // pointed prow converging at the bow
  const bx = X(1), bw = W(1), by = YD(1);
  for (const s of [-1, 1]) b.tube('metal', STEEL_L, [bx, by, s * bw], [10.35, y0 + 4.02, 0], 0.12, 4, 0.08);
  b.tube('metal', STEEL_L, [X(0.94), YK + 0.25, 0], [9.6, y0 + 2.3, 0], 0.13, 4);
  b.tube('metal', STEEL_L, [9.6, y0 + 2.3, 0], [10.35, y0 + 4.02, 0], 0.1, 4);
  // small wind vane on a slim mast amidships
  const tM = 0.42, mx = X(tM), my = YD(tM);
  b.tube('metal', STEEL_D, [mx, my - 0.2, 0], [mx, my + 1.25, 0], 0.05, 4);
  b.tube('metal', STEEL_L, [mx - 0.55, my + 0.95, 0], [mx + 0.75, my + 1.05, 0], 0.035, 3);
  b.tri('metal', STEEL_L, [mx + 0.75, my + 1.05, 0], [mx + 0.35, my + 1.22, 0], [mx + 0.35, my + 0.9, 0], [0, 0, 1]);
  // low granite plaque lectern beside the plinth (does not touch the hull)
  b.box('matte', '#7b7f84', 0, 0.05, 4.0, 5.6, 2.0, 0.42);
  billboard(b, 'SOLFAR\nSUN VOYAGER', 0, 1.28, 4.26, 5.9, 2.15, 0, S_SOL, '#343a40');
}

/* ------------------------------ Hallgrímskirkja ------------------------------ */
function buildHallgrimskirkja(b: LandmarkBatch): void {
  const CONC = '#d7d5cf', CONC_D = '#c7c5bf', CONC_L = '#e1dfd9', ROOF = '#5e6d6c', GLASS_D = '#2b3a49';
  const S_HG: SignStyle = { bg: '#1b1d20', bg2: '#2b3036', fg: '#f4f1e8', accent: '#b9c4cc', pattern: 'glow', font: 'sans', weight: 700, border: true };
  // plaza & broad steps
  flatRect(b, 'matte', '#b9b6af', 0, 31.4, 46, 9.5, 0.05);
  for (let i = 0; i < 4; i++) {
    const top = (i + 1) * 0.3, zf = 26.3 + (4 - i) * 0.95;
    b.box('matte', CONC_D, 0, 0, zf - 0.5, 31, top, 1.05);
  }

  /* --- nave, aisles & roof behind the facade --- */
  b.box('matte', CONC_D, 0, 0, -6.75, 34, 22.5, 40.5); // z -27..13.5
  b.gable('matte', ROOF, 0, 22.5, -6.75, 26.5, 8.6, 41.2);
  for (const s of [-1, 1]) {
    b.box('matte', CONC_D, s * 18.6, 0, -7.0, 3.8, 14.5, 37.0);
    b.hipRoof('matte', ROOF, s * 18.6, 14.5, -7.0, 3.9, 1.9, 37.2, 0, 0.94);
    // tall narrow side windows
    for (let k = 0; k < 5; k++) {
      const wz = 6.0 - k * 6.5;
      const [wx, wzz] = [s * 17.06, wz];
      archWin(b, wx, 15.8, wzz, s > 0 ? Math.PI / 2 : -Math.PI / 2, 1.5, 4.6, k % 2 ? '#31424f' : '#26343f', 'glass', 0.05, true);
      archWin(b, s * 20.52, 4.2, wzz, s > 0 ? Math.PI / 2 : -Math.PI / 2, 1.7, 5.4, k % 3 === 1 ? '#3d4e5a' : '#26343f', 'glass', 0.05, true);
    }
  }

  /* --- facade wings: stepped tapering fins (7 per side) --- */
  const finH = [48.0, 43.0, 38.0, 33.0, 28.5, 24.0, 20.0];
  // low base band + backing wall
  b.box('matte', CONC_D, 0, 0, 22.2, 52.6, 3.4, 6.2);
  b.box('matte', CONC_D, 0, 3.4, 16.9, 51.6, 12.6, 5.8); // z 14..19.8
  b.box('matte', CONC_L, 0, 15.8, 16.9, 52.2, 0.45, 6.0);
  for (const s of [-1, 1]) {
    finH.forEach((h, k) => {
      const fx = s * (8.85 + k * 2.8), zf = 25.5 - k * 0.55;
      b.box('matte', CONC, fx, 3.4, zf - 1.75, 1.95, h - 3.4, 3.5);
      b.box('matte', CONC_L, fx, h, zf - 1.75, 2.05, 0.45, 3.6);
      b.pyramid('matte', CONC, fx, h + 0.45, zf - 1.75, 2.1, 2.3, 3.55, 0, { topY: h + 3.4, capColor: '#9aa1a8' });
      // recessed dark glazing strip between this fin and the next
      if (k < finH.length - 1) {
        const nx = fx + s * 1.4, zs = zf - 0.5 - 1.75;
        const topY = Math.min(h, finH[k + 1]) - 3.0;
        frect(b, 'matte', CONC_D, nx, 4.2, zs, 0, -0.62, 0, 0.62, topY - 4.2, 0.02);
        frect(b, 'glass', k % 2 ? '#32465a' : GLASS_D, nx, 4.6, zs, 0, -0.44, 0, 0.44, topY - 5.0, 0.06);
      }
    });
    // outer buttress fin
    b.box('matte', CONC_D, s * 25.6, 0, 19.9, 1.3, 18.5, 3.4);
  }

  /* --- central tower (front z = 25.5, width 13) rising to 74.5 m --- */
  b.box('matte', CONC, 0, 0, 19.5, 13, 50, 12); // z 13.5..25.5
  // vertical ribs on the tower front & sides
  for (const ox of [-5.5, -3.9, 3.9, 5.5]) b.box('matte', CONC_L, ox, 3.4, 25.62, 0.95, 46.4, 0.5);
  for (const ox of [-4.6, 4.6]) {
    b.box('matte', CONC_L, ox, 3.4, 13.38, 0.95, 46.4, 0.5);
    b.box('matte', CONC_L, 6.62, 3.4, 19.5 + ox, 0.5, 46.4, 0.95);
    b.box('matte', CONC_L, -6.62, 3.4, 19.5 + ox, 0.5, 46.4, 0.95);
  }
  // pointed doorway
  fpoly(b, 'matte', CONC_L, 0, 0.1, 25.58, 0, archPts(6.0, 10.8, true, 10));
  fpoly(b, 'matte', CONC_D, 0, 0.1, 25.58, 0, archPts(4.9, 9.9, true, 10), 0.05);
  fpoly(b, 'gloss', '#242c34', 0, 0.15, 25.58, 0, archPts(4.0, 9.1, true, 10), 0.1);
  fpoly(b, 'matte', CONC_L, 0, 5.2, 25.58, 0, archPts(3.1, 3.2, true, 8), 0.15);
  frect(b, 'matte', '#4a3b2c', 0, 0.2, 25.58, 0, -1.7, 0, 1.7, 4.9, 0.14);
  frect(b, 'emissive', '#8f6f3c', 0, 0.3, 25.58, 0, -0.12, 0, 0.12, 4.6, 0.17);
  // tall pointed tracery window above the door
  gothicWin(b, 0, 13.2, 25.56, 0, 4.4, 13.8, '#32465a', CONC_L, 'glass', 0.05, 3);
  // clock on the tower
  clockFace(b, 0, 34.6, 25.62, 0, 1.95, '#d8cfb8', '#8f9499', (10 / 12) * TAU, (10 / 60) * TAU, 0.06, 'metal');
  // belfry stage y 50..62
  b.box('matte', CONC_D, 0, 50.0, 19.5, 11.0, 12.0, 10.0);
  b.box('matte', CONC_L, 0, 49.6, 19.5, 11.8, 0.6, 10.8);
  for (let f = 0; f < 4; f++) {
    const rot = f * (Math.PI / 2), fx = Math.sin(rot) * 5.52, fz = 19.5 + Math.cos(rot) * 5.02;
    for (const u of [-2.5, 0, 2.5]) {
      const [wx, wz] = fu(fx, fz, rot, u, 0.04);
      fpoly(b, 'matte', CONC_L, wx, 52.6, wz, rot, archPts(1.75, 7.6, true, 6), 0);
      fpoly(b, 'gloss', '#262e36', wx, 52.9, wz, rot, archPts(1.25, 7.0, true, 6), 0.05);
    }
  }
  // stepped crown & pointed spire
  b.box('matte', CONC_L, 0, 62.0, 19.5, 12.0, 0.6, 11.0);
  b.box('matte', CONC, 0, 62.6, 19.5, 7.6, 3.6, 7.6);
  b.box('matte', CONC_L, 0, 66.2, 19.5, 5.2, 3.6, 5.2);
  b.box('matte', CONC, 0, 69.8, 19.5, 4.3, 0.5, 4.3);
  b.pyramid('matte', CONC, 0, 70.3, 19.5, 4.1, 4.2, 4.1, 0, { topY: 75.6, capColor: '#aab0b6' });
  // 4 corner pinnacles
  for (const ox of [-1, 1]) for (const oz of [-1, 1]) {
    const px = ox * 4.55, pz = 19.5 + oz * 4.15;
    b.box('matte', CONC, px, 62.0, pz, 1.9, 8.4, 1.9);
    b.box('matte', CONC_L, px, 70.4, pz, 2.1, 0.45, 2.1);
    b.pyramid('matte', CONC, px, 70.85, pz, 2.0, 3.0, 2.0, 0, { topY: 74.6, capColor: '#aab0b6' });
  }
  // small centre cross-finial
  b.box('metal', '#9aa1a8', 0, 75.6, 19.5, 0.16, 2.2, 0.16);
  b.box('metal', '#9aa1a8', 0, 76.8, 19.5, 1.0, 0.16, 0.16);

  /* --- Leif Erikson statue on a pedestal in front --- */
  {
    const sx = -10.8, sz = 31.4;
    b.box('matte', '#b3b1aa', sx, 0.05, sz, 1.9, 0.4, 1.9);
    b.box('matte', '#bfbdb6', sx, 0.45, sz, 1.55, 2.1, 1.55);
    b.box('matte', '#cfcdc6', sx, 2.55, sz, 1.85, 0.22, 1.85);
    const BR = '#3d4a45';
    b.box('matte', BR, sx - 0.26, 2.77, sz, 0.42, 1.15, 0.5);
    b.box('matte', BR, sx + 0.26, 2.77, sz, 0.42, 1.15, 0.5);
    b.cyl('matte', BR, sx, sz, 0.48, 0.36, 3.85, 1.5, 8);
    b.box('matte', BR, sx, 5.1, sz, 0.95, 0.34, 0.5);
    b.smoothSphere('matte', BR, sx, 5.7, sz, 0.28, 0.3, 0.28, 7, 4);
    b.tube('matte', BR, [sx + 0.42, 5.05, sz], [sx + 1.05, 4.55, sz + 0.3], 0.14, 5, 0.1);
    b.tube('matte', BR, [sx - 0.45, 5.0, sz + 0.05], [sx - 0.9, 3.9, sz + 0.35], 0.15, 5, 0.1);
    b.box('matte', '#4a5751', sx - 0.6, 3.7, sz + 0.25, 0.75, 1.35, 0.16);
  }

  /* --- name sign on concrete posts to the right of the steps --- */
  {
    const gx = 10.4, gz = 31.9;
    for (const ox of [-5.0, 5.0]) b.box('matte', CONC_D, gx + ox, 0.05, gz, 0.55, 5.0, 0.55);
    billboard(b, 'HALLGRIM-\nKIRKJA', gx, 2.65, gz + 0.02, 9.2, 4.2, 0, S_HG, '#8c8982');
  }
}

/* ------------------------------ Tjörnin & Reykjavik City Hall ------------------------------ */
function buildTjornin(b: LandmarkBatch): void {
  const CONC = '#dcd7cb', CONC_D = '#c9c4b8', GLASS = '#22313d', LIT = '#ffd9a0';
  const S_RH: SignStyle = { bg: '#1c2228', bg2: '#2b343d', fg: '#f4f1e9', accent: '#8fc4d8', pattern: 'glow', font: 'sans', weight: 700, border: true };
  const S_TJ: SignStyle = { bg: '#16302a', bg2: '#234a40', fg: '#f2eedf', accent: '#e3c06a', pattern: 'waves', font: 'sans', weight: 700, border: true };

  /* --- Reykjavik City Hall on the north shore (x 25..87, z -187..-160) --- */
  // north plaza
  flatRect(b, 'matte', '#c4beb1', 52, -189.8, 66, 4.4, 0.05);
  // recessed glass ground floor (partly over the lake)
  b.box('glass', GLASS, 56, 0.0, -173.4, 55, 4.3, 21.2); // x 28.5..83.5, z -184..-162.8
  b.windows(72, 2.15, -162.74, 22, 3.2, 8, 1, 0, { glass: '#24333f', lit: LIT, litChance: 0.55, pad: 0.12, offset: 0.04, seed: 91 });
  b.windows(30, 2.15, -162.74, 2.8, 3.2, 1, 1, 0, { glass: '#24333f', lit: LIT, litChance: 0.6, pad: 0.15, offset: 0.04, seed: 92 });
  // pillars standing in the water at the lake edge + mid row
  for (let i = 0; i < 8; i++) {
    const px = 29.5 + i * 7.55;
    b.box('matte', CONC_D, px, -0.6, -160.4, 0.95, 5.0, 0.95);
    b.box('matte', CONC_D, px, -0.6, -169.2, 0.85, 4.9, 0.85);
  }
  // overhanging white upper slab
  b.box('matte', CONC, 56, 4.3, -173.45, 62.4, 0.62, 26.8); // x 24.8..87.2, z -186.85..-160.05
  // upper floor with long horizontal window bands
  b.box('matte', CONC, 56, 4.92, -174.15, 59, 4.4, 23.6); // z -185.95..-162.35, y 4.92..9.32
  b.windows(72.5, 7.15, -162.3, 18, 2.5, 6, 1, 0, { glass: '#24333f', lit: LIT, litChance: 0.55, frame: '#c9c4b8', pad: 0.1, offset: 0.04, seed: 93 });
  b.windows(29.5, 7.15, -162.3, 4.0, 2.5, 2, 1, 0, { glass: '#24333f', lit: LIT, litChance: 0.5, frame: '#c9c4b8', pad: 0.1, offset: 0.04, seed: 94 });
  b.windows(85.56, 7.1, -174.15, 20, 2.5, 6, 1, Math.PI / 2, { glass: '#24333f', lit: LIT, litChance: 0.45, frame: '#c9c4b8', pad: 0.12, offset: 0.04, seed: 95 });
  b.windows(26.44, 7.1, -174.15, 20, 2.5, 6, 1, -Math.PI / 2, { glass: '#24333f', lit: LIT, litChance: 0.45, frame: '#c9c4b8', pad: 0.12, offset: 0.04, seed: 96 });
  b.windows(56, 7.1, -186.0, 50, 2.5, 14, 1, Math.PI, { glass: '#24333f', lit: LIT, litChance: 0.4, frame: '#c9c4b8', pad: 0.12, offset: 0.04, seed: 97 });
  // roof slab, green-grey roof surface, skylights & plant
  b.box('matte', '#cbc7bc', 56, 9.32, -173.9, 61.4, 0.55, 25.4);
  flatRect(b, 'matte', '#77877b', 56, -173.9, 58.6, 22.6, 9.885);
  b.box('matte', CONC_D, 38, 9.88, -175, 7.0, 1.1, 4.4);
  b.box('metal', '#aeb4ba', 74, 9.88, -176, 4.4, 1.5, 3.4);
  b.box('emissive', '#7a5f36', 56, 9.88, -170, 9.0, 0.22, 3.6);
  // entrance deck & canopy on the lake side
  b.box('matte', CONC_D, 44, 4.12, -157.6, 12.5, 0.36, 5.2); // z -160.2..-155.0
  b.box('matte', CONC, 44, 0.9, -156.6, 11.0, 0.25, 3.0);
  for (const ox of [-5, 5]) b.box('matte', '#c5c0b4', 44 + ox, -0.5, -156.4, 0.55, 1.45, 0.55);
  b.box('emissive', '#8f6f3c', 44, 4.55, -162.36, 7.4, 2.9, 0.14);
  // RAÐHÚS / CITY HALL sign
  billboard(b, 'RAÐHÚS\nCITY HALL', 44, 7.1, -162.26, 9.4, 4.1, 0, S_RH, '#1a2026');

  /* --- footbridge across the lake at x = -40 (z -142..+156) --- */
  const bx = -40, z0 = -142, z1 = 156, len = z1 - z0, zc = (z0 + z1) / 2;
  b.box('metal', '#4b5056', bx, 0.55, zc, 4.7, 0.32, len);
  b.box('matte', '#a8845c', bx, 0.87, zc, 4.2, 0.17, len);
  for (let z = z0 + 5; z < z1 - 3; z += 12.5) flatRect(b, 'matte', '#92714c', bx, z, 4.2, 0.24, 1.045);
  for (let z = z0 + 4; z < z1; z += 24) b.box('matte', '#7f7a70', bx, -0.45, z, 3.4, 1.0, 1.05);
  // railings: posts + 2 rails + wooden handrail
  for (const s of [-1, 1]) {
    const rx = bx + s * 2.12;
    b.box('metal', '#565c63', rx, 1.5, zc, 0.12, 0.1, len);
    b.box('gloss', '#7c5c3c', rx, 2.06, zc, 0.24, 0.1, len);
    for (let z = z0 + 1; z <= z1; z += 12.45) b.box('metal', '#565c63', rx, 1.04, z, 0.12, 1.02, 0.12);
  }
  // TJÖRNIN sign at the north bridge entrance
  b.box('metal', '#3d4247', bx - 2.7, 0, -144.4, 0.22, 4.4, 0.22);
  b.box('metal', '#3d4247', bx + 2.7, 0, -144.4, 0.22, 4.4, 0.22);
  b.box('matte', '#1b2a22', bx, 1.25, -144.4, 6.4, 3.0, 0.24);
  b.sign('TJÖRNIN', bx, 2.75, -144.56, 5.8, 2.75, Math.PI, S_TJ);
  b.sign('TJÖRNIN', bx, 2.75, -144.24, 5.8, 2.75, 0, S_TJ);

  /* --- small viewing deck off the bridge at mid-lake --- */
  b.box('matte', '#a8845c', bx + 5.6, 0.87, 30, 11.2, 0.17, 6.4);
  b.box('metal', '#4b5056', bx + 5.6, 0.58, 30, 11.4, 0.3, 6.6);
  for (const z of [27.2, 32.8]) {
    b.box('gloss', '#7c5c3c', bx + 6.0, 2.06, z, 10.4, 0.1, 0.2);
    for (let k = 0; k < 5; k++) b.box('metal', '#565c63', bx + 1.2 + k * 2.4, 1.04, z, 0.12, 1.02, 0.12);
  }
  b.box('gloss', '#7c5c3c', bx + 11.2, 2.06, 30, 0.2, 0.1, 6.2);
  for (const z of [27.4, 32.6]) b.box('metal', '#565c63', bx + 11.2, 1.04, z, 0.12, 1.02, 0.12);
  b.box('matte', '#7a5a3a', bx + 6.4, 1.04, 30, 1.6, 0.12, 0.5);

  /* --- floating fountain jet at (0, 30) --- */
  {
    const fx = 0, fz = 30;
    b.cyl('gloss', '#d9dde0', fx, fz, 2.3, 2.3, 0.04, 0.28, 10);
    b.cyl('emissive', '#7fb9da', fx, fz, 0.44, 0.14, 0.3, 5.7, 6, { cap: false });
    b.sphere('emissive', '#a4d2ea', fx, 6.15, fz, 0.5, 0.36, 0.5, 6, 4);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.2, ca = Math.cos(a), sa = Math.sin(a);
      b.tube('emissive', '#69a4c6', [fx + ca * 0.3, 0.9, fz + sa * 0.3], [fx + ca * 2.9, 2.7 + (i % 2) * 0.5, fz + sa * 2.9], 0.12, 3);
      b.tube('emissive', '#69a4c6', [fx + ca * 2.9, 2.7 + (i % 2) * 0.5, fz + sa * 2.9], [fx + ca * 4.9, 0.2, fz + sa * 4.9], 0.1, 3);
    }
  }

  /* --- swans --- */
  const swan = (sx: number, sz: number, dx: number, dz: number, sc = 1): void => {
    const L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L, px = -uz, pz = ux;
    b.smoothSphere('gloss', '#f3f3ee', sx, 0.34, sz, 0.9 * sc, 0.42 * sc, 0.5 * sc, 7, 4);
    b.tube('gloss', '#f3f3ee', [sx + ux * 0.55 * sc, 0.45, sz + uz * 0.55 * sc], [sx + ux * 0.78 * sc, 0.95 * sc, sz + uz * 0.78 * sc], 0.075 * sc, 3);
    b.tube('gloss', '#f3f3ee', [sx + ux * 0.78 * sc, 0.95 * sc, sz + uz * 0.78 * sc], [sx + ux * 0.66 * sc, 1.22 * sc, sz + uz * 0.66 * sc], 0.065 * sc, 3);
    b.smoothSphere('gloss', '#f6f4ea', sx + ux * 0.66 * sc, 1.25 * sc, sz + uz * 0.66 * sc, 0.15 * sc, 0.12 * sc, 0.13 * sc, 6, 4);
    b.tube('matte', '#e08a2a', [sx + ux * 0.76 * sc, 1.22 * sc, sz + uz * 0.76 * sc], [sx + ux * 0.98 * sc, 1.16 * sc, sz + uz * 0.98 * sc], 0.05 * sc, 3, 0.02);
    void px; void pz;
  };
  swan(-24, 62, 1, 0.3, 1.0);
  swan(14, 84, -0.8, 0.4, 0.92);
  swan(34, 10, 0.4, -1, 0.95);
  swan(-72, 28, 1, -0.6, 1.0);
  swan(62, 108, -1, 0.2, 0.9);

  /* --- reeds along the shoreline --- */
  const reedCluster = (rx: number, rz: number): void => {
    for (let i = 0; i < 6; i++) {
      const ox = Math.sin(i * 2.1 + rx * 0.13) * 1.3, oz = Math.cos(i * 1.7 + rz * 0.11) * 1.1;
      b.cone('matte', i % 2 ? '#6f8f4a' : '#8a9a56', rx + ox, rz + oz, 0.09, 0.02, 1.1 + (i % 3) * 0.4, 3);
    }
    flatDisc(b, 'gloss', '#4f7d4c', rx + 0.6, rz - 0.4, 0.85, 0.075, 7);
  };
  reedCluster(-47, -145); reedCluster(-29, -139); reedCluster(22, -146); reedCluster(96, -156);
  reedCluster(-124, 18); reedCluster(-102, 96); reedCluster(-58, -132);

  /* --- a few lamps along the bridge & City Hall --- */
  lampPost(b, -43.0, -139.5, 3.8, 0.05, '#262c30', '#ffdca6', 0.26);
  lampPost(b, -37.0, -139.5, 3.8, 0.05, '#262c30', '#ffdca6', 0.26);
  lampPost(b, -43.0, 152.0, 3.8, 0.05, '#262c30', '#ffdca6', 0.26);
  lampPost(b, -37.0, 152.0, 3.8, 0.05, '#262c30', '#ffdca6', 0.26);
  lampPost(b, 24.5, -158.0, 4.6, 0.0, '#262c30', '#ffdca6', 0.3);
  lampPost(b, 88.0, -158.0, 4.6, 0.0, '#262c30', '#ffdca6', 0.3);
}

/* ------------------------------ Alþingi ------------------------------ */
function buildAlthing(b: LandmarkBatch): void {
  const ST = '#c9c2b2', ST_L = '#d6cfbf', ST_D = '#b8b09f', TRIM = '#ddd6c6', GLASS = '#2c3844', LIT = '#a47c40', BRONZE = '#3d4a3f';
  const S_AL: SignStyle = { bg: '#2f2a22', bg2: '#3d362c', fg: '#ead9b4', accent: '#b39a6c', pattern: 'glow', font: 'serif', border: true };
  flatRect(b, 'matte', '#beb7a7', 0, 19.5, 38, 14, 0.055); // Austurvöllur square paving

  /* --- main two-storey stone block (x -20..20, z -14..8) --- */
  b.box('matte', ST, 0, 0, -3, 40, 12.0, 22);
  // rusticated ground storey
  b.box('matte', ST_D, 0, 0, -2.8, 40.5, 5.2, 22.3); // front z = 8.35
  for (const y of [1.75, 3.5]) b.box('matte', '#a69e8d', 0, y, -2.8, 40.7, 0.13, 22.45);
  // corner quoins
  for (const s of [-1, 1]) for (let k = 0; k < 6; k++) {
    b.box('matte', ST_L, s * 19.85, 5.4 + k * 1.08, 8.06, 1.0, 0.62, 0.3);
    b.box('matte', ST_L, s * 20.06, 0.4 + k * 2.0, 8.1, 0.3, 0.95, 1.1);
  }
  // wing windows: ground-floor arched + upper rectangular
  for (const bx of [-18.2, -14.9, -11.6, -8.3, 8.3, 11.6, 14.9, 18.2]) {
    const lit = (Math.round(Math.abs(bx) * 10) % 3) === 0;
    archWin(b, bx, 1.25, 8.36, 0, 1.65, 3.55, lit ? LIT : GLASS, lit ? 'emissive' : 'glass', 0.04, false, ST_L, 0.28, 6);
    const wz = 8.06, cy = 8.7;
    frect(b, 'matte', TRIM, bx, cy, wz, 0, -1.1, -1.5, 1.1, 1.5, 0);
    frect(b, lit ? 'emissive' : 'glass', lit ? '#8f6c3a' : '#2e3b48', bx, cy, wz, 0, -0.82, -1.22, 0.82, 1.22, 0.03);
    frect(b, 'matte', ST_L, bx, cy, wz, 0, -0.07, -1.22, 0.07, 1.22, 0.05);
    frect(b, 'matte', ST_L, bx, cy, wz, 0, -0.82, -0.07, 0.82, 0.07, 0.05);
    b.box('matte', TRIM, bx, 10.35, wz + 0.1, 2.5, 0.28, 0.34);
  }
  // side facades
  b.windows(20.06, 8.45, -3, 18, 8.0, 5, 2, Math.PI / 2, { glass: GLASS, lit: LIT, litChance: 0.3, frame: ST_D, pad: 0.22, offset: 0.05, seed: 101 });
  b.windows(-20.06, 8.45, -3, 18, 8.0, 5, 2, -Math.PI / 2, { glass: GLASS, lit: LIT, litChance: 0.3, frame: ST_D, pad: 0.22, offset: 0.05, seed: 102 });
  b.windows(0, 8.3, -14.06, 34, 8.4, 10, 2, Math.PI, { glass: GLASS, lit: LIT, litChance: 0.25, frame: ST_D, pad: 0.22, offset: 0.05, seed: 103 });

  /* --- central projecting portico with pediment --- */
  b.box('matte', ST_L, 0, 0, 9.6, 12.6, 12.3, 3.4); // z 7.9..11.3
  b.box('matte', ST_D, 0, 0, 10.1, 13.4, 1.2, 4.4); // podium z 7.9..12.3
  for (let j = 0; j < 3; j++) {
    const top = 0.9 - j * 0.3;
    b.box('matte', ST, 0, 0, 12.3 + (j + 1) * 0.55 - 0.3, 14.2, top, 0.62);
  }
  for (const ox of [-4.6, -1.55, 1.55, 4.6]) {
    b.box('matte', TRIM, ox, 1.2, 11.4, 1.2, 0.5, 1.2);
    b.cyl('matte', ST_L, ox, 11.4, 0.38, 0.31, 1.7, 7.55, 8);
    b.box('matte', TRIM, ox, 9.25, 11.4, 1.35, 0.45, 1.35);
  }
  // door behind the columns
  archWin(b, 0, 1.25, 11.32, 0, 2.5, 5.8, '#2d2a25', 'gloss', 0.04, false, TRIM, 0.36, 6);
  frect(b, 'matte', '#4a3a28', 0, 1.3, 11.36, 0, -1.05, 0, 1.05, 4.6, 0.02);
  // tall entablature carrying the sign, pediment above
  b.box('matte', '#cfc8b8', 0, 9.7, 9.8, 13.2, 4.0, 4.4); // z 7.6..12.0, y 9.7..13.7
  b.box('matte', TRIM, 0, 13.65, 9.8, 14.2, 0.4, 5.1);
  fpoly(b, 'matte', '#d2cbbe', 0, 14.05, 12.05, 0, [[-6.8, 0], [6.8, 0], [0, 3.5]]);
  fpoly(b, 'matte', '#bdb6a7', 0, 14.6, 12.11, 0, [[-5.3, 0], [5.3, 0], [0, 2.3]]);
  disc(b, 'matte', '#cfc8b8', 0, 15.6, 12.17, 0, 0.62, 8);
  billboard(b, 'ALTHINGI', 0, 11.7, 12.06, 8.0, 3.45, 0, S_AL, '#aba391');

  /* --- low pitched roof with central cupola --- */
  b.hipRoof('matte', '#4f5a63', 0, 12.0, -3.1, 41.6, 3.1, 22.9, 0, 0.82);
  b.cyl('matte', '#d5cebf', 0, -3.1, 1.45, 1.25, 15.0, 2.7, 8);
  b.cyl('gloss', '#4f5f5b', 0, -3.1, 1.65, 1.45, 17.6, 0.5, 8);
  b.smoothSphere('matte', '#5f8f7e', 0, 17.9, -3.1, 1.72, 1.55, 1.72, 10, 6);
  b.cyl('metal', '#c9b277', 0, -3.1, 0.1, 0.05, 19.2, 1.4, 5);
  b.sphere('metal', '#c9b277', 0, 18.95, -3.1, 0.3, 0.3, 0.3, 6, 4);
  // tiny roof dormers
  for (const dx of [-11, 11]) {
    b.box('matte', ST_L, dx, 12.7, 6.4, 1.8, 1.2, 1.5);
    b.hipRoof('matte', '#4a545d', dx, 13.9, 6.4, 2.0, 0.8, 1.7, 0, 0.4);
  }

  /* --- square in front: lawns, statue, flagpoles & name slab --- */
  for (const s of [-1, 1]) b.box('matte', '#4d7745', s * 11.6, 0.05, 19.6, 6.6, 0.08, 5.4);
  // Jón Sigurðsson statue
  {
    const sx = 0, sz = 20.6;
    b.box('matte', '#b1ab9f', sx, 0.05, sz, 2.3, 0.4, 2.3);
    b.box('matte', '#bdb7aa', sx, 0.45, sz, 1.85, 2.0, 1.85);
    b.box('matte', TRIM, sx, 2.45, sz, 2.15, 0.22, 2.15);
    b.box('matte', BRONZE, sx - 0.25, 2.67, sz, 0.42, 1.15, 0.5);
    b.box('matte', BRONZE, sx + 0.25, 2.67, sz, 0.42, 1.15, 0.5);
    b.cyl('matte', BRONZE, sx, sz, 0.48, 0.36, 3.78, 1.5, 8);
    b.box('matte', BRONZE, sx, 5.05, sz, 0.9, 0.3, 0.5);
    b.smoothSphere('matte', BRONZE, sx, 5.58, sz, 0.27, 0.29, 0.27, 7, 4);
    b.tube('matte', BRONZE, [sx + 0.4, 4.95, sz], [sx + 0.95, 4.35, sz + 0.3], 0.14, 5, 0.1);
    b.tube('matte', BRONZE, [sx - 0.4, 4.95, sz], [sx - 0.8, 4.1, sz + 0.25], 0.14, 5, 0.1);
    b.box('matte', '#47524a', sx, 4.55, sz + 0.28, 0.6, 0.75, 0.08);
  }
  // Icelandic flagpoles
  for (const s of [-1, 1]) {
    const fx = s * 8.6, fz = 15.2;
    b.box('matte', '#a9a397', fx, 0.05, fz, 0.7, 0.3, 0.7);
    b.cyl('metal', '#e4e2dc', fx, fz, 0.075, 0.045, 0.35, 8.4, 5);
    b.sphere('metal', '#d9b35a', fx, 8.85, fz, 0.13, 0.13, 0.13, 5, 4);
    const fy = 6.9, fw = 2.5, fh = 1.65;
    frect(b, 'gloss', '#1f4fa0', fx, fy, fz + 0.08, 0, 0.05, 0, 0.05 + fw, fh, 0);
    frect(b, 'gloss', '#f4f2ec', fx, fy, fz + 0.1, 0, 0.05 + fw * 0.28, 0, 0.05 + fw * 0.28 + 0.5, fh, 0);
    frect(b, 'gloss', '#f4f2ec', fx, fy, fz + 0.1, 0, 0.05, fh * 0.5 - 0.25, 0.05 + fw, fh * 0.5 + 0.25, 0);
    frect(b, 'gloss', '#c8202a', fx, fy, fz + 0.12, 0, 0.05 + fw * 0.28 + 0.14, 0, 0.05 + fw * 0.28 + 0.36, fh, 0);
    frect(b, 'gloss', '#c8202a', fx, fy, fz + 0.12, 0, 0.05, fh * 0.5 - 0.1, 0.05 + fw, fh * 0.5 + 0.1, 0);
  }
  // freestanding stone name slab on the square
  b.box('matte', '#c4bdad', 8.4, 0.05, 24.0, 7.0, 3.25, 0.45);
  b.box('matte', '#b3ac9c', 8.4, 3.3, 24.0, 7.5, 0.2, 0.62);
  billboard(b, 'ALTHINGI', 8.4, 1.75, 24.26, 6.0, 2.75, 0, S_AL, '#8f8878');
}

/* ================================================================
 *  CAPE TOWN
 * ================================================================ */

/** Cape Dutch / Georgian decorative gable made of stacked convex trapezoids. */
function capeGable(b: LandmarkBatch, x: number, y: number, z: number, rot: number, style: number, col: ColorIn, trim: ColorIn, w: number): void {
  const trap = (w0: number, w1: number, v0: number, h: number, c: ColorIn, off = 0.06): void => {
    fpoly(b, 'matte', c, x, y, z, rot, [[-w0 / 2, v0], [w0 / 2, v0], [w1 / 2, v0 + h], [-w1 / 2, v0 + h]], off);
  };
  let topV = 4.0, topW = 1.2;
  if (style === 0) {
    // Cape Dutch neck gable with scroll shoulders
    trap(w, w * 0.82, 0, 0.9, col); trap(w * 0.82 + 0.03, w * 0.6, 0.88, 1.15, col);
    trap(w * 0.6, w * 0.34, 2.01, 1.05, col); trap(w * 0.34, 0.7, 3.04, 0.95, col);
    // white scroll trims
    frect(b, 'matte', trim, x, y, z, rot, -w * 0.41, 0.84, w * 0.41, 0.98, 0.09);
    frect(b, 'matte', trim, x, y, z, rot, -w * 0.3, 1.96, w * 0.3, 2.1, 0.09);
    topV = 3.7; topW = 0.9;
  } else if (style === 1) {
    // stepped gable
    trap(w, w, 0, 0.85, col); trap(w * 0.8, w * 0.8, 0.85, 1.0, col);
    trap(w * 0.58, w * 0.58, 1.85, 1.0, col); trap(w * 0.36, w * 0.36, 2.85, 1.0, col);
    trap(w * 0.36, 0.6, 3.85, 0.85, col);
    for (const [vv, ww] of [[0.85, w], [1.85, w * 0.8], [2.85, w * 0.58], [3.85, w * 0.36]]) {
      frect(b, 'matte', trim, x, y, z, rot, -ww / 2, vv - 0.08, ww / 2, vv + 0.08, 0.09);
    }
    topV = 3.5; topW = 0.7;
  } else {
    // bell / holbol gable with concave sweep suggested by tapered tiers
    trap(w, w * 0.9, 0, 0.95, col); trap(w * 0.9, w * 0.56, 0.93, 1.35, col);
    trap(w * 0.56, w * 0.3, 2.26, 1.2, col); trap(w * 0.3, 0.5, 3.44, 0.95, col);
    frect(b, 'matte', trim, x, y, z, rot, -w * 0.45, 0.9, w * 0.45, 1.03, 0.09);
    topV = 3.2; topW = 0.8;
  }
  // white-rimmed oval attic window + finial
  disc(b, 'matte', trim, x, y + topV - 0.85, z, rot, 0.72, 10, 0.11, 1.25);
  disc(b, 'glass', '#26343f', x, y + topV - 0.85, z, rot, 0.5, 8, 0.13, 1.25);
  b.sphere('matte', trim, ...fpt(x, y + topV + 0.15, z, rot, 0, 0, 0.1), 0.22, 0.28, 0.22, 6, 4);
  void topW;
}

/** Small window/door bay on a Cape Dutch facade (in facade-local frame). */
function dutchBay(b: LandmarkBatch, fx: number, fy: number, fz: number, rot: number, u: number, kind: 'door' | 'win', trim: ColorIn, lit = false): void {
  const wall = '#26343f';
  if (kind === 'door') {
    frect(b, 'matte', trim, fx, fy, fz, rot, u - 0.74, 0, u + 0.74, 2.42, 0.03);
    frect(b, 'gloss', '#1f4a34', fx, fy, fz, rot, u - 0.56, 0, u + 0.56, 2.24, 0.05);
    frect(b, 'matte', '#163727', fx, fy, fz, rot, u - 0.04, 0.05, u + 0.04, 2.18, 0.07);
    frect(b, 'matte', '#163727', fx, fy, fz, rot, u - 0.56, 1.1, u + 0.56, 1.18, 0.07);
    disc(b, 'metal', '#c9a45a', fx, fy + 1.25, fz, rot, 0.07, 5, 0.09);
  } else {
    frect(b, 'matte', trim, fx, fy, fz, rot, u - 0.78, 0.55, u + 0.78, 2.85, 0.03);
    frect(b, lit ? 'emissive' : 'glass', lit ? '#a67c40' : wall, fx, fy, fz, rot, u - 0.56, 0.76, u + 0.56, 2.64, 0.055);
    frect(b, 'matte', trim, fx, fy, fz, rot, u - 0.05, 0.76, u + 0.05, 2.64, 0.075);
    frect(b, 'matte', trim, fx, fy, fz, rot, u - 0.56, 1.65, u + 0.56, 1.75, 0.075);
    // green shutters
    for (const s of [-1, 1]) {
      const u0 = s < 0 ? u - 1.28 : u + 0.8, u1 = s < 0 ? u - 0.8 : u + 1.28;
      frect(b, 'gloss', '#2e6b45', fx, fy, fz, rot, u0, 0.72, u1, 2.68, 0.04);
      frect(b, 'matte', '#235237', fx, fy, fz, rot, u0 + 0.08, 0.82, u1 - 0.08, 2.58, 0.06);
    }
  }
}

/* ------------------------------ Bo-Kaap ------------------------------ */
function buildBoKaap(b: LandmarkBatch): void {
  const PAL = ['#e8577a', '#3fb5b0', '#f2c230', '#b58ad6', '#9bc94a', '#6fb7e8', '#f08a3c', '#8fd9b8', '#e85d4a', '#f2a8c4'];
  const ROOFS = ['#9c4c35', '#87939a', '#8f5536'];
  const TRIM = '#f4f1e8', LANE = 3.4, DEPTH = 9.5, HZ = [-24.2, -12.1, 0, 12.1, 24.2], BW = 11.3;
  const S_BK: SignStyle = { bg: '#1b3a5c', bg2: '#2f6a94', fg: '#ffffff', accent: '#ffd35a', pattern: 'stripes', font: 'display', border: true };

  /* --- cobbled lane with subtle bands & gutters --- */
  flatRect(b, 'matte', '#8b867e', 0, 0, 7.6, 70, 0.05);
  for (let k = 0; k < 10; k++) flatRect(b, 'matte', '#7c776f', 0, -31 + k * 6.9, 6.8, 0.55, 0.058);
  flatRect(b, 'matte', '#a29c92', -3.1, 0, 0.36, 70, 0.06);
  flatRect(b, 'matte', '#a29c92', 3.1, 0, 0.36, 70, 0.06);
  for (let k = 0; k < 16; k++) flatRect(b, 'matte', '#969188', -1.2 + (k % 4) * 0.8, -30 + k * 4.0, 0.5, 0.5, 0.064);
  // cobble / gutter detailing: drainage channel, kerb setts and scattered darker paving stones
  flatRect(b, 'matte', '#6f6a63', 0, 0, 0.42, 69, 0.062);
  for (let k = 0; k < 14; k++) {
    const zz = -31 + k * 4.8;
    flatRect(b, 'matte', '#7a756d', -2.7, zz, 0.7, 1.3, 0.064);
    flatRect(b, 'matte', '#7a756d', 2.7, zz + 2.2, 0.7, 1.3, 0.064);
  }
  for (let k = 0; k < 18; k++) flatRect(b, 'matte', k % 2 ? '#938e85' : '#837e76', (k % 3 - 1) * 1.7, -30.5 + k * 3.5, 0.75, 0.9, 0.066);

  /* --- two facing rows of five candy-coloured houses --- */
  for (const s of [-1, 1] as const) {
    HZ.forEach((zc, i) => {
      const ix = i + (s > 0 ? 2 : 0);
      const wall = PAL[ix % PAL.length];
      const roofCol = ROOFS[(i + (s > 0 ? 1 : 0)) % ROOFS.length];
      const eave = 5.9 + (i % 3) * 0.22, roofH = 3.1;
      const cx = s * (LANE + DEPTH / 2), rot = s > 0 ? -Math.PI / 2 : Math.PI / 2, fx = s * LANE;
      // body + steep roof
      b.box('matte', wall, cx, 0, zc, DEPTH, eave, BW);
      b.box('matte', TRIM, cx, 0, zc, DEPTH + 0.12, 0.5, BW + 0.12);
      b.gable('matte', roofCol, cx, eave, zc, BW + 0.5, roofH, DEPTH + 0.5, Math.PI / 2);
      // decorative front gable
      capeGable(b, fx, eave, zc, rot, (i + (s > 0 ? 1 : 0)) % 3, wall, TRIM, BW + 0.1);
      // white band between floors & under eaves
      frect(b, 'matte', TRIM, fx, 0, zc, rot, -BW / 2, 3.28, BW / 2, 3.46, 0.05);
      frect(b, 'matte', TRIM, fx, 0, zc, rot, -BW / 2, eave - 0.24, BW / 2, eave, 0.05);
      // stoep (raised veranda) + step
      b.box('matte', '#d9d3c6', s * (LANE - 0.56), 0, zc, 1.14, 0.42, 8.6);
      b.box('matte', '#cfc9bc', s * (LANE - 1.3), 0, zc, 0.5, 0.2, 2.6);
      // white posts + flat canopy
      for (const pz of [zc - 3.75, zc + 3.75]) b.box('gloss', TRIM, s * (LANE - 0.95), 0.42, pz, 0.15, 2.56, 0.15);
      b.box('gloss', TRIM, s * (LANE - 0.62), 2.98, zc, 1.5, 0.13, 8.7);
      b.box('matte', wall, s * (LANE - 0.05), 2.98, zc, 0.12, 0.16, 8.7);
      // door & windows
      dutchBay(b, fx, 0.42, zc, rot, 0, 'door', TRIM);
      const litA = (ix % 4) === 1, litB = (ix % 5) === 2;
      dutchBay(b, fx, 0.42, zc, rot, -2.65, 'win', TRIM, litA);
      dutchBay(b, fx, 0.42, zc, rot, 2.65, 'win', TRIM, litB);
      // upper sash windows with shutters
      for (const u of [-2.4, 0, 2.4]) {
        const lit = ((ix + (u === 0 ? 1 : 0)) % 5) === 3;
        frect(b, 'matte', TRIM, fx, 0, zc, rot, u - 0.72, 3.72, u + 0.72, 5.58, 0.04);
        frect(b, lit ? 'emissive' : 'glass', lit ? '#a67c40' : '#26343f', fx, 0, zc, rot, u - 0.52, 3.9, u + 0.52, 5.4, 0.06);
        frect(b, 'matte', TRIM, fx, 0, zc, rot, u - 0.05, 3.9, u + 0.05, 5.4, 0.08);
        frect(b, 'matte', TRIM, fx, 0, zc, rot, u - 0.52, 4.6, u + 0.52, 4.7, 0.08);
        if (u !== 0) {
          for (const q of [-1, 1]) {
            const u0 = q < 0 ? u - 1.2 : u + 0.74, u1 = q < 0 ? u - 0.74 : u + 1.2;
            frect(b, 'gloss', '#2e6b45', fx, 0, zc, rot, u0, 3.86, u1, 5.44, 0.045);
          }
        } else if (i % 2 === 0) {
          // little juliet balcony
          const bp = fpt(fx, 3.65, zc, rot, 0, 0.24, 0);
          b.box('metal', '#23262a', bp[0], 3.65, bp[2], 1.85, 0.07, 0.42, rot);
          b.box('metal', '#23262a', bp[0], 4.2, bp[2], 1.85, 0.06, 0.06, rot);
          for (const q of [-0.8, 0, 0.8]) { const p2 = fpt(fx, 0, zc, rot, q, 0.24, 0); b.box('metal', '#23262a', p2[0], 3.7, p2[2], 0.05, 0.52, 0.05, rot); }
        }
      }
      // flower boxes below the ground-floor windows
      for (const u of [-2.65, 2.65]) {
        const p = fpt(fx, 1.02, zc, rot, u, 0.2, 0);
        b.box('matte', '#3f6b3f', p[0], p[1], p[2], 1.55, 0.26, 0.28, rot);
        frect(b, 'gloss', '#e8456a', fx, 1.02, zc, rot, u - 0.68, 0.28, u - 0.25, 0.55, 0.35);
        frect(b, 'gloss', '#f4c430', fx, 1.02, zc, rot, u - 0.18, 0.28, u + 0.18, 0.55, 0.35);
        frect(b, 'gloss', '#f08aa8', fx, 1.02, zc, rot, u + 0.25, 0.28, u + 0.68, 0.55, 0.35);
      }
      // hanging lanterns flanking the door
      for (const u of [-1.25, 1.25]) {
        const p = fpt(fx, 2.62, zc, rot, u, 0.26, 0);
        b.box('metal', '#26221e', p[0], 2.9, p[2], 0.08, 0.08, 0.3, rot);
        b.box('metal', '#26221e', p[0], 2.35, p[2], 0.26, 0.08, 0.26, rot);
        b.box('emissive', '#c99750', p[0], 2.43, p[2], 0.21, 0.48, 0.21, rot);
      }
      // chimney
      b.box('matte', '#efece4', cx + 0.6, eave + 1.9, zc + (i % 2 ? 2.5 : -2.3), 0.66, 1.9, 0.66);
      b.box('matte', '#5a5148', cx + 0.6, eave + 3.8, zc + (i % 2 ? 2.5 : -2.3), 0.84, 0.16, 0.84);
      // small bakoven (outdoor oven) bump on some houses
      if (i % 2 === 1) {
        const oz = zc + (s > 0 ? 4.6 : -4.6);
        b.box('matte', wall, s * (LANE - 0.35), 0, oz, 0.7, 3.1, 1.5);
        b.sphere('matte', '#d9d3c6', s * (LANE - 0.35), 3.25, oz, 0.5, 0.45, 0.7, 7, 4);
      }
      // lower stoep step, white corner quoins and an extra eave bracket
      b.box('matte', '#d4cec1', s * (LANE - 2.0), 0, zc, 0.56, 0.12, 2.9);
      for (const q of [-1, 1]) frect(b, 'matte', TRIM, fx, 0.42, zc, rot, q * (BW / 2 - 0.36) - 0.2, 0, q * (BW / 2 - 0.36) + 0.2, eave - 0.5, 0.055);
      // rear gable end + rear windows facing the camera side (enriches the outer row)
      const xb = s * (LANE + DEPTH), rotB = s > 0 ? Math.PI / 2 : -Math.PI / 2;
      disc(b, 'matte', TRIM, xb, eave + roofH * 0.36, zc, rotB, 0.72, 8, 0.06, 1.2);
      disc(b, 'glass', '#26343f', xb, eave + roofH * 0.36, zc, rotB, 0.48, 8, 0.085, 1.2);
      for (const u of [-2.75, 2.75]) {
        const litR = ((ix + (u > 0 ? 1 : 0)) % 4) === 1;
        frect(b, 'matte', TRIM, xb, 0, zc, rotB, u - 0.74, 3.66, u + 0.74, 5.48, 0.04);
        frect(b, litR ? 'emissive' : 'glass', litR ? '#a67c40' : '#26343f', xb, 0, zc, rotB, u - 0.54, 3.84, u + 0.54, 5.3, 0.06);
        frect(b, 'matte', TRIM, xb, 0, zc, rotB, u - 0.05, 3.84, u + 0.05, 5.3, 0.08);
        frect(b, 'matte', TRIM, xb, 0, zc, rotB, u - 0.54, 4.52, u + 0.54, 4.62, 0.08);
        for (const q of [-1, 1]) {
          const u0 = q < 0 ? u - 1.24 : u + 0.76, u1 = q < 0 ? u - 0.76 : u + 1.24;
          frect(b, 'gloss', '#2e6b45', xb, 0, zc, rotB, u0, 3.78, u1, 5.36, 0.045);
        }
      }
      frect(b, 'matte', TRIM, xb, 0, zc, rotB, -0.74, 0.82, 0.74, 2.9, 0.04);
      frect(b, 'glass', '#26343f', xb, 0, zc, rotB, -0.54, 1.02, 0.54, 2.7, 0.06);
      frect(b, 'matte', TRIM, xb, 0, zc, rotB, -0.05, 1.02, 0.05, 2.7, 0.08);
      // pitched dormer on the lane-parallel roof slope (alternating slopes along the row)
      {
        const dz2 = (i + (s > 0 ? 0 : 1)) % 2 ? 1 : -1;
        const zD = zc + dz2 * 2.95, yD = eave + roofH * 0.5;
        b.box('matte', wall, cx, yD - 0.55, zD, 1.35, 1.15, 0.95);
        frect(b, 'matte', TRIM, cx, 0, zD + dz2 * 0.48, dz2 > 0 ? 0 : Math.PI, -0.52, yD - 0.36, 0.52, yD + 0.42, 0.03);
        frect(b, 'glass', '#26343f', cx, 0, zD + dz2 * 0.48, dz2 > 0 ? 0 : Math.PI, -0.38, yD - 0.24, 0.38, yD + 0.3, 0.055);
        b.gable('matte', roofCol, cx, yD + 0.6, zD, 1.7, 0.5, 1.15, 0);
      }
    });
  }

  /* --- BO-KAAP gateway arches at both ends of the lane --- */
  for (const dir of [-1, 1]) {
    const gz = dir * 33.4;
    for (const px of [-4.3, 4.3]) {
      b.box('gloss', TRIM, px, 0, gz, 0.65, 5.7, 0.65);
      b.box('matte', PAL[(px > 0 ? 1 : 6)], px, 0, gz, 0.82, 0.6, 0.82);
      b.box('matte', PAL[2], px, 5.7, gz, 0.85, 0.25, 0.85);
      b.sphere('matte', PAL[8], px, 6.18, gz, 0.26, 0.28, 0.26, 6, 4);
    }
    // white arch + beam
    b.tube('gloss', TRIM, [-4.0, 5.62, gz], [0, 6.75, gz], 0.17, 4);
    b.tube('gloss', TRIM, [0, 6.75, gz], [4.0, 5.62, gz], 0.17, 4);
    b.box('gloss', TRIM, 0, 5.6, gz, 8.6, 0.25, 0.3);
    // sign housing + sign facing outward
    b.box('matte', '#16283c', 0, 4.05, gz + dir * 0.05, 6.9, 2.85, 0.3);
    b.sign('BO-KAAP', 0, 5.47, gz + dir * 0.24, 6.4, 2.7, dir > 0 ? 0 : Math.PI, S_BK);
    // small colourful bunting flags
    for (let k = 0; k < 9; k++) {
      const bx = -3.6 + k * 0.9, by = 6.45 - Math.abs(bx) * 0.2;
      fpoly(b, 'gloss', PAL[k % PAL.length], bx, by, gz + dir * 0.12, dir > 0 ? 0 : Math.PI, [[-0.3, 0], [0.3, 0], [0, -0.6]]);
    }
  }

  /* --- small mosque with green dome & white minaret behind the west row --- */
  b.box('matte', '#f2eee6', -20.5, 0, -21.5, 12.5, 5.6, 9.5);
  b.hipRoof('gloss', '#3f8f5a', -20.5, 5.6, -21.5, 13.0, 2.7, 10.0, 0, 0.55);
  archWin(b, -17.6, 0.3, -16.72, 0, 1.8, 3.6, '#2a3a46', 'glass', 0.05, false, TRIM, 0.25);
  archWin(b, -23.4, 0.3, -16.72, 0, 1.8, 3.6, '#2a3a46', 'glass', 0.05, false, TRIM, 0.25);
  // minaret
  const mx = -15.0, mz = -29.3;
  b.box('matte', '#efeae0', mx, 0, mz, 3.4, 21.0, 3.4);
  b.box('matte', '#dcd6ca', mx, 0, mz, 4.0, 1.2, 4.0);
  b.box('gloss', '#3f8f5a', mx, 20.9, mz, 4.7, 0.45, 4.7);
  b.box('matte', TRIM, mx, 15.5, mz, 4.5, 0.38, 4.5);
  for (let f = 0; f < 4; f++) {
    const rot = f * (Math.PI / 2);
    b.box('matte', TRIM, mx + Math.sin(rot) * 2.1, 15.88, mz + Math.cos(rot) * 2.1, 4.0, 0.7, 0.16, rot);
    // tall slit windows
    const [wx, wz] = fu(mx, mz, rot, 0, 1.72);
    frect(b, 'glass', '#2a3a46', wx, 8.5, wz, rot, -0.28, 0, 0.28, 3.2, 0);
    frect(b, 'glass', '#2a3a46', wx, 16.8, wz, rot, -0.28, 0, 0.28, 2.6, 0.08);
  }
  b.box('matte', '#efeae0', mx, 15.9, mz, 2.5, 5.2, 2.5);
  b.smoothSphere('gloss', '#3f8f5a', mx, 21.05, mz, 1.65, 1.55, 1.65, 10, 6);
  b.cyl('metal', '#d9ae52', mx, mz, 0.09, 0.04, 22.5, 2.3, 5);
  b.sphere('metal', '#e2b955', mx, 22.55, mz, 0.26, 0.26, 0.26, 6, 4);
  b.tube('metal', '#e2b955', [mx - 0.45, 24.55, mz], [mx + 0.45, 24.55, mz], 0.07, 4);
  b.tube('metal', '#e2b955', [mx - 0.35, 24.75, mz], [mx + 0.35, 24.75, mz], 0.06, 4);
}

/* ------------------------------ Castle of Good Hope ------------------------------ */
function buildCastle(b: LandmarkBatch): void {
  const OCHRE = '#c8a35a', OCHRE_L = '#d6b36c', OCHRE_D = '#a8854a', BASE = '#8a7658', WHITE = '#efe9db', GREEN = '#1f4a34', TILE = '#9a4b34', SLATE = '#4f5862', WOOD = '#5a3b26', TRIM = '#f4f0e4';
  const S_CAST: SignStyle = { bg: '#2a1c10', bg2: '#3d2a18', fg: '#f6e2b0', accent: '#d9a441', pattern: 'glow', font: 'display', border: true };
  const tipAng = (k: number): number => ((54 + k * 72) * Math.PI) / 180;
  const valAng = (k: number): number => ((90 + k * 72) * Math.PI) / 180;
  const starPts = (rT: number, rV: number): V2[] => {
    const pts: V2[] = [];
    for (let k = 0; k < 5; k++) {
      const at = tipAng(k), av = valAng(k);
      pts.push([Math.cos(at) * rT, Math.sin(at) * rT]);
      pts.push([Math.cos(av) * rV, Math.sin(av) * rV]);
    }
    return pts;
  };
  const wallRing = (o: V2[], i: V2[], y0: number, h: number, cOut: ColorIn, cTop: ColorIn, cIn?: ColorIn, topOnly = false): void => {
    const n = o.length, yT = y0 + h;
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      const [ox0, oz0] = o[k], [ox1, oz1] = o[k2], [ix0, iz0] = i[k], [ix1, iz1] = i[k2];
      const mx = (ox0 + ox1) / 2, mz = (oz0 + oz1) / 2;
      b.quad('matte', cTop, [ox0, yT, oz0], [ox1, yT, oz1], [ix1, yT, iz1], [ix0, yT, iz0], [0, 1, 0]);
      if (topOnly) continue;
      b.quad('matte', cOut, [ox0, y0, oz0], [ox1, y0, oz1], [ox1, yT, oz1], [ox0, yT, oz0], [mx, 0, mz]);
      b.quad('matte', cIn ?? cOut, [ix0, y0, iz0], [ix1, y0, iz1], [ix1, yT, iz1], [ix0, yT, iz0], [-mx, 0, -mz]);
    }
  };

  /* --- dry moat band, bridge & approach --- */
  wallRing(starPts(118, 90), starPts(106.5, 78.5), 0.05, 0.03, '#b3a487', '#b6a88c', '#b6a88c', true);
  flatRect(b, 'matte', '#c2b28e', 0, 104.5, 10.5, 17, 0.06);
  b.box('matte', '#c8b690', 0, 0.05, 92.2, 8.2, 0.3, 14.2);
  for (const s of [-1, 1]) b.box('matte', '#b7a47e', s * 3.9, 0.35, 92.2, 0.55, 0.95, 14.2);

  /* --- layered star-fort walls (batter, main wall, parapet) --- */
  wallRing(starPts(105, 77), starPts(101.4, 73.4), 0, 3.2, BASE, '#9c8862', '#7d6a4e');
  wallRing(starPts(102.2, 74.2), starPts(97.6, 69.6), 3.2, 7.0, OCHRE, OCHRE_D, '#b08c46');
  wallRing(starPts(103.3, 75.3), starPts(101.4, 73.4), 10.2, 1.25, OCHRE_L, '#c19a50', '#a8853f');
  // courtyard ground
  b.extrude('matte', '#8f8a7a', starPts(97.7, 69.7), 0.02, 0.06, { capTop: true });
  // merlons along the parapet
  {
    const o = starPts(102.6, 74.6);
    for (let k = 0; k < 10; k++) {
      const a = o[k], c = o[(k + 1) % 10], dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz) || 1;
      const rot = Math.atan2(-dz, dx);
      for (const t of [0.18, 0.5, 0.82]) {
        b.box('matte', OCHRE_L, a[0] + dx * t, 11.45, a[1] + dz * t, 1.9, 0.62, 0.75, rot);
      }
    }
  }

  /* --- entrance gatehouse and clock tower (Kat balcony & bell) at +Z --- */
  // gatehouse with clay gable roof
  b.box('matte', WHITE, 0, 0, 69.0, 17.6, 8.6, 5.6);
  b.box('matte', '#c9c2b0', 0, 0, 69.0, 18.1, 0.7, 6.0);
  b.gable('matte', TILE, 0, 8.6, 69.2, 6.2, 3.0, 18.4, Math.PI / 2);
  // little gable windows in the white walls
  for (const wx of [-6.6, -3.6, 3.6, 6.6]) {
    frect(b, 'matte', '#d9d2c2', wx, 3.4, 71.85, 0, -0.6, -1.15, 0.6, 1.15, 0.03);
    frect(b, 'gloss', GREEN, wx, 3.4, 71.85, 0, -0.44, -1.0, 0.44, 1.0, 0.06);
    frect(b, 'matte', TRIM, wx, 3.4, 71.85, 0, -0.44, -0.06, 0.44, 0.06, 0.08);
  }
  // white boundary walls flanking the gate
  for (const s of [-1, 1]) {
    b.box('matte', WHITE, s * 11.6, 0, 73.2, 6.6, 4.6, 1.2);
    b.box('matte', '#c9c2b0', s * 11.6, 4.6, 73.2, 6.9, 0.45, 1.5);
  }
  // clock tower shaft (x -2.9..2.9, z 69.4..75.0) with gate passage & clock
  b.box('matte', '#e6dcc4', 0, 0, 72.2, 5.8, 25.0, 5.6);
  b.box('matte', '#c9bfa8', 0, 0, 72.2, 6.3, 0.9, 6.1);
  for (const y of [11.9, 22.0, 24.6]) b.box('matte', TRIM, 0, y, 72.2, 6.15, 0.42, 5.95);
  // pointed gate opening on the front
  fpoly(b, 'matte', '#cdbf9f', 0, 0.1, 75.02, 0, archPts(4.4, 6.6, true, 10));
  fpoly(b, 'matte', '#b9a988', 0, 0.1, 75.02, 0, archPts(3.5, 5.8, true, 10), 0.05);
  fpoly(b, 'gloss', '#2a2018', 0, 0.12, 75.02, 0, archPts(2.9, 5.2, true, 10), 0.1);
  frect(b, 'gloss', '#4a3322', 0, 0.12, 75.02, 0, -1.35, 0, 1.35, 3.6, 0.14);
  frect(b, 'matte', '#241a12', 0, 0.12, 75.02, 0, -0.06, 0, 0.06, 3.6, 0.16);
  frect(b, 'emissive', '#8f6f3c', 0, 3.7, 75.02, 0, -1.1, 0, 1.1, 0.6, 0.15);
  // clock face
  clockFace(b, 0, 18.9, 75.05, 0, 1.72, '#d8cfb8', '#b08c44', (10 / 12) * TAU, (10 / 60) * TAU, 0.05, 'metal');
  // belfry louvres above the clock
  for (const u of [-1.2, 1.2]) archWin(b, u, 21.9, 75.02, 0, 1.0, 2.4, '#2a231a', 'glass', 0.03, true, '#cdbf9f', 0.2, 6);
  // Kat balcony: timber gallery with railings
  b.box('matte', WOOD, 0, 13.2, 72.2, 8.7, 0.36, 8.7);
  b.box('matte', '#4a3020', 0, 13.52, 76.6, 8.7, 0.14, 0.16);
  b.box('matte', '#4a3020', 0, 13.52, 67.8, 8.7, 0.14, 0.16);
  for (const s of [-1, 1]) b.box('matte', '#4a3020', s * 4.28, 13.52, 72.2, 0.16, 0.14, 8.7);
  for (const px of [-4.25, -2.1, 0, 2.1, 4.25]) for (const pz of [67.9, 76.5]) b.box('matte', WOOD, px, 13.56, pz, 0.16, 1.0, 0.16);
  for (const pz of [69.4, 72.2, 75.0]) for (const px of [-4.25, 4.25]) b.box('matte', WOOD, px, 13.56, pz, 0.16, 1.0, 0.16);
  for (const s of [-1, 1]) b.box('matte', '#4a3020', s * 4.25, 14.44, 72.2, 0.18, 0.13, 8.6);
  b.box('matte', '#4a3020', 0, 14.44, 76.5, 8.6, 0.13, 0.18);
  // corner brackets under the balcony
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.tube('matte', WOOD, [sx * 2.8, 11.6, 72.2 + sz * 2.7], [sx * 4.25, 13.2, 72.2 + sz * 4.25], 0.16, 4);
  }
  // bell under a small bracket on the balcony front
  b.box('matte', '#4a3020', 0, 17.0, 76.0, 0.3, 0.3, 3.2);
  const bell = '#8a6a34';
  b.cyl('metal', bell, 0, 77.2, 0.66, 0.3, 15.2, 1.15, 8);
  b.cyl('metal', bell, 0, 77.2, 0.2, 0.14, 16.3, 0.45, 6);
  b.sphere('metal', '#6e5326', 0, 15.1, 77.2, 0.24, 0.24, 0.24, 6, 4);
  b.box('metal', '#3d3a34', 0, 15.0, 77.2, 0.06, 0.5, 0.06);
  // tower cornice + slate pyramid roof + gilded finial
  b.box('matte', TRIM, 0, 25.0, 72.2, 6.7, 0.55, 6.5);
  b.pyramid('matte', SLATE, 0, 25.55, 72.2, 6.5, 4.7, 6.1);
  b.cyl('metal', '#d9ae52', 0, 72.2, 0.3, 0.14, 30.2, 1.8, 6);
  b.sphere('metal', '#e2b955', 0, 31.95, 72.2, 0.34, 0.34, 0.34, 7, 4);
  b.tube('metal', '#d9ae52', [-0.8, 32.45, 72.2], [0.8, 32.45, 72.2], 0.07, 4);

  /* --- Cape Dutch buildings in the courtyard --- */
  // Building A: long main building facing the gate (+Z)
  b.box('matte', WHITE, -4, 0, -6, 42, 6.2, 11);
  b.box('matte', '#c2bcae', -4, 0, -6, 42.4, 0.6, 11.4);
  b.gable('matte', TILE, -4, 6.2, -6, 11.6, 3.1, 43.0, Math.PI / 2);
  for (let k = 0; k < 9; k++) {
    dutchBay(b, -4, 0.6, -0.42, 0, -18 + k * 4.5, k === 0 || k === 4 || k === 8 ? 'door' : 'win', TRIM, k === 2 || k === 6);
  }
  // central holbol gable over Building A
  capeGable(b, -4, 6.2, -0.4, 0, 0, WHITE, TRIM, 9.2);
  // Building B: perpendicular wing facing west (-X) into the courtyard
  b.box('matte', WHITE, 29, 0, -9, 11, 6.0, 30);
  b.box('matte', '#c2bcae', 29, 0, -9, 11.4, 0.6, 30.4);
  b.gable('matte', TILE, 29, 6.0, -9, 11.6, 3.0, 30.6);
  for (let k = 0; k < 6; k++) {
    dutchBay(b, 23.48, 0.6, -21 + k * 4.6, -Math.PI / 2, 0, k === 0 || k === 5 ? 'door' : 'win', TRIM, k === 2 || k === 3);
  }
  capeGable(b, 29, 6.0, 6.02, 0, 2, WHITE, TRIM, 9.4);
  // Building C: smaller building at the north-west of the courtyard
  b.box('matte', WHITE, -30, 0, -24, 16, 5.6, 9);
  b.box('matte', '#c2bcae', -30, 0, -24, 16.4, 0.55, 9.4);
  b.gable('matte', TILE, -30, 5.6, -24, 9.6, 2.8, 16.6, Math.PI / 2);
  for (let k = 0; k < 4; k++) {
    dutchBay(b, 0, 0.55, -19.48, 0, -35 + k * 3.4, k === 2 ? 'door' : 'win', TRIM, k === 0);
  }
  capeGable(b, -30, 5.6, -19.46, 0, 1, WHITE, TRIM, 7.0);
  // forecourt parterres & paths
  flatRect(b, 'matte', '#b7a98a', 0, 30, 4.4, 58, 0.095);
  flatRect(b, 'matte', '#b7a98a', -2, 42, 44, 3.8, 0.095);
  for (const [px, pz] of [[-17, 26], [15, 26], [-17, 50], [15, 50]] as [number, number][]) {
    b.box('matte', '#6f7f5c', px, 0.08, pz, 17, 0.14, 9);
    b.box('matte', '#8b9a6f', px, 0.22, pz, 14.5, 0.12, 6.8);
  }
  // flagpole with a simplified South African flag
  b.cyl('metal', '#e6e2d8', 2.2, 34, 0.22, 0.1, 0.08, 18.5, 6);
  b.sphere('metal', '#d9ae52', 2.2, 18.7, 34, 0.28, 0.28, 0.28, 6, 4);
  {
    const fz = 34.15, fx0 = 2.35, fw = 4.2, fy = 15.2;
    frect(b, 'gloss', '#d62828', fx0, fy, fz, 0, 0, 1.15, fw, 2.45, 0);
    frect(b, 'gloss', '#1d4e9e', fx0, fy, fz, 0, 0, 0, fw, 1.15, 0);
    fpoly(b, 'gloss', '#1f8a4c', fx0, fy, fz + 0.02, 0, [[0.1, 0.75], [fw, 2.45], [fw, 1.85], [1.5, 1.25], [fw, 0.55], [fw, 0], [0.1, 1.65]]);
    fpoly(b, 'gloss', '#f2c230', fx0, fy, fz + 0.03, 0, [[1.3, 1.15], [fw, 2.3], [fw, 2.05], [1.7, 1.25], [fw, 0.45], [fw, 0.2], [1.3, 1.32]]);
    fpoly(b, 'gloss', '#151515', fx0, fy, fz + 0.04, 0, [[0, 1.15], [1.25, 1.55], [1.25, 0.75]]);
    fpoly(b, 'gloss', '#f2c230', fx0, fy, fz + 0.05, 0, [[0, 1.15], [0.5, 1.1], [0.5, 1.02], [0.36, 1.03], [0.36, 1.0]]);
  }

  /* --- cannons on the five bastions --- */
  for (let k = 0; k < 5; k++) {
    const a = tipAng(k), dx = Math.cos(a), dz = Math.sin(a), px = dx * 94.5, pz = dz * 94.5, rot = Math.PI / 2 - a;
    b.box('matte', '#5a3e28', px, 11.45, pz, 1.2, 0.75, 2.3, rot);
    b.tube('metal', '#3c4045', [px - dx * 0.2, 12.15, pz - dz * 0.2], [px + dx * 4.6, 12.45, pz + dz * 4.6], 0.24, 6, 0.17);
    b.tube('metal', '#2f3236', [px + dx * 3.6, 12.4, pz + dz * 3.6], [px + dx * 3.9, 12.41, pz + dz * 3.9], 0.29, 6);
    // gunner's step & small flag post
    b.box('matte', '#5a3e28', px - dx * 1.9, 11.45, pz - dz * 1.9, 1.5, 0.3, 0.7, rot);
  }

  /* --- name gateway on the approach (z = 102) --- */
  const gz = 102.0;
  for (const s of [-1, 1]) {
    b.box('matte', '#f0eadc', s * 6.1, 0.06, gz, 0.75, 7.5, 0.75);
    b.box('matte', '#c9bfa8', s * 6.1, 0.06, gz, 1.05, 0.8, 1.05);
    b.box('matte', '#c9bfa8', s * 6.1, 7.56, gz, 0.95, 0.3, 0.95);
    b.sphere('metal', '#d9ae52', s * 6.1, 8.1, gz, 0.28, 0.3, 0.28, 6, 4);
  }
  b.box('matte', '#20170f', 0, 2.45, gz - 0.12, 10.6, 5.1, 0.32);
  b.box('metal', '#d9a441', 0, 7.5, gz - 0.12, 11.2, 0.25, 0.5);
  billboard(b, 'CASTLE OF\nGOOD HOPE', 0, 4.9, gz + 0.1, 9.4, 4.7, 0, S_CAST, '#20170f');
}

/* ------------------------------ Company's Garden ------------------------------ */
function buildCompanyGarden(b: LandmarkBatch): void {
  const PATH = '#d6cdb8', STONE = '#cfc7b6', WHITE = '#f1efe8', IRON = '#2b3a34', GREEN_D = '#3c6b3b', GLASS_P = '#9ec6dc';
  const S_CG: SignStyle = { bg: '#1c2a20', bg2: '#2b4032', fg: '#f3eddc', accent: '#d8b05a', pattern: 'glow', font: 'serif', border: true };

  /* --- garden paths (cream strips) --- */
  const path = (x0: number, z0: number, x1: number, z1: number, w: number, y = 0.07): void => {
    const dx = x1 - x0, dz = z1 - z0;
    flatRect(b, 'matte', PATH, (x0 + x1) / 2, (z0 + z1) / 2, w, Math.hypot(dx, dz) + w * 0.4, y, Math.atan2(dx, dz));
  };
  const spine: [number, number][] = [[56, -176], [40, -128], [26, -72], [4, -44], [3, -14], [-8, 24], [-20, 64], [-36, 110], [-48, 160], [-54, 210]];
  for (let i = 0; i + 1 < spine.length; i++) path(spine[i][0], spine[i][1], spine[i + 1][0], spine[i + 1][1], 4.2);
  path(28, -81, 17.5, -83, 2.6); // bandstand spur
  path(3, -14, 25.6, -22, 3.0); // conservatory spur
  path(-8, 24, -11.5, 33, 2.6); // pond spur
  path(-35, 108, -9, 104.5, 3.0); // statue spur
  path(40, -128, 22, -122, 2.6); // rose bed spur
  flatRect(b, 'matte', '#c4bca9', 56, -176, 14, 12, 0.07); // entrance forecourt

  /* --- sunken fish pond with stone rim & turquoise water --- */
  {
    const px = -25, pz = 40;
    b.cyl('matte', STONE, px, pz, 13.2, 13.2, 0.05, 0.48, 18);
    flatDisc(b, 'gloss', '#3fa2bc', px, pz, 12.1, 0.545, 18);
    flatRing(b, 'matte', '#dcd4c3', px, pz, 12.1, 13.2, 0.55, 18);
    // koi fish & lily pads
    for (const [fx, fz, col, rot] of [[-29, 37, '#f07b2a', 0.6], [-21, 44, '#f2c230', -0.8], [-27, 46, '#e85a3a', 2.2], [-19, 36, '#f4f0e6', 1.5]] as [number, number, string, number][]) {
      flatRect(b, 'gloss', col, fx, fz, 1.15, 0.34, 0.57, rot);
    }
    for (const [lx, lz] of [[-33, 43], [-34, 41.8], [-30, 48], [-17, 45], [-18, 46.3]] as [number, number][]) {
      flatDisc(b, 'gloss', '#4f8f4a', lx, lz, 0.75, 0.575, 7);
    }
  }

  /* --- white Victorian bandstand (octagonal gazebo) at (12, -84) --- */
  {
    const bx = 12, bz = -84;
    b.cyl('matte', '#d8d2c4', bx, bz, 4.9, 4.9, 0.05, 0.3, 8);
    b.cyl('matte', '#e6e0d3', bx, bz, 4.15, 4.15, 0.35, 0.35, 8);
    for (let i = 0; i < 8; i++) {
      const [px, pz] = [bx + Math.cos(i * Math.PI / 4 + Math.PI / 8) * 3.5, bz + Math.sin(i * Math.PI / 4 + Math.PI / 8) * 3.5];
      b.cyl('gloss', WHITE, px, pz, 0.1, 0.08, 0.7, 2.95, 5);
      // low railing between posts
      const a = i * Math.PI / 4 + Math.PI / 8 + Math.PI / 8, r0 = 3.5;
      b.box('gloss', WHITE, bx + Math.cos(a) * r0, 1.5, bz + Math.sin(a) * r0, 2.55, 0.08, 0.07, Math.PI / 2 - a);
      b.box('gloss', WHITE, bx + Math.cos(a) * r0, 0.98, bz + Math.sin(a) * r0, 2.55, 0.16, 0.08, Math.PI / 2 - a);
    }
    // frieze ring, roof & finial
    b.cyl('gloss', WHITE, bx, bz, 3.95, 3.95, 3.5, 0.28, 8, { cap: false });
    b.cyl('matte', '#e3ddd0', bx, bz, 4.55, 4.55, 3.62, 0.16, 8);
    b.cyl('gloss', '#4e6f65', bx, bz, 4.7, 0.3, 3.82, 2.15, 8);
    b.sphere('metal', '#d9b25a', bx, 6.2, bz, 0.26, 0.26, 0.26, 6, 4);
    b.tube('metal', '#d9b25a', [bx, 6.2, bz], [bx, 7.5, bz], 0.05, 4);
  }

  /* --- conservatory / glasshouse at (38, -22) --- */
  {
    const cx = 38, cz = -22, hw = 12, hd = 6; // x 26..50, z -28..-16
    b.box('matte', '#eceae2', cx, 0.05, cz, 24.3, 1.15, 12.3);
    b.box('matte', '#d8d4ca', cx, 0.05, cz, 24.8, 0.4, 12.8);
    // glazed walls with white mullions
    b.windows(cx, 2.68, cz + hd, 23.6, 3.0, 12, 1, 0, { glass: GLASS_P, lit: '#8a6a38', litChance: 0.3, frame: WHITE, pad: 0.06, offset: 0.03, seed: 201 });
    b.windows(cx, 2.68, cz - hd, 23.6, 3.0, 12, 1, Math.PI, { glass: GLASS_P, lit: '#8a6a38', litChance: 0.3, frame: WHITE, pad: 0.06, offset: 0.03, seed: 202 });
    b.windows(cx - hw, 2.68, cz, 11.6, 3.0, 6, 1, -Math.PI / 2, { glass: GLASS_P, lit: '#8a6a38', litChance: 0.35, frame: WHITE, pad: 0.06, offset: 0.03, seed: 203 });
    b.windows(cx + hw, 2.68, cz, 11.6, 3.0, 6, 1, Math.PI / 2, { glass: GLASS_P, lit: '#8a6a38', litChance: 0.35, frame: WHITE, pad: 0.06, offset: 0.03, seed: 204 });
    // white string course at eaves
    b.box('gloss', WHITE, cx, 4.12, cz, 24.7, 0.3, 12.7);
    // glass barrel roof (arc along X, spanning Z)
    const N = 6, yB = 4.4, hV = 3.1, rZ = hd;
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI, a1 = ((i + 1) / N) * Math.PI;
      const z0 = cz + Math.cos(a0) * rZ, y0 = yB + Math.sin(a0) * hV, z1 = cz + Math.cos(a1) * rZ, y1 = yB + Math.sin(a1) * hV;
      b.quad('glass', GLASS_P, [cx - hw, y0, z0], [cx + hw, y0, z0], [cx + hw, y1, z1], [cx - hw, y1, z1], [0, Math.sin((a0 + a1) / 2) + 0.3, Math.cos((a0 + a1) / 2)]);
    }
    // ribs, ridge & gable ends
    for (const rx of [cx - hw, cx - 6, cx, cx + 6, cx + hw]) {
      let prev: V3 = [rx, yB, cz + rZ];
      for (let i = 1; i <= N; i++) {
        const a = (i / N) * Math.PI, p: V3 = [rx, yB + Math.sin(a) * hV, cz + Math.cos(a) * rZ];
        b.tube('gloss', WHITE, prev, p, 0.13, 3);
        prev = p;
      }
    }
    b.tube('gloss', WHITE, [cx - hw, yB + hV, cz], [cx + hw, yB + hV, cz], 0.1, 4);
    for (const s of [-1, 1]) {
      for (let i = 0; i < N; i++) {
        const a0 = (i / N) * Math.PI, a1 = ((i + 1) / N) * Math.PI;
        fpoly(b, 'glass', '#8fbcd4', cx + s * hw, yB, cz, s > 0 ? Math.PI / 2 : -Math.PI / 2, [[Math.cos(a0) * rZ, Math.sin(a0) * hV], [Math.cos(a1) * rZ, Math.sin(a1) * hV], [0, 0]], 0);
      }
    }
    // west entrance portico facing the path
    b.box('matte', WHITE, cx - hw - 0.05, 1.1, cz, 1.3, 3.3, 4.2);
    b.box('glass', '#31485a', cx - hw - 0.72, 1.3, cz, 0.12, 2.5, 2.6);
    fpoly(b, 'matte', WHITE, cx - hw - 0.05, 4.4, cz, -Math.PI / 2, [[-2.3, 0], [2.3, 0], [0, 1.35]], 0);
    b.box('matte', '#c9c5bb', cx - hw - 0.9, 0.05, cz, 1.2, 0.4, 5.0);
  }

  /* --- bronze statue on a stone plinth (Cecil Rhodes style) at (-4, 104) --- */
  {
    const sx = -4, sz = 104;
    b.box('matte', '#c5bfb2', sx, 0.05, sz, 4.2, 0.45, 4.2);
    b.box('matte', '#d1cbbf', sx, 0.5, sz, 3.2, 0.35, 3.2);
    b.box('matte', '#c9c3b6', sx, 0.85, sz, 2.5, 2.7, 2.5);
    b.box('matte', '#d7d1c5', sx, 3.55, sz, 2.85, 0.28, 2.85);
    frect(b, 'matte', '#b3ac9d', sx, 1.6, sz + 1.26, 0, -0.9, -0.4, 0.9, 0.65, 0);
    const BR = '#3e5a4d', BR_D = '#2f453b';
    for (const ox of [-0.34, 0.34]) b.box('matte', BR_D, sx + ox, 3.83, sz, 0.5, 1.45, 0.6);
    b.cyl('matte', BR, sx, sz, 0.62, 0.46, 5.25, 1.85, 8);
    b.box('matte', BR, sx, 7.0, sz, 1.3, 0.42, 0.62);
    b.box('matte', BR_D, sx - 1.05, 6.8, sz, 0.45, 0.75, 0.35);
    b.smoothSphere('matte', BR, sx, 7.72, sz, 0.36, 0.38, 0.36, 8, 5);
    b.tube('matte', BR, [sx + 0.55, 6.95, sz], [sx + 1.3, 6.55, sz + 0.5], 0.2, 5, 0.15);
    b.tube('matte', BR, [sx - 0.5, 6.9, sz], [sx - 0.85, 5.9, sz + 0.45], 0.2, 5, 0.15);
    b.box('matte', '#b8925a', sx + 1.42, 5.2, sz + 0.6, 0.1, 2.4, 0.12);
  }

  /* --- sundial at (14, 12) --- */
  {
    const dx = 14, dz = 12;
    b.cyl('matte', '#d9d3c6', dx, dz, 0.95, 0.8, 0.05, 0.28, 8);
    b.cyl('matte', '#e3ddd0', dx, dz, 0.38, 0.28, 0.33, 1.2, 7);
    b.cyl('matte', '#efe9dc', dx, dz, 0.62, 0.42, 1.53, 0.2, 8);
    b.cyl('metal', '#c9a24a', dx, dz, 0.82, 0.8, 1.75, 0.1, 12);
    b.tri('metal', '#8f7440', [dx, 1.85, dz - 0.45], [dx, 1.85, dz + 0.45], [dx, 2.75, dz + 0.25], [1, 0.3, 0]);
  }

  /* --- rose beds (flat green + pink/red/yellow blooms) --- */
  const roseBed = (x: number, z: number, w: number, d: number, cols: number, rows: number): void => {
    b.box('matte', '#3f6f3c', x, 0.05, z, w, 0.13, d);
    const cw = w / cols, cd = d / rows;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const col = ((r + c) % 3 === 0) ? '#d63b5a' : ((r + c) % 3 === 1 ? '#ef6f8e' : '#c42a3a');
      flatRect(b, 'gloss', col, x - w / 2 + (c + 0.5) * cw, z - d / 2 + (r + 0.5) * cd, cw * 0.72, cd * 0.7, 0.19);
    }
  };
  roseBed(-42, 22, 9.0, 5.6, 5, 3);
  roseBed(-6, 74, 8.6, 5.2, 5, 3);
  roseBed(24, -112, 9.0, 5.4, 5, 3);
  roseBed(-68, 170, 8.6, 5.2, 5, 3);
  roseBed(10, 22, 6.2, 4.2, 4, 2);

  /* --- low hedges along the paths --- */
  const hedges: [number, number, number, number][] = [
    [10, -24, 0.9, 7], [34, -110, 0.9, 8], [-4, 12, 0.9, 7], [-21, 54, 0.9, 8], [-38, 100, 0.9, 8],
    [-53, 152, 0.9, 8], [6, 34, 6, 0.9], [14, 8, 6, 0.9], [34, -40, 6, 0.9], [-60, 190, 0.9, 7],
  ];
  for (const [hx, hz, hw, hd] of hedges) {
    b.box('matte', GREEN_D, hx, 0.05, hz, hw, 0.78, hd);
    b.box('matte', '#4a7c48', hx, 0.83, hz, hw * 0.92, 0.1, hd * 0.92);
  }

  /* --- wooden pergola beside the path at (20, -52) --- */
  {
    const px = 17.5, pz = -53;
    for (const ox of [-1.5, 1.5]) for (const oz of [-3.2, 0, 3.2]) b.box('matte', WHITE, px + ox, 0.05, pz + oz, 0.2, 2.95, 0.2);
    for (const ox of [-1.65, 1.65]) b.box('matte', WHITE, px + ox, 2.95, pz, 0.16, 0.2, 7.2);
    for (let k = 0; k < 7; k++) b.box('matte', '#e5dfd2', px, 3.15, pz - 3.1 + k * 1.03, 3.9, 0.12, 0.16);
    // climbing flowers
    for (const [ox, oy, oz] of [[-1.5, 2.4, -2.6], [-1.5, 2.9, 0.4], [1.5, 2.6, 2.4], [1.5, 3.2, -1.4]] as [number, number, number][]) {
      b.sphere('matte', '#4f8044', px + ox, oy, pz + oz, 0.55, 0.45, 0.65, 6, 4);
      b.sphere('gloss', '#e8648a', px + ox + 0.3, oy + 0.25, pz + oz, 0.2, 0.2, 0.2, 5, 3);
    }
  }

  /* --- old-tree avenue & groves: broad, heavily overlapping dark-green crowns shading the walks --- */
  const TREE_COLS = ['#20432a', '#264e2c', '#2e5b31', '#366737', '#417840'];
  const tree = (tx: number, tz: number, th: number, spread: number, seed: number, giant = false): void => {
    const bark = seed % 2 ? '#59493a' : '#4d4136';
    const r0 = 0.4 + spread * 0.038;
    b.cyl('matte', bark, tx, tz, r0, r0 * 0.58, 0.04, th * 0.6, 6, { cap: false });
    if (giant) {
      for (const a of [seed * 0.9 + 0.4, seed * 0.9 + 2.7]) {
        b.tube('matte', bark, [tx, th * 0.4, tz], [tx + Math.cos(a) * spread * 0.56, th * 0.74, tz + Math.sin(a) * spread * 0.56], r0 * 0.52, 3, r0 * 0.24);
      }
    }
    // central crown mass + surrounding overlapping lobes (heavily overlapped so the crown reads as one broad canopy)
    b.sphere('matte', TREE_COLS[2], tx, th * 0.84, tz, spread * 0.6, spread * 0.4, spread * 0.6, 6, 4);
    const lobes = giant ? 5 : 3;
    for (let i = 0; i < lobes; i++) {
      const a = seed * 1.3 + i * (TAU / lobes);
      const rr = spread * (0.38 + 0.08 * ((i + seed) % 3));
      const cx = tx + Math.cos(a) * rr, cz = tz + Math.sin(a) * rr;
      const cy = th * (0.68 + 0.07 * ((i + seed) % 3));
      const R = spread * (0.46 + 0.06 * ((i * 2 + seed) % 3));
      b.sphere('matte', i === 0 ? '#43773f' : TREE_COLS[(i + seed) % 4], cx, cy, cz, R, R * 0.62, R, 6, 3);
    }
  };
  // shade / leaf-litter islands grounding the avenue
  for (const [sx, sz, sw, sd] of [[-1, -100, 34, 22], [15, -40, 24, 18], [-38, 27, 26, 20], [-5, 62, 22, 17], [20, 82, 16, 14]] as [number, number, number, number][]) {
    flatDisc(b, 'matte', '#5f8a48', sx, sz, sw * 0.46, 0.052, 10);
    flatDisc(b, 'matte', '#6b9550', sx + sw * 0.08, sz - sd * 0.06, sw * 0.28, 0.056, 9);
  }
  // giant old trees forming the shaded avenue and framing bandstand, conservatory, pond and statue
  tree(-2, -102, 18.5, 10.6, 1, true);
  tree(21, -92, 16.5, 9.2, 3, true);
  tree(15, -40, 15.6, 9.2, 5, true);
  tree(-39, 27, 17.5, 10.4, 7, true);
  tree(-5, 63, 15.8, 9.2, 9, true);
  tree(38, -63, 15.2, 9.0, 11, true);
  // medium avenue trees along the entrance walk, spine and outer beds
  tree(49, -150, 11.5, 5.8, 2);
  tree(31, -156, 10.8, 5.4, 4);
  tree(-17, -73, 11.8, 6.0, 6);
  tree(8, 1, 11.0, 5.6, 8);
  tree(23, 82, 11.6, 5.8, 10);
  tree(-31, 92, 12.0, 6.1, 12);
  tree(-58, 130, 12.2, 6.2, 14);

  /* --- hydrangea beds & extra rose beds / hedges --- */
  const hydrangeaBed = (hx: number, hz: number, hw: number, hd: number, seed: number): void => {
    b.box('matte', '#3c6b3c', hx, 0.05, hz, hw, 0.26, hd);
    b.box('matte', '#4a7d48', hx, 0.31, hz, hw * 0.9, 0.1, hd * 0.86);
    const blooms = ['#6d92d8', '#93a9e4', '#d78fb8', '#e9e2ef'];
    const nx = Math.max(2, Math.round(hw / 1.8)), nz = Math.max(1, Math.round(hd / 1.6));
    for (let r = 0; r < nz; r++) for (let c = 0; c < nx; c++) {
      const bx = hx - hw / 2 + (c + 0.5) * (hw / nx), bz = hz - hd / 2 + (r + 0.5) * (hd / nz);
      b.sphere('matte', blooms[(c + r * 2 + seed) % blooms.length], bx, 0.62, bz, 0.54, 0.48, 0.54, 5, 2);
    }
  };
  hydrangeaBed(-14, 14, 7.0, 3.6, 1);
  hydrangeaBed(22, 34, 6.4, 3.4, 2);
  roseBed(-31, 16, 8.2, 4.6, 4, 3);
  roseBed(17, 91, 8.0, 4.6, 4, 3);
  for (const [hx, hz, hw, hd] of [[7, -56, 0.9, 9], [-15, 38, 0.9, 9]] as [number, number, number, number][]) {
    b.box('matte', GREEN_D, hx, 0.05, hz, hw, 0.78, hd);
    b.box('matte', '#4a7c48', hx, 0.83, hz, hw * 0.92, 0.1, hd * 0.92);
  }

  /* --- rose arbour on the rose-bed spur (white posts, rafters, climbing roses) --- */
  {
    const ax = 31, az = -125, arot = Math.atan2(-18, 6);
    for (const u of [-1.7, 1.7]) for (const off of [-2.1, 0, 2.1]) {
      const [px, pz] = fu(ax, az, arot, u, off);
      b.box('gloss', WHITE, px, 0.05, pz, 0.16, 2.8, 0.16, arot);
    }
    for (const u of [-1.7, 1.7]) {
      const [px, pz] = fu(ax, az, arot, u, 0);
      b.box('gloss', WHITE, px, 2.85, pz, 0.14, 0.16, 5.0, arot);
    }
    for (const off of [-2.1, -0.7, 0.7, 2.1]) {
      const [px, pz] = fu(ax, az, arot, 0, off);
      b.box('matte', '#e6e0d3', px, 3.0, pz, 4.1, 0.1, 0.14, arot);
    }
    for (const [u, off, oy] of [[-1.7, -1.6, 2.45], [1.7, 1.5, 2.6], [-1.7, 1.1, 2.65]] as [number, number, number][]) {
      const [px, pz] = fu(ax, az, arot, u, off);
      b.sphere('matte', '#3e7442', px, oy, pz, 0.55, 0.45, 0.65, 5, 3);
      b.sphere('gloss', '#e8648a', px + 0.28, oy + 0.28, pz, 0.22, 0.22, 0.22, 5, 2);
    }
  }

  /* --- garden lamps along the paths --- */
  const lamps: [number, number][] = [[47, -160], [36, -118], [23, -68], [4, -36], [-2, 2], [-14, 44], [-28, 86], [-42, 134], [-51, 182]];
  for (const [lx, lz] of lamps) {
    b.cyl('matte', '#2a2d2d', lx, lz, 0.26, 0.2, 0.05, 0.55, 6);
    b.cyl('metal', IRON, lx, lz, 0.11, 0.07, 0.6, 3.1, 5);
    b.box('metal', IRON, lx, 3.7, lz, 0.42, 0.1, 0.42);
    b.box('emissive', '#d6b06a', lx, 3.8, lz, 0.34, 0.5, 0.34);
    b.cone('metal', IRON, lx, lz, 0.34, 4.3, 0.34, 4);
  }

  /* --- COMPANY'S GARDENS entrance gateway at (54, -172) --- */
  {
    const gz = -171.5, gx = 54;
    for (const s of [-1, 1]) {
      b.box('matte', '#e6e0d2', gx + s * 5.15, 0.05, gz, 0.85, 6.0, 0.85);
      b.box('matte', '#c9c2b2', gx + s * 5.15, 0.05, gz, 1.15, 0.8, 1.15);
      b.box('matte', '#c9c2b2', gx + s * 5.15, 6.05, gz, 1.05, 0.32, 1.05);
      b.smoothSphere('metal', '#d8b05a', gx + s * 5.15, 6.78, gz, 0.32, 0.36, 0.32, 7, 4);
    }
    b.box('gloss', '#1a2a22', gx, 1.3, gz, 9.8, 4.6, 0.34);
    b.box('metal', '#d8b05a', gx, 5.9, gz, 10.2, 0.24, 0.5);
    b.sign("COMPANY'S\nGARDENS", gx, 3.6, gz + 0.2, 9.4, 4.4, 0, S_CG);
    b.sign("COMPANY'S\nGARDENS", gx, 3.6, gz - 0.2, 9.4, 4.4, Math.PI, S_CG);
  }
}

/* ------------------------------ Cape Town City Hall ------------------------------ */
function buildCapeTownCityHall(b: LandmarkBatch): void {
  const HONEY = '#c98f52', HONEY_L = '#d5a066', HONEY_D = '#b17c45', WHITE = '#efe6d2', WHITE_D = '#d9cfb8', SLATE = '#55605c', COPPER = '#5f9484', GLASS = '#2c3945', LIT = '#a47c40';
  const S_CT: SignStyle = { bg: '#231a10', bg2: '#352718', fg: '#f7e6b8', accent: '#d9b25e', pattern: 'glow', font: 'serif', border: true };
  flatRect(b, 'matte', '#b9b1a0', 0, 20.5, 42, 24, 0.05); // Grand Parade apron
  b.box('matte', WHITE_D, 0, 0, 15.2, 30, 0.12, 10.2);
  flatRect(b, 'matte', '#aaa293', 0, 18.0, 1.6, 8.0, 0.13);

  /* --- main honey-stone block (x -27.5..27.5, z -16..12, y 0..20) --- */
  b.box('matte', HONEY, 0, 0, -2, 55, 20, 28);
  b.box('matte', HONEY_D, 0, 0, -2, 55.6, 1.4, 28.6);
  b.box('matte', WHITE, 0, 1.4, -2, 55.4, 0.42, 28.4);
  b.box('matte', WHITE, 0, 8.4, -2, 55.7, 0.45, 28.7);
  b.box('matte', WHITE, 0, 19.25, -2, 57.2, 1.05, 30.2);
  b.box('matte', HONEY_L, 0, 14.2, -2, 55.3, 0.3, 28.3);
  // roof behind the parapet
  b.hipRoof('matte', SLATE, 0, 19.0, -8.2, 48.0, 4.6, 15.4, 0, 0.8);
  // roof balustrade (front & sides)
  b.box('matte', WHITE, 0, 20.3, 12.6, 55.6, 0.22, 0.42);
  balustrade(b, -27.3, 12.7, -10.6, 12.7, 20.3, 1.25, 2.85, WHITE, 0.34);
  balustrade(b, 10.6, 12.7, 27.3, 12.7, 20.3, 1.25, 2.85, WHITE, 0.34);
  balustrade(b, -27.3, -15.3, -27.3, 12.4, 20.3, 1.25, 3.2, WHITE, 0.34);
  balustrade(b, 27.3, -15.3, 27.3, 12.4, 20.3, 1.25, 3.2, WHITE, 0.34);

  /* --- wing windows + corner pavilions --- */
  for (const s of [-1, 1]) {
    for (const bx of [12.4, 15.6, 18.8, 21.9]) {
      const x = s * bx, lit = ((Math.round(bx * 2) + (s > 0 ? 1 : 0)) % 3) === 0;
      archWin(b, x, 2.5, 12.04, 0, 2.15, 4.9, lit ? LIT : GLASS, lit ? 'emissive' : 'glass', 0.04, false, WHITE, 0.3, 6);
      frect(b, 'matte', WHITE, x, 12.9, 12.04, 0, -1.18, -1.72, 1.18, 1.72, 0);
      frect(b, lit ? 'emissive' : 'glass', lit ? '#8f6c3a' : '#2d3a47', x, 12.9, 12.04, 0, -0.9, -1.42, 0.9, 1.42, 0.035);
      frect(b, 'matte', WHITE, x, 12.9, 12.04, 0, -0.07, -1.42, 0.07, 1.42, 0.055);
      frect(b, 'matte', WHITE, x, 12.9, 12.04, 0, -0.9, -0.08, 0.9, 0.08, 0.055);
      b.box('matte', WHITE, x, 14.62, 12.12, 2.7, 0.28, 0.32);
    }
    // corner pavilion (proud, with pilasters and curved parapet)
    const px = s * 25.2;
    b.box('matte', HONEY_L, px, 0, 12.2, 5.7, 20.8, 1.5);
    b.box('matte', HONEY_D, px, 0, 12.3, 6.2, 1.4, 1.7);
    b.box('matte', WHITE, px, 8.4, 12.38, 6.0, 0.45, 1.72);
    b.box('matte', WHITE, px, 20.5, 12.2, 6.5, 0.9, 2.1);
    for (const ox of [-2.45, 2.45]) b.box('matte', WHITE, px + ox, 1.4, 13.0, 0.62, 18.4, 0.3);
    archWin(b, px, 2.5, 12.96, 0, 2.2, 5.0, GLASS, 'glass', 0.03, false, WHITE, 0.3, 6);
    frect(b, 'matte', WHITE, px, 13.0, 12.96, 0, -1.15, -1.65, 1.15, 1.65, 0);
    frect(b, 'matte', HONEY_D, px, 13.0, 12.96, 0, -0.55, -0.85, 0.55, 0.85, 0.035);
    // rounded pediment & acroterion
    fpoly(b, 'matte', WHITE, px, 21.4, 12.75, 0, [[-2.7, 0], [2.7, 0], [2.2, 0.7], [1.1, 1.15], [0, 1.3], [-1.1, 1.15], [-2.2, 0.7]]);
    b.sphere('matte', WHITE, px, 23.1, 12.6, 0.36, 0.42, 0.36, 7, 4);
    // side facades
    b.windows(s * 27.56, 12.4, -3.6, 20, 12.4, 5, 2, s > 0 ? Math.PI / 2 : -Math.PI / 2, { glass: GLASS, lit: LIT, litChance: 0.3, frame: WHITE_D, pad: 0.2, offset: 0.05, seed: s > 0 ? 211 : 212 });
    for (const wz of [-12.0, -3.6, 4.8]) b.box('matte', WHITE, s * 27.75, 1.4, wz, 0.45, 18.6, 1.05);
  }

  /* --- central portico: podium, steps, 4 columns, entablature, pediment --- */
  b.box('matte', WHITE_D, 0, 0, 14.4, 19.8, 2.2, 4.0); // z 12.4..16.4, y 0..2.2
  for (let i = 0; i < 8; i++) {
    const top = (8 - i) * 0.275, z0 = 16.4 + i * 0.86;
    b.box('matte', i % 2 ? WHITE_D : WHITE, 0, 0, z0 + 0.44, 20.2, top, 0.9);
  }
  // recessed portico wall with arched entrance & niches
  b.box('matte', HONEY_L, 0, 2.2, 12.55, 19.2, 11.2, 0.9); // front z=13.0
  archWin(b, 0, 2.2, 13.02, 0, 4.2, 8.2, '#2a2620', 'gloss', 0.03, false, WHITE, 0.42, 8);
  frect(b, 'gloss', '#3d2f22', 0, 2.2, 13.06, 0, -1.75, 0, 1.75, 5.2, 0);
  frect(b, 'emissive', '#8f6f3c', 0, 7.55, 13.06, 0, -1.5, 0, 1.5, 1.7, 0);
  frect(b, 'matte', WHITE, 0, 2.2, 13.08, 0, -0.08, 0, 0.08, 5.2, 0);
  for (const ox of [-6.6, 6.6]) {
    archWin(b, ox, 5.0, 13.02, 0, 2.0, 4.6, LIT, 'emissive', 0.03, false, WHITE, 0.28, 6);
  }
  // columns
  for (const cx of [-6.9, -2.3, 2.3, 6.9]) {
    b.box('matte', WHITE, cx, 2.2, 15.3, 1.55, 0.55, 1.55);
    b.cyl('matte', '#f3ede0', cx, 15.3, 0.63, 0.52, 2.75, 9.65, 10);
    b.cyl('gloss', '#d9c08a', cx, 15.3, 0.68, 0.74, 12.2, 0.25, 10);
    b.box('matte', WHITE, cx, 12.4, 15.3, 1.6, 0.8, 1.6);
  }
  // entablature + frieze sign
  b.box('matte', WHITE, 0, 13.2, 13.5, 19.8, 5.2, 5.2); // z 10.9..16.1, y 13.2..18.4
  b.box('matte', WHITE, 0, 18.2, 13.7, 20.8, 0.45, 6.0);
  b.box('matte', WHITE_D, 0, 13.3, 13.6, 20.4, 0.35, 5.8);
  billboard(b, 'CAPE TOWN\nCITY HALL', 0, 15.8, 16.15, 11.2, 5.0, 0, S_CT, '#8f7a58');
  // pediment with relief
  fpoly(b, 'matte', WHITE, 0, 18.65, 16.0, 0, [[-10.7, 0], [10.7, 0], [0, 4.7]]);
  fpoly(b, 'matte', WHITE_D, 0, 19.2, 16.06, 0, [[-8.6, 0], [8.6, 0], [0, 3.5]]);
  disc(b, 'matte', WHITE, 0, 21.0, 16.12, 0, 0.9, 10);
  for (const ox of [-4.4, 4.4]) b.sphere('matte', WHITE, ox, 20.9, 16.16, 1.2, 0.62, 0.42, 7, 4);

  /* --- central clock tower (x -3.9..3.9, z 1.6..9.4) --- */
  b.box('matte', HONEY, 0, 0, 5.5, 7.8, 34.0, 7.8);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.box('matte', WHITE, sx * 3.55, 19.5, 5.5 + sz * 3.55, 0.95, 14.0, 0.95);
  }
  for (const y of [24.6, 29.2, 33.2]) b.box('matte', WHITE, 0, y, 5.5, 8.45, 0.48, 8.45);
  // tall belfry lancets on the shaft below the clock
  for (let f = 0; f < 4; f++) {
    const rot = f * (Math.PI / 2), fx = Math.sin(rot) * 3.92, fz = 5.5 + Math.cos(rot) * 3.92;
    for (const u of [-1.5, 1.5]) archWin(b, fx + Math.cos(rot) * u, 25.4, fz - Math.sin(rot) * u, rot, 1.3, 5.6, '#31373d', 'glass', 0.03, true, WHITE, 0.25, 6);
  }
  // clock stage
  b.box('matte', WHITE, 0, 33.6, 5.5, 8.7, 6.6, 8.7);
  b.box('matte', WHITE_D, 0, 33.6, 5.5, 9.1, 0.5, 9.1);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('matte', '#f7f2e6', sx * 4.0, 34.1, 5.5 + sz * 4.0, 0.85, 6.0, 0.85);
  for (let f = 0; f < 4; f++) {
    const rot = f * (Math.PI / 2), fx = Math.sin(rot) * 4.38, fz = 5.5 + Math.cos(rot) * 4.38;
    clockFace(b, fx, 36.9, fz, rot, 2.3, '#dcd4c0', '#c9a24a', (10 / 12) * TAU, (10 / 60) * TAU, 0.06, 'metal');
    // small triangular pediment above each clock
    fpoly(b, 'matte', WHITE, fx + Math.sin(rot) * 0.04, 39.55, fz + Math.cos(rot) * 0.04, rot, [[-2.0, 0], [2.0, 0], [0, 1.0]]);
  }
  b.box('matte', WHITE, 0, 40.2, 5.5, 9.5, 0.55, 9.5);
  // octagonal lantern stage & copper dome
  b.cyl('matte', WHITE, 0, 5.5, 3.2, 3.1, 40.75, 2.9, 8);
  for (let f = 0; f < 4; f++) {
    const rot = f * (Math.PI / 2);
    const [lx, lz] = fu(0, 5.5, rot, 0, 3.18);
    fpoly(b, 'glass', '#2b3238', lx, 41.0, lz, rot, archPts(1.25, 2.2, true, 6));
    fpoly(b, 'matte', WHITE_D, lx, 41.0, lz, rot, archPts(1.55, 2.45, true, 6), -0.03);
  }
  b.cyl('matte', WHITE, 0, 5.5, 3.5, 3.35, 43.5, 0.4, 8);
  b.smoothSphere('matte', COPPER, 0, 43.85, 5.5, 3.45, 3.55, 3.45, 12, 7);
  b.cyl('metal', '#d9ae52', 0, 5.5, 0.17, 0.07, 47.1, 2.6, 5);
  b.smoothSphere('metal', '#e2b955', 0, 47.8, 5.5, 0.36, 0.36, 0.36, 7, 4);
  b.sphere('metal', '#e2b955', 0, 50.0, 5.5, 0.22, 0.22, 0.22, 6, 4);
  b.tube('metal', '#d9ae52', [-0.7, 49.4, 5.5], [0.7, 49.4, 5.5], 0.06, 4);

  /* --- flagpoles with simplified SA flags on the roof --- */
  for (const s of [-1, 1]) {
    const fx = s * 19.0, fz = 1.0;
    b.cyl('metal', '#e4e1d8', fx, fz, 0.12, 0.06, 19.6, 12.2, 5);
    b.sphere('metal', '#d9ae52', fx, 31.9, fz, 0.14, 0.14, 0.14, 5, 4);
    const w0 = fx + 0.12, fy = 28.4, fw = 3.9;
    frect(b, 'gloss', '#d62828', w0, fy, fz + 0.08, 0, 0, 1.05, fw, 2.25, 0);
    frect(b, 'gloss', '#1d4e9e', w0, fy, fz + 0.08, 0, 0, 0, fw, 1.05, 0);
    fpoly(b, 'gloss', '#1f8a4c', w0, fy, fz + 0.1, 0, [[0.1, 0.68], [fw, 2.25], [fw, 1.7], [1.4, 1.12], [fw, 0.5], [fw, 0], [0.1, 1.5]]);
    fpoly(b, 'gloss', '#151515', w0, fy, fz + 0.12, 0, [[0, 1.05], [1.15, 1.42], [1.15, 0.68]]);
  }
  // entrance lamps
  lampPost(b, -11.5, 22.6, 4.6, 0.12, '#1a1c1e', '#ffe0a8', 0.3);
  lampPost(b, 11.5, 22.6, 4.6, 0.12, '#1a1c1e', '#ffe0a8', 0.3);
}

/* ------------------------------ St George's Cathedral ------------------------------ */
function buildStGeorges(b: LandmarkBatch): void {
  const SAND = '#c9975a', SAND_L = '#dab07a', SAND_D = '#b5844c', SLATE = '#4f5a64', WOOD = '#4a3524', GLASS_D = '#2b3744';
  const STAIN: [ColorIn, Mat][] = [['#243a74', 'emissive'], ['#6e1f2c', 'emissive'], ['#74561e', 'emissive'], ['#1c5550', 'emissive'], ['#2f3c52', 'glass']];
  const S_SG: SignStyle = { bg: '#1c1712', bg2: '#2c241b', fg: '#f6e7c4', accent: '#d7a95a', pattern: 'glow', font: 'serif', border: true };
  const rotX = (s: number): number => (s > 0 ? Math.PI / 2 : -Math.PI / 2);
  // forecourt
  flatRect(b, 'matte', '#c5bcab', 0, 25.6, 26, 9.2, 0.05);

  /* --- nave (z -4..22, x -6.5..6.5) + aisles + roofs --- */
  b.box('matte', SAND, 0, 0, 9, 13.0, 17.5, 26);
  b.box('matte', SAND_D, 0, 0, 9, 13.5, 2.0, 26.4);
  b.gable('matte', SLATE, 0, 17.5, 8.6, 14.5, 7.2, 26.8);
  b.box('matte', SAND_L, 0, 17.1, 21.9, 14.0, 0.45, 0.4);
  for (const s of [-1, 1] as const) {
    b.box('matte', SAND_D, s * 9.0, 0, 8.0, 5.0, 10.6, 24.0);
    b.box('matte', SAND, s * 9.0, 0.0, 8.0, 5.3, 2.0, 24.3);
    b.hipRoof('matte', SLATE, s * 9.0, 10.6, 8.0, 5.3, 1.9, 24.4, 0, 0.93);
    // aisle stained-glass lancets
    const aCols = [0, 1, 2, 3];
    [2.6, 8.0, 13.4, 18.2].forEach((wz, i) => {
      const [col, mat] = STAIN[aCols[(i + (s > 0 ? 1 : 0)) % 4]];
      gothicWin(b, s * 11.5, 2.9, wz, rotX(s), 1.95, 6.7, col, SAND_L, mat, 0.05, 2);
    });
    // clerestory windows
    [3.6, 10.0, 16.4].forEach((wz, i) => {
      const [col, mat] = STAIN[(i + (s > 0 ? 2 : 0)) % 4];
      gothicWin(b, s * 6.54, 11.9, wz, rotX(s), 1.45, 4.1, col, SAND_L, mat, 0.05, 1);
    });
    // buttress piers + pinnacles + flyers
    for (const bz of [5.3, 10.7, 16.1, 20.7]) {
      const bx = s * 11.95;
      b.box('matte', SAND_L, bx, 0, bz, 0.9, 11.4, 1.15);
      b.box('matte', SAND_L, bx, 11.4, bz, 0.95, 1.55, 1.0);
      b.cone('matte', SAND, bx, bz, 0.68, 12.95, 2.3, 4);
      b.tube('matte', SAND_L, [s * 11.7, 10.8, bz], [s * 6.75, 13.25, bz], 0.27, 4);
    }
  }

  /* --- west front (z = 22): gable, rose window, gabled porch and steps --- */
  fpoly(b, 'matte', SAND, 0, 17.5, 22.03, 0, [[-6.75, 0], [6.75, 0], [0, 6.9]]);
  roseWin(b, 0, 19.3, 22.12, 0, 2.05, SAND_L, '#33487e', 0.05, 'emissive');
  for (const s of [-1, 1]) {
    gothicWin(b, s * 4.9, 8.6, 22.06, 0, 1.5, 6.4, STAIN[s > 0 ? 1 : 0][0], SAND_L, 'emissive', 0.04, 1);
    b.box('matte', SAND_L, s * 6.25, 0, 22.1, 1.0, 20.0, 0.8);
    b.box('matte', SAND_L, s * 6.2, 20.0, 22.1, 1.15, 1.4, 0.95);
    b.pyramid('matte', SAND, s * 6.2, 21.4, 22.1, 1.2, 3.4, 1.2);
  }
  // cross finial
  b.box('metal', '#c9a45a', 0, 24.1, 22.06, 0.2, 2.7, 0.2);
  b.box('metal', '#c9a45a', 0, 25.75, 22.06, 1.25, 0.2, 0.2);
  // porch
  b.box('matte', SAND, 0, 0, 22.85, 6.9, 0.96, 3.1); // landing z 21.3..24.4, y 0..0.96
  for (const s of [-1, 1]) {
    b.box('matte', SAND, s * 2.9, 0.96, 23.1, 1.1, 8.4, 2.6);
    b.box('matte', SAND_L, s * 2.9, 9.36, 23.1, 1.3, 0.4, 2.8);
  }
  fpoly(b, 'matte', SAND, 0, 9.6, 24.38, 0, [[-3.9, 0], [3.9, 0], [0, 3.3]]);
  fpoly(b, 'matte', SAND_L, 0, 9.75, 24.44, 0, [[-3.1, 0], [3.1, 0], [0, 2.5]]);
  fpoly(b, 'matte', SAND_L, 0, 0.96, 24.42, 0, archPts(4.3, 8.0, true, 10));
  fpoly(b, 'matte', SAND_D, 0, 0.96, 24.42, 0, archPts(3.5, 7.2, true, 10), 0.05);
  fpoly(b, 'gloss', '#2c2722', 0, 0.98, 24.42, 0, archPts(2.8, 6.5, true, 10), 0.1);
  fpoly(b, 'matte', SAND_L, 0, 4.6, 24.42, 0, archPts(2.3, 2.5, true, 8), 0.15);
  frect(b, 'matte', WOOD, 0, 1.0, 24.42, 0, -0.55, 0, 0.55, 2.6, 0.14);
  frect(b, 'matte', WOOD, 0, 1.0, 24.42, 0, -1.15, 0, -0.62, 2.6, 0.14);
  frect(b, 'matte', WOOD, 0, 1.0, 24.42, 0, 0.62, 0, 1.15, 2.6, 0.14);
  b.box('metal', '#c9a45a', 0, 12.85, 24.42, 0.2, 2.1, 0.2);
  b.box('metal', '#c9a45a', 0, 14.1, 24.42, 1.0, 0.2, 0.2);
  // steps (4)
  for (let i = 0; i < 4; i++) {
    const top = (4 - i) * 0.24, z0 = 24.4 + i * 0.86;
    b.box('matte', i % 2 ? SAND_L : SAND, 0, 0, z0 + 0.45, 9.6, top, 0.9);
  }

  /* --- transepts (x ±4.6..±18, z -10..+2) with gables & rose windows --- */
  for (const s of [-1, 1] as const) {
    const cx = s * 11.3;
    b.box('matte', SAND, cx, 0, -4, 13.4, 16.8, 12);
    b.box('matte', SAND_D, cx, 0, -4, 13.8, 2.0, 12.4);
    b.gable('matte', SLATE, cx, 16.8, -4, 12.4, 5.9, 14.6, Math.PI / 2);
    // end gable wall & rose window facing ±X
    fpoly(b, 'matte', SAND, s * 18.03, 16.8, -4, rotX(s), [[-6.1, 0], [6.1, 0], [0, 5.9]]);
    b.box('matte', SAND_L, s * 18.06, 16.55, -4, 0.35, 0.45, 12.2);
    roseWin(b, s * 18.1, 12.8, -4, rotX(s), 2.05, SAND_L, s < 0 ? '#33487e' : '#6e2434', 0.05, 'emissive');
    for (const wz of [-8.7, 0.7]) {
      gothicWin(b, s * 18.08, 3.6, wz, rotX(s), 1.6, 6.2, STAIN[s < 0 ? 0 : 1][0], SAND_L, 'emissive', 0.05, 2);
    }
    for (const ox of [-5.7, 5.7]) {
      b.box('matte', SAND_L, s * 17.85, 0, -4 + ox, 1.15, 16.8, 1.15);
      b.box('matte', SAND_L, s * 17.85, 16.8, -4 + ox, 1.2, 2.5, 1.2);
      b.pyramid('matte', SAND, s * 17.85, 19.3, -4 + ox, 1.3, 3.4, 1.3);
    }
    b.box('metal', '#c9a45a', s * 18.05, 22.6, -4, 0.16, 2.1, 0.16);
    // transept side windows
    for (const sgn of [-1, 1]) {
      const fz = -4 + sgn * 6.0, rot = sgn > 0 ? 0 : Math.PI;
      for (const ox of [8.6, 13.2]) {
        const [col, mat] = STAIN[(sgn > 0 ? 2 : 3)];
        gothicWin(b, s * ox, 3.8, fz + sgn * 0.06, rot, 1.8, 6.4, col, SAND_L, mat, 0.03, 2);
      }
    }
  }

  /* --- choir & apse --- */
  b.box('matte', SAND, 0, 0, -17, 12.0, 16.5, 14.0);
  b.box('matte', SAND_D, 0, 0, -17, 12.4, 2.0, 14.3);
  b.gable('matte', SLATE, 0, 16.5, -17, 13.4, 6.8, 14.6);
  for (const s of [-1, 1] as const) {
    gothicWin(b, s * 6.06, 11.6, -17, rotX(s), 1.5, 4.2, STAIN[s > 0 ? 0 : 1][0], SAND_L, 'emissive', 0.05, 1);
  }
  b.cyl('matte', SAND, 0, -24, 6.1, 6.1, 0, 16.0, 8);
  b.cyl('matte', SLATE, 0, -24, 6.7, 0.3, 16.0, 5.6, 8);
  for (let k = 0; k < 3; k++) {
    const a = Math.PI + (k - 1) * 0.75, wx = Math.cos(a) * 6.15, wz = -24 + Math.sin(a) * 6.15, rot = Math.PI / 2 - a;
    gothicWin(b, wx, 4.4, wz, rot, 1.9, 6.8, STAIN[(k + 1) % 3][0], SAND_L, 'emissive', 0.07, 2);
  }

  /* --- central crossing tower with octagonal spire (to ~61 m) --- */
  b.box('matte', SAND, 0, 0, -4, 9.2, 32.4, 9.2);
  b.box('matte', SAND_D, 0, 0, -4, 9.6, 2.0, 9.6);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.box('matte', SAND_L, sx * 4.3, 2.0, -4 + sz * 4.3, 1.15, 29.6, 1.15);
    b.box('matte', SAND_L, sx * 4.3, 30.6, -4 + sz * 4.3, 1.15, 2.6, 1.15);
    b.pyramid('matte', SAND, sx * 4.3, 33.2, -4 + sz * 4.3, 1.25, 3.8, 1.25);
  }
  for (const y of [21.0, 25.2, 31.2]) b.box('matte', SAND_L, 0, y, -4, 9.65, 0.42, 9.65);
  for (let f = 0; f < 4; f++) {
    const rot = f * (Math.PI / 2), fx = Math.sin(rot) * 4.62, fz = -4 + Math.cos(rot) * 4.62;
    for (const u of [-1.75, 1.75]) {
      const [wx, wz] = fu(fx, fz, rot, u, 0.03);
      gothicWin(b, wx, 25.8, wz, rot, 1.7, 5.0, '#2b323a', SAND_L, 'glass', 0.02, 2);
    }
    for (const u of [-3.2, -1.05, 1.05, 3.2]) {
      const [bx, bz] = fu(fx, fz, rot, u, -0.25);
      b.box('matte', SAND_L, bx, 32.5, bz, 1.25, 1.1, 0.75, rot);
    }
  }
  b.cyl('matte', SAND, 0, -4, 4.35, 4.2, 32.4, 0.9, 8);
  // octagonal spire
  b.cyl('metal', '#55606b', 0, -4, 4.15, 0.14, 33.3, 25.2, 8, { cap: false });
  b.cyl('matte', SAND_L, 0, -4, 4.3, 4.3, 33.3, 0.45, 8);
  // lucarnes at the spire base
  for (let f = 0; f < 4; f++) {
    const rot = f * (Math.PI / 2), fx = Math.sin(rot) * 3.5, fz = -4 + Math.cos(rot) * 3.5;
    b.box('matte', SAND, fx, 34.6, fz, 1.15, 2.1, 1.15, rot);
    b.pyramid('matte', SLATE, fx, 36.7, fz, 1.3, 1.5, 1.3, rot);
    frect(b, 'emissive', '#5e5670', fx + Math.sin(rot) * 0.6, 34.95, fz + Math.cos(rot) * 0.6, rot, -0.32, 0, 0.32, 1.2, 0);
  }
  // gilded cross finial
  b.box('metal', '#d9b25a', 0, 58.2, -4, 0.2, 3.1, 0.2);
  b.box('metal', '#d9b25a', 0, 60.2, -4, 1.35, 0.2, 0.2);
  b.sphere('metal', '#e2b955', 0, 58.35, -4, 0.3, 0.3, 0.3, 6, 4);

  /* --- name gateway sign on the forecourt --- */
  for (const s of [-1, 1]) b.box('matte', SAND_D, s * 5.5, 0, 30.2, 0.75, 0.95, 0.75);
  for (const s of [-1, 1]) b.box('matte', SAND_L, s * 5.5, 0.95, 30.2, 0.6, 4.45, 0.6);
  billboard(b, 'ST GEORGE\'S\nCATHEDRAL', 0, 2.95, 30.38, 10.2, 4.65, 0, S_SG, '#6e5434');
}

// __APPEND_MODELS__
export const MODELS_A: LandmarkModelMap = {
  'times-square': { build: (b) => buildTimesSquare(b) },
  'grand-central': { build: (b) => buildGrandCentral(b) },
  'empire-state': { build: (b) => buildEmpireState(b) },
  'chrysler-building': { build: (b) => buildChrysler(b) },
  'nypl': { yaw: Math.PI / 2, build: (b) => buildNYPL(b) },
  'notre-dame': { build: (b) => buildNotreDame(b) },
  'louvre': { build: (b) => buildLouvre(b) },
  'orsay': { build: (b) => buildOrsay(b) },
  'sainte-chapelle': { build: (b) => buildSainteChapelle(b) },
  'centre-pompidou': { build: (b) => buildPompidou(b) },
  'big-ben': { build: (b) => buildBigBen(b) },
  'london-eye': { yaw: Math.PI / 2, build: (b) => buildLondonEye(b) },
  'buckingham': { build: (b) => buildBuckingham(b) },
  'westminster-abbey': { yaw: -Math.PI / 2, build: (b) => buildWestminsterAbbey(b) },
  'trafalgar-square': { build: (b) => buildTrafalgar(b) },
  'harpa': { build: (b) => buildHarpa(b) },
  'sun-voyager': { build: (b) => buildSunVoyager(b) },
  'hallgrimskirkja': { yaw: -Math.PI / 2, build: (b) => buildHallgrimskirkja(b) },
  'tjornin': { build: (b) => buildTjornin(b) },
  'althing': { yaw: 0, build: (b) => buildAlthing(b) },
  'bo-kaap': { yaw: 0.86, build: (b) => buildBoKaap(b) },
  'castle-good-hope': { build: (b) => buildCastle(b) },
  'companys-garden': { build: (b) => buildCompanyGarden(b) },
  'cape-town-city-hall': { build: (b) => buildCapeTownCityHall(b) },
  'st-georges-cathedral': { build: (b) => buildStGeorges(b) },
};
export default MODELS_A;
