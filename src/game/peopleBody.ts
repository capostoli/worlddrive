import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ================================================================
 *  Lofted human figures for the instanced crowd (see peopleGeometry.ts for the palette material).
 *  Every part is a smooth stack of superelliptic cross-sections rather than boxes and capsules.
 *  Attributes: slot (palette entry), part (sub-variant switch), shade (baked occlusion / feature tint).
 *  Model frame: +X forward, +Y up, ±Z sideways, 1.72 m tall.
 * ================================================================ */

/** Cross-section: position along the axis, centre offset (forward), half depth, half width, shade. */
type Ring = [at: number, off: number, rx: number, rz: number, shade?: number];
type Paint = (x: number, y: number, z: number, shade: number) => [number, number, number];

const cr = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

interface LoftOpts { seg?: number; sub?: number; pow?: number; axis?: 'y' | 'x'; slot?: number; part?: number; paint?: Paint; shape?: (p: THREE.Vector3, angle: number) => void }

function loft(rings: Ring[], o: LoftOpts = {}): THREE.BufferGeometry {
  const seg = o.seg ?? 12, sub = o.sub ?? 2, e = 2 / (o.pow ?? 2.2);
  const pos: number[] = [], shade: number[] = [], idx: number[] = [], p = new THREE.Vector3();
  const rows: number[][] = [];
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[Math.max(0, i - 1)], b = rings[i], c = rings[i + 1], d = rings[Math.min(rings.length - 1, i + 2)];
    for (let s = 0; s < sub; s++) rows.push([0, 1, 2, 3, 4].map((k) => cr(a[k] ?? 1, b[k] ?? 1, c[k] ?? 1, d[k] ?? 1, s / sub)));
  }
  const last = rings[rings.length - 1];
  rows.push([last[0], last[1], last[2], last[3], last[4] ?? 1]);
  for (const [at, off, rx, rz, sh] of rows) {
    for (let j = 0; j < seg; j++) {
      const t = (j / seg) * Math.PI * 2, ct = Math.cos(t), st = Math.sin(t);
      const u = Math.sign(ct) * Math.abs(ct) ** e * Math.max(rx, 1e-4), w = Math.sign(st) * Math.abs(st) ** e * Math.max(rz, 1e-4);
      if (o.axis === 'x') p.set(at, off + u, w); else p.set(off + u, at, w);
      o.shape?.(p, t);
      pos.push(p.x, p.y, p.z);
      shade.push(...(o.paint ? o.paint(p.x, p.y, p.z, sh) : [sh, sh, sh]));
    }
  }
  const up = (rows[rows.length - 1][0] > rows[0][0]) !== (o.axis === 'x');
  for (let r = 0; r < rows.length - 1; r++) for (let j = 0; j < seg; j++) {
    const a = r * seg + j, b = r * seg + (j + 1) % seg, c = a + seg, d = b + seg;
    if (up) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  return finish(pos, shade, idx, o.slot ?? 0, o.part ?? 0);
}

function finish(pos: number[], shade: number[], idx: number[], slot: number, part: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), n = pos.length / 3;
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 3));
  g.setAttribute('slot', new THREE.BufferAttribute(new Float32Array(n).fill(slot), 1));
  g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function blob(x: number, y: number, z: number, rx: number, ry: number, rz: number, slot: number, part = 0, tint: [number, number, number] = [1, 1, 1], ws = 6, hs = 5): THREE.BufferGeometry {
  const s = new THREE.SphereGeometry(1, ws, hs).scale(rx, ry, rz).translate(x, y, z), n = s.getAttribute('position').count;
  s.deleteAttribute('uv');
  s.setAttribute('shade', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => tint).flat(), 3));
  s.setAttribute('slot', new THREE.BufferAttribute(new Float32Array(n).fill(slot), 1));
  s.setAttribute('part', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
  return s;
}

function join(...parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!g) throw new Error('people: geometry merge failed');
  return g;
}

/* ------------------------------ head ------------------------------ */

const gauss = (v: number, c: number, w: number) => Math.exp(-(((v - c) / w) ** 2));

function head(): THREE.BufferGeometry[] {
  const skull = loft([
    [1.486, 0.024, 0.012, 0.012, 0.6], [1.494, 0.026, 0.036, 0.032, 0.66], [1.512, 0.022, 0.066, 0.048, 0.82], [1.535, 0.014, 0.082, 0.060, 0.94],
    [1.565, 0.008, 0.090, 0.068], [1.600, 0.002, 0.096, 0.074], [1.640, -0.002, 0.099, 0.077], [1.675, -0.004, 0.092, 0.073],
    [1.702, -0.006, 0.070, 0.057], [1.718, -0.006, 0.036, 0.030], [1.722, -0.006, 0.001, 0.001],
  ], {
    seg: 18, sub: 2, pow: 2.25, slot: 1,
    shape: (p) => {
      if (p.x < 0.03) return;
      // Eye sockets, cheekbones and brow ridge.
      p.x -= 0.008 * gauss(p.y, 1.604, 0.012) * gauss(Math.abs(p.z), 0.032, 0.02);
      p.x += 0.004 * gauss(p.y, 1.626, 0.010) * gauss(p.z, 0, 0.05) + 0.004 * gauss(p.y, 1.572, 0.014) * gauss(Math.abs(p.z), 0.042, 0.018);
      p.x += 0.005 * gauss(p.y, 1.504, 0.012) * gauss(p.z, 0, 0.025);
    },
    paint: (x, y, z, s) => {
      const f = x > 0.04 ? 1 : 0;
      const eye = f * gauss(y, 1.604, 0.013) * gauss(Math.abs(z), 0.032, 0.018), cheek = f * gauss(y, 1.565, 0.018) * gauss(Math.abs(z), 0.045, 0.02);
      return [s * (1 - 0.28 * eye), s * (1 - 0.36 * eye - 0.12 * cheek), s * (1 - 0.36 * eye - 0.12 * cheek)];
    },
  });
  const nose = loft([[1.618, 0.090, 0.006, 0.006], [1.590, 0.098, 0.011, 0.009], [1.566, 0.103, 0.017, 0.015, 0.96], [1.557, 0.098, 0.012, 0.013, 0.62], [1.555, 0.096, 0.002, 0.002, 0.5]], { seg: 6, sub: 1, slot: 1 });
  const lips = blob(0.090, 1.531, 0, 0.009, 0.0065, 0.022, 1, 0, [0.80, 0.52, 0.50]);
  const neck = loft([[1.405, -0.012, 0.062, 0.068, 0.7], [1.445, -0.008, 0.052, 0.054, 0.72], [1.48, -0.004, 0.049, 0.050, 0.68], [1.525, 0.000, 0.052, 0.052, 0.66]], { seg: 10, sub: 1, slot: 1 });
  const out = [skull, nose, lips, neck];
  for (const s of [-1, 1]) {
    out.push(blob(-0.004, 1.592, s * 0.077, 0.017, 0.029, 0.008, 1, 0, [0.88, 0.76, 0.74]));
    out.push(blob(0.0845, 1.604, s * 0.031, 0.007, 0.0055, 0.0125, 2, 0, [0.7, 0.7, 0.7]));
    out.push(blob(0.0885, 1.623, s * 0.032, 0.006, 0.0032, 0.019, 2, 0, [1.3, 1.3, 1.3]));
  }
  return out;
}

/* ------------------------------ torsos ------------------------------ */

/** Seams, plackets and folds that would otherwise need a texture. */
const garment = (hem: number, open: number): Paint => (x, y, z, s) => {
  const front = x > 0.03 ? gauss(z, 0.008, 0.012) * open : 0;
  const under = gauss(y, 1.30, 0.08) * gauss(Math.abs(z), 0.19, 0.035) * 0.22;
  const v = s * (1 - 0.42 * front - under) * (y < hem + 0.02 ? 0.72 : 1);
  return [v, v, v];
};

export function bodyCoatGeometry(): THREE.BufferGeometry {
  return join(loft([
    [0.70, 0, 0.05, 0.08, 0.3], [0.655, 0.004, 0.142, 0.192, 0.55], [0.70, 0.004, 0.142, 0.192, 0.86], [0.86, 0.004, 0.134, 0.186], [0.98, 0.006, 0.126, 0.177],
    [1.09, 0.008, 0.118, 0.168, 0.95], [1.20, 0.010, 0.126, 0.180], [1.30, 0.004, 0.130, 0.198], [1.365, -0.004, 0.116, 0.222],
    [1.412, -0.010, 0.090, 0.206], [1.440, -0.012, 0.076, 0.135, 0.92], [1.468, -0.012, 0.068, 0.076, 0.6],
  ], { seg: 18, sub: 2, pow: 2.5, paint: garment(0.655, 1) }),
  // Turned-up collar.
  loft([[1.436, -0.010, 0.080, 0.092, 0.72], [1.478, -0.016, 0.074, 0.076, 0.95], [1.492, -0.018, 0.069, 0.070, 0.9], [1.474, -0.014, 0.060, 0.062, 0.45]], { seg: 14, sub: 1 }),
  ...head());
}

export function bodyTeeGeometry(): THREE.BufferGeometry {
  return join(loft([
    [0.90, 0, 0.05, 0.08, 0.3], [0.862, 0, 0.116, 0.170, 0.6], [0.89, 0, 0.118, 0.174, 0.86], [0.98, 0.004, 0.113, 0.164], [1.08, 0.008, 0.106, 0.152, 0.96],
    [1.19, 0.010, 0.114, 0.167], [1.29, 0.006, 0.118, 0.186], [1.360, -0.004, 0.106, 0.214], [1.406, -0.010, 0.084, 0.198],
    [1.436, -0.012, 0.070, 0.122, 0.9], [1.458, -0.012, 0.062, 0.076, 0.6],
  ], { seg: 18, sub: 2, pow: 2.4, paint: garment(0.862, 0) }),
  // Belt line and seat of the trousers show under the hem (slot 3 is the garment colour, darkened).
  loft([[0.80, 0, 0.03, 0.07, 0.18], [0.83, 0, 0.100, 0.158, 0.2], [0.90, 0, 0.108, 0.165, 0.2]], { seg: 14, sub: 1, slot: 2 }),
  ...head());
}

export function bodyDressGeometry(): THREE.BufferGeometry {
  return join(loft([
    [0.60, 0, 0.05, 0.08, 0.25], [0.505, 0, 0.215, 0.265, 0.55], [0.54, 0, 0.212, 0.262, 0.85], [0.70, 0, 0.176, 0.225], [0.86, 0, 0.142, 0.192], [0.97, 0.002, 0.118, 0.166],
    [1.07, 0.006, 0.092, 0.130, 0.9], [1.17, 0.012, 0.106, 0.145], [1.26, 0.018, 0.120, 0.160], [1.34, 0.002, 0.100, 0.192], [1.396, -0.008, 0.080, 0.184],
    [1.428, -0.012, 0.066, 0.110, 0.88], [1.446, -0.012, 0.060, 0.074, 0.6],
  ], {
    seg: 20, sub: 2, pow: 2.1, paint: garment(0.505, 0),
    // Pleats open towards the hem.
    shape: (p, t) => { const k = Math.max(0, 0.95 - p.y) * 0.16 * Math.sin(t * 5); p.x *= 1 + k; p.z *= 1 + k; },
  }), ...head());
}

/* ------------------------------ limbs (hang below their pivot) ------------------------------ */

export function thighGeometry(): THREE.BufferGeometry {
  return loft([[0.075, 0, 0.03, 0.03, 0.6], [0.05, 0, 0.074, 0.070, 0.7], [-0.02, 0, 0.094, 0.084, 0.84], [-0.13, 0.004, 0.091, 0.080], [-0.28, 0.006, 0.077, 0.069],
    [-0.40, 0.006, 0.065, 0.061, 0.94], [-0.455, 0.004, 0.058, 0.055, 0.85], [-0.485, 0.002, 0.030, 0.030, 0.7]], { seg: 12, sub: 2 });
}

export function shinGeometry(): THREE.BufferGeometry {
  const sole: Ring[] = [[-0.080, -0.452, 0.010, 0.018, 0.6], [-0.074, -0.452, 0.0165, 0.034], [0.0, -0.453, 0.0165, 0.036], [0.09, -0.453, 0.0165, 0.045], [0.145, -0.452, 0.0165, 0.036], [0.170, -0.450, 0.010, 0.016, 0.8]];
  return join(
    loft([[0.045, 0.004, 0.030, 0.030, 0.8], [0.02, 0.004, 0.058, 0.056, 0.92], [-0.06, -0.002, 0.062, 0.057], [-0.15, -0.010, 0.063, 0.056], [-0.27, -0.006, 0.053, 0.049],
      [-0.37, 0.000, 0.047, 0.045, 0.94], [-0.405, 0.004, 0.049, 0.047, 0.8], [-0.41, 0.004, 0.036, 0.036, 0.4]], { seg: 12, sub: 2 }),
    loft([[-0.078, -0.425, 0.018, 0.018, 0.8], [-0.066, -0.412, 0.036, 0.034, 0.9], [-0.01, -0.402, 0.046, 0.038], [0.045, -0.415, 0.038, 0.041], [0.105, -0.430, 0.023, 0.042], [0.150, -0.438, 0.016, 0.032], [0.166, -0.443, 0.006, 0.012]],
      { seg: 10, sub: 1, axis: 'x', slot: 1 }),
    loft(sole, { seg: 8, sub: 1, axis: 'x', slot: 2, pow: 4 }),
  );
}

export function upperArmGeometry(): THREE.BufferGeometry {
  return loft([[0.024, -0.006, 0.012, 0.012, 0.95], [0.016, -0.006, 0.038, 0.030], [-0.022, -0.002, 0.058, 0.046], [-0.09, 0, 0.058, 0.049], [-0.20, 0, 0.052, 0.047, 0.96], [-0.295, 0, 0.047, 0.043, 0.9], [-0.335, 0, 0.022, 0.022, 0.7]], { seg: 10, sub: 2 });
}

export function forearmGeometry(): THREE.BufferGeometry {
  return join(
    loft([[0.035, 0, 0.022, 0.022, 0.8], [0.015, 0, 0.045, 0.042, 0.92], [-0.05, 0.002, 0.047, 0.042], [-0.14, 0.002, 0.040, 0.036], [-0.225, 0, 0.034, 0.031, 0.9], [-0.236, 0, 0.022, 0.022, 0.45]], { seg: 10, sub: 1 }),
    // Relaxed hand: wrist, palm, curled fingers.
    loft([[-0.215, 0, 0.022, 0.018, 0.85], [-0.25, 0.002, 0.027, 0.017], [-0.285, 0.006, 0.040, 0.017], [-0.32, 0.010, 0.040, 0.016], [-0.355, 0.017, 0.035, 0.014, 0.9], [-0.388, 0.027, 0.024, 0.012, 0.85], [-0.402, 0.033, 0.006, 0.006, 0.8]], { seg: 8, sub: 1, slot: 1 }),
    blob(0.044, -0.296, 0, 0.012, 0.032, 0.011, 1, 0, [0.95, 0.92, 0.92]),
  );
}

/* ------------------------------ hair ------------------------------ */

function hairShell(front: number, side: number, back: number, part: number, puff: number): THREE.BufferGeometry {
  // Hairline height varies round the head: high over the brow, over the ears, down to the nape.
  const seg = 18, rows = 9, pos: number[] = [], shade: number[] = [], idx: number[] = [];
  const profile: [number, number, number][] = [[1.40, 0.082, 0.080], [1.50, 0.086, 0.074], [1.56, 0.094, 0.071], [1.60, 0.097, 0.075], [1.64, 0.100, 0.078], [1.675, 0.093, 0.074], [1.702, 0.071, 0.058], [1.718, 0.037, 0.031], [1.724, 0.001, 0.001]];
  const radius = (y: number): [number, number] => {
    for (let i = 0; i < profile.length - 1; i++) {
      const a = profile[i], b = profile[i + 1];
      if (y <= b[0]) { const t = Math.max(0, (y - a[0]) / (b[0] - a[0])), k = 1 - (1 - t) ** (i > 5 ? 1.6 : 1); return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
    }
    return [0.001, 0.001];
  };
  for (let r = 0; r <= rows; r++) for (let j = 0; j < seg; j++) {
    const t = (j / seg) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    const low = c > 0 ? side + (front - side) * c ** 0.9 : side + (back - side) * (-c) ** 0.8;
    const k = r / rows, y = low + (1.724 - low) * (1 - (1 - k) ** 1.35);
    const [rx, rz] = radius(y), swell = 1 + puff * (0.4 + 0.6 * Math.sin(k * Math.PI)) + 0.018 * Math.sin(t * 9 + r);
    pos.push(-0.006 + c * rx * swell, y + puff * 0.09 * k, s * rz * swell);
    const v = 0.62 + 0.5 * k + 0.10 * Math.sin(t * 13 + r * 0.7);
    shade.push(v, v, v);
  }
  for (let r = 0; r < rows; r++) for (let j = 0; j < seg; j++) {
    const a = r * seg + j, b = r * seg + (j + 1) % seg, c = a + seg, d = b + seg;
    idx.push(a, c, b, b, c, d);
  }
  return finish(pos, shade, idx, 0, part);
}

/** part 0 = short crop, part 1 = long back hair, part 2 = bun. */
export function hairGeometry(): THREE.BufferGeometry {
  return join(
    hairShell(1.668, 1.612, 1.535, 0, 0.115), hairShell(1.676, 1.50, 1.40, 1, 0.13),
    blob(-0.098, 1.672, 0, 0.040, 0.040, 0.042, 0, 2, [0.85, 0.85, 0.85], 9, 7),
  );
}
