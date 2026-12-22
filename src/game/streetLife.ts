import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CityWorld, Road } from './world';
import type { SignalController } from './streetFurniture';
import { sidewalkWidthFor, sidewalkYFor, roadSurfaceY } from './streetFurniture';
import type { ResolvedLandmark } from './landmarks/index';
import { getCityArch } from './cityStyle';
import {
  HIP_Y, HIP_Z, SHOULDER_Y, SHOULDER_Z,
  bodyCoatGeometry, bodyTeeGeometry, bodyDressGeometry,
  hairGeometry, hatGeometry, bagGeometry,
  makePeopleMaterial, makePartMesh, setPalette, setPartScale, commitLook, disposePartMesh,
  type PartMesh,
} from './peopleGeometry';
import { makeLook, type Look } from './peopleLooks';

/* ================================================================
 *  WorldDrive — people
 *
 *  Pavement walkers follow real offset polylines along the streets, wait at the kerb of a
 *  signalised junction and cross while the road they cross is held on red, and every landmark
 *  gets a permanent crowd (standing groups, strollers, a short queue at the entrance).
 *
 *  Everything is instanced: ten draw calls for the whole population, no per-frame allocation.
 * ================================================================ */

export interface PedestrianOptions {
  /** Live traffic-signal controller; without it nobody crosses. */
  signals?: SignalController | null;
  /** Resolved landmarks of the city; each one gets a crowd. */
  landmarks?: ResolvedLandmark[];
  detail?: 'high' | 'medium' | 'low';
}

const MODE_DEAD = 0;
const MODE_WALK = 1;
const MODE_WAIT = 2;
const MODE_CROSS = 3;
const MODE_STAND = 4;
const MODE_STROLL = 5;

/** Beyond this the limbs hold a static pose. */
const FAR = 110;
/** Walkers further than this from the player are recycled onto a pavement near them. */
const RECYCLE = 134;
/** Person-to-person spacing inside a crowd. */
const CROWD_GAP = 0.62;

// Four meshes, grouped by bone rather than clothing. The per-person palette
// defines sleeve and trouser lengths, so articulation needs no extra draws.
const THIGH = 0.43;
const UPPER_ARM = 0.30;

function tinted(g: THREE.BufferGeometry, slot: number): THREE.BufferGeometry {
  const count = g.attributes.position.count;
  g.deleteAttribute('uv');
  g.setAttribute('slot', new THREE.BufferAttribute(new Float32Array(count).fill(slot), 1));
  g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(count), 1));
  return g;
}

function assembled(...parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const mesh = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!mesh) throw new Error('Invalid pedestrian geometry');
  return mesh;
}

// Rings from the lower tip upward, with rounded ends overlapping at each pivot.
function tapered(profile: number[][], slot = 0): THREE.BufferGeometry {
  return tinted(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 6), slot);
}

function face(body: THREE.BufferGeometry): THREE.BufferGeometry {
  const nose = tinted(new THREE.OctahedronGeometry(.022).translate(.108, 1.595, 0), 1);
  // Octahedra have no index. Supply one to match the indexed body.
  nose.setIndex(Array.from({ length: nose.attributes.position.count }, (_, i) => i));
  const eye = (z: number) => tinted(new THREE.BoxGeometry(.009, .011, .021).translate(.103, 1.62, z), 2);
  return assembled(body, nose, eye(.034), eye(-.034));
}

interface Run {
  pts: Float32Array;
  cum: Float32Array;
  total: number;
}

interface Gap {
  /** 1 = signalised crossing over a carriageway, 0 = not crossable (building, water, no signal). */
  kind: number;
  /** Why the gap was rejected (diagnostics only; 0 = usable). */
  why: number;
  kx: number; kz: number;
  fx: number; fz: number;
  len: number;
  /** Carriageway height while crossing. */
  y: number;
  /** Probe on the crossed road (state must be red) and on our own road (state must be green). */
  bx: number; bz: number; bh: number; hasB: boolean;
  ax: number; az: number; ah: number;
}

interface Route {
  road: Road;
  side: number;
  lateral: number;
  runs: Run[];
  /** gaps[i] lies between runs[i] and runs[i + 1]. */
  gaps: Gap[];
  y: number;
  ok: boolean;
  /** Index of the first usable crossing, or -1. */
  cross: number;
  listed: boolean;
}

interface CrowdSite {
  id: string;
  kind: string;
  x: number; y: number;
  /** Outer ellipse people may stand in. */
  rx: number; ry: number;
  /** Inner ellipse treated as solid when the landmark raster is unavailable. */
  sx: number; sy: number;
  yaw: number;
  weight: number;
  share: number;
}

class Person {
  mode = MODE_DEAD;
  x = 0; z = 0; y = 0;
  heading = 0;
  tx = 1; tz = 0;
  // walker
  route: Route | null = null;
  run = 0;
  s = 0;
  dir: 1 | -1 = 1;
  seg = 0;
  speed = 1.3;
  // crossing
  gap: Gap | null = null;
  gapFwd = true;
  // Distance along the crossing, independent of the lateral passing offset.
  crossed = 0;
  stopped = false;
  waitT = 0;
  okT = 0;
  sigT = 0;
  waitDelay = 1;
  hurry = false;
  // crowd
  face = 0;
  idle = 0;
  pause = 0;
  gesture = 0;
  gestureWait = 3;
  gestureSide = 1;
  stx = 0; stz = 0;
  gyX = 1e9; gyZ = 1e9;
  retry = 0;
  // animation
  phase = 0;
  dodgeX = 0; dodgeZ = 0;
  // look + instance slots
  look!: Look;
  bodySlot = -1;
  legSlot = -1;
  armSlot = -1;
  hairSlot = -1;
  hatSlot = -1;
  bagSlot = -1;
  // last written pose (far people are only rewritten when they actually moved)
  wx = 1e9; wz = 1e9; wh = 0; wq = 0;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStr(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function pointInPoly(x: number, y: number, pts: number[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i], yi = pts[i + 1];
    const xj = pts[j], yj = pts[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function polyEdgeDist2(x: number, y: number, pts: number[]): number {
  let best = Infinity;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const ax = pts[j], ay = pts[j + 1], bx = pts[i], by = pts[i + 1];
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 1e-9 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax + dx * t - x, ey = ay + dy * t - y;
    const d = ex * ex + ey * ey;
    if (d < best) best = d;
  }
  return best;
}

/** Crowd density by landmark kind (the task's dense / sparse lists plus sensible neighbours). */
const DENSE_KINDS = new Set(['square', 'museum', 'station', 'church', 'market', 'theatre', 'opera-house', 'library', 'cathedral', 'chapel', 'palace', 'city-hall', 'concert-hall', 'amphitheatre', 'arcade', 'neighbourhood', 'hotel', 'monument', 'temple', 'viewpoint', 'promenade', 'beach', 'garden', 'fountain', 'parliament']);
const SPARSE_KINDS = new Set(['tower', 'bridge', 'clocktower', 'sculpture', 'statue', 'ruins', 'fort', 'lake', 'observation-wheel']);
/** Outer radius used when a landmark has no clear zone of its own. */
const KIND_RADIUS: Record<string, number> = {
  square: 34, market: 30, museum: 26, library: 26, station: 34, church: 24, cathedral: 24, chapel: 16,
  theatre: 26, 'opera-house': 26, 'concert-hall': 26, palace: 26, 'city-hall': 24, parliament: 20,
  monument: 22, temple: 22, amphitheatre: 28, fountain: 16, tower: 14, clocktower: 12, bridge: 10,
  sculpture: 9, statue: 9, ruins: 20, fort: 22, garden: 40, beach: 44, promenade: 44, viewpoint: 26,
  lake: 30, neighbourhood: 26, hotel: 20, arcade: 20, 'observation-wheel': 20,
};
/** Landmarks whose clear zone must drop every generic footprint (mirrors CityScene). */
const FULL_CLEAR = new Set(['tokyo-station', 'kabukiza', 'bo-kaap', 'london-eye']);

const RASTER_CELL = 0.5;
const SAMPLE_CELL = 48;
const B_CELL = 44;

export class PedestrianSystem {
  readonly group = new THREE.Group();
  /** Every person (walkers + landmark crowds). */
  readonly peds: Person[] = [];
  readonly total: number;

  private readonly world: CityWorld;
  private readonly signals: SignalController | null;
  private readonly rng: () => number;
  private readonly people: Person[] = [];
  private readonly walkerCount: number;
  private ready = false;

  private readonly bodies: PartMesh[];
  private readonly legs: PartMesh[];
  private readonly arms: PartMesh[];
  private readonly hair: PartMesh;
  private readonly hat: PartMesh;
  private readonly bag: PartMesh;
  private readonly material: THREE.MeshStandardMaterial;

  // Pavement samples for spawning: x, z, roadIdx, side, s (5 floats each).
  private readonly samples: Float32Array;
  private readonly sampleCount: number;
  private readonly sampleGrid = new Map<number, number[]>();
  private readonly routeCache = new Map<number, Route>();
  /** Pavements that end at a signalised crossing (walkers are biased onto these). */
  private readonly crossRoutes: Route[] = [];

  // Buildings that the landmark models replace (never rendered).
  private readonly hidden: Uint8Array;
  private readonly bGrid = new Map<number, number[]>();

  // Sparse 0.5 m raster of landmark / street-furniture solids near the crowd sites.
  private readonly raster = new Map<number, number>();
  private rasterReady = false;
  private readonly sites: CrowdSite[] = [];

  // Player car estimate (from the focus point's motion).
  private lastFx = 1e9;
  private lastFy = 1e9;
  private pvx = 0;
  private pvy = 0;

  private readonly thighs = [new THREE.Matrix4(), new THREE.Matrix4()];
  private readonly shins = [new THREE.Matrix4(), new THREE.Matrix4()];
  private readonly mRoot = new THREE.Matrix4();
  private readonly mBody = new THREE.Matrix4();
  private readonly mLimb = new THREE.Matrix4();
  private readonly mTmp = new THREE.Matrix4();
  private readonly vPos = new THREE.Vector3();
  private readonly vScale = new THREE.Vector3();
  private readonly qY = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(world: CityWorld, count = 96, opts?: PedestrianOptions) {
    this.world = world;
    this.signals = opts?.signals ?? null;
    this.group.name = 'pedestrians';
    const tier = opts?.detail ?? 'high';
    const walkerCap = tier === 'high' ? 200 : tier === 'medium' ? 120 : 70;
    const crowdCap = tier === 'high' ? 80 : tier === 'medium' ? 50 : 30;
    const landmarks = opts?.landmarks ?? [];
    this.walkerCount = Math.max(0, Math.min(Math.round(count), walkerCap));
    this.total = this.walkerCount + (landmarks.length ? crowdCap : 0);
    this.rng = mulberry(hashStr(world.raw.id) ^ 0x9e3779b9);

    const cap = Math.max(1, this.total);
    this.material = makePeopleMaterial();
    this.bodies = [
      makePartMesh(face(bodyCoatGeometry()), this.material, cap, true),
      makePartMesh(face(bodyTeeGeometry()), this.material, cap, true),
      makePartMesh(face(bodyDressGeometry()), this.material, cap, true),
    ];
    this.legs = [
      makePartMesh(tapered([[0, -.48], [.067, -.43], [.094, -.1], [.081, 0], [0, .04]]), this.material, cap * 2, true),
      makePartMesh(assembled(
        tapered([[0, -.415], [.05, -.39], [.072, -.15], [.064, 0], [0, .05]]),
        tinted(new THREE.BoxGeometry(.24, .09, .116).translate(.045, -.425, 0), 1),
        tinted(new THREE.BoxGeometry(.25, .019, .12).translate(.045, -.46, 0), 2),
      ), this.material, cap * 2, true),
    ];
    this.arms = [
      makePartMesh(tapered([[0, -.34], [.048, -.30], [.068, -.08], [.056, .01], [0, .05]]), this.material, cap * 2, true),
      makePartMesh(assembled(
        tapered([[0, -.27], [.035, -.25], [.051, -.06], [.049, 0], [0, .04]]),
        tinted(new THREE.SphereGeometry(.045, 6, 4).scale(.95, 1.48, .8).translate(0, -.288, 0), 1),
      ), this.material, cap * 2, true),
    ];
    this.hair = makePartMesh(hairGeometry(), this.material, cap, false);
    this.hat = makePartMesh(hatGeometry(), this.material, cap, false);
    this.bag = makePartMesh(bagGeometry(), this.material, cap, false);
    this.group.add(
      this.bodies[0].mesh, this.bodies[1].mesh, this.bodies[2].mesh,
      this.legs[0].mesh, this.legs[1].mesh, this.arms[0].mesh, this.arms[1].mesh,
      this.hair.mesh, this.hat.mesh, this.bag.mesh,
    );

    this.hidden = this.markHiddenBuildings(landmarks);
    this.buildBuildingGrid();
    this.buildSites(landmarks);
    this.samples = this.buildSamples();
    this.sampleCount = this.samples.length / 5;

    const arch = getCityArch(world.raw.id);
    for (let i = 0; i < this.total; i++) {
      const p = new Person();
      p.look = makeLook(this.rng, world.raw.id, arch);
      this.people.push(p);
      this.peds.push(p);
      this.allocate(p);
    }
    this.commitLooks();
    // Everyone starts parked off-map until the first update supplies a focus point.
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const pm of [...this.bodies, ...this.legs, ...this.arms, this.hair, this.hat, this.bag]) {
      for (let i = 0; i < pm.cap; i++) pm.mesh.setMatrixAt(i, zero);
      pm.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /* ================================================================ construction helpers ================================================================ */

  private allocate(p: Person): void {
    const l = p.look;
    const body = this.bodies[l.bodyV];
    p.bodySlot = body.used++;
    setPalette(body, p.bodySlot, 0, l.top);
    setPalette(body, p.bodySlot, 1, l.skin);
    setPalette(body, p.bodySlot, 2, '#342924');
    setPalette(body, p.bodySlot, 3, l.top);

    if (l.child) l.build *= 0.78;
    p.legSlot = this.legs[0].used;
    p.armSlot = this.arms[0].used;
    for (const pm of [...this.legs, ...this.arms]) pm.used += 2;
    for (let k = 0; k < 2; k++) {
      setPalette(this.legs[0], p.legSlot + k, 0, l.bodyV === 2 ? l.skin : l.bottom);
      setPalette(this.legs[1], p.legSlot + k, 0, l.legsV === 0 ? l.bottom : l.skin);
      setPalette(this.legs[1], p.legSlot + k, 1, l.shoe);
      setPalette(this.legs[1], p.legSlot + k, 2, p.legSlot % 6 === 0 ? '#dad7d0' : '#282829');
      setPalette(this.arms[0], p.armSlot + k, 0, l.top);
      setPalette(this.arms[1], p.armSlot + k, 0, l.armsV === 0 ? l.top : l.skin);
      setPalette(this.arms[1], p.armSlot + k, 1, l.skin);
    }

    if (l.hairV !== 3) {
      p.hairSlot = this.hair.used++;
      setPalette(this.hair, p.hairSlot, 0, l.hair);
      setPartScale(this.hair, p.hairSlot, 0, 1);
      setPartScale(this.hair, p.hairSlot, 1, l.hairV === 1 ? 1 : 0);
      setPartScale(this.hair, p.hairSlot, 2, l.hairV === 2 ? 1 : 0);
    }
    if (l.hatV) {
      p.hatSlot = this.hat.used++;
      setPalette(this.hat, p.hatSlot, 0, l.hat);
      setPartScale(this.hat, p.hatSlot, 0, l.hatV === 1 ? 1 : 0);
      setPartScale(this.hat, p.hatSlot, 1, l.hatV === 2 ? 1 : 0);
    }
    if (l.bagV) {
      p.bagSlot = this.bag.used++;
      setPalette(this.bag, p.bagSlot, 0, l.bag);
      setPalette(this.bag, p.bagSlot, 1, l.bag);
      for (let k = 0; k < 4; k++) setPartScale(this.bag, p.bagSlot, k, 0);
      setPartScale(this.bag, p.bagSlot, l.bagV - 1, 1);
    }
    p.speed = l.speed;
    p.phase = this.rng() * Math.PI * 2;
    p.idle = this.rng() * 20;
  }

  private commitLooks(): void {
    for (const pm of [...this.bodies, ...this.legs, ...this.arms, this.hair, this.hat, this.bag]) commitLook(pm);
  }

  /** Mirror CityScene's landmark clear zones: those footprints are never rendered, so they do not block anyone. */
  private markHiddenBuildings(landmarks: ResolvedLandmark[]): Uint8Array {
    const world = this.world;
    const hidden = new Uint8Array(world.buildings.length);
    const zones: { x: number; y: number; rx: number; ry: number; only: boolean }[] = [];
    for (const r of landmarks) {
      const c = r.def.clear;
      let rx = 0, ry = 0;
      if (typeof c === 'number' && c > 0) { rx = c; ry = c; } else if (Array.isArray(c) && c[0] > 0 && c[1] > 0) { rx = c[0]; ry = c[1]; }
      if (rx <= 0) continue;
      let hasFootprint = false;
      if (!FULL_CLEAR.has(r.def.id)) {
        for (const b of world.buildings) {
          if (!b.landmark) continue;
          const ex = (b.cx - r.x) / rx, ey = (b.cy - r.y) / ry;
          if (ex * ex + ey * ey <= 1 || pointInPoly(r.x, r.y, b.pts)) { hasFootprint = true; break; }
        }
      }
      zones.push({ x: r.x, y: r.y, rx, ry, only: hasFootprint });
    }
    for (let i = 0; i < world.buildings.length; i++) {
      const b = world.buildings[i];
      if (b.pts.length < 6 || b.area < 4) { hidden[i] = 1; continue; }
      for (const z of zones) {
        if (z.only && !b.landmark) continue;
        const ex = (b.cx - z.x) / z.rx, ey = (b.cy - z.y) / z.ry;
        if (ex * ex + ey * ey <= 1 || (z.only && pointInPoly(z.x, z.y, b.pts))) { hidden[i] = 1; break; }
      }
    }
    return hidden;
  }

  private buildBuildingGrid(): void {
    for (let i = 0; i < this.world.buildings.length; i++) {
      const b = this.world.buildings[i];
      if (this.hidden[i]) continue;
      const c0 = Math.floor(b.minX / B_CELL), c1 = Math.floor(b.maxX / B_CELL);
      const r0 = Math.floor(b.minY / B_CELL), r1 = Math.floor(b.maxY / B_CELL);
      for (let cx = c0; cx <= c1; cx++) for (let cy = r0; cy <= r1; cy++) {
        const k = (cx + 4096) * 8192 + (cy + 4096);
        let arr = this.bGrid.get(k);
        if (!arr) { arr = []; this.bGrid.set(k, arr); }
        arr.push(i);
      }
    }
  }

  private blockedByBuilding(x: number, z: number, clear: number): boolean {
    const cx = Math.floor(x / B_CELL), cy = Math.floor(z / B_CELL);
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      const arr = this.bGrid.get((cx + ox + 4096) * 8192 + (cy + oy + 4096));
      if (!arr) continue;
      for (let k = 0; k < arr.length; k++) {
        const b = this.world.buildings[arr[k]];
        if (x < b.minX - clear || x > b.maxX + clear || z < b.minY - clear || z > b.maxY + clear) continue;
        if (pointInPoly(x, z, b.pts)) return true;
        if (polyEdgeDist2(x, z, b.pts) < clear * clear) return true;
      }
    }
    return false;
  }

  private buildSites(landmarks: ResolvedLandmark[]): void {
    let totalWeight = 0;
    for (const r of landmarks) {
      const c = r.def.clear;
      let rx = 0, ry = 0;
      if (typeof c === 'number' && c > 0) { rx = c; ry = c; } else if (Array.isArray(c) && c[0] > 0 && c[1] > 0) { rx = c[0]; ry = c[1]; }
      if (rx <= 0) {
        const rad = KIND_RADIUS[r.def.kind] ?? 20;
        rx = rad; ry = rad;
      }
      const weight = DENSE_KINDS.has(r.def.kind) ? 1 : SPARSE_KINDS.has(r.def.kind) ? 0.28 : 0.6;
      const solid = Math.min(0.45 * Math.min(rx, ry), 16);
      this.sites.push({
        id: r.def.id, kind: r.def.kind, x: r.x, y: r.y, rx, ry, sx: solid, sy: solid, yaw: r.yaw, weight, share: 0,
      });
      totalWeight += weight;
    }
    if (totalWeight > 0) for (const s of this.sites) s.share = s.weight / totalWeight;
  }

  /** Sample both pavements of every drivable street every 5 m so walkers can be dropped near the player. */
  private buildSamples(): Float32Array {
    const out: number[] = [];
    for (const r of this.world.roads) {
      if (r.cls === 0 || r.cls === 1 || r.cls === 9 || r.length < 10) continue;
      const n = r.pts.length / 2;
      let acc = 0;
      for (let i = 0; i < n - 1; i++) {
        const ax = r.pts[i * 2], az = r.pts[i * 2 + 1], bx = r.pts[i * 2 + 2], bz = r.pts[i * 2 + 3];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.5) continue;
        const ux = (bx - ax) / len, uz = (bz - az) / len;
        for (let s = Math.max(2, 5 - acc); s < len - 1; s += 5) {
          const px = ax + ux * s, pz = az + uz * s;
          for (const side of [1, -1]) {
            const off = r.width / 2 + 1.15;
            const x = px - uz * off * side, z = pz + ux * off * side;
            const idx = out.length / 5;
            out.push(x, z, r.idx, side, acc + s);
            const k = (Math.floor(x / SAMPLE_CELL) + 4096) * 8192 + (Math.floor(z / SAMPLE_CELL) + 4096);
            let arr = this.sampleGrid.get(k);
            if (!arr) { arr = []; this.sampleGrid.set(k, arr); }
            arr.push(idx);
          }
        }
        acc += len;
      }
    }
    return new Float32Array(out);
  }

  /* ================================================================ landmark / prop raster ================================================================ */

  /**
   * Rasterise everything that occupies the 0.3 – 1.9 m band of the landmark models and the street furniture
   * near them, so crowds stand on real open ground instead of inside a wall or a kiosk. Runs once, on the
   * first update, when the group already lives in the city scene.
   */
  private buildRaster(): void {
    this.rasterReady = true;
    const parent = this.group.parent;
    if (!parent || !this.sites.length) return;
    const regions = this.sites.map((s) => ({ x: s.x, y: s.y, r: Math.max(s.rx, s.ry) * 1.3 + 14 }));
    const near = (x: number, z: number, pad: number): boolean => {
      for (let i = 0; i < regions.length; i++) {
        const dx = x - regions[i].x, dz = z - regions[i].y, rr = regions[i].r + pad;
        if (dx * dx + dz * dz < rr * rr) return true;
      }
      return false;
    };
    const grid = this.raster;
    const key = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
    const put = (cx: number, cz: number, solid: boolean, floor: number): void => {
      const k = key(cx, cz);
      const cur = grid.get(k) || 0;
      let v = cur;
      if (solid) v |= 1;
      if (floor > 0) {
        const q = Math.min(255, Math.round(floor * 50));
        if (q > (cur >> 1)) v = (v & 1) | (q << 1);
      }
      if (v !== cur) grid.set(k, v);
    };

    const meshes: THREE.Mesh[] = [];
    parent.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry || !m.name) return;
      if (m.name.startsWith('landmarks-') || m.name.startsWith('furniture-')) meshes.push(m);
    });
    for (const m of meshes) {
      const pos = m.geometry.getAttribute('position');
      if (!pos) continue;
      const arr = pos.array as Float32Array;
      const idx = m.geometry.index ? m.geometry.index.array : null;
      const count = idx ? idx.length : pos.count;
      m.updateMatrixWorld();
      const ident = m.matrixWorld.elements.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-6);
      const v = new THREE.Vector3();
      const get = (i: number, o: number): void => {
        v.set(arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]);
        if (!ident) v.applyMatrix4(m.matrixWorld);
        if (o === 0) { v0x = v.x; v0y = v.y; v0z = v.z; } else if (o === 1) { v1x = v.x; v1y = v.y; v1z = v.z; } else { v2x = v.x; v2y = v.y; v2z = v.z; }
      };
      let v0x = 0, v0y = 0, v0z = 0, v1x = 0, v1y = 0, v1z = 0, v2x = 0, v2y = 0, v2z = 0;
      for (let t = 0; t + 2 < count; t += 3) {
        get(idx ? idx[t] : t, 0);
        get(idx ? idx[t + 1] : t + 1, 1);
        get(idx ? idx[t + 2] : t + 2, 2);
        const maxY = Math.max(v0y, v1y, v2y), minY = Math.min(v0y, v1y, v2y);
        if (maxY < 0.02) continue;
        const solid = maxY > 0.3 && minY < 1.9;
        if (!solid && maxY > 0.3) continue;
        const minX = Math.min(v0x, v1x, v2x), maxX = Math.max(v0x, v1x, v2x);
        const minZ = Math.min(v0z, v1z, v2z), maxZ = Math.max(v0z, v1z, v2z);
        if (!near((minX + maxX) * 0.5, (minZ + maxZ) * 0.5, Math.hypot(maxX - minX, maxZ - minZ) * 0.5)) continue;
        let floor = 0;
        if (!solid) {
          // Near-horizontal top surfaces below knee height become the local floor.
          const nx = (v1y - v0y) * (v2z - v0z) - (v1z - v0z) * (v2y - v0y);
          const nz = (v1x - v0x) * (v2y - v0y) - (v1y - v0y) * (v2x - v0x);
          const ny = (v1z - v0z) * (v2x - v0x) - (v1x - v0x) * (v2z - v0z);
          const nl = Math.hypot(nx, ny, nz);
          if (nl > 1e-9 && Math.abs(ny) / nl > 0.85) floor = maxY;
          else continue;
        }
        const c0x = Math.floor(minX / RASTER_CELL), c1x = Math.floor(maxX / RASTER_CELL);
        const c0z = Math.floor(minZ / RASTER_CELL), c1z = Math.floor(maxZ / RASTER_CELL);
        const area = (v1x - v0x) * (v2z - v0z) - (v2x - v0x) * (v1z - v0z);
        const bulk = (c1x - c0x + 1) * (c1z - c0z + 1) > 60000 || Math.abs(area) < 1e-7;
        for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) {
          if (!bulk) {
            const px = (cx + 0.5) * RASTER_CELL, pz = (cz + 0.5) * RASTER_CELL;
            const w0 = ((v1x - px) * (v2z - pz) - (v2x - px) * (v1z - pz)) / area;
            const w1 = ((v2x - px) * (v0z - pz) - (v0x - px) * (v2z - pz)) / area;
            const w2 = 1 - w0 - w1;
            if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
          }
          put(cx, cz, solid, floor);
        }
      }
    }
  }

  private solidAt(x: number, z: number, r: number): boolean {
    const grid = this.raster;
    if (!grid.size) return false;
    const c = RASTER_CELL;
    for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
      const px = x + ox * r, pz = z + oz * r;
      const v = grid.get((Math.floor(px / c) + 32768) * 65536 + (Math.floor(pz / c) + 32768));
      if (v && (v & 1)) return true;
    }
    return false;
  }

  private floorAt(x: number, z: number): number {
    const v = this.raster.get((Math.floor(x / RASTER_CELL) + 32768) * 65536 + (Math.floor(z / RASTER_CELL) + 32768));
    return v ? (v >> 1) / 50 : 0;
  }

  /* ================================================================ ground queries ================================================================ */

  /** Open ground a person may stand on: no carriageway, no water, no rendered wall, no landmark solid. */
  private isFree(x: number, z: number, clear: number, allowRoad = false): boolean {
    if (!allowRoad && this.world.isInsideAnyRoad(x, z, clear)) return false;
    if (this.blockedByBuilding(x, z, clear)) return false;
    if (this.solidAt(x, z, clear)) return false;
    if (this.world.isWaterAt(x, z)) return false;
    return true;
  }

  /** Surface height under a point that is known to be free ground. */
  private groundY(x: number, z: number): number {
    const nr = this.world.nearestRoad(x, z, 7);
    if (nr.road) {
      if (nr.dist <= 0.02) return roadSurfaceY(nr.road.cls);
      if (nr.dist < sidewalkWidthFor(nr.road.cls)) return Math.max(sidewalkYFor(nr.road), this.floorAt(x, z));
    }
    return Math.max(0.014, this.floorAt(x, z));
  }

  private classify(x: number, z: number): number {
    if (this.world.isInsideAnyRoad(x, z, 0.14)) return 1;
    if (this.blockedByBuilding(x, z, 0.3)) return 2;
    if (this.solidAt(x, z, 0.3)) return 2;
    if (this.world.isWaterAt(x, z)) return 2;
    return 0;
  }

  /* ================================================================ pavement routes ================================================================ */

  private getRoute(roadIdx: number, side: number): Route | null {
    const key = roadIdx * 2 + (side > 0 ? 1 : 0);
    let r = this.routeCache.get(key);
    if (r) return r.ok ? r : null;
    r = this.buildRoute(this.world.roads[roadIdx], side, 1.2);
    this.routeCache.set(key, r);
    if (r.ok && r.cross >= 0 && !r.listed) { r.listed = true; this.crossRoutes.push(r); }
    return r.ok ? r : null;
  }

  /**
   * Offset polyline along one pavement, split into the stretches that are really walkable. Stretches are
   * joined by gaps; a gap over a signalised carriageway becomes a crossing.
   */
  private buildRoute(road: Road, side: number, lateral: number): Route {
    const world = this.world;
    const route: Route = { road, side, lateral, runs: [], gaps: [], y: sidewalkYFor(road), ok: false, cross: -1, listed: false };
    const n = road.pts.length / 2;
    if (n < 2 || road.length < 8) return route;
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
          sc = Math.min(1.8, Math.max(1, 1 / Math.max(0.5, nx * a1x + nz * a1z)));
        }
      } else if (h1) { nx = a1x; nz = a1z; } else if (h2) { nx = a2x; nz = a2z; }
      lx[i] = nx * sc; lz[i] = nz * sc;
    }
    const half = road.width / 2 + lateral;
    const STEP = 1.2;
    const px: number[] = [], pz: number[] = [], ps: number[] = [];
    let sCentre = 0;
    for (let i = 0; i < n - 1; i++) {
      const ax = road.pts[i * 2] + lx[i] * side * half, az = road.pts[i * 2 + 1] + lz[i] * side * half;
      const bx = road.pts[i * 2 + 2] + lx[i + 1] * side * half, bz = road.pts[i * 2 + 3] + lz[i + 1] * side * half;
      const segLen = Math.hypot(road.pts[i * 2 + 2] - road.pts[i * 2], road.pts[i * 2 + 3] - road.pts[i * 2 + 1]);
      const offLen = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.ceil(offLen / STEP));
      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        px.push(ax + (bx - ax) * t); pz.push(az + (bz - az) * t); ps.push(sCentre + segLen * t);
      }
      sCentre += segLen;
    }
    px.push(road.pts[(n - 1) * 2] + lx[n - 1] * side * half);
    pz.push(road.pts[(n - 1) * 2 + 1] + lz[n - 1] * side * half);
    ps.push(sCentre);

    const m = px.length;
    const cls = new Uint8Array(m);
    for (let i = 0; i < m; i++) cls[i] = this.classify(px[i], pz[i]);

    // Maximal runs of free samples become walkable stretches.
    const runRanges: [number, number][] = [];
    for (let i = 0; i < m;) {
      if (cls[i] !== 0) { i++; continue; }
      let j = i;
      while (j + 1 < m && cls[j + 1] === 0) j++;
      if (j - i >= 2) runRanges.push([i, j]);
      i = j + 1;
    }
    let prevEnd = -1;
    for (const [i0, i1] of runRanges) {
      const len = i1 - i0 + 1;
      const pts = new Float32Array(len * 2);
      const cum = new Float32Array(len);
      for (let k = 0; k < len; k++) {
        pts[k * 2] = px[i0 + k]; pts[k * 2 + 1] = pz[i0 + k];
        if (k > 0) cum[k] = cum[k - 1] + Math.hypot(px[i0 + k] - px[i0 + k - 1], pz[i0 + k] - pz[i0 + k - 1]);
      }
      if (cum[len - 1] < 3) continue;
      const run: Run = { pts, cum, total: cum[len - 1] };
      route.runs.push(run);
      if (route.runs.length > 1) {
        route.gaps.push(this.buildGap(route, route.runs[route.runs.length - 2], run, cls, prevEnd, i0));
      }
      prevEnd = i1;
    }
    for (let i = 0; i < route.gaps.length; i++) if (route.gaps[i].kind === 1) { route.cross = i; break; }
    route.ok = route.runs.length > 0;
    return route;
  }

  private buildGap(route: Route, a: Run, b: Run, cls: Uint8Array, aEnd: number, bStart: number): Gap {
    const gap: Gap = { kind: 0, why: 0, kx: 0, kz: 0, fx: 0, fz: 0, len: 0, y: 0, bx: 0, bz: 0, bh: 0, hasB: false, ax: 0, az: 0, ah: 0 };
    const an = a.pts.length / 2;
    gap.kx = a.pts[(an - 1) * 2]; gap.kz = a.pts[(an - 1) * 2 + 1];
    gap.fx = b.pts[0]; gap.fz = b.pts[1];
    gap.len = Math.hypot(gap.fx - gap.kx, gap.fz - gap.kz);
    if (gap.len < 2.5 || gap.len > 30) { gap.why = 1; return gap; }
    // The whole gap must be carriageway (not a wall, not open pavement).
    for (let i = aEnd + 1; i < bStart; i++) if (cls[i] !== 1) { gap.why = 2; return gap; }
    const mx = (gap.kx + gap.fx) * 0.5, mz = (gap.kz + gap.fz) * 0.5;
    const crossed = this.world.nearestRoad(mx, mz, 3);
    if (!crossed.road || crossed.road.idx === route.road.idx || crossed.road.cls < 2 || crossed.road.cls > 8) { gap.why = 3; return gap; }
    gap.y = roadSurfaceY(crossed.road.cls);
    if (!this.signals) { gap.why = 4; return gap; }
    // Probe on the crossed road, a little before the junction, heading into it. The road's own
    // direction is more reliable than the perpendicular of the crossing.
    const dx = (gap.fx - gap.kx) / gap.len, dz = (gap.fz - gap.kz) / gap.len;
    const cr = crossed.road;
    let segD = 1e9, ux = -dz, uz = dx;
    for (let i = 0; i + 3 < cr.pts.length; i += 2) {
      const ax = cr.pts[i], az = cr.pts[i + 1], sx = cr.pts[i + 2] - ax, sz = cr.pts[i + 3] - az;
      const l2 = sx * sx + sz * sz;
      if (l2 < 1e-6) continue;
      let t = ((mx - ax) * sx + (mz - az) * sz) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(ax + sx * t - mx, az + sz * t - mz);
      if (d < segD) { segD = d; const l = Math.sqrt(l2); ux = sx / l; uz = sz / l; }
    }
    const probes: [number, number, number][] = [
      [mx - ux * 9, mz - uz * 9, Math.atan2(uz, ux)],
      [mx + ux * 9, mz + uz * 9, Math.atan2(-uz, -ux)],
      [mx + dz * 9, mz - dx * 9, Math.atan2(-dx, dz)],
      [mx - dz * 9, mz + dx * 9, Math.atan2(dx, -dz)],
    ];
    for (const [px2, pz2, h] of probes) {
      if (this.signals.stateFor(px2, pz2, h, 40) !== null) { gap.bx = px2; gap.bz = pz2; gap.bh = h; gap.hasB = true; break; }
    }
    if (!gap.hasB) { gap.why = 5; return gap; }
    // Probe on our own road, heading into the junction along the pavement direction.
    const ah = Math.atan2(dz, dx);
    const ax2 = gap.kx - dx * 6, az2 = gap.kz - dz * 6;
    if (this.signals.stateFor(ax2, az2, ah, 40) === null) { gap.why = 6; return gap; }
    gap.ax = ax2; gap.az = az2; gap.ah = ah;
    gap.kind = 1;
    return gap;
  }

  /* ================================================================ spawning ================================================================ */

  private sampleRun(p: Person): void {
    const run = p.route!.runs[p.run];
    const pts = run.pts, cum = run.cum;
    const last = cum.length - 2;
    let i = p.seg > last ? last : p.seg;
    while (i > 0 && cum[i] > p.s) i--;
    while (i < last && cum[i + 1] < p.s) i++;
    p.seg = i;
    const a = i * 2, b = a + 2;
    const segLen = Math.max(1e-4, cum[i + 1] - cum[i]);
    const t = (p.s - cum[i]) / segLen;
    const x1 = pts[a], z1 = pts[a + 1], x2 = pts[b], z2 = pts[b + 1];
    p.x = x1 + (x2 - x1) * t; p.z = z1 + (z2 - z1) * t;
    p.tx = (x2 - x1) / segLen; p.tz = (z2 - z1) / segLen;
    // Preserve a shoulder width between opposing streams along the pavement.
    p.x -= p.tz * p.dir * 0.34;
    p.z += p.tx * p.dir * 0.34;
  }

  private occupied(p: Person): boolean {
    for (let i = 0; i < this.walkerCount; i++) {
      const q = this.people[i];
      if (q === p || q.mode === MODE_DEAD) continue;
      if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 < 1.1 ** 2) return true;
    }
    return false;
  }

  /** Drop a walker on a pavement near the player. */
  private spawnNear(p: Person, fx: number, fy: number): boolean {
    if (this.crossRoutes.length && this.rng() < 0.16 && this.spawnOnCrossing(p, fx, fy)) return true;
    const samples = this.samples;
    for (let attempt = 0; attempt < 40; attempt++) {
      const ang = this.rng() * Math.PI * 2;
      const rad = 14 + this.rng() * 100;
      const qx = fx + Math.cos(ang) * rad, qy = fy + Math.sin(ang) * rad;
      const cx = Math.floor(qx / SAMPLE_CELL), cy = Math.floor(qy / SAMPLE_CELL);
      let best = -1, bestD = 1e9;
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
        const arr = this.sampleGrid.get((cx + ox + 4096) * 8192 + (cy + oy + 4096));
        if (!arr) continue;
        for (let k = 0; k < arr.length; k++) {
          const si = arr[k] * 5;
          const d = Math.hypot(samples[si] - qx, samples[si + 1] - qy);
          if (d < bestD) { bestD = d; best = arr[k]; }
        }
      }
      if (best < 0 || bestD > 60) continue;
      const si = best * 5;
      const route = this.getRoute(samples[si + 2], samples[si + 3]);
      if (!route) continue;
      // Pick the stretch of that pavement closest to the sample.
      let runIdx = 0, runS = 0, runD = 1e9;
      for (let r = 0; r < route.runs.length; r++) {
        const run = route.runs[r];
        for (let k = 0; k < run.pts.length; k += 2) {
          const d = Math.hypot(run.pts[k] - samples[si], run.pts[k + 1] - samples[si + 1]);
          if (d < runD) { runD = d; runIdx = r; runS = run.cum[k >> 1]; }
        }
      }
      if (runD > 4) continue;
      p.route = route; p.run = runIdx; p.s = runS; p.seg = 0;
      p.dir = route.cross >= 0 ? (runIdx <= route.cross ? 1 : -1) : this.rng() < 0.5 ? 1 : -1;
      p.mode = MODE_WALK;
      p.gap = null;
      this.sampleRun(p);
      const d = Math.hypot(p.x - fx, p.z - fy);
      if (d < 12 || d > 122 || this.occupied(p)) continue;
      p.stopped = false;
      p.y = route.y;
      p.heading = Math.atan2(p.tz * p.dir, p.tx * p.dir);
      p.dodgeX = 0; p.dodgeZ = 0;
      return true;
    }
    p.mode = MODE_DEAD;
    return false;
  }

  /**
   * Put a walker on a pavement that leads to a signalised crossing, heading for the kerb, so the
   * crowd actually uses the crossings instead of only ever pacing up and down one block.
   */
  private spawnOnCrossing(p: Person, fx: number, fy: number): boolean {
    for (let attempt = 0; attempt < 5; attempt++) {
      const ang = this.rng() * Math.PI * 2;
      const rad = 14 + this.rng() * 96;
      const qx = fx + Math.cos(ang) * rad, qy = fy + Math.sin(ang) * rad;
      const route = this.crossRoutes[Math.floor(this.rng() * this.crossRoutes.length)];
      let runIdx = -1, runS = 0, bestD = 1e9;
      for (let r = 0; r < route.runs.length; r++) {
        const run = route.runs[r];
        for (let k = 0; k < run.pts.length; k += 2) {
          const d = Math.hypot(run.pts[k] - qx, run.pts[k + 1] - qy);
          if (d < bestD) { bestD = d; runIdx = r; runS = run.cum[k >> 1]; }
        }
      }
      if (runIdx < 0 || bestD > 45) continue;
      p.route = route; p.run = runIdx; p.s = runS; p.seg = 0;
      p.dir = runIdx <= route.cross ? 1 : -1;
      p.mode = MODE_WALK;
      p.gap = null;
      this.sampleRun(p);
      const d = Math.hypot(p.x - fx, p.z - fy);
      if (d < 12 || d > 122 || this.occupied(p)) continue;
      p.stopped = false;
      p.y = route.y;
      p.heading = Math.atan2(p.tz * p.dir, p.tx * p.dir);
      p.dodgeX = 0; p.dodgeZ = 0;
      return true;
    }
    return false;
  }

  /** Build the pavements around a point so the first walkers already know the nearby crossings. */
  private warmRoutes(fx: number, fy: number): void {
    for (const r of this.world.roads) {
      if (r.cls === 0 || r.cls === 1 || r.cls === 9 || r.length < 10) continue;
      if (r.maxX < fx - 150 || r.minX > fx + 150 || r.maxY < fy - 150 || r.minY > fy + 150) continue;
      this.getRoute(r.idx, 1);
      this.getRoute(r.idx, -1);
    }
  }

  /* ================================================================ landmark crowds ================================================================ */

  private buildCrowds(): void {
    if (!this.sites.length) return;
    let next = this.walkerCount;
    const taken: number[] = [];
    const freeSpot = (x: number, z: number): boolean => {
      for (let i = 0; i < taken.length; i += 2) {
        if (Math.hypot(taken[i] - x, taken[i + 1] - z) < CROWD_GAP) return false;
      }
      return this.isFree(x, z, 0.32);
    };
    const take = (x: number, z: number): Person | null => {
      if (next >= this.people.length) return null;
      const p = this.people[next++];
      taken.push(x, z);
      p.x = x; p.z = z; p.y = this.groundY(x, z);
      p.gyX = x; p.gyZ = z;
      p.mode = MODE_STAND;
      p.idle = this.rng() * 20;
      p.pause = 0;
      p.gesture = 0;
      p.gestureWait = 2 + this.rng() * 8;
      p.dodgeX = 0; p.dodgeZ = 0;
      return p;
    };
    const inSite = (s: CrowdSite, x: number, z: number): boolean => {
      const ex = (x - s.x) / s.rx, ey = (z - s.y) / s.ry;
      return ex * ex + ey * ey <= 1;
    };
    const solidFallback = (s: CrowdSite, x: number, z: number): boolean => {
      if (this.raster.size) return false;
      const ex = (x - s.x) / s.sx, ey = (z - s.y) / s.sy;
      return ex * ex + ey * ey < 1;
    };
    const point = (s: CrowdSite): [number, number] | null => {
      for (let k = 0; k < 26; k++) {
        const a = this.rng() * Math.PI * 2, r = Math.sqrt(0.1 + this.rng() * 0.9);
        const x = s.x + Math.cos(a) * r * s.rx, z = s.y + Math.sin(a) * r * s.ry;
        if (!inSite(s, x, z) || solidFallback(s, x, z)) continue;
        if (freeSpot(x, z)) return [x, z];
      }
      return null;
    };

    for (const s of this.sites) {
      const want = Math.round(s.share * (this.people.length - this.walkerCount));
      if (want <= 0) continue;
      const start = next;
      // A short queue on the entrance side (the model's local +Z), facing the building.
      for (let rot = 0; rot < 8 && next - start < Math.min(want, 6); rot++) {
        const ang = s.yaw + (rot % 2 === 0 ? 1 : -1) * Math.ceil(rot / 2) * 0.42;
        const dx = Math.sin(ang), dz = Math.cos(ang);
        // Walk outward from the anchor until the ground is free, then stand the queue there.
        let base = -1;
        const reach = Math.min(s.rx, s.ry);
        for (let off = 3; off < reach; off += 1) {
          const x = s.x + dx * off, z = s.y + dz * off;
          if (inSite(s, x, z) && !solidFallback(s, x, z) && freeSpot(x, z)) { base = off; break; }
        }
        if (base < 0) continue;
        const line: [number, number][] = [];
        for (let q = 0; q < 5; q++) {
          const off = base + q * 0.8;
          const x = s.x + dx * off, z = s.y + dz * off;
          if (!inSite(s, x, z) || solidFallback(s, x, z) || !freeSpot(x, z)) break;
          line.push([x, z]);
        }
        if (line.length < 2) continue;
        for (const [x, z] of line) {
          const p = take(x, z);
          if (!p) break;
          p.face = Math.atan2(s.y - z, s.x - x);
          p.heading = p.face;
        }
        break;
      }
      // Standing groups facing each other.
      // A narrow apron may admit a centre but none of the surrounding group.
      for (let tries = 0; tries < want * 3 && next < this.total && next - start < Math.round(want * 0.62); tries++) {
        const c = point(s);
        if (!c) break;
        const size = 2 + Math.floor(this.rng() * 3);
        const r = 0.5 + this.rng() * 0.3;
        const a0 = this.rng() * Math.PI * 2;
        for (let k = 0; k < size; k++) {
          const a = a0 + (k / size) * Math.PI * 2 + (this.rng() - 0.5) * 0.5;
          const x = c[0] + Math.cos(a) * r, z = c[1] + Math.sin(a) * r;
          if (!inSite(s, x, z) || solidFallback(s, x, z) || !freeSpot(x, z)) continue;
          const p = take(x, z);
          if (!p) break;
          p.face = Math.atan2(c[1] - z, c[0] - x);
          p.heading = p.face;
        }
      }
      // Strollers wandering between free points.
      while (next < this.total && next - start < want) {
        const c = point(s);
        if (!c) break;
        const p = take(c[0], c[1]);
        if (!p) break;
        p.mode = MODE_STROLL;
        this.retargetStroller(p);
        p.pause = this.rng() * 3;
        p.face = this.rng() * Math.PI * 2;
        p.heading = p.face;
      }
    }
  }

  /* ================================================================ per-frame ================================================================ */

  update(dt: number, focus: { x: number; y: number }): void {
    if (dt <= 0) return;
    if (!this.ready) this.prepare(focus);

    const fx = focus.x, fy = focus.y;
    if (this.lastFx > 1e8) { this.lastFx = fx; this.lastFy = fy; }
    const ivx = (fx - this.lastFx) / dt, ivy = (fy - this.lastFy) / dt;
    this.lastFx = fx; this.lastFy = fy;
    const k = dt > 0.02 ? 0.5 : 0.2;
    this.pvx += (ivx - this.pvx) * k;
    this.pvy += (ivy - this.pvy) * k;
    const pSpeed = Math.hypot(this.pvx, this.pvy);
    const carX = fx + this.pvx * 0.55, carZ = fy + this.pvy * 0.55;
    const segX = carX - fx, segZ = carZ - fy;
    const segL2 = segX * segX + segZ * segZ;
    const FAR2 = FAR * FAR, RECYCLE2 = RECYCLE * RECYCLE;

    const people = this.people;
    for (let i = 0; i < people.length; i++) {
      const p = people[i];
      if (p.mode === MODE_DEAD) {
        // A walker whose spawn failed tries again a little later.
        if (i < this.walkerCount) {
          p.retry -= dt;
          if (p.retry <= 0) {
            p.retry = 1.2 + this.rng() * 1.5;
            if (!this.spawnNear(p, fx, fy)) continue;
          } else continue;
        } else continue;
      }
      const dx = p.x - fx, dz = p.z - fy;
      const d2 = dx * dx + dz * dz;

      if (p.mode === MODE_WALK) {
        if (d2 > RECYCLE2) { if (!this.spawnNear(p, fx, fy)) { p.mode = MODE_DEAD; p.retry = 1; continue; } }
        else this.walk(p, dt);
      } else if (p.mode === MODE_WAIT) this.waitAtKerb(p, dt);
      else if (p.mode === MODE_CROSS) this.cross(p, dt);
      else if (p.mode === MODE_STAND) {
        p.idle += dt;
        if (p.gesture > 0) p.gesture -= dt;
        else {
          p.gestureWait -= dt;
          if (p.gestureWait <= 0) {
            p.gesture = 1.1 + this.rng() * 1.3;
            p.gestureSide = this.rng() < 0.5 ? 1 : -1;
            p.gestureWait = 5 + this.rng() * 9;
          }
        }
        p.heading = p.face + Math.sin(p.idle * 0.7) * 0.16;
      } else if (p.mode === MODE_STROLL) this.stroll(p, dt);

      // Step aside for the player's car.
      let dodging = false;
      if (d2 < 900) {
        let t = segL2 > 1e-6 ? ((p.x - fx) * segX + (p.z - fy) * segZ) / segL2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = p.x - (fx + segX * t), qz = p.z - (fy + segZ * t);
        const dist = Math.hypot(qx, qz);
        let wantX = 0, wantZ = 0;
        if (dist < 3.1) {
          let nx: number, nz: number;
          if (pSpeed > 1) { nx = -this.pvy / pSpeed; nz = this.pvx / pSpeed; } else { const l = Math.hypot(dx, dz) || 1; nx = dx / l; nz = dz / l; }
          const side = (p.x - fx) * nx + (p.z - fy) * nz >= 0 ? 1 : -1;
          const push = Math.min(2.4, 3.3 - dist);
          wantX = nx * side * push; wantZ = nz * side * push;
          // Never dodge into a wall or out into the carriageway (unless already crossing it).
          const onRoad = p.mode === MODE_CROSS;
          if (!this.isFree(p.x + wantX, p.z + wantZ, 0.28, onRoad)) {
            if (this.isFree(p.x - wantX, p.z - wantZ, 0.28, onRoad)) { wantX = -wantX; wantZ = -wantZ; } else { wantX = 0; wantZ = 0; }
          }
        }
        const rate = (wantX !== 0 || wantZ !== 0 ? 4.6 : 1.5) * dt;
        const ddx = wantX - p.dodgeX, ddz = wantZ - p.dodgeZ;
        const dl = Math.hypot(ddx, ddz);
        if (dl > 1e-4) {
          const step = Math.min(dl, rate);
          p.dodgeX += (ddx / dl) * step; p.dodgeZ += (ddz / dl) * step;
        }
        dodging = Math.abs(p.dodgeX) + Math.abs(p.dodgeZ) > 0.06;
      } else if (p.dodgeX !== 0 || p.dodgeZ !== 0) {
        p.dodgeX = 0; p.dodgeZ = 0;
      }

      // Pose.
      const far = d2 > FAR2;
      const px = p.x + p.dodgeX, pz = p.z + p.dodgeZ;
      let heading = p.heading;
      let swing = 0, armSwing = 0;
      const moving = dodging || (!far && ((p.mode === MODE_WALK && !p.stopped) || p.mode === MODE_CROSS || (p.mode === MODE_STROLL && p.pause <= 0)));
      if (dodging) {
        heading = Math.atan2(p.dodgeZ, p.dodgeX);
        p.phase += dt * 9;
        swing = Math.sin(p.phase) * 0.5; armSwing = swing * 0.7;
      } else if (!far) {
        if (moving) {
          const amp = p.mode === MODE_CROSS ? 0.42 : p.mode === MODE_STROLL ? 0.25 : p.look.elder ? 0.26 : 0.34;
          swing = Math.sin(p.phase) * amp;
          armSwing = Math.sin(p.phase) * amp * 0.75;
        } else if (p.mode === MODE_STAND || p.mode === MODE_STROLL) {
          armSwing = Math.sin(p.idle * 0.9) * 0.05;
        }
      }
      if (far) {
        // Static pose: only rewrite the instance matrices when the person actually moved.
        if (Math.abs(px - p.wx) < 0.02 && Math.abs(pz - p.wz) < 0.02 && Math.abs(heading - p.wh) < 0.02 && p.wq === 1) continue;
      }
      this.writePose(p, px, pz, heading, swing, armSwing, moving);
      p.wx = px; p.wz = pz; p.wh = heading; p.wq = far ? 1 : 0;
    }

    for (const pm of this.bodies) pm.mesh.instanceMatrix.needsUpdate = true;
    for (const pm of this.legs) pm.mesh.instanceMatrix.needsUpdate = true;
    for (const pm of this.arms) pm.mesh.instanceMatrix.needsUpdate = true;
    this.hair.mesh.instanceMatrix.needsUpdate = true;
    this.hat.mesh.instanceMatrix.needsUpdate = true;
    this.bag.mesh.instanceMatrix.needsUpdate = true;
  }

  private prepare(focus: { x: number; y: number }): void {
    this.ready = true;
    this.buildRaster();
    this.buildCrowds();
    this.warmRoutes(focus.x, focus.y);
    for (let i = 0; i < this.walkerCount; i++) {
      const p = this.people[i];
      if (!this.spawnNear(p, focus.x, focus.y)) p.mode = MODE_DEAD;
    }
  }

  private walk(p: Person, dt: number): void {
    const route = p.route!;
    const run = route.runs[p.run];
    // Waiting people occupy the head of the line. Followers advance only
    // through the space that has opened up since the preceding step.
    let step = p.speed * dt;
    for (let i = 0; i < this.walkerCount; i++) {
      const q = this.people[i];
      if (q.route !== route || q.run !== p.run || q.dir !== p.dir || q === p) continue;
      if (q.mode !== MODE_WALK && q.mode !== MODE_WAIT) continue;
      const ahead = (q.s - p.s) * p.dir;
      if (ahead > 0) step = Math.min(step, Math.max(0, ahead - 0.83));
    }
    p.stopped = step < dt * 0.04;
    if (p.stopped) return;
    p.s += p.dir * step;
    p.phase += step * 4.35 / p.look.build;
    let atEnd = false;
    if (p.s >= run.total) { p.s = run.total; atEnd = true; } else if (p.s <= 0) { p.s = 0; }
    if (atEnd || p.s <= 0) {
      const gap = atEnd ? route.gaps[p.run] : p.run > 0 ? route.gaps[p.run - 1] : null;
      if (gap && gap.kind === 1) {
        p.mode = MODE_WAIT;
        p.gap = gap;
        p.gapFwd = atEnd;
        p.waitT = 0; p.okT = 0; p.sigT = 0;
        p.waitDelay = 0.35 + this.rng() * 0.85;
        p.hurry = false;
        this.sampleRun(p);
        const gx = atEnd ? gap.fx - gap.kx : gap.kx - gap.fx;
        const gz = atEnd ? gap.fz - gap.kz : gap.kz - gap.fz;
        p.heading = Math.atan2(gz, gx);
        p.y = route.y;
        return;
      }
      p.dir = atEnd ? -1 : 1;
    }
    this.sampleRun(p);
    p.heading = Math.atan2(p.tz * p.dir, p.tx * p.dir);
    p.y = route.y;
  }

  private waitAtKerb(p: Person, dt: number): void {
    const gap = p.gap!;
    p.waitT += dt;
    p.sigT -= dt;
    if (p.sigT <= 0) {
      p.sigT = 0.25;
      const sB = this.signals ? this.signals.stateFor(gap.bx, gap.bz, gap.bh, 40) : null;
      const sA = this.signals ? this.signals.stateFor(gap.ax, gap.az, gap.ah, 40) : null;
      p.hurry = sA !== 'green';
      if (sB === 'red' && sA === 'green') p.okT += 0.25; else p.okT = 0;
    }
    if (p.okT >= p.waitDelay) {
      p.mode = MODE_CROSS;
      p.crossed = 0;
      p.y = gap.y;
      return;
    }
    if (p.waitT > 45) {
      // Signal never gave a usable phase: give up and turn back.
      p.mode = MODE_WALK;
      p.dir = p.dir === 1 ? -1 : 1;
      p.gap = null;
    }
  }

  private cross(p: Person, dt: number): void {
    const gap = p.gap!;
    const speed = p.speed * (p.hurry ? 1.75 : 1.25);
    let step = speed * dt;
    for (let i = 0; i < this.walkerCount; i++) {
      const q = this.people[i];
      if (q.gap !== gap || q.mode !== MODE_CROSS || q.gapFwd !== p.gapFwd) continue;
      const ahead = q.crossed - p.crossed;
      if (ahead > 0) step = Math.min(step, Math.max(0, ahead - 0.83));
    }
    p.crossed += step;
    p.phase += step * 4.35 / p.look.build;
    p.sigT -= dt;
    if (p.sigT <= 0) {
      p.sigT = 0.3;
      const sA = this.signals ? this.signals.stateFor(gap.ax, gap.az, gap.ah, 40) : null;
      p.hurry = sA !== 'green';
    }
    if (p.crossed >= gap.len) {
      const route = p.route!;
      if (p.gapFwd) { p.run += 1; p.s = 0; p.dir = 1; } else { p.run -= 1; p.s = route.runs[p.run].total; p.dir = -1; }
      p.seg = 0;
      p.mode = MODE_WALK;
      p.gap = null;
      p.y = route.y;
      this.sampleRun(p);
      p.heading = Math.atan2(p.tz * p.dir, p.tx * p.dir);
      return;
    }
    const dx = (gap.fx - gap.kx) / gap.len * p.dir;
    const dz = (gap.fz - gap.kz) / gap.len * p.dir;
    p.x = (p.gapFwd ? gap.kx : gap.fx) + dx * p.crossed - dz * 0.34;
    p.z = (p.gapFwd ? gap.kz : gap.fz) + dz * p.crossed + dx * 0.34;
    p.heading = Math.atan2(dz, dx);
  }

  private stroll(p: Person, dt: number): void {
    p.idle += dt;
    if (p.pause > 0) {
      p.pause -= dt;
      p.heading = p.face + Math.sin(p.idle * 0.7) * 0.2;
      return;
    }
    const dx = p.stx - p.x, dz = p.stz - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.35) {
      this.retargetStroller(p);
      p.pause = 1.5 + this.rng() * 6;
      p.face = p.heading;
      return;
    }
    const speed = p.speed * 0.72;
    p.phase += dt * speed * 4.35 / p.look.build;
    const nx = p.x + (dx / d) * speed * dt, nz = p.z + (dz / d) * speed * dt;
    if (!this.isFree(nx, nz, 0.3)) {
      // Blocked (or the player squeezed us against something): pick another spot.
      this.retargetStroller(p);
      return;
    }
    p.x = nx; p.z = nz;
    p.heading = Math.atan2(dz, dx);
    if (Math.abs(p.x - p.gyX) + Math.abs(p.z - p.gyZ) > 2) {
      p.gyX = p.x; p.gyZ = p.z;
      p.y = this.groundY(p.x, p.z);
    }
  }

  private retargetStroller(p: Person): void {
    const site = this.siteAt(p.x, p.z);
    p.pause = 0.6 + this.rng() * 1.5;
    if (!site) return;
    for (let k = 0; k < 12; k++) {
      const a = this.rng() * Math.PI * 2, r = 3 + this.rng() * 22;
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      const ex = (x - site.x) / site.rx, ey = (z - site.y) / site.ry;
      if (ex * ex + ey * ey > 1) continue;
      if (!this.isFree(x, z, 0.32)) continue;
      // Straight line must stay clear.
      let clear = true;
      const steps = Math.ceil(r / 1.2);
      for (let q = 1; q < steps; q++) {
        if (!this.isFree(p.x + ((x - p.x) * q) / steps, p.z + ((z - p.z) * q) / steps, 0.3)) { clear = false; break; }
      }
      if (!clear) continue;
      p.stx = x; p.stz = z;
      p.pause = 0;
      return;
    }
  }

  private siteAt(x: number, z: number): CrowdSite | null {
    for (const s of this.sites) {
      const ex = (x - s.x) / (s.rx + 6), ey = (z - s.y) / (s.ry + 6);
      if (ex * ex + ey * ey <= 1) return s;
    }
    return null;
  }

  /* ================================================================ pose ================================================================ */

  private writePose(p: Person, x: number, z: number, heading: number, swing: number, armSwing: number, moving: boolean): void {
    const l = p.look;
    // Construct both legs in hip space, then lower the pelvis until the
    // lowest heel or toe touches the surface. Never lift both feet at once.
    const lift = moving ? Math.cos(p.phase) : 0;
    let bob = -Infinity;
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? 1 : -1;
      const bend = moving ? .18 + .75 * Math.max(0, side * lift) : 0;
      const thigh = this.thighs[k].makeRotationZ(side * swing + bend * .54);
      thigh.setPosition(0, HIP_Y, side * HIP_Z);
      const shin = this.shins[k].makeRotationZ(-bend);
      shin.setPosition(0, -THIGH, 0);
      const m = shin.premultiply(thigh).elements;
      // Sole box extends from -.08 to .17 along local X and down to -.4695.
      bob = Math.max(bob, .4695 * m[5] - m[13] - Math.min(-.08 * m[1], .17 * m[1]));
    }
    this.vPos.set(x, p.y + bob * l.height, z);
    this.vScale.set(l.build, l.height, l.build);
    this.qY.setFromAxisAngle(this.up, -heading);
    this.mRoot.compose(this.vPos, this.qY, this.vScale);
    if (l.lean > 0.002) {
      this.mLimb.makeTranslation(0, HIP_Y, 0);
      this.mTmp.makeRotationZ(-l.lean);
      this.mLimb.multiply(this.mTmp);
      this.mTmp.makeTranslation(0, -HIP_Y, 0);
      this.mLimb.multiply(this.mTmp);
      this.mBody.multiplyMatrices(this.mRoot, this.mLimb);
    } else this.mBody.copy(this.mRoot);

    this.bodies[l.bodyV].mesh.setMatrixAt(p.bodySlot, this.mBody);
    if (p.hairSlot >= 0) this.hair.mesh.setMatrixAt(p.hairSlot, this.mBody);
    if (p.hatSlot >= 0) this.hat.mesh.setMatrixAt(p.hatSlot, this.mBody);
    if (p.bagSlot >= 0) this.bag.mesh.setMatrixAt(p.bagSlot, this.mBody);

    for (let k = 0; k < 2; k++) {
      this.legs[0].mesh.setMatrixAt(p.legSlot + k, this.thighs[k].premultiply(this.mRoot));
      this.legs[1].mesh.setMatrixAt(p.legSlot + k, this.shins[k].premultiply(this.mRoot));
    }

    const hold = l.bagV === 3 ? 0.25 : 1;
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? 1 : -1;
      let out = l.armOut;
      const talking = p.gesture > 0 && side === p.gestureSide;
      const gesture = talking ? Math.min(1, p.gesture * 4) : 0;
      out += gesture * (.36 + Math.sin(p.gesture * 3.1) * .18);
      const a = k === 0 ? -armSwing : armSwing * hold;
      const bend = side < 0 && l.bagV === 3 ? .08
        : .22 + Math.max(0, a) * .95 + gesture * (.92 + Math.sin(p.gesture * 6) * .27);
      this.mLimb.makeTranslation(0, SHOULDER_Y, side * SHOULDER_Z);
      this.mTmp.makeRotationZ(a - .09);
      this.mLimb.multiply(this.mTmp);
      this.mTmp.makeRotationX(side * -out);
      this.mLimb.multiply(this.mTmp);
      this.mLimb.premultiply(this.mBody);
      this.arms[0].mesh.setMatrixAt(p.armSlot + k, this.mLimb);
      this.mLimb.multiply(this.mTmp.makeTranslation(0, -UPPER_ARM, 0));
      this.mLimb.multiply(this.mTmp.makeRotationZ(bend));
      this.arms[1].mesh.setMatrixAt(p.armSlot + k, this.mLimb);
    }
  }

  dispose(): void {
    for (const pm of [...this.bodies, ...this.legs, ...this.arms, this.hair, this.hat, this.bag]) disposePartMesh(pm);
    this.material.dispose();
    this.group.clear();
  }
}
