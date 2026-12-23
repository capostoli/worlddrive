import type { CityArchStyle } from './cityStyle';

/* ================================================================
 *  WorldDrive — what the people of a city wear
 *
 *  Per-city palettes and mixes. Tops are coats/jackets, tees are short-sleeved tops, and the
 *  city's own shop-sign accents (cityStyle.ts) are folded in at low saturation so a crowd picks
 *  up the local colour without turning into a paint chart.
 * ================================================================ */

export interface Look {
  /** 0 coat / jacket, 1 T-shirt, 2 dress. */
  bodyV: number;
  /** 0 trousers, 1 bare lower legs (shorts, or bare legs under a dress). */
  legsV: number;
  /** 0 long sleeves, 1 short sleeves with bare forearms. */
  armsV: number;
  /** 0 short, 1 long, 2 bun, 3 bald. */
  hairV: number;
  /** 0 none, 1 peaked cap, 2 sun hat. */
  hatV: number;
  /** 0 none, 1 backpack, 2 shoulder bag, 3 shopping bag. */
  bagV: number;
  top: string;
  bottom: string;
  skin: string;
  hair: string;
  shoe: string;
  bag: string;
  hat: string;
  /** Vertical scale (1 = 1.72 m). */
  height: number;
  /** Horizontal scale (shoulder / hip girth). */
  build: number;
  /** Forward stoop in radians (elderly). */
  lean: number;
  /** Walking speed in m/s. */
  speed: number;
  /** Resting arm abduction in radians. */
  armOut: number;
  child: boolean;
  elder: boolean;
}

const SKIN = ['#f2d5ba', '#e6ba98', '#d6a078', '#bb855c', '#97633f', '#764b31', '#5b3927', '#f7dfc8'];
const HAIR = ['#1b1512', '#2e2018', '#4a3324', '#6f4f35', '#9c7a52', '#c2a878', '#8b8b89', '#dedbd5'];
const SHOES = ['#1c1c1e', '#3a2f28', '#e9e7e3', '#5b4b3b', '#23262b'];

interface CityPeople {
  tops: string[];
  tees: string[];
  bottoms: string[];
  dresses: string[];
  /** Weights over SKIN / HAIR. */
  skin: number[];
  hair: number[];
  /** Mix of coat / tee / dress. */
  coat: number; tee: number; dress: number;
  /** Chance of shorts (bare lower legs) for coat/tee wearers. */
  shorts: number;
  /** Chance of bare forearms. */
  bareArms: number;
  hat: number;
  bag: number;
}

const CITY_PEOPLE: Record<string, CityPeople> = {
  florida: {
    tops: ['#dfe6ea', '#c9d8df', '#e8dcc8', '#8fb0bd'],
    tees: ['#f0eee8', '#8ec1cf', '#e79a86', '#2f5f7d', '#f2d27a', '#7fae8c', '#d8d5cf', '#3a4450'],
    bottoms: ['#c9b994', '#4d6078', '#e0d8c6', '#5b6670', '#2f3a48'],
    dresses: ['#e79a86', '#7fc0c4', '#f1ead9', '#e2b7c0'],
    skin: [3, 4, 3, 2, 1, 1, 1, 2], hair: [1, 2, 3, 3, 3, 3, 4, 3],
    coat: 0.04, tee: 0.78, dress: 0.18, shorts: 0.72, bareArms: 0.95, hat: 0.4, bag: 0.25,
  },
  'new-york': {
    tops: ['#1f2328', '#2b3340', '#3a3f46', '#4b4f45', '#5b4636', '#7a2f2f', '#8a8478'],
    tees: ['#d8d5cf', '#2f4a66', '#7a2a2a', '#3d5a45', '#c9a227', '#4a4a52'],
    bottoms: ['#1c2026', '#2c3440', '#3a3d44', '#4a4338', '#5a5a5e'],
    dresses: ['#7a2f3f', '#2f3f5a', '#3d5a45', '#c9c2b4'],
    skin: [2, 3, 3, 3, 2, 2, 1, 2], hair: [4, 3, 2, 2, 1, 1, 1, 1],
    coat: 0.55, tee: 0.3, dress: 0.15, shorts: 0.12, bareArms: 0.4, hat: 0.22, bag: 0.38,
  },
  paris: {
    tops: ['#1f2a3d', '#2b2b30', '#3f3a36', '#b9a88a', '#6b5a48', '#4a5a4a'],
    tees: ['#e6e2da', '#2f3f5a', '#7a2f3f', '#3d4a5a'],
    bottoms: ['#1c2026', '#2a2f3a', '#3a3a40', '#4a4238'],
    dresses: ['#2f3f5a', '#7a2f3f', '#c9bfae', '#3d5a45'],
    skin: [3, 4, 3, 2, 1, 1, 1, 2], hair: [3, 4, 3, 2, 1, 1, 1, 1],
    coat: 0.5, tee: 0.25, dress: 0.25, shorts: 0.06, bareArms: 0.3, hat: 0.12, bag: 0.36,
  },
  london: {
    tops: ['#1f2630', '#2f3a45', '#3a3d42', '#b8a888', '#5a3a3a', '#4a5548', '#6b4a3a'],
    tees: ['#d9d6d0', '#2f4a66', '#7a2a2a', '#4a5a4a'],
    bottoms: ['#1c2026', '#2a2f3a', '#3a3a40', '#4a4238'],
    dresses: ['#5a2f3f', '#2f3f5a', '#3d5a45', '#c9c2b4'],
    skin: [3, 3, 3, 2, 2, 2, 1, 2], hair: [3, 3, 2, 2, 1, 1, 2, 1],
    coat: 0.62, tee: 0.2, dress: 0.18, shorts: 0.05, bareArms: 0.25, hat: 0.18, bag: 0.36,
  },
  tokyo: {
    tops: ['#1f2a3d', '#2b2b30', '#3f4148', '#8a8478', '#5a4a3a', '#c9c5bc'],
    tees: ['#e8e6e2', '#2f4a66', '#3d5a45', '#c9a227', '#d98a9a'],
    bottoms: ['#1c2026', '#2a2f3a', '#3a3a40', '#5a564f', '#8a8478'],
    dresses: ['#2f3f5a', '#c9c2b4', '#7a2f3f', '#3d5a45'],
    skin: [4, 4, 2, 1, 0, 0, 0, 3], hair: [5, 4, 2, 1, 1, 1, 1, 1],
    coat: 0.45, tee: 0.35, dress: 0.2, shorts: 0.1, bareArms: 0.4, hat: 0.15, bag: 0.4,
  },
  sydney: {
    tops: ['#2b3340', '#3a3f46', '#5b4636', '#7a2f2f', '#c9c5bc', '#2f5a5a'],
    tees: ['#e8e6e2', '#2f7a9a', '#d98a2a', '#3d7a5a', '#c94a4a'],
    bottoms: ['#2a3440', '#3a3d44', '#8a7a5a', '#5a564f', '#c9c2b4'],
    dresses: ['#2f7a9a', '#d98a2a', '#e8e6e2', '#c94a4a'],
    skin: [3, 4, 3, 2, 1, 1, 1, 3], hair: [3, 3, 3, 3, 2, 2, 1, 1],
    coat: 0.25, tee: 0.5, dress: 0.25, shorts: 0.4, bareArms: 0.65, hat: 0.3, bag: 0.3,
  },
  rio: {
    tops: ['#d98a2a', '#2f7a5a', '#c94a4a', '#2f5a9a', '#e8e6e2', '#d9c93a'],
    tees: ['#e8e6e2', '#d98a2a', '#2f7a5a', '#c94a4a', '#2f5a9a', '#e8c9a0'],
    bottoms: ['#e8e6e2', '#2a3440', '#c9c2b4', '#5a564f', '#2f5a9a'],
    dresses: ['#d98a2a', '#2f7a5a', '#c94a4a', '#e8e6e2', '#d9c93a'],
    skin: [2, 3, 3, 3, 3, 2, 2, 2], hair: [4, 4, 3, 2, 1, 1, 1, 1],
    coat: 0.1, tee: 0.6, dress: 0.3, shorts: 0.55, bareArms: 0.8, hat: 0.25, bag: 0.25,
  },
  reykjavik: {
    tops: ['#1f2a3d', '#2b3340', '#7a2f2f', '#3a4a5a', '#4a5548', '#c9c5bc', '#d9a13a'],
    tees: ['#d9d6d0', '#2f4a66', '#5a2f3f', '#3d5a45'],
    bottoms: ['#1c2026', '#2a2f3a', '#3a3a40', '#4a4238'],
    dresses: ['#2f3f5a', '#5a2f3f', '#3d5a45', '#c9c2b4'],
    skin: [5, 4, 2, 1, 0, 0, 0, 4], hair: [2, 3, 4, 3, 3, 2, 1, 1],
    coat: 0.7, tee: 0.18, dress: 0.12, shorts: 0.03, bareArms: 0.15, hat: 0.4, bag: 0.3,
  },
  'cape-town': {
    tops: ['#2b3340', '#3a3f46', '#5b4636', '#7a2f2f', '#c9c5bc', '#2f5a5a'],
    tees: ['#e8e6e2', '#2f7a9a', '#d98a2a', '#3d7a5a', '#c94a4a', '#e8c9a0'],
    bottoms: ['#2a3440', '#3a3d44', '#8a7a5a', '#5a564f', '#c9c2b4'],
    dresses: ['#2f7a9a', '#d98a2a', '#e8e6e2', '#c94a4a', '#3d5a45'],
    skin: [2, 3, 3, 3, 3, 3, 2, 2], hair: [4, 4, 3, 2, 1, 1, 1, 1],
    coat: 0.35, tee: 0.4, dress: 0.25, shorts: 0.3, bareArms: 0.55, hat: 0.25, bag: 0.3,
  },
  rome: {
    tops: ['#2b2b30', '#3f3a36', '#6b5a48', '#8a6a4a', '#4a5a4a', '#c9bfae', '#7a3a2f'],
    tees: ['#e6e2da', '#2f3f5a', '#7a2f3f', '#3d4a5a', '#d9c9a0'],
    bottoms: ['#2a2f3a', '#3a3a40', '#4a4238', '#8a7a5a', '#c9c2b4'],
    dresses: ['#7a2f3f', '#c9bfae', '#3d5a45', '#2f3f5a', '#d9a13a'],
    skin: [3, 4, 3, 2, 1, 1, 1, 2], hair: [3, 4, 3, 2, 1, 1, 1, 1],
    coat: 0.45, tee: 0.3, dress: 0.25, shorts: 0.12, bareArms: 0.4, hat: 0.18, bag: 0.36,
  },
  singapore: {
    tops: ['#2b3340', '#3a3f46', '#c9c5bc', '#5b4636', '#2f5a5a'],
    tees: ['#e8e6e2', '#2f7a9a', '#d98a2a', '#3d7a5a', '#c94a4a', '#e8c9a0'],
    bottoms: ['#2a3440', '#3a3d44', '#8a7a5a', '#5a564f', '#c9c2b4'],
    dresses: ['#2f7a9a', '#d98a2a', '#e8e6e2', '#c94a4a', '#3d5a45'],
    skin: [2, 3, 4, 3, 2, 1, 1, 2], hair: [5, 4, 2, 1, 1, 1, 1, 1],
    coat: 0.15, tee: 0.55, dress: 0.3, shorts: 0.45, bareArms: 0.75, hat: 0.3, bag: 0.3,
  },
};

const GENERIC: CityPeople = {
  tops: ['#2b3340', '#3a3f46', '#5b4636', '#7a2f2f', '#c9c5bc'],
  tees: ['#e8e6e2', '#2f4a66', '#7a2a2a', '#3d5a45'],
  bottoms: ['#1c2026', '#2a2f3a', '#3a3d44', '#4a4238'],
  dresses: ['#2f3f5a', '#7a2f3f', '#c9c2b4'],
  skin: [3, 3, 3, 2, 2, 1, 1, 2], hair: [3, 3, 2, 2, 1, 1, 1, 1],
  coat: 0.45, tee: 0.35, dress: 0.2, shorts: 0.15, bareArms: 0.4, hat: 0.2, bag: 0.32,
};

function pick<T>(rnd: () => number, arr: T[]): T {
  return arr[Math.min(arr.length - 1, Math.floor(rnd() * arr.length))];
}

function pickWeighted(rnd: () => number, arr: string[], weights: number[]): string {
  let total = 0;
  for (let i = 0; i < weights.length; i++) total += weights[i];
  let r = rnd() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) return arr[i % arr.length];
  }
  return arr[0];
}

/** Blend a hex colour toward its grey (keeps a city accent from shouting). */
function mute(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const l = 0.3 * r + 0.59 * g + 0.11 * b;
  const f = (v: number) => Math.round(v + (l - v) * k);
  return '#' + ((1 << 24) | (f(r) << 16) | (f(g) << 8) | f(b)).toString(16).slice(1);
}

export function makeLook(rnd: () => number, cityId: string, arch?: CityArchStyle | null): Look {
  const p = CITY_PEOPLE[cityId] || GENERIC;
  const accents = arch?.shopSigns && arch.shopSigns.length ? arch.shopSigns : [];
  const accent = () => (accents.length && rnd() < 0.22 ? mute(pick(rnd, accents), 0.45) : null);

  const child = rnd() < 0.085;
  const elder = !child && rnd() < 0.1;

  const r = rnd() * (p.coat + p.tee + p.dress);
  const bodyV = r < p.coat ? 0 : r < p.coat + p.tee ? 1 : 2;
  const topBase = bodyV === 0 ? pick(rnd, p.tops) : bodyV === 1 ? pick(rnd, p.tees) : pick(rnd, p.dresses);
  const top = accent() || topBase;
  const legsV = bodyV === 2 ? 1 : rnd() < p.shorts ? 1 : 0;
  const armsV = bodyV === 0 ? (rnd() < p.bareArms * 0.35 ? 1 : 0) : rnd() < p.bareArms ? 1 : 0;

  const hairRoll = rnd();
  const hairV = elder ? (hairRoll < 0.5 ? 0 : 1) : hairRoll < 0.5 ? 0 : hairRoll < 0.78 ? 1 : hairRoll < 0.9 ? 2 : 3;
  const hair = elder ? pickWeighted(rnd, HAIR, [0, 0, 0, 1, 2, 2, 4, 3]) : pickWeighted(rnd, HAIR, p.hair);
  const skin = pickWeighted(rnd, SKIN, p.skin);

  let hatV = rnd() < p.hat ? (rnd() < 0.88 ? 1 : 2) : 0;
  if (child && hatV === 2) hatV = 1;
  const bagRoll = rnd();
  const bagV = child ? (bagRoll < 0.5 ? 1 : 0) : bagRoll < p.bag ? (bagRoll < p.bag * 0.4 ? 1 : bagRoll < p.bag * 0.7 ? 2 : 3) : 0;
  const bag = pick(rnd, ['#1d1f24', '#3a2f28', '#5a2f2f', '#2f3f5a', '#4a5548', '#c9c2b4', '#8a6a3a']);
  const hat = pick(rnd, ['#1d1f24', '#2f3f5a', '#7a2a2a', '#e8e6e2', '#c9a227', '#3d5a45']);

  const height = child ? 0.62 + rnd() * 0.08 : elder ? 0.9 + rnd() * 0.06 : 0.92 + rnd() * 0.15;
  const build = child ? 0.92 + rnd() * 0.12 : elder ? 0.95 + rnd() * 0.2 : 0.88 + rnd() * 0.32;
  const speed = child ? 0.95 + rnd() * 0.3 : elder ? 0.72 + rnd() * 0.2 : 1.08 + rnd() * 0.5;

  return {
    bodyV, legsV, armsV, hairV, hatV, bagV,
    top, bottom: pick(rnd, p.bottoms), skin, hair, shoe: pick(rnd, SHOES), bag, hat,
    height, build,
    lean: elder ? 0.1 + rnd() * 0.1 : rnd() < 0.1 ? 0.03 : 0,
    speed,
    armOut: 0.03 + rnd() * 0.09,
    child, elder,
  };
}
