/**
 * Turns the richer OpenStreetMap tags (Simple 3D Buildings, materials, colours, surfaces, street objects)
 * into the compact values stored in the city snapshots. Pure functions: no network, no files.
 */

/* ------------------------------ Tag values ------------------------------ */

/** Index order must match ROOF_SHAPES in src/types.ts. */
export const ROOF_SHAPES = ['flat', 'gabled', 'hipped', 'pyramidal', 'dome', 'skillion', 'mansard', 'round', 'cone'];
const ROOF_ALIAS = {
  'half-hipped': 'hipped', gambrel: 'gabled', onion: 'dome', saltbox: 'gabled', 'double_saltbox': 'gabled',
  conical: 'cone', 'hipped-and-gabled': 'hipped', 'lean_to': 'skillion', quadruple_saltbox: 'hipped', butterfly: 'flat',
};
/** Index order must match WALL_MATERIALS in src/types.ts. */
export const WALL_MATERIALS = ['stone', 'brick', 'glass', 'concrete', 'plaster', 'panel'];
const MATERIAL_ALIAS = {
  limestone: 'stone', sandstone: 'stone', granite: 'stone', marble: 'stone', masonry: 'stone', travertine: 'stone', terracotta: 'stone',
  mirror: 'glass', 'glass_curtain_wall': 'glass', cement_block: 'concrete', cement: 'concrete', render: 'plaster', stucco: 'plaster',
  metal: 'panel', steel: 'panel', aluminium: 'panel', aluminum: 'panel', metal_plates: 'panel', tiles: 'panel', tile: 'panel', wood: 'panel', vinyl: 'panel', copper: 'panel',
};
const CSS = {
  white: 'ffffff', black: '000000', gray: '808080', grey: '808080', silver: 'c0c0c0', red: 'b03028', maroon: '800000', brown: '8b5a3c',
  yellow: 'e6cf6a', orange: 'd98a3d', green: '4f7a4f', olive: '808000', blue: '4a6a94', navy: '1f2d50', teal: '2f7f7f', aqua: '7fc4c4', cyan: '7fc4c4',
  purple: '6f4a7f', pink: 'd9a3a8', beige: 'e3d9bf', tan: 'd2b48c', cream: 'f1e8d0', ivory: 'f4f0e0', gold: 'c8a13c', lightgray: 'd3d3d3', lightgrey: 'd3d3d3',
  darkgray: '6a6a6a', darkgrey: '6a6a6a', dimgray: '696969', dimgrey: '696969', gainsboro: 'dcdcdc', whitesmoke: 'f5f5f5', slategray: '708090', slategrey: '708090',
  darkslategray: '2f4f4f', darkslategrey: '2f4f4f', lightblue: 'add8e6', steelblue: '4682b4', wheat: 'f5deb3', burlywood: 'deb887', peru: 'cd853f', sienna: 'a0522d',
  saddlebrown: '8b4513', chocolate: 'd2691e', firebrick: 'b22222', darkred: '8b0000', indianred: 'cd5c5c', rosybrown: 'bc8f8f', khaki: 'd8ce8c', linen: 'faf0e6',
  antiquewhite: 'faebd7', bisque: 'ffe4c4', moccasin: 'ffe4b5', lightyellow: 'ffffe0', darkgreen: '006400', darkblue: '1a2350', midnightblue: '191970',
};

export function parseColour(v) {
  if (!v) return undefined;
  const s = String(v).split(';')[0].trim().toLowerCase().replace(/[\s_-]/g, '');
  let m = s.match(/^#?([0-9a-f]{6})$/);
  if (m) return m[1];
  m = s.match(/^#([0-9a-f]{3})$/);
  if (m) return m[1].split('').map((c) => c + c).join('');
  return CSS[s];
}
export function parseRoof(v) {
  if (!v) return undefined;
  const s = String(v).split(';')[0].trim().toLowerCase();
  const i = ROOF_SHAPES.indexOf(ROOF_ALIAS[s] ?? s);
  return i < 0 ? undefined : i;
}
export function parseMaterial(v) {
  if (!v) return undefined;
  const s = String(v).split(';')[0].trim().toLowerCase();
  const i = WALL_MATERIALS.indexOf(MATERIAL_ALIAS[s] ?? s);
  return i < 0 ? undefined : i;
}
/** 1 = cobbles, setts or paving stones; 0 = asphalt or concrete; undefined = not mapped. */
export function parseSurface(v) {
  if (!v) return undefined;
  if (/sett|cobble|paving_stones|bricks?$/.test(v)) return 1;
  if (/asphalt|concrete|paved|metal/.test(v)) return 0;
  return undefined;
}

const num = (v) => {
  if (v == null) return null;
  const s = String(v).replace(',', '.').trim();
  const m = s.match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  return parseFloat(m[0]) * (/ft|'/.test(s) ? 0.3048 : 1);
};
/** Height above ground where a building (part) starts: skybridges, setbacks, crowns. */
export function parseMinHeight(t) {
  const m = num(t.min_height ?? t['building:min_height']);
  if (m != null) return Math.max(0, m);
  const l = num(t['building:min_level']);
  return l != null && l > 0 ? l * 3.4 : 0;
}
export function parseTopHeight(t) {
  const h = num(t.height ?? t['building:height']);
  if (h != null && h > 0) return h;
  const l = num(t['building:levels']);
  return l != null && l > 0 ? l * 3.4 + 1 + (num(t['roof:levels']) ?? 0) * 2.8 : null;
}
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
/** Compass bearing the roof slopes down towards, in degrees; undefined when not mapped. */
export function parseRoofDirection(v) {
  if (v == null) return undefined;
  const i = COMPASS.indexOf(String(v).trim().toUpperCase());
  const d = i >= 0 ? i * 22.5 : parseFloat(v);
  return Number.isFinite(d) ? Math.round(((d % 360) + 360) % 360) : undefined;
}
export const parseRoofHeight = (t) => num(t['roof:height']);

/* ------------------------------ Geometry ------------------------------ */

export function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Share of a footprint covered by the given rings, sampled on a grid of about 150 points. */
export function coverage(ring, others) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of ring) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const step = Math.max(0.5, Math.sqrt(((maxX - minX) * (maxY - minY)) / 150));
  let total = 0, hit = 0;
  for (let x = minX + step / 2; x < maxX; x += step) {
    for (let y = minY + step / 2; y < maxY; y += step) {
      if (!pointInRing(x, y, ring)) continue;
      total++;
      if (others.some((o) => pointInRing(x, y, o))) hit++;
    }
  }
  return total ? hit / total : 0;
}
