import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CityWorld, Road } from './world';
import { clamp, rand } from '../utils';

interface WalkPath {
  pts: number[];
  cum: number[];
  total: number;
}

interface Ped {
  path: WalkPath;
  s: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
  scale: number;
  homeLen: number;
}

const COAT_COLORS = ['#26354d', '#66302f', '#3a5144', '#8a684d', '#a39c92', '#2e2f37', '#51405a', '#405a6b', '#74483a', '#b1aca1', '#39454c', '#5d6557'];
const TROUSER_COLORS = ['#1f242d', '#2d3440', '#3a3a40', '#4a4238', '#28313d', '#5a564f', '#232b33'];
const SKIN_COLORS = ['#e0b088', '#c99268', '#a8714c', '#7d5238', '#edd0b2', '#8c5f42', '#d8a67d'];
const HAIR_COLORS = ['#221b17', '#3a2a20', '#5b4030', '#8a6848', '#b9a37e', '#6c6a67', '#191a1c', '#9a5c36'];

let nextPedSeed = 1;

function makeWalkPath(world: CityWorld, road: Road, side: 1 | -1, lateral: number): WalkPath | null {
  const n = road.pts.length / 2;
  if (n < 2) return null;
  const half = road.width / 2 + lateral;
  const lx = new Float32Array(n), lz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = road.pts[i * 2], z = road.pts[i * 2 + 1];
    let a1x = 0, a1z = 0, a2x = 0, a2z = 0, h1 = false, h2 = false;
    if (i > 0) {
      const dx = x - road.pts[(i - 1) * 2], dz = z - road.pts[(i - 1) * 2 + 1], l = Math.hypot(dx, dz);
      if (l > 1e-4) { a1x = -dz / l; a1z = dx / l; h1 = true; }
    }
    if (i < n - 1) {
      const dx = road.pts[(i + 1) * 2] - x, dz = road.pts[(i + 1) * 2 + 1] - z, l = Math.hypot(dx, dz);
      if (l > 1e-4) { a2x = -dz / l; a2z = dx / l; h2 = true; }
    }
    let nx = 0, nz = 0, sc = 1;
    if (h1 && h2) {
      nx = a1x + a2x; nz = a1z + a2z;
      const ml = Math.hypot(nx, nz);
      if (ml < 1e-4) { nx = a2x; nz = a2z; } else {
        nx /= ml; nz /= ml;
        sc = clamp(1 / Math.max(0.5, nx * a1x + nz * a1z), 1, 1.8);
      }
    } else if (h1) { nx = a1x; nz = a1z; } else if (h2) { nx = a2x; nz = a2z; }
    lx[i] = nx * sc; lz[i] = nz * sc;
  }
  const pts: number[] = [];
  const cum: number[] = [0];
  let total = 0;
  for (let i = 0; i < n; i++) {
    pts.push(road.pts[i * 2] + lx[i] * side * half, road.pts[i * 2 + 1] + lz[i] * side * half);
    if (i > 0) {
      total += Math.hypot(road.pts[i * 2] - road.pts[(i - 1) * 2], road.pts[i * 2 + 1] - road.pts[(i - 1) * 2 + 1]);
      cum.push(total);
    }
  }
  if (total < 8) return null;
  return { pts, cum, total };
}

function samplePath(path: WalkPath, s: number): { x: number; z: number; tx: number; tz: number; seg: number } {
  const ss = clamp(s, 0, path.total);
  let i = 0;
  while (i < path.cum.length - 2 && path.cum[i + 1] < ss) i++;
  const a = i * 2, b = a + 2;
  const segLen = Math.max(1e-4, path.cum[i + 1] - path.cum[i]);
  const t = (ss - path.cum[i]) / segLen;
  const x1 = path.pts[a], z1 = path.pts[a + 1], x2 = path.pts[b], z2 = path.pts[b + 1];
  return { x: x1 + (x2 - x1) * t, z: z1 + (z2 - z1) * t, tx: (x2 - x1) / segLen, tz: (z2 - z1) / segLen, seg: i };
}

/**
 * Instanced, animated sidewalk pedestrians. Each person follows an offset polyline along a real street,
 * wraps/turns at its ends, and respawns onto a pavement near the player when they drift too far away.
 */
export class PedestrianSystem {
  readonly group = new THREE.Group();
  private readonly world: CityWorld;
  private readonly peds: Ped[] = [];
  private readonly count: number;

  private readonly torso: THREE.InstancedMesh;
  private readonly head: THREE.InstancedMesh;
  private readonly hair: THREE.InstancedMesh;
  private readonly legL: THREE.InstancedMesh;
  private readonly legR: THREE.InstancedMesh;
  private readonly armL: THREE.InstancedMesh;
  private readonly armR: THREE.InstancedMesh;
  private readonly mats: {
    torso: THREE.MeshStandardMaterial; skin: THREE.MeshStandardMaterial; hair: THREE.MeshStandardMaterial; legs: THREE.MeshStandardMaterial;
  };

  private readonly mRoot = new THREE.Matrix4();
  private readonly mLimb = new THREE.Matrix4();
  private readonly mTmp = new THREE.Matrix4();
  private readonly mRot = new THREE.Matrix4();
  private readonly vPos = new THREE.Vector3();
  private readonly vScale = new THREE.Vector3();
  private readonly qY = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(world: CityWorld, count = 92) {
    this.world = world;
    this.count = count;
    this.group.name = 'pedestrians';

    const torsoMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88, metalness: 0.02 });
    const skinMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.82, metalness: 0.0 });
    const hairMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92, metalness: 0.0 });
    const legMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, metalness: 0.0 });
    this.mats = { torso: torsoMat, skin: skinMat, hair: hairMat, legs: legMat };

    const torsoGeo = new RoundedBoxGeometry(0.4, 0.62, 0.25, 2, 0.09);
    torsoGeo.translate(0, 1.17, 0);
    // Subtle shoulder slope and collar.
    const shoulders = new THREE.CapsuleGeometry(0.115, 0.27, 3, 7);
    shoulders.rotateX(Math.PI / 2);
    shoulders.scale(0.85, 1, 1);
    shoulders.translate(0, 1.41, 0);
    const headGeo = new THREE.SphereGeometry(0.108, 12, 10);
    headGeo.scale(0.92, 1.08, 0.96);
    headGeo.translate(0.012, 1.585, 0);
    const neckGeo = new THREE.CylinderGeometry(0.052, 0.062, 0.09, 8);
    neckGeo.translate(0, 1.49, 0);
    const hairGeo = new THREE.SphereGeometry(0.116, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.56);
    hairGeo.scale(0.94, 1.02, 0.99);
    hairGeo.translate(0.004, 1.6, 0);
    const legGeo = new THREE.CapsuleGeometry(0.072, 0.68, 3, 7);
    legGeo.translate(0, -0.425, 0);
    const shoeGeo = new RoundedBoxGeometry(0.25, 0.09, 0.118, 2, 0.04);
    shoeGeo.translate(0.058, -0.835, 0);
    const legFlat = legGeo.index ? legGeo.toNonIndexed() : legGeo.clone();
    const shoeFlat = shoeGeo.index ? shoeGeo.toNonIndexed() : shoeGeo.clone();
    const legMerged = mergeGeometries([legFlat, shoeFlat], false) || legGeo;
    legGeo.dispose(); shoeGeo.dispose();
    const armGeo = new THREE.CapsuleGeometry(0.055, 0.48, 3, 6);
    armGeo.translate(0, -0.3, 0);
    void shoulders; void neckGeo;

    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const m = new THREE.InstancedMesh(geo, mat, count);
      m.frustumCulled = false;
      m.castShadow = true;
      m.receiveShadow = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      return m;
    };
    this.torso = mk(torsoGeo, torsoMat);
    this.head = mk(headGeo, skinMat);
    this.hair = mk(hairGeo, hairMat);
    this.legL = mk(legMerged, legMat);
    this.legR = mk(legMerged, legMat);
    this.armL = mk(armGeo, torsoMat);
    this.armR = mk(armGeo, torsoMat);
    this.group.add(this.torso, this.head, this.hair, this.legL, this.legR, this.armL, this.armR);

    // Seed colours; initial poses are overwritten on the first update when a focus point is supplied.
    for (let i = 0; i < count; i++) {
      const seed = ++nextPedSeed;
      this.torso.setColorAt(i, new THREE.Color(COAT_COLORS[Math.floor(rand(seed * 1.3 + 2) * COAT_COLORS.length) % COAT_COLORS.length]));
      this.armL.setColorAt(i, this.torso.getColorAt(i, new THREE.Color()).clone());
      this.armR.setColorAt(i, this.torso.getColorAt(i, new THREE.Color()).clone());
      this.head.setColorAt(i, new THREE.Color(SKIN_COLORS[Math.floor(rand(seed * 2.1 + 5) * SKIN_COLORS.length) % SKIN_COLORS.length]));
      this.hair.setColorAt(i, new THREE.Color(HAIR_COLORS[Math.floor(rand(seed * 3.7 + 9) * HAIR_COLORS.length) % HAIR_COLORS.length]));
      const pants = new THREE.Color(TROUSER_COLORS[Math.floor(rand(seed * 4.9 + 3) * TROUSER_COLORS.length) % TROUSER_COLORS.length]);
      this.legL.setColorAt(i, pants); this.legR.setColorAt(i, pants);
    }
    for (const m of [this.torso, this.head, this.hair, this.legL, this.legR, this.armL, this.armR]) {
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    // Put everyone at a harmless off-map spot until first update.
    const zero = new THREE.Matrix4().makeScale(0, 0, 38000);
    for (const m of [this.torso, this.head, this.hair, this.legL, this.legR, this.armL, this.armR]) {
      for (let i = 0; i < count; i++) m.setMatrixAt(i, zero);
      m.instanceMatrix.needsUpdate = true;
    }
  }

  private spawnNear(focus: { x: number; y: number }, ped: Ped): boolean {
    const world = this.world;
    const roads = world.roads;
    for (let attempt = 0; attempt < 90; attempt++) {
      const r = roads[Math.floor(Math.random() * roads.length)];
      if (!r || r.cls === 0 || r.cls === 1 || r.cls === 9 || r.length < 16) continue;
      const side: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
      const lateral = 0.75 + Math.random() * 1.15;
      const path = makeWalkPath(world, r, side, lateral);
      if (!path) continue;
      // Pick a point on the pavement within a comfortable stroll of the player.
      const s = Math.random() * path.total;
      const p = samplePath(path, s);
      const d = Math.hypot(p.x - focus.x, p.z - focus.y);
      if (d < 13 || d > 118) continue;
      if (world.isPointBlocked(p.x, p.z, 0.32)) continue;
      if (world.isInsideAnyRoad(p.x, p.z, 0.1, r.idx)) continue;
      ped.path = path;
      ped.s = s;
      ped.dir = Math.random() < 0.5 ? 1 : -1;
      ped.speed = 1.05 + Math.random() * 0.55;
      ped.phase = Math.random() * Math.PI * 2;
      ped.scale = 0.9 + Math.random() * 0.14;
      ped.homeLen = Math.min(path.total, 70 + Math.random() * 90);
      return true;
    }
    return false;
  }

  update(dt: number, focus: { x: number; y: number }): void {
    if (dt <= 0) return;
    const count = this.count;
    const world = this.world;
    // Lazily create peds on first update when the player's location is known.
    while (this.peds.length < count) {
      const ped: Ped = { path: { pts: [], cum: [], total: 1 }, s: 0, dir: 1, speed: 1.2, phase: 0, scale: 1, homeLen: 1 };
      this.spawnNear(focus, ped);
      // Colour this late spawn.
      const i = this.peds.length;
      const seed = ++nextPedSeed;
      this.torso.setColorAt(i, new THREE.Color(COAT_COLORS[Math.floor(rand(seed * 1.3 + 2) * COAT_COLORS.length) % COAT_COLORS.length]));
      const coat = new THREE.Color(); this.torso.getColorAt(i, coat);
      this.armL.setColorAt(i, coat); this.armR.setColorAt(i, coat);
      this.head.setColorAt(i, new THREE.Color(SKIN_COLORS[Math.floor(rand(seed * 2.1 + 5) * SKIN_COLORS.length) % SKIN_COLORS.length]));
      this.hair.setColorAt(i, new THREE.Color(HAIR_COLORS[Math.floor(rand(seed * 3.7 + 9) * HAIR_COLORS.length) % HAIR_COLORS.length]));
      const pants = new THREE.Color(TROUSER_COLORS[Math.floor(rand(seed * 4.9 + 3) * TROUSER_COLORS.length) % TROUSER_COLORS.length]);
      this.legL.setColorAt(i, pants); this.legR.setColorAt(i, pants);
      this.peds.push(ped);
    }
    for (const m of [this.torso, this.head, this.hair, this.legL, this.legR, this.armL, this.armR]) {
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }

    for (let i = 0; i < count; i++) {
      const ped = this.peds[i];
      if (!ped) continue;
      ped.phase += dt * ped.speed * 5.2;
      // Advance, bouncing between the two ends of its pavement walk.
      ped.s += ped.dir * ped.speed * dt;
      if (ped.s > ped.homeLen) { ped.s = ped.homeLen; ped.dir = -1; }
      else if (ped.s < 0) { ped.s = 0; ped.dir = 1; }
      const p = samplePath(ped.path, ped.s);
      const distFocus = Math.hypot(p.x - focus.x, p.z - focus.y);
      if (distFocus > 128 || (ped.s === 0 && Math.random() < 0.002) || world.isPointBlocked(p.x, p.z, 0.22)) {
        this.spawnNear(focus, ped);
      }
      const q = samplePath(ped.path, ped.s);
      const heading = Math.atan2(q.tz * ped.dir, q.tx * ped.dir);
      const swing = Math.sin(ped.phase) * 0.56;
      const armSwing = Math.sin(ped.phase) * 0.42;
      const bob = Math.abs(Math.sin(ped.phase)) * 0.018;

      this.vPos.set(q.x, 0.162 + bob * ped.scale, q.z);
      this.vScale.set(ped.scale, ped.scale, ped.scale);
      this.qY.setFromAxisAngle(this.up, -heading);
      this.mRoot.compose(this.vPos, this.qY, this.vScale);

      // Torso / head / hair carry the root transform directly.
      this.torso.setMatrixAt(i, this.mRoot);
      this.head.setMatrixAt(i, this.mRoot);
      this.hair.setMatrixAt(i, this.mRoot);

      // Legs: pivot at the hip, swing about the local Z axis.
      for (const [mesh, side, angle] of [[this.legL, 1, swing], [this.legR, -1, -swing]] as [THREE.InstancedMesh, number, number][]) {
        this.mLimb.makeTranslation(0, 0.88, side * 0.1);
        this.mTmp.makeRotationZ(angle);
        this.mLimb.multiply(this.mTmp);
        this.mLimb.premultiply(this.mRoot);
        mesh.setMatrixAt(i, this.mLimb);
      }
      // Arms: pivot at the shoulder, opposite phase to the legs, slightly tucked outward.
      for (const [mesh, side, angle] of [[this.armL, 1, -armSwing], [this.armR, -1, armSwing]] as [THREE.InstancedMesh, number, number][]) {
        this.mLimb.makeTranslation(0, 1.42, side * 0.275);
        this.mTmp.makeRotationZ(angle);
        this.mLimb.multiply(this.mTmp);
        this.mTmp.makeRotationX(side * -0.1);
        this.mLimb.multiply(this.mTmp);
        this.mLimb.premultiply(this.mRoot);
        mesh.setMatrixAt(i, this.mLimb);
      }
    }
    for (const m of [this.torso, this.head, this.hair, this.legL, this.legR, this.armL, this.armR]) m.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    for (const m of Object.values(this.mats)) m.dispose();
  }
}
