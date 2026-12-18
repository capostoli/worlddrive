import type { CityMeta } from '../types';
import type { CityWorld } from './world';
import { clamp } from '../utils';

/** Countries in the shipped atlas where traffic keeps left. */
const LEFT_DRIVING = new Set(['GB', 'JP', 'AU', 'SG', 'ZA', 'IE', 'IN', 'NZ', 'TH', 'MY', 'ID', 'KE', 'HK', 'CY', 'MT']);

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
  /** Vehicle body style index (0 hatch, 1 saloon, 2 SUV, 3 van/taxi). */
  variant: number;
  scale: number;
  braking: boolean;
  stun: number;
  nearMissCooldown: number;
  hitCooldown: number;
  zest: number;
  blocked: number;
}

interface TEdge {
  a: number;
  b: number;
  len: number;
  w: number;
  cls: number;
  mx: number;
  my: number;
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
];

export const TRAFFIC_COUNT = 14;

/**
 * Ambient city traffic: lightweight kinematic cars that follow the real OSM road graph,
 * keep to the correct side of the road, slow for bends and yield to the player.
 */
export class TrafficSystem {
  readonly cars: TrafficCar[] = [];
  private readonly world: CityWorld;
  private readonly leftHanded: boolean;
  private readonly edges: TEdge[] = [];
  private readonly nodeEdges: number[][] = [];
  private readonly active: boolean;

  constructor(world: CityWorld, meta: CityMeta, count = TRAFFIC_COUNT) {
    this.world = world;
    this.leftHanded = LEFT_DRIVING.has((meta.countryCode || '').toUpperCase());
    const nodeCount = world.nodeX.length;
    this.nodeEdges = Array.from({ length: nodeCount }, () => []);
    for (let u = 0; u < nodeCount; u++) {
      if (world.nodeComp[u] !== world.mainComp) continue;
      for (const e of world.adj[u]) {
        if (e.to <= u) continue;
        if (world.nodeComp[e.to] !== world.mainComp) continue;
        const minW = e.cls === 7 ? 6.0 : 5.2;
        if (e.cls > 8 || e.w < minW || e.len < 4.5) continue;
        const ax = world.nodeX[u], ay = world.nodeY[u], bx = world.nodeX[e.to], by = world.nodeY[e.to];
        const idx = this.edges.length;
        this.edges.push({
          a: u, b: e.to, len: e.len, w: e.w, cls: e.cls,
          mx: (ax + bx) / 2, my: (ay + by) / 2,
        });
        this.nodeEdges[u].push(idx);
        this.nodeEdges[e.to].push(idx);
      }
    }
    this.active = this.edges.length > 10;
    if (!this.active) return;
    for (let i = 0; i < count; i++) {
      const car: TrafficCar = {
        edge: 0, dir: 1, nextEdge: 0, nextDir: 1, s: 0, speed: 0,
        x: world.spawnX, y: world.spawnY, heading: 0, vx: 0, vy: 0,
        colorIdx: i % TRAFFIC_COLORS.length, variant: (i + Math.floor(Math.random() * 2)) % 4, scale: 0.94 + Math.random() * 0.12,
        braking: false, stun: 0, nearMissCooldown: 0, hitCooldown: 0,
        zest: 0.86 + Math.random() * 0.28, blocked: 0,
      };
      this.assignCar(car, world.spawnX, world.spawnY, 58, 205, true);
      this.cars.push(car);
    }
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
      const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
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
    car.dir = 1;
    car.s = e.len * 0.4;
    car.speed = 0;
    car.stun = 0;
    this.planNext(car);
    this.syncPose(car);
    car.vx = 0;
    car.vy = 0;
  }

  private laneOffset(e: TEdge, dir: 1 | -1): number {
    const base = clamp(e.w * 0.5 - 1.25, 1.12, 3.05);
    const signed = this.leftHanded ? -base : base;
    // Right-hand vector for a heading pointing along edge direction (dir === 1), flips for dir === -1.
    return signed * dir;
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
    if (!list || !list.length) { car.nextEdge = car.edge; car.nextDir = car.dir === 1 ? -1 : 1; return; }
    const { fx, fy } = this.edgeDir(e, car.dir);
    let total = 0;
    const weights: number[] = [];
    for (let i = 0; i < list.length; i++) {
      const idx = list[i];
      const cand = this.edges[idx];
      if (idx === car.edge && list.length > 1) { weights.push(0); continue; }
      const nd: 1 | -1 = cand.a === endNode ? 1 : -1;
      const cd = this.edgeDir(cand, nd);
      const dot = clamp(cd.fx * fx + cd.fy * fy, -1, 1);
      // Strongly prefer going straight, mildly prefer wider streets, never pick an immediate U-turn unless trapped.
      let w = Math.pow(Math.max(0.02, dot + 0.16), 2.6) + (cand.w >= 9 ? 0.22 : 0.05);
      if (dot < -0.75) w *= 0.05;
      weights.push(w);
      total += w;
    }
    if (total <= 0) {
      let chosen = list[0];
      if (list.length > 1) chosen = list[Math.floor(Math.random() * list.length)];
      car.nextEdge = chosen;
      car.nextDir = this.edges[chosen].a === endNode ? 1 : -1;
      return;
    }
    let r = Math.random() * total;
    let chosen = list[0];
    for (let i = 0; i < list.length; i++) {
      r -= weights[i];
      if (r <= 0) { chosen = list[i]; break; }
    }
    car.nextEdge = chosen;
    car.nextDir = this.edges[chosen].a === endNode ? 1 : -1;
  }

  private syncPose(car: TrafficCar): void {
    const p = this.pointOnEdge(this.edges[car.edge], car.dir, car.s);
    car.x = p.x; car.y = p.y; car.heading = p.heading;
  }

  /** Advance every ambient car. Call once per driving frame. */
  update(dt: number, player: { x: number; y: number }): void {
    if (!this.active) return;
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
        this.planNext(c);
      }
      const e = this.edges[c.edge];
      const remaining = e.len - c.s;
      const { fx, fy, rx, ry } = (() => {
        const d = this.edgeDir(e, c.dir);
        return { fx: d.fx, fy: d.fy, rx: -d.fy, ry: d.fx };
      })();

      // Base desired speed by street size.
      let target = (e.cls <= 4 ? (e.w >= 11 ? 13.2 : 10.8) : e.cls <= 6 ? 9.2 : 7.8) * c.zest;
      // Ease off for an upcoming bend.
      if (remaining < 19) {
        const cur = this.edgeDir(e, c.dir);
        const ne = this.edges[c.nextEdge];
        const nd = this.edgeDir(ne, c.nextDir);
        const dot = cur.fx * nd.fx + cur.fy * nd.fy;
        const k = clamp((remaining - 2) / 17, 0, 1);
        const turnSpeed = 4.0 + ((dot + 1) / 2) * 9.0;
        target = Math.min(target, turnSpeed + (1 - k) * 0.0 + k * 3.2);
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
        if (c.blocked > 1.9) { target = 2.4; yielding = false; }
      } else if (pDist > 8 || pLat > 2.2) {
        c.blocked = 0;
      }

      // Simple car-following against the other ambient cars.
      for (const o of this.cars) {
        if (o === c) continue;
        const dx = o.x - c.x, dy = o.y - c.y;
        const ahead = dx * fx + dy * fy;
        const lat = Math.abs(dx * rx + dy * ry);
        if (ahead > 1.2 && ahead < 9.5 && lat < 1.9) {
          target = Math.min(target, Math.max(0, (ahead - 5.2) * 0.95));
          break;
        }
      }

      const rateUp = 4.2, rateDown = target < 0.5 ? 13 : 8.8;
      if (c.speed < target) c.speed = Math.min(target, c.speed + rateUp * dt);
      else c.speed = Math.max(target, c.speed - rateDown * dt);
      c.braking = target < 0.6 || c.speed > target + 0.9;

      c.s += c.speed * dt;
      const p = this.pointOnEdge(e, c.dir, Math.min(c.s, e.len));
      c.x = p.x; c.y = p.y; c.heading = p.heading;
      c.vx = fx * c.speed; c.vy = fy * c.speed;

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
      const hl = 2.05 * t.scale, hw = 0.92 * t.scale;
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
