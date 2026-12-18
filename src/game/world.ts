import type { RawArea, RawBuilding, RawCityData, RawLandmark, RawRoad } from '../types';
import { clamp, hashString } from '../utils';

export const ROAD_CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'living_street', 'service', 'unclassified', 'link'] as const;
// 0 grass, 1 forest, 2 park, 3 garden, 4 pitch, 5 sand, 6 cemetery, 7 plaza, 8 water
export const AREA_KINDS = ['grass', 'forest', 'park', 'garden', 'pitch', 'sand', 'cemetery', 'plaza', 'water'] as const;

/** Multiplier on edge length for routing: prefer main roads slightly, penalise alleys/service lanes. */
const CLASS_COST = [0.9, 0.9, 0.92, 0.95, 1.0, 1.05, 1.15, 1.35, 1.05, 1.0];
const MIN_COST = 0.9;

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
}

export interface Waterway {
  pts: number[];
  width: number;
  path: Path2D;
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

interface RoadSeg {
  roadIdx: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  halfW: number;
  cls: number;
}

export interface AdjEdge {
  to: number;
  len: number;
  cost: number;
  cls: number;
  w: number;
  roadIdx: number;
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

function makePolyPath(pts: number[]): Path2D {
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
  landmarks: GameLandmark[] = [];
  missions: GameLandmark[] = [];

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

  // Spatial indices
  private roadGrid = new Map<number, number[]>(); // seg index list
  private segs: RoadSeg[] = [];
  private buildingGrid = new Map<number, number[]>();
  private waterGrid = new Map<number, number[]>();
  private waterAreas: { area: Area; pts: number[]; path: Path2D; idx: number }[] = [];
  private allNodesInMain: number[] = [];

  constructor(raw: RawCityData) {
    this.raw = raw;
    this.buildRoads(raw.roads, raw.roadNames);
    this.buildAreas(raw.areas);
    this.buildBuildings(raw.buildings);
    this.buildWaterways(raw);
    this.buildGraph(raw);
    this.buildSpatial();
    this.resolveLandmarks(raw);
  }

  /* ------------------------------- Builders ------------------------------- */

  private buildRoads(roads: RawRoad[], names: string[]) {
    this.roads = roads.map((r, idx) => {
      const bb = polyBBox(r.p);
      const name = r.n >= 0 && r.n < names.length ? names[r.n] : '';
      const hash = hashString(`${r.p[0]},${r.p[1]},${r.c},${r.n}`);
      return {
        idx, cls: r.c, width: r.w, nameIdx: r.n, name, oneway: r.o === 1, pts: r.p,
        path: makeLinePath(r.p), ...bb, length: polyLength(r.p), hash,
      };
    });
  }

  private buildAreas(rawAreas: RawArea[]) {
    this.areas = rawAreas.map((a, idx) => {
      const bb = polyBBox(a.p);
      const [cx, cy] = polyCentroid(a.p);
      return { idx, pts: a.p, path: makePolyPath(a.p), ...bb, cx, cy, kind: a.k, area: polyArea(a.p), name: a.n };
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
        h: b.h ?? 10, landmark: b.k === 1, colorIdx, name: b.n,
      };
    });
  }

  private buildWaterways(raw: RawCityData) {
    this.waterways = raw.waterways.map((w) => ({ pts: w.p, width: w.w, path: makeLinePath(w.p) }));
    this.trees = raw.trees || [];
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
    for (const r of this.roads) {
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const ax = r.pts[i], ay = r.pts[i + 1], bx = r.pts[i + 2], by = r.pts[i + 3];
        if (ax === bx && ay === by) continue;
        const a = nodeOf(ax, ay), b = nodeOf(bx, by);
        const len = Math.hypot(bx - ax, by - ay);
        const cost = len * CLASS_COST[r.cls];
        this.adj[a].push({ to: b, len, cost, cls: r.cls, w: r.width, roadIdx: r.idx });
        this.adj[b].push({ to: a, len, cost, cls: r.cls, w: r.width, roadIdx: r.idx });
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
    // Spawn: match exact quantised node, else nearest node with at least one edge
    let sx = raw.spawn.x, sy = raw.spawn.y;
    let spawnNode = -1;
    const exact = nodeMap.get(keyOf(sx, sy));
    if (exact !== undefined && this.adj[exact].length) spawnNode = exact;
    if (spawnNode < 0) {
      let best = Infinity;
      for (let i = 0; i < n; i++) {
        if (!this.adj[i].length) continue;
        const d = (this.nodeX[i] - sx) ** 2 + (this.nodeY[i] - sy) ** 2;
        if (d < best) { best = d; spawnNode = i; }
      }
    }
    if (spawnNode < 0) throw new Error('Road network has no drivable nodes');
    // Avoid tiny fragments
    if (this.compSizes[this.nodeComp[spawnNode]] < 20) {
      let best = Infinity, bestNode = spawnNode;
      for (let i = 0; i < n; i++) {
        if (!this.adj[i].length || this.compSizes[this.nodeComp[i]] < 20) continue;
        const d = (this.nodeX[i] - sx) ** 2 + (this.nodeY[i] - sy) ** 2;
        if (d < best) { best = d; bestNode = i; }
      }
      spawnNode = bestNode;
    }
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
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const x1 = r.pts[i], y1 = r.pts[i + 1], x2 = r.pts[i + 2], y2 = r.pts[i + 3];
        const segIdx = this.segs.length;
        this.segs.push({ roadIdx: r.idx, x1, y1, x2, y2, halfW: r.width / 2, cls: r.cls });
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

  /** Nearest node in the drivable component that sits on a comfortable street (not a 4m service alley or ramp). */
  nearestComfortableNode(x: number, y: number): number {
    return this.nearestDropoffNode(x, y);
  }

  private nearestDropoffNode(x: number, y: number): number {
    let good = -1, goodD = Infinity;
    for (const i of this.allNodesInMain) {
      const dx = this.nodeX[i] - x, dy = this.nodeY[i] - y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= goodD * goodD) continue;
      let ok = false;
      for (const e of this.adj[i]) {
        if (e.cls <= 5 && e.w >= 6.2) { ok = true; break; }
      }
      if (ok) { good = i; goodD = Math.sqrt(d2); }
    }
    if (good >= 0 && goodD <= 430) return good;
    return this.nearestReachableNode(x, y);
  }

  private resolveLandmarks(raw: RawCityData) {
    const rawLms: RawLandmark[] = raw.landmarks || [];
    for (const lm of rawLms) {
      if (lm.reach === false) continue;
      const node = this.nearestDropoffNode(lm.x, lm.y);
      if (node < 0) continue;
      const roadDist = Math.hypot(this.nodeX[node] - lm.x, this.nodeY[node] - lm.y);
      if (roadDist > 430) continue;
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
          if (x < Math.min(s.x1, s.x2) - best || x > Math.max(s.x1, s.x2) + best || y < Math.min(s.y1, s.y2) - best || y > Math.max(s.y1, s.y2) + best) continue;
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
    return { dist: Math.max(0, d - bestSeg.halfW), onRoad: d <= bestSeg.halfW + 0.45, road, name: road.name };
  }

  /** Returns true if point lies in a water polygon, unless it's on a road (bridge/causeway). */
  isWaterAt(x: number, y: number, ignoreRoads = false): boolean {
    const cx = Math.floor(x / B_CELL), cy = Math.floor(y / B_CELL);
    const arr = this.waterGrid.get(ckey(cx, cy));
    if (!arr) return false;
    for (const wi of arr) {
      const w = this.waterAreas[wi];
      if (x < w.area.minX || x > w.area.maxX || y < w.area.minY || y > w.area.maxY) continue;
      if (!pointInPoly(x, y, w.pts)) continue;
      if (ignoreRoads) return true;
      // if on bridge/road, not water
      if (!this.nearestRoad(x, y, 22).onRoad) return true;
    }
    return false;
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

  /** A* over the real road graph. Returns null if unreachable. */
  findRoute(from: number, to: number): Route | null {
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
        const ng = g[u] + e.cost;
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
    const ax = pts[j], ay = pts[j + 1], bx = pts[i], by = pts[i + 1];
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
