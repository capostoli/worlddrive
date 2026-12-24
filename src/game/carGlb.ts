import { assetUrl } from '../utils.ts';
import * as THREE from 'three';
import { GARAGE } from './garage.ts';
import { BUCKETS, Geo, buildWheel, mountRack, mountWing, type Bucket, type PlayerGeoOptions, type VehicleGeo } from './vehicleGen.ts';
import type { BodyStyle } from '../settings';

interface CarAsset extends VehicleGeo {
  roof: { x0: number; x1: number; z: number; y: number[] };
  wing: { x: number; y: number; z: number };
}

// Tiles of the flake texture per metre, as on the generated cars. Fewer turns the flakes into blotches.
const FLAKES = 14;

const assets = new Map<string, CarAsset>();
const pending = new Map<string, Promise<CarAsset | undefined>>();
const listeners = new Set<(id: string) => void>();
export const ready = (id: string) => assets.get(id);
export function onCarReady(fn: (id: string) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Cache CPU buckets only. Geo.build copies them into buffers owned by each renderer.
export async function parseCar(data: ArrayBuffer, name: string): Promise<CarAsset> {
  const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/libs/meshopt_decoder.module.js'),
  ]);
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data, '');
  const json = scene.getObjectByName('meta')?.userData.json;
  if (!json) throw Error('Missing meta.json');
  const meta = JSON.parse(json);
  const g = Object.fromEntries(BUCKETS.map(k => [k, new Geo()])) as VehicleGeo['g'];
  scene.updateMatrixWorld(true);
  scene.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    const key = (obj.material.name || obj.name) as Bucket;
    if (!BUCKETS.includes(key)) return;
    const dst = g[key], base = dst.vcount, geo: THREE.BufferGeometry = obj.geometry;
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const { position, normal, color } = geo.attributes;
    const nm = new THREE.Matrix3().getNormalMatrix(obj.matrixWorld);
    const p = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(obj.matrixWorld);
      n.fromBufferAttribute(normal, i).applyNormalMatrix(nm);
      dst.p.push(p.x, p.y, p.z);
      dst.n.push(n.x, n.y, n.z);
      dst.c.push(color?.getX(i) ?? 1, color?.getY(i) ?? 1, color?.getZ(i) ?? 1);
      // One continuous map round the shell: switching projection per vertex smears the paint flakes.
      dst.u.push((Math.abs(p.x) - Math.abs(p.z)) * FLAKES, (p.y - Math.abs(p.z)) * FLAKES);
    }
    const flip = obj.matrixWorld.determinant() < 0;
    const at = (i: number) => base + (geo.index?.getX(i) ?? i);
    for (let i = 0; i < (geo.index?.count ?? position.count); i += 3)
      dst.i.push(at(i), at(i + (flip ? 2 : 1)), at(i + (flip ? 1 : 2)));
  });
  const w = meta.wheel;
  if (!g.body.tris || !Array.isArray(meta.plates) || !w || ![w.xf,w.xr,w.z,w.r,w.w,meta.length,meta.width,meta.height].every(Number.isFinite)
      || w.r <= 0 || w.w <= 0 || w.xf <= w.xr) throw Error('Incomplete vehicle');
  return { ...meta, name, g, wheel: { ...meta.wheel, kind: 'car' } };
}

export function loadCar(id: BodyStyle, lod = false) {
  const file = id + (lod ? '-lod' : '');
  const hit = pending.get(file);
  if (hit) return hit;
  const read = async () => {
    const response = await fetch(assetUrl('data/blender/cars/' + file + '.glb'));
    if (!response.ok || response.headers.get('content-type')?.includes('text/html')) throw Error('No GLB at ' + response.url);
    return parseCar(await response.arrayBuffer(), GARAGE[id].name);
  };
  const task = read().catch(read).then(asset => {
    assets.set(file, asset);
    for (const fn of listeners) fn(file);
    return asset;
  }, error => {
    console.warn('Using generated car for ' + file, error);
    return undefined;
  });
  pending.set(file, task);
  return task;
}

// Clip in model space, interpolating the original smooth normals across cut edges.
function stripes(asset: CarAsset, style: PlayerGeoOptions['stripes'], dst: Geo) {
  if (style === 'none') return;
  const side = style === 'rocker', w = asset.wheel;
  const bands = side ? [[w.r * 1.5, .09]] : style === 'twin' ? [[-.16, .115], [.16, .115]]
    : style === 'single' ? [[0, .34]] : [[.3, .2], [.445, .035]];
  function clip(poly: number[][], axis: number, edge: number, sign: number) {
    const out: number[][] = [];
    let a = poly[poly.length - 1];
    for (const b of poly) {
      const inside = (b[axis] - edge) * sign >= 0;
      if (inside !== ((a[axis] - edge) * sign >= 0)) {
        const t = (edge - a[axis]) / (b[axis] - a[axis]);
        out.push(a.map((v, k) => v + t * (b[k] - v)));
      }
      if (inside) out.push(b);
      a = b;
    }
    return out;
  }
  const a = new THREE.Vector3(), b = a.clone(), c = a.clone();
  for (const { p, n, i } of [asset.g.body, asset.g.roof]) {
    for (let j = 0; j < i.length; j += 3) {
      a.fromArray(p, i[j] * 3);
      b.fromArray(p, i[j+1] * 3).sub(a);
      c.fromArray(p, i[j+2] * 3).sub(a);
      const face = b.cross(c).normalize();
      if (side ? Math.abs(face.z) < .7 || Math.abs(a.z) < asset.width * .36 : face.y < .55) continue;
      const tri = i.slice(j, j+3).map(k => [...p.slice(k*3, k*3+3), ...n.slice(k*3, k*3+3)]);
      for (const [mid, width] of bands) {
        const axis = side ? 1 : 2;
        let poly = clip(clip(tri, axis, mid - width/2, 1), axis, mid + width/2, -1);
        if (side) poly = clip(clip(poly, 0, w.xr + w.r + .08, 1), 0, w.xf - w.r - .08, -1);
        if (poly.length < 3) continue;
        const start = dst.vcount;
        for (const [x,y,z,nx,ny,nz] of poly) {
          dst.p.push(x + nx*.002, y + ny*.002, z + nz*.002);
          dst.n.push(nx,ny,nz);
        }
        for (let k = 2; k < poly.length; k++) dst.i.push(start, start+k-1, start+k);
      }
    }
  }
}

export function dressCar(asset: CarAsset, s: PlayerGeoOptions): VehicleGeo {
  const g = { ...asset.g, stripe: new Geo() };
  const { wheel, roof, wing } = asset;
  stripes(asset, s.stripes, g.stripe);
  if (s.rims !== 'factory' || !g.tire.tris || !g.rim.tris) {
    g.tire = new Geo(); g.rim = new Geo(); g.caliper = new Geo();
    buildWheel(g.tire, g.rim, { ...wheel, lod: 1, style: s.rims === 'factory' ? GARAGE[GARAGE[s.body].base].rims : s.rims,
      caliper: g.caliper, caliperCol: [1, 1, 1] });
  }
  if (s.rack !== 'none' || s.wing !== 'none') {
    for (const k of ['body', 'trim', 'dark', 'head'] as const) {
      g[k] = new Geo();
      g[k].append(asset.g[k]);
    }
    const base = GARAGE[s.body].base;
    if (wing && base !== 'pickup') mountWing(g, s.wing, wing.x, wing.y, wing.z * 2, base === 'saloon');
    if (roof && s.body !== 'corvette') {
      const { x0, x1, z, y } = roof;
      mountRack(g, s.rack, x0, x1, z + .04, x => y[x === x0 ? 0 : x === x1 ? 2 : 1], true);
    }
  }
  return { ...asset, g };
}
