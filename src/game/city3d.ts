import { buildMedianKerbs } from './medians';
import { PointGrid } from './pointGrid';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROOF_SHAPES, WALL_MATERIALS, type Condition, type RawLook, type StreetSurvey } from '../types';
import type { CityWorld, Road } from './world';
import { clamp, rand } from '../utils';
import { getProcTextures, type PBRSet, type ProcTextureSet } from './procTextures';
import {
  FACADE_STYLES, dominantRoadHeading, getCityArch, pickFacadeStyle, styleWallPalette, type CityArchStyle,
} from './cityStyle';
import { getFoliage, getSurface, type FoliageAssets, type TreeKind } from './surfaceAssets';
import { makeBarkMaterial, makeLeafMaterial, plainTrunk, thinOut } from './vegetation';
import { PedestrianSystem } from './streetLife';
import { createWaterMaterial, repairPolygon, Waterfront } from './waterfront';
import { difference } from 'polygon-clipping';
import { buildCityLandmarks, resolveCityLandmarks, type ResolvedLandmark } from './landmarks/index';
import type { LandmarkBatch } from './landmarks/kit';
import { buildStreetFurniture, disposeStreetFurniture, sidewalkWidthFor, type SignalController } from './streetFurniture';
import { SurveySigns } from './surveySigns';
import { makeShopSignAtlas, MAX_REAL_SIGNS, SHOP_ATLAS_COLS, SHOP_ATLAS_ROWS, type ShopSignAtlas } from './shopSigns';
import { GroundStream, getAerialGround, makeAerialMaterial, tintWater } from './aerialGround';
import { getBlenderPlace, siteCovers, type BlenderPlace } from './blenderSite';
import { FACADE_VERT_PARS, FACADE_VERT_MAIN, FACADE_FRAG_PARS, FACADE_FRAG_COLOR, FACADE_FRAG_NORMAL, LAMP_FRAG_PARS, lampLightChunk, hookFacadeShader } from './facadeShader';

export interface CityLook {
  day: boolean;
  condition: Condition;
  /** Street lamps, glowing windows and neon-friendly lighting. */
  lampsOn: boolean;
  /** 0 through the day and evening, 1 in the small hours, when shops are shut and streets empty. */
  late?: number;
  /** Slightly stronger lamp glows in heavy weather. */
  storm?: boolean;
}

interface LookColors {
  ground: THREE.Color;
  outerLand: THREE.Color;
  park: THREE.Color;
  sidewalkTint: THREE.Color;
  curb: THREE.Color;
  roads: THREE.Color[];
  cobble: THREE.Color;
  areas: THREE.Color[];
  water: THREE.Color;
  waterway: THREE.Color;
  marking: THREE.Color;
  markingOpacity: number;
  trees: THREE.Color[];
}

const C = (hex: string) => new THREE.Color(hex);

function computeLookColors(look: CityLook): LookColors {
  const { day, condition } = look;
  const snow = condition === 'snow';
  const wet = condition === 'rain' || condition === 'thunder' || condition === 'drizzle';
  const wetK = condition === 'drizzle' ? 0.5 : condition === 'thunder' ? 1.1 : 1;
  const foggy = condition === 'fog' || condition === 'overcast';

  // Road colours are multiplied with the normalised asphalt texture, so these are the final tarmac tones.
  const dayRoads = ['#696969', '#6c6c6c', '#6f6f6f', '#727271', '#757574', '#787877', '#7a7a79', '#7d7d7b', '#797977', '#6e6e6d'].map(C);
  // Surfaces keep nearly their daytime albedo after dark; lamps, headlights and sky glow do the rest.
  const nightRoads = ['#5c5d60', '#5f6063', '#626366', '#646568', '#67686a', '#696a6c', '#6b6c6e', '#6d6e70', '#6a6b6d', '#606164'].map(C);
  const dayAreas = ['#697d48', '#566a3e', '#72824b', '#78894e', '#617a49', '#d3c19a', '#6f7f58', '#a39d92'].map(C);
  const nightAreas = ['#566640', '#465637', '#5d6b45', '#626f46', '#506441', '#a5987c', '#5b684b', '#7c7872'].map(C);

  // Concrete map is mid-grey, so the material tint is kept fairly light to land on warm urban paving.
  const ground = C(day ? '#dcd7cd' : '#a8a49e');
  const outerLand = C(day ? '#f2f2e8' : '#26313e');
  const park = C(day ? '#f3f6ee' : '#5a6979');
  const sidewalkTint = C(day ? '#e4dfd6' : '#b0aca5');
  const curb = C(day ? '#a7a299' : '#807c76');
  const roads = day ? dayRoads : nightRoads;
  const areas = day ? dayAreas : nightAreas;
  const cobble = C(day ? '#f2e9dc' : '#b9b3aa');
  let water = C(day ? '#2f6f92' : '#0c2740');
  let waterway = C(day ? '#357a9d' : '#0f304c');
  const marking = C(day ? '#ebe8df' : '#cfc8b8');
  let markingOpacity = day ? 0.86 : 0.7;
  let trees = (day
    ? ['#ffffff', '#f2f6e6', '#e8f0dc', '#f7f3e2']
    : ['#d6dad4', '#ccd2c8', '#dadcd2', '#c8cec6']).map(C);

  if (foggy) {
    if (day) {
      ground.lerp(C('#c9cccb'), 0.3);
      outerLand.lerp(C('#dfe4e2'), 0.28);
      park.lerp(C('#e3e8e1'), 0.3);
      for (const r of roads) r.lerp(C('#555a5f'), 0.25);
      sidewalkTint.lerp(C('#eef0ef'), 0.25);
    }
  }

  if (wet) {
    const wetRoad = C(day ? '#2f363e' : '#2c3036');
    for (const r of roads) r.lerp(wetRoad, (day ? 0.46 : 0.3) * wetK);
    ground.lerp(C(day ? '#4e5357' : '#4a4c50'), 0.35 * wetK);
    sidewalkTint.lerp(C(day ? '#d3d9dd' : '#9aa0a6'), 0.35 * wetK);
    cobble.lerp(C(day ? '#cfd6dd' : '#a0a6ad'), 0.35 * wetK);
    for (const a of areas) a.lerp(C(day ? '#5f7d70' : '#46584c'), 0.22 * wetK);
    water.lerp(C(day ? '#2a6585' : '#0a2139'), 0.25 * wetK);
    waterway.lerp(C(day ? '#2f6f91' : '#0c2740'), 0.25 * wetK);
    outerLand.lerp(C(day ? '#d9dfe0' : '#1e2a37'), 0.3 * wetK);
    park.lerp(C(day ? '#dbe3db' : '#4d5d6e'), 0.3 * wetK);
  }

  if (snow) {
    const sc = C(day ? '#f1f4f6' : '#6d7b8d');
    ground.lerp(sc, day ? 0.78 : 0.38);
    outerLand.lerp(sc, day ? 0.85 : 0.5);
    park.lerp(C(day ? '#f4f8fa' : '#8492a2'), day ? 0.82 : 0.55);
    sidewalkTint.lerp(sc, day ? 0.72 : 0.44);
    curb.lerp(sc, day ? 0.4 : 0.2);
    cobble.lerp(C(day ? '#aeb8c1' : '#77879a'), day ? 0.6 : 0.4);
    for (let i = 0; i < roads.length; i++) roads[i].lerp(C(day ? (i <= 3 ? '#9ea9b2' : '#b6c0c7') : (i <= 3 ? '#526273' : '#46566a')), day ? 0.72 : 0.5);
    for (const a of areas) a.lerp(sc, day ? 0.7 : 0.44);
    water.lerp(C(day ? '#8fb6cc' : '#29465e'), 0.5);
    waterway.lerp(C(day ? '#96bcd2' : '#2c4b64'), 0.5);
    markingOpacity = 0.48;
    trees = ['#eef3f5', '#e2eaee', '#f4f7f8', '#dce6eb'].map(C);
  }
  if (!day && condition === 'thunder') ground.lerp(C('#080e17'), 0.35);
  return {
    ground, outerLand, park, sidewalkTint, curb, roads, cobble, areas, water, waterway, marking, markingOpacity, trees,
  };
}

/* ================================================================ Texture / geometry utilities ================================================================ */

/** Bare soil with leaf litter and a stone edging, for the square pits under street trees. */
function makeTreePitTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#4b4036';
  g.fillRect(0, 0, 128, 128);
  let s = 4211;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 900; i++) {
    const v = 40 + rnd() * 50;
    g.fillStyle = `rgb(${v + 18},${v + 6},${v - 8})`;
    g.fillRect(rnd() * 128, rnd() * 128, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `hsl(${28 + rnd() * 26} ${35 + rnd() * 25}% ${22 + rnd() * 16}%)`;
    g.save(); g.translate(rnd() * 128, rnd() * 128); g.rotate(rnd() * 6.28);
    g.beginPath(); g.ellipse(0, 0, 3 + rnd() * 3, 1.5 + rnd() * 1.5, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  g.strokeStyle = '#8f8a80'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 122);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeRadialTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.4)', outer = 'rgba(255,255,255,0)'): THREE.CanvasTexture {  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.32, mid);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeMarkingTexture(): THREE.DataTexture {
  const W = 128;
  const data = new Uint8Array(W * W * 4);
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      // Worn road paint: tiny stone chips, tyre scuffs and a few hairline cracks break up the alpha.
      const n = rand(x * 67 + y * 251 + 5);
      const n2 = rand((x >> 1) * 53 + (y >> 2) * 197 + 13);
      const streak = rand((x >> 2) * 17 + (y >> 4) * 71 + 29);
      let a = 0.9 + n * 0.1;
      if (n > 0.955) a *= 0.25;
      if (streak > 0.84) a *= 0.86;
      if (n2 > 0.93) a *= 0.62;
      data[i] = clamp(Math.round(255 * (0.92 + n * 0.08)), 0, 255);
      data[i + 1] = clamp(Math.round(255 * (0.92 + n * 0.08)), 0, 255);
      data[i + 2] = clamp(Math.round(255 * (0.92 + n * 0.08)), 0, 255);
      data[i + 3] = clamp(Math.round(a * 255), 0, 255);
    }
  }
  const tex = new THREE.DataTexture(data, W, W, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Orient a triangle so its front face agrees with the supplied normal and append it. */
function orient(a: number[], b: number[], c: number[], nx: number, ny: number, nz: number): [number[], number[], number[]] {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
  return cx * nx + cy * ny + cz * nz >= 0 ? [a, b, c] : [a, c, b];
}

interface FlatSink {
  pos: number[];
  color?: number[];
  uv?: number[];
  kinds?: number[];
  kind?: number;
}

/** Emit a quad lying flat in the XZ plane (winding fixed to face +Y). UVs are world metres divided by uvScale. */
function pushFlatQuad(sink: FlatSink, pts: [number, number][], y: number, uvScale = 1, color?: [number, number, number]): void {
  const order = [pts[0], pts[1], pts[2], pts[0], pts[2], pts[3]];
  // check first triangle orientation in XZ
  const tri: [number, number][] = [order[0], order[1], order[2]];
  const crossY = (tri[1][1] - tri[0][1]) * (tri[2][0] - tri[0][0]) - (tri[1][0] - tri[0][0]) * (tri[2][1] - tri[0][1]);
  const seq = crossY >= 0 ? order : [pts[0], pts[2], pts[1], pts[0], pts[3], pts[2]];
  for (const [x, z] of seq) {
    sink.pos.push(x, y, z);
    if (sink.color) sink.color.push(color ? color[0] : 1, color ? color[1] : 1, color ? color[2] : 1);
    if (sink.uv) sink.uv.push(x / uvScale, z / uvScale);
    if (sink.kinds) sink.kinds.push(sink.kind ?? 0);
  }
}

interface RibbonSink {
  pos: number[];
  color?: number[];
  uv?: number[];
  uvScale?: number;
  kinds?: number[];
  kind?: number;
  /** Lateral metres, fractional lane coordinate, road width and lane width. */
  lanes?: { start: number; width: number };
  road?: number[];
  y: number;
}

/** Height of a raised road beside a point (0 for ordinary streets). */
function liftAt(r: { pts: number[]; lift: Float32Array | null }, x: number, z: number): number {
  if (!r.lift) return 0;
  let best = Infinity, h = 0;
  for (let i = 0; i + 3 < r.pts.length; i += 2) {
    const ax = r.pts[i], az = r.pts[i + 1], dx = r.pts[i + 2] - ax, dz = r.pts[i + 3] - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1), d = (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2;
    if (d < best) { best = d; h = r.lift[i / 2] + (r.lift[i / 2 + 1] - r.lift[i / 2]) * t; }
  }
  return h;
}

/** Append a flat, mitred ribbon along a polyline into a sink. */
function addRibbon(line: number[], width: number, sink: RibbonSink, extend = 0): void {
  const n = line.length / 2;
  if (n < 2) return;
  let pts = line;
  if (extend > 0) {
    // Run past both ends so ways that meet at a slight angle overlap instead of leaving a wedge of bare ground.
    pts = line.slice();
    for (const [a, b] of [[0, 1], [n - 1, n - 2]]) {
      const dx = line[a * 2] - line[b * 2], dz = line[a * 2 + 1] - line[b * 2 + 1], l = Math.hypot(dx, dz);
      if (l > 1e-3) { pts[a * 2] += dx / l * extend; pts[a * 2 + 1] += dz / l * extend; }
    }
  }
  const half = width / 2;
  const ox = new Float32Array(n), oz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2], y = pts[i * 2 + 1];
    let n1x = 0, n1y = 0, n2x = 0, n2y = 0;
    let has1 = false, has2 = false;
    if (i > 0) {
      const dx = x - pts[(i - 1) * 2], dy = y - pts[(i - 1) * 2 + 1];
      const l = Math.hypot(dx, dy);
      if (l > 1e-4) { n1x = -dy / l; n1y = dx / l; has1 = true; }
    }
    if (i < n - 1) {
      const dx = pts[(i + 1) * 2] - x, dy = pts[(i + 1) * 2 + 1] - y;
      const l = Math.hypot(dx, dy);
      if (l > 1e-4) { n2x = -dy / l; n2y = dx / l; has2 = true; }
    }
    let nx = 0, ny = 0, scale = 1;
    if (has1 && has2) {
      nx = n1x + n2x; ny = n1y + n2y;
      const ml = Math.hypot(nx, ny);
      if (ml < 1e-4) { nx = n2x; ny = n2y; scale = 1; }
      else {
        nx /= ml; ny /= ml;
        const cosHalf = nx * n1x + ny * n1y;
        scale = clamp(1 / Math.max(0.42, cosHalf), 1, 2.1);
      }
    } else if (has1) { nx = n1x; ny = n1y; }
    else if (has2) { nx = n2x; ny = n2y; }
    ox[i] = nx * half * scale;
    oz[i] = ny * half * scale;
  }
  const emitVert = (i: number, side: number) => {
    const x = pts[i * 2] + ox[i] * side;
    const z = pts[i * 2 + 1] + oz[i] * side;
    sink.pos.push(x, sink.y, z);
    if (sink.color) sink.color.push(1, 1, 1);
    if (sink.uv) { const us = sink.uvScale ?? 20; sink.uv.push(x / us, z / us); }
    if (sink.kinds) sink.kinds.push(sink.kind ?? 0);
    if (sink.road && sink.lanes) {
      const x = side * half;
      sink.road.push(x, (x - sink.lanes.start) / sink.lanes.width, width, sink.lanes.width);
    }
  };
  const tri = (iA: number, sA: number, iB: number, sB: number, iC: number, sC: number) => {
    const ax = pts[iA * 2] + ox[iA] * sA, az = pts[iA * 2 + 1] + oz[iA] * sA;
    const bx = pts[iB * 2] + ox[iB] * sB, bz = pts[iB * 2 + 1] + oz[iB] * sB;
    const cx = pts[iC * 2] + ox[iC] * sC, cz = pts[iC * 2 + 1] + oz[iC] * sC;
    const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    if (crossY >= 0) { emitVert(iA, sA); emitVert(iB, sB); emitVert(iC, sC); }
    else { emitVert(iA, sA); emitVert(iC, sC); emitVert(iB, sB); }
  };
  for (let i = 0; i < n - 1; i++) {
    if (Math.hypot(pts[(i + 1) * 2] - pts[i * 2], pts[(i + 1) * 2 + 1] - pts[i * 2 + 1]) < 1e-4) continue;
    tri(i, 1, i, -1, i + 1, -1);
    tri(i, 1, i + 1, -1, i + 1, 1);
  }
}

interface MarkSink {
  pos: number[];
  norm: number[];
  uv: number[];
}

/** Thin worn paint ribbon used for lane dashes and edge lines (faces up). */
function addPaintRibbon(pts: number[], lateral: number, width: number, dash: number, gap: number, sink: MarkSink, y: number, phase = 0, crossers?: number[][][]): void {
  const n = pts.length / 2;
  if (n < 2) return;
  const period = dash + gap;
  let phaseOff = ((phase % period) + period) % period;
  // Stretches of the current segment that lie inside a crossing carriageway stay unpainted.
  let holes: [number, number][] = [];
  const emitRun = (x1: number, z1: number, ux: number, uz: number, px: number, pz: number, ox: number, oz: number, d0: number, d1: number) => {
    for (const [h0, h1] of holes) {
      if (h1 <= d0 || h0 >= d1) continue;
      emitRun(x1, z1, ux, uz, px, pz, ox, oz, d0, h0);
      d0 = h1;
    }
    if (d1 - d0 < (holes.length && dash < 100 ? dash * 0.35 : 0.04)) return;
    const ax = x1 + ux * d0 + ox, az = z1 + uz * d0 + oz;
    const bx = x1 + ux * d1 + ox, bz = z1 + uz * d1 + oz;
    const hw = width / 2;
    const q: [number, number][] = [
      [ax + px * hw, az + pz * hw], [ax - px * hw, az - pz * hw],
      [bx - px * hw, bz - pz * hw], [bx + px * hw, bz + pz * hw],
    ];
    const crossY = (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]) - (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]);
    const order = crossY >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const k of order) {
      const [x, z] = q[k];
      sink.pos.push(x, y, z);
      sink.norm.push(0, 1, 0);
      sink.uv.push(x / 1.7, z / 1.7);
    }
  };
  for (let i = 0; i < n - 1; i++) {
    const x1 = pts[i * 2], z1 = pts[i * 2 + 1], x2 = pts[(i + 1) * 2], z2 = pts[(i + 1) * 2 + 1];
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const ux = dx / len, uz = dz / len;
    const px = -uz, pz = ux;
    const ox = px * lateral, oz = pz * lateral;
    holes = [];
    for (const [rx, rz, vx, vz, l, right, left] of crossers?.[i] ?? []) {
      // Clip this line against the other road's rectangle, first along it and then across.
      const sx = x1 + ox - rx, sz = z1 + oz - rz;
      let h0 = 0, h1 = len;
      for (const [at, rate, lo, hi] of [[sx * vx + sz * vz, ux * vx + uz * vz, 0, l], [sx * vz - sz * vx, ux * vz - uz * vx, -right, left]]) {
        if (Math.abs(rate) < 1e-6) { if (at < lo || at > hi) h1 = -1; continue; }
        const a = (lo - at) / rate, b = (hi - at) / rate;
        h0 = Math.max(h0, Math.min(a, b)); h1 = Math.min(h1, Math.max(a, b));
      }
      if (h1 > h0) holes.push([h0, h1]);
    }
    if (holes.length > 1) {
      holes.sort((a, b) => a[0] - b[0]);
      holes = holes.reduce<[number, number][]>((m, h) => {
        const last = m[m.length - 1];
        if (last && h[0] <= last[1]) last[1] = Math.max(last[1], h[1]); else m.push(h);
        return m;
      }, []);
    }
    // Walk the segment in dash/gap runs while carrying the phase across polyline vertices, so dashed lines
    // stay periodic around bends and solid lines (dash >= 1e6) are continuous across every way segment.
    let d = 0;
    let guard = 0;
    while (d < len - 1e-4 && guard++ < 2000) {
      if (phaseOff < dash - 1e-4) {
        const run = Math.min(len - d, dash - phaseOff);
        emitRun(x1, z1, ux, uz, px, pz, ox, oz, d, d + run);
        d += run; phaseOff += run;
      } else {
        const run = Math.min(len - d, period - phaseOff);
        d += run; phaseOff += run;
      }
      if (phaseOff >= period - 1e-5) phaseOff = 0;
    }
  }
}

/** The strip between this one-way street and its opposite number, as centre lines with a width, broken at side streets. */
function paverMedian(world: CityWorld, r: Road): { pts: number[]; width: number }[] {
  const out: { pts: number[]; width: number }[] = [];
  let run: { x: number; z: number; gap: number }[] = [];
  const flush = () => {
    if (run.length > 2) out.push({ pts: run.flatMap((p) => [p.x, p.z]), width: run.reduce((a, p) => a + p.gap, 0) / run.length });
    run = [];
  };
  for (let i = 0; i + 3 < r.pts.length; i += 2) {
    const dx = r.pts[i + 2] - r.pts[i], dz = r.pts[i + 3] - r.pts[i + 1], l = Math.hypot(dx, dz);
    if (l < 0.1) continue;
    const ux = dx / l, uz = dz / l;
    for (let s = 0; s < l; s += 3) {
      const x = r.pts[i] + ux * s, z = r.pts[i + 1] + uz * s;
      // Distance to the opposite carriageway, straight across to the left. Only the later of the pair draws the strip.
      let gap = 0;
      for (const o of world.roads) {
        if (o.idx >= r.idx || !o.oneway || o.nameIdx !== r.nameIdx || x < o.minX - 12 || x > o.maxX + 12 || z < o.minY - 12 || z > o.maxY + 12) continue;
        for (let k = 0; k + 3 < o.pts.length; k += 2) {
          const ex = o.pts[k + 2] - o.pts[k], ez = o.pts[k + 3] - o.pts[k + 1], el = Math.hypot(ex, ez);
          if (el < 0.1 || (ex * ux + ez * uz) / el > -0.96) continue;
          const rx = x - o.pts[k], rz = z - o.pts[k + 1], along = (rx * ex + rz * ez) / el;
          if (along < 0 || along > el) continue;
          const across = Math.abs(rx * ez - rz * ex) / el;
          if ((o.pts[k] + ex * along / el - x) * uz - (o.pts[k + 1] + ez * along / el - z) * ux > 0) gap = across - r.width / 2 - o.width / 2;
        }
      }
      const out2 = r.width / 2 + gap / 2, mx = x + uz * out2, mz = z - ux * out2;
      if (gap < 1 || gap > 5 || world.isInsideAnyRoad(mx, mz, -0.1, r.idx)) { flush(); continue; }
      if (run.length > 60) flush();
      run.push({ x: mx, z: mz, gap });
    }
  }
  flush();
  return out;
}

/** Shredded bark in a planting bed: 1.1 m across, tiling. */
function mulchTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#3b2f27'; g.fillRect(0, 0, 256, 256);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * 256, y = rnd() * 256, a = rnd() * Math.PI, l = 3 + rnd() * 9, t = rnd();
    g.strokeStyle = t < 0.4 ? '#2a221c' : t < 0.8 ? '#4a3c32' : t < 0.95 ? '#5c4c40' : '#75655a';
    g.lineWidth = 1 + rnd() * 1.6;
    for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) {
      if (x + ox < -14 || x + ox > 270 || y + oy < -14 || y + oy > 270) continue;
      g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** Weathered grey concrete pavers in a herringbone: 1.7 m across, tiling. */
function greyPaverTexture(): THREE.CanvasTexture {
  const n = 512, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d')!, u = n / 16;
  g.fillStyle = '#65615c'; g.fillRect(0, 0, n, n);
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Herringbone of 2 by 1 stones: the pattern repeats every four units both ways.
  for (let j = -2; j < 18; j++) for (let i = -2; i < 18; i++) {
    const k = ((i - j) % 4 + 4) % 4;
    if (k !== 0 && k !== 3) continue;
    seed = 1 + ((((i % 16) + 16) % 16) * 131 + (((j % 16) + 16) % 16) * 977) * 7919 % 2147483000;
    rnd(); const v = 116 + rnd() * 24, w = rnd() * 10;
    g.fillStyle = 'rgb(' + [v + w, v + w * 0.3, v - w * 0.4].map(Math.round).join(',') + ')';
    if (k === 0) g.fillRect(i * u + 1.3, j * u + 1.3, 2 * u - 2.6, u - 2.6);
    else g.fillRect(i * u + 1.3, j * u + 1.3, u - 2.6, 2 * u - 2.6);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** Truncated domes on the yellow pads at Florida crossings: 1.5 m by 0.64 m. */
function tactileTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 384; c.height = 164;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c99a1c'; g.fillRect(0, 0, 384, 164);
  for (let y = 0; y < 11; y++) for (let x = 0; x < 26; x++) {
    const cx = (x + 0.5) * 384 / 26, cy = (y + 0.5) * 164 / 11;
    g.fillStyle = '#8f6a10'; g.beginPath(); g.arc(cx + 1.2, cy + 1.2, 4.4, 0, 7); g.fill();
    g.fillStyle = '#e2b533'; g.beginPath(); g.arc(cx, cy, 3.8, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** Downtown Fort Myers lays its brick from shopfront to shopfront, pavements included. */
function brickWalk(world: CityWorld, r: Road): boolean {
  return world.raw.id === 'fort-myers' && r.cls === 8 && r.cobbled === true;
}

/** Outer edge of the surveyed extra tarmac on one side of a road, `out` metres beyond it, split where it is narrower than `min`. */
interface PavedEdge { pts: number[]; w: number[]; nx: number[]; nz: number[]; s: number[] }
function pavedEdges(world: CityWorld, r: Road, side: 1 | -1, min: number, out: number): PavedEdge[] {
  const runs: PavedEdge[] = [];
  if (!r.pave?.[side === 1 ? 1 : 0].length) return runs;
  let run: PavedEdge | null = null, from = 0;
  const n = r.pts.length / 2, dirs: [number, number, number][] = [];
  for (let i = 0; i + 1 < n; i++) {
    const dx = r.pts[i * 2 + 2] - r.pts[i * 2], dz = r.pts[i * 2 + 3] - r.pts[i * 2 + 1], l = Math.hypot(dx, dz);
    dirs.push(l > 1e-3 ? [dx / l, dz / l, l] : [dirs[i - 1]?.[0] ?? 1, dirs[i - 1]?.[1] ?? 0, 0]);
  }
  const add = (x: number, z: number, ux: number, uz: number, s: number) => {
    const w = world.paveWidth(r, s, side);
    if (w < min) { run = null; return; }
    if (!run) { run = { pts: [], w: [], nx: [], nz: [], s: [] }; runs.push(run); }
    const l = Math.hypot(ux, uz) || 1, nx = -uz / l * side, nz = ux / l * side, o = r.width / 2 + w + out;
    run.pts.push(x + nx * o, z + nz * o); run.w.push(w); run.nx.push(nx); run.nz.push(nz); run.s.push(s);
  };
  for (let i = 0; i < dirs.length; i++) {
    const [ux, uz, l] = dirs[i], p = dirs[i - 1] ?? dirs[i], x = r.pts[i * 2], z = r.pts[i * 2 + 1];
    add(x, z, ux + p[0], uz + p[1], from);
    const steps = Math.ceil(l / 6);
    for (let k = 1; k < steps; k++) add(x + ux * l * k / steps, z + uz * l * k / steps, ux, uz, from + l * k / steps);
    from += l;
  }
  const last = dirs[dirs.length - 1];
  if (last) add(r.pts[n * 2 - 2], r.pts[n * 2 - 1], last[0], last[1], from);
  return runs.filter((e) => e.w.length > 1);
}

/** Turn arrows along a surveyed turn lane: a stretch of lane width that ends where another street comes in. */
function paintTurnArrows(world: CityWorld, r: Road, side: 1 | -1, e: PavedEdge, sink: MarkSink, y: number, zebras: number[][]): void {
  // On the right of the way it is drawn, traffic follows the points; on the left of a two-way street it comes the other way.
  const forward = side === 1 || r.oneway, n = e.s.length;
  const length = e.s[n - 1] - e.s[0], end = forward ? n - 1 : 0;
  if (length < 28 || length > 260) return;
  const ex = e.pts[end * 2], ez = e.pts[end * 2 + 1];
  if (!world.isInsideAnyRoad(ex, ez, 14, r.idx)) return;
  const bend = r.oneway && side === -1 ? -1 : 1;
  // The first arrow stands behind the stop line of the crossing, if there is one.
  let first = 13;
  const nearZebra = (back: number) => {
    const s = forward ? e.s[n - 1] - back : e.s[0] + back;
    let i = 0;
    while (i < n - 2 && e.s[i + 1] < s) i++;
    const x = e.pts[i * 2], z = e.pts[i * 2 + 1], l = Math.max(0.01, e.s[i + 1] - e.s[i]), t = clamp((s - e.s[i]) / l, 0, 1);
    const ax = x + (e.pts[i * 2 + 2] - x) * t, az = z + (e.pts[i * 2 + 3] - z) * t;
    return zebras.some((q) => {
      const dx = ax - q[0], dz = az - q[1], along = dx * q[2] + dz * q[3];
      return along > -3 && along < q[4] + 3 && Math.abs(dx * q[3] - dz * q[2]) < 7.5;
    });
  };
  for (let b = 0; b < 34; b++) if (nearZebra(b)) first = Math.max(first, b + 1);
  for (let k = 0; k < 4; k++) {
    const back = first + k * 24;
    if (back > length - 8) break;
    const s = forward ? e.s[n - 1] - back : e.s[0] + back;
    let i = 0;
    while (i < n - 2 && e.s[i + 1] < s) i++;
    const t = clamp((s - e.s[i]) / Math.max(0.01, e.s[i + 1] - e.s[i]), 0, 1), w = e.w[i] + (e.w[i + 1] - e.w[i]) * t;
    if (w < 2.7) continue;
    // Middle of the lane next to the carriageway; a second one or a cycle lane may lie beyond it.
    const lane = Math.min(w, 3.7) / 2, nx = e.nx[i], nz = e.nz[i], inward = w - 0.4 - lane;
    const cx = e.pts[i * 2] + (e.pts[i * 2 + 2] - e.pts[i * 2]) * t - nx * inward, cz = e.pts[i * 2 + 1] + (e.pts[i * 2 + 3] - e.pts[i * 2 + 1]) * t - nz * inward;
    if (world.isInsideAnyRoad(cx, cz, 1, r.idx)) continue;
    // Forward and right of the driver.
    const rx = forward ? nx * side : nx, rz = forward ? nz * side : nz, fx = rz, fz = -rx;
    const shape = [[-1.5, -0.09], [0.75, -0.09], [0.75, 0.09], [-1.5, 0.09], [0.5, 0.05], [0.75, 0.05], [0.75, 0.6], [0.5, 0.6], [0, 0.55], [1.25, 0.55], [0.62, 1.25]];
    const at = (q: number): [number, number] => { const [f, o] = shape[q]; return [cx + fx * f + rx * o * bend, cz + fz * f + rz * o * bend]; };
    for (const tri of [[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7], [8, 9, 10]]) {
      const [a, b, c] = tri.map(at), up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) >= 0;
      for (const [x, z] of up ? [a, b, c] : [a, c, b]) { sink.pos.push(x, y, z); sink.norm.push(0, 1, 0); sink.uv.push(x / 1.7, z / 1.7); }
    }
  }
}

function makeColoredGeo(pos: number[], normals: number[] | null, colors: number[] | null, uv: number[] | null, extras?: Record<string, { array: number[]; size: number }>): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const count = pos.length / 3;
  const cols = colors && colors.length >= count * 3 ? colors : new Array<number>(count * 3).fill(1);
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols.slice(0, count * 3), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals && normals.length >= count * 3 ? normals.slice(0, count * 3) : new Array<number>(count * 3).fill(0), 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv.slice(0, count * 2), 2));
  if (extras) {
    for (const [name, ex] of Object.entries(extras)) {
      g.setAttribute(name, new THREE.Float32BufferAttribute(ex.array.slice(0, count * ex.size), ex.size));
    }
  }
  if (!normals || normals.length < count * 3) g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function upNormals(count: number, out: number[]): void {
  for (let i = 0; i < count; i++) out.push(0, 1, 0);
}

function polyAreaSigned(pts: number[] | [number, number][]): number {
  const flat = Array.isArray(pts[0]) ? (pts as [number, number][]).flat() : (pts as number[]);
  let a = 0;
  for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) a += flat[j] * flat[i + 1] - flat[i] * flat[j + 1];
  return a / 2;
}

function pointInPoly(x: number, y: number, pts: number[] | [number, number][]): boolean {
  if (Array.isArray(pts[0])) {
    const c = pts as [number, number][];
    let inside = false;
    for (let i = 0, j = c.length - 1; i < c.length; j = i, i++) {
      if ((c[i][1] > y) !== (c[j][1] > y) && x < ((c[j][0] - c[i][0]) * (y - c[i][1])) / (c[j][1] - c[i][1]) + c[i][0]) inside = !inside;
    }
    return inside;
  }
  const f = pts as number[];
  let inside = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const xi = f[i], yi = f[i + 1], xj = f[j], yj = f[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/* ================================================================ Building geometry writer ================================================================ */

interface BV { x: number; y: number; z: number; u: number; v: number; aux?: [number, number] }
interface BCtx {
  c: [number, number, number];
  seed: number;
  wall: boolean;
  style: number;
  gH: number;
  fH: number;
  bay: number;
  tx: number;
  tz: number;
  /** Detail kind for non-wall geometry (see FACADE_FRAG_COLOR: 1 awning, 2 sign, 3 plant, 4 parapet, 5 iron, 6 solar, 7 lamp). */
  kind: number;
  /** Per-vertex helper coordinates for detail geometry (stripe metres, atlas uv, …). */
  aux: [number, number];
}

/** Growable float buffer: a city's facades need tens of millions of numbers, far too many for plain arrays. */
class FloatBuf {
  private data = new Float32Array(4096);
  length = 0;
  push(...v: number[]): void {
    if (this.length + v.length > this.data.length) {
      const next = new Float32Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    for (let i = 0; i < v.length; i++) this.data[this.length++] = v[i];
  }
  /** A tightly sized copy for the GPU; the buffer itself is released. */
  take(): Float32Array {
    const out = this.data.slice(0, this.length);
    this.data = new Float32Array(0);
    return out;
  }
}

class BGeo {
  pos = new FloatBuf();
  norm = new FloatBuf();
  col = new FloatBuf();
  fac = new FloatBuf();
  bld = new FloatBuf();
  tan = new FloatBuf();
  aux = new FloatBuf();

  private emit(v: BV, nx: number, ny: number, nz: number, ctx: BCtx) {
    this.pos.push(v.x, v.y, v.z);
    this.norm.push(nx, ny, nz);
    this.col.push(ctx.c[0], ctx.c[1], ctx.c[2]);
    this.fac.push(ctx.wall ? v.u : -1, v.v, ctx.seed, ctx.style);
    this.bld.push(ctx.wall ? ctx.gH : 0, ctx.wall ? ctx.fH : 0, ctx.wall ? ctx.bay : 0, ctx.kind);
    this.tan.push(ctx.wall ? ctx.tx : 0, ctx.wall ? ctx.tz : 0);
    this.aux.push(v.aux ? v.aux[0] : ctx.aux[0], v.aux ? v.aux[1] : ctx.aux[1]);
  }

  tri(a: BV, b: BV, c: BV, nx: number, ny: number, nz: number, ctx: BCtx) {
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * nx + cy * ny + cz * nz >= 0) { this.emit(a, nx, ny, nz, ctx); this.emit(b, nx, ny, nz, ctx); this.emit(c, nx, ny, nz, ctx); }
    else { this.emit(a, nx, ny, nz, ctx); this.emit(c, nx, ny, nz, ctx); this.emit(b, nx, ny, nz, ctx); }
  }

  quad(a: BV, b: BV, c: BV, d: BV, nx: number, ny: number, nz: number, ctx: BCtx) {
    this.tri(a, b, c, nx, ny, nz, ctx);
    this.tri(a, c, d, nx, ny, nz, ctx);
  }
}

const UP: [number, number, number] = [0, 1, 0];

function wallCtx(col: THREE.Color, seed: number, style: number, gH: number, fH: number, bay: number, tx = 0, tz = 0): BCtx {
  return { c: [col.r, col.g, col.b], seed, wall: true, style, gH, fH, bay, tx, tz, kind: 0, aux: [0, 0] };
}
function roofCtx(col: THREE.Color, seed: number, roofKind: number): BCtx {
  return { c: [col.r, col.g, col.b], seed, wall: false, style: roofKind, gH: 0, fH: 0, bay: 0, tx: 0, tz: 0, kind: 0, aux: [0, 0] };
}
/** Facade detail geometry (awnings, signs, plant, parapets, ironwork…) shaded by the same material. */
function detailCtx(col: THREE.Color, seed: number, kind: number, aux: [number, number] = [0, 0]): BCtx {
  return { c: [col.r, col.g, col.b], seed, wall: false, style: 0, gH: 0, fH: 0, bay: 0, tx: 0, tz: 0, kind, aux };
}

type Corner = [number, number];

function cornersFromFlat(pts: number[]): Corner[] {
  const out: Corner[] = [];
  for (let i = 0; i + 1 < pts.length; i += 2) out.push([pts[i], pts[i + 1]]);
  return out;
}

function centroidOf(corners: Corner[]): [number, number] {
  let cx = 0, cz = 0;
  for (const c of corners) { cx += c[0]; cz += c[1]; }
  return [cx / corners.length, cz / corners.length];
}

/** +1 / -1 for the winding of a ring; walls use it to know which side is outside, whatever the footprint's shape. */
function windingOf(corners: Corner[]): number {
  return polyAreaSigned(corners) >= 0 ? 1 : -1;
}

/** Move every wall inwards by `inset` metres. Null when the footprint is too narrow for it. */
function offsetRing(corners: Corner[], inset: number): Corner[] | null {
  const n = corners.length, s = windingOf(corners);
  const dirs = corners.map((a, i) => {
    const b = corners[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  });
  const out: Corner[] = corners.map((c, i) => {
    const [px, pz] = dirs[(i + n - 1) % n], [qx, qz] = dirs[i];
    // Inward normals of the two walls meeting here, joined with a mitre.
    const mx = -(pz + qz) * s, mz = (px + qx) * s;
    const k = Math.max(0.35, (mx * -qz + mz * qx) * s);
    return [c[0] + (mx * inset) / k, c[1] + (mz * inset) / k];
  });
  for (let i = 0; i < n; i++) {
    const a = out[i], b = out[(i + 1) % n];
    if ((b[0] - a[0]) * dirs[i][0] + (b[1] - a[1]) * dirs[i][1] <= 0) return null;
  }
  return out;
}

/** Shrink a footprint by `inset` metres, falling back to scaling toward the centroid for narrow shapes. */
function insetCorners(corners: Corner[], inset: number): Corner[] {
  const exact = offsetRing(corners, inset);
  if (exact) return exact;
  const [cx, cz] = centroidOf(corners);
  let maxD = 1;
  for (const c of corners) maxD = Math.max(maxD, Math.hypot(c[0] - cx, c[1] - cz));
  const k = Math.max(0.55, 1 - inset / maxD);
  return corners.map((c) => [cx + (c[0] - cx) * k, cz + (c[1] - cz) * k]);
}

/** Wall frame with the normal pointing outside. `winding` (see windingOf) is required for footprints that may be concave. */
function edgeOutward(a: Corner, b: Corner, cx: number, cz: number, winding = 0): { nx: number; nz: number; len: number; tx: number; tz: number } {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  let nx = dz / len, nz = -dx / len;
  const outside = winding || nx * ((a[0] + b[0]) * 0.5 - cx) + nz * ((a[1] + b[1]) * 0.5 - cz);
  if (outside < 0) { nx = -nx; nz = -nz; }
  return { nx, nz, len, tx: dx / len, tz: dz / len };
}

/** How a building's walls are drawn; its parts inherit it so one tower reads as one building. */
interface FacadeLook {
  seed: number; style: number; wallCol: THREE.Color; gH: number; fH: number; bay: number;
  lobby: boolean; roofCol: THREE.Color; mapped: RawLook; checked?: RawLook;
}

const MATERIAL_STYLES: Record<string, number> = {
  stone: FACADE_STYLES.STONE, brick: FACADE_STYLES.BRICK, glass: FACADE_STYLES.GLASS,
  concrete: FACADE_STYLES.RIBBON, plaster: FACADE_STYLES.STUCCO, panel: FACADE_STYLES.TILE,
};

/** Curtain walls keep most of their glass tone: mapped colours there describe the tint, not a paint. */
function tintFor(style: number, base: THREE.Color, hex: string, seen = false): THREE.Color {
  const c = mappedColour(hex, seen ? 0.82 : undefined);
  return style === FACADE_STYLES.GLASS ? base.clone().lerp(c, 0.4) : c;
}

/** One straight wall segment of a tier, with the frame needed to hang facade details on it. */
interface Portal { mid: number; half: number; bottom: number; top: number; depth: number }

export interface SurveyWall {
  portal?: Portal;
  e: WallEdge; head: number; top: number; depth: number; fascia: number;
}

interface StoreFront { e: WallEdge; at: number[]; used: Set<number> }

interface WallEdge {
  cottageDoor?: { e: WallEdge; mid: number };
  fronts?: StoreFront[];
  shades?: { start: number; end: number; depth: number }[];
  portals?: Portal[];
  ox: number; oz: number;
  tx: number; tz: number;
  nx: number; nz: number;
  len: number;
  /** Wall-space u at the start of the segment. */
  u0: number;
}

function addWallTier(w: BGeo, corners: Corner[], y0: number, y1: number, col: THREE.Color, seed: number, style: number, gH: number, fH: number, bay: number, lobby: boolean | number | number[], offsetBase = 0.025, courtyard = false): WallEdge[] {
  const wind = windingOf(corners) * (courtyard ? -1 : 1);
  const n = corners.length;
  const edges: WallEdge[] = [];
  let u = 0;
  for (let i = 0; i < n; i++) {
    let a = corners[i], b = corners[(i + 1) % n];
    // Order every wall so its u axis runs to the right as seen from outside (shop lettering must not mirror).
    {
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
      if (len < 0.05) continue;
      if (wind > 0) { const t = a; a = b; b = t; }
    }
    const e = edgeOutward(a, b, 0, 0, -1);
    if (e.len < 0.05) continue;
    const boff = offsetBase + (i % 3) * 0.008;
    const ctx = wallCtx(col, seed, style, gH, fH, bay, e.tx, e.tz);
    // Negative auxiliary width distinguishes ordinary walls from custom landmark openings.
    ctx.aux = [-e.len, u];
    ctx.kind = Array.isArray(lobby) ? lobby[i] : Number(lobby); // 1 lobby, 2 detached house, 3 shopping parade, 4 big store, 5 its plain side and back walls
    const ax = a[0] + e.nx * boff, az = a[1] + e.nz * boff;
    const bx = b[0] + e.nx * boff, bz = b[1] + e.nz * boff;
    w.quad(
      { x: ax, y: y0, z: az, u, v: y0 },
      { x: bx, y: y0, z: bz, u: u + e.len, v: y0 },
      { x: bx, y: y1, z: bz, u: u + e.len, v: y1 },
      { x: ax, y: y1, z: az, u, v: y1 },
      e.nx, 0, e.nz, ctx,
    );
    edges.push({ ox: ax, oz: az, tx: e.tx, tz: e.tz, nx: e.nx, nz: e.nz, len: e.len, u0: u });
    u += e.len;
  }
  return edges;
}

/** Point in a wall's local frame: s metres along it, y up, d metres out of the wall. */
function wallPoint(e: WallEdge, s: number, y: number, d: number, aux?: [number, number]): BV {
  return { x: e.ox + e.tx * s + e.nx * d, y, z: e.oz + e.tz * s + e.nz * d, u: e.u0 + s, v: y, aux };
}

/** A box hanging off a wall (canopies, sign fascias, balcony slabs, platforms…). */
function addWallBox(w: BGeo, e: WallEdge, s0: number, s1: number, y0: number, y1: number, d0: number, d1: number, side: BCtx, front?: BCtx): void {
  w.quad(wallPoint(e, s0, y0, d1), wallPoint(e, s1, y0, d1), wallPoint(e, s1, y1, d1), wallPoint(e, s0, y1, d1), e.nx, 0, e.nz, front ?? side);
  w.quad(wallPoint(e, s0, y1, d1), wallPoint(e, s1, y1, d1), wallPoint(e, s1, y1, d0), wallPoint(e, s0, y1, d0), 0, 1, 0, side);
  w.quad(wallPoint(e, s0, y0, d0), wallPoint(e, s1, y0, d0), wallPoint(e, s1, y0, d1), wallPoint(e, s0, y0, d1), 0, -1, 0, side);
  w.quad(wallPoint(e, s0, y0, d0), wallPoint(e, s0, y0, d1), wallPoint(e, s0, y1, d1), wallPoint(e, s0, y1, d0), -e.tx, 0, -e.tz, side);
  w.quad(wallPoint(e, s1, y0, d0), wallPoint(e, s1, y0, d1), wallPoint(e, s1, y1, d1), wallPoint(e, s1, y1, d0), e.tx, 0, e.tz, side);
}

const CONDO_UNIT = 6.4;
/** Which walls of a block of flats carry the balconies: the long side and whatever faces the opposite way. */
function condoKinds(corners: Corner[]): number[] {
  const n = corners.length, edge = (i: number) => { const a = corners[i], b = corners[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return { x: dx / l, z: dz / l, l }; };
  const all = corners.map((_, i) => edge(i)), main = all.reduce((p, q) => (q.l > p.l ? q : p));
  return all.map((e) => (e.l >= 6 && Math.abs(e.x * main.x + e.z * main.z) > 0.94 ? 6 : 7));
}

/** Slab and railing of every flat, with party walls between neighbours on some blocks. */
function addBalconies(w: BGeo, e: WallEdge, top: number, fH: number, seed: number, wall: THREE.Color, fins: boolean, dark: boolean): void {
  const units = Math.max(1, Math.floor(e.len / CONDO_UNIT + 0.5)), cell = e.len / units, floors = Math.round(top / fH), depth = 1.55;
  const slab = detailCtx(wall.clone().lerp(new THREE.Color('#f4f1ea'), 0.6), seed, 4), rail = detailCtx(new THREE.Color(dark ? '#3a3f43' : '#e9e9e4'), seed, 8);
  for (let i = 0; i < units; i++) {
    const s0 = i * cell + (fins ? 0.1 : 0.7), s1 = (i + 1) * cell - (fins ? 0.1 : 0.7);
    for (let f = 1; f <= floors; f++) {
      const y = f * fH;
      addWallBox(w, e, s0, s1, y - 0.2, y, 0, depth, slab);
      if (f === floors) continue;
      const R = (s: number, t: number, d: number): BV => wallPoint(e, s, y + t * 1.07, d, [s, t]);
      w.quad(R(s0, 0, depth - 0.05), R(s1, 0, depth - 0.05), R(s1, 1, depth - 0.05), R(s0, 1, depth - 0.05), e.nx, 0, e.nz, rail);
      w.quad(R(s0, 0, depth - 0.06), R(s1, 0, depth - 0.06), R(s1, 1, depth - 0.06), R(s0, 1, depth - 0.06), -e.nx, 0, -e.nz, rail);
    }
  }
  if (fins) for (let i = 0; i <= units; i++) addWallBox(w, e, clamp(i * cell - 0.11, 0, e.len - 0.22), clamp(i * cell + 0.11, 0.22, e.len), 0, top, 0, depth + 0.02, slab);
}

/** Open-air shopping streets built as one Mediterranean village: the streets whose buildings are shops, and how high the arches go. */
const TOWN_STREETS: Record<string, RegExp> = {
  'coconut-point': /^(Fashion Drive|Via Villagio|Mediterranean Drive|Village Shops Way|Cinema Way|Via Venezia Way|Via Sardinia Way|Via Monte Carlo Way)$/,
  alico: /^Gulf Coast Main Street$/,
  'fort-myers': /^(First Street|Hendry Street|Broadway|Main Street|Jackson Street|Dean Street|Bay Street)$/,
};
/** The 1920s river district: limewashed stucco in cream, white and butter yellow with the odd terracotta front. */
const TOWN_RIVER = ['#ece4d0', '#d9cfae', '#f0ece2', '#e3c98e', '#e8dfc9', '#c98f74', '#f2efe6', '#dcd3bd', '#cfd6cf', '#e9d9b0'];
const TOWN_PAINT = ['#b87764', '#c4a05c', '#d6bd97', '#c08c70', '#ddcfb4', '#a87f6c', '#cda873', '#c8b8a0', '#b99378', '#e2dac8'];
// Gulf Coast Town Center is cream and white throughout.
const TOWN_PALE = ['#e8e4da', '#d9d2c2', '#e2dccf', '#c9c1b1', '#ece9e1', '#d6cdb9', '#dfd9cc', '#b9b1a2', '#e6e0d2', '#d2c7b2'];
const TOWN_UNIT = 9.4;

/** A shopping-street building: each long wall is a row of narrow stucco fronts with their own colour, height and cornice. */
function addTownFronts(w: BGeo, dw: BGeo, corners: Corner[], h: number, seed: number, paints: string[], isFront: (e: WallEdge) => boolean, detail: boolean, look: RawLook = {}): { walls: WallEdge[]; fronts: WallEdge[]; gH: number } {
  const wind = windingOf(corners), n = corners.length, walls: WallEdge[] = [], fronts: WallEdge[] = [];
  const gH = h > 7 ? 4.6 : Math.min(4.3, h * 0.74), floors = Math.max(1, Math.round((h - gH) / 4)), fH = Math.max(0.5, (h - gH) / floors);
  const trim = detailCtx(new THREE.Color('#e9dfca'), seed, 4), dark = new THREE.Color('#25282b');
  let u = 0;
  for (let i = 0; i < n; i++) {
    let a = corners[i], b = corners[(i + 1) % n];
    if (wind > 0) { const t = a; a = b; b = t; }
    const f = edgeOutward(a, b, 0, 0, -1);
    if (f.len < 0.05) continue;
    const e: WallEdge = { ox: a[0] + f.nx * 0.03, oz: a[1] + f.nz * 0.03, tx: f.tx, tz: f.tz, nx: f.nx, nz: f.nz, len: f.len, u0: u };
    walls.push(e);
    const front = f.len >= 5 && isFront(e);
    if (front) fronts.push(e);
    const units = front ? Math.max(1, Math.round(f.len / TOWN_UNIT)) : 1, step = f.len / units;
    for (let k = 0; k < units; k++) {
      const s0 = k * step, s1 = s0 + step, q = seed + i * 31 + k * 7;
      // Neighbours never share a colour: walk the palette in uneven steps.
      const seen = look.seen && look.c ? mappedColour(look.c, 0.82) : null;
      const col = seen ?? new THREE.Color(paints[(Math.floor(rand(seed * 0.7 + i) * paints.length) + k * 3 + Math.floor(rand(q) * 2)) % paints.length]);
      const ctx = wallCtx(col, seed, look.seen && look.mt === 1 ? FACADE_STYLES.BRICK : FACADE_STYLES.STUCCO, gH, fH, 2.9, e.tx, e.tz);
      ctx.aux = [-step, u + s0];
      ctx.kind = front ? 8 : 5;
      w.quad(wallPoint(e, s0, 0, 0), wallPoint(e, s1, 0, 0), wallPoint(e, s1, h, 0), wallPoint(e, s0, h, 0), e.nx, 0, e.nz, ctx);
      const top = h + (front ? 0.35 + rand(q * 1.3 + 2) * 1.5 : 0.5), paint = detailCtx(col, seed + k, 4);
      addWallBox(dw, e, s0, s1, h - 0.02, top, -0.35, 0, paint);
      if (!front) continue;
      if (rand(q * 2.1 + 5) < 0.55) {
        // A pent of clay tiles on a moulded band.
        const tile = roofCtx(new THREE.Color(rand(q * 3.3) < 0.7 ? '#a4583c' : '#b06d4c'), seed + k, 2), y0 = top - 0.3, y1 = top + 0.3, d = 0.75, l = Math.hypot(d + 0.35, 0.6), sy = (d + 0.35) / l, so = 0.6 / l;
        w.quad(wallPoint(e, s0 - 0.1, y0, d), wallPoint(e, s1 + 0.1, y0, d), wallPoint(e, s1 + 0.1, y1, -0.35), wallPoint(e, s0 - 0.1, y1, -0.35), e.nx * so, sy, e.nz * so, tile);
        w.quad(wallPoint(e, s0 - 0.1, y0 - 0.04, 0), wallPoint(e, s1 + 0.1, y0 - 0.04, 0), wallPoint(e, s1 + 0.1, y0 - 0.04, d), wallPoint(e, s0 - 0.1, y0 - 0.04, d), 0, -1, 0, trim);
        addWallBox(dw, e, s0, s1, top - 0.75, top - 0.42, 0, 0.16, trim);
      } else {
        addWallBox(dw, e, s0 - 0.06, s1 + 0.06, top, top + 0.24, -0.45, 0.3, trim);
        addWallBox(dw, e, s0, s1, top - 0.2, top, 0, 0.16, trim);
      }
      if (h > gH + 2.4 && rand(q * 1.9 + 3) < 0.6) addWallBox(dw, e, s0, s1, gH + 0.04, gH + 0.26, 0, 0.12, trim);
      if (!detail) continue;
      const bays = Math.max(1, Math.floor(step / 4.6 + 0.5)), bw = step / bays;
      if (look.awn === 'flat') {
        (e.shades ??= []).push({ start: s0 + 0.15, end: s1 - 0.15, depth: 2.1 });
        addWallBox(dw, e, s0 + 0.15, s1 - 0.15, gH * 0.76, gH * 0.76 + 0.24, 0, 2.1, detailCtx(dark, seed + k, 4));
      } else if (look.awn !== 'none' && (look.awn === 'cloth' || rand(q * 4.7 + 1) < 0.6)) {
        const cloth = detailCtx(rand(q * 5.9) < 0.7 ? dark : new THREE.Color(rand(q * 6.1) < 0.5 ? '#5d2f2a' : '#2f4a3f'), seed + k, 4);
        for (let j = 0; j < bays; j++) addAwning(dw, e, s0 + (j + 0.12) * bw, s0 + (j + 0.88) * bw, gH * 0.76, 0.75, 1.3, cloth);
      }
    }
    u += f.len;
  }
  return { walls, fronts, gH };
}

/** A sloped fabric awning with a hanging valance, closed sides and an underside. */
function addAwning(w: BGeo, e: WallEdge, s0: number, s1: number, yTop: number, drop: number, proj: number, ctx: BCtx): void {
  (e.shades ??= []).push({ start: s0, end: s1, depth: proj });
  const A = (s: number, y: number, d: number): BV => wallPoint(e, s, y, d, [s, d / proj]);
  const sl = Math.hypot(drop, proj) || 1;
  const ux = (e.nx * drop) / sl, uy = proj / sl, uz = (e.nz * drop) / sl;
  const yF = yTop - drop, val = 0.22;
  // top, underside, valance
  w.quad(A(s0, yTop, 0.04), A(s1, yTop, 0.04), A(s1, yF, proj), A(s0, yF, proj), ux, uy, uz, ctx);
  w.quad(A(s0, yTop - 0.03, 0.04), A(s1, yTop - 0.03, 0.04), A(s1, yF - 0.03, proj), A(s0, yF - 0.03, proj), -ux, -uy, -uz, ctx);
  w.quad(A(s0, yF - val, proj), A(s1, yF - val, proj), A(s1, yF, proj), A(s0, yF, proj), e.nx, 0, e.nz, ctx);
  // closed sides
  w.tri(A(s0, yTop, 0.04), A(s0, yF, proj), A(s0, yF - val, proj), -e.tx, 0, -e.tz, ctx);
  w.tri(A(s0, yTop, 0.04), A(s0, yF - val, proj), A(s0, yTop - 0.03, 0.04), -e.tx, 0, -e.tz, ctx);
  w.tri(A(s1, yTop, 0.04), A(s1, yF, proj), A(s1, yF - val, proj), e.tx, 0, e.tz, ctx);
  w.tri(A(s1, yTop, 0.04), A(s1, yF - val, proj), A(s1, yTop - 0.03, 0.04), e.tx, 0, e.tz, ctx);
}

/** New York-style iron fire escape: a stack of railed balconies joined by alternating stairs. */
function addFireEscape(w: BGeo, e: WallEdge, centre: number, levels: number[], fH: number, ctx: BCtx): void {
  const half = 1.55, d0 = 0.04, d1 = 1.02;
  for (let i = 0; i < levels.length; i++) {
    const y = levels[i];
    addWallBox(w, e, centre - half, centre + half, y - 0.06, y, d0, d1, ctx);
    addWallBox(w, e, centre - half, centre + half, y + 0.92, y + 0.97, d1 - 0.045, d1, ctx);
    addWallBox(w, e, centre - half, centre + half, y + 0.46, y + 0.49, d1 - 0.04, d1, ctx);
    addWallBox(w, e, centre - half, centre - half + 0.04, y + 0.92, y + 0.97, d0, d1, ctx);
    addWallBox(w, e, centre + half - 0.04, centre + half, y + 0.92, y + 0.97, d0, d1, ctx);
    // Balusters on the front rail.
    for (let b = 0; b <= 8; b++) {
      const s = centre - half + (b / 8) * half * 2 - 0.015;
      addWallBox(w, e, s, s + 0.03, y, y + 0.92, d1 - 0.04, d1 - 0.01, ctx);
    }
    // Stair down to the balcony below, alternating direction.
    if (i > 0) {
      const dir = i % 2 === 0 ? 1 : -1;
      const a = centre - dir * 1.15, b = centre + dir * 1.15;
      const ya = y - fH, yb = y;
      const sd0 = 0.3, sd1 = 0.72;
      const P = (s: number, yy: number, d: number) => wallPoint(e, s, yy, d);
      w.quad(P(a, ya, sd0), P(b, yb, sd0), P(b, yb, sd1), P(a, ya, sd1), 0, 1, 0, ctx);
      w.quad(P(a, ya - 0.14, sd0), P(b, yb - 0.14, sd0), P(b, yb - 0.14, sd1), P(a, ya - 0.14, sd1), 0, -1, 0, ctx);
      w.quad(P(a, ya - 0.14, sd1), P(b, yb - 0.14, sd1), P(b, yb, sd1), P(a, ya, sd1), e.nx, 0, e.nz, ctx);
      w.quad(P(a, ya - 0.14, sd0), P(b, yb - 0.14, sd0), P(b, yb, sd0), P(a, ya, sd0), -e.nx, 0, -e.nz, ctx);
    }
  }
}

/** Flat-roof parapet: outer face, coping, inner face and the recessed roof deck inside it. */
function addParapet(w: BGeo, corners: Corner[], y: number, height: number, thick: number, wallCol: THREE.Color, seed: number): void {
  const wind = windingOf(corners);
  const n = corners.length;
  const inner = insetCorners(corners, thick);
  const ctx = detailCtx(wallCol, seed, 4);
  const coping = detailCtx(wallCol.clone().multiplyScalar(1.08), seed, 4);
  for (let i = 0; i < n; i++) {
    const a = corners[i], b = corners[(i + 1) % n];
    const ai = inner[i], bi = inner[(i + 1) % n];
    const e = edgeOutward(a, b, 0, 0, wind);
    if (e.len < 0.05) continue;
    const o = 0.03;
    const ax = a[0] + e.nx * o, az = a[1] + e.nz * o, bx = b[0] + e.nx * o, bz = b[1] + e.nz * o;
    // outer face
    w.quad({ x: ax, y, z: az, u: 0, v: y }, { x: bx, y, z: bz, u: 0, v: y }, { x: bx, y: y + height, z: bz, u: 0, v: y + height }, { x: ax, y: y + height, z: az, u: 0, v: y + height }, e.nx, 0, e.nz, ctx);
    // coping
    w.quad({ x: ax, y: y + height, z: az, u: 0, v: y }, { x: bx, y: y + height, z: bz, u: 0, v: y }, { x: bi[0], y: y + height, z: bi[1], u: 0, v: y }, { x: ai[0], y: y + height, z: ai[1], u: 0, v: y }, 0, 1, 0, coping);
    // inner face (faces the roof)
    w.quad({ x: ai[0], y, z: ai[1], u: 0, v: y }, { x: bi[0], y, z: bi[1], u: 0, v: y }, { x: bi[0], y: y + height, z: bi[1], u: 0, v: y + height }, { x: ai[0], y: y + height, z: ai[1], u: 0, v: y + height }, -e.nx, 0, -e.nz, ctx);
  }
}

/** Flat deck over a footprint, leaving courtyards open. `under` turns it into the soffit of a raised block. */
function addRoofCap(w: BGeo, corners: Corner[], y: number, col: THREE.Color, seed: number, roofKind: number, courtyards: Corner[][] = [], under = false): void {
  const contour = corners.map((c) => new THREE.Vector2(c[0], c[1]));
  const holes = courtyards.map((h) => h.map((c) => new THREE.Vector2(c[0], c[1])));
  let faces: number[][] = [];
  try { faces = THREE.ShapeUtils.triangulateShape(contour, holes); } catch { faces = []; }
  if (!faces.length) for (let i = 1; i + 1 < corners.length; i++) faces.push([0, i, i + 1]);
  const ctx = roofCtx(col, seed, roofKind);
  const all = [contour, ...holes].flat();
  for (const f of faces) {
    const a = all[f[0]], b = all[f[1]], c = all[f[2]];
    w.tri({ x: a.x, y, z: a.y, u: 0, v: y }, { x: b.x, y, z: b.y, u: 0, v: y }, { x: c.x, y, z: c.y, u: 0, v: y }, 0, under ? -1 : 1, 0, ctx);
  }
}

/** Sloped roof shell (mansard / hip / gable approximation) from footprint at y0 to inset footprint at y1. */
function addHipRoof(w: BGeo, corners: Corner[], y0: number, y1: number, inset: number, col: THREE.Color, seed: number, roofKind: number): Corner[] {
  const top = insetCorners(corners, inset);
  const wind = windingOf(corners);
  const n = corners.length;
  const rise = y1 - y0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = corners[i], b = corners[j], a2 = top[i], b2 = top[j];
    const e = edgeOutward(a, b, 0, 0, wind);
    const slopeN = Math.hypot(rise, inset) || 1;
    const nx = (e.nx * rise) / slopeN, ny = inset / slopeN, nz = (e.nz * rise) / slopeN;
    const ctx = roofCtx(col, seed, roofKind);
    w.quad(
      { x: a[0], y: y0, z: a[1], u: 0, v: y0 },
      { x: b[0], y: y0, z: b[1], u: 0, v: y0 },
      { x: b2[0], y: y1, z: b2[1], u: 0, v: y1 },
      { x: a2[0], y: y1, z: a2[1], u: 0, v: y1 },
      nx, ny, nz, ctx,
    );
  }
  return top;
}

/** Thin projecting band around a footprint: front fascia + top ledge. */
function addCornice(w: BGeo, corners: Corner[], y: number, out: number, thick: number, col: THREE.Color, seed: number, roofKind = 0): void {
  const wind = windingOf(corners);
  const n = corners.length;
  const ctx = roofCtx(col, seed, roofKind);
  for (let i = 0; i < n; i++) {
    const a = corners[i], b = corners[(i + 1) % n];
    const e = edgeOutward(a, b, 0, 0, wind);
    if (e.len < 0.1) continue;
    const ax = a[0] + e.nx * out, az = a[1] + e.nz * out;
    const bx = b[0] + e.nx * out, bz = b[1] + e.nz * out;
    // fascia
    w.quad(
      { x: a[0], y: y - thick, z: a[1], u: 0, v: y - thick },
      { x: b[0], y: y - thick, z: b[1], u: 0, v: y - thick },
      { x: bx, y: y, z: bz, u: 0, v: y },
      { x: ax, y: y, z: az, u: 0, v: y },
      e.nx, 0, e.nz, ctx,
    );
    // top ledge
    w.quad(
      { x: ax, y, z: az, u: 0, v: y },
      { x: bx, y, z: bz, u: 0, v: y },
      { x: b[0], y, z: b[1], u: 0, v: y },
      { x: a[0], y, z: a[1], u: 0, v: y },
      0, 1, 0, ctx,
    );
  }
}

function addRoofBox(w: BGeo, cx: number, cz: number, sx: number, sz: number, y0: number, y1: number, col: THREE.Color, seed: number, roofKind = 0, rot = 0, ctxOverride?: BCtx): void {
  const hw = sx / 2, hd = sz / 2;
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const corners: Corner[] = [
    [cx + (-hw * cs + hd * sn), cz + (-hw * sn - hd * cs)],
    [cx + (hw * cs + hd * sn), cz + (hw * sn - hd * cs)],
    [cx + (hw * cs - hd * sn), cz + (hw * sn + hd * cs)],
    [cx + (-hw * cs - hd * sn), cz + (-hw * sn + hd * cs)],
  ];
  const ctx = ctxOverride ?? roofCtx(col, seed, roofKind);
  const [ccx, ccz] = [cx, cz];
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    const e = edgeOutward(a, b, ccx, ccz);
    w.quad(
      { x: a[0], y: y0, z: a[1], u: 0, v: y0 }, { x: b[0], y: y0, z: b[1], u: 0, v: y0 },
      { x: b[0], y: y1, z: b[1], u: 0, v: y1 }, { x: a[0], y: y1, z: a[1], u: 0, v: y1 },
      e.nx, 0, e.nz, ctx,
    );
  }
  w.quad(
    { x: corners[0][0], y: y1, z: corners[0][1], u: 0, v: y1 }, { x: corners[1][0], y: y1, z: corners[1][1], u: 0, v: y1 },
    { x: corners[2][0], y: y1, z: corners[2][1], u: 0, v: y1 }, { x: corners[3][0], y: y1, z: corners[3][1], u: 0, v: y1 },
    0, 1, 0, ctx,
  );
}

/** Roofing over measured wings: intersecting hipped or gabled roofs with overhanging eaves, fascia and soffit. */
function addWingRoof(w: BGeo, wings: number[], eave: number, hipped: boolean, col: THREE.Color, kind: number, seed: number, wall: BCtx, trim: BCtx): number {
  let bottom = eave;
  const cos = Math.cos(wings[0]), sin = Math.sin(wings[0]);
  const over = 0.55, fascia = 0.2;
  for (let k = 1; k + 4 < wings.length; k += 5) {
    const [cx, cz, lx, lz, rise] = wings.slice(k, k + 5);
    // Local frame: u along the ridge, v across it.
    const turned = lz > lx, half = (turned ? lz : lx) / 2, hw = (turned ? lx : lz) / 2;
    const ux = turned ? -sin : cos, uz = turned ? cos : sin, vx = -uz, vz = ux;
    const slope = rise / hw, a = half + over, b = hw + over, y0 = eave - slope * over, y1 = eave + rise;
    bottom = Math.min(bottom, y0 - fascia);
    const ridge = hipped ? Math.max(0, half - hw) : a;
    const at = (u: number, v: number, y: number): BV => ({ x: cx + ux * u + vx * v, y, z: cz + uz * u + vz * v, u, v: y });
    const ctx = roofCtx(col, seed, kind), l = Math.hypot(1, slope);
    for (const s of [1, -1]) {
      const n = [vx * s * slope / l, 1 / l, vz * s * slope / l] as const;
      w.quad(at(-a, b * s, y0), at(a, b * s, y0), at(ridge, 0, y1), at(-ridge, 0, y1), n[0], n[1], n[2], ctx);
      if (hipped) w.tri(at(a * s, -b, y0), at(a * s, b, y0), at(ridge * s, 0, y1), ux * s * slope / l, 1 / l, uz * s * slope / l, ctx);
      else w.tri({ ...at(half * s, -hw, eave), u: -hw }, { ...at(half * s, hw, eave), u: hw }, { ...at(half * s, 0, y1), u: 0 }, ux * s, 0, uz * s, { ...wall, gH: 0, tx: vx, tz: vz, bay: 40 });
      w.quad(at(-a, b * s, y0 - fascia), at(a, b * s, y0 - fascia), at(a, b * s, y0), at(-a, b * s, y0), vx * s, 0, vz * s, trim);
      if (hipped) w.quad(at(a * s, -b, y0 - fascia), at(a * s, b, y0 - fascia), at(a * s, b, y0), at(a * s, -b, y0), ux * s, 0, uz * s, trim);
      else for (const t of [1, -1]) w.quad(at(a * s, b * t, y0 - fascia), at(a * s, 0, y1 - fascia), at(a * s, 0, y1), at(a * s, b * t, y0), ux * s, 0, uz * s, trim);
    }
    w.quad(at(-a, -b, y0 - fascia), at(a, -b, y0 - fascia), at(a, b, y0 - fascia), at(-a, b, y0 - fascia), 0, -1, 0, trim);
  }
  return bottom;
}

/** Shingle, metal or clay tile, judged from the colour the roof has in the photograph. */
function roofingFor(c: THREE.Color): number {
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  if (hsl.s > 0.24 && hsl.h < 0.1) return 2;
  return hsl.l > 0.5 ? 1 : 3;
}

/** The shape of a mapped roof between the eaves (y0) and the ridge or tip (y1). Flat roofs are handled by addRoofCap. */
function addMappedRoof(w: BGeo, corners: Corner[], y0: number, y1: number, shape: string, col: THREE.Color, wall: BCtx, seed: number, look: RawLook = {}): void {
  const rise = y1 - y0;
  const [cx, cz] = centroidOf(corners);
  const n = corners.length;
  if (shape === 'hipped' || shape === 'mansard') {
    let minD = Infinity;
    const wind = windingOf(corners);
    for (let i = 0; i < n; i++) {
      const e = edgeOutward(corners[i], corners[(i + 1) % n], 0, 0, wind);
      if (e.len > 2) minD = Math.min(minD, Math.abs((cx - corners[i][0]) * e.nx + (cz - corners[i][1]) * e.nz));
    }
    const inset = Math.max(0.3, Math.min(Number.isFinite(minD) ? minD * 0.92 : 2, shape === 'mansard' ? Math.max(0.6, rise * 0.45) : 99));
    const top = addHipRoof(w, corners, y0, y1, inset, col, seed, 3);
    addRoofCap(w, top, y1, col.clone().multiplyScalar(0.9), seed, 3);
    return;
  }
  if (shape === 'pyramidal' || shape === 'cone' || shape === 'dome') {
    const ctx = roofCtx(col, seed, 1);
    const steps = shape === 'dome' ? 7 : 1;
    const ring = (k: number) => {
      const a = (k / steps) * Math.PI / 2, r = shape === 'dome' ? Math.cos(a) : 1 - k / steps, y = y0 + rise * (shape === 'dome' ? Math.sin(a) : k / steps);
      return corners.map((c): BV => ({ x: cx + (c[0] - cx) * r, y, z: cz + (c[1] - cz) * r, u: 0, v: y }));
    };
    for (let k = 0; k < steps; k++) {
      const lo = ring(k), hi = ring(k + 1);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const mx = (lo[i].x + lo[j].x) / 2 - cx, mz = (lo[i].z + lo[j].z) / 2 - cz, r = Math.hypot(mx, mz) || 1;
        const run = r - Math.hypot((hi[i].x + hi[j].x) / 2 - cx, (hi[i].z + hi[j].z) / 2 - cz), up = hi[i].y - lo[i].y, l = Math.hypot(run, up) || 1;
        w.quad(lo[i], lo[j], hi[j], hi[i], (mx / r) * (up / l), run / l, (mz / r) * (up / l), ctx);
      }
    }
    return;
  }
  // Gabled, round and lean-to roofs: a height profile across the building, straight along its longest wall.
  let best = 0, ax = 1, az = 0;
  for (let i = 0; i < n; i++) {
    const a = corners[i], b = corners[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l > best) { best = l; ax = (b[0] - a[0]) / l; az = (b[1] - a[1]) / l; }
  }
  if (look.rd != null) { ax = Math.cos(look.rd * Math.PI / 180); az = Math.sin(look.rd * Math.PI / 180); }
  else if (look.ra) [ax, az] = [-az, ax];
  const across = (c: Corner) => (c[0] - cx) * -az + (c[1] - cz) * ax;
  let lo = Infinity, hi = -Infinity;
  for (const c of corners) { lo = Math.min(lo, across(c)); hi = Math.max(hi, across(c)); }
  const span = Math.max(0.5, hi - lo);
  const profile = (t: number) => y0 + rise * (shape === 'skillion' ? t : shape === 'round' ? Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)) : 1 - Math.abs(2 * t - 1));
  const cuts = shape === 'skillion' ? [0, 1] : shape === 'round' ? [0, 0.07, 0.2, 0.35, 0.5, 0.65, 0.8, 0.93, 1] : [0, 0.5, 1];
  const ctx = roofCtx(col, seed, 3);
  const clip = (ring: Corner[], at: number, keep: 1 | -1): Corner[] => {
    const out: Corner[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], da = (across(a) - at) * keep, db = (across(b) - at) * keep;
      if (da >= 0) out.push(a);
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    return out;
  };
  const wind = windingOf(corners);
  for (let k = 0; k + 1 < cuts.length; k++) {
    const t0 = cuts[k], t1 = cuts[k + 1];
    const piece = clip(clip(corners, lo + span * t0, 1), lo + span * t1, -1);
    if (piece.length < 3) continue;
    const slope = (profile(t1) - profile(t0)) / (span * (t1 - t0)), l = Math.hypot(1, slope);
    const at = (c: Corner): BV => { const y = profile(t0) + slope * (across(c) - lo - span * t0); return { x: c[0], y, z: c[1], u: c[0] * ax + c[1] * az, v: y }; };
    // Leaning tower faces are mapped as very steep roofs: they are facades, not roofing.
    const face = Math.abs(slope) > 1.8 ? { ...wall, tx: ax, tz: az } : ctx;
    let faces: number[][] = [];
    try { faces = THREE.ShapeUtils.triangulateShape(piece.map((c) => new THREE.Vector2(c[0], c[1])), []); } catch { /* degenerate sliver */ }
    for (const f of faces) w.tri(at(piece[f[0]]), at(piece[f[1]]), at(piece[f[2]]), (az * slope) / l, 1 / l, (-ax * slope) / l, face);
    // Close the gable ends below the slope.
    for (let i = 0; i < piece.length; i++) {
      const a = piece[i], b = piece[(i + 1) % piece.length], e = edgeOutward(a, b, 0, 0, wind);
      const onCut = (t: number) => t > 0 && t < 1 && Math.abs(across(a) - lo - span * t) < 0.02 && Math.abs(across(b) - lo - span * t) < 0.02;
      if (e.len < 0.05 || onCut(t0) || onCut(t1)) continue;
      // Window coordinates run along this wall, not along the ridge.
      const along = (c: Corner): BV => ({ ...at(c), u: c[0] * e.tx + c[1] * e.tz });
      const ta = along(a), tb = along(b);
      if (ta.y - y0 < 0.03 && tb.y - y0 < 0.03) continue;
      w.quad({ ...ta, y: y0, v: y0 }, { ...tb, y: y0, v: y0 }, tb, ta, e.nx, 0, e.nz, { ...wall, tx: e.tx, tz: e.tz });
    }
  }
}

/** A mapped colour softened to sit in the scene's light: no pure white, black or neon walls. */
/** `palest` is higher for walls checked on the street: cream and white stucco would otherwise come out grey. */
function mappedColour(hex: string, palest = 0.62): THREE.Color {
  const c = C('#' + hex), hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return c.setHSL(hsl.h, Math.min(0.62, hsl.s * 0.85), clamp(hsl.l, 0.05, palest));
}

/** Cylindrical rooftop water tank / vent stack. */
function addDrum(w: BGeo, cx: number, cz: number, radius: number, y0: number, y1: number, col: THREE.Color, seed: number, sides = 10, coneH = 0): void {
  const ctx = roofCtx(col, seed, 0);
  const ring: Corner[] = [];
  const topRing: Corner[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    ring.push([cx + Math.cos(a) * radius, cz + Math.sin(a) * radius]);
    topRing.push([cx + Math.cos(a) * radius * 0.9, cz + Math.sin(a) * radius * 0.9]);
  }
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const a = ring[i], b = ring[j];
    const nx = (Math.cos((i + 0.5) / sides * Math.PI * 2)), nz = Math.sin((i + 0.5) / sides * Math.PI * 2);
    w.quad(
      { x: a[0], y: y0, z: a[1], u: 0, v: y0 }, { x: b[0], y: y0, z: b[1], u: 0, v: y0 },
      { x: b[0], y: y1, z: b[1], u: 0, v: y1 }, { x: a[0], y: y1, z: a[1], u: 0, v: y1 },
      nx, 0, nz, ctx,
    );
  }
  if (coneH > 0.05) {
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const a = ring[i], b = ring[j];
      const nx = Math.cos((i + 0.5) / sides * Math.PI * 2), nz = Math.sin((i + 0.5) / sides * Math.PI * 2);
      w.tri({ x: a[0], y: y1, z: a[1], u: 0, v: y1 }, { x: b[0], y: y1, z: b[1], u: 0, v: y1 }, { x: cx, y: y1 + coneH, z: cz, u: 0, v: y1 + coneH }, nx * 0.6, 0.8, nz * 0.6, ctx);
    }
  } else {
    w.quad({ x: ring[0][0], y: y1, z: ring[0][1], u: 0, v: y1 }, { x: ring[1][0], y: y1, z: ring[1][1], u: 0, v: y1 },
      { x: ring[2][0], y: y1, z: ring[2][1], u: 0, v: y1 }, { x: ring[3][0], y: y1, z: ring[3][1], u: 0, v: y1 }, 0, 1, 0, ctx);
  }
}

/* ================================================================ Road surface shader ================================================================ */

const ROAD_FRAG_MAP = /* glsl */`
  // Cross-fade two orientations of the aggregate tile along the macro noise: no visible repeat down a long avenue.
  float wdSwap = smoothstep(0.42, 0.58, texture2D(uDetail, vWPosR.zx / 19.0 + 0.13).r);
  diffuseColor *= mix(texture2D(map, vMapUv), texture2D(map, vMapUv.yx * 0.87 + 0.37), wdSwap);
`;

/** Pavement style and texture repeat (per 4.2 m of UV) by city. */
function cityPaving(P: ProcTextureSet, id: string): { set: PBRSet; repeat: number } {
  if (id === 'tokyo' || id === 'singapore') return { set: P.walkPavers, repeat: 0.9 };
  if (id === 'rome') return { set: P.cobble, repeat: 1.9 };
  return { set: id === 'paris' || id === 'london' ? P.walkSlabs : P.walkConcrete, repeat: 1 };
}

/** Lawn and meadow shading: blade-scale tile broken up by world-space growth, wear and clover patches. */
function hookTurf(mat: THREE.MeshStandardMaterial, detail: THREE.Texture, base: string, byKind: boolean, paving: { set: PBRSet; repeat: number }, snow: { value: number }): void {
  const tint = { value: new THREE.Color(base) };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = { value: detail };
    shader.uniforms.uTurf = tint;
    shader.uniforms.uLying = snow;
    shader.uniforms.uPaving = { value: paving.set.map };
    shader.uniforms.uPavingRep = { value: paving.repeat };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPosT;\nvarying float vTurf;${byKind ? '\nattribute float aKind;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWPosT = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvTurf = ${byKind ? 'abs(aKind - 5.0) < 0.5 ? -1.0 : abs(aKind - 7.0) < 0.5 ? 0.0 : 1.0' : '1.0'};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPosT;\nvarying float vTurf;\nuniform sampler2D uDetail;\nuniform sampler2D uPaving;\nuniform float uPavingRep;\nuniform float uLying;\nuniform vec3 uTurf;')
      .replace('#include <map_fragment>', /* glsl */`
  vec2 wdP = vWPosT.xz;
  float wdA = texture2D(uDetail, wdP / 43.0).r, wdB = texture2D(uDetail, wdP.yx / 11.0 + 0.3).r, wdC = texture2D(uDetail, wdP / 3.1).r;
  vec3 wdTile = mix(texture2D(map, vMapUv).rgb, texture2D(map, vMapUv.yx * 0.71 + 0.4).rgb, smoothstep(0.42, 0.58, wdB));
  vec3 wdLawn = wdTile * uTurf * (0.72 + 0.56 * wdA) * (0.80 + 0.40 * wdC);
  // Dry, sunny patches lean yellow; damp hollows stay deep green.
  wdLawn *= mix(vec3(0.90, 1.0, 0.88), vec3(1.22, 1.03, 0.92), smoothstep(0.36, 0.68, wdB * 0.6 + wdA * 0.4));
  vec3 wdBare = texture2D(uPaving, wdP / 4.2 * uPavingRep).rgb * 2.1 * (0.86 + 0.28 * wdB);
  if (vTurf < -0.5) {
    // Sand: wind ripples, trodden hollows and grain.
    float wdRip = sin(dot(wdP, vec2(5.1, 2.3)) + 5.0 * wdB + 9.0 * wdC);
    wdBare = vec3(0.70) * (0.80 + 0.30 * wdC + 0.16 * wdA) * (1.0 + 0.035 * wdRip) * (0.95 + 0.10 * texture2D(uDetail, wdP / 0.7).a);
  }
  diffuseColor.rgb *= mix(wdBare, wdLawn, max(vTurf, 0.0));`)
      // Lying snow: nearly complete cover with the odd tuft showing through where it blew thin.
      .replace('#include <color_fragment>', `#include <color_fragment>
  float wdLie = uLying * (0.55 + 0.45 * smoothstep(0.18, 0.5, wdB * 0.6 + wdC * 0.4));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.84, 0.89) * (0.9 + 0.2 * wdA), wdLie);`)
      .replace('#include <normal_fragment_maps>', `vec3 wdFlat = normal;\n#include <normal_fragment_maps>\nnormal = normalize(mix(wdFlat, normal, max(vTurf, 0.0)));`);
  };
  mat.customProgramCacheKey = () => `worlddrive-turf3-${byKind}`;
}

const ROAD_FRAG_COLOR = /* glsl */`
  // Macro detail in world space: tonal patches, sealed cracks and rectangular utility-cut repairs.
  vec2 wdW = vWPosR.xz;
  vec4 wdD1 = texture2D(uDetail, wdW / 31.0);
  vec4 wdD2 = texture2D(uDetail, wdW.yx / 7.3 + 0.37);
  float wdMacro = wdD1.r * 0.65 + wdD2.r * 0.35;
  float wdCrack = max(wdD1.g, wdD2.g * 0.2);
  // Road-space structure: polished wheel paths, an oil band down each lane, dusty gutters.
  float wdRw = max(vRoad.z, 3.0);
  float wdLc = (fract(vRoad.y) - .5) * vRoad.w;
  // Squaring explicitly avoids undefined GLSL pow() for negative bases.
  float wdTyre = (abs(wdLc) - .82) / .26;
  float wdTrack = exp(-wdTyre * wdTyre);
  float wdOil = exp(-6.25 * wdLc * wdLc);
  float wdEdge = smoothstep(wdRw * 0.5 - 0.6, wdRw * 0.5 - 0.05, abs(vRoad.x));
  diffuseColor.rgb *= mix(0.84, 1.14, wdMacro);
  diffuseColor.rgb *= 1.0 - 0.23 * wdTrack * (0.55 + 0.45 * wdD2.r);
  diffuseColor.rgb *= 1.0 - 0.14 * wdOil * wdD1.r;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.72, wdD1.b * 0.7);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.62, wdCrack * 0.34);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.34, 0.31) * (0.55 + 0.45 * wdD2.a), wdEdge * 0.3);
  // Longitudinal resurfacing seams and tar seals beside the gutter.
  float wdAcross = abs(vRoad.x) - wdRw * 0.5;
  float wdFeather = max(0.009, fwidth(wdAcross));
  float wdSeal = abs(wdAcross + 0.38 + (wdD2.r - .5) * .085);
  float wdJointMask = (1.0 - smoothstep(.012, .024 + wdFeather, wdSeal))
    * (1.0 - smoothstep(.045, .22, wdFeather));
  diffuseColor.rgb *= 1.0 - wdJointMask * .3 * smoothstep(.36, .63, wdD1.r);
  diffuseColor.rgb *= 1.0 - smoothstep(-.16, .0, wdAcross) * .10;
  // Irregular repairs with darker bitumen at the cut edges.
  float wdRepair = wdD1.r * .7 + wdD2.r * .3;
  float wdPatch = smoothstep(.635, .655, wdRepair) * uPatched;
  diffuseColor.rgb *= mix(vec3(1.), vec3(.63,.65,.69), wdPatch);
  diffuseColor.rgb *= 1.0 - .28 * wdPatch * (1.0 - smoothstep(.655, .68, wdRepair));
  // Wet road: porous asphalt darkens, and standing water pools in the low spots.
  float wdPuddle = smoothstep(0.5, 0.64, wdD1.r + (wdD2.r - 0.5) * 0.35) * uWet;
  diffuseColor.rgb *= mix(1.0, 0.62, uWet * 0.8);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.55, wdPuddle);
`;

const ROAD_FRAG_ROUGH = /* glsl */`
  roughnessFactor = clamp(roughnessFactor * (1.0 - 0.19 * wdTrack) + wdCrack * 0.05, 0.04, 1.0);
  roughnessFactor = mix(roughnessFactor, 0.035, wdPuddle);
`;

const ROAD_FRAG_NORMAL = /* glsl */`
  normal = normalize(mix(normal, nonPerturbedNormal, wdPuddle * 0.96));
`;

/* ================================================================ CityScene ================================================================ */

const CITY_SEEDS: Record<string, number> = {
  'new-york': 101, paris: 202, london: 303, tokyo: 404, sydney: 505, rio: 606,
  reykjavik: 707, 'cape-town': 808, rome: 909, singapore: 1010,
};
function citySeed(id: string): number {
  if (CITY_SEEDS[id] !== undefined) return CITY_SEEDS[id];
  let h = 17;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 9973;
}

export class CityScene {
  readonly group = new THREE.Group();
  lamps: { x: number; y: number; angle: number }[] = [];
  readonly groundMat: THREE.MeshStandardMaterial;
  readonly roadMat: THREE.MeshStandardMaterial;
  buildingMat!: THREE.MeshStandardMaterial;
  readonly waterMat: THREE.MeshPhysicalMaterial;
  readonly treeMat: THREE.MeshStandardMaterial;
  readonly arch: CityArchStyle;
  readonly playRadius: number;
  readonly seed: number;
  readonly pedestrians: PedestrianSystem;
  /** Sea, surf and beach life (see waterfront.ts). */
  waterfront: Waterfront | null = null;
  lampReach = 2.0;

  private readonly world: CityWorld;
  private readonly pbr: ProcTextureSet;
  private readonly detail: 'high' | 'medium' | 'low';

  private readonly aerialMat: THREE.MeshStandardMaterial | null = null;
  private readonly groundStream: GroundStream | null = null;
  private readonly outerLandMat: THREE.MeshStandardMaterial;
  private readonly parkMat: THREE.MeshStandardMaterial;
  private readonly parkPathMat: THREE.MeshStandardMaterial;
  private extraTrees: number[] = [];
  private streetTrees: number[] = [];
  private avenueTrees = new Set<number>();
  private readonly beltTreeCount = 900;
  private readonly sidewalkMat: THREE.MeshStandardMaterial;
  private readonly curbMat: THREE.MeshStandardMaterial;
  private readonly cobbleMat: THREE.MeshStandardMaterial;
  private readonly areaMat: THREE.MeshStandardMaterial;
  private readonly markingMat: THREE.MeshStandardMaterial;
  private markingYellowMat: THREE.MeshStandardMaterial | null = null;
  private skylineMat!: THREE.MeshStandardMaterial;
  private readonly roadMesh: THREE.Mesh | null;
  private readonly cobbleMesh: THREE.Mesh | null;
  private readonly sidewalkMesh: THREE.Mesh;
  private readonly curbMesh: THREE.Mesh;
  private readonly areaMesh: THREE.Mesh | null;
  private readonly waterMesh: THREE.Mesh;
  private readonly markingMesh: THREE.Mesh | null;
  private skylineMesh: THREE.Mesh | null = null;

  private readonly roadKinds: Uint8Array;
  private readonly areaKinds: Uint8Array;
  private readonly waterKinds: Uint8Array;
  private readonly treeBatches: {
    mesh: THREE.InstancedMesh;
    transforms: Float32Array;
    indices: Int32Array;
    dirty: boolean;
    /** Squared camera-distance band this level of detail covers. */
    minD2: number;
    maxD2: number;
  }[] = [];
  private readonly treeBounds = new THREE.Sphere();
  private readonly treeView = new THREE.Frustum();
  private readonly treeFocus = new THREE.Vector2(Infinity, Infinity);
  private readonly treeCrownMats: THREE.MeshStandardMaterial[] = [];
  private readonly treeSnowUniform = { value: 0 };
  private readonly windTime = { value: 0 };
  /** The car as the camera sees it, for thinning leaves in front of it. */
  readonly heroView = { value: new THREE.Vector3() };
  /** Posts that are on their way down. */
  private readonly falling: { meshes: THREE.InstancedMesh[]; index: number; from: THREE.Matrix4; axis: THREE.Vector3; angle: number; speed: number }[] = [];
  private readonly treeIsPalm: boolean;
  private lampPoleMesh: THREE.InstancedMesh | null = null;
  private lampHeadMesh: THREE.InstancedMesh | null = null;
  private lampPoolMesh: THREE.InstancedMesh | null = null;
  private lampHeadMat: THREE.MeshBasicMaterial | null = null;
  private lampPoolMat: THREE.MeshBasicMaterial | null = null;
  private lampPoleMat: THREE.MeshStandardMaterial | null = null;
  private readonly waterNormal: THREE.DataTexture;
  private readonly groundTextures: { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture };
  private walkTextures: { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture } | null = null;
  private readonly roadUniforms = { uDetail: { value: null as THREE.Texture | null }, uWet: { value: 0 }, uPatched: { value: 1 } };
  readonly lampUniforms = {
    uLampMap: { value: null as THREE.Texture | null },
    uLampSpan: { value: 4000 },
    uLampOn: { value: 0 },
    uLampColor: { value: new THREE.Color(4.4, 3.1, 1.75) },
  };

  private readonly buildingUniforms = {
    uNight: { value: 0 },
    uLate: { value: 0 },
    uFresh: { value: 0 },
    uSnow: { value: 0 },
    uWinGlow: { value: 1 },
    uBump: { value: 1.15 },
    uShopA: { value: new THREE.Color('#8f2f25') },
    uShopB: { value: new THREE.Color('#1f4e4b') },
    uShopC: { value: new THREE.Color('#b37b26') },
    uShopD: { value: new THREE.Color('#2e3f5c') },
    uShopAtlas: { value: null as THREE.Texture | null },
    uShopGrid: { value: new THREE.Vector2(SHOP_ATLAS_COLS, SHOP_ATLAS_ROWS) },
    uShopSpan: { value: 1 },
    uCanyon: { value: new THREE.Color(0.2, 0.19, 0.18) },
    uCanyonAmt: { value: 0.85 },
    /** Lowest roofline and spread (metres) of the frontages mirrored in glass. */
    uCanyonRoof: { value: new THREE.Vector2(14, 14) },
  };
  /** Buildings and frontages modelled in Blender, where this place has them. */
  private readonly modelled: BlenderPlace | null;
  private readonly skylineUniforms = { uNight: { value: 0 }, uWinGlow: { value: 1 } };
  private shopAtlas: THREE.Texture | null = null;
  private realSigns: ShopSignAtlas['cells'] = new Map();
  private surveySigns: SurveySigns | null = null;
  /** Building blocks of the city: the shell is always drawn, the fine detail only near the camera. */
  private readonly buildingChunks: { x: number; z: number; detail: THREE.Mesh }[] = [];
  /** Distance in metres up to which facade detail is drawn. The renderer lowers it when it steps down a quality tier. */
  detailRange = 420;

  /** Hand-modelled landmark layer (see src/game/landmarks). */
  landmarkBatch: LandmarkBatch | null = null;
  resolvedLandmarks: ResolvedLandmark[] = [];
  streetFurniture: THREE.Group | null = null;
  /** Live traffic-signal controller for the street-furniture layer (null until built). */
  signals: SignalController | null = null;
  private landmarkZones: { x: number; y: number; rx: number; ry: number; onlyLandmark: boolean }[] = [];

  private lookKey = '';
  private currentColors: LookColors | null = null;
  private time = 0;

  /** Photographed ground, real coast and surveyed trees replace the invented surroundings of the other cities. */
  private readonly surveyed: boolean;

  constructor(world: CityWorld, opts: { detail?: 'high' | 'medium' | 'low' } = {}) {
    this.world = world;
    const aerial = getAerialGround(world.raw.id);
    if (aerial) aerial.tint = world.raw.ground?.tint;
    this.surveyed = aerial !== null;
    this.buildingUniforms.uFresh.value = aerial ? 1 : 0;
    this.roadUniforms.uPatched.value = aerial ? 0.35 : 1;
    this.detail = opts.detail ?? 'high';
    this.pbr = getProcTextures();
    this.arch = getCityArch(world.raw.id);
    this.seed = citySeed(world.raw.id);
    this.playRadius = world.playRadius;
    this.group.name = 'city';
    this.modelled = getBlenderPlace(world.raw.id);
    if (this.modelled) {
      this.group.add(this.modelled.group);
      for (const s of this.modelled.solids) world.solids.add({ ...s });
      this.modelled.onSolid = (s) => world.solids.add({ ...s });
    }
    if (['new-york', 'tokyo', 'singapore', 'sydney'].includes(this.arch.id)) this.buildingUniforms.uCanyonRoof.value.set(26, 48);
    {
      const signs = this.arch.shopSigns;
      const keys = ['uShopA', 'uShopB', 'uShopC', 'uShopD'] as const;
      keys.forEach((k, i) => this.buildingUniforms[k].value.set(signs[i % Math.max(1, signs.length)] || '#5b5b5b'));
      const atlas = makeShopSignAtlas(this.arch, this.commonBusinesses());
      if (atlas) {
        this.shopAtlas = atlas.texture;
        this.realSigns = atlas.cells;
        this.buildingUniforms.uShopAtlas.value = atlas.texture;
        this.buildingUniforms.uShopSpan.value = atlas.span;
      } else {
        const blank = new THREE.DataTexture(new Uint8Array([200, 190, 170, 255]), 1, 1, THREE.RGBAFormat);
        blank.colorSpace = THREE.SRGBColorSpace;
        blank.needsUpdate = true;
        this.shopAtlas = blank;
        this.buildingUniforms.uShopAtlas.value = blank;
      }
    }
    // Resolve curated landmark anchors first so conflicting generic footprints can be skipped in buildBuildings().
    this.resolvedLandmarks = resolveCityLandmarks(world);
    // When the landmark already owns a named OSM footprint (k=1) at its anchor, restrict the clear zone to landmark-tagged
    // footprints so we replace the landmark without carving out its innocent neighbours. A couple of large stations need
    // the full ellipse cleared because annexes belonging to them are untagged in OSM.
    const FULL_CLEAR = new Set(['tokyo-station', 'kabukiza', 'bo-kaap', 'london-eye']);
    for (const r of this.resolvedLandmarks) {
      const c = r.def.clear;
      let rx = 0, ry = 0;
      if (typeof c === 'number' && c > 0) { rx = c; ry = c; }
      else if (Array.isArray(c) && c[0] > 0 && c[1] > 0) { rx = c[0]; ry = c[1]; }
      if (rx <= 0) continue;
      let hasLandmarkFootprint = false;
      if (!FULL_CLEAR.has(r.def.id)) {
        for (const b of world.buildings) {
          if (!b.landmark) continue;
          const ex = (b.cx - r.x) / rx, ey = (b.cy - r.y) / ry;
          if (ex * ex + ey * ey <= 1 || pointInPoly(r.x, r.y, b.pts)) { hasLandmarkFootprint = true; break; }
        }
      }
      this.landmarkZones.push({ x: r.x, y: r.y, rx, ry, onlyLandmark: hasLandmarkFootprint });
    }

    const P = this.pbr;

    /* ------------------------------ Ground plane ------------------------------ */
    {
      // Forecourts and corners between the kerb-side pavement and the facades carry the same paving as the street.
      const paved = getSurface('walk_slabs') ? cityPaving(P, this.arch.id) : null;
      const tex = cloneSet(paved?.set ?? P.concrete);
      if (paved) for (const t of [tex.map, tex.normalMap, tex.roughnessMap]) t.repeat.set(paved.repeat, paved.repeat);
      this.groundTextures = tex;
      this.groundMat = new THREE.MeshStandardMaterial({
        color: '#77736b', map: tex.map, normalMap: tex.normalMap, roughnessMap: tex.roughnessMap,
        roughness: 1, metalness: 0, envMapIntensity: 0.3,
      });
      const geo = new THREE.PlaneGeometry(15000, 15000, 1, 1);
      geo.rotateX(-Math.PI / 2);
      setWorldUV(geo, paved ? 4.2 : 7.5);
      if (aerial) {
        const tiles = world.raw.ground?.tiles;
        if (tiles && this.detail !== 'low') this.groundStream = new GroundStream(world.raw.id, aerial.nearHalf, tiles);
        this.aerialMat = makeAerialMaterial(aerial, P.asphaltDetail, this.lampUniforms, this.roadUniforms.uWet, this.groundStream);
      }
      const ground = new THREE.Mesh(geo, this.aerialMat ?? this.groundMat);
      ground.position.y = -0.02;
      ground.receiveShadow = true;
      ground.name = 'ground';
      this.group.add(ground);
    }

    /* ------------------------------ Outer land + boundary river ------------------------------ */
    {
      this.outerLandMat = new THREE.MeshStandardMaterial({
        map: P.field.map, normalMap: P.field.normalMap, roughnessMap: P.field.roughnessMap,
        roughness: 1, metalness: 0, color: '#ffffff', envMapIntensity: 0.3,
      });
      // The field texture tiles across ~200 m, so its aggregate-scale normal map must be dialled right down.
      this.outerLandMat.normalScale.set(0.05, 0.05);
      const outerGeo = makeWorldRingGeometry(this.playRadius + world.waterRingWidth, 7200, -0.012, 256, 3, 190);
      const outer = new THREE.Mesh(outerGeo, this.outerLandMat);
      outer.name = 'outer-land';
      outer.receiveShadow = false;
      if (!aerial) this.group.add(outer);
    }

    /* ------------------------------ Green belt park, paths & riverbank ------------------------------ */
    {
      // The green belt starts just outside the local outermost real geometry in every direction, so a street
      // that ends at the data edge opens directly onto meadow rather than a flat concrete void.
      const PN = 360;
      const prof = new Float32Array(PN);
      const feed = (pts: number[]) => {
        for (let i = 0; i + 1 < pts.length; i += 2) {
          const x = pts[i], y = pts[i + 1], r = Math.hypot(x, y);
          if (r > world.contentRadius + 4) continue;
          const idx = Math.floor(((Math.atan2(y, x) + Math.PI) / (Math.PI * 2)) * PN) % PN;
          if (r > prof[(idx + PN) % PN]) prof[(idx + PN) % PN] = r;
        }
      };
      for (const b of world.buildings) feed(b.pts);
      for (const r of world.roads) feed(r.pts);
      feed(world.trees);
      for (const w of world.waterways) feed(w.pts);
      const floorR = world.raw.radius * 0.55;
      for (let i = 0; i < PN; i++) if (prof[i] < floorR) prof[i] = floorR;
      // Circular max filter (bridge sparse angular bins) then light smoothing.
      const pmax = new Float32Array(PN), profS = new Float32Array(PN);
      for (let i = 0; i < PN; i++) {
        let m = 0;
        for (let o = -2; o <= 2; o++) m = Math.max(m, prof[(i + o + PN) % PN]);
        pmax[i] = m;
      }
      for (let i = 0; i < PN; i++) {
        let s = 0;
        for (let o = -2; o <= 2; o++) s += pmax[(i + o + PN) % PN];
        profS[i] = Math.min(world.contentRadius - 1.5, s / 5 + 4.5);
      }
      const parkInnerAt = (theta: number): number => {
        const a = ((theta + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const fi = (a / (Math.PI * 2)) * PN;
        const i0 = Math.floor(fi) % PN, i1 = (i0 + 1) % PN, t = fi - Math.floor(fi);
        return profS[i0] + (profS[i1] - profS[i0]) * t;
      };
      const beltOut = world.playRadius - 8;
      this.parkMat = new THREE.MeshStandardMaterial({
        map: P.field.map, normalMap: P.field.normalMap, roughnessMap: P.field.roughnessMap,
        roughness: 1, metalness: 0, envMapIntensity: 0.28, color: '#ffffff',
      });
      this.parkMat.normalScale.set(0.085, 0.085);
      if (getSurface('grass')) {
        const turf = cloneSet(P.grass);
        for (const t of [turf.map, turf.normalMap, turf.roughnessMap]) t.repeat.set(205 / 1.5, 205 / 1.5);
        Object.assign(this.parkMat, turf);
        this.parkMat.normalScale.set(0.7, 0.7);
        hookTurf(this.parkMat, P.asphaltDetail, '#697d48', false, cityPaving(P, this.arch.id), this.treeSnowUniform);
      }
      {
        const pos: number[] = [], uv: number[] = [], norm: number[] = [];
        const sink = { pos, uv };
        const A = 420, radialRings = 5;
        for (let s = 0; s < A; s++) {
          const a0 = (s / A) * Math.PI * 2, a1 = ((s + 1) / A) * Math.PI * 2;
          const in0 = parkInnerAt(a0), in1 = parkInnerAt(a1);
          for (let rr = 0; rr < radialRings; rr++) {
            const t0 = rr / radialRings, t1 = (rr + 1) / radialRings;
            const r00 = in0 + (beltOut - in0) * t0, r01 = in0 + (beltOut - in0) * t1;
            const r10 = in1 + (beltOut - in1) * t0, r11 = in1 + (beltOut - in1) * t1;
            pushFlatQuad(sink, [
              [Math.cos(a0) * r00, Math.sin(a0) * r00], [Math.cos(a0) * r01, Math.sin(a0) * r01],
              [Math.cos(a1) * r11, Math.sin(a1) * r11], [Math.cos(a1) * r10, Math.sin(a1) * r10],
            ], -0.004, 205);
          }
        }
        upNormals(pos.length / 3, norm);
        const park = new THREE.Mesh(makeColoredGeo(pos, norm, null, uv), this.parkMat);
        park.name = 'park-belt';
        park.receiveShadow = true;
        if (!aerial) this.group.add(park);
      }

      this.parkPathMat = new THREE.MeshStandardMaterial({
        map: P.concrete.map, normalMap: P.concrete.normalMap, roughnessMap: P.concrete.roughnessMap,
        roughness: 1, metalness: 0, envMapIntensity: 0.3, color: '#d6c9b3',
      });
      const belt = world.contentRadius;
      const playR = world.playRadius;
      const pathR = (theta: number, which: number): number => which === 0
        ? belt + 116 + Math.sin(theta * 3 + this.seed * 0.11) * 34 + Math.sin(theta * 7 + 1.2) * 11
        : belt + 252 + Math.sin(theta * 2 + 2.1 + this.seed * 0.07) * 42 + Math.sin(theta * 5 + 0.4) * 14;
      const pathPos: number[] = [], pathUv: number[] = [], pathNorm: number[] = [];
      for (let which = 0; which < 2; which++) {
        const halfW = which === 0 ? 1.75 : 2.25;
        const segs = 360;
        for (let s = 0; s < segs; s++) {
          const a0 = (s / segs) * Math.PI * 2, a1 = ((s + 1) / segs) * Math.PI * 2;
          const r0 = pathR(a0, which), r1 = pathR(a1, which);
          const p: [number, number][] = [
            [Math.cos(a0) * (r0 - halfW), Math.sin(a0) * (r0 - halfW)],
            [Math.cos(a0) * (r0 + halfW), Math.sin(a0) * (r0 + halfW)],
            [Math.cos(a1) * (r1 + halfW), Math.sin(a1) * (r1 + halfW)],
            [Math.cos(a1) * (r1 - halfW), Math.sin(a1) * (r1 - halfW)],
          ];
          const tmp = { pos: pathPos, uv: pathUv };
          pushFlatQuad(tmp, p, 0.001 + which * 0.0005, 3.6);
        }
      }
      upNormals(pathPos.length / 3, pathNorm);
      const pathMesh = new THREE.Mesh(makeColoredGeo(pathPos, pathNorm, null, pathUv), this.parkPathMat);
      pathMesh.name = 'park-paths';
      pathMesh.receiveShadow = true;
      if (!aerial) this.group.add(pathMesh);

      // Scatter deterministic copses and avenue trees across the green belt (visual, non-colliding).
      let rs = this.seed * 7919 + 41;
      const rnd = () => { rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0; return rs / 4294967296; };
      for (let i = 0; !aerial && i < this.beltTreeCount * 3 && this.extraTrees.length / 2 < this.beltTreeCount; i++) {
        const theta = rnd() * Math.PI * 2;
        const minR = parkInnerAt(theta) + 5;
        const maxR = playR - 26;
        if (maxR <= minR + 10) continue;
        const rad = minR + rnd() * (maxR - minR);
        const cluster = Math.sin(theta * 5.3 + rad * 0.011 + this.seed * 0.7) * 0.5 + 0.5;
        if (cluster < 0.34 && rnd() > 0.22) continue;
        if (Math.abs(rad - pathR(theta, 0)) < 5.4 || Math.abs(rad - pathR(theta, 1)) < 6.2) continue;
        // keep the quay promenade and its railing strip mostly clear of trunks
        if (rad > playR - 16 && rnd() > 0.25) continue;
        this.extraTrees.push(Math.cos(theta) * rad, Math.sin(theta) * rad);
      }
    }

    /* ------------------------------ Areas & water ------------------------------ */
    const areaPos: number[] = [], areaCol: number[] = [], areaKinds: number[] = [], areaUv: number[] = [];
    const waterPos: number[] = [], waterCol: number[] = [], waterKinds: number[] = [], waterUv: number[] = [];
    this.waterfront = new Waterfront(world, { detail: this.detail, cityId: world.raw.id });
    const waterNormals: number[] = [];
    for (const a of world.areas) {
      const contour: THREE.Vector2[] = [];
      const pts = a.kind === 5 ? repairPolygon(a.pts) : a.pts;
      for (let i = 0; i + 1 < pts.length; i += 2) contour.push(new THREE.Vector2(pts[i], pts[i + 1]));
      if (contour.length < 3 || (aerial && a.kind !== 8)) continue;
      const islands = a.holes.map((h) => cornersFromFlat(h).map(([x, z]) => new THREE.Vector2(x, z)));
      let faces: number[][] = [];
      try { faces = THREE.ShapeUtils.triangulateShape(contour, islands); } catch { continue; }
      for (const h of islands) contour.push(...h);
      if (!faces.length) continue;
      const pushUpTri = (contour: THREE.Vector2[], f: number[]): [THREE.Vector2, THREE.Vector2, THREE.Vector2] => {
        const p0 = contour[f[0]], p1 = contour[f[1]], p2 = contour[f[2]];
        const crossY = (p1.y - p0.y) * (p2.x - p0.x) - (p1.x - p0.x) * (p2.y - p0.y);
        return crossY >= 0 ? [p0, p1, p2] : [p0, p2, p1];
      };
      if (a.kind === 8) {
        for (const f of faces) for (const v of pushUpTri(contour, f)) {
          waterPos.push(v.x, 0.022, v.y); waterCol.push(1, 1, 1); waterUv.push(v.x / 21, v.y / 21); waterKinds.push(0);
        }
      } else {
        for (const f of faces) for (const v of pushUpTri(contour, f)) {
          areaPos.push(v.x, 0.014, v.y); areaCol.push(0.5, 0.5, 0.5); areaUv.push(v.x / 4.4, v.y / 4.4);
          areaKinds.push(clamp(a.kind, 0, 7));
        }
      }
    }
    for (const w of world.waterways) {
      addRibbon(w.pts, w.width + 0.8, { pos: waterPos, color: waterCol, uv: waterUv, kinds: waterKinds, kind: 1, y: 0.028 });
    }
    // Boundary river ring: a visible moat around the whole playable land disc (so the edge is never an invisible wall).
    if (!aerial) {
      const rIn = world.playRadius, rOut = world.playRadius + world.waterRingWidth, y = 0.02;
      const segs = 256;
      for (let s = 0; s < segs; s++) {
        const a0 = (s / segs) * Math.PI * 2, a1 = ((s + 1) / segs) * Math.PI * 2;
        const p: [number, number][] = [
          [Math.cos(a0) * rIn, Math.sin(a0) * rIn], [Math.cos(a0) * rOut, Math.sin(a0) * rOut],
          [Math.cos(a1) * rOut, Math.sin(a1) * rOut], [Math.cos(a1) * rIn, Math.sin(a1) * rIn],
        ];
        pushFlatQuad({ pos: waterPos, color: waterCol, uv: waterUv, kinds: waterKinds, kind: 0 }, p, y, 21);
      }
    }
    upNormals(waterPos.length / 3, waterNormals);
    this.waterKinds = new Uint8Array(waterKinds);
    this.waterNormal = P.waterNormal;
    this.waterNormal.repeat.set(1, 1);
    const waterGeo = makeColoredGeo(waterPos, waterNormals, waterCol, waterUv, { aKind: { array: waterKinds, size: 1 } });
    this.waterMat = createWaterMaterial({ normalMap: this.waterNormal });
    if (aerial) tintWater(this.waterMat, aerial);
    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    this.waterMesh.name = 'water';
    this.waterMesh.receiveShadow = true;
    this.group.add(this.waterMesh);

    this.areaKinds = new Uint8Array(areaKinds);
    if (areaPos.length) {
      const lawn = getSurface('grass') ? cloneSet(P.grass) : P.grass;
      if (lawn !== P.grass) for (const t of [lawn.map, lawn.normalMap, lawn.roughnessMap]) t.repeat.set(4.4 / 1.5, 4.4 / 1.5);
      this.areaMat = new THREE.MeshStandardMaterial({
        map: lawn.map, normalMap: lawn.normalMap, roughnessMap: lawn.roughnessMap,
        vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0.25,
      });
      this.areaMat.normalScale.set(0.7, 0.7);
      if (lawn !== P.grass) hookTurf(this.areaMat, P.asphaltDetail, '#ffffff', true, cityPaving(P, this.arch.id), this.treeSnowUniform);
      const areaGeo = makeColoredGeo(areaPos, null, areaCol, areaUv, { aKind: { array: areaKinds, size: 1 } });
      this.areaMesh = new THREE.Mesh(areaGeo, this.areaMat);
      this.areaMesh.name = 'areas';
      this.areaMesh.receiveShadow = true;
      this.group.add(this.areaMesh);
    } else {
      this.areaMat = new THREE.MeshStandardMaterial({ vertexColors: true });
      this.areaMesh = null;
    }

    /* ------------------------------ Roads, cobbles, sidewalks, markings ------------------------------ */
    const sidewalkPos: number[] = [], sidewalkCol: number[] = [], sidewalkNormals: number[] = [], sidewalkUv: number[] = [];
    const curbPos: number[] = [], curbCol: number[] = [], curbNormals: number[] = [], curbUv: number[] = [];
    const roadPos: number[] = [], roadCol: number[] = [], roadNormals: number[] = [], roadKinds: number[] = [], roadUv: number[] = [], roadRoad: number[] = [];
    const cobblePos: number[] = [], cobbleNormals: number[] = [], cobbleUv: number[] = [];
    const mark: MarkSink = { pos: [], norm: [], uv: [] };
    const markYellow: MarkSink = { pos: [], norm: [], uv: [] };
    const pavers: MarkSink = { pos: [], norm: [], uv: [] };
    const greyPavers: MarkSink = { pos: [], norm: [], uv: [] };
    const mulch: MarkSink = { pos: [], norm: [], uv: [] };
    const pads: MarkSink = { pos: [], norm: [], uv: [] };
    const markBlack: MarkSink = { pos: [], norm: [], uv: [] };
    const gutter: MarkSink = { pos: [], norm: [], uv: [] };

    const cobbleCities = new Set(['paris', 'rome', 'london', 'cape-town', 'reykjavik']);
    const cityAllowsCobble = cobbleCities.has(world.raw.id) || (world.raw.id !== 'new-york' && world.raw.id !== 'tokyo' && world.raw.id !== 'singapore' && world.raw.id !== 'sydney');
    const isCobbleRoad = (r: { cls: number; width: number; idx: number; hash: number; cobbled?: boolean }) => {
      if (r.cobbled != null) return r.cobbled;
      if (!cityAllowsCobble || aerial) return false;
      if (r.cls === 6 && r.width <= 9.5) return true;
      if (world.raw.id === 'paris' || world.raw.id === 'rome') return r.cls === 5 && r.width <= 8.6 && ((r.hash >>> 3) % 10) < 4;
      if (world.raw.id === 'london' || world.raw.id === 'cape-town') return r.cls === 5 && r.width <= 8.2 && ((r.hash >>> 4) % 10) < 2;
      return r.cls === 5 && r.width <= 8.0 && ((r.hash >>> 5) % 10) < 2;
    };
    const roadY = (cls: number) => 0.04 + (8 - clamp(cls, 0, 8)) * 0.0008;

    // Spatial index of other-road corridor rectangles (flat-ended, per polyline segment). Sidewalk chunks are
    // boolean-difference clipped against these instead of being dropped, giving clean curb corners at junctions.
    type CRing = [number, number][];
    interface CorridorEntry { road: number; minX: number; maxX: number; minZ: number; maxZ: number; ring: CRing; }
    const COR_CELL = 26;
    const corGrid = new Map<number, CorridorEntry[]>();
    const corKey = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096);
    for (const rr of world.roads) {
      for (let i = 0; i + 3 < rr.pts.length; i += 2) {
        const ax = rr.pts[i], az = rr.pts[i + 1], bx = rr.pts[i + 2], bz = rr.pts[i + 3];
        const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
        if (L < 0.25) continue;
        const ux = dx / L, uz = dz / L, nx = -uz, nz = ux;
        const hw = rr.width / 2 + 0.04;
        const ring: CRing = [
          // Overlap consecutive segments a little, otherwise kerb slivers survive across the carriageway at every joint.
          [ax + nx * hw - ux * 0.12, az + nz * hw - uz * 0.12], [bx + nx * hw + ux * 0.12, bz + nz * hw + uz * 0.12],
          [bx - nx * hw + ux * 0.12, bz - nz * hw + uz * 0.12], [ax - nx * hw - ux * 0.12, az - nz * hw - uz * 0.12],
        ];
        const minX = Math.min(ax, bx) - hw, maxX = Math.max(ax, bx) + hw;
        const minZ = Math.min(az, bz) - hw, maxZ = Math.max(az, bz) + hw;
        const entry: CorridorEntry = { road: rr.idx, minX, maxX, minZ, maxZ, ring };
        // (Entries are stored by reference in each touched cell, so no id lookup is needed when querying.)
        for (let cx = Math.floor(minX / COR_CELL); cx <= Math.floor(maxX / COR_CELL); cx++) {
          for (let cz = Math.floor(minZ / COR_CELL); cz <= Math.floor(maxZ / COR_CELL); cz++) {
            const k = corKey(cx, cz);
            let arr = corGrid.get(k);
            if (!arr) { arr = []; corGrid.set(k, arr); }
            arr.push(entry);
          }
        }
      }
    }

    const clipPlanPolygon = (outer: CRing, rects: CorridorEntry[], chunkMinX: number, chunkMaxX: number, chunkMinZ: number, chunkMaxZ: number): CRing[][] | null => {
      // Collect only corridor rectangles whose bounds actually intersect the chunk bounds.
      const near: CRing[] = [];
      for (const rc of rects) {
        if (rc.maxX < chunkMinX || rc.minX > chunkMaxX || rc.maxZ < chunkMinZ || rc.minZ > chunkMaxZ) continue;
        near.push(rc.ring);
      }
      if (!near.length) return [[outer]];
      let pieces: CRing[][] = [[outer]];
      for (const rect of near) {
        if (!pieces.length) break;
        try {
          const res = difference(pieces, [rect]);
          pieces = res as CRing[][];
        } catch {
          // Degenerate touching edges: leave current pieces as they are.
        }
      }
      // Result: each polygon's first ring is its outer boundary; holes are extremely rare on kerbs and can be ignored.
      const out: CRing[][] = [];
      for (const poly of pieces) {
        if (!poly.length || poly[0].length < 3) continue;
        let area = 0, edge = 0;
        poly[0].forEach(([x, z], k) => {
          const [px, pz] = poly[0][(k + 1) % poly[0].length];
          area += x * pz - px * z; edge += Math.hypot(px - x, pz - z);
        });
        // Mean width of the leftover piece: hairline strips are clipping residue, not pavement.
        if (Math.abs(area) / Math.max(edge, 1e-6) > 0.09) out.push([poly[0]]);
      }
      return out;
    };

    const addSidewalkSide = (r: { idx: number; pts: number[]; cls: number; width: number }, side: 1 | -1, sw: number) => {
      const n = r.pts.length / 2;
      if (n < 2) return;
      const half = r.width / 2 + 0.015;
      const lx = new Float32Array(n), lz = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const x = r.pts[i * 2], z = r.pts[i * 2 + 1];
        let a1x = 0, a1z = 0, a2x = 0, a2z = 0, h1 = false, h2 = false;
        if (i > 0) {
          const dx = x - r.pts[(i - 1) * 2], dz = z - r.pts[(i - 1) * 2 + 1], l = Math.hypot(dx, dz);
          if (l > 1e-4) { a1x = -dz / l; a1z = dx / l; h1 = true; }
        }
        if (i < n - 1) {
          const dx = r.pts[(i + 1) * 2] - x, dz = r.pts[(i + 1) * 2 + 1] - z, l = Math.hypot(dx, dz);
          if (l > 1e-4) { a2x = -dz / l; a2z = dx / l; h2 = true; }
        }
        let nx = 0, nz = 0, sc = 1;
        if (h1 && h2) {
          nx = a1x + a2x; nz = a1z + a2z;
          const ml = Math.hypot(nx, nz);
          if (ml < 1e-4) { nx = a2x; nz = a2z; } else {
            nx /= ml; nz /= ml;
            const ch = nx * a1x + nz * a1z;
            sc = clamp(1 / Math.max(0.5, ch), 1, 1.8);
          }
        } else if (h1) { nx = a1x; nz = a1z; } else if (h2) { nx = a2x; nz = a2z; }
        lx[i] = nx * sc; lz[i] = nz * sc;
      }
      // A microscopic per-road height stagger prevents coplanar z-fighting where corner pavements from two streets overlap.
      const yTop = 0.16 + (r.idx % 89) * 0.00032, yCurb = roadY(r.cls) - 0.005;
      const pavers = brickWalk(world, world.roads[r.idx]);
      const pushTopPoly = (ring: CRing) => {
        if (ring.length < 3) return;
        const contour: THREE.Vector2[] = [];
        for (let k = 0; k < ring.length; k++) {
          const p = new THREE.Vector2(ring[k][0], ring[k][1]);
          if (!contour.length || contour[contour.length - 1].distanceTo(p) > 1e-4) contour.push(p);
        }
        if (contour.length > 2 && contour[0].distanceTo(contour[contour.length - 1]) < 1e-4) contour.pop();
        if (contour.length < 3) return;
        let faces: number[][] = [];
        try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch { faces = []; }
        if (!faces.length) return;
        for (const f of faces) {
          const p0 = contour[f[0]], p1 = contour[f[1]], p2 = contour[f[2]];
          const crossY = (p1.y - p0.y) * (p2.x - p0.x) - (p1.x - p0.x) * (p2.y - p0.y);
          const tri = crossY >= 0 ? [p0, p1, p2] : [p0, p2, p1];
          if (pavers) for (const p of tri) { cobblePos.push(p.x, yTop, p.y); cobbleUv.push(p.x / 2.8, p.y / 2.8); }
          else for (const p of tri) {
            sidewalkPos.push(p.x, yTop, p.y); sidewalkCol.push(1, 1, 1); sidewalkNormals.push(0, 1, 0);
            sidewalkUv.push(p.x / 4.2, p.y / 4.2);
          }
        }
      };
      const pushCurbPoly = (ring: CRing, nnx: number, nnz: number) => {
        if (ring.length < 3) return;
        const contour: THREE.Vector2[] = [];
        for (let k = 0; k < ring.length; k++) {
          const p = new THREE.Vector2(ring[k][0], ring[k][1]);
          if (!contour.length || contour[contour.length - 1].distanceTo(p) > 1e-4) contour.push(p);
        }
        if (contour.length > 2 && contour[0].distanceTo(contour[contour.length - 1]) < 1e-4) contour.pop();
        if (contour.length < 3) return;
        let faces: number[][] = [];
        try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch { faces = []; }
        // Concrete top sliver of the kerb stone.
        for (const f of faces) {
          const p0 = contour[f[0]], p1 = contour[f[1]], p2 = contour[f[2]];
          const crossY = (p1.y - p0.y) * (p2.x - p0.x) - (p1.x - p0.x) * (p2.y - p0.y);
          const tri = crossY >= 0 ? [p0, p1, p2] : [p0, p2, p1];
          for (const p of tri) {
            curbPos.push(p.x, yTop + 0.004, p.y); curbCol.push(1, 1, 1); curbNormals.push(0, 1, 0);
            curbUv.push(p.x / 3.4, p.y / 3.4);
          }
        }
        // Vertical face along the road-facing boundary (the edge farthest along the road-side normal).
        let maxProj = -Infinity;
        for (const p of contour) maxProj = Math.max(maxProj, p.x * nnx + p.y * nnz);
        const eps = 0.012;
        for (let k = 0; k < contour.length; k++) {
          const p = contour[k], q = contour[(k + 1) % contour.length];
          const pp = p.x * nnx + p.y * nnz, qp = q.x * nnx + q.y * nnz;
          if (pp < maxProj - eps || qp < maxProj - eps) continue;
          const dx = q.x - p.x, dz = q.y - p.y;
          if (Math.hypot(dx, dz) < 0.02) continue;
          const A = [p.x, yTop, p.y], B = [q.x, yTop, q.y], C = [q.x, yCurb, q.y], D = [p.x, yCurb, p.y];
          for (const tri of [orient(A, B, C, nnx, 0, nnz), orient(A, C, D, nnx, 0, nnz)]) {
            for (const vtx of tri) {
              curbPos.push(vtx[0], vtx[1], vtx[2]); curbCol.push(1, 1, 1); curbNormals.push(nnx, 0, nnz);
              curbUv.push((vtx[0] + vtx[2]) / 3.4, vtx[1] / 1.2);
            }
          }
        }
      };
      const segCount = n - 1;
      for (let i = 0; i < segCount; i++) {
        const x0 = r.pts[i * 2], z0 = r.pts[i * 2 + 1], x1 = r.pts[(i + 1) * 2], z1 = r.pts[(i + 1) * 2 + 1];
        const segLen = Math.hypot(x1 - x0, z1 - z0);
        if (segLen < 0.4) continue;
        const chunks = Math.max(1, Math.ceil(segLen / 6.5));
        for (let c = 0; c < chunks; c++) {
          const t0 = c / chunks, t1 = (c + 1) / chunks;
          const pt = (t: number) => {
            const bx = x0 + (x1 - x0) * t, bz = z0 + (z1 - z0) * t;
            const fxv = lx[i] + (lx[i + 1] - lx[i]) * t, fzv = lz[i] + (lz[i + 1] - lz[i]) * t;
            return {
              ix: bx + fxv * side * half, iz: bz + fzv * side * half,
              ox: bx + fxv * side * (half + sw), oz: bz + fzv * side * (half + sw),
              nx: -fxv * side, nz: -fzv * side,
            };
          };
          const a = pt(t0), b = pt(t1);
          const topRing: CRing = [[a.ix, a.iz], [b.ix, b.iz], [b.ox, b.oz], [a.ox, a.oz]];
          // Thin curb strip lying just road-side of the inner edge, so it clips with identical junction geometry.
          const cw = 0.055;
          let nrmX = a.nx + b.nx, nrmZ = a.nz + b.nz;
          const nl0 = Math.hypot(nrmX, nrmZ) || 1;
          nrmX /= nl0; nrmZ /= nl0;
          const curbRing: CRing = [
            [a.ix, a.iz], [b.ix, b.iz], [b.ix + nrmX * cw, b.iz + nrmZ * cw], [a.ix + nrmX * cw, a.iz + nrmZ * cw],
          ];
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
          for (const p of topRing) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
          for (const p of curbRing) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
          // Query corridor rectangles touching the chunk's bounding box.
          const entries: CorridorEntry[] = [];
          for (let cx = Math.floor(minX / COR_CELL); cx <= Math.floor(maxX / COR_CELL); cx++) {
            for (let cz = Math.floor(minZ / COR_CELL); cz <= Math.floor(maxZ / COR_CELL); cz++) {
              const arr = corGrid.get(corKey(cx, cz));
              if (!arr) continue;
              for (const e of arr) {
                if (e.road === r.idx) continue;
                if (e.maxX < minX || e.minX > maxX || e.maxZ < minZ || e.minZ > maxZ) continue;
                // dedupe by entry reference via a marker on a local Set
                if (!entrySeen.has(e)) { entrySeen.add(e); entries.push(e); }
              }
            }
          }
          for (const e of entries) entrySeen.delete(e);
          if (!entries.length) {
            pushTopPoly(topRing);
            pushCurbPoly(curbRing, nrmX, nrmZ);
            continue;
          }
          const topPieces = clipPlanPolygon(topRing, entries, minX, maxX, minZ, maxZ);
          if (topPieces) for (const piece of topPieces) for (const ring of piece) pushTopPoly(ring);
          const curbPieces = clipPlanPolygon(curbRing, entries, minX, maxX, minZ, maxZ);
          if (curbPieces) for (const piece of curbPieces) for (const ring of piece) pushCurbPoly(ring, nrmX, nrmZ);
        }
      }
    };
    const entrySeen = new WeakSet<CorridorEntry>();


    // Lane lines stop short of the crossings the map knows, as they do of crossing streets.
    const zebras: number[][] = [];
    if (aerial) for (let i = 0, m = world.raw.props?.crossings ?? []; i + 2 < m.length; i += 3) {
      const at = world.roadFrame(m[i], m[i + 1]);
      if (!at || at.road.cls > 6 || at.road.width < 4 || at.road.lift) continue;
      const right = at.road.width / 2 + world.paveWidth(at.road, at.along, 1), left = at.road.width / 2 + world.paveWidth(at.road, at.along, -1);
      // Between the crossing and the junction it belongs to there are no lines either.
      const reach = [1.8, 1.8];
      for (let u = 0; u < world.nodeX.length; u++) {
        const nx = world.nodeX[u] - at.x, nz = world.nodeY[u] - at.y, along = nx * at.dx + nz * at.dy;
        if (Math.abs(along) < 3 || Math.abs(along) > 17 || Math.abs(nx * at.dy - nz * at.dx) > at.road.width / 2 + 2) continue;
        if (!world.adj[u].some((e) => e.cls <= 5 && Math.abs((world.nodeX[e.to] - world.nodeX[u]) * at.dy - (world.nodeY[e.to] - world.nodeY[u]) * at.dx) > e.len * 0.6)) continue;
        const k = along < 0 ? 0 : 1;
        reach[k] = Math.max(reach[k], Math.abs(along));
      }
      zebras.push([at.x + at.dy * left, at.y - at.dx * left, -at.dy, at.dx, right + left, reach[0], reach[1]]);
    }
    const lineCuts = (r: Road, x1: number, z1: number, x2: number, z2: number, merging = false): number[][] => {
      const out = world.crossingRoads(r, x1, z1, x2, z2, merging), l = Math.hypot(x2 - x1, z2 - z1);
      if (l < 0.05 || r.lift) return out;
      const ux = (x2 - x1) / l, uz = (z2 - z1) / l;
      for (const c of zebras) {
        const mx = c[0] + c[2] * c[4] / 2 - x1, mz = c[1] + c[3] * c[4] / 2 - z1, along = mx * ux + mz * uz;
        if (along > -20 && along < l + 20 && Math.abs(mx * uz - mz * ux) < 30) out.push(c);
      }
      return out;
    };

    const lifted = [roadPos, cobblePos, mark.pos, markYellow.pos, markBlack.pos, pavers.pos, greyPavers.pos, gutter.pos, sidewalkPos, curbPos];
    for (const r of world.roads) {
      const marksAt = r.lift ? lifted.map((a) => a.length) : null;
      const y = roadY(r.cls);
      const cob = isCobbleRoad(r);
      // Use the same kerb offsets for paint and tyre wear. Parking strips
      // occupy real carriageway width and never get a travel-lane divider.
      const start = -r.width / 2 + (r.parkL ? 2.3 : 0);
      const end = r.width / 2 - (r.parkR ? 2.3 : 0);
      const usable = Math.max(2.5, end - start);
      // Mapped lane counts often include the parking lanes, so only trust them when the lanes come out a sensible width.
      const mappedLanes = r.lanes > 0 && usable / r.lanes > 2.5 && usable / r.lanes < 4.6 && (r.oneway || r.lanes % 2 === 0 || r.centreLane);
      const count = mappedLanes ? r.lanes : r.oneway ? Math.max(1, Math.floor(usable / 3.15)) : 2 * Math.max(1, Math.floor(usable / 6.25));
      const lanes = { start, width: usable / count };
      if (cob) {
        addRibbon(r.pts, r.width, { pos: cobblePos, uv: cobbleUv, uvScale: 2.8, y }, 0.5);
      } else {
        addRibbon(r.pts, r.width, { pos: roadPos, color: roadCol, uv: roadUv, uvScale: 7.2, kinds: roadKinds, kind: clamp(r.cls, 0, 9), road: roadRoad, lanes, y }, 0.5);
      }
      const sw = r.cls <= 2 ? 3.8 : r.cls <= 4 ? 3.15 : r.cls === 7 ? 2.0 : 2.55;
      // Poured concrete kerb and gutter along main roads and wherever there is a pavement.
      if (aerial && (cob || ((r.cls <= 4 || r.kerbs) && r.cls !== 7))) for (const side of [1, -1]) if (cob || r.cls <= 3 || (r.kerbs! & (side === 1 ? 2 : 1))) {
        if (r.pave?.[side === 1 ? 1 : 0].length) { for (const e of pavedEdges(world, r, side as 1 | -1, 0, 0.16)) {
          // A slip road running alongside shares the tarmac, with no gutter between the two.
          let run: number[] = [];
          for (let i = 0; i <= e.w.length; i++) {
            if (i < e.w.length && !world.isInsideAnyRoad(e.pts[i * 2] + e.nx[i] * 2, e.pts[i * 2 + 1] + e.nz[i] * 2, 0, r.idx)) { run.push(e.pts[i * 2], e.pts[i * 2 + 1]); continue; }
            if (run.length >= 4) addPaintRibbon(run, 0, 0.56, 1e6, 1, gutter, 0.037);
            run = [];
          }
        } }
        else addPaintRibbon(r.pts, side * (r.width / 2 + 0.16), 0.56, 1e6, 1, gutter, 0.037);
      }
      // A flush median of brick pavers between concrete bands, where a street has one lane either way.
      if (aerial && r.oneway && r.lanes === 1 && r.cls === 4 && r.width < 4.2) for (const m of paverMedian(world, r)) {
        addPaintRibbon(m.pts, 0, m.width - 0.7, 1e6, 1, pavers, 0.036);
        for (const side of [-1, 1]) addPaintRibbon(m.pts, side * (m.width / 2 - 0.2), 0.42, 1e6, 1, gutter, 0.037);
      }
      // A turn lane of brick pavers down the middle, solid yellow outside and broken yellow inside.
      if (r.centreLane) {
        addPaintRibbon(r.pts, 0, lanes.width - 0.1, 1e6, 1, greyPavers, y + 0.004);
        const cuts: number[][][] = [];
        for (let i = 0; i + 3 < r.pts.length; i += 2) cuts.push(lineCuts(r, r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3]));
        for (const side of [-1, 1]) {
          addPaintRibbon(r.pts, side * (lanes.width / 2 + 0.05), 0.12, 1e6, 1, markYellow, y + 0.010, 0, cuts);
          addPaintRibbon(r.pts, side * (lanes.width / 2 - 0.2), 0.12, 3.05, 9.15, markYellow, y + 0.010, 0, cuts);
        }
      }
      // Shoulders and turn lanes the survey found beyond the mapped carriageway.
      if (r.pave) for (const side of [1, -1] as const) {
        const hw = r.width / 2;
        for (const e of pavedEdges(world, r, side, 0.3, 0)) {
          for (let i = 0; i + 1 < e.w.length; i++) {
            const quad: number[][] = [];
            for (const k of [i, i + 1]) for (const out of [-0.12, e.w[k]]) {
              const back = e.w[k] - out;
              quad.push([e.pts[k * 2] - e.nx[k] * back, e.pts[k * 2 + 1] - e.nz[k] * back, side * (hw + out), r.width + 2 * Math.max(0, out)]);
            }
            const [a, b, c, d] = quad, up = (b[1] - a[1]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[1] - a[1]) >= 0;
            for (const v of up ? [a, b, d, a, d, c] : [a, d, b, a, c, d]) {
              roadPos.push(v[0], y - 0.002, v[1]); roadCol.push(1, 1, 1); roadUv.push(v[0] / 7.2, v[1] / 7.2); roadKinds.push(clamp(r.cls, 0, 9));
              roadRoad.push(v[2], (v[2] - lanes.start) / lanes.width, v[3], lanes.width);
            }
          }
        }
        // Wide enough to drive in: an outer edge line, and arrows where it ends at a junction.
        if (r.cls <= 4) for (const e of pavedEdges(world, r, side, 2.7, -0.4)) {
          if (e.pts.length < 8) continue;
          const cut: number[][][] = [];
          for (let i = 0; i + 3 < e.pts.length; i += 2) cut.push(lineCuts(r, e.pts[i], e.pts[i + 1], e.pts[i + 2], e.pts[i + 3], true));
          addPaintRibbon(e.pts, 0, 0.12, 1e6, 1, r.oneway && side === -1 ? markYellow : mark, y + 0.010, 0, cut);
          paintTurnArrows(world, r, side, e, mark, y + 0.011, zebras);
        }
      }
      if (r.kerbs == null) { addSidewalkSide(r, 1, sw); addSidewalkSide(r, -1, sw); }
      else {
        const walk = brickWalk(world, r) ? 4.6 : Math.min(sw, 2.4);
        if (r.kerbs & 2) addSidewalkSide(r, 1, walk);
        if (r.kerbs & 1) addSidewalkSide(r, -1, walk);
      }

      // Lane paint: centre line + lane dividers on wider avenues.
      if ((!cob || aerial) && r.cls <= (aerial ? 4 : 5) && r.length > 14 && r.width >= (aerial && r.oneway ? 4.6 : 6.4)) {
        const crossers: number[][][] = [], merging: number[][][] = [];
        for (let i = 0; i + 3 < r.pts.length; i += 2) {
          crossers.push(lineCuts(r, r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3]));
          if (aerial) merging.push(lineCuts(r, r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3], true));
        }
        const yellowCentre = !r.oneway && (aerial !== null || ['new-york', 'cape-town', 'rio', 'tokyo'].includes(world.raw.id) && usable >= 10.5);
        for (let lane = 1; lane < count && usable >= 6.3 && !r.centreLane; lane++) {
          const x = start + lane * lanes.width;
          const centre = !r.oneway && lane * 2 === count;
          if (centre && yellowCentre) {
            for (const shift of [-.13, .13]) addPaintRibbon(r.pts, x + shift, .12, 1e6, 1, markYellow, y + 0.010, 0, crossers);
          } else if (aerial && !centre) {
            // Ten feet of white, thirty of gap; on the highways a black dash follows so the white shows on pale tarmac.
            addPaintRibbon(r.pts, x, 0.14, 3.05, 9.15, mark, y + 0.010, 0.9, crossers);
            if (r.cls <= 2) addPaintRibbon(r.pts, x, 0.14, 3.05, 9.15, markBlack, y + 0.010, 0.9 - 3.05, crossers);
          } else if (!centre || usable >= 8) {
            addPaintRibbon(r.pts, x, centre ? .11 : .095, centre ? 3 : 2.4, centre ? 4 : 5.2, mark, y + 0.010, .9, crossers);
          }
        }
        // Parking-lane line where cars are parked along the kerb; otherwise a kerb-side edge line on major roads.
        for (const side of [1, -1] as const) {
          const parked = side === 1 ? r.parkR : r.parkL;
          if (parked) addPaintRibbon(r.pts, side * (r.width * 0.5 - 2.3), 0.09, 1e6, 1, mark, y + 0.010, 0, crossers);
          else if (aerial && (r.oneway || !(r.kerbs ?? 0))) addPaintRibbon(r.pts, side * (r.width * 0.5 - 0.3), 0.12, 1e6, 1, r.oneway && side === -1 ? markYellow : mark, y + 0.010, 0, merging);
          else if (r.cls <= 3 && r.width >= 10.5) addPaintRibbon(r.pts, side * (r.width * 0.5 - 0.45), 0.1, 1e6, 1, mark, y + 0.010, 0, crossers);
        }
      }
      if (marksAt) lifted.forEach((a, k) => { for (let i = marksAt[k]; i < a.length; i += 3) a[i + 1] += liftAt(r, a[i], a[i + 2]); });
    }

    if (aerial) buildMedianKerbs(world, zebras, { pos: curbPos, norm: curbNormals, uv: curbUv, col: curbCol }, mulch);

    const leftHand = ['london', 'tokyo', 'sydney', 'singapore', 'cape-town'].includes(world.raw.id);
    // Zebra crossings + stop bars from the real road graph (drivable edges only).
    {
      const markQuad = (cx: number, cz: number, dirX: number, dirZ: number, halfLen: number, halfW: number, y: number) => {
        const px = -dirZ, pz = dirX;
        const pts: [number, number][] = [
          [cx - dirX * halfLen - px * halfW, cz - dirZ * halfLen - pz * halfW],
          [cx + dirX * halfLen - px * halfW, cz + dirZ * halfLen - pz * halfW],
          [cx + dirX * halfLen + px * halfW, cz + dirZ * halfLen + pz * halfW],
          [cx - dirX * halfLen + px * halfW, cz - dirZ * halfLen + pz * halfW],
        ];
        const crossY = (pts[1][1] - pts[0][1]) * (pts[2][0] - pts[0][0]) - (pts[1][0] - pts[0][0]) * (pts[2][1] - pts[0][1]);
        const order = crossY >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        for (const k of order) {
          const [x, z] = pts[k];
          mark.pos.push(x, y, z); mark.norm.push(0, 1, 0); mark.uv.push(x / 1.7, z / 1.7);
        }
      };
      // Close junction nodes would paint several crossings on top of one another at different angles.
      const painted = new PointGrid(8), mappedStops = new PointGrid(24);
      const lights = new PointGrid(24, world.raw.props?.signals);
      // Mapped crossings first, painted exactly where they are; junctions the map leaves blank get the usual layout.
      const mapped = world.raw.props?.crossings ?? [];
      const walkEnds = new PointGrid(8), bars = new PointGrid(12);
      if (aerial) for (const w of world.raw.walks ?? []) for (let i = 0; i + 3 < w.p.length; i += 2) {
        const n = Math.ceil(Math.hypot(w.p[i + 2] - w.p[i], w.p[i + 3] - w.p[i + 1]) / 1.5);
        for (let k = 0; k <= n; k++) walkEnds.add(w.p[i] + (w.p[i + 2] - w.p[i]) * k / n, w.p[i + 1] + (w.p[i + 3] - w.p[i + 1]) * k / n);
      }
      for (let i = 0; i + 2 < mapped.length; i += 3) {
        const x = mapped[i], z = mapped[i + 1];
        const at = world.roadFrame(x, z);
        if (!at || at.road.cls > 6 || isCobbleRoad(at.road) || at.road.width < 4) continue;
        if (painted.some(at.x, at.y, 3.4)) continue;
        painted.add(at.x, at.y);
        mappedStops.add(at.x, at.y);
        const { dx, dy: dz } = at, y = roadY(at.road.cls) + 0.011;
        // Across shoulders and turn lanes too.
        const right = at.road.width / 2 + world.paveWidth(at.road, at.along, 1), left = at.road.width / 2 + world.paveWidth(at.road, at.along, -1);
        const mx = at.x - dz * (right - left) / 2, mz = at.y + dx * (right - left) / 2, wide = right + left;
        // Yellow warning pads with raised dots, where the footway meets the road at either end.
        if (aerial && !at.road.lift) for (const side of [1, -1]) {
          const out = (side === 1 ? right : left) * side, kerb = ((at.road.kerbs ?? 0) & (side === 1 ? 2 : 1)) > 0;
          const px = at.x - dz * (out + side * 0.62), pz = at.y + dx * (out + side * 0.62);
          if (world.isInsideAnyRoad(px, pz, 0.2, at.road.idx) || (!kerb && !walkEnds.some(px, pz, 2.2))) continue;
          const c: [number, number][] = [[-0.75, -0.32], [0.75, -0.32], [0.75, 0.32], [-0.75, 0.32]].map(([a, b]) => [px + dx * a - dz * b, pz + dz * a + dx * b]);
          for (const k of [0, 2, 1, 0, 3, 2]) {
            pads.pos.push(c[k][0], kerb ? 0.194 : 0.04, c[k][1]); pads.norm.push(0, 1, 0);
            pads.uv.push(k === 1 || k === 2 ? 1 : 0, k > 1 ? 1 : 0);
          }
        }
        if (mapped[i + 2] === 1) {
          for (const k of [-1.45, 1.45]) markQuad(mx + dx * k, mz + dz * k, dx, dz, 0.15, wide / 2 - 0.3, y);
          continue;
        }
        // Traffic coming to a signal stops short of its crossing, turn lanes included.
        const zebra = aerial ? zebras.find((q) => Math.hypot(q[0] + q[2] * q[4] / 2 - mx, q[1] + q[3] * q[4] / 2 - mz) < 0.5) : undefined;
        if (zebra) for (const way of [1, -1]) {
          const ahead = zebra[way === 1 ? 6 : 5];
          if (ahead < 3 || (at.road.oneway && way === -1) || !lights.some(at.x + dx * way * ahead, at.y + dz * way * ahead, 30)) continue;
          // Offsets to the right of the road's own direction.
          const lo = at.road.oneway || way === -1 ? -left : 0, hi = at.road.oneway || way === 1 ? right : 0;
          const mid = (lo + hi) / 2, bx = at.x - dx * way * 3.1 - dz * mid, bz = at.y - dz * way * 3.1 + dx * mid;
          if (hi - lo < 2.4 || world.isInsideAnyRoad(at.x - dx * way * 3.1, at.y - dz * way * 3.1, 0.3, at.road.idx)) continue;
          markQuad(bx, bz, dx, dz, 0.3, (hi - lo) / 2 - 0.25, y);
          bars.add(bx, bz);
        }
        const step = 0.92, count = Math.max(2, Math.min(34, Math.floor((wide - 0.7) / step)));
        for (let k = 0; k < count; k++) {
          const lat = (k - (count - 1) / 2) * step;
          markQuad(mx - dz * lat, mz + dx * lat, dx, dz, 1.42, 0.23, y);
        }
      }

      for (let u = 0; u < world.nodeX.length; u++) {
        if (world.nodeComp[u] !== world.mainComp) continue;
        const adj = world.adj[u];
        if (!adj || adj.length < 3) continue;
        const surveyed = mappedStops.some(world.nodeX[u], world.nodeY[u], 24);
        // Without lights only the lesser road stops: a driveway does not hold up the avenue it joins.
        const major = aerial && !lights.some(world.nodeX[u], world.nodeY[u], 32) ? Math.min(...adj.map((a) => a.cls)) : -1;
        const mixed = major >= 0 && adj.some((a) => a.cls > major);
        for (const e of adj) {
          // Paint this junction's end only. A bend at the other end may
          // have a lower node ID and will never visit this branch.
          if (e.cls > 5 || e.w < 6 || e.len < 10) continue;
          if (mixed && e.cls === major) continue;
          const ux = world.nodeX[u], uz = world.nodeY[u];
          const vx = world.nodeX[e.to], vz = world.nodeY[e.to];
          const L = Math.hypot(vx - ux, vz - uz);
          const dx = (vx - ux) / L, dz = (vz - uz) / L;
          const px = -dz, pz = dx;
          // Place the stripes on the continuation of the intersecting
          // sidewalk, beyond the widest transverse carriageway.
          let crossWidth = 0;
          for (const a of adj) {
            const lateral = (world.nodeX[a.to] - ux) * px + (world.nodeY[a.to] - uz) * pz;
            if (Math.abs(lateral) > .5 * a.len) crossWidth = Math.max(crossWidth, a.w);
          }
          if (!crossWidth) continue;
          const dist = crossWidth * .5 + 1.65;
          const limit = world.adj[e.to].length >= 3 ? L * .5 : L;
          if (dist + 1.5 > limit) continue;
          const ccx = ux + dx * dist;
          const ccz = uz + dz * dist;
          const usable = Math.min(e.w - 0.9, 13.5);
          if (usable < 2.4) continue;
          // At a surveyed junction only the stop bar is added, behind a crossing that really exists on this arm.
          let stopD = dist + 2.15;
          if (surveyed) {
            let nearest = 26;
            mappedStops.some(ux, uz, Math.hypot(26, e.w / 2), (x, z) => {
              const along = (x - ux) * dx + (z - uz) * dz;
              if (along > 2 && along < nearest && Math.abs((x - ux) * px + (z - uz) * pz) < e.w / 2) nearest = along;
              return false;
            });
            if (nearest === 26) continue;
            stopD = nearest + 2.15;
          } else {
            if (painted.some(ccx, ccz, 5.5)) continue;
            painted.add(ccx, ccz);
          }
          const step = 0.92;
          const count = Math.max(2, Math.min(16, Math.floor(usable / step)));
          const y = roadY(e.cls) + 0.011;
          for (let k = 0; k < count && !surveyed && !aerial; k++) {
            const lat = (k - (count - 1) / 2) * step;
            markQuad(ccx + px * lat, ccz + pz * lat, dx, dz, 1.42, 0.23, y);
          }
          // Stop bar just before the crossing (2 m further from the junction).
          // Only approaching traffic stops. Express both parking strips in
          // the directed edge's frame, even when it reverses the OSM way.
          // Turn lanes make a junction wider than its mapped streets: back the bar out of the crossing traffic.
          if (aerial) for (let k = 0; k < 14 && world.isInsideAnyRoad(ux + dx * stopD, uz + dz * stopD, 0.8, e.roadIdx); k++) stopD += 1;
          if (stopD + .6 < limit && e.oneway <= 0 && !(aerial && world.isInsideAnyRoad(ux + dx * stopD, uz + dz * stopD, 0.8, e.roadIdx))) {
            const road = world.roads[e.roadIdx];
            const lo = -e.w / 2 + ((e.fwd ? road.parkL : road.parkR) ? 2.3 : .25);
            const hi = e.w / 2 - ((e.fwd ? road.parkR : road.parkL) ? 2.3 : .25);
            const approach = leftHand ? 1 : -1;
            const mid = (lo + hi) / 2;
            const off = e.oneway ? mid : mid + approach * (hi - lo) / 4;
            const barW = (hi - lo) / (e.oneway ? 1 : 2);
            const bx = ux + dx * stopD + px * off;
            const bz = uz + dz * stopD + pz * off;
            if (barW > 1 && !bars.some(bx, bz, 9)) markQuad(bx, bz, dx, dz, .2, barW * .5, y);
          }
        }
      }
    }

    // Painted lines between parking bays.
    for (let i = 0, b = world.raw.bays ?? []; i + 2 < b.length; i += 3) {
      const a = b[i + 2] * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      for (const o of [-1.37, 1.37]) addPaintRibbon([b[i] - s * o - c * 2.5, b[i + 1] + c * o - s * 2.5, b[i] - s * o + c * 2.6, b[i + 1] + c * o + s * 2.6], 0, 0.1, 1e6, 1, mark, 0.014);
    }
    // Surveyed footpaths that keep their distance from the kerb.
    for (const w of world.raw.walks ?? []) addRibbon(w.p, w.w, { pos: sidewalkPos, color: sidewalkCol, uv: sidewalkUv, uvScale: 4.2, y: 0.032 }, 0.4);

    // Promenade ring along the river edge + its quay wall.
    if (!aerial) {
      const rIn = world.playRadius - 8, rOut = world.playRadius, yTop = 0.2, yBot = 0.01;
      const segs = 256;
      for (let s = 0; s < segs; s++) {
        const a0 = (s / segs) * Math.PI * 2, a1 = ((s + 1) / segs) * Math.PI * 2;
        const pIn0: [number, number] = [Math.cos(a0) * rIn, Math.sin(a0) * rIn];
        const pOut0: [number, number] = [Math.cos(a0) * rOut, Math.sin(a0) * rOut];
        const pIn1: [number, number] = [Math.cos(a1) * rIn, Math.sin(a1) * rIn];
        const pOut1: [number, number] = [Math.cos(a1) * rOut, Math.sin(a1) * rOut];
        // top (facing up)
        const top = [pIn0, pOut0, pOut1, pIn1];
        const crossY = (top[1][1] - top[0][1]) * (top[2][0] - top[0][0]) - (top[1][0] - top[0][0]) * (top[2][1] - top[0][1]);
        const order = crossY >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        for (const k of order) {
          const [x, z] = top[k];
          sidewalkPos.push(x, yTop, z); sidewalkCol.push(1, 1, 1); sidewalkNormals.push(0, 1, 0); sidewalkUv.push(x / 4.2, z / 4.2);
        }
        // quay wall (both faces) visible from the river side and the promenade lip.
        const pa = [pOut0[0], yTop, pOut0[1]], pb = [pOut1[0], yTop, pOut1[1]];
        const pc = [pOut1[0], yBot, pOut1[1]], pd = [pOut0[0], yBot, pOut0[1]];
        for (const dir of [1, -1]) {
          const nx = Math.cos((a0 + a1) * 0.5) * dir, nz = Math.sin((a0 + a1) * 0.5) * dir;
          const tri1 = orient(pa, pb, pc, nx, 0, nz), tri2 = orient(pa, pc, pd, nx, 0, nz);
          for (const vtx of [...tri1, ...tri2]) {
            curbPos.push(vtx[0], vtx[1], vtx[2]); curbCol.push(1, 1, 1); curbNormals.push(nx, 0, nz);
            curbUv.push((vtx[0] + vtx[2]) / 3.4, vtx[1] / 1.4);
          }
        }
      }
    }

    this.roadKinds = new Uint8Array(roadKinds);
    sidewalkNormals.length = 0;
    upNormals(sidewalkPos.length / 3, sidewalkNormals);
    upNormals(roadPos.length / 3, roadNormals);
    upNormals(cobblePos.length / 3, cobbleNormals);

    // Sidewalk material: the paving style differs by city (scored concrete, stone slabs, interlocking pavers, setts).
    const { set: walkSet, repeat: walkRep } = cityPaving(P, this.arch.id);
    const walkTex = cloneSet(walkSet);
    for (const t of [walkTex.map, walkTex.normalMap, walkTex.roughnessMap]) t.repeat.set(walkRep, walkRep);
    this.walkTextures = walkTex;
    this.sidewalkMat = new THREE.MeshStandardMaterial({
      map: walkTex.map, normalMap: walkTex.normalMap, roughnessMap: walkTex.roughnessMap,
      vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0.35,
    });
    this.sidewalkMat.normalScale.set(0.8, 0.8);
    const lampLit = (shader: THREE.WebGLProgramParametersWithUniforms) => {
      Object.assign(shader.uniforms, this.lampUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPosL;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPosL = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vWPosL;\n${LAMP_FRAG_PARS}`)
        .replace('#include <lights_fragment_end>', lampLightChunk('vWPosL'));
    };
    this.sidewalkMat.onBeforeCompile = lampLit;
    this.sidewalkMat.customProgramCacheKey = () => 'worlddrive-walk-v2';
    this.sidewalkMesh = new THREE.Mesh(makeColoredGeo(sidewalkPos, sidewalkNormals, sidewalkCol, sidewalkUv), this.sidewalkMat);
    this.sidewalkMesh.name = 'sidewalks';
    this.sidewalkMesh.receiveShadow = true;
    this.group.add(this.sidewalkMesh);

    this.curbMat = new THREE.MeshStandardMaterial({
      map: P.concrete.map, normalMap: P.concrete.normalMap, roughnessMap: P.concrete.roughnessMap,
      roughness: 1, metalness: 0, envMapIntensity: 0.3,
    });
    this.curbMesh = new THREE.Mesh(makeColoredGeo(curbPos, curbNormals, curbCol, curbUv), this.curbMat);
    this.curbMesh.name = 'curbs-quay';
    this.curbMesh.receiveShadow = true;
    this.curbMesh.castShadow = false;
    this.group.add(this.curbMesh);
    this.buildDecks();
    if (gutter.pos.length) {
      const mesh = new THREE.Mesh(makeColoredGeo(gutter.pos, gutter.norm, null, gutter.uv), this.curbMat);
      mesh.name = 'gutters';
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }

    const tarmac = getSurface('asphalt') ? cloneSet(P.asphalt) : P.asphalt;
    // Ribbon UVs span 7.2 m; the authored aggregate tile covers 2.4 m.
    if (tarmac !== P.asphalt) for (const t of [tarmac.map, tarmac.normalMap, tarmac.roughnessMap]) t.repeat.set(3, 3);
    this.roadMat = new THREE.MeshStandardMaterial({
      vertexColors: true, map: tarmac.map, normalMap: tarmac.normalMap, roughnessMap: tarmac.roughnessMap,
      roughness: 1.0, metalness: 0.02, envMapIntensity: 0.55,
    });
    this.roadMat.normalScale.set(0.7, 0.7);
    this.roadUniforms.uDetail.value = P.asphaltDetail;
    this.roadMat.onBeforeCompile = (shader) => {
      // The lamp map must be bound too: an unassigned sampler falls back to unit 0, clashes with the shadow sampler and the
      // driver rejects the whole road draw (GL_INVALID_OPERATION), leaving the bare ground plane on screen.
      Object.assign(shader.uniforms, this.roadUniforms, this.lampUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aRoad;\nvarying vec4 vRoad;\nvarying vec3 vWPosR;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = aRoad;\nvWPosR = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec4 vRoad;\nvarying vec3 vWPosR;\nuniform sampler2D uDetail;\nuniform float uWet;\nuniform float uPatched;\n${LAMP_FRAG_PARS}`)
        .replace('#include <map_fragment>', ROAD_FRAG_MAP)
        .replace('#include <color_fragment>', `#include <color_fragment>\n${ROAD_FRAG_COLOR}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${ROAD_FRAG_ROUGH}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${ROAD_FRAG_NORMAL}`)
        .replace('#include <lights_fragment_end>', lampLightChunk('vWPosR'));
    };
    this.roadMat.customProgramCacheKey = () => 'worlddrive-roads-v3';
    if (roadPos.length) {
      const geo = makeColoredGeo(roadPos, roadNormals, roadCol, roadUv, { aKind: { array: roadKinds, size: 1 }, aRoad: { array: roadRoad, size: 4 } });
      this.roadMesh = new THREE.Mesh(geo, this.roadMat);
      this.roadMesh.name = 'roads';
      this.roadMesh.receiveShadow = true;
      this.group.add(this.roadMesh);
    } else this.roadMesh = null;

    this.cobbleMat = new THREE.MeshStandardMaterial({
      map: P.cobble.map, normalMap: P.cobble.normalMap, roughnessMap: P.cobble.roughnessMap,
      roughness: 1, metalness: 0.01, envMapIntensity: 0.5, color: '#ffffff',
    });
    this.cobbleMat.normalScale.set(1.0, 1.0);
    this.cobbleMat.onBeforeCompile = lampLit;
    this.cobbleMat.customProgramCacheKey = () => 'worlddrive-walk-v2';
    if (aerial) Object.assign(this.cobbleMat, cloneSet(P.walkPavers));
    if (mulch.pos.length) {
      const bed = new THREE.Mesh(makeColoredGeo(mulch.pos, mulch.norm, null, mulch.uv), new THREE.MeshStandardMaterial({ map: mulchTexture(), roughness: 1 }));
      bed.receiveShadow = true; bed.matrixAutoUpdate = false;
      this.group.add(bed);
    }
    if (pads.pos.length) {
      const padMesh = new THREE.Mesh(makeColoredGeo(pads.pos, pads.norm, null, pads.uv), new THREE.MeshStandardMaterial({ map: tactileTexture(), roughness: 0.85 }));
      padMesh.receiveShadow = true; padMesh.matrixAutoUpdate = false;
      this.group.add(padMesh);
    }
    if (greyPavers.pos.length) {
      const mat = new THREE.MeshStandardMaterial({ map: greyPaverTexture(), roughness: 0.9 });
      mat.onBeforeCompile = lampLit;
      mat.customProgramCacheKey = () => 'worlddrive-grey-pavers';
      const lane = new THREE.Mesh(makeColoredGeo(greyPavers.pos, greyPavers.norm, null, greyPavers.uv), mat);
      lane.receiveShadow = true;
      this.group.add(lane);
    }
    if (pavers.pos.length) {
      const paverMesh = new THREE.Mesh(makeColoredGeo(pavers.pos, pavers.norm, null, pavers.uv), this.cobbleMat);
      paverMesh.name = 'paver-medians';
      paverMesh.receiveShadow = true;
      this.group.add(paverMesh);
    }
    if (cobblePos.length) {
      const geo = makeColoredGeo(cobblePos, cobbleNormals, null, cobbleUv);
      this.cobbleMesh = new THREE.Mesh(geo, this.cobbleMat);
      this.cobbleMesh.name = 'cobbles';
      this.cobbleMesh.receiveShadow = true;
      this.group.add(this.cobbleMesh);
    } else this.cobbleMesh = null;

    this.markingMat = new THREE.MeshStandardMaterial({
      map: makeMarkingTexture(), color: '#ebe8df', transparent: true, opacity: 0.86, depthWrite: false,
      roughness: 0.72, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    // Paint wears through in patches at road scale, across individual stripes.
    const weatherPaint = (mat: THREE.MeshStandardMaterial) => {
      mat.onBeforeCompile = shader => {
        shader.uniforms.uRoadWear = this.roadUniforms.uDetail;
        shader.vertexShader = 'varying vec2 wdPaintXZ;\n' + shader.vertexShader.replace(
          '#include <begin_vertex>', '#include <begin_vertex>\nwdPaintXZ = position.xz;');
        shader.fragmentShader = 'uniform sampler2D uRoadWear; varying vec2 wdPaintXZ;\n' + shader.fragmentShader.replace(
          '#include <map_fragment>', `#include <map_fragment>
          vec4 wdWear = texture2D(uRoadWear, wdPaintXZ / 9.2);
          float wdChips = texture2D(uRoadWear, wdPaintXZ.yx / 1.6).r;
          diffuseColor.a *= .98 - .56 * smoothstep(.52, .70, wdWear.r * .56 + wdChips * .44);
          diffuseColor.a *= 1. - .65 * wdWear.g;`);
      };
    };
    weatherPaint(this.markingMat);
    if (mark.pos.length) {
      this.markingMesh = new THREE.Mesh(makeColoredGeo(mark.pos, mark.norm, null, mark.uv), this.markingMat);
      this.markingMesh.name = 'road-markings';
      this.markingMesh.receiveShadow = true;
      this.markingMesh.renderOrder = 2;
      this.group.add(this.markingMesh);
    } else this.markingMesh = null;
    if (markYellow.pos.length) {
      const ym = this.markingMat.clone();
      weatherPaint(ym);
      ym.color.set('#e2b33c');
      this.markingYellowMat = ym;
      const yMesh = new THREE.Mesh(makeColoredGeo(markYellow.pos, markYellow.norm, null, markYellow.uv), ym);
      yMesh.name = 'road-markings-yellow';
      yMesh.receiveShadow = true;
      yMesh.renderOrder = 2;
      this.group.add(yMesh);
    }
    if (markBlack.pos.length) {
      const bm = this.markingMat.clone();
      weatherPaint(bm);
      bm.color.set('#1b1b1c');
      const mesh = new THREE.Mesh(makeColoredGeo(markBlack.pos, markBlack.norm, null, markBlack.uv), bm);
      mesh.name = 'road-markings-black';
      mesh.receiveShadow = true;
      mesh.renderOrder = 2;
      this.group.add(mesh);
    }

    /* ------------------------------ Buildings ------------------------------ */
    const built = buildCityLandmarks(world);
    this.landmarkBatch = built?.batch ?? null;
    this.buildBuildings();

    /* ------------------------------ Hand-modelled landmarks ------------------------------ */
    built?.batch.build(this.group, { shadows: true, facadeUniforms: this.buildingUniforms, lampUniforms: this.lampUniforms });

    /* ------------------------------ Street trees ------------------------------ */
    this.treeIsPalm = this.arch.trees === 'palm';
    this.streetTrees = this.generateStreetTrees();
    for (let i = this.extraTrees.length - 2; i >= 0; i -= 2) {
      if (this.waterfront.isSeaward(this.extraTrees[i], this.extraTrees[i + 1], 30)) this.extraTrees.splice(i, 2);
    }
    this.buildTrees();
    this.buildPoolCages();

    /* ------------------------------ Street lamps ------------------------------ */
    this.buildLamps();
    this.buildLampMap();

    /* ------------------------------ Traffic signals, street blades & city props ------------------------------ */
    {
      const built = buildStreetFurniture(world, this.arch, { shadows: true, streetTrees: this.streetTrees });
      this.streetFurniture = built.group;
      this.signals = built.signals;
      this.group.add(built.group);
    }

    /* ------------------------------ Sidewalk pedestrians ------------------------------ */
    this.pedestrians = new PedestrianSystem(world, aerial ? (world.roads.filter((r) => r.kerbs).length > 90 ? 70 : 28) : 135, { signals: this.signals, landmarks: this.resolvedLandmarks, detail: this.detail });
    this.group.add(this.pedestrians.group);
    this.group.add(this.waterfront.group);

    /* ------------------------------ Distant skyline across the river ------------------------------ */
    if (aerial) this.skylineMat = new THREE.MeshStandardMaterial();
    else this.buildOuterSkyline();

    // Placeholder initialised by applyLook at the end of construction.
    this.treeMat = this.treeCrownMats[0] || new THREE.MeshStandardMaterial();
    this.applyLook({ day: true, condition: 'clear', lampsOn: false });
  }

  /* ================================================================ Buildings ================================================================ */

  /** Bridges and embankments under raised roads: decks with parapets on piers over water, grassed slopes on land. */
  private buildDecks(): void {
    const pos: number[] = [], norm: number[] = [], uv: number[] = [], bank: number[] = [], bankN: number[] = [];
    type V = [number, number, number];
    const quad = (a: V, b: V, c: V, d: V, n: V, out = pos, outN = norm) => {
      for (const tri of [orient(a, b, c, ...n), orient(a, c, d, ...n)]) for (const v of tri) {
        out.push(v[0], v[1], v[2]); outN.push(...n);
        // Texture runs along the wall, whatever way the bridge points.
        if (out === pos) uv.push(...(n[1] ? [v[0] / 3.4, v[2] / 3.4] : [(v[2] * n[0] - v[0] * n[2]) / 3.4, v[1] / 3.4]));
      }
    };
    const box = (x: number, z: number, ux: number, uz: number, hx: number, hz: number, y0: number, y1: number) => {
      const at = (s: number, t: number, y: number): V => [x + ux * hx * s - uz * hz * t, y, z + uz * hx * s + ux * hz * t];
      for (const s of [1, -1]) {
        quad(at(s, -1, y0), at(s, 1, y0), at(s, 1, y1), at(s, -1, y1), [ux * s, 0, uz * s]);
        quad(at(-1, s, y0), at(1, s, y0), at(1, s, y1), at(-1, s, y1), [-uz * s, 0, ux * s]);
      }
      quad(at(-1, -1, y1), at(1, -1, y1), at(1, 1, y1), at(-1, 1, y1), [0, 1, 0]);
    };
    for (const r of this.world.roads) {
      if (!r.lift) continue;
      const n = r.pts.length / 2;
      // Mitred side directions, so parapets stay continuous round a curve.
      const side: [number, number][] = [];
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = r.pts[b * 2] - r.pts[a * 2], dz = r.pts[b * 2 + 1] - r.pts[a * 2 + 1], l = Math.hypot(dx, dz) || 1;
        side.push([-dz / l, dx / l]);
      }
      let since = 13;
      for (let i = 0; i + 1 < n; i++) {
        const x0 = r.pts[i * 2], z0 = r.pts[i * 2 + 1], x1 = r.pts[i * 2 + 2], z1 = r.pts[i * 2 + 3], h0 = r.lift[i], h1 = r.lift[i + 1], len = Math.hypot(x1 - x0, z1 - z0);
        if (Math.max(h0, h1) < 0.12 || len < 0.05) continue;
        for (const s of [1, -1]) {
          const o = r.width / 2 + ((r.kerbs ?? 0) & (s === 1 ? 2 : 1) ? 2.4 : 0.42);
          const at = (k: 0 | 1, d: number, y: number): V => k ? [x1 + side[i + 1][0] * s * d, y, z1 + side[i + 1][1] * s * d] : [x0 + side[i][0] * s * d, y, z0 + side[i][1] * s * d];
          const nx = side[i][0] * s, nz = side[i][1] * s;
          if (r.bridge) {
            quad(at(0, o + 0.3, h0 - 1.25), at(1, o + 0.3, h1 - 1.25), at(1, o + 0.3, h1 + 0.84), at(0, o + 0.3, h0 + 0.84), [nx, 0, nz]);
            quad(at(0, o, h0), at(1, o, h1), at(1, o + 0.1, h1 + 0.84), at(0, o + 0.1, h0 + 0.84), [-nx, 0, -nz]);
            quad(at(0, o + 0.1, h0 + 0.84), at(1, o + 0.1, h1 + 0.84), at(1, o + 0.3, h1 + 0.84), at(0, o + 0.3, h0 + 0.84), [0, 1, 0]);
            quad(at(0, 0, h0 - 1.25), at(1, 0, h1 - 1.25), at(1, o + 0.3, h1 - 1.25), at(0, o + 0.3, h0 - 1.25), [0, -1, 0]);
          } else {
            const l = Math.hypot(1, 1.9), b0 = o + 0.5 + h0 * 1.9, b1 = o + 0.5 + h1 * 1.9;
            quad(at(0, r.width / 2, h0 + 0.03), at(1, r.width / 2, h1 + 0.03), at(1, o + 0.5, h1), at(0, o + 0.5, h0), [0, 1, 0], bank, bankN);
            quad(at(0, o + 0.5, h0), at(1, o + 0.5, h1), at(1, b1, -0.05), at(0, b0, -0.05), [nx / l, 1.9 / l, nz / l], bank, bankN);
          }
        }
        since += len;
        const h = (h0 + h1) / 2;
        if (r.bridge && h > 2.6 && since > 26) {
          const x = (x0 + x1) / 2, z = (z0 + z1) / 2, ux = (x1 - x0) / len, uz = (z1 - z0) / len, hw = r.width / 2 + 0.3;
          if (this.world.isInsideAnyRoad(x, z, 1.5, r.idx)) continue;
          since = 0;
          box(x, z, ux, uz, 0.75, hw, h - 2.4, h - 1.2);
          for (const t of [-0.72, 0, 0.72]) box(x - uz * hw * t, z + ux * hw * t, ux, uz, 0.46, 0.46, -0.6, h - 2.3);
        }
      }
    }
    // Where the kerb line drops at a crossing the water would show through: carry a slab below the whole bridge.
    for (const r of this.world.roads) {
      if (r.lift) continue;
      const P = r.pts, o = r.width / 2 + sidewalkWidthFor(r.cls) - 0.1;
      for (let i = 0; i + 3 < P.length; i += 2) {
        const dx = P[i + 2] - P[i], dz = P[i + 3] - P[i + 1], l = Math.hypot(dx, dz), steps = Math.max(1, Math.ceil(l / 8));
        if (l < 0.05) continue;
        for (let k = 0; k < steps; k++) {
          const ax = P[i] + dx * k / steps, az = P[i + 1] + dz * k / steps, bx = P[i] + dx * (k + 1) / steps, bz = P[i + 1] + dz * (k + 1) / steps;
          if (!this.world.isWaterAt((ax + bx) / 2, (az + bz) / 2, true)) continue;
          for (const s of [1, -1]) {
            const ux = -dz / l * s, uz = dx / l * s, i0 = r.width / 2 - 0.5;
            quad([ax + ux * i0, 0.034, az + uz * i0], [bx + ux * i0, 0.034, bz + uz * i0], [bx + ux * o, 0.034, bz + uz * o], [ax + ux * o, 0.034, az + uz * o], [0, 1, 0]);
          }
        }
      }
    }
    // Flat street bridges: a stone parapet with a coping behind the pavement, solid enough to stop a car.
    for (const c of this.world.waterCrossings((cls) => sidewalkWidthFor(cls) - 0.2)) {
      const H = 0.98, W = 0.36, m = c.nx.length;
      const at = (i: number, d: number, y: number): V => [c.pts[i * 2] + c.nx[i] * d, y, c.pts[i * 2 + 1] + c.ny[i] * d];
      for (let i = 0; i < m; i++) this.world.solids.add({ x: at(i, W / 2, 0)[0], y: at(i, W / 2, 0)[2], r: 0.3, h: H });
      for (let i = 0; i + 1 < m; i++) {
        const nx = c.nx[i], nz = c.ny[i], j = i + 1;
        this.world.solids.add({ x: (at(i, W / 2, 0)[0] + at(j, W / 2, 0)[0]) / 2, y: (at(i, W / 2, 0)[2] + at(j, W / 2, 0)[2]) / 2, r: 0.3, h: H });
        quad(at(i, 0, 0), at(j, 0, 0), at(j, 0, H - 0.14), at(i, 0, H - 0.14), [-nx, 0, -nz]);
        quad(at(i, W, -1.6), at(j, W, -1.6), at(j, W, H - 0.14), at(i, W, H - 0.14), [nx, 0, nz]);
        quad(at(i, -0.07, H - 0.14), at(j, -0.07, H - 0.14), at(j, -0.07, H), at(i, -0.07, H), [-nx, 0, -nz]);
        quad(at(i, W + 0.07, H - 0.14), at(j, W + 0.07, H - 0.14), at(j, W + 0.07, H), at(i, W + 0.07, H), [nx, 0, nz]);
        quad(at(i, -0.07, H), at(j, -0.07, H), at(j, W + 0.07, H), at(i, W + 0.07, H), [0, 1, 0]);
      }
      for (const i of [0, m - 1]) {
        const ux = c.ny[i], uz = -c.nx[i], p = at(i, W / 2, 0);
        box(p[0], p[2], ux, uz, 0.3, 0.3, -1.6, H + 0.22);
      }
    }
    if (pos.length) {
      const concrete = new THREE.MeshStandardMaterial({ map: this.curbMat.map, normalMap: this.curbMat.normalMap, roughness: 0.92, color: '#f4efe4', envMapIntensity: 0.4 });
      const mesh = new THREE.Mesh(makeColoredGeo(pos, norm, null, uv), concrete);
      mesh.name = 'bridges'; mesh.castShadow = true; mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    if (bank.length && this.aerialMat) {
      const mesh = new THREE.Mesh(makeColoredGeo(bank, bankN, null, null), this.aerialMat);
      mesh.name = 'embankments'; mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  /** Garage door and front door on the side of a house that looks at the street. */
  private addHouseFront(w: BGeo, edges: WallEdge[], eave: number, seed: number, wall: THREE.Color, roof: THREE.Color, drives: Map<string, number[]>): void {
    let front: WallEdge | null = null, best = 42, drive: number[] | null = null, along = 0;
    for (const e of edges) {
      for (let i = Math.floor(Math.min(e.ox, e.ox + e.tx * e.len)) - 1; !drive && i <= Math.max(e.ox, e.ox + e.tx * e.len) + 1; i++)
        for (let j = Math.floor(Math.min(e.oz, e.oz + e.tz * e.len)) - 1; j <= Math.max(e.oz, e.oz + e.tz * e.len) + 1; j++) {
          const d = drives.get(`${i},${j}`);
          if (!d) continue;
          const dx = d[0] - e.ox, dz = d[1] - e.oz, s = dx * e.tx + dz * e.tz, r = d[2] * Math.PI / 180;
          if (s < 0 || s > e.len || Math.abs(dx * e.nx + dz * e.nz) > 0.6 || Math.cos(r) * e.nx + Math.sin(r) * e.nz < 0.9) continue;
          drive = d; front = e; along = s;
        }
    }
    if (!drive) for (const e of edges) {
      if (e.len < 5.6) continue;
      const x = e.ox + e.tx * e.len / 2, z = e.oz + e.tz * e.len / 2;
      for (let d = 3; d < best; d += 2.5) if (this.world.isInsideAnyRoad(x + e.nx * d, z + e.nz * d, 0.4)) { best = d - Math.min(4, e.len * 0.2); front = e; break; }
    }
    if (!front) return;
    const e: WallEdge = front, high = Math.min(2.2, eave - 0.25);
    const wide = drive ? (drive[3] > 3.9 && e.len > 5.6 ? 4.9 : 2.7) : e.len > 9 ? 4.9 : 2.7;
    const g0 = drive ? clamp(along - wide / 2, 0.4, Math.max(0.4, e.len - wide - 0.4)) : rand(seed * 3.7) < 0.5 ? e.len - wide - 0.7 : 0.7;
    const right = g0 + wide / 2 > e.len / 2;
    if (drive) {
      // Poured in slabs about three metres long, each weathered a little differently.
      const w0 = clamp(drive[3], 3, 9), s0 = along - w0 / 2, n = Math.max(1, Math.round(drive[4] / 3.2)), step = drive[4] / n;
      for (let k = 0; k < n; k++) for (const h of w0 > 4.2 ? [0, 1] : [0]) {
        const half = w0 > 4.2 ? w0 / 2 : w0, tone = detailCtx(new THREE.Color(drive[5]).lerp(C('#b9b5ab'), 0.35).multiplyScalar(0.93 + rand(seed + k * 3.3 + h * 9.1) * 0.1), seed, 4);
        const a = s0 + h * half + 0.012, b = s0 + (h + 1) * half - 0.012, d0 = k * step + 0.012, d1 = (k + 1) * step - 0.012, y = 0.045;
        w.quad(wallPoint(e, a, y, d1), wallPoint(e, b, y, d1), wallPoint(e, b, y, d0), wallPoint(e, a, y, d0), 0, 1, 0, tone);
      }
    }
    const trim = detailCtx(C('#efece5'), seed, 4), dark = detailCtx(C('#8d8a83'), seed, 4);
    addWallBox(w, e, g0 - 0.12, g0 + wide + 0.12, 0, high + 0.12, 0, 0.05, trim);
    const door = detailCtx(C(['#f0eee8', '#e4dccd', '#d8d2c6', '#c4b7a4'][Math.floor(rand(seed * 5.1) * 4)]), seed, 4);
    for (let k = 0; k < 4; k++) addWallBox(w, e, g0, g0 + wide, 0.03 + k * high / 4, (k + 1) * high / 4 - 0.012, 0.04, 0.085, door);
    addWallBox(w, e, g0, g0 + wide, 0, high, 0.03, 0.06, dark);
    if (e.len < wide + 3.4) return;
    const d0 = right ? g0 - 2.4 : g0 + wide + 1.4;
    addWallBox(w, e, d0 - 0.1, d0 + 1.08, 0, 2.2, 0, 0.05, trim);
    addWallBox(w, e, d0, d0 + 0.98, 0.04, 2.1, 0.04, 0.08, detailCtx(C(['#7a3b2e', '#2f5560', '#4b3a2c', '#f0eee8', '#35506b'][Math.floor(rand(seed * 7.9) * 5)]), seed, 4));
    const slab = detailCtx(C('#c9c5bb'), seed, 4), kind = rand(seed * 2.3), out = 1.9, s0 = d0 - 0.95, s1 = d0 + 1.93;
    const x = e.ox + e.tx * d0 + e.nx * (out + 1), z = e.oz + e.tz * d0 + e.nz * (out + 1);
    // Entry porch: two stucco columns under a beam, most with a small gable run back into the main roof.
    if (kind > 0.72 || eave < 2.5 || eave > 5 || s0 < 0.1 || s1 > e.len - 0.1 || this.world.isInsideAnyRoad(x, z, 0.5)) { addWallBox(w, e, d0 - 0.5, d0 + 1.5, 0, 0.09, 0.02, 1.5, slab); return; }
    const stucco = detailCtx(wall.clone(), seed, 4);
    addWallBox(w, e, s0 - 0.1, s1 + 0.1, 0, 0.09, 0.02, out + 0.15, slab);
    for (const s of [s0, s1 - 0.36]) { addWallBox(w, e, s, s + 0.36, 0.09, eave - 0.3, out - 0.36, out, stucco); addWallBox(w, e, s - 0.05, s + 0.41, 0.09, 0.4, out - 0.41, out + 0.05, trim); }
    addWallBox(w, e, s0 - 0.04, s1 + 0.04, eave - 0.34, eave + 0.04, -0.3, out + 0.04, stucco, trim);
    const mid = (s0 + s1) / 2, half = (s1 - s0) / 2 + 0.3, rise = kind < 0.45 ? half * 0.5 : 0.32, y = eave + 0.02, tiles = roofCtx(roof, seed, roofingFor(roof)), l = Math.hypot(half, rise), back = -Math.min(3.2, rise * 2.6 + 0.7);
    for (const s of [-1, 1]) {
      const nx = e.tx * s * rise / l, nz = e.tz * s * rise / l;
      w.quad(wallPoint(e, mid + s * half, y, out + 0.3), wallPoint(e, mid + s * half, y, back), wallPoint(e, mid, y + rise, back), wallPoint(e, mid, y + rise, out + 0.3), nx, half / l, nz, tiles);
      w.quad(wallPoint(e, mid + s * half, y - 0.16, out + 0.3), wallPoint(e, mid, y + rise - 0.16, out + 0.3), wallPoint(e, mid, y + rise, out + 0.3), wallPoint(e, mid + s * half, y, out + 0.3), e.nx, 0, e.nz, trim);
    }
    w.tri(wallPoint(e, mid - half + 0.1, y, out + 0.02), wallPoint(e, mid + half - 0.1, y, out + 0.02), wallPoint(e, mid, y + rise - 0.05, out + 0.02), e.nx, 0, e.nz, stucco);
  }

  private buildBuildings(): void {
    const world = this.world;
    const arch = this.arch;
    // One mesh pair per city block of 260 m, so off-screen streets and distant facade detail cost nothing.
    const CHUNK = 260;
    const chunks = new Map<string, { shell: BGeo; detail: BGeo; x: number; z: number }>();
    const chunkAt = (x: number, z: number) => {
      const ix = Math.floor(x / CHUNK), iz = Math.floor(z / CHUNK), key = `${ix},${iz}`;
      let c = chunks.get(key);
      if (!c) { c = { shell: new BGeo(), detail: new BGeo(), x: (ix + 0.5) * CHUNK, z: (iz + 0.5) * CHUNK }; chunks.set(key, c); }
      return c;
    };
    const parts = world.raw.parts ?? [];
    /** Tallest part of each building, so a tower's podium gets the tower's style. */
    const partTop = new Map<number, number>();
    const siblings = new Map<number, typeof parts>();
    for (const p of parts) if (p.b != null) (siblings.get(p.b) ?? siblings.set(p.b, []).get(p.b)!).push(p);
    for (const p of parts) if (p.b != null) partTop.set(p.b, Math.max(partTop.get(p.b) ?? 0, p.h));
    const hidden = new Set<number>();
    const drives = new Map<string, number[]>(), surveyedDrives = world.raw.drives ?? [];
    for (let i = 0; i + 5 < surveyedDrives.length; i += 6) drives.set(`${Math.floor(surveyedDrives[i])},${Math.floor(surveyedDrives[i + 1])}`, surveyedDrives.slice(i, i + 6));
    const looks = new Map<number, FacadeLook>();
    const businesses = new PointGrid(24, world.raw.shops, 3);
    const surveyWalls: SurveyWall[] = [];
    const rememberWalls = (edges: WallEdge[], head: number, top: number, depth: number, fascia: number) => {
      if (!world.raw.survey?.shops?.length) return;
      for (const e of edges) if (e.len >= 2.5 && businesses.some(e.ox + e.tx * e.len / 2, e.oz + e.tz * e.len / 2, e.len / 2 + 25))
        surveyWalls.push({ e, head, top, depth, fascia });
    };
    const shopWalls: { e: WallEdge; gH: number; dw: BGeo; seed: number; taken: [number, number][] }[] = [];
    // Shopping-centre buildings: fronts are the walls with car parks before them.
    const bays = this.surveyed && world.raw.bays?.length ? new PointGrid(30, world.raw.bays, 3) : null;
    const stores: { pts: number[]; fronts: StoreFront[]; top: number; dw: BGeo; seed: number }[] = [];
    const buildStore = (w: BGeo, dw: BGeo, b: typeof world.buildings[number], corners: Corner[], h: number, wall: THREE.Color, seed: number): WallEdge[] => {
      const big = b.area > 4200, gH = Math.min(4.3, h * 0.66), wind = windingOf(corners);
      const lens = corners.map((a, i) => {
        const c = corners[(i + 1) % corners.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
        const nx = (c[1] - a[1]) / len * wind, nz = -(c[0] - a[0]) / len * wind;
        const x = (a[0] + c[0]) / 2, z = (a[1] + c[1]) / 2, out = pointInPoly(x + nx * 0.8, z + nz * 0.8, corners) ? -1 : 1;
        // Shops also show their windows to the street they stand on, though not to the service lane behind them.
        const street = !big && len > 9 && [9, 17, 25].some((d) => {
          const near = world.nearestRoad(x + nx * out * d, z + nz * out * d, 5);
          return !!near.road && !!near.name && near.road.cls >= 2 && near.road.cls !== 7;
        });
        // A surveyed entrance can face a short diagonal wall away from the parking bays.
        const signed = b.look.portal && len > 9 && world.raw.survey?.shops?.some(({ i }) => {
          if (i == null) return false;
          const dx = world.raw.shops![i] - x, dz = world.raw.shops![i + 1] - z;
          return Math.abs(dx * nx + dz * nz) < 3 && Math.abs(dx * nz - dz * nx) < len / 2;
        });
        return { len, signed, near: street || len > 9 && bays!.some(x + nx * out * 27, z + nz * out * 27, 13) };
      });
      const most = Math.max(...lens.map((l) => (l.near ? l.len : 0)), 0);
      const fronts: StoreFront[] = [];
      const PAINT = ['#bfa78c', '#ac917a', '#cdbfa6', '#a2a698', '#a48a7e', '#d8d2c6', '#9ea7a8', '#c2b193'];
      const isFront = lens.map((l) => l.signed || l.near && l.len > most * (big ? 0.55 : 0.3));
      const walls = addWallTier(w, corners, 0, h, wall, seed, FACADE_STYLES.STUCCO, gH, 3.2, 2.9, isFront.map((f) => (f ? (big ? 4 : 3) : 5)));
      let next = 0;
      lens.forEach((l, i) => {
        if (l.len < 0.05) return;
        const e = walls[next++];
        const front = isFront[i];
        if (!e || !front) return;
        const n = Math.max(1, Math.round(e.len / (big ? 46 : 24))), step = e.len / n, at: number[] = [];
        for (let k = 0; k < n; k++) {
          const mid = (k + 0.5) * step, half = Math.min(big ? 8.4 : 5.2 + rand(seed + k * 7.7) * 2, step * 0.44), top = h + (big ? 2.4 : 0.9 + rand(seed + k * 3.1) * 1.4);
          const paint = detailCtx(world.raw.id === 'bell-tower' || b.look.seen ? wall : C(PAINT[Math.floor(rand(seed * 1.7 + k * 5.3) * PAINT.length)]), seed + k, 4), trim = detailCtx(C('#efe8da'), seed + k, 4);
          const d = big ? 2.6 : 1.5, y = gH * 0.96;
          const shape = b.look.portal ?? 'square', frame = shape === 'frame';
          const steel = frame ? detailCtx(C('#46535d'), seed, 4) : trim;
          const rise = shape === 'arch' ? Math.min(half * 0.42, (top - y) * 0.46) : 0;
          const head = y + rise;
          for (const side of [-1, 1]) {
            if (frame) {
              const s = mid + side * (half - 0.14);
              addWallBox(dw, e, s - 0.14, s + 0.14, 0, top, d - 0.3, d, steel);
              continue;
            }
            const s = mid + side * (half - 0.55);
            addWallBox(dw, e, s - 0.55, s + 0.55, 0, head, 0, d, paint);
            addWallBox(dw, e, s - 0.7, s + 0.7, 0, 0.75, 0, d + 0.12, trim);
          }
          const inset = frame ? 0.28 : 0;
          addWallBox(dw, e, mid - half + inset, mid + half - inset, head, top, -0.6, d, paint);
          addWallBox(dw, e, mid - half - 0.25, mid + half + 0.25, top, top + 0.35, -0.8, d + 0.25, steel);
          const p = (s: number, height: number, depth = d) => wallPoint(e, mid + s, height, depth);
          if (rise) {
            // Circular soffit and a projecting rim. Leave the full rectangle above the crown for signs.
            const span = half - 1.1, radius = (span * span + rise * rise) / (2 * rise);
            const arc = (x: number) => head - radius + Math.sqrt(radius * radius - x * x);
            for (let j = 0; j < 20; j++) {
              const a = span * (j / 10 - 1), b = span * ((j + 1) / 10 - 1), lo = arc(a), hi = arc(b);
              const l = Math.hypot(b - a, hi - lo);
              dw.quad(p(a, lo), p(b, hi), p(b, head), p(a, head), e.nx, 0, e.nz, paint);
              dw.quad(p(a, lo, 0), p(b, hi, 0), p(b, hi, d + 0.08), p(a, lo, d + 0.08), e.tx * (hi - lo) / l, (a - b) / l, e.tz * (hi - lo) / l, trim);
              dw.quad(p(a, lo, d + 0.08), p(b, hi, d + 0.08), p(b, hi + 0.22, d + 0.08), p(a, lo + 0.22, d + 0.08), e.nx, 0, e.nz, trim);
            }
          } else addWallBox(dw, e, mid - half, mid + half, y, y + 0.22, 0, d + 0.08, steel);
          if (shape === 'gable') {
            const end = half + 0.25, base = top + 0.35, peak = base + end * 0.46;
            dw.tri(p(-end, base), p(end, base), p(0, peak), e.nx, 0, e.nz, paint);
            dw.tri(p(-end, base, -0.8), p(end, base, -0.8), p(0, peak, -0.8), -e.nx, 0, -e.nz, paint);
            for (const s of [-1, 1]) {
              dw.quad(p(s * end, base, -0.8), p(s * end, base, d + 0.25), p(0, peak, d + 0.25), p(0, peak, -0.8), s * e.tx * 0.418, 0.908, s * e.tz * 0.418, trim);
              dw.quad(p(s * end, base, d + 0.25), p(0, peak, d + 0.25), p(0, peak - 0.28, d + 0.25), p(s * end, base - 0.28, d + 0.25), e.nx, 0, e.nz, trim);
            }
          } else if (frame) {
            const glass = wallCtx(C('#7896a5'), seed, FACADE_STYLES.GLASS, 0, y, 1.6, e.tx, e.tz);
            dw.quad(p(-half, 0, d - 0.16), p(half, 0, d - 0.16), p(half, y, d - 0.16), p(-half, y, d - 0.16), e.nx, 0, e.nz, glass);
            for (let j = -3; j <= 3; j++) addWallBox(dw, e, mid + half * j / 4 - 0.05, mid + half * j / 4 + 0.05, 0, y, d - 0.18, d, steel);
          }
          (e.portals ??= []).push({ mid, half: half - inset, bottom: head + 0.22, top, depth: d });
          at.push(mid);
          // Flat canopy over the pavement between the entrances.
          if (!big && k + 1 < n) {
            (e.shades ??= []).push({ start: mid + half + 0.1, end: mid + step - half - 0.1, depth: 2.1 });
            addWallBox(dw, e, mid + half + 0.1, mid + step - half - 0.1, gH * 0.8, gH * 0.8 + 0.28, 0, 2.1, detailCtx(C('#6b6256'), seed, 3));
          }
        }
        fronts.push({ e, at, used: new Set() });
      });
      if (fronts.length) {
        stores.push({ pts: b.pts, fronts, top: h, dw, seed });
        for (const e of walls) e.fronts = fronts;
      }
      return walls;
    };
    const townName = TOWN_STREETS[world.raw.id], town: number[] = [];
    const oldTown = world.raw.id === 'fort-myers';
    if (townName) for (const r of world.roads) if (townName.test(r.name ?? '') && (!oldTown || r.cls === 8)) {
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const dx = r.pts[i + 2] - r.pts[i], dy = r.pts[i + 3] - r.pts[i + 1], l = Math.hypot(dx, dy) || 1;
        for (let s = 0; s < l; s += 6) town.push(r.pts[i] + dx * s / l, r.pts[i + 1] + dy * s / l);
      }
    }
    const townSpots = town.length ? new PointGrid(24, town, 2) : null;
    const accent = world.missions.map((m) => ({ x: m.x, y: m.y }));
    const seedBase = this.seed;
    const square = this.resolvedLandmarks.find(l => l.def.id === 'times-square');
    if (square) this.landmarkBatch?.begin(0, 0, 0);
    // A wall "faces the street" when the pavement and carriageway in front of it are real road space.
    const facesStreet = (e: WallEdge): boolean => {
      const mx = e.ox + e.tx * e.len * 0.5, mz = e.oz + e.tz * e.len * 0.5;
      return world.isInsideAnyRoad(mx + e.nx * 5, mz + e.nz * 5, 0.3) || world.isInsideAnyRoad(mx + e.nx * 8.5, mz + e.nz * 8.5, 0.3)
        || (e.len >= 7 && world.isInsideAnyRoad(mx + e.nx * 12, mz + e.nz * 12, 0.3));
    };

    const wrapLed = (baseEdges: WallEdge[], cx: number, cz: number, h: number, seed: number): void => {
      // Wrap the block at the real facade planes, below any tower setback.
      if (square && h > 11 && Math.hypot(cx - square.x, cz - square.y) < 145) {
        for (const e of baseEdges) {
          const x = e.ox + e.tx * e.len / 2, z = e.oz + e.tz * e.len / 2;
          const dx = square.x - x, dz = square.y - z;
          if (e.len < 3 || Math.hypot(dx, dz) > 108 || dx * e.nx + dz * e.nz < -6) continue;
          if (!facesStreet(e) && !world.isInsideAnyRoad(x + e.nx * 14, z + e.nz * 14, 1)) continue;
          this.landmarkBatch?.ledWall(x, z, Math.atan2(e.nx, e.nz), e.len, Math.min(36, h * .78), seed);
        }
      }
    };
    const dressStreet = (dw: BGeo, baseEdges: WallEdge[], look: Omit<FacadeLook, 'roofCol' | 'mapped'>, h: number, { r2, r3 }: { r2: number; r3: number }): void => {
      const { seed, style, wallCol, gH, fH, bay } = look;
      // ---- Street-level and facade detail: sign fascias, awnings, balconies, fire escapes ----
      if (h >= 5) {
        const streetEdges = baseEdges.filter((e) => e.len >= 3.2 && facesStreet(e));
        if (streetEdges.length) {
          if (gH > 0 && !look.lobby) for (const e of streetEdges) shopWalls.push({ e, gH, dw, seed, taken: [] });
          // The mapped business placards are cheap and remain visible on low.
          if (this.detail === 'low') return;
          const qSeed = Math.floor(seed * 16 + 0.5) / 16;
          const hasShops = !look.lobby && gH > 0 && style !== FACADE_STYLES.GLASS && h >= gH;
          const cellW = Math.max(3.3, bay * 1.38);
          const signBandH = clamp((0.92 * cellW) / 6, 0.085 * gH, 0.2 * gH);
          const signY0 = 0.915 * gH - signBandH;
          const fasciaCtx = detailCtx(C('#23272b'), seed, 3);
          const ironCtx = detailCtx(C('#1c1f22'), seed, 5);
          const railCtx = detailCtx(C('#1c1f22'), seed, 8);
          for (const e of streetEdges) {
            if (gH > 0 && (look.lobby || style === FACADE_STYLES.GLASS) && e.len > 7 && h > 12) {
              // Projecting transom and aluminium piers break up long curtain walls.
              addWallBox(dw, e, .04, e.len - .04, gH - .15, gH, 0, .42, fasciaCtx);
              if (look.lobby && e.len >= 9 && gH > 3.5) {
                const mid = e.len * .5;
                addWallBox(dw, e, mid - 2.65, mid + 2.65, 2.94, 3.10, 0, 1.64, fasciaCtx);
                addWallBox(dw, e, mid - 2.65, mid + 2.65, 2.98, 3.04, 1.64, 1.66, detailCtx(C('#bc9964'), seed, 4));
              }
              const spacing = Math.max(3.6, bay * 1.9);
              for (let s = (Math.ceil(e.u0 / spacing + qSeed * .37) - qSeed * .37) * spacing - e.u0;
                s < e.len - .15; s += spacing * 2) {
                if (s > .15) addWallBox(dw, e, s - .12, s + .12, .12, gH - .15, 0, .2, fasciaCtx);
              }
            }
            if (hasShops) {
              // A shallow signboard box; its front face is shaded as wall so the shop names land on it.
              addWallBox(dw, e, 0.02, e.len - 0.02, signY0, 0.915 * gH, 0.02, 0.12, fasciaCtx,
                // A checked building carries only its surveyed signs: plain band, no invented names.
                look.checked ? detailCtx(look.checked.trim ? mappedColour(look.checked.trim, 0.82) : wallCol.clone().multiplyScalar(0.94), seed, 4) : wallCtx(wallCol, seed, style, gH, fH, bay, e.tx, e.tz));
              if (look.checked?.awn === 'flat') {
                (e.shades ??= []).push({ start: 0.1, end: e.len - 0.1, depth: 2.1 });
                addWallBox(dw, e, 0.1, e.len - 0.1, gH * 0.715 - 0.24, gH * 0.715, 0, 2.1, fasciaCtx);
              }
              const k0 = Math.ceil((e.u0 + 0.2) / cellW + qSeed * 0.37), k1 = Math.floor((e.u0 + e.len - 0.2) / cellW + qSeed * 0.37);
              for (let k = k0; k <= k1; k++) {
                if (look.checked ? look.checked.awn !== 'cloth' : rand(seed * 3.3 + k * 17.7 + 0.5) > 0.42) continue;
                const s0 = (k - qSeed * 0.37) * cellW - e.u0 + cellW * 0.07, s1 = s0 + cellW * 0.86;
                if (s0 < 0.1 || s1 > e.len - 0.1) continue;
                const own = look.checked?.trim ? mappedColour(look.checked.trim, 0.82) : null;
                const ac = own ?? C(arch.shopSigns[Math.floor(rand(seed * 1.9 + k * 5.1 + 0.3) * arch.shopSigns.length) % arch.shopSigns.length]);
                addAwning(dw, e, s0, s1, gH * 0.715, 0.4 + rand(seed * 0.9 + k * 2.3) * 0.12, 1.15 + rand(seed * 0.7 + k * 9.1) * 0.35, detailCtx(ac, seed + k, own ? 4 : 1));
              }
            }
            if (arch.balconies && style === FACADE_STYLES.STONE && h >= gH + fH * 4.6 && e.len >= 5) {
              const slabCtx = detailCtx(wallCol.clone().multiplyScalar(1.03), seed, 4);
              for (const cy of [1, 4]) {
                const yF = gH + cy * fH;
                addWallBox(dw, e, 0.3, e.len - 0.3, yF - 0.15, yF, 0.02, 0.8, slabCtx);
                // Railing: front and back faces so it reads from both sides.
                dw.quad(wallPoint(e, 0.3, yF, 0.76, [0.3, 0]), wallPoint(e, e.len - 0.3, yF, 0.76, [e.len - 0.3, 0]), wallPoint(e, e.len - 0.3, yF + 0.95, 0.76, [e.len - 0.3, 1]), wallPoint(e, 0.3, yF + 0.95, 0.76, [0.3, 1]), e.nx, 0, e.nz, railCtx);
                dw.quad(wallPoint(e, 0.3, yF, 0.755, [0.3, 0]), wallPoint(e, e.len - 0.3, yF, 0.755, [e.len - 0.3, 0]), wallPoint(e, e.len - 0.3, yF + 0.95, 0.755, [e.len - 0.3, 1]), wallPoint(e, 0.3, yF + 0.95, 0.755, [0.3, 1]), -e.nx, 0, -e.nz, railCtx);
              }
            }
          }
          // Iron fire escapes on older walk-ups.
          const fireEscapeCity = arch.id === 'new-york' || arch.id === 'london';
          if (this.detail === 'high' && fireEscapeCity && (style === FACADE_STYLES.BRICK || style === FACADE_STYLES.DARK_BRICK || style === FACADE_STYLES.STONE) && h > 12 && h < 36 && r2 < (arch.id === 'new-york' ? 0.6 : 0.3)) {
            let best = streetEdges[0];
            for (const e of streetEdges) if (e.len > best.len) best = e;
            const levels: number[] = [];
            for (let cy = 1; gH + cy * fH < h - 1.4; cy++) levels.push(gH + cy * fH + 0.02);
            if (best.len >= 4.4 && levels.length >= 2) addFireEscape(dw, best, best.len * (0.36 + r3 * 0.28), levels, fH, ironCtx);
          }
        }
      }
    };

    for (const b of world.buildings) {
      const corners = cornersFromFlat(b.pts);
      const n = corners.length;
      if (n < 3) continue;
      const signed = polyAreaSigned(b.pts);
      if (Math.abs(signed) < 4) continue;
      // A bespoke landmark replaces the generic extrusion occupying its site.
      let hideForLandmark = false;
      for (const z of this.landmarkZones) {
        if (z.onlyLandmark && !b.landmark) continue;
        const ex = (b.cx - z.x) / z.rx, ey = (b.cy - z.y) / z.ry;
        // Centroid-in-ellipse catches the landmark footprint; the point-in-polygon fallback catches huge, mis-mapped
        // landmark relations (e.g. NYC's 494 x 732 m "Grand Central Terminal" polygon whose centroid lies far away).
        if (ex * ex + ey * ey <= 1 || (z.onlyLandmark && pointInPoly(z.x, z.y, b.pts))) { hideForLandmark = true; break; }
      }
      if (hideForLandmark || this.modelled?.replaces(b.pts, b.cx, b.cy)) { hidden.add(b.idx); continue; }
      const { shell: w, detail: dw } = chunkAt(b.cx, b.cy);
      const onTown = !!townSpots && corners.some((p, i) => {
        const q = corners[(i + 1) % n];
        return townSpots.some(p[0], p[1], 24) || townSpots.some((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 24);
      });
      const skirt = !b.look.w && !b.look.i?.length && !b.look.r && (b.look.lv === 1 || !b.look.lv && b.h < 8.2) ? b.look.mansard : undefined;
      const isTown = !skirt && onTown && !b.outlineOnly && !b.look.i?.length && (oldTown || !b.look.w) && b.h > 4.5 && b.h < 17 && b.area > (oldTown ? 90 : 260) && b.area < 9000
        && (!b.look.use || b.look.use === 'retail' || oldTown && b.look.use === 'home');
      const store = !skirt && !isTown && !!bays && !b.look.i?.length && !b.look.w && !b.outlineOnly && b.h > 3.4 && b.h < 15.5
        && (b.look.use === 'retail' ? b.area > 260 : !b.look.use && b.area > 1700)
        && bays.some(b.cx, b.cy, 38 + Math.sqrt(b.area) * 0.6);
      // Flats and hotels on this coast put a balcony on every unit.
      const flats = b.look.use === 'home' || b.look.use === 'hotel';
      const condo = this.surveyed && !store && !isTown && !(oldTown && onTown) && b.h > 8.5 && b.h < 90 && b.area > 230 && b.area < 6000
        && (flats || (!b.look.use && b.look.mt === undefined && rand(b.idx * 0.37 + 2.1) > (b.h > 20 ? 0 : b.h > 12 ? 0.12 : 0.3)));
      // Delivery stops stand out in the invented parts; a surveyed place keeps its measured buildings.
      const isAccent = !this.surveyed && !store && !condo && !isTown && (b.landmark || accent.some((m) => pointInPoly(m.x, m.y, b.pts) || Math.hypot(m.x - b.cx, m.y - b.cy) < 14));
      const [cx, cz] = centroidOf(corners);
      const bw = b.maxX - b.minX, bd = b.maxY - b.minY;
      const minDim = Math.max(3, Math.min(bw, bd));
      const h = clamp(isAccent ? Math.max(b.h, 12) : b.h, 2.4, 900);
      const styleH = Math.max(h, partTop.get(b.idx) ?? 0);
      // Small integer seeds survive the float32 trip to the shader exactly, so CPU and GPU agree on per-shop randomness.
      const seed = (b.idx * 17 + 3 + seedBase) % 1024;
      const r1 = rand(seed * 0.13 + 1.7);
      const r2 = rand(seed * 0.29 + 9.3);
      const r3 = rand(seed * 0.47 + 4.1);
      let style = pickFacadeStyle(arch, styleH, b.area, r1);
      if (isAccent) style = h >= 34 ? FACADE_STYLES.STONE : style === FACADE_STYLES.GLASS ? FACADE_STYLES.STONE : style;
      if (b.area < 45 && h > 35) style = FACADE_STYLES.STUCCO; // skinny towers look wrong
      if (arch.id === 'paris' && h < 34 && r2 < 0.9) style = FACADE_STYLES.STONE;
      if (arch.id === 'rome' && h < 30 && r3 < 0.82) style = (r1 < 0.55 ? FACADE_STYLES.STUCCO : FACADE_STYLES.STONE);

      const { use, lv } = b.look;
      if (use === 'civic' && (arch.id === 'paris' || arch.id === 'london' || arch.id === 'rome')) style = FACADE_STYLES.STONE;
      if (use === 'office' && arch.id === 'tokyo' && styleH > 60) style = r2 < .6 ? FACADE_STYLES.GLASS : FACADE_STYLES.RIBBON;
      const material = MATERIAL_STYLES[WALL_MATERIALS[b.look.mt ?? -1]];
      if (condo) style = FACADE_STYLES.STUCCO;
      else if (material == null && this.surveyed && b.look.w && b.area < 620 && (use === 'home' || !use)) style = FACADE_STYLES.STUCCO;
      else if (material != null) style = material === FACADE_STYLES.RIBBON && styleH < 20 ? FACADE_STYLES.STUCCO : material;

      // Wall / roof colours: mapped where known, otherwise from the city palette.
      const walls = styleWallPalette(arch, style);
      const hex = walls[Math.floor(r3 * walls.length) % walls.length];
      const wallCol = C(hex).offsetHSL((r2 - 0.5) * 0.012, (r1 - 0.5) * 0.04, (r3 - 0.5) * 0.06);
      if (isAccent) wallCol.lerp(C('#d8be98'), 0.42);
      // Bell Tower is one white-painted centre.
      if (store && world.raw.id === 'bell-tower' && !b.look.seen) wallCol.set('#e4e1d8').offsetHSL(0, 0, (r3 - 0.5) * 0.04);
      if (b.look.c && (b.look.seen || !(store && world.raw.id === 'bell-tower'))) wallCol.copy(tintFor(style, wallCol, b.look.c, !!b.look.seen));

      // Detailed dimensional rhythm passed to the facade shader.
      const styleDefs: Record<number, { fH: number; bay: number }> = {
        [FACADE_STYLES.STONE]: { fH: 3.15, bay: 2.78 },
        [FACADE_STYLES.BRICK]: { fH: 3.05, bay: 2.7 },
        [FACADE_STYLES.GLASS]: { fH: 3.65, bay: 1.95 },
        [FACADE_STYLES.RIBBON]: { fH: 3.45, bay: 3.15 },
        [FACADE_STYLES.STUCCO]: { fH: 3.1, bay: 2.85 },
        [FACADE_STYLES.TILE]: { fH: 3.15, bay: 2.6 },
        [FACADE_STYLES.CORRUGATED]: { fH: 2.9, bay: 2.45 },
        [FACADE_STYLES.DARK_BRICK]: { fH: 3.3, bay: 3.0 },
      };
      const sd = styleDefs[style] || styleDefs[FACADE_STYLES.STUCCO];
      // Treat mapped ground-floor businesses as evidence of mixed use, even in apartment blocks.
      const lobby = use === 'hotel' || use === 'office';
      // Small checked shops can have ordinary windows and a single street door.
      const shop = b.look.seen && !b.look.mansard && !store && !isTown && !(oldTown && onTown) && !condo
        && !b.look.i?.length && (!use || use === 'retail' || use === 'office') && (b.look.w || !b.look.r);
      const small = b.look.w ? b.area < 300 && h < 8.2 : b.area < 180 && (lv === 1 || !lv && h < 8.2);
      const cottage = shop && (b.look.front ? b.look.front === 'cottage' : small);
      const publicFront = !cottage && (shop && b.look.front === 'glass' || !!skirt || oldTown && onTown || use === 'retail' || use === 'hotel' || use === 'office' ||
        (use !== 'civic' && (businesses.some((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2,
          Math.hypot(bw, bd) / 2, (x, z) => pointInPoly(x, z, b.pts)) ||
          // In the surveyed suburbs an untagged small building is a house.
          (!use && !(this.surveyed && b.area < 620 && h < 9) && (style === FACADE_STYLES.GLASS || r3 < .25)))));
      // Shops along these roads have one tall storey: a sign band over the windows, no flats above.
      const single = !!skirt || publicFront && !condo && !(oldTown && onTown) && (lv === 1 || this.surveyed && !lv && h < 8.2 && (!use || use === 'retail'));
      const gH = single ? clamp(h * 0.7, 2.6, 4.2) : !condo && publicFront ? (h < 7.2 ? Math.max(2.6, h * 0.5) : 3.9 + r2 * .55) : 0;
      const upper = lv ? lv - Number(gH > 0) : 0;
      const measured = upper > 0 ? (h - gH) / upper : 0;
      const fH = single ? 60 : measured >= 2.4 && measured <= 5.8 ? measured : (this.surveyed && b.area > 700 && use !== 'home' && use !== 'hotel' && h < 18 ? 4.4 : sd.fH) * (0.97 + r1 * 0.08);
      const bay = sd.bay * (0.94 + r3 * 0.13);

      // Roof material kind: 0 flat/tar, 1 metal/zinc, 2 clay tile, 3 slate.
      looks.set(b.idx, { seed, style, wallCol, gH, fH, bay, lobby, roofCol: C(arch.roofs.flat[Math.floor(r1 * arch.roofs.flat.length) % arch.roofs.flat.length]), mapped: b.look });
      if (b.outlineOnly) continue;
      const roofShape = ROOF_SHAPES[b.look.r ?? -1];
      const courtyards = (b.look.i ?? []).map(cornersFromFlat);
      const flatRoofHex = arch.roofs.flat[Math.floor(r1 * arch.roofs.flat.length) % arch.roofs.flat.length];
      const zincHex = arch.roofs.zinc[Math.floor(r3 * arch.roofs.zinc.length) % arch.roofs.zinc.length];
      const tileHex = arch.roofs.tile[Math.floor(r2 * arch.roofs.tile.length) % arch.roofs.tile.length];
      const metalHex = arch.roofs.metal[Math.floor(r3 * arch.roofs.metal.length) % arch.roofs.metal.length];
      const slateHex = arch.roofs.slate[Math.floor(r1 * arch.roofs.slate.length) % arch.roofs.slate.length];

      const guess = !cottage && !skirt && roofShape === undefined && !courtyards.length;
      const wingRoof = this.surveyed && b.look.w && !courtyards.length ? b.look.w : null;
      const mappedRoof = !wingRoof && roofShape !== undefined && roofShape !== 'flat' && !courtyards.length;
      const hasMansard = guess && style === FACADE_STYLES.STONE && h > 8.5 && h < 34 && r2 < arch.mansard;
      const hasTileRoof = guess && style === FACADE_STYLES.STUCCO && h > 5.5 && h < 27 && r1 < arch.tileRoof && b.area > 70;
      const hasMetalRoof = guess && style === FACADE_STYLES.CORRUGATED && h > 4.5 && h < 24 && r2 < arch.metalRoof && b.area > 55;
      const hasSlateRoof = guess && (style === FACADE_STYLES.BRICK || style === FACADE_STYLES.STONE) && !hasMansard && h > 7 && h < 30 && r3 < arch.slateRoof && b.area > 90;
      // Setbacks are invented, so they are only used where the map does not describe real ones.
      const isTower = !parts.length && (h >= 48 && style !== FACADE_STYLES.STONE || (isAccent && h >= 44));
      const isGlass = style === FACADE_STYLES.GLASS;

      let signTop = h - 0.35, signHead = gH * 0.76;
      let tierTopY = 0;
      let topCorners: Corner[] = corners;
      let finalStyle = style;
      let baseEdges: WallEdge[] = [];

      if (isTower && !hasMansard) {
        // Setback tiers for towers & landmark high-rises: broader base, slimmer crown.
        const tiers: { corners: Corner[]; y0: number; y1: number; style: number }[] = [];
        if (h >= 100) {
          const ins1 = clamp(minDim * 0.045, 1.2, 2.8);
          const ins2 = ins1 + clamp(minDim * 0.035, 0.8, 2.0);
          const c1 = insetCorners(corners, ins1), c2 = insetCorners(corners, ins2);
          const y1 = h * 0.68, y2 = h * 0.88;
          tiers.push({ corners, y0: 0, y1, style }, { corners: c1, y0: y1, y1: y2, style }, { corners: c2, y0: y2, y1: h, style });
          topCorners = c2;
        } else {
          const ins = clamp(minDim * 0.06, 0.9, 2.3);
          const c1 = insetCorners(corners, ins);
          const y1 = h * 0.8;
          tiers.push({ corners, y0: 0, y1, style }, { corners: c1, y0: y1, y1: h, style });
          topCorners = c1;
        }
        for (const t of tiers) {
          const tc = t.style === FACADE_STYLES.GLASS ? wallCol.clone().multiplyScalar(0.94) : wallCol;
          const es = addWallTier(w, t.corners, t.y0, t.y1, tc, seed, t.style, gH, fH, bay, lobby, 0.03);
          if (!baseEdges.length) baseEdges = es;
        }
        tierTopY = h;
      } else if (isTown) {
        const t = addTownFronts(w, dw, corners, h, seed, world.raw.id === 'alico' ? TOWN_PALE : oldTown ? TOWN_RIVER : TOWN_PAINT, (e) => {
          for (const at of [0.5, 0.2, 0.8]) for (const out of [6, 13, 20]) if (townSpots!.some(e.ox + e.tx * e.len * at + e.nx * out, e.oz + e.tz * e.len * at + e.nz * out, 8)) return true;
          return false;
        }, this.detail !== 'low', b.look);
        baseEdges = t.walls;
        signHead = t.gH * 0.76;
        for (const e of t.fronts) shopWalls.push({ e, gH: t.gH, dw, seed, taken: [] });
        tierTopY = h;
      } else if (store) {
        signHead = Math.min(4.3, h * 0.66) * 0.96;
        baseEdges = buildStore(w, dw, b, corners, h, wallCol, seed);
        tierTopY = h;
      } else if (condo) {
        const pitch = wingRoof ? b.look.rh ?? 1.5 : mappedRoof ? clamp(b.look.rh ?? Math.min(minDim * 0.32, h * 0.35), 0.6, h * 0.4) : 0;
        const eave = Math.max(5.6, h - pitch), floor = eave / Math.max(2, Math.round(eave / 3.05)), kinds = condoKinds(corners);
        baseEdges = addWallTier(w, corners, 0, eave, wallCol, seed, FACADE_STYLES.STUCCO, 0, floor, CONDO_UNIT, kinds);
        const front = baseEdges.reduce((p, q) => (q.len > p.len ? q : p));
        for (const e of baseEdges) if (e.len >= 6 && Math.abs(e.tx * front.tx + e.tz * front.tz) > 0.94) addBalconies(dw, e, eave, floor, seed, wallCol, r2 < 0.55, r3 < 0.35);
        const roof = b.look.rc ? mappedColour(b.look.rc) : C(tileHex);
        signTop = eave - 0.3;
        if (wingRoof) signTop = addWingRoof(w, wingRoof, eave, roofShape !== 'gabled', roof, roofingFor(roof), seed, wallCtx(wallCol, seed, FACADE_STYLES.STUCCO, 0, floor, CONDO_UNIT), detailCtx(C('#e9e6de'), seed, 4));
        else if (mappedRoof) addMappedRoof(w, corners, eave, h, roofShape, roof, wallCtx(wallCol, seed, FACADE_STYLES.STUCCO, 0, floor, CONDO_UNIT), seed, b.look);
        else addCornice(dw, corners, h, 0.24, 0.26, wallCol.clone().multiplyScalar(1.07), seed, 0);
        tierTopY = h;
      } else if (wingRoof || cottage) {
        const eave = wingRoof ? Math.max(2.4, h - (b.look.rh ?? 1.5)) : h, roof = mappedColour(b.look.rc ?? '8b847a');
        const house = cottage || gH === 0 && b.area < 620 && (use === 'home' || !use);
        baseEdges = house
          ? addWallTier(w, corners, 0, eave, wallCol, seed, FACADE_STYLES.STUCCO, 0, wingRoof ? eave / Math.max(1, Math.round(eave / 3)) : eave, 3.9, 2)
          : addWallTier(w, corners, 0, eave, wallCol, seed, style, gH, fH, bay, lobby);
        if (cottage) {
          const e = baseEdges.filter((q) => q.len > 2.4).sort((p, q) => Number(facesStreet(q)) - Number(facesStreet(p)) || q.len - p.len)[0];
          const door = e && e.len * (0.35 + r2 * 0.3) - 0.5, high = Math.min(2.1, eave - 0.3);
          signHead = high + 0.1;
          if (e) {
            if (!wingRoof) for (const edge of baseEdges) edge.cottageDoor = { e, mid: door + 0.5 };
            addWallBox(dw, e, door - 0.1, door + 1.1, 0, high + 0.1, 0, 0.05, detailCtx(C('#f0eee8'), seed, 4));
            addWallBox(dw, e, door, door + 1, 0.04, high, 0.04, 0.08, detailCtx(b.look.trim ? mappedColour(b.look.trim, 0.82) : C('#35506b'), seed, 4));
          }
        } else if (house && b.area > 85 && this.detail !== 'low') this.addHouseFront(dw, baseEdges, eave, seed, wallCol, roof, drives);
        if (wingRoof) signTop = addWingRoof(w, wingRoof, eave, roofShape !== 'gabled', roof, roofingFor(roof), seed, wallCtx(wallCol, seed, style, 0, fH, bay), detailCtx(C('#e9e6de'), seed, 4));
        tierTopY = h;
      } else if (mappedRoof) {
        const rise = clamp(b.look.rh ?? Math.min(minDim * 0.32, h * 0.35), 0.6, h * 0.7);
        signTop = h - rise - 0.2;
        baseEdges = addWallTier(w, corners, 0, h - rise, wallCol, seed, style, gH, fH, bay, lobby);
        addCornice(dw, corners, h - rise, 0.16, 0.2, wallCol.clone().multiplyScalar(1.05), seed, 0);
        addMappedRoof(w, corners, h - rise, h, roofShape, b.look.rc ? mappedColour(b.look.rc) : C(slateHex), wallCtx(wallCol, seed, style, gH, fH, bay), seed, b.look);
        tierTopY = h;
      } else if (hasMansard) {
        baseEdges = addWallTier(w, corners, 0, h, wallCol, seed, style, gH, fH, bay, lobby);
        // Cornice below the zinc mansard.
        addCornice(dw, corners, h, 0.26, 0.28, wallCol.clone().multiplyScalar(1.06), seed, 0);
        const mH = clamp(2.2 + r1 * 1.1, 2.2, 3.3);
        const insetM = clamp(minDim * 0.055 + 0.35, 0.55, 1.25);
        const top = addHipRoof(w, corners, h, h + mH, insetM, C(zincHex), seed, 1);
        addRoofCap(w, top, h + mH, C(zincHex).multiplyScalar(0.88), seed, 1);
        tierTopY = h + mH;
        topCorners = top;
        // A couple of zinc dormers on long street-facing slopes (subtle 3-D relief).
        for (let i = 0; i < corners.length; i++) {
          const a = corners[i], b2 = corners[(i + 1) % corners.length];
          const e = edgeOutward(a, b2, cx, cz);
          if (e.len < 9) continue;
          const count = e.len > 17 ? 2 : 1;
          for (let k = 0; k < count; k++) {
            const t = count === 1 ? 0.5 : k === 0 ? 0.3 : 0.7;
            const px = a[0] + (b2[0] - a[0]) * t - e.nx * insetM * 0.42;
            const pz = a[1] + (b2[1] - a[1]) * t - e.nz * insetM * 0.42;
            addRoofBox(dw, px, pz, 1.05, 1.15, h + mH * 0.28, h + mH * 0.86, C('#8d98a0'), seed + i, 1, Math.atan2(e.tz, e.tx));
          }
        }
      } else if (hasTileRoof) {
        baseEdges = addWallTier(w, corners, 0, h, wallCol, seed, style, gH, fH, bay, lobby);
        addCornice(dw, corners, h, 0.18, 0.2, wallCol.clone().multiplyScalar(1.06), seed, 0);
        const roofH = clamp(minDim * 0.14, 1.15, 2.5) * (0.85 + r2 * 0.35);
        const inset = clamp(minDim * 0.22, 1.1, 2.7);
        const top = addHipRoof(w, corners, h, h + roofH, inset, C(tileHex), seed, 2);
        addRoofCap(w, top, h + roofH, C(tileHex).multiplyScalar(0.88), seed, 2);
        tierTopY = h + roofH;
        topCorners = top;
      } else if (hasMetalRoof) {
        baseEdges = addWallTier(w, corners, 0, h, wallCol, seed, style, gH, fH, bay, lobby);
        addCornice(dw, corners, h, 0.14, 0.18, C(metalHex).multiplyScalar(0.8), seed, 1);
        const roofH = clamp(minDim * 0.16, 1.1, 2.3) * (0.85 + r1 * 0.3);
        const inset = clamp(minDim * 0.3, 1.0, 2.4);
        const top = addHipRoof(w, corners, h, h + roofH, inset, C(metalHex), seed, 1);
        addRoofCap(w, top, h + roofH, C(metalHex).multiplyScalar(0.9), seed, 1);
        tierTopY = h + roofH;
        topCorners = top;
      } else if (hasSlateRoof) {
        baseEdges = addWallTier(w, corners, 0, h, wallCol, seed, style, gH, fH, bay, lobby);
        addCornice(dw, corners, h, 0.22, 0.24, wallCol.clone().multiplyScalar(1.06), seed, 0);
        const roofH = clamp(minDim * 0.15, 1.2, 2.4) * (0.85 + r3 * 0.3);
        const inset = clamp(minDim * 0.24, 1.0, 2.5);
        const top = addHipRoof(w, corners, h, h + roofH, inset, C(slateHex), seed, 3);
        addRoofCap(w, top, h + roofH, C(slateHex).multiplyScalar(0.88), seed, 3);
        tierTopY = h + roofH;
        topCorners = top;
      } else {
        baseEdges = addWallTier(w, corners, 0, h, wallCol, seed, style, gH, fH, bay, lobby);
        tierTopY = h;
        topCorners = corners;
        // Classical string course above the shopfronts, then crown cornice or dark metal cap.
        if (gH > 0 && h > gH + 2.6 && (style === FACADE_STYLES.STONE || style === FACADE_STYLES.BRICK || style === FACADE_STYLES.STUCCO || style === FACADE_STYLES.DARK_BRICK)) {
          addCornice(dw, corners, gH + 0.1, 0.085, 0.13, wallCol.clone().multiplyScalar(1.04), seed, 0);
        }
        if (isGlass || style === FACADE_STYLES.RIBBON || style === FACADE_STYLES.TILE) {
          addCornice(dw, corners, h, 0.14, 0.34, C(isGlass ? '#515c66' : '#6f7274'), seed, 0);
        } else {
          const fascia = style === FACADE_STYLES.CORRUGATED ? wallCol.clone().multiplyScalar(0.86) : wallCol.clone().multiplyScalar(1.07);
          addCornice(dw, corners, h, style === FACADE_STYLES.DARK_BRICK ? 0.2 : 0.24, 0.26, fascia, seed, 0);
        }
      }

      // Roof cap + rooftop life.
      // The metal skirt takes the place of the parapet around a flat deck.
      if (skirt) {
        const rise = clamp(h * 0.22, 0.85, 1.6);
        topCorners = addHipRoof(w, corners, h, h + rise, Math.min(0.85, minDim * 0.15), mappedColour(skirt), seed, 1);
        tierTopY = h + rise;
      }
      const topY = tierTopY;
      const topIsFlat = store || isTown || !(wingRoof || mappedRoof || hasMansard || hasTileRoof || hasMetalRoof || hasSlateRoof);
      const flatCol = b.look.rc ? mappedColour(b.look.rc) : C(flatRoofHex);
      for (const yard of courtyards) addWallTier(w, yard, 0, h, wallCol, seed, style, 0, fH, bay, false, 0.025, true);
      if (topIsFlat) {
        // Real flat roofs are ringed by a parapet; the deck sits a little below the coping.
        const modern = isGlass || style === FACADE_STYLES.RIBBON || style === FACADE_STYLES.TILE;
        addRoofCap(w, topCorners, topY, flatCol, seed, 0, courtyards);
        if (!isTown && !skirt) addParapet(dw, topCorners, topY, modern ? 1.3 + r2 * 0.5 : 0.75 + r3 * 0.6, 0.32, wallCol.clone().multiplyScalar(0.97), seed);
      }

      wrapLed(baseEdges, cx, cz, h, seed);
      if (!store && !condo && !isTown) dressStreet(dw, baseEdges, { seed, style, wallCol, gH, fH, bay, lobby, checked: b.look.seen ? b.look : undefined }, h, { r2, r3 });

      // The band over a checked shop's windows: its surveyed trim, or plain wall.
      if (b.look.seen && gH > 0 && !lobby && !isTown && (!store || b.look.trim) && h > gH * 0.96) {
        const band = detailCtx(b.look.trim ? mappedColour(b.look.trim, 0.82) : wallCol.clone().multiplyScalar(0.94), seed, 4);
        for (const e of baseEdges) if (e.len > 1) addWallBox(dw, e, 0, e.len, gH * 0.7, gH * 0.965, 0, 0.14, band);
      }
      rememberWalls(baseEdges, signHead, signTop, condo ? 1.8 : 0.2, wingRoof ? 0.65 : 0.35);

      // Mechanical plant / penthouses / antennas / water tanks / landmark crowns.
      const [tcx, tcz] = centroidOf(topCorners);
      const topBw = Math.max(2, Math.max(...topCorners.map((c) => c[0])) - Math.min(...topCorners.map((c) => c[0])));
      const topBd = Math.max(2, Math.max(...topCorners.map((c) => c[1])) - Math.min(...topCorners.map((c) => c[1])));
      const metalA = C('#8b9094'), metalB = C('#6a7075'), metalC = C('#a7a8a4');
      if (isAccent) {
        // Crown + spire for landmark high-rises; warm stone lantern for lower landmarks.
        if (topIsFlat) {
          const crownH = h >= 60 ? 7.5 : 4.2;
          addRoofBox(dw, tcx, tcz, Math.min(7.5, topBw * 0.46), Math.min(7.5, topBd * 0.46), topY, topY + crownH, wallCol.clone().multiplyScalar(0.96), seed, 0);
          addRoofBox(dw, tcx, tcz, Math.min(4.6, topBw * 0.3), Math.min(4.6, topBd * 0.3), topY + crownH, topY + crownH + crownH * 0.55, wallCol.clone().multiplyScalar(1.04), seed, 0);
          if (h >= 50) {
            const spH = clamp(8 + h * 0.1, 10, 26);
            addRoofBox(dw, tcx, tcz, 0.72, 0.72, topY + crownH * 1.55, topY + crownH * 1.55 + spH, metalA, seed, 0, Math.PI / 4);
          }
        }
      } else if (topIsFlat) {
        const boxes = b.area > 1500 ? 3 : b.area > 460 ? 2 : this.surveyed && b.area < 200 ? 0 : 1;
        let placed = 0;
        for (let k = 0; k < boxes * 5 && placed < boxes; k++) {
          const rx = tcx + (rand(b.idx * 13 + k * 29 + 5) - 0.5) * topBw * 0.42;
          const rz = tcz + (rand(b.idx * 17 + k * 31 + 7) - 0.5) * topBd * 0.42;
          if (!pointInPoly(rx, rz, topCorners)) continue;
          const sx = 1.4 + rand(b.idx * 7 + k * 11 + 1) * 2.6;
          const sz = 1.2 + rand(b.idx * 19 + k * 13 + 3) * 2.2;
          const bh = 0.8 + rand(b.idx * 23 + k * 17 + 9) * 1.7 + (h > 45 ? 1.0 : 0);
          addRoofBox(dw, rx, rz, sx, sz, topY, topY + bh, k % 2 ? metalA : metalB, seed + k, 0, r1 * 0.7);
          placed++;
        }
        if (h > 42 && b.area > 340) {
          const ph = h > 95 ? 5.0 : 3.1;
          addRoofBox(dw, tcx, tcz, Math.max(2, Math.min(topBw * 0.3, 7.0)), Math.max(2, Math.min(topBd * 0.3, 7.0)), topY, topY + ph, metalC, seed, 0, r2 * 0.5);
          if (r3 > 0.32) {
            const sp = 4.5 + rand(b.idx * 43 + 7) * (h > 90 ? 12 : 6);
            addRoofBox(dw, tcx, tcz, 0.28, 0.28, topY + ph, topY + ph + sp, metalB, seed, 0, 0);
          }
        }
        // Classic wooden water tanks on older New York / London rooftops.
        if (arch.waterTowers > 0 && h > 14 && b.area > 180 && style !== FACADE_STYLES.GLASS && r1 < arch.waterTowers) {
          const tx = tcx + (r2 - 0.5) * topBw * 0.3, tz = tcz + (r3 - 0.5) * topBd * 0.3;
          if (pointInPoly(tx, tz, topCorners)) {
            const rad = 1.15 + r1 * 0.45;
            const tankY0 = topY + 1.25, tankY1 = tankY0 + 2.5 + r2 * 0.8;
            addRoofBox(dw, tx - rad * 0.55, tz - rad * 0.45, 0.18, 0.18, topY, tankY0, metalB, seed, 0);
            addRoofBox(dw, tx + rad * 0.55, tz - rad * 0.45, 0.18, 0.18, topY, tankY0, metalB, seed, 0);
            addRoofBox(dw, tx - rad * 0.55, tz + rad * 0.45, 0.18, 0.18, topY, tankY0, metalB, seed, 0);
            addRoofBox(dw, tx + rad * 0.55, tz + rad * 0.45, 0.18, 0.18, topY, tankY0, metalB, seed, 0);
            addDrum(dw, tx, tz, rad, tankY0, tankY1, C('#6b5442'), seed, 10, 0.9 + r3 * 0.4);
          }
        }
        // Air-conditioning condensers and, on some roofs, a solar array.
        if (this.detail !== 'low' && b.area > 160) {
          const units = Math.min(7, 2 + Math.floor(b.area / 260));
          for (let k = 0; k < units; k++) {
            const rx = tcx + (rand(b.idx * 31 + k * 37 + 3) - 0.5) * topBw * 0.62;
            const rz = tcz + (rand(b.idx * 37 + k * 41 + 5) - 0.5) * topBd * 0.62;
            if (!pointInPoly(rx, rz, topCorners) || !pointInPoly(rx + 1.5, rz + 1.5, topCorners) || !pointInPoly(rx - 1.5, rz - 1.5, topCorners)) continue;
            const sx = 1.1 + rand(b.idx * 41 + k * 43 + 1) * 1.7, sz = 0.9 + rand(b.idx * 43 + k * 47 + 2) * 1.1;
            const bh = 0.85 + rand(b.idx * 47 + k * 53 + 4) * 0.75;
            const col = k % 3 === 0 ? metalB : metalA;
            addRoofBox(dw, rx, rz, sx, sz, topY, topY + bh, col, seed + k, 0, r2 * 0.6, detailCtx(col, seed + k, 3));
          }
          if (r1 < 0.22 && b.area > 320 && minDim > 9) {
            const rot = Math.atan2(topCorners[1][1] - topCorners[0][1], topCorners[1][0] - topCorners[0][0]);
            const cs = Math.cos(rot), sn = Math.sin(rot);
            const solarCtx = detailCtx(C('#16233f'), seed, 6);
            const P = (px: number, pz: number, a: number, b2: number, up: number, uvx: number, uvy: number): BV => ({ x: px + a * cs - b2 * sn, y: topY + 0.22 + up, z: pz + a * sn + b2 * cs, u: 0, v: 0, aux: [uvx, uvy] });
            for (let row = -1; row <= 1; row++) {
              for (let ci = -2; ci <= 2; ci++) {
                const px = tcx + ci * 1.12 * cs - row * 2.0 * sn, pz = tcz + ci * 1.12 * sn + row * 2.0 * cs;
                if (!pointInPoly(px, pz, topCorners) || !pointInPoly(px + 1.2, pz + 1.2, topCorners) || !pointInPoly(px - 1.2, pz - 1.2, topCorners)) continue;
                dw.quad(P(px, pz, -0.52, -0.86, 0, 0, 0), P(px, pz, 0.52, -0.86, 0, 1, 0), P(px, pz, 0.52, 0.86, 0.3, 1, 1), P(px, pz, -0.52, 0.86, 0.3, 0, 1), 0, 1, 0, solarCtx);
              }
            }
          }
        }
      }
    }

    // ---- Mapped building parts: the real setbacks, towers, wings, crowns and skybridges ----
    parts.forEach((p, i) => {
      if (p.b != null && hidden.has(p.b)) return;
      const ring = cornersFromFlat(p.p), area = Math.abs(polyAreaSigned(p.p));
      if (ring.length < 3 || area < 1) return;
      const [cx, cz] = centroidOf(ring);
      const { shell: w, detail: dw } = chunkAt(cx, cz);
      const seed = (i * 13 + 7 + seedBase) % 1024;
      const parent = p.b != null ? looks.get(p.b) : undefined;
      const r1 = rand(seed * 0.13 + 1.7), r2 = rand(seed * 0.29 + 9.3), r3 = rand(seed * 0.47 + 4.1);
      let style = parent?.style ?? pickFacadeStyle(arch, p.h, area, r1);
      const material = MATERIAL_STYLES[WALL_MATERIALS[p.mt ?? -1]];
      if (material != null) style = material === FACADE_STYLES.RIBBON && p.h < 20 ? FACADE_STYLES.STUCCO : material;
      const palette = styleWallPalette(arch, style);
      let wallCol = parent && parent.style === style ? parent.wallCol.clone() : C(palette[Math.floor(r3 * palette.length) % palette.length]);
      if (p.c) wallCol = tintFor(style, wallCol, p.c);
      const gH = parent?.gH ?? 4.1, fH = parent?.fH ?? 3.4, bay = parent?.bay ?? 2.7, wallSeed = parent?.seed ?? seed;
      const base = p.m ?? 0;
      const shape = ROOF_SHAPES[p.r ?? 0];
      const courtyards = (p.i ?? []).map(cornersFromFlat);
      const pitched = shape !== 'flat' && !courtyards.length;
      const xs = ring.map((c) => c[0]), zs = ring.map((c) => c[1]);
      const minDim = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
      const body = p.h - base;
      const rise = pitched ? clamp(p.rh ?? Math.min(minDim * 0.5, body * 0.6), 0.2, body) : 0;
      const eaves = p.h - rise;
      const roofCol = p.rc ? mappedColour(p.rc) : pitched ? wallCol.clone().lerp(C('#59636b'), 0.55) : parent?.roofCol ?? C(arch.roofs.flat[0]);
      const offset = 0.02 + (i % 5) * 0.009; // neighbouring parts share wall planes; keep them from flickering
      // Masts, chimneys and lift overruns are plain; anything a person could stand in gets windows.
      const slim = area < 22 || body < 2.6;
      let edges: WallEdge[] = [];
      if (eaves - base > 0.05) {
        if (slim) {
          const plain = detailCtx(wallCol, seed, 4), wind = windingOf(ring);
          for (let k = 0; k < ring.length; k++) {
            const a = ring[k], b = ring[(k + 1) % ring.length], e = edgeOutward(a, b, 0, 0, wind);
            w.quad({ x: a[0], y: base, z: a[1], u: 0, v: base }, { x: b[0], y: base, z: b[1], u: 0, v: base }, { x: b[0], y: eaves, z: b[1], u: 0, v: eaves }, { x: a[0], y: eaves, z: a[1], u: 0, v: eaves }, e.nx, 0, e.nz, plain);
          }
        } else {
          edges = addWallTier(w, ring, base, eaves, wallCol, wallSeed, style, gH, fH, bay, parent?.lobby ?? false, offset);
          for (const yard of courtyards) addWallTier(w, yard, base, eaves, wallCol, wallSeed, style, 0, fH, bay, false, offset, true);
        }
      }
      if (base > 2.2) addRoofCap(w, ring, base, wallCol.clone().multiplyScalar(0.7), seed, 0, courtyards, true);
      if (pitched) {
        addMappedRoof(w, ring, eaves, p.h, shape, roofCol, wallCtx(wallCol, wallSeed, style, gH, fH, bay), seed, p);
      } else {
        addRoofCap(w, ring, p.h, roofCol, seed, 0, courtyards);
        if (!slim && area > 45 && body > 5) addParapet(dw, ring, p.h, 0.7 + r3 * 0.5, 0.3, wallCol.clone().multiplyScalar(0.97), seed);
        // Rooftop plant and water tanks, kept off the spots where a taller part of the same building stands.
        const free = (x: number, z: number) => pointInPoly(x, z, ring) && !(siblings.get(p.b ?? -1) ?? []).some((q) => q !== p && q.h > p.h + 0.5 && pointInPoly(x, z, q.p));
        if (!slim && area > 90 && body > 5) {
          const w0 = Math.max(...xs) - Math.min(...xs), d0 = Math.max(...zs) - Math.min(...zs);
          for (let k = 0; k < Math.min(8, 2 + Math.floor(area / 240)); k++) {
            const x = cx + (rand(i * 31 + k * 37 + 3) - 0.5) * w0 * 0.75, z = cz + (rand(i * 37 + k * 41 + 5) - 0.5) * d0 * 0.75;
            if (![[0, 0], [1.8, 1.8], [-1.8, 1.8], [1.8, -1.8], [-1.8, -1.8]].every(([ox, oz]) => free(x + ox, z + oz))) continue;
            const tone = C(k % 2 ? '#8b9094' : '#6a7075');
            if (k === 0 && p.h > 14 && p.h < 110 && style !== FACADE_STYLES.GLASS && r1 < arch.waterTowers) {
              for (const [ox, oz] of [[-0.7, -0.6], [0.7, -0.6], [-0.7, 0.6], [0.7, 0.6]]) addRoofBox(dw, x + ox, z + oz, 0.18, 0.18, p.h, p.h + 1.3, tone, seed, 0);
              addDrum(dw, x, z, 1.35, p.h + 1.3, p.h + 4.1, C('#6b5442'), seed, 10, 1.1);
            } else {
              addRoofBox(dw, x, z, 1.2 + rand(i + k * 43) * 2, 1 + rand(i + k * 47) * 1.6, p.h, p.h + 0.9 + rand(i + k * 53) * 1.5, tone, seed + k, 0, r2 * 0.6, detailCtx(tone, seed + k, 3));
            }
          }
        }
      }
      if (base < 1 && !slim) {
        rememberWalls(edges, gH * 0.76, eaves - 0.3, 0.2, 0.35);
        wrapLed(edges, cx, cz, p.h, wallSeed);
        dressStreet(dw, edges, { seed: wallSeed, style, wallCol, gH, fH, bay, lobby: parent?.lobby ?? false }, p.h, { r2, r3 });
      }
    });
    this.hangRealSigns(shopWalls, stores, surveyWalls);
    if (this.surveySigns) { this.surveySigns.finish(); this.group.add(this.surveySigns.group); }

    const buildingMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.65 });
    hookFacadeShader(buildingMat, this.buildingUniforms, this.lampUniforms, 'worlddrive-buildings-v4');
    this.buildingMat = buildingMat;
    for (const c of chunks.values()) {
      for (const [g, isDetail] of [[c.shell, false], [c.detail, true]] as const) {
        if (!g.pos.length) continue;
        const geo = new THREE.BufferGeometry();
        const attrs: [string, FloatBuf, number][] = [
          ['position', g.pos, 3], ['normal', g.norm, 3], ['color', g.col, 3],
          ['aFacade', g.fac, 4], ['aBldg', g.bld, 4], ['aTangent', g.tan, 2], ['aAux', g.aux, 2],
        ];
        for (const [name, buf, size] of attrs) geo.setAttribute(name, new THREE.BufferAttribute(buf.take(), size));
        geo.computeBoundingSphere();
        const mesh = new THREE.Mesh(geo, buildingMat);
        mesh.name = 'buildings';
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
        if (isDetail) this.buildingChunks.push({ x: c.x, z: c.z, detail: mesh });
      }
    }
  }

  /** Names for the sign atlas: prioritise the starting street as well as the centre and repeat locations. */
  private commonBusinesses(): string[] {
    const { shops = [], shopNames = [] } = this.world.raw;
    const score = shopNames.map(() => ({ n: 0, d: Infinity }));
    for (let i = 0; i + 2 < shops.length; i += 3) {
      const s = score[shops[i + 2]];
      s.n++;
      const { spawn } = this.world.raw;
      s.d = Math.min(s.d, Math.hypot(shops[i], shops[i + 1]), Math.hypot(shops[i] - spawn.x, shops[i + 1] - spawn.y));
    }
    return shopNames.map((name, i) => ({ name, ...score[i] })).sort((a, b) => Number(b.d < 220) - Number(a.d < 220) || b.n - a.n || a.d - b.d).slice(0, MAX_REAL_SIGNS).map((s) => s.name);
  }

  /** A surveyed sign goes on the wall nearest to the point the survey gives, whatever stands behind it. */
  private mountOnNearestWall(shop: NonNullable<StreetSurvey['shops']>[number], x: number, z: number, walls: SurveyWall[]): void {
    let best = 25, pick: SurveyWall | undefined, at = 0;
    for (const wall of walls) {
      const { e } = wall;
      const s = clamp((x - e.ox) * e.tx + (z - e.oz) * e.tz, 0, e.len);
      const d = Math.hypot(x - e.ox - e.tx * s, z - e.oz - e.tz * s);
      if (d < best) { best = d; pick = wall; at = s; }
    }
    if (!pick) { console.warn(`Survey: no wall for ${shop.n}`); return; }
    // A recessed stretch can share a frontage with a projecting entrance on the next edge.
    const { e } = pick;
    if (e.cottageDoor) return this.surveySigns!.mount(shop, { ...pick, e: e.cottageDoor.e, at: e.cottageDoor.mid });
    let entrance: StoreFront | undefined, index = 0;
    best = Infinity;
    for (const f of e.fronts ?? []) {
      if (f.e.nx * e.nx + f.e.nz * e.nz < 0.9) continue;
      for (const [k, mid] of f.at.entries()) {
        const portal = f.e.portals![k];
        const d = Math.hypot(f.e.ox + f.e.tx * mid - x, f.e.oz + f.e.tz * mid - z);
        // Keep signs between entrances in place. Allow a wider search on a big store's recessed side.
        if (f.e === e ? Math.abs(mid - at) > portal.half + (shop.w ?? 14) / 2 : e.portals || portal.depth < 2 || d > 30) continue;
        if (!f.used.has(k) && d < best) { best = d; entrance = f; index = k; }
      }
    }
    if (entrance) {
      entrance.used.add(index);
      this.surveySigns!.mount(shop, { ...pick, e: entrance.e, at: entrance.at[index], portal: entrance.e.portals![index] });
    } else this.surveySigns!.mount(shop, { ...pick, at });
  }

  /** Hang each mapped business's own sign on the street wall it stands behind. */
  private hangRealSigns(walls: { e: WallEdge; gH: number; dw: BGeo; seed: number; taken: [number, number][] }[], stores: { pts: number[]; fronts: StoreFront[]; top: number; dw: BGeo; seed: number }[], surveyWalls: SurveyWall[]): void {
    const { shops = [], shopNames = [] } = this.world.raw;
    const survey = this.world.raw.survey, checked = new Map((survey?.shops ?? []).map((q) => [q.i, q]));
    if (survey) this.surveySigns = new SurveySigns(this.world, survey);
    // Reserve surveyed entrances before assigning any generated placards.
    for (const [i, shop] of checked) if (i != null) this.mountOnNearestWall(shop, shops[i], shops[i + 1], surveyWalls);
    if (!shops.length || !this.realSigns.size) return;
    const CELL = 24, grid = new Map<string, number[]>();
    walls.forEach(({ e }, i) => {
      const seen = new Set<string>();
      for (let s = 0; s <= e.len + CELL / 2; s += CELL / 2) {
        const t = Math.min(s, e.len), key = `${Math.floor((e.ox + e.tx * t) / CELL)},${Math.floor((e.oz + e.tz * t) / CELL)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        (grid.get(key) ?? grid.set(key, []).get(key)!).push(i);
      }
    });
    for (let i = 0; i + 2 < shops.length; i += 3) {
      const x = shops[i], z = shops[i + 1], uv = this.realSigns.get(shopNames[shops[i + 2]]), own = checked.get(i);
      if (own || !uv) continue;
      const store = stores.find((s) => pointInPoly(x, z, s.pts));
      if (store) {
        // Over the nearest free entrance of the shop's own building.
        let best = Infinity, pick: { f: typeof store.fronts[number]; k: number } | null = null;
        for (const f of store.fronts) f.at.forEach((s, k) => {
          const d = Math.hypot(f.e.ox + f.e.tx * s - x, f.e.oz + f.e.tz * s - z);
          if (!f.used.has(k) && d < best) { best = d; pick = { f, k }; }
        });
        if (!pick) continue;
        const { f, k } = pick as { f: typeof store.fronts[number]; k: number }, e = f.e, d = store.fronts[0].at.length && polyAreaSigned(store.pts) ? (Math.abs(polyAreaSigned(store.pts)) > 4200 ? 2.6 : 1.5) + 0.03 : 1.53;
        f.used.add(k);
        const gH = Math.min(4.3, store.top * 0.66), w = d > 2 ? 11 : 7.4, hh = w / 6, y0 = (gH + store.top + 0.6) / 2 - hh / 2 + 0.2;
        const face = (s: number, y: number, u: number, v: number) => wallPoint(e, s, y, d, [u, v]);
        const s0 = f.at[k] - w / 2, s1 = s0 + w;
        store.dw.quad(face(s0, y0, uv[0], uv[1]), face(s1, y0, uv[2], uv[1]), face(s1, y0 + hh, uv[2], uv[3]), face(s0, y0 + hh, uv[0], uv[3]), e.nx, 0, e.nz, detailCtx(C('#ffffff'), store.seed, 2));
        continue;
      }
      let best = 18, wall = -1, at = 0;
      const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) for (const k of grid.get(`${gx + ox},${gz + oz}`) ?? []) {
        const { e } = walls[k];
        const s = clamp((x - e.ox) * e.tx + (z - e.oz) * e.tz, 0, e.len);
        const d = Math.hypot(x - e.ox - e.tx * s, z - e.oz - e.tz * s);
        if (d < best) { best = d; wall = k; at = s; }
      }
      if (wall < 0 || !uv) continue;
      const { e, gH, dw, seed, taken } = walls[wall];
      const width = Math.min(4.6, e.len - 0.3), height = width / 6;
      if (width < 2) continue;
      const s0 = clamp(at - width / 2, 0.15, e.len - width - 0.15), s1 = s0 + width;
      if (taken.some(([a, b]) => s0 < b + 0.2 && s1 > a - 0.2)) continue;
      taken.push([s0, s1]);
      const y1 = 0.93 * gH, y0 = y1 - height;
      addWallBox(dw, e, s0, s1, y0, y1, 0.05, 0.2, detailCtx(C('#23272b'), seed, 3));
      const face = (s: number, y: number, u: number, v: number) => wallPoint(e, s, y, 0.206, [u, v]);
      dw.quad(face(s0, y0, uv[0], uv[1]), face(s1, y0, uv[2], uv[1]), face(s1, y1, uv[2], uv[3]), face(s0, y1, uv[0], uv[3]), e.nx, 0, e.nz, detailCtx(C('#ffffff'), seed, 2));
    }
  }

  /* ================================================================ Trees ================================================================ */

  /**
   * Street trees the map data does not have: a row of trees in the kerbside "furniture zone" of ordinary streets,
   * kept clear of junctions, facades and existing trees. Density is a city character trait.
   */
  private generateStreetTrees(): number[] {
    const world = this.world;
    const out: number[] = [];
    if (this.surveyed) return out;
    const DENSITY: Record<string, number> = {
      'new-york': 0.5, paris: 0.72, london: 0.55, tokyo: 0.42, sydney: 0.5, rio: 0.55,
      reykjavik: 0.14, 'cape-town': 0.42, rome: 0.4, singapore: 0.8,
    };
    const density = DENSITY[this.arch.id] ?? 0.4;
    let rs = this.seed * 7919 + 911;
    const rnd = () => { rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0; return rs / 4294967296; };
    // Occupancy grid: existing OSM trees plus the ones placed so far.
    const CELL = 6;
    const key = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096);
    const grid = new Map<number, number[]>();
    const add = (x: number, z: number) => {
      const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
      let arr = grid.get(k);
      if (!arr) { arr = []; grid.set(k, arr); }
      arr.push(x, z);
    };
    const crowded = (x: number, z: number, r: number): boolean => {
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const arr = grid.get(key(cx + ox, cz + oz));
          if (!arr) continue;
          for (let i = 0; i < arr.length; i += 2) if (Math.hypot(arr[i] - x, arr[i + 1] - z) < r) return true;
        }
      }
      return false;
    };
    for (let i = 0; i + 1 < world.trees.length; i += 2) add(world.trees[i], world.trees[i + 1]);
    // Junction nodes: no tree within 9 m of one.
    const JCELL = 20;
    const jgrid = new Map<number, number[]>();
    for (let u = 0; u < world.nodeX.length; u++) {
      if (world.adj[u].length < 3) continue;
      const k = key(Math.floor(world.nodeX[u] / JCELL), Math.floor(world.nodeY[u] / JCELL));
      let arr = jgrid.get(k);
      if (!arr) { arr = []; jgrid.set(k, arr); }
      arr.push(world.nodeX[u], world.nodeY[u]);
    }
    const nearJunction = (x: number, z: number): boolean => {
      const cx = Math.floor(x / JCELL), cz = Math.floor(z / JCELL);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const arr = jgrid.get(key(cx + ox, cz + oz));
          if (!arr) continue;
          for (let i = 0; i < arr.length; i += 2) if (Math.hypot(arr[i] - x, arr[i + 1] - z) < 9) return true;
        }
      }
      return false;
    };
    // Keep the paved Rue Beaubourg service apron clear of generated trees.
    const museum = this.resolvedLandmarks.find(r => r.def.id === 'centre-pompidou');
    const cos = Math.cos(museum?.yaw ?? 0), sin = Math.sin(museum?.yaw ?? 0);
    const sw = (cls: number) => (cls <= 2 ? 3.8 : cls <= 4 ? 3.15 : cls === 7 ? 2.0 : 2.55);
    for (const r of world.roads) {
      const avenue = (this.arch.id === 'paris' && r.name === 'Avenue Victoria') ||
        (this.arch.id === 'tokyo' && r.name === '丸の内仲通り');
      if (avenue ? r.length < 10 : r.cls < 2 || r.cls > 6 || r.width < 6.4 || r.length < 30) continue;
      const roadDensity = avenue ? 1 : density * (r.cls <= 4 ? 1 : 0.75) * (r.width >= 11 ? 1 : 0.7);
      if (roadDensity <= 0.01) continue;
      const off = r.width / 2 + Math.min(1.05, sw(r.cls) * 0.36);
      const pts = r.pts;
      for (const side of [1, -1] as const) {
        let next = avenue ? 5 : 8 + rnd() * 9;
        let total = 0;
        for (let i = 0; i + 3 < pts.length; i += 2) {
          const x1 = pts[i], z1 = pts[i + 1], x2 = pts[i + 2], z2 = pts[i + 3];
          const dx = x2 - x1, dz = z2 - z1;
          const segLen = Math.hypot(dx, dz);
          if (segLen < 0.1) continue;
          const ux = dx / segLen, uz = dz / segLen;
          while (next <= total + segLen) {
            const along = next - total;
            next += avenue ? 8.5 : 10.5 + rnd() * 6.5;
            if (rnd() > roadDensity) continue;
            const tx = x1 + ux * along - uz * off * side;
            const tz = z1 + uz * along + ux * off * side;
            if (Math.hypot(tx, tz) > world.contentRadius - 6) continue;
            if (nearJunction(tx, tz)) continue;
            if (world.isInsideAnyRoad(tx, tz, 0.7, r.idx) || world.isInsideAnyRoad(tx - uz * side * 1.6, tz + ux * side * 1.6, 0.4, r.idx)) continue;
            if (world.isPointBlocked(tx, tz, 1.9)) continue;
            if (museum) {
              const dx = tx - museum.x, dz = tz - museum.y;
              const depth = dx * sin + dz * cos;
              if (depth < -25 && depth > -48 && Math.abs(dx * cos - dz * sin) < 78) continue;
            }
            if (crowded(tx, tz, 5.2)) continue;
            if (avenue) this.avenueTrees.add(out.length / 2);
            add(tx, tz);
            out.push(tx, tz);
          }
          total += segLen;
        }
      }
    }
    return out;
  }

  /** Distant trees never change, so they live in fixed blocks the renderer can skip whole; only their colours follow the weather. */
  private readonly treeBlocks: { mesh: THREE.InstancedMesh; x: number; z: number; from: Int32Array; bark: boolean }[] = [];
  private readonly treeLod = { uLod: { value: new THREE.Vector3(0, 0, 0) } };

  private addTreeBlocks(mesh: THREE.InstancedMesh, bark: boolean): void {
    const SIZE = 620, src = mesh.instanceMatrix.array, blocks = new Map<string, number[]>();
    for (let i = 0; i < mesh.count; i++) {
      const key = `${Math.floor(src[i * 16 + 12] / SIZE)},${Math.floor(src[i * 16 + 14] / SIZE)}`;
      const list = blocks.get(key);
      if (list) list.push(i); else blocks.set(key, [i]);
    }
    const m = new THREE.Matrix4(), white = new THREE.Color('#ffffff');
    for (const [key, list] of blocks) {
      const [bx, bz] = key.split(',').map(Number);
      const block = new THREE.InstancedMesh(mesh.geometry, mesh.material, list.length);
      block.name = mesh.name;
      block.receiveShadow = true;
      list.forEach((i, k) => { mesh.getMatrixAt(i, m); block.setMatrixAt(k, m); if (!bark) block.setColorAt(k, white); });
      block.computeBoundingSphere();
      this.treeBlocks.push({ mesh: block, x: (bx + 0.5) * SIZE, z: (bz + 0.5) * SIZE, from: Int32Array.from(list), bark });
      this.group.add(block);
    }
  }

  private registerTrees(mesh: THREE.InstancedMesh, minD = 0, maxD = Infinity): void {
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);
    this.treeBatches.push({
      mesh, transforms: new Float32Array(mesh.instanceMatrix.array),
      indices: new Int32Array(mesh.count), dirty: true, minD2: minD * minD, maxD2: maxD * maxD,
    });
  }

  /** Keep one draw per variant. Include nearby off-screen shadow casters in
   * the same list, even when aiming the photo camera away from the car. */
  updateTreeVisibility(view: THREE.Frustum, carX: number, carZ: number): void {
    const reach = this.detailRange + 130;
    for (const c of this.buildingChunks) c.detail.visible = (c.x - carX) ** 2 + (c.z - carZ) ** 2 < reach * reach;
    if (!this.currentColors) return;
    // Bound the change in signed plane distance over the whole city.
    // Eight metres of padding covers the interval until the next rebuild.
    const padding = 8;
    let reuse = (carX - this.treeFocus.x) ** 2 + (carZ - this.treeFocus.y) ** 2 < padding ** 2;
    for (let i = 0; reuse && i < 6; i++) {
      const a = this.treeView.planes[i], b = view.planes[i];
      reuse = Math.abs(a.constant - b.constant)
        + (this.playRadius + 32) * a.normal.distanceTo(b.normal) < padding;
    }
    if (reuse && !this.treeBatches.some(batch => batch.dirty)) return;
    const near = this.treeBatches[0]?.maxD2 ?? 0;
    this.treeLod.uLod.value.set(carX, carZ, Number.isFinite(near) ? near : 0);
    // Trunks thinner than a pixel are not worth drawing.
    for (const b of this.treeBlocks) if (b.bark) b.mesh.visible = Math.hypot(b.x - carX, b.z - carZ) < 440 + 380;
    this.treeView.copy(view);
    this.treeFocus.set(carX, carZ);
    const palette = this.currentColors.trees;
    const bounds = this.treeBounds;
    for (const batch of this.treeBatches) {
      const { mesh, transforms, indices } = batch;
      let count = 0;
      let changed = batch.dirty;
      for (let i = 0; i < indices.length; i++) {
        const off = i * 16;
        const x = transforms[off + 12], z = transforms[off + 14];
        // Includes the full trunk and tilted crown at maximum scale.
        bounds.center.set(x, 8, z);
        bounds.radius = 16 + padding;
        const d2 = (x - carX) ** 2 + (z - carZ) ** 2;
        if (d2 < batch.minD2 || d2 >= batch.maxD2) continue;
        if (d2 > 130 ** 2 && !view.intersectsSphere(bounds)) continue;
        if (indices[count] !== i) changed = true;
        indices[count++] = i;
      }
      if (!changed && count === mesh.count) continue;
      mesh.count = count;
      for (let j = 0; j < count; ++j) {
        const i = indices[j];
        for (let k = 0; k < 16; k++) mesh.instanceMatrix.array[j * 16 + k] = transforms[i * 16 + k];
        if (mesh.instanceColor) mesh.setColorAt(j, palette[i % palette.length]);
      }
      for (const attr of [mesh.instanceMatrix, mesh.instanceColor]) {
        if (!attr || !count) continue;
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, count * attr.itemSize);
        attr.needsUpdate = true;
      }
      batch.dirty = false;
    }
  }

  /** Blender-textured, space-colonised trees: detailed meshes near the camera, light ones beyond. */
  private buildGrownTrees(
    foliage: FoliageAssets, count: number, realCount: number, streetCount: number, treeXZ: (i: number) => [number, number],
  ): void {
    const KINDS: Record<string, TreeKind[]> = {
      palm: ['palmA', 'palmB', 'palmA', 'plane'], nordic: ['birch', 'birch', 'linden'], exotic: ['plane', 'palmA', 'locust'],
      broadleaf: this.arch.id === 'paris' || this.arch.id === 'london' ? ['plane', 'plane', 'linden']
        : this.arch.id === 'new-york' ? ['locust', 'plane', 'linden'] : ['linden', 'locust', 'plane'],
    };
    const mix = KINDS[this.arch.trees] ?? KINDS.broadleaf;
    /** Surveyed heights in decimetres; negative marks a palm. */
    const measured = this.world.raw.treeH;
    const byKind = new Map<TreeKind, number[]>();
    /** Florida's own species, by surveyed height. Neighbours are planted alike, so the choice drifts from block to block. */
    const native = (i: number, dm: number, roll: number): TreeKind => {
      const [x, z] = treeXZ(i), h = Math.abs(dm) / 10, block = rand(Math.floor(x / 70) * 131 + Math.floor(z / 70) * 17 + 3);
      const r = block * 0.72 + roll * 0.28;
      if (dm < 0) return r < (h > 10 ? 0.3 : 0.62) ? 'sabal' : r < 0.82 ? 'palmA' : 'palmB';
      if (r < (h > 15 ? 0.9 : h > 11 ? 0.62 : h > 8 ? 0.25 : 0)) return 'pine';
      return roll < 0.62 ? 'plane' : roll < 0.85 ? 'linden' : 'locust';
    };
    for (let i = 0; i < count; i++) {
      const roll = rand(i * 53 + this.seed), dm = measured?.[i];
      const kind: TreeKind = dm === undefined ? mix[Math.floor(roll * mix.length) % mix.length]
        : native(i, dm, roll);
      const list = byKind.get(kind);
      if (list) list.push(i); else byKind.set(kind, [i]);
    }
    const uniforms = { uTreeSnow: this.treeSnowUniform, uWindTime: this.windTime, uHero: this.heroView };
    const leafMat = makeLeafMaterial(foliage, uniforms, 1.12);
    this.treeCrownMats.push(leafMat);
    const bark = makeBarkMaterial(foliage, '#c9c2b8'), palmBark = makeBarkMaterial(foliage, this.surveyed ? '#efece4' : '#d8c8ad');
    const farLeaf = makeLeafMaterial(foliage, uniforms, 1.12, this.treeLod);
    this.treeCrownMats.push(farLeaf);
    const farBark = makeBarkMaterial(foliage, '#c9c2b8', this.treeLod), farPalmBark = makeBarkMaterial(foliage, this.surveyed ? '#efece4' : '#d8c8ad', this.treeLod);
    const near = this.detail === 'high' ? 85 : this.detail === 'medium' ? 48 : 0;
    const mat4 = new THREE.Matrix4(), q = new THREE.Quaternion(), eul = new THREE.Euler();
    const pos = new THREE.Vector3(), scl = new THREE.Vector3(), white = new THREE.Color('#ffffff');
    const planted = this.landmarkBatch?.palms ?? [];
    if (planted.length) {
      const list = byKind.get('palmA') ?? [];
      planted.forEach((_, k) => list.push(-1 - k));
      byKind.set('palmA', list);
    }
    for (const [kind, list] of byKind) {
      const isPalm = kind === 'palmA' || kind === 'palmB' || kind === 'sabal', trunkH = kind === 'sabal' ? 6 : kind === 'pine' ? 13 : isPalm ? 7.5 : 4.6;
      // Below high quality, trees out of close view are only a few big leaf cards on a plain trunk.
      const sparse = near >= 80 ? 0 : near ? 150 : 65;
      for (const [part, thin] of [['bark', 0], ['leaf', 0], ['barkFar', 0], ['leafFar', 0], ['barkFar', 1], ['leafFar', 1]] as const) {
        const far = part.endsWith('Far');
        if ((!far && !near) || (thin && !sparse)) continue;
        const leafy = part.startsWith('leaf');
        // Whole blocks would flood the shadow map, so tiers whose distant trees cast shadows keep the culled list.
        const fixed = far && near >= 80;
        // Geometry lives in the shared asset store; clone the handle so disposing a city never frees another city's buffers.
        const mesh = new THREE.InstancedMesh(!thin ? foliage.trees[kind][part].clone() : leafy ? thinOut(foliage.trees[kind][part], isPalm || kind === 'pine' ? 2 : 4, isPalm ? 1.2 : kind === 'pine' ? 1.45 : 1.9) : plainTrunk(foliage.trees[kind][part], trunkH), leafy ? (fixed ? farLeaf : leafMat) : fixed ? (isPalm ? farPalmBark : farBark) : isPalm ? palmBark : bark, list.length);
        mesh.name = `trees-${kind}-${part}`;
        mesh.frustumCulled = false; mesh.receiveShadow = true;
        // The sun's shadow box ends 74 m from the car, so distant trees only need to cast when there is no near level.
        mesh.castShadow = !thin && (!far || near < 80);
        list.forEach((i, k) => {
          const own = i < 0 ? planted[-1 - i] : null;
          const [x, z] = own ?? treeXZ(i);
          const street = i >= realCount && i < realCount + streetCount, belt = i >= realCount + streetCount;
          const s = own ? own[2] / 8.2 : (0.74 + rand(i * 23 + 5) * 0.42) * (belt ? 1.25 : street && this.avenueTrees.has(i - realCount) ? 1.38 : street ? 0.98 : 1);
          eul.set((rand(i * 41 + 7) - 0.5) * 0.05, rand(i * 37 + 3) * Math.PI * 2, (rand(i * 43 + 9) - 0.5) * 0.05);
          let w = s * (0.92 + rand(i * 29 + 11) * 0.18), tall = s;
          const dm = i >= 0 ? measured?.[i] : undefined;
          if (dm !== undefined) {
            // Live oaks and ficus spread wider than they are tall; a palm's head stays the same size whatever its height.
            tall = Math.abs(dm) / 10 / (kind === 'palmB' ? 11.6 : kind === 'sabal' ? 8.2 : kind === 'pine' ? 14.8 : kind === 'linden' || kind === 'locust' ? 9 : 10);
            w = kind === 'pine' ? 0.42 + tall * 0.62 : kind === 'sabal' ? 0.72 + tall * 0.28 : isPalm ? 0.62 + tall * 0.3 : tall * (1.25 + rand(i * 29 + 11) * 0.35);
          }
          mesh.setMatrixAt(k, mat4.compose(pos.set(x, 0, z), q.setFromEuler(eul), scl.set(w, tall, w)));
          if (leafy) mesh.setColorAt(k, white);
        });
        if (fixed) { this.addTreeBlocks(mesh, !leafy); continue; }
        this.registerTrees(mesh, thin ? sparse : far ? near : 0, thin ? Infinity : far ? sparse : near);
        this.group.add(mesh);
      }
    }
  }

  /** Screened pool enclosures behind the houses: an aluminium frame with a sloping shoulder and a flat top, see-through. */
  private buildPoolCages(): void {
    type V = [number, number, number];
    const cages = this.world.raw.cages;
    if (!cages?.length) return;
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 128);
    ctx.fillStyle = 'rgba(128,132,130,0.34)'; ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 128, 4); ctx.fillRect(0, 124, 128, 4); ctx.fillRect(0, 0, 4, 128); ctx.fillRect(124, 0, 4, 128);
    const map = new THREE.CanvasTexture(cv);
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const BLOCK = 420, blocks = new Map<string, { pos: number[]; norm: number[]; uv: number[]; col: number[] }>();
    const bronze = new THREE.Color('#4a4038'), pale = new THREE.Color('#dfe2df');
    for (let i = 0; i + 5 < cages.length; i += 6) {
      const [x, z, deg, w, d, h] = cages.slice(i, i + 6);
      const key = `${Math.floor(x / BLOCK)},${Math.floor(z / BLOCK)}`;
      let b = blocks.get(key);
      if (!b) { b = { pos: [], norm: [], uv: [], col: [] }; blocks.set(key, b); }
      const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180), col = rand(i * 7 + 5) < 0.7 ? bronze : pale;
      const eave = Math.max(2.2, h - 0.9), inset = Math.min(1.2, Math.min(w, d) * 0.22);
      const at = (px: number, py: number, pz: number): V => [x + px * c - pz * s, py, z + px * s + pz * c];
      const sheet = (q: V[], n: V, across: number, up: number) => {
        const u = Math.max(1, Math.round(across / 2.1)), v = Math.max(1, Math.round(up / 2.1)), uv = [[0, 0], [u, 0], [u, v], [0, v]];
        for (const k of [0, 1, 2, 0, 2, 3]) { b!.pos.push(...q[k]); b!.norm.push(n[0] * c - n[2] * s, n[1], n[0] * s + n[2] * c); b!.uv.push(uv[k][0], uv[k][1]); b!.col.push(col.r, col.g, col.b); }
      };
      const W = w / 2, D = d / 2, wi = W - inset, di = D - inset;
      for (const [ax, az, bx, bz, nx, nz] of [[-W, -D, W, -D, 0, -1], [W, -D, W, D, 1, 0], [W, D, -W, D, 0, 1], [-W, D, -W, -D, -1, 0]]) {
        const len = Math.hypot(bx - ax, bz - az), ix = (v: number) => clamp(v, -wi, wi), iz = (v: number) => clamp(v, -di, di);
        sheet([at(ax, 0, az), at(bx, 0, bz), at(bx, eave, bz), at(ax, eave, az)], [nx, 0, nz], len, eave);
        sheet([at(ax, eave, az), at(bx, eave, bz), at(ix(bx), h, iz(bz)), at(ix(ax), h, iz(az))], [nx * 0.6, 0.8, nz * 0.6], len, 1.5);
      }
      sheet([at(-wi, h, -di), at(wi, h, -di), at(wi, h, di), at(-wi, h, di)], [0, 1, 0], wi * 2, di * 2);
    }
    const mat = new THREE.MeshStandardMaterial({ map, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.2 });
    for (const b of blocks.values()) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'pool-cages'; mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  /** Clipped hedges and shrub beds: small leafy mounds, drawn only near the car. */
  private buildHedges(foliage: FoliageAssets): void {
    const hedges = this.world.raw.hedges ?? [], at = [...hedges, ...(this.world.raw.scrub ?? [])], n = Math.floor(at.length / 3), wild = hedges.length / 3;
    if (!n) return;
    // The crown of a street tree, thinned, set on the ground and squashed to one metre each way.
    const mound = (geo: THREE.BufferGeometry, sink: number): THREE.BufferGeometry => {
      geo.computeBoundingBox();
      const box = geo.boundingBox!, size = box.getSize(new THREE.Vector3());
      return geo.translate(-(box.min.x + box.max.x) / 2, -box.min.y - size.y * sink, -(box.min.z + box.max.z) / 2).scale(1.25 / size.x, 1.2 / size.y, 1.25 / size.z);
    };
    const clipped = mound(thinOut(foliage.trees.linden.leafFar, this.detail === 'low' ? 4 : 2, this.detail === 'low' ? 2 : 1.55), 0.16);
    // Wild ground is mostly saw palmetto: the upper half of a sabal's head, sitting on the soil.
    const palmetto = mound(thinOut(foliage.trees.sabal.leafFar, this.detail === 'low' ? 3 : 2, this.detail === 'low' ? 1.25 : 1.1), 0.42);
    const mat = makeLeafMaterial(foliage, { uTreeSnow: this.treeSnowUniform, uWindTime: this.windTime, uHero: { value: new THREE.Vector3() } }, 1.0);
    this.treeCrownMats.push(mat);
    const isPalmetto = (i: number): boolean => i >= wild && rand(Math.floor(at[i * 3] / 18) * 57 + Math.floor(at[i * 3 + 1] / 18) * 91) < 0.6;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), white = new THREE.Color('#ffffff'), dusty = new THREE.Color();
    for (const [name, geo, own] of [['hedges', clipped, false], ['palmetto', palmetto, true]] as const) {
      const list: number[] = [];
      for (let i = 0; i < n; i++) if (isPalmetto(i) === own) list.push(i);
      if (!list.length) continue;
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      mesh.name = name; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = this.detail === 'high';
      list.forEach((i, k) => {
      // Wild clumps spread wider than clipped ones and vary from palmetto green to dry olive.
      const w = i < wild ? 1.55 + rand(i * 7 + 3) * 0.5 : 2.5 + rand(i * 7 + 3) * 1.5;
      m.compose(new THREE.Vector3(at[i * 3], 0, at[i * 3 + 1]), q.setFromAxisAngle(up, rand(i * 11 + 1) * Math.PI * 2), new THREE.Vector3(w, at[i * 3 + 2] * 1.05, w));
      mesh.setMatrixAt(k, m); mesh.setColorAt(k, i < wild ? white : dusty.setRGB(0.86 + rand(i * 5 + 2) * 0.3, 0.92 + rand(i * 3 + 1) * 0.16, 0.74 + rand(i * 13 + 4) * 0.2));
      });
      this.registerTrees(mesh, 0, this.detail === 'high' ? 150 : this.detail === 'medium' ? 100 : 60);
      this.group.add(mesh);
    }
  }

  private buildTrees(): void {
    const world = this.world;
    const realTreeCount = Math.floor(world.trees.length / 2);
    // No planted tree grows out of a river or on the bridge across it.
    const dry = (t: number[]) => { const out: number[] = []; for (let i = 0; i + 1 < t.length; i += 2) if (!this.world.isWaterAt(t[i], t[i + 1], true)) out.push(t[i], t[i + 1]); return out; };
    this.streetTrees = dry(this.streetTrees); this.extraTrees = dry(this.extraTrees);
    const streetTreeCount = Math.floor(this.streetTrees.length / 2);
    const count = realTreeCount + streetTreeCount + Math.floor(this.extraTrees.length / 2);
    if (count <= 0) return;
    const P = this.pbr;
    const palm = this.treeIsPalm;
    const foliage = getFoliage();
    const treeXZ = (i: number): [number, number] => {
      if (i < realTreeCount) return [world.trees[i * 2], world.trees[i * 2 + 1]];
      if (i < realTreeCount + streetTreeCount) { const k = i - realTreeCount; return [this.streetTrees[k * 2], this.streetTrees[k * 2 + 1]]; }
      const k = i - realTreeCount - streetTreeCount;
      return [this.extraTrees[k * 2], this.extraTrees[k * 2 + 1]];
    };

    // Trunks stop the car, except seedlings and the odd surveyed crown whose centre falls on the tarmac.
    for (let i = 0; i < count; i++) {
      const [x, z] = treeXZ(i), dm = world.raw.treeH?.[i], h = dm === undefined ? 8 : Math.abs(dm) / 10;
      if (h < 3 || world.isInsideAnyRoad(x, z, 0.3) || world.isLot(x, z)) continue;
      world.solids.add({ x, y: z, r: 0.14 + h * 0.014, h });
    }

    if (foliage) {
      this.buildGrownTrees(foliage, count, realTreeCount, streetTreeCount, treeXZ);
      this.buildHedges(foliage);
      this.buildTreePits(streetTreeCount, palm);
      return;
    }

    const trunkMat = new THREE.MeshStandardMaterial({
      color: palm ? '#8a7a62' : '#5b4737', roughness: 0.95, metalness: 0,
      map: P.concrete.map, normalMap: P.concrete.normalMap,
    });
    trunkMat.map = P.concrete.map;
    trunkMat.normalScale?.set(1.0, 1.0);

    const variants = Math.min(palm ? 2 : 3, count);
    const counts = new Array<number>(variants).fill(0);
    const variantOf = (i: number) => i % variants;
    for (let i = 0; i < count; i++) counts[variantOf(i)]++;

    let trunkGeo: THREE.BufferGeometry;
    const variantSeed = this.seed * 0.37 + 5;
    if (palm) {
      trunkGeo = new THREE.CylinderGeometry(0.16, 0.3, 6.4, 8, 4);
      trunkGeo.translate(0, 3.2, 0);
      const pa = trunkGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let k = 0; k < pa.count; k++) {
        const y = pa.getY(k);
        pa.setX(k, pa.getX(k) + Math.pow(y / 6.4, 2) * 0.55);
      }
      trunkGeo.computeVertexNormals();
    } else {
      // Trunk plus a few scaffold branches reaching into the crown.
      const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.15, 0.26, 3.3, 8, 2).translate(0, 1.65, 0)];
      for (let b = 0; b < 5; b++) {
        const a = (b / 5) * Math.PI * 2 + variantSeed * 1.7 + 0.4;
        const lean = 0.55 + rand(variantSeed * 3.1 + b * 7.7) * 0.4;
        const len = 1.5 + rand(variantSeed * 5.3 + b * 3.3) * 0.8;
        const br = new THREE.CylinderGeometry(0.035, 0.085, len, 5, 1, true).translate(0, len / 2, 0);
        br.rotateZ(-lean);
        br.rotateY(a);
        br.translate(0, 2.75 + rand(variantSeed + b * 11.1) * 0.35, 0);
        parts.push(br);
      }
      trunkGeo = mergeGeometries(parts, false) || parts[0];
      for (const p of parts) p.dispose();
    }
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    trunks.frustumCulled = false;
    trunks.castShadow = true;
    trunks.receiveShadow = true;

    const crownMeshes: THREE.InstancedMesh[] = [];
    for (let v = 0; v < variants; v++) {
      const geo = palm ? makePalmCrownGeo(v, this.seed) : makeLeafCrownGeo(v, this.seed);
      const tex = palm ? P.frondCard : P.leafCards[v];
      const mat = new THREE.MeshStandardMaterial({
        map: tex, alphaTest: 0.36, side: THREE.DoubleSide, roughness: 0.86, metalness: 0,
        color: '#ffffff', envMapIntensity: 0.25,
      });
      // Frost/snow settles on leaf cards in winter weather (multiplying instance colours alone can't desaturate green textures).
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uTreeSnow = this.treeSnowUniform;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uTreeSnow;')
          .replace('#include <map_fragment>', `#include <map_fragment>
if (uTreeSnow > 0.001) {
  float wdLum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(wdLum * 0.9 + 0.32, wdLum * 0.95 + 0.34, wdLum * 1.0 + 0.38), uTreeSnow * 0.82);
}`);
      };
      mat.customProgramCacheKey = () => 'worlddrive-tree-snow-v1';
      const mesh = new THREE.InstancedMesh(geo, mat, counts[v]);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.treeCrownMats.push(mat);
      crownMeshes.push(mesh);
    }

    const mat4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const eul = new THREE.Euler();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const col = new THREE.Color();
    const nextIdx = new Array<number>(variants).fill(0);
    for (let i = 0; i < count; i++) {
      const [x, z] = treeXZ(i);
      const inStreet = i >= realTreeCount && i < realTreeCount + streetTreeCount;
      const inBelt = i >= realTreeCount + streetTreeCount;
      const s = (palm ? 0.86 + rand(i * 23 + 5) * 0.38 : 0.78 + rand(i * 23 + 5) * 0.58) * (inBelt ? 1.28 : inStreet ? 1.12 : 1);
      const sq = palm ? 0.92 + rand(i * 29 + 11) * 0.16 : 0.9 + rand(i * 29 + 11) * 0.24;
      const rot = rand(i * 37 + 3) * Math.PI * 2;
      eul.set(0, rot, 0); q.setFromEuler(eul);
      pos.set(x, palm ? 0 : 0, z);
      scl.set(s * sq, s, s * sq);
      mat4.compose(pos, q, scl);
      trunks.setMatrixAt(i, mat4);
      const v = variantOf(i);
      const idx = nextIdx[v]++;
      const mesh = crownMeshes[v];
      // Slight random tilt makes canopies feel less cloned.
      eul.set((rand(i * 41 + 7) - 0.5) * 0.13, rot * 1.7, (rand(i * 43 + 9) - 0.5) * 0.13);
      q.setFromEuler(eul);
      scl.set(s * (0.94 + rand(i * 17 + 9) * 0.13), s * (0.92 + rand(i * 13 + 1) * 0.18), s * (0.94 + rand(i * 19 + 3) * 0.13));
      mat4.compose(pos, q, scl);
      mesh.setMatrixAt(idx, mat4);
      col.set('#ffffff');
      mesh.setColorAt(idx, col);
    }
    trunks.instanceMatrix.needsUpdate = true;
    for (let v = 0; v < variants; v++) {
      const mesh = crownMeshes[v];
      if (!mesh) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.registerTrees(mesh);
      this.group.add(mesh);
    }
    trunks.computeBoundingSphere();
    this.registerTrees(trunks);
    this.group.add(trunks);

    this.buildTreePits(streetTreeCount, palm);
  }

  private buildTreePits(streetTreeCount: number, palm: boolean): void {
    // Tree pits: a square of bare soil (with a cast-iron grate in some cities) under every street tree.
    if (streetTreeCount > 0) {
      const pos: number[] = [], uv: number[] = [], norm: number[] = [];
      const half = palm ? 0.55 : 0.72;
      for (let k = 0; k < streetTreeCount; k++) {
        const tx = this.streetTrees[k * 2], tz = this.streetTrees[k * 2 + 1];
        const q: [number, number][] = [[tx - half, tz - half], [tx + half, tz - half], [tx + half, tz + half], [tx - half, tz + half]];
        const order = [0, 2, 1, 0, 3, 2];
        const uvs: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
        for (const o of order) {
          pos.push(q[o][0], 0.168, q[o][1]); uv.push(uvs[o][0], uvs[o][1]); norm.push(0, 1, 0);
        }
      }
      const pitGeo = makeColoredGeo(pos, norm, null, uv);
      const pitMat = new THREE.MeshStandardMaterial({ map: makeTreePitTexture(), roughness: 1, metalness: 0, envMapIntensity: 0.2, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const pits = new THREE.Mesh(pitGeo, pitMat);
      pits.name = 'tree-pits';
      pits.receiveShadow = true;
      this.group.add(pits);
    }
  }

  /* ================================================================ Street lamps ================================================================ */

  /** A lamp post that stands until it is hit hard, then topples away from the car. */
  private addPost(x: number, y: number, r: number, meshes: THREE.InstancedMesh[], index: number): void {
    this.world.solids.add({ x, y, r, h: 8, fall: (dx, dy) => {
      const from = new THREE.Matrix4();
      meshes[0].getMatrixAt(index, from);
      this.falling.push({ meshes, index, from, axis: new THREE.Vector3(dy, 0, -dx), angle: 0, speed: 1.1 });
    } });
  }

  private updateFalling(dt: number): void {
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i];
      f.speed += dt * 3.4 * Math.max(0.35, Math.sin(f.angle));
      f.angle = Math.min(1.53, f.angle + f.speed * dt);
      const turn = new THREE.Matrix4().makeRotationAxis(f.axis, f.angle), at = new THREE.Vector3().setFromMatrixPosition(f.from);
      const m = new THREE.Matrix4().makeTranslation(at.x, at.y + 0.1 * Math.sin(f.angle), at.z).multiply(turn).multiply(new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z)).multiply(f.from);
      for (const mesh of f.meshes) { mesh.setMatrixAt(f.index, m); mesh.instanceMatrix.needsUpdate = true; }
      if (f.angle >= 1.53) this.falling.splice(i, 1);
    }
  }

  private buildLamps(): void {
    const world = this.world;
    const sites = world.lampSites();
    this.lamps = sites.filter((l) => !siteCovers(this.world.raw.id, l.x, l.y, 1.5));
    // The River District keeps white posts with acorn globes on its small streets; the through roads have ordinary arms.
    const acorn = (l: { x: number; y: number }) => {
      if (world.raw.id !== 'fort-myers') return false;
      const { road: r } = world.nearestRoad(l.x, l.y, 4);
      return !!r && (r.cls === 8 || r.cobbled === true);
    };
    const posts = sites.filter(acorn), chosen = posts.length ? sites.filter((l) => !acorn(l)) : sites;
    if (!chosen.length) return;

    const style = this.arch.lamp;
    const poleParts: THREE.BufferGeometry[] = [];
    let armLen = 2.0;
    let poleH = 8.2;
    // (armLen is published after the style branches below.)
    // Low-poly poles: 6-sided shafts (open-ended where the end is hidden) cut lamp geometry roughly in half
    // while keeping the street silhouette identical at driving distance.
    if (style === 'classic') {
      armLen = 0.95; poleH = 5.9;
      const base1 = new THREE.CylinderGeometry(0.24, 0.32, 0.45, 6).translate(0, 0.225, 0);
      const base2 = new THREE.CylinderGeometry(0.16, 0.24, 0.7, 6, 1, true).translate(0, 0.8, 0);
      const pole = new THREE.CylinderGeometry(0.06, 0.105, 4.6, 6, 1, true).translate(0, 3.4, 0);
      const arm = new THREE.BoxGeometry(0.065, 0.065, 0.95).translate(0, 5.82, 0.42);
      const bracket = new THREE.BoxGeometry(0.07, 0.28, 0.07).translate(0, 5.5, 0.06);
      const cap = new THREE.ConeGeometry(0.24, 0.22, 6).translate(0, 5.68, 0.86);
      poleParts.push(base1, base2, pole, arm, bracket, cap);
    } else if (style === 'modern') {
      armLen = 1.55; poleH = 6.9;
      const base = new THREE.CylinderGeometry(0.14, 0.2, 0.5, 6).translate(0, 0.25, 0);
      const pole = new THREE.CylinderGeometry(0.065, 0.11, poleH - 0.3, 6, 1, true).translate(0, (poleH - 0.3) / 2 + 0.25, 0);
      const arm = new THREE.BoxGeometry(0.075, 0.075, armLen).rotateX(-0.12).translate(0, poleH + 0.03, armLen * 0.48);
      const head = new THREE.BoxGeometry(0.26, 0.075, 0.72).translate(0, poleH + 0.12, armLen);
      poleParts.push(base, pole, arm, head);
    } else { // cobra
      armLen = 2.1; poleH = 8.3;
      const base = new THREE.CylinderGeometry(0.16, 0.22, 0.55, 6).translate(0, 0.275, 0);
      const pole = new THREE.CylinderGeometry(0.075, 0.125, poleH - 0.3, 6, 1, true).translate(0, (poleH - 0.3) / 2 + 0.25, 0);
      const arm = new THREE.BoxGeometry(0.075, 0.075, armLen).rotateX(-0.1).translate(0, poleH + 0.06, armLen * 0.48);
      // slight upward elbow
      const elbow = new THREE.BoxGeometry(0.075, 0.075, 0.6).rotateX(0.5).translate(0, poleH - 0.13, 0.26);
      const head = new THREE.BoxGeometry(0.36, 0.115, 0.86).translate(0, poleH + 0.08, armLen);
      poleParts.push(base, pole, arm, elbow, head);
    }
    this.lampReach = armLen;
    const poleGeo = mergeGeometries(poleParts, false) || poleParts[0];
    // On a timber power pole only the bracket and the lantern are added, a little below the wires.
    const onWood = chosen.filter((l) => l.wood), WOOD_DROP = 1.05;
    const poleMat = new THREE.MeshStandardMaterial({
      color: this.surveyed ? '#8b908f' : style === 'classic' ? '#1f2d2b' : style === 'cobra' ? '#30373a' : '#5a6064',
      roughness: style === 'modern' ? 0.45 : 0.62, metalness: 0.62,
    });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, chosen.length);
    poles.frustumCulled = false;
    poles.castShadow = false;
    poles.receiveShadow = false;

    // Emissive lantern / LED lens at the arm end.
    let lensGeo: THREE.BufferGeometry;
    if (style === 'classic') {
      const lantern = new THREE.CylinderGeometry(0.2, 0.27, 0.48, 8, 1, false);
      lensGeo = lantern.translate(0, 5.38, 0.86);
    } else {
      lensGeo = new THREE.BoxGeometry(style === 'modern' ? 0.22 : 0.3, 0.035, style === 'modern' ? 0.54 : 0.66)
        .translate(0, poleH + (style === 'modern' ? 0.075 : 0.01), armLen - 0.02);
    }
    const headMat = new THREE.MeshBasicMaterial({ color: '#ffe2ae', toneMapped: false });
    const heads = new THREE.InstancedMesh(lensGeo, headMat, chosen.length);
    heads.frustumCulled = false;

    const poolTex = makeRadialTexture('rgba(255,214,152,0.9)', 'rgba(255,188,112,0.34)', 'rgba(255,170,80,0)');
    const poolSize = style === 'classic' ? 17 : 24;
    const poolGeo = new THREE.PlaneGeometry(poolSize, poolSize);
    poolGeo.rotateX(-Math.PI / 2);
    const poolMat = new THREE.MeshBasicMaterial({
      map: poolTex, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false, color: '#ffd6a0',
    });
    const pools = new THREE.InstancedMesh(poolGeo, poolMat, chosen.length);
    pools.frustumCulled = false;
    pools.renderOrder = 3;

    const arms = onWood.length ? new THREE.InstancedMesh(mergeGeometries(poleParts.slice(2), false) || poleParts[2], poleMat, onWood.length) : null;
    const NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0);
    const mat4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const eul = new THREE.Euler();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    for (let i = 0; i < chosen.length; i++) {
      const l = chosen[i];
      eul.set(0, l.angle, 0);
      q.setFromEuler(eul);
      pos.set(l.x, this.world.deckAt(l.x, l.y, 99, 1.7) - (l.wood ? WOOD_DROP : 0), l.y);
      scl.set(1, 1, 1);
      mat4.compose(pos, q, scl);
      heads.setMatrixAt(i, mat4);
      if (l.wood) arms?.setMatrixAt(onWood.indexOf(l), mat4);
      poles.setMatrixAt(i, l.wood ? NOWHERE : mat4);
      const gx = l.x + Math.sin(l.angle) * armLen;
      const gz = l.y + Math.cos(l.angle) * armLen;
      pos.set(gx, 0.055, gz);
      mat4.compose(pos, q, scl);
      pools.setMatrixAt(i, mat4);
    }
    chosen.forEach((l, i) => { if (!l.wood) this.addPost(l.x, l.y, 0.12, [poles, heads], i); });
    if (arms) { arms.name = 'lamp-brackets'; arms.computeBoundingSphere(); this.group.add(arms); }
    // Power poles do not give way.
    for (const p of this.world.utilityPoles()) this.world.solids.add({ x: p.x, y: p.y, r: 0.17, h: 9 });
    poles.instanceMatrix.needsUpdate = true; heads.instanceMatrix.needsUpdate = true; pools.instanceMatrix.needsUpdate = true;
    poles.computeBoundingSphere(); heads.computeBoundingSphere(); pools.computeBoundingSphere();
    this.group.add(poles, heads, pools);
    this.lampPoleMesh = poles; this.lampHeadMesh = heads; this.lampPoolMesh = pools;
    this.lampHeadMat = headMat; this.lampPoolMat = poolMat; this.lampPoleMat = poleMat;
    if (posts.length) {
      const lathe = (p: [number, number][], seg: number) => new THREE.LatheGeometry(p.map(([r, y]) => new THREE.Vector2(r, y)), seg);
      // Fluted base, slim shaft and collar, then the globe with its little cap.
      const shaft = mergeGeometries([
        lathe([[0.27, 0], [0.27, 0.12], [0.2, 0.2], [0.19, 0.62], [0.12, 0.78], [0.085, 1.0], [0.06, 3.15], [0.11, 3.22], [0.13, 3.32], [0.1, 3.38]], 10),
        lathe([[0.17, 3.98], [0.09, 4.08], [0.03, 4.2], [0, 4.28]], 10),
      ]);
      const globe = lathe([[0.09, 3.38], [0.2, 3.52], [0.23, 3.7], [0.19, 3.9], [0.12, 3.99]], 12);
      const white = new THREE.MeshStandardMaterial({ color: '#e9e8e3', roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide });
      const a = new THREE.InstancedMesh(shaft, white, posts.length), b = new THREE.InstancedMesh(globe, headMat, posts.length);
      posts.forEach((l, i) => { mat4.makeTranslation(l.x + Math.sin(l.angle) * -0.1, this.world.deckAt(l.x, l.y, 99, 1.7), l.y + Math.cos(l.angle) * -0.1); a.setMatrixAt(i, mat4); b.setMatrixAt(i, mat4); });
      posts.forEach((l, i) => this.addPost(l.x + Math.sin(l.angle) * -0.1, l.y + Math.cos(l.angle) * -0.1, 0.16, [a, b], i));
      a.castShadow = true; a.name = 'acorn-posts';
      a.computeBoundingSphere(); b.computeBoundingSphere();
      this.group.add(a, b);
    }
  }

  /* ================================================================ Outer skyline ================================================================ */

  /** Bake every lamp's pool of light into one top-down texture (see LAMP_FRAG_PARS). */
  private buildLampMap(): void {
    const S = 2048;
    const span = Math.max(800, this.playRadius * 2 + 80);
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const g = c.getContext('2d');
    if (!g) return;
    g.fillStyle = '#000';
    g.fillRect(0, 0, S, S);
    g.globalCompositeOperation = 'lighter';
    const reach = this.lampReach;
    const R = 14.5 * (S / span); // pool radius in texels
    for (const l of this.lamps) {
      const hx = l.x + Math.sin(l.angle) * reach, hz = l.y + Math.cos(l.angle) * reach;
      const px = (hx / span + 0.5) * S, py = (hz / span + 0.5) * S;
      if (px < -R || py < -R || px > S + R || py > S + R) continue;
      const grad = g.createRadialGradient(px, py, 0, px, py, R);
      grad.addColorStop(0, 'rgba(255,0,0,0.95)');
      grad.addColorStop(0.18, 'rgba(255,0,0,0.62)');
      grad.addColorStop(0.5, 'rgba(255,0,0,0.2)');
      grad.addColorStop(1, 'rgba(255,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(px - R, py - R, R * 2, R * 2);
    }
    // Green holds height-weighted footprints. Mipmaps integrate the surrounding
    // blocks at two radii without another texture or per-frame shadow pass.
    g.save();
    g.setTransform(S / span, 0, 0, S / span, S / 2, S / 2);
    for (const b of this.world.buildings) {
      g.fillStyle = 'rgb(0,' + Math.round(255 * b.h / (b.h + 10)) + ',0)';
      g.fill(b.path);
    }
    // Blue stores soft contact shadows, including on the no-shadow quality tier.
    const shade = (x: number, z: number, radius: number) => {
      const pool = g.createRadialGradient(x, z, 0, x, z, radius);
      pool.addColorStop(0, 'rgba(0,0,255,0.95)');
      pool.addColorStop(0.45, 'rgba(0,0,255,0.46)');
      pool.addColorStop(1, 'rgba(0,0,255,0)');
      g.fillStyle = pool;
      g.fillRect(x - radius, z - radius, 2 * radius, 2 * radius);
    };
    for (const trees of [this.streetTrees, this.world.trees, this.extraTrees]) {
      for (let i = 0; i < trees.length; i += 2) shade(trees[i], trees[i + 1], this.treeIsPalm ? 2.6 : 4.2);
    }
    for (const lamp of this.lamps) shade(lamp.x, lamp.y, 1.45);
    g.restore();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.NoColorSpace;
    tex.flipY = false; // canvas row 0 is world z = -span/2
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.name = 'lamp-lightmap';
    this.lampUniforms.uLampMap.value = tex;
    this.lampUniforms.uLampSpan.value = span;
  }

  private buildOuterSkyline(): void {
    const world = this.world;
    const r0 = world.playRadius + world.waterRingWidth + 70;
    const rMax = r0 + 2500;
    const cell = 126;
    let s = this.seed * 7919 + 17;
    const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    const pos: number[] = [], norm: number[] = [], col: number[] = [];
    const pushQuad = (a: number[], b: number[], c: number[], d: number[], nx: number, ny: number, nz: number, color: THREE.Color) => {
      const [p, q, r] = orient(a, b, c, nx, ny, nz);
      const seq = [p, q, r, ...orient(a, c, d, nx, ny, nz)];
      for (const vtx of seq) {
        pos.push(vtx[0], vtx[1], vtx[2]); norm.push(nx, ny, nz); col.push(color.r, color.g, color.b);
      }
    };
    const addBox = (cx: number, cz: number, sx: number, sz: number, y0: number, y1: number, color: THREE.Color) => {
      const hw = sx / 2, hd = sz / 2;
      const a: [number, number][] = [[cx - hw, cz - hd], [cx + hw, cz - hd], [cx + hw, cz + hd], [cx - hw, cz + hd]];
      for (let i = 0; i < 4; i++) {
        const p = a[i], q = a[(i + 1) % 4];
        const nx = i === 0 ? 0 : i === 1 ? 1 : i === 2 ? 0 : -1;
        const nz = i === 0 ? -1 : i === 1 ? 0 : i === 2 ? 1 : 0;
        pushQuad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], nx, 0, nz, color);
      }
      pushQuad([a[0][0], y1, a[0][1]], [a[1][0], y1, a[1][1]], [a[2][0], y1, a[2][1]], [a[3][0], y1, a[3][1]], 0, 1, 0, color.clone().multiplyScalar(0.8));
    };

    const arch = this.arch;
    const wallPalettes = [
      arch.walls[FACADE_STYLES.STONE] || ['#c9bda9'], arch.walls[FACADE_STYLES.BRICK] || ['#8e5342'],
      arch.walls[FACADE_STYLES.GLASS] || ['#5c7387'], arch.walls[FACADE_STYLES.STUCCO] || ['#d6c8b2'],
      arch.walls[FACADE_STYLES.TILE] || ['#c4c0b8'], arch.walls[FACADE_STYLES.RIBBON] || ['#a6a6a1'],
    ];
    const pickColor = () => {
      const pal = wallPalettes[Math.floor(rnd() * wallPalettes.length) % wallPalettes.length];
      return C(pal[Math.floor(rnd() * pal.length) % pal.length]);
    };
    const bias = arch.skylineBias;
    const cells = Math.ceil(rMax / cell);
    for (let ix = -cells; ix <= cells; ix++) {
      for (let iz = -cells; iz <= cells; iz++) {
        const ccx = (ix + 0.5) * cell, ccz = (iz + 0.5) * cell;
        const rr = Math.hypot(ccx, ccz);
        if (rr < r0 || rr > rMax || this.waterfront?.isSeaward(ccx, ccz, cell)) continue;
        const densityKeep = rnd();
        const distK = clamp((rr - r0) / (rMax - r0), 0, 1);
        if (densityKeep < 0.14 + distK * 0.3) continue; // parks / low-density gaps increase with distance
        // Rotate the distant street grid slightly by district.
        const blockCount = rr < r0 + 900 ? 3 + Math.floor(rnd() * 2) : 2 + Math.floor(rnd() * 2);
        const baseH = (18 + (1 - distK) * 26) * bias;
        for (let k = 0; k < blockCount; k++) {
          const ox = (rnd() - 0.5) * (cell - 34), oz = (rnd() - 0.5) * (cell - 34);
          const bw = 20 + rnd() * 30, bd = 18 + rnd() * 28;
          const bx = ccx + ox, bz = ccz + oz;
          const peak = rnd();
          let h = baseH * (0.45 + Math.pow(rnd(), 1.7) * 1.25);
          if (peak > 0.93) h = (75 + rnd() * 95) * Math.max(0.8, bias);
          h = clamp(h, 7, 190);
          const c = pickColor();
          c.offsetHSL(0, -0.06, (rnd() - 0.5) * 0.08);
          // Slight distance desaturation/haze baked into colours helps the backdrop recede.
          c.lerp(C('#b9c1c7'), distK * 0.22);
          addBox(bx, bz, bw, bd, 0, h, c);
          if (h > 55 && rnd() > 0.35) addBox(bx, bz, bw * 0.6, bd * 0.6, h, h + 8 + rnd() * 16, c.clone().multiplyScalar(0.94));
          if (h > 105 && rnd() > 0.55) addBox(bx, bz, 0.7, 0.7, h + 8, h + 28 + rnd() * 12, C('#777d82'));
        }
      }
    }
    if (!pos.length) { this.skylineMat = new THREE.MeshStandardMaterial(); this.skylineMesh = null; return; }
    const geo = makeColoredGeo(pos, norm, col, null);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.02, envMapIntensity: 0.35 });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.skylineUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSkyPos;\nvarying vec3 vSkyNrm;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkyPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvSkyNrm = normalize(mat3(modelMatrix) * normal);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vSkyPos; varying vec3 vSkyNrm;
uniform float uNight; uniform float uWinGlow;
float skHash(vec2 p){ vec3 p3=fract(vec3(p.xyx)*0.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
float skWall = step(0.5, 1.0 - abs(vSkyNrm.y));
float skWin = 0.0; float skLit = 0.0;
if (skWall > 0.5) {
  float hcoord = dot(vSkyPos.xz, vec2(abs(vSkyNrm.z), abs(vSkyNrm.x)));
  vec2 cell2 = vec2(hcoord / 3.1, vSkyPos.y / 3.4);
  vec2 f2 = fract(cell2);
  float aa = max(fwidth(cell2.x), fwidth(cell2.y));
  float fade = 1.0 - smoothstep(0.35, 0.85, aa);
  skWin = smoothstep(0.28, 0.36, f2.x) * (1.0 - smoothstep(0.64, 0.72, f2.x)) * smoothstep(0.3, 0.38, f2.y) * (1.0 - smoothstep(0.72, 0.8, f2.y));
  skWin *= fade + (1.0 - fade) * 0.18;
  float bseed = skHash(floor(vec2(hcoord / 19.0, vSkyPos.y / 31.0)));
  skLit = step(0.55, skHash(floor(cell2) + bseed * 17.0)) * step(0.3, bseed);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.06, 0.08, 0.11), vec3(0.14, 0.19, 0.25), fract(cell2.y * 3.0)), skWin * 0.8);
} else {
  diffuseColor.rgb *= 0.8;
}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (skWall > 0.5) totalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * skWin * skLit * uNight * uWinGlow * 1.15;`);
    };
    mat.customProgramCacheKey = () => 'worlddrive-skyline-v1';
    this.skylineMat = mat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'outer-skyline';
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    this.skylineMesh = mesh;
    this.group.add(mesh);
  }

  /* ================================================================ Theme updates ================================================================ */

  applyLook(look: CityLook): void {
    const { day, condition } = look;
    const snow = condition === 'snow';
    const wet = condition === 'rain' || condition === 'thunder' || condition === 'drizzle';
    const key = `${day ? 'd' : 'n'}|${condition}|${look.lampsOn ? 'l' : 'x'}`;
    const colors = computeLookColors(look);
    if (this.surveyed) {
      // Florida asphalt is old limestone aggregate, bleached tan-grey by the sun; the brick streets are red clay pavers.
      for (const r of colors.roads) r.multiply(new THREE.Color(1.78, 1.7, 1.56)).lerp(C('#9b968c'), 0.2);
      colors.cobble.multiply(C('#b3897a'));
      colors.curb.lerp(C('#d6d2c8'), 0.6);
      // Pavements are plain poured concrete, bleached nearly white.
      colors.sidewalkTint.multiply(new THREE.Color(1.34, 1.32, 1.27));
    }
    this.currentColors = colors;

    if (key !== this.lookKey) {
      this.lookKey = key;
      if (this.roadMesh) {
        fillByKind(this.roadMesh.geometry.getAttribute('color') as THREE.BufferAttribute, this.roadKinds, colors.roads);
        fillByKind(this.roadMesh.geometry.getAttribute('aKind') as THREE.BufferAttribute, this.roadKinds, colors.roads);
      }
      if (this.areaMesh) fillByKind(this.areaMesh.geometry.getAttribute('color') as THREE.BufferAttribute, this.areaKinds, colors.areas);
      fillByKind(this.waterMesh.geometry.getAttribute('color') as THREE.BufferAttribute, this.waterKinds, [colors.water, colors.waterway]);
      fillAll(this.sidewalkMesh.geometry.getAttribute('color') as THREE.BufferAttribute, colors.sidewalkTint);
      if (this.cobbleMesh) this.cobbleMat.color.copy(colors.cobble);
      this.curbMat.color.copy(colors.curb);
      // Ambient occlusion takes the foot of the kerb for a deep crease; give the pale concrete back some of its light.
      this.curbMat.emissive.copy(colors.curb);
      this.curbMat.emissiveIntensity = day ? 0.34 : 0.03;
      this.outerLandMat.color.copy(colors.outerLand);
      this.markingMat.color.copy(colors.marking);
      this.markingMat.opacity = colors.markingOpacity;
      if (this.markingYellowMat) {
        this.markingYellowMat.color.set(snow ? '#d9c37b' : day ? '#e7b63c' : '#a68336');
        this.markingYellowMat.opacity = colors.markingOpacity;
      }
      // The next visibility update assigns the palette by original tree index.
      for (const batch of this.treeBatches) batch.dirty = true;
      for (const b of this.treeBlocks) {
        if (b.bark) continue;
        b.from.forEach((i, k) => b.mesh.setColorAt(k, colors.trees[i % colors.trees.length]));
        b.mesh.instanceColor!.needsUpdate = true;
      }
    }

    // Ground & terrain.
    this.groundMat.color.copy(colors.ground);
    this.groundMat.roughness = snow ? 0.86 : wet ? 6.2 / 10 : 1.0;
    this.groundMat.metalness = wet && !snow ? 0.08 : 0;
    this.groundMat.envMapIntensity = wet ? 0.9 : 0.28;
    this.outerLandMat.roughness = 1.0;
    this.outerLandMat.envMapIntensity = 0.42;
    this.parkMat.color.copy(colors.park);
    this.parkMat.roughness = snow ? 0.86 : wet ? 0.62 : 1.0;
    this.parkMat.metalness = wet && !snow ? 0.06 : 0;
    this.parkMat.envMapIntensity = wet ? 0.8 : 0.28;
    this.parkPathMat.color.set(day ? (snow ? '#cbd3d8' : wet ? '#ada79d' : '#cdc0a8') : (snow ? '#7d8a9b' : '#55606f'));
    this.parkPathMat.roughness = wet && !snow ? 0.6 : 0.95;
    this.parkPathMat.envMapIntensity = wet ? 0.7 : 0.3;

    // Asphalt PBR response.
    this.roadUniforms.uWet.value = wet && !snow ? (condition === 'drizzle' ? 0.55 : 1) : 0;
    if (snow) {
      this.roadMat.roughness = 0.78; this.roadMat.metalness = 0.03; this.roadMat.envMapIntensity = 0.5;
      this.roadMat.normalScale.set(0.32, 0.32);
      this.cobbleMat.roughness = 0.82; this.cobbleMat.envMapIntensity = 0.42;
      this.cobbleMat.normalScale.set(0.45, 0.45);
    } else if (wet) {
      const k = condition === 'drizzle' ? 0.55 : 1.0;
      this.roadMat.roughness = 0.62 - 0.22 * k; this.roadMat.metalness = 0.03 + 0.11 * k; this.roadMat.envMapIntensity = 0.55 + 0.72 * k;
      // Damp tarmac hides the fine aggregate: flatten the bump response for broad, glassy sky reflections.
      this.roadMat.normalScale.set(0.24 - 0.05 * k, 0.24 - 0.05 * k);
      this.cobbleMat.roughness = 0.6 - 0.22 * k; this.cobbleMat.metalness = 0.02 + 0.08 * k; this.cobbleMat.envMapIntensity = 0.65 + 0.6 * k;
      this.cobbleMat.normalScale.set(0.55, 0.55);
    } else {
      this.roadMat.roughness = 0.94; this.roadMat.metalness = 0.02; this.roadMat.envMapIntensity = day ? 0.48 : 0.75;
      this.roadMat.normalScale.set(0.62, 0.62);
      this.cobbleMat.roughness = 0.88; this.cobbleMat.metalness = 0.01; this.cobbleMat.envMapIntensity = day ? 0.4 : 0.6;
      this.cobbleMat.normalScale.set(1.0, 1.0);
    }
    this.sidewalkMat.roughness = wet && !snow ? 0.48 : 0.94;
    this.sidewalkMat.metalness = wet && !snow ? 0.08 : 0;
    this.sidewalkMat.envMapIntensity = wet ? 0.8 : 0.32;
    this.curbMat.roughness = wet && !snow ? 0.55 : 0.9;
    this.curbMat.envMapIntensity = wet ? 1.1 : 1;
    this.areaMat.roughness = 0.95; this.areaMat.metalness = 0;
    this.markingMat.roughness = wet && !snow ? 0.35 : 0.72;
    this.markingMat.envMapIntensity = wet ? 0.8 : 0.3;
    this.markingMat.emissive = this.markingMat.emissive || new THREE.Color(0, 0, 0);

    this.waterMat.roughness = wet ? 0.055 : 0.07;
    this.waterMat.envMapIntensity = day ? 1.55 : 1.9;
    this.waterMat.normalScale.set(wet ? 0.72 : 0.55, wet ? 0.72 : 0.55);

    // Facade uniforms.
    this.treeSnowUniform.value = snow ? 1 : 0;
    this.surveySigns?.setNight(!day);
    this.buildingUniforms.uNight.value = day ? 0 : 1;
    this.modelled?.setNight(day ? 0 : 1);
    this.buildingUniforms.uLate.value = look.late ?? 0;
    this.pedestrians?.setBusy(1 - 0.88 * (look.late ?? 0));
    this.landmarkBatch?.setGlow(day ? 0.22 : 1);
    this.buildingUniforms.uSnow.value = snow ? 1 : 0;
    this.buildingUniforms.uWinGlow.value = day ? 1.0 : condition === 'thunder' ? 0.95 : 0.82;
    this.buildingMat.roughness = 1.0;
    this.buildingMat.envMapIntensity = wet ? 1.5 : day ? 1.0 : 1.0;
    // What glass mirrors at street level: the far side of the street, sunlit by day and lamp-lit by night.
    const canyon = day ? (wet ? 0.15 : 0.2) : 0.022;
    this.buildingUniforms.uCanyon.value.setRGB(canyon * 1.04, canyon, canyon * 0.94);
    this.skylineUniforms.uNight.value = day ? 0 : 1;
    this.skylineUniforms.uWinGlow.value = 1.0;

    // Street lamp heads (the pools of light now come from the baked lamp map, not from painted decals).
    this.lampUniforms.uLampOn.value = look.lampsOn ? 1 : 0;
    if (this.lampHeadMesh && this.lampPoolMesh) {
      this.lampHeadMesh.visible = true;
      this.lampPoolMesh.visible = false;
      if (this.lampHeadMat) {
        if (look.lampsOn) this.lampHeadMat.color.setRGB(look.storm ? 2.4 : 2.65, look.storm ? 1.66 : 1.96, 1.04);
        else this.lampHeadMat.color.set(day ? '#c4c8c2' : '#69757b');
      }
      // In flat daytime overcast/rain a full lamp pool looks like a painted orange smear; just a hint of warmth.
      if (this.lampPoolMat) this.lampPoolMat.opacity = !look.lampsOn ? 0 : day ? (look.storm ? 0.095 : 0.07) : (look.storm ? 0.52 : 0.42);
    }
  }

  update(dt: number, time: number, focus?: { x: number; y: number }): void {
    this.time = time;
    this.windTime.value = time;
    if (this.falling.length) this.updateFalling(dt);
    // Two scrolling water normal layers give a more organic, directional ripple.
    this.waterNormal.offset.set(time * 0.012, time * 0.019);
    if (focus && dt > 0) this.pedestrians.update(dt, focus);
    this.landmarkBatch?.setTime(time);
    this.waterfront?.update(dt, time, focus);
    if (dt > 0) this.signals?.update(time);
  }

  /** Load the sharp ground photographs around the camera (surveyed places only). */
  streamGround(renderer: THREE.WebGLRenderer, x: number, z: number): void { this.groundStream?.update(renderer, x, z); this.modelled?.update(x, z); }

  dispose(): void {
    // The Blender models are kept for the next visit, so they must not be disposed with the rest.
    if (this.modelled) { this.group.remove(this.modelled.group); this.modelled.onSolid = null; }
    this.groundStream?.dispose();
    this.surveySigns?.dispose();
    this.waterfront?.dispose(); this.waterfront = null;
    if (this.streetFurniture) { disposeStreetFurniture(this.streetFurniture); this.streetFurniture = null; }
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    this.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) geos.add(mesh.geometry);
      const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(m)) m.forEach((x) => mats.add(x));
      else if (m) mats.add(m);
    });
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    this.groundTextures.map.dispose(); this.groundTextures.normalMap.dispose(); this.groundTextures.roughnessMap.dispose();
    this.shopAtlas?.dispose();
    if (this.walkTextures) { this.walkTextures.map.dispose(); this.walkTextures.normalMap.dispose(); this.walkTextures.roughnessMap.dispose(); }
  }
}

/* ================================================================ Helpers outside the class ================================================================ */

function fillByKind(attr: THREE.BufferAttribute, kinds: Uint8Array, palette: THREE.Color[]): void {
  const arr = attr.array as Float32Array;
  for (let i = 0; i < kinds.length; i++) {
    const c = palette[kinds[i]] || palette[0];
    arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
  }
  attr.needsUpdate = true;
}

function fillAll(attr: THREE.BufferAttribute, c: THREE.Color): void {
  const arr = attr.array as Float32Array;
  for (let i = 0; i < arr.length; i += 3) { arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b; }
  attr.needsUpdate = true;
}

function cloneSet(p: PBRSet): { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture } {
  const map = p.map.clone(); map.needsUpdate = true;
  const normalMap = p.normalMap.clone(); normalMap.needsUpdate = true;
  const roughnessMap = p.roughnessMap.clone(); roughnessMap.needsUpdate = true;
  map.repeat.set(1, 1); normalMap.repeat.set(1, 1); roughnessMap.repeat.set(1, 1);
  return { map, normalMap, roughnessMap };
}

function setWorldUV(geo: THREE.BufferGeometry, scale: number): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / scale, pos.getZ(i) / scale);
  uv.needsUpdate = true;
}

function makeWorldRingGeometry(inner: number, outer: number, y: number, segments: number, rings: number, uvScale: number): THREE.BufferGeometry {
  const pos: number[] = [], norm: number[] = [], uv: number[] = [];
  const push = (r: number, a: number) => {
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    pos.push(x, y, z); norm.push(0, 1, 0); uv.push(x / uvScale, z / uvScale);
  };
  for (let ri = 0; ri < rings; ri++) {
    const rA = inner + (outer - inner) * (ri / rings);
    const rB = inner + (outer - inner) * ((ri + 1) / rings);
    for (let s = 0; s < segments; s++) {
      const a0 = (s / segments) * Math.PI * 2, a1 = ((s + 1) / segments) * Math.PI * 2;
      push(rA, a0); push(rA, a1); push(rB, a1);
      push(rA, a0); push(rB, a1); push(rB, a0);
    }
  }
  return makeColoredGeo(pos, norm, null, uv);
}

/** Build a leafy street-tree canopy from intersecting alpha cards inside an ellipsoid. */
function makeLeafCrownGeo(variant: number, citySeedVal: number): THREE.BufferGeometry {
  const pos: number[] = [], norm: number[] = [], uv: number[] = [], idx: number[] = [];
  const center = new THREE.Vector3(0, 5.0, 0);
  // 46 generously sized cards give the same full crown volume as the old 104-card version for under half the triangles
  // (and under half the alpha-tested overdraw + shadow-pass geometry across thousands of trees).
  const cards = 46;
  const s0 = citySeedVal * 13 + variant * 97 + 11;
  let vi = 0;
  for (let c = 0; c < cards; c++) {
    // Point inside crown ellipsoid.
    const t = c / cards;
    const theta = rand(s0 + c * 3.1) * Math.PI * 2;
    const u = rand(s0 + c * 7.7 + 1.3) * 2 - 1;
    const rad = Math.pow((c + 0.5) / cards, 0.52) * (1.78 + rand(s0 + c * 5.3 + 4) * 0.2);
    const sr = Math.sqrt(Math.max(0, 1 - u * u));
    const px = Math.cos(theta) * sr * rad;
    const py = center.y + u * rad * 0.95 + 0.15;
    const pz = Math.sin(theta) * sr * rad;
    // Random card axes, biased tangentially so cards fan around the crown.
    const a1 = rand(s0 + c * 11.3 + 2.1) * Math.PI * 2;
    const tilt = (rand(s0 + c * 13.9 + 4.2) - 0.5) * 2.3;
    const size = 0.82 + rand(s0 + c * 17.1 + 6.3) * 0.66;
    const ux = Math.cos(a1) * Math.cos(tilt), uy = Math.sin(tilt) * 0.85, uz = Math.sin(a1) * Math.cos(tilt);
    // second axis roughly perpendicular
    const vx0 = -Math.sin(a1), vy0 = 0.25 + rand(s0 + c * 19.3) * 0.5, vz0 = Math.cos(a1);
    const dot = ux * vx0 + uy * vy0 + uz * vz0;
    const vx = vx0 - ux * dot, vy = vy0 - uy * dot, vz = vz0 - uz * dot;
    const vl = Math.hypot(vx, vy, vz) || 1;
    const vnx = (vx / vl) * size, vny = (vy / vl) * size, vnz = (vz / vl) * size;
    const unx = ux * size, uny = uy * size, unz = uz * size;
    const corners: [number, number, number, number][] = [
      [-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1],
    ];
    for (const [su, sv, tu, tv] of corners) {
      const cx = px + unx * su + vnx * sv;
      const cy = py + uny * su + vny * sv;
      const cz = pz + unz * su + vnz * sv;
      pos.push(cx, cy, cz);
      // Puffy spherical shading normals rather than flat card normals.
      const dx = cx, dy = cy - center.y, dz = cz;
      const dl = Math.hypot(dx, dy * 0.8, dz) || 1;
      norm.push(dx / dl * 0.75, (dy / dl) * 0.75 + 0.25, dz / dl * 0.75);
      uv.push(tu, tv);
    }
    idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
    vi += 4;
    void t;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** Palm crown: arching fronds built from the procedural frond card texture. */
function makePalmCrownGeo(variant: number, citySeedVal: number): THREE.BufferGeometry {
  const pos: number[] = [], norm: number[] = [], uv: number[] = [], idx: number[] = [];
  const fronds = 17;
  const s0 = citySeedVal * 7 + variant * 53 + 29;
  let vi = 0;
  const base = new THREE.Vector3(0.5, 6.1, 0);
  for (let f = 0; f < fronds; f++) {
    const ang = (f / fronds) * Math.PI * 2 + (rand(s0 + f * 3.1) - 0.5) * 0.35;
    const elev = 0.25 + rand(s0 + f * 5.7) * 0.85;
    const len = 2.8 + rand(s0 + f * 9.3) * 0.9;
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const tx = -dz, tz = dx;
    const midR = len * 0.45, midUp = len * 0.56 * elev;
    const tipR = len, tipUp = len * 0.42 * elev - len * 0.32;
    const w0 = 0.34, w1 = 0.62, w2 = 0.2;
    const p0 = [base.x, base.y, base.z];
    const pm = [base.x + dx * midR, base.y + midUp, base.z + dz * midR];
    const pt = [base.x + dx * tipR, base.y + tipUp, base.z + dz * tipR];
    const nOut = [dx * 0.25, 0.85, dz * 0.25];
    // Two quads per frond (base->mid, mid->tip); centre line is textured, card width spans side axis.
    const addQuad = (pA: number[], uA: number, pB: number[], uB: number, wA: number, wB: number) => {
      const lA = [pA[0] - tx * wA, pA[1] - 0.03, pA[2] - tz * wA], rA = [pA[0] + tx * wA, pA[1] + 0.03, pA[2] + tz * wA];
      const lB = [pB[0] - tx * wB, pB[1] - 0.05, pB[2] - tz * wB], rB = [pB[0] + tx * wB, pB[1] + 0.03, pB[2] + tz * wB];
      for (const v of [lA, rA, rB, lB]) {
        pos.push(v[0], v[1], v[2]);
        const nl = Math.hypot(v[0] - base.x, (v[1] - base.y) * 0.6 + 0.7, v[2] - base.z) || 1;
        norm.push((v[0] - base.x) / nl * 0.5 + nOut[0], 0.65, (v[2] - base.z) / nl * 0.5 + nOut[2]);
      }
      uv.push(0, uA, 1, uA, 1, uB, 0, uB);
      idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
      vi += 4;
    };
    addQuad(p0, 0, pm, 0.5, w0, w1);
    addQuad(pm, 0.5, pt, 1, w1, w2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}


