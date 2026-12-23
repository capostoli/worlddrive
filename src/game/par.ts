import type { CityWorld } from './world';

export type Medal = 'gold' | 'silver' | 'bronze';
export interface Par { gold: number; silver: number; bronze: number }

/** Brisk average speed (m/s) by road class, junctions included. */
const PACE = [25, 23, 19, 17, 15.5, 14, 12.5, 11];

/** Target times for the three deliveries, worked out from the legal route itself so every place is equally hard. */
export function parFor(world: CityWorld): Par {
  let from = world.spawnNode, t = 0;
  for (const m of world.missions) {
    const route = world.findRoute(from, m.node) ?? world.findRoute(from, m.node, true);
    from = m.node;
    if (!route) continue;
    t += 3;
    let last = NaN;
    for (let i = 1; i < route.nodes.length; i++) {
      const dx = route.pts[i * 2] - route.pts[i * 2 - 2], dy = route.pts[i * 2 + 1] - route.pts[i * 2 - 1];
      const road = world.edgeRoad(route.nodes[i - 1], route.nodes[i]);
      t += Math.hypot(dx, dy) / (PACE[Math.min(PACE.length - 1, road?.cls ?? 5)]);
      const a = Math.atan2(dy, dx);
      if (Number.isFinite(last) && Math.cos(a - last) < 0.82) t += 2.2;
      last = a;
    }
  }
  const round = (s: number) => Math.round(s / 5) * 5;
  return { gold: round(t), silver: round(t * 1.4), bronze: round(t * 2) };
}

export function medalFor(par: Par, time: number): Medal | null {
  return time <= par.gold ? 'gold' : time <= par.silver ? 'silver' : time <= par.bronze ? 'bronze' : null;
}
