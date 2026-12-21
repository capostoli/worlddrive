import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface CarPaint {
  name: string;
  main: string;
  light: string;
  dark: string;
  roof: string;
  stripe: string;
  stripeAlpha: number;
}

export const CAR_PAINTS: CarPaint[] = [
  { name: 'Sunset Coral', main: '#C53D27', light: '#E06046', dark: '#8C2014', roof: '#E3DACB', stripe: '#F6EFE3', stripeAlpha: 0.95 },
  { name: 'Golden Mustard', main: '#C68B14', light: '#DFAF45', dark: '#895709', roof: '#22252A', stripe: '#F7EDDA', stripeAlpha: 0.94 },
  { name: 'Harbour Teal', main: '#16615C', light: '#348D84', dark: '#0B3B39', roof: '#E5DCCB', stripe: '#F3EBDE', stripeAlpha: 0.92 },
  { name: 'Atlas Cream', main: '#D9CEBB', light: '#EEE4D3', dark: '#A08E74', roof: '#28343B', stripe: '#C53D27', stripeAlpha: 0.94 },
  { name: 'Midnight Blue', main: '#1B2942', light: '#364B70', dark: '#0D1627', roof: '#E2D9C9', stripe: '#CE8F1E', stripeAlpha: 0.95 },
];

export interface CarWheel {
  spin: THREE.Group;
  pivot: THREE.Group;
}

export interface BuiltCar {
  root: THREE.Group;
  chassis: THREE.Group;
  wheels: CarWheel[];
  tailMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  headLight: THREE.SpotLight | null;
  bodyMat: THREE.MeshPhysicalMaterial;
  stripeMat: THREE.MeshStandardMaterial;
  roofMat: THREE.MeshPhysicalMaterial;
  shadow: THREE.Mesh;
}

function makePlateTexture(text: string, accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 384; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f6f2e6';
  g.fillRect(0, 0, 384, 128);
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,255,255,0.35)'); grad.addColorStop(0.5, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = grad; g.fillRect(0, 0, 384, 128);
  g.strokeStyle = '#1c2522';
  g.lineWidth = 9;
  g.strokeRect(8, 8, 368, 112);
  g.fillStyle = accent;
  g.fillRect(22, 22, 30, 84);
  g.fillStyle = '#17201d';
  g.font = '800 62px "Space Grotesk", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text.slice(0, 7), 214, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeBlobShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 160;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(128, 80, 10, 128, 80, 92);
  grad.addColorStop(0, 'rgba(0,0,0,0.66)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.save();
  g.translate(128, 80);
  g.scale(1, 0.6);
  g.translate(-128, -80);
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 160);
  g.restore();
  return new THREE.CanvasTexture(c);
}

let blobShadowTex: THREE.CanvasTexture | null = null;

/* ------------------------------------------------------------------ *
 *  Lofted automotive surface helpers                                  *
 * ------------------------------------------------------------------ */

interface BodyStation {
  x: number; yBot: number; yTop: number; hw: number;
  /** Superellipse exponents: lower = boxier. */
  pz?: number; py?: number;
}
interface CabinStation {
  x: number; yBase: number; yTop: number; hb: number; ht: number;
}

const CABIN_SEGS = 24;

/** Superellipse ring around a lower-body station: z = width, y = height, x = station.x. */
function bodyRing(st: BodyStation, segs = 24): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const cy = (st.yBot + st.yTop) / 2, hh = (st.yTop - st.yBot) / 2;
  const pz = st.pz ?? 0.56, py = st.py ?? 0.6;
  for (let k = 0; k < segs; k++) {
    const th = (k / segs) * Math.PI * 2;
    const c = Math.cos(th), s = Math.sin(th);
    const z = Math.sign(c) * Math.pow(Math.abs(c), pz) * st.hw;
    const y = cy + Math.sign(s) * Math.pow(Math.abs(s), py) * hh;
    pts.push(new THREE.Vector3(st.x, y, z));
  }
  return pts;
}

/** Greenhouse ring: rounded roof, wide at the belt, narrower at the roof. */
function cabinRing(st: CabinStation): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const cy = (st.yBase + st.yTop) / 2, hh = (st.yTop - st.yBase) / 2;
  for (let k = 0; k < CABIN_SEGS; k++) {
    const th = (k / CABIN_SEGS) * Math.PI * 2;
    const c = Math.cos(th), s = Math.sin(th);
    const cz = Math.sign(c) * Math.pow(Math.abs(c), 0.56);
    const cyy = Math.sign(s) * Math.pow(Math.abs(s), 0.55);
    const y = cy + cyy * hh;
    const t = Math.max(0, Math.min(1, (y - st.yBase) / Math.max(0.01, st.yTop - st.yBase)));
    const w = st.hb + (st.ht - st.hb) * Math.pow(t, 0.85);
    pts.push(new THREE.Vector3(st.x, y, cz * w));
  }
  return pts;
}

function addLoft(indices: number[], offset: number, segs: number, stations: number): void {
  // Outward-facing winding derived from ring order (right -> top -> left -> bottom) and +X stations.
  for (let i = 0; i < stations - 1; i++) {
    for (let k = 0; k < segs; k++) {
      const k2 = (k + 1) % segs;
      const A = offset + i * segs + k, B = offset + i * segs + k2;
      const C = offset + (i + 1) * segs + k2, D = offset + (i + 1) * segs + k;
      indices.push(A, C, B, A, D, C);
    }
  }
}

/** Fan-cap a ring (duplicated vertices so cap normals stay flat). (center→A→B) faces −X, so reverse for the front cap. */
function addRingCap(pos: number[], idx: number[], ring: THREE.Vector3[], front: boolean): void {
  let cx = 0, cy = 0, cz = 0;
  for (const p of ring) { cx += p.x; cy += p.y; cz += p.z; }
  const n = ring.length;
  const cIdx = pos.length / 3;
  pos.push(cx / n, cy / n, cz / n);
  const base = pos.length / 3;
  for (const p of ring) pos.push(p.x, p.y, p.z);
  for (let k = 0; k < n; k++) {
    const a = base + k, b = base + ((k + 1) % n);
    if (front) idx.push(cIdx, b, a); else idx.push(cIdx, a, b);
  }
}

function loftGeometry(pos: number[], indices: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function makeBodyShell(stations: BodyStation[], segs = 24): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const rings = stations.map((s) => bodyRing(s, segs));
  for (const r of rings) for (const p of r) pos.push(p.x, p.y, p.z);
  addLoft(idx, 0, segs, stations.length);
  addRingCap(pos, idx, rings[0], false);
  addRingCap(pos, idx, rings[rings.length - 1], true);
  return loftGeometry(pos, idx);
}

function makeCabinShell(stations: CabinStation[]): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const rings = stations.map((s) => cabinRing(s));
  for (const r of rings) for (const p of r) pos.push(p.x, p.y, p.z);
  addLoft(idx, 0, CABIN_SEGS, stations.length);
  addRingCap(pos, idx, rings[0], false);
  addRingCap(pos, idx, rings[rings.length - 1], true);
  return loftGeometry(pos, idx);
}

/** A partial outer skin following one angular arc of a ring family over a subset of stations. */
function makeArcSkin(stations: CabinStation[], stationIndices: number[], kStart: number, kEnd: number, offset = 1.014): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const ks: number[] = [];
  if (kStart <= kEnd) for (let k = kStart; k <= kEnd; k++) ks.push(((k % CABIN_SEGS) + CABIN_SEGS) % CABIN_SEGS);
  else for (let k = kStart; k >= kEnd; k--) ks.push(((k % CABIN_SEGS) + CABIN_SEGS) % CABIN_SEGS);
  const rings: THREE.Vector3[][] = [];
  for (const si of stationIndices) {
    const st = stations[si];
    const ring = cabinRing(st);
    const cy = (st.yBase + st.yTop) / 2;
    rings.push(ks.map((k) => {
      const p = ring[k];
      return new THREE.Vector3(p.x, cy + (p.y - cy) * offset + 0.006, p.z * offset);
    }));
  }
  for (const r of rings) for (const p of r) pos.push(p.x, p.y, p.z);
  const n = ks.length;
  for (let i = 0; i < rings.length - 1; i++) {
    for (let k = 0; k < n - 1; k++) {
      const A = i * n + k, B = i * n + k + 1, C = (i + 1) * n + k + 1, D = (i + 1) * n + k;
      idx.push(A, C, B, A, D, C);
    }
  }
  const g = loftGeometry(pos, idx);
  g.computeVertexNormals();
  return g;
}

function makeTube(points: THREE.Vector3[], radius: number, mat: THREE.Material): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, Math.max(8, points.length * 4), radius, 7, false);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

function rbox(sx: number, sy: number, sz: number, rad = 0.04, seg = 2): RoundedBoxGeometry {
  return new RoundedBoxGeometry(sx, sy, sz, seg, Math.min(rad, Math.min(sx, sy, sz) * 0.48));
}

/** Normalize a geometry for merging: non-indexed, position/normal/uv only, optional local matrix baked in. */
function prepCarPart(src: THREE.BufferGeometry, matrix?: THREE.Matrix4): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  }
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (!g.getAttribute('uv')) {
    const count = g.getAttribute('position').count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  g.morphAttributes = {};
  g.clearGroups();
  if (matrix) g.applyMatrix4(matrix);
  return g;
}

function mergeCarParts(parts: { geo: THREE.BufferGeometry; matrix?: THREE.Matrix4 }[]): THREE.BufferGeometry {
  const prepared = parts.map(({ geo, matrix }) => prepCarPart(geo, matrix));
  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) g.dispose();
  if (!merged) throw new Error('WorldDrive car part merge failed');
  merged.computeBoundingSphere();
  return merged;
}

/**
 * A modern compact hatchback/crossover built from lofted superellipse shells, a wrapped
 * glass greenhouse, contrast roof skin and pillars. Forward is +X, up is +Y, right is +Z.
 */
export function buildCarModel(paintIdx: number, opts: { plateText?: string; headlights?: boolean } = {}): BuiltCar {
  const p = CAR_PAINTS[((paintIdx % CAR_PAINTS.length) + CAR_PAINTS.length) % CAR_PAINTS.length];
  const root = new THREE.Group();
  root.name = 'worlddrive-car';
  const chassis = new THREE.Group();
  root.add(chassis);
  // Static chassis parts are staged here and merged by material once complete.
  const staging = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: p.main, metalness: 0.52, roughness: 0.27, clearcoat: 1.0, clearcoatRoughness: 0.035,
    envMapIntensity: 1.35, ior: 1.5,
  });
  const roofMat = new THREE.MeshPhysicalMaterial({
    color: p.roof, metalness: 0.24, roughness: 0.36, clearcoat: 0.85, clearcoatRoughness: 0.06,
    envMapIntensity: 1.0,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#0a1017', metalness: 0.82, roughness: 0.045, clearcoat: 1.0, clearcoatRoughness: 0.025,
    envMapIntensity: 1.95, ior: 1.5,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#15181b', roughness: 0.62, metalness: 0.22 });
  const claddingMat = new THREE.MeshStandardMaterial({ color: '#22262a', roughness: 0.82, metalness: 0.08 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: '#c9ced2', roughness: 0.18, metalness: 1.0 });
  const tireMat = new THREE.MeshStandardMaterial({ color: '#0d0f11', roughness: 0.9, metalness: 0.02 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#b7bdc3', roughness: 0.24, metalness: 0.92 });
  const rimDarkMat = new THREE.MeshStandardMaterial({ color: '#2b3035', roughness: 0.4, metalness: 0.72 });
  const headMat = new THREE.MeshStandardMaterial({
    color: '#fff5dc', emissive: '#ffe8b8', emissiveIntensity: 1.1, roughness: 0.16, metalness: 0.05,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: '#6e0d10', emissive: '#ff2f24', emissiveIntensity: 1.4, roughness: 0.25, metalness: 0.1,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: p.stripe, roughness: 0.32, metalness: 0.25, transparent: p.stripeAlpha < 1, opacity: p.stripeAlpha,
  });

  /* ------------------------------- Lower body shell ------------------------------- */
  const bodyStations: BodyStation[] = [
    { x: -2.17, yBot: 0.45, yTop: 0.80, hw: 0.76, pz: 0.7, py: 0.7 },
    { x: -2.12, yBot: 0.33, yTop: 0.92, hw: 0.865, pz: 0.62, py: 0.62 },
    { x: -2.02, yBot: 0.255, yTop: 0.975, hw: 0.905, pz: 0.58, py: 0.58 },
    { x: -1.6, yBot: 0.23, yTop: 1.0, hw: 0.922, pz: 0.56, py: 0.56 },
    { x: -0.85, yBot: 0.22, yTop: 1.012, hw: 0.93, pz: 0.56, py: 0.56 },
    { x: 0.0, yBot: 0.22, yTop: 1.018, hw: 0.93, pz: 0.56, py: 0.56 },
    { x: 0.72, yBot: 0.22, yTop: 1.01, hw: 0.93, pz: 0.56, py: 0.56 },
    { x: 1.18, yBot: 0.225, yTop: 0.99, hw: 0.924, pz: 0.56, py: 0.58 },
    { x: 1.72, yBot: 0.245, yTop: 0.94, hw: 0.905, pz: 0.58, py: 0.6 },
    { x: 2.0, yBot: 0.295, yTop: 0.865, hw: 0.865, pz: 0.62, py: 0.64 },
    { x: 2.12, yBot: 0.36, yTop: 0.79, hw: 0.79, pz: 0.68, py: 0.68 },
    { x: 2.175, yBot: 0.45, yTop: 0.70, hw: 0.67, pz: 0.74, py: 0.72 },
  ];
  const body = new THREE.Mesh(makeBodyShell(bodyStations, 28), bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;
  staging.add(body);

  /* ------------------------------- Greenhouse ------------------------------- */
  const cabinStations: CabinStation[] = [
    { x: -1.86, yBase: 0.94, yTop: 1.005, hb: 0.74, ht: 0.70 },
    { x: -1.72, yBase: 0.965, yTop: 1.115, hb: 0.79, ht: 0.675 },
    { x: -1.52, yBase: 0.985, yTop: 1.325, hb: 0.812, ht: 0.652 },
    { x: -1.28, yBase: 0.995, yTop: 1.455, hb: 0.82, ht: 0.632 },
    { x: -0.92, yBase: 1.0, yTop: 1.525, hb: 0.826, ht: 0.622 },
    { x: -0.45, yBase: 1.0, yTop: 1.55, hb: 0.828, ht: 0.62 },
    { x: 0.02, yBase: 1.0, yTop: 1.545, hb: 0.826, ht: 0.626 },
    { x: 0.32, yBase: 0.998, yTop: 1.49, hb: 0.818, ht: 0.645 },
    { x: 0.58, yBase: 0.995, yTop: 1.31, hb: 0.81, ht: 0.676 },
    { x: 0.78, yBase: 0.985, yTop: 1.1, hb: 0.795, ht: 0.712 },
    { x: 0.9, yBase: 0.972, yTop: 0.998, hb: 0.77, ht: 0.73 },
  ];
  const glassShell = new THREE.Mesh(makeCabinShell(cabinStations), glassMat);
  glassShell.castShadow = true;
  staging.add(glassShell);

  // Contrast roof skin wrapping the full top arc of the greenhouse.
  const roofCenters = [1, 2, 3, 4, 5, 6, 7];
  const roofSkin = new THREE.Mesh(makeArcSkin(cabinStations, roofCenters, 3, 9, 1.024), roofMat);
  roofSkin.castShadow = true;
  staging.add(roofSkin);

  // Thick rear C-pillars / quarter panels (body colour) wrapping the rear corners of the greenhouse.
  const cStations = [1, 2, 3];
  const cRight = new THREE.Mesh(makeArcSkin(cabinStations, cStations, 18, 30, 1.021), bodyMat);
  const cLeft = new THREE.Mesh(makeArcSkin(cabinStations, cStations, 6, 18, 1.021), bodyMat);
  cRight.castShadow = true; cLeft.castShadow = true;
  staging.add(cRight, cLeft);

  // B-pillars (gloss black) — narrow bands between front and rear side windows.
  const stationAt = (x: number): CabinStation => {
    for (let i = 0; i < cabinStations.length - 1; i++) {
      const a = cabinStations[i], b = cabinStations[i + 1];
      if (x >= a.x && x <= b.x) {
        const t = (x - a.x) / (b.x - a.x);
        return { x, yBase: a.yBase + (b.yBase - a.yBase) * t, yTop: a.yTop + (b.yTop - a.yTop) * t, hb: a.hb + (b.hb - a.hb) * t, ht: a.ht + (b.ht - a.ht) * t };
      }
    }
    return cabinStations[cabinStations.length - 1];
  };
  const bStations = [stationAt(-0.44), stationAt(-0.35), stationAt(-0.26)];
  const bRight = new THREE.Mesh(makeArcSkin(bStations, [0, 1, 2], 21, 27, 1.027), trimMat);
  const bLeft = new THREE.Mesh(makeArcSkin(bStations, [0, 1, 2], 9, 15, 1.027), trimMat);
  staging.add(bRight, bLeft);

  // Slim A-pillars following the windscreen edge from roof front down to the belt.
  const aPillarPts = (side: 1 | -1) => {
    const idxs = [7, 8, 9, 10];
    const ks = side === 1 ? 3 : 9;
    const pts: THREE.Vector3[] = [];
    for (const si of idxs) {
      const st = cabinStations[si];
      const ring = cabinRing(st);
      const cy = (st.yBase + st.yTop) / 2;
      const q = ring[ks];
      pts.push(new THREE.Vector3(q.x - 0.015, cy + (q.y - cy) * 1.035 + 0.004, q.z * 1.035));
    }
    // extend slightly down to the body shoulder
    const last = pts[pts.length - 1];
    pts.push(new THREE.Vector3(last.x + 0.05, last.y - 0.05, last.z * 0.995));
    return pts;
  };
  staging.add(makeTube(aPillarPts(1), 0.042, bodyMat));
  staging.add(makeTube(aPillarPts(-1), 0.042, bodyMat));

  // Subtle roof-edge spoiler lip blending the roof skin into the hatch glass.
  {
    const spoiler = new THREE.Mesh(rbox(0.16, 0.036, 1.18, 0.018), roofMat);
    spoiler.position.set(-1.56, 1.235, 0);
    spoiler.rotation.z = 0.78;
    spoiler.castShadow = true;
    staging.add(spoiler);
  }

  /* ------------------------------- Contrast stripes ------------------------------- */
  const hoodStripe = (side: 1 | -1) => {
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.018, 0.105), stripeMat);
    st.position.set(1.48, 1.03, side * 0.155);
    st.rotation.z = -0.155;
    staging.add(st);
  };
  hoodStripe(1); hoodStripe(-1);
  for (const side of [1, -1]) {
    const rs = new THREE.Mesh(rbox(0.92, 0.014, 0.105, 0.006, 1), stripeMat);
    rs.position.set(-0.62, 1.585, side * 0.15);
    rs.rotation.z = 0.012;
    staging.add(rs);
  }

  /* ------------------------------- Cladding, bumpers, grille ------------------------------- */
  // Lower sill / rocker cladding along both flanks.
  for (const side of [1, -1]) {
    const skirt = new THREE.Mesh(rbox(2.62, 0.14, 1.0, 0.05), claddingMat);
    skirt.scale.set(1, 1, 0.09);
    skirt.position.set(0, 0.265, side * 0.905);
    staging.add(skirt);
    // Wheel-arch flares (upper half rings) sitting just proud of the body side.
    for (const wx of [1.375, -1.375]) {
      const arch = new THREE.Mesh(new THREE.RingGeometry(0.402, 0.505, 22, 1, 0.06, Math.PI - 0.12), claddingMat);
      arch.position.set(wx, 0.365, side * 0.932);
      (arch.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      staging.add(arch);
    }
    // Gloss black lower door trim strip.
    const belt = new THREE.Mesh(rbox(2.25, 0.035, 0.02, 0.008, 1), trimMat);
    belt.position.set(-0.22, 0.935, side * 0.936);
    staging.add(belt);
    // Door handles + fine panel shut lines.
    for (const hx of [0.2, -0.74]) {
      const handle = new THREE.Mesh(rbox(0.17, 0.032, 0.026, 0.012, 1), chromeMat);
      handle.position.set(hx, 0.885, side * 0.94);
      staging.add(handle);
    }
    for (const sx of [0.64, -0.3, -1.08]) {
      const seam = new THREE.Mesh(rbox(0.012, 0.56, 0.008, 0.004, 1), trimMat);
      seam.position.set(sx, 0.62, side * 0.933);
      staging.add(seam);
    }
    // Mirrors: body-coloured cap on a dark stalk.
    const mirrorCap = new THREE.Mesh(rbox(0.19, 0.095, 0.125, 0.045), bodyMat);
    mirrorCap.position.set(0.63, 1.055, side * 1.005);
    staging.add(mirrorCap);
    const mirrorBase = new THREE.Mesh(rbox(0.07, 0.045, 0.12, 0.02), trimMat);
    mirrorBase.position.set(0.66, 1.022, side * 0.94);
    staging.add(mirrorBase);
    const mirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.135, 0.07), glassMat);
    mirrorGlass.position.set(0.565, 1.06, side * 1.008);
    mirrorGlass.rotation.y = -Math.PI / 2 * side;
    staging.add(mirrorGlass);
  }

  // Front lower intake / grille & bumper details.
  {
    // Wide dark lower bumper band wrapping the nose, with a recessed intake and chrome slat.
    const noseBand = new THREE.Mesh(rbox(0.13, 0.2, 1.24, 0.06), claddingMat);
    noseBand.position.set(2.105, 0.45, 0);
    staging.add(noseBand);
    const intake = new THREE.Mesh(rbox(0.06, 0.17, 0.94, 0.035), trimMat);
    intake.position.set(2.165, 0.525, 0);
    staging.add(intake);
    const slat = new THREE.Mesh(rbox(0.03, 0.022, 0.84, 0.008, 1), chromeMat);
    slat.position.set(2.195, 0.525, 0);
    staging.add(slat);
    // Front number plate recess under the intake.
    const fr = new THREE.Mesh(rbox(0.03, 0.085, 0.46, 0.012, 1), trimMat);
    fr.position.set(2.185, 0.41, 0);
    staging.add(fr);
    const splitter = new THREE.Mesh(rbox(0.28, 0.06, 1.5, 0.035), claddingMat);
    splitter.position.set(2.04, 0.315, 0);
    staging.add(splitter);
    // Side air curtains.
    for (const side of [1, -1]) {
      const air = new THREE.Mesh(rbox(0.08, 0.18, 0.2, 0.04), trimMat);
      air.position.set(2.06, 0.47, side * 0.66);
      air.rotation.y = side * 0.25;
      staging.add(air);
    }
    const badge = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), chromeMat);
    badge.scale.set(0.35, 1, 0.85);
    badge.position.set(1.82, 0.665, 0);
    badge.rotation.y = Math.PI / 2;
    staging.add(badge);
  }
  // Rear bumper cladding + diffuser.
  {
    const rearLower = new THREE.Mesh(rbox(0.22, 0.26, 1.55, 0.09), claddingMat);
    rearLower.position.set(-2.06, 0.39, 0);
    staging.add(rearLower);
    const diffuser = new THREE.Mesh(rbox(0.16, 0.115, 1.22, 0.05), trimMat);
    diffuser.position.set(-2.135, 0.345, 0);
    staging.add(diffuser);
    for (const side of [-0.42, 0.42]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 12), chromeMat);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(-2.17, 0.34, side);
      staging.add(pipe);
    }
  }

  /* ------------------------------- Lights ------------------------------- */
  // Headlights: slim wraparound LED units in dark housings.
  for (const side of [1, -1]) {
    const housing = new THREE.Mesh(rbox(0.22, 0.15, 0.45, 0.055), trimMat);
    housing.position.set(2.055, 0.72, side * 0.55);
    housing.rotation.y = side * 0.3;
    staging.add(housing);
    const lamp = new THREE.Mesh(rbox(0.18, 0.085, 0.38, 0.035), headMat);
    lamp.position.set(2.105, 0.73, side * 0.56);
    lamp.rotation.y = side * 0.3;
    staging.add(lamp);
    // thin daytime running light blade
    const drl = new THREE.Mesh(rbox(0.06, 0.024, 0.32, 0.01, 1), headMat);
    drl.position.set(2.102, 0.678, side * 0.575);
    drl.rotation.y = side * 0.3;
    staging.add(drl);
  }
  // Tail lamps: corner wraparound blocks + a slim connecting light bar.
  for (const side of [1, -1]) {
    const tail = new THREE.Mesh(rbox(0.12, 0.115, 0.3, 0.035), tailMat);
    tail.position.set(-2.075, 0.875, side * 0.62);
    tail.rotation.y = -side * 0.82;
    staging.add(tail);
    const tailVert = new THREE.Mesh(rbox(0.075, 0.19, 0.075, 0.025), tailMat);
    tailVert.position.set(-2.125, 0.82, side * 0.735);
    tailVert.rotation.y = -side * 0.42;
    staging.add(tailVert);
  }
  {
    const bar = new THREE.Mesh(rbox(0.04, 0.045, 1.02, 0.02), tailMat);
    bar.position.set(-2.162, 0.895, 0);
    staging.add(bar);
    const rearGlassWiper = new THREE.Mesh(rbox(0.06, 0.025, 0.44, 0.01, 1), trimMat);
    rearGlassWiper.position.set(-1.70, 1.13, -0.08);
    rearGlassWiper.rotation.y = 0.12;
    staging.add(rearGlassWiper);
  }

  /* ------------------------------- Plates & badge ------------------------------- */
  const plateMat = new THREE.MeshBasicMaterial({ map: makePlateTexture(opts.plateText || 'WD 3D', p.main), toneMapped: false });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.187), plateMat);
  plate.rotation.y = -Math.PI / 2;
  plate.position.set(-2.186, 0.66, 0);
  chassis.add(plate);

  /* ------------------------------- Shark-fin antenna ------------------------------- */
  {
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 4), trimMat);
    fin.scale.set(1.7, 1, 0.32);
    fin.rotation.z = -0.55;
    fin.position.set(-1.12, 1.585, 0);
    staging.add(fin);
  }

  /* ------------------------------- Merge static chassis parts ------------------------------- */
  // Batch the static chassis parts by material: the individual meshes collapse into a handful
  // of draw calls with identical geometry, transforms, materials and shadow flags.
  {
    const byMat = new Map<THREE.Material, THREE.Mesh[]>();
    for (const child of staging.children) {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) continue;
      mesh.updateMatrix();
      const mat = mesh.material as THREE.Material;
      const list = byMat.get(mat);
      if (list) list.push(mesh);
      else byMat.set(mat, [mesh]);
    }
    for (const [mat, meshes] of byMat) {
      const geo = mergeCarParts(meshes.map((m) => ({ geo: m.geometry, matrix: m.matrix })));
      const merged = new THREE.Mesh(geo, mat);
      merged.castShadow = meshes.some((m) => m.castShadow);
      merged.receiveShadow = meshes.some((m) => m.receiveShadow);
      chassis.add(merged);
    }
  }

  /* ------------------------------- Wheels ------------------------------- */
  // Rounded tyre profile lathed around the axle, then turned so the axle is Z.
  const tireProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.225, -0.128), new THREE.Vector2(0.305, -0.136), new THREE.Vector2(0.348, -0.108),
    new THREE.Vector2(0.36, -0.05), new THREE.Vector2(0.36, 0.05), new THREE.Vector2(0.348, 0.108),
    new THREE.Vector2(0.305, 0.136), new THREE.Vector2(0.225, 0.128),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 36);
  tireGeo.rotateX(Math.PI / 2);
  const rimBarrelGeo = new THREE.CylinderGeometry(0.243, 0.243, 0.262, 30, 1, true).rotateX(Math.PI / 2);
  const rimLipGeo = new THREE.TorusGeometry(0.243, 0.014, 8, 30);
  // torus already lies in the XY plane around Z, side faces at ±0.13.
  const rimDiscGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.24, 18).rotateX(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.38, 0.06, 0.265);
  const spokeGeo2 = new THREE.BoxGeometry(0.275, 0.045, 0.267);
  const hubCapGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.268, 16).rotateX(Math.PI / 2);
  const brakeDiscGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.03, 24).rotateX(Math.PI / 2);

  // One wheel merged by material (tire / bright alloy / dark rim parts), shared across all four wheels.
  const wheelTireGeo = prepCarPart(tireGeo);
  const rimParts: { geo: THREE.BufferGeometry; matrix?: THREE.Matrix4 }[] = [];
  for (const zSide of [-1, 1]) {
    rimParts.push({ geo: rimLipGeo, matrix: new THREE.Matrix4().makeTranslation(0, 0, zSide * 0.118) });
  }
  rimParts.push({ geo: rimDiscGeo });
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    rimParts.push({ geo: spokeGeo, matrix: new THREE.Matrix4().makeRotationZ(a) });
    for (const off of [-0.095, 0.095]) {
      rimParts.push({ geo: spokeGeo2, matrix: new THREE.Matrix4().makeRotationZ(a + off) });
    }
  }
  const wheelRimGeo = mergeCarParts(rimParts);
  const wheelDarkGeo = mergeCarParts([
    { geo: rimBarrelGeo },
    { geo: hubCapGeo }, // former trimMat hubcap folded into the dark rim mesh
    { geo: brakeDiscGeo, matrix: new THREE.Matrix4().makeTranslation(0, 0, 0.05) },
  ]);

  const wheels: CarWheel[] = [];
  const wheelPositions: [number, number][] = [[1.375, 0.79], [1.375, -0.79], [-1.375, 0.79], [-1.375, -0.79]];
  for (const [wx, wz] of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, 0.36, wz);
    const spin = new THREE.Group();
    pivot.add(spin);
    const tire = new THREE.Mesh(wheelTireGeo, tireMat);
    tire.castShadow = true;
    tire.receiveShadow = true;
    spin.add(tire);
    spin.add(new THREE.Mesh(wheelRimGeo, rimMat));
    spin.add(new THREE.Mesh(wheelDarkGeo, rimDarkMat));
    chassis.add(pivot);
    wheels.push({ spin, pivot });
  }

  /* ------------------------------- Soft contact shadow ------------------------------- */
  if (!blobShadowTex) blobShadowTex = makeBlobShadowTexture();
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(5.5, 2.8),
    new THREE.MeshBasicMaterial({ map: blobShadowTex, transparent: true, opacity: 0.58, depthWrite: false, toneMapped: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(-0.04, 0.012, 0.05);
  shadow.renderOrder = 2;
  root.add(shadow);

  /* ------------------------------- Headlights ------------------------------- */
  let headLight: THREE.SpotLight | null = null;
  if (opts.headlights) {
    headLight = new THREE.SpotLight(0xffe6b5, 0, 68, 0.56, 0.68, 1.22);
    headLight.position.set(2.0, 0.78, 0);
    headLight.target.position.set(28, -0.5, 0);
    root.add(headLight);
    root.add(headLight.target);
  }

  return { root, chassis, wheels, tailMat, headMat, headLight, bodyMat, stripeMat, roofMat, shadow };
}

/* ------------------------------------------------------------------ *
 *  Ambient traffic vehicles: four recognisable silhouettes built     *
 *  with the same lofted-shell technique as the hero car.             *
 * ------------------------------------------------------------------ */

export interface TrafficVariantGeo {
  body: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  dark: THREE.BufferGeometry;
  wheels: THREE.BufferGeometry;
  rims: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
  length: number;
  height: number;
}

interface TrafficSpec {
  body: BodyStation[];
  cabin: CabinStation[];
  roofIdx: number[];
  cIdx: number[];
  wheelX: number;
  wheelZ: number;
  wheelR: number;
  width: number;
  headX: number; headY: number; headZ: number;
  tailX: number; tailY: number; tailZ: number;
  mirrorX: number; mirrorY: number; mirrorZ: number;
  skirts: [number, number, number];
  taxiSign?: boolean;
}

const TRAFFIC_SPECS: TrafficSpec[] = [
  { // 0 — compact hatchback
    body: [
      { x: -2.08, yBot: 0.43, yTop: 0.8, hw: 0.71 }, { x: -2.02, yBot: 0.33, yTop: 0.9, hw: 0.82 },
      { x: -1.94, yBot: 0.26, yTop: 0.945, hw: 0.855 }, { x: -1.5, yBot: 0.23, yTop: 0.965, hw: 0.87 },
      { x: -0.7, yBot: 0.23, yTop: 0.975, hw: 0.875 }, { x: 0, yBot: 0.23, yTop: 0.975, hw: 0.875 },
      { x: 0.68, yBot: 0.23, yTop: 0.965, hw: 0.87 }, { x: 1.15, yBot: 0.24, yTop: 0.94, hw: 0.86 },
      { x: 1.68, yBot: 0.27, yTop: 0.89, hw: 0.84 }, { x: 1.95, yBot: 0.33, yTop: 0.82, hw: 0.78 },
      { x: 2.05, yBot: 0.42, yTop: 0.72, hw: 0.66 }, { x: 2.08, yBot: 0.48, yTop: 0.63, hw: 0.58 },
    ],
    cabin: [
      { x: -1.8, yBase: 0.91, yTop: 1.0, hb: 0.71, ht: 0.67 }, { x: -1.66, yBase: 0.93, yTop: 1.15, hb: 0.76, ht: 0.65 },
      { x: -1.45, yBase: 0.945, yTop: 1.34, hb: 0.775, ht: 0.62 }, { x: -1.1, yBase: 0.955, yTop: 1.46, hb: 0.78, ht: 0.60 },
      { x: -0.4, yBase: 0.96, yTop: 1.5, hb: 0.78, ht: 0.59 }, { x: 0.12, yBase: 0.96, yTop: 1.485, hb: 0.775, ht: 0.60 },
      { x: 0.52, yBase: 0.95, yTop: 1.28, hb: 0.765, ht: 0.635 }, { x: 0.8, yBase: 0.94, yTop: 0.99, hb: 0.735, ht: 0.68 },
    ],
    roofIdx: [1, 2, 3, 4, 5, 6, 7], cIdx: [1, 2, 3], wheelX: 1.335, wheelZ: 0.79, wheelR: 0.335, width: 0.875,
    headX: 2.0, headY: 0.735, headZ: 0.5, tailX: -2.033, tailY: 0.86, tailZ: 0.6,
    mirrorX: 0.6, mirrorY: 1.01, mirrorZ: 0.805, skirts: [2.15, 0.27, 0.865],
  },
  { // 1 — saloon
    body: [
      { x: -2.33, yBot: 0.45, yTop: 0.86, hw: 0.7 }, { x: -2.27, yBot: 0.34, yTop: 0.94, hw: 0.8 },
      { x: -2.16, yBot: 0.27, yTop: 0.975, hw: 0.86 }, { x: -1.7, yBot: 0.24, yTop: 0.99, hw: 0.88 },
      { x: -0.7, yBot: 0.23, yTop: 0.995, hw: 0.89 }, { x: 0, yBot: 0.23, yTop: 0.995, hw: 0.89 },
      { x: 0.72, yBot: 0.23, yTop: 0.985, hw: 0.89 }, { x: 1.2, yBot: 0.24, yTop: 0.955, hw: 0.875 },
      { x: 1.75, yBot: 0.27, yTop: 0.91, hw: 0.85 }, { x: 2.05, yBot: 0.33, yTop: 0.84, hw: 0.8 },
      { x: 2.2, yBot: 0.42, yTop: 0.74, hw: 0.68 }, { x: 2.26, yBot: 0.48, yTop: 0.64, hw: 0.58 },
    ],
    cabin: [
      { x: -1.55, yBase: 0.96, yTop: 0.99, hb: 0.7, ht: 0.66 }, { x: -1.32, yBase: 0.97, yTop: 1.12, hb: 0.77, ht: 0.63 },
      { x: -0.95, yBase: 0.975, yTop: 1.33, hb: 0.79, ht: 0.60 }, { x: -0.25, yBase: 0.98, yTop: 1.44, hb: 0.795, ht: 0.585 },
      { x: 0.3, yBase: 0.98, yTop: 1.43, hb: 0.79, ht: 0.59 }, { x: 0.7, yBase: 0.975, yTop: 1.25, hb: 0.78, ht: 0.62 },
      { x: 1.02, yBase: 0.965, yTop: 0.975, hb: 0.74, ht: 0.69 },
    ],
    roofIdx: [1, 2, 3, 4, 5, 6], cIdx: [0, 1, 2], wheelX: 1.45, wheelZ: 0.8, wheelR: 0.335, width: 0.89,
    headX: 2.185, headY: 0.75, headZ: 0.52, tailX: -2.275, tailY: 0.9, tailZ: 0.58,
    mirrorX: 0.78, mirrorY: 1.03, mirrorZ: 0.82, skirts: [2.4, 0.27, 0.88],
  },
  { // 2 — crossover SUV
    body: [
      { x: -2.28, yBot: 0.52, yTop: 0.95, hw: 0.72 }, { x: -2.22, yBot: 0.4, yTop: 1.05, hw: 0.83 },
      { x: -2.12, yBot: 0.32, yTop: 1.085, hw: 0.9 }, { x: -1.7, yBot: 0.29, yTop: 1.1, hw: 0.92 },
      { x: -0.7, yBot: 0.28, yTop: 1.105, hw: 0.93 }, { x: 0, yBot: 0.28, yTop: 1.105, hw: 0.93 },
      { x: 0.72, yBot: 0.28, yTop: 1.09, hw: 0.93 }, { x: 1.2, yBot: 0.29, yTop: 1.06, hw: 0.915 },
      { x: 1.75, yBot: 0.32, yTop: 1.01, hw: 0.89 }, { x: 2.05, yBot: 0.38, yTop: 0.93, hw: 0.84 },
      { x: 2.2, yBot: 0.47, yTop: 0.82, hw: 0.7 }, { x: 2.26, yBot: 0.54, yTop: 0.7, hw: 0.6 },
    ],
    cabin: [
      { x: -1.95, yBase: 1.03, yTop: 1.1, hb: 0.76, ht: 0.72 }, { x: -1.82, yBase: 1.05, yTop: 1.3, hb: 0.82, ht: 0.7 },
      { x: -1.62, yBase: 1.07, yTop: 1.54, hb: 0.835, ht: 0.67 }, { x: -1.25, yBase: 1.08, yTop: 1.68, hb: 0.84, ht: 0.65 },
      { x: -0.5, yBase: 1.085, yTop: 1.73, hb: 0.84, ht: 0.64 }, { x: 0.12, yBase: 1.085, yTop: 1.7, hb: 0.835, ht: 0.65 },
      { x: 0.52, yBase: 1.08, yTop: 1.46, hb: 0.825, ht: 0.685 }, { x: 0.82, yBase: 1.065, yTop: 1.1, hb: 0.79, ht: 0.73 },
    ],
    roofIdx: [1, 2, 3, 4, 5, 6, 7], cIdx: [1, 2, 3], wheelX: 1.4, wheelZ: 0.84, wheelR: 0.38, width: 0.93,
    headX: 2.15, headY: 0.87, headZ: 0.55, tailX: -2.225, tailY: 1.02, tailZ: 0.62,
    mirrorX: 0.62, mirrorY: 1.14, mirrorZ: 0.85, skirts: [2.35, 0.32, 0.92],
  },
  { // 3 — city van / taxi
    body: [
      { x: -2.42, yBot: 0.5, yTop: 0.98, hw: 0.74 }, { x: -2.36, yBot: 0.38, yTop: 1.1, hw: 0.86 },
      { x: -2.26, yBot: 0.3, yTop: 1.15, hw: 0.93 }, { x: -1.8, yBot: 0.27, yTop: 1.17, hw: 0.95 },
      { x: -0.8, yBot: 0.26, yTop: 1.17, hw: 0.955 }, { x: 0, yBot: 0.26, yTop: 1.16, hw: 0.95 },
      { x: 0.9, yBot: 0.26, yTop: 1.13, hw: 0.95 }, { x: 1.45, yBot: 0.27, yTop: 1.08, hw: 0.93 },
      { x: 1.95, yBot: 0.3, yTop: 1.0, hw: 0.9 }, { x: 2.23, yBot: 0.37, yTop: 0.9, hw: 0.84 },
      { x: 2.36, yBot: 0.46, yTop: 0.8, hw: 0.72 }, { x: 2.41, yBot: 0.54, yTop: 0.68, hw: 0.62 },
    ],
    cabin: [
      { x: -2.28, yBase: 1.12, yTop: 1.24, hb: 0.82, ht: 0.78 }, { x: -2.18, yBase: 1.14, yTop: 1.56, hb: 0.88, ht: 0.78 },
      { x: -1.95, yBase: 1.15, yTop: 1.78, hb: 0.89, ht: 0.75 }, { x: -1.4, yBase: 1.16, yTop: 1.88, hb: 0.895, ht: 0.73 },
      { x: -0.3, yBase: 1.16, yTop: 1.9, hb: 0.895, ht: 0.72 }, { x: 0.5, yBase: 1.16, yTop: 1.82, hb: 0.89, ht: 0.73 },
      { x: 0.92, yBase: 1.155, yTop: 1.52, hb: 0.88, ht: 0.75 }, { x: 1.22, yBase: 1.14, yTop: 1.16, hb: 0.83, ht: 0.8 },
    ],
    roofIdx: [1, 2, 3, 4, 5, 6, 7], cIdx: [1, 2, 3], wheelX: 1.5, wheelZ: 0.85, wheelR: 0.355, width: 0.955,
    headX: 2.3, headY: 0.83, headZ: 0.58, tailX: -2.375, tailY: 1.0, tailZ: 0.66,
    mirrorX: 0.98, mirrorY: 1.23, mirrorZ: 0.88, skirts: [2.5, 0.3, 0.945], taxiSign: true,
  },
];

function prepForMerge(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.deleteAttribute('uv');
  ng.deleteAttribute('uv1');
  ng.deleteAttribute('uv2');
  return ng;
}

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepped = parts.map(prepForMerge);
  const merged = mergeGeometries(prepped, false);
  if (!merged) throw new Error('WorldDrive vehicle part merge failed');
  merged.computeBoundingSphere();
  return merged;
}

function tbox(sx: number, sy: number, sz: number, x: number, y: number, z: number, ry = 0, rz = 0, rx = 0, rad = 0.03): THREE.BufferGeometry {
  const g = new RoundedBoxGeometry(sx, sy, sz, 2, Math.min(rad, Math.min(sx, sy, sz) * 0.45));
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

export function buildTrafficVariant(kind: number): TrafficVariantGeo {
  const spec = TRAFFIC_SPECS[((kind % TRAFFIC_SPECS.length) + TRAFFIC_SPECS.length) % TRAFFIC_SPECS.length];
  const k = kind % TRAFFIC_SPECS.length;

  const bodyParts: THREE.BufferGeometry[] = [
    makeBodyShell(spec.body, 22),
    makeArcSkin(spec.cabin, spec.roofIdx, 2, 10, 1.022),
    makeArcSkin(spec.cabin, spec.cIdx, 18, 30, 1.02),
    makeArcSkin(spec.cabin, spec.cIdx, 6, 18, 1.02),
  ];
  const glassParts: THREE.BufferGeometry[] = [makeCabinShell(spec.cabin)];

  const darkParts: THREE.BufferGeometry[] = [];
  const headParts: THREE.BufferGeometry[] = [];
  const tailParts: THREE.BufferGeometry[] = [];
  const w = spec.width;
  // Lower skirts and bumpers.
  for (const side of [1, -1]) {
    darkParts.push(tbox(spec.skirts[0], 0.13, 0.075, 0, spec.skirts[1], side * spec.skirts[2], 0, 0, 0, 0.03));
    // Wheel-arch trims: a half-ring hugging each wheel opening on the body flank.
    for (const wx of [spec.wheelX, -spec.wheelX]) {
      const ring = new THREE.RingGeometry(spec.wheelR * 1.13, spec.wheelR * 1.36, 14, 1, 0.05, Math.PI - 0.1);
      ring.rotateY(side === 1 ? 0 : Math.PI);
      ring.translate(wx, spec.wheelR, side * (w + 0.004));
      darkParts.push(ring);
    }
    // Mirrors + door handle strips.
    darkParts.push(tbox(0.15, 0.085, 0.11, spec.mirrorX, spec.mirrorY, side * (spec.mirrorZ + 0.07), 0, 0, 0, 0.035));
    darkParts.push(tbox(0.58, 0.026, 0.02, spec.mirrorX - 0.45, spec.mirrorY - 0.11, side * (spec.mirrorZ + 0.1), 0, 0, 0, 0.008));
  }
  darkParts.push(tbox(0.075, 0.17, w * 1.42, spec.headX + 0.045, spec.headY - 0.24, 0, 0, 0, 0, 0.045));
  darkParts.push(tbox(0.09, 0.19, w * 1.58, spec.tailX - 0.03, spec.tailY - 0.36, 0, 0, 0, 0, 0.05));
  // Headlight & tail-lamp clusters (slim wraparound units).
  for (const side of [1, -1]) {
    headParts.push(tbox(0.11, 0.105, 0.36, spec.headX, spec.headY, side * spec.headZ, side * 0.25, 0, 0, 0.035));
    tailParts.push(tbox(0.08, 0.11, 0.38, spec.tailX, spec.tailY, side * spec.tailZ, -side * 0.26, 0, 0, 0.03));
  }
  if (spec.taxiSign) headParts.push(tbox(0.22, 0.13, 0.5, -0.25, 1.99, 0, 0, 0, 0, 0.03));

  // Wheels: four lathed tyres plus five-spoke alloys, merged into one instanced geometry.
  const wheelParts: THREE.BufferGeometry[] = [];
  const rimParts: THREE.BufferGeometry[] = [];
  const r = spec.wheelR;
  const tireW = 0.24;
  for (const wx of [spec.wheelX, -spec.wheelX]) {
    for (const wz of [spec.wheelZ, -spec.wheelZ]) {
      // Rounded tyre profile lathed around the axle.
      const prof: THREE.Vector2[] = [
        new THREE.Vector2(r * 0.6, -tireW * 0.5), new THREE.Vector2(r * 0.86, -tireW * 0.54),
        new THREE.Vector2(r * 0.98, -tireW * 0.42), new THREE.Vector2(r, -tireW * 0.18),
        new THREE.Vector2(r, tireW * 0.18), new THREE.Vector2(r * 0.98, tireW * 0.42),
        new THREE.Vector2(r * 0.86, tireW * 0.54), new THREE.Vector2(r * 0.6, tireW * 0.5),
      ];
      const tire = new THREE.LatheGeometry(prof, 18).rotateX(Math.PI / 2);
      tire.translate(wx, r, wz);
      wheelParts.push(tire);
      const barrel = new THREE.CylinderGeometry(r * 0.6, r * 0.6, tireW + 0.018, 16).rotateX(Math.PI / 2);
      barrel.translate(wx, r, wz);
      rimParts.push(barrel);
      const hub = new THREE.CylinderGeometry(r * 0.19, r * 0.19, tireW + 0.03, 12).rotateX(Math.PI / 2);
      hub.translate(wx, r, wz);
      rimParts.push(hub);
      for (let s = 0; s < 5; s++) {
        const spoke = new THREE.BoxGeometry(r * 1.06, r * 0.14, tireW + 0.036);
        spoke.rotateZ((s / 5) * Math.PI * 2);
        spoke.translate(wx, r, wz);
        rimParts.push(spoke);
      }
    }
  }

  const xs = spec.body.map((s) => s.x);
  const length = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...spec.cabin.map((c) => c.yTop));
  void k;
  return {
    body: mergeParts(bodyParts),
    glass: mergeParts(glassParts),
    dark: mergeParts(darkParts),
    wheels: mergeParts(wheelParts),
    rims: mergeParts(rimParts),
    head: mergeParts(headParts),
    tail: mergeParts(tailParts),
    length, height,
  };
}

/** Update the car's animated pose from game physics. Used by the main renderer. */
export function animateCarModel(
  car: BuiltCar,
  s: {
    x: number; y: number; heading: number; vf: number; vr: number; steerAngle: number;
    throttle: number; brake: number; handbrake: boolean; offRoad: boolean; drift: number; time: number;
  },
  dt: number,
  wheelSpin: { value: number },
): void {
  car.root.position.set(s.x, 0.0, s.y);
  car.root.rotation.y = -s.heading;

  const speedF = Math.min(1, Math.abs(s.vf) / 30);
  const latG = s.vf * s.vf * Math.tan(s.steerAngle) / 2.68;
  const roll = Math.max(-0.075, Math.min(0.075, -latG * 0.0058)) + (s.drift > 0.05 ? Math.sign(s.vr || 1) * -0.022 * s.drift : 0);
  const pitch = (s.throttle > 0.05 ? 0.014 : 0) - (s.brake > 0.05 && s.vf > 0.5 ? 0.032 : 0) + (s.vf < -0.5 && s.throttle > 0.05 ? -0.018 : 0);
  const bounce = s.offRoad ? Math.sin(s.time * 43) * 0.011 * speedF : Math.sin(s.time * 11) * 0.0025 * speedF;

  car.chassis.rotation.x += (roll - car.chassis.rotation.x) * Math.min(1, dt * 9);
  car.chassis.rotation.z += (pitch - car.chassis.rotation.z) * Math.min(1, dt * 8);
  car.chassis.position.y = bounce;
  car.chassis.position.x = s.brake > 0.05 && s.vf > 0.5 ? 0.02 : 0;

  wheelSpin.value -= (s.vf * dt) / 0.36;
  for (let i = 0; i < car.wheels.length; i++) {
    const w = car.wheels[i];
    w.spin.rotation.z = wheelSpin.value;
    if (i < 2) w.pivot.rotation.y = -s.steerAngle;
  }

  const braking = s.brake > 0.08 || (s.handbrake && Math.abs(s.vf) > 1);
  car.tailMat.emissiveIntensity = braking ? 4.8 : 1.7;
  car.headMat.emissiveIntensity = s.time > 0 ? 1.8 : 1.0;
}
