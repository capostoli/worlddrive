import * as THREE from 'three';
import {
  buildHeroGeo, buildVariantGeo, mergeBuckets,
  TRAFFIC_VARIANT_COUNT, TRAFFIC_VARIANT_INFO, type VehicleGeo,
} from './vehicleGen';

export { TRAFFIC_VARIANT_COUNT, TRAFFIC_VARIANT_INFO };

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
  /** @internal instanced wheel meshes driven by animateCarModel. */
  wheelInst?: { tire: THREE.InstancedMesh; rim: THREE.InstancedMesh; caliper: THREE.InstancedMesh; radius: number };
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

/** Bake soft underbody occlusion and four tighter contact patches into one
 * plane per vehicle style. Axles stay aligned even on long buses and vans. */
export function vehicleContact(geo: { length: number; wheel: { xf: number; xr: number; z: number; w: number } }) {
  const wheel = geo.wheel;
  const length = geo.length + 1.2, width = 2 * wheel.z + wheel.w + 1.2;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d')!;
  const img = g.createImageData(c.width, c.height);
  for (let j = 0; j < c.height; j++) {
    const z = Math.abs(((j + .5) / c.height - .5) * width);
    for (let i = 0; i < c.width; i++) {
      const x = ((i + .5) / c.width - .5) * length;
      const ax = Math.min(Math.abs(x - wheel.xf), Math.abs(x - wheel.xr));
      const tyre = Math.exp(-((ax / .29) ** 2 + ((z - wheel.z) / wheel.w) ** 2));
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
  const calAngle = 0.42;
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

/**
 * The hero car: a compact crossover hatchback generated from a parametric spec — real cut wheel arches,
 * separate bumpers and sills, a glazed greenhouse with pillars and a visible cabin, detailed lamps and
 * multi-spoke alloys. Forward is +X, up is +Y, right is +Z.
 */
export function buildCarModel(paintIdx: number, opts: { plateText?: string; headlights?: boolean } = {}): BuiltCar {
  const p = CAR_PAINTS[((paintIdx % CAR_PAINTS.length) + CAR_PAINTS.length) % CAR_PAINTS.length];
  const root = new THREE.Group();
  root.name = 'worlddrive-car';
  const chassis = new THREE.Group();
  root.add(chassis);

  const geo: VehicleGeo = buildHeroGeo();
  const g = geo.g;
  if (!flakeTex) flakeTex = makeFlakeTexture();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: p.main, metalness: 0.5, roughness: 0.3, clearcoat: 1.0, clearcoatRoughness: 0.03,
    envMapIntensity: 1.4, ior: 1.5,
    normalMap: flakeTex, normalScale: new THREE.Vector2(0.11, 0.11),
  });
  const roofMat = new THREE.MeshPhysicalMaterial({
    color: p.roof, metalness: 0.24, roughness: 0.36, clearcoat: 0.85, clearcoatRoughness: 0.06, envMapIntensity: 1.0,
  });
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
    color: p.stripe, roughness: 0.32, metalness: 0.25, transparent: p.stripeAlpha < 1, opacity: p.stripeAlpha,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: '#0d0f11', roughness: 0.9, metalness: 0.02 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.9, roughness: 0.27, envMapIntensity: 1.2 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.35, roughness: 0.42 });

  const add = (geometry: THREE.BufferGeometry, mat: THREE.Material, cast = true, receive = true, order = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.renderOrder = order;
    chassis.add(mesh);
    return mesh;
  };
  add(g.body.build({ uv: true }), bodyMat);
  add(g.roof.build({ uv: true }), roofMat);
  add(mergeBuckets(g, ['trim', 'lens']).build({ color: true }), trimMat);
  add(mergeBuckets(g, ['dark', 'interior']).build({ color: true }), darkMat);
  add(mergeBuckets(g, ['head', 'sign']).build(), headMat, false, false);
  add(g.tail.build(), tailMat, false, false);
  add(g.stripe.build(), stripeMat, false, false, 1);
  add(g.glass.build(), glassMat, true, false, 3);

  /* ------------------------------- Plates ------------------------------- */
  const plateMat = new THREE.MeshBasicMaterial({ map: makePlateTexture(opts.plateText || 'WD 3D', p.main), toneMapped: false });
  {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [], nor: number[] = [];
    for (const pl of geo.plates) {
      const a = Math.PI / 2 - pl.ry, c = Math.cos(a), s = Math.sin(a);
      const hw = 0.25, hh = 0.083, base = pos.length / 3;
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
  for (const [wx, wz] of [[w.xf, w.z], [w.xf, -w.z], [w.xr, w.z], [w.xr, -w.z]]) {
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

  /* ------------------------------- Headlights ------------------------------- */
  let headLight: THREE.SpotLight | null = null;
  if (opts.headlights) {
    headLight = new THREE.SpotLight(0xffe6b5, 0, 68, 0.56, 0.68, 1.22);
    headLight.position.set(2.0, 0.72, 0);
    headLight.target.position.set(28, -0.5, 0);
    root.add(headLight);
    root.add(headLight.target);
  }

  const car: BuiltCar = { root, chassis, wheels, tailMat, headMat, headLight, bodyMat, stripeMat, roofMat, shadow, wheelInst };
  placeWheels(car);
  return car;
}

/* ------------------------------------------------------------------ *
 *  Ambient traffic vehicles: eight recognisable silhouettes built      *
 *  with the same parametric generator as the hero car.                 *
 * ------------------------------------------------------------------ */

export interface TrafficVariantGeo {
  wheel: { xf: number; xr: number; r: number; z: number; w: number };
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

const variantCache = new Map<number, TrafficVariantGeo>();

export function buildTrafficVariant(kind: number): TrafficVariantGeo {
  const k = ((Math.round(kind) % TRAFFIC_VARIANT_COUNT) + TRAFFIC_VARIANT_COUNT) % TRAFFIC_VARIANT_COUNT;
  const hit = variantCache.get(k);
  if (hit) return hit;
  const v = buildVariantGeo(k);
  const g = v.g;
  const out: TrafficVariantGeo = {
    wheel: v.wheel,
    body: mergeBuckets(g, ['body', 'roof']).build({ index: false }),
    glass: g.glass.build({ index: false }),
    dark: mergeBuckets(g, ['trim', 'dark', 'lens', 'interior', 'caliper']).build({ index: false }),
    wheels: g.tire.build({ index: false }),
    rims: g.rim.build({ index: false }),
    head: mergeBuckets(g, ['head', 'sign']).build({ index: false }),
    tail: g.tail.build({ index: false }),
    length: v.length,
    height: v.height,
  };
  variantCache.set(k, out);
  return out;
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
  car.headMat.emissiveIntensity = s.time > 0 ? 1.8 : 1.0;
}
