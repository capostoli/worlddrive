import * as THREE from 'three';

/* ------------------------------------------------------------------ *
 *  Procedural, tileable PBR textures generated once at runtime.      *
 *  Everything is deterministic so every drive renders the same city. *
 * ------------------------------------------------------------------ */

export interface PBRSet {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

function ihash(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** Tileable value noise with integer period `per`. */
function vnoise(u: number, v: number, per: number, seed: number): number {
  const x = u * per, y = v * per;
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf);
  const wrap = (n: number) => ((n % per) + per) % per;
  const x0 = wrap(xi), x1 = wrap(xi + 1), y0 = wrap(yi), y1 = wrap(yi + 1);
  const a = ihash(x0, y0, seed), b = ihash(x1, y0, seed);
  const c = ihash(x0, y1, seed), d = ihash(x1, y1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(u: number, v: number, per: number, seed: number, oct = 5, gain = 0.5): number {
  let f = 1, amp = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(u, v, per * f, seed + i * 101);
    norm += amp;
    f *= 2;
    amp *= gain;
  }
  return sum / norm;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp255 = (x: number) => Math.max(0, Math.min(255, Math.round(x)));

function dataTex(data: Uint8Array, size: number, srgb: boolean): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface PBRBuffers {
  col: Uint8Array;
  nrm: Uint8Array;
  rough: Uint8Array;
}

function finalizePBR(
  { col, height, rough }: { col: Uint8Array; height: Float32Array; rough: Uint8Array }, size: number, normalStrength: number,
): PBRBuffers {
  const nrm = new Uint8Array(size * size * 4);
  const wrap = (n: number) => ((n % size) + size) % size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const xm = wrap(x - 1), xp = wrap(x + 1), ym = wrap(y - 1), yp = wrap(y + 1);
      // Sobel-ish gradient for crisp normals (OpenGL convention: +Y up in texture space).
      const dx = (height[y * size + xp] - height[y * size + xm]) * 0.5
        + (height[ym * size + xp] + height[yp * size + xp] - height[ym * size + xm] - height[yp * size + xm]) * 0.25;
      const dy = (height[yp * size + x] - height[ym * size + x]) * 0.5
        + (height[yp * size + xm] + height[yp * size + xp] - height[ym * size + xm] - height[ym * size + xp]) * 0.25;
      let nx = -dx * normalStrength * 12, ny = dy * normalStrength * 12, nz = 1;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      const o = i * 4;
      nrm[o] = clamp255((nx * 0.5 + 0.5) * 255);
      nrm[o + 1] = clamp255((ny * 0.5 + 0.5) * 255);
      nrm[o + 2] = clamp255((nz * 0.5 + 0.5) * 255);
      nrm[o + 3] = 255;
    }
  }
  void rough;
  return { col, nrm, rough };
}

function alloc(size: number) {
  return {
    col: new Uint8Array(size * size * 4),
    height: new Float32Array(size * size),
    rough: new Uint8Array(size * size * 4),
  };
}
function put(b: ReturnType<typeof alloc>, i: number, r: number, g: number, bl: number, h: number, ro: number) {
  const o = i * 4;
  b.col[o] = clamp255(r); b.col[o + 1] = clamp255(g); b.col[o + 2] = clamp255(bl); b.col[o + 3] = 255;
  b.height[i] = h;
  const rv = clamp255(ro * 255);
  b.rough[o] = rv; b.rough[o + 1] = rv; b.rough[o + 2] = rv; b.rough[o + 3] = 255;
}

/* ------------------------------- Generators ------------------------------- */

function genAsphalt(size: number, seed: number, baseR: number, baseG: number, baseB: number, coarse = 1): PBRBuffers {
  const b = alloc(size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x, u = x / size, v = y / size;
      // Large tar patches + medium undulation + fine exposed aggregate.
      const patch = fbm(u, v, 3, seed + 1, 4);
      const mid = fbm(u, v, 18, seed + 7, 4);
      const fine = vnoise(u, v, 180, seed + 19) * 0.55 + vnoise(u, v, 320, seed + 23) * 0.45;
      const grain = ihash(x, y, seed + 31);
      const speck = grain > 0.955 ? 1 : grain < 0.045 ? -1 : 0;
      const big = 0.84 + patch * 0.26 * coarse + (mid - 0.5) * 0.2 + (fine - 0.5) * 0.3 + speck * 0.15;
      const drain = smooth(0.64, 0.88, fbm(u, v, 4, seed + 53, 3)) * 0.07; // subtle darker oil / water sheen banding
      put(
        b, i,
        (baseR * big + speck * 16) * (1 - drain * 0.4),
        (baseG * big + speck * 16) * (1 - drain * 0.4),
        (baseB * big + speck * 17) * (1 - drain * 0.35),
        0.45 + fine * 0.35 + grain * 0.12 + speck * 0.06,
        0.9 - drain * 2.2 + (1 - fine) * 0.07,
      );
    }
  }
  return finalizePBR(b, size, 0.55);
}

function genPaving(size: number, seed: number, cols: number, rows: number, base: [number, number, number], jointDark = 0.5, stagger = true, cobble = false): PBRBuffers {
  const b = alloc(size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x, u = x / size, v = y / size;
      const row = Math.floor(v * rows);
      const uu = u * cols + (stagger && (row & 1) ? 0.5 : 0);
      const col = Math.floor(uu);
      const fu = uu - col, fv = v * rows - row;
      const cid = Math.floor(col) + row * 17 + seed * 3;
      const tone = 0.82 + ihash(cid, 7, seed) * 0.36;
      const fine = fbm(u, v, 46, seed + 5, 4);
      const stain = fbm(u, v, 5, seed + 11, 4);
      let edgeD: number;
      if (cobble) {
        // Pillowed setts: rounded rectangular stones with deep joints.
        const dx = Math.abs(fu - 0.5) * 2, dy = Math.abs(fv - 0.5) * 2;
        const rr = Math.pow(dx, 5) + Math.pow(dy, 5);
        edgeD = smooth(0.58, 0.98, rr);
      } else {
        edgeD = 0;
      }
      const joint = smooth(0.0, 0.08, edgeD) * 0 + smooth(0.02, 0.11, Math.min(fu, 1 - fu) * (cobble ? 4 : 5) + Math.min(fv, 1 - fv) * (cobble ? 4 : 5));
      const jointMask = 1 - joint;
      // Use rounded mask for cobbles, straight thin joints for slabs.
      const m = cobble ? 1 - edgeD : jointMask;
      const cracks = smooth(0.66, 0.72, fbm(u, v, 9, seed + 41, 4)) * 0.25;
      const val = tone * (0.86 + (fine - 0.5) * 0.24 + (stain - 0.5) * 0.18) * (1 - cracks) * (1 - m * jointDark * 0.75);
      let r = base[0] * val, g = base[1] * val, bl = base[2] * val;
      if (cobble) {
        const hue = ihash(cid, 13, seed + 3) - 0.5;
        r += hue * 24; g += hue * 16; bl += hue * 10;
      } else {
        const hue = ihash(cid, 13, seed + 3) - 0.5;
        r += hue * 12; g += hue * 10; bl += hue * 8;
      }
      // Damp moss / dirt in joints.
      const dirt = m * (0.35 + stain * 0.3);
      r = mix(r, 42 + base[0] * 0.14, dirt * 0.55);
      g = mix(g, 44 + base[1] * 0.15, dirt * 0.55);
      bl = mix(bl, 38 + base[2] * 0.12, dirt * 0.55);
      const h = (cobble ? 0.3 + 0.7 * smooth(0.0, 0.62, 1 - edgeD) : 0.72 - m * 0.52 * (cobble ? 1 : 1.6)) + (fine - 0.5) * 0.12 * (1 - m * 0.6);
      put(b, i, r, g, bl, h, 0.78 + stain * 0.18 - dirt * 0.2);
    }
  }
  return finalizePBR(b, size, cobble ? 1.25 : 0.85);
}

function genConcrete(size: number, seed: number, base: [number, number, number]): PBRBuffers {
  const b = alloc(size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x, u = x / size, v = y / size;
      const n = fbm(u, v, 6, seed, 5), f = fbm(u, v, 64, seed + 5, 3);
      const pit = ihash(x, y, seed + 9) > 0.992 ? 0.75 : 1;
      const streak = fbm(u * 1.2, v * 0.18, 8, seed + 21, 3);
      const k = (0.84 + n * 0.26 + (f - 0.5) * 0.12) * pit;
      put(b, i,
        base[0] * k * (0.95 + streak * 0.09),
        base[1] * k * (0.95 + streak * 0.08),
        base[2] * k * (0.94 + streak * 0.07),
        0.5 + f * 0.35 + n * 0.15,
        0.86 + streak * 0.1,
      );
    }
  }
  return finalizePBR(b, size, 0.7);
}

function genGrass(size: number, seed: number, dry = 0, neutral = false): PBRBuffers {
  const b = alloc(size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x, u = x / size, v = y / size;
      const big = fbm(u, v, 4, seed, 4);
      const mid = fbm(u, v, 22, seed + 3, 4);
      const fine = vnoise(u, v, 128, seed + 9);
      const blade = ihash(x & ~1, y & ~1, seed + 17);
      const dryMask = smooth(0.52, 0.72, big + dry * 0.16);
      if (neutral) {
        // Neutral detail luminance so per-kind vertex colours stay in charge of the hue.
        const lum = Math.max(110, 178 + big * 58 + (mid - 0.5) * 34 + (fine - 0.5) * 30 + (blade - 0.5) * 22);
        put(b, i, lum * (0.92 + dryMask * 0.12), lum, lum * (0.88 + (1 - dryMask) * 0.1), 0.4 + fine * 0.4 + (blade - 0.5) * 0.3, 0.92);
        continue;
      }
      // Natural meadow: soft multi-scale green variation with a restrained sun-bleached drift.
      let r = 66 + (mid - 0.5) * 8 + (fine - 0.5) * 10 + (blade - 0.5) * 6 + (big - 0.5) * 8;
      let g = 101 + (mid - 0.5) * 12 + (fine - 0.5) * 14 + (blade - 0.5) * 8 + (big - 0.5) * 10;
      let bl = 48 + (mid - 0.5) * 6 + (fine - 0.5) * 7 + (big - 0.5) * 5;
      const dm = dryMask * Math.max(0, Math.min(1, dry * 2));
      r = mix(r, 124, dm * 0.32); g = mix(g, 119, dm * 0.26); bl = mix(bl, 74, dm * 0.28);
      const k = 0.93 + big * 0.1;
      put(b, i, r * k, g * k, bl * k, 0.4 + fine * 0.4 + (blade - 0.5) * 0.3, 0.92);
    }
  }
  return finalizePBR(b, size, 0.7);
}

/* ------------------------------- Public API ------------------------------- */

export interface ProcTextureSet {
  asphalt: PBRSet;
  asphaltFine: PBRSet;
  cobble: PBRSet;
  paving: PBRSet;
  concrete: PBRSet;
  grass: PBRSet;
  field: PBRSet;
  waterNormal: THREE.DataTexture;
  leafCards: THREE.CanvasTexture[];
  frondCard: THREE.CanvasTexture;
  (key: string): PBRSet | undefined;
}

let cached: ProcTextureSet | null = null;

export function getProcTextures(): ProcTextureSet {
  if (cached) return cached;
  const pack = (p: PBRBuffers, size: number): PBRSet => ({
    map: dataTex(p.col, size, true),
    normalMap: dataTex(p.nrm, size, false),
    roughnessMap: dataTex(p.rough, size, false),
  });

  const S = 512;
  // Asphalt is a normalised (light) detail map; vertex/instance colours supply the actual tarmac tone.
  const asphalt = pack(genAsphalt(S, 11, 202, 205, 210, 1), S);
  const asphaltFine = pack(genAsphalt(S, 71, 208, 210, 213, 0.55), S);
  const cobble = pack(genPaving(S, 31, 12, 9, [146, 138, 128], 0.62, true, true), S);
  const paving = pack(genPaving(S, 17, 4, 4, [176, 169, 158], 0.42, true, false), S);
  const concrete = pack(genConcrete(S, 43, [166, 163, 157]), S);
  const grass = pack(genGrass(S, 59, 0, true), S);
  const field = pack(genGrass(S, 83, 0.26, false), S);

  const waterNormal = makeWaterNormal(256);

  // Leaf-cluster alpha cards (three distinct silhouettes) for realistic street tree canopies.
  const leafCards = [0, 1, 2].map((v) => makeLeafCard(v));
  const frondCard = makeFrondCard();

  const api = Object.assign(
    ((key: string) => (api as unknown as Record<string, PBRSet>)[key]) as ProcTextureSet,
    { asphalt, asphaltFine, cobble, paving, concrete, grass, field, waterNormal, leafCards, frondCard },
  );
  cached = api;
  return api;
}

function makeWaterNormal(W: number): THREE.DataTexture {
  const data = new Uint8Array(W * W * 4);
  const height = (x: number, y: number) => {
    const a = (x / W) * Math.PI * 2, b = (y / W) * Math.PI * 2;
    return (
      Math.sin(a * 2 + b * 3 + Math.sin(b * 4 + 1.3) * 1.15) * 0.28 +
      Math.sin(b * 6 - a * 3 + Math.cos(a * 2 + 0.4) * 0.9) * 0.22 +
      Math.sin(a * 9 + b * 5 + 2.1) * 0.13 +
      Math.sin(b * 11 - a * 7 + Math.cos(b * 3) * 0.7) * 0.1 +
      Math.sin(a * 19 + b * 17 + 0.6) * 0.07 +
      Math.sin(a * 31 - b * 27 + 1.4) * 0.04
    );
  };
  const wrap = (v: number) => ((v % W) + W) % W;
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (height(wrap(x + 1), y) - height(wrap(x - 1), y)) * 1.1;
      const dy = (height(x, wrap(y + 1)) - height(x, wrap(y - 1))) * 1.1;
      const nx = -dx, ny = -dy, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const i = (y * W + x) * 4;
      data[i] = clamp255(((nx / len) * 0.5 + 0.5) * 255);
      data[i + 1] = clamp255(((ny / len) * 0.5 + 0.5) * 255);
      data[i + 2] = clamp255(((nz / len) * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = dataTex(data, W, false);
  return tex;
}

function makeFrondCard(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 256, 256);
  // A single arching palm frond rising from bottom-centre to the top, with paired leaflets.
  const path = (t: number) => ({ x: 128 + Math.sin(t * 1.35) * 26 - t * 8, y: 246 - t * 226 });
  g.strokeStyle = 'rgba(92, 104, 56, 0.95)';
  g.lineWidth = 5;
  g.beginPath();
  for (let i = 0; i <= 20; i++) { const p = path(i / 20); if (i === 0) g.moveTo(p.x, p.y); else g.lineTo(p.x, p.y); }
  g.stroke();
  for (let i = 2; i <= 46; i++) {
    const t = i / 48;
    const p = path(t);
    const len = (1 - Math.pow(t, 2.2)) * 92 + 10;
    const tilt = 0.48 + t * 0.55;
    for (const side of [-1, 1]) {
      const a = -Math.PI / 2 + side * tilt;
      const ex = p.x + Math.cos(a) * len, ey = p.y + Math.sin(a) * len + len * 0.28;
      const mx = p.x + Math.cos(a) * len * 0.52 + side * 5, my = p.y + Math.sin(a) * len * 0.55;
      g.fillStyle = `hsl(${92 + Math.sin(i * 1.7) * 9} ${42 + (i % 3) * 4}% ${23 + (i % 5) * 2.4}%)`;
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.quadraticCurveTo(mx - side * 7, my - 2, ex, ey);
      g.quadraticCurveTo(mx + side * 7, my + 3, p.x, p.y);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeLeafCard(variant: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 256, 256);
  let s = 913 + variant * 131;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const hues = variant === 2 ? [88, 74, 60, 102] : variant === 1 ? [104, 118, 86, 70] : [118, 104, 132, 92];
  const drawLeaf = (cx: number, cy: number, len: number, wid: number, ang: number, hue: number, shade: number) => {
    g.save();
    g.translate(cx, cy);
    g.rotate(ang);
    const grd = g.createLinearGradient(-len, 0, len, 0);
    grd.addColorStop(0, `hsl(${hue} 42% ${shade * 0.7}%)`);
    grd.addColorStop(0.55, `hsl(${hue + 8} 46% ${shade}%)`);
    grd.addColorStop(1, `hsl(${hue + 14} 50% ${shade * 1.12}%)`);
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(-len, 0);
    g.quadraticCurveTo(-len * 0.2, -wid, len, 0);
    g.quadraticCurveTo(-len * 0.2, wid, -len, 0);
    g.fill();
    // midrib
    g.strokeStyle = `hsla(${hue + 16} 40% ${Math.min(72, shade * 1.3)}% / 0.55)`;
    g.lineWidth = Math.max(1, wid * 0.09);
    g.beginPath(); g.moveTo(-len * 0.85, 0); g.lineTo(len * 0.85, 0); g.stroke();
    g.restore();
  };
  // Clustered leaf sprays around several sub-branches so the card reads as a full spray, not one leaf.
  const clumps = 9;
  for (let cIdx = 0; cIdx < clumps; cIdx++) {
    const a = (cIdx / clumps) * Math.PI * 2 + rnd() * 0.6;
    const rad = 28 + rnd() * 62;
    const bx = 128 + Math.cos(a) * rad, by = 128 + Math.sin(a) * rad;
    const leaves = 7 + Math.floor(rnd() * 5);
    // twig
    g.strokeStyle = 'rgba(48, 38, 24, 0.85)';
    g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(128 + Math.cos(a) * rad * 0.15, 128 + Math.sin(a) * rad * 0.15); g.lineTo(bx, by); g.stroke();
    for (let k = 0; k < leaves; k++) {
      const la = a + (rnd() - 0.5) * 2.6;
      const lr = 8 + rnd() * 32;
      const lx = bx + Math.cos(la) * lr, ly = by + Math.sin(la) * lr;
      const len = 15 + rnd() * 17, wid = 6.5 + rnd() * 6.5;
      const hue = hues[Math.floor(rnd() * hues.length)];
      const shade = 25 + rnd() * 17;
      drawLeaf(lx, ly, len, wid, la + (rnd() - 0.5) * 0.9, hue, shade);
    }
  }
  // Fill centre with a few larger leaves for density.
  for (let k = 0; k < 16; k++) {
    const a = rnd() * Math.PI * 2, r = rnd() * 46;
    drawLeaf(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 18 + rnd() * 15, 8 + rnd() * 6, a, hues[Math.floor(rnd() * hues.length)], 22 + rnd() * 16);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
