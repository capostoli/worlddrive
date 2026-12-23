import * as THREE from 'three';
import brandsJson from '../data/brands.json';
import type { SurveyWall } from './city3d';
import type { CityWorld } from './world';
import type { SignLook, StreetSurvey } from '../types';

/* ------------------------------------------------------------------ *
 *  Signs checked against the street: real names, colours and logos    *
 *  on shop fronts, roadside pylons and fuel canopies.                 *
 *  Data: public/data/lee/<place>.json, looks in src/data/brands.json. *
 * ------------------------------------------------------------------ */

const FONTS: Record<string, string> = {
  sans: '700 100px Arial, "Helvetica Neue", sans-serif',
  light: '400 100px "Segoe UI", Arial, sans-serif',
  black: '900 100px "Arial Black", Arial, sans-serif',
  condensed: '700 100px "Arial Narrow", "Bahnschrift", Arial, sans-serif',
  impact: '400 100px Impact, "Arial Narrow", sans-serif',
  serif: '700 100px Georgia, "Times New Roman", serif',
  italic: 'italic 700 100px Arial, sans-serif',
  script: 'italic 700 100px "Segoe Script", "Brush Script MT", cursive',
  slab: '700 100px Rockwell, Georgia, serif',
  round: '700 100px "Arial Rounded MT Bold", "Trebuchet MS", Arial, sans-serif',
};
const BRANDS = brandsJson as unknown as Record<string, SignLook>;
const key = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
const BRAND_KEYS = new Map(Object.entries(BRANDS).map(([k, v]) => [key(k), v]));
const CELL_W = 512, CELL_H = 256, COLS = 8, MAX_ROWS = 16;

interface Cell { uv: [number, number, number, number]; aspect: number }
export class SurveySigns {
  readonly group = new THREE.Group();
  private readonly looks = new Map<string, SignLook>();
  private readonly cells = new Map<string, Cell>();
  private readonly face = { pos: [] as number[], norm: [] as number[], uv: [] as number[] };
  private readonly box = { pos: [] as number[], norm: [] as number[], col: [] as number[] };
  private canvas: HTMLCanvasElement | null = null;
  private g: CanvasRenderingContext2D | null = null;
  private used = 0;
  private faceMat: THREE.MeshStandardMaterial | null = null;
  private boxMat: THREE.MeshStandardMaterial | null = null;
  private texture: THREE.CanvasTexture | null = null;

  constructor(private readonly world: CityWorld, private readonly survey: StreetSurvey) {
    this.group.name = 'survey-signs';
    for (const [k, v] of Object.entries(survey.brands ?? {})) this.looks.set(key(k), v);
  }

  /** The look for a name: this place's own entry, then the shared brand book, then plain lettering. */
  private look(name: string, own?: SignLook): SignLook {
    const base = this.looks.get(key(own?.brand ?? name)) ?? BRAND_KEYS.get(key(own?.brand ?? name));
    return { text: name, fg: '#2a2d30', ...base, ...own };
  }

  private cell(name: string, own?: SignLook): Cell | null {
    const id = name + JSON.stringify(own ?? '');
    const hit = this.cells.get(id);
    if (hit) return hit;
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = CELL_W * COLS;
      const rows = Math.min(MAX_ROWS, Math.ceil(((this.survey.shops?.length ?? 0) + (this.survey.pylons ?? []).reduce((n, p) => n + p.names.length, 0) + (this.survey.canopies?.length ?? 0) + 1) / COLS));
      this.canvas.height = CELL_H * rows;
      this.g = this.canvas.getContext('2d');
    }
    const g = this.g, H = this.canvas.height;
    if (!g || this.used >= COLS * H / CELL_H) return null;
    const look = this.look(name, own), x0 = (this.used % COLS) * CELL_W, y0 = Math.floor(this.used / COLS) * CELL_H;
    this.used++;
    const lines = look.text ? look.text.split('\n') : [], icon = look.icon, stacked = look.layout === 'stack';
    const fg = look.fg ?? '#ffffff', font = FONTS[look.font ?? 'sans'] ?? FONTS.sans;
    // Lay everything out at 100 px lettering, then scale the lot into the cell.
    g.font = font;
    const tw = lines.length ? Math.max(...lines.map((l) => g.measureText(l).width)) : 0, th = lines.length * 104;
    const is = icon ? (lines.length ? (stacked ? 190 : Math.max(130, th * 1.05)) : 220) : 0;
    const gap = icon && lines.length ? 24 : 0, pad = look.bg ? 34 : 6;
    const w = (stacked ? Math.max(tw, is) : tw + is + gap) + pad * 2, h = (stacked ? th + is + gap : Math.max(th, is)) + pad * 2;
    const k = Math.min((CELL_W - 8) / w, (CELL_H - 8) / h);
    g.save();
    g.translate(x0 + 4, y0 + 4);
    g.scale(k, k);
    if (look.bg) {
      g.fillStyle = look.bg;
      g.beginPath(); g.roundRect(0, 0, w, h, look.round ?? 10); g.fill();
      if (look.edge) { g.strokeStyle = look.edge; g.lineWidth = 8; g.beginPath(); g.roundRect(7, 7, w - 14, h - 14, look.round ?? 10); g.stroke(); }
    }
    if (icon) {
      const ix = stacked ? (w - is) / 2 : pad, iy = stacked ? pad : (h - is) / 2, box = look.box ?? 24;
      g.save();
      g.translate(ix, iy); g.scale(is / box, is / box);
      for (const [c, d] of icon) { g.fillStyle = c; try { g.fill(new Path2D(d), 'evenodd'); } catch { /* malformed path: leave it out */ } }
      g.restore();
    }
    g.font = font; g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    const cx = stacked || !icon ? w / 2 : pad + is + gap + tw / 2, top = stacked ? pad + is + gap : (h - th) / 2;
    lines.forEach((l, i) => {
      const y = top + (i + 0.54) * 104;
      if (look.outline) { g.strokeStyle = look.outline; g.lineWidth = 12; g.lineJoin = 'round'; g.strokeText(l, cx, y); }
      g.fillText(l, cx, y);
    });
    g.restore();
    const W = this.canvas.width;
    const cell: Cell = { uv: [(x0 + 4) / W, 1 - (y0 + 4 + h * k) / H, (x0 + 4 + w * k) / W, 1 - (y0 + 4) / H], aspect: w / h };
    this.cells.set(id, cell);
    return cell;
  }

  private quad(c: Cell, x: number, y: number, z: number, tx: number, tz: number, nx: number, nz: number, w: number, h: number) {
    // Lettering must run left to right for someone facing the sign, whichever way the wall was drawn.
    const rx = nz, rz = -nx, flip = tx * rx + tz * rz < 0 ? -1 : 1;
    const ax = tx * flip * w / 2, az = tz * flip * w / 2, [u0, v0, u1, v1] = c.uv, f = this.face;
    const P = [[x - ax, y - h / 2, z - az, u0, v0], [x + ax, y - h / 2, z + az, u1, v0], [x + ax, y + h / 2, z + az, u1, v1], [x - ax, y + h / 2, z - az, u0, v1]];
    for (const i of [0, 1, 2, 0, 2, 3]) { const p = P[i]; f.pos.push(p[0], p[1], p[2]); f.uv.push(p[3], p[4]); f.norm.push(nx, 0, nz); }
  }

  /** Oriented box: centre, half sizes along the heading's right (hw) and forward (hd). */
  private block(x: number, y0: number, z: number, a: number, w: number, h: number, d: number, col: string) {
    const c = new THREE.Color(col), fx = Math.cos(a), fz = Math.sin(a), rx = -fz, rz = fx, b = this.box;
    const v = (i: number, j: number, k: number) => [x + rx * i * w / 2 + fx * k * d / 2, y0 + (j > 0 ? h : 0), z + rz * i * w / 2 + fz * k * d / 2];
    const side = (p: number[][], n: number[]) => { for (const i of [0, 1, 2, 0, 2, 3]) { b.pos.push(...p[i]); b.norm.push(...n); b.col.push(c.r, c.g, c.b); } };
    side([v(1, 0, 1), v(-1, 0, 1), v(-1, 1, 1), v(1, 1, 1)], [fx, 0, fz]);
    side([v(-1, 0, -1), v(1, 0, -1), v(1, 1, -1), v(-1, 1, -1)], [-fx, 0, -fz]);
    side([v(1, 0, -1), v(1, 0, 1), v(1, 1, 1), v(1, 1, -1)], [rx, 0, rz]);
    side([v(-1, 0, 1), v(-1, 0, -1), v(-1, 1, -1), v(-1, 1, 1)], [-rx, 0, -rz]);
    side([v(-1, 1, 1), v(-1, 1, -1), v(1, 1, -1), v(1, 1, 1)], [0, 1, 0]);
    side([v(-1, 0, -1), v(-1, 0, 1), v(1, 0, 1), v(1, 0, -1)], [0, -1, 0]);
  }

  /** Hang a surveyed shop sign on the wall the city builder picked for it. */
  mount(shop: NonNullable<StreetSurvey['shops']>[number], m: SurveyWall & { at: number }): void {
    const c = this.cell(shop.n, shop.look);
    if (!c) return;
    const { e, portal } = m;
    let { head, top, depth } = m;
    let h = Math.min(shop.h ?? 1.9, Math.min(shop.w ?? 14, e.len - 0.4) / c.aspect);
    let s = THREE.MathUtils.clamp(m.at, 0.2 + h * c.aspect / 2, e.len - 0.2 - h * c.aspect / 2);
    if (portal) {
      s = portal.mid;
      h = Math.min(h, (2 * portal.half - 0.4) / c.aspect);
      head = portal.bottom; top = portal.top; depth = portal.depth;
    }
    const room = top - head - 0.12;
    const fits = room >= h * 0.6;
    h = Math.min(h, Math.max(room, h * 0.6));
    const w = h * c.aspect;
    const y = fits ? THREE.MathUtils.clamp(shop.y ?? Math.min((head + top) / 2, 6.4), head + h / 2 + 0.06, top - h / 2 - 0.06) : top;
    if (!fits) depth = Math.max(depth + 0.3, m.fascia);
    if (!portal) for (const p of e.portals ?? []) {
      if (Math.abs(s - p.mid) < p.half + w / 2) depth = Math.max(depth, p.depth + 0.12);
    }
    for (const shade of e.shades ?? []) if (s + w / 2 > shade.start && s - w / 2 < shade.end) depth = Math.max(depth, shade.depth);
    const x = e.ox + e.tx * s, z = e.oz + e.tz * s;
    // Give lettering a solid backing where the wall runs out or an awning projects.
    if (!fits || depth > (portal?.depth ?? m.depth)) {
      this.block(x + e.nx * depth / 2, y - h / 2 - 0.05, z + e.nz * depth / 2, Math.atan2(e.nz, e.nx), w + 0.14, h + 0.1, depth, '#ded9cd');
    }
    this.quad(c, x + e.nx * (depth + 0.07), y, z + e.nz * (depth + 0.07), e.tx, e.tz, e.nx, e.nz, w, h);
  }

  /** Roadside signs and fuel canopies, then upload. Call once, after every mount(). */
  finish(): void {
    for (const p of this.survey.pylons ?? []) {
      if (!this.standsClear(p.x!, p.z!, 0.6)) continue;
      const a = ((p.a - 90) * Math.PI) / 180, w = p.w ?? 3, h = p.h ?? 3, lift = p.lift ?? 0.8, col = p.c ?? '#d9d4c8', fx = Math.cos(a), fz = Math.sin(a);
      const depth = p.posts ? 0.14 : 0.45;
      if (p.posts) {
        const wood = p.posts === true ? p.post ?? '#76533b' : p.posts, size = Math.min(0.2, w * 0.08);
        for (const side of [-1, 1]) {
          const x = p.x! - fz * side * (w + size) / 2, z = p.z! + fx * side * (w + size) / 2;
          this.block(x, 0, z, a, size, lift + h + 0.12, size, wood);
          this.block(x, lift + h + 0.12, z, a, size + 0.06, 0.06, size + 0.06, wood);
        }
        // Raised moulding around the recessed lettering on both faces.
        for (const y of [lift, lift + h - 0.07]) this.block(p.x!, y, p.z!, a, w, 0.07, depth + 0.06, wood);
      } else if (lift > 2) for (const s of w > 2.4 ? [-1, 1] : [0]) this.block(p.x! - fz * s * w * 0.32, 0, p.z! + fx * s * w * 0.32, a, 0.32, lift, 0.32, p.post ?? '#8b8d8e');
      else this.block(p.x!, 0, p.z!, a, w * 0.92, lift, 0.5, p.post ?? col);
      const lip = p.posts ? 0.07 : 0;
      this.block(p.x!, lift + lip, p.z!, a, w, h - 2 * lip, depth, col);
      const row = (h - 0.2) / p.names.length;
      p.names.forEach((n, i) => {
        const c = this.cell(typeof n === 'string' ? n : n.n, typeof n === 'string' ? undefined : n.look);
        if (!c) return;
        const hh = Math.min(row * 0.88, (w - 0.24) / c.aspect), y = lift + h - 0.1 - row * (i + 0.5);
        for (const s of [1, -1]) this.quad(c, p.x! + fx * (depth / 2 + 0.015) * s, y, p.z! + fz * (depth / 2 + 0.015) * s, -fz, fx, fx * s, fz * s, hh * c.aspect, hh);
      });
      this.world.solids.add({ x: p.x!, y: p.z!, r: Math.min(0.9, w * 0.4), h: lift + h });
    }
    for (const p of this.survey.canopies ?? []) {
      const a = ((p.a - 90) * Math.PI) / 180, w = p.w ?? 24, d = p.d ?? 9, h = p.h ?? 5, fx = Math.cos(a), fz = Math.sin(a);
      this.block(p.x!, h, p.z!, a, w, 0.95, d, p.c ?? '#f2f2f0');
      const stripes = p.stripes?.length ? p.stripes : p.stripe ? [p.stripe] : [];
      const band = stripes.length > 1 ? 0.72 / stripes.length : 0.34;
      stripes.forEach((colour, i) => this.block(p.x!, h + 0.12 + (stripes.length - 1 - i) * band, p.z!, a, w + 0.06, band, d + 0.06, colour));
      const n = Math.max(2, Math.round(w / 9));
      for (let i = 0; i < n; i++) {
        const o = ((i + 0.5) / n - 0.5) * w, x = p.x! - fz * o, z = p.z! + fx * o;
        if (!this.standsClear(x, z, 0.5)) continue;
        this.block(x, 0, z, a, 0.4, h, 0.4, '#e6e6e4');
        this.block(x, 0, z, a, 1.2, 0.16, 4.6, '#b9b7b0');
        for (const s of [-1.3, 1.3]) this.block(x + fx * s, 0.16, z + fz * s, a, 0.75, 1.75, 0.55, p.stripe ?? stripes[0] ?? '#3a3d40');
        for (const s of [-1.6, 0, 1.6]) this.world.solids.add({ x: x + fx * s, y: z + fz * s, r: 0.55, h: 2 });
      }
      const c = p.brand ? this.cell(p.brand, p.look) : null;
      if (c) for (const s of [1, -1]) {
        const hh = Math.min(0.9, w * 0.4 / c.aspect);
        this.quad(c, p.x! + fx * (d / 2 + 0.08) * s, h + 0.48, p.z! + fz * (d / 2 + 0.08) * s, -fz, fx, fx * s, fz * s, hh * c.aspect, hh);
      }
    }
    if (this.box.pos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(this.box.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.box.norm, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(this.box.col, 3));
      this.boxMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, this.boxMat);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    if (this.face.pos.length && this.canvas) {
      const tex = this.texture = new THREE.CanvasTexture(this.canvas);
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(this.face.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.face.norm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.face.uv, 2));
      this.faceMat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.12, roughness: 0.55, alphaTest: 0.35, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const mesh = new THREE.Mesh(geo, this.faceMat);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    this.face.pos = []; this.face.norm = []; this.face.uv = []; this.box.pos = []; this.box.norm = []; this.box.col = [];
  }

  /** Never plant anything in a lane, whatever the survey file says. */
  private standsClear(x: number, z: number, r: number): boolean {
    const near = this.world.nearestRoad(x, z);
    // The distance is already measured from the kerb.
    const ok = !near.road || (!near.onRoad && near.dist > r);
    if (!ok) console.warn(`Survey: something at ${x.toFixed(0)}, ${z.toFixed(0)} would stand in ${near.name || 'a road'}, left out`);
    return ok;
  }

  setNight(night: boolean): void { if (this.faceMat) this.faceMat.emissiveIntensity = night ? 0.95 : 0.12; }

  dispose(): void { this.texture?.dispose(); this.faceMat?.dispose(); this.boxMat?.dispose(); }
}
