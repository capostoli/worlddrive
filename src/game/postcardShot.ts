import type { CityWorld, GameLandmark } from './world';

/** Where to stand, and what to look at, for the picture of a landmark. */
export interface Shot { x: number; y: number; h: number; tx: number; ty: number; th: number; fov: number }

const FOV = 46;

/** Looks for the best view of a landmark a few candidates at a time, so the search never costs a visible frame. */
export class ShotPlanner {
  best: Shot | null = null;
  private bestScore = -Infinity;
  private at = 0;
  private readonly size: number;
  private readonly top: number;
  private readonly cx: number;
  private readonly cy: number;
  private static readonly TURNS = 24;
  private static readonly REACH = [1, 0.72, 1.35];
  private static readonly HEIGHTS = [3.2, 7, 15, 34];

  constructor(readonly target: GameLandmark, private readonly world: CityWorld, private readonly sunX: number, private readonly sunY: number) {
    // The subject is the building the pin falls in, or the biggest one beside it; a park is framed as open ground.
    let pick = null, score = 0;
    for (const b of world.buildings) {
      const d = Math.max(0, b.minX - target.x, target.x - b.maxX, b.minY - target.y, target.y - b.maxY);
      if (d > 28) continue;
      const s = (b.h + Math.sqrt(b.area)) / (1 + d * 0.25);
      if (s > score) { score = s; pick = b; }
    }
    const open = /park|garden|beach|plaza|square|tree/.test(target.kind);
    this.cx = pick && !open ? (pick.minX + pick.maxX) / 2 : target.x;
    this.cy = pick && !open ? (pick.minY + pick.maxY) / 2 : target.y;
    this.top = pick && !open ? Math.max(4, pick.h) : 5;
    const wide = pick && !open ? Math.max(pick.maxX - pick.minX, pick.maxY - pick.minY) : 34;
    this.size = Math.max(this.top, wide * 0.62);
  }

  /** Try a few more viewpoints. Returns true once all have been tried. */
  step(count: number): boolean {
    const { TURNS, REACH, HEIGHTS } = ShotPlanner, total = TURNS * REACH.length * HEIGHTS.length;
    for (const end = Math.min(total, this.at + count); this.at < end; this.at++) {
      const turn = this.at % TURNS, reach = REACH[Math.floor(this.at / TURNS) % REACH.length], h = HEIGHTS[Math.floor(this.at / (TURNS * REACH.length))];
      this.consider((turn / TURNS) * Math.PI * 2, reach, h);
    }
    return this.at >= total;
  }

  private consider(angle: number, reach: number, lift: number): void {
    const { world, target, top, cx, cy } = this;
    const dist = Math.max(20, Math.min(230, (this.size * 0.62) / Math.tan((FOV / 2) * (Math.PI / 180)) * reach + 8));
    const x = cx + Math.cos(angle) * dist, y = cy + Math.sin(angle) * dist;
    const h = lift + world.deckAt(x, y, 0);
    if (world.roofAt(x, y, 2) > h - 2 || Math.hypot(x, y) > world.playRadius) return;
    const th = top * 0.46;
    let seen = 0, trees = 0;
    const px = -Math.sin(angle) * this.size * 0.45, py = Math.cos(angle) * this.size * 0.45;
    for (const [ox, oy, ah] of [[0, 0, top * 0.85], [0, 0, top * 0.45], [px, py, top * 0.6], [-px, -py, top * 0.6]]) {
      const ax = cx + ox, ay = cy + oy, run = Math.hypot(ax - x, ay - y), stop = Math.max(0, run - this.size * 0.75);
      let clear = true;
      for (let s = 3; s < stop && clear; s += 3.5) {
        const t = s / run;
        if (world.roofAt(x + (ax - x) * t, y + (ay - y) * t, 0) > h + (ah - h) * t) clear = false;
      }
      if (clear) seen++;
      trees += world.solids.between(x, y, h, x + (ax - x) * 0.8, y + (ay - y) * 0.8, h + (ah - h) * 0.8, 3);
    }
    if (!seen) return;
    const road = world.nearestRoad(x, y, 12);
    const lit = Math.cos(angle) * this.sunX + Math.sin(angle) * this.sunY;
    const arrival = Math.atan2(target.roadY - cy, target.roadX - cx);
    const score = seen * 2.2 - Math.min(5, trees * 0.55) + lit * 0.9 + Math.cos(angle - arrival) * 0.8
      + (road.onRoad ? 0.7 : 0) - Math.max(0, lift - 4) * 0.045 - Math.abs(reach - 1) * 0.8;
    if (score <= this.bestScore) return;
    this.bestScore = score;
    this.best = { x, y, h, tx: cx, ty: cy, th, fov: FOV };
  }
}
