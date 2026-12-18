import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Condition } from '../types';
import type { CityWorld } from './world';
import { clamp, rand } from '../utils';

export interface CityLook {
  day: boolean;
  condition: Condition;
  /** Street lamps, glowing windows and neon-friendly lighting. */
  lampsOn: boolean;
  /** Slightly stronger lamp glows in heavy weather. */
  storm?: boolean;
}

interface LookColors {
  ground: THREE.Color;
  sidewalk: THREE.Color;
  roads: THREE.Color[];
  areas: THREE.Color[];
  water: THREE.Color;
  waterway: THREE.Color;
  marking: THREE.Color;
  markingOpacity: number;
  trees: THREE.Color[];
}

const WALL_COLORS = ['#dfb27c', '#cc8a66', '#e8cfa8', '#b99b7d', '#c1735d', '#9fb2a3', '#96aab9', '#d6a76f'].map((h) => new THREE.Color(h));
const ROOF_COLORS = ['#ead8bc', '#b55d47', '#dcc3a2', '#987a60', '#984737', '#8b9c94', '#788ea3', '#d4b088'].map((h) => new THREE.Color(h));
const ACCENT_WALL = new THREE.Color('#e39058');
const ACCENT_ROOF = new THREE.Color('#f4b674');

const DAY_ROADS = ['#586674', '#5f6d7a', '#697681', '#7a858e', '#92999d', '#a2a6a4', '#aaaca8', '#b4b3ac', '#a8aaa5', '#75808a'];
const NIGHT_ROADS = ['#41516e', '#3d4c69', '#384661', '#324059', '#2c3a52', '#28364c', '#243246', '#202d41', '#26344a', '#31405a'];
const DAY_AREAS = ['#8dbb76', '#6ea277', '#8fc27d', '#a2cc88', '#7eb174', '#e6d0a2', '#9fbd9c', '#cdbfa7'];
const NIGHT_AREAS = ['#1b3a2f', '#16312b', '#193a30', '#1d4034', '#204236', '#3c414c', '#18322f', '#31384c'];
const DAY_TREES = ['#4f8f5e', '#62a068', '#46825e', '#72aa6f', '#7cb277'];
const NIGHT_TREES = ['#356955', '#3d725b', '#31614e', '#467b61', '#4e8263'];
const SNOW_TREES = ['#cbdadd', '#bdd1d6', '#d8e4e4', '#b2cad1', '#c5d6d9'];

function hexColor(hex: string): THREE.Color {
  return new THREE.Color(hex);
}

function computeLookColors(look: CityLook): LookColors {
  const { day, condition } = look;
  const snow = condition === 'snow';
  const wet = condition === 'rain' || condition === 'thunder' || condition === 'drizzle';
  const wetK = condition === 'drizzle' ? 0.55 : condition === 'thunder' ? 1.08 : 1;
  const foggy = condition === 'fog' || condition === 'overcast';

  const ground = hexColor(day ? '#d9cfbe' : '#0d1725');
  const sidewalk = hexColor(day ? '#c8bba4' : '#1e2a3b');
  const roads = (day ? DAY_ROADS : NIGHT_ROADS).map(hexColor);
  const areas = (day ? DAY_AREAS : NIGHT_AREAS).map(hexColor);
  const water = hexColor(day ? '#3f97c6' : '#0f3d64');
  const waterway = hexColor(day ? '#48a0cf' : '#11416b');
  let marking = hexColor(day ? '#fff5e0' : '#ffd089');
  let markingOpacity = day ? 0.88 : 0.7;
  let trees = (snow ? SNOW_TREES : day ? DAY_TREES : NIGHT_TREES).map(hexColor);

  if (foggy) {
    if (day) {
      ground.lerp(hexColor('#9aa7a8'), condition === 'fog' ? 0.22 : 0.08);
      for (const r of roads) r.lerp(hexColor('#96a3a4'), 0.08);
    } else {
      ground.lerp(hexColor('#111e2e'), 0.2);
    }
  }

  if (wet) {
    ground.lerp(hexColor(day ? '#6f8290' : '#0a1b2d'), 0.26 * wetK);
    sidewalk.lerp(hexColor(day ? '#8d9da5' : '#101d2e'), 0.32 * wetK);
    for (let i = 0; i < roads.length; i++) {
      roads[i].lerp(hexColor(day ? (i <= 4 ? '#3f5469' : '#566b7d') : (i <= 4 ? '#2e4462' : '#223750')), (day ? 0.5 : 0.3) * wetK);
    }
    for (const a of areas) a.lerp(hexColor(day ? '#667f84' : '#0f2838'), 0.2 * wetK);
    water.lerp(hexColor(day ? '#2e7eac' : '#0d365c'), 0.25 * wetK);
    waterway.lerp(hexColor(day ? '#3284b4' : '#0e3961'), 0.25 * wetK);
  }

  if (snow) {
    const sc = hexColor(day ? '#eef3f6' : '#596e84');
    ground.lerp(sc, day ? 0.72 : 0.36);
    sidewalk.lerp(sc, day ? 0.66 : 0.36);
    for (let i = 0; i < roads.length; i++) {
      roads[i].lerp(hexColor(day ? (i <= 4 ? '#93a7b6' : '#bbc8d0') : (i <= 4 ? '#455a73' : '#3a4e64')), day ? 0.62 : 0.42);
    }
    for (const a of areas) a.lerp(sc, day ? 0.6 : 0.36);
    water.lerp(hexColor(day ? '#93bdd4' : '#25506b'), 0.45);
    waterway.lerp(hexColor(day ? '#9cc6dc' : '#285570'), 0.45);
    marking = hexColor(day ? '#9dacb8' : '#a9bccd');
    markingOpacity = 0.5;
    trees = SNOW_TREES.map(hexColor);
  }

  if (!day && condition === 'thunder') ground.lerp(hexColor('#060d18'), 0.3);

  return { ground, sidewalk, roads, areas, water, waterway, marking, markingOpacity, trees };
}

function setColorAttr(mesh: THREE.Mesh, colors: Float32Array) {
  const attr = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
  (attr.array as Float32Array).set(colors);
  attr.needsUpdate = true;
}

function fillByKind(attr: THREE.BufferAttribute, kinds: Uint8Array, palette: THREE.Color[]) {
  const arr = attr.array as Float32Array;
  for (let i = 0; i < kinds.length; i++) {
    const c = palette[kinds[i]] || palette[0];
    arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
  }
  attr.needsUpdate = true;
}

function makeRadialTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.4)', outer = 'rgba(255,255,255,0)'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.35, mid);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function makeGroundTexture(): THREE.DataTexture {
  const W = 128;
  const data = new Uint8Array(W * W * 4);
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const n = 236 + Math.floor(rand(x * 131 + y * 977 + 7) * 19);
      data[i] = n; data[i + 1] = n; data[i + 2] = n - 2; data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, W, W, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(140, 140);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function makeGrainTexture(base: number, amp: number, seed: number): THREE.DataTexture {
  const W = 128;
  const data = new Uint8Array(W * W * 4);
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const r1 = rand(x * 131 + y * 977 + seed);
      const r2 = rand((x >> 1) * 71 + (y >> 1) * 313 + seed * 7);
      let v = base + r1 * amp * 0.55 + r2 * amp * 0.45;
      // occasional darker aggregate flecks
      if (r1 > 0.955) v -= amp * 0.6;
      const n = clamp(Math.round(v), 0, 255);
      data[i] = n; data[i + 1] = n; data[i + 2] = n; data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, W, W, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function makeWaterNormalTexture(): THREE.DataTexture {
  const W = 128;
  const data = new Uint8Array(W * W * 4);
  const height = (x: number, y: number) => {
    const a = (x / W) * Math.PI * 2, b = (y / W) * Math.PI * 2;
    return (
      Math.sin(a * 2 + b * 3 + Math.sin(b * 4 + 1.3) * 1.15) * 0.34 +
      Math.sin(b * 6 - a * 3 + Math.cos(a * 2 + 0.4) * 0.9) * 0.27 +
      Math.sin(a * 9 + b * 5 + 2.1) * 0.15 +
      Math.sin(b * 11 - a * 7 + Math.cos(b * 3) * 0.7) * 0.11 +
      Math.sin(a * 15 + b * 13 + 0.6) * 0.07
    );
  };
  const wrap = (v: number) => ((v % W) + W) % W;
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (height(wrap(x + 1), y) - height(wrap(x - 1), y)) * 1.25;
      const dy = (height(x, wrap(y + 1)) - height(x, wrap(y - 1))) * 1.25;
      const nx = -dx, ny = -dy, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const i = (y * W + x) * 4;
      data[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, W, W, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/* ------------------------------- geometry builders ------------------------------- */

function polyAreaSigned(pts: number[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    a += pts[j] * pts[i + 1] - pts[i] * pts[j + 1];
  }
  return a / 2;
}

function pointInPoly(x: number, y: number, pts: number[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

interface RibbonSink {
  pos: number[];
  color?: number[];
  uv?: number[];
  uvScale?: number;
  kinds?: number[];
  kind?: number;
  y: number;
}

/** Append a flat, mitred ribbon along a polyline into a sink. */
function addRibbon(pts: number[], width: number, sink: RibbonSink): void {
  const n = pts.length / 2;
  if (n < 2) return;
  const half = width / 2;
  const ox = new Float32Array(n), oz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2], y = pts[i * 2 + 1];
    let n1x = 0, n1y = 0, n2x = 0, n2y = 0;
    let has1 = false, has2 = false;
    if (i > 0) {
      const dx = x - pts[(i - 1) * 2], dy = y - pts[(i - 1) * 2 + 1];
      const l = Math.hypot(dx, dy);
      if (l > 1e-4) { n1x = -dy / l; n1y = dx / l; has1 = true; }
    }
    if (i < n - 1) {
      const dx = pts[(i + 1) * 2] - x, dy = pts[(i + 1) * 2 + 1] - y;
      const l = Math.hypot(dx, dy);
      if (l > 1e-4) { n2x = -dy / l; n2y = dx / l; has2 = true; }
    }
    let nx = 0, ny = 0, scale = 1;
    if (has1 && has2) {
      nx = n1x + n2x; ny = n1y + n2y;
      const ml = Math.hypot(nx, ny);
      if (ml < 1e-4) { nx = n2x; ny = n2y; scale = 1; }
      else {
        nx /= ml; ny /= ml;
        const cosHalf = nx * n1x + ny * n1y;
        scale = clamp(1 / Math.max(0.42, cosHalf), 1, 2.1);
      }
    } else if (has1) { nx = n1x; ny = n1y; }
    else if (has2) { nx = n2x; ny = n2y; }
    ox[i] = nx * half * scale;
    oz[i] = ny * half * scale;
  }

  const emitVert = (i: number, side: number) => {
    const x = pts[i * 2] + ox[i] * side;
    const z = pts[i * 2 + 1] + oz[i] * side;
    sink.pos.push(x, sink.y, z);
    if (sink.color) sink.color.push(1, 1, 1);
    if (sink.uv) { const us = sink.uvScale ?? 20; sink.uv.push(x / us, z / us); }
    if (sink.kinds) sink.kinds.push(sink.kind ?? 0);
  };
  const tri = (iA: number, sA: number, iB: number, sB: number, iC: number, sC: number) => {
    // Winding: make sure the face points up (+Y). In XZ, CCW seen from above means cross.y > 0.
    const ax = pts[iA * 2] + ox[iA] * sA, az = pts[iA * 2 + 1] + oz[iA] * sA;
    const bx = pts[iB * 2] + ox[iB] * sB, bz = pts[iB * 2 + 1] + oz[iB] * sB;
    const cx = pts[iC * 2] + ox[iC] * sC, cz = pts[iC * 2 + 1] + oz[iC] * sC;
    const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    // cross of (B-A) x (C-A) y component = (bz-az)*(cx-ax) - (bx-ax)*(cz-az)
    if (crossY >= 0) { emitVert(iA, sA); emitVert(iB, sB); emitVert(iC, sC); }
    else { emitVert(iA, sA); emitVert(iC, sC); emitVert(iB, sB); }
  };
  for (let i = 0; i < n - 1; i++) {
    if (Math.hypot(pts[(i + 1) * 2] - pts[i * 2], pts[(i + 1) * 2 + 1] - pts[i * 2 + 1]) < 1e-4) continue;
    // left = +1, right = -1
    tri(i, 1, i, -1, i + 1, -1);
    tri(i, 1, i + 1, -1, i + 1, 1);
  }
}

function addDashLine(pts: number[], width: number, dash: number, gap: number, sink: RibbonSink): void {
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const x1 = pts[i], y1 = pts[i + 1], x2 = pts[i + 2], y2 = pts[i + 3];
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < dash * 0.8) continue;
    const ux = dx / len, uy = dy / len;
    const px = -uy * width / 2, py = ux * width / 2;
    const period = dash + gap;
    for (let s = gap * 0.5; s + dash * 0.75 <= len; s += period) {
      const ax = x1 + ux * s, ay = y1 + uy * s;
      const bx = x1 + ux * Math.min(len, s + dash), by = y1 + uy * Math.min(len, s + dash);
      const q = [
        [ax + px, ay + py], [ax - px, ay - py], [bx - px, by - py], [bx + px, by + py],
      ];
      // two triangles with upward winding
      const order = [q[0], q[1], q[2], q[0], q[2], q[3]];
      for (const [x, z] of order) {
        sink.pos.push(x, sink.y, z);
        if (sink.color) sink.color.push(1, 1, 1);
        if (sink.kinds) sink.kinds.push(sink.kind ?? 0);
      }
    }
  }
}

function crossWall(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, c: { x: number; y: number; z: number }) {
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
  const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
  return { x: uy * vz - uz * vy, y: uz * vx - ux * vz, z: ux * vy - uy * vx };
}

function makeGeometry(pos: number[], normals: number[] | null, colors: number[] | null, facade: number[] | null, uvs: number[] | null): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (normals) g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  if (facade) g.setAttribute('aFacade', new THREE.Float32BufferAttribute(facade, 3));
  if (uvs) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (!normals) g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Fill a flat normals array (+Y) for pos arrays. */
function upNormals(count: number, out: number[]): void {
  for (let i = 0; i < count; i++) out.push(0, 1, 0);
}

/* ================================================================ CityScene ================================================================ */

export class CityScene {
  readonly group = new THREE.Group();
  readonly lamps: { x: number; y: number; angle: number }[] = [];
  readonly groundMat: THREE.MeshStandardMaterial;
  readonly roadMat: THREE.MeshStandardMaterial;
  readonly buildingMat: THREE.MeshStandardMaterial;
  readonly waterMat: THREE.MeshStandardMaterial;
  readonly treeMat: THREE.MeshStandardMaterial;

  private readonly world: CityWorld;
  private readonly roadMesh: THREE.Mesh;
  private readonly sidewalkMesh: THREE.Mesh;
  private readonly areaMesh: THREE.Mesh;
  private readonly waterMesh: THREE.Mesh;
  private readonly markingMesh: THREE.Mesh;
  private lampPoleMesh: THREE.InstancedMesh | null = null;
  private lampGlobeMesh: THREE.InstancedMesh | null = null;
  private lampPoolMesh: THREE.InstancedMesh | null = null;
  private treeTrunkMesh: THREE.InstancedMesh | null = null;
  private treeCrownMesh: THREE.InstancedMesh | null = null;

  private readonly roadKinds: Uint8Array;
  private readonly areaKinds: Uint8Array;
  private readonly waterKinds: Uint8Array;
  private readonly hasTrees: boolean;

  private readonly waterNormal: THREE.DataTexture;
  private readonly groundTex: THREE.DataTexture;
  private readonly roadTex: THREE.DataTexture;
  private readonly sideTex: THREE.DataTexture;
  private lampPoolMat: THREE.MeshBasicMaterial | null = null;
  private lampGlobeMat: THREE.MeshBasicMaterial | null = null;

  private readonly buildingUniforms = {
    uNight: { value: 0 },
    uSnow: { value: 0 },
    uWinGlow: { value: 1 },
  };

  private lookKey = '';
  private currentColors: LookColors | null = null;
  private time = 0;

  constructor(world: CityWorld) {
    this.world = world;
    this.group.name = 'city';

    /* ------------------------------ Ground ------------------------------ */
    this.groundTex = makeGroundTexture();
    this.groundMat = new THREE.MeshStandardMaterial({
      color: '#e6dfd1', map: this.groundTex, roughness: 0.96, metalness: 0,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), this.groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.015;
    ground.receiveShadow = true;
    ground.name = 'ground';
    this.group.add(ground);

    /* ------------------------------ Areas & water ------------------------------ */
    const areaPos: number[] = [], areaCol: number[] = [], areaKinds: number[] = [];
    const waterPos: number[] = [], waterCol: number[] = [], waterKinds: number[] = [], waterUv: number[] = [];
    const waterNormals: number[] = [];
    for (const a of world.areas) {
      const contour = [] as THREE.Vector2[];
      for (let i = 0; i < a.pts.length; i += 2) contour.push(new THREE.Vector2(a.pts[i], a.pts[i + 1]));
      if (contour.length < 3) continue;
      let faces: number[][];
      try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch { continue; }
      if (!faces.length) continue;
      const upTri = (f: number[]): [THREE.Vector2, THREE.Vector2, THREE.Vector2] => {
        const p0 = contour[f[0]], p1 = contour[f[1]], p2 = contour[f[2]];
        const crossY = (p1.y - p0.y) * (p2.x - p0.x) - (p1.x - p0.x) * (p2.y - p0.y);
        return crossY >= 0 ? [p0, p1, p2] : [p0, p2, p1];
      };
      if (a.kind === 8) {
        for (const f of faces) {
          for (const v of upTri(f)) {
            waterPos.push(v.x, 0.02, v.y);
            waterCol.push(1, 1, 1);
            waterUv.push(v.x / 20, v.y / 20);
            waterKinds.push(0);
          }
        }
      } else {
        for (const f of faces) {
          for (const v of upTri(f)) {
            areaPos.push(v.x, 0.012, v.y);
            areaCol.push(1, 1, 1);
            areaKinds.push(clamp(a.kind, 0, 7));
          }
        }
      }
    }
    for (const w of world.waterways) {
      addRibbon(w.pts, w.width + 0.8, {
        pos: waterPos, color: waterCol, uv: waterUv, kinds: waterKinds, kind: 1, y: 0.026,
      });
      // normals & colors are aligned below; keep normals array count in sync
    }
    // The waterway ribbons pushed no normals, so build normals from position count.
    upNormals(waterPos.length / 3, waterNormals);
    this.waterKinds = new Uint8Array(waterKinds);
    const waterGeo = makeGeometry(waterPos, waterNormals, waterCol, null, waterUv);
    this.waterNormal = makeWaterNormalTexture();
    this.waterMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.16, metalness: 0.36,
      normalMap: this.waterNormal, normalScale: new THREE.Vector2(0.4, 0.4),
      envMapIntensity: 1.3,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    this.waterMesh.name = 'water';
    this.waterMesh.receiveShadow = true;
    this.group.add(this.waterMesh);

    this.areaKinds = new Uint8Array(areaKinds);
    const areaGeo = makeGeometry(areaPos, null, areaCol, null, null);
    const areaMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 });
    this.areaMesh = new THREE.Mesh(areaGeo, areaMat);
    this.areaMesh.name = 'areas';
    this.areaMesh.receiveShadow = true;
    this.group.add(this.areaMesh);

    /* ------------------------------ Roads ------------------------------ */
    const sidewalkPos: number[] = [], sidewalkCol: number[] = [], sidewalkNormals: number[] = [], sidewalkUv: number[] = [];
    const roadPos: number[] = [], roadCol: number[] = [], roadNormals: number[] = [], roadKinds: number[] = [], roadUv: number[] = [];
    const markingPos: number[] = [], markingCol: number[] = [], markingNormals: number[] = [];
    const roadY = (cls: number) => 0.035 + (8 - Math.min(8, Math.max(0, cls))) * 0.004;

    for (const r of world.roads) {
      const y = roadY(r.cls);
      // Sidewalk + curb first (wider strip, sits just below the tarmac).
      addRibbon(r.pts, r.width + 2.9, { pos: sidewalkPos, color: sidewalkCol, uv: sidewalkUv, uvScale: 3.4, y: 0.026 });
      // Road ribbon.
      addRibbon(r.pts, r.width, { pos: roadPos, color: roadCol, uv: roadUv, uvScale: 6.8, kinds: roadKinds, kind: clamp(r.cls, 0, 9), y });
      // Centre dashes on real through-streets.
      if (r.cls <= 5 && r.width >= 7.8) {
        addDashLine(r.pts, 0.17, 2.3, 3.0, { pos: markingPos, color: markingCol, y: y + 0.009 });
      }
    }

    // Zebra crossings on the arms of real intersections (from the road graph).
    {
      const markQuad = (cx: number, cz: number, dirX: number, dirZ: number, halfLen: number, halfW: number, y: number) => {
        const px = -dirZ, pz = dirX;
        const pts = [
          [cx - dirX * halfLen - px * halfW, cz - dirZ * halfLen - pz * halfW],
          [cx + dirX * halfLen - px * halfW, cz + dirZ * halfLen - pz * halfW],
          [cx + dirX * halfLen + px * halfW, cz + dirZ * halfLen + pz * halfW],
          [cx - dirX * halfLen + px * halfW, cz - dirZ * halfLen + pz * halfW],
        ];
        const crossY = (pts[1][1] - pts[0][1]) * (pts[2][0] - pts[0][0]) - (pts[1][0] - pts[0][0]) * (pts[2][1] - pts[0][1]);
        const order = crossY >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        for (const k of order) markingPos.push(pts[k][0], y, pts[k][1]);
      };
      for (let u = 0; u < world.nodeX.length; u++) {
        if (world.nodeComp[u] !== world.mainComp) continue;
        const adj = world.adj[u];
        if (!adj || adj.length < 3) continue;
        for (const e of adj) {
          if (e.to <= u || e.cls > 5 || e.w < 6.2 || e.len < 15) continue;
          const ux = world.nodeX[u], uz = world.nodeY[u];
          const vx = world.nodeX[e.to], vz = world.nodeY[e.to];
          const L = Math.hypot(vx - ux, vz - uz);
          if (L < 15) continue;
          const dx = (vx - ux) / L, dz = (vz - uz) / L;
          const px = -dz, pz = dx;
          for (const end of [0, 1]) {
            const node = end === 0 ? u : e.to;
            if ((world.adj[node]?.length || 0) < 3) continue;
            const dist = 3.8 + e.w * 0.27;
            if (dist + 1.5 > L * 0.5) continue;
            const sgn = end === 0 ? 1 : -1;
            const ccx = world.nodeX[node] + dx * sgn * dist;
            const ccz = world.nodeY[node] + dz * sgn * dist;
            const usable = e.w - 1.8;
            if (usable < 2.2) continue;
            const step = 0.96;
            const count = Math.max(2, Math.floor(usable / step));
            const y = roadY(e.cls) + 0.0085;
            for (let k = 0; k < count; k++) {
              const lat = (k - (count - 1) / 2) * step;
              markQuad(ccx + px * lat, ccz + pz * lat, dx, dz, 1.3, 0.225, y);
            }
          }
        }
      }
    }
    upNormals(sidewalkPos.length / 3, sidewalkNormals);
    upNormals(roadPos.length / 3, roadNormals);
    upNormals(markingPos.length / 3, markingNormals);

    // Subtle tiled grain maps keep tarmac and paving from looking like flat plastic.
    this.roadTex = makeGrainTexture(212, 43, 13);
    this.sideTex = makeGrainTexture(228, 27, 41);
    const sidewalkGeo = makeGeometry(sidewalkPos, sidewalkNormals, sidewalkCol, null, sidewalkUv);
    const sidewalkMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: this.sideTex, roughness: 0.9, metalness: 0 });
    this.sidewalkMesh = new THREE.Mesh(sidewalkGeo, sidewalkMat);
    this.sidewalkMesh.name = 'sidewalks';
    this.sidewalkMesh.receiveShadow = true;
    this.group.add(this.sidewalkMesh);

    this.roadKinds = new Uint8Array(roadKinds);
    const roadGeo = makeGeometry(roadPos, roadNormals, roadCol, null, roadUv);
    this.roadMat = new THREE.MeshStandardMaterial({
      vertexColors: true, map: this.roadTex, roughness: 0.86, metalness: 0.04, envMapIntensity: 0.55,
    });
    this.roadMesh = new THREE.Mesh(roadGeo, this.roadMat);
    this.roadMesh.name = 'roads';
    this.roadMesh.receiveShadow = true;
    this.group.add(this.roadMesh);

    const markingGeo = makeGeometry(markingPos, markingNormals, null, null, null);
    const markingMat = new THREE.MeshBasicMaterial({
      color: '#fff3d8', transparent: true, opacity: 0.86, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    this.markingMesh = new THREE.Mesh(markingGeo, markingMat);
    this.markingMesh.name = 'road-markings';
    this.markingMesh.renderOrder = 1;
    this.group.add(this.markingMesh);
    void markingCol;

    /* ------------------------------ Buildings ------------------------------ */
    const accent = world.missions.map((m) => ({ x: m.x, y: m.y }));
    const bPos: number[] = [], bNorm: number[] = [], bCol: number[] = [], bFac: number[] = [];
    const detailWall = WALL_COLORS.map((c) => c.clone().multiplyScalar(0.78));
    const detailRoof = ROOF_COLORS.map((c) => c.clone().multiplyScalar(0.86));
    const darkMetal = new THREE.Color('#5e666c');
    const darkMetal2 = new THREE.Color('#444c54');
    const pushPrism = (
      corners: [number, number][], y0: number, y1: number,
      wallC: THREE.Color, roofC: THREE.Color, seed: number,
    ) => {
      let cx = 0, cz = 0;
      for (const c of corners) { cx += c[0]; cz += c[1]; }
      cx /= corners.length; cz /= corners.length;
      for (let i = 0; i < corners.length; i++) {
        const a = corners[i], b = corners[(i + 1) % corners.length];
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const len = Math.hypot(dx, dz) || 1;
        let nx = dz / len, nz = -dx / len;
        if (nx * ((a[0] + b[0]) / 2 - cx) + nz * ((a[1] + b[1]) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
        const v = [
          { x: a[0], y: y0, z: a[1], u: 0 },
          { x: b[0], y: y0, z: b[1], u: len },
          { x: b[0], y: y1, z: b[1], u: len },
          { x: a[0], y: y1, z: a[1], u: 0 },
        ];
        const c1 = crossWall(v[0], v[1], v[2]);
        const flip = c1.x * nx + c1.z * nz < 0;
        const order = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
        for (const k of order) {
          const vv = v[k];
          bPos.push(vv.x, vv.y, vv.z);
          bNorm.push(nx, 0, nz);
          bCol.push(wallC.r, wallC.g, wallC.b);
          bFac.push(-1, seed + 3.7, 0);
        }
      }
      const crossY = (corners[1][1] - corners[0][1]) * (corners[2][0] - corners[0][0]) - (corners[1][0] - corners[0][0]) * (corners[2][1] - corners[0][1]);
      const order = crossY >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      for (const k of order) {
        const c = corners[k];
        bPos.push(c[0], y1, c[1]);
        bNorm.push(0, 1, 0);
        bCol.push(roofC.r, roofC.g, roofC.b);
        bFac.push(-1, seed + 3.7, 0);
      }
    };
    const pushRoofBox = (
      cx: number, cz: number, sx: number, sz: number, y0: number, y1: number,
      wallC: THREE.Color, roofC: THREE.Color, seed: number,
    ) => {
      const hw = sx / 2, hd = sz / 2;
      pushPrism([[cx - hw, cz - hd], [cx + hw, cz - hd], [cx + hw, cz + hd], [cx - hw, cz + hd]], y0, y1, wallC, roofC, seed);
    };
    for (const b of world.buildings) {
      const pts = b.pts;
      const n = pts.length / 2;
      if (n < 3) continue;
      const signed = polyAreaSigned(pts);
      if (Math.abs(signed) < 4) continue;
      const isAccent = b.landmark || accent.some((m) => pointInPoly(m.x, m.y, pts) || Math.hypot(m.x - b.cx, m.y - b.cy) < 15);
      let h = b.h ?? 10;
      h = clamp(isAccent ? Math.max(h, 12) : h, 3.4, 210);
      const seed = rand(b.idx * 17 + 3) * 100;
      const wall = isAccent ? ACCENT_WALL : WALL_COLORS[b.colorIdx % WALL_COLORS.length];
      const roof = isAccent ? ACCENT_ROOF : ROOF_COLORS[b.colorIdx % ROOF_COLORS.length];

      // Walls: one quad per polygon edge, with continuous facade U coordinate.
      let u = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = pts[i * 2], az = pts[i * 2 + 1], bx = pts[j * 2], bz = pts[j * 2 + 1];
        const dx = bx - ax, dz = bz - az;
        const len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        let nx = dz / len, nz = -dx / len;
        const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
        if (nx * (mx - b.cx) + nz * (mz - b.cy) < 0) { nx = -nx; nz = -nz; }
        // Give every building a few centimetres of depth separation so dense blocks don't z-fight at distance.
        const boff = 0.02 + (b.idx % 7) * 0.02;
        // Outward normal & consistent CCW winding.
        const v = [
          { x: ax + nx * boff, y: 0, z: az + nz * boff, u },
          { x: bx + nx * boff, y: 0, z: bz + nz * boff, u: u + len },
          { x: bx + nx * boff, y: h, z: bz + nz * boff, u: u + len },
          { x: ax + nx * boff, y: h, z: az + nz * boff, u },
        ];
        // v0 -> v1 -> v2 cross.y-ish; compute triangle normal in xz against outward.
        const c1 = crossWall(v[0], v[1], v[2]);
        const flip = c1.x * nx + c1.z * nz < 0;
        const order = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
        for (const k of order) {
          const vv = v[k];
          bPos.push(vv.x, vv.y, vv.z);
          bNorm.push(nx, 0, nz);
          bCol.push(wall.r, wall.g, wall.b);
          bFac.push(vv.u, vv.y, seed);
        }
        u += len;
      }

      // Roof triangulation.
      const contour = [] as THREE.Vector2[];
      for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(pts[i * 2], pts[i * 2 + 1]));
      let faces: number[][];
      try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch { faces = []; }
      if (!faces.length) {
        for (let i = 1; i + 1 < n; i++) faces.push([0, i, i + 1]);
      }
      for (const f of faces) {
        let a = contour[f[0]], c = contour[f[1]], d = contour[f[2]];
        // Upward winding for (X, Z) plane.
        const crossY = (c.y - a.y) * (d.x - a.x) - (c.x - a.x) * (d.y - a.y);
        let tri = [a, c, d];
        if (crossY < 0) tri = [a, d, c];
        for (const v of tri) {
          bPos.push(v.x, h, v.y);
          bNorm.push(0, 1, 0);
          bCol.push(roof.r, roof.g, roof.b);
          bFac.push(-1, seed, 0);
        }
      }

      // Rooftop life: plant boxes, water tanks, penthouses, antennas and landmark crowns.
      const bw = b.maxX - b.minX, bd = b.maxY - b.minY;
      const paletteIdx = b.colorIdx % WALL_COLORS.length;
      if (isAccent) {
        const cw = Math.max(2.4, Math.min(bw * 0.46, 15)), cd = Math.max(2.4, Math.min(bd * 0.46, 15));
        pushRoofBox(b.cx, b.cy, cw, cd, h, h + 3.2, ACCENT_WALL, ACCENT_ROOF, seed);
        if (h >= 18) {
          const spireH = Math.min(18, 5 + h * 0.14);
          pushRoofBox(b.cx, b.cy, 0.52, 0.52, h + 3.2, h + 3.2 + spireH, ACCENT_WALL, ACCENT_ROOF, seed);
        }
      } else if (b.area > 130) {
        const boxes = b.area > 1600 ? 3 : b.area > 520 ? 2 : 1;
        let placed = 0;
        for (let k = 0; k < boxes * 4 && placed < boxes; k++) {
          const rx = b.cx + (rand(b.idx * 13 + k * 29 + 5) - 0.5) * bw * 0.44;
          const rz = b.cy + (rand(b.idx * 17 + k * 31 + 7) - 0.5) * bd * 0.44;
          if (!pointInPoly(rx, rz, pts)) continue;
          const sx = 1.6 + rand(b.idx * 7 + k * 11 + 1) * 2.9;
          const sz = 1.4 + rand(b.idx * 19 + k * 13 + 3) * 2.4;
          const bh = 1.0 + rand(b.idx * 23 + k * 17 + 9) * 1.9 + (h > 45 ? 1.1 : 0);
          const isMetal = rand(b.idx * 5 + k * 3 + 2) > 0.55;
          pushRoofBox(rx, rz, sx, sz, h, h + bh, isMetal ? darkMetal : detailWall[paletteIdx], isMetal ? darkMetal2 : detailRoof[paletteIdx], seed);
          placed++;
        }
        if (h > 44 && b.area > 360) {
          const ph = h > 90 ? 5.2 : 3.3;
          const pW = Math.max(2, Math.min(bw * 0.34, 7.5)), pD = Math.max(2, Math.min(bd * 0.34, 7.5));
          pushRoofBox(b.cx, b.cy, pW, pD, h, h + ph, detailWall[paletteIdx], detailRoof[paletteIdx], seed);
          if (rand(b.idx * 41 + 13) > 0.36) {
            const sp = 4.5 + rand(b.idx * 43 + 7) * (h > 90 ? 12 : 6);
            pushRoofBox(b.cx, b.cy, 0.34, 0.34, h + ph, h + ph + sp, darkMetal, darkMetal2, seed);
          }
        }
      }
    }

    const buildingGeo = makeGeometry(bPos, bNorm, bCol, bFac, null);
    this.buildingUniforms.uNight.value = 0;
    const buildingMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.0 });
    buildingMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.buildingUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nattribute vec3 aFacade;\nvarying vec3 vFacade;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvFacade = aFacade;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vFacade;
uniform float uNight;
uniform float uSnow;
uniform float uWinGlow;
float wdHash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
float wdWall = step(0.0, vFacade.x);
float wdWin = 0.0;
vec3 wdEmis = vec3(0.0);
if (wdWall > 0.5) {
  float wu = vFacade.x;
  float wy = vFacade.y;
  // Quantise the per-building seed: tiny interpolation wobble across a wall must never flip a style branch.
  float wseed = floor(vFacade.z * 8.0 + 0.5) / 8.0;
  bool shop = wy < 3.5;
  float bseed = wdHash21(vec2(wseed, wseed * 0.31 + 1.0));
  float cw;
  float ch;
  float xmin;
  float xmax;
  float ymin;
  float ymax;
  float style = 0.0;
  if (shop) {
    cw = 3.6; ch = 3.5; xmin = 0.07; xmax = 0.93; ymin = 0.16; ymax = 0.84;
  } else {
    style = fract(bseed * 7.31 + 0.17);
    if (style < 0.36) { cw = 2.55; ch = 3.05; xmin = 0.25; xmax = 0.75; ymin = 0.3; ymax = 0.77; }
    else if (style < 0.58) { cw = 4.2; ch = 3.15; xmin = 0.03; xmax = 0.97; ymin = 0.36; ymax = 0.72; }
    else if (style < 0.82) { cw = 1.75; ch = 2.9; xmin = 0.08; xmax = 0.92; ymin = 0.1; ymax = 0.9; }
    else { cw = 2.05; ch = 3.25; xmin = 0.31; xmax = 0.69; ymin = 0.34; ymax = 0.66; }
  }
  float yy = shop ? wy : (wy - 3.5);
  vec2 cell = vec2(floor(wu / cw), floor(yy / ch));
  vec2 ff = vec2(fract(wu / cw), fract(yy / ch));
  // Analytic anti-aliasing: derivative-aware window mask, and a fade to average coverage
  // once facade cells shrink toward pixel size (kills distant stipple/moire noise).
  vec2 fw = vec2(fwidth(wu) / cw, fwidth(yy) / ch);
  vec2 aa = fw * 0.85 + 1e-4;
  float detail = max(fw.x, fw.y);
  float farFade = smoothstep(0.24, 0.58, detail);
  float winX = smoothstep(xmin - aa.x, xmin + aa.x, ff.x) * (1.0 - smoothstep(xmax - aa.x, xmax + aa.x, ff.x));
  float winY = smoothstep(ymin - aa.y, ymin + aa.y, ff.y) * (1.0 - smoothstep(ymax - aa.y, ymax + aa.y, ff.y));
  float win = winX * winY;
  if (shop) {
    // Mullioned shopfront: a centre door post and a transom bar break up big ground-floor glass.
    float door = smoothstep(0.44, 0.47, ff.x) * (1.0 - smoothstep(0.53, 0.56, ff.x));
    float transom = smoothstep(0.745, 0.765, ff.y) * (1.0 - smoothstep(0.795, 0.815, ff.y));
    win *= (1.0 - door) * (1.0 - transom * 0.9);
  }
  float mull = 1.0;
  if (style >= 0.36 && style < 0.58 && !shop) {
    float mAA = fwidth(ff.x * 3.0) * 0.7 + 1e-4;
    mull = 0.05 + 0.95 * smoothstep(0.5 - mAA, 0.5 + mAA, fract(ff.x * 3.0));
    mull = mix(mull, 0.52, farFade);
  }
  float avgWin = (xmax - xmin) * (ymax - ymin);
  win = mix(win, avgWin, farFade);
  float h1 = wdHash21(cell + vec2(wseed * 0.37, wseed * 0.61));
  float h2 = wdHash21(cell * 1.7 + vec2(wseed * 0.53 + 11.0, wseed * 0.91 + 7.0));
  h1 = mix(h1, 0.42, farFade);
  h2 = mix(h2, 0.55, farFade);
  wdWin = win * mull;
  float glassy = (style >= 0.36 && style < 0.82) ? 1.0 : 0.0;
  vec3 dayGlass = mix(vec3(0.055, 0.095, 0.145), vec3(0.08, 0.15, 0.225), glassy) * (0.7 + 0.6 * h2) + vec3(0.045, 0.07, 0.095) * ff.y;
  vec3 nightGlass = vec3(0.012, 0.018, 0.032);
  float lit = step(0.28 + bseed * 0.36, h1) * step(0.09, bseed);
  vec3 warm = mix(vec3(1.0, 0.48, 0.18), vec3(1.0, 0.82, 0.52), h2);
  if (shop) {
    lit = step(0.34, h1);
    warm = mix(warm, vec3(0.42, 0.88, 1.0), step(0.9, h2));
  }
  wdEmis = warm * lit * win * mull * uNight * mix(0.72, 1.2, h2) * uWinGlow;
  vec3 glass = mix(dayGlass, nightGlass, uNight);
  diffuseColor.rgb = mix(diffuseColor.rgb, glass, win * mull * (0.86 + 0.08 * glassy));
  // Floor ledges, street-level grime and cornice shadow.
  float band = smoothstep(0.9, 1.0, ff.y) * (1.0 - farFade);
  diffuseColor.rgb *= 1.0 - band * 0.12;
  diffuseColor.rgb *= 0.8 + 0.2 * smoothstep(0.0, 2.4, wy);
  // Striped shop awnings above the ground floor windows.
  float awnSeed = wdHash21(vec2(cell.x + wseed * 0.7, 5.1));
  awnSeed = mix(awnSeed, 0.45, farFade);
  float awn = smoothstep(2.9, 2.96, wy) * (1.0 - smoothstep(3.36, 3.42, wy)) * smoothstep(0.38, 0.44, h2);
  awn *= 1.0 - farFade;
  vec3 awnCol = mix(vec3(0.82, 0.22, 0.12), vec3(0.11, 0.42, 0.4), step(0.5, awnSeed));
  awnCol = mix(awnCol, vec3(0.9, 0.58, 0.12), step(0.8, awnSeed));
  float sAA = fwidth(wu * 1.35) * 0.7 + 1e-4;
  float stripes = 0.72 + 0.28 * smoothstep(0.5 - sAA, 0.5 + sAA, fract(wu * 1.35));
  stripes = mix(stripes, 0.86, smoothstep(0.2, 0.5, fwidth(wu * 1.35)));
  diffuseColor.rgb = mix(diffuseColor.rgb, awnCol * stripes, awn * 0.94);
  wdEmis += awnCol * awn * 0.1 * uNight;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.89, 0.92), uSnow * 0.16 * (1.0 - win) * (1.0 - awn));
} else {
  float roofN = wdHash21(vec2(vFacade.y * 1.7, 3.1));
  diffuseColor.rgb *= 0.86 + 0.2 * roofN;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 0.96), uSnow * 0.82);
}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
if (wdWall > 0.5 && wdWin > 0.5) roughnessFactor = 0.16;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += wdEmis;`);
    };
    buildingMat.customProgramCacheKey = () => 'worlddrive-buildings-v1';
    this.buildingMat = buildingMat;
    const buildingMesh = new THREE.Mesh(buildingGeo, buildingMat);
    buildingMesh.name = 'buildings';
    buildingMesh.castShadow = true;
    buildingMesh.receiveShadow = true;
    this.group.add(buildingMesh);

    /* ------------------------------ Trees ------------------------------ */
    const treeCount = Math.floor(world.trees.length / 2);
    this.hasTrees = treeCount > 0;
    if (this.hasTrees) {
      const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 2.7, 6);
      trunkGeo.translate(0, 1.35, 0);
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#6d513c', roughness: 0.95, metalness: 0 });
      const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
      trunkMesh.frustumCulled = false;
      trunkMesh.castShadow = false;
      trunkMesh.receiveShadow = true;

      const blobs: THREE.BufferGeometry[] = [];
      const addBlob = (r: number, x: number, y: number, z: number) => {
        const g = new THREE.IcosahedronGeometry(r, 0);
        g.scale(1, 0.95, 1);
        g.translate(x, y, z);
        blobs.push(g);
      };
      addBlob(1.45, 0, 4.0, 0);
      addBlob(1.0, 0.9, 3.35, 0.25);
      addBlob(0.92, -0.75, 3.45, -0.45);
      addBlob(0.82, 0.05, 4.82, -0.2);
      const crownGeo = mergeGeometries(blobs, false) || blobs[0];
      const crownMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, metalness: 0, flatShading: true });
      const crownMesh = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
      crownMesh.frustumCulled = false;
      crownMesh.castShadow = true;
      crownMesh.receiveShadow = false;
      this.treeMat = crownMat;

      const mat4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const eul = new THREE.Euler();
      const pos = new THREE.Vector3();
      const scl = new THREE.Vector3();
      const col = new THREE.Color();
      for (let i = 0; i < treeCount; i++) {
        const x = world.trees[i * 2], z = world.trees[i * 2 + 1];
        const s = 0.78 + rand(i * 23 + 5) * 0.62;
        const sq = 0.9 + rand(i * 29 + 11) * 0.22;
        eul.set(0, rand(i * 37 + 3) * Math.PI * 2, 0);
        q.setFromEuler(eul);
        pos.set(x, 0, z);
        scl.set(s * sq, s, s * sq);
        mat4.compose(pos, q, scl);
        trunkMesh.setMatrixAt(i, mat4);
        const s2 = s * (0.94 + rand(i * 17 + 9) * 0.14);
        scl.set(s2, s2 * (0.94 + rand(i * 13 + 1) * 0.16), s2);
        mat4.compose(pos, q, scl);
        crownMesh.setMatrixAt(i, mat4);
        col.set(DAY_TREES[i % DAY_TREES.length]);
        crownMesh.setColorAt(i, col);
      }
      trunkMesh.instanceMatrix.needsUpdate = true;
      crownMesh.instanceMatrix.needsUpdate = true;
      if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;
      trunkMesh.computeBoundingSphere();
      crownMesh.computeBoundingSphere();
      this.treeTrunkMesh = trunkMesh;
      this.treeCrownMesh = crownMesh;
      this.group.add(trunkMesh, crownMesh);
    } else {
      this.treeMat = new THREE.MeshStandardMaterial({ color: '#ffffff' });
    }

    /* ------------------------------ Street lamps ------------------------------ */
    {
      const lampPts: { x: number; y: number; angle: number }[] = [];
      for (const r of world.roads) {
        if (r.cls <= 1 || r.length < 18) continue;
        const spacing = r.cls <= 4 ? 34 : 31;
        let acc = spacing * 0.45;
        let side = 1;
        for (let i = 0; i + 3 < r.pts.length; i += 2) {
          const x1 = r.pts[i], y1 = r.pts[i + 1], x2 = r.pts[i + 2], y2 = r.pts[i + 3];
          const dx = x2 - x1, dy = y2 - y1;
          const segLen = Math.hypot(dx, dy);
          if (segLen < 0.01) continue;
          while (acc <= segLen) {
            const t = acc / segLen;
            const px = x1 + dx * t, py = y1 + dy * t;
            const ang = Math.atan2(dy, dx);
            const off = r.width / 2 + 1.05;
            const nx = -Math.sin(ang), ny = Math.cos(ang); // left of the road direction
            const lx = px + nx * off * side, ly = py + ny * off * side;
            // Local +Z of a lamp rotated by Y=angle points along (sin(angle), cos(angle)).
            // Arm reaches from the lamp back toward the road centre.
            const armLx = -nx * side, armLz = -ny * side;
            if (!world.isInsideBuilding(lx, ly, 0.05)) {
              lampPts.push({ x: lx, y: ly, angle: Math.atan2(armLx, armLz) });
            } else {
              const rx = px - nx * off * side, ry = py - ny * off * side;
              const armRx = nx * side, armRz = ny * side;
              if (!world.isInsideBuilding(rx, ry, 0.05)) lampPts.push({ x: rx, y: ry, angle: Math.atan2(armRx, armRz) });
            }
            side = -side;
            acc += spacing;
          }
          acc -= segLen;
        }
      }
      const cap = 1500;
      let chosen = lampPts;
      if (lampPts.length > cap) {
        const step = lampPts.length / cap;
        chosen = Array.from({ length: cap }, (_, i) => lampPts[Math.floor(i * step)]);
      }
      this.lamps = chosen;
      if (chosen.length) {
        const poleParts: THREE.BufferGeometry[] = [];
        const pole = new THREE.CylinderGeometry(0.07, 0.11, 5.25, 5);
        pole.translate(0, 2.625, 0);
        poleParts.push(pole);
        const arm = new THREE.BoxGeometry(0.08, 0.08, 1.15);
        arm.translate(0, 5.2, 0.52);
        poleParts.push(arm);
        const poleGeo = mergeGeometries(poleParts, false) || pole;
        const poleMat = new THREE.MeshStandardMaterial({ color: '#263331', roughness: 0.6, metalness: 0.5 });
        const poles = new THREE.InstancedMesh(poleGeo, poleMat, chosen.length);
        poles.frustumCulled = false;
        const globeGeo = new THREE.SphereGeometry(0.25, 8, 6);
        const globeMat = new THREE.MeshBasicMaterial({ color: '#ffe1a6', toneMapped: false });
        const globes = new THREE.InstancedMesh(globeGeo, globeMat, chosen.length);
        globes.frustumCulled = false;

        const poolTex = makeRadialTexture('rgba(255,214,150,0.95)', 'rgba(255,196,120,0.35)', 'rgba(255,180,90,0)');
        const poolGeo = new THREE.PlaneGeometry(15, 15);
        poolGeo.rotateX(-Math.PI / 2);
        const poolMat = new THREE.MeshBasicMaterial({
          map: poolTex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending,
          depthWrite: false, toneMapped: false, color: '#ffd9a0',
        });
        const pools = new THREE.InstancedMesh(poolGeo, poolMat, chosen.length);
        pools.frustumCulled = false;
        pools.renderOrder = 2;

        const mat4 = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const eul = new THREE.Euler();
        const pos = new THREE.Vector3();
        const one = new THREE.Vector3(1, 1, 1);
        for (let i = 0; i < chosen.length; i++) {
          const l = chosen[i];
          eul.set(0, l.angle, 0);
          q.setFromEuler(eul);
          pos.set(l.x, 0, l.y);
          mat4.compose(pos, q, one);
          poles.setMatrixAt(i, mat4);
          const gx = l.x + Math.sin(l.angle) * 1.05;
          const gz = l.y + Math.cos(l.angle) * 1.05;
          pos.set(gx, 5.18, gz);
          mat4.compose(pos, q, one);
          globes.setMatrixAt(i, mat4);
          pos.set(gx, 0.089, gz);
          mat4.compose(pos, q, one);
          pools.setMatrixAt(i, mat4);
        }
        poles.instanceMatrix.needsUpdate = true;
        globes.instanceMatrix.needsUpdate = true;
        pools.instanceMatrix.needsUpdate = true;
        poles.computeBoundingSphere(); globes.computeBoundingSphere(); pools.computeBoundingSphere();
        this.group.add(poles, globes, pools);
        this.lampPoleMesh = poles;
        this.lampGlobeMesh = globes;
        this.lampPoolMesh = pools;
        this.lampPoolMat = poolMat;
        this.lampGlobeMat = globeMat;
      }
    }

    // Initial theme.
    this.applyLook({ day: true, condition: 'clear', lampsOn: false });
  }

  /* ------------------------------ Theme updates ------------------------------ */

  applyLook(look: CityLook): void {
    const { day, condition } = look;
    const snow = condition === 'snow';
    const wet = condition === 'rain' || condition === 'thunder' || condition === 'drizzle';
    const key = `${day ? 'd' : 'n'}|${condition}|${look.lampsOn ? 'l' : 'x'}`;
    const colors = computeLookColors(look);
    this.currentColors = colors;

    // Vertex-colored surfaces only need repainting when lighting/weather changes.
    if (key !== this.lookKey) {
      this.lookKey = key;
      fillByKind(this.roadMesh.geometry.getAttribute('color') as THREE.BufferAttribute, this.roadKinds, colors.roads);
      fillByKind(this.areaMesh.geometry.getAttribute('color') as THREE.BufferAttribute, this.areaKinds, colors.areas);
      fillByKind(this.waterMesh.geometry.getAttribute('color') as THREE.BufferAttribute, this.waterKinds, [colors.water, colors.waterway]);

      const sideArr = (this.sidewalkMesh.geometry.getAttribute('color') as THREE.BufferAttribute).array as Float32Array;
      const sc = colors.sidewalk;
      for (let i = 0; i < sideArr.length; i += 3) { sideArr[i] = sc.r; sideArr[i + 1] = sc.g; sideArr[i + 2] = sc.b; }
      (this.sidewalkMesh.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;

      (this.markingMesh.material as THREE.MeshBasicMaterial).color.copy(colors.marking);
      (this.markingMesh.material as THREE.MeshBasicMaterial).opacity = colors.markingOpacity;

      if (this.treeCrownMesh) {
        const c = new THREE.Color();
        const count = this.treeCrownMesh.count;
        for (let i = 0; i < count; i++) {
          c.copy(colors.trees[i % colors.trees.length]);
          this.treeCrownMesh.setColorAt(i, c);
        }
        if (this.treeCrownMesh.instanceColor) this.treeCrownMesh.instanceColor.needsUpdate = true;
      }
    }

    this.groundMat.color.copy(colors.ground);
    this.groundMat.roughness = snow ? 0.82 : wet ? 0.55 : 0.96;
    this.groundMat.metalness = wet && !snow ? 0.1 : 0;
    this.groundMat.envMapIntensity = wet ? 0.9 : 0.35;

    // Tarmac grip look: glossy in rain, chalky in snow.
    if (snow) {
      this.roadMat.roughness = 0.62; this.roadMat.metalness = 0.05; this.roadMat.envMapIntensity = 0.7;
    } else if (wet) {
      const k = condition === 'drizzle' ? 0.55 : 1;
      this.roadMat.roughness = 0.72 - 0.5 * k; this.roadMat.metalness = 0.04 + 0.2 * k; this.roadMat.envMapIntensity = 0.6 + 0.9 * k;
    } else {
      this.roadMat.roughness = 0.86; this.roadMat.metalness = 0.04; this.roadMat.envMapIntensity = day ? 0.5 : 0.75;
    }
    const sideMat = this.sidewalkMesh.material as THREE.MeshStandardMaterial;
    sideMat.roughness = wet && !snow ? 0.5 : 0.9;
    sideMat.metalness = wet && !snow ? 0.1 : 0;
    sideMat.envMapIntensity = wet ? 0.9 : 0.35;

    this.waterMat.roughness = wet ? 0.1 : 0.16;
    this.waterMat.envMapIntensity = day ? 1.25 : 1.6;

    // Building windows & snow caps.
    this.buildingUniforms.uNight.value = day ? 0 : 1;
    this.buildingUniforms.uSnow.value = snow ? 1 : 0;
    this.buildingUniforms.uWinGlow.value = condition === 'thunder' ? 1.12 : 1.0;
    this.buildingMat.roughness = snow ? 0.9 : 0.86;

    // Lamps: warm globes + additive ground pools when on.
    if (this.lampGlobeMesh && this.lampPoolMesh) {
      this.lampGlobeMesh.visible = true;
      this.lampPoolMesh.visible = look.lampsOn;
      if (this.lampGlobeMat) {
        if (look.lampsOn) this.lampGlobeMat.color.setRGB(look.storm ? 2.3 : 2.5, look.storm ? 1.55 : 1.85, 0.95);
        else this.lampGlobeMat.color.set(day ? '#b9bdb4' : '#6f7a7c');
      }
      if (this.lampPoolMat) this.lampPoolMat.opacity = look.storm ? 0.48 : 0.34;
    }
  }

  /** Animate water normals and other tiny ambient motions. */
  update(dt: number, time: number): void {
    this.time = time;
    this.waterNormal.offset.set(time * 0.011, time * 0.017);
    // Keep the normal map matrix in sync if three changes semantics.
    this.waterNormal.needsUpdate = false;
    void dt;
  }

  dispose(): void {
    this.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    this.groundTex.dispose();
    this.waterNormal.dispose();
    this.roadTex.dispose();
    this.sideTex.dispose();
    const mats = new Set<THREE.Material>();
    this.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(m)) m.forEach((x) => mats.add(x));
      else if (m) mats.add(m);
    });
    for (const m of mats) {
      const anyM = m as THREE.MeshStandardMaterial;
      anyM.map?.dispose();
      m.dispose();
    }
  }
}
