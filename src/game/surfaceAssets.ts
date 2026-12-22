import * as THREE from 'three';

/**
 * Authored ground materials (see tools/assets/surfaces.py) and Blender-modelled vegetation (tools/assets/trees.py).
 * They are fetched once, before the first city is built. If a file cannot be loaded the renderer keeps the
 * procedural fallback for that material, so a flaky connection never blocks a drive.
 */
export type SurfaceName = 'asphalt' | 'walk_concrete' | 'walk_slabs' | 'walk_pavers' | 'cobble' | 'grass' | 'concrete';
const SURFACES: SurfaceName[] = ['asphalt', 'walk_concrete', 'walk_slabs', 'walk_pavers', 'cobble', 'grass', 'concrete'];

export interface SurfaceSet { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture }

const surfaces = new Map<SurfaceName, SurfaceSet>();
let pending: Promise<void> | null = null;

/* ------------------------------ Vegetation ------------------------------ */

export type TreeKind = 'linden' | 'plane' | 'locust' | 'birch' | 'palmA' | 'palmB';
type TreePart = 'bark' | 'leaf' | 'barkFar' | 'leafFar';
export type TreeGeometry = Record<TreePart, THREE.BufferGeometry>;
export interface FoliageAssets {
  trees: Record<TreeKind, TreeGeometry>;
  map: THREE.Texture; normalMap: THREE.Texture;
  bark: THREE.Texture; barkNormal: THREE.Texture;
  tuft: THREE.Texture;
}
let foliage: FoliageAssets | null = null;
export const getFoliage = (): FoliageAssets | null => foliage;

async function loadFoliage(): Promise<void> {
  type PartMeta = { verts: number; count: number; pos: number; nrm: number; uv: number; idx: number };
  const grab = async (file: string) => {
    const r = await fetch(url(file));
    if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
    return r;
  };
  const [meta, bin, map, normalMap, bark, barkNormal, tuft] = await Promise.all([
    grab('trees.json').then((r) => r.json() as Promise<Record<TreeKind, Record<TreePart, PartMeta>>>),
    grab('trees.bin').then((r) => r.arrayBuffer()),
    loadTexture('foliage_c.webp', true), loadTexture('foliage_n.webp', false),
    loadTexture('bark_c.webp', true), loadTexture('bark_n.webp', false), loadTexture('tuft_c.webp', true),
  ]);
  for (const t of [map, normalMap, tuft]) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4; }
  const trees = {} as Record<TreeKind, TreeGeometry>;
  for (const kind of Object.keys(meta) as TreeKind[]) {
    const parts = {} as TreeGeometry;
    for (const part of Object.keys(meta[kind]) as TreePart[]) {
      const m = meta[kind][part];
      const g = new THREE.BufferGeometry();
      const nrm = new Int8Array(bin, m.nrm, m.verts * 4);
      const normal = new Float32Array(m.verts * 3), ao = new Float32Array(m.verts);
      for (let i = 0; i < m.verts; i++) {
        for (let k = 0; k < 3; k++) normal[i * 3 + k] = nrm[i * 4 + k] / 127;
        ao[i] = nrm[i * 4 + 3] / 127;
      }
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bin, m.pos, m.verts * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      g.setAttribute('aAo', new THREE.BufferAttribute(ao, 1));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bin, m.uv, m.verts * 2), 2));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, m.idx, m.count), 1));
      parts[part] = g;
    }
    trees[kind] = parts;
  }
  foliage = { trees, map, normalMap, bark, barkNormal, tuft };
}

let masonry: THREE.Texture | null = null;
/** Wall weathering map: R fine grain, G soot and damp, B vertical run-off. Mid-grey fallback until loaded. */
export function getMasonry(): THREE.Texture {
  if (!masonry) {
    masonry = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat);
    masonry.needsUpdate = true;
  }
  return masonry;
}

const url = (file: string) => `${import.meta.env.BASE_URL}assets/${file}`;

async function loadTexture(file: string, srgb: boolean): Promise<THREE.Texture> {
  const tex = await new THREE.TextureLoader().loadAsync(url(file));
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 16;
  return tex;
}

export function loadSurfaceAssets(): Promise<void> {
  pending ??= Promise.allSettled([loadFoliage(), loadTexture('masonry_m.webp', false).then((t) => { masonry = t; }), ...SURFACES.map(async (name) => {
    const [map, normalMap, roughnessMap] = await Promise.all([
      loadTexture(`${name}_c.webp`, true), loadTexture(`${name}_n.webp`, false), loadTexture(`${name}_r.webp`, false),
    ]);
    surfaces.set(name, { map, normalMap, roughnessMap });
  })]).then((all) => {
    for (const r of all) if (r.status === 'rejected') console.warn('Surface asset unavailable, using the procedural fallback', r.reason);
  });
  return pending;
}

export const getSurface = (name: SurfaceName): SurfaceSet | undefined => surfaces.get(name);
