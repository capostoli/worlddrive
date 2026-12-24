import { ready, loadCar, dressCar } from './carGlb';
import { GARAGE, US_CARS } from './garage';
import * as THREE from 'three';
import {
  buildPlayerGeo, buildVariantGeo, mergeBuckets,
  TRAFFIC_VARIANT_COUNT, TRAFFIC_VARIANT_INFO, type VehicleGeo,
} from './vehicleGen';
import type { BodyStyle, CarSettings, GlassTint, LampColor, PaintFinish, Stance } from '../settings';

export { TRAFFIC_VARIANT_COUNT, TRAFFIC_VARIANT_INFO };

interface FinishSpec { metalness: number; roughness: number; clearcoat: number; clearcoatRoughness: number; flake: number; iridescence: number }

const FINISHES: Record<PaintFinish, FinishSpec> = {
  gloss: { metalness: 0.04, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.03, flake: 0, iridescence: 0 },
  metallic: { metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03, flake: 0.11, iridescence: 0 },
  pearl: { metalness: 0.35, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03, flake: 0.07, iridescence: 1 },
  satin: { metalness: 0.4, roughness: 0.46, clearcoat: 0.3, clearcoatRoughness: 0.42, flake: 0.05, iridescence: 0 },
  matte: { metalness: 0.08, roughness: 0.82, clearcoat: 0, clearcoatRoughness: 0.5, flake: 0, iridescence: 0 },
  chrome: { metalness: 1, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.02, flake: 0, iridescence: 0 },
};

const GLASS: Record<GlassTint, string> = { privacy: '#0a0f13', smoke: '#1f262b', bronze: '#33200f', blue: '#0c2440', green: '#0f2c22' };

export const LAMPS: Record<LampColor, { lens: string; glow: string; beam: string }> = {
  warm: { lens: '#fff5dc', glow: '#ffe8b8', beam: '#ffe3ae' },
  white: { lens: '#ffffff', glow: '#fff8ee', beam: '#fff6ea' },
  ice: { lens: '#eaf4ff', glow: '#bcdcff', beam: '#cfe4ff' },
  yellow: { lens: '#ffe98a', glow: '#ffd13a', beam: '#ffd75e' },
};

/** Collision half-length and bonnet-camera position (ahead of centre, height) of each body, in metres. */
export const BODY_SPECS: Record<BodyStyle, { half: number; eyeX: number; eyeY: number }> = {
  f150: { half: GARAGE.f150.length / 2, eyeX: 1.14, eyeY: 2.12 },
  modely: { half: GARAGE.modely.length / 2, eyeX: 0.65, eyeY: 1.78 },
  rav4: { half: GARAGE.rav4.length / 2, eyeX: 0.62, eyeY: 1.86 },
  civic: { half: GARAGE.civic.length / 2, eyeX: 0.57, eyeY: 1.58 },
  silverado: { half: GARAGE.silverado.length / 2, eyeX: 1.15, eyeY: 2.09 },
  wrangler: { half: GARAGE.wrangler.length / 2, eyeX: 0.63, eyeY: 2.03 },
  corvette: { half: GARAGE.corvette.length / 2, eyeX: 0.42, eyeY: 1.39 },
  rogue: { half: GARAGE.rogue.length / 2, eyeX: 0.63, eyeY: 1.85 },
  crossover: { half: GARAGE.crossover.length / 2, eyeX: 0.5, eyeY: 1.74 },
  hatch: { half: GARAGE.hatch.length / 2, eyeX: 0.46, eyeY: 1.7 },
  saloon: { half: GARAGE.saloon.length / 2, eyeX: 0.59, eyeY: 1.68 },
  suv: { half: GARAGE.suv.length / 2, eyeX: 0.59, eyeY: 1.98 },
  pickup: { half: GARAGE.pickup.length / 2, eyeX: 1.09, eyeY: 2.08 },
  van: { half: GARAGE.van.length / 2, eyeX: 1.34, eyeY: 2.14 },
};

/** Body height above its standard position over the wheels, in metres. */
const STANCE: Record<Stance, number> = { low: -0.045, standard: 0, raised: 0.075 };

export interface CarWheel {
  spin: THREE.Group;
  pivot: THREE.Group;
}

export interface BuiltCar {
  root: THREE.Group;
  chassis: THREE.Group;
  /** Everything above the wheels: moves up and down with the chosen stance. */
  shell: THREE.Group;
  wheels: CarWheel[];
  tailMat: THREE.MeshStandardMaterial;
  fromGlb: boolean;
  amberMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  headLight: THREE.SpotLight | null;
  bodyMat: THREE.MeshPhysicalMaterial;
  stripeMat: THREE.MeshStandardMaterial;
  roofMat: THREE.MeshPhysicalMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  rimMat: THREE.MeshStandardMaterial;
  caliperMat: THREE.MeshStandardMaterial;
  plateMat: THREE.MeshBasicMaterial;
  plateKey: string;
  floridaPlate: boolean;
  shadow: THREE.Mesh;
  glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  length: number;
  height: number;
  /** @internal instanced wheel meshes driven by animateCarModel. */
  wheelInst?: { tire: THREE.InstancedMesh; rim: THREE.InstancedMesh; caliper: THREE.InstancedMesh; factory: boolean; radius: number };
}

function makePlateTexture(text: string, accent: string, florida = false, us = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 384; c.height = us ? 192 : 128;
  const g = c.getContext('2d')!;
  if (us) {
    g.fillStyle = florida ? '#fbfaf4' : '#f6f2e6';
    g.fillRect(0, 0, 384, 192);
    g.strokeStyle = florida ? '#c9ccc6' : accent;
    g.lineWidth = 7; g.strokeRect(6, 6, 372, 180);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = florida ? '#1f6b3a' : '#17201d';
    g.font = '700 24px "Space Grotesk", system-ui, sans-serif';
    g.fillText(florida ? 'MYFLORIDA' : 'WORLD DRIVE', 192, 31);
    g.fillText(florida ? 'SUNSHINE STATE' : 'USA', 192, 162);
    g.font = '800 82px "Space Grotesk", system-ui, sans-serif';
    if (florida) {
      const flat = text.replace(/\s+/g, ''), half = Math.ceil(flat.length / 2);
      g.fillText(flat.slice(0, half), 89, 99, 134); g.fillText(flat.slice(half), 295, 99, 134);
      g.fillStyle = '#3d8a45'; g.beginPath(); g.ellipse(198, 72, 22, 8, -.35, 0, 7); g.fill();
      for (const x of [180, 204]) { g.fillStyle = '#f08a24'; g.beginPath(); g.arc(x, 99, 17, 0, 7); g.fill(); }
    } else g.fillText(text, 192, 99, 340);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    return map;
  }
  g.fillStyle = '#f6f2e6';
  g.fillRect(0, 0, 384, 128);
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,255,255,0.35)'); grad.addColorStop(0.5, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = grad; g.fillRect(0, 0, 384, 128);
  g.strokeStyle = '#1c2522';
  g.lineWidth = 9;
  g.strokeRect(8, 8, 368, 112);
  if (florida) {
    // White sheet, green lettering split by a pair of oranges.
    g.fillStyle = '#fbfaf4'; g.fillRect(0, 0, 384, 128);
    g.strokeStyle = '#c9ccc6'; g.lineWidth = 6; g.strokeRect(6, 6, 372, 116);
    g.fillStyle = '#1f6b3a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '700 19px "Space Grotesk", system-ui, sans-serif'; g.fillText('MYFLORIDA', 192, 23); g.fillText('SUNSHINE STATE', 192, 108);
    const flat = text.replace(/\s+/g, ''), half = Math.ceil(flat.length / 2);
    g.font = '800 58px "Space Grotesk", system-ui, sans-serif';
    g.fillText(flat.slice(0, half), 92, 67, 128); g.fillText(flat.slice(half), 292, 67, 128);
    g.fillStyle = '#3d8a45'; g.beginPath(); g.ellipse(200, 44, 24, 9, -0.35, 0, 7); g.fill();
    for (const [x, y] of [[180, 67], [205, 70]]) { g.fillStyle = '#f08a24'; g.beginPath(); g.arc(x, y, 17, 0, 7); g.fill(); g.fillStyle = 'rgba(255,220,150,0.55)'; g.beginPath(); g.arc(x - 5, y - 6, 5, 0, 7); g.fill(); }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  }
  g.fillStyle = accent;
  g.fillRect(22, 22, 30, 84);
  g.fillStyle = '#17201d';
  g.font = '800 62px "Space Grotesk", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 214, 68, 300);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Bake soft underbody occlusion and four tighter contact patches into one
 * plane per vehicle style. Axles stay aligned even on long buses and vans. */
export function vehicleContact(geo: { length: number; wheel: { xf: number; xr: number; z: number; zr?: number; w: number } }) {
  const wheel = geo.wheel;
  const length = geo.length + 1.2, width = 2 * Math.max(wheel.z, wheel.zr ?? 0) + wheel.w + 1.2;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d')!;
  const img = g.createImageData(c.width, c.height);
  for (let j = 0; j < c.height; j++) {
    const z = Math.abs(((j + .5) / c.height - .5) * width);
    for (let i = 0; i < c.width; i++) {
      const x = ((i + .5) / c.width - .5) * length;
      const ax = Math.min(Math.abs(x - wheel.xf), Math.abs(x - wheel.xr));
      const track = x < (wheel.xf + wheel.xr) / 2 ? wheel.zr ?? wheel.z : wheel.z;
      const tyre = Math.exp(-((ax / .29) ** 2 + ((z - track) / wheel.w) ** 2));
      const dx = Math.max(0, Math.abs(x) - geo.length / 2 + .55);
      const dz = Math.max(0, z - wheel.z + .22);
      const body = .66 * Math.exp(-((dx / .64) ** 2 + (dz / .49) ** 2));
      img.data[4 * (j * c.width + i) + 3] = 255 * Math.min(.94, body + .54 * tyre);
    }
  }
  g.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false });
  material.userData.ownTextures = [map];
  return { geometry: new THREE.PlaneGeometry(length, width).rotateX(-Math.PI / 2), material };
}

/** Tiny tiling normal map: metallic flake sparkle under the clear coat. */
function makeFlakeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d')!;
  const img = g.createImageData(64, 64);
  let seed = 1337;
  const rnd = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 64 * 64; i++) {
    const a = rnd() * Math.PI * 2, m = Math.sqrt(rnd()) * 0.55;
    img.data[i * 4] = Math.round(128 + Math.cos(a) * m * 127);
    img.data[i * 4 + 1] = Math.round(128 + Math.sin(a) * m * 127);
    img.data[i * 4 + 2] = 235;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  return tex;
}

let flakeTex: THREE.CanvasTexture | null = null;

const _wm = new THREE.Matrix4();
const _wr = new THREE.Matrix4();
const _wp = new THREE.Matrix4();
const _wy = new THREE.Matrix4().makeRotationY(Math.PI);

/** Wheel instance transforms: wheel i = front-right, front-left, rear-right, rear-left. */
function placeWheels(car: BuiltCar): void {
  const inst = car.wheelInst;
  if (!inst) return;
  const calAngle = inst.factory ? 0 : .42;
  for (let i = 0; i < 4; i++) {
    const w = car.wheels[i];
    const left = i % 2 === 1;
    const steer = w.pivot.rotation.y, spin = w.spin.rotation.z;
    _wp.makeRotationY(steer).setPosition(w.pivot.position);
    // rolling part: mirrored wheels use a half turn about Y so the outer face still points outward
    _wr.makeRotationZ(left ? -spin : spin);
    if (left) _wr.premultiply(_wy);
    _wm.multiplyMatrices(_wp, _wr);
    inst.tire.setMatrixAt(i, _wm);
    inst.rim.setMatrixAt(i, _wm);
    _wr.makeRotationZ(left ? Math.PI - calAngle : calAngle);
    if (left) _wr.premultiply(_wy);
    _wm.multiplyMatrices(_wp, _wr);
    inst.caliper.setMatrixAt(i, _wm);
  }
  inst.tire.instanceMatrix.needsUpdate = true;
  inst.rim.instanceMatrix.needsUpdate = true;
  inst.caliper.instanceMatrix.needsUpdate = true;
}

/** Soft rounded pool of light for the underglow. */
function makeGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d')!;
  const img = g.createImageData(128, 64);
  for (let j = 0; j < 64; j++) for (let i = 0; i < 128; i++) {
    const x = Math.abs((i + 0.5) / 64 - 1), y = Math.abs((j + 0.5) / 32 - 1);
    // Bright along the sills, fading out past the bodywork.
    const dx = Math.max(0, x - 0.6) / 0.4, dy = Math.max(0, y - 0.45) / 0.55;
    const v = Math.max(0, 1 - Math.hypot(dx, dy)) ** 1.8;
    const k = (j * 128 + i) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = 255 * v; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

/** The parts of the configuration that change geometry. Anything else is applied to the existing model. */
export function carShapeKey(s: CarSettings): string {
  return [s.body, !!ready(s.body), s.stripes, s.rims, s.wing, s.rack].join('|');
}

/** Apply colours, finish, plate, lamps and stance to a built car. Cheap enough to call on every slider step. */
export function applyCarLook(car: BuiltCar, s: CarSettings, florida = car.floridaPlate): void {
  car.floridaPlate = florida;
  const f = FINISHES[s.finish];
  const b = car.bodyMat;
  b.color.set(s.paint);
  b.metalness = f.metalness; b.roughness = f.roughness;
  b.clearcoat = f.clearcoat; b.clearcoatRoughness = f.clearcoatRoughness;
  b.normalScale.setScalar(f.flake);
  b.iridescence = f.iridescence;
  const r = car.roofMat;
  r.color.set(s.roof);
  const soft = s.finish === 'matte' || s.finish === 'satin';
  r.metalness = soft ? f.metalness : 0.24; r.roughness = soft ? f.roughness : 0.36;
  r.clearcoat = soft ? f.clearcoat : 0.85; r.clearcoatRoughness = soft ? f.clearcoatRoughness : 0.06;
  car.stripeMat.color.set(s.stripe);
  car.glassMat.color.set(GLASS[s.glass]);
  car.rimMat.color.set(s.rimColor);
  car.caliperMat.color.set(s.caliper);
  const lamp = LAMPS[s.lamps];
  car.headMat.color.set(lamp.lens); car.headMat.emissive.set(lamp.glow);
  car.headLight?.color.set(lamp.beam);
  car.glow.visible = s.glow !== '';
  if (s.glow) car.glow.material.color.set(s.glow);
  car.shell.position.y = STANCE[s.stance];
  const plateKey = `${s.plate}|${s.paint}${florida ? '|FL' : ''}`;
  if (plateKey !== car.plateKey) {
    car.plateKey = plateKey;
    car.plateMat.map?.dispose();
    car.plateMat.map = makePlateTexture(s.plate, s.paint, florida, car.fromGlb);
  }
}

export function disposeCarModel(car: BuiltCar): void {
  car.root.removeFromParent();
  const mats = new Set<THREE.Material>();
  car.root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    if (o instanceof THREE.InstancedMesh) o.dispose();
    mats.add(o.material as THREE.Material);
  });
  for (const m of mats) {
    // The flake map is shared by every car; the baked maps belong to this one.
    for (const t of (m.userData.ownTextures as THREE.Texture[] | undefined) ?? []) t.dispose();
    m.dispose();
  }
  car.plateMat.map?.dispose();
  car.headLight?.dispose();
}

/**
 * The player's car, generated from a parametric spec — real cut wheel arches, separate bumpers and sills, a glazed
 * greenhouse with pillars, detailed lamps and alloys. Forward is +X, up is +Y, right is +Z.
 */
export function buildCarModel(settings: CarSettings, opts: { headlights?: boolean } = {}): BuiltCar {
  const root = new THREE.Group();
  root.name = 'worlddrive-car';
  const chassis = new THREE.Group();
  root.add(chassis);
  const shell = new THREE.Group();
  chassis.add(shell);

  const asset = ready(settings.body);
  if (!asset && GARAGE[settings.body].glb) void loadCar(settings.body);
  const geo: VehicleGeo = asset ? dressCar(asset, settings) : buildPlayerGeo(settings);
  const g = geo.g;
  if (!flakeTex) flakeTex = makeFlakeTexture();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    envMapIntensity: 1.4, ior: 1.5, iridescenceIOR: 1.7, iridescenceThicknessMaximum: 420,
    normalMap: flakeTex, normalScale: new THREE.Vector2(0.11, 0.11),
  });
  const roofMat = new THREE.MeshPhysicalMaterial({
    envMapIntensity: 1.0,
  });
  // Short screen-space rays hit the road in hard-edged patches on large curved panels; sky reflections suffice there.
  bodyMat.userData.skyOnly = roofMat.userData.skyOnly = !!asset;
  const glassMat = new THREE.MeshPhysicalMaterial({
    // Privacy glass: opaque and depth-writing, so screen-space reflections never march through the cabin behind it.
    color: '#0a0f13', metalness: 0.0, roughness: 0.035, clearcoat: 1.0, clearcoatRoughness: 0.02,
    envMapIntensity: 1.5, ior: 1.5,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.92, roughness: 0.17, envMapIntensity: 1.25 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.06, roughness: 0.82 });
  const headMat = new THREE.MeshStandardMaterial({
    color: '#fff5dc', emissive: '#ffe8b8', emissiveIntensity: 1.1, roughness: 0.16, metalness: 0.05,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: '#6e0d10', emissive: '#ff2f24', emissiveIntensity: 1.4, roughness: 0.25, metalness: 0.1,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    roughness: 0.32, metalness: 0.25, transparent: true, opacity: 0.95,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: '#0d0f11', roughness: 0.9, metalness: 0.02 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.9, roughness: 0.27, envMapIntensity: 1.2 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.35, roughness: 0.42 });

  const add = (geometry: THREE.BufferGeometry, mat: THREE.Material, cast = true, receive = true, order = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.renderOrder = order;
    shell.add(mesh);
    return mesh;
  };
  add(g.body.build({ uv: true }), bodyMat);
  add(g.roof.build({ uv: true }), roofMat);
  add(mergeBuckets(g, ['trim', 'lens']).build({ color: true }), trimMat);
  add(mergeBuckets(g, ['dark', 'interior']).build({ color: true }), darkMat);
  add(mergeBuckets(g, ['head', 'sign']).build(), headMat, false, false);
  const amberMat = new THREE.MeshStandardMaterial({ color: '#db721a', emissive: '#ff760d', emissiveIntensity: .08 });
  if (g.amber.tris) add(g.amber.build(), amberMat, false, false);
  add(g.tail.build(), tailMat, false, false);
  if (g.stripe.p.length) add(g.stripe.build(), stripeMat, false, false, 1);
  add(g.glass.build(), glassMat, true, false, 3);

  // A transparent nameplate follows the curvature of the tailgate.
  if (geo.lettering) {
    const canvas = document.createElement('canvas');
    canvas.width = 768; canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const label = GARAGE[settings.body].badge;
    ctx.font = `${settings.body === 'saloon' ? 'italic ' : ''}bold 100px Arial, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.scale(728 / ctx.measureText(label).width, 1);
    ctx.lineWidth = 9;
    const x = ctx.measureText(label).width * 384 / 728;
    ctx.strokeStyle = '#15171b';
    ctx.strokeText(label, x, 71);
    const metal = ctx.createLinearGradient(0, 24, 0, 114);
    metal.addColorStop(0, '#ffffff'); metal.addColorStop(.46, '#ececf0');
    metal.addColorStop(.51, '#737781'); metal.addColorStop(1, '#fafafa');
    ctx.fillStyle = settings.body === 'hatch' ? '#ef232a' : metal;
    ctx.fillText(label, x, 66);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({ map, alphaTest: .36, metalness: .38, roughness: .32 });
    mat.userData.ownTextures = [map];
    const panel = new THREE.BufferGeometry();
    const uv: number[] = [], indices: number[] = [];
    const slices = geo.lettering.length / 6 - 1;
    for (let i = 0; i <= slices; i++) {
      uv.push(i / slices, 0, i / slices, 1);
      const j = 2 * i;
      if (i) indices.push(j-2, j, j-1, j-1, j, j+1);
    }
    panel.setAttribute('position', new THREE.Float32BufferAttribute(geo.lettering, 3));
    panel.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    panel.setIndex(indices);
    panel.computeVertexNormals();
    add(panel, mat, false, false);
  }

  /* ------------------------------- Plates ------------------------------- */
  const plateMat = new THREE.MeshBasicMaterial({ map: makePlateTexture(settings.plate, settings.paint, false, !!asset), toneMapped: false });
  {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [], nor: number[] = [];
    for (const pl of geo.plates) {
      const a = Math.PI / 2 - pl.ry, c = Math.cos(a), s = Math.sin(a);
      const hw = asset ? .1525 : .25, hh = asset ? .076 : .083, base = pos.length / 3;
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        pos.push(pl.x + u * hw * c, pl.y + v * hh, pl.z - u * hw * s);
        nor.push(s, 0, c);
        uv.push((u + 1) * 0.5, (v + 1) * 0.5);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    pg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    pg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    pg.setIndex(idx);
    add(pg, plateMat, false, false);
  }

  /* ------------------------------- Wheels ------------------------------- */
  // One tyre / rim / caliper geometry, drawn four times with instancing. The {spin, pivot} groups stay in the
  // scene graph as the transform carriers (they are what animateCarModel drives).
  const wheelInst = {
    tire: new THREE.InstancedMesh(g.tire.build(), tireMat, 4),
    rim: new THREE.InstancedMesh(g.rim.build({ color: true }), rimMat, 4),
    caliper: new THREE.InstancedMesh(g.caliper.build({ color: true }), caliperMat, 4),
    factory: asset?.g.rim === g.rim,
    radius: geo.wheel.r,
  };
  for (const m of [wheelInst.tire, wheelInst.rim, wheelInst.caliper]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    chassis.add(m);
  }
  wheelInst.tire.castShadow = true;
  wheelInst.tire.receiveShadow = true;
  const wheels: CarWheel[] = [];
  const w = geo.wheel;
  for (const [wx, wz] of [[w.xf, w.z], [w.xf, -w.z], [w.xr, w.zr ?? w.z], [w.xr, -(w.zr ?? w.z)]]) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, w.r, wz);
    const spin = new THREE.Group();
    pivot.add(spin);
    chassis.add(pivot);
    wheels.push({ spin, pivot });
  }

  /* ------------------------------- Soft contact shadow ------------------------------- */
  const contact = vehicleContact(geo);
  const shadow = new THREE.Mesh(contact.geometry, contact.material);
  shadow.position.y = .012;
  shadow.renderOrder = 2;
  root.add(shadow);

  /* ------------------------------- Underglow ------------------------------- */
  const glowTex = makeGlowTexture();
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(geo.length + 1.9, geo.width + 1.9).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: glowTex, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false,
      // Additive light that leaves the frame's alpha alone: the renderer keeps reflectivity in it.
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }),
  );
  glow.material.userData.ownTextures = [glowTex];
  glow.position.y = 0.022;
  glow.renderOrder = 3;
  root.add(glow);

  /* ------------------------------- Headlights ------------------------------- */
  let headLight: THREE.SpotLight | null = null;
  if (opts.headlights) {
    headLight = new THREE.SpotLight(0xffe6b5, 0, 68, 0.56, 0.68, 1.22);
    headLight.position.set(geo.length / 2 - 0.18, 0.72, 0);
    headLight.target.position.set(28, -0.5, 0);
    root.add(headLight);
    root.add(headLight.target);
  }

  const car: BuiltCar = {
    root, chassis, shell, wheels, fromGlb: !!asset, amberMat, tailMat, headMat, headLight, bodyMat, stripeMat, roofMat, glassMat, rimMat, caliperMat, plateMat,
    plateKey: `${settings.plate}|${settings.paint}`, floridaPlate: false, shadow, glow, length: geo.length, height: geo.height, wheelInst,
  };
  applyCarLook(car, settings);
  placeWheels(car);
  return car;
}

export interface TrafficVariantGeo {
  wheel: { xf: number; xr: number; r: number; z: number; zr?: number; w: number };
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

export function buildTrafficVariant(kind: number): TrafficVariantGeo {
  const k = ((Math.round(kind) % TRAFFIC_VARIANT_COUNT) + TRAFFIC_VARIANT_COUNT) % TRAFFIC_VARIANT_COUNT;
  const asset = k >= 8 ? ready(US_CARS[k - 8] + '-lod') : undefined;
  const v = asset ?? buildVariantGeo(k);
  const g = v.g;
  return {
    wheel: v.wheel,
    body: mergeBuckets(g, ['body', 'roof']).build({ index: !!asset }),
    glass: g.glass.build({ index: !!asset }),
    dark: mergeBuckets(g, ['trim', 'dark', 'lens', 'interior', 'caliper']).build({ index: !!asset, color: !!asset }),
    wheels: g.tire.build({ index: !!asset }),
    rims: g.rim.build({ index: !!asset, color: !!asset }),
    head: mergeBuckets(g, ['head', 'sign']).build({ index: !!asset }),
    tail: g.tail.build({ index: !!asset }),
    length: v.length,
    height: v.height,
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
  const latG = s.vf * s.vf * Math.tan(s.steerAngle) / 2.7;
  const roll = Math.max(-0.075, Math.min(0.075, -latG * 0.0058)) + (s.drift > 0.05 ? Math.sign(s.vr || 1) * -0.022 * s.drift : 0);
  const pitch = (s.throttle > 0.05 ? 0.014 : 0) - (s.brake > 0.05 && s.vf > 0.5 ? 0.032 : 0) + (s.vf < -0.5 && s.throttle > 0.05 ? -0.018 : 0);
  const bounce = s.offRoad ? Math.sin(s.time * 43) * 0.011 * speedF : Math.sin(s.time * 11) * 0.0025 * speedF;

  car.chassis.rotation.x += (roll - car.chassis.rotation.x) * Math.min(1, dt * 9);
  car.chassis.rotation.z += (pitch - car.chassis.rotation.z) * Math.min(1, dt * 8);
  car.chassis.position.y = bounce;
  car.chassis.position.x = s.brake > 0.05 && s.vf > 0.5 ? 0.02 : 0;

  wheelSpin.value -= (s.vf * dt) / (car.wheelInst?.radius ?? 0.345);
  for (let i = 0; i < car.wheels.length; i++) {
    const w = car.wheels[i];
    w.spin.rotation.z = wheelSpin.value;
    if (i < 2) w.pivot.rotation.y = -s.steerAngle;
  }
  placeWheels(car);

  const braking = s.brake > 0.08 || (s.handbrake && Math.abs(s.vf) > 1);
  car.tailMat.emissiveIntensity = braking ? 4.8 : 1.7;
}
