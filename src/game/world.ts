import { parkingMix, usModel } from './usTraffic';
import { Solids } from './solids';
import { PointGrid } from './pointGrid';
import type { RawArea, RawBuilding, RawCityData, RawLandmark, RawLook, RawRoad } from '../types';
import { clamp, hashString } from '../utils';

export const ROAD_CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'living_street', 'service', 'unclassified', 'link'] as const;
// 0 grass, 1 forest, 2 park, 3 garden, 4 pitch, 5 sand, 6 cemetery, 7 plaza, 8 water
export const AREA_KINDS = ['grass', 'forest', 'park', 'garden', 'pitch', 'sand', 'cemetery', 'plaza', 'water'] as const;

/** Multiplier on edge length for routing: prefer main roads slightly, penalise alleys/service lanes. */
const CLASS_COST = [0.9, 0.9, 0.92, 0.95, 1.0, 1.05, 1.15, 1.35, 1.05, 1.0];
/** Lee County: 25 mph lanes between 45 mph highways, so stay on the highway rather than cut through someone's subdivision. */
const SUBURB_COST = [0.62, 0.66, 0.7, 0.8, 0.95, 1.35, 1.5, 2, 1.3, 0.8];
const MIN_COST = 0.62;
/** Width in metres of the pavement laid along a street of this class. */
export function sidewalkWidthFor(cls: number): number {
  return cls <= 2 ? 3.8 : cls <= 4 ? 3.15 : cls === 7 ? 2.0 : 2.55;
}

/** Cost multiplier for driving against a one-way street, used only when no legal route exists. */
const WRONG_WAY_COST = 12;
/** A stop or spawn may shift this much further away to sit on a street that can be driven to and from legally. */
const LEGAL_SNAP_SLACK = 25;

export interface Road {
  idx: number;
  cls: number;
  width: number;
  nameIdx: number;
  name: string;
  oneway: boolean;
  pts: number[];
  path: Path2D;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  length: number;
  hash: number;
  /** Kerbside parking exists on the left / right of the point order (filled in by buildParkedCars). */
  parkL: boolean;
  parkR: boolean;
  /** Mapped surface: true = cobbles or setts, false = asphalt, undefined = not mapped. */
  cobbled?: boolean;
  /** Mapped lane count, 0 when unknown. */
  lanes: number;
  /** A brick turn lane runs down the middle, with one lane either side. */
  centreLane: boolean;
  /** Surveyed filling of the median on the left, one letter every 8 m. */
  median: string;
  /** Surveyed kerbside pavement (bit 1 left, bit 2 right); undefined = laid by street class. */
  kerbs?: number;
  /** Surveyed shoulders and turn lanes, left and right: metres of extra tarmac every PAVE_STEP metres. */
  pave: [number[], number[]] | null;
  /** Metres above the surrounding land at each point, for bridges and their approaches. */
  lift: Float32Array | null;
  bridge: boolean;
  /** Speed limit in mph: the posted one, or what a street of this class usually has in Florida. Only Lee County has these. */
  limit: number;
}

export interface Building {
  idx: number;
  pts: number[];
  path: Path2D;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  cx: number;
  cy: number;
  area: number;
  h: number;
  landmark: boolean;
  colorIdx: number;
  name?: string;
  /** Mapped colours, materials, roof and courtyards (empty when the map has none). */
  look: RawLook;
  /** Collision footprint only: its shape is drawn by the building parts that reference it. */
  outlineOnly: boolean;
}

export interface Area {
  idx: number;
  pts: number[];
  path: Path2D;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  cx: number;
  cy: number;
  kind: number;
  area: number;
  name?: string;
  /** Holes, such as islands in the sea. */
  holes: number[][];
}

export interface Waterway {
  pts: number[];
  width: number;
  path: Path2D;
}

export interface ParkedCar {
  x: number;
  y: number;
  heading: number;
  variant: number;
  colorIdx: number;
  scale: number;
}

export interface GameLandmark {
  id: string;
  name: string;
  local?: string;
  kind: string;
  blurb: string;
  x: number;
  y: number;
  node: number;
  roadX: number;
  roadY: number;
  roadDist: number;
}

const PAVE_STEP = 8;

interface RoadSeg {
  roadIdx: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  halfW: number;
  cls: number;
  /** Index of the segment's first point within its road, and the distance driven to get there. */
  at: number;
  from: number;
}

export interface LampSite {
  x: number; y: number;
  /** The arm points along (sin, cos) of this. */
  angle: number;
  /** Bracketed to a timber power pole instead of standing on its own post. */
  wood?: boolean;
}

export interface UtilityPole {
  x: number; y: number;
  /** Away from the road. */
  nx: number; ny: number;
  main: boolean; road: number;
  /** Wires run from the previous pole in the list. */
  linked: boolean;
}

export interface AdjEdge {
  to: number;
  len: number;
  cost: number;
  cls: number;
  w: number;
  roadIdx: number;
  /** 0 = two-way, +1 = this directed edge follows a one-way road, -1 = it runs against one. */
  oneway: number;
  /** True when this directed edge runs in the road's own point order. */
  fwd: boolean;
}

export interface Route {
  nodes: number[];
  pts: number[]; // flat coords
  length: number; // metres along route
  cost: number;
}

export interface RouteProgress {
  segIndex: number; // index into route.points pairs (0..n-2)
  sAlong: number; // metres from route start
  distToRoute: number;
}

export interface NearestRoad {
  dist: number;
  onRoad: boolean;
  road: Road | null;
  name: string;
}

const CELL = 32;
const B_CELL = 44;

function ckey(cx: number, cy: number): number {
  return (cx + 4096) * 8192 + (cy + 4096);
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

function polyArea(pts: number[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    a += pts[j] * pts[i + 1] - pts[i] * pts[j + 1];
  }
  return Math.abs(a) / 2;
}

function polyBBox(pts: number[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i], y = pts[i + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function polyCentroid(pts: number[]): [number, number] {
  let x = 0, y = 0, a = 0;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const f = pts[j] * pts[i + 1] - pts[i] * pts[j + 1];
    x += (pts[j] + pts[i]) * f;
    y += (pts[j + 1] + pts[i + 1]) * f;
    a += f;
  }
  if (Math.abs(a) < 1e-5) {
    let sx = 0, sy = 0;
    for (let i = 0; i < pts.length; i += 2) { sx += pts[i]; sy += pts[i + 1]; }
    return [sx / (pts.length / 2), sy / (pts.length / 2)];
  }
  return [x / (3 * a), y / (3 * a)];
}

function makePolyPath(pts: number[], holes: number[][] = []): Path2D {
  if (holes.length) {
    // Fill with the even-odd rule: islands stay dry on the minimap.
    const all = new Path2D();
    for (const ring of [pts, ...holes]) {
      all.moveTo(ring[0], ring[1]);
      for (let i = 2; i + 1 < ring.length; i += 2) all.lineTo(ring[i], ring[i + 1]);
      all.closePath();
    }
    return all;
  }
  const p = new Path2D();
  p.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]);
  p.closePath();
  return p;
}

function makeLinePath(pts: number[]): Path2D {
  const p = new Path2D();
  p.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]);
  return p;
}

function polyLength(pts: number[]): number {
  let l = 0;
  for (let i = 2; i < pts.length; i += 2) l += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  return l;
}

/** Closest point on a segment to (px,py), plus parameter t. */
export function closestOnSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 1e-9 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  const x = x1 + t * dx, y = y1 + t * dy;
  return { x, y, t, dist: Math.hypot(px - x, py - y) };
}

class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size() { return this.vals.length; }
  push(key: number, val: number) {
    this.keys.push(key); this.vals.push(val);
    let i = this.vals.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= this.keys[i]) break;
      [this.keys[p], this.keys[i]] = [this.keys[i], this.keys[p]];
      [this.vals[p], this.vals[i]] = [this.vals[i], this.vals[p]];
      i = p;
    }
  }
  pop(): { key: number; val: number } | null {
    if (!this.vals.length) return null;
    const key = this.keys[0], val = this.vals[0];
    const lk = this.keys.pop()!, lv = this.vals.pop()!;
    if (this.vals.length) {
      this.keys[0] = lk; this.vals[0] = lv;
      let i = 0;
      const n = this.vals.length;
      for (;;) {
        let s = i;
        const l = i * 2 + 1, r = l + 1;
        if (l < n && this.keys[l] < this.keys[s]) s = l;
        if (r < n && this.keys[r] < this.keys[s]) s = r;
        if (s === i) break;
        [this.keys[s], this.keys[i]] = [this.keys[i], this.keys[s]];
        [this.vals[s], this.vals[i]] = [this.vals[i], this.vals[s]];
        i = s;
      }
    }
    return { key, val };
  }
}

export class CityWorld {
  raw: RawCityData;
  roads: Road[] = [];
  buildings: Building[] = [];
  areas: Area[] = [];
  waterways: Waterway[] = [];
  trees: number[] = [];
  parkedCars: ParkedCar[] = [];
  landmarks: GameLandmark[] = [];
  missions: GameLandmark[] = [];

  /** Radius of all real geometry (roads, buildings, trees) plus a small buffer. */
  contentRadius = 1560;
  /** Radius of the walkable/drivable land disc: real city + a green park belt + quay. Beyond it a visible
   *  river ring replaces the old invisible map boundary. */
  playRadius = 1920;
  /** Width of the visible boundary river (metres). */
  waterRingWidth = 260;

  // Graph
  nodeX: number[] = [];
  nodeY: number[] = [];
  adj: AdjEdge[][] = [];
  nodeComp: Int32Array = new Int32Array(0);
  mainComp = -1;
  spawnNode = -1;
  spawnX = 0;
  spawnY = 0;
  spawnHeading = 0;
  compSizes: number[] = [];
  /** 1 for nodes that can legally be driven both to and from everywhere else in the core street network. */
  coreNode: Uint8Array = new Uint8Array(0);
  /** One-way streets reopened to two-way traffic because the map edge cut the loop they belonged to. */
  reopenedRoads: number[] = [];

  // Spatial indices
  private roadGrid = new Map<number, number[]>(); // seg index list
  private segs: RoadSeg[] = [];
  private buildingGrid = new Map<number, number[]>();
  /** Tree trunks and lamp posts, filled in by the scene that draws them. */
  readonly solids = new Solids();
  /** True when the stops are errands to real local businesses instead of the curated postcards. */
  errands = false;
  private parkedGrid = new Map<number, number[]>();
  private waterGrid = new Map<number, number[]>();
  private waterAreas: { area: Area; pts: number[]; path: Path2D; idx: number }[] = [];
  private allNodesInMain: number[] = [];

  constructor(raw: RawCityData) {
    this.raw = raw;
    this.buildRoads(raw.roads, raw.roadNames);
    this.buildAreas(raw.areas);
    this.buildBuildings(raw.buildings);
    this.buildWaterways(raw);
    this.buildSpatial();
    this.clearRoadTrees(raw);
    this.computePlayRadius();
    this.buildGraph(raw);
    this.resolveLandmarks(raw);
    this.connectOneWayNetwork();
    this.buildParkedCars(raw);
  }

  /**
   * Deterministic kerbside parking: cars lined up along both kerbs of ordinary streets, clear of junctions,
   * crossings and buildings. Density depends on the city and street class; the resulting parkL / parkR flags
   * tell the traffic system how much of the carriageway is left for driving.
   */
  private buildParkedCars(raw: RawCityData) {
    const LEFT_HAND_CITIES = new Set(['london', 'tokyo', 'sydney', 'singapore', 'cape-town']);
    const leftHand = LEFT_HAND_CITIES.has(raw.id);
    // Share of the kerb length that is occupied, by city.
    const DENSITY: Record<string, number> = {
      'new-york': 0.86, paris: 0.8, london: 0.72, tokyo: 0.62, sydney: 0.7, rio: 0.66,
      reykjavik: 0.5, 'cape-town': 0.6, rome: 0.78, singapore: 0.5,
      // Florida parks on driveways and in lots; only the old downtown grid has kerbside bays.
      'fort-myers': 0.45, 'cape-coral': 0.06, 'fort-myers-beach': 0.05, sanibel: 0, 'bell-tower': 0, matlacha: 0.05,
    };
    const density = DENSITY[raw.id] ?? (raw.ground ? 0 : 0.65);
    let seed = hashString(raw.id || 'worlddrive') % 100000 + 7;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const crossings = new PointGrid(12, raw.props?.crossings, 3);
    const PCELL = 14;
    // Junction nodes (degree >= 3): nothing parks within 8.5 m of one.
    const JCELL = 20;
    const jgrid = new Map<number, number[]>();
    for (let u = 0; u < this.nodeX.length; u++) {
      if (this.adj[u].length < 3) continue;
      const k = ckey(Math.floor(this.nodeX[u] / JCELL), Math.floor(this.nodeY[u] / JCELL));
      let arr = jgrid.get(k);
      if (!arr) { arr = []; jgrid.set(k, arr); }
      arr.push(u);
    }
    const nearJunction = (x: number, y: number, radius: number): boolean => {
      const cx = Math.floor(x / JCELL), cy = Math.floor(y / JCELL);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const arr = jgrid.get(ckey(cx + ox, cy + oy));
          if (!arr) continue;
          for (const u of arr) if (Math.hypot(this.nodeX[u] - x, this.nodeY[u] - y) < radius) return true;
        }
      }
      return false;
    };
    const pick = parkingMix(raw.id);
    if (raw.bays) this.parkInBays(raw.bays, rnd, pick);
    for (const r of this.roads) {
      // Nobody parks on a Lee County highway or its bridges, or where the survey found no pavement.
      if (raw.ground && (r.cls <= 3 || !r.kerbs)) continue;
      if (r.cls < 2 || r.cls > 7 || r.width < 7.2 || r.length < 24) continue;
      const dens = density * (r.cls === 7 ? 0.3 : r.cls === 6 ? 0.62 : 1);
      const pts = r.pts;
      // Two-way streets need 11 m to park on both sides and still leave a lane each way; narrower ones park on
      // one side only, and below 9 m not at all. One-way streets can park both sides down to 8.8 m.
      let sides: (1 | -1)[] = [1, -1];
      if (r.oneway) { if (r.width < 8.8) sides = [rnd() < 0.5 ? 1 : -1]; }
      else if (r.width < 9) sides = [];
      else if (r.width < 11) sides = [rnd() < 0.5 ? 1 : -1];
      for (const side of sides) {
        let next = 7 + rnd() * 8;
        let total = 0;
        let placed = 0;
        for (let i = 0; i + 3 < pts.length; i += 2) {
          const x1 = pts[i], z1 = pts[i + 1], x2 = pts[i + 2], z2 = pts[i + 3];
          const dx = x2 - x1, dz = z2 - z1;
          const segLen = Math.hypot(dx, dz);
          if (segLen < 0.1) continue;
          const ux = dx / segLen, uz = dz / segLen;
          const nx = -uz, nz = ux; // right of travel in east/south map coordinates
          while (next <= total + segLen) {
            const t = (next - total) / segLen;
            const along = Math.max(0, next - total);
            const lat = side * (r.width / 2 - 1.04);
            const cx = x1 + ux * along + nx * lat;
            const cz = z1 + uz * along + nz * lat;
            let gap = 5.9 + rnd() * 1.6;
            next += gap;
            if (Math.hypot(cx, cz) > this.contentRadius - 3) continue;
            if (rnd() > dens) { next += 5 + rnd() * 9; continue; } // an empty stretch of kerb
            if (nearJunction(cx, cz, 8.5)) continue;
            if (crossings.some(cx, cz, r.width + 6, (x, z) =>
              Math.abs((x - cx) * ux + (z - cz) * uz) < 5.5 &&
              Math.abs((x - cx) * nx + (z - cz) * nz) < r.width / 2 + 1.5)) continue;
            // On a one-way street every car faces the direction of travel; otherwise each kerb faces its own lane.
            const dirSign = r.oneway ? 1 : (leftHand ? -side : side);
            const hx = ux * dirSign, hz = uz * dirSign;
            // Keep the whole car clear of side roads, buildings and existing parked cars.
            let ok = !this.isPointBlocked(cx, cz, 1.15);
            if (ok) {
              for (const off of [-2.1, 0, 2.1]) {
                const px = cx + hx * off, pz = cz + hz * off;
                if (this.isInsideAnyRoad(px, pz, 0.35, r.idx) || this.isPointBlocked(px, pz, 0.55)) { ok = false; break; }
              }
            }
            if (!ok) continue;
            let tooClose = false;
            const ccx = Math.floor(cx / PCELL), ccz = Math.floor(cz / PCELL);
            for (let ox = -1; ox <= 1 && !tooClose; ox++) {
              for (let oy = -1; oy <= 1 && !tooClose; oy++) {
                const arr = this.parkedGrid.get(ckey(ccx + ox, ccz + oy));
                if (!arr) continue;
                for (const pi of arr) {
                  const p = this.parkedCars[pi];
                  gap = Math.min(gap, Math.hypot(p.x - cx, p.y - cz));
                  if (gap < 5.4) { tooClose = true; break; }
                }
              }
            }
            if (tooClose) continue;
            const car: ParkedCar = {
              x: cx, y: cz, heading: Math.atan2(hz, hx), ...pick(rnd(), false, rnd(), rnd(), gap),
            };
            const pi = this.parkedCars.length;
            this.parkedCars.push(car);
            placed++;
            const reach = 2.5;
            for (let gx = Math.floor((cx - reach) / PCELL); gx <= Math.floor((cx + reach) / PCELL); gx++) {
              for (let gz = Math.floor((cz - reach) / PCELL); gz <= Math.floor((cz + reach) / PCELL); gz++) {
                const k = ckey(gx, gz);
                let arr = this.parkedGrid.get(k);
                if (!arr) { arr = []; this.parkedGrid.set(k, arr); }
                arr.push(pi);
              }
            }
          }
          total += segLen;
        }
        if (side === -1) r.parkL = placed > 0; else r.parkR = placed > 0;
      }
    }
  }

  /** Fill a share of the marked parking bays. Drivers mostly pull in nose first. */
  private parkInBays(bays: number[], rnd: () => number, pick: ReturnType<typeof parkingMix>) {
    const PCELL = 14;
    for (let i = 0; i + 2 < bays.length; i += 3) {
      // Whole rows fill up near the shops and thin out towards the edges.
      const busy = 0.34 + 0.3 * Math.sin(bays[i] * 0.031) * Math.sin(bays[i + 1] * 0.027);
      if (rnd() > busy) continue;
      const x = bays[i], y = bays[i + 1], heading = bays[i + 2] * Math.PI / 180 + (rnd() < 0.86 ? 0 : Math.PI) + (rnd() - 0.5) * 0.05, roll = rnd();
      const pi = this.parkedCars.length;
      this.parkedCars.push({ x: x + (rnd() - 0.5) * 0.3, y: y + (rnd() - 0.5) * 0.3, heading, ...pick(roll, true, rnd(), rnd()) });
      for (let gx = Math.floor((x - 2.5) / PCELL); gx <= Math.floor((x + 2.5) / PCELL); gx++) for (let gy = Math.floor((y - 2.5) / PCELL); gy <= Math.floor((y + 2.5) / PCELL); gy++) {
        const k = ckey(gx, gy), arr = this.parkedGrid.get(k);
        if (arr) arr.push(pi); else this.parkedGrid.set(k, [pi]);
      }
    }
  }

  /** Centres of the player's five collision discs along the car, set from the chosen body. */
  private hullOffsets = [-1.24, -0.62, 0, 0.62, 1.24];
  setPlayerHull(halfLength: number): void {
    const end = Math.max(0.9, halfLength - 0.94);
    this.hullOffsets = [-end, -end / 2, 0, end / 2, end];
  }

  /** Resolve the hero hull against static parked cars (oriented boxes, two collision discs each). */
  resolveParkedCollision(x: number, y: number, heading: number): { x: number; y: number; hit: boolean; nx: number; ny: number } {
    if (!this.parkedCars.length) return { x, y, hit: false, nx: 0, ny: 0 };
    const R = 0.94;
    const OFFSETS = this.hullOffsets;
    const fx = Math.cos(heading), fy = Math.sin(heading);
    const PCELL = 14;
    let hit = false, hx = 0, hy = 0;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      const cxCell = Math.floor(x / PCELL), cyCell = Math.floor(y / PCELL);
      const seen = new Set<number>();
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const arr = this.parkedGrid.get(ckey(cxCell + ox, cyCell + oy));
          if (!arr) continue;
          for (const pi of arr) {
            if (seen.has(pi)) continue;
            seen.add(pi);
            const p = this.parkedCars[pi];
            const pf = Math.cos(p.heading), ps = Math.sin(p.heading);
            const prx = -ps, pry = pf;
            const model = p.variant >= 8 ? usModel(p.variant) : undefined;
            const hl = (model ? model.length / 2 : 2.02) * p.scale, hw = (model ? model.width / 2 : .9) * p.scale;
            const distSq = (p.x - x) ** 2 + (p.y - y) ** 2;
            if (distSq > (hl + 3.4) ** 2) continue;
            let hitThis = false;
            for (let k = 0; k < OFFSETS.length; k++) {
              const off = OFFSETS[k];
              const ccx = x + fx * off, ccy = y + fy * off;
              const dx = ccx - p.x, dy = ccy - p.y;
              const lf = dx * pf + dy * ps, lr = dx * prx + dy * pry;
              const qf = Math.max(-hl, Math.min(hl, lf)), qr = Math.max(-hw, Math.min(hw, lr));
              let nf = 0, nr = 0, pen = 0;
              const inside = Math.abs(lf) < hl && Math.abs(lr) < hw;
              if (inside) {
                const faceF = hl - Math.abs(lf), faceR = hw - Math.abs(lr);
                if (faceF < faceR) { nf = lf >= 0 ? 1 : -1; pen = faceF + R; }
                else { nr = lr >= 0 ? 1 : -1; pen = faceR + R; }
              } else {
                const df = lf - qf, dr = lr - qr;
                const d2 = df * df + dr * dr;
                if (d2 >= R * R) continue;
                const d = Math.sqrt(d2) || 1e-4;
                nf = df / d; nr = dr / d; pen = R - d;
              }
              const nx = nf * pf + nr * prx, ny = nf * ps + nr * pry;
              x += nx * (pen + 0.015); y += ny * (pen + 0.015);
              hx += nx; hy += ny;
              hit = true; moved = true; hitThis = true;
            }
            if (hitThis) break; // one car per pass is enough; next pass catches the rest
          }
        }
      }
      if (!moved) break;
    }
    const nl = Math.hypot(hx, hy) || 1;
    return { x, y, hit, nx: hx / nl, ny: hy / nl };
  }

  /** Find the outermost real geometry so the playable land disc encloses the whole dataset. */
  private computePlayRadius() {
    let maxR = 0;
    const scan = (pts: number[]) => {
      for (let i = 0; i + 1 < pts.length; i += 2) {
        const r = Math.hypot(pts[i], pts[i + 1]);
        if (r > maxR) maxR = r;
      }
    };
    for (const b of this.buildings) scan(b.pts);
    for (const r of this.roads) scan(r.pts);
    for (const w of this.waterways) scan(w.pts);
    scan(this.trees);
    // Clip absurd outliers (a few clipped coastal polygons / stray nodes) while keeping all streets and buildings.
    const hardCap = Math.max(this.raw.radius + 460, 1550);
    this.contentRadius = Math.min(maxR, hardCap) + 12;
    this.playRadius = this.contentRadius + 360;
  }

  /* ------------------------------- Builders ------------------------------- */

  private buildRoads(roads: RawRoad[], names: string[]) {
    this.roads = roads.map((r, idx) => {
      const bb = polyBBox(r.p);
      const name = r.n >= 0 && r.n < names.length ? names[r.n] : '';
      const hash = hashString(`${r.p[0]},${r.p[1]},${r.c},${r.n}`);
      return {
        idx, cls: r.c, width: r.w, nameIdx: r.n, name, oneway: r.o === 1, pts: r.p,
        cobbled: r.s == null ? undefined : r.s === 1, lanes: r.l ?? 0, centreLane: r.ct === 1, median: r.md ?? '', kerbs: r.k && r.c === 9 ? 0 : r.k, bridge: r.br === 1, limit: r.v ?? [55, 45, 45, 45, 35, 25, 25, 15][r.c] ?? 15,
        pave: r.pv ? [Array.from(r.pv[0], (c) => parseInt(c, 36) / 2), Array.from(r.pv[1], (c) => parseInt(c, 36) / 2)] : null,
        lift: r.z && r.z.length === r.p.length / 2 ? Float32Array.from(r.z, (v) => v / 10) : null,
        path: makeLinePath(r.p), ...bb, length: polyLength(r.p), hash, parkL: false, parkR: false,
      };
    });
  }

  private buildAreas(rawAreas: RawArea[]) {
    this.areas = rawAreas.map((a, idx) => {
      const bb = polyBBox(a.p);
      const [cx, cy] = polyCentroid(a.p);
      return { idx, pts: a.p, path: makePolyPath(a.p, a.i), ...bb, cx, cy, kind: a.k, area: polyArea(a.p), name: a.n, holes: a.i ?? [] };
    });
  }

  private buildBuildings(rawBuildings: RawBuilding[]) {
    this.buildings = rawBuildings.map((b, idx) => {
      const bb = polyBBox(b.p);
      const [cx, cy] = polyCentroid(b.p);
      const area = polyArea(b.p);
      const colorIdx = Math.floor(hashString(`${b.p[0]},${b.p[1]},${b.p.length}`) % 5);
      return {
        idx, pts: b.p, path: makePolyPath(b.p), ...bb, cx, cy, area,
        h: b.h ?? 10, landmark: b.k === 1, colorIdx, name: b.n, look: b, outlineOnly: b.o === 1,
      };
    });
  }

  /** Canopies overhang a street, so some crowns were located over the tarmac. No trunk stands in a lane. */
  private clearRoadTrees(raw: RawCityData) {
    const t = raw.trees ?? [], keep: number[] = [];
    // The survey finds a crown's middle, which can be a step away from the trunk: move those off the footpath.
    const near = new PointGrid(12), legs: number[][] = [];
    for (const w of raw.walks ?? []) for (let i = 0; i + 3 < w.p.length; i += 2) {
      const [ax, ay, bx, by] = w.p.slice(i, i + 4), l = Math.hypot(bx - ax, by - ay);
      if (l < 0.1) continue;
      legs.push([ax, ay, (bx - ax) / l, (by - ay) / l, l, w.w / 2 + 0.55]);
      for (let s = 0; s <= l + 5; s += 6) near.add(ax + (bx - ax) * Math.min(1, s / l), ay + (by - ay) * Math.min(1, s / l));
    }
    if (legs.length) for (let i = 0; i + 1 < t.length; i += 2) {
      if (!near.some(t[i], t[i + 1], 5)) continue;
      for (const [ax, ay, ux, uy, l, clear] of legs) {
        const dx = t[i] - ax, dy = t[i + 1] - ay, s = dx * ux + dy * uy, d = dy * ux - dx * uy;
        if (s < 0 || s > l || Math.abs(d) >= clear) continue;
        const push = (d < 0 ? -clear : clear) - d;
        t[i] -= uy * push; t[i + 1] += ux * push;
      }
    }
    for (let i = 0; i + 1 < t.length; i += 2) if (!this.isInsideAnyRoad(t[i], t[i + 1], 0.3)) keep.push(i / 2);
    if (keep.length === t.length >> 1) return;
    if (raw.treeH) raw.treeH = keep.map((i) => raw.treeH![i]);
    this.trees = raw.trees = keep.flatMap((i) => [t[i * 2], t[i * 2 + 1]]);
  }

  private buildWaterways(raw: RawCityData) {
    this.waterways = raw.waterways.map((w) => ({ pts: w.p, width: w.w, path: makeLinePath(w.p) }));
    this.trees = raw.trees || [];
  }

  private poleCache?: UtilityPole[];
  /** Florida's power lines run down one side of ordinary streets: grey concrete poles on main roads, timber elsewhere. */
  utilityPoles(): UtilityPole[] {
    if (this.poleCache) return this.poleCache;
    const out: UtilityPole[] = [];
    if (this.raw.ground) for (const r of this.roads) {
      // Buried in the old downtown grid (pavement on both sides) and on access lanes.
      if (out.length > 620 || r.cls < 2 || r.cls === 7 || r.cls === 9 || r.kerbs === 3 || r.length < 70 || r.lift || r.oneway && r.cls > 3) continue;
      if (r.cls > 4 && r.hash % 5 < 2) continue;
      // One line per road: a divided highway carries it on the outside of a single carriageway.
      const ex = r.pts[r.pts.length - 2] - r.pts[0], ey = r.pts[r.pts.length - 1] - r.pts[1];
      if (r.oneway && (Math.abs(ex) > Math.abs(ey) ? ex : ey) < 0) continue;
      const side = r.oneway || r.hash & 1 ? 1 : -1, off = r.width / 2 + 2.9, main = r.cls <= 3;
      let next = 14, total = 0, linked = false;
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const x1 = r.pts[i], y1 = r.pts[i + 1], dx = r.pts[i + 2] - x1, dy = r.pts[i + 3] - y1, len = Math.hypot(dx, dy);
        if (len < 0.2) continue;
        const ux = dx / len, uy = dy / len, nx = -uy * side, ny = ux * side;
        for (; next <= total + len; next += main ? 50 : 42) {
          const d = next - total, o = off + this.paveWidth(r, next, side), x = x1 + ux * d + nx * o, y = y1 + uy * d + ny * o;
          if (Math.hypot(x, y) > this.contentRadius - 14 || this.isPointBlocked(x, y, 0.5) || this.isInsideAnyRoad(x, y, 0.5, r.idx) || this.isWaterAt(x, y)) { linked = false; continue; }
          const prev = out[out.length - 1];
          out.push({ x, y, nx, ny, main, road: r.idx, linked: linked && Math.hypot(prev.x - x, prev.y - y) < 62 });
          linked = true;
        }
        total += len;
      }
    }
    return (this.poleCache = out);
  }

  /** Lamp posts: mapped ones where the map has them, regular spacing along the kerb everywhere else. */
  private lampCache?: LampSite[];
  lampSites(): LampSite[] {
    const out: LampSite[] = [];
    if (this.lampCache) return this.lampCache;
    const occupied = new PointGrid(8);
    const mapped = this.raw.props?.lamps ?? [];
    for (let i = 0; i + 1 < mapped.length; i += 2) {
      const k = this.kerbSpot(mapped[i], mapped[i + 1], 1.15);
      if (k && !occupied.some(k.x, k.y, 6) && !this.isPointBlocked(k.x, k.y, 0.12) && !this.isInsideAnyRoad(k.x, k.y, 0)) {
        out.push(k);
        occupied.add(k.x, k.y);
      }
    }
    const surveyed = new PointGrid(45, mapped);
    const wood = new Map<number, UtilityPole[]>();
    for (const p of this.utilityPoles()) if (!p.main) { const l = wood.get(p.road); if (l) l.push(p); else wood.set(p.road, [p]); }
    for (const r of this.roads) {
      if (r.cls <= 1 || r.length < 16) continue;
      // Where a timber power line runs down the street, the streetlights hang on every third pole.
      const line = r.cls >= 4 ? wood.get(r.idx) : undefined;
      if (line) {
        for (let i = 0; i < line.length; i += 3) {
          const p = line[i];
          if (surveyed.some(p.x, p.y, 45) || occupied.some(p.x, p.y, 10)) continue;
          out.push({ x: p.x, y: p.y, angle: Math.atan2(-p.nx, -p.ny), wood: true });
          occupied.add(p.x, p.y);
        }
        continue;
      }
      const spacing = r.cls <= 4 ? 35 : r.cls <= 5 ? 33 : 41;
      let acc = spacing * 0.42;
      let side = 1, from = 0;
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const x1 = r.pts[i], y1 = r.pts[i + 1], x2 = r.pts[i + 2], y2 = r.pts[i + 3];
        const dx = x2 - x1, dy = y2 - y1;
        const segLen = Math.hypot(dx, dy);
        if (segLen < 0.01) continue;
        while (acc <= segLen) {
          const t = acc / segLen;
          const px = x1 + dx * t, py = y1 + dy * t;
          const ang = Math.atan2(dy, dx);
          const nx = -Math.sin(ang), ny = Math.cos(ang);
          for (const s of [side, -side]) {
            const off = r.width / 2 + 1.15 + this.paveWidth(r, from + acc, s);
            const lx = px + nx * off * s, ly = py + ny * off * s;
            if (this.isPointBlocked(lx, ly, 0.12) || this.isInsideAnyRoad(lx, ly, r.pave ? 0.4 : 0.1)) continue;
            if (!surveyed.some(lx, ly, 45) && !occupied.some(lx, ly, 10)) {
              out.push({ x: lx, y: ly, angle: Math.atan2(-nx * s, -ny * s) });
              occupied.add(lx, ly);
            }
            break;
          }
          side = -side;
          // Quiet Florida streets get a lamp at the corner and little more.
          acc += r.kerbs == null || r.kerbs === 3 ? spacing : r.cls >= 5 ? 110 : 52;
        }
        acc -= segLen;
        from += segLen;
      }
    }
    const cap = 2600;
    const step = out.length / cap;
    this.lampCache = out.length <= cap ? out : Array.from({ length: cap }, (_, i) => out[Math.floor(i * step)]);
    return this.lampCache;
  }

  private lots?: PointGrid;
  /** Paved ground away from the streets: parking lots drive like a road. */
  isLot(x: number, y: number): boolean {
    const bays = this.raw.bays;
    if (!bays?.length) return false;
    this.lots ??= new PointGrid(12, bays, 3);
    return this.lots.some(x, y, 8.5);
  }

  /** Half-metre cells of raised median, filled in as the kerbs are built. */
  readonly medianCells = new Set<number>();
  markMedian(x: number, y: number): void { this.medianCells.add(Math.floor(x * 2) * 65536 + Math.floor(y * 2)); }

  /** Height of the kerbed pavement or median under a wheel; 0 on the road and on open ground. */
  kerbHeight(x: number, y: number): number {
    if (this.medianCells.has(Math.floor(x * 2) * 65536 + Math.floor(y * 2))) return 0.12;
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    let on = false;
    for (let ox = -1; ox <= 1 && !on; ox++) for (let oy = -1; oy <= 1 && !on; oy++) {
      for (const i of this.roadGrid.get(ckey(cx + ox, cy + oy)) ?? []) {
        const s = this.segs[i], dx = s.x2 - s.x1, dy = s.y2 - s.y1, l = Math.hypot(dx, dy);
        if (l < 0.1) continue;
        const rx = x - s.x1, ry = y - s.y1, along = (rx * dx + ry * dy) / l;
        if (along < 0 || along > l) continue;
        const across = (dx * ry - dy * rx) / l, out = Math.abs(across) - s.halfW;
        if (out < 0 || out > 12) continue;
        const r = this.roads[s.roadIdx], side = across > 0 ? 1 : -1;
        if (r.lift || (r.kerbs != null && !(r.kerbs & (side === 1 ? 2 : 1)))) continue;
        const sw = r.cls <= 2 ? 3.8 : r.cls <= 4 ? 3.15 : r.cls === 7 ? 2 : 2.55, edge = this.paveWidth(r, s.from + along, side);
        if (out > edge && out < edge + (r.kerbs != null ? Math.min(sw, 2.4) : sw)) { on = true; break; }
      }
    }
    return on && !this.isInsideAnyRoad(x, y, 0) ? 0.12 : 0;
  }

  private raised?: boolean;
  /**
   * Road surface height at a point. Where a bridge crosses another street both heights are possible, so the one
   * nearest to where the vehicle already is wins.
   */
  deckAt(x: number, y: number, from = 0, margin = 0.5): number {
    this.raised ??= this.roads.some((r) => r.lift);
    if (!this.raised) return 0;
    let best = 0, gap = Infinity;
    for (const i of this.roadGrid.get(ckey(Math.floor(x / CELL), Math.floor(y / CELL))) ?? []) {
      const s = this.segs[i], dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy || 1;
      const t = clamp(((x - s.x1) * dx + (y - s.y1) * dy) / l2, 0, 1);
      if (Math.hypot(x - s.x1 - dx * t, y - s.y1 - dy * t) > s.halfW + margin) continue;
      const lift = this.roads[s.roadIdx].lift, h = lift ? lift[s.at] + (lift[s.at + 1] - lift[s.at]) * t : 0;
      if (Math.abs(h - from) < gap) { gap = Math.abs(h - from); best = h; }
    }
    return best;
  }

  /** Keep a car between the parapets of a raised road. Returns the push back on, or null when it is clear. */
  parapet(x: number, y: number, h: number, halfCar: number): { x: number; y: number; nx: number; ny: number } | null {
    if (h < 0.9) return null;
    let out: { x: number; y: number; nx: number; ny: number } | null = null, best = Infinity;
    for (const i of this.roadGrid.get(ckey(Math.floor(x / CELL), Math.floor(y / CELL))) ?? []) {
      const s = this.segs[i], lift = this.roads[s.roadIdx].lift;
      if (!lift || Math.abs(lift[s.at] - h) > 2.5) continue;
      const dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy || 1;
      const t = clamp(((x - s.x1) * dx + (y - s.y1) * dy) / l2, 0, 1), cx = s.x1 + dx * t, cy = s.y1 + dy * t;
      const d = Math.hypot(x - cx, y - cy), over = d - (s.halfW - halfCar);
      if (over <= 0) return null; // clear on at least one deck
      if (over < best) { best = over; const nx = (cx - x) / d, ny = (cy - y) / d; out = { x: x + nx * over, y: y + ny * over, nx, ny }; }
    }
    return best < 4 ? out : null;
  }

  /** The road under a point: the closest spot on its centreline and the direction it runs there. */
  roadFrame(x: number, y: number): { x: number; y: number; dx: number; dy: number; road: Road; along: number } | null {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    let best = Infinity, out: { x: number; y: number; dx: number; dy: number; road: Road; along: number } | null = null;
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      for (const i of this.roadGrid.get(ckey(cx + ox, cy + oy)) ?? []) {
        const s = this.segs[i];
        const dx = s.x2 - s.x1, dy = s.y2 - s.y1, l = Math.hypot(dx, dy);
        if (l < 0.1) continue;
        const t = clamp(((x - s.x1) * dx + (y - s.y1) * dy) / (l * l), 0, 1);
        const d = Math.hypot(x - s.x1 - dx * t, y - s.y1 - dy * t);
        if (d >= best || d > s.halfW) continue;
        best = d;
        out = { x: s.x1 + dx * t, y: s.y1 + dy * t, dx: dx / l, dy: dy / l, road: this.roads[s.roadIdx], along: s.from + t * l };
      }
    }
    return out;
  }

  /** The kerbside spot nearest to a mapped object, `off` metres behind the kerb, facing the road. Null when no road is near. */
  kerbSpot(x: number, y: number, off: number): { x: number; y: number; angle: number } | null {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    let best = 14, spot: { x: number; y: number; angle: number } | null = null;
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      for (const i of this.roadGrid.get(ckey(cx + ox, cy + oy)) ?? []) {
        const s = this.segs[i];
        const dx = s.x2 - s.x1, dy = s.y2 - s.y1, l = Math.hypot(dx, dy);
        if (l < 0.1) continue;
        const t = clamp(((x - s.x1) * dx + (y - s.y1) * dy) / (l * l), 0, 1);
        const px = s.x1 + dx * t, py = s.y1 + dy * t;
        const gap = Math.hypot(x - px, y - py) - s.halfW;
        if (gap >= best) continue;
        best = gap;
        const side = (x - px) * -dy + (y - py) * dx >= 0 ? 1 : -1;
        const nx = (-dy / l) * side, ny = (dx / l) * side;
        const o = s.halfW + off + this.paveWidth(this.roads[s.roadIdx], s.from + t * l, side);
        spot = { x: px + nx * o, y: py + ny * o, angle: Math.atan2(-nx, -ny) };
      }
    }
    return spot;
  }

  /** True when a point lies inside a footprint or closer than `clear` metres to one of its walls. */
  isPointBlocked(x: number, y: number, clear: number): boolean {
    const cx = Math.floor(x / B_CELL), cy = Math.floor(y / B_CELL);
    // A clearance of up to ~4 m can reach one neighbouring cell.
    const span = clear > 1 ? 1 : 0;
    for (let ox = -span; ox <= span; ox++) {
      for (let oy = -span; oy <= span; oy++) {
        const arr = this.buildingGrid.get(ckey(cx + ox, cy + oy));
        if (!arr) continue;
        for (let k = 0; k < arr.length; k++) {
          const b = this.buildings[arr[k]];
          if (x < b.minX - clear || x > b.maxX + clear || y < b.minY - clear || y > b.maxY + clear) continue;
          if (pointInPoly(x, y, b.pts)) return true;
          if (polyEdgeDist2(x, y, b.pts) < clear * clear) return true;
        }
      }
    }
    return false;
  }

  /** True when the centreline of a road segment comes within `clear` metres of any building. */
  isSegmentBlocked(ax: number, ay: number, bx: number, by: number, clear: number): boolean {
    const len = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.ceil(len / 1.35));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      if (this.isPointBlocked(ax + (bx - ax) * t, ay + (by - ay) * t, clear)) return true;
    }
    return false;
  }

  /** Extra tarmac beside the carriageway `along` metres into the road; side 1 is right of the point order. */
  paveWidth(road: Road, along: number, side: number): number {
    const w = road.pave?.[side > 0 ? 1 : 0];
    if (!w?.length) return 0;
    const k = Math.max(0, Math.min(w.length - 1, along / PAVE_STEP)), i = Math.floor(k);
    return w[i] + ((w[i + 1] ?? w[i]) - w[i]) * (k - i);
  }

  /**
   * Carriageways that cut across one stretch of road at the same level, as [x, y, dirX, dirY, length, extent right, extent left] each.
   * With `merging`, also those that slide in at a shallow angle, a little narrower so a shared edge survives.
   */
  crossingRoads(road: Road, x1: number, y1: number, x2: number, y2: number, merging = false): number[][] {
    const len = Math.hypot(x2 - x1, y2 - y1), out: number[][] = [];
    if (len < 0.05) return out;
    const ux = (x2 - x1) / len, uy = (y2 - y1) / len, seen = new Set<number>();
    for (let cx = Math.floor(Math.min(x1, x2) / CELL) - 1; cx <= Math.floor(Math.max(x1, x2) / CELL) + 1; cx++) {
      for (let cy = Math.floor(Math.min(y1, y2) / CELL) - 1; cy <= Math.floor(Math.max(y1, y2) / CELL) + 1; cy++) {
        for (const i of this.roadGrid.get(ckey(cx, cy)) ?? []) {
          if (seen.has(i)) continue;
          seen.add(i);
          const s = this.segs[i], o = this.roads[s.roadIdx];
          if (s.roadIdx === road.idx || o.cls > 5 || !!o.lift !== !!road.lift) continue;
          const dx = s.x2 - s.x1, dy = s.y2 - s.y1, l = Math.hypot(dx, dy);
          const turn = Math.abs(dx * uy - dy * ux) / l, inset = turn < 0.5 ? 0.7 : 0;
          if (l < 0.5 || turn < (merging ? 0.07 : 0.5)) continue;
          const reach = s.halfW + road.width / 2 + 1;
          // Side of this road's line on which either end of the other one lies, and where along it.
          const a1 = (s.x1 - x1) * ux + (s.y1 - y1) * uy, a2 = (s.x2 - x1) * ux + (s.y2 - y1) * uy;
          const b1 = (s.x1 - x1) * uy - (s.y1 - y1) * ux, b2 = (s.x2 - x1) * uy - (s.y2 - y1) * ux;
          if (Math.max(a1, a2) < -reach || Math.min(a1, a2) > len + reach || Math.min(b1, b2) > reach || Math.max(b1, b2) < -reach) continue;
          const at = s.from + l * (Math.abs(b1 - b2) > 1e-6 ? clamp(b1 / (b1 - b2), 0, 1) : 0);
          out.push([s.x1, s.y1, dx / l, dy / l, l, s.halfW + this.paveWidth(o, at, 1) - inset, s.halfW + this.paveWidth(o, at, -1) - inset]);
        }
      }
    }
    return out;
  }

  /** True when (x,y) lies inside any road corridor (used to trim raised sidewalks at junctions). */
  isInsideAnyRoad(x: number, y: number, margin = 0, ignoreRoadIdx = -1): boolean {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const arr = this.roadGrid.get(ckey(cx + ox, cy + oy));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const s = this.segs[arr[i]];
          if (s.roadIdx === ignoreRoadIdx) continue;
          // Flat-ended road corridor test (no round end-caps): being near the extension beyond a segment end
          // must not count as being on that road, otherwise every OSM way joint would erase sidewalks for ~10 m.
          const dx = s.x2 - s.x1, dz = s.y2 - s.y1;
          const len = Math.hypot(dx, dz);
          if (len < 1e-4) continue;
          const ux = dx / len, uz = dz / len;
          const rx = x - s.x1, rz = y - s.y1;
          const along = rx * ux + rz * uz;
          if (along < -margin || along > len + margin) continue;
          const across = Math.abs(rx * uz - rz * ux);
          if (across <= s.halfW + margin) return true;
          const road = this.roads[s.roadIdx];
          if (road.pave && across <= s.halfW + margin + 10 && across <= s.halfW + margin + this.paveWidth(road, s.from + along, ux * rz - uz * rx)) return true;
        }
      }
    }
    return false;
  }

  /** True when a point is inside any road corridor AND that corridor is not a bridge over water. */
  isOnRoad(x: number, y: number, margin = 0.45): boolean {
    return this.nearestRoad(x, y, Math.max(2, margin + 1)).onRoad;
  }

  private buildGraph(raw: RawCityData) {
    const nodeMap = new Map<number, number>();
    const keyOf = (x: number, y: number) => (Math.round(x * 10) + 100000) * 300000 + (Math.round(y * 10) + 100000);
    const nodeOf = (x: number, y: number) => {
      const k = keyOf(x, y);
      let id = nodeMap.get(k);
      if (id === undefined) {
        id = this.nodeX.length;
        nodeMap.set(k, id);
        this.nodeX.push(x);
        this.nodeY.push(y);
        this.adj.push([]);
      }
      return id;
    };
    // The game car is 1.9 m wide, so an edge whose centreline passes within 1.02 m of a facade (or straight
    // through a building, as clipped OSM tunnels/arcades sometimes do) would be an invisible wall. Leave those
    // edges out of the graph entirely: routing, traffic and recovery then never send anyone into a building.
    const CLEAR = 1.02;
    for (const r of this.roads) {
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const ax = r.pts[i], ay = r.pts[i + 1], bx = r.pts[i + 2], by = r.pts[i + 3];
        if (ax === bx && ay === by) continue;
        if (this.isSegmentBlocked(ax, ay, bx, by, CLEAR)) continue;
        const a = nodeOf(ax, ay), b = nodeOf(bx, by);
        const len = Math.hypot(bx - ax, by - ay);
        const cost = len * (raw.ground ? SUBURB_COST : CLASS_COST)[r.cls];
        // oneway: +1 = this directed edge follows a one-way road, -1 = it runs against one, 0 = two-way.
        const oneway = r.oneway ? 1 : 0;
        this.adj[a].push({ to: b, len, cost, cls: r.cls, w: r.width, roadIdx: r.idx, oneway, fwd: true });
        this.adj[b].push({ to: a, len, cost, cls: r.cls, w: r.width, roadIdx: r.idx, oneway: -oneway, fwd: false });
      }
    }
    // Connected components
    const n = this.nodeX.length;
    this.nodeComp = new Int32Array(n).fill(-1);
    let compId = 0;
    for (let s = 0; s < n; s++) {
      if (this.nodeComp[s] >= 0) continue;
      let size = 0;
      const stack = [s];
      this.nodeComp[s] = compId;
      while (stack.length) {
        const u = stack.pop()!;
        size++;
        for (const e of this.adj[u]) {
          if (this.nodeComp[e.to] < 0) { this.nodeComp[e.to] = compId; stack.push(e.to); }
        }
      }
      this.compSizes.push(size);
      compId++;
    }
    // Spawn: match exact quantised node, else nearest node in a real (non-fragment) component
    let sx = raw.spawn.x, sy = raw.spawn.y;
    let largestComp = 0;
    for (let c = 1; c < this.compSizes.length; c++) if (this.compSizes[c] > this.compSizes[largestComp]) largestComp = c;
    const exact = nodeMap.get(keyOf(sx, sy));
    let targetComp = largestComp;
    if (exact !== undefined && this.adj[exact].length && this.compSizes[this.nodeComp[exact]] >= 20) targetComp = this.nodeComp[exact];
    let spawnNode = -1;
    if (exact !== undefined && this.adj[exact].length && this.nodeComp[exact] === targetComp) spawnNode = exact;
    if (spawnNode < 0) {
      let best = Infinity;
      for (let i = 0; i < n; i++) {
        if (!this.adj[i].length || this.nodeComp[i] !== targetComp) continue;
        const d = (this.nodeX[i] - sx) ** 2 + (this.nodeY[i] - sy) ** 2;
        if (d < best) { best = d; spawnNode = i; }
      }
    }
    if (spawnNode < 0) throw new Error('Road network has no drivable nodes');
    this.spawnNode = spawnNode;
    this.mainComp = this.nodeComp[spawnNode];
    this.spawnX = this.nodeX[spawnNode];
    this.spawnY = this.nodeY[spawnNode];
    for (let i = 0; i < n; i++) if (this.nodeComp[i] === this.mainComp) this.allNodesInMain.push(i);
    // Heading
    if (typeof raw.spawn.a === 'number' && Number.isFinite(raw.spawn.a)) {
      this.spawnHeading = raw.spawn.a;
    } else if (this.adj[spawnNode].length) {
      const e = this.adj[spawnNode].reduce((a, b) => (b.len > a.len ? b : a));
      this.spawnHeading = Math.atan2(this.nodeY[e.to] - this.spawnY, this.nodeX[e.to] - this.spawnX);
    }
  }

  private buildSpatial() {
    // Road segments
    for (const r of this.roads) {
      let from = 0;
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const x1 = r.pts[i], y1 = r.pts[i + 1], x2 = r.pts[i + 2], y2 = r.pts[i + 3];
        const segIdx = this.segs.length;
        this.segs.push({ roadIdx: r.idx, x1, y1, x2, y2, halfW: r.width / 2, cls: r.cls, at: i / 2, from });
        from += Math.hypot(x2 - x1, y2 - y1);
        const pad = 3;
        const minCx = Math.floor((Math.min(x1, x2) - pad) / CELL), maxCx = Math.floor((Math.max(x1, x2) + pad) / CELL);
        const minCy = Math.floor((Math.min(y1, y2) - pad) / CELL), maxCy = Math.floor((Math.max(y1, y2) + pad) / CELL);
        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cy = minCy; cy <= maxCy; cy++) {
            const k = ckey(cx, cy);
            let arr = this.roadGrid.get(k);
            if (!arr) { arr = []; this.roadGrid.set(k, arr); }
            arr.push(segIdx);
          }
        }
      }
    }
    // Buildings
    for (const b of this.buildings) {
      const minCx = Math.floor(b.minX / B_CELL), maxCx = Math.floor(b.maxX / B_CELL);
      const minCy = Math.floor(b.minY / B_CELL), maxCy = Math.floor(b.maxY / B_CELL);
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = minCy; cy <= maxCy; cy++) {
          const k = ckey(cx, cy);
          let arr = this.buildingGrid.get(k);
          if (!arr) { arr = []; this.buildingGrid.set(k, arr); }
          arr.push(b.idx);
        }
      }
    }
    // Water
    for (const a of this.areas) {
      if (a.kind !== 8) continue;
      const wi = this.waterAreas.length;
      this.waterAreas.push({ area: a, pts: a.pts, path: a.path, idx: wi });
      const minCx = Math.floor(a.minX / B_CELL), maxCx = Math.floor(a.maxX / B_CELL);
      const minCy = Math.floor(a.minY / B_CELL), maxCy = Math.floor(a.maxY / B_CELL);
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = minCy; cy <= maxCy; cy++) {
          const k = ckey(cx, cy);
          let arr = this.waterGrid.get(k);
          if (!arr) { arr = []; this.waterGrid.set(k, arr); }
          arr.push(wi);
        }
      }
    }
  }

  /**
   * Clipping OpenStreetMap at the city radius cuts one-way loops that close outside the map, which can leave the
   * spawn or a postcard stop reachable only by driving against traffic. Shift the spawn or stop a few metres when
   * that is enough; otherwise reopen the shortest severed stretch as a two-way street. The road itself changes,
   * so navigation, traffic, parking, signs and lane paint all agree about it.
   */
  private connectOneWayNetwork() {
    this.coreNode = this.computeCoreNodes();
    if (!this.coreNode[this.spawnNode]) {
      const node = this.nearestDropoffNode(this.spawnX, this.spawnY, true);
      if (node >= 0 && Math.hypot(this.nodeX[node] - this.spawnX, this.nodeY[node] - this.spawnY) <= LEGAL_SNAP_SLACK) {
        this.spawnNode = node;
        this.spawnX = this.nodeX[node];
        this.spawnY = this.nodeY[node];
      }
    }
    for (const lm of this.landmarks) {
      if (this.coreNode[lm.node]) continue;
      const node = this.nearestDropoffNode(lm.x, lm.y, true);
      if (node < 0) continue;
      const dist = Math.hypot(this.nodeX[node] - lm.x, this.nodeY[node] - lm.y);
      if (dist > lm.roadDist + LEGAL_SNAP_SLACK) continue;
      lm.node = node; lm.roadX = this.nodeX[node]; lm.roadY = this.nodeY[node]; lm.roadDist = dist;
    }
    for (const node of [this.spawnNode, ...this.landmarks.map((l) => l.node)]) {
      if (this.coreNode[node]) continue;
      if (node === this.spawnNode && [true, false].some((out) => this.severedRoads(node, out).some((i) => this.roads[i].cls === 0 || this.roads[i].cls === 9))) {
        // Only a motorway leads back from here: begin the drive on the connected side of it instead.
        const inside = this.nearestDropoffNode(this.spawnX, this.spawnY, true);
        if (inside >= 0) { this.spawnNode = inside; this.spawnX = this.nodeX[inside]; this.spawnY = this.nodeY[inside]; continue; }
      }
      this.reopenPath(node, true);
      this.reopenPath(node, false);
      this.coreNode = this.computeCoreNodes();
    }
  }

  /** Largest strongly connected part of the main component, following one-way streets (iterative Kosaraju). */
  private computeCoreNodes(): Uint8Array {
    const n = this.nodeX.length;
    const seen = new Uint8Array(n);
    const order: number[] = [];
    const stack: number[] = [];
    const cursor: number[] = [];
    for (const start of this.allNodesInMain) {
      if (seen[start]) continue;
      seen[start] = 1;
      stack.push(start); cursor.push(0);
      while (stack.length) {
        const top = stack.length - 1;
        const edges = this.adj[stack[top]];
        if (cursor[top] >= edges.length) { order.push(stack.pop()!); cursor.pop(); continue; }
        const e = edges[cursor[top]++];
        if (e.oneway < 0 || seen[e.to]) continue;
        seen[e.to] = 1;
        stack.push(e.to); cursor.push(0);
      }
    }
    const assigned = new Uint8Array(n);
    let best: number[] = [];
    for (let i = order.length - 1; i >= 0; i--) {
      if (assigned[order[i]]) continue;
      assigned[order[i]] = 1;
      const group = [order[i]];
      for (let k = 0; k < group.length; k++) {
        // Travelling an edge backwards is legal exactly when its twin does not run with a one-way street.
        for (const e of this.adj[group[k]]) {
          if (e.oneway > 0 || assigned[e.to]) continue;
          assigned[e.to] = 1;
          group.push(e.to);
        }
      }
      if (group.length > best.length) best = group;
    }
    const core = new Uint8Array(n);
    for (const u of best) core[u] = 1;
    return core;
  }

  /** The fewest metres of one-way street that would have to open for `node` to be left (`outbound`) or reached legally. */
  private severedRoads(node: number, outbound: boolean): number[] {
    const n = this.nodeX.length;
    const dist = new Float64Array(n).fill(Infinity);
    const came = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const open = new MinHeap();
    dist[node] = 0;
    open.push(0, node);
    let end = -1;
    while (open.size) {
      const u = open.pop()!.val;
      if (closed[u]) continue;
      closed[u] = 1;
      if (this.coreNode[u]) { end = u; break; }
      for (const e of this.adj[u]) {
        const against = outbound ? e.oneway < 0 : e.oneway > 0;
        // Nobody drives the wrong way up a motorway or its ramps while another street will do.
        const d = dist[u] + e.len * (against ? (e.cls === 0 || e.cls === 9 ? 25 : 1) : 0.02);
        if (d < dist[e.to]) { dist[e.to] = d; came[e.to] = u; open.push(d, e.to); }
      }
    }
    const roads = new Set<number>();
    for (let v = end; v >= 0 && came[v] >= 0; v = came[v]) {
      const options = this.adj[came[v]].filter((e) => e.to === v);
      if (options.some((e) => (outbound ? e.oneway >= 0 : e.oneway <= 0))) continue;
      if (options.length) roads.add(options.reduce((a, b) => (b.len < a.len ? b : a)).roadIdx);
    }
    return [...roads];
  }

  private reopenPath(node: number, outbound: boolean) {
    const roads = new Set(this.severedRoads(node, outbound));
    if (!roads.size) return;
    for (const idx of roads) { this.roads[idx].oneway = false; this.reopenedRoads.push(idx); }
    for (const list of this.adj) for (const e of list) if (roads.has(e.roadIdx)) e.oneway = 0;
  }

  /** Nearest node in the drivable component that sits on a comfortable street (not a 4m service alley or ramp). */
  nearestComfortableNode(x: number, y: number): number {
    const any = this.nearestDropoffNode(x, y);
    const legal = this.nearestDropoffNode(x, y, true);
    if (legal < 0 || any < 0) return any;
    const d = (i: number) => Math.hypot(this.nodeX[i] - x, this.nodeY[i] - y);
    return d(legal) <= d(any) + LEGAL_SNAP_SLACK * 2 ? legal : any;
  }

  /**
   * Where to put the player back on the road. The nearest spot can be the far side of a divided road, which points
   * away from the next stop and costs a long legal detour, so weigh every spot close by on its route onward too.
   */
  recoveryNode(x: number, y: number, target: number): number {
    let best = this.nearestComfortableNode(x, y);
    if (best < 0 || target < 0) return best;
    const dist = (i: number) => Math.hypot(this.nodeX[i] - x, this.nodeY[i] - y);
    const onward = (i: number) => this.findRoute(i, target)?.length ?? Infinity;
    const nearest = dist(best);
    let bestScore = onward(best) + nearest * 3;
    const options = this.allNodesInMain
      .filter((i) => i !== best && this.coreNode[i] === 1 && dist(i) < nearest + 40 && this.adj[i].some((e) => e.cls <= 5 && e.w >= 6.2))
      .sort((a, b) => dist(a) - dist(b))
      .slice(0, 10);
    for (const i of options) {
      const score = onward(i) + dist(i) * 3;
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  private nearestDropoffNode(x: number, y: number, coreOnly = false): number {
    let good = -1, goodD = Infinity;
    for (const i of this.allNodesInMain) {
      if (coreOnly && !this.coreNode[i]) continue;
      const dx = this.nodeX[i] - x, dy = this.nodeY[i] - y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= goodD * goodD) continue;
      let ok = false;
      for (const e of this.adj[i]) {
        // Never a motorway; around Florida's malls the wide access roads are the streets.
        // Not up on a bridge either: the next leg may need a turn between its railings.
        if (this.roads[e.roadIdx].lift?.some((z) => z > 1.5)) continue;
        if (e.w >= 6.2 && ((e.cls >= 1 && e.cls <= 5) || (e.cls === 8 && this.raw.ground))) { ok = true; break; }
      }
      if (ok) { good = i; goodD = Math.sqrt(d2); }
    }
    if (good >= 0 && goodD <= 430) return good;
    if (coreOnly) return -1;
    return this.nearestReachableNode(x, y);
  }

  private resolveLandmarks(raw: RawCityData) {
    const rawLms: RawLandmark[] = raw.landmarks || [];
    for (const lm of rawLms) {
      if (lm.reach === false) continue;
      const node = lm.s ? this.nearestReachableNode(...lm.s) : this.nearestDropoffNode(lm.x, lm.y);
      if (node < 0) continue;
      const roadDist = Math.hypot(this.nodeX[node] - lm.x, this.nodeY[node] - lm.y);
      if (roadDist > (lm.s ? 700 : 430)) continue;
      this.landmarks.push({
        id: lm.id, name: lm.n, local: lm.l, kind: lm.k, blurb: lm.b || lm.d,
        x: lm.x, y: lm.y, node, roadX: this.nodeX[node], roadY: this.nodeY[node], roadDist,
      });
    }
    this.missions = this.landmarks.slice(0, 3);
  }

  /* ------------------------------ Queries ------------------------------ */

  nearestRoad(x: number, y: number, maxDist = 18): NearestRoad {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    let best = maxDist, bestSeg: RoadSeg | null = null;
    // Query 3×3 cells because long segments in adjacent cells might be close enough
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const arr = this.roadGrid.get(ckey(cx + ox, cy + oy));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const s = this.segs[arr[i]];
          // segment AABB quick check
          // `best` is measured from the kerb, the box from the centreline: allow for half the road's width as well.
          const reach = best + s.halfW;
          if (x < Math.min(s.x1, s.x2) - reach || x > Math.max(s.x1, s.x2) + reach || y < Math.min(s.y1, s.y2) - reach || y > Math.max(s.y1, s.y2) + reach) continue;
          const d = segDist(x, y, s.x1, s.y1, s.x2, s.y2);
          const edgeDist = d - s.halfW;
          if (edgeDist < best) {
            best = edgeDist;
            bestSeg = s;
          }
        }
      }
    }
    if (!bestSeg) return { dist: maxDist, onRoad: false, road: null, name: '' };
    const road = this.roads[bestSeg.roadIdx];
    const d = segDist(x, y, bestSeg.x1, bestSeg.y1, bestSeg.x2, bestSeg.y2);
    if (road.pave && d > bestSeg.halfW) {
      const dx = bestSeg.x2 - bestSeg.x1, dy = bestSeg.y2 - bestSeg.y1, l = Math.hypot(dx, dy) || 1, rx = x - bestSeg.x1, ry = y - bestSeg.y1;
      const extra = this.paveWidth(road, bestSeg.from + (rx * dx + ry * dy) / l, dx * ry - dy * rx);
      if (extra > 0) return { dist: Math.max(0, d - bestSeg.halfW - extra), onRoad: d <= bestSeg.halfW + extra + 0.45, road, name: road.name };
    }
    return { dist: Math.max(0, d - bestSeg.halfW), onRoad: d <= bestSeg.halfW + 0.45, road, name: road.name };
  }

  /** Returns true if point lies in a water polygon, unless it's on a road (bridge/causeway). */
  isWaterAt(x: number, y: number, ignoreRoads = false): boolean {
    // The visible boundary river ring around the playable land disc.
    if (Math.hypot(x, y) > this.playRadius) return true;
    const cx = Math.floor(x / B_CELL), cy = Math.floor(y / B_CELL);
    const arr = this.waterGrid.get(ckey(cx, cy));
    if (!arr) return false;
    for (const wi of arr) {
      const w = this.waterAreas[wi];
      if (x < w.area.minX || x > w.area.maxX || y < w.area.minY || y > w.area.maxY) continue;
      if (!pointInPoly(x, y, w.pts) || w.area.holes.some((h) => pointInPoly(x, y, h))) continue;
      if (ignoreRoads) return true;
      // A bridge is dry across its whole width, pavements included.
      const near = this.nearestRoad(x, y, 22);
      if (!near.onRoad && !(near.road && near.dist < sidewalkWidthFor(near.road.cls))) return true;
    }
    return false;
  }

  /**
   * Where streets at ground level cross open water: runs of points along the outer edge of the pavement on each side,
   * for the parapet every real bridge has. `edge` gives the distance from kerb to parapet for a street class.
   */
  waterCrossings(edge: (cls: number) => number): { pts: number[]; nx: number[]; ny: number[] }[] {
    const out: { pts: number[]; nx: number[]; ny: number[] }[] = [];
    if (!this.waterAreas.length) return out;
    for (const r of this.roads) {
      if (r.lift) continue;
      const o = r.width / 2 + edge(r.cls), P = r.pts, n = P.length / 2;
      for (const s of [1, -1]) {
        let run: { pts: number[]; nx: number[]; ny: number[] } | null = null;
        const flush = () => { if (run && run.nx.length > 4) out.push(run); run = null; };
        for (let i = 0; i + 1 < n; i++) {
          const x0 = P[i * 2], y0 = P[i * 2 + 1], dx = P[i * 2 + 2] - x0, dy = P[i * 2 + 3] - y0, l = Math.hypot(dx, dy);
          if (l < 0.05) continue;
          const nx = -dy / l * s, ny = dx / l * s, steps = Math.max(1, Math.round(l / 2));
          for (let k = i ? 1 : 0; k <= steps; k++) {
            const cx = x0 + dx * k / steps, cy = y0 + dy * k / steps, x = cx + nx * o, y = cy + ny * o;
            if (Math.hypot(x, y) > this.playRadius - 2 || !this.isWaterAt(cx, cy, true) || !this.isWaterAt(x + nx, y + ny, true) || this.isInsideAnyRoad(x, y, 2.6, r.idx) || this.isInsideAnyRoad(x, y, 0.6)) { flush(); continue; }
            run ??= { pts: [], nx: [], ny: [] };
            run.pts.push(x, y); run.nx.push(nx); run.ny.push(ny);
          }
        }
        flush();
      }
    }
    return out;
  }

  /** Height of the tallest building over a point, 0 in the open. */
  roofAt(x: number, y: number, margin = 0): number {
    let top = 0;
    const cx = Math.floor(x / B_CELL), cy = Math.floor(y / B_CELL);
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (const bi of this.buildingGrid.get(ckey(cx + ox, cy + oy)) ?? []) {
      const b = this.buildings[bi];
      if (b.h <= top || x < b.minX - margin || x > b.maxX + margin || y < b.minY - margin || y > b.maxY + margin) continue;
      if (margin > 0 || pointInPoly(x, y, b.pts)) top = b.h;
    }
    return top;
  }

  resolveSolidCollision(x: number, y: number, heading: number, vx: number, vy: number) {
    return this.solids.resolve(x, y, heading, this.hullOffsets, 0.94, vx, vy);
  }

  /** Swap the postcards for three errands to businesses that really stand here. Returns false when the map names too few. */
  planErrands(random: () => number = Math.random): boolean {
    const { shops = [], shopNames = [] } = this.raw;
    const spots: { name: string; x: number; y: number }[] = [];
    for (let i = 0; i + 2 < shops.length; i += 3) {
      const name = shopNames[shops[i + 2]];
      if (name && name.length > 2 && name.length < 34) spots.push({ name, x: shops[i], y: shops[i + 1] });
    }
    for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
    const picked: GameLandmark[] = [];
    let fx = this.spawnX, fy = this.spawnY;
    // Prefer a proper drive between stops; settle for shorter hops where the shops all sit together.
    for (const least of [420, 220, 110]) {
      for (const s of spots) {
        if (picked.length === 3) break;
        const hop = Math.hypot(s.x - fx, s.y - fy);
        if (hop < least || hop > 1900 || picked.some((p) => p.name === s.name)) continue;
        const node = this.nearestDropoffNode(s.x, s.y, true);
        if (node < 0) continue;
        const roadX = this.nodeX[node], roadY = this.nodeY[node], roadDist = Math.hypot(roadX - s.x, roadY - s.y);
        if (roadDist > 110) continue;
        const road = this.nearestRoad(roadX, roadY).name;
        picked.push({ id: `errand-${picked.length}`, name: s.name, kind: 'shop', blurb: road ? `Parcel dropped off on ${road}.` : 'Parcel dropped off.', x: s.x, y: s.y, node, roadX, roadY, roadDist });
        fx = s.x; fy = s.y;
      }
    }
    if (picked.length < 3) return false;
    this.missions = picked;
    this.errands = true;
    return true;
  }

  isInsideBuilding(x: number, y: number, margin = 0): boolean {
    const cx = Math.floor(x / B_CELL), cy = Math.floor(y / B_CELL);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const arr = this.buildingGrid.get(ckey(cx + ox, cy + oy));
        if (!arr) continue;
        for (const bi of arr) {
          const b = this.buildings[bi];
          if (x < b.minX - margin || x > b.maxX + margin || y < b.minY - margin || y > b.maxY + margin) continue;
          if (pointInPoly(x, y, b.pts)) return true;
        }
      }
    }
    return false;
  }

  /** Resolve overlap of a circle with building footprints. Returns adjusted pos and aggregate hit normal. */
  resolveBuildingCollision(x: number, y: number, r: number): { x: number; y: number; hit: boolean; nx: number; ny: number } {
    let hx = 0, hy = 0, hit = false;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      const cx = Math.floor(x / B_CELL), cy = Math.floor(y / B_CELL);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const arr = this.buildingGrid.get(ckey(cx + ox, cy + oy));
          if (!arr) continue;
          for (const bi of arr) {
            const b = this.buildings[bi];
            if (x < b.minX - r || x > b.maxX + r || y < b.minY - r || y > b.maxY + r) continue;
            const res = circlePolyCollision(x, y, r, b.pts, b.cx, b.cy);
            if (res) {
              x = res.x; y = res.y;
              hx += res.nx; hy += res.ny;
              hit = true; moved = true;
            }
          }
        }
      }
      if (!moved) break;
    }
    const nl = Math.hypot(hx, hy) || 1;
    return { x, y, hit, nx: hx / nl, ny: hy / nl };
  }

  /**
   * Resolve the hero car's oriented hull (five overlapping 0.94 m discs along its centreline, 4.36 × 1.88 m)
   * against building footprints. This matches the rendered car far more closely than a single fat circle:
   * no invisible 0.5 m force-field alongside walls and no nose buried in facades.
   */
  resolveCarBuildingCollision(x: number, y: number, heading: number): { x: number; y: number; hit: boolean; nx: number; ny: number } {
    const R = 0.94;
    const OFFSETS = this.hullOffsets;
    const fx = Math.cos(heading), fy = Math.sin(heading);
    let hit = false, hx = 0, hy = 0;
    for (let pass = 0; pass < 5; pass++) {
      let moved = false;
      for (let k = 0; k < OFFSETS.length; k++) {
        const off = OFFSETS[k];
        const cx = x + fx * off, cy = y + fy * off;
        const res = this.resolveBuildingCollision(cx, cy, R);
        if (res.hit) {
          const dx = res.x - cx, dy = res.y - cy;
          x += dx; y += dy;
          hx += res.nx; hy += res.ny;
          hit = true; moved = true;
        }
      }
      if (!moved) break;
    }
    const nl = Math.hypot(hx, hy) || 1;
    return { x, y, hit, nx: hx / nl, ny: hy / nl };
  }

  nearestNode(x: number, y: number, mainOnly = true): number {
    let best = Infinity, bi = -1;
    const list = mainOnly ? this.allNodesInMain : null;
    if (list) {
      for (const i of list) {
        const d = (this.nodeX[i] - x) ** 2 + (this.nodeY[i] - y) ** 2;
        if (d < best) { best = d; bi = i; }
      }
      return bi;
    }
    for (let i = 0; i < this.nodeX.length; i++) {
      const d = (this.nodeX[i] - x) ** 2 + (this.nodeY[i] - y) ** 2;
      if (d < best) { best = d; bi = i; }
    }
    return bi;
  }

  nearestReachableNode(x: number, y: number): number {
    return this.nearestNode(x, y, true);
  }

  /**
   * A* over the real road graph. Returns null if unreachable.
   * One-way streets are respected (edges that run against them are skipped) unless `allowWrongWay` is set. Callers
   * use that as a fallback when the player has wandered onto a severed street: wrong-way edges then cost so much
   * that the route rejoins the legal network by the shortest possible stretch.
   */
  findRoute(from: number, to: number, allowWrongWay = false): Route | null {
    if (from < 0 || to < 0) return null;
    if (from === to) {
      return { nodes: [from], pts: [this.nodeX[from], this.nodeY[from]], length: 0, cost: 0 };
    }
    const n = this.nodeX.length;
    const g = new Float64Array(n).fill(Infinity);
    const came = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const open = new MinHeap();
    const tx = this.nodeX[to], ty = this.nodeY[to];
    const h = (i: number) => Math.hypot(this.nodeX[i] - tx, this.nodeY[i] - ty) * MIN_COST;
    g[from] = 0;
    open.push(h(from), from);
    while (open.size) {
      const top = open.pop()!;
      const u = top.val;
      if (closed[u]) continue;
      closed[u] = 1;
      if (u === to) break;
      for (const e of this.adj[u]) {
        if (closed[e.to]) continue;
        if (!allowWrongWay && e.oneway < 0) continue;
        const ng = g[u] + (e.oneway < 0 ? e.cost * WRONG_WAY_COST : e.cost);
        if (ng < g[e.to]) {
          g[e.to] = ng;
          came[e.to] = u;
          open.push(ng + h(e.to), e.to);
        }
      }
    }
    if (came[to] < 0) return null;
    const nodes: number[] = [];
    for (let u = to; u >= 0; u = came[u]) {
      nodes.push(u);
      if (u === from) break;
    }
    nodes.reverse();
    const pts: number[] = [];
    let length = 0;
    for (let i = 0; i < nodes.length; i++) {
      const u = nodes[i];
      pts.push(this.nodeX[u], this.nodeY[u]);
      if (i > 0) {
        const p = nodes[i - 1];
        length += Math.hypot(this.nodeX[u] - this.nodeX[p], this.nodeY[u] - this.nodeY[p]);
      }
    }
    return { nodes, pts, length, cost: g[to] };
  }

  /** Name of the road used by the edge between two adjacent route nodes. */
  edgeRoadName(a: number, b: number): string {
    let best: AdjEdge | null = null;
    for (const e of this.adj[a]) {
      if (e.to !== b) continue;
      if (!best || e.cost < best.cost) best = e;
    }
    return best ? this.roads[best.roadIdx].name : '';
  }

  edgeRoad(a: number, b: number): Road | null {
    let best: AdjEdge | null = null;
    for (const e of this.adj[a]) {
      if (e.to !== b) continue;
      if (!best || e.cost < best.cost) best = e;
    }
    return best ? this.roads[best.roadIdx] : null;
  }

  /** Project car onto current route to get nearest segment + distance along route. */
  routeProgress(x: number, y: number, route: Route): RouteProgress {
    const pts = route.pts;
    let bestD = Infinity, bestSeg = 0, bestT = 0, bestS = 0;
    let acc = 0;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const c = closestOnSeg(x, y, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]);
      const segLen = Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]);
      if (c.dist < bestD) {
        bestD = c.dist; bestSeg = i; bestT = c.t; bestS = acc + c.t * segLen;
      }
      acc += segLen;
    }
    return { segIndex: bestSeg, sAlong: bestS, distToRoute: bestD };
  }
}

/* ------------------------------ Geometry helpers ------------------------------ */

/** Squared distance from a point to the nearest polygon edge (0 when inside the polygon). */
function polyEdgeDist2(px: number, py: number, pts: number[]): number {
  if (pointInPoly(px, py, pts)) return 0;
  let best = Infinity;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i, i++) {
    const ax = pts[j * 2], ay = pts[j * 2 + 1], bx = pts[i * 2], by = pts[i * 2 + 1];
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 1e-9 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d2 = (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2;
    if (d2 < best) best = d2;
  }
  return best;
}

function segDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 1e-9 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** Circle vs polygon collision. Returns new centre + push normal, or null when no overlap. */
function circlePolyCollision(x: number, y: number, r: number, pts: number[], cx: number, cy: number): { x: number; y: number; nx: number; ny: number } | null {
  let closestX = 0, closestY = 0, closestD2 = Infinity;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i, i++) {
    const ax = pts[j * 2], ay = pts[j * 2 + 1], bx = pts[i * 2], by = pts[i * 2 + 1];
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 1e-9 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + t * dx, qy = ay + t * dy;
    const d2 = (x - qx) ** 2 + (y - qy) ** 2;
    if (d2 < closestD2) { closestD2 = d2; closestX = qx; closestY = qy; }
  }
  const inside = pointInPoly(x, y, pts);
  if (inside) {
    // push out through nearest edge
    let ux = closestX - x, uy = closestY - y;
    let ul = Math.hypot(ux, uy);
    if (ul < 1e-5) {
      ux = cx - x; uy = cy - y; ul = Math.hypot(ux, uy) || 1;
      // point exactly on boundary; push toward centroid? then we'd be more inside. Use reverse.
      ux = -ux; uy = -uy;
    }
    ux /= ul; uy /= ul;
    const newX = closestX + ux * (r + 0.03);
    const newY = closestY + uy * (r + 0.03);
    return { x: newX, y: newY, nx: ux, ny: uy };
  }
  if (closestD2 >= r * r) return null;
  const d = Math.sqrt(closestD2) || 1e-4;
  const nx = (x - closestX) / d, ny = (y - closestY) / d;
  return { x: closestX + nx * r, y: closestY + ny * r, nx, ny };
}
