import type { PropKit, Station, SideSpot, Geo, FB, RGB, Col, V3, SignDesign } from './streetFurniture';
import type { CityWorld, Road } from './world';
import { PointGrid } from './pointGrid';

/* ================================================================
 *  WorldDrive — street furniture, part 2
 *
 *  The dense, "everything that stands on the pavement" layer:
 *  regulatory signage at junctions, kerb-side filler props (meters,
 *  bins, bollards, cabinets, bike racks, postboxes, bus stops…),
 *  facade scaffolds, overhead utilities and flat ground decals
 *  (manholes, gully grates, tree grates, tactile paving, road text).
 *
 *  Everything is emitted into the shared merged buckets owned by
 *  streetFurniture.ts, so the whole layer still costs a handful of
 *  draw calls. No runtime import from streetFurniture.ts: the toolkit
 *  arrives through the `PropKit` object (types only are imported).
 * ================================================================ */

const TAU = Math.PI * 2;

interface Ctx {
  kit: PropKit;
  cityId: string;
  world: CityWorld;
  g: Geo;
  occ: PropKit['occ'];
  rnd: () => number;
  Y: number;
  C: PropKit['C'];
  tint: PropKit['tint'];
  leftHand: boolean;
  /** Sign cells, created on demand. */
  cells: Map<string, SignDef>;
}

interface SignDef { cell: number; w: number; h: number; }

type Art = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

/* ================================================================ Sign artwork ================================================================ */

const FONT = '"Arial Narrow", "Helvetica Neue", Arial, "Segoe UI", sans-serif';
const FONT_JP = '"Yu Gothic", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Meiryo", "MS Gothic", sans-serif';

function poly(ctx: CanvasRenderingContext2D, pts: [number, number][]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

/** Regular n-gon inscribed in the cell, optionally rotated (radians) and inset. */
function ngon(ctx: CanvasRenderingContext2D, w: number, h: number, n: number, rot: number, inset: number): void {
  const cx = w / 2, cy = h / 2, r = Math.min(w, h) / 2 - inset;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * TAU;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  poly(ctx, pts);
}

function disc(ctx: CanvasRenderingContext2D, w: number, h: number, inset: number): void {
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, Math.min(w, h) / 2 - inset, 0, TAU);
}

/** Plate with a soft top highlight so painted metal does not look like a flat sticker. */
function plate(ctx: CanvasRenderingContext2D, w: number, h: number, fill: string, stroke: string, lw: number): void {
  ctx.fillStyle = fill; ctx.fill();
  if (lw > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(255,255,255,0.13)'); g.addColorStop(0.5, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fill();
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, col: string, weight = 800, jp = false, maxW = 0): void {
  ctx.font = `${weight} ${px}px ${jp ? FONT_JP : FONT}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = col;
  if (maxW > 0) {
    const tw = ctx.measureText(text).width;
    if (tw > maxW) { ctx.save(); ctx.translate(x, y); ctx.scale(maxW / tw, 1); ctx.fillText(text, 0, 0); ctx.restore(); return; }
  }
  ctx.fillText(text, x, y);
}

/** Walking figure pictogram (pedestrian crossing / walk lamp). */
function walker(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, col: string): void {
  ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.arc(cx + s * 0.06, cy - s * 0.62, s * 0.15, 0, TAU); ctx.fill();
  ctx.lineWidth = s * 0.19;
  ctx.beginPath(); ctx.moveTo(cx + s * 0.02, cy - s * 0.42); ctx.lineTo(cx - s * 0.02, cy + s * 0.1); ctx.stroke(); // torso
  ctx.lineWidth = s * 0.15;
  ctx.beginPath(); ctx.moveTo(cx - s * 0.02, cy + s * 0.1); ctx.lineTo(cx + s * 0.24, cy + s * 0.62); ctx.stroke();  // front leg
  ctx.beginPath(); ctx.moveTo(cx - s * 0.02, cy + s * 0.1); ctx.lineTo(cx - s * 0.26, cy + s * 0.6); ctx.stroke();  // back leg
  ctx.lineWidth = s * 0.12;
  ctx.beginPath(); ctx.moveTo(cx + s * 0.02, cy - s * 0.34); ctx.lineTo(cx + s * 0.3, cy - s * 0.06); ctx.stroke();  // front arm
  ctx.beginPath(); ctx.moveTo(cx + s * 0.02, cy - s * 0.34); ctx.lineTo(cx - s * 0.28, cy - s * 0.12); ctx.stroke(); // back arm
}

/** Arrow shaft + head, from (x0,y0) to (x1,y1). */
function arrow(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, lw: number, col: string, head = 2.4): void {
  const a = Math.atan2(y1 - y0, x1 - x0);
  ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = lw; ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - Math.cos(a) * lw * head * 0.7, y1 - Math.sin(a) * lw * head * 0.7); ctx.stroke();
  const hl = lw * head;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - Math.cos(a - 0.5) * hl, y1 - Math.sin(a - 0.5) * hl);
  ctx.lineTo(x1 - Math.cos(a + 0.5) * hl, y1 - Math.sin(a + 0.5) * hl);
  ctx.closePath(); ctx.fill();
}

const art = {
  stop(text: string, jp = false): Art {
    return (c, w, h) => {
      if (jp) {
        // Japanese stop sign: inverted red triangle with white border.
        const p: [number, number][] = [[w * 0.03, h * 0.1], [w * 0.97, h * 0.1], [w * 0.5, h * 0.96]];
        poly(c, p); plate(c, w, h, '#f4f4f0', '#f4f4f0', 0);
        const q: [number, number][] = [[w * 0.14, h * 0.16], [w * 0.86, h * 0.16], [w * 0.5, h * 0.82]];
        poly(c, q); plate(c, w, h, '#c8201c', '#c8201c', 0);
        label(c, text, w / 2, h * 0.33, h * 0.19, '#ffffff', 800, true);
        return;
      }
      ngon(c, w, h, 8, Math.PI / 8, 1.5); plate(c, w, h, '#f4f4f0', '#f4f4f0', 0);
      ngon(c, w, h, 8, Math.PI / 8, w * 0.065); plate(c, w, h, '#b81e1b', '#b81e1b', 0);
      label(c, text, w / 2, h * 0.52, h * 0.3, '#ffffff', 800, false, w * 0.7);
    };
  },
  noEntry(): Art {
    return (c, w, h) => {
      disc(c, w, h, 1.5); plate(c, w, h, '#f4f4f0', '#f4f4f0', 0);
      disc(c, w, h, w * 0.06); plate(c, w, h, '#c2201d', '#c2201d', 0);
      c.fillStyle = '#f6f6f2';
      c.fillRect(w * 0.2, h * 0.415, w * 0.6, h * 0.17);
    };
  },
  /** Round prohibition sign: white plate, red ring, optional black pictogram and red slash. */
  prohibit(draw?: (c: CanvasRenderingContext2D, w: number, h: number) => void, cross = false, blue = false): Art {
    return (c, w, h) => {
      disc(c, w, h, 1.5); plate(c, w, h, '#f4f4f0', '#f4f4f0', 0);
      disc(c, w, h, w * 0.055); plate(c, w, h, blue ? '#1f4f9c' : '#f6f6f2', '#f6f6f2', 0);
      if (draw) draw(c, w, h);
      const r = Math.min(w, h) / 2 - w * 0.02;
      c.strokeStyle = '#c2201d'; c.lineWidth = w * 0.105;
      disc(c, w, h, w * 0.075); c.stroke();
      if (cross) {
        c.lineWidth = w * 0.085; c.lineCap = 'butt';
        const d = r * 0.66;
        c.beginPath(); c.moveTo(w / 2 - d, h / 2 - d); c.lineTo(w / 2 + d, h / 2 + d); c.stroke();
        c.beginPath(); c.moveTo(w / 2 + d, h / 2 - d); c.lineTo(w / 2 - d, h / 2 + d); c.stroke();
      } else {
        c.lineWidth = w * 0.095; c.lineCap = 'butt';
        const d = r * 0.7;
        c.beginPath(); c.moveTo(w / 2 - d, h / 2 + d); c.lineTo(w / 2 + d, h / 2 - d); c.stroke();
      }
    };
  },
  speed(n: string): Art {
    return (c, w, h) => {
      disc(c, w, h, 1.5); plate(c, w, h, '#f4f4f0', '#f4f4f0', 0);
      disc(c, w, h, w * 0.07); plate(c, w, h, '#f7f7f3', '#f7f7f3', 0);
      c.strokeStyle = '#c2201d'; c.lineWidth = w * 0.11;
      disc(c, w, h, w * 0.1); c.stroke();
      label(c, n, w / 2, h * 0.53, h * (n.length > 2 ? 0.3 : 0.4), '#16181a', 800, false, w * 0.56);
    };
  },
  /** US-style rectangular regulatory plate with a black frame and stacked lines. */
  plate(lines: string[], bg = '#f4f4f0', fg = '#16181a', border = '#16181a', red = false): Art {
    return (c, w, h) => {
      const pad = 3;
      c.fillStyle = bg; c.fillRect(0, 0, w, h);
      c.strokeStyle = border; c.lineWidth = 4;
      c.beginPath(); c.roundRect(pad, pad, w - pad * 2, h - pad * 2, 6); c.stroke();
      const n = lines.length;
      const lh = (h - 14) / n;
      for (let i = 0; i < n; i++) {
        const px = Math.min(lh * 0.78, (w - 16) / Math.max(4, lines[i].length) * 1.55);
        label(c, lines[i], w / 2, 7 + lh * (i + 0.5), px, red ? '#c2201d' : fg, 800, /[\u3000-\u9fff]/.test(lines[i]), w - 16);
      }
    };
  },
  /** US speed limit: two small words over a large number. */
  limit(mph: string): Art {
    return (c, w, h) => {
      c.fillStyle = '#f4f4f0'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#16181a'; c.lineWidth = 3;
      c.beginPath(); c.roundRect(4, 4, w - 8, h - 8, 6); c.stroke();
      label(c, 'SPEED', w / 2, h * 0.17, h * 0.17, '#16181a', 700, false, w - 18);
      label(c, 'LIMIT', w / 2, h * 0.34, h * 0.17, '#16181a', 700, false, w - 18);
      label(c, mph, w / 2, h * 0.69, h * 0.5, '#16181a', 800, false, w - 16);
    };
  },
  oneWay(): Art {
    return (c, w, h) => {
      c.fillStyle = '#15171a'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#f4f4f0'; c.lineWidth = 3;
      c.beginPath(); c.roundRect(3, 3, w - 6, h - 6, 5); c.stroke();
      arrow(c, w * 0.1, h * 0.5, w * 0.92, h * 0.5, h * 0.2, '#f4f4f0', 2.1);
      label(c, 'ONE WAY', w * 0.46, h * 0.5, h * 0.3, '#15171a', 900, false, w * 0.5);
    };
  },
  /** Blue square with a white arrow (EU one-way / direction). */
  blueArrow(dir: 1 | -1): Art {
    return (c, w, h) => {
      c.fillStyle = '#1c4c96'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#f4f4f0'; c.lineWidth = 4;
      c.beginPath(); c.roundRect(3, 3, w - 6, h - 6, 6); c.stroke();
      if (dir > 0) arrow(c, w * 0.2, h * 0.5, w * 0.8, h * 0.5, h * 0.14, '#f4f4f0', 2.2);
      else arrow(c, w * 0.8, h * 0.5, w * 0.2, h * 0.5, h * 0.14, '#f4f4f0', 2.2);
    };
  },
  parking(): Art {
    return (c, w, h) => {
      c.fillStyle = '#1c4c96'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#f4f4f0'; c.lineWidth = 4;
      c.beginPath(); c.roundRect(3, 3, w - 6, h - 6, 6); c.stroke();
      label(c, 'P', w / 2, h * 0.54, h * 0.68, '#f4f4f0', 800);
    };
  },
  pedCrossing(us = false): Art {
    return (c, w, h) => {
      if (us) {
        // Yellow diamond with a black walking figure.
        const pts: [number, number][] = [[w / 2, 2], [w - 2, h / 2], [w / 2, h - 2], [2, h / 2]];
        poly(c, pts); plate(c, w, h, '#f0b81c', '#16181a', 4);
        walker(c, w / 2, h * 0.56, h * 0.36, '#16181a');
        return;
      }
      c.fillStyle = '#1c4c96'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#f4f4f0'; c.lineWidth = 4;
      c.beginPath(); c.roundRect(3, 3, w - 6, h - 6, 6); c.stroke();
      poly(c, [[w * 0.5, h * 0.1], [w * 0.9, h * 0.86], [w * 0.1, h * 0.86]]);
      c.fillStyle = '#f4f4f0'; c.fill();
      walker(c, w * 0.5, h * 0.62, h * 0.3, '#16181a');
    };
  },
  giveWay(): Art {
    return (c, w, h) => {
      poly(c, [[w * 0.02, h * 0.12], [w * 0.98, h * 0.12], [w * 0.5, h * 0.97]]);
      plate(c, w, h, '#c2201d', '#c2201d', 0);
      poly(c, [[w * 0.2, h * 0.2], [w * 0.8, h * 0.2], [w * 0.5, h * 0.74]]);
      plate(c, w, h, '#f6f6f2', '#f6f6f2', 0);
    };
  },
  busLane(): Art {
    return (c, w, h) => {
      c.fillStyle = '#1c4c96'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#f4f4f0'; c.lineWidth = 4;
      c.beginPath(); c.roundRect(3, 3, w - 6, h - 6, 6); c.stroke();
      label(c, 'BUS', w / 2, h * 0.34, h * 0.36, '#f4f4f0', 800);
      label(c, 'LANE', w / 2, h * 0.7, h * 0.28, '#f4f4f0', 800);
    };
  },
  /** Newspaper front page for vending boxes. */
  news(seed: number): Art {
    return (c, w, h) => {
      c.fillStyle = '#e9e5d8'; c.fillRect(0, 0, w, h);
      const mast = ['#1c2f4f', '#8f1d1d', '#1f1f22', '#1d5a3c'][seed % 4];
      c.fillStyle = mast; c.fillRect(0, 0, w, h * 0.22);
      label(c, ['DAILY POST', 'THE HERALD', 'CITY NEWS', 'MORNING SUN'][seed % 4], w / 2, h * 0.115, h * 0.15, '#f4f1e6', 800, false, w * 0.86);
      c.fillStyle = '#2b2e33'; c.fillRect(w * 0.06, h * 0.27, w * 0.88, h * 0.09);
      c.fillStyle = ['#5a7fa8', '#b06a4a', '#6d8f6a', '#8a7fa8'][(seed >> 1) % 4];
      c.fillRect(w * 0.06, h * 0.4, w * 0.42, h * 0.34);
      c.fillStyle = '#7d7f84';
      for (let i = 0; i < 6; i++) c.fillRect(w * 0.52, h * (0.42 + i * 0.055), w * (0.42 - (i % 3) * 0.08), h * 0.028);
      c.fillStyle = '#8a8c90';
      for (let i = 0; i < 3; i++) c.fillRect(w * 0.06, h * (0.78 + i * 0.06), w * (0.88 - i * 0.12), h * 0.028);
    };
  },
  /** Timetable / information panel. */
  timetable(accent: string): Art {
    return (c, w, h) => {
      c.fillStyle = '#f1efe7'; c.fillRect(0, 0, w, h);
      c.fillStyle = accent; c.fillRect(0, 0, w, h * 0.2);
      c.fillStyle = '#f4f4f0'; c.fillRect(w * 0.08, h * 0.06, w * 0.5, h * 0.08);
      c.fillStyle = '#8f9296';
      for (let i = 0; i < 9; i++) c.fillRect(w * 0.08, h * (0.28 + i * 0.075), w * (i % 3 === 2 ? 0.5 : 0.84), h * 0.03);
      c.fillStyle = accent; c.fillRect(w * 0.08, h * 0.92, w * 0.3, h * 0.04);
    };
  },
  /** Cast-iron manhole cover (round) or gully grate (square), transparent outside the outline. */
  manhole(ring: string, face: string, grate = false): Art {
    return (c, w, h) => {
      if (grate) {
        c.fillStyle = ring; c.fillRect(0, 0, w, h);
        c.fillStyle = face; c.fillRect(w * 0.06, h * 0.08, w * 0.88, h * 0.84);
        c.fillStyle = '#0d0e0f';
        for (let i = 0; i < 6; i++) c.fillRect(w * (0.12 + i * 0.135), h * 0.14, w * 0.085, h * 0.72);
        c.strokeStyle = ring; c.lineWidth = 3; c.strokeRect(1.5, 1.5, w - 3, h - 3);
        return;
      }
      disc(c, w, h, 1); plate(c, w, h, ring, ring, 0);
      disc(c, w, h, w * 0.07); plate(c, w, h, face, face, 0);
      c.strokeStyle = ring; c.lineWidth = w * 0.028;
      disc(c, w, h, w * 0.19); c.stroke();
      c.lineWidth = w * 0.018;
      for (let i = -3; i <= 3; i++) {
        const off = i * w * 0.1;
        const hw = Math.sqrt(Math.max(0, (w * 0.38) ** 2 - off * off));
        c.beginPath(); c.moveTo(w / 2 - hw, h / 2 + off); c.lineTo(w / 2 + hw, h / 2 + off); c.stroke();
      }
      c.fillStyle = ring;
      c.beginPath(); c.arc(w / 2, h / 2, w * 0.06, 0, TAU); c.fill();
    };
  },
  /** Square cast-iron tree grate with a round opening. */
  treeGrate(iron: string, hole: string): Art {
    return (c, w, h) => {
      c.fillStyle = iron; c.fillRect(0, 0, w, h);
      c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 2;
      for (let i = 1; i < 8; i++) {
        c.beginPath(); c.moveTo(i * w / 8, 0); c.lineTo(i * w / 8, h); c.stroke();
        c.beginPath(); c.moveTo(0, i * h / 8); c.lineTo(w, i * h / 8); c.stroke();
      }
      c.strokeStyle = 'rgba(255,255,255,0.12)'; c.lineWidth = 3; c.strokeRect(2, 2, w - 4, h - 4);
      c.fillStyle = hole;
      c.beginPath(); c.arc(w / 2, h / 2, w * 0.2, 0, TAU); c.fill();
    };
  },
  /** Tactile paving (blister or corduroy) — flat decal on the pavement. */
  tactile(base: string, dot: string): Art {
    return (c, w, h) => {
      c.fillStyle = base; c.fillRect(0, 0, w, h);
      c.fillStyle = dot;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) {
        c.beginPath(); c.arc(w * (0.0625 + x * 0.125), h * (0.125 + y * 0.25), w * 0.036, 0, TAU); c.fill();
      }
      c.strokeStyle = 'rgba(0,0,0,0.22)'; c.lineWidth = 2; c.strokeRect(1, 1, w - 2, h - 2);
    };
  },
  /** Road-surface lettering (elongated, as painted on asphalt). */
  roadText(text: string, col: string, jp = false): Art {
    return (c, w, h) => {
      c.clearRect(0, 0, w, h);
      label(c, text, w / 2, h * 0.52, h * 0.82, col, 900, jp, w * 0.94);
    };
  },
  /** Vertical nobori / banner flag. */
  banner(text: string, bg: string, fg: string, jp = true): Art {
    return (c, w, h) => {
      c.fillStyle = bg; c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(0, 0, w, h * 0.06);
      if (!jp) {
        // A rotated word keeps long names intact on the narrow cloth.
        c.save();
        c.translate(w / 2, h / 2);
        c.rotate(-Math.PI / 2);
        label(c, text, 0, 0, w * 0.72, fg, 800, false, h * 0.89);
        c.restore();
        return;
      }
      const chars = Array.from(text);
      const n = chars.length;
      for (let i = 0; i < n; i++) {
        label(c, chars[i], w / 2, h * (0.12 + (i + 0.5) * (0.84 / n)), Math.min(w * 0.8, (h * 0.84 / n) * 0.92), fg, 800, jp);
      }
    };
  },
  /** Simple advertising panel for shelters / kiosks. */
  advert(seed: number): Art {
    return (c, w, h) => {
      const pal = [['#1f4e79', '#f2c14e'], ['#8f2a2a', '#f4efe2'], ['#1f6b55', '#f4efe2'], ['#3b2f5c', '#f0b23a']][seed % 4];
      const g = c.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, pal[0]); g.addColorStop(1, '#14161a');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      c.fillStyle = pal[1];
      c.beginPath(); c.arc(w * 0.72, h * 0.4, h * 0.28, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.9)';
      c.fillRect(w * 0.08, h * 0.2, w * 0.42, h * 0.09);
      c.fillRect(w * 0.08, h * 0.34, w * 0.3, h * 0.06);
      c.fillStyle = pal[1];
      c.fillRect(w * 0.08, h * 0.62, w * 0.5, h * 0.12);
      c.strokeStyle = '#f4f4f0'; c.lineWidth = 4; c.strokeRect(2, 2, w - 4, h - 4);
    };
  },
  /** Flat grey panel with a coloured header (utility cabinet doors, ticket machines…). */
  panel(head: string, body: string, lines = 2): Art {
    return (c, w, h) => {
      c.fillStyle = body; c.fillRect(0, 0, w, h);
      c.fillStyle = head; c.fillRect(0, 0, w, h * 0.24);
      c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 2;
      c.strokeRect(1, 1, w - 2, h - 2);
      c.beginPath(); c.moveTo(w / 2, h * 0.24); c.lineTo(w / 2, h); c.stroke();
      c.fillStyle = 'rgba(0,0,0,0.28)';
      for (let i = 0; i < lines; i++) c.fillRect(w * 0.1, h * (0.38 + i * 0.13), w * 0.28, h * 0.05);
      c.fillStyle = 'rgba(255,255,255,0.14)'; c.fillRect(0, 0, w, h * 0.05);
    };
  },
};

/* ================================================================ Sign cell registry ================================================================ */

function addCell(c: Ctx, key: string, w: number, h: number, cw: number, ch: number, d: Partial<SignDesign> & { art: Art }): SignDef {
  const cell = c.kit.atlas.add(`${c.cityId}|${key}`, { text: '', bg: '#f4f4f0', fg: '#16181a', cw, ch, ...d });
  const def: SignDef = { cell, w, h };
  c.cells.set(key, def);
  return def;
}

/** Register (once) every sign face the current city needs; unknown keys return null. */
function signCell(c: Ctx, key: string): SignDef | null {
  const hit = c.cells.get(key);
  if (hit) return hit.cell >= 0 ? hit : null;
  const A = c.kit.atlas;
  const id = c.cityId;
  const jp = id === 'tokyo';
  const us = id === 'new-york' || id === 'florida';
  const square = (k: string, size: number, a: Art) => addCell(c, k, size, size, 128, 128, { art: a });
  const wide = (k: string, w: number, h: number, a: Art, cw = 128, ch = 64) => addCell(c, k, w, h, cw, ch, { art: a });

  // Stop / give-way / priority
  if (key === 'stop') return jp ? square(key, 0.75, art.stop('止まれ', true)) : square(key, id === 'rio' ? 0.75 : 0.75, art.stop(id === 'rio' ? 'PARE' : 'STOP'));
  if (key === 'giveway') return square(key, 0.7, art.giveWay());
  if (key === 'noentry') return square(key, 0.6, art.noEntry());
  if (key === 'oneway') return us || id === 'rio' || id === 'cape-town' || id === 'reykjavik' || id === 'sydney'
    ? wide(key, 0.9, 0.3, art.oneWay()) : square(key, 0.6, art.blueArrow(1));
  if (key.startsWith('limit')) return wide(key, 0.61, 0.76, art.limit(key.slice(5)), 104, 128);
  if (key === 'speed30') return us || id === 'rio' || id === 'cape-town'
    ? wide(key, 0.45, 0.6, art.plate(['SPEED', 'LIMIT', us ? '25' : id === 'rio' ? '40' : '60'], '#f4f4f0', '#16181a', '#16181a'), 96, 128)
    : square(key, 0.6, art.speed(id === 'tokyo' ? '30' : id === 'singapore' ? '50' : '30'));
  if (key === 'speed50') return us || id === 'rio' || id === 'cape-town'
    ? wide(key, 0.45, 0.6, art.plate(['SPEED', 'LIMIT', us ? '35' : '60'], '#f4f4f0', '#16181a', '#16181a'), 96, 128)
    : square(key, 0.6, art.speed(id === 'cape-town' ? '80' : '50'));
  if (key === 'noparking') return us || id === 'rio' || id === 'cape-town' || id === 'reykjavik'
    ? wide(key, 0.45, 0.6, art.plate(['NO', 'PARKING', 'ANYTIME'], '#f4f4f0', '#16181a', '#c2201d', true), 96, 128)
    : square(key, 0.6, art.prohibit(undefined, false, true));
  if (key === 'nostopping') return us || id === 'rio' || id === 'cape-town'
    ? wide(key, 0.45, 0.6, art.plate(['NO', 'STOPPING', 'ANYTIME'], '#f4f4f0', '#16181a', '#c2201d', true), 96, 128)
    : square(key, 0.6, art.prohibit(undefined, true, true));
  if (key === 'noleft') return square(key, 0.6, art.prohibit((cx, w, h) => arrow(cx, w * 0.74, h * 0.5, w * 0.24, h * 0.5, w * 0.1, '#16181a', 2.2)));
  if (key === 'noright') return square(key, 0.6, art.prohibit((cx, w, h) => arrow(cx, w * 0.26, h * 0.5, w * 0.76, h * 0.5, w * 0.1, '#16181a', 2.2)));
  if (key === 'ped') return square(key, us || id === 'rio' ? 0.75 : 0.6, art.pedCrossing(us || id === 'rio'));
  if (key === 'parking') return square(key, 0.6, art.parking());
  if (key === 'buslane') return square(key, 0.6, art.busLane());

  // Text plates
  const plates: Record<string, string[][]> = {
    'new-york': [['NO', 'STANDING', 'ANYTIME'], ['2 HR', 'PARKING', '9AM–7PM'], ['COMMERCIAL', 'VEHICLES', 'ONLY'], ['SPEED', 'LIMIT', '25'], ['BUS', 'STOP'], ['NO', 'PARKING', 'SNOW', 'ROUTE']],
    florida: [['2 HR', 'PARKING', '8AM–5PM'], ['NO', 'PARKING', 'ANYTIME'], ['ADOPT', 'A ROAD'], ['BUS', 'STOP'], ['TOW', 'AWAY', 'ZONE'], ['KEEP', 'RIGHT']],
    paris: [['STATIONNEMENT', 'PAYANT'], ['ARRÊT', 'INTERDIT'], ['LIMITÉ', '30'], ['LIVRAISONS', 'UNIQUEMENT'], ['ARRÊT', 'DE BUS'], ['CIRCULATION', 'À SENS UNIQUE']],
    london: [['No', 'waiting', 'at any time'], ['Loading', 'only'], ['Bus', 'lane'], ['No', 'stopping', 'at any time'], ['BUS', 'STOP'], ['Give', 'way']],
    tokyo: [['駐車禁止'], ['止まれ'], ['スクール', 'ゾーン'], ['バス', '停留所'], ['一方通行'], ['自転車', '駐輪場']],
    sydney: [['2P', 'PARKING'], ['NO', 'STOPPING'], ['1P', 'TICKET'], ['BUS', 'STOP'], ['NO', 'LEFT', 'TURN']],
    rio: [['PROIBIDO', 'ESTACIONAR'], ['PARE'], ['ÔNIBUS', 'PONTO'], ['ÁREA', 'ESCOLAR'], ['TÁXI'], ['CARGA', 'E', 'DESCARGA']],
    reykjavik: [['BANNISTÖÐUR', 'BANN'], ['STOP'], ['STRÆTÓ', 'STÖÐ'], ['30'], ['EINSTEFNA']],
    'cape-town': [['NO', 'PARKING'], ['STOP'], ['BUS', 'STOP'], ['TAXI', 'RANK'], ['NO', 'STOPPING']],
    rome: [['DIVIETO', 'DI', 'SOSTA'], ['ZTL'], ['PARCHEGGIO', 'A', 'PAGAMENTO'], ['FERMATA', 'AUTOBUS'], ['SOSTA', 'A', 'TEMPO']],
    singapore: [['NO', 'STOPPING'], ['PARKING', 'COUPON'], ['BUS', 'STOP'], ['SPEED', 'LIMIT', '50'], ['NO', 'PARKING']],
    generic: [['NO', 'PARKING'], ['STOP'], ['BUS', 'STOP'], ['30'], ['ONE WAY']],
  };
  const set = plates[id] || plates.generic;
  for (let i = 0; i < set.length; i++) {
    if (key === `plate${i}`) {
      const lines = set[i];
      const tall = lines.length >= 3;
      const w = tall ? 0.45 : 0.62, h = tall ? 0.6 : lines.length === 1 ? 0.3 : 0.45;
      return wide(key, w, h, art.plate(lines, '#f4f4f0', '#16181a', '#16181a'), tall ? 96 : 128, tall ? 128 : lines.length === 1 ? 48 : 96);
    }
  }

  // Localised street furniture faces
  const busStopText: Record<string, [string, string, string]> = {
    'new-york': ['BUS STOP', '#1b4f9c', '#ffffff'], paris: ['ARRÊT DE BUS', '#1d4f91', '#ffffff'], london: ['BUS STOP', '#c21f24', '#ffffff'],
    tokyo: ['バス停留所', '#1b5fa8', '#ffffff'], sydney: ['BUS STOP', '#1b4f9c', '#ffffff'], rio: ['PONTO DE ÔNIBUS', '#1b5fa8', '#ffffff'],
    reykjavik: ['STRÆTÓ', '#1b4f9c', '#ffffff'], 'cape-town': ['BUS STOP', '#1b4f9c', '#ffffff'], rome: ['FERMATA', '#b3261e', '#ffffff'],
    singapore: ['BUS STOP', '#1b5fa8', '#ffffff'], generic: ['BUS STOP', '#1b4f9c', '#ffffff'],
  };
  if (key === 'busstop') {
    const [t, bg, fg] = busStopText[id] || busStopText.generic;
    return wide(key, 0.56, 0.34, art.plate([t], bg, fg, '#ffffff'), 128, 80);
  }
  if (key === 'timetable') return wide(key, 0.3, 0.42, art.timetable(busStopText[id]?.[1] || '#1b4f9c'), 96, 128);
  if (key === 'news0' || key === 'news1' || key === 'news2') return wide(key, 0.36, 0.46, art.news(+key.slice(4) * 3 + id.length), 96, 128);
  if (key === 'advert0' || key === 'advert1') return wide(key, 0.9, 1.2, art.advert(+key.slice(6) + id.length), 96, 128);
  if (key === 'panel0') return wide(key, 0.5, 0.62, art.panel('#3d5a80', '#9aa0a4'), 128, 128);
  if (key === 'panel1') return wide(key, 0.5, 0.62, art.panel('#2e6b4f', '#a9aca6'), 128, 128);
  if (key === 'pay') return wide(key, 0.3, 0.44, art.panel('#1b4f9c', '#d9d7cf', 3), 96, 128);
  if (key === 'manhole') return addCell(c, key, 0.8, 0.8, 128, 128, { art: art.manhole('#33363a', '#4a4d51') });
  if (key === 'manhole2') return addCell(c, key, 0.66, 0.66, 128, 128, { art: art.manhole('#2a2c2f', '#3c3f43') });
  if (key === 'gully') return addCell(c, key, 0.6, 0.42, 128, 96, { art: art.manhole('#2b2d30', '#3a3c40', true) });
  if (key === 'treegrate') return addCell(c, key, 1.3, 1.3, 128, 128, { art: art.treeGrate('#34363a', '#2a2622') });
  if (key === 'tactile') return addCell(c, key, 2.0, 0.8, 128, 64, { art: art.tactile(id === 'new-york' || id === 'rio' ? '#c9c2b2' : '#d8b93a', id === 'new-york' || id === 'rio' ? '#a9a294' : '#b39423') });
  if (key === 'tactileRed') return addCell(c, key, 2.0, 0.8, 128, 64, { art: art.tactile('#b3402f', '#8f2f22') });
  if (key === 'roadtext') {
    const t = id === 'tokyo' ? '止まれ' : id === 'paris' ? 'STOP' : id === 'rio' ? 'PARE' : id === 'london' ? 'SLOW' : 'STOP';
    return addCell(c, key, 2.2, 3.4, 128, 192, { art: art.roadText(t, '#e8e6de', jp) });
  }
  if (key === 'roadtext2') {
    const t = id === 'tokyo' ? 'バス' : id === 'new-york' ? 'BUS' : id === 'london' ? 'BUS' : 'BUS';
    return addCell(c, key, 2.0, 3.0, 128, 192, { art: art.roadText(t, '#e8e6de', jp) });
  }
  if (key.startsWith('banner')) {
    const words: Record<string, string[]> = {
      tokyo: ['大売出し', 'ラーメン', '営業中', 'カフェ', '居酒屋'], 'new-york': ['SALE', 'OPEN', 'PARKING', 'DINER', 'MARKET'],
      paris: ['SOLDES', 'OUVERT', 'MARCHÉ', 'CAFÉ', 'BOULANGERIE'], london: ['SALE', 'OPEN', 'MARKET', 'CAFE', 'BAKERY'],
      rio: ['PROMOÇÃO', 'ABERTO', 'FEIRA', 'CAFÉ', 'AÇAÍ'], rome: ['SALDI', 'APERTO', 'MERCATO', 'CAFFÈ', 'PIZZA'],
      sydney: ['SALE', 'OPEN', 'MARKET', 'CAFE', 'BAKERY'], singapore: ['SALE', 'OPEN', 'MARKET', 'KOPI', 'BAKERY'],
      reykjavik: ['ÚTSALA', 'OPIÐ', 'MARKAÐUR', 'KAFFI', 'BARI'], 'cape-town': ['SALE', 'OPEN', 'MARKET', 'CAFE', 'BAKERY'],
      generic: ['SALE', 'OPEN', 'MARKET', 'CAFE', 'BAKERY'],
    };
    const list = words[id] || words.generic;
    const i = +key.slice(6) % list.length;
    const bgs = ['#c8261f', '#1d4f91', '#e8b23a', '#1f7a4d', '#f1ede2'];
    const bg = bgs[i % bgs.length];
    return addCell(c, key, 0.45, 1.5, 64, 192, { art: art.banner(list[i], bg, bg === '#f1ede2' || bg === '#e8b23a' ? '#1a1c1f' : '#ffffff', id === 'tokyo') });
  }
  void A;
  return null;
}

/* ================================================================ Small placement helpers ================================================================ */

function claim(c: Ctx, s: SideSpot, r: number): void {
  c.occ.add(s.x, s.z, r);
}

/** Position on the pavement `off` metres behind the kerb at a station, or null when it does not fit. */
function spotAt(c: Ctx, st: Station, off: number, halfW: number, halfD: number, clear = 0.14): SideSpot | null {
  const maxOff = st.sw - 0.26 - halfD;
  if (off > maxOff) off = maxOff;
  // Never let the footprint reach over the kerb of its own road.
  if (off < halfD + 0.18) off = halfD + 0.18;
  if (off > maxOff) return null;
  const x = st.kx - st.nx * off, z = st.kz - st.nz * off;
  if (x * x + z * z > (c.world.contentRadius - 10) ** 2) return null;
  if (!c.occ.free(x, z, Math.max(halfW, halfD), 0.3)) return null;
  if (!c.kit.canPlaceShape(c.world, x, z, st.nx, st.nz, halfW, halfD, clear, st.clear)) return null;
  return { x, z, tx: st.tx, tz: st.tz, nx: st.nx, nz: st.nz, yaw: st.yaw, road: st.road, lateral: off };
}

function count(c: Ctx, label: string): void {
  c.kit.counts[label] = (c.kit.counts[label] || 0) + 1;
}

function record(c: Ctx, label: string, s: { x: number; z: number; yaw: number; road: Road }): void {
  const arr = c.kit.sites[label] || (c.kit.sites[label] = []);
  if (arr.length < 40) arr.push({ x: +s.x.toFixed(1), z: +s.z.toFixed(1), yaw: +s.yaw.toFixed(3), road: s.road.name || '(unnamed)' });
}

/* ================================================================ Prop builders ================================================================ */

/** Slim sign pole carrying one or more regulatory faces; faces local +Z, grey back. */
function signPost(c: Ctx, defs: SignDef[], h: number, poleCol: string, plateCol = '#8f959a', r = 0.032): void {
  const { g } = c;
  g.metal.cyl(poleCol, 0, 0, r, r * 0.85, 0, h, 4, false);
  let y = h - 0.06;
  for (const d of defs) {
    if (d.cell < 0) continue;
    y -= d.h / 2;
    g.metal.box(plateCol, 0, y - d.h / 2, 0.02, d.w, d.h, 0.016);
    g.sign(d.cell, false, 0, y, 0.031, d.w, d.h, 0, 1);
    y -= d.h / 2 + 0.06;
  }
  // pole cap
  g.metal.cyl(poleCol, 0, 0, r * 1.1, r * 0.5, h, 0.03, 4);
}

function simpleBollard(g: Geo, b: FB, col: Col, r: number, h: number, capCol: Col, band?: Col): void {
  b.cyl(col, 0, 0, r * 1.15, r, 0, 0.07, 5);
  b.cyl(col, 0, 0, r, r * 0.92, 0.07, h - 0.07, 5, false);
  if (band) b.cyl(band, 0, 0, r * 1.02, r * 1.0, h * 0.62, h * 0.14, 5, false);
  b.dome(capCol, 0, 0, r * 0.94, h, r * 0.7, 5, 1);
}

/** Single- or double-head parking meter (cheap: ~30 triangles). */
function parkingMeter(c: Ctx, col: string, double: boolean): void {
  const { g } = c;
  g.metal.cyl(col, 0, 0, 0.03, 0.028, 0, 1.12, 4, false);
  g.metal.box(col, 0, 0, 0, 0.11, 0.05, 0.11);
  const heads = double ? [-0.11, 0.11] : [0];
  for (const hx of heads) {
    g.metal.box(col, hx, 1.12, 0, 0.17, 0.32, 0.11);
    g.matte.vquad('#d7dde0', hx, 1.26, 0.057, 0.1, 0.09, 0, 1);
    g.matte.vquad('#e8b23a', hx, 1.17, 0.057, 0.12, 0.03, 0, 1);
  }
  if (double) g.metal.box(col, 0, 1.16, 0, 0.26, 0.05, 0.05);
}

/** Low-poly fire hydrant for the dense filler layer (~60 triangles). */
function lightHydrant(c: Ctx, body: string, cap: string): void {
  const m = c.g.metal;
  m.cyl(body, 0, 0, 0.16, 0.13, 0, 0.1, 6, false);
  m.cyl(body, 0, 0, 0.11, 0.105, 0.1, 0.42, 6, false);
  m.cyl(cap, 0, 0, 0.145, 0.145, 0.5, 0.06, 6, false);
  m.dome(cap, 0, 0, 0.12, 0.56, 0.16, 6, 1);
  m.cylX(body, 0, 0.42, 0, 0.062, 0.4, 5);
  m.box(cap, 0, 0.34, 0.09, 0.14, 0.14, 0.1);
}

/** Pay-and-display ticket machine. */
function payMachine(c: Ctx, body: string, top: string): void {
  const { g } = c;
  const cell = signCell(c, 'pay');
  g.metal.box('#3b4044', 0, 0, 0, 0.4, 0.06, 0.32);
  g.metal.box(body, 0, 0.06, 0, 0.38, 1.28, 0.3);
  g.metal.box(top, 0, 1.34, 0, 0.42, 0.16, 0.34);
  if (cell) g.sign(cell.cell, false, 0, 0.92, 0.153, 0.26, 0.38, 0, 1);
  g.matte.vquad('#101316', 0, 0.34, 0.153, 0.2, 0.12, 0, 1);
  g.glow.vquad(c.C('#7fe0ff', 1.1), 0, 1.06, 0.153, 0.16, 0.1, 0, 1);
}

/** Sheffield-stand bike rack with a few bicycles. */
function bikeRack(c: Ctx, n: number, col: string): void {
  const { g, rnd } = c;
  const base = g.pose();
  const spacing = 0.8;
  const x0 = -((n - 1) * spacing) / 2;
  for (let i = 0; i < n; i++) {
    const x = x0 + i * spacing;
    g.metal.box(col, x - 0.32, 0, 0, 0.04, 0.78, 0.04);
    g.metal.box(col, x + 0.32, 0, 0, 0.04, 0.78, 0.04);
    g.metal.box(col, x, 0.74, 0, 0.68, 0.04, 0.04);
  }
  const bikeCols = ['#c8281e', '#1f4f8f', '#22262b', '#2e7d4f', '#e8b23a', '#d9d6cc', '#7a2f8f'];
  for (let i = 0; i < n; i++) {
    if (rnd() < 0.5) continue;
    const x = x0 + i * spacing + (rnd() - 0.5) * 0.1;
    g.setPose(base.x, base.y, base.z, base.yaw);
    g.sub(x, 0, (rnd() - 0.5) * 0.1, (rnd() - 0.5) * 0.14);
    bicycle(c, bikeCols[Math.floor(rnd() * bikeCols.length)]);
  }
  g.setPose(base.x, base.y, base.z, base.yaw);
}

/** Bicycle standing along local Z (wheels in the YZ plane). */
function bicycle(c: Ctx, frame: string): void {
  const { g } = c;
  const m = g.metal, t = g.matte;
  const R = 0.33;
  for (const wz of [-0.52, 0.52]) {
    // wheel: thin tyre + lighter spoke disc on each face
    m.cylX('#17191b', 0, R, wz, R, 0.03, 6);
    t.disc('#9aa1a7', 0.017, R, wz, R * 0.7, 1, 0, 6);
    t.disc('#9aa1a7', -0.017, R, wz, R * 0.7, -1, 0, 6);
  }
  m.box(frame, 0, R + 0.34, -0.02, 0.035, 0.035, 0.62);          // top tube
  m.box(frame, 0, R + 0.04, 0.02, 0.035, 0.44, 0.035);           // seat tube
  m.box(frame, 0, R + 0.02, -0.3, 0.03, 0.03, 0.42);             // chain stay
  m.box('#2a2d30', 0, R + 0.36, 0.46, 0.03, 0.48, 0.03);         // fork / head tube
  m.box('#2a2d30', 0, R + 0.8, 0.46, 0.42, 0.03, 0.03);          // handlebar
  m.box('#1c1e21', 0, R + 0.5, -0.06, 0.11, 0.05, 0.24);         // saddle
}

/** Newspaper vending box (US style) with a front page behind the window. */
function newsBox(c: Ctx, body: string, n: number): void {
  const { g } = c;
  const cell = signCell(c, `news${n % 3}`);
  g.metal.box('#2a2d30', 0, 0, 0, 0.2, 0.22, 0.2);
  g.metal.box(body, 0, 0.22, 0, 0.44, 0.82, 0.4);
  g.metal.box(c.tint(body, 0.8), 0, 1.04, 0, 0.46, 0.05, 0.42);
  if (cell) g.sign(cell.cell, false, 0, 0.72, 0.203, 0.36, 0.46, 0, 1);
  g.matte.vquad('#12151a', 0, 0.3, 0.203, 0.3, 0.12, 0, 1);
  g.metal.box('#c9ccd0', 0.12, 0.42, 0.215, 0.05, 0.1, 0.02);
}

/** Street utility / electrical cabinet with doors, vents and a sticker or two. */
function cabinet(c: Ctx, body: string, w: number, h: number, d: number, sticker: number): void {
  const { g } = c;
  g.matte.box('#8c8f92', 0, 0, 0, w + 0.06, 0.08, d + 0.06);
  g.metal.box(body, 0, 0.08, 0, w, h, d);
  g.metal.box(c.tint(body, 0.86), 0, 0.08 + h, 0, w + 0.05, 0.04, d + 0.05);
  const z = d / 2 + 0.004;
  g.matte.vquad(c.tint(body, 0.7), 0, 0.14, z, 0.014, h - 0.12, 0, 1);
  g.matte.vquad('#1c1f22', -w * 0.24, h * 0.62, z, w * 0.24, 0.09, 0, 1);
  g.matte.vquad('#1c1f22', w * 0.24, h * 0.62, z, w * 0.24, 0.09, 0, 1);
  if (sticker > 0) {
    g.matte.vquad(['#e8b23a', '#d94f4f', '#3f7fb5', '#f1ede2'][sticker % 4], -w * 0.24, h * 0.3, z, 0.14, 0.16, 0, 1);
  }
}

/** Run of kerb-side bollards. */
function bollardRun(c: Ctx, st: Station, n: number, col: string, capCol: string, band: string | null, r: number, h: number): boolean {
  const { g } = c;
  const spacing = 2.1;
  let made = 0;
  for (let i = 0; i < n; i++) {
    const along = (i - (n - 1) / 2) * spacing;
    const s = spotAt(c, { ...st, kx: st.kx + st.tx * along, kz: st.kz + st.tz * along }, 0.42, 0.16, 0.16, 0.1);
    if (!s) continue;
    g.setPose(s.x, c.Y, s.z, s.yaw);
    simpleBollard(g, g.metal, col, r, h, capCol, band ?? undefined);
    claim(c, s, 0.16);
    made++;
  }
  return made > 0;
}

/** Local-type litter bin. */
function bin(c: Ctx, kind: 'round' | 'box' | 'ring' | 'jp', col: string, lid: string, band?: string): void {
  const { g } = c;
  if (kind === 'round') { c.kit.trashRound(g, col, lid); return; }
  if (kind === 'box') { c.kit.trashBox(g, col, lid, band); return; }
  if (kind === 'ring') {
    // Paris "bagatelle" style: open ring on a post with a clear bag.
    g.metal.cyl('#2c3134', 0, 0, 0.05, 0.04, 0, 0.86, 5, false);
    g.metal.cyl(col, 0, 0, 0.24, 0.26, 0.72, 0.2, 8, false);
    g.metal.cyl(col, 0, 0, 0.26, 0.24, 0.9, 0.03, 8, false);
    g.matte.cyl('#dfe6ea', 0, 0, 0.21, 0.2, 0.5, 0.24, 6, false);
    return;
  }
  // Japanese two-aperture bin
  g.metal.box(col, 0, 0, 0, 0.62, 0.86, 0.42);
  g.metal.box(lid, 0, 0.86, 0, 0.66, 0.06, 0.46);
  g.matte.vquad('#11141a', -0.15, 0.52, 0.213, 0.2, 0.16, 0, 1);
  g.matte.vquad('#11141a', 0.15, 0.52, 0.213, 0.2, 0.16, 0, 1);
  if (band) g.matte.vquad(band, 0, 0.7, 0.213, 0.5, 0.08, 0, 1);
}

/** Local-type postbox. */
function postbox(c: Ctx, kind: 'fr' | 'jp' | 'au' | 'br' | 'za' | 'it' | 'is' | 'sg' | 'uk' | 'us'): void {
  const { g } = c;
  const m = g.metal;
  if (kind === 'fr') {
    const y = '#e6b422', d = '#b98d12';
    m.box(d, 0, 0, 0, 0.5, 0.1, 0.44);
    m.box(y, 0, 0.1, 0, 0.48, 0.95, 0.42);
    m.box(d, 0, 1.05, 0, 0.52, 0.07, 0.46);
    m.box('#14171a', 0, 0.8, 0.214, 0.3, 0.035, 0.012);
    c.g.matte.vquad('#1d4f91', 0, 0.42, 0.214, 0.2, 0.2, 0, 1);
    return;
  }
  if (kind === 'jp') {
    const r = '#c8281e';
    m.cyl('#3a3d40', 0, 0, 0.07, 0.06, 0, 0.9, 5, false);
    m.box(r, 0, 0.9, 0, 0.46, 0.42, 0.4);
    m.box('#a01d16', 0, 1.32, 0, 0.5, 0.05, 0.44);
    m.box('#14171a', 0, 1.12, 0.204, 0.28, 0.03, 0.012);
    c.g.matte.vquad('#f4f1e6', 0, 0.96, 0.204, 0.2, 0.1, 0, 1);
    return;
  }
  if (kind === 'br' || kind === 'au' || kind === 'za' || kind === 'it' || kind === 'is' || kind === 'sg') {
    const col = kind === 'br' ? '#e0b21c' : kind === 'sg' ? '#d8dce0' : kind === 'it' ? '#b3261e' : '#c02a22';
    const dark = c.tint(col, 0.78);
    m.box(dark, 0, 0, 0, 0.52, 0.14, 0.46);
    m.box(col, 0, 0.14, 0, 0.5, 0.9, 0.44);
    m.box(dark, 0, 1.04, 0, 0.54, 0.08, 0.48);
    m.box('#14171a', 0, 0.78, 0.224, 0.3, 0.035, 0.012);
    c.g.matte.vquad(kind === 'sg' ? '#c02a22' : '#f4f1e6', 0, 0.4, 0.224, 0.26, 0.16, 0, 1);
    return;
  }
  if (kind === 'uk') {
    const red = '#b0191c', dark = '#7f1114';
    m.cyl(red, 0, 0, 0.33, 0.29, 0, 0.1, 8);
    m.cyl(red, 0, 0, 0.27, 0.27, 0.1, 1.14, 8, false);
    m.cyl(red, 0, 0, 0.32, 0.32, 1.24, 0.07, 8);
    m.dome(dark, 0, 0, 0.31, 1.31, 0.2, 8, 2);
    m.box('#141618', 0, 1.02, 0.262, 0.3, 0.11, 0.04);
    return;
  }
  c.kit.buildMailbox(g, signCell(c, 'plate0')?.cell ?? -1);
}

/** Bus / tram stop flag with a timetable case. */
function busStopFlag(c: Ctx, pole: string, flagCol: string): void {
  const { g } = c;
  const cell = signCell(c, 'busstop');
  const tt = signCell(c, 'timetable');
  g.metal.cyl(pole, 0, 0, 0.045, 0.036, 0, 3.0, 5, false);
  g.metal.ball(pole, 0, 3.02, 0, 0.055, 0.055, 0.055, 5, 3);
  g.metal.box(flagCol, 0, 2.56, 0.33, 0.05, 0.42, 0.66);
  if (cell) {
    g.sign(cell.cell, false, 0.028, 2.77, 0.33, 0.6, 0.36, 1, 0);
    g.sign(cell.cell, false, -0.028, 2.77, 0.33, 0.6, 0.36, -1, 0);
  }
  g.metal.box('#2b3034', 0, 1.08, 0.02, 0.34, 0.48, 0.05);
  if (tt) g.sign(tt.cell, false, 0, 1.32, 0.048, 0.3, 0.42, 0, 1);
}

/** Bench variants. */
function bench(c: Ctx, kind: 'nyc' | 'paris' | 'rome' | 'tokyo' | 'wood'): void {
  const { g } = c;
  if (kind === 'nyc') {
    const green = '#2c4a35';
    for (const sx of [-0.72, 0.72]) {
      g.metal.box(green, sx, 0, 0.02, 0.06, 0.44, 0.46);
      g.metal.box(green, sx, 0.44, -0.24, 0.05, 0.42, 0.05);
    }
    g.metal.box(green, 0, 0.44, 0.02, 1.6, 0.04, 0.4);
    g.metal.box(green, 0, 0.6, -0.25, 1.6, 0.32, 0.04);
    return;
  }
  if (kind === 'paris') {
    const green = '#214233';
    for (const sx of [-0.8, 0.8]) g.metal.box(green, sx, 0, 0, 0.07, 0.42, 0.42);
    g.matte.box('#8a5a38', 0, 0.42, 0.02, 1.75, 0.05, 0.42);
    g.matte.box('#8a5a38', 0, 0.47, -0.2, 1.75, 0.32, 0.045);
    return;
  }
  if (kind === 'rome') {
    const stone = '#d2c8b4';
    g.matte.box(stone, -0.7, 0, 0, 0.16, 0.42, 0.5);
    g.matte.box(stone, 0.7, 0, 0, 0.16, 0.42, 0.5);
    g.matte.box(c.tint(stone, 0.96), 0, 0.42, 0, 1.7, 0.07, 0.52);
    return;
  }
  if (kind === 'tokyo') {
    g.matte.box('#9a9a94', -0.72, 0, 0, 0.14, 0.4, 0.44);
    g.matte.box('#9a9a94', 0.72, 0, 0, 0.14, 0.4, 0.44);
    g.matte.box('#8a6a48', 0, 0.4, 0.02, 1.7, 0.05, 0.4);
    return;
  }
  c.kit.benchWood(g, '#8a5a38', '#2f3336');
}

/** Rectangular planter with shrubs / flowers. */
function planter(c: Ctx, box: string, w: number, d: number, h: number, greens: string[], flowers?: string): void {
  const { g, rnd } = c;
  g.matte.box(box, 0, 0, 0, w, h, d);
  g.matte.box(c.tint(box, 0.9), 0, h - 0.05, 0, w + 0.05, 0.06, d + 0.05);
  g.matte.box('#3a3026', 0, h, 0, w - 0.1, 0.02, d - 0.1);
  const n = Math.max(2, Math.round(w / 0.5));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + 0.26 + (i * (w - 0.52)) / Math.max(1, n - 1);
    const r = 0.22 + rnd() * 0.08;
    g.matte.ball(greens[i % greens.length], x, h + r * 0.85, (rnd() - 0.5) * 0.08, r, r * 1.05, r * 0.85, 5, 3);
    if (flowers && rnd() < 0.7) g.matte.ball(flowers, x + (rnd() - 0.5) * 0.1, h + r * 1.7, (rnd() - 0.5) * 0.1, r * 0.55, r * 0.4, r * 0.55, 4, 2);
  }
}

/** Temporary road works: barrier, cones and an A-frame sign. */
function roadWorks(c: Ctx, barrierCol: string, stripeCol: string, coneCol: string): void {
  const { g } = c;
  const base = g.pose();
  // water-filled barrier
  g.matte.box(barrierCol, 0, 0, 0, 1.5, 0.28, 0.42);
  g.matte.box(barrierCol, 0, 0.28, 0, 1.5, 0.34, 0.24);
  g.matte.box(barrierCol, 0, 0.62, 0, 1.5, 0.2, 0.14);
  for (const sx of [-0.55, 0, 0.55]) {
    g.matte.vquad(stripeCol, sx, 0.3, 0.122, 0.24, 0.3, 0, 1);
    g.matte.vquad(stripeCol, sx, 0.3, -0.122, 0.24, 0.3, 0, -1);
  }
  for (const [cx, cz] of [[-1.05, 0.05], [1.05, -0.05]] as const) {
    g.sub(cx, 0, cz, 0);
    c.kit.trafficCone(g, coneCol, '#f1ede4');
  }
  g.setPose(base.x, base.y, base.z, base.yaw);
}

/** A-frame temporary sign. */
function aFrame(c: Ctx, col: string, cell: SignDef | null): void {
  const { g } = c;
  const base = g.pose();
  for (const s of [1, -1]) {
    g.sub(0, 0, s * 0.17, 0);
    g.metal.box(col, 0, 0, 0, 0.52, 0.9, 0.03);
    if (cell && s > 0) g.sign(cell.cell, false, 0, 0.52, 0.02, 0.44, 0.44, 0, 1);
  }
  g.setPose(base.x, base.y, base.z, base.yaw);
}

/** White pipe guard rail along the kerb (Japan). */
function guardRail(c: Ctx, st: Station, len: number, col: string): boolean {
  const { g } = c;
  const s = spotAt(c, st, 0.34, len / 2, 0.14, 0.1);
  if (!s) return false;
  g.setPose(s.x, c.Y, s.z, s.yaw);
  const posts = Math.max(2, Math.round(len / 1.9) + 1);
  for (let i = 0; i < posts; i++) {
    const x = -len / 2 + (i * len) / (posts - 1);
    g.metal.cyl(col, x, 0, 0.035, 0.035, 0, 0.76, 4, false);
  }
  g.metal.box(col, 0, 0.68, 0, len, 0.06, 0.05);
  g.metal.box(col, 0, 0.36, 0, len, 0.05, 0.04);
  claim(c, s, len / 2);
  return true;
}

/** NYC-style Link kiosk / digital wayfinding monolith. */
function linkKiosk(c: Ctx): void {
  const { g } = c;
  g.metal.box('#2b2f33', 0, 0, 0, 0.34, 0.2, 0.2);
  g.metal.box('#3a3f44', 0, 0.2, 0, 0.3, 2.5, 0.16);
  g.metal.box('#22262a', 0, 2.7, 0, 0.34, 0.14, 0.2);
  g.glow.vquad(c.C('#8fd0ff', 1.05), 0, 1.15, 0.083, 0.24, 1.1, 0, 1);
  g.glow.vquad(c.C('#8fd0ff', 0.9), 0, 1.15, -0.083, 0.24, 1.1, 0, -1);
  g.matte.vquad('#14171a', 0, 2.4, 0.083, 0.2, 0.16, 0, 1);
}

/** Street food cart with a striped umbrella (NYC hot-dog cart, Rio açaí, …). */
function foodCart(c: Ctx, body: string, cols: string[], signText: SignDef | null): void {
  const { g } = c;
  g.metal.box('#2a2d30', 0, 0.14, 0, 1.3, 0.06, 0.7);
  g.metal.box(body, 0, 0.2, 0, 1.26, 0.74, 0.66);
  g.metal.box('#c9ccd0', 0, 0.94, 0, 1.34, 0.04, 0.74);
  for (const sx of [-0.52, 0.52]) g.metal.cylX('#17191b', sx, 0.17, 0.36, 0.17, 0.05, 6);
  g.metal.cyl('#3a3f44', 0.5, -0.2, 0.022, 0.022, 0.98, 1.3, 4, false);
  c.kit.umbrella(g, 0.5, -0.2, 1.0, 2.34, 0.4, cols as Col[], 8);
  if (signText) {
    g.metal.box('#22262a', -0.2, 0.98, 0.02, 0.7, 0.3, 0.04);
    g.sign(signText.cell, false, -0.2, 1.13, 0.045, 0.66, 0.26, 0, 1);
  }
}

/** EV charging post. */
function evCharger(c: Ctx, col: string): void {
  const { g } = c;
  g.metal.box('#3b4044', 0, 0, 0, 0.34, 0.08, 0.26);
  g.metal.box(col, 0, 0.08, 0, 0.28, 1.32, 0.2);
  g.metal.box('#22262a', 0, 1.4, 0, 0.3, 0.06, 0.22);
  g.glow.vquad(c.C('#63f0a0', 1.15), 0, 1.0, 0.103, 0.16, 0.14, 0, 1);
  g.matte.vquad('#15181b', 0, 0.6, 0.103, 0.14, 0.2, 0, 1);
  g.metal.box('#1c1e21', 0.16, 0.5, 0, 0.05, 0.3, 0.08);
}

/** Public toilet cabin (Paris sanisette / Tokyo toilet block). */
function toiletCabin(c: Ctx, col: string, accent: string): void {
  const { g } = c;
  g.metal.box(col, 0, 0, 0, 1.5, 2.1, 1.3);
  g.metal.box(c.tint(col, 0.82), 0, 2.1, 0, 1.56, 0.08, 1.36);
  g.matte.vquad('#c9d3d8', 0.36, 0.1, 0.653, 0.62, 1.86, 0, 1);
  g.matte.vquad(accent, -0.4, 1.3, 0.653, 0.4, 0.4, 0, 1);
  g.matte.vquad('#14171a', -0.4, 0.3, 0.653, 0.34, 0.5, 0, 1);
}

/** Utility pole with crossarm, insulators, transformer can and lamp. */
function utilityPole(c: Ctx, col: string, withTransformer: boolean): void {
  const { g } = c;
  g.matte.cyl(col, 0, 0, 0.16, 0.11, 0, 9.2, 6, false);
  g.metal.box('#4a4d50', 0, 8.3, 0, 1.7, 0.09, 0.09);
  g.metal.box('#4a4d50', 0, 7.7, 0, 1.2, 0.08, 0.08);
  for (const x of [-0.78, -0.3, 0.3, 0.78]) g.matte.cyl('#d9d6cc', x, 0, 0.045, 0.03, 8.39, 0.14, 4);
  if (withTransformer) {
    g.metal.cyl('#8b9096', 0.34, 0, 0.26, 0.26, 6.4, 0.78, 6);
    g.metal.cyl('#6f7478', 0.34, 0, 0.28, 0.28, 7.18, 0.06, 6);
  }
  g.metal.cyl('#3a3d40', 0, -0.45, 0.03, 0.03, 6.8, 1.3, 4, false);
  g.metal.box('#c9ccd0', 0, 8.02, -0.6, 0.5, 0.1, 0.2);
}

/** Sagging cable between two points (thin double-sided ribbons). */
function cableSpan(c: Ctx, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, sag: number, col: Col, segs = 5): void {
  // The ends are world coordinates: with the last pole's pose still set, every span landed over the town centre instead.
  c.g.setPose(0, 0, 0, 0);
  const b = c.g.matte;
  const w = 0.022;
  let px = x0, py = y0, pz = z0;
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
    const y = y0 + (y1 - y0) * t - sag * 4 * t * (1 - t);
    b.quad(col, [px, py - w, pz], [x, y - w, z], [x, y + w, z], [px, py + w, pz]);
    px = x; py = y; pz = z;
  }
}

/** Facade scaffold: tube standards, boarded lifts and a timber hoarding along the kerb side. */
function scaffold(c: Ctx, len: number, depth: number, levels: number, hoard: string, banner: SignDef | null): void {
  const { g } = c;
  const m = g.metal, t = g.matte;
  const bays = Math.max(2, Math.round(len / 2.1));
  const H = 2.15;
  const tube = '#8a8f94';
  for (let i = 0; i <= bays; i++) {
    const x = -len / 2 + (i * len) / bays;
    for (const z of [-depth / 2, depth / 2]) m.box(tube, x, 0, z, 0.05, H * levels + 1.1, 0.05);
  }
  for (let l = 1; l <= levels; l++) {
    const y = l * H;
    for (const z of [-depth / 2, depth / 2]) m.box(tube, 0, y, z, len, 0.05, 0.05);
    t.box('#b89a6c', 0, y + 0.05, 0, len - 0.1, 0.05, depth - 0.1);
    m.box(tube, 0, y + 1.0, depth / 2, len, 0.04, 0.04);
  }
  // hoarding along the kerb side: ply sheets, a painted band and a warning stripe at the foot
  const hz = depth / 2 + 0.06;
  t.box(hoard, 0, 0, hz, len, 2.0, 0.04);
  t.vquad(c.tint(hoard, 0.86), 0, 1.82, hz + 0.023, len, 0.18, 0, 1);
  const stripes = Math.max(3, Math.round(len / 0.9));
  for (let i = 0; i < stripes; i++) {
    t.vquad(i % 2 ? '#e8b23a' : '#1c1e21', -len / 2 + (i + 0.5) * (len / stripes), 0.0, hz + 0.023, len / stripes, 0.16, 0, 1);
  }
  if (banner) {
    g.sign(banner.cell, false, 0, 1.15, hz + 0.03, Math.min(len - 0.4, banner.w * 1.5), banner.h * 0.62, 0, 1);
  }
}

/** Solid site hoarding with a painted banner. */
function hoarding(c: Ctx, len: number, col: string, banner: SignDef | null): void {
  const { g } = c;
  g.matte.box(col, 0, 0, 0, len, 2.2, 0.06);
  g.matte.box(c.tint(col, 0.82), 0, 2.2, 0, len + 0.06, 0.06, 0.1);
  if (banner) g.sign(banner.cell, false, 0, 1.25, 0.034, Math.min(len - 0.5, banner.w * 1.6), banner.h * 0.7, 0, 1);
}

/** Vertical banner flag on a slim pole (Tokyo nobori / shopping-street banners). */
function nobori(c: Ctx, cell: SignDef | null, poleCol: string): void {
  const { g } = c;
  g.metal.cyl(poleCol, 0, 0, 0.03, 0.025, 0, 2.9, 4, false);
  g.metal.box(poleCol, 0, 2.84, 0.22, 0.03, 0.03, 0.46);
  g.metal.box('#c9ccd0', 0, 0.06, 0, 0.3, 0.06, 0.3);
  if (cell) {
    g.sign(cell.cell, false, 0.0, 2.05, 0.23, 0.44, 1.5, 1, 0);
    g.sign(cell.cell, false, 0.0, 2.05, 0.23, 0.44, 1.5, -1, 0);
  }
}

/** Market stall with striped canopy and crates. */
function marketStall(c: Ctx, cloth: string, canopy: string[], goods: string[]): void {
  const { g } = c;
  g.matte.box('#8a5a34', 0, 0, 0, 1.8, 0.8, 0.85);
  g.matte.vquad(cloth, 0, 0.04, 0.43, 1.78, 0.74, 0, 1);
  g.matte.box(cloth, 0, 0.8, 0.02, 1.84, 0.03, 0.9);
  for (let k = 0; k < 3; k++) {
    const px = -0.58 + k * 0.58;
    g.matte.box('#a9793f', px, 0.83, 0.05, 0.46, 0.14, 0.52);
    g.matte.box(goods[k % goods.length], px, 0.97, 0.05, 0.42, 0.04, 0.48);
  }
  for (const sx of [-0.86, 0.86]) for (const sz of [-0.4, 0.42]) g.metal.box('#4a4d50', sx, 0, sz, 0.04, 2.2, 0.04);
  // canopy
  const apex: V3 = [0, 2.52, 0];
  const pts: V3[] = [[-0.95, 2.2, -0.5], [0.95, 2.2, -0.5], [0.95, 2.2, 0.52], [-0.95, 2.2, 0.52]];
  for (let i = 0; i < 4; i++) g.matte.tri(canopy[i % canopy.length], apex, pts[(i + 1) % 4], pts[i]);
}

/* ================================================================ Junction signage ================================================================ */

/** Posted limits beside the right-hand lane, every few hundred metres, as on Lee County's roads. */
function speedSigns(c: Ctx): void {
  const { world, g, occ, kit } = c;
  let n = 0;
  for (const r of world.roads) {
    if (r.cls > 5 || r.bridge || r.length < 170) continue;
    const def = signCell(c, `limit${r.limit}`);
    if (!def) continue;
    const gap = r.cls <= 3 ? 620 : 480;
    for (const dir of r.oneway ? [1] : [1, -1]) {
      let from = 0, next = 70 + (r.hash % 60);
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const ax = r.pts[i], az = r.pts[i + 1], dx = r.pts[i + 2] - ax, dz = r.pts[i + 3] - az, len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
        for (let s = Math.max(0, next - from); s < len && from + s < r.length - 40; s += 9) {
          // Right of travel: +normal along the point order, -normal against it.
          const o = r.width / 2 + world.paveWidth(r, from + s, dir) + 1.7, x = ax + ux * s - uz * o * dir, z = az + uz * s + ux * o * dir;
          if (x * x + z * z > (world.contentRadius - 14) ** 2) break;
          if (world.isPointBlocked(x, z, 0.4) || world.isInsideAnyRoad(x, z, 0.8) || world.isWaterAt(x, z) || !occ.free(x, z, 0.4, 0.3)) continue;
          g.setPose(x, c.Y, z, Math.atan2(-ux * dir, -uz * dir));
          signPost(c, [def], 2.9, kit.poleCol);
          occ.add(x, z, 0.4); n++;
          next = from + s + gap;
          break;
        }
        from += len;
      }
    }
  }
  kit.counts['sign-limit'] = n;
}

function junctionSigns(c: Ctx): void {
  const { kit, world, g, occ, rnd } = c;
  const cands = kit.cands;
  if (!cands.length) return;
  const signals = kit.inters;
  const pole = kit.poleCol;
  const stopDef = signCell(c, 'stop');
  const noEntry = signCell(c, 'noentry');
  const oneWay = signCell(c, 'oneway');
  const ped = signCell(c, 'ped');
  const giveWay = signCell(c, 'giveway');
  // Coarse hash of everything already signed so the spacing tests stay O(1).
  const CELL = 24;
  const grid = new Map<number, { x: number; z: number }[]>();
  const key = (x: number, z: number) => (Math.floor(x / CELL) + 4096) * 8192 + (Math.floor(z / CELL) + 4096);
  const put = (x: number, z: number) => {
    const k = key(x, z);
    let arr = grid.get(k);
    if (!arr) { arr = []; grid.set(k, arr); }
    arr.push({ x, z });
  };
  const nearPlaced = (x: number, z: number, d: number) => {
    const r = Math.ceil(d / CELL);
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let ox = -r; ox <= r; ox++) for (let oz = -r; oz <= r; oz++) {
      const arr = grid.get((cx + ox + 4096) * 8192 + (cz + oz + 4096));
      if (!arr) continue;
      for (const p of arr) if (Math.hypot(p.x - x, p.z - z) < d) return true;
    }
    return false;
  };
  for (const s of signals) put(s.cand.x, s.cand.z);
  const nearSignal = (x: number, z: number) => nearPlaced(x, z, 26);
  let nStop = 0, nEntry = 0, nOne = 0, nPed = 0, nGive = 0;
  for (const cand of cands) {
    const { x: ox, z: oz, ax, az, nx, nz, sinT, cosT, wA, wB } = cand;
    if (Math.hypot(ox - kit.focus.x, oz - kit.focus.z) > world.contentRadius - 30) continue;
    if (nearSignal(ox, oz) || nearPlaced(ox, oz, 24)) continue;
    const bx = cosT * ax + sinT * nx, bz = cosT * az + sinT * nz;
    const minorIsB = cand.clsB >= cand.clsA;
    // Each of the two approaches of the minor road gets one sign at the near-side corner.
    const sgn = (dirX: number, dirZ: number, crossW: number, ownW: number): [number, number, number, number] | null => {
      const rightX = c.leftHand ? -dirZ : dirZ, rightZ = c.leftHand ? dirX : -dirX;
      for (const sb of [0.75, 1.05, 1.4]) {
        const px = ox - dirX * (crossW * 0.5 + sb) + rightX * (ownW * 0.5 + sb);
        const pz = oz - dirZ * (crossW * 0.5 + sb) + rightZ * (ownW * 0.5 + sb);
        if (Math.hypot(px, pz) > world.contentRadius - 14) continue;
        if (world.isPointBlocked(px, pz, 0.3) || world.isInsideAnyRoad(px, pz, 0.15) || world.isWaterAt(px, pz)) continue;
        if (!occ.free(px, pz, 0.3, 0.3)) continue;
        return [px, pz, -dirX, -dirZ];
      }
      return null;
    };
    const crossW = minorIsB ? wA : wB, ownW = minorIsB ? wB : wA;
    const dirs: [number, number][] = minorIsB ? [[bx, bz], [-bx, -bz]] : [[ax, az], [-ax, -az]];
    // Choose the sign family for this junction.
    const roll = rnd();
    const useGiveWay = !c.leftHand ? roll < 0.35 : roll < 0.45;
    for (const [dx, dz] of dirs) {
      const spot = sgn(dx, dz, crossW, ownW);
      if (!spot) continue;
      const [px, pz, fx, fz] = spot;
      // One-way roads: no-entry plate facing the junction at the upstream end.
      const defs: SignDef[] = [];
      const plain = c.cityId === 'florida'; // side streets there simply stop
      const isOneWayExit = !plain && rnd() < 0.16;
      if (isOneWayExit && noEntry) { defs.push(noEntry); nEntry++; }
      else if (useGiveWay && giveWay && !plain) { defs.push(giveWay); nGive++; }
      else if (stopDef) { defs.push(stopDef); nStop++; }
      if (oneWay && !plain && rnd() < 0.3) { defs.push(oneWay); nOne++; }
      g.setPose(px, c.Y, pz, Math.atan2(fx, fz));
      signPost(c, defs, 2.75, pole);
      occ.add(px, pz, 0.3);
      put(px, pz);
    }
    // Pedestrian-crossing plate on the major road's approach corners.
    if (ped && rnd() < 0.4) {
      for (const [dx, dz] of (minorIsB ? [[ax, az], [-ax, -az]] : [[bx, bz], [-bx, -bz]]) as [number, number][]) {
        const rightX = c.leftHand ? -dz : dz, rightZ = c.leftHand ? dx : -dx;
        const ownW2 = minorIsB ? wA : wB, crossW2 = minorIsB ? wB : wA;
        const px = ox - dx * (crossW2 * 0.5 + 0.9) + rightX * (ownW2 * 0.5 + 0.9);
        const pz = oz - dz * (crossW2 * 0.5 + 0.9) + rightZ * (ownW2 * 0.5 + 0.9);
        if (world.isPointBlocked(px, pz, 0.3) || world.isInsideAnyRoad(px, pz, 0.15) || world.isWaterAt(px, pz)) continue;
        if (!occ.free(px, pz, 0.28, 0.3) || nearPlaced(px, pz, 5)) continue;
        g.setPose(px, c.Y, pz, Math.atan2(-dx, -dz));
        signPost(c, [ped], 2.6, pole);
        occ.add(px, pz, 0.28);
        put(px, pz);
        nPed++;
      }
    }
  }
  c.kit.counts['sign-stop'] = nStop; c.kit.counts['sign-noentry'] = nEntry; c.kit.counts['sign-oneway'] = nOne;
  c.kit.counts['sign-ped'] = nPed; c.kit.counts['sign-giveway'] = nGive;
}

/* ================================================================ Entry point ================================================================ */

interface MenuItem {
  kind: string;
  w: number;
  max: number;
  /** Minimum distance between two instances of this kind. */
  gap: number;
  /** Only place within this distance of the focus point. */
  near?: number;
  halfW?: number; halfD?: number;
  band?: 'kerb' | 'back' | 'any';
  build?: (c: Ctx, s: SideSpot, st: Station, n: number) => void;
  /** Custom placement for runs / rails / signs; returns true when something was placed. */
  run?: (c: Ctx, st: Station, n: number) => boolean;
}

/** Which side of the road the traffic on this station's side comes from: +1 faces along +t, -1 against it. */
function approachDir(c: Ctx, st: Station): 1 | -1 {
  if (c.leftHand) return st.side === 1 ? -1 : 1;
  return st.side === 1 ? 1 : -1;
}

function bandOffset(c: Ctx, st: Station, band: 'kerb' | 'back' | 'any', halfD: number): number {
  if (band === 'kerb') return 0.42 + c.rnd() * 0.42;
  if (band === 'back') return st.sw - 0.3 - halfD - c.rnd() * 0.5;
  return 0.45 + c.rnd() * Math.max(0.1, st.sw - 0.9 - halfD);
}

function cityMenu(c: Ctx): MenuItem[] {
  const id = c.cityId;
  const rnd = c.rnd;
  const binKind: Record<string, ['round' | 'box' | 'ring' | 'jp', string, string, string | undefined]> = {
    'new-york': ['round', '#20402f', '#16291f', undefined], paris: ['ring', '#2f4a3a', '#24382c', undefined],
    london: ['box', '#1e2226', '#15181b', '#b89a4a'], tokyo: ['jp', '#6d7a80', '#4f5a60', '#2f6fb0'],
    sydney: ['box', '#3d4a44', '#2b3531', '#3f7fb5'], rio: ['round', '#3a5a6a', '#24343d', undefined],
    reykjavik: ['box', '#2b3034', '#1c2023', '#b9483e'], 'cape-town': ['box', '#2f4a3a', '#20332a', '#d9a12c'],
    rome: ['box', '#2a2d30', '#1b1e21', '#e8e4d8'], singapore: ['box', '#55605a', '#3a433f', '#2f6fb0'],
    generic: ['box', '#3f4a46', '#2b3431', undefined],
  };
  const [bk, bc, bl, bb] = binKind[id] || binKind.generic;
  const bollard: Record<string, [string, string, string | null, number, number]> = {
    'new-york': ['#3a3f44', '#2b2f33', '#d9b024', 0.1, 0.95], paris: ['#214233', '#2a5340', null, 0.11, 0.92],
    london: ['#1c1f22', '#111315', '#e8e8e2', 0.1, 0.95], tokyo: ['#e9e7e0', '#c9c6bd', '#2f6fb0', 0.09, 0.85],
    sydney: ['#3f464b', '#2c3135', '#e8b23a', 0.1, 0.95], rio: ['#e8b229', '#c99418', null, 0.14, 0.94],
    reykjavik: ['#b9483e', '#94382f', null, 0.12, 0.94], 'cape-town': ['#3aa6a0', '#2c8580', null, 0.14, 0.94],
    rome: ['#d2c8b4', '#bdb29c', null, 0.18, 0.82], singapore: ['#4f9d5a', '#3f8049', null, 0.12, 0.92],
    generic: ['#5b6166', '#474c50', null, 0.12, 0.9],
  };
  const [bolC, bolCap, bolBand, bolR, bolH] = bollard[id] || bollard.generic;
  const hydrant: Record<string, [string, string]> = {
    'new-york': ['#b23a2b', '#c9c4b8'], florida: ['#e0b021', '#c9ccd0'], paris: ['#b3261e', '#d9d6cc'], london: ['#d9b024', '#b3261e'],
    tokyo: ['#c8281e', '#c9c4b8'], sydney: ['#b3261e', '#e8b23a'], rio: ['#c8281e', '#c9c4b8'],
    reykjavik: ['#b3261e', '#c9c4b8'], 'cape-town': ['#b3261e', '#e8b23a'], rome: ['#b3261e', '#d9d6cc'],
    singapore: ['#c8281e', '#d9d6cc'], generic: ['#b23a2b', '#c9c4b8'],
  };
  const [hyC, hyCap] = hydrant[id] || hydrant.generic;
  const cab: Record<string, string> = { 'new-york': '#6d7278', paris: '#7c8288', london: '#4f5a52', tokyo: '#8a8f93', sydney: '#7a8086', rio: '#6d7278', reykjavik: '#7c8288', 'cape-town': '#6f7672', rome: '#8a8d8a', singapore: '#7c8288' };
  const cabC = cab[id] || '#777c81';
  const post: Record<string, 'fr' | 'jp' | 'au' | 'br' | 'za' | 'it' | 'is' | 'sg' | 'uk' | 'us'> = {
    'new-york': 'us', paris: 'fr', london: 'uk', tokyo: 'jp', sydney: 'au', rio: 'br', reykjavik: 'is',
    'cape-town': 'za', rome: 'it', singapore: 'sg', generic: 'us', florida: 'us',
  };
  const benchKind: Record<string, 'nyc' | 'paris' | 'rome' | 'tokyo' | 'wood'> = {
    'new-york': 'nyc', paris: 'paris', london: 'wood', tokyo: 'tokyo', sydney: 'wood', rio: 'wood',
    reykjavik: 'wood', 'cape-town': 'wood', rome: 'rome', singapore: 'wood', generic: 'wood',
  };
  const greens = id === 'rio' || id === 'singapore' || id === 'florida' ? ['#3f7d3a', '#4f9245', '#2f6b3f'] : ['#4c7a3f', '#5d8a48', '#3f6b3a'];
  const flowers = id === 'paris' || id === 'rome' ? '#d94f6a' : id === 'tokyo' ? '#f0e6d2' : id === 'rio' ? '#e8b23a' : undefined;
  const plateSigns = ['plate0', 'plate1', 'plate2', 'plate3', 'plate4', 'plate5'];
  const signFaces = (): SignDef[] => {
    const out: SignDef[] = [];
    const n = 1 + (rnd() < 0.35 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const key = id !== 'florida' && rnd() < 0.22 ? (rnd() < 0.5 ? 'speed30' : 'nostopping') : plateSigns[Math.floor(rnd() * plateSigns.length)];
      const d = signCell(c, key);
      if (d) out.push(d);
    }
    return out;
  };

  const m: MenuItem[] = [];
  const add = (item: MenuItem) => m.push(item);

  add({ kind: 'bin', w: 12, max: 190, gap: 24, halfW: 0.34, halfD: 0.34, band: 'kerb', build: (cc) => bin(cc, bk, bc, bl, bb) });
  add({ kind: 'hydrant', w: 5, max: 92, gap: 34, halfW: 0.28, halfD: 0.26, band: 'kerb', build: (cc) => lightHydrant(cc, hyC, hyCap) });
  // Lee County kerbs have no bollards.
  if (id !== 'florida') add({ kind: 'bollards', w: 9, max: 72, gap: 26, run: (cc, st) => bollardRun(cc, st, 3 + Math.floor(cc.rnd() * 4), bolC, bolCap, bolBand, bolR, bolH) });
  add({ kind: 'cabinet', w: 10, max: 112, gap: 30, halfW: 0.42, halfD: 0.26, band: 'kerb', build: (cc) => cabinet(cc, cabC, 0.7 + cc.rnd() * 0.5, 1.15 + cc.rnd() * 0.35, 0.36, Math.floor(cc.rnd() * 6)) });
  add({ kind: 'sign', w: 15, max: 240, gap: 18, run: (cc, st) => {
    const off = 0.5 + cc.rnd() * 0.25;
    const x = st.kx - st.nx * off, z = st.kz - st.nz * off;
    const f = approachDir(cc, st);
    const fx = st.tx * f, fz = st.tz * f;
    if (x * x + z * z > (cc.world.contentRadius - 10) ** 2) return false;
    if (!cc.occ.free(x, z, 0.36, 0.3)) return false;
    if (!cc.kit.canPlaceShape(cc.world, x, z, fx, fz, 0.1, 0.36, 0.14, st.clear)) return false;
    cc.g.setPose(x, cc.Y, z, Math.atan2(fx, fz));
    signPost(cc, signFaces(), 2.5 + cc.rnd() * 0.5, cc.kit.poleCol);
    cc.occ.add(x, z, 0.36);
    return true;
  } });
  add({ kind: 'postbox', w: 2, max: 20, gap: 140, halfW: 0.3, halfD: 0.3, band: 'kerb', build: (cc) => postbox(cc, post[id] || 'us') });
  add({ kind: 'busstop', w: 2.5, max: 22, gap: 140, halfW: 0.45, halfD: 0.2, band: 'kerb', build: (cc) => busStopFlag(cc, cc.kit.poleCol, id === 'london' ? '#b0191c' : id === 'rome' ? '#b3261e' : '#1b4f9c') });
  add({ kind: 'bikes', w: 4, max: 40, gap: 50, halfW: 1.35, halfD: 0.36, band: 'kerb', build: (cc) => bikeRack(cc, 3, id === 'tokyo' ? '#9ba2a8' : '#5c6268') });
  add({ kind: 'bench', w: 6, max: 84, gap: 44, halfW: 0.92, halfD: 0.34, band: 'back', build: (cc) => bench(cc, benchKind[id] || 'wood') });
  add({ kind: 'planter', w: 6, max: 80, gap: 32, halfW: 0.72, halfD: 0.4, band: 'back', build: (cc) => planter(cc, id === 'paris' || id === 'rome' ? '#8f8b82' : id === 'tokyo' ? '#9a9a92' : '#77705f', 1.3, 0.6, 0.5, greens, flowers) });
  add({ kind: 'works', w: 2, max: 16, gap: 110, halfW: 1.7, halfD: 0.5, band: 'kerb', build: (cc) => roadWorks(cc, cc.rnd() < 0.5 ? '#d94f2a' : '#e8e6de', cc.rnd() < 0.5 ? '#f1ede4' : '#d94f2a', '#f0641f') });
  add({ kind: 'aframe', w: 3, max: 30, gap: 26, halfW: 0.3, halfD: 0.26, band: 'any', build: (cc) => aFrame(cc, cc.rnd() < 0.5 ? '#d9a021' : '#2b3034', signCell(cc, 'plate0')) });
  add({ kind: 'ev', w: 1.6, max: 14, gap: 120, halfW: 0.2, halfD: 0.16, band: 'kerb', build: (cc) => evCharger(cc, cc.rnd() < 0.5 ? '#2e7d4f' : '#d9dce0') });

  if (id === 'new-york' || id === 'rio' || id === 'cape-town') {
    // Parking meters come in kerb-side rows of 2–4.
    add({ kind: 'meter', w: 15, max: 210, gap: 4.5, run: (cc, st, n) => {
      const count = 2 + Math.floor(cc.rnd() * 3);
      let made = 0;
      for (let i = 0; i < count; i++) {
        const along = (i - (count - 1) / 2) * 5.6;
        const s = spotAt(cc, { ...st, kx: st.kx + st.tx * along, kz: st.kz + st.tz * along }, 0.46, 0.12, 0.12, 0.1);
        if (!s) continue;
        cc.g.setPose(s.x, cc.Y, s.z, s.yaw + (cc.rnd() < 0.5 ? 0 : Math.PI));
        parkingMeter(cc, '#3a3f44', cc.rnd() < 0.3);
        claim(cc, s, 0.12);
        made++;
      }
      void n;
      return made > 0;
    } });
    add({ kind: 'newsbox', w: 8, max: 72, gap: 22, halfW: 0.24, halfD: 0.22, band: 'any', build: (cc, s, st, n) => newsBox(cc, ['#1d55a8', '#b3261e', '#2e7d4f', '#e8b23a'][n % 4], n) });
  } else {
    add({ kind: 'pay', w: 5, max: 60, gap: 42, halfW: 0.24, halfD: 0.2, band: 'kerb', build: (cc) => payMachine(cc, id === 'london' ? '#2b3034' : id === 'tokyo' ? '#d9d6cc' : '#8f959a', id === 'paris' ? '#1d4f91' : id === 'rome' ? '#b3261e' : '#e8b23a') });
  }
  if (id === 'new-york') {
    add({ kind: 'kiosk', w: 2.2, max: 12, gap: 150, halfW: 0.2, halfD: 0.14, band: 'kerb', build: (cc) => linkKiosk(cc) });
    add({ kind: 'cart', w: 1.6, max: 8, gap: 200, halfW: 0.8, halfD: 0.6, band: 'back', build: (cc) => foodCart(cc, '#c9ccd0', ['#c8281e', '#f1ede2'], signCell(cc, 'plate4')) });
  }
  if (id === 'paris') {
    add({ kind: 'toilet', w: 1.5, max: 4, gap: 300, halfW: 0.8, halfD: 0.7, band: 'back', build: (cc) => toiletCabin(cc, '#8a8f93', '#1d4f91') });
    add({ kind: 'stall', w: 2, max: 5, gap: 160, halfW: 1.0, halfD: 0.6, band: 'back', build: (cc) => marketStall(cc, '#f0e6d2', ['#1f6b55', '#f0e6d2'], ['#d94f4f', '#8fc24a', '#e8b23a']) });
  }
  if (id === 'rome') {
    add({ kind: 'stall', w: 2.4, max: 6, gap: 140, halfW: 1.0, halfD: 0.6, band: 'back', build: (cc) => marketStall(cc, '#e8dcc0', ['#8a3a2a', '#efe6d2'], ['#c8281e', '#e8b23a', '#4f9d5a']) });
  }
  if (id === 'rio') {
    add({ kind: 'cart', w: 1.6, max: 5, gap: 220, halfW: 0.8, halfD: 0.6, band: 'back', build: (cc) => foodCart(cc, '#e8b23a', ['#2e7d4f', '#f1ede2'], signCell(cc, 'plate2')) });
  }
  if (id === 'tokyo') {
    add({ kind: 'nobori', w: 9, max: 56, gap: 20, halfW: 0.26, halfD: 0.26, band: 'kerb', build: (cc, s, st, n) => nobori(cc, signCell(cc, `banner${n % 5}`), '#8a8f93') });
    add({ kind: 'guardrail', w: 8, max: 40, gap: 40, run: (cc, st) => guardRail(cc, st, 5 + Math.floor(cc.rnd() * 5), '#e9e7e0') });
    add({ kind: 'vending', w: 6, max: 70, gap: 18, halfW: 0.52, halfD: 0.38, band: 'any', build: (cc, s, st, n) => {
      const { g } = cc;
      const col = ['#e6e9ec', '#c9282d', '#22559a', '#e9e4d8', '#2b7a52'][(n + Math.floor(cc.rnd() * 3)) % 5];
      g.metal.box('#2a2e32', 0, 0, 0, 0.98, 0.08, 0.7);
      g.metal.box(col, 0, 0.08, 0, 0.95, 1.76, 0.66);
      g.metal.box(cc.tint(col, 0.84), 0, 1.84, 0.02, 0.97, 0.06, 0.72);
      g.matte.vquad('#1d2329', 0, 0.98, 0.333, 0.86, 0.72, 0, 1);
      const items = ['#ff5a4f', '#ffd23f', '#4fc3f7', '#7ee081', '#ff9f43', '#f78fb3', '#ffffff', '#b388ff'];
      for (let row = 0; row < 3; row++) for (let ci = 0; ci < 5; ci++) {
        g.glow.vquad(cc.C(items[(ci * 3 + row * 5 + n * 2) % items.length], 1.12), -0.31 + ci * 0.155, 1.05 + row * 0.215, 0.337, 0.115, 0.155, 0, 1);
      }
      g.matte.vquad('#191d21', 0, 0.25, 0.333, 0.7, 0.16, 0, 1);
    } });
  }
  return m;
}

/** The dense kerb-side layer: walk every pavement once and hand each station to a random prop from the city menu. */
function filler(c: Ctx, stations: Station[]): void {
  const { kit, world, rnd } = c;
  const menu = cityMenu(c);
  const counts = new Map<string, number>();
  const lastPos = new Map<string, number[]>();
  const total = menu.reduce((a, it) => a + it.w, 0);
  const far = Math.min(1, world.contentRadius / 1500);
  const sparse = c.cityId === 'florida' ? 0.35 : 1;
  for (const st of stations) {
    // Density falls off with distance from the spawn point (the player spends most time there).
    const d = st.dist;
    const p = (d < 520 ? 0.8 : d < 1000 ? 0.46 : 0.24 * far) * kit.density * sparse;
    if (rnd() > p) continue;
    let r = rnd() * total;
    let item = menu[0];
    for (const it of menu) { r -= it.w; if (r <= 0) { item = it; break; } }
    const n = counts.get(item.kind) || 0;
    if (n >= item.max) continue;
    // Lee County's highways have signs and hydrants in the verge, not street furniture.
    if (c.cityId === 'florida' && st.road.cls <= 3 && !['sign', 'hydrant', 'cabinet', 'busstop'].includes(item.kind)) continue;
    if (item.near && d > item.near) continue;
    const prev = lastPos.get(item.kind);
    if (prev) {
      let ok = true;
      for (let i = 0; i < prev.length; i += 2) {
        if (Math.hypot(prev[i] - st.kx, prev[i + 1] - st.kz) < item.gap) { ok = false; break; }
      }
      if (!ok) continue;
    }
    let placed = false;
    let px = 0, pz = 0;
    if (item.run) {
      placed = item.run(c, st, n);
      if (placed) { px = st.kx; pz = st.kz; }
    } else if (item.build) {
      const off = bandOffset(c, st, item.band || 'kerb', item.halfD || 0.3);
      const s = spotAt(c, st, off, item.halfW || 0.3, item.halfD || 0.3);
      if (s) {
        c.g.setPose(s.x, c.Y, s.z, s.yaw);
        item.build(c, s, st, n);
        claim(c, s, Math.max(item.halfW || 0.3, item.halfD || 0.3));
        px = s.x; pz = s.z;
        placed = true;
      }
    }
    if (!placed) continue;
    counts.set(item.kind, n + 1);
    const arr = prev || [];
    arr.push(px, pz);
    lastPos.set(item.kind, arr);
    if (arr.length <= 8) record(c, `fill-${item.kind}`, { x: px, z: pz, yaw: st.yaw, road: st.road });
  }
  let sum = 0;
  for (const [k, v] of counts) { c.kit.counts[`fill-${k}`] = v; sum += v; }
  c.kit.counts['fill-total'] = sum;
}

/** Scaffolds and hoardings against real facades (needs a wall right behind the pavement). */
function facadeProps(c: Ctx, stations: Station[]): void {
  const { kit, world, rnd } = c;
  const id = c.cityId;
  if (id === 'florida') return;
  const want = id === 'new-york' || id === 'london' ? 7 : id === 'paris' || id === 'rome' || id === 'tokyo' ? 4 : 3;
  let made = 0, walls = 0, scanned = 0;
  const last: number[] = [];
  for (const st of stations) {
    if (made >= want) break;
    if (st.dist > 1100 || st.road.cls > 4 || st.road.width < 8) continue;
    scanned++;
    let ok = true;
    for (let i = 0; i < last.length; i += 2) if (Math.hypot(last[i] - st.kx, last[i + 1] - st.kz) < 180) { ok = false; break; }
    if (!ok) continue;
    // Find the facade behind the pavement.
    let wall = -1;
    for (let d = 1.2; d <= st.sw + 1.6; d += 0.15) {
      const px = st.kx - st.nx * d, pz = st.kz - st.nz * d;
      if (world.isPointBlocked(px, pz, 0.02)) { wall = d; break; }
    }
    if (wall < 0 || wall < 2.0) continue;
    walls++;
    const depth = Math.min(1.25, wall - 1.0);
    const len = 6 + Math.floor(rnd() * 5);
    const cx = st.kx - st.nx * (wall - depth / 2 - 0.08), cz = st.kz - st.nz * (wall - depth / 2 - 0.08);
    if (!c.occ.free(cx, cz, len / 2, 0.2)) continue;
    // The run must be clear pavement in front, continuous wall behind and free of trees / lamp columns.
    let good = true;
    for (const a of [-len / 2, -len / 4, 0, len / 4, len / 2]) {
      const fx = cx + st.tx * a + st.nx * (depth / 2 + 0.1), fz = cz + st.tz * a + st.nz * (depth / 2 + 0.1);
      const bx = cx + st.tx * a - st.nx * (depth / 2 - 0.05), bz = cz + st.tz * a - st.nz * (depth / 2 - 0.05);
      const mx = cx + st.tx * a, mz = cz + st.tz * a;
      if (world.isPointBlocked(fx, fz, 0.05) || world.isInsideAnyRoad(fx, fz, 0.1) || world.isWaterAt(fx, fz)) { good = false; break; }
      if (!world.isPointBlocked(bx, bz, 0.02)) { good = false; break; }
      if (!c.occ.free(mx, mz, 0.5, 0.1)) { good = false; break; }
    }
    if (!good) continue;
    c.g.setPose(cx, c.Y, cz, st.yaw);
    const banner = signCell(c, `advert${made % 2}`);
    if (rnd() < 0.7) scaffold(c, len, depth, 2, id === 'london' ? '#d9d4c6' : '#c9b48a', banner);
    else hoarding(c, len, id === 'london' ? '#2f5a3a' : '#3a4a5c', banner);
    c.occ.add(cx, cz, len / 2);
    last.push(cx, cz);
    made++;
    record(c, 'facade', { x: cx, z: cz, yaw: st.yaw, road: st.road });
  }
  c.kit.counts['facade'] = made;
  c.kit.counts['facade-scanned'] = scanned;
  c.kit.counts['facade-walls'] = walls;
}

/** Florida power lines: see CityWorld.utilityPoles. */
function floridaPoles(c: Ctx): void {
  const poles = c.world.utilityPoles();
  poles.forEach((p, i) => {
    c.g.setPose(p.x, 0, p.y, Math.atan2(-p.ny, p.nx));
    utilityPole(c, p.main ? '#a9a49a' : '#7a6a57', c.rnd() < 0.3);
    c.occ.add(p.x, p.y, 0.3);
    if (!p.linked) return;
    const q = poles[i - 1];
    for (const [w, y] of [[-0.75, 8.5], [0.75, 8.5], [0, 8.5], [0, 6.7]] as const)
      cableSpan(c, q.x + q.nx * w, y, q.y + q.ny * w, p.x + p.nx * w, y, p.y + p.ny * w, y > 8 ? 0.8 : 0.55, '#24262a', 7);
  });
  c.kit.counts['utility-poles'] = poles.length;
}

/** A mailbox on a post at the kerb beside every surveyed driveway. */
function floridaMailboxes(c: Ctx): void {
  const { world, g } = c, drives = world.raw.drives ?? [];
  let made = 0;
  for (let i = 0; i + 5 < drives.length && made < 900; i += 6) {
    const a = drives[i + 2] * Math.PI / 180, w = drives[i + 3], len = drives[i + 4], pick = c.rnd(), side = c.rnd() < 0.5 ? 1 : -1;
    const x = drives[i] + Math.cos(a) * len - Math.sin(a) * side * (w / 2 + 0.8), z = drives[i + 1] + Math.sin(a) * len + Math.cos(a) * side * (w / 2 + 0.8);
    const s = world.kerbSpot(x, z, 0.55);
    if (!s || Math.hypot(s.x - x, s.y - z) > 6 || world.isPointBlocked(s.x, s.y, 0.4) || world.isInsideAnyRoad(s.x, s.y, 0.2) || world.isWaterAt(s.x, s.y) || !c.occ.free(s.x, s.y, 0.5, 0.2)) continue;
    g.setPose(s.x, 0.02, s.y, s.angle);
    c.occ.add(s.x, s.y, 0.3);
    const body = pick < 0.45 ? '#26292b' : pick < 0.8 ? '#d9d9d4' : '#8d9296';
    if (pick > 0.9) g.matte.box('#d6c8ae', 0, 0, -0.1, 0.42, 1.2, 0.42); // rendered pillar
    else g.matte.box(pick < 0.45 ? '#e6e4dd' : '#7b6650', 0, 0, -0.08, 0.1, 1.04, 0.1);
    const y = pick > 0.9 ? 1.2 : 1.04;
    g.metal.box(body, 0, y, 0, 0.18, 0.15, 0.5);
    g.metal.box(body, 0, y + 0.15, 0, 0.13, 0.05, 0.5);
    g.matte.box('#b3261e', 0.1, y + 0.08, -0.05, 0.015, 0.13, 0.05);
    made++;
  }
  c.kit.counts['mailboxes'] = made;
}

/** Overhead utility poles with sagging cables (Tokyo side streets, Rio, Cape Town…). */
function utilities(c: Ctx, stations: Station[]): void {
  const { kit, world, rnd } = c;
  const id = c.cityId;
  if (id === 'florida') { floridaPoles(c); floridaMailboxes(c); return; }
  const heavy = id === 'tokyo' || id === 'rio' || id === 'cape-town';
  const want = heavy ? 70 : id === 'sydney' || id === 'singapore' || id === 'reykjavik' ? 16 : 0;
  if (!want) return;
  const poles: { x: number; z: number; road: number; along: number; side: number; nx: number; nz: number; tx: number; tz: number }[] = [];
  for (let i = 0; i < stations.length; i += 4) {
    const st = stations[i];
    if (poles.length >= want) break;
    if (st.dist > (heavy ? 900 : 700)) continue;
    const s = spotAt(c, st, 0.5, 0.2, 0.2, 0.12);
    if (!s) continue;
    c.g.setPose(s.x, c.Y, s.z, s.yaw);
    utilityPole(c, id === 'tokyo' ? '#8a857c' : '#6f6659', rnd() < 0.45);
    claim(c, s, 0.24);
    poles.push({ x: s.x, z: s.z, road: st.road.idx, along: 0, side: st.side, nx: st.nx, nz: st.nz, tx: st.tx, tz: st.tz });
    if (poles.length <= 6) record(c, 'utility-pole', { x: s.x, z: s.z, yaw: s.yaw, road: st.road });
  }
  // Span cables between consecutive poles on the same road and side.
  let spans = 0;
  for (let i = 0; i < poles.length; i++) {
    const a = poles[i];
    for (let j = i + 1; j < poles.length; j++) {
      const b = poles[j];
      if (b.road !== a.road || b.side !== a.side) continue;
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d < 14 || d > 62) continue;
      const sag = 0.35 + d * 0.012;
      const perpX = -(b.z - a.z) / d, perpZ = (b.x - a.x) / d;
      for (const [off, y] of [[-0.7, 8.5], [0, 8.5], [0.7, 8.5], [0, 7.8]] as const) {
        cableSpan(c, a.x + perpX * off, y, a.z + perpZ * off, b.x + perpX * off, y, b.z + perpZ * off, sag, '#1c1e20', d > 34 ? 6 : 4);
      }
      spans++;
      break;
    }
  }
  c.kit.counts['utility-poles'] = poles.length;
  c.kit.counts['utility-spans'] = spans;
}

/** Flat ground decals: manholes, gully grates, tree grates, tactile paving and road lettering. */
function decals(c: Ctx): void {
  const { kit, world, g, rnd } = c;
  const Y = kit.SIDEWALK_Y;
  const manhole = signCell(c, 'manhole')!;
  const manhole2 = signCell(c, 'manhole2')!;
  const gully = signCell(c, 'gully')!;
  const grate = signCell(c, 'treegrate')!;
  const tactile = signCell(c, c.cityId === 'tokyo' || c.cityId === 'rome' || c.cityId === 'singapore' ? 'tactileRed' : 'tactile')!;

  /* 1 — manhole covers and gully grates along the carriageways. */
  let nMan = 0, nGul = 0;
  for (const r of world.roads) {
    if (r.cls === 0 || r.cls === 9 || r.width < 5 || r.length < 20 || r.lift) continue;
    // Suburban streets drain into the grass and hide their utilities beside the road.
    if (r.kerbs != null && r.kerbs !== 3 && (r.cls > 4 || r.hash % 4)) continue;
    const pts = r.pts;
    const y = kit.roadSurfaceY(r.cls) + 0.016;
    let end = 0;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const x1 = pts[i], z1 = pts[i + 1], x2 = pts[i + 2], z2 = pts[i + 3];
      const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz), from = end;
      end += len;
      if (len < 8) continue;
      const ux = dx / len, uz = dz / len;
      const yaw = Math.atan2(ux, uz);
      for (let along = 8 + rnd() * 26; along < len - 6; along += 30 + rnd() * 34) {
        const lat = (rnd() - 0.5) * Math.max(0.4, r.width - 2.6);
        const px = x1 + ux * along - uz * lat, pz = z1 + uz * along + ux * lat;
        if (px * px + pz * pz > (world.contentRadius - 12) ** 2) continue;
        const mh = rnd() < 0.55 ? manhole : manhole2;
        g.decal(mh.cell, px, pz, mh.w, mh.h, yaw + rnd() * 0.6, y);
        nMan++;
      }
      for (let along = 5 + rnd() * 18; along < len - 4; along += 22 + rnd() * 22) {
        const side = rnd() < 0.5 ? 1 : -1;
        const lat = side * (r.width * 0.5 - 0.3 + world.paveWidth(r, from + along, side));
        const px = x1 + ux * along - uz * lat, pz = z1 + uz * along + ux * lat;
        if (px * px + pz * pz > (world.contentRadius - 12) ** 2) continue;
        if (world.isInsideAnyRoad(px, pz, -0.1, r.idx)) continue;
        g.decal(gully.cell, px, pz, gully.w, gully.h, yaw, y);
        nGul++;
      }
    }
  }

  /* 2 — cast-iron grates under the street trees. */
  let nTree = 0;
  for (let i = 0; i + 1 < world.trees.length; i += 2) {
    if (c.cityId === 'florida') break; // palms stand straight in the grass
    const tx = world.trees[i], tz = world.trees[i + 1];
    if (!Number.isFinite(tx) || !Number.isFinite(tz)) continue;
    if (tx * tx + tz * tz > (world.contentRadius - 12) ** 2) continue;
    const nr = world.nearestRoad(tx, tz, 5);
    if (!nr.road || nr.onRoad || nr.dist < 0.85) continue;
    const sw = kit.sidewalkWidthFor(nr.road.cls);
    if (nr.dist > sw - 0.75) continue;
    if (world.isPointBlocked(tx, tz, 0.75) || world.isWaterAt(tx, tz)) continue;
    // Skip trees that stand in a green area rather than on the pavement.
    let inGreen = false;
    for (const a of world.areas) {
      if (a.kind === 7 || a.kind === 8) continue;
      if (tx < a.minX || tx > a.maxX || tz < a.minY || tz > a.maxY) continue;
      if (pointInPoly(tx, tz, a.pts)) { inGreen = true; break; }
    }
    if (inGreen) continue;
    // Tangent of the nearest road segment.
    let best = Infinity, btx = 1, btz = 0;
    const pts = nr.road.pts;
    for (let k = 0; k + 3 < pts.length; k += 2) {
      const ax = pts[k], az = pts[k + 1], bx = pts[k + 2], bz = pts[k + 3];
      const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
      if (l2 < 1e-6) continue;
      const t = Math.max(0, Math.min(1, ((tx - ax) * ex + (tz - az) * ez) / l2));
      const d2 = (ax + ex * t - tx) ** 2 + (az + ez * t - tz) ** 2;
      if (d2 < best) { best = d2; const l = Math.sqrt(l2); btx = ex / l; btz = ez / l; }
    }
    g.decal(grate.cell, tx, tz, grate.w, grate.h, Math.atan2(btx, btz), kit.sidewalkYFor(nr.road) + 0.006);
    nTree++;
  }

  /* 3 — tactile paving at the pedestrian crossings of every signalised junction. */
  let nTac = 0;
  for (const it of kit.inters) {
    const cd = it.cand;
    if (world.roads[cd.roadA].kerbs === 0 || world.roads[cd.roadB].kerbs === 0) continue; // no pavement to pave
    const y = Math.max(kit.sidewalkYFor(world.roads[cd.roadA]), kit.sidewalkYFor(world.roads[cd.roadB])) + 0.006;
    const bx = cd.cosT * cd.ax + cd.sinT * cd.nx, bz = cd.cosT * cd.az + cd.sinT * cd.nz;
    const arms: [number, number, number, number][] = [
      [cd.ax, cd.az, cd.wA, cd.wB], [-cd.ax, -cd.az, cd.wA, cd.wB],
      [bx, bz, cd.wB, cd.wA], [-bx, -bz, cd.wB, cd.wA],
    ];
    for (const [dx, dz, ownW, crossW] of arms) {
      const along = crossW * 0.5 + 1.3;
      for (const s of [1, -1]) {
        const lat = s * (ownW * 0.5 + 0.55);
        const px = cd.x + dx * along - dz * lat, pz = cd.z + dz * along + dx * lat;
        if (world.isInsideAnyRoad(px, pz, 0.05) || world.isPointBlocked(px, pz, 0.1)) continue;
        // Long axis along the kerb of the road being crossed; texture top away from the carriageway.
        g.decal(tactile.cell, px, pz, tactile.w, tactile.h, Math.atan2(dx, dz), y);
        nTac++;
      }
    }
  }

  /* 4 — STOP / 止まれ lettering on the approaches of minor junctions. */
  const roadText = signCell(c, 'roadtext'), zebras = new PointGrid(12, world.raw.props?.crossings, 3);
  let nTxt = 0;
  if (roadText && kit.cands.length) {
    for (const cand of kit.cands) {
      if (nTxt >= 70) break;
      const { x: ox, z: oz, ax, az, nx, nz, sinT, cosT, wA, wB } = cand;
      const bx = cosT * ax + sinT * nx, bz = cosT * az + sinT * nz;
      if (Math.hypot(ox - kit.focus.x, oz - kit.focus.z) > 760) continue;
      let near = false;
      for (const s of kit.inters) if (Math.hypot(s.cand.x - ox, s.cand.z - oz) < (c.cityId === 'florida' ? 60 : 30)) { near = true; break; }
      if (near) continue;
      const minorIsB = cand.clsB >= cand.clsA;
      const crossW = minorIsB ? wA : wB, ownW = minorIsB ? wB : wA;
      const dirs: [number, number][] = minorIsB ? [[bx, bz], [-bx, -bz]] : [[ax, az], [-ax, -az]];
      const lane = c.leftHand ? -(ownW * 0.25) : ownW * 0.25;
      const y = kit.roadSurfaceY(minorIsB ? cand.clsB : cand.clsA) + 0.018;
      for (const [dx, dz] of dirs) {
        if (rnd() < 0.45) continue;
        const d = crossW * 0.5 + 8.6;
        const cx = ox - dx * d, cz = oz - dz * d, at = world.roadFrame(cx, cz);
        // Only where traffic really arrives this way, and never across a zebra crossing.
        if (!at || (c.cityId === 'florida' && world.isInsideAnyRoad(cx, cz, 2, at.road.idx)) || (at.road.oneway && at.dx * dx + at.dy * dz < 0.5) || zebras.some(cx, cz, 5.5)) continue;
        const side = at.road.oneway ? 0 : lane, px = cx - dz * side, pz = cz + dx * side;
        g.decal(roadText.cell, px, pz, roadText.w, roadText.h, Math.atan2(dx, dz), y);
        nTxt++;
      }
    }
  }
  c.kit.counts['decal-manholes'] = nMan;
  c.kit.counts['decal-gullies'] = nGul;
  c.kit.counts['decal-treegrates'] = nTree;
  c.kit.counts['decal-tactile'] = nTac;
  c.kit.counts['decal-roadtext'] = nTxt;
  void Y;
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

export function buildStreetProps2(kit: PropKit): void {
  const c: Ctx = {
    kit, cityId: kit.cityId, world: kit.world, g: kit.g, occ: kit.occ, rnd: kit.rnd,
    Y: kit.SIDEWALK_Y, C: kit.C, tint: kit.tint, leftHand: kit.leftHand,
    cells: new Map(),
  };
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  const t0 = now();
  junctionSigns(c);
  if (c.cityId === 'florida') speedSigns(c);
  const t1 = now();
  // One shared walk over the pavements feeds the facade, filler and utility passes.
  const stations = kit.collectStations(kit.world, kit.rnd, { step: 5.2, stepFar: 11, farAt: 560, maxCount: 12000 });
  const t1b = now();
  facadeProps(c, stations);
  const t2 = now();
  filler(c, stations);
  const t3 = now();
  utilities(c, stations);
  const t4 = now();
  if (kit.decals) decals(c);
  const t5 = now();
  const tm = (kit as unknown as { timings?: Record<string, number> }).timings || ((kit as unknown as { timings?: Record<string, number> }).timings = {});
  tm.junctionSigns = Math.round(t1 - t0); tm.stations = Math.round(t1b - t1); tm.facade = Math.round(t2 - t1b); tm.filler = Math.round(t3 - t2);
  tm.utilities = Math.round(t4 - t3); tm.decals = Math.round(t5 - t4);
  tm.stationCount = stations.length;
}

export type { RGB, V3, Col };
