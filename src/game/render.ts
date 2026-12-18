import type { Condition } from '../types';
import type { Game } from './engine';
import { TAU, angleDelta, clamp, damp, lerp, rand, smoothstep } from '../utils';

/* ============================== Themes ============================== */

interface Theme {
  day: boolean;
  snow: boolean;
  wet: boolean;
  cloudy: boolean;
  ground: string;
  area: string[];
  areaOutline: string;
  waterEdge: string;
  waterRipple: string;
  roadFills: string[];
  roadCasings: string[];
  centerLine: string;
  bldTops: string[];
  bldWalls: string[];
  bldLandmarkTop: string;
  bldLandmarkWall: string;
  bldOutline: string;
  bldShadow: string;
  roofDetail: string;
  treeColors: string[];
  treeShadow: string;
  leafHighlight: string;
  foliageStipple: string;
  snowCap: string;
  routeCasing: string;
  routeCore: string;
  routeDash: string;
  beacon: string;
  beaconSoft: string;
  ink: string;
  labelInk: string;
  labelHalo: string;
  pinBg: string;
  pinInk: string;
  pinTarget: string;
  pinTargetInk: string;
  pinBorder: string;
  particleColor: string;
  vignette: string;
  fogColor: string; // "r,g,b"
  lampCore: string;
  mmBg: string;
}

const DAY_BASE: Omit<Theme, 'day' | 'snow' | 'wet' | 'cloudy'> = {
  ground: '#E9E2D3',
  // 0 grass, 1 forest, 2 park, 3 garden, 4 pitch, 5 sand, 6 cemetery, 7 plaza, 8 water
  area: ['#B9D3A4', '#A2C494', '#B4D3A0', '#C1D9A8', '#9EC99F', '#F0DFB9', '#B8CDAA', '#DDD1BC', '#8EC8E0'],
  areaOutline: 'rgba(90,108,72,0.20)',
  waterEdge: 'rgba(63,146,184,0.55)',
  waterRipple: 'rgba(255,255,255,0.38)',
  roadFills: ['#F1B679', '#F4C488', '#F8D79B', '#FAE7C0', '#FCF4E4', '#FDFBF6', '#FBF7EF', '#F2EEE4', '#FAF8F2', '#F8D79B'],
  roadCasings: ['#B68B59', '#BA9463', '#C09F6B', '#C6AF89', '#CDBFA5', '#CEC3B0', '#CBC0AF', '#D4CABC', '#CBC0AD', '#C09F6B'],
  centerLine: 'rgba(150,104,42,0.55)',
  bldTops: ['#FCF8F0', '#F8F1E5', '#F4EBDD', '#F1E8D9', '#FAF5EC'],
  bldWalls: ['#D8CBB7', '#D2C3AD', '#DACFBC', '#D4C7B3', '#DBD0BE'],
  bldLandmarkTop: '#F2BE84',
  bldLandmarkWall: '#C78F5E',
  bldOutline: 'rgba(92,71,47,0.36)',
  bldShadow: 'rgba(57,43,27,0.16)',
  roofDetail: 'rgba(122,102,78,0.24)',
  treeColors: ['#6E9F6C', '#7FAE79', '#5F9168', '#8CBB83'],
  treeShadow: 'rgba(36,52,32,0.16)',
  leafHighlight: 'rgba(255,255,255,0.15)',
  foliageStipple: 'rgba(64,104,66,0.24)',
  snowCap: 'rgba(255,255,255,0.82)',
  routeCasing: 'rgba(255,252,245,0.96)',
  routeCore: '#F2552C',
  routeDash: 'rgba(255,246,236,0.92)',
  beacon: '#F2552C',
  beaconSoft: 'rgba(242,85,44,0.15)',
  ink: '#1B2A24',
  labelInk: 'rgba(92,74,52,0.80)',
  labelHalo: 'rgba(237,230,216,0.88)',
  pinBg: '#FFF9EE',
  pinInk: '#1B2A24',
  pinTarget: '#F2552C',
  pinTargetInk: '#FFF8EE',
  pinBorder: 'rgba(27,42,36,0.22)',
  particleColor: 'rgba(86,112,130,0.42)',
  vignette: 'rgba(52,38,22,0.24)',
  fogColor: '232,234,228',
  lampCore: '#FFE2A8',
  mmBg: '#EAE3D4',
};

const NIGHT_BASE: Omit<Theme, 'day' | 'snow' | 'wet' | 'cloudy'> = {
  ground: '#0C1522',
  area: ['#11231E', '#0E1F1C', '#122822', '#142B24', '#183128', '#35373D', '#10201E', '#182434', '#0B2740'],
  areaOutline: 'rgba(150,195,235,0.08)',
  waterEdge: 'rgba(83,168,208,0.42)',
  waterRipple: 'rgba(130,210,240,0.24)',
  roadFills: ['#3A4560', '#313D59', '#2B3853', '#243149', '#1F2D43', '#1C2A3E', '#192639', '#152235', '#1C2A3F', '#243149'],
  roadCasings: ['#070E18', '#070E18', '#08101B', '#08101B', '#08101B', '#08101B', '#08101B', '#08101B', '#08101B', '#08101B'],
  centerLine: 'rgba(255,212,140,0.34)',
  bldTops: ['#182740', '#1B2A41', '#152338', '#1F2D45', '#17263B'],
  bldWalls: ['#0B1524', '#0D1828', '#0A1320', '#0E192A', '#0B1523'],
  bldLandmarkTop: '#3E3149',
  bldLandmarkWall: '#201930',
  bldOutline: 'rgba(140,178,230,0.12)',
  bldShadow: 'rgba(0,0,0,0.42)',
  roofDetail: 'rgba(140,175,225,0.14)',
  treeColors: ['#17362F', '#1C4037', '#14302C', '#214A3C'],
  treeShadow: 'rgba(0,0,0,0.34)',
  leafHighlight: 'rgba(140,220,190,0.10)',
  foliageStipple: 'rgba(110,170,140,0.15)',
  snowCap: 'rgba(220,236,248,0.55)',
  routeCasing: 'rgba(5,10,19,0.90)',
  routeCore: '#FF6845',
  routeDash: 'rgba(255,233,207,0.94)',
  beacon: '#FF6845',
  beaconSoft: 'rgba(255,104,69,0.16)',
  ink: '#F2ECDF',
  labelInk: 'rgba(198,218,244,0.58)',
  labelHalo: 'rgba(8,14,24,0.85)',
  pinBg: '#0F1B2E',
  pinInk: '#FFF4E2',
  pinTarget: '#FF6845',
  pinTargetInk: '#1A0D08',
  pinBorder: 'rgba(190,215,245,0.22)',
  particleColor: 'rgba(170,205,245,0.38)',
  vignette: 'rgba(0,0,0,0.62)',
  fogColor: '92,112,142',
  lampCore: '#FFE4AE',
  mmBg: '#0C1522',
};

const PAINTS = [
  { name: 'Sunset Coral', main: '#F2552C', light: '#FF8662', dark: '#B83417', roof: '#FFF1DF', stripe: '#FFF4E4', stripeAlpha: 0.92 },
  { name: 'Golden Mustard', main: '#E7A521', light: '#F8C95C', dark: '#A66C0A', roof: '#2D2A26', stripe: '#FFF6E6', stripeAlpha: 0.9 },
  { name: 'Harbour Teal', main: '#1C7C74', light: '#45AA9F', dark: '#0F514C', roof: '#F4EAD9', stripe: '#F6EDDC', stripeAlpha: 0.9 },
  { name: 'Atlas Cream', main: '#EFE5D3', light: '#FFFAF0', dark: '#BBA98B', roof: '#2F3B43', stripe: '#F2552C', stripeAlpha: 0.92 },
  { name: 'Midnight Blue', main: '#26344F', light: '#465C82', dark: '#131D30', roof: '#F2E8D6', stripe: '#E9A820', stripeAlpha: 0.95 },
];
export const CAR_PAINTS = PAINTS;

const CASING_EXTRA = [2.8, 2.6, 2.4, 2.2, 2.0, 1.8, 1.6, 1.4, 1.8, 2.1];

function hexRgb(color: string): [number, number, number] {
  if (color.startsWith('rgb')) {
    const m = color.match(/[\d.]+/g);
    if (m && m.length >= 3) return [Number(m[0]), Number(m[1]), Number(m[2])];
  }
  const h = color.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function mixHex(a: string, b: string, t: number): string {
  const A = hexRgb(a), B = hexRgb(b);
  const r = Math.round(lerp(A[0], B[0], t));
  const g = Math.round(lerp(A[1], B[1], t));
  const bl = Math.round(lerp(A[2], B[2], t));
  return `rgb(${r},${g},${bl})`;
}

const themeCache = new Map<string, Theme>();

function buildTheme(day: boolean, cond: Condition): Theme {
  const key = `${day ? 'd' : 'n'}-${cond}`;
  const cached = themeCache.get(key);
  if (cached) return cached;
  const base = day ? DAY_BASE : NIGHT_BASE;
  const snow = cond === 'snow';
  const wet = cond === 'rain' || cond === 'thunder' || cond === 'drizzle';
  const cloudy = cond === 'overcast' || cond === 'fog' || snow || wet || cond === 'partly';
  const t: Theme = {
    ...base,
    area: base.area.slice(),
    roadFills: base.roadFills.slice(),
    roadCasings: base.roadCasings.slice(),
    bldTops: base.bldTops.slice(),
    bldWalls: base.bldWalls.slice(),
    treeColors: base.treeColors.slice(),
    day, snow, wet, cloudy,
  };
  if (snow) {
    const sc = day ? '#EDF3F7' : '#5F7389';
    t.ground = mixHex(t.ground, sc, day ? 0.6 : 0.32);
    t.area = t.area.map((c, i) => (i === 8 ? mixHex(c, day ? '#BFD9E8' : '#1F4E68', 0.35) : mixHex(c, sc, day ? 0.55 : 0.34)));
    t.roadFills = t.roadFills.map((c, i) => mixHex(c, day ? (i <= 4 ? '#DCE3E8' : '#EAF0F4') : (i <= 4 ? '#51627A' : '#3E4F65'), day ? 0.4 : 0.3));
    t.roadCasings = t.roadCasings.map((c) => mixHex(c, day ? '#9AA9B7' : '#0D1624', 0.3));
    t.bldTops = t.bldTops.map((c) => mixHex(c, sc, day ? 0.56 : 0.42));
    t.bldWalls = t.bldWalls.map((c) => mixHex(c, day ? '#B9C6D2' : '#2B3A4D', 0.4));
    t.bldLandmarkTop = mixHex(t.bldLandmarkTop, sc, day ? 0.32 : 0.3);
    t.treeColors = t.treeColors.map((c) => mixHex(c, day ? '#F2F7FA' : '#93A8BC', 0.22));
    t.waterEdge = day ? 'rgba(120,150,175,0.65)' : 'rgba(130,185,220,0.45)';
  }
  if (wet) {
    const wc = day ? '#758694' : '#0E263C';
    const k = cond === 'drizzle' ? 0.55 : 1;
    t.ground = mixHex(t.ground, wc, 0.1 * k);
    t.area = t.area.map((c, i) => (i === 8 ? mixHex(c, day ? '#5FA6C6' : '#0F3C60', 0.18 * k) : mixHex(c, wc, 0.06 * k)));
    if (!snow) {
      t.roadFills = t.roadFills.map((c, i) => mixHex(c, day ? (i <= 4 ? '#93A9B8' : '#A9BCC9') : (i <= 4 ? '#22344E' : '#182A42'), (day ? 0.32 : 0.2) * k));
      t.roadCasings = t.roadCasings.map((c) => (day ? c : mixHex(c, '#050B14', 0.3)));
      t.bldTops = t.bldTops.map((c) => mixHex(c, wc, 0.08 * k));
      t.bldWalls = t.bldWalls.map((c) => mixHex(c, wc, 0.1 * k));
      t.treeColors = t.treeColors.map((c) => mixHex(c, day ? '#3D6B63' : '#0E2A34', 0.14 * k));
    }
    t.bldShadow = day ? 'rgba(45,36,28,0.10)' : 'rgba(0,0,0,0.36)';
    t.waterEdge = day ? 'rgba(55,120,155,0.55)' : 'rgba(80,175,220,0.45)';
    t.waterRipple = day ? 'rgba(255,255,255,0.3)' : 'rgba(140,215,250,0.3)';
  }
  if (cond === 'overcast' || cond === 'fog' || wet) {
    if (day) {
      const oc = '#8C9494';
      const k = cond === 'fog' ? 0.1 : 0.05;
      t.ground = mixHex(t.ground, oc, k);
      t.bldTops = t.bldTops.map((c) => mixHex(c, oc, k));
      t.roadFills = t.roadFills.map((c) => mixHex(c, oc, k * 0.8));
    }
    t.bldShadow = day ? 'rgba(48,40,32,0.11)' : 'rgba(0,0,0,0.38)';
  }
  if (cond === 'thunder' && !day) {
    t.ground = '#091220';
    t.vignette = 'rgba(0,0,0,0.7)';
  }
  themeCache.set(key, t);
  return t;
}

/* ============================== Renderer ============================== */

interface LabelCandidate {
  x: number;
  y: number;
  angle: number;
  name: string;
  cls: number;
  length: number;
}

interface Lamp {
  x: number;
  y: number;
}

interface WaterBBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const LABEL_FONT = '600 10px "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace';
const UI_FONT = '"Space Grotesk Variable", "Space Grotesk", system-ui, sans-serif';

export class Renderer {
  private readonly game: Game;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly minimap: HTMLCanvasElement | null;
  private readonly mctx: CanvasRenderingContext2D | null;

  vw = 0;
  vh = 0;
  dpr = 1;

  private time = 0;
  private cam = { x: 0, y: 0, heading: 0, zoom: 8.6 };
  private camRot = 0;
  private camInit = false;
  private shakeX = 0;
  private shakeY = 0;
  private visR = 120;

  private roadOrder: number[] = [];
  private labelCandidates: LabelCandidate[] = [];
  private greenDeco: { idx: number; dots: number[] }[] = [];
  private lamps: Lamp[] = [];
  private waterBBoxes: WaterBBox[] = [];
  private lampSprite: HTMLCanvasElement | null = null;
  private noisePattern: CanvasPattern | null = null;
  private minimapDpr = 1;

  private rain: { x: number; y: number; len: number; speed: number; wob: number }[] = [];
  private snow: { x: number; y: number; size: number; speed: number; phase: number }[] = [];
  private confetti: { x0: number; y0: number; vx: number; vy: number; rot: number; vr: number; w: number; h: number; color: string; delay: number; phase: number; shape: number }[] = [];
  private lightning = 0;
  private nextLightning = 3;

  constructor(canvas: HTMLCanvasElement, minimap: HTMLCanvasElement | null, game: Game) {
    this.game = game;
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.minimap = minimap;
    this.mctx = minimap ? minimap.getContext('2d') : null;
    this.buildPrecomputed();
    this.prepareSprites();
    this.checkResize();
  }

  destroy() {
    /* nothing to detach */
  }

  /* --------------------------- Precomputation --------------------------- */

  private buildPrecomputed() {
    const world = this.game.world;
    this.roadOrder = world.roads.map((r) => r.idx).sort((a, b) => world.roads[b].cls - world.roads[a].cls);
    this.waterBBoxes = world.waterways.map((w) => {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let i = 0; i < w.pts.length; i += 2) {
        const x = w.pts[i], y = w.pts[i + 1];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
      return { minX, minY, maxX, maxY };
    });

    // Road labels
    for (const road of world.roads) {
      if (!road.name || road.cls > 5 || road.length < 34) continue;
      if (road.cls === 5 && road.length < 120) continue;
      const fracs = road.cls <= 3 && road.length > 190 ? [0.32, 0.68] : [0.5];
      for (const f of fracs) {
        const p = pointAtFraction(road.pts, f);
        if (p) this.labelCandidates.push({ x: p.x, y: p.y, angle: p.angle, name: road.name, cls: road.cls, length: road.length });
      }
    }
    this.labelCandidates.sort((a, b) => a.cls - b.cls || b.length - a.length);

    // Foliage stipple for green areas
    for (const a of world.areas) {
      if (a.kind > 3 || a.area < 150) continue;
      const dots: number[] = [];
      const n = Math.min(26, Math.floor(a.area / 95));
      for (let k = 0; k < n * 3 && dots.length / 3 < n; k++) {
        const rx = rand(a.idx * 97 + k * 13 + 1) * (a.maxX - a.minX) + a.minX;
        const ry = rand(a.idx * 89 + k * 29 + 5) * (a.maxY - a.minY) + a.minY;
        if (pointInPolyRender(rx, ry, a.pts)) dots.push(rx, ry, 0.4 + rand(a.idx + k * 7) * 0.65);
      }
      if (dots.length) this.greenDeco.push({ idx: a.idx, dots });
    }

    // Street lamps
    const lampPoints: Lamp[] = [];
    for (const road of world.roads) {
      if (road.cls <= 1 || road.length < 18) continue;
      const spacing = road.cls <= 4 ? 27 : 24;
      const samples = sampleAlong(road.pts, spacing, spacing * 0.4);
      let side = 1;
      for (const s of samples) {
        const off = road.width / 2 + 1.15;
        const px = s.x + Math.cos(s.angle + Math.PI / 2) * off * side;
        const py = s.y + Math.sin(s.angle + Math.PI / 2) * off * side;
        if (!world.isInsideBuilding(px, py, 0.1)) lampPoints.push({ x: px, y: py });
        else {
          const qx = s.x - Math.cos(s.angle + Math.PI / 2) * off * side;
          const qy = s.y - Math.sin(s.angle + Math.PI / 2) * off * side;
          if (!world.isInsideBuilding(qx, qy, 0.1)) lampPoints.push({ x: qx, y: qy });
        }
        side = -side;
      }
    }
    // cap
    if (lampPoints.length > 2600) {
      const step = lampPoints.length / 2600;
      this.lamps = Array.from({ length: 2600 }, (_, i) => lampPoints[Math.floor(i * step)]);
    } else this.lamps = lampPoints;

    // Confetti
    const colors = ['#F2552C', '#E9A820', '#1C7C74', '#FFF3E2', '#FF8662', '#F6C453'];
    this.confetti = Array.from({ length: 150 }, (_, i) => ({
      x0: rand(i * 7 + 1), y0: -0.12 - rand(i * 11 + 3) * 0.35,
      vx: (rand(i * 3 + 2) - 0.5) * 160, vy: 120 + rand(i * 5 + 9) * 180,
      rot: rand(i * 13) * TAU, vr: (rand(i * 17) - 0.5) * 9,
      w: 6 + rand(i * 19) * 5, h: 3.5 + rand(i * 23) * 3.5,
      color: colors[i % colors.length], delay: rand(i * 29) * 0.45, phase: rand(i * 31) * TAU, shape: i % 3,
    }));

    // Pre-generate ambient particles
    this.rain = Array.from({ length: 340 }, (_, i) => ({
      x: rand(i * 5 + 31) * 1920, y: rand(i * 7 + 11) * 1080,
      len: 9 + rand(i * 11 + 4) * 15, speed: 820 + rand(i * 13 + 8) * 480, wob: rand(i * 3) * TAU,
    }));
    this.snow = Array.from({ length: 180 }, (_, i) => ({
      x: rand(i * 5 + 71) * 1920, y: rand(i * 7 + 17) * 1080,
      size: 1.1 + rand(i * 11 + 2) * 2.1, speed: 38 + rand(i * 13 + 5) * 54, phase: rand(i * 3 + 9) * TAU,
    }));
  }

  private prepareSprites() {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,214,140,0.62)');
    grad.addColorStop(0.22, 'rgba(255,196,112,0.32)');
    grad.addColorStop(0.55, 'rgba(255,178,90,0.1)');
    grad.addColorStop(1, 'rgba(255,170,80,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    this.lampSprite = c;

    const n = document.createElement('canvas');
    n.width = 160; n.height = 160;
    const ng = n.getContext('2d')!;
    const img = ng.createImageData(160, 160);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 96 + Math.floor(Math.random() * 112);
      img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    ng.putImageData(img, 0, 0);
    this.noisePattern = this.ctx.createPattern(n, 'repeat');
  }

  private checkResize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width || window.innerWidth));
    const h = Math.max(240, Math.round(rect.height || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w !== this.vw || h !== this.vh || dpr !== this.dpr) {
      this.vw = w; this.vh = h; this.dpr = dpr;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    if (this.minimap) {
      const size = Math.round(this.minimap.getBoundingClientRect().width || 150);
      const md = Math.min(window.devicePixelRatio || 1, 2);
      if (this.minimap.width !== Math.round(size * md)) {
        this.minimap.width = Math.round(size * md);
        this.minimap.height = Math.round(size * md);
        this.minimapDpr = md;
      }
    }
  }

  /* ------------------------------ Main render ------------------------------ */

  render(dt: number) {
    const game = this.game;
    const adt = game.paused ? 0 : Math.min(dt, 0.05);
    this.time += adt;
    this.checkResize();
    const ctx = this.ctx;
    const isDay = game.isEffectiveDay();
    const cond = game.weather.condition;
    const theme = buildTheme(isDay, cond);
    const car = game.car;

    // Camera
    const baseZoom = clamp(Math.min(this.vw / 76, this.vh / 122), 4.4, 9.0);
    const speedF = smoothstep(5, 34, Math.abs(car.vf));
    const targetZoom = baseZoom * (1 - 0.17 * speedF);
    const lookAhead = 3.2 + 12.5 * smoothstep(3, 33, Math.abs(car.vf));
    const tx = car.x + Math.cos(car.heading) * lookAhead;
    const ty = car.y + Math.sin(car.heading) * lookAhead;
    if (!this.camInit || Math.hypot(car.x - this.cam.x, car.y - this.cam.y) > 60) {
      this.cam.x = tx; this.cam.y = ty; this.cam.heading = car.heading; this.cam.zoom = targetZoom;
      this.camInit = true;
    } else {
      this.cam.heading += angleDelta(this.cam.heading, car.heading) * damp(5.4, adt);
      this.cam.x += (tx - this.cam.x) * damp(6, adt);
      this.cam.y += (ty - this.cam.y) * damp(6, adt);
      this.cam.zoom += (targetZoom - this.cam.zoom) * damp(2.4, adt);
    }
    this.camRot = -(this.cam.heading + Math.PI / 2);
    this.visR = Math.hypot(this.vw, this.vh) / (2 * this.cam.zoom) + 8;
    const sh = game.shake;
    this.shakeX = sh > 0.05 ? (Math.random() * 2 - 1) * sh : 0;
    this.shakeY = sh > 0.05 ? (Math.random() * 2 - 1) * sh : 0;

    // Base fill
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = theme.ground;
    ctx.fillRect(0, 0, this.vw, this.vh);

    // World transform
    ctx.save();
    ctx.translate(this.vw / 2 + this.shakeX, this.vh / 2 + this.shakeY);
    ctx.rotate(this.camRot);
    ctx.scale(this.cam.zoom, this.cam.zoom);
    ctx.translate(-this.cam.x, -this.cam.y);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const splashing = game.splashT > 0;
    this.drawAreas(ctx, theme, isDay);
    this.drawWaterways(ctx, theme);
    this.drawTrees(ctx, theme);
    this.drawRoads(ctx, theme);
    this.drawBuildings(ctx, theme, isDay);
    this.drawSkids(ctx, theme);
    if (!splashing) {
      this.drawRoute(ctx, theme);
      if (!isDay) this.drawLamps(ctx);
      if (!isDay) this.drawHeadlightBeams(ctx);
      this.drawTargetBeacon(ctx, theme);
      if (game.splashT < 0.25 || game.splashT <= 0) this.drawCar(ctx, theme, isDay);
    }
    this.drawSmokeAndSparks(ctx, theme);
    ctx.restore();

    // Screen-space cartography & markers
    if (!splashing) {
      this.drawRoadLabels(ctx, theme);
      this.drawLandmarkPins(ctx, theme, isDay);
    }

    // Atmosphere & effects
    this.drawAtmosphere(ctx, theme, isDay, cond, adt);
    this.drawSplashAndFlash(ctx, theme, isDay);
    this.drawConfetti(ctx);
    this.drawMinimap(theme, isDay);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  private visible(minX: number, minY: number, maxX: number, maxY: number, pad = 0): boolean {
    const nx = clamp(this.cam.x, minX, maxX);
    const ny = clamp(this.cam.y, minY, maxY);
    const dx = nx - this.cam.x, dy = ny - this.cam.y;
    const r = this.visR + pad;
    return dx * dx + dy * dy <= r * r;
  }

  private worldToScreen(wx: number, wy: number): [number, number] {
    const dx = (wx - this.cam.x) * this.cam.zoom;
    const dy = (wy - this.cam.y) * this.cam.zoom;
    const c = Math.cos(this.camRot), s = Math.sin(this.camRot);
    return [this.vw / 2 + this.shakeX + dx * c - dy * s, this.vh / 2 + this.shakeY + dx * s + dy * c];
  }

  /* ------------------------------ World layers ------------------------------ */

  private drawAreas(ctx: CanvasRenderingContext2D, theme: Theme, isDay: boolean) {
    const areas = this.game.world.areas;
    for (let i = 0; i < areas.length; i++) {
      const a = areas[i];
      if (!this.visible(a.minX, a.minY, a.maxX, a.maxY, 6)) continue;
      ctx.fillStyle = theme.area[a.kind] || theme.ground;
      ctx.fill(a.path);
      if (a.kind === 8) {
        // water ripples clipped to the water polygon
        if (a.area > 160) {
          ctx.save();
          ctx.clip(a.path);
          ctx.strokeStyle = theme.waterRipple;
          ctx.lineWidth = 0.34;
          const w = a.maxX - a.minX, h = a.maxY - a.minY;
          const lines = Math.min(5, Math.max(2, Math.floor(Math.min(w, h) / 18)));
          const drift = (this.time * 2.2) % 26;
          for (let k = 0; k < lines; k++) {
            const yy = a.minY + ((k + 0.5) / lines) * h + Math.sin(this.time * 0.5 + k * 1.7) * 1.5;
            ctx.beginPath();
            const step = 9;
            for (let x = a.minX - 20 + drift; x <= a.maxX + 20; x += step) {
              const py = yy + Math.sin(x * 0.14 + k * 2 + this.time * 0.7) * 1.1;
              if (x === a.minX - 20 + drift) ctx.moveTo(x, py); else ctx.lineTo(x, py);
            }
            ctx.stroke();
          }
          ctx.restore();
        }
        ctx.strokeStyle = theme.waterEdge;
        ctx.lineWidth = 0.42;
        ctx.stroke(a.path);
      } else {
        ctx.strokeStyle = theme.areaOutline;
        ctx.lineWidth = 0.26;
        ctx.stroke(a.path);
        if (a.kind === 4) {
          // sports pitch: subtle halfway line
          ctx.strokeStyle = isDay ? 'rgba(255,255,255,0.5)' : 'rgba(210,235,255,0.14)';
          ctx.lineWidth = 0.25;
          ctx.beginPath();
          ctx.moveTo((a.minX + a.maxX) / 2, a.minY);
          ctx.lineTo((a.minX + a.maxX) / 2, a.maxY);
          ctx.stroke();
        }
      }
    }
    // foliage stipple
    ctx.fillStyle = theme.foliageStipple;
    for (const g of this.greenDeco) {
      const a = areas[g.idx];
      if (!this.visible(a.minX, a.minY, a.maxX, a.maxY, 4)) continue;
      for (let i = 0; i < g.dots.length; i += 3) {
        ctx.beginPath();
        ctx.arc(g.dots[i], g.dots[i + 1], g.dots[i + 2], 0, TAU);
        ctx.fill();
      }
    }
  }

  private drawWaterways(ctx: CanvasRenderingContext2D, theme: Theme) {
    const ws = this.game.world.waterways;
    for (let i = 0; i < ws.length; i++) {
      const bb = this.waterBBoxes[i];
      if (!bb || !this.visible(bb.minX, bb.minY, bb.maxX, bb.maxY, 20 + ws[i].width)) continue;
      ctx.strokeStyle = theme.waterEdge;
      ctx.lineWidth = ws[i].width + 1.1;
      ctx.stroke(ws[i].path);
      ctx.strokeStyle = theme.area[8];
      ctx.lineWidth = ws[i].width;
      ctx.stroke(ws[i].path);
    }
  }

  private drawTrees(ctx: CanvasRenderingContext2D, theme: Theme) {
    const trees = this.game.world.trees;
    const r2 = (this.visR + 7) * (this.visR + 7);
    const cx = this.cam.x, cy = this.cam.y;
    for (let i = 0; i < trees.length; i += 2) {
      const x = trees[i], y = trees[i + 1];
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy > r2) continue;
      const idx = i >> 1;
      const r = 2.15 + rand(idx * 13 + 7) * 1.5;
      ctx.fillStyle = theme.treeShadow;
      ctx.beginPath(); ctx.arc(x + 0.95, y + 1.15, r + 0.25, 0, TAU); ctx.fill();
      ctx.fillStyle = theme.treeColors[idx % theme.treeColors.length];
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      ctx.fillStyle = theme.leafHighlight;
      ctx.beginPath(); ctx.arc(x - r * 0.26, y - r * 0.26, r * 0.52, 0, TAU); ctx.fill();
      if (theme.snow) {
        ctx.fillStyle = theme.snowCap;
        ctx.beginPath(); ctx.arc(x - r * 0.15, y - r * 0.2, r * 0.62, 0, TAU); ctx.fill();
      }
    }
  }

  private drawRoads(ctx: CanvasRenderingContext2D, theme: Theme) {
    const roads = this.game.world.roads;
    // Pass 1: casings (minor → major)
    for (const idx of this.roadOrder) {
      const r = roads[idx];
      if (!this.visible(r.minX, r.minY, r.maxX, r.maxY, 10)) continue;
      ctx.strokeStyle = theme.roadCasings[r.cls] || theme.roadCasings[5];
      ctx.lineWidth = r.width + CASING_EXTRA[r.cls];
      ctx.stroke(r.path);
    }
    // Pass 2: fills (minor → major)
    for (const idx of this.roadOrder) {
      const r = roads[idx];
      if (!this.visible(r.minX, r.minY, r.maxX, r.maxY, 8)) continue;
      ctx.strokeStyle = theme.roadFills[r.cls] || theme.roadFills[5];
      ctx.lineWidth = r.width;
      ctx.stroke(r.path);
      // gentle inner highlight on wide main roads
      if (r.cls <= 2 && r.width >= 10) {
        ctx.strokeStyle = theme.day ? 'rgba(255,255,255,0.18)' : 'rgba(170,200,240,0.07)';
        ctx.lineWidth = Math.max(0.6, r.width * 0.16);
        ctx.stroke(r.path);
      }
    }
    // Pass 3: centre lines on major roads
    ctx.save();
    ctx.setLineDash([2.1, 2.7]);
    ctx.strokeStyle = theme.centerLine;
    ctx.lineWidth = 0.26;
    for (const idx of this.roadOrder) {
      const r = roads[idx];
      if (r.cls > 4 || r.width < 8.4) continue;
      if (!this.visible(r.minX, r.minY, r.maxX, r.maxY, 8)) continue;
      ctx.stroke(r.path);
    }
    ctx.restore();
  }

  private drawBuildings(ctx: CanvasRenderingContext2D, theme: Theme, isDay: boolean) {
    const bs = this.game.world.buildings;
    const oxBase = 0.62, oyBase = 0.78;
    for (const b of bs) {
      if (!this.visible(b.minX, b.minY, b.maxX, b.maxY, 14)) continue;
      const extr = isDay ? clamp(b.h * 0.15, 1.0, 5.4) : clamp(b.h * 0.1, 0.8, 3.6);
      const ox = oxBase * extr, oy = oyBase * extr;
      // shadow
      ctx.fillStyle = theme.bldShadow;
      ctx.save();
      ctx.translate(ox * 1.9 + 0.5, oy * 1.9 + 0.6);
      ctx.fill(b.path);
      ctx.restore();
      // walls
      const wallColor = b.landmark ? theme.bldLandmarkWall : theme.bldWalls[b.colorIdx % theme.bldWalls.length];
      ctx.fillStyle = wallColor;
      ctx.save();
      ctx.translate(ox, oy);
      ctx.fill(b.path);
      ctx.restore();
      // roof
      const topColor = b.landmark ? theme.bldLandmarkTop : theme.bldTops[b.colorIdx % theme.bldTops.length];
      ctx.fillStyle = topColor;
      ctx.fill(b.path);
      // inset parapet line: stroked inside a clip so only the inner half shows
      ctx.save();
      ctx.clip(b.path);
      ctx.strokeStyle = b.landmark
        ? (isDay ? 'rgba(120,72,36,0.22)' : 'rgba(255,205,150,0.14)')
        : (isDay ? 'rgba(120,98,72,0.17)' : 'rgba(160,195,240,0.10)');
      ctx.lineWidth = 1.9;
      ctx.stroke(b.path);
      ctx.restore();
      ctx.strokeStyle = theme.bldOutline;
      ctx.lineWidth = 0.18;
      ctx.stroke(b.path);
      // Roof detail: rooftop plant / skylights for larger buildings
      if (b.area > 130) {
        const count = b.area > 900 ? 3 : b.area > 340 ? 2 : 1;
        const spread = Math.min(0.62, 0.28 + Math.sqrt(b.area) * 0.006);
        const bw = b.maxX - b.minX, bh = b.maxY - b.minY;
        for (let k = 0; k < count; k++) {
          const a = rand(b.idx * 17 + k * 31 + 3);
          const rx = b.cx + (rand(b.idx * 13 + k * 7 + 1) - 0.5) * bw * spread;
          const ry = b.cy + (rand(b.idx * 11 + k * 19 + 5) - 0.5) * bh * spread;
          ctx.save();
          ctx.translate(rx, ry);
          ctx.rotate(a * TAU);
          ctx.fillStyle = theme.roofDetail;
          const rw = 1.6 + rand(b.idx * 7 + k * 3) * 2.4, rh = 1.1 + rand(b.idx * 11 + k * 5) * 1.5;
          ctx.fillRect(-rw / 2, -rh / 2, rw, rh);
          ctx.strokeStyle = theme.day ? 'rgba(120,100,76,0.24)' : 'rgba(170,205,245,0.14)';
          ctx.lineWidth = 0.14;
          ctx.strokeRect(-rw / 2, -rh / 2, rw, rh);
          ctx.restore();
        }
      }
    }
  }

  private drawSkids(ctx: CanvasRenderingContext2D, theme: Theme) {
    const skids = this.game.skids;
    if (!skids.length) return;
    for (const s of skids) {
      if (!this.visible(Math.min(s.x1, s.x2), Math.min(s.y1, s.y2), Math.max(s.x1, s.x2), Math.max(s.y1, s.y2), 2)) continue;
      const a = clamp(s.life / s.maxLife, 0, 1);
      ctx.strokeStyle = theme.day ? `rgba(32,30,28,${a * 0.42})` : `rgba(0,0,0,${a * 0.6})`;
      ctx.lineWidth = 0.3;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
    }
  }

  private drawRoute(ctx: CanvasRenderingContext2D, theme: Theme) {
    const game = this.game;
    if (!game.route || game.finishing || game.legPause > 0) return;
    const pts = game.route.pts;
    if (pts.length < 4) return;

    // cull route quickly
    const bb = flatBBox(pts);
    if (!this.visible(bb.minX, bb.minY, bb.maxX, bb.maxY, 10)) return;

    const path = new Path2D();
    path.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) path.lineTo(pts[i], pts[i + 1]);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = theme.routeCasing;
    ctx.lineWidth = 2.15;
    ctx.stroke(path);
    ctx.strokeStyle = theme.routeCore;
    ctx.lineWidth = 1.16;
    ctx.stroke(path);
    // animated dashes
    ctx.save();
    ctx.strokeStyle = theme.routeDash;
    ctx.lineWidth = 0.34;
    ctx.setLineDash([1.55, 2.95]);
    ctx.lineDashOffset = -((this.time * 5.2) % 4.5);
    ctx.stroke(path);
    ctx.restore();

    // flowing chevrons
    const spacing = 27;
    const flow = (this.time * 6) % spacing;
    let acc = 0;
    let next = flow + 6;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const x1 = pts[i], y1 = pts[i + 1], x2 = pts[i + 2], y2 = pts[i + 3];
      const segLen = Math.hypot(x2 - x1, y2 - y1);
      if (segLen < 0.01) continue;
      while (next <= acc + segLen) {
        const t = (next - acc) / segLen;
        const x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t;
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const drawChevron = (color: string, width: number) => {
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.moveTo(x - ca * 1.02 - sa * 0.7, y - sa * 1.02 + ca * 0.7);
          ctx.lineTo(x, y);
          ctx.lineTo(x - ca * 1.02 + sa * 0.7, y - sa * 1.02 - ca * 0.7);
          ctx.stroke();
        };
        drawChevron(theme.routeCore, 0.54);
        drawChevron(theme.routeDash, 0.26);
        next += spacing;
      }
      acc += segLen;
    }
  }

  private drawLamps(ctx: CanvasRenderingContext2D) {
    if (!this.lampSprite) return;
    const lamps = this.lamps;
    const r2 = (this.visR + 16) * (this.visR + 16);
    const cx = this.cam.x, cy = this.cam.y;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const R = 13;
    for (let i = 0; i < lamps.length; i++) {
      const l = lamps[i];
      const dx = l.x - cx, dy = l.y - cy;
      if (dx * dx + dy * dy > r2) continue;
      ctx.drawImage(this.lampSprite, l.x - R, l.y - R, R * 2, R * 2);
    }
    ctx.fillStyle = 'rgba(255,225,170,0.9)';
    for (let i = 0; i < lamps.length; i++) {
      const l = lamps[i];
      const dx = l.x - cx, dy = l.y - cy;
      if (dx * dx + dy * dy > r2) continue;
      ctx.beginPath();
      ctx.arc(l.x, l.y, 0.42, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawHeadlightBeams(ctx: CanvasRenderingContext2D) {
    const car = this.game.car;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.heading);
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createLinearGradient(1.8, 0, 34, 0);
    grad.addColorStop(0, 'rgba(255,224,160,0.30)');
    grad.addColorStop(0.45, 'rgba(255,220,150,0.12)');
    grad.addColorStop(1, 'rgba(255,215,140,0)');
    ctx.fillStyle = grad;
    // left beam
    ctx.beginPath();
    ctx.moveTo(2.0, -0.62); ctx.lineTo(27, -8.6); ctx.lineTo(32, -2.2); ctx.lineTo(2.1, 0.1);
    ctx.closePath(); ctx.fill();
    // right beam
    ctx.beginPath();
    ctx.moveTo(2.0, 0.62); ctx.lineTo(27, 8.6); ctx.lineTo(32, 2.2); ctx.lineTo(2.1, -0.1);
    ctx.closePath(); ctx.fill();
    // pool
    const pool = ctx.createRadialGradient(7, 0, 0, 7, 0, 12);
    pool.addColorStop(0, 'rgba(255,226,165,0.18)');
    pool.addColorStop(1, 'rgba(255,226,165,0)');
    ctx.fillStyle = pool;
    ctx.beginPath(); ctx.arc(7, 0, 12, 0, TAU); ctx.fill();
    ctx.restore();
  }

  private drawTargetBeacon(ctx: CanvasRenderingContext2D, theme: Theme) {
    const game = this.game;
    const target = game.currentTarget();
    if (!target || game.legPause > 0 || game.finishing) return;
    const x = target.roadX, y = target.roadY;
    const t = this.time;
    const pulse = 0.5 + 0.5 * Math.sin(t * 3.6);
    ctx.save();
    // soft fill
    ctx.fillStyle = theme.beaconSoft;
    ctx.beginPath(); ctx.arc(x, y, 12.5 + pulse * 2.2, 0, TAU); ctx.fill();
    // outer dashed ring rotating
    ctx.strokeStyle = theme.beacon;
    ctx.lineWidth = 0.55;
    ctx.globalAlpha = 0.92;
    ctx.setLineDash([2.6, 2.2]);
    ctx.lineDashOffset = -t * 3.2;
    ctx.beginPath(); ctx.arc(x, y, 11.4, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    // inner ring
    ctx.lineWidth = 0.72;
    ctx.beginPath(); ctx.arc(x, y, 6.4 + pulse * 0.7, 0, TAU); ctx.stroke();
    // centre diamond
    ctx.fillStyle = theme.beacon;
    ctx.beginPath();
    ctx.moveTo(x, y - 2.2); ctx.lineTo(x + 2.2, y); ctx.lineTo(x, y + 2.2); ctx.lineTo(x - 2.2, y);
    ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;

    // dashed connection to the true landmark location
    const ddx = target.x - x, ddy = target.y - y;
    if (Math.hypot(ddx, ddy) > 9) {
      ctx.strokeStyle = theme.beacon;
      ctx.lineWidth = 0.34;
      ctx.globalAlpha = 0.7;
      ctx.setLineDash([1.3, 1.5]);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(target.x, target.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      drawDiamond(ctx, target.x, target.y, 1.5, theme.beacon);
    }
    ctx.restore();
  }

  private drawCar(ctx: CanvasRenderingContext2D, theme: Theme, isDay: boolean) {
    const game = this.game;
    const car = game.car;
    const p = PAINTS[((game.paintIdx % PAINTS.length) + PAINTS.length) % PAINTS.length];
    const CAR_SCALE = 1.2;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.heading);
    ctx.scale(CAR_SCALE, CAR_SCALE);

    // Ground shadow
    ctx.fillStyle = theme.day ? 'rgba(25,20,14,0.28)' : 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.roundRect(-2.2 + 0.42, -0.94 + 0.58, 4.62, 1.9, 0.62);
    ctx.fill();
    ctx.fillStyle = theme.day ? 'rgba(25,20,14,0.2)' : 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.roundRect(-1.0 + 1.2, -0.86 + 1.45, 2.0, 1.72, 0.5);
    ctx.fill();

    // Wheels
    const wheelAngle = car.steerAngle * 0.55;
    const drawWheel = (wx: number, wy: number, steer: boolean) => {
      ctx.save();
      ctx.translate(wx, wy);
      if (steer) ctx.rotate(wheelAngle);
      ctx.fillStyle = '#15171B';
      ctx.beginPath(); ctx.roundRect(-0.37, -0.17, 0.74, 0.34, 0.1); ctx.fill();
      ctx.fillStyle = 'rgba(190,200,210,0.28)';
      ctx.fillRect(-0.16, -0.02, 0.32, 0.04);
      ctx.restore();
    };
    drawWheel(1.48, -0.93, true); drawWheel(1.48, 0.93, true);
    drawWheel(-1.45, -0.93, false); drawWheel(-1.45, 0.93, false);

    // Build body path
    const body = new Path2D();
    const L = 2.26, W = 0.97;
    body.moveTo(-L + 0.55, -W);
    body.lineTo(L - 0.9, -W);
    body.quadraticCurveTo(L - 0.28, -W * 0.94, L + 0.06, -W * 0.5);
    body.quadraticCurveTo(L + 0.16, 0, L + 0.06, W * 0.5);
    body.quadraticCurveTo(L - 0.28, W * 0.94, L - 0.9, W);
    body.lineTo(-L + 0.55, W);
    body.quadraticCurveTo(-L - 0.08, W * 0.86, -L - 0.06, 0);
    body.quadraticCurveTo(-L - 0.08, -W * 0.86, -L + 0.55, -W);
    body.closePath();

    const grad = ctx.createLinearGradient(0, -W, 0, W);
    grad.addColorStop(0, p.light);
    grad.addColorStop(0.42, p.main);
    grad.addColorStop(1, p.dark);
    ctx.fillStyle = grad;
    ctx.fill(body);

    // Stripes clipped to body
    ctx.save();
    ctx.clip(body);
    ctx.fillStyle = p.stripe;
    ctx.globalAlpha = p.stripeAlpha;
    ctx.fillRect(-2.2, -0.29, 4.6, 0.17);
    ctx.fillRect(-2.2, 0.12, 4.6, 0.17);
    ctx.globalAlpha = 1;
    // subtle side shading
    const shade = ctx.createLinearGradient(0, -W, 0, W);
    shade.addColorStop(0, 'rgba(255,255,255,0.16)');
    shade.addColorStop(0.25, 'rgba(255,255,255,0)');
    shade.addColorStop(0.72, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.24)');
    ctx.fillStyle = shade;
    ctx.fillRect(-2.5, -W, 5, W * 2);
    ctx.restore();

    // Glass
    const glass = ctx.createLinearGradient(0.2, -0.7, 0.9, 0.7);
    glass.addColorStop(0, '#2A3C4E');
    glass.addColorStop(0.5, '#121D29');
    glass.addColorStop(1, '#0B131C');
    // windshield
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.moveTo(0.2, -0.68); ctx.lineTo(0.86, -0.57); ctx.quadraticCurveTo(0.98, 0, 0.86, 0.57); ctx.lineTo(0.2, 0.68); ctx.closePath();
    ctx.fill();
    // windshield reflection
    ctx.strokeStyle = 'rgba(190,225,255,0.42)';
    ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.moveTo(0.32, -0.58); ctx.lineTo(0.8, -0.49); ctx.stroke();
    // rear window
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.moveTo(-0.98, -0.62); ctx.lineTo(-1.55, -0.52); ctx.quadraticCurveTo(-1.67, 0, -1.55, 0.52); ctx.lineTo(-0.98, 0.62); ctx.closePath();
    ctx.fill();
    // side windows
    ctx.fillStyle = '#152230';
    ctx.beginPath(); ctx.roundRect(-0.9, -0.79, 1.0, 0.14, 0.06); ctx.fill();
    ctx.beginPath(); ctx.roundRect(-0.9, 0.65, 1.0, 0.14, 0.06); ctx.fill();
    // roof panel outline (gloss)
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.roundRect(-0.92, -0.6, 1.07, 1.2, 0.2); ctx.stroke();

    // Mirrors
    ctx.fillStyle = p.dark;
    ctx.beginPath(); ctx.roundRect(0.25, -1.08, 0.24, 0.16, 0.05); ctx.fill();
    ctx.beginPath(); ctx.roundRect(0.25, 0.92, 0.24, 0.16, 0.05); ctx.fill();

    // Body outline
    ctx.strokeStyle = 'rgba(18,15,12,0.55)';
    ctx.lineWidth = 0.07;
    ctx.stroke(body);

    // Lights
    const braking = game.brakeVisual > 0.1 || (Math.abs(car.steer) > 0.05 && Math.abs(car.vf) < 0.2);
    // headlights
    ctx.fillStyle = isDay ? '#FFF4CC' : '#FFF1C2';
    ctx.beginPath(); ctx.ellipse(2.16, -0.64, 0.13, 0.2, 0.25, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(2.16, 0.64, 0.13, 0.2, -0.25, 0, TAU); ctx.fill();
    // tail lights
    ctx.fillStyle = braking ? '#FF6B57' : isDay ? '#C8372B' : '#FF4A39';
    ctx.beginPath(); ctx.roundRect(-2.22, -0.78, 0.12, 0.32, 0.05); ctx.fill();
    ctx.beginPath(); ctx.roundRect(-2.22, 0.46, 0.12, 0.32, 0.05); ctx.fill();
    ctx.restore();

    // Additive glows at night or while braking
    if (!isDay || braking) {
      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.rotate(car.heading);
      ctx.scale(CAR_SCALE, CAR_SCALE);
      ctx.globalCompositeOperation = 'lighter';
      if (!isDay) {
        for (const sy of [-0.64, 0.64]) {
          const hg = ctx.createRadialGradient(2.24, sy, 0, 2.24, sy, 1.5);
          hg.addColorStop(0, 'rgba(255,230,170,0.65)');
          hg.addColorStop(1, 'rgba(255,225,160,0)');
          ctx.fillStyle = hg;
          ctx.beginPath(); ctx.arc(2.24, sy, 1.5, 0, TAU); ctx.fill();
        }
      }
      const tailA = braking ? 0.62 : 0.32;
      for (const sy of [-0.62, 0.62]) {
        const tg = ctx.createRadialGradient(-2.28, sy, 0, -2.28, sy, braking ? 2.0 : 1.3);
        tg.addColorStop(0, `rgba(255,70,50,${tailA})`);
        tg.addColorStop(1, 'rgba(255,60,40,0)');
        ctx.fillStyle = tg;
        ctx.beginPath(); ctx.arc(-2.28, sy, braking ? 2.0 : 1.3, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawSmokeAndSparks(ctx: CanvasRenderingContext2D, theme: Theme) {
    const game = this.game;
    for (const p of game.smoke) {
      const t = clamp(p.life / p.maxLife, 0, 1);
      const a = (1 - t) * 0.26;
      const r = p.size * (0.7 + t * 1.7);
      ctx.fillStyle = theme.day ? `rgba(250,248,244,${a})` : `rgba(160,180,205,${a * 0.8})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
    }
    if (game.sparks.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (const s of game.sparks) {
        const a = clamp(s.life / s.maxLife, 0, 1);
        ctx.strokeStyle = `rgba(255,196,96,${a})`;
        ctx.lineWidth = 0.22;
        ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 0.035, s.y - s.vy * 0.035); ctx.stroke();
      }
      ctx.restore();
    }
  }

  /* --------------------------- Screen-space map bits --------------------------- */

  private drawRoadLabels(ctx: CanvasRenderingContext2D, theme: Theme) {
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const placedNames: { name: string; x: number; y: number }[] = [];
    let count = 0;
    ctx.save();
    ctx.font = LABEL_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const c of this.labelCandidates) {
      if (count >= 15) break;
      const [sx, sy] = this.worldToScreen(c.x, c.y);
      if (sx < 40 || sx > this.vw - 40 || sy < 50 || sy > this.vh - 40) continue;
      // skip near screen centre (car)
      if (Math.hypot(sx - this.vw / 2, sy - this.vh / 2) < 52) continue;
      const label = c.name.toUpperCase();
      const w = label.length * 6.3 + 12;
      const h = 15;
      if (placed.some((p) => Math.abs(p.x - sx) < (p.w + w) / 2 && Math.abs(p.y - sy) < (p.h + h) / 2)) continue;
      if (placedNames.some((n) => n.name === c.name && Math.hypot(n.x - sx, n.y - sy) < 210)) continue;
      placed.push({ x: sx, y: sy, w, h });
      placedNames.push({ name: c.name, x: sx, y: sy });
      count++;
      let ang = c.angle + this.camRot;
      while (ang > Math.PI / 2) ang -= Math.PI;
      while (ang < -Math.PI / 2) ang += Math.PI;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(ang);
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = theme.labelHalo;
      ctx.lineJoin = 'round';
      ctx.strokeText(label, 0, 0);
      ctx.fillStyle = theme.labelInk;
      ctx.fillText(label, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  private drawLandmarkPins(ctx: CanvasRenderingContext2D, theme: Theme, isDay: boolean) {
    const game = this.game;
    const target = game.currentTarget();
    const currentIdx = game.targetIndex;
    ctx.save();
    // Draw non-targets first, target last
    const order = [...game.missions].sort((a, b) => Number(a === target) - Number(b === target));
    for (const lm of order) {
      const isTarget = lm === target && game.legPause <= 0 && !game.finishing;
      const delivered = game.missions.indexOf(lm) < currentIdx || (game.missions.indexOf(lm) === currentIdx && (game.legPause > 0 || game.finishing));
      const [sx, sy] = this.worldToScreen(lm.x, lm.y);
      if (sx < -30 || sx > this.vw + 30 || sy < -30 || sy > this.vh + 30) continue;
      // Only show labels for actual mission landmarks (all 3), skip duplicates
      const r = isTarget ? 15 : 12;
      const by = sy - 34 - (isTarget ? 4 : 0);
      const pulse = isTarget ? 0.5 + 0.5 * Math.sin(this.time * 3.6) : 0;
      if (isTarget) {
        ctx.strokeStyle = theme.pinTarget;
        ctx.globalAlpha = 0.35 + 0.25 * (1 - pulse);
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(sx, by, r + 6 + pulse * 5, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 1;
      }
      // stem
      ctx.strokeStyle = theme.pinBorder;
      ctx.lineWidth = isTarget ? 2 : 1.5;
      ctx.beginPath(); ctx.moveTo(sx, by + r - 1); ctx.lineTo(sx, sy); ctx.stroke();
      ctx.fillStyle = theme.pinBorder;
      ctx.beginPath(); ctx.arc(sx, sy, isTarget ? 3.5 : 2.6, 0, TAU); ctx.fill();

      // badge
      ctx.fillStyle = isTarget ? theme.pinTarget : theme.pinBg;
      ctx.strokeStyle = isTarget ? (isDay ? '#FFF8EE' : '#0C1522') : theme.pinBorder;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sx, by, r, 0, TAU); ctx.fill(); ctx.stroke();
      // star icon
      drawStar(ctx, sx, by, isTarget ? 7.2 : 5.4, isTarget ? 3.1 : 2.3, 5, isTarget ? theme.pinTargetInk : theme.pinInk);
      if (delivered && !isTarget) {
        ctx.fillStyle = theme.pinTarget;
        ctx.beginPath(); ctx.arc(sx + r - 2, by - r + 2, 4.5, 0, TAU); ctx.fill();
        ctx.strokeStyle = theme.pinTargetInk; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(sx + r - 4.2, by - r + 2); ctx.lineTo(sx + r - 2.5, by - r + 3.6); ctx.lineTo(sx + r + 0.6, by - r + 0.2); ctx.stroke();
      }

      // label pill
      const label = isTarget ? lm.name : lm.name;
      ctx.font = isTarget ? `700 13px ${UI_FONT}` : `600 12px ${UI_FONT}`;
      const tw = ctx.measureText(label).width;
      const padX = isTarget ? 11 : 9;
      const pillW = tw + padX * 2;
      const pillH = isTarget ? 27 : 24;
      let px = sx + r + 9;
      if (px + pillW > this.vw - 10) px = sx - r - 9 - pillW;
      const py = by - pillH / 2;
      ctx.fillStyle = isTarget ? theme.pinTarget : theme.pinBg;
      ctx.strokeStyle = isTarget ? 'rgba(0,0,0,0.15)' : theme.pinBorder;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(px, py, pillW, pillH, pillH / 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = isTarget ? theme.pinTargetInk : theme.pinInk;
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(label, px + padX, py + pillH / 2 + 0.5);
      if (isTarget) {
        // tiny "POSTCARD" eyebrow above pill
        ctx.font = `700 8.5px ${LABEL_FONT}`;
        ctx.fillStyle = theme.pinTarget;
        ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        ctx.fillText('POSTCARD STOP', px + 3, py - 5);
      }
    }
    ctx.restore();
  }

  /* ------------------------------ Atmosphere ------------------------------ */

  private drawAtmosphere(ctx: CanvasRenderingContext2D, theme: Theme, isDay: boolean, cond: Condition, adt: number) {
    const w = this.vw, h = this.vh;
    const game = this.game;
    const condLive = cond;

    // 1. Subtle sun warmth / cool wash
    if (isDay && (condLive === 'clear' || condLive === 'partly')) {
      const g = ctx.createRadialGradient(w * 0.78, h * 0.08, 0, w * 0.78, h * 0.08, Math.max(w, h) * 0.7);
      g.addColorStop(0, 'rgba(255,214,140,0.18)');
      g.addColorStop(0.5, 'rgba(255,224,170,0.05)');
      g.addColorStop(1, 'rgba(255,224,170,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    } else if (condLive === 'overcast' || condLive === 'fog' || theme.snow || theme.wet) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, isDay ? 'rgba(70,84,96,0.10)' : 'rgba(0,0,0,0.18)');
      g.addColorStop(0.6, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    // 2. Precipitation (behind vignette, over world)
    if (condLive === 'rain' || condLive === 'drizzle' || condLive === 'thunder') {
      const heavy = condLive === 'rain' || condLive === 'thunder';
      const count = heavy ? (condLive === 'thunder' ? 330 : 260) : 95;
      const wind = (game.weather.windKmh || 8) * 1.6;
      ctx.save();
      ctx.strokeStyle = theme.particleColor;
      ctx.lineCap = 'round';
      for (let i = 0; i < count; i++) {
        const d = this.rain[i];
        const speed = heavy ? d.speed : d.speed * 0.62;
        const vx = -80 - wind;
        d.x += vx * adt;
        d.y += speed * adt;
        if (d.y > h + 30) { d.y = -25 - rand(i * 3 + Math.floor(this.time)) * 40; d.x = rand(i * 7 + Math.floor(this.time * 13)) * (w + 160) + 40; }
        if (d.x < -40) d.x += w + 80;
        const len = heavy ? d.len : d.len * 0.48;
        ctx.globalAlpha = heavy ? 0.85 : 0.6;
        ctx.lineWidth = heavy ? 1.25 : 1;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - vx * 0.018 * (len / 16), d.y - len);
        ctx.stroke();
      }
      ctx.restore();
    } else if (condLive === 'snow') {
      const wind = -8 + (game.weather.windKmh || 6) * 0.8;
      ctx.save();
      for (let i = 0; i < 165; i++) {
        const s = this.snow[i];
        s.y += s.speed * adt;
        s.x += (wind + Math.sin(this.time * 0.9 + s.phase) * 22) * adt;
        if (s.y > h + 12) { s.y = -12 - rand(i * 5 + Math.floor(this.time)) * 40; s.x = rand(i * 11 + Math.floor(this.time * 7)) * w; }
        if (s.x < -15) s.x += w + 30;
        if (s.x > w + 15) s.x -= w + 30;
        ctx.globalAlpha = 0.55 + 0.35 * Math.sin(s.phase + i);
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    // 3. Fog banks
    if (condLive === 'fog' || condLive === 'overcast' || theme.snow) {
      const strength = condLive === 'fog' ? 0.3 : condLive === 'overcast' ? 0.1 : 0.16;
      const fog = theme.fogColor;
      ctx.save();
      for (let k = 0; k < 2; k++) {
        const cx = w * (k === 0 ? 0.28 : 0.76) + Math.sin(this.time * 0.07 + k * 2.1) * 90;
        const cy = h * (k === 0 ? 0.36 : 0.68) + Math.cos(this.time * 0.05 + k) * 40;
        const rad = Math.max(w, h) * (k === 0 ? 0.62 : 0.55);
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        g.addColorStop(0, `rgba(${fog},${strength})`);
        g.addColorStop(0.55, `rgba(${fog},${strength * 0.45})`);
        g.addColorStop(1, `rgba(${fog},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.restore();
    }

    // 4. Lightning for thunderstorms
    if (condLive === 'thunder') {
      this.nextLightning -= adt;
      if (this.nextLightning <= 0) {
        this.lightning = 1;
        this.nextLightning = 3.2 + Math.random() * 5.5;
      }
      this.lightning = Math.max(0, this.lightning - adt * 3.2);
      if (this.lightning > 0) {
        const flicker = this.lightning > 0.72 ? (Math.sin(this.time * 90) > 0 ? 1 : 0.25) : this.lightning / 0.72;
        ctx.fillStyle = `rgba(205,225,255,${flicker * 0.34})`;
        ctx.globalCompositeOperation = 'screen';
        ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = 'source-over';
      }
    }

    // 5. Vignette
    const vg = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.34, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.58);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(0.72, theme.vignette.replace(/[\d.]+\)$/, (m) => `${(parseFloat(m) * 0.35).toFixed(3)})`));
    vg.addColorStop(1, theme.vignette);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);

    // 6. Print grain
    if (this.noisePattern) {
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = isDay ? 0.075 : 0.055;
      ctx.fillStyle = this.noisePattern;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  private drawSplashAndFlash(ctx: CanvasRenderingContext2D, theme: Theme, isDay: boolean) {
    const game = this.game;
    const w = this.vw, h = this.vh;

    // Splash fade
    if (game.splashT > 0) {
      const p = clamp(1 - game.splashT / 1.15, 0, 1);
      const a = Math.pow(Math.sin(p * Math.PI), 0.55) * 0.94;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = isDay ? '#113A56' : '#05192C';
      ctx.fillRect(0, 0, w, h);
      // concentric wave rings
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.5;
      ctx.strokeStyle = 'rgba(190,230,255,0.8)';
      for (let k = 0; k < 4; k++) {
        const r = 40 + k * 36 + p * 90;
        ctx.lineWidth = 3 - k * 0.5;
        ctx.beginPath();
        ctx.arc(w / 2, h * 0.56, r, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Delivery flash + burst rings
    const f = game.deliveryFlash;
    if (f > 0 && game.splashT <= 0) {
      const target = game.currentTarget();
      const [sx, sy] = target ? this.worldToScreen(target.roadX, target.roadY) : [w / 2, h / 2];
      const t = 1 - f;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,236,206,${f * 0.16})`;
      ctx.fillRect(0, 0, w, h);
      for (let k = 0; k < 3; k++) {
        const rr = 26 + t * (150 + k * 45) + k * 14;
        ctx.strokeStyle = k === 0 ? `rgba(255,104,69,${f * 0.85})` : `rgba(255,225,180,${f * 0.5})`;
        ctx.lineWidth = Math.max(1, (1 - t) * 4.5 - k);
        ctx.beginPath();
        ctx.arc(sx, sy, rr, 0, TAU);
        ctx.stroke();
      }
      // sparkle rays
      ctx.strokeStyle = `rgba(255,224,160,${f * 0.8})`;
      ctx.lineWidth = 2;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * TAU + 0.3;
        const r1 = 18 + t * 80;
        const r2 = r1 + (1 - t) * 4 + 10;
        ctx.beginPath();
        ctx.moveTo(sx + Math.cos(a) * r1, sy + Math.sin(a) * r1);
        ctx.lineTo(sx + Math.cos(a) * r2, sy + Math.sin(a) * r2);
        ctx.stroke();
      }
      ctx.restore();
    }
    void theme;
  }

  private drawConfetti(ctx: CanvasRenderingContext2D) {
    const game = this.game;
    if (game.celebrateT <= 0 || game.targetIndex < game.missions.length) return;
    const tAll = game.celebrateT;
    const w = this.vw, h = this.vh;
    ctx.save();
    for (const c of this.confetti) {
      const t = tAll - c.delay;
      if (t <= 0) continue;
      const x = c.x0 * w + c.vx * t + Math.sin(t * 3 + c.phase) * 26;
      const y = c.y0 * h + c.vy * t + 0.5 * 310 * t * t;
      if (y > h + 24) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(c.rot + c.vr * t);
      ctx.fillStyle = c.color;
      if (c.shape === 0) ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      else if (c.shape === 1) {
        ctx.beginPath();
        ctx.arc(0, 0, c.h * 0.7, 0, TAU);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(0, -c.h); ctx.lineTo(c.w / 2, c.h); ctx.lineTo(-c.w / 2, c.h); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  /* ------------------------------ Minimap ------------------------------ */

  private drawMinimap(theme: Theme, _isDay: boolean) {
    const ctx = this.mctx;
    if (!ctx || !this.minimap) return;
    const cssSize = 150;
    const S = cssSize;
    const dpr = this.minimapDpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2 - 1, 0, TAU);
    ctx.clip();
    ctx.fillStyle = theme.mmBg;
    ctx.fillRect(0, 0, S, S);

    const game = this.game;
    const car = game.car;
    const world = game.world;
    const scale = 0.36; // px per metre
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(this.camRot);
    ctx.scale(scale, scale);
    ctx.translate(-car.x, -car.y);
    const range = (S / 2) / scale + 50;

    // water & parks
    for (const a of world.areas) {
      if (a.kind !== 8 && a.kind !== 2 && a.kind !== 0 && a.kind !== 3 && a.kind !== 1) continue;
      if (Math.hypot(clamp(car.x, a.minX, a.maxX) - car.x, clamp(car.y, a.minY, a.maxY) - car.y) > range) continue;
      ctx.fillStyle = a.kind === 8 ? theme.area[8] : theme.area[a.kind];
      ctx.globalAlpha = 0.85;
      ctx.fill(a.path);
    }
    ctx.globalAlpha = 1;
    // roads
    for (const r of world.roads) {
      if (Math.hypot(clamp(car.x, r.minX, r.maxX) - car.x, clamp(car.y, r.minY, r.maxY) - car.y) > range) continue;
      ctx.strokeStyle = r.cls <= 2 ? (theme.day ? 'rgba(120,90,52,0.75)' : 'rgba(190,205,235,0.65)') : theme.day ? 'rgba(120,104,82,0.42)' : 'rgba(150,175,215,0.34)';
      ctx.lineWidth = Math.max(r.cls <= 2 ? 6 : 3.5, r.width * 0.55);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(r.path);
    }
    // route
    if (game.route && !game.finishing && game.legPause <= 0) {
      const pts = game.route.pts;
      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
      ctx.strokeStyle = theme.day ? 'rgba(255,250,240,0.95)' : 'rgba(8,14,24,0.9)';
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.strokeStyle = theme.routeCore;
      ctx.lineWidth = 5;
      ctx.stroke();
    }
    // landmarks
    for (const lm of world.landmarks) {
      const isTarget = lm === game.currentTarget() && game.legPause <= 0 && !game.finishing;
      ctx.fillStyle = isTarget ? theme.beacon : theme.day ? '#1B2A24' : '#F2ECDF';
      ctx.beginPath(); ctx.arc(lm.roadX, lm.roadY, isTarget ? 8 : 5.5, 0, TAU); ctx.fill();
    }
    ctx.restore();

    // car arrow
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.fillStyle = '#FFF8EE';
    ctx.strokeStyle = 'rgba(15,20,25,0.75)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, -8.5); ctx.lineTo(6, 6.5); ctx.lineTo(0, 3.2); ctx.lineTo(-6, 6.5); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();

    // north marker
    const nx = S / 2 + Math.sin(this.camRot) * 61;
    const ny = S / 2 - Math.cos(this.camRot) * 61;
    ctx.fillStyle = theme.day ? 'rgba(27,42,36,0.85)' : 'rgba(242,236,223,0.9)';
    ctx.font = `700 9px ${LABEL_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny);
    ctx.restore();
  }
}

/* ============================== Helpers ============================== */

function flatBBox(pts: number[]): WaterBBox {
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

function pointInPolyRender(x: number, y: number, pts: number[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function pointAtFraction(pts: number[], frac: number): { x: number; y: number; angle: number } | null {
  let total = 0;
  for (let i = 2; i < pts.length; i += 2) total += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  if (total < 0.01) return null;
  let target = clamp(frac, 0, 1) * total, acc = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const x1 = pts[i], y1 = pts[i + 1], x2 = pts[i + 2], y2 = pts[i + 3];
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 0.001) continue;
    if (acc + len >= target) {
      const t = (target - acc) / len;
      return { x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t, angle: Math.atan2(y2 - y1, x2 - x1) };
    }
    acc += len;
  }
  const n = pts.length;
  return { x: pts[n - 2], y: pts[n - 1], angle: Math.atan2(pts[n - 1] - pts[n - 3], pts[n - 2] - pts[n - 4]) };
}

function sampleAlong(pts: number[], spacing: number, offset: number): { x: number; y: number; angle: number }[] {
  const out: { x: number; y: number; angle: number }[] = [];
  let acc = 0, next = offset;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const x1 = pts[i], y1 = pts[i + 1], x2 = pts[i + 2], y2 = pts[i + 3];
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 0.001) continue;
    while (next <= acc + len) {
      const t = (next - acc) / len;
      out.push({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t, angle: Math.atan2(y2 - y1, x2 - x1) });
      next += spacing;
    }
    acc += len;
  }
  return out;
}

function drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.fill();
}

function drawStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, outer: number, inner: number, points: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}


