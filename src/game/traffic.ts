import { factoryColor, trafficStyle, US_MIX } from './usTraffic';
import type { CityMeta } from '../types';
import type { CityWorld } from './world';
import { PointGrid } from './pointGrid';
import { clamp } from '../utils';
import { TRAFFIC_VARIANT_COUNT, TRAFFIC_VARIANT_INFO } from './carModel';

/** Countries in the shipped atlas where traffic keeps left. */
const LEFT_DRIVING = new Set(['GB', 'JP', 'AU', 'SG', 'ZA', 'IE', 'IN', 'NZ', 'TH', 'MY', 'ID', 'KE', 'HK', 'CY', 'MT']);

export type SignalState = 'green' | 'amber' | 'red';
export type SignalQuery = (x: number, z: number, heading: number, range?: number) => SignalState | null;

export interface TrafficCar {
  edge: number;
  dir: 1 | -1;
  nextEdge: number;
  nextDir: 1 | -1;
  s: number;
  speed: number;
  x: number;
  y: number;
  heading: number;
  vx: number;
  vy: number;
  colorIdx: number;
  /** Vehicle body style index (see buildTrafficVariant). */
  variant: number;
  scale: number;
  /** Collision footprint (metres, before scale). */
  len: number;
  wid: number;
  braking: boolean;
  stun: number;
  nearMissCooldown: number;
  hitCooldown: number;
  zest: number;
  /** Seconds spent held up by the player's car (drives the horn). */
  blocked: number;
  /** Metres shifted to the car's right to get round a player who stands in the way, and the shift it is after. */
  dodge: number;
  dodgeTo: number;
  /** Seconds spent queueing for a junction, and spent stationary for any reason other than a red light. */
  waiting: number;
  stuck: number;
  /** The car this one is standing still for, if any. */
  waitsFor: TrafficCar | null;
  /** Seconds left of a right of way granted to break a standoff, and how firmly it is taken. */
  push: number; pushes: number;
  /** Near-miss tracking while the player is alongside: closest body gap so far and the closing speed there. */
  passGap: number;
  passSpeed: number;
  /** Set when the player touched this car during the current pass, which voids the near miss. */
  passHit: boolean;
  /** Bézier joining the previous edge's lane to this one (second half of a junction turn). */
  inCurve: LaneCurve | null;
  /** Bézier joining this edge's lane to the next one (first half of a junction turn). */
  outCurve: LaneCurve | null;
}

interface LaneCurve {
  p0x: number; p0z: number;
  cx: number; cz: number;
  p1x: number; p1z: number;
  dOut: number; dIn: number;
}

interface TEdge {
  a: number;
  b: number;
  len: number;
  w: number;
  cls: number;
  /** Speed limit in m/s. */
  limit: number;
  mx: number;
  my: number;
  /** 0 = two-way, +1 = only a→b, -1 = only b→a. */
  oneway: number;
  /** Kerbside parking on the left / right of a→b. */
  parkL: boolean;
  parkR: boolean;
  /** Lane centre (metres to the right of a→b) for each legal direction; null when traffic may not go that way. */
  laneFwd: number | null;
  laneBack: number | null;
  /** A pedestrian crossing lies right at the a / b end. */
  zebraA: boolean;
  zebraB: boolean;
}

export interface NearMiss { car: TrafficCar; gap: number; closing: number }

export interface TrafficCollision {
  x: number;
  y: number;
  nx: number;
  ny: number;
  impact: number;
  car: TrafficCar;
}

export const TRAFFIC_COLORS = [
  '#e6e3dc', // pearl white
  '#d7a01c', // taxi yellow
  '#2a5f66', // harbour teal
  '#33425e', // navy
  '#9c3b2e', // brick red
  '#989ea4', // silver
  '#24272c', // graphite
  '#6b7a6d', // sage green
  '#b8b0a0', // champagne beige
  '#4c3044', // plum
  '#4f7fae', // sky blue
  '#c4622d', // burnt orange
  '#f2f3f3', '#111316', '#b6bbc0', '#51565c', '#b01c22', '#19477b', // 12-17
  '#7d8a84', '#8d9296', '#5b6349', '#ec4828', '#c8102e', '#ffca16', '#0089cd', '#f0efeb', // 18-25
];

/** Weighted everyday car colours (indexes into TRAFFIC_COLORS): mostly white, black and grey. */
const CAR_COLOR_WEIGHTS = [24, 2, 4, 8, 6, 18, 20, 3, 7, 2, 5, 1];
const COMMERCIAL_COLORS = [0, 0, 5, 5, 6, 3, 8];

/** Per-city vehicle mix over the 8 body styles (hatch, saloon, SUV, van, taxi, bus, box truck, pickup). */
const CITY_MIX: Record<string, number[]> = {
  'new-york': [8, 22, 20, 12, 30, 3, 3, 2],
  florida: [10, 24, 36, 6, 1, 1, 3, 19],
  paris: [32, 26, 14, 12, 8, 4, 3, 1],
  london: [25, 30, 15, 12, 8, 6, 2, 2],
  tokyo: [30, 20, 7, 18, 20, 3, 2, 0],
  sydney: [20, 24, 26, 10, 6, 4, 4, 6],
  rio: [34, 24, 14, 10, 8, 5, 3, 2],
  reykjavik: [26, 24, 30, 8, 4, 2, 2, 4],
  'cape-town': [24, 24, 22, 12, 8, 3, 3, 4],
  rome: [34, 24, 16, 10, 6, 4, 3, 3],
  singapore: [20, 30, 22, 10, 10, 5, 2, 1],
};
const DEFAULT_MIX = [26, 26, 20, 10, 7, 4, 4, 3];
/** Livery colours (TRAFFIC_COLORS indexes) for taxis and buses by city. */
const TAXI_COLORS: Record<string, number[]> = {
  'new-york': [1], london: [6], tokyo: [1, 2, 4, 0], paris: [6, 0], sydney: [0, 1], rio: [1, 0],
  reykjavik: [0, 6], 'cape-town': [0, 1], rome: [0, 6], singapore: [3, 1],
};
const BUS_COLORS: Record<string, number[]> = {
  'new-york': [3, 0], paris: [2, 0], london: [4], tokyo: [2, 0], sydney: [3, 0], rio: [1, 0],
  reykjavik: [0, 2], 'cape-town': [0, 3], rome: [11, 0], singapore: [7, 0],
};

export const TRAFFIC_COUNT = 34;

/** Bumper-to-bumper gap kept in a stationary queue (metres). */
const QUEUE_GAP = 1.5;
/** Two lanes on one street need their centres at least this far apart, or traffic treats it as one lane. */
const MIN_LANE_SEP = 2.3;
/** A near miss needs this body-to-body gap (m) or less, this player speed and this closing speed (m/s). */
const NEAR_MISS_GAP = 1.0, NEAR_MISS_SPEED = 9.7, NEAR_MISS_CLOSING = 7;
/** Player hull half-width (metres); the half-length depends on the chosen body. */
const PLAYER_HW = 0.94;

/** Gap in metres between two oriented boxes (0 when they overlap), by separating axes plus corner distance. */
function boxGap(
  ax: number, ay: number, ah: number, ahl: number, ahw: number,
  bx: number, by: number, bh: number, bhl: number, bhw: number,
): number {
  let best = Infinity;
  let overlap = true;
  const side = (px: number, py: number, ph: number, phl: number, phw: number, qx: number, qy: number, qh: number, qhl: number, qhw: number) => {
    const c = Math.cos(qh), n = Math.sin(qh), pc = Math.cos(ph), pn = Math.sin(ph);
    let minF = Infinity, maxF = -Infinity, minR = Infinity, maxR = -Infinity;
    for (let k = 0; k < 4; k++) {
      const lf = k < 2 ? phl : -phl, lr = k % 2 ? phw : -phw;
      const dx = px + pc * lf - pn * lr - qx, dy = py + pn * lf + pc * lr - qy;
      const f = dx * c + dy * n, r = -dx * n + dy * c;
      minF = Math.min(minF, f); maxF = Math.max(maxF, f); minR = Math.min(minR, r); maxR = Math.max(maxR, r);
      best = Math.min(best, Math.hypot(Math.max(0, Math.abs(f) - qhl), Math.max(0, Math.abs(r) - qhw)));
    }
    if (minF > qhl || maxF < -qhl || minR > qhw || maxR < -qhw) overlap = false;
  };
  side(ax, ay, ah, ahl, ahw, bx, by, bh, bhl, bhw);
  side(bx, by, bh, bhl, bhw, ax, ay, ah, ahl, ahw);
  return overlap ? 0 : best;
}

function weightedIndex(weights: number[], r: number): number {
  let total = 0;
  for (const w of weights) total += w;
  let acc = r * total;
  for (let i = 0; i < weights.length; i++) {
    acc -= weights[i];
    if (acc <= 0) return i;
  }
  return weights.length - 1;
}

/** What the traffic needs to know about the player's car. */
export interface PlayerPose { x: number; y: number; heading: number }

/**
 * Ambient city traffic: lightweight kinematic cars that follow the real OSM road graph, keep to the correct
 * side of the road (and the correct direction on one-way streets), steer through junctions on smooth arcs,
 * avoid kerbside parking, slow for bends, obey traffic signals when a controller is attached and yield to the player.
 */
export class TrafficSystem {
  /** Half-length of the player's car in metres. */
  playerHL = 2.18;
  readonly cars: TrafficCar[] = [];
  private readonly world: CityWorld;
  readonly leftHanded: boolean;
  private readonly edges: TEdge[] = [];
  private spawnPool = { x: Infinity, y: Infinity, indices: [] as number[] };
  private readonly nodeEdges: number[][] = [];
  /** 1 for each directed lane (2 × edge + 0 for a→b, 1 for b→a) traffic can use without ever hitting a dead end. */
  private laneLive: Uint8Array = new Uint8Array(0);
  /** Cars currently inside, or committed to, each junction. */
  private readonly junctions = new Map<number, TrafficCar[]>();
  private readonly active: boolean;
  private readonly cityId: string;
  private readonly variantCount: number;
  private readonly mix: number[];
  /** Optional live traffic-signal controller (set by the game once the street furniture exists). */
  signalQuery: SignalQuery | null = null;

  constructor(world: CityWorld, meta: CityMeta, count = TRAFFIC_COUNT, variantCount = TRAFFIC_VARIANT_COUNT) {
    this.world = world;
    this.leftHanded = LEFT_DRIVING.has((meta.countryCode || '').toUpperCase());
    this.cityId = trafficStyle(world.raw.id) || 'generic';
    this.variantCount = Math.max(1, variantCount);
    this.mix = [...(CITY_MIX[this.cityId] || DEFAULT_MIX), ...(US_MIX[this.cityId] ?? [])].slice(0, this.variantCount);
    const nodeCount = world.nodeX.length;
    this.nodeEdges = Array.from({ length: nodeCount }, () => []);
    // Streets with room for one lane carry traffic one way; along the mission route, make that the player's way.
    const zebras = new PointGrid(8, world.raw.props?.crossings ?? [], 3);
    const missionWay = new Set<number>();
    let from = world.spawnNode;
    for (const stop of world.missions) {
      const nodes = world.findRoute(from, stop.node)?.nodes ?? [];
      for (let i = 1; i < nodes.length; i++) missionWay.add(nodes[i - 1] * nodeCount + nodes[i]);
      from = stop.node;
    }
    for (let u = 0; u < nodeCount; u++) {
      if (world.nodeComp[u] !== world.mainComp) continue;
      for (const e of world.adj[u]) {
        if (e.to <= u) continue;
        if (world.nodeComp[e.to] !== world.mainComp) continue;
        const minW = e.cls === 7 ? 6.0 : 5.2;
        if (e.cls > 8 || e.w < minW || e.len < 4.5) continue;
        const road = world.roads[e.roadIdx];
        const ax = world.nodeX[u], ay = world.nodeY[u], bx = world.nodeX[e.to], by = world.nodeY[e.to];
        const idx = this.edges.length;
        this.edges.push({
          a: u, b: e.to, len: e.len, w: e.w, cls: e.cls, limit: road.limit * 0.447,
          mx: (ax + bx) / 2, my: (ay + by) / 2,
          oneway: e.oneway,
          parkL: e.fwd ? road.parkL : road.parkR,
          parkR: e.fwd ? road.parkR : road.parkL,
          laneFwd: null, laneBack: null,
          zebraA: zebras.some(ax, ay, 1.2), zebraB: zebras.some(bx, by, 1.2),
        });
        const along = missionWay.has(u * nodeCount + e.to), against = missionWay.has(e.to * nodeCount + u);
        this.assignLanes(this.edges[idx], along === against ? e.fwd : along);
        if (road.centreLane) {
          // Keep out of the turn lane in the middle.
          this.edges[idx].laneFwd = e.w / 3 * (this.leftHanded ? -1 : 1);
          this.edges[idx].laneBack = -e.w / 3 * (this.leftHanded ? -1 : 1);
        }
        this.nodeEdges[u].push(idx);
        this.nodeEdges[e.to].push(idx);
      }
    }
    this.findCirculation();
    this.active = this.edges.length > 10 && this.laneLive.some((v) => v === 1);
    if (!this.active) return;
    // The renderer allocates its meshes from this list, so the cast is complete from the start: when the streets
    // around the spawn are full, the rest begin further out and are recycled towards the player.
    for (let i = 0; i < count; i++) {
      if (!(i < 8 && this.addCar(world.spawnX, world.spawnY, 32, 105)) &&
          !this.addCar(world.spawnX, world.spawnY, 45, 235) && !this.addCar(world.spawnX, world.spawnY, 235, 2500)) break;
    }
  }

  /** Add one car to the cast, if there is a clear stretch of street for it. */
  private addCar(px: number, py: number, minR: number, maxR: number): boolean {
    const variant = weightedIndex(this.mix, Math.random());
    const car: TrafficCar = {
      edge: 0, dir: 1, nextEdge: 0, nextDir: 1, s: 0, speed: 0,
      x: px, y: py, heading: 0, vx: 0, vy: 0,
      colorIdx: this.pickColor(variant), variant, scale: variant >= 8 ? .99 + Math.random() * .02 : 0.94 + Math.random() * 0.12,
      len: TRAFFIC_VARIANT_INFO[variant]?.length ?? 4.1, wid: TRAFFIC_VARIANT_INFO[variant]?.width ?? 1.84,
      braking: false, stun: 0, nearMissCooldown: 0, hitCooldown: 0,
      zest: 0.86 + Math.random() * 0.28, blocked: 0, dodge: 0, dodgeTo: 0,
      waiting: 0, stuck: 0, waitsFor: null, push: 0, pushes: 0, passGap: Infinity, passSpeed: 0, passHit: false,
      inCurve: null, outCurve: null,
    };
    if (!this.assignCar(car, px, py, minR, maxR)) return false;
    this.cars.push(car);
    return true;
  }

  /** Livery for a body style: taxis and buses wear their city's colours, vans/trucks are mostly white. */
  private pickColor(variant: number): number {
    if (variant >= 8) return factoryColor(variant, Math.random());
    if (this.variantCount >= 8) {
      if (variant === 4) { const c = TAXI_COLORS[this.cityId] || [1]; return c[Math.floor(Math.random() * c.length)]; }
      if (variant === 5) { const c = BUS_COLORS[this.cityId] || [0]; return c[Math.floor(Math.random() * c.length)]; }
      if (variant === 3 || variant === 6) return COMMERCIAL_COLORS[Math.floor(Math.random() * COMMERCIAL_COLORS.length)];
    }
    return weightedIndex(CAR_COLOR_WEIGHTS, Math.random());
  }

  /** True when a car may travel along `idx` in direction `dir`. */
  private allowed(idx: number, dir: 1 | -1): boolean {
    return this.laneLive[idx * 2 + (dir === 1 ? 0 : 1)] === 1;
  }

  /**
   * Work out where traffic drives on this street. One-way streets use the middle of whatever carriageway kerbside
   * parking leaves. Two-way streets get a lane each way when two cars really fit side by side; narrower ones carry
   * ambient traffic in one direction only (`forward` = a→b) so cars never meet head-on.
   */
  private assignLanes(e: TEdge, forward: boolean): void {
    const half = e.w / 2;
    const clearR = half - (e.parkR ? 3.3 : 1.25);
    const clearL = half - (e.parkL ? 3.3 : 1.25);
    const mid = (clearR - clearL) / 2;
    const single = clamp(mid, Math.min(mid, -clearL + 1.1), Math.max(mid, clearR - 1.1));
    if (e.oneway !== 0) {
      if (e.oneway > 0) e.laneFwd = single; else e.laneBack = single;
      return;
    }
    // Offsets are measured to the right of a→b; keep-right traffic going a→b sits on the positive side.
    let right = clamp(clearR - 1.2, 0, 3.05), left = -clamp(clearL - 1.2, 0, 3.05);
    if (right - left < MIN_LANE_SEP && clearL + clearR >= MIN_LANE_SEP + 1.8) {
      right = mid + MIN_LANE_SEP / 2; left = mid - MIN_LANE_SEP / 2;
    }
    if (right - left >= MIN_LANE_SEP - 1e-6) {
      e.laneFwd = this.leftHanded ? left : right;
      e.laneBack = this.leftHanded ? right : left;
    } else if (forward) e.laneFwd = single;
    else e.laneBack = single;
  }

  /**
   * Keep traffic on lanes it can drive along forever. The directed lanes are grouped into strongly connected sets,
   * where a lane leads to every legal exit except its own reverse. Those circuits, plus every lane that feeds into
   * one, are live; the rest only run into the clipped map edge or a cul-de-sac and stay empty.
   */
  private findCirculation(): void {
    const n = this.edges.length * 2;
    const lane = (l: number) => { const e = this.edges[l >> 1]; return l & 1 ? e.laneBack : e.laneFwd; };
    const exits: number[][] = Array.from({ length: n }, () => []);
    const entries: number[][] = Array.from({ length: n }, () => []);
    for (let l = 0; l < n; l++) {
      if (lane(l) === null) continue;
      const e = this.edges[l >> 1];
      const node = l & 1 ? e.a : e.b;
      for (const idx of this.nodeEdges[node]) {
        const next = idx * 2 + (this.edges[idx].a === node ? 0 : 1);
        if (next === (l ^ 1) || lane(next) === null) continue;
        exits[l].push(next); entries[next].push(l);
      }
    }
    const seen = new Uint8Array(n);
    const order: number[] = [];
    for (let s0 = 0; s0 < n; s0++) {
      if (seen[s0]) continue;
      seen[s0] = 1;
      const stack = [s0], cursor = [0];
      while (stack.length) {
        const top = stack.length - 1;
        if (cursor[top] >= exits[stack[top]].length) { order.push(stack.pop()!); cursor.pop(); continue; }
        const v = exits[stack[top]][cursor[top]++];
        if (!seen[v]) { seen[v] = 1; stack.push(v); cursor.push(0); }
      }
    }
    this.laneLive = new Uint8Array(n);
    const live: number[] = [];
    const done = new Uint8Array(n);
    for (let i = order.length - 1; i >= 0; i--) {
      if (done[order[i]]) continue;
      done[order[i]] = 1;
      const group = [order[i]];
      for (let k = 0; k < group.length; k++) for (const v of entries[group[k]]) if (!done[v]) { done[v] = 1; group.push(v); }
      let metres = 0;
      for (const l of group) metres += this.edges[l >> 1].len;
      if (group.length < 4 || metres < 400) continue;
      for (const l of group) { this.laneLive[l] = 1; live.push(l); }
    }
    for (let k = 0; k < live.length; k++) {
      for (const v of entries[live[k]]) if (!this.laneLive[v]) { this.laneLive[v] = 1; live.push(v); }
    }
  }

  private halfLen(c: TrafficCar): number { return (c.len / 2) * c.scale; }
  private halfWid(c: TrafficCar): number { return (c.wid / 2) * c.scale; }

  /** Try to place a car on a random drivable edge in an annulus around (px, py). False when nowhere is clear. */
  private assignCar(car: TrafficCar, px: number, py: number, minR: number, maxR: number): boolean {
    // Reuse the local live road set as cars recycle. Weight by usable length so
    // streets split into dozens of short OSM segments do not attract all cars.
    const pool = this.spawnPool;
    if (maxR <= 235 && Math.hypot(px - pool.x, py - pool.y) > 60) {
      pool.x = px; pool.y = py; pool.indices.length = 0;
      this.edges.forEach((e, idx) => {
        if (e.len < 10 || (!this.allowed(idx, 1) && !this.allowed(idx, -1))) return;
        if (Math.hypot(e.mx - px, e.my - py) > 295 + e.len / 2) return;
        for (let s = 0; s < e.len; s += 20) pool.indices.push(idx);
      });
    }
    const local = maxR <= 235 ? pool.indices : null;
    if (local && !local.length) return false;
    for (let attempt = 0; attempt < 160; attempt++) {
      const idx = local ? local[Math.floor(Math.random() * local.length)] : Math.floor(Math.random() * this.edges.length);
      const e = this.edges[idx];
      if (e.len < 10) continue;
      let dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
      if (!this.allowed(idx, dir)) dir = dir === 1 ? -1 : 1;
      if (!this.allowed(idx, dir)) continue;
      const s = 5 + Math.random() * (e.len - 10);
      const p = this.pointOnEdge(e, dir, s);
      const d = Math.hypot(p.x - px, p.y - py);
      if (d < minR || d > maxR) continue;
      const hl = this.halfLen(car);
      if (this.cars.some((o) => o !== car && Math.hypot(o.x - p.x, o.y - p.y) < hl + this.halfLen(o) + 16)) continue;
      this.leaveJunctions(car);
      car.edge = idx;
      car.dir = dir;
      car.s = s;
      car.speed = 4 + Math.random() * 4;
      car.stun = 0; car.blocked = 0; car.dodge = 0; car.dodgeTo = 0; car.waiting = 0; car.stuck = 0;
      car.passGap = Infinity; car.passHit = false;
      car.inCurve = null;
      this.planNext(car);
      this.syncPose(car);
      car.vx = Math.cos(car.heading) * car.speed;
      car.vy = Math.sin(car.heading) * car.speed;
      return true;
    }
    return false;
  }

  /** Signed lateral offset (metres to the right of the direction of travel) of the driving lane. */
  private laneOffset(e: TEdge, dir: 1 | -1): number {
    return ((dir === 1 ? e.laneFwd : e.laneBack) ?? 0) * dir;
  }

  private edgeDir(e: TEdge, dir: 1 | -1): { fx: number; fy: number; sx: number; sy: number } {
    const w = this.world;
    const ax = w.nodeX[e.a], ay = w.nodeY[e.a], bx = w.nodeX[e.b], by = w.nodeY[e.b];
    const d = e.len || 1;
    const fx = ((bx - ax) / d) * dir;
    const fy = ((by - ay) / d) * dir;
    return { fx, fy, sx: dir === 1 ? ax : bx, sy: dir === 1 ? ay : by };
  }

  private pointOnEdge(e: TEdge, dir: 1 | -1, s: number): { x: number; y: number; heading: number; fx: number; fy: number } {
    const { fx, fy, sx, sy } = this.edgeDir(e, dir);
    const rx = -fy, ry = fx;
    const off = this.laneOffset(e, dir);
    return {
      x: sx + fx * s + rx * off,
      y: sy + fy * s + ry * off,
      heading: Math.atan2(fy, fx),
      fx, fy,
    };
  }

  private planNext(car: TrafficCar): void {
    const e = this.edges[car.edge];
    const endNode = car.dir === 1 ? e.b : e.a;
    const list = this.nodeEdges[endNode];
    const { fx, fy } = this.edgeDir(e, car.dir);
    let total = 0;
    const weights: number[] = [];
    const dirs: (1 | -1)[] = [];
    for (let i = 0; i < list.length; i++) {
      const idx = list[i];
      const cand = this.edges[idx];
      const nd: 1 | -1 = cand.a === endNode ? 1 : -1;
      dirs.push(nd);
      if (idx === car.edge && list.length > 1) { weights.push(0); continue; }
      if (!this.allowed(idx, nd)) { weights.push(0); continue; }
      const cd = this.edgeDir(cand, nd);
      const dot = clamp(cd.fx * fx + cd.fy * fy, -1, 1);
      // Strongly prefer going straight, mildly prefer wider streets, never pick an immediate U-turn unless trapped.
      let w = Math.pow(Math.max(0.02, dot + 0.16), 2.6) + (cand.w >= 9 ? 0.22 : 0.05);
      if (dot < -0.75) w *= 0.05;
      weights.push(w);
      total += w;
    }
    let chosen = list[0];
    let chosenDir: 1 | -1 = dirs[0];
    // Every live lane has at least one live exit, so `total` is always positive.
    let r = Math.random() * total;
    for (let i = 0; i < list.length; i++) {
      if (weights[i] <= 0) continue;
      chosen = list[i]; chosenDir = dirs[i];
      r -= weights[i];
      if (r <= 0) break;
    }
    car.nextEdge = chosen;
    car.nextDir = chosenDir;

    // Junction arc: quadratic Bézier from this edge's lane (dOut before the node) to the next edge's lane (dIn after it).
    const ne = this.edges[chosen];
    const dOut = Math.min(7, e.len * 0.45), dIn = Math.min(7, ne.len * 0.45);
    const A = this.pointOnEdge(e, car.dir, e.len - dOut);
    const B = this.pointOnEdge(ne, chosenDir, dIn);
    const den = A.fx * B.fy - A.fy * B.fx;
    let cx = (A.x + B.x) / 2, cz = (A.y + B.y) / 2;
    if (Math.abs(den) > 0.08) {
      const rx = B.x - A.x, ry = B.y - A.y;
      const t = clamp((rx * B.fy - ry * B.fx) / den, 0, dOut * 2.4);
      cx = A.x + A.fx * t; cz = A.y + A.fy * t;
    }
    car.outCurve = { p0x: A.x, p0z: A.y, cx, cz, p1x: B.x, p1z: B.y, dOut, dIn };
  }

  private syncPose(car: TrafficCar): void {
    this.poseAhead(car, 0, car);
  }

  /** Pose of `car` after driving `ahead` more metres along its planned path (this street, then the next one). */
  private poseAhead(car: TrafficCar, ahead: number, out: { x: number; y: number; heading: number }): void {
    this.lanePose(car, ahead, out);
    if (!car.dodge && !car.dodgeTo) return;
    const want = car.dodgeTo - car.dodge, off = car.dodge + Math.sign(want) * Math.min(Math.abs(want), ahead * 0.5);
    out.x -= Math.sin(out.heading) * off; out.y += Math.cos(out.heading) * off;
  }

  private lanePose(car: TrafficCar, ahead: number, out: { x: number; y: number; heading: number }): void {
    const e = this.edges[car.edge];
    const s = car.s + ahead;
    const k = car.outCurve;
    if (s > e.len) {
      const over = s - e.len;
      if (k && over < k.dIn) { this.poseOnCurve(out, k, 0.5 + 0.5 * (over / k.dIn)); return; }
      const q = this.pointOnEdge(this.edges[car.nextEdge], car.nextDir, over);
      out.x = q.x; out.y = q.y; out.heading = q.heading;
      return;
    }
    if (k && s > e.len - k.dOut) {
      this.poseOnCurve(out, k, 0.5 * clamp((s - (e.len - k.dOut)) / k.dOut, 0, 1));
      return;
    }
    const kin = car.inCurve;
    if (kin && s < kin.dIn) {
      this.poseOnCurve(out, kin, 0.5 + 0.5 * clamp(s / kin.dIn, 0, 1));
      return;
    }
    const p = this.pointOnEdge(e, car.dir, s);
    out.x = p.x; out.y = p.y; out.heading = p.heading;
  }

  private poseOnCurve(car: { x: number; y: number; heading: number }, k: LaneCurve, t: number): void {
    const u = 1 - t;
    car.x = u * u * k.p0x + 2 * u * t * k.cx + t * t * k.p1x;
    car.y = u * u * k.p0z + 2 * u * t * k.cz + t * t * k.p1z;
    const dx = 2 * u * (k.cx - k.p0x) + 2 * t * (k.p1x - k.cx);
    const dy = 2 * u * (k.cz - k.p0z) + 2 * t * (k.p1z - k.cz);
    if (Math.abs(dx) + Math.abs(dy) > 1e-5) car.heading = Math.atan2(dy, dx);
  }

  /* ------------------------------- Junctions ------------------------------- */

  private leaveJunctions(car: TrafficCar): void {
    for (const [node, list] of this.junctions) {
      const i = list.indexOf(car);
      if (i < 0) continue;
      list.splice(i, 1);
      if (!list.length) this.junctions.delete(node);
    }
  }

  /** True when two cars' paths through a junction would bring their bodies together. */
  private pathsConflict(a: LaneCurve, b: LaneCurve, reach: number): boolean {
    for (let i = 0; i <= 6; i++) {
      const t = i / 6, u = 1 - t;
      const ax = u * u * a.p0x + 2 * u * t * a.cx + t * t * a.p1x, az = u * u * a.p0z + 2 * u * t * a.cz + t * t * a.p1z;
      for (let j = 0; j <= 6; j++) {
        const q = j / 6, v = 1 - q;
        const bx = v * v * b.p0x + 2 * v * q * b.cx + q * q * b.p1x, bz = v * v * b.p0z + 2 * v * q * b.cz + q * q * b.p1z;
        if (Math.hypot(ax - bx, az - bz) < reach) return true;
      }
    }
    return false;
  }

  /** Claim the junction at the end of the car's street. Refused while a conflicting car is inside it. */
  private claimJunction(car: TrafficCar, node: number): boolean {
    const list = this.junctions.get(node);
    if (!list) { this.junctions.set(node, [car]); return true; }
    if (list.includes(car)) return true;
    for (const o of list) {
      const theirs = this.junctionCurve(o, node);
      if (!theirs || !car.outCurve) continue;
      // Following the same car out of the same lane is ordinary car-following, not a conflict.
      if (theirs.p0x === car.outCurve.p0x && theirs.p0z === car.outCurve.p0z) continue;
      if (this.pathsConflict(car.outCurve, theirs, this.halfWid(car) + this.halfWid(o) + 0.35)) {
        if (car.push > 0) continue;
        car.waitsFor = o;
        return false;
      }
    }
    list.push(car);
    return true;
  }

  private junctionCurve(car: TrafficCar, node: number): LaneCurve | null {
    const e = this.edges[car.edge];
    return (car.dir === 1 ? e.b : e.a) === node ? car.outCurve : car.inCurve;
  }

  /** Free road (metres) from the start of the car's next street to the tail of the last car on it. */
  private roomAfterJunction(car: TrafficCar): number {
    let room = Infinity;
    for (const o of this.cars) {
      if (o === car || o.edge !== car.nextEdge || o.dir !== car.nextDir) continue;
      const gap = o.s - this.halfLen(o) + (o.speed > 2.5 ? 6 : 0);
      if (gap < room) { room = gap; if (car.push <= 0 && gap < 12) car.waitsFor = o; }
    }
    return room;
  }

  private readonly probe = { x: 0, y: 0, heading: 0 };

  /** Metres the car can drive along its path before its nose reaches another vehicle's body, up to `range`. */
  private freePath(c: TrafficCar, range: number, player: PlayerPose, stop: { player: boolean; car: TrafficCar | null }): number {
    const hl = this.halfLen(c), hw = this.halfWid(c);
    let free = range;
    stop.player = false; stop.car = null;
    const near: { x: number; y: number; heading: number; hl: number; hw: number; player: boolean; car: TrafficCar | null }[] = [];
    const reach = range + hl + 8;
    for (const o of this.cars) {
      if (o === c || Math.abs(o.x - c.x) > reach || Math.abs(o.y - c.y) > reach) continue;
      // Breaking a standoff: first squeeze by with folded mirrors, and if that is not enough drive on regardless.
      if (c.push > 0 && c.pushes > 1 && (o === c.waitsFor || (c.pushes > 2 && o.speed < 0.3 && Math.cos(o.heading - c.heading) < 0.8))) continue;
      const tight = c.push > 0 && o === c.waitsFor ? 0.55 : 0;
      near.push({ x: o.x, y: o.y, heading: o.heading, hl: this.halfLen(o) - tight, hw: this.halfWid(o) - tight, player: false, car: o });
    }
    if (Math.abs(player.x - c.x) < reach && Math.abs(player.y - c.y) < reach) {
      near.push({ x: player.x, y: player.y, heading: player.heading, hl: this.playerHL, hw: PLAYER_HW, player: true, car: null });
    }
    if (!near.length) return free;
    const p = this.probe;
    for (let d = 0; d < free; d += 1) {
      this.poseAhead(c, hl + d, p);
      for (const o of near) {
        const dx = p.x - o.x, dy = p.y - o.y;
        const cf = Math.cos(o.heading), sf = Math.sin(o.heading);
        const lf = Math.abs(dx * cf + dy * sf), lr = Math.abs(-dx * sf + dy * cf);
        // Spread our half width over the other body's axes by relative heading.
        const cr = Math.abs(Math.cos(p.heading - o.heading)), sr = Math.abs(Math.sin(p.heading - o.heading));
        if (lf >= o.hl + hw * sr + 0.1 || lr >= o.hw + hw * cr + 0.1) continue;
        // A body already level with our own nose centre and mostly behind it is beside us, not ahead.
        if (d === 0 && (o.x - c.x) * Math.cos(c.heading) + (o.y - c.y) * Math.sin(c.heading) < 0) continue;
        free = d;
        stop.player = o.player; stop.car = o.car;
        break;
      }
    }
    return free;
  }

  /** When cars wait for each other in a ring nobody would ever move: give one of them the right of way. */
  private breakStandoff(c: TrafficCar): void {
    let o = c.waitsFor;
    for (let i = 0; i < 12 && o; i++) {
      if (o === c) {
        c.push = 5; c.pushes++; c.stuck = 0;
        return;
      }
      if (o.speed > 0.3 || o.push > 0) return;
      o = o.waitsFor;
    }
  }

  /** Advance every ambient car. Call once per driving frame. */
  update(dt: number, player: PlayerPose): void {
    if (!this.active) return;
    const pfx = Math.cos(player.heading), pfy = Math.sin(player.heading);
    const stop: { player: boolean; car: TrafficCar | null } = { player: false, car: null };
    // Targets are evaluated before motion so spacing checks use the previous frame's poses (stable and cheap).
    for (const c of this.cars) {
      c.nearMissCooldown = Math.max(0, c.nearMissCooldown - dt);
      c.hitCooldown = Math.max(0, c.hitCooldown - dt);
      c.stun = Math.max(0, c.stun - dt);
      const pDist = Math.hypot(player.x - c.x, player.y - c.y);

      // Keep the cast around the player so traffic never feels empty, and quietly retire a car that has been
      // hemmed in for a while once it is out of sight.
      const ahead = (c.x - player.x) * pfx + (c.y - player.y) * pfy;
      const unseen = pDist > 150 || (pDist > 32 && ahead < -0.35 * pDist);
      if (pDist > 255 || (c.stuck > 9 && unseen)) {
        if (this.assignCar(c, player.x, player.y, 145, 235)) continue;
      }
      if (c.stun > 0) { c.blocked += dt; continue; }

      let guard = 0;
      while (guard++ < 4) {
        const over = c.s - this.edges[c.edge].len;
        if (over < -0.08) break;
        c.edge = c.nextEdge;
        c.dir = c.nextDir;
        c.s = clamp(over, 0, this.edges[c.edge].len);
        c.inCurve = c.outCurve;
        this.planNext(c);
      }
      const e = this.edges[c.edge];
      const hl = this.halfLen(c);
      const remaining = e.len - c.s;
      const { fx, fy } = this.edgeDir(e, c.dir);
      const out = c.outCurve;
      const dOut = out ? out.dOut : 0;

      // Base desired speed by street size.
      const posted = this.cityId === 'florida'; // Lee County drives to its signs
      let target = (posted ? Math.min(23, e.limit * 0.94) : e.cls <= 4 ? (e.w >= 11 ? 13.2 : 10.8) : e.cls <= 6 ? 9.2 : 7.8) * c.zest;
      // Ease off for the junction ahead: slower the sharper the turn.
      let turnSpeed = target;
      if (out) {
        const nd = this.edgeDir(this.edges[c.nextEdge], c.nextDir);
        const dot = fx * nd.fx + fy * nd.fy;
        turnSpeed = 3.0 + ((dot + 1) / 2) * 8.5;
        const distToCurve = remaining - dOut;
        if (distToCurve < 17) target = Math.min(target, turnSpeed + clamp(distToCurve / 17, 0, 1) * 3.4);
        // Faster traffic starts braking as far back as a comfortable 3.5 m/s² needs.
        else target = Math.min(target, Math.sqrt((turnSpeed + 3.4) ** 2 + 7 * (distToCurve - 17)));
      }
      if (c.inCurve && c.s < c.inCurve.dIn) target = Math.min(target, turnSpeed + 1.2);

      if (c.push > 0) c.push -= dt;
      else c.waitsFor = null;
      let holdForLight = false;
      // Traffic signals: stop before the junction arc unless already committed to it.
      // With a crossing at the end of this stretch, wait behind its stop line.
      let stopS = e.len - dOut - hl - 0.4;
      if ((c.dir === 1 ? e.zebraB : e.zebraA) && e.len - hl - 3.6 > 2) stopS = Math.min(stopS, e.len - hl - 3.6);
      const committed = c.s > stopS + 0.8;
      if (this.signalQuery && out && !committed) {
        const probe = this.pointOnEdge(e, c.dir, Math.max(0, Math.min(c.s + 6, e.len)));
        const st = this.signalQuery(probe.x, probe.y, Math.atan2(fy, fx), 42);
        if (st === 'red' || (st === 'amber' && !(c.s > stopS - 6.5 && c.speed > 5.5))) {
          target = Math.min(target, Math.max(0, (stopS - c.s) * 0.9), Math.sqrt(8 * Math.max(0, stopS - c.s)));
          holdForLight = stopS - c.s < 30;
        }
      }

      // Junctions: claim the crossing before entering it, and never enter without room to leave.
      const endNode = c.dir === 1 ? e.b : e.a;
      const startNode = c.dir === 1 ? e.a : e.b;
      let queueing = false;
      if (out && this.nodeEdges[endNode].length > 2) {
        const brake = 3 + c.speed * c.speed / 12;
        if (committed) {
          // Already on the crossing (or placed there): hold it so nobody else drives into us.
          if (!this.claimJunction(c, endNode)) this.junctions.get(endNode)!.push(c);
        } else if (stopS - c.s < brake) {
          const need = Math.min(out.dIn + hl * 2 + 1, this.edges[c.nextEdge].len);
          const clear = !holdForLight && (this.roomAfterJunction(c) > need || c.waiting > 14 || c.push > 0);
          if (!clear || !this.claimJunction(c, endNode)) {
            const held = this.junctions.get(endNode);
            const i = held ? held.indexOf(c) : -1;
            if (held && i >= 0) { held.splice(i, 1); if (!held.length) this.junctions.delete(endNode); }
            target = Math.min(target, Math.max(0, (stopS - c.s) * 0.9), Math.sqrt(8 * Math.max(0, stopS - c.s)));
            queueing = true;
          }
        }
      }
      c.waiting = queueing && !holdForLight && c.speed < 0.5 ? c.waiting + dt : queueing ? c.waiting : 0;
      // Release the junction behind us once the tail is clear of it.
      const behind = this.junctions.get(startNode);
      if (behind && c.s > (c.inCurve ? c.inCurve.dIn : 0) + hl) {
        const i = behind.indexOf(c);
        if (i >= 0) { behind.splice(i, 1); if (!behind.length) this.junctions.delete(startNode); }
      }

      // Follow whatever is really in our path (traffic or player), measured from bumper to bodywork.
      const range = 5 + c.speed * 1.6;
      const free = this.freePath(c, range, player, stop);
      if (free < range) target = Math.min(target, Math.max(0, (free - QUEUE_GAP) * 0.95));
      if (c.push <= 0 && stop.car && free < 5) c.waitsFor = stop.car;
      if (stop.player && free < 5) c.blocked += dt;
      else c.blocked = Math.max(0, c.blocked - dt * 2);
      // A player who stays in the way is driven round, on whichever side has more room, not waited for all day.
      if (c.blocked > 6 && !c.dodgeTo) {
        const right = -(player.x - c.x) * Math.sin(c.heading) + (player.y - c.y) * Math.cos(c.heading);
        c.dodgeTo = right > 0 ? -2.1 : 2.1;
      } else if (c.blocked > 16) { c.dodgeTo = -c.dodgeTo; c.blocked = 6.5; }
      else if (c.dodgeTo && pDist > 11) c.dodgeTo = 0;
      if (c.dodge !== c.dodgeTo) {
        const step = (0.45 + c.speed * 0.3) * dt, want = c.dodgeTo - c.dodge;
        c.dodge = Math.abs(want) <= step ? c.dodgeTo : c.dodge + Math.sign(want) * step;
      }

      const rateUp = 4.2, rateDown = target < 0.5 ? 13 : 8.8;
      if (c.speed < target) c.speed = Math.min(target, c.speed + rateUp * dt);
      else c.speed = Math.max(target, c.speed - rateDown * dt);
      c.braking = target < 0.6 || c.speed > target + 0.9;
      c.stuck = c.speed < 0.3 && !holdForLight ? c.stuck + dt : 0;
      if (c.stuck > 5 && c.push <= 0) this.breakStandoff(c);
      else if (c.speed > 4 && c.push <= 0) c.pushes = 0;

      c.s += c.speed * dt;
      this.syncPose(c);
      c.vx = Math.cos(c.heading) * c.speed; c.vy = Math.sin(c.heading) * c.speed;
    }
  }

  /**
   * Resolve the player's two-circle hull against every traffic car rectangle.
   * Mutates the player's position/velocity and returns collision events for effects/scoring.
   */
  collidePlayer(car: { x: number; y: number; vx: number; vy: number; heading: number }): TrafficCollision[] {
    const out: TrafficCollision[] = [];
    if (!this.active) return out;
    const R = 0.96, OFF = this.playerHL - 1.06;
    const cf = Math.cos(car.heading), sf = Math.sin(car.heading);
    for (const t of this.cars) {
      if (t.hitCooldown > 0) continue;
      const fx = Math.cos(t.heading), fy = Math.sin(t.heading);
      const rx = -fy, ry = fx;
      const hl = (t.len / 2) * t.scale, hw = (t.wid / 2) * t.scale;
      for (const side of [1, -1, 0]) {
        const cx = car.x + cf * OFF * side, cy = car.y + sf * OFF * side;
        const dx = cx - t.x, dy = cy - t.y;
        const lf = dx * fx + dy * fy, lr = dx * rx + dy * ry;
        const qf = clamp(lf, -hl, hl), qr = clamp(lr, -hw, hw);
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
        const nx = nf * fx + nr * rx, ny = nf * fy + nr * ry;
        car.x += nx * (pen + 0.02);
        car.y += ny * (pen + 0.02);
        const rvn = (car.vx - t.vx) * nx + (car.vy - t.vy) * ny;
        let impact = 0;
        if (rvn < 0) {
          impact = -rvn;
          car.vx -= rvn * nx * 1.22;
          car.vy -= rvn * ny * 1.22;
          car.vx *= 0.82; car.vy *= 0.82;
        } else {
          impact = Math.max(0.6, t.speed * 0.45);
          car.vx += nx * Math.min(3.2, t.speed * 0.35 + 0.5);
          car.vy += ny * Math.min(3.2, t.speed * 0.35 + 0.5);
        }
        t.hitCooldown = 0.85;
        // A nudge at walking pace only makes it pause; leaning on a car must not pin it for ever.
        t.stun = impact > 2 ? 0.9 : 0.25;
        t.passHit = true;
        t.speed *= 0.12;
        out.push({ x: t.x + nx * hw, y: t.y + ny * hw, nx, ny, impact, car: t });
        break;
      }
    }
    return out;
  }

  /**
   * Detect close, fast passes that deserve a near-miss bonus. A pass is tracked from the moment the bodies come
   * within reach and judged once they separate, on the tightest gap reached. It must be quick, close to the other
   * car's bodywork, past a moving vehicle, and free of contact.
   */
  detectNearMisses(player: PlayerPose & { vx: number; vy: number }): NearMiss[] {
    const out: NearMiss[] = [];
    if (!this.active) return out;
    const speed = Math.hypot(player.vx, player.vy);
    for (const t of this.cars) {
      const hl = this.halfLen(t), hw = this.halfWid(t);
      const near = Math.hypot(t.x - player.x, t.y - player.y) < hl + 5;
      const gap = near ? boxGap(player.x, player.y, player.heading, this.playerHL, PLAYER_HW, t.x, t.y, t.heading, hl, hw) : Infinity;
      if (gap < NEAR_MISS_GAP + 0.6) {
        if (gap < t.passGap) {
          t.passGap = gap;
          t.passSpeed = speed >= NEAR_MISS_SPEED && t.speed >= 1.5 ? Math.hypot(player.vx - t.vx, player.vy - t.vy) : 0;
        }
        continue;
      }
      if (t.passGap === Infinity) { t.passHit = false; continue; }
      const { passGap, passSpeed, passHit } = t;
      t.passGap = Infinity; t.passSpeed = 0; t.passHit = false;
      if (passHit || t.nearMissCooldown > 0 || passGap > NEAR_MISS_GAP || passSpeed < NEAR_MISS_CLOSING) continue;
      t.nearMissCooldown = 5.5;
      out.push({ car: t, gap: passGap, closing: passSpeed });
    }
    return out;
  }
}
