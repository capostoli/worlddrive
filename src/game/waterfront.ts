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
  wShoreD = ( wRaw - 0.25 ) * 64.0;
  if ( wShoreD < 0.0 ) wShoreD = 64.0;
}
float wKind = mix( 1.0, 0.55, clamp( vWaterKind, 0.0, 1.0 ) );
// Shallows near a bank read paler and greener; open water keeps the look colour.
float wShallow = ( 1.0 - smoothstep( 0.0, 34.0, wShoreD ) ) * uShoreAmt * wKind;
diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 1.17, 1.22, 1.14 ), wShallow );
// Slow large-scale tone drift so a wide river or lake is not one flat colour.
float wDrift = sin( vWaterWorld.x * 0.0131 + vWaterWorld.z * 0.0217 ) * sin( vWaterWorld.z * 0.0173 - vWaterWorld.x * 0.0119 );
diffuseColor.rgb *= 1.0 + wDrift * 0.07;
float wFoam = 0.0;
if ( uShoreAmt > 0.0 ) {
  float wLap = 0.5 + 0.5 * sin( uWaterTime * 1.05 + vWaterWorld.x * 0.33 + vWaterWorld.z * 0.27 );
  float wBand = 1.0 - smoothstep( 0.1, 0.45 + 0.75 * wLap, wShoreD );
  wFoam = wBand * 0.5 * wKind * uShoreAmt;
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.82, 0.88, 0.9 ), wFoam );
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix( roughnessFactor, 0.62, wFoam );`)
      .replace('#include <normal_fragment_maps>', `#ifdef USE_NORMALMAP_TANGENTSPACE
  // Two crossing ripple layers: the first keeps the scrolling uv the city already animates, the second is
  // the same map rotated and scaled so the crests travel in a different direction.
  vec3 wN1 = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
  vec2 wUv2 = vec2( vNormalMapUv.y, - vNormalMapUv.x ) * 1.71 + vec2( 0.37, 0.11 );
  vec3 wN2 = texture2D( normalMap, wUv2 ).xyz * 2.0 - 1.0;
  vec3 mapN = normalize( vec3( wN1.xy + wN2.xy * 0.85, wN1.z + wN2.z * 0.85 ) );
  mapN.xy *= normalScale;
  normal = normalize( tbn * mapN );
#endif`);
  };
  mat.customProgramCacheKey = () => 'worlddrive-water-v1';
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
  for (const a of world.areas) if (a.kind === 8) fillPoly(mask, N, span, repairPolygon(a.pts), 1);
  for (const w of world.waterways) strokeLine(mask, N, span, w.pts, w.width + 0.8);
  const pr2 = world.playRadius * world.playRadius;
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
const SEA_ROWS = [0, 2, 5, 10, 18, 30, 50, 80, 130, 220, 380, 700, 1300, 2400, 4200];
const WET_BAND = 13;

function oceanMaterial(normalMap: THREE.Texture): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.07, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.55,
    transparent: true, depthWrite: true,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
  });
  const uniforms = {
    uOceanNormal: { value: normalMap },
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
varying vec3 vShore;
varying vec3 vOceanWorld;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
vShore = aShore;
vOceanWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uOceanNormal;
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
float oRun = 2.1 + 1.7 * oSw;
float oCover = smoothstep( - oRun - 0.35, - oRun + 0.35, oSd );
float oEdge = smoothstep( - oRun - 0.8, - oRun + 0.25, oSd ) * ( 1.0 - smoothstep( - oRun + 0.25, - oRun + 2.4, oSd ) );
// Breakers: crests travelling shoreward, steepening and breaking into foam close to the beach.
float oPh = oSd * 0.4 + oT * 1.7 + sin( oAlong * 0.019 + oT * 0.21 ) * 0.9;
float oCrest = pow( max( 0.0, sin( oPh ) ), 5.0 );
float oBreak = (1.0 - smoothstep( 7.0, 62.0, oSd )) * smoothstep( 1.2, 5.0, oSd );
float oBreakers = oCrest * oBreak;
float oShoreFoam = (1.0 - smoothstep( 0.0, 5.0, oSd )) * ( 0.55 + 0.45 * sin( oAlong * 0.83 + oT * 1.25 ) );
float oFoam = clamp( oBreakers * 0.85 + oShoreFoam * 0.85 + oEdge, 0.0, 1.0 ) * oCover;
float oDepth = smoothstep( 0.0, 75.0, oSd );
vec3 oWater = mix( uShallow, uDeep, oDepth );
// Wind streaks / swell shading so the open sea is not one flat tone.
float oStreak = sin( oAlong * 0.011 + oT * 0.13 ) * sin( oSd * 0.02 - oT * 0.09 );
oWater *= 1.0 + oStreak * 0.1;
float oWet = smoothstep(-max(oBand, 0.01), -oBand * 0.5, oSd) * step(0.5, oBand);
diffuseColor.rgb = mix( mix( uWetSand, oWater, oCover ), uFoam, oFoam );
diffuseColor.a = mix( oWet * 0.92, 1.0, oCover );`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix( mix( 0.34, roughnessFactor, oCover ), 0.72, oFoam );`)
      .replace('#include <normal_fragment_maps>', `{
  vec2 oUv = vOceanWorld.xz / 27.0;
  vec3 oN1 = texture2D( uOceanNormal, oUv + vec2( oT * 0.021, oT * 0.013 ) ).xyz * 2.0 - 1.0;
  vec3 oN2 = texture2D( uOceanNormal, oUv.yx * 1.63 + vec2( - oT * 0.017, oT * 0.026 ) ).xyz * 2.0 - 1.0;
  vec3 oN3 = texture2D( uOceanNormal, oUv * 0.27 + vec2( oT * 0.005, - oT * 0.007 ) ).xyz * 2.0 - 1.0;
  vec2 oPert = ( oN1.xy + oN2.xy * 0.8 ) * 0.5 + oN3.xy * 0.85;
  // Crest tilt: the swell front leans toward the beach.
  oPert.y += cos( oPh ) * 0.35 * oBreak;
  oPert *= 1.0 - oFoam * 0.75;
  normal = normalize( ( viewMatrix * vec4( normalize( vec3( oPert.x, 1.0, oPert.y ) ), 0.0 ) ).xyz );
}`);
  };
  mat.customProgramCacheKey = () => 'worlddrive-ocean-v1';
  mat.onBeforeRender = () => { if (!waterTimeDriven) SHARED.uWaterTime.value = performance.now() * 0.001; };
  return mat;
}

/** Build the polar ocean grid: the shoreline is the inner edge, so no masking texture is needed. */
function buildOceanGeometry(coast: Coast, meshStep: number): THREE.BufferGeometry {
  const { a0, da, n, shore, beach, cx: ox, cz: oz } = coast;
  const cols = Math.max(8, Math.ceil((n * da) / meshStep));
  const cda = (n * da) / cols;
  const rows = BAND_T.length + SEA_ROWS.length;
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
      else { sd = SEA_ROWS[r - BAND_T.length]; rad = sr + sd; }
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
  addCone(p, 0, 1.72, 0, 1.15, 0.36, 8, [1, 1, 1], 1);
  addBox(p, 0, 0.9, 0, 0.05, 1.8, 0.05, [0.72, 0.7, 0.66], 0);
  return propsGeometry(p);
}

function loungerGeometry(): THREE.BufferGeometry {
  const p = newProps();
  addBox(p, 0, 0.2, 0.1, 0.62, 0.1, 1.55, [1, 1, 1], 1);
  addBox(p, 0, 0.42, -0.72, 0.62, 0.1, 0.6, [1, 1, 1], 1);
  addBox(p, 0, 0.09, 0, 0.5, 0.14, 1.3, [0.5, 0.45, 0.38], 0);
  return propsGeometry(p);
}

function personGeometry(): THREE.BufferGeometry {
  const p = newProps();
  const skin: [number, number, number] = [0.82, 0.63, 0.5];
  const shorts: [number, number, number] = [0.9, 0.9, 0.9];
  addBox(p, 0, 1.57, 0, 0.2, 0.24, 0.22, skin, 0);
  addBox(p, 0, 1.14, 0, 0.38, 0.56, 0.2, [1, 1, 1], 1);
  addBox(p, -0.11, 0.42, 0, 0.14, 0.84, 0.15, shorts, 0.7, 1, 0.84);
  addBox(p, 0.11, 0.42, 0, 0.14, 0.84, 0.15, shorts, 0.7, -1, 0.84);
  addBox(p, -0.25, 1.13, 0, 0.09, 0.52, 0.1, skin, 0.85, -1, 1.38);
  addBox(p, 0.25, 1.13, 0, 0.09, 0.52, 0.1, skin, 0.85, 1, 1.38);
  return propsGeometry(p);
}

function kioskGeometry(): THREE.BufferGeometry {
  const p = newProps();
  addBox(p, 0, 1.2, 0, 2.4, 2.4, 2.2, [0.93, 0.9, 0.84], 0);
  addBox(p, 0, 2.5, 0, 3.1, 0.16, 2.9, [0.32, 0.52, 0.66], 0);
  addBox(p, 0, 1.25, 1.12, 1.5, 1.0, 0.06, [0.16, 0.2, 0.24], 0);
  addCone(p, 2.6, 1.9, 0.6, 1.5, 0.4, 8, [1, 1, 1], 1);
  addBox(p, 2.6, 0.95, 0.6, 0.06, 1.9, 0.06, [0.7, 0.68, 0.64], 0);
  addBox(p, 2.6, 0.7, 0.6, 0.8, 0.06, 0.8, [0.75, 0.72, 0.66], 0);
  return propsGeometry(p);
}

/** Beach volleyball / football pitch: net, posts, ball. */
function netGeometry(): THREE.BufferGeometry {
  const p = newProps();
  addBox(p, -4.3, 1.25, 0, 0.1, 2.5, 0.1, [0.4, 0.42, 0.44], 0);
  addBox(p, 4.3, 1.25, 0, 0.1, 2.5, 0.1, [0.4, 0.42, 0.44], 0);
  addBox(p, 0, 2.4, 0, 8.6, 0.06, 0.05, [0.96, 0.95, 0.92], 0);
  addBox(p, 0, 1.85, 0, 8.4, 0.95, 0.02, [0.82, 0.84, 0.86], 0);
  addBox(p, 0, 0.09, 2.2, 0.24, 0.24, 0.24, [0.98, 0.82, 0.22], 0);
  return propsGeometry(p);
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
${animated ? 'vColor.rgb *= aInst.w;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
${animated ? `if ( aLimb.x != 0.0 ) {
  float ang = aLimb.x * ( sin( uWaterTime * 5.6 + aInst.x ) * 0.5 * aInst.y + aInst.z * 1.42 );
  float c = cos( ang ), s = sin( ang );
  vec2 q = transformed.yz - vec2( aLimb.y, 0.0 );
  transformed.yz = vec2( q.x * c - q.y * s, q.x * s + q.y * c ) + vec2( aLimb.y, 0.0 );
}
transformed.y -= aInst.z * 0.6;` : ''}`);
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
    this.disposables.push(field.tex);
    SHARED.uShoreMap.value = field.tex;
    SHARED.uShoreSpan.value = field.span;

    // 2. Open ocean + beach life, only where the snapshot really has a coast.
    this.coast = findCoast(world);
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
    const geo = buildOceanGeometry(coast, detail === 'low' ? 0.0075 : 0.0052);
    const mat = oceanMaterial(getProcTextures().waterNormal);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'ocean';
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.disposables.push(geo, mat);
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
      const lg = newProps();
      addBox(lg, 0, 0.2, 0.1, 0.62, 0.1, 1.55, [1, 1, 1], 1);
      addBox(lg, 0, 0.42, -0.72, 0.62, 0.1, 0.6, [1, 1, 1], 1);
      addBox(lg, 0, 0.09, 0, 0.5, 0.14, 1.3, [0.5, 0.45, 0.38], 0);
      const kg = newProps();
      addBox(kg, 0, 1.2, 0, 2.4, 2.4, 2.2, [0.93, 0.9, 0.84], 0);
      addBox(kg, 0, 2.5, 0, 3.1, 0.16, 2.9, [0.32, 0.52, 0.66], 0);
      addBox(kg, 0, 1.25, 1.12, 1.5, 1.0, 0.06, [0.16, 0.2, 0.24], 0);
      addCone(kg, 2.6, 1.9, 0.6, 1.5, 0.4, 8, [1, 1, 1], 1);
      addBox(kg, 2.6, 0.95, 0.6, 0.06, 1.9, 0.06, [0.7, 0.68, 0.64], 0);
      addBox(kg, 2.6, 0.7, 0.6, 0.8, 0.06, 0.8, [0.75, 0.72, 0.66], 0);
      const ng = newProps();
      addBox(ng, -4.3, 1.25, 0, 0.1, 2.5, 0.1, [0.4, 0.42, 0.44], 0);
      addBox(ng, 4.3, 1.25, 0, 0.1, 2.5, 0.1, [0.4, 0.42, 0.44], 0);
      addBox(ng, 0, 2.4, 0, 8.6, 0.06, 0.05, [0.96, 0.95, 0.92], 0);
      addBox(ng, 0, 1.85, 0, 8.4, 0.95, 0.02, [0.82, 0.84, 0.86], 0);
      addBox(ng, 0, 0.09, 2.2, 0.24, 0.24, 0.24, [0.98, 0.82, 0.22], 0);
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
      this.tmpE.set(0, Math.atan2(Math.cos(w.th), Math.sin(w.th)) + (w.dir > 0 ? Math.PI : 0), 0);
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
    waterTimeDriven = false;
  }
}
