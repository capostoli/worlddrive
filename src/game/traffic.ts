import type { CityMeta } from '../types';
import type { CityWorld } from './world';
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
  blocked: number;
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
  mx: number;
  my: number;
  /** 0 = two-way, +1 = only a→b, -1 = only b→a. */
  oneway: number;
  /** Kerbside parking on the left / right of a→b. */
  parkL: boolean;
  parkR: boolean;
}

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
];

/** Weighted everyday car colours (indexes into TRAFFIC_COLORS): mostly white, black and grey. */
const CAR_COLOR_WEIGHTS = [24, 2, 4, 8, 6, 18, 20, 3, 7, 2, 5, 1];
const COMMERCIAL_COLORS = [0, 0, 5, 5, 6, 3, 8];

/** Per-city vehicle mix over the 8 body styles (hatch, saloon, SUV, van, taxi, bus, box truck, pickup). */
const CITY_MIX: Record<string, number[]> = {
  'new-york': [8, 22, 20, 12, 30, 3, 3, 2],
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

/**
 * Ambient city traffic: lightweight kinematic cars that follow the real OSM road graph, keep to the correct
 * side of the road (and the correct direction on one-way streets), steer through junctions on smooth arcs,
 * avoid kerbside parking, slow for bends, obey traffic signals when a controller is attached and yield to the player.
 */
export class TrafficSystem {
  readonly cars: TrafficCar[] = [];
  private readonly world: CityWorld;
  private readonly leftHanded: boolean;
  private readonly edges: TEdge[] = [];
  private readonly nodeEdges: number[][] = [];
  private readonly active: boolean;
  private readonly cityId: string;
  private readonly variantCount: number;
  private readonly mix: number[];
  /** Optional live traffic-signal controller (set by the game once the street furniture exists). */
  signalQuery: SignalQuery | null = null;
  private prevPx: number | null = null;
  private prevPy = 0;

  constructor(world: CityWorld, meta: CityMeta, count = TRAFFIC_COUNT, variantCount = TRAFFIC_VARIANT_COUNT) {
    this.world = world;
    this.leftHanded = LEFT_DRIVING.has((meta.countryCode || '').toUpperCase());
    this.cityId = world.raw.id || 'generic';
    this.variantCount = Math.max(1, variantCount);
    this.mix = CITY_MIX[this.cityId] || DEFAULT_MIX;
    const nodeCount = world.nodeX.length;
    this.nodeEdges = Array.from({ length: nodeCount }, () => []);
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
          a: u, b: e.to, len: e.len, w: e.w, cls: e.cls,
          mx: (ax + bx) / 2, my: (ay + by) / 2,
          oneway: e.oneway,
          parkL: e.fwd ? road.parkL : road.parkR,
          parkR: e.fwd ? road.parkR : road.parkL,
        });
        this.nodeEdges[u].push(idx);
        this.nodeEdges[e.to].push(idx);
      }
    }
    this.active = this.edges.length > 10;
    if (!this.active) return;
    for (let i = 0; i < count; i++) {
      const variant = weightedIndex(this.mix, Math.random());
      const car: TrafficCar = {
        edge: 0, dir: 1, nextEdge: 0, nextDir: 1, s: 0, speed: 0,
        x: world.spawnX, y: world.spawnY, heading: 0, vx: 0, vy: 0,
        colorIdx: this.pickColor(variant), variant, scale: 0.94 + Math.random() * 0.12,
        len: TRAFFIC_VARIANT_INFO[variant]?.length ?? 4.1, wid: TRAFFIC_VARIANT_INFO[variant]?.width ?? 1.84,
        braking: false, stun: 0, nearMissCooldown: 0, hitCooldown: 0,
        zest: 0.86 + Math.random() * 0.28, blocked: 0,
        inCurve: null, outCurve: null,
      };
      this.assignCar(car, world.spawnX, world.spawnY, 58, 205, true);
      this.cars.push(car);
    }
  }

  /** Livery for a body style: taxis and buses wear their city's colours, vans/trucks are mostly white. */
  private pickColor(variant: number): number {
    if (this.variantCount >= 8) {
      if (variant === 4) { const c = TAXI_COLORS[this.cityId] || [1]; return c[Math.floor(Math.random() * c.length)]; }
      if (variant === 5) { const c = BUS_COLORS[this.cityId] || [0]; return c[Math.floor(Math.random() * c.length)]; }
      if (variant === 3 || variant === 6) return COMMERCIAL_COLORS[Math.floor(Math.random() * COMMERCIAL_COLORS.length)];
    }
    return weightedIndex(CAR_COLOR_WEIGHTS, Math.random());
  }

  /** True when a car may travel along `idx` in direction `dir`. */
  private allowed(idx: number, dir: 1 | -1): boolean {
    const e = this.edges[idx];
    if (e.w < 6.6) return dir === 1; // too narrow for two lanes: treat as one-way so cars never meet head-on
    return e.oneway === 0 || e.oneway === dir;
  }

  /** Try to place a car on a random drivable edge in an annulus around (px, py). */
  private assignCar(car: TrafficCar, px: number, py: number, minR: number, maxR: number, initial = false): void {
    if (!this.edges.length) return;
    for (let attempt = 0; attempt < 140; attempt++) {
      const idx = attempt < 80
        ? Math.floor(Math.random() * this.edges.length)
        : (Math.floor(Math.random() * this.edges.length) + attempt * 37) % this.edges.length;
      const e = this.edges[idx];
      const d = Math.hypot(e.mx - px, e.my - py);
      if (d < (attempt < 80 ? minR : 36) || d > maxR) continue;
      // keep distance from other cars and the player
      let dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
      if (!this.allowed(idx, dir)) dir = dir === 1 ? -1 : 1;
      if (!this.allowed(idx, dir)) continue;
      const s = e.len * (0.15 + Math.random() * 0.6);
      const p = this.pointOnEdge(e, dir, s, 0);
      if (Math.hypot(p.x - px, p.y - py) < 34) continue;
      let clear = true;
      const spacing = initial ? 10 : 12;
      for (const other of this.cars) {
        if (other === car) continue;
        if (Math.hypot(other.x - p.x, other.y - p.y) < spacing) { clear = false; break; }
      }
      if (!clear) continue;
      car.edge = idx;
      car.dir = dir;
      car.s = s;
      car.speed = 4 + Math.random() * 4;
      car.stun = 0;
      car.inCurve = null;
      this.planNext(car);
      this.syncPose(car);
      car.vx = Math.cos(car.heading) * car.speed;
      car.vy = Math.sin(car.heading) * car.speed;
      return;
    }
    // Absolute fallback: any edge, sensible position.
    const idx = Math.floor(Math.random() * this.edges.length);
    const e = this.edges[idx];
    car.edge = idx;
    car.dir = e.oneway === -1 ? -1 : 1;
    car.s = e.len * 0.4;
    car.speed = 0;
    car.stun = 0;
    car.inCurve = null;
    this.planNext(car);
    this.syncPose(car);
    car.vx = 0;
    car.vy = 0;
  }

  /**
   * Signed lateral offset (metres to the right of the direction of travel) of the driving lane.
   * Kerbside parking eats 3.3 m of each side, so narrow streets end up with a single centre lane.
   */
  private laneOffset(e: TEdge, dir: 1 | -1): number {
    const half = e.w / 2;
    const clearR = half - (e.parkR ? 3.3 : 1.25);
    const clearL = half - (e.parkL ? 3.3 : 1.25);
    const rh = !this.leftHanded;
    if (e.oneway !== 0) {
      // One-way: use the middle of whatever carriageway is left (offset measured to the right of a→b).
      const mid = (clearR - clearL) / 2;
      return clamp(mid, -clearL + 1.1, clearR - 1.1) * dir;
    }
    // dir = 1 travels a→b and (in right-hand traffic) keeps to its right.
    const near = dir === 1 ? (rh ? clearR : clearL) : (rh ? clearL : clearR);
    const base = clamp(near - 1.2, 0, 3.05);
    return base * dir * (rh ? 1 : -1);
  }

  private edgeDir(e: TEdge, dir: 1 | -1): { fx: number; fy: number; sx: number; sy: number } {
    const w = this.world;
    const ax = w.nodeX[e.a], ay = w.nodeY[e.a], bx = w.nodeX[e.b], by = w.nodeY[e.b];
    const d = e.len || 1;
    const fx = ((bx - ax) / d) * dir;
    const fy = ((by - ay) / d) * dir;
    return { fx, fy, sx: dir === 1 ? ax : bx, sy: dir === 1 ? ay : by };
  }

  private pointOnEdge(e: TEdge, dir: 1 | -1, s: number, laneBias = 1): { x: number; y: number; heading: number; fx: number; fy: number } {
    const { fx, fy, sx, sy } = this.edgeDir(e, dir);
    const rx = -fy, ry = fx;
    const off = this.laneOffset(e, dir) * laneBias;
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
    if (!list || !list.length) { car.nextEdge = car.edge; car.nextDir = car.dir === 1 ? -1 : 1; car.outCurve = null; return; }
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
    if (total <= 0) {
      // Dead end: turn around on the same edge (or take the first legal exit).
      const legal = list.findIndex((idx, i) => this.allowed(idx, dirs[i]));
      if (legal >= 0) { chosen = list[legal]; chosenDir = dirs[legal]; }
      else { chosen = car.edge; chosenDir = car.dir === 1 ? -1 : 1; }
    } else {
      let r = Math.random() * total;
      for (let i = 0; i < list.length; i++) {
        r -= weights[i];
        if (r <= 0) { chosen = list[i]; chosenDir = dirs[i]; break; }
      }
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
    const e = this.edges[car.edge];
    const k = car.outCurve;
    if (k && car.s > e.len - k.dOut) {
      const t = 0.5 * clamp((car.s - (e.len - k.dOut)) / k.dOut, 0, 1);
      this.poseOnCurve(car, k, t);
      return;
    }
    const kin = car.inCurve;
    if (kin && car.s < kin.dIn) {
      const t = 0.5 + 0.5 * clamp(car.s / kin.dIn, 0, 1);
      this.poseOnCurve(car, kin, t);
      return;
    }
    const p = this.pointOnEdge(e, car.dir, car.s);
    car.x = p.x; car.y = p.y; car.heading = p.heading;
  }

  private poseOnCurve(car: TrafficCar, k: LaneCurve, t: number): void {
    const u = 1 - t;
    car.x = u * u * k.p0x + 2 * u * t * k.cx + t * t * k.p1x;
    car.y = u * u * k.p0z + 2 * u * t * k.cz + t * t * k.p1z;
    const dx = 2 * u * (k.cx - k.p0x) + 2 * t * (k.p1x - k.cx);
    const dy = 2 * u * (k.cz - k.p0z) + 2 * t * (k.p1z - k.cz);
    if (Math.abs(dx) + Math.abs(dy) > 1e-5) car.heading = Math.atan2(dy, dx);
  }

  /** Advance every ambient car. Call once per driving frame. */
  update(dt: number, player: { x: number; y: number }): void {
    if (!this.active) return;
    const playerMoving = this.prevPx !== null && Math.hypot(player.x - this.prevPx, player.y - this.prevPy) / Math.max(dt, 1e-3) > 1.0;
    this.prevPx = player.x; this.prevPy = player.y;
    // Targets are evaluated before motion so spacing checks use the previous frame's poses (stable and cheap).
    for (const c of this.cars) {
      c.nearMissCooldown = Math.max(0, c.nearMissCooldown - dt);
      c.hitCooldown = Math.max(0, c.hitCooldown - dt);
      c.stun = Math.max(0, c.stun - dt);
      if (c.stun > 0) continue;
      let guard = 0;
      while (guard++ < 4) {
        const e = this.edges[c.edge];
        const remaining = e.len - c.s;
        if (remaining > 0.08) break;
        const over = -remaining;
        c.edge = c.nextEdge;
        c.dir = c.nextDir;
        c.s = clamp(over, 0, this.edges[c.edge].len);
        c.inCurve = c.outCurve;
        this.planNext(c);
      }
      const e = this.edges[c.edge];
      const remaining = e.len - c.s;
      const { fx, fy, rx, ry } = (() => {
        const d = this.edgeDir(e, c.dir);
        return { fx: d.fx, fy: d.fy, rx: -d.fy, ry: d.fx };
      })();
      const out = c.outCurve;
      const dOut = out ? out.dOut : 0;

      // Base desired speed by street size.
      let target = (e.cls <= 4 ? (e.w >= 11 ? 13.2 : 10.8) : e.cls <= 6 ? 9.2 : 7.8) * c.zest;
      // Ease off for the junction ahead: slower the sharper the turn.
      let turnSpeed = target;
      if (out) {
        const cur = this.edgeDir(e, c.dir);
        const nd = this.edgeDir(this.edges[c.nextEdge], c.nextDir);
        const dot = cur.fx * nd.fx + cur.fy * nd.fy;
        turnSpeed = 3.0 + ((dot + 1) / 2) * 8.5;
        const distToCurve = remaining - dOut;
        if (distToCurve < 17) target = Math.min(target, turnSpeed + clamp(distToCurve / 17, 0, 1) * 3.4);
      }
      if (c.inCurve && c.s < c.inCurve.dIn) target = Math.min(target, turnSpeed + 1.2);

      // Traffic signals: stop before the junction arc unless already committed to it.
      if (this.signalQuery && out && c.s < e.len - dOut + 0.6) {
        const stopS = e.len - dOut - 2.2;
        const probe = this.pointOnEdge(e, c.dir, Math.max(0, Math.min(c.s + 6, e.len)));
        const st = this.signalQuery(probe.x, probe.y, Math.atan2(fy, fx), 42);
        if (st === 'red' || (st === 'amber' && !(c.s > stopS - 6.5 && c.speed > 5.5))) {
          if (c.s < stopS + 0.8) target = Math.min(target, Math.max(0, (stopS - c.s - 0.6) * 0.9));
        }
      }

      // Yield / brake for the player when they are directly ahead in our lane corridor.
      // Keep the stop corridor tight, and never wait forever: after a short pause, creep past
      // instead of creating a polite stand-off in a narrow street.
      const pdx = player.x - c.x, pdy = player.y - c.y;
      const pAhead = pdx * fx + pdy * fy;
      const pLat = Math.abs(pdx * rx + pdy * ry);
      const pDist = Math.hypot(pdx, pdy);
      let yielding = false;
      if (pDist < 24) {
        if (pAhead > 1.2 && pAhead < 6.4 && pLat < 1.55) { target = 0; yielding = true; }
        else if (pAhead > 1.2 && pAhead < 17 && pLat < 2.35) target = Math.min(target, Math.max(2.8, (pAhead - 4.6) * 0.85));
        else if (pDist < 5.6) target = Math.min(target, 3.6);
      }
      if (yielding) {
        c.blocked += dt;
        // Creep past a player who is merely dawdling, but never shove a car that is standing still.
        if (c.blocked > 1.9 && playerMoving) { target = 2.4; yielding = false; }
      } else if (pDist > 8 || pLat > 2.2) {
        c.blocked = 0;
      }

      // Simple car-following against the other ambient cars.
      for (const o of this.cars) {
        if (o === c) continue;
        const dx = o.x - c.x, dy = o.y - c.y;
        const ahead = dx * fx + dy * fy;
        const lat = Math.abs(dx * rx + dy * ry);
        // Only follow traffic going the same way; oncoming cars in the next lane must never deadlock us.
        const sameWay = fx * Math.cos(o.heading) + fy * Math.sin(o.heading) > -0.3;
        if (sameWay && ahead > 1.2 && ahead < 10.5 && lat < 1.9) {
          target = Math.min(target, Math.max(0, (ahead - 5.6) * 0.95));
          break;
        }
      }

      const rateUp = 4.2, rateDown = target < 0.5 ? 13 : 8.8;
      if (c.speed < target) c.speed = Math.min(target, c.speed + rateUp * dt);
      else c.speed = Math.max(target, c.speed - rateDown * dt);
      c.braking = target < 0.6 || c.speed > target + 0.9;

      c.s += c.speed * dt;
      this.syncPose(c);
      c.vx = Math.cos(c.heading) * c.speed; c.vy = Math.sin(c.heading) * c.speed;

      // Keep the cast around the player so traffic never feels empty.
      if (Math.hypot(c.x - player.x, c.y - player.y) > 255) {
        this.assignCar(c, player.x, player.y, 145, 235, false);
      }
    }
  }

  /**
   * Resolve the player's two-circle hull against every traffic car rectangle.
   * Mutates the player's position/velocity and returns collision events for effects/scoring.
   */
  collidePlayer(car: { x: number; y: number; vx: number; vy: number; heading: number }): TrafficCollision[] {
    const out: TrafficCollision[] = [];
    if (!this.active) return out;
    const R = 0.96, OFF = 1.12;
    const cf = Math.cos(car.heading), sf = Math.sin(car.heading);
    for (const t of this.cars) {
      if (t.hitCooldown > 0) continue;
      const fx = Math.cos(t.heading), fy = Math.sin(t.heading);
      const rx = -fy, ry = fx;
      const hl = (t.len / 2) * t.scale, hw = (t.wid / 2) * t.scale;
      for (const side of [1, -1]) {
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
        t.stun = 0.9;
        t.speed *= 0.12;
        out.push({ x: t.x + nx * hw, y: t.y + ny * hw, nx, ny, impact, car: t });
        break;
      }
    }
    return out;
  }

  /** Detect close, fast passes that deserve a near-miss bonus. */
  detectNearMisses(player: { x: number; y: number }, playerSpeed: number): TrafficCar[] {
    const out: TrafficCar[] = [];
    if (!this.active || playerSpeed < 4.2) return out;
    for (const t of this.cars) {
      if (t.nearMissCooldown > 0) continue;
      const d = Math.hypot(t.x - player.x, t.y - player.y);
      if (d > 3.25 && d < 5.6) {
        t.nearMissCooldown = 5.5;
        out.push(t);
      }
    }
    return out;
  }
}
