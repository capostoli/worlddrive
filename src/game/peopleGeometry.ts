import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/* ================================================================
 *  WorldDrive — people geometry & instanced palette material
 *
 *  A person is drawn from at most six instanced parts:
 *    body (coat | tee | dress)   rigid
 *    legs (trouser | bare)        two instances per person, hip pivot
 *    arms (sleeve | bare)         two instances per person, shoulder pivot
 *    hair / hat / bag             rigid accessories, variant picked per instance
 *
 *  Every part carries a per-vertex `slot` (which palette entry colours it) and `part` (which
 *  per-instance scale switches a sub-variant on). The material below turns the instance colour
 *  into a four-entry palette, so one instanced draw call can show skin, cloth, hair and shoes.
 *  Model frame: +X is the walking direction, +Y up, ±Z left/right, feet at y = 0, 1.72 m at scale 1.
 * ================================================================ */

export const HIP_Y = 0.9;
export const HIP_Z = 0.095;
export const SHOULDER_Y = 1.4;
export const SHOULDER_Z = 0.235;

/* ------------------------------ tagged primitives ------------------------------ */

function tag(g: THREE.BufferGeometry, slot: number, part = 0): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  g.setAttribute('slot', new THREE.BufferAttribute(new Float32Array(n).fill(slot), 1));
  g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
  return g;
}
function box(w: number, h: number, d: number, r: number, x: number, y: number, z: number, slot: number, part = 0): THREE.BufferGeometry {
  const g = new RoundedBoxGeometry(w, h, d, 1, r);
  g.translate(x, y, z);
  return tag(g, slot, part);
}
/** Plain hard-edged box for the small parts nobody looks at. */
function slab(w: number, h: number, d: number, x: number, y: number, z: number, slot: number, part = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return tag(g, slot, part);
}
function cap(r: number, len: number, x: number, y: number, z: number, slot: number, part = 0, alongZ = false): THREE.BufferGeometry {
  const g = new THREE.CapsuleGeometry(r, len, 2, 6);
  if (alongZ) g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return tag(g, slot, part);
}
function sph(r: number, x: number, y: number, z: number, slot: number, part = 0, sx = 1, sy = 1, sz = 1, ws = 8, hs = 6): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, ws, hs);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return tag(g, slot, part);
}
function dome(r: number, x: number, y: number, z: number, slot: number, part = 0, sx = 1, sy = 1, sz = 1, sweep = Math.PI * 0.56): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, 10, 5, 0, Math.PI * 2, 0, sweep);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return tag(g, slot, part);
}
function cyl(rt: number, rb: number, h: number, x: number, y: number, z: number, slot: number, part = 0, seg = 8): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  g.translate(x, y, z);
  return tag(g, slot, part);
}
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // RoundedBoxGeometry is non-indexed while the three.js primitives are indexed; a merge needs them alike.
  const flat = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  const g = mergeGeometries(flat, false);
  for (const p of parts) p.dispose();
  for (const p of flat) p.dispose();
  if (!g) throw new Error('people: geometry merge failed');
  // Re-index: the rounded boxes arrive unindexed and would otherwise triple the vertex work.
  const indexed = mergeVertices(g, 1e-4);
  g.dispose();
  if (!indexed) throw new Error('people: geometry index failed');
  indexed.deleteAttribute('uv');
  return indexed;
}

/* ------------------------------ part geometry ------------------------------ */

// part 0 = peaked cap, part 1 = sun hat. slot 0 = hat colour.
export function hatGeometry(): THREE.BufferGeometry {
  return merge([
    dome(0.119, 0.005, 1.622, 0, 0, 0, 1, 0.92, 1, Math.PI * 0.5),
    slab(0.13, 0.016, 0.17, 0.145, 1.634, 0, 0, 0),
    cyl(0.1, 0.116, 0.09, 0, 1.716, 0, 0, 1),
    cyl(0.24, 0.25, 0.02, 0, 1.668, 0, 0, 1, 12),
  ]);
}

// part 0 = backpack, part 1 = shoulder bag (+ strap, slot 1), part 2 = shopping bag. slot 0 = bag colour.
export function bagGeometry(): THREE.BufferGeometry {
  return merge([
    slab(0.17, 0.42, 0.3, -0.2, 1.17, 0, 0, 0),
    slab(0.26, 0.2, 0.09, 0.02, 0.93, 0.275, 0, 1),
    slab(0.04, 0.44, 0.03, 0.0, 1.17, 0.24, 1, 1),
    slab(0.1, 0.3, 0.25, 0.02, 0.78, -0.3, 0, 2),
    slab(0.03, 0.1, 0.1, 0.02, 0.97, -0.3, 0, 2),
  ]);
}

/* ------------------------------ palette material ------------------------------ */

/**
 * MeshStandardMaterial whose instance colour is a four-entry palette: every vertex names a slot and the
 * vertex shader picks the matching per-instance colour. `pscale` collapses unused sub-variants to a point.
 */
export function makePeopleMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.86, metalness: 0.0 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float slot;
attribute float part;
attribute vec3 pal0;
attribute vec3 pal1;
attribute vec3 pal2;
attribute vec3 pal3;
attribute vec4 pscale;
attribute vec3 shade;
varying vec3 vPal;
varying vec4 vCloth;`)
      .replace('#include <begin_vertex>', `vec3 transformed = vec3( position );
float pScale = part < 0.5 ? pscale.x : ( part < 1.5 ? pscale.y : ( part < 2.5 ? pscale.z : pscale.w ) );
transformed *= pScale;
vPal = slot < 0.5 ? pal0 : ( slot < 1.5 ? pal1 : ( slot < 2.5 ? pal2 : pal3 ) );
vPal *= shade;
vCloth = vec4( position * 1.0, slot < 0.5 ? 1.0 : 0.0 );`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vPal;
varying vec4 vCloth;
float pHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float pNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(pHash(i), pHash(i + vec3(1,0,0)), f.x), mix(pHash(i + vec3(0,1,0)), pHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(pHash(i + vec3(0,0,1)), pHash(i + vec3(1,0,1)), f.x), mix(pHash(i + vec3(0,1,1)), pHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`)
      // Cloth creases: stretched noise used as a height field, faded out before it can shimmer.
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  float pFade = vCloth.w * (1.0 - smoothstep(6.0, 22.0, length(vViewPosition)));
  if (pFade > 0.01) {
    vec3 q = vCloth.xyz * vec3(17.0, 9.0, 17.0) + vec3(0.0, vCloth.x * 26.0, 0.0);
    float h = (pNoise(q) + 0.45 * pNoise(q * 2.3)) * 0.016 * pFade;
    vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
    vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
    float det = dot(dpx, r1);
    // Edge-on triangles give a zero determinant; normalising that would emit NaN and black out the bloom chain.
    vec3 bent = abs(det) * normal - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    float bl = dot(bent, bent);
    if (bl > 1e-20) normal = bent * inversesqrt(bl);
  }
}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vPal;');
  };
  m.customProgramCacheKey = () => 'wd-people-v2';
  return m;
}

/* ------------------------------ instanced part ------------------------------ */

export interface PartMesh {
  mesh: THREE.InstancedMesh;
  pal: THREE.InstancedBufferAttribute[];
  pscale: THREE.InstancedBufferAttribute;
  /** Instances handed out so far. */
  used: number;
  cap: number;
}

/**
 * @param partScale default value of every sub-variant switch: 1 for the plain body parts, 0 for the
 *                  accessory meshes whose variants are picked per instance.
 */
export function makePartMesh(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, shadows: boolean, partScale = 1): PartMesh {
  if (!geo.getAttribute('shade')) geo.setAttribute('shade', new THREE.BufferAttribute(new Float32Array(geo.getAttribute('position').count * 3).fill(1), 3));
  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.frustumCulled = false;
  mesh.castShadow = shadows;
  mesh.receiveShadow = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const pal: THREE.InstancedBufferAttribute[] = [];
  for (let i = 0; i < 4; i++) {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(`pal${i}`, a);
    pal.push(a);
  }
  const pscale = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4).fill(partScale), 4);
  pscale.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('pscale', pscale);
  return { mesh, pal, pscale, used: 0, cap };
}

const _col = new THREE.Color();

/** Write one palette entry (sRGB hex or a linear triple) for an instance. */
export function setPalette(pm: PartMesh, index: number, slot: number, c: string): void {
  _col.set(c);
  const arr = pm.pal[slot].array as Float32Array;
  arr[index * 3] = _col.r; arr[index * 3 + 1] = _col.g; arr[index * 3 + 2] = _col.b;
}

export function setPartScale(pm: PartMesh, index: number, part: number, v: number): void {
  (pm.pscale.array as Float32Array)[index * 4 + part] = v;
}

export function commitLook(pm: PartMesh): void {
  for (const a of pm.pal) a.needsUpdate = true;
  pm.pscale.needsUpdate = true;
  pm.mesh.count = pm.used;
}

export function disposePartMesh(pm: PartMesh): void {
  pm.mesh.geometry.dispose();
  pm.mesh.dispose();
}
