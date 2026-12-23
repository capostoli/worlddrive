/** Roadside things a car can hit: tree trunks stop it, lamp posts give way. */
export interface Solid {
  x: number;
  y: number;
  /** Trunk or post radius, metres. */
  r: number;
  /** Height, used when a view is checked for obstructions. */
  h: number;
  /** Present on things that fall over; called once with the direction of the blow. */
  fall?: (dx: number, dy: number) => void;
}

const CELL = 12;
const key = (cx: number, cy: number) => (cx + 4096) * 8192 + (cy + 4096);
/** Below this speed (m/s) a post holds like a wall. */
const SNAP_SPEED = 4.5;

export class Solids {
  private readonly grid = new Map<number, Solid[]>();
  count = 0;

  add(s: Solid): void {
    const k = key(Math.floor(s.x / CELL), Math.floor(s.y / CELL));
    const cell = this.grid.get(k);
    if (cell) cell.push(s); else this.grid.set(k, [s]);
    this.count++;
  }

  private remove(s: Solid): void {
    const cell = this.grid.get(key(Math.floor(s.x / CELL), Math.floor(s.y / CELL)));
    const at = cell?.indexOf(s) ?? -1;
    if (at >= 0) { cell!.splice(at, 1); this.count--; }
  }

  /** Push the car's hull (discs of radius `R` at `offsets` along its length) out of whatever it touches. */
  resolve(x: number, y: number, heading: number, offsets: readonly number[], R: number, vx: number, vy: number): { x: number; y: number; hit: boolean; nx: number; ny: number; snapped: Solid | null } {
    const fx = Math.cos(heading), fy = Math.sin(heading);
    let hit = false, hx = 0, hy = 0, snapped: Solid | null = null;
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      const cell = this.grid.get(key(cx + ox, cy + oy));
      if (!cell) continue;
      for (let i = cell.length - 1; i >= 0; i--) {
        const s = cell[i];
        if ((s.x - x) ** 2 + (s.y - y) ** 2 > 25) continue;
        for (const off of offsets) {
          const dx = x + fx * off - s.x, dy = y + fy * off - s.y, reach = R + s.r, d2 = dx * dx + dy * dy;
          if (d2 >= reach * reach) continue;
          const d = Math.sqrt(d2) || 1e-4;
          if (s.fall && Math.hypot(vx, vy) > SNAP_SPEED) {
            const v = Math.hypot(vx, vy);
            s.fall(vx / v, vy / v);
            this.remove(s);
            snapped = s;
            break;
          }
          x += (dx / d) * (reach - d + 0.01); y += (dy / d) * (reach - d + 0.01);
          hx += dx / d; hy += dy / d;
          hit = true;
        }
      }
    }
    const l = Math.hypot(hx, hy) || 1;
    return { x, y, hit, nx: hx / l, ny: hy / l, snapped };
  }

  /** How many crowns or posts stand in the way of a sight line between two points at the given heights. */
  between(ax: number, ay: number, ah: number, bx: number, by: number, bh: number, clear: number): number {
    const len = Math.hypot(bx - ax, by - ay), steps = Math.ceil(len / (CELL * 0.8));
    const seen = new Set<Solid>();
    let n = 0;
    for (let k = 0; k <= steps; k++) {
      const t = k / Math.max(1, steps), cx = Math.floor((ax + (bx - ax) * t) / CELL), cy = Math.floor((ay + (by - ay) * t) / CELL);
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (const s of this.grid.get(key(cx + ox, cy + oy)) ?? []) {
        if (s.fall || seen.has(s)) continue;
        seen.add(s);
        const u = Math.max(0, Math.min(1, ((s.x - ax) * (bx - ax) + (s.y - ay) * (by - ay)) / (len * len || 1)));
        const spread = Math.min(clear, s.h * 0.35);
        if (Math.hypot(ax + (bx - ax) * u - s.x, ay + (by - ay) * u - s.y) < spread && ah + (bh - ah) * u < s.h) n++;
      }
    }
    return n;
  }
}
