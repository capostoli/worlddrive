import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { RawCityData } from '../types';
import { assetUrl } from '../utils';

/**
 * Places modelled in Blender (scripts/blender/README.md). Hand-made frontages replace everything the generator would put inside their boxes; town tiles
 * replace single buildings, matched by footprint. Materials and plants are shared through kit.glb. `?blender=off` shows the generated place instead.
 */
type Box = [number, number, number, number];
interface PlaceIndex {
  sites: { id: string; at: [number, number, number]; boxes: Box[]; bytes?: number }[];
  /** Tiles of `size` metres and the footprints (see `footprintKey`) each one holds. */
  town?: { size: number; tiles: Record<string, string[]>; cages?: boolean };
}
interface Piece { url: string; x: number; z: number; r: number; at: [number, number, number]; group: THREE.Group | null; state: 'idle' | 'loading' | 'done' }

const VIEW = 950, PLANT_VIEW = 420, FIRST = 520;
const off = new URLSearchParams(window.location.search).get('blender') === 'off';
const footprintKey = (p: ArrayLike<number>) => `${p[0]},${p[1]},${p[2]},${p[3]},${p.length}`;
const within = (b: Box, x: number, z: number, pad: number) => x > b[0] - pad && x < b[2] + pad && z > b[1] - pad && z < b[3] + pad;

let kit: Promise<{ materials: Map<string, THREE.Material>; protos: Map<string, THREE.Mesh[]> }> | null = null;
let place: BlenderPlace | null = null;

const loader = () => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const meshes = (root: THREE.Object3D) => { const out: THREE.Mesh[] = []; root.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh); }); return out; };
/** Blender numbers its copies (`.001`) and three.js strips the dots and colons from node names; userData keeps the original. */
const plainName = (o: THREE.Object3D) => String(o.userData.name ?? o.name).replace(/\.\d{3,}$/, '');
const sharpen = (m: THREE.Material) => { for (const k of ['map', 'normalMap', 'roughnessMap'] as const) { const t = (m as THREE.MeshStandardMaterial)[k]; if (t) t.anisotropy = 8; } };

const loadKit = () => kit ??= loader().loadAsync(assetUrl('data/blender/kit.glb')).then(({ scene }) => {
  const materials = new Map<string, THREE.Material>(), protos = new Map<string, THREE.Mesh[]>();
  scene.updateMatrixWorld(true);
  for (const mesh of meshes(scene)) {
    const m = mesh.material as THREE.MeshStandardMaterial;
    if (!materials.has(m.name)) {
      sharpen(m);
      m.vertexColors = true;
      // Windows glow after dark: the texture's own faint curtains and shelves, lit from inside.
      if (/^kit:(glass|shopglass)$/.test(m.name)) { m.emissiveMap = m.map; m.emissive.set(0xffc98a); m.emissiveIntensity = 0; }
      // Leaf cards carry the crown's own outward normals: a card seen from behind keeps them instead of turning black.
      if (m.name === 'kit:spray') {
        m.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace(/faceDirection\s*=[^;]+;/, 'faceDirection = 1.0;')); };
        m.customProgramCacheKey = () => 'kit-spray';
      }
      materials.set(m.name, m);
    }
    mesh.material = materials.get(m.name)!;
  }
  // Lamps and the panels under fuel canopies: plain by day, lit after dark. It has no texture, so it is made here.
  const light = new THREE.MeshStandardMaterial({ name: 'kit:light', vertexColors: true, roughness: 0.5, emissive: 0xfff0d2, emissiveIntensity: 0 });
  materials.set(light.name, light);
  for (const node of scene.children) {
    const name = plainName(node).replace(/^proto:?/, '');
    if (!/^proto/.test(plainName(node))) continue;
    const back = node.matrixWorld.clone().invert();
    protos.set(name, meshes(node).map((mesh) => {
      const g = mesh.geometry.clone().applyMatrix4(back.clone().multiply(mesh.matrixWorld));
      if (!g.getAttribute('color')) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3));
      return new THREE.Mesh(g, mesh.material);
    }));
  }
  return { materials, protos };
}).catch((e) => { kit = null; throw e; });

/** Trunks and posts a car can hit: radius and height. */
const SOLID: Record<string, [number, number]> = { royal_palm: [0.24, 11], sabal_palm: [0.2, 7], queen_palm: [0.17, 8], coconut_palm: [0.17, 8], oak: [0.28, 9], ficus: [0.28, 10], shade_tree: [0.1, 6], powerpole: [0.17, 10], flagpole: [0.08, 8] };

export class BlenderPlace {
  readonly group = new THREE.Group();
  /** Trunks and posts of the pieces loaded so far; `onSolid` is told about the later ones. */
  readonly solids: { x: number; y: number; r: number; h: number }[] = [];
  onSolid: ((s: { x: number; y: number; r: number; h: number }) => void) | null = null;
  private readonly pieces: Piece[] = [];
  private readonly boxes: Box[];
  private readonly built = new Set<string>();
  private night = 0;
  private busy = 0;

  constructor(readonly city: string, private readonly index: PlaceIndex) {
    this.group.name = 'blender-place';
    this.boxes = index.sites.flatMap((s) => s.boxes);
    const base = `data/blender/${city}/`;
    for (const s of index.sites) {
      const x0 = Math.min(...s.boxes.map((b) => b[0])), z0 = Math.min(...s.boxes.map((b) => b[1])), x1 = Math.max(...s.boxes.map((b) => b[2])), z1 = Math.max(...s.boxes.map((b) => b[3]));
      this.pieces.push({ url: `${base}${s.id}.glb`, x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2, at: s.at, group: null, state: 'idle' });
    }
    const t = index.town;
    if (t) for (const [key, prints] of Object.entries(t.tiles)) {
      const [c, r] = key.split('_').map(Number);
      for (const p of prints) this.built.add(p);
      this.pieces.push({ url: `${base}town/${key}.glb`, x: (c + 0.5) * t.size, z: (r + 0.5) * t.size, r: t.size * 0.71, at: [c * t.size, 0.2, r * t.size], group: null, state: 'idle' });
    }
  }

  covers(x: number, z: number, pad = 0): boolean { return this.boxes.some((b) => within(b, x, z, pad)); }
  replaces(pts: ArrayLike<number>, x: number, z: number): boolean { return this.covers(x, z) || this.built.has(footprintKey(pts)); }
  get hasCages(): boolean { return !!this.index.town?.cages; }

  /** Everything around the starting point, before the first picture. */
  async start(x: number, z: number): Promise<void> {
    await Promise.all(this.pieces.filter((p) => p.state === 'idle' && Math.hypot(p.x - x, p.z - z) - p.r < FIRST).map((p) => this.load(p)));
  }

  /** Fetch the rest nearest first, two at a time, and leave out what the haze hides. */
  update(x: number, z: number): void {
    let next: Piece | null = null, best = Infinity;
    for (const p of this.pieces) {
      const d = Math.hypot(p.x - x, p.z - z) - p.r;
      if (p.group) { p.group.visible = d < VIEW; for (const o of p.group.children) if ((o as THREE.InstancedMesh).isInstancedMesh) o.visible = d < PLANT_VIEW; }
      else if (p.state === 'idle' && d < best) { best = d; next = p; }
    }
    if (next && this.busy < 2) void this.load(next);
  }

  setNight(on: number): void {
    this.night = on;
    void kit?.then(({ materials }) => { for (const [n, glow] of [['kit:glass', 1.1], ['kit:shopglass', 1.6], ['kit:light', 3]] as const) { const m = materials.get(n) as THREE.MeshStandardMaterial | undefined; if (m) m.emissiveIntensity = this.night * glow; } });
  }

  private async load(p: Piece): Promise<void> {
    p.state = 'loading'; this.busy++;
    try {
      const [{ materials, protos }, gltf] = await Promise.all([loadKit(), loader().loadAsync(assetUrl(p.url)).catch(() => loader().loadAsync(assetUrl(p.url)))]);
      const group = new THREE.Group(), sets = new Map<string, THREE.Matrix4[]>();
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o) => {
        const name = plainName(o);
        if (!/^inst/.test(name)) return;
        const kind = name.replace(/^inst:?/, '');
        if (!protos.has(kind)) { console.warn(`Blender kit has no ${kind}`); return; }
        const list = sets.get(kind) ?? [];
        list.push(o.matrixWorld.clone()); sets.set(kind, list);
        const solid = SOLID[kind];
        if (solid) { const e = o.matrixWorld.elements, s = { x: p.at[0] + e[12], y: p.at[2] + e[14], r: solid[0], h: solid[1] * Math.hypot(e[4], e[5], e[6]) }; this.solids.push(s); this.onSolid?.(s); }
      });
      for (const mesh of meshes(gltf.scene)) {
        const own = mesh.material as THREE.Material, shared = materials.get(own.name);
        if (shared) mesh.material = shared; else sharpen(own);
        mesh.geometry.applyMatrix4(mesh.matrixWorld);
        const flat = new THREE.Mesh(mesh.geometry, mesh.material);
        flat.castShadow = flat.receiveShadow = true; flat.matrixAutoUpdate = false;
        group.add(flat);
      }
      for (const [kind, list] of sets) for (const part of protos.get(kind)!) {
        const inst = new THREE.InstancedMesh(part.geometry, part.material, list.length);
        list.forEach((m, i) => inst.setMatrixAt(i, m));
        inst.computeBoundingSphere(); inst.castShadow = inst.receiveShadow = true; inst.matrixAutoUpdate = false;
        group.add(inst);
      }
      group.position.set(...p.at); group.updateMatrixWorld(true);
      p.group = group; this.group.add(group);
    } catch (e) { console.warn(`Blender piece unavailable: ${p.url}`, e); } finally { p.state = 'done'; this.busy--; }
  }
}

/** Does a Blender model stand here in place of what the generator would draw? */
export const siteCovers = (city: string, x: number, z: number, pad = 0): boolean => place?.city === city && place.covers(x, z, pad);
export const getBlenderPlace = (city: string): BlenderPlace | null => (place?.city === city ? place : null);

export async function loadBlenderPlace(city: string, spawn: { x: number; y: number }, wanted: boolean): Promise<void> {
  if (off || !wanted) { place = null; return; }
  if (place?.city === city) return place.start(spawn.x, spawn.y);
  place = null;
  const list = await fetch(assetUrl('data/blender/index.json')).then((r) => (r.ok ? (r.json() as Promise<string[]>) : []));
  if (!list.includes(city)) return;
  const [index] = await Promise.all([fetch(assetUrl(`data/blender/${city}/index.json`)).then((r) => { if (!r.ok) throw new Error(`Blender index ${r.status}`); return r.json() as Promise<PlaceIndex>; }), loadKit()]);
  const next = new BlenderPlace(city, index);
  await next.start(spawn.x, spawn.y);
  place = next;
}

/** Take the generated trees, bushes, driveways, signs and street furniture out of the modelled boxes. Building outlines stay: the car still hits them. */
export function clearForBlenderPlace(raw: RawCityData): void {
  const p = getBlenderPlace(raw.id);
  if (!p) return;
  // The boxes stop at the kerb: a street tree between the two belongs to the site as well.
  const KERB = 0.8;
  const keep = (a: number[] | undefined, step: number, pad = 0) => {
    const out: number[] = [];
    if (a) for (let i = 0; i + step <= a.length; i += step) if (!p.covers(a[i], a[i + 1], pad)) for (let k = 0; k < step; k++) out.push(a[i + k]);
    return out;
  };
  if (raw.treeH) raw.treeH = raw.treeH.filter((_, i) => !p.covers(raw.trees[i * 2], raw.trees[i * 2 + 1], KERB));
  raw.trees = keep(raw.trees, 2, KERB);
  if (raw.hedges) raw.hedges = keep(raw.hedges, 3);
  if (raw.scrub) raw.scrub = keep(raw.scrub, 3);
  if (raw.drives) raw.drives = keep(raw.drives, 6, 1);
  if (raw.bays) raw.bays = keep(raw.bays, 3, 1);
  if (raw.cages) raw.cages = p.hasCages ? [] : keep(raw.cages, 6);
  if (raw.props) { raw.props.lamps = keep(raw.props.lamps, 2); raw.props.hydrants = keep(raw.props.hydrants, 2); }
  const s = raw.survey;
  if (s) {
    // Shops point at their entry in raw.shops, so they are blanked rather than renumbered.
    const [lat0, lon0] = raw.center, kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
    const free = (at: [number, number]) => !p.covers((at[1] - lon0) * kx, (lat0 - at[0]) * 110540);
    s.shops = s.shops?.filter((q) => free(q.at));
    s.pylons = s.pylons?.filter((q) => free(q.at));
    s.canopies = s.canopies?.filter((q) => free(q.at));
  }
  if (raw.shops) for (let i = 0; i + 2 < raw.shops.length; i += 3) if (p.covers(raw.shops[i], raw.shops[i + 1])) raw.shops[i] = raw.shops[i + 1] = 1e6;
}
