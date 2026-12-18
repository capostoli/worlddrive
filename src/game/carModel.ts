import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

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
  { name: 'Sunset Coral', main: '#F2552C', light: '#FF8662', dark: '#B83417', roof: '#FFF1DF', stripe: '#FFF4E4', stripeAlpha: 0.92 },
  { name: 'Golden Mustard', main: '#E7A521', light: '#F8C95C', dark: '#A66C0A', roof: '#2D2A26', stripe: '#FFF6E6', stripeAlpha: 0.9 },
  { name: 'Harbour Teal', main: '#1C7C74', light: '#45AA9F', dark: '#0F514C', roof: '#F4EAD9', stripe: '#F6EDDC', stripeAlpha: 0.9 },
  { name: 'Atlas Cream', main: '#EFE5D3', light: '#FFFAF0', dark: '#BBA98B', roof: '#2F3B43', stripe: '#F2552C', stripeAlpha: 0.92 },
  { name: 'Midnight Blue', main: '#26344F', light: '#465C82', dark: '#131D30', roof: '#F2E8D6', stripe: '#E9A820', stripeAlpha: 0.95 },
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
  roofMat: THREE.MeshStandardMaterial;
  shadow: THREE.Mesh;
}

function makePlateTexture(text: string, accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 192; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fbf2dc';
  g.fillRect(0, 0, 192, 64);
  g.strokeStyle = '#1b2a24';
  g.lineWidth = 5;
  g.strokeRect(5, 5, 182, 54);
  g.fillStyle = accent;
  g.fillRect(11, 11, 16, 42);
  g.fillStyle = '#1b2a24';
  g.font = '800 30px "Space Grotesk", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text.slice(0, 7), 108, 35);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeBlobShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 160;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(128, 80, 8, 128, 80, 84);
  grad.addColorStop(0, 'rgba(0,0,0,0.62)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.32)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.save();
  g.translate(128, 80);
  g.scale(1, 0.58);
  g.translate(-128, -80);
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 160);
  g.restore();
  return new THREE.CanvasTexture(c);
}

let blobShadowTex: THREE.CanvasTexture | null = null;

/**
 * A friendly toy-like 3D rally hatchback. Forward is +X, up is +Y, right is +Z.
 * The same model powers the in-game hero car and the home-page paint turntable.
 */
export function buildCarModel(paintIdx: number, opts: { plateText?: string; headlights?: boolean } = {}): BuiltCar {
  const p = CAR_PAINTS[((paintIdx % CAR_PAINTS.length) + CAR_PAINTS.length) % CAR_PAINTS.length];
  const root = new THREE.Group();
  root.name = 'worlddrive-car';
  const chassis = new THREE.Group();
  root.add(chassis);

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: p.main,
    metalness: 0.38,
    roughness: 0.32,
    clearcoat: 1,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.25,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#1b1f26', roughness: 0.72, metalness: 0.25 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#122235',
    metalness: 0.55,
    roughness: 0.06,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.6,
    transparent: true,
    opacity: 0.94,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: '#111318', roughness: 0.9, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#c9d0d6', roughness: 0.28, metalness: 0.85 });
  const headMat = new THREE.MeshStandardMaterial({
    color: '#fff2c9', emissive: '#ffe2a0', emissiveIntensity: 1.1, roughness: 0.25, metalness: 0.1,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: '#7e1214', emissive: '#ff3b2d', emissiveIntensity: 1.5, roughness: 0.3, metalness: 0.1,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: p.stripe, roughness: 0.42, metalness: 0.15, transparent: p.stripeAlpha < 1, opacity: p.stripeAlpha,
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: p.roof, roughness: 0.34, metalness: 0.3 });

  /* ------------------------------- Body shell ------------------------------- */
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-2.06, 0.38);
  bodyShape.lineTo(2.02, 0.38);
  bodyShape.quadraticCurveTo(2.18, 0.42, 2.19, 0.66);
  bodyShape.quadraticCurveTo(2.17, 0.88, 1.96, 0.96);
  bodyShape.lineTo(1.16, 1.03);
  bodyShape.lineTo(0.48, 1.45);
  bodyShape.quadraticCurveTo(0.3, 1.52, 0.02, 1.52);
  bodyShape.lineTo(-1.26, 1.52);
  bodyShape.quadraticCurveTo(-1.48, 1.5, -1.65, 1.34);
  bodyShape.lineTo(-2.06, 0.98);
  bodyShape.quadraticCurveTo(-2.17, 0.86, -2.17, 0.62);
  bodyShape.quadraticCurveTo(-2.17, 0.4, -2.06, 0.38);

  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 1.48, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.055, bevelSegments: 3, curveSegments: 10,
  });
  bodyGeo.translate(0, 0, -0.74);
  bodyGeo.computeVertexNormals();
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;
  chassis.add(body);

  // Dark sill / skid plate around the bottom.
  const sill = new THREE.Mesh(new RoundedBoxGeometry(4.32, 0.22, 1.72, 2, 0.09), trimMat);
  sill.position.set(-0.02, 0.33, 0);
  sill.castShadow = true;
  chassis.add(sill);

  // Front grille + rear diffuser.
  const grille = new THREE.Mesh(new RoundedBoxGeometry(0.12, 0.2, 0.92, 2, 0.05), trimMat);
  grille.position.set(2.2, 0.6, 0);
  chassis.add(grille);
  const diffuser = new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.17, 1.34, 2, 0.045), trimMat);
  diffuser.position.set(-2.19, 0.43, 0);
  chassis.add(diffuser);

  // Hood vents (subtle dark slits).
  for (const z of [-0.42, 0.42]) {
    const vent = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.025, 0.12, 2, 0.015), trimMat);
    vent.position.set(1.52, 1.075, z);
    vent.rotation.z = -0.045;
    chassis.add(vent);
  }

  /* -------------------------------- Windows -------------------------------- */
  // Windshield (angled slab spanning the front glass slope).
  const windshield = new THREE.Mesh(new RoundedBoxGeometry(0.82, 0.035, 1.4, 2, 0.025), glassMat);
  windshield.position.set(0.82, 1.265, 0);
  windshield.rotation.z = Math.atan2(1.45 - 1.03, 0.48 - 1.16);
  chassis.add(windshield);

  // Rear hatch glass.
  const rearGlass = new THREE.Mesh(new RoundedBoxGeometry(0.8, 0.035, 1.3, 2, 0.025), glassMat);
  rearGlass.position.set(-1.66, 1.27, 0);
  rearGlass.rotation.z = Math.atan2(0.98 - 1.34, -2.06 + 1.65);
  chassis.add(rearGlass);

  // Side windows (thin extruded shapes on both flanks).
  const sideShape = new THREE.Shape();
  sideShape.moveTo(0.94, 1.04);
  sideShape.lineTo(0.32, 1.4);
  sideShape.lineTo(-1.2, 1.43);
  sideShape.lineTo(-1.68, 1.06);
  sideShape.closePath();
  const sideGeo = new THREE.ExtrudeGeometry(sideShape, { depth: 0.028, bevelEnabled: false });
  const sideR = new THREE.Mesh(sideGeo, glassMat);
  sideR.position.z = 0.862;
  chassis.add(sideR);
  const sideL = new THREE.Mesh(sideGeo, glassMat);
  sideL.rotation.y = Math.PI;
  sideL.position.z = -0.862;
  chassis.add(sideL);

  // B-pillar.
  for (const z of [-0.885, 0.885]) {
    const pillar = new THREE.Mesh(new RoundedBoxGeometry(0.09, 0.4, 0.035, 1, 0.012), bodyMat);
    pillar.position.set(-0.42, 1.235, z);
    pillar.rotation.z = -0.04;
    chassis.add(pillar);
  }

  // Door seams + handles.
  for (const z of [-0.885, 0.885]) {
    for (const x of [-0.88, 0.88]) {
      const handle = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.055, 0.04, 1, 0.02), trimMat);
      handle.position.set(x, 1.0, z);
      chassis.add(handle);
    }
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.58, 0.02), trimMat);
    seam.position.set(-0.08, 0.72, z * 1.0);
    chassis.add(seam);
  }

  /* ---------------------- Contrast roof panel & stripes ---------------------- */
  // A contrasting roof gives the hatchback its retro-rally character (cream on coral, slate on cream...).
  const roofPanel = new THREE.Mesh(new RoundedBoxGeometry(1.22, 0.032, 1.38, 2, 0.02), roofMat);
  roofPanel.position.set(-0.62, 1.582, 0);
  chassis.add(roofPanel);

  const stripeZ = 0.17, stripeW = 0.135;
  for (const z of [-stripeZ, stripeZ]) {
    // hood stripes
    const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.022, stripeW), stripeMat);
    hoodStripe.position.set(1.58, 1.065, z);
    hoodStripe.rotation.z = -0.09;
    chassis.add(hoodStripe);
    // roof stripes (sit just proud of the contrast roof panel)
    const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.02, stripeW), stripeMat);
    roofStripe.position.set(-0.62, 1.605, z);
    chassis.add(roofStripe);
    // rear stripes
    const rearStripe = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.022, stripeW), stripeMat);
    rearStripe.position.set(-1.6, 1.435, z);
    rearStripe.rotation.z = 0.22;
    chassis.add(rearStripe);
  }

  /* -------------------------------- Mirrors -------------------------------- */
  for (const z of [-1.0, 1.0]) {
    const mirror = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.1, 0.12, 2, 0.045), bodyMat);
    mirror.position.set(0.78, 1.1, z);
    chassis.add(mirror);
  }

  /* --------------------------------- Wheels --------------------------------- */
  const tireGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.28, 22);
  tireGeo.rotateX(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.3, 18);
  rimGeo.rotateX(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.43, 0.062, 0.315);
  const wheels: CarWheel[] = [];
  const wheelPositions: [number, number, boolean][] = [
    [1.38, 0.9, true], [1.38, -0.9, true], [-1.38, 0.9, false], [-1.38, -0.9, false],
  ];
  for (const [wx, wz, front] of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, 0.4, wz);
    const spin = new THREE.Group();
    pivot.add(spin);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    spin.add(tire);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    spin.add(rim);
    for (let k = 0; k < 3; k++) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.rotation.z = (k / 3) * Math.PI;
      spin.add(spoke);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.32, 10).rotateX(Math.PI / 2), trimMat);
    spin.add(hub);
    chassis.add(pivot);
    wheels.push({ spin, pivot });
    void front;
  }

  /* --------------------------------- Lights --------------------------------- */
  for (const z of [-0.52, 0.52]) {
    const head = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.16, 0.34, 2, 0.05), headMat);
    head.position.set(2.16, 0.82, z);
    chassis.add(head);
    const tail = new THREE.Mesh(new RoundedBoxGeometry(0.09, 0.19, 0.36, 2, 0.045), tailMat);
    tail.position.set(-2.205, 0.91, z);
    chassis.add(tail);
  }
  // Centre high brake strip on the hatch.
  const brakeStrip = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.055, 0.72, 1, 0.02), tailMat);
  brakeStrip.position.set(-1.83, 1.43, 0);
  chassis.add(brakeStrip);

  // Front splitter + rear spoiler lip.
  const splitter = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.05, 1.52, 2, 0.025), trimMat);
  splitter.position.set(2.1, 0.31, 0);
  chassis.add(splitter);
  const spoiler = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.055, 1.48, 2, 0.025), roofMat);
  spoiler.position.set(-1.9, 1.47, 0);
  spoiler.rotation.z = 0.16;
  spoiler.castShadow = true;
  chassis.add(spoiler);

  // License plate.
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.52, 0.16),
    new THREE.MeshBasicMaterial({ map: makePlateTexture(opts.plateText || 'WD 3D', p.main), toneMapped: false }),
  );
  plate.rotation.y = -Math.PI / 2;
  plate.position.set(-2.248, 0.68, 0);
  chassis.add(plate);
  const frontPlate = plate.clone();
  frontPlate.rotation.y = Math.PI / 2;
  frontPlate.position.set(2.265, 0.5, 0);
  frontPlate.scale.set(0.8, 0.8, 0.8);
  chassis.add(frontPlate);

  /* ------------------------------ Soft contact shadow ------------------------------ */
  if (!blobShadowTex) blobShadowTex = makeBlobShadowTexture();
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(5.9, 3.1),
    new THREE.MeshBasicMaterial({ map: blobShadowTex, transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(-0.05, 0.035, 0.06);
  shadow.renderOrder = 2;
  root.add(shadow);

  /* ------------------------------- Headlights ------------------------------- */
  let headLight: THREE.SpotLight | null = null;
  if (opts.headlights) {
    headLight = new THREE.SpotLight(0xffe3ae, 0, 65, 0.58, 0.7, 1.25);
    headLight.position.set(2.0, 0.95, 0);
    headLight.target.position.set(26, -0.2, 0);
    root.add(headLight);
    root.add(headLight.target);
  }

  return { root, chassis, wheels, tailMat, headMat, headLight, bodyMat, stripeMat, roofMat, shadow };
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
  car.root.position.set(s.x, 0.04, s.y);
  car.root.rotation.y = -s.heading;

  const speedF = Math.min(1, Math.abs(s.vf) / 30);
  const latG = s.vf * s.vf * Math.tan(s.steerAngle) / 2.68;
  const roll = Math.max(-0.085, Math.min(0.085, -latG * 0.0062)) + (s.drift > 0.05 ? Math.sign(s.vr || 1) * -0.025 * s.drift : 0);
  const pitch = (s.throttle > 0.05 ? 0.018 : 0) - (s.brake > 0.05 && s.vf > 0.5 ? 0.036 : 0) + (s.vf < -0.5 && s.throttle > 0.05 ? -0.02 : 0);
  const bounce = s.offRoad ? Math.sin(s.time * 43) * 0.012 * speedF : Math.sin(s.time * 11) * 0.003 * speedF;

  car.chassis.rotation.x += (roll - car.chassis.rotation.x) * Math.min(1, dt * 9);
  car.chassis.rotation.z += (pitch - car.chassis.rotation.z) * Math.min(1, dt * 8);
  car.chassis.position.y = bounce;
  car.chassis.position.x = s.brake > 0.05 && s.vf > 0.5 ? 0.025 : 0;

  wheelSpin.value -= (s.vf * dt) / 0.4;
  for (let i = 0; i < car.wheels.length; i++) {
    const w = car.wheels[i];
    w.spin.rotation.z = wheelSpin.value;
    if (i < 2) w.pivot.rotation.y = -s.steerAngle;
  }

  const braking = s.brake > 0.08 || (s.handbrake && Math.abs(s.vf) > 1);
  car.tailMat.emissiveIntensity = braking ? 4.8 : 1.6;
  car.headMat.emissiveIntensity = s.time > 0 ? 1.8 : 1.0;
}
