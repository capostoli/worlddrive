/**
 * Waterfront: shoreline-aware water, open ocean and beach life.
 *
 * Two entry points:
 *   - `createWaterMaterial()` is a drop-in replacement for CityScene.waterMat. It keeps the existing
 *     contract (`.roughness`, `.envMapIntensity`, `.normalScale` written by `applyLook`; geometry attributes
 *     position / normal / color / uv / aKind) and adds two crossing wave-normal layers, a distance-to-bank
 *     tint and a lapping foam line sampled from a baked top-down "distance to land" texture.
 *   - `Waterfront` bakes that texture for the current city (publishing it to every water material created by
 *     this module) and, for coastal snapshots whose sea is missing from the OSM extract, adds the ocean
 *     surface, the surf/swash/wet-sand band and the beach life (umbrellas, loungers, kiosks, crowds).
 *
 * Everything is procedural and deterministic. The ocean is only built when the data really shows a coast:
 * a wide beach strip on the rim of the mapped area and no significant water polygon in the snapshot.
 */
import * as THREE from 'three';
import type { CityWorld } from './world';
import { getProcTextures } from './procTextures';
import { resolveCityLandmarks } from './landmarks/index';

/* ================================================================== shared state ================================================================== */

/** Uniforms shared by every material this module creates (so one Waterfront can drive them all). */
const SHARED = {
  uWaterNoise: { value: null as THREE.Texture | null },
  uShoreMap: { value: null as THREE.Texture | null },
  uShoreSpan: { value: 2400 },
  uWaterTime: { value: 0 },
};
let waterTimeDriven = false;

/** Advance the shared water clock. Called by Waterfront.update(); without it the materials self-drive. */
export function driveWaterTime(t: number): void {
  SHARED.uWaterTime.value = t;
  waterTimeDriven = true;
}

/* ================================================================== small helpers ================================================================== */

const TAU = Math.PI * 2;

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

/** Periodic turbulence for breaking up the regularly spaced wave-normal harmonics.
 * Two independent channels give a continuous vector field for distorting ripple UVs. */
function waterNoise(): THREE.DataTexture {
  const size = 128, rnd = makeRng(601);
  const data = new Uint8Array(size * size * 2);
  const grid = Float32Array.from({ length: size * size * 2 }, rnd);
  for (let channel = 0; channel < 2; channel++) {
    const sample = (x: number, y: number, period: number) =>
      grid[((y % period) * size + x % period) * 2 + channel];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let value = 0, weight = 0.4;
        for (let scale = 16; scale >= 1; scale /= 2) {
          const period = size / scale, i = Math.floor(x / scale), j = Math.floor(y / scale);
          const fx = x / scale - i, fy = y / scale - j;
          const a = sample(i, j, period) * (1 - fx) + sample(i + 1, j, period) * fx;
          const b = sample(i, j + 1, period) * (1 - fx) + sample(i + 1, j + 1, period) * fx;
          value += (a * (1 - fy) + b * fy) * weight;
          weight *= 0.65;
        }
        data[(y * size + x) * 2 + channel] = Math.round(value * 252);
      }
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = tex.needsUpdate = true;
  return tex;
}

/**
 * Drop vertices that create absurdly long edges. The Overpass clip in scripts/fetch-cities.mjs occasionally
 * leaves one stray vertex on a polygon, which turns a thin beach strip into a triangle across the whole map
 * (Rio's "Praia de Ipanema" has one at (981, -1730)). Removing it restores the real outline.
 */
export function repairPolygon(pts: number[], maxEdge = 1200): number[] {
  let out = pts;
  for (let pass = 0; pass < 6; pass++) {
    const n = out.length / 2;
    if (n < 4) break;
    // Median of the vertices: a robust "where this polygon really is" reference.
    const xs = new Float64Array(n), ys = new Float64Array(n);
    for (let i = 0; i < n; i++) { xs[i] = out[i * 2]; ys[i] = out[i * 2 + 1]; }
    const mx = Array.from(xs).sort((p, q) => p - q)[n >> 1];
    const my = Array.from(ys).sort((p, q) => p - q)[n >> 1];
    let worst = -1, worstLen = maxEdge * maxEdge;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const dx = out[i * 2] - out[j * 2], dy = out[i * 2 + 1] - out[j * 2 + 1];
      const l2 = dx * dx + dy * dy;
      if (l2 > worstLen) { worstLen = l2; worst = i; }
    }
    if (worst < 0) break;
    // Drop whichever end of the worst edge sits further from the bulk of the polygon (the stray vertex).
    const a = worst, b = (worst + 1) % n;
    const da = Math.hypot(out[a * 2] - mx, out[a * 2 + 1] - my);
    const db = Math.hypot(out[b * 2] - mx, out[b * 2 + 1] - my);
    const drop = da >= db ? a : b;
    const next: number[] = [];
    for (let i = 0; i < n; i++) if (i !== drop) next.push(out[i * 2], out[i * 2 + 1]);
    out = next;
  }
  return out;
}

/** Scanline-fill a polygon into a square grid mask (value written where the cell centre is inside). */
function fillPoly(mask: Uint8Array, N: number, span: number, pts: number[], value: number): void {
  const n = pts.length / 2;
  if (n < 3) return;
  const toG = (v: number) => ((v + span) / (2 * span)) * N;
  let minY = Infinity, maxY = -Infinity;
  for (let i = 1; i < pts.length; i += 2) { const g = toG(pts[i]); if (g < minY) minY = g; if (g > maxY) maxY = g; }
  const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(N - 1, Math.ceil(maxY));
  const xs: number[] = [];
  for (let gy = y0; gy <= y1; gy++) {
    const y = ((gy + 0.5) / N) * 2 * span - span;
    xs.length = 0;
    for (let i = 0, j = n - 1; i < n; j = i, i++) {
      const ya = pts[i * 2 + 1], yb = pts[j * 2 + 1];
      if ((ya <= y) === (yb <= y)) continue;
      xs.push(pts[i * 2] + ((y - ya) / (yb - ya)) * (pts[j * 2] - pts[i * 2]));
    }
    if (xs.length < 2) continue;
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const gx0 = Math.max(0, Math.ceil(toG(xs[k]) - 0.5));
      const gx1 = Math.min(N - 1, Math.floor(toG(xs[k + 1]) - 0.5));
      const row = gy * N;
      for (let gx = gx0; gx <= gx1; gx++) mask[row + gx] = value;
    }
  }
}

/** Rasterise a polyline with a round brush of the given full width. */
function strokeLine(mask: Uint8Array, N: number, span: number, pts: number[], width: number): void {
  const cell = (2 * span) / N;
  const half = Math.max(0.5, width / 2);
  const rr = Math.ceil(half / cell);
  const toG = (v: number) => ((v + span) / (2 * span)) * N;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], ay = pts[i + 1], bx = pts[i + 2], by = pts[i + 3];
    const len = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.ceil(len / (cell * 0.5)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const gx = toG(ax + (bx - ax) * t), gy = toG(ay + (by - ay) * t);
      const cx = Math.round(gx - 0.5), cy = Math.round(gy - 0.5);
      for (let oy = -rr; oy <= rr; oy++) {
        const yy = cy + oy;
        if (yy < 0 || yy >= N) continue;
        for (let ox = -rr; ox <= rr; ox++) {
          const xx = cx + ox;
          if (xx < 0 || xx >= N) continue;
          const dx = (xx + 0.5 - gx) * cell, dy = (yy + 0.5 - gy) * cell;
          if (dx * dx + dy * dy <= half * half) mask[yy * N + xx] = 1;
        }
      }
    }
  }
}

/** Two-pass chamfer distance (in cells) from every set cell to the nearest unset cell. */
function chamferToUnset(mask: Uint8Array, N: number): Float32Array {
  const d = new Float32Array(N * N);
  const INF = 1e6, D2 = 1.41421356;
  for (let i = 0; i < N * N; i++) d[i] = mask[i] ? INF : 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      let v = d[i];
      if (v === 0) continue;
      if (x > 0) v = Math.min(v, d[i - 1] + 1);
      if (y > 0) {
        v = Math.min(v, d[i - N] + 1);
        if (x > 0) v = Math.min(v, d[i - N - 1] + D2);
        if (x < N - 1) v = Math.min(v, d[i - N + 1] + D2);
      }
      d[i] = v;
    }
  }
  for (let y = N - 1; y >= 0; y--) {
    for (let x = N - 1; x >= 0; x--) {
      const i = y * N + x;
      let v = d[i];
      if (v === 0) continue;
      if (x < N - 1) v = Math.min(v, d[i + 1] + 1);
      if (y < N - 1) {
        v = Math.min(v, d[i + N] + 1);
        if (x < N - 1) v = Math.min(v, d[i + N + 1] + D2);
        if (x > 0) v = Math.min(v, d[i + N - 1] + D2);
      }
      d[i] = v;
    }
  }
  return d;
}

/* ================================================================== water material ================================================================== */

export interface WaterMaterialOptions {
  normalMap: THREE.Texture;
  /** Pre-baked "distance to land" texture; normally published by the Waterfront instance of the same city. */
  shoreMap?: THREE.Texture | null;
  /** World half-extent (metres) covered by `shoreMap`. */
  shoreSpan?: number;
  /** Strength of the shoreline tint / foam (0 switches the shoreline off). */
  shore?: number;
}

/**
 * Drop-in replacement for CityScene.waterMat: same base parameters, same meaning of `.roughness`,
 * `.envMapIntensity` and `.normalScale`, plus two crossing wave layers, a distance-to-bank tint and a
 * lapping foam line at the banks.
 */
export function createWaterMaterial(opts: WaterMaterialOptions): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.07, metalness: 0.0,
    normalMap: opts.normalMap, normalScale: new THREE.Vector2(0.55, 0.55),
    clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.7,
  });
  if (opts.shoreMap !== undefined) SHARED.uShoreMap.value = opts.shoreMap;
  if (opts.shoreSpan !== undefined) SHARED.uShoreSpan.value = opts.shoreSpan;
  const shoreAmt = { value: opts.shore ?? 1 };
  mat.userData.shoreAmount = shoreAmt;
  mat.userData.shoreMap = SHARED.uShoreMap;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uShoreMap = SHARED.uShoreMap;
    shader.uniforms.uWaterNoise = SHARED.uWaterNoise;
    shader.uniforms.uShoreSpan = SHARED.uShoreSpan;
    shader.uniforms.uWaterTime = SHARED.uWaterTime;
    shader.uniforms.uShoreAmt = shoreAmt;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aKind;
varying vec3 vWaterWorld;
varying float vWaterKind;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
vWaterWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
vWaterKind = aKind;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uShoreMap;
uniform sampler2D uWaterNoise;
uniform float uShoreSpan;
uniform float uWaterTime;
uniform float uShoreAmt;
varying vec3 vWaterWorld;
varying float vWaterKind;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float wShoreD = 64.0;
{
  vec2 wShoreUv = vWaterWorld.xz / ( 2.0 * uShoreSpan ) + 0.5;
  float wRaw = texture2D( uShoreMap, wShoreUv ).r;
  // The distance field measures cell centres. The actual bank is half a texel closer.
  float wCell = 2.0 * uShoreSpan / float( textureSize( uShoreMap, 0 ).x );
  wShoreD = max( 0.0, ( wRaw - 0.25 ) * 64.0 - 0.5 * wCell );
  if ( wRaw < 0.24 ) wShoreD = 64.0;
}
float wKind = mix( 1.0, 0.55, clamp( vWaterKind, 0.0, 1.0 ) );
// Shallows near a bank read paler and greener; open water keeps the look colour.
float wShallow = ( 1.0 - smoothstep( 0.0, 34.0, wShoreD ) ) * uShoreAmt * wKind;
diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 1.17, 1.22, 1.14 ), wShallow );
// Slow large-scale tone drift so a wide river or lake is not one flat colour.
float wDrift = sin( vWaterWorld.x * 0.0131 + vWaterWorld.z * 0.0217 ) * sin( vWaterWorld.z * 0.0173 - vWaterWorld.x * 0.0119 );
diffuseColor.rgb *= 1.0 + wDrift * 0.07;
float wFoam = 0.0;
vec2 wEddy = texture2D( uWaterNoise, vWaterWorld.xz * 0.058 + vec2( 0.019, -0.015 ) * uWaterTime ).rg - 0.5;
if ( uShoreAmt > 0.0 ) {
  float wLap = 0.5 + 0.5 * sin( uWaterTime * 1.05 + vWaterWorld.x * 0.33 + vWaterWorld.z * 0.27 );
  // Patchy wavelets dissipate against the bank, leaving a dark contact strip.
  float wFringe = wEddy.r + 0.5;
  float wBand = 1.0 - smoothstep( 0.1, 0.3 + 0.95 * wLap, wShoreD );
  wFoam = wBand * smoothstep( 0.49, 0.64, wFringe ) * 0.32 * wKind * uShoreAmt;
  diffuseColor.rgb *= 1.0 - 0.45 * ( 1.0 - smoothstep( 0.0, 3.5, wShoreD ) ) * uShoreAmt;
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.82, 0.88, 0.9 ), wFoam );
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix( roughnessFactor, 0.62, wFoam );`)
      .replace('#include <normal_fragment_maps>', `#ifdef USE_NORMALMAP_TANGENTSPACE
  // Two crossing ripple layers: the first keeps the scrolling uv the city already animates, the second is
  // the same map rotated and scaled so the crests travel in a different direction.
  vec3 wN1 = texture2D( normalMap, vNormalMapUv + 0.046 * wEddy ).xyz * 2.0 - 1.0;
  vec2 wUv2 = vec2( vNormalMapUv.y, - vNormalMapUv.x ) * 1.71 + vec2( 0.37, 0.11 );
  vec3 wN2 = texture2D( normalMap, wUv2 - 0.06 * wEddy.yx ).xyz * 2.0 - 1.0;
  vec2 wSmall = texture2D( normalMap, vWaterWorld.xz * 0.26 + vec2( -0.057, 0.024 ) * uWaterTime ).xy * 2.0 - 1.0;
  vec2 wSlope = wN1.xy + vec2( -wN2.y, wN2.x ) * 0.74 + wSmall * 0.32;
  vec3 mapN = vec3( wSlope * normalScale * mix( 0.57, 0.92, wKind ), 1.0 );
  normal = normalize( tbn * mapN );
#endif`)
      .replace('#include <clearcoat_normal_fragment_begin>', `#ifdef USE_CLEARCOAT
  vec3 clearcoatNormal = normal;
#endif`);
  };
  mat.customProgramCacheKey = () => 'worlddrive-water-v2';
  // Fall back to a wall clock when nothing drives the shared time uniform (module used stand-alone).
  mat.onBeforeRender = () => { if (!waterTimeDriven) SHARED.uWaterTime.value = performance.now() * 0.001; };
  return mat;
}

/* ================================================================== shore distance field ================================================================== */

interface ShoreField { tex: THREE.DataTexture; span: number }

/**
 * Top-down "distance to land" for every water body of the city: water polygons, waterway ribbons and the
 * boundary river ring. Encoded as 0.25 + d/64 (d in metres, clamped to 48 m); 0 means "no data".
 */
function bakeShoreField(world: CityWorld, size: number): ShoreField {
  const span = Math.ceil(world.playRadius + world.waterRingWidth);
  const N = size;
  const mask = new Uint8Array(N * N);
  for (const a of world.areas) if (a.kind === 8) {
    fillPoly(mask, N, span, repairPolygon(a.pts), 1);
    for (const h of a.holes) fillPoly(mask, N, span, h, 0);
  }
  for (const w of world.waterways) strokeLine(mask, N, span, w.pts, w.width + 0.8);
  const pr2 = world.raw.walks ? Infinity : world.playRadius * world.playRadius;
  const cell = (2 * span) / N;
  for (let gy = 0; gy < N; gy++) {
    const wz = (gy + 0.5) * cell - span;
    for (let gx = 0; gx < N; gx++) {
      const wx = (gx + 0.5) * cell - span;
      if (wx * wx + wz * wz > pr2) mask[gy * N + gx] = 1;
    }
  }
  const dist = chamferToUnset(mask, N);
  const data = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const d = Math.min(dist[i] * cell, 48);
    data[i] = Math.max(0, Math.min(255, Math.round((0.25 + d / 64) * 255)));
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return { tex, span };
}

/* ================================================================== coast detection ================================================================== */

interface Coast {
  /** First / last angular sample of the sea wedge (radians, unwrapped, ascending). */
  a0: number;
  da: number;
  n: number;
  /** Centre the polar scan was made from (the centroid of the mapped land), in world x/z. */
  cx: number;
  cz: number;
  /** Shoreline radius per sample (metres from the scan centre). */
  shore: Float32Array;
  /** Width of the beach sand behind the shoreline per sample (0 where there is no sand). */
  beach: Float32Array;
  /** Radius at which the mapped land ends in this direction (used to keep the sea off real geometry). */
  land: Float32Array;
}

const COAST_SAMPLES = 1440;

/**
 * Find the coastline of a snapshot whose sea is missing: the sea is the wedge of directions in which the
 * mapped land ends at a beach, i.e. the last thing a ray from the city centre crosses is sand and beyond it
 * there is nothing at all.
 */
function findCoast(world: CityWorld): Coast | null {
  if (world.raw.walks) return null; // surveyed coastline
  // Snapshots that already carry their water (harbours, lakes, rivers) need no ocean.
  let waterArea = 0;
  for (const a of world.areas) if (a.kind === 8) waterArea += Math.abs(a.area);
  const disc = Math.PI * world.playRadius * world.playRadius;
  if (waterArea > disc * 0.03) return null;

  const scan = world.playRadius + 60;
  const cell = 5;
  const G = Math.ceil((2 * scan) / cell);
  const land = new Uint8Array(G * G);
  const sand = new Uint8Array(G * G);
  const toG = (v: number) => ((v + scan) / (2 * scan)) * G;
  const at = (m: Uint8Array, x: number, y: number): number => {
    const gx = Math.floor(toG(x)), gy = Math.floor(toG(y));
    return gx < 0 || gy < 0 || gx >= G || gy >= G ? 0 : m[gy * G + gx];
  };
  for (const a of world.areas) {
    if (a.kind === 8) continue;
    const pts = repairPolygon(a.pts);
    fillPoly(land, G, scan, pts, 1);
    if (a.kind === 5) fillPoly(sand, G, scan, pts, 1);
  }
  for (const b of world.buildings) fillPoly(land, G, scan, b.pts, 1);
  for (const r of world.roads) strokeLine(land, G, scan, r.pts, r.width + 6);

  // The snapshot origin is not necessarily on land (Rio's centre sits in the bay), so scan from the centroid
  // of the mapped land instead.
  let sx = 0, sy = 0, cnt = 0;
  for (let gy = 0; gy < G; gy += 2) {
    for (let gx = 0; gx < G; gx += 2) {
      if (!land[gy * G + gx]) continue;
      sx += (gx + 0.5) * cell - scan; sy += (gy + 0.5) * cell - scan; cnt++;
    }
  }
  if (cnt < 40) return null;
  const cx0 = sx / cnt, cy0 = sy / cnt;
  const reach = scan + Math.hypot(cx0, cy0);

  const lastLand = new Float32Array(COAST_SAMPLES);
  const lastSand = new Float32Array(COAST_SAMPLES);
  const step = 4;
  for (let i = 0; i < COAST_SAMPLES; i++) {
    const th = (i / COAST_SAMPLES) * TAU;
    const cx = Math.cos(th), sn = Math.sin(th);
    let ll = 0, ls = 0;
    for (let r = 0; r <= reach; r += step) {
      const x = cx0 + cx * r, y = cy0 + sn * r;
      if (at(land, x, y)) ll = r;
      if (at(sand, x, y)) ls = r;
    }
    lastLand[i] = ll;
    lastSand[i] = ls;
  }

  // Width of the sand strip that actually touches the shoreline in each direction.
  const beachW = new Float32Array(COAST_SAMPLES);
  for (let i = 0; i < COAST_SAMPLES; i++) {
    if (lastSand[i] <= 0) continue;
    const th = (i / COAST_SAMPLES) * TAU;
    const cx = Math.cos(th), sn = Math.sin(th);
    let w = 0;
    for (let r = lastLand[i] - cell * 0.5; r > lastLand[i] - 170; r -= cell) {
      if (!at(sand, cx0 + cx * r, cy0 + sn * r)) break;
      w = lastLand[i] - r;
    }
    beachW[i] = w;
  }

  // Runs of directions that end in sand (small gaps bridged); the run with the most real beach frontage wins,
  // so a stray sand polygon in the middle of the city can never be mistaken for a coast.
  const has = new Uint8Array(COAST_SAMPLES);
  for (let i = 0; i < COAST_SAMPLES; i++) has[i] = lastSand[i] > 0 ? 1 : 0;
  const GAP = 10;
  for (let i = 0; i < COAST_SAMPLES; i++) {
    if (has[i]) continue;
    let gap = 0;
    while (gap < GAP && !has[(i + gap) % COAST_SAMPLES]) gap++;
    if (gap < GAP && has[(i + gap) % COAST_SAMPLES]) for (let k = 0; k < gap; k++) has[(i + k) % COAST_SAMPLES] = 1;
  }
  let bestStart = -1, bestLen = 0, bestSum = 0;
  for (let s = 0; s < COAST_SAMPLES; s++) {
    if (!has[s] || has[(s - 1 + COAST_SAMPLES) % COAST_SAMPLES]) continue;
    let len = 0, sum = 0;
    while (len < COAST_SAMPLES && has[(s + len) % COAST_SAMPLES]) { sum += beachW[(s + len) % COAST_SAMPLES]; len++; }
    if (sum > bestSum) { bestSum = sum; bestLen = len; bestStart = s; }
  }
  if (bestStart < 0 || bestLen < 110 || bestSum < 1500) return null; // needs a real beach, not a sand patch

  const da = TAU / COAST_SAMPLES;
  const shore = new Float32Array(bestLen);
  const landR = new Float32Array(bestLen);
  const beach = new Float32Array(bestLen);
  const minShore = 120;
  for (let k = 0; k < bestLen; k++) {
    const i = (bestStart + k) % COAST_SAMPLES;
    landR[k] = lastLand[i];
    shore[k] = Math.max(lastLand[i], minShore);
  }
  // Light circular smoothing removes the 5 m raster stair-steps without flattening headlands.
  const tmp = new Float32Array(bestLen);
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < bestLen; k++) {
      const a = shore[Math.max(0, k - 1)], b = shore[k], c = shore[Math.min(bestLen - 1, k + 1)];
      tmp[k] = (a + 2 * b + c) / 4;
    }
    shore.set(tmp);
  }
  for (let k = 0; k < bestLen; k++) beach[k] = beachW[(bestStart + k) % COAST_SAMPLES];
  return { a0: bestStart * da, da, n: bestLen, shore, beach, land: landR, cx: cx0, cz: cy0 };
}

/* ================================================================== ocean surface ================================================================== */

const SEA_Y = 0.05;
/** Radial offsets from the shoreline: the swash band first, then the open sea out past the far plane. */
const BAND_T = [1, 0.5, 0.2];
const SEA_ROWS = [80, 130, 220, 380, 700, 1300, 2400, 4200];
const WET_BAND = 13;

// Shared between stages so the breaking foam travels with the displaced crests.
// The positive-only lift keeps the troughs above the city's ground plane.
const swell = `
vec2 surfWave( vec2 shore, float t ) {
  float phase = shore.x * 0.35 + t * 1.47 + sin( shore.y * 0.049 + t * 0.32 )
    + 0.56 * sin( shore.y * 0.097 - t * 0.18 );
  float height = smoothstep( 0.0, 9.0, shore.x ) * ( 1.0 - smoothstep( 34.0, 68.0, shore.x ) )
    * ( 0.62 + 0.19 * sin( shore.y * 0.073 - t * 0.5 ) );
  return vec2( phase, height );
}`;

function oceanMaterial(normalMap: THREE.Texture, coast: Coast): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.07, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.55,
    transparent: true, depthWrite: true,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
  });
  const uniforms = {
    uOceanNormal: { value: normalMap },
    uWaterNoise: SHARED.uWaterNoise,
    uOceanOrigin: { value: new THREE.Vector2(coast.cx, coast.cz) },
    uDeep: { value: new THREE.Color('#1c5a76') },
    uShallow: { value: new THREE.Color('#3fa6a2') },
    uFoam: { value: new THREE.Color('#f2f6f5') },
    uWetSand: { value: new THREE.Color('#9c8a6b') },
  };
  mat.userData.oceanUniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.uWaterTime = SHARED.uWaterTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 aShore;
uniform float uWaterTime;
${swell}
varying vec3 vShore;
varying vec3 vOceanWorld;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec2 wave = surfWave( aShore.xy, uWaterTime );
float lift = 0.5 + 0.5 * sin( wave.x );
transformed.y += wave.y * lift * lift;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
vShore = aShore;
vOceanWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uOceanNormal;
uniform sampler2D uWaterNoise;
uniform vec2 uOceanOrigin;
${swell}
uniform float uWaterTime;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uWetSand;
varying vec3 vShore;
varying vec3 vOceanWorld;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float oSd = vShore.x;          // metres from the still-water line, + = sea, - = beach
float oAlong = vShore.y;       // metres along the shore
float oBand = vShore.z;        // width of the wet-sand band behind the line
float oT = uWaterTime;
// Swash: the waterline runs up the sand and retreats again, with a slow along-shore wobble.
float oSw = sin( oT * 0.8 + oAlong * 0.031 + sin( oAlong * 0.0113 ) * 1.7 );
vec2 oEddy = texture2D( uWaterNoise, vOceanWorld.xz / 17.0 + vec2( 0.018, 0.025 ) * oT ).rg - 0.5;
vec2 oUv = vOceanWorld.xz / 27.0 + oEddy * 0.059;
vec2 oN1 = texture2D( uOceanNormal, oUv + vec2( oT * 0.021, oT * 0.013 ) ).xy * 2.0 - 1.0;
vec2 oN2 = texture2D( uOceanNormal, oUv.yx * 1.63 + vec2( - oT * 0.017, oT * 0.026 ) ).yx * 2.0 - 1.0;
vec2 oFine = texture2D( uOceanNormal, oUv * 5.8 + oN1 * 0.09 + vec2( 0.0, oT * 0.044 ) ).xy * 2.0 - 1.0;
float oSpray = oEddy.x * 2.0 + oEddy.y + oFine.x * 0.32;
float oRun = min( oBand, 2.35 + 1.65 * oSw + 0.41 * sin( oAlong * 0.54 + oT ) + oSpray * 0.48 );
float oCover = smoothstep( - oRun - 0.35, - oRun + 0.35, oSd );
float oEdge = smoothstep( - oRun - 0.8, - oRun + 0.25, oSd ) * ( 1.0 - smoothstep( - oRun + 0.25, - oRun + 2.4, oSd ) );
// Breakers: crests travelling shoreward, steepening and breaking into foam close to the beach.
vec2 oWave = surfWave( vShore.xy, oT );
float oCrest = smoothstep( 0.35, 0.98, sin( oWave.x + 0.24 ) + oSpray * 0.65 );
float oBreak = (1.0 - smoothstep( 7.0, 62.0, oSd )) * smoothstep( 1.2, 5.0, oSd );
float oBreakers = oCrest * oBreak * ( 0.6 + 0.4 * sin( oAlong * 0.16 - oT * 0.5 ) );
float oWash = 1.0 - smoothstep( 0.0, 9.0 + oSw * 2.0, oSd );
float oFroth = smoothstep( -0.23, 0.32, oSpray );
float oFoam = clamp( oBreakers + oWash * ( oFroth * 0.82 + 0.12 ) + oEdge * 0.67, 0.0, 1.0 ) * oCover;
float oDepth = smoothstep( 0.0, 75.0, oSd );
vec3 oWater = mix( uShallow, uDeep, oDepth );
// Wind streaks / swell shading so the open sea is not one flat tone.
float oStreak = sin( oAlong * 0.011 + oT * 0.13 ) * sin( oSd * 0.02 - oT * 0.09 );
oWater *= 0.81 + oStreak * 0.12 + 0.22 * sin( oWave.x ) * oBreak;
float oWet = smoothstep(-max(oBand, 0.01), -oBand * 0.5, oSd) * step(0.5, oBand);
diffuseColor.rgb = mix( mix( uWetSand, oWater, oCover ), uFoam, oFoam );
diffuseColor.a = mix( oWet * 0.92, 1.0, oCover );`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix( mix( 0.34, roughnessFactor, oCover ), 0.72, oFoam );`)
      .replace('#include <normal_fragment_maps>', `{
  vec2 oPert = ( oN1 + oN2 * 0.8 + oFine * 0.42 ) * 0.46;
  vec2 oRadial = normalize( vOceanWorld.xz - uOceanOrigin );
  oPert -= oRadial * ( 0.5 + 0.5 * sin( oWave.x ) ) * 0.35 * cos( oWave.x ) * oWave.y;
  oPert *= ( 1.0 - oFoam * 0.75 ) * oCover;
  normal = normalize( ( viewMatrix * vec4( normalize( vec3( oPert.x, 1.0, oPert.y ) ), 0.0 ) ).xyz );
}`)
      .replace('#include <clearcoat_normal_fragment_begin>', `#ifdef USE_CLEARCOAT
  vec3 clearcoatNormal = normal;
#endif`);
  };
  mat.customProgramCacheKey = () => 'worlddrive-ocean-v2';
  mat.onBeforeRender = () => { if (!waterTimeDriven) SHARED.uWaterTime.value = performance.now() * 0.001; };
  return mat;
}

/** Build the polar ocean grid: the shoreline is the inner edge, so no masking texture is needed. */
function buildOceanGeometry(coast: Coast, meshStep: number, waveStep: number): THREE.BufferGeometry {
  const { a0, da, n, shore, beach, cx: ox, cz: oz } = coast;
  const cols = Math.max(8, Math.ceil((n * da) / meshStep));
  const cda = (n * da) / cols;
  const distances = Array.from({ length: Math.ceil(68 / waveStep) + 1 }, (_, i) => i * waveStep).concat(SEA_ROWS);
  const rows = BAND_T.length + distances.length;
  const pos = new Float32Array((cols + 1) * rows * 3);
  const nor = new Float32Array((cols + 1) * rows * 3);
  const attr = new Float32Array((cols + 1) * rows * 3);
  const sample = (arr: Float32Array, f: number): number => {
    const i = Math.min(n - 1, Math.max(0, Math.floor(f)));
    const j = Math.min(n - 1, i + 1);
    const t = Math.min(1, Math.max(0, f - i));
    return arr[i] + (arr[j] - arr[i]) * t;
  };
  let arc = 0;
  let prevR = sample(shore, 0);
  for (let c = 0; c <= cols; c++) {
    const f = (c / cols) * n;
    const th = a0 + c * cda;
    const cx = Math.cos(th), sy = Math.sin(th);
    const sr = sample(shore, f);
    const band = Math.min(sample(beach, f), WET_BAND);
    arc += (sr + prevR) * 0.5 * cda;
    prevR = sr;
    for (let r = 0; r < rows; r++) {
      const o = (c * rows + r) * 3;
      let rad: number, sd: number;
      if (r < BAND_T.length) { sd = -band * BAND_T[r]; rad = sr + sd; }
      else { sd = distances[r - BAND_T.length]; rad = sr + sd; }
      // The surface lifts a little with distance so it never z-fights the boundary river or the outer land.
      const y = SEA_Y + Math.min(0.5, Math.max(0, sd) * 0.006);
      pos[o] = ox + cx * rad; pos[o + 1] = y; pos[o + 2] = oz + sy * rad;
      nor[o] = 0; nor[o + 1] = 1; nor[o + 2] = 0;
      attr[o] = sd; attr[o + 1] = arc; attr[o + 2] = band;
    }
  }
  const idx: number[] = [];
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows - 1; r++) {
      const a = c * rows + r, b = (c + 1) * rows + r;
      // counter-clockwise seen from above (x east, z south, y up)
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('aShore', new THREE.BufferAttribute(attr, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/* ================================================================== beach props ================================================================== */

interface PropBuilder {
  pos: number[]; nor: number[]; col: number[]; tint: number[]; limb: number[]; idx: number[];
}

function newProps(): PropBuilder { return { pos: [], nor: [], col: [], tint: [], limb: [], idx: [] }; }

/** Axis-aligned box with flat normals. `tint` marks the faces that take the per-instance colour. */
function addBox(p: PropBuilder, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, col: [number, number, number], tint = 0, limbSide = 0, pivot = 0): void {
  const hx = sx / 2, hy = sy / 2, hz = sz / 2;
  const faces: [number[], number[], number[]][] = [
    [[1, 0, 0], [hx, -hy, hz], [hx, -hy, -hz]],
    [[-1, 0, 0], [-hx, -hy, -hz], [-hx, -hy, hz]],
    [[0, 1, 0], [-hx, hy, hz], [hx, hy, hz]],
    [[0, -1, 0], [-hx, -hy, -hz], [hx, -hy, -hz]],
    [[0, 0, 1], [-hx, -hy, hz], [hx, -hy, hz]],
    [[0, 0, -1], [hx, -hy, -hz], [-hx, -hy, -hz]],
  ];
  for (const [n, a, b] of faces) {
    const base = p.pos.length / 3;
    // two edge vectors
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    // The cross product sets direction only. Each face's second edge has
    // its own length (e.g. a tall, narrow parasol pole).
    v[0] = Math.sign(v[0]) * sx;
    v[1] = Math.sign(v[1]) * sy;
    v[2] = Math.sign(v[2]) * sz;
    const corners = [a, b, [b[0] + v[0], b[1] + v[1], b[2] + v[2]], [a[0] + v[0], a[1] + v[1], a[2] + v[2]]];
    for (const c of corners) {
      p.pos.push(cx + c[0], cy + c[1], cz + c[2]);
      p.nor.push(n[0], n[1], n[2]);
      p.col.push(col[0], col[1], col[2]);
      p.tint.push(tint);
      p.limb.push(limbSide, pivot);
    }
    p.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

/** Shallow cone (umbrella canopy / parasol) with a flat underside. */
function addCone(p: PropBuilder, cx: number, cy: number, cz: number, radius: number, height: number, segs: number, col: [number, number, number], tint = 0): void {
  const apex = p.pos.length / 3;
  p.pos.push(cx, cy + height, cz); p.nor.push(0, 1, 0); p.col.push(col[0], col[1], col[2]); p.tint.push(tint); p.limb.push(0, 0);
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * TAU;
    const nx = Math.cos(a) * 0.45, nz = Math.sin(a) * 0.45;
    p.pos.push(cx + Math.cos(a) * radius, cy, cz + Math.sin(a) * radius);
    p.nor.push(nx, 0.89, nz);
    p.col.push(col[0] * 0.86, col[1] * 0.86, col[2] * 0.86);
    p.tint.push(tint); p.limb.push(0, 0);
  }
  for (let i = 0; i < segs; i++) p.idx.push(apex, apex + 2 + i, apex + 1 + i);
  // underside
  const under = p.pos.length / 3;
  p.pos.push(cx, cy + height * 0.35, cz); p.nor.push(0, -1, 0); p.col.push(col[0] * 0.6, col[1] * 0.6, col[2] * 0.6); p.tint.push(tint); p.limb.push(0, 0);
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * TAU;
    p.pos.push(cx + Math.cos(a) * radius, cy, cz + Math.sin(a) * radius);
    p.nor.push(0, -1, 0); p.col.push(col[0] * 0.6, col[1] * 0.6, col[2] * 0.6); p.tint.push(tint); p.limb.push(0, 0);
  }
  for (let i = 0; i < segs; i++) p.idx.push(under, under + 1 + i, under + 2 + i);
}

function propsGeometry(p: PropBuilder): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(p.col, 3));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(p.tint, 1));
  g.setAttribute('aLimb', new THREE.Float32BufferAttribute(p.limb, 2));
  g.setIndex(p.idx);
  g.computeBoundingSphere();
  return g;
}

function umbrellaGeometry(): THREE.BufferGeometry {
  const p = newProps();
  // Separate gores preserve the alternating solid fabric and canvas panels.
  for (let i = 0; i < 10; i++) {
    const first = p.tint.length;
    for (const [radius, y, shade] of [[0, 2.16, 1], [0.76, 1.99, 0.94], [1.15, 1.77, 0.81], [1.15, 1.65, 0.66]]) {
      for (const j of [i, i + 1]) {
        const angle = j * TAU / 10, x = Math.cos(angle), z = Math.sin(angle);
        p.pos.push(radius * x, y, radius * z);
        p.nor.push(radius * x * 0.62, y < 1.7 ? 0 : 0.87, radius * z * 0.62);
        p.col.push(shade, shade, shade * 0.96);
        p.tint.push(i % 2);
        p.limb.push(0, 0);
      }
    }
    p.idx.push(first, first + 3, first + 2);
    for (const a of [first + 2, first + 4]) p.idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  // A shaded underside for eye-level views.
  const k = p.tint.length;
  for (let i = 0; i < 10; i++) {
    const angle = i * TAU / 10;
    p.pos.push(1.15 * Math.cos(angle), 1.77, 1.15 * Math.sin(angle));
    p.nor.push(0, -1, 0); p.col.push(0.48, 0.46, 0.42); p.tint.push(0.6); p.limb.push(0, 0);
    if (i >= 2) p.idx.push(k, k + i - 1, k + i);
  }
  addBox(p, 0, 0.9, 0, 0.05, 1.8, 0.05, [0.72, 0.7, 0.66], 0);
  return propsGeometry(p);
}

function loungerGeometry(): PropBuilder {
  const p = newProps();
  addBox(p, 0, 0, -0.35, 0.62, 0.08, 0.7, [1, 1, 1], 1);
  for (const data of [p.pos, p.nor]) {
    for (let i = 0; i < data.length; i += 3) {
      const y = data[i + 1], z = data[i + 2];
      data[i + 1] = 0.8 * y - 0.6 * z + (data === p.pos ? 0.25 : 0);
      data[i + 2] = 0.6 * y + 0.8 * z - (data === p.pos ? 0.4 : 0);
    }
  }
  addBox(p, 0, 0.25, 0.23, 0.62, 0.08, 1.26, [1, 1, 1], 1);
  for (const z of [-0.33, 0.65]) addBox(p, 0, 0.11, z, 0.59, 0.22, 0.06, [0.57, 0.51, 0.39]);
  return p;
}

function personGeometry(): THREE.BufferGeometry {
  const p = newProps();
  type RGB = [number, number, number];
  const skin: RGB = [0.75, 0.43, 0.26], hair: RGB = [0.08, 0.044, 0.03];
  // Tapered rings share the beach crowd's single instanced geometry.
  const body = (x: number, rings: [number, number, number][], color: RGB, tint: number, limb = 0, pivot = 0) => {
    const sides = limb ? 5 : 7;
    for (let j = 0; j < rings.length; j++) {
      const [y, rx, rz] = rings[j], first = p.tint.length;
      for (let k = 0; k < sides; k++) {
        const a = k * TAU / sides, nx = Math.cos(a), nz = Math.sin(a);
        p.pos.push(x + nx * rx, y, nz * rz);
        p.nor.push(nx, j === rings.length - 1 ? 0.78 : j ? 0 : -0.36, nz);
        p.col.push(...color); p.tint.push(tint); p.limb.push(limb, pivot);
        if (j) {
          const i = first + k, next = first + (k + 1) % sides;
          p.idx.push(i - sides, i, next - sides, next - sides, i, next);
        }
      }
    }
  };
  body(0, [[1.36, .06, .07], [1.47, .075, .09], [1.56, .107, .114], [1.62, .098, .109]], skin, 0);
  body(0, [[1.58, .111, .117], [1.65, .1, .11], [1.7, 0, 0]], hair, 0);
  body(0, [[.84, .167, .109], [1.05, .15, .1], [1.33, .21, .12], [1.42, .048, .054]], [1, 1, 1], 1);
  for (const side of [-1, 1]) {
    body(.085 * side, [[.03, .037, .046], [.29, .066, .071], [.65, .077, .085]], skin, 0, side, .84);
    body(.085 * side, [[.57, .083, .093], [.88, .094, .113]], [.07, .095, .16], .14, side, .84);
    body(.211 * side, [[.74, .035, .049], [1.26, .058, .061], [1.37, .036, .045]], skin, 0, -side, 1.32);
    addBox(p, .085 * side, .048, .047, .088, .076, .18, skin, 0, side, .84);
  }
  return propsGeometry(p);
}

function kioskGeometry(): PropBuilder {
  const p = newProps();
  addBox(p, 0, 1.2, 0, 2.4, 2.4, 2.2, [0.93, 0.9, 0.84], 0);
  addBox(p, 0, 2.5, 0, 3.1, 0.16, 2.9, [0.32, 0.52, 0.66], 0);
  addBox(p, 0, 1.25, 1.12, 1.5, 1.0, 0.06, [0.16, 0.2, 0.24], 0);
  addBox(p, 0, 0.93, 1.24, 1.87, 0.09, 0.38, [0.47, 0.26, 0.13]);
  addBox(p, 0, 1.93, 1.42, 2.3, 0.15, 0.8, [1, 1, 1], 1);
  for (let i = -4; i <= 4; i++) {
    addBox(p, i * 0.25, 1.93, 1.42, 0.12, 0.16, 0.81, [0.92, 0.88, 0.81]);
  }
  addCone(p, 2.6, 1.9, 0.6, 1.5, 0.4, 8, [1, 1, 1], 1);
  addBox(p, 2.6, 0.95, 0.6, 0.06, 1.9, 0.06, [0.7, 0.68, 0.64], 0);
  addBox(p, 2.6, 0.7, 0.6, 0.8, 0.06, 0.8, [0.75, 0.72, 0.66], 0);
  return p;
}

/** Beach volleyball / football pitch: net, posts, ball. */
function netGeometry(): PropBuilder {
  const p = newProps();
  addBox(p, -4.3, 1.25, 0, 0.1, 2.5, 0.1, [0.4, 0.42, 0.44], 0);
  addBox(p, 4.3, 1.25, 0, 0.1, 2.5, 0.1, [0.4, 0.42, 0.44], 0);
  addBox(p, 0, 2.4, 0, 8.6, 0.06, 0.05, [0.96, 0.95, 0.92], 0);
  for (let j = 0; j < 6; j++) addBox(p, 0, 1.44 + j * 0.16, 0, 8.5, 0.013, 0.013, [0.22, 0.24, 0.26]);
  for (let j = -20; j <= 20; j++) addBox(p, j * 0.21, 1.91, 0, 0.013, 0.94, 0.013, [0.22, 0.24, 0.26]);
  addBox(p, 0, 0.09, 2.2, 0.24, 0.24, 0.24, [0.98, 0.82, 0.22], 0);
  return p;
}

/** Shared prop material: per-vertex colour, optional per-instance tint, optional limb swing. */
function propMaterial(animated: boolean): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, envMapIntensity: 0.5 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = SHARED.uWaterTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aTint;
attribute vec2 aLimb;
${animated ? 'attribute vec4 aInst;\nuniform float uWaterTime;' : ''}`)
      .replace('#include <color_vertex>', `vColor = vec4( 1.0 );
#ifdef USE_COLOR
vColor.rgb *= color;
#endif
#ifdef USE_INSTANCING_COLOR
vColor.rgb *= mix( vec3( 1.0 ), instanceColor.rgb, aTint );
#endif
${animated ? 'vColor.rgb *= mix( aInst.w, 1.0, aTint );' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
${animated ? `if ( aLimb.x != 0.0 ) {
  float ang = aLimb.x * sin( uWaterTime * 5.6 + aInst.x ) * 0.42 * aInst.y;
  // Both legs extend forward when seated. Arms rest toward the lap.
  ang -= aInst.z * ( aLimb.y < 1.0 ? 1.52 : 0.59 );
  float c = cos( ang ), s = sin( ang );
  vec2 q = transformed.yz - vec2( aLimb.y, 0.0 );
  transformed.yz = vec2( q.x * c - q.y * s, q.x * s + q.y * c ) + vec2( aLimb.y, 0.0 );
}
transformed.y -= aInst.z * 0.72;` : ''}`);
  };
  mat.customProgramCacheKey = () => (animated ? 'worlddrive-beach-person-v1' : 'worlddrive-beach-prop-v1');
  return mat;
}

/* ================================================================== landmark exclusion ================================================================== */

/** Footprint (local centre + half extents) of the hand-modelled beach landmarks, which already carry their own props. */
const LANDMARK_FOOTPRINT: Record<string, [number, number, number, number]> = {
  'copacabana-beach': [-6, 9, 26, 76],
  'ipanema-beach': [227, -7, 24, 72],
  arpoador: [0, -2, 54, 40],
  'forte-copacabana': [0, 4, 58, 48],
};

interface Zone { x: number; z: number; c: number; s: number; rx: number; rz: number }

function exclusionZones(world: CityWorld): Zone[] {
  const out: Zone[] = [];
  for (const r of resolveCityLandmarks(world)) {
    const fp = LANDMARK_FOOTPRINT[r.def.id];
    let ox = 0, oz = 0, rx: number, rz: number;
    if (fp) { [ox, oz, rx, rz] = fp; }
    else if (typeof r.def.clear === 'number' && r.def.clear > 0) { rx = rz = r.def.clear; }
    else if (Array.isArray(r.def.clear)) { rx = r.def.clear[0]; rz = r.def.clear[1]; }
    else continue;
    const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
    out.push({ x: r.x + ox * c + oz * s, z: r.y - ox * s + oz * c, c, s, rx: rx + 3, rz: rz + 3 });
  }
  return out;
}

function inZone(zones: Zone[], x: number, z: number): boolean {
  for (const zn of zones) {
    const dx = x - zn.x, dz = z - zn.z;
    const lx = dx * zn.c - dz * zn.s, lz = dx * zn.s + dz * zn.c;
    const ax = lx / zn.rx, az = lz / zn.rz;
    if (ax * ax + az * az < 1) return true;
  }
  return false;
}

/* ================================================================== Waterfront ================================================================== */

interface Walker { i: number; th: number; speed: number; dir: number; depth: number; phase: number; scale: number }

const UMBRELLA_COLORS = ['#f2c230', '#ef6a52', '#2ba6a0', '#f4f0e6', '#2f7fd0', '#f08a2c', '#e8e2d4', '#d94f6a'];
const SHIRT_COLORS = ['#e8503a', '#f2f0ea', '#2c6fb8', '#f0b93a', '#3c9a6a', '#e87aa0', '#30343a', '#f4f4f4', '#8a5cc0', '#f08a2c'];

function inRing(x: number, y: number, p: number[]): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if ((p[i + 1] > y) !== (p[j + 1] > y) && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) inside = !inside;
  }
  return inside;
}

export class Waterfront {
  readonly group = new THREE.Group();
  private readonly disposables: { dispose(): void }[] = [];
  private readonly coast: Coast | null;
  private walkers: Walker[] = [];
  private walkerMesh: THREE.InstancedMesh | null = null;
  private readonly tmpM = new THREE.Matrix4();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpP = new THREE.Vector3();
  private readonly tmpS = new THREE.Vector3();
  private readonly tmpE = new THREE.Euler();

  constructor(world: CityWorld, opts: { detail: 'high' | 'medium' | 'low'; cityId: string }) {
    this.group.name = 'waterfront';
    const detail = opts.detail;
    const size = detail === 'high' ? 1024 : detail === 'medium' ? 768 : 512;

    // 1. Shoreline distance field for the ordinary water (rivers, lakes, harbours, boundary ring).
    const field = bakeShoreField(world, size);
    const noise = waterNoise();
    this.disposables.push(noise);
    SHARED.uWaterNoise.value = noise;
    this.disposables.push(field.tex);
    SHARED.uShoreMap.value = field.tex;
    SHARED.uShoreSpan.value = field.span;

    // 2. Open ocean + beach life, only where the snapshot really has a coast.
    this.coast = findCoast(world);
    if (world.raw.walks) this.buildSurveyedBeach(world, detail);
    if (!this.coast) return;
    this.buildOcean(this.coast, detail);
    this.buildBeachLife(world, this.coast, detail);
  }

  /** Keep the synthetic tree belt and distant towers inland of the surf. */
  isSeaward(x: number, z: number, margin = 0): boolean {
    const c = this.coast;
    if (!c) return false;
    const dx = x - c.cx, dz = z - c.cz;
    const i = Math.round(((Math.atan2(dz, dx) - c.a0 + 2 * TAU) % TAU) / c.da);
    return i < c.n && Math.hypot(dx, dz) + margin >= c.shore[i];
  }

  private buildOcean(coast: Coast, detail: 'high' | 'medium' | 'low'): void {
    const geo = buildOceanGeometry(coast, detail === 'low' ? 0.0075 : 0.0052,
      detail === 'high' ? 2 : detail === 'medium' ? 3 : 4);
    const mat = oceanMaterial(getProcTextures().waterNormal, coast);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'ocean';
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.disposables.push(geo, mat);
  }

  /** Umbrellas, sunbathers and people at the water's edge on the mapped sand of a surveyed coast. */
  private buildSurveyedBeach(world: CityWorld, detail: 'high' | 'medium' | 'low'): void {
    const sand = world.areas.filter((a) => a.kind === 5);
    if (!sand.length) return;
    const rnd = makeRng(4111 + world.raw.id.length * 17), wet = (x: number, z: number) => world.isWaterAt(x, z, true);
    const busy = world.raw.id === 'fort-myers-beach' ? 1 : world.raw.id === 'bonita-beach' ? 0.6 : 0.3, scale = detail === 'high' ? 1 : detail === 'medium' ? 0.6 : 0.3;
    const wantShade = Math.round(300 * busy * scale), wantWalk = Math.round(210 * busy * scale);
    const total = sand.reduce((s, a) => s + Math.abs(a.area), 0);
    interface Spot { x: number; z: number; face: number; reach: number }
    const find = (lo: number, hi: number): Spot | null => {
      let pick = rnd() * total, a = sand[0];
      for (const s of sand) { pick -= Math.abs(s.area); if (pick <= 0) { a = s; break; } }
      const x = a.minX + rnd() * (a.maxX - a.minX), z = a.minY + rnd() * (a.maxY - a.minY);
      if (Math.hypot(x, z) > world.contentRadius || !inRing(x, z, a.pts) || wet(x, z) || world.isPointBlocked(x, z, 1.5) || world.isInsideAnyRoad(x, z, 2)) return null;
      for (let r = 2; r <= hi; r += 3) for (let k = 0; k < 12; k++) {
        const t = k * TAU / 12;
        if (wet(x + Math.cos(t) * r, z + Math.sin(t) * r)) return r < lo ? null : { x, z, face: t, reach: r };
      }
      return null;
    };
    const shade: (Spot & { col: number })[] = [], folk: { x: number; z: number; face: number; sit: number; walk: number }[] = [];
    for (let i = 0; i < wantShade * 60 && shade.length < wantShade; i++) {
      const s = find(8, 42);
      if (!s || shade.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < 5)) continue;
      shade.push({ ...s, col: Math.floor(rnd() * UMBRELLA_COLORS.length) });
      for (let k = 0, n = Math.floor(rnd() * 3); k < n; k++) folk.push({ x: s.x + (k ? 0.75 : -0.7) * Math.sin(s.face), z: s.z - (k ? 0.75 : -0.7) * Math.cos(s.face), face: s.face, sit: 1, walk: 0 });
    }
    for (let i = 0, n = 0; i < wantWalk * 60 && n < wantWalk; i++) {
      const s = find(2, 14);
      if (!s) continue;
      n++;
      folk.push({ x: s.x, z: s.z, face: s.face + (rnd() < 0.6 ? Math.PI / 2 : rnd() * TAU), sit: 0, walk: 0 });
    }
    const c = new THREE.Color(), one = new THREE.Vector3(1, 1, 1);
    if (shade.length) {
      const geo = umbrellaGeometry(), mat = propMaterial(false), mesh = new THREE.InstancedMesh(geo, mat, shade.length);
      mesh.name = 'beach-umbrellas'; mesh.castShadow = detail === 'high'; mesh.receiveShadow = true;
      shade.forEach((u, i) => {
        this.tmpQ.setFromEuler(this.tmpE.set((rnd() - 0.5) * 0.24, rnd() * TAU, (rnd() - 0.5) * 0.24));
        mesh.setMatrixAt(i, this.tmpM.compose(this.tmpP.set(u.x, 0, u.z), this.tmpQ, one));
        mesh.setColorAt(i, c.set(UMBRELLA_COLORS[u.col]));
      });
      mesh.computeBoundingSphere();
      this.disposables.push(geo, mat);
      this.group.add(mesh);
    }
    if (folk.length) {
      const geo = personGeometry(), mat = propMaterial(true), inst = new Float32Array(folk.length * 4);
      const mesh = new THREE.InstancedMesh(geo, mat, folk.length);
      mesh.name = 'beach-people'; mesh.castShadow = detail === 'high';
      folk.forEach((p, i) => {
        this.tmpQ.setFromEuler(this.tmpE.set(0, Math.PI / 2 - p.face, 0));
        const s = 0.9 + rnd() * 0.16;
        mesh.setMatrixAt(i, this.tmpM.compose(this.tmpP.set(p.x, 0, p.z), this.tmpQ, this.tmpS.set(s, s, s)));
        mesh.setColorAt(i, c.set(SHIRT_COLORS[Math.floor(rnd() * SHIRT_COLORS.length)]));
        inst.set([rnd() * TAU, p.walk, p.sit, 0.7 + rnd() * 0.65], i * 4);
      });
      geo.setAttribute('aInst', new THREE.InstancedBufferAttribute(inst, 4));
      mesh.computeBoundingSphere();
      this.disposables.push(geo, mat);
      this.group.add(mesh);
    }
  }

  private buildBeachLife(world: CityWorld, coast: Coast, detail: 'high' | 'medium' | 'low'): void {
    const rnd = makeRng(977 + world.raw.id.length * 31);
    const zones = exclusionZones(world);
    const { a0, da, n, shore, beach } = coast;
    const sandAt = (th: number, r: number): boolean => {
      // Walk the sand strip: we only ever place inside the measured beach width.
      const f = (th - a0) / da;
      const i = Math.min(n - 1, Math.max(0, Math.round(f)));
      return f >= 0 && f <= n - 1 && r <= shore[i] - 1 && r >= shore[i] - beach[i];
    };
    const shoreAt = (th: number): number => {
      const f = (th - a0) / da;
      const i = Math.min(n - 1, Math.max(0, Math.floor(f)));
      const j = Math.min(n - 1, i + 1);
      const t = Math.min(1, Math.max(0, f - i));
      return shore[i] + (shore[j] - shore[i]) * t;
    };
    const beachAt = (th: number): number => {
      const f = (th - a0) / da;
      const i = Math.min(n - 1, Math.max(0, Math.round(f)));
      return beach[i];
    };

    const umbrellas: { x: number; z: number; rot: number; s: number; col: number }[] = [];
    const loungers: { x: number; z: number; rot: number; col: number }[] = [];
    const kiosks: { x: number; z: number; rot: number; col: number }[] = [];
    const nets: { x: number; z: number; rot: number }[] = [];
    const people: { x: number; z: number; rot: number; s: number; col: number; phase: number; anim: number; sit: number; skin: number }[] = [];
    const walkerList: { th: number; depth: number; speed: number; dir: number; s: number; col: number; phase: number; skin: number }[] = [];

    const umbrellaBudget = detail === 'low' ? 180 : detail === 'medium' ? 320 : 460;
    const peopleBudget = detail === 'low' ? 160 : detail === 'medium' ? 300 : 460;

    const place = (th: number, r: number): [number, number] => [coast.cx + Math.cos(th) * r, coast.cz + Math.sin(th) * r];
    const facing = (th: number): number => Math.atan2(Math.cos(th), Math.sin(th)); // local +Z toward the sea

    // Accrue the budgets by usable beach length so the first bay cannot
    // consume all instances before reaching Ipanema.
    let frontage = 0, covered = 0;
    for (let i = 0; i < n; i++) if (beach[i] >= 16) frontage += shore[i] * da;
    let arc = 0, nextCluster = 6, nextKiosk = 40, nextNet = 120, nextWalker = 20, nextPerson = 3;
    for (let i = 0; i < n; i++) {
      const th = a0 + i * da;
      const w = beach[i];
      arc += shore[i] * da;
      if (w < 16) continue;
      const sr = shore[i];
      covered += sr * da;
      const maxPeople = Math.ceil(peopleBudget * covered / frontage);
      const maxUmbrellas = Math.ceil(umbrellaBudget * covered / frontage);

      if (arc >= nextCluster) {
        nextCluster = arc + 6.5 + rnd() * 5;
        const depth = (0.3 + rnd() * 0.42) * w;
        const count = 1 + Math.floor(rnd() * 3.4);
        const baseTh = th + (rnd() - 0.5) * da;
        for (let k = 0; k < count && umbrellas.length < maxUmbrellas; k++) {
          const t2 = baseTh + ((k - (count - 1) / 2) * (2.4 + rnd() * 1.2)) / sr;
          const r2 = sr - depth - (rnd() - 0.5) * 2.4;
          if (!sandAt(t2, r2)) continue;
          const [x, z] = place(t2, r2);
          if (inZone(zones, x, z)) continue;
          const col = Math.floor(rnd() * UMBRELLA_COLORS.length);
          umbrellas.push({ x, z, rot: rnd() * TAU, s: 0.92 + rnd() * 0.2, col });
          if (rnd() < 0.62) {
            const side = rnd() < 0.5 ? -1 : 1;
            const [lx, lz] = place(t2 + (side * 1.35) / sr, r2 + 0.2);
            loungers.push({ x: lx, z: lz, rot: facing(t2) + (rnd() - 0.5) * 0.3, col });
            if (rnd() < 0.5) {
              const [lx2, lz2] = place(t2 + (side * 2.15) / sr, r2 + 0.2);
              loungers.push({ x: lx2, z: lz2, rot: facing(t2) + (rnd() - 0.5) * 0.3, col });
            }
          }
          const np = Math.floor(rnd() * 3);
          for (let q = 0; q < np && people.length < maxPeople; q++) {
            const t3 = t2 + (rnd() - 0.5) * 3.2 / sr;
            const r3 = r2 + (rnd() - 0.3) * 2.6;
            if (!sandAt(t3, r3)) continue;
            const [px, pz] = place(t3, r3);
            if (inZone(zones, px, pz)) continue;
            const sit = rnd() < 0.55 ? 1 : 0;
            people.push({ x: px, z: pz, rot: rnd() * TAU, s: 0.92 + rnd() * 0.14, col: Math.floor(rnd() * SHIRT_COLORS.length), phase: rnd() * TAU, anim: sit ? 0 : 0.25, sit, skin: 0.6 + rnd() * 0.5 });
          }
        }
      }

      if (arc >= nextKiosk) {
        nextKiosk = arc + 150 + rnd() * 90;
        const r2 = sr - 0.86 * w;
        if (sandAt(th, r2)) {
          const [x, z] = place(th, r2);
          if (!inZone(zones, x, z)) {
            kiosks.push({ x, z, rot: facing(th) + Math.PI, col: Math.floor(rnd() * UMBRELLA_COLORS.length) });
            for (let q = 0; q < 3 && people.length < maxPeople; q++) {
              const t3 = th + (rnd() - 0.5) * 6 / sr;
              const r3 = r2 + 2.2 + rnd() * 1.5;
              if (!sandAt(t3, r3)) continue;
              const [px, pz] = place(t3, r3);
              people.push({ x: px, z: pz, rot: rnd() * TAU, s: 0.95 + rnd() * 0.1, col: Math.floor(rnd() * SHIRT_COLORS.length), phase: rnd() * TAU, anim: 0.2, sit: 0, skin: 0.6 + rnd() * 0.5 });
            }
          }
        }
      }

      if (arc >= nextNet) {
        nextNet = arc + 240 + rnd() * 160;
        const r2 = sr - 0.58 * w;
        if (sandAt(th, r2) && w > 26) {
          const [x, z] = place(th, r2);
          if (!inZone(zones, x, z)) {
            nets.push({ x, z, rot: facing(th) });
            for (let q = 0; q < 5 && people.length < maxPeople; q++) {
              const t3 = th + ((q % 3) - 1) * 3.4 / sr;
              const r3 = r2 + (q < 3 ? 2.6 : -2.6) + (rnd() - 0.5);
              if (!sandAt(t3, r3)) continue;
              const [px, pz] = place(t3, r3);
              people.push({ x: px, z: pz, rot: q < 3 ? facing(th) + Math.PI : facing(th), s: 0.95 + rnd() * 0.12, col: Math.floor(rnd() * SHIRT_COLORS.length), phase: rnd() * TAU, anim: 0.6, sit: 0, skin: 0.6 + rnd() * 0.5 });
            }
          }
        }
      }

      if (arc >= nextWalker) {
        nextWalker = arc + 16 + rnd() * 26;
        if (w > 14) {
          walkerList.push({
            th: th + (rnd() - 0.5) * da, depth: 5 + rnd() * 7, speed: 0.9 + rnd() * 0.7,
            dir: rnd() < 0.5 ? -1 : 1, s: 0.94 + rnd() * 0.12, col: Math.floor(rnd() * SHIRT_COLORS.length),
            phase: rnd() * TAU, skin: 0.6 + rnd() * 0.5,
          });
        }
      }

      if (arc >= nextPerson) {
        nextPerson = arc + 3 + rnd() * 6;
        const depth = (0.08 + rnd() * 0.8) * w;
        const r2 = sr - depth;
        if (sandAt(th, r2)) {
          const [px, pz] = place(th, r2);
          if (!inZone(zones, px, pz) && people.length < maxPeople) {
            const sit = rnd() < 0.5 ? 1 : 0;
            people.push({ x: px, z: pz, rot: rnd() * TAU, s: 0.92 + rnd() * 0.14, col: Math.floor(rnd() * SHIRT_COLORS.length), phase: rnd() * TAU, anim: sit ? 0 : 0.3, sit, skin: 0.6 + rnd() * 0.5 });
          }
        }
      }
    }

    // Static merged props (loungers, kiosks, nets) -> one draw call.
    if (detail !== 'low' && (loungers.length || kiosks.length || nets.length)) {
      const p = newProps();
      const col = new THREE.Color();
      const push = (src: PropBuilder, x: number, z: number, rot: number, c: THREE.Color | null): void => {
        const base = p.pos.length / 3;
        const cs = Math.cos(rot), sn = Math.sin(rot);
        for (let k = 0; k < src.pos.length; k += 3) {
          const lx = src.pos[k], ly = src.pos[k + 1], lz = src.pos[k + 2];
          p.pos.push(x + lx * cs + lz * sn, ly, z - lx * sn + lz * cs);
          const nx = src.nor[k], nz = src.nor[k + 2];
          p.nor.push(nx * cs + nz * sn, src.nor[k + 1], -nx * sn + nz * cs);
          const tint = src.tint[k / 3];
          const cc = c && tint > 0 ? c : null;
          p.col.push(cc ? src.col[k] * cc.r : src.col[k], cc ? src.col[k + 1] * cc.g : src.col[k + 1], cc ? src.col[k + 2] * cc.b : src.col[k + 2]);
          p.tint.push(0);
          p.limb.push(src.limb[k / 3 * 2], src.limb[k / 3 * 2 + 1]);
        }
        for (let k = 0; k < src.idx.length; k++) p.idx.push(base + src.idx[k]);
      };
      const lg = loungerGeometry(), kg = kioskGeometry(), ng = netGeometry();
      for (const l of loungers) push(lg, l.x, l.z, l.rot, col.set(UMBRELLA_COLORS[l.col]));
      for (const k of kiosks) push(kg, k.x, k.z, k.rot, col.set(UMBRELLA_COLORS[k.col]));
      for (const nn of nets) push(ng, nn.x, nn.z, nn.rot, null);
      const geo = propsGeometry(p);
      const mat = propMaterial(false);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'beach-props';
      mesh.castShadow = detail === 'high';
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.disposables.push(geo, mat);
    }

    // Umbrellas: one instanced draw call, canopy tinted per instance.
    if (umbrellas.length) {
      const geo = umbrellaGeometry();
      const mat = propMaterial(false);
      const mesh = new THREE.InstancedMesh(geo, mat, umbrellas.length);
      mesh.name = 'beach-umbrellas';
      mesh.castShadow = detail === 'high';
      mesh.frustumCulled = false;
      const c = new THREE.Color();
      umbrellas.forEach((u, i) => {
        this.tmpE.set(0, u.rot, 0);
        this.tmpQ.setFromEuler(this.tmpE);
        this.tmpP.set(u.x, 0.02, u.z);
        this.tmpS.set(u.s, u.s, u.s);
        mesh.setMatrixAt(i, this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS));
        mesh.setColorAt(i, c.set(UMBRELLA_COLORS[u.col]));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.group.add(mesh);
      this.disposables.push(geo, mat);
    }

    // Crowd: static sitters/standers + a handful of walkers that follow the waterline.
    const personGeo = personGeometry();
    const personMat = propMaterial(true);
    this.disposables.push(personGeo, personMat);
    const c = new THREE.Color();
    const mkPeople = (count: number, name: string): THREE.InstancedMesh => {
      const g = personGeo.clone();
      g.setAttribute('aInst', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
      const m = new THREE.InstancedMesh(g, personMat, count);
      m.name = name;
      m.frustumCulled = false;
      m.castShadow = false;
      this.disposables.push(g);
      this.group.add(m);
      return m;
    };
    if (people.length) {
      const mesh = mkPeople(people.length, 'beach-crowd');
      const inst = mesh.geometry.getAttribute('aInst') as THREE.InstancedBufferAttribute;
      people.forEach((pp, i) => {
        this.tmpE.set(0, pp.rot, 0);
        this.tmpQ.setFromEuler(this.tmpE);
        this.tmpP.set(pp.x, 0.02, pp.z);
        this.tmpS.set(pp.s, pp.s, pp.s);
        mesh.setMatrixAt(i, this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS));
        mesh.setColorAt(i, c.set(SHIRT_COLORS[pp.col]));
        inst.setXYZW(i, pp.phase, pp.anim, pp.sit, pp.skin);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      inst.needsUpdate = true;
    }
    if (walkerList.length && detail !== 'low') {
      const mesh = mkPeople(walkerList.length, 'beach-walkers');
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const inst = mesh.geometry.getAttribute('aInst') as THREE.InstancedBufferAttribute;
      walkerList.forEach((w, i) => {
        mesh.setColorAt(i, c.set(SHIRT_COLORS[w.col]));
        inst.setXYZW(i, w.phase, 1, 0, w.skin);
        this.walkers.push({ i, th: w.th, speed: w.speed, dir: w.dir, depth: w.depth, phase: w.phase, scale: w.s });
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      inst.needsUpdate = true;
      this.walkerMesh = mesh;
      this.placeWalkers(shoreAt, 0);
    }
  }

  private placeWalkers(shoreAt: (th: number) => number, dt: number): void {
    const mesh = this.walkerMesh;
    if (!mesh) return;
    const coast = this.coast!;
    const { a0, da, n } = coast;
    for (const w of this.walkers) {
      const r = shoreAt(w.th);
      w.th += (w.dir * w.speed * dt) / Math.max(60, r);
      const lo = a0 + da * 2, hi = a0 + da * (n - 3);
      if (w.th < lo) { w.th = lo; w.dir = 1; }
      else if (w.th > hi) { w.th = hi; w.dir = -1; }
      const rr = shoreAt(w.th) - w.depth;
      // Face the tangent of the sampled beach, including the radial change around headlands.
      const th2 = Math.min(hi, Math.max(lo, w.th + w.dir * da));
      const rr2 = shoreAt(th2) - w.depth;
      this.tmpE.set(0, Math.atan2(Math.cos(th2) * rr2 - Math.cos(w.th) * rr,
        Math.sin(th2) * rr2 - Math.sin(w.th) * rr), 0);
      this.tmpQ.setFromEuler(this.tmpE);
      this.tmpP.set(coast.cx + Math.cos(w.th) * rr, 0.02, coast.cz + Math.sin(w.th) * rr);
      this.tmpS.set(w.scale, w.scale, w.scale);
      mesh.setMatrixAt(w.i, this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS));
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, time: number, _focus?: { x: number; y: number }): void {
    driveWaterTime(time);
    if (this.walkerMesh && this.coast) {
      const { a0, da, n, shore } = this.coast;
      const f = (th: number): number => {
        const g = (th - a0) / da;
        const i = Math.min(n - 1, Math.max(0, Math.floor(g)));
        const j = Math.min(n - 1, i + 1);
        const t = Math.min(1, Math.max(0, g - i));
        return shore[i] + (shore[j] - shore[i]) * t;
      };
      this.placeWalkers(f, Math.min(0.1, Math.max(0, dt)));
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.walkers = [];
    this.walkerMesh = null;
    this.group.clear();
    if (SHARED.uShoreMap.value) SHARED.uShoreMap.value = null;
    SHARED.uWaterNoise.value = null;
    waterTimeDriven = false;
  }
}
