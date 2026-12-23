import type { LandmarkModelMap } from './index';
import type { LandmarkBatch } from './kit';

/* Lee County, Florida. */

/**
 * Sanibel Island Light (1884): four iron legs leaning in around a central stair cylinder, braced in five panels,
 * with a gallery and lantern at the top. The cylinder starts one panel up, where the outside stair lands.
 */
function buildSanibelLight(b: LandmarkBatch): void {
  const iron = '#4b3a30', dark = '#2e2622', H = 24.4, foot = 4.9, head = 1.55;
  const half = (y: number) => foot + (head - foot) * (y / H);
  const leg = (sx: number, sz: number, y: number): [number, number, number] => [sx * half(y), y, sz * half(y)];
  const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]] as const;
  const levels = [0, 5.6, 10.8, 15.6, 20.1, H];
  for (const [sx, sz] of corners) {
    b.cyl('matte', '#b9b2a4', sx * foot, sz * foot, 0.62, 0.5, -0.1, 0.75, 10);
    b.tube('metal', iron, leg(sx, sz, 0.5), leg(sx, sz, H), 0.17, 8, 0.12);
  }
  for (let k = 0; k + 1 < levels.length; k++) {
    const y0 = levels[k] || 0.6, y1 = levels[k + 1];
    corners.forEach(([ax, az], i) => {
      const [bx, bz] = corners[(i + 1) % 4];
      b.tube('metal', iron, leg(ax, az, y1), leg(bx, bz, y1), 0.075, 6);
      b.tube('metal', iron, leg(ax, az, y0), leg(bx, bz, y1), 0.032, 5);
      b.tube('metal', iron, leg(bx, bz, y0), leg(ax, az, y1), 0.032, 5);
      // Struts from each corner to the stair cylinder keep it centred.
      b.tube('metal', iron, leg(ax, az, y1), [ax * 0.62, y1, az * 0.62], 0.04, 5);
    });
  }
  b.cyl('metal', iron, 0, 0, 0.98, 0.98, 5.6, H - 5.6, 18);
  for (const y of [8.6, 13, 17.4, 21.8]) b.box('glass', '#20262a', 0, y, 0.97, 0.42, 0.85, 0.06);
  // Outside stair up to the cylinder door.
  for (let i = 0; i < 24; i++) b.box('metal', dark, -4.4 + i * 0.145, 0.25 + i * 0.225, 1.55, 0.3, 0.045, 0.85);
  for (const z of [1.1, 2.0]) {
    b.tube('metal', dark, [-4.5, 0.2, z], [-1.0, 5.6, z], 0.055, 5);
    b.tube('metal', dark, [-4.5, 1.15, z], [-1.0, 6.55, z], 0.025, 5);
  }
  b.box('metal', dark, -0.2, 5.52, 1.55, 1.9, 0.08, 1.2);
  // Gallery, watch room and lantern.
  b.cyl('metal', dark, 0, 0, 1.2, 2.35, H - 0.5, 0.5, 20);
  b.cyl('metal', dark, 0, 0, 2.4, 2.4, H, 0.1, 20);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, c = (i + 1) / 16 * Math.PI * 2, r = 2.32;
    b.tube('metal', dark, [Math.cos(a) * r, H + 0.1, Math.sin(a) * r], [Math.cos(a) * r, H + 1.1, Math.sin(a) * r], 0.022, 4);
    for (const y of [0.6, 1.1]) b.tube('metal', dark, [Math.cos(a) * r, H + y, Math.sin(a) * r], [Math.cos(c) * r, H + y, Math.sin(c) * r], 0.02, 4);
  }
  b.cyl('metal', iron, 0, 0, 1.42, 1.42, H + 0.1, 1.5, 18);
  b.cyl('glass', '#8fa6ab', 0, 0, 1.22, 1.22, H + 1.6, 1.9, 12);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    b.tube('metal', dark, [Math.cos(a) * 1.25, H + 1.6, Math.sin(a) * 1.25], [Math.cos(a) * 1.25, H + 3.5, Math.sin(a) * 1.25], 0.035, 4);
  }
  b.smoothSphere('emissive', '#fff1c4', 0, H + 2.5, 0, 0.34, 0.42, 0.34, 12, 8);
  b.cone('metal', dark, 0, 0, 1.6, H + 3.5, 1.05, 16);
  b.smoothSphere('metal', dark, 0, H + 4.7, 0, 0.2, 0.24, 0.2, 10, 8);
  b.tube('metal', dark, [0, H + 4.8, 0], [0, H + 6.1, 0], 0.025, 4);
}

export const MODELS_C: LandmarkModelMap = {
  'sanibel-lighthouse': { build: (b) => buildSanibelLight(b) },
};
