import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Condition } from '../types';
import type { Game } from './engine';
import { CityScene } from './city3d';
import { CAR_PAINTS, buildCarModel, animateCarModel, type BuiltCar } from './carModel';
import { TRAFFIC_COLORS } from './traffic';
import { TAU, angleDelta, clamp, damp, lerp, rand, smoothstep } from '../utils';

export { CAR_PAINTS };

/* ================================================================ Theme ================================================================ */

interface ThemeCfg {
  zenith: THREE.Color;
  mid: THREE.Color;
  horizon: THREE.Color;
  cloudColor: THREE.Color;
  cloud: number;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  exposure: number;
  fogColor: THREE.Color;
  fogDensity: number;
  bloom: number;
  bloomThreshold: number;
  bloomRadius: number;
  moon: number;
  lampsOn: boolean;
  envGround: THREE.Color;
  headlights: boolean;
}

const themeCache = new Map<string, ThemeCfg>();
const col = (hex: string) => new THREE.Color(hex);

function buildTheme(day: boolean, cond: Condition): ThemeCfg {
  const key = `${day ? 'd' : 'n'}-${cond}`;
  const hit = themeCache.get(key);
  if (hit) return hit;

  const base: ThemeCfg = {
    zenith: col('#26699d'), mid: col('#6daac5'), horizon: col('#f2d3ac'), cloudColor: col('#fff1de'), cloud: 0.3,
    sunDir: new THREE.Vector3(0.48, 0.52, 0.4).normalize(), sunColor: col('#ffe4bd'), sunIntensity: 2.35,
    hemiSky: col('#a9d0ee'), hemiGround: col('#8f7d68'), hemiIntensity: 0.48, exposure: 0.92,
    fogColor: col('#e2ceb7'), fogDensity: 0.0018, bloom: 0.22, bloomThreshold: 1.12, bloomRadius: 0.3, moon: 0,
    lampsOn: false, envGround: col('#776b5b'), headlights: false,
  };
  const nightBase: ThemeCfg = {
    zenith: col('#030712'), mid: col('#0a1730'), horizon: col('#1a2e4b'), cloudColor: col('#263650'), cloud: 0.24,
    sunDir: new THREE.Vector3(0.36, 0.56, 0.32).normalize(), sunColor: col('#9fb8ff'), sunIntensity: 0.52,
    hemiSky: col('#334d84'), hemiGround: col('#121a2c'), hemiIntensity: 0.6, exposure: 1.14,
    fogColor: col('#0b1627'), fogDensity: 0.0028, bloom: 0.56, bloomThreshold: 1.02, bloomRadius: 0.38, moon: 1,
    lampsOn: true, envGround: col('#060b14'), headlights: true,
  };
  const set = (o: Partial<ThemeCfg>) => Object.assign(base, o);

  if (day) {
    switch (cond) {
      case 'partly':
        set({ cloud: 0.55, zenith: col('#3373a1'), mid: col('#82b1c8'), horizon: col('#eed4b7'), cloudColor: col('#f6f2ea'), sunIntensity: 1.95, hemiIntensity: 0.52, fogColor: col('#ddcdb9'), fogDensity: 0.0022, bloom: 0.18 });
        break;
      case 'overcast':
        set({ zenith: col('#526974'), mid: col('#83959b'), horizon: col('#bdc5c1'), cloudColor: col('#bac3c6'), cloud: 0.88, sunDir: new THREE.Vector3(0.2, 0.8, 0.1).normalize(), sunColor: col('#eef0ea'), sunIntensity: 0.7, hemiSky: col('#ccd9de'), hemiGround: col('#858d89'), hemiIntensity: 0.72, exposure: 0.9, fogColor: col('#b3bdbb'), fogDensity: 0.0045, bloom: 0.15, lampsOn: true, headlights: true });
        break;
      case 'fog':
        set({ zenith: col('#788c95'), mid: col('#a0afb2'), horizon: col('#c8cfcb'), cloudColor: col('#c1c9c7'), cloud: 0.82, sunIntensity: 0.5, hemiSky: col('#ccd6d8'), hemiGround: col('#8f9794'), hemiIntensity: 0.8, exposure: 0.88, fogColor: col('#bfc8c4'), fogDensity: 0.014, bloom: 0.12, lampsOn: true, headlights: true });
        break;
      case 'drizzle':
        set({ zenith: col('#566f7e'), mid: col('#8498a1'), horizon: col('#b4c0c1'), cloudColor: col('#aab7ba'), cloud: 0.88, sunIntensity: 0.7, hemiSky: col('#bfcfd4'), hemiGround: col('#758285'), hemiIntensity: 0.72, exposure: 0.88, fogColor: col('#a4b1b3'), fogDensity: 0.006, bloom: 0.14, lampsOn: true, headlights: true });
        break;
      case 'rain':
        set({ zenith: col('#455e6e'), mid: col('#718690'), horizon: col('#9fadb0'), cloudColor: col('#919fa7'), cloud: 0.95, sunColor: col('#dbe4e4'), sunIntensity: 0.45, hemiSky: col('#b4c5cd'), hemiGround: col('#64747a'), hemiIntensity: 0.72, exposure: 0.86, fogColor: col('#8c9ca2'), fogDensity: 0.0068, bloom: 0.17, lampsOn: true, headlights: true });
        break;
      case 'thunder':
        set({ zenith: col('#27343f'), mid: col('#4a5a65'), horizon: col('#74828a'), cloudColor: col('#5e6d76'), cloud: 0.99, sunIntensity: 0.3, hemiSky: col('#9fb1bc'), hemiGround: col('#535f65'), hemiIntensity: 0.56, exposure: 0.82, fogColor: col('#67767e'), fogDensity: 0.0095, bloom: 0.2, lampsOn: true, headlights: true });
        break;
      case 'snow':
        set({ zenith: col('#8299ad'), mid: col('#afc2cf'), horizon: col('#dfe6e9'), cloudColor: col('#d7e1e6'), cloud: 0.86, sunDir: new THREE.Vector3(0.3, 0.7, 0.25).normalize(), sunColor: col('#fff4e4'), sunIntensity: 0.8, hemiSky: col('#d4e0e8'), hemiGround: col('#9ea8ad'), hemiIntensity: 0.85, exposure: 0.92, fogColor: col('#d2dce1'), fogDensity: 0.0075, bloom: 0.13, lampsOn: true, headlights: true });
        break;
      case 'clear':
      default:
        break;
    }
    themeCache.set(key, base);
    return base;
  }

  Object.assign(base, nightBase);
  switch (cond) {
    case 'partly':
      set({ cloud: 0.44, horizon: col('#1c304d'), sunIntensity: 0.45, hemiIntensity: 0.58, fogColor: col('#0d1828'), fogDensity: 0.0034, bloom: 0.54 });
      break;
    case 'overcast':
      set({ zenith: col('#070e1a'), mid: col('#101c2e'), horizon: col('#1d2c40'), cloudColor: col('#253448'), cloud: 0.9, sunIntensity: 0.24, hemiSky: col('#3d527a'), hemiGround: col('#121a29'), hemiIntensity: 0.56, exposure: 1.14, fogColor: col('#0e1a29'), fogDensity: 0.0052, bloom: 0.52, moon: 0 });
      break;
    case 'fog':
      set({ zenith: col('#1e2c3d'), mid: col('#33445a'), horizon: col('#5a6c7f'), cloudColor: col('#586a7d'), cloud: 0.86, sunIntensity: 0.3, hemiSky: col('#60728f'), hemiGround: col('#1c2534'), hemiIntensity: 0.72, exposure: 1.1, fogColor: col('#33445a'), fogDensity: 0.015, bloom: 0.5, moon: 0 });
      break;
    case 'drizzle':
      set({ zenith: col('#040a14'), mid: col('#0c1829'), horizon: col('#192a3e'), cloudColor: col('#203046'), cloud: 0.9, sunIntensity: 0.22, fogColor: col('#0f1c2d'), fogDensity: 0.0062, bloom: 0.54, moon: 0 });
      break;
    case 'rain':
      set({ zenith: col('#040a14'), mid: col('#0b1626'), horizon: col('#18283b'), cloudColor: col('#1f2e42'), cloud: 0.96, sunIntensity: 0.2, hemiSky: col('#3a4f78'), hemiGround: col('#0f1724'), hemiIntensity: 0.52, exposure: 1.18, fogColor: col('#0e1b2b'), fogDensity: 0.0075, bloom: 0.6, moon: 0 });
      break;
    case 'thunder':
      set({ zenith: col('#02060d'), mid: col('#07101c'), horizon: col('#111d2c'), cloudColor: col('#182435'), cloud: 0.99, sunIntensity: 0.15, hemiSky: col('#33466c'), hemiGround: col('#0d141f'), hemiIntensity: 0.42, exposure: 1.2, fogColor: col('#0a1420'), fogDensity: 0.011, bloom: 0.62, moon: 0 });
      break;
    case 'snow':
      set({ zenith: col('#111c2f'), mid: col('#283850'), horizon: col('#56677c'), cloudColor: col('#4b5d74'), cloud: 0.82, sunDir: new THREE.Vector3(0.32, 0.58, 0.26).normalize(), sunColor: col('#c9d8ff'), sunIntensity: 0.5, hemiSky: col('#5f7399'), hemiGround: col('#283345'), hemiIntensity: 0.75, exposure: 1.12, fogColor: col('#34465d'), fogDensity: 0.008, bloom: 0.44, moon: 0, envGround: col('#161f2c') });
      break;
    case 'clear':
    default:
      break;
  }
  themeCache.set(key, base);
  return base;
}

/* ================================================================ Shaders ================================================================ */

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
}`;

const SKY_FRAG = /* glsl */`
varying vec3 vDir;
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uCloudColor;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform float uCloud;
uniform float uNight;
uniform float uMoon;
uniform float uTime;
uniform float uFlash;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + vec2(11.3, 5.7);
    a *= 0.5;
  }
  return v;
}
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 c = mix(uHorizon, uMid, smoothstep(0.0, 0.26, h));
  c = mix(c, uZenith, smoothstep(0.16, 0.8, h));

  vec3 sd3 = normalize(uSunDir);
  float sd = max(dot(d, sd3), 0.0);
  float clearSky = 1.0 - uCloud * 0.72;
  c += uSunColor * (pow(sd, 800.0) * 3.0 + pow(sd, 28.0) * 0.3) * (0.35 + 0.65 * clearSky);
  float moonDisc = smoothstep(0.9992, 0.99965, sd);
  c = mix(c, vec3(0.94, 0.96, 1.0), moonDisc * uMoon * (1.0 - uCloud * 0.65));

  if (uNight > 0.5 && uCloud < 0.86) {
    vec2 sp = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * vec2(76.0, 88.0);
    vec2 cell = floor(sp);
    float rnd = hash21(cell);
    float star = step(0.972, rnd) * smoothstep(0.6, 0.0, length(fract(sp) - 0.5));
    star *= 0.62 + 0.38 * sin(uTime * 2.1 + rnd * 70.0);
    c += vec3(0.82, 0.9, 1.0) * star * smoothstep(0.03, 0.28, d.y) * (1.0 - uCloud) * 1.5;
  }

  vec2 uv = d.xz / (max(d.y, -0.02) + 0.3) * 0.5 + vec2(uTime * 0.0045, uTime * 0.0016);
  float warp = fbm(uv * 1.4 + 3.0);
  float n = fbm(uv * 1.9 + vec2(warp * 1.15, warp * 0.7));
  float lo = mix(0.6, 0.05, uCloud);
  float hi = mix(0.86, 0.52, uCloud);
  float cover = smoothstep(lo, hi, n) * smoothstep(0.0, 0.16, d.y);
  float shade = fbm(uv * 4.2 + 1.0);
  vec3 cloudCol = uCloudColor * (0.72 + 0.42 * shade);
  cloudCol += uSunColor * pow(sd, 7.0) * 0.16;
  c = mix(c, cloudCol, clamp(cover, 0.0, 0.96));
  c += vec3(0.72, 0.8, 1.0) * uFlash * (0.25 + 0.65 * shade) * smoothstep(-0.02, 0.25, d.y);

  // Seamlessly sink into the fog colour right at the horizon.
  c = mix(uHorizon * 0.82, c, smoothstep(-0.035, 0.075, d.y));
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const PRECIP_VERT = /* glsl */`
uniform float uTime;
uniform float uKind;
uniform float uFall;
uniform float uPR;
uniform vec2 uWind;
uniform vec3 uCenter;
attribute vec3 aBase;
attribute float aRand;
varying float vAlpha;
void main() {
  float snow = step(0.5, uKind);
  float fallSpeed = mix(27.0 + aRand * 15.0, 2.1 + aRand * 2.6, snow) * uFall;
  vec3 box = mix(vec3(74.0, 44.0, 74.0), vec3(62.0, 30.0, 62.0), snow);
  vec3 p = aBase;
  p.y -= uTime * fallSpeed;
  p.x += uTime * uWind.x * mix(1.0, 0.55, snow) + snow * sin(uTime * 0.9 + aRand * 43.0) * 1.7;
  p.z += uTime * uWind.y * mix(1.0, 0.55, snow) + snow * cos(uTime * 0.7 + aRand * 31.0) * 1.3;
  vec3 rel = mod(p - uCenter + box * 0.5, box) - box * 0.5;
  vec3 wp = uCenter + rel;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(1.5, -mv.z);
  float sizePx = mix(16.0 + aRand * 9.0, 5.0 + aRand * 4.5, snow);
  gl_PointSize = clamp(uPR * sizePx * (11.0 / dist) * 1.25, 1.0, 30.0);
  vAlpha = smoothstep(0.7, 3.5, dist) * (1.0 - smoothstep(24.0, 36.0, dist) * 0.5);
}`;

const PRECIP_FRAG = /* glsl */`
uniform float uKind;
uniform float uOpacity;
varying float vAlpha;
void main() {
  vec2 pc = gl_PointCoord - 0.5;
  float a;
  if (uKind < 0.5) {
    float line = abs(pc.x + pc.y * 0.22);
    a = smoothstep(0.07, 0.0, line) * smoothstep(0.5, 0.18, abs(pc.y));
  } else {
    float d = length(pc);
    a = smoothstep(0.5, 0.1, d);
  }
  vec3 c = mix(vec3(0.62, 0.78, 0.98), vec3(0.97, 0.98, 1.0), uKind);
  gl_FragColor = vec4(c, a * uOpacity * vAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const POINT_VERT = /* glsl */`
attribute float aSize;
attribute float aAlpha;
uniform float uScale;
varying float vAlpha;
void main() {
  vAlpha = aAlpha;
  vec4 mv = viewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / max(1.0, -mv.z), 1.5, 160.0);
  gl_Position = projectionMatrix * mv;
}`;

const SMOKE_FRAG = /* glsl */`
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p);
  float a = smoothstep(0.5, 0.06, d);
  gl_FragColor = vec4(uColor, a * a * vAlpha * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const BEAM_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const BEAM_FRAG = /* glsl */`
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  // Clamp before shaping: interpolated UVs can dip a hair below zero at the rim, and pow() of a
  // negative number would poison the bloom mip chain with NaNs.
  float ty = clamp(vUv.y, 0.0, 1.0);
  float fade = ty * ty * sqrt(ty);
  float edge = 0.55 + 0.45 * sin(clamp(vUv.x, 0.0, 1.0) * 3.14159 * 8.0);
  gl_FragColor = vec4(uColor, fade * uOpacity * (0.6 + 0.4 * edge));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/* ================================================================ Textures ================================================================ */

function makeRouteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ff5a2d';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#fff4e2';
  g.lineWidth = 8;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(19, 10); g.lineTo(44, 32); g.lineTo(19, 54);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

function makeBeaconTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#ffffff'; g.lineCap = 'round';
  g.lineWidth = 9;
  g.setLineDash([22, 15]);
  g.beginPath(); g.arc(128, 128, 108, 0, TAU); g.stroke();
  g.setLineDash([]);
  g.lineWidth = 6;
  g.globalAlpha = 0.8;
  g.beginPath(); g.arc(128, 128, 74, 0, TAU); g.stroke();
  g.globalAlpha = 1;
  g.fillStyle = '#ffffff';
  g.save(); g.translate(128, 128); g.rotate(Math.PI / 4);
  g.fillRect(-11, -11, 22, 22);
  g.restore();
  return new THREE.CanvasTexture(c);
}

function makeGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.65)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function makeTrafficShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 96;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 48, 4, 64, 48, 56);
  grad.addColorStop(0, 'rgba(0,0,0,0.62)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.3)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.save(); g.translate(64, 48); g.scale(1, 0.72); g.translate(-64, -48);
  g.fillStyle = grad; g.fillRect(0, 0, 128, 96);
  g.restore();
  return new THREE.CanvasTexture(c);
}

/* ================================================================ Renderer ================================================================ */

interface ConfettiBit {
  x0: number; y0: number; vx: number; vy: number; rot: number; vr: number; w: number; h: number; color: string; delay: number; phase: number; shape: number;
}

type Quality = 'high' | 'medium' | 'low';

const UI_FONT = '"Space Grotesk Variable", "Space Grotesk", system-ui, sans-serif';
const LABEL_FONT = '700 9px "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace';

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _m1 = new THREE.Matrix4();
const _s1 = new THREE.Vector3();
const _c1 = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

export class Renderer {
  private readonly game: Game;
  private readonly canvas: HTMLCanvasElement;
  private readonly fx: HTMLCanvasElement;
  private readonly fctx: CanvasRenderingContext2D;
  private readonly minimap: HTMLCanvasElement | null;
  private readonly mctx: CanvasRenderingContext2D | null;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly composer: EffectComposer | null = null;
  private readonly bloomPass: UnrealBloomPass | null = null;
  private readonly outputPass: OutputPass | null = null;

  private readonly city: CityScene;
  private readonly playerCar: BuiltCar;
  private wheelSpin = { value: 0 };
  private paintIdx = 0;

  private readonly sky: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly hemi: THREE.HemisphereLight;
  private readonly sun: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly heroLight: THREE.PointLight;
  private readonly envTarget: { rt: THREE.WebGLRenderTarget | null };

  private readonly beacon: THREE.Group;
  private readonly beaconRing: THREE.Mesh;
  private readonly beaconSpin: THREE.Mesh;
  private readonly beaconDisc: THREE.Mesh;
  private readonly beaconGem: THREE.Mesh;
  private readonly beaconSprite: THREE.Sprite;
  private readonly beaconBeamMat: THREE.ShaderMaterial;
  private routeGroup: THREE.Group | null = null;
  private routeCoreMat: THREE.MeshBasicMaterial | null = null;
  private routeCasingMat: THREE.MeshBasicMaterial | null = null;
  private routeRef: unknown = null;
  private routeCasingGeo: THREE.BufferGeometry | null = null;
  private routeCoreGeo: THREE.BufferGeometry | null = null;
  private routeTex: THREE.CanvasTexture | null = null;

  private skidMesh: THREE.Mesh;
  private smokePoints: THREE.Points;
  private sparkPoints: THREE.Points;
  private smokeGeo: THREE.BufferGeometry;
  private sparkGeo: THREE.BufferGeometry;

  private precip: THREE.Points;
  private precipMat: THREE.ShaderMaterial;
  private precipTime = 0;

  private readonly trafficBody: THREE.InstancedMesh | null;
  private readonly trafficGlass: THREE.InstancedMesh | null;
  private readonly trafficWheels: THREE.InstancedMesh | null;
  private readonly trafficHead: THREE.InstancedMesh | null;
  private readonly trafficTail: THREE.InstancedMesh | null;
  private readonly trafficShadow: THREE.InstancedMesh | null;
  private readonly trafficHeadMat: THREE.MeshBasicMaterial | null = null;
  private readonly trafficTailMats: THREE.MeshBasicMaterial | null = null;

  private readonly trailGlowTex: THREE.CanvasTexture;
  private readonly trailBlobTex: THREE.CanvasTexture;
  private readonly smokeMat: THREE.ShaderMaterial;
  private readonly sparkMat: THREE.ShaderMaterial;

  private vw = 1; private vh = 1; private dpr = 1; private fxDpr = 1;
  private minimapDpr = 1;
  private time = 0;
  private themeKey = '';
  private isNight = false;
  private isWet = false;
  private isSnow = false;
  private isFoggy = false;
  private isStorm = false;
  private lampsOn = false;
  private currentTheme: ThemeCfg | null = null;
  private envKey = '';

  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camYaw = 0;
  private camFov = 56;
  private camInit = false;
  private lastMode = 'chase';
  private orbitYaw = 0;
  private orbitPitch = 0;
  private orbitTargetYaw = 0;
  private orbitTargetPitch = 0;
  private zoom = 1;
  private zoomTarget = 1;
  private dragging = false;
  private lastPtrX = 0;
  private lastPtrY = 0;
  private orbitHold = 10;

  private confetti: ConfettiBit[] = [];
  private lightning = 0;
  private nextLightning = 4;
  private missionPinHeights: number[] = [];

  private quality: Quality;
  private fixedQuality: boolean;
  private useComposer = true;
  private dprCap = 1.75;
  private perfAccum = 0;
  private perfFrames = 0;
  private perfElapsed = 0;
  private perfWarmup = 0;
  private lastStamp = 0;

  constructor(canvas: HTMLCanvasElement, minimap: HTMLCanvasElement | null, game: Game) {
    this.game = game;
    this.canvas = canvas;
    this.minimap = minimap;
    this.mctx = minimap ? minimap.getContext('2d') : null;

    // 2D overlay for pins, floating score popups and celebration effects.
    this.fx = document.createElement('canvas');
    this.fx.id = 'fx-canvas';
    this.fx.setAttribute('aria-hidden', 'true');
    this.fx.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;';
    (canvas.parentElement || document.body).appendChild(this.fx);
    this.fctx = this.fx.getContext('2d')!;

    let gl: THREE.WebGLRenderer;
    try {
      gl = new THREE.WebGLRenderer({
        canvas, antialias: true, powerPreference: 'high-performance', alpha: false, stencil: false,
      });
    } catch {
      throw new Error('WorldDrive’s 3D view needs WebGL 2. Enable hardware acceleration or try a current browser, then start the engine again.');
    }
    this.renderer = gl;
    gl.outputColorSpace = THREE.SRGBColorSpace;
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.0;
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFShadowMap;

    const params = new URLSearchParams(window.location.search);
    const q = params.get('quality');
    const coarse = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 760;
    if (q === 'low' || q === 'medium' || q === 'high') {
      this.quality = q; this.fixedQuality = true;
    } else {
      this.quality = coarse ? 'medium' : 'high'; this.fixedQuality = false;
    }
    this.dprCap = this.quality === 'high' ? 1.75 : this.quality === 'medium' ? 1.25 : 1;
    this.useComposer = this.quality !== 'low';
    if (this.quality === 'low') gl.shadowMap.enabled = false;
    gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.dprCap));

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xecdcc8, 0.0026);
    this.camera = new THREE.PerspectiveCamera(56, 1, 0.25, 1400);
    this.camera.position.set(0, 12, 20);

    /* ------------------------------ City ------------------------------ */
    this.city = new CityScene(game.world);
    this.scene.add(this.city.group);

    /* ------------------------------ Sky dome ------------------------------ */
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color('#3b7ca3') }, uMid: { value: new THREE.Color('#87b9c8') },
        uHorizon: { value: new THREE.Color('#f7dfc4') }, uCloudColor: { value: new THREE.Color('#fff3e1') },
        uSunColor: { value: new THREE.Color('#fff0d2') }, uSunDir: { value: new THREE.Vector3(0.42, 0.66, 0.34).normalize() },
        uCloud: { value: 0.34 }, uNight: { value: 0 }, uMoon: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 },
      },
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 36, 22), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    /* ------------------------------ Lights ------------------------------ */
    this.hemi = new THREE.HemisphereLight(0xc2e4ff, 0xd8c5a4, 1.15);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d2, 2.55);
    this.sun.castShadow = this.quality !== 'low';
    const sm = this.quality === 'high' ? 2048 : 1024;
    this.sun.shadow.mapSize.set(sm, sm);
    this.sun.shadow.camera.left = -95; this.sun.shadow.camera.right = 95;
    this.sun.shadow.camera.top = 95; this.sun.shadow.camera.bottom = -95;
    this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = 340;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.45;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    if (new URLSearchParams(window.location.search).get('shadows') === '0') {
      this.sun.castShadow = false;
      this.renderer.shadowMap.enabled = false;
    }
    this.rimLight = new THREE.DirectionalLight(0x8db8ff, 0.32);
    this.rimLight.position.set(-80, 55, -70);
    this.scene.add(this.rimLight);
    this.scene.add(this.rimLight.target);
    // Soft camera-side fill so the hero car and nearby tarmac read at night.
    this.heroLight = new THREE.PointLight(0xcfe0ff, 0, 26, 2);
    this.scene.add(this.heroLight);

    /* ------------------------------ Hero car ------------------------------ */
    this.playerCar = buildCarModel(game.paintIdx, { plateText: 'WD 3D', headlights: true });
    this.paintIdx = game.paintIdx;
    this.scene.add(this.playerCar.root);

    /* ------------------------------ Traffic visuals ------------------------------ */
    const t = this.initTraffic();
    this.trafficBody = t.body; this.trafficGlass = t.glass; this.trafficWheels = t.wheels;
    this.trafficHead = t.head; this.trafficTail = t.tail; this.trafficShadow = t.shadow;
    this.trafficHeadMat = t.headMat; this.trafficTailMats = t.tailMat;

    /* ------------------------------ Beacon ------------------------------ */
    this.trailGlowTex = makeGlowTexture();
    this.trailBlobTex = makeTrafficShadowTexture();
    this.beacon = new THREE.Group();
    const beaconTex = makeBeaconTexture();
    const ringMat = new THREE.MeshBasicMaterial({
      map: beaconTex, color: '#ff643c', transparent: true, opacity: 0.94, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.beaconRing = new THREE.Mesh(new THREE.PlaneGeometry(25, 25), ringMat);
    this.beaconRing.rotation.x = -Math.PI / 2;
    this.beaconRing.position.y = 0.112;
    this.beacon.add(this.beaconRing);
    this.beaconSpin = new THREE.Mesh(new THREE.PlaneGeometry(25, 25), ringMat.clone());
    this.beaconSpin.rotation.x = -Math.PI / 2;
    this.beaconSpin.position.y = 0.116;
    this.beacon.add(this.beaconSpin);

    const discMat = new THREE.MeshBasicMaterial({
      map: this.trailGlowTex, color: '#ff5b33', transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false,
    });
    this.beaconDisc = new THREE.Mesh(new THREE.PlaneGeometry(22, 22), discMat);
    this.beaconDisc.rotation.x = -Math.PI / 2;
    this.beaconDisc.position.y = 0.105;
    this.beacon.add(this.beaconDisc);

    this.beaconBeamMat = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color('#ff643c') }, uOpacity: { value: 0.36 } },
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.1, 34, 18, 1, true), this.beaconBeamMat);
    beam.position.y = 17;
    this.beacon.add(beam);

    const gemMat = new THREE.MeshBasicMaterial({ color: '#ffb27a', toneMapped: false });
    this.beaconGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), gemMat);
    this.beaconGem.position.y = 14;
    this.beacon.add(this.beaconGem);
    this.beaconSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.trailGlowTex, color: '#ff7044', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    this.beaconSprite.position.y = 14;
    this.beaconSprite.scale.set(8, 8, 1);
    this.beacon.add(this.beaconSprite);
    this.scene.add(this.beacon);

    /* ------------------------------ Skid marks ------------------------------ */
    const maxSkids = 300;
    const skidGeo = new THREE.BufferGeometry();
    skidGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxSkids * 6 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    skidGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(maxSkids * 6 * 4), 4).setUsage(THREE.DynamicDrawUsage));
    skidGeo.setDrawRange(0, 0);
    this.skidMesh = new THREE.Mesh(skidGeo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }));
    this.skidMesh.frustumCulled = false;
    this.skidMesh.renderOrder = 2;
    this.scene.add(this.skidMesh);

    /* ------------------------------ Smoke & sparks ------------------------------ */
    const makeParticles = (max: number) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
      g.setDrawRange(0, 0);
      return g;
    };
    this.smokeGeo = makeParticles(90);
    this.smokeMat = new THREE.ShaderMaterial({
      vertexShader: POINT_VERT, fragmentShader: SMOKE_FRAG, transparent: true, depthWrite: false,
      uniforms: { uScale: { value: 900 }, uColor: { value: new THREE.Color('#e8edf2') }, uOpacity: { value: 0.42 } },
    });
    this.smokePoints = new THREE.Points(this.smokeGeo, this.smokeMat);
    this.smokePoints.frustumCulled = false;
    this.scene.add(this.smokePoints);

    this.sparkGeo = makeParticles(160);
    this.sparkMat = new THREE.ShaderMaterial({
      vertexShader: POINT_VERT, fragmentShader: SMOKE_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uScale: { value: 900 }, uColor: { value: new THREE.Color('#ffc46a') }, uOpacity: { value: 1.0 } },
    });
    this.sparkPoints = new THREE.Points(this.sparkGeo, this.sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.scene.add(this.sparkPoints);

    /* ------------------------------ Weather particles ------------------------------ */
    {
      const N = 1700;
      const g = new THREE.BufferGeometry();
      const pos = new Float32Array(N * 3);
      const base = new Float32Array(N * 3);
      const rnd = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        base[i * 3] = (rand(i * 3 + 1) - 0.5) * 80;
        base[i * 3 + 1] = rand(i * 7 + 5) * 46;
        base[i * 3 + 2] = (rand(i * 11 + 9) - 0.5) * 80;
        rnd[i] = rand(i * 13 + 3);
      }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aBase', new THREE.BufferAttribute(base, 3));
      g.setAttribute('aRand', new THREE.BufferAttribute(rnd, 1));
      this.precipMat = new THREE.ShaderMaterial({
        vertexShader: PRECIP_VERT, fragmentShader: PRECIP_FRAG, transparent: true, depthWrite: false,
        uniforms: {
          uTime: { value: 0 }, uKind: { value: 0 }, uFall: { value: 1 }, uOpacity: { value: 0.6 }, uPR: { value: 1 },
          uWind: { value: new THREE.Vector2(0.5, 0.2) }, uCenter: { value: new THREE.Vector3() },
        },
      });
      this.precip = new THREE.Points(g, this.precipMat);
      this.precip.frustumCulled = false;
      this.precip.renderOrder = 5;
      this.precip.visible = false;
      this.scene.add(this.precip);
    }

    /* ------------------------------ Environment & composer ------------------------------ */
    this.envTarget = { rt: null };
    if (this.useComposer) {
      const msaaTarget = new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        samples: this.quality === 'high' ? 4 : 2,
      });
      const composer = new EffectComposer(gl, msaaTarget);
      composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.4, 0.55, 0.8);
      if (params.get('bloom') === '0') this.bloomPass.enabled = false;
      composer.addPass(this.bloomPass);
      this.outputPass = new OutputPass();
      composer.addPass(this.outputPass);
      this.composer = composer;
    }

    // Confetti + precomputed target pin heights.
    const colors = ['#F2552C', '#E9A820', '#1C7C74', '#FFF3E2', '#FF8662', '#F6C453'];
    this.confetti = Array.from({ length: 150 }, (_, i) => ({
      x0: rand(i * 7 + 1), y0: -0.12 - rand(i * 11 + 3) * 0.35,
      vx: (rand(i * 3 + 2) - 0.5) * 160, vy: 120 + rand(i * 5 + 9) * 180,
      rot: rand(i * 13) * TAU, vr: (rand(i * 17) - 0.5) * 9,
      w: 6 + rand(i * 19) * 5, h: 3.5 + rand(i * 23) * 3.5,
      color: colors[i % colors.length], delay: rand(i * 29) * 0.45, phase: rand(i * 31) * TAU, shape: i % 3,
    }));
    this.missionPinHeights = game.missions.map((lm) => {
      let maxH = 12;
      for (const b of game.world.buildings) {
        if (Math.hypot(b.cx - lm.x, b.cy - lm.y) < 26) maxH = Math.max(maxH, b.h ?? 10);
      }
      return clamp(maxH + 8, 17, 120);
    });

    /* ------------------------------ Events ------------------------------ */
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });

    this.checkResize();
    this.applyTheme(true);
    this.lastStamp = performance.now();
  }

  /* ================================================================ Setup helpers ================================================================ */

  private initTraffic(): {
    body: THREE.InstancedMesh | null; glass: THREE.InstancedMesh | null; wheels: THREE.InstancedMesh | null;
    head: THREE.InstancedMesh | null; tail: THREE.InstancedMesh | null; shadow: THREE.InstancedMesh | null;
    headMat: THREE.MeshBasicMaterial | null; tailMat: THREE.MeshBasicMaterial | null;
  } {
    const cars = this.game.traffic.cars;
    if (!cars.length) return { body: null, glass: null, wheels: null, head: null, tail: null, shadow: null, headMat: null, tailMat: null };
    const N = cars.length;
    const bodyGeo = mergeGeometries([
      new RoundedBoxGeometry(4.15, 0.62, 1.78, 2, 0.18).translate(0, 0.64, 0),
      new RoundedBoxGeometry(2.18, 0.13, 1.5, 2, 0.06).translate(-0.18, 1.42, 0),
    ], false)!;
    const glassGeo = new RoundedBoxGeometry(2.36, 0.43, 1.56, 2, 0.17).translate(-0.16, 1.17, 0);
    const wheelParts: THREE.BufferGeometry[] = [];
    for (const wx of [-1.3, 1.3]) for (const wz of [-0.86, 0.86]) {
      const w = new THREE.CylinderGeometry(0.34, 0.34, 0.25, 12);
      w.rotateX(Math.PI / 2);
      w.translate(wx, 0.34, wz);
      wheelParts.push(w);
    }
    const wheelGeo = mergeGeometries(wheelParts, false)!;
    const headGeo = mergeGeometries([
      new RoundedBoxGeometry(0.1, 0.15, 0.32, 2, 0.045).translate(2.02, 0.77, 0.5),
      new RoundedBoxGeometry(0.1, 0.15, 0.32, 2, 0.045).translate(2.02, 0.77, -0.5),
    ], false)!;
    const tailGeo = mergeGeometries([
      new RoundedBoxGeometry(0.08, 0.15, 0.33, 2, 0.04).translate(-2.09, 0.79, 0.5),
      new RoundedBoxGeometry(0.08, 0.15, 0.33, 2, 0.04).translate(-2.09, 0.79, -0.5),
    ], false)!;
    const shadowGeo = new THREE.PlaneGeometry(5.5, 2.9);
    shadowGeo.rotateX(-Math.PI / 2);

    const bodyMat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.36, metalness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.14, envMapIntensity: 1.1 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: '#132235', roughness: 0.08, metalness: 0.55, envMapIntensity: 1.4 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: '#13161b', roughness: 0.88, metalness: 0.1 });
    const headMat = new THREE.MeshBasicMaterial({ color: '#fff0c4', toneMapped: false });
    const tailMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
    const shadowMat = new THREE.MeshBasicMaterial({ map: makeTrafficShadowTexture(), transparent: true, opacity: 0.58, depthWrite: false, toneMapped: false });

    const body = new THREE.InstancedMesh(bodyGeo, bodyMat, N);
    const glass = new THREE.InstancedMesh(glassGeo, glassMat, N);
    const wheels = new THREE.InstancedMesh(wheelGeo, wheelMat, N);
    const head = new THREE.InstancedMesh(headGeo, headMat, N);
    const tail = new THREE.InstancedMesh(tailGeo, tailMat, N);
    const shadow = new THREE.InstancedMesh(shadowGeo, shadowMat, N);
    body.castShadow = this.quality !== 'low';
    for (const m of [body, glass, wheels, head, tail, shadow]) {
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(m);
    }
    shadow.renderOrder = 1;
    tail.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3).fill(1), 3);
    for (let i = 0; i < N; i++) {
      body.setColorAt(i, _c1.set(TRAFFIC_COLORS[cars[i].colorIdx % TRAFFIC_COLORS.length]));
      tail.setColorAt(i, _c1.setRGB(1.6, 0.16, 0.08));
    }
    if (body.instanceColor) body.instanceColor.needsUpdate = true;
    return { body, glass, wheels, head, tail, shadow, headMat, tailMat };
  }

  /* ================================================================ Resize / quality ================================================================ */

  private checkResize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width || window.innerWidth));
    const h = Math.max(240, Math.round(rect.height || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
    const fxDpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w !== this.vw || h !== this.vh || dpr !== this.dpr) {
      this.vw = w; this.vh = h; this.dpr = dpr;
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
      if (this.composer) {
        this.composer.setPixelRatio(dpr);
        this.composer.setSize(w, h);
      }
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.smokeMat.uniforms.uScale.value = h * 0.92;
      this.sparkMat.uniforms.uScale.value = h * 0.92;
      this.precipMat.uniforms.uPR.value = dpr;
    }
    if (fxDpr !== this.fxDpr || this.fx.width !== Math.round(w * fxDpr) || this.fx.height !== Math.round(h * fxDpr)) {
      this.fxDpr = fxDpr;
      this.fx.width = Math.round(w * fxDpr);
      this.fx.height = Math.round(h * fxDpr);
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

  private downgradeQuality(): void {
    if (this.fixedQuality) return;
    if (this.quality === 'high') {
      this.quality = 'medium';
      this.dprCap = 1.25;
      this.renderer.shadowMap.enabled = true;
      this.perfWarmup = 0; this.perfAccum = 0; this.perfFrames = 0;
    } else if (this.quality === 'medium') {
      this.quality = 'low';
      this.dprCap = 1;
      this.useComposer = false;
      this.renderer.shadowMap.enabled = false;
      this.sun.castShadow = false;
      this.perfFrames = 0; this.perfAccum = 0;
    }
  }

  private trackPerf(): void {
    if (this.fixedQuality) return;
    const now = performance.now();
    const ms = now - this.lastStamp;
    this.lastStamp = now;
    if (ms <= 0 || ms > 400) return; // tab switch or breakpoint
    if (this.perfWarmup < 4) { this.perfWarmup++; return; }
    this.perfAccum += ms; this.perfFrames++;
    if (this.perfFrames >= 16) {
      const avg = this.perfAccum / this.perfFrames;
      this.perfAccum = 0; this.perfFrames = 0;
      if (avg > 38 && (this.quality === 'high' || (this.quality === 'medium' && avg > 44))) this.downgradeQuality();
    }
  }

  /* ================================================================ Theme ================================================================ */

  private applyTheme(force = false): void {
    const day = this.game.isEffectiveDay();
    const cond = this.game.weather.condition;
    const key = `${day ? 'd' : 'n'}|${cond}`;
    if (!force && key === this.themeKey) return;
    this.themeKey = key;
    const cfg = buildTheme(day, cond);
    this.currentTheme = cfg;
    this.isNight = !day;
    this.isWet = cond === 'rain' || cond === 'thunder' || cond === 'drizzle';
    this.isSnow = cond === 'snow';
    this.isFoggy = cond === 'fog' || cond === 'overcast';
    this.isStorm = cond === 'thunder';
    this.lampsOn = cfg.lampsOn;

    this.city.applyLook({ day, condition: cond, lampsOn: cfg.lampsOn, storm: this.isStorm || cond === 'rain' });

    const u = this.skyMat.uniforms;
    u.uZenith.value.copy(cfg.zenith); u.uMid.value.copy(cfg.mid); u.uHorizon.value.copy(cfg.horizon);
    u.uCloudColor.value.copy(cfg.cloudColor); u.uSunColor.value.copy(cfg.sunColor); u.uSunDir.value.copy(cfg.sunDir);
    u.uCloud.value = cfg.cloud; u.uNight.value = day ? 0 : 1; u.uMoon.value = cfg.moon; u.uFlash.value = 0;

    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(cfg.fogColor); fog.density = cfg.fogDensity;
    this.hemi.color.copy(cfg.hemiSky); this.hemi.groundColor.copy(cfg.hemiGround); this.hemi.intensity = cfg.hemiIntensity;
    this.sun.color.copy(cfg.sunColor); this.sun.intensity = cfg.sunIntensity;
    this.rimLight.color.set(this.isNight ? '#6f9bea' : this.isSnow ? '#dfeaff' : '#86b6ff');
    this.rimLight.intensity = this.isNight ? 0.42 : this.isSnow ? 0.34 : 0.3;
    this.heroLight.intensity = this.isNight ? 42 : this.isFoggy || this.isWet ? 6 : 0;
    this.playerCar.bodyMat.envMapIntensity = this.isNight ? 2.1 : 1.35;
    this.renderer.toneMappingExposure = cfg.exposure;
    if (this.bloomPass) {
      // Keep bloom as a controlled kiss of light on lamps, neon and chrome rather than a milky haze.
      this.bloomPass.strength = cfg.bloom * (this.isNight ? 0.72 : 0.66);
      this.bloomPass.threshold = this.isNight ? 1.02 : 1.12;
      this.bloomPass.radius = this.isNight ? 0.38 : 0.28;
    }
    if (this.trafficHeadMat) {
      if (this.isNight) this.trafficHeadMat.color.setRGB(2.6, 2.1, 1.35);
      else if (cfg.headlights) this.trafficHeadMat.color.setRGB(1.8, 1.5, 1.1);
      else this.trafficHeadMat.color.setRGB(1.05, 0.98, 0.82);
    }
    if (this.playerCar.headLight) {
      const l = this.playerCar.headLight;
      if (this.isNight) l.intensity = 260;
      else if (cfg.headlights) l.intensity = 95;
      else l.intensity = 0;
      l.visible = l.intensity > 1;
      l.color.set(this.isNight ? 0xffe3ae : 0xfff0cf);
    }
    this.playerCar.headMat.emissiveIntensity = this.isNight ? 2.8 : 0.42;

    const envKey = `${day ? 'd' : 'n'}|${cond}`;
    if (envKey !== this.envKey) {
      this.envKey = envKey;
      this.rebuildEnvironment(cfg);
    }
    this.scene.environmentIntensity = this.isWet ? 0.95 : this.isSnow ? 0.72 : this.isNight ? 0.6 : 0.36;
    if (this.city.lamps) void this.city.lamps.length;
  }

  private rebuildEnvironment(cfg: ThemeCfg): void {
    const envScene = new THREE.Scene();
    const geo = new THREE.SphereGeometry(40, 24, 16);
    const pos = geo.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const tmp = new THREE.Color();
    const h = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 40;
      if (y >= 0) {
        h.copy(cfg.horizon).lerp(cfg.zenith, smoothstep(0.0, 0.85, y));
      } else {
        h.copy(cfg.horizon).lerp(cfg.envGround, smoothstep(0.0, 0.55, -y));
      }
      colors[i * 3] = h.r; colors[i * 3 + 1] = h.g; colors[i * 3 + 2] = h.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    envScene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    // HDR-ish sun blob for crisp specular highlights on wet roads and car paint.
    const blob = new THREE.Mesh(new THREE.SphereGeometry(3.6, 12, 8), new THREE.MeshBasicMaterial({ color: tmp.setRGB(cfg.sunColor.r * 4.2, cfg.sunColor.g * 4.2, cfg.sunColor.b * 4.2) }));
    blob.position.copy(cfg.sunDir).multiplyScalar(28);
    envScene.add(blob);
    // A soft warm bounce opposite the sun.
    const bounce = new THREE.Mesh(new THREE.SphereGeometry(7, 12, 8), new THREE.MeshBasicMaterial({ color: tmp.setRGB(0.55, 0.42, 0.3) }));
    bounce.position.set(-cfg.sunDir.x * 26, 6, -cfg.sunDir.z * 26);
    envScene.add(bounce);

    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const rt = pmrem.fromScene(envScene, 0.035, 0.1, 120);
      if (this.envTarget.rt) this.envTarget.rt.dispose();
      this.envTarget.rt = rt;
      this.scene.environment = rt.texture;
      pmrem.dispose();
    } catch {
      /* environment reflections are nice-to-have */
    }
    envScene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | undefined;
      if (mat) mat.dispose();
    });
  }

  /* ================================================================ Pointer / camera ================================================================ */

  private onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.dragging = true;
    this.lastPtrX = e.clientX; this.lastPtrY = e.clientY;
    this.orbitHold = 0;
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastPtrX, dy = e.clientY - this.lastPtrY;
    this.lastPtrX = e.clientX; this.lastPtrY = e.clientY;
    this.orbitTargetYaw -= dx * 0.0062;
    this.orbitTargetPitch = clamp(this.orbitTargetPitch + dy * 0.004, -0.32, 0.85);
    this.orbitHold = 0;
  };

  private onPointerUp = (e: PointerEvent) => {
    if (!this.dragging) return;
    this.dragging = false;
    try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  };

  private onWheel = (e: WheelEvent) => {
    if (this.game.paused) return;
    e.preventDefault();
    this.zoomTarget = clamp(this.zoomTarget * (e.deltaY > 0 ? 1.07 : 0.93), 0.72, 1.55);
  };

  private updateCamera(dt: number): void {
    const game = this.game;
    const car = game.car;
    const mode = game.cameraMode;
    if (mode !== this.lastMode) {
      this.lastMode = mode;
      this.orbitTargetYaw = 0; this.orbitTargetPitch = 0;
      this.orbitYaw = 0; this.orbitPitch = 0;
      this.zoomTarget = 1;
    }
    const step = dt > 0 ? dt : 1 / 60;

    if (!this.dragging) {
      this.orbitHold += step;
      if (mode !== 'drone' && this.orbitHold > 1.35) {
        this.orbitTargetYaw += (0 - this.orbitTargetYaw) * damp(3.6, step);
        this.orbitTargetPitch += (0 - this.orbitTargetPitch) * damp(3.6, step);
      }
    }
    this.orbitYaw += (this.orbitTargetYaw - this.orbitYaw) * damp(9, step);
    this.orbitPitch += (this.orbitTargetPitch - this.orbitPitch) * damp(9, step);
    this.zoom += (this.zoomTarget - this.zoom) * damp(6, step);

    const cx = car.x, cy = car.y;
    const speedF = smoothstep(4, 34, Math.abs(car.vf));
    const sh = game.shake;

    // Cinematic intro sweep during the countdown.
    if (game.phase === 'countdown') {
      const p = clamp((2.6 - game.countdownT) / 2.1, 0, 1);
      const e = smoothstep(0, 1, p);
      const yaw = car.heading + lerp(2.45, 0, e);
      let dist = lerp(7.3, 9.0, e);
      let height = lerp(2.3, 3.85, e);
      let safeT = 1;
      for (let k = 1; k <= 7; k++) {
        const t = k / 7;
        if (game.world.isInsideBuilding(cx - Math.cos(yaw) * dist * t, cy - Math.sin(yaw) * dist * t, 0.5)) {
          safeT = Math.max(0.32, (k - 1) / 7 - 0.02);
          break;
        }
      }
      if (safeT < 1) { dist = Math.max(3.0, dist * safeT); height = Math.max(2.1, height * (0.72 + 0.28 * safeT)); }
      this.camPos.set(cx - Math.cos(yaw) * dist, height, cy - Math.sin(yaw) * dist);
      const lookAhead = lerp(0.8, 4.8, e);
      this.camLook.set(cx + Math.cos(car.heading) * lookAhead, lerp(1.0, 1.25, e), cy + Math.sin(car.heading) * lookAhead);
      this.camYaw = yaw;
      this.camFov = lerp(44, 56, e);
      this.camInit = true;
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
      return;
    }

    const targetYaw = (mode === 'hood' ? car.heading : car.heading + this.orbitYaw);
    if (!this.camInit) {
      this.camYaw = targetYaw;
      this.camPos.set(cx - Math.cos(this.camYaw) * 9, 3.85, cy - Math.sin(this.camYaw) * 9);
      this.camLook.set(cx, 1.25, cy);
      this.camFov = 56;
      this.camInit = true;
    } else {
      const yawRate = mode === 'hood' ? 12 : mode === 'drone' ? 3.4 : this.dragging ? 10 : 5.2;
      this.camYaw += angleDelta(this.camYaw, targetYaw) * damp(yawRate, step);
    }

    const fx = Math.cos(this.camYaw), fz = Math.sin(this.camYaw);
    let desiredFov = 56;
    let posRate = 9;
    let lookRate = 11;

    if (mode === 'hood') {
      // Just above the windscreen so the bonnet and stripes peek into the bottom of frame.
      desiredFov = 60 + speedF * 12;
      const px = cx + Math.cos(car.heading) * 0.5;
      const pz = cy + Math.sin(car.heading) * 0.5;
      _v1.set(px, 1.74, pz);
      this.camPos.lerp(_v1, damp(24, step));
      const la = 24;
      _v2.set(cx + Math.cos(car.heading) * la, 1.15, cy + Math.sin(car.heading) * la);
      this.camLook.lerp(_v2, damp(16, step));
      posRate = 30; lookRate = 20;
    } else if (mode === 'drone') {
      desiredFov = 50 + speedF * 5;
      const dist = (29 + speedF * 4) * this.zoom;
      const height = clamp(21 - this.orbitPitch * 15, 8, 34);
      _v1.set(cx - fx * dist, height, cy - fz * dist);
      posRate = 3.8; lookRate = 6;
      _v2.set(cx + fx * 12, 2.2, cy + fz * 12);
      this.camPos.lerp(_v1, damp(posRate, step));
      this.camLook.lerp(_v2, damp(lookRate, step));
    } else {
      // Chase camera.
      desiredFov = 55 + speedF * 11;
      const dist = (9.0 + speedF * 1.9) * this.zoom;
      const height = (3.85 + speedF * 0.35 + this.orbitPitch * 5.4) * (0.9 + 0.1 * this.zoom);
      _v1.set(cx - fx * dist, height, cy - fz * dist);
      // Keep the camera out of buildings.
      const baseY = 1.5;
      let safeT = 1;
      for (let k = 1; k <= 8; k++) {
        const t = k / 8;
        const sx = lerp(cx, _v1.x, t), sz = lerp(cy, _v1.z, t);
        if (game.world.isInsideBuilding(sx, sz, 0.5)) { safeT = Math.max(0.24, (k - 1) / 8 - 0.02); break; }
      }
      if (safeT < 1) {
        _v1.set(lerp(cx, _v1.x, safeT), Math.max(2.7, lerp(baseY, _v1.y, safeT)), lerp(cy, _v1.z, safeT));
        posRate = 14;
      }
      this.camPos.lerp(_v1, damp(posRate, step));
      const lookAhead = 4.8 + speedF * 5.6;
      // Slight lateral lead into the corner for drift flavour.
      const latLead = clamp(-car.vr * 0.12 - car.steer * speedF * 1.4, -2.2, 2.2);
      _v2.set(cx + fx * lookAhead - fz * latLead, 1.25, cy + fz * lookAhead + fx * latLead);
      this.camLook.lerp(_v2, damp(lookRate, step));
    }

    this.camFov += (desiredFov - this.camFov) * damp(4.5, step);
    this.camera.fov = this.camFov;
    this.camera.updateProjectionMatrix();

    const shakeAmp = sh > 0.02 ? sh * (mode === 'hood' ? 0.012 : 0.02) : 0;
    if (shakeAmp > 0) {
      this.camera.position.set(
        this.camPos.x + (Math.random() - 0.5) * 2 * shakeAmp,
        this.camPos.y + (Math.random() - 0.5) * 1.4 * shakeAmp,
        this.camPos.z + (Math.random() - 0.5) * 2 * shakeAmp,
      );
    } else {
      this.camera.position.copy(this.camPos);
    }
    // Subtle engine vibration / rumble in close cameras.
    if (mode === 'hood') {
      const vib = (0.005 + speedF * 0.012) * (game.roadInfo.onRoad ? 1 : 2.2);
      this.camera.position.y += Math.sin(this.time * 46) * vib;
      this.camera.position.x += Math.sin(this.time * 37 + 1) * vib * 0.5;
    }
    this.camera.lookAt(this.camLook);
    const roll = mode === 'chase' ? clamp(-car.steer * speedF * 0.03 - car.vr * 0.0015, -0.045, 0.045) : 0;
    if (roll !== 0) this.camera.rotateZ(roll);

    this.sky.position.copy(this.camera.position);
  }

  /* ================================================================ Route / beacon ================================================================ */

  private buildRouteGeometry(pts: number[], halfWidth: number, y: number): THREE.BufferGeometry {
    const n = pts.length / 2;
    const ox = new Float32Array(n), oz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = pts[i * 2], z = pts[i * 2 + 1];
      let n1x = 0, n1y = 0, n2x = 0, n2y = 0, has1 = false, has2 = false;
      if (i > 0) {
        const dx = x - pts[(i - 1) * 2], dy = z - pts[(i - 1) * 2 + 1];
        const l = Math.hypot(dx, dy);
        if (l > 1e-4) { n1x = -dy / l; n1y = dx / l; has1 = true; }
      }
      if (i < n - 1) {
        const dx = pts[(i + 1) * 2] - x, dy = pts[(i + 1) * 2 + 1] - z;
        const l = Math.hypot(dx, dy);
        if (l > 1e-4) { n2x = -dy / l; n2y = dx / l; has2 = true; }
      }
      let nx = 0, ny = 0, scale = 1;
      if (has1 && has2) {
        nx = n1x + n2x; ny = n1y + n2y;
        const ml = Math.hypot(nx, ny);
        if (ml < 1e-4) { nx = n2x; ny = n2y; } else {
          nx /= ml; ny /= ml;
          scale = clamp(1 / Math.max(0.45, nx * n1x + ny * n1y), 1, 1.9);
        }
      } else if (has1) { nx = n1x; ny = n1y; } else if (has2) { nx = n2x; ny = n2y; }
      ox[i] = nx * halfWidth * scale; oz[i] = ny * halfWidth * scale;
    }
    const pos: number[] = [], uv: number[] = [];
    const dist: number[] = [0];
    for (let i = 1; i < n; i++) dist[i] = dist[i - 1] + Math.hypot(pts[i * 2] - pts[(i - 1) * 2], pts[i * 2 + 1] - pts[(i - 1) * 2 + 1]);
    const push = (i: number, side: number, u: number) => {
      pos.push(pts[i * 2] + ox[i] * side, y, pts[i * 2 + 1] + oz[i] * side);
      uv.push(u, side > 0 ? 0 : 1);
    };
    for (let i = 0; i < n - 1; i++) {
      const u0 = dist[i] / 6.4, u1 = dist[i + 1] / 6.4;
      // choose upward winding
      const ax = pts[i * 2] + ox[i], az = pts[i * 2 + 1] + oz[i];
      const bx = pts[i * 2] - ox[i], bz = pts[i * 2 + 1] - oz[i];
      const cx2 = pts[(i + 1) * 2] - ox[i + 1], cz2 = pts[(i + 1) * 2 + 1] - oz[i + 1];
      const crossY = (bz - az) * (cx2 - ax) - (bx - ax) * (cz2 - az);
      if (crossY >= 0) {
        push(i, 1, u0); push(i, -1, u0); push(i + 1, -1, u1);
        push(i, 1, u0); push(i + 1, -1, u1); push(i + 1, 1, u1);
      } else {
        push(i, 1, u0); push(i + 1, -1, u1); push(i, -1, u0);
        push(i, 1, u0); push(i + 1, 1, u1); push(i + 1, -1, u1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeBoundingSphere();
    return g;
  }

  private updateRoute(): void {
    const game = this.game;
    const route = game.route;
    if (route !== this.routeRef) {
      this.routeRef = route;
      if (this.routeGroup) { this.scene.remove(this.routeGroup); this.routeGroup = null; }
      this.routeCasingGeo?.dispose(); this.routeCoreGeo?.dispose();
      this.routeCasingGeo = null; this.routeCoreGeo = null;
      if (route && route.pts.length >= 4) {
        if (!this.routeTex) {
          this.routeTex = makeRouteTexture();
          this.routeTex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        }
        this.routeCasingGeo = this.buildRouteGeometry(route.pts, 1.02, 0.098);
        this.routeCoreGeo = this.buildRouteGeometry(route.pts, 0.66, 0.104);
        this.routeCasingMat = new THREE.MeshBasicMaterial({
          color: '#fff5e3', transparent: true, opacity: 0.92, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
          polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        });
        this.routeCoreMat = new THREE.MeshBasicMaterial({
          map: this.routeTex, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
          polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
        });
        this.routeGroup = new THREE.Group();
        const casing = new THREE.Mesh(this.routeCasingGeo, this.routeCasingMat);
        const core = new THREE.Mesh(this.routeCoreGeo, this.routeCoreMat);
        casing.renderOrder = 3; core.renderOrder = 4;
        casing.frustumCulled = false; core.frustumCulled = false;
        this.routeGroup.add(casing, core);
        this.scene.add(this.routeGroup);
      }
    }
    const visible = Boolean(route && this.routeGroup && !game.finishing && game.legPause <= 0);
    if (this.routeGroup) this.routeGroup.visible = visible;
    if (this.routeTex && visible) {
      this.routeTex.offset.x = -((this.time * 0.85) % 1);
    }
  }

  private updateBeacon(dt: number): void {
    const game = this.game;
    const target = game.currentTarget();
    const visible = Boolean(target && !game.finishing && game.legPause <= 0);
    this.beacon.visible = visible;
    if (!target || !visible) return;
    this.beacon.position.set(target.roadX, 0, target.roadY);
    const t = this.time;
    const pulse = 0.5 + 0.5 * Math.sin(t * 3.4);
    const s = 0.94 + pulse * 0.08;
    this.beaconRing.scale.set(s, s, s);
    this.beaconSpin.rotation.z = t * 0.55;
    (this.beaconSpin.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.35 * (1 - pulse);
    const ds = 0.9 + pulse * 0.22;
    this.beaconDisc.scale.set(ds, ds, ds);
    this.beaconGem.position.y = 14 + Math.sin(t * 2.1) * 0.7;
    this.beaconGem.rotation.y = t * 1.35;
    this.beaconGem.rotation.x = 0.35;
    this.beaconSprite.position.y = this.beaconGem.position.y;
    const sp = 7.5 + pulse * 1.5;
    this.beaconSprite.scale.set(sp, sp, 1);
    this.beaconBeamMat.uniforms.uOpacity.value = 0.28 + pulse * 0.12;
    this.beaconBeamMat.uniforms.uColor.value.set(this.isNight ? '#ff7447' : '#ff5a2d');
    void dt;
  }

  /* ================================================================ Particles ================================================================ */

  private updateSkids(): void {
    const skids = this.game.skids;
    const geo = this.skidMesh.geometry;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const colA = geo.getAttribute('color') as THREE.BufferAttribute;
    const pa = pos.array as Float32Array;
    const ca = colA.array as Float32Array;
    const count = Math.min(skids.length, 300);
    const y = 0.088;
    for (let i = 0; i < count; i++) {
      const s = skids[skids.length - count + i];
      const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
      const len = Math.hypot(dx, dy) || 1;
      const px = (-dy / len) * 0.16, pz = (dx / len) * 0.16;
      const o = i * 18;
      pa[o] = s.x1 + px; pa[o + 1] = y; pa[o + 2] = s.y1 + pz;
      pa[o + 3] = s.x1 - px; pa[o + 4] = y; pa[o + 5] = s.y1 - pz;
      pa[o + 6] = s.x2 - px; pa[o + 7] = y; pa[o + 8] = s.y2 - pz;
      pa[o + 9] = s.x1 + px; pa[o + 10] = y; pa[o + 11] = s.y1 + pz;
      pa[o + 12] = s.x2 - px; pa[o + 13] = y; pa[o + 14] = s.y2 - pz;
      pa[o + 15] = s.x2 + px; pa[o + 16] = y; pa[o + 17] = s.y2 + pz;
      const a = clamp(s.life / s.maxLife, 0, 1) * (this.isNight ? 0.72 : 0.58);
      const r = this.isNight ? 0.0 : 0.035, g = this.isNight ? 0.0 : 0.032, b = this.isNight ? 0.0 : 0.036;
      for (let v = 0; v < 6; v++) {
        const co = (i * 6 + v) * 4;
        ca[co] = r; ca[co + 1] = g; ca[co + 2] = b; ca[co + 3] = a;
      }
    }
    pos.needsUpdate = true; colA.needsUpdate = true;
    geo.setDrawRange(0, count * 6);
  }

  private updateSmokeSparks(): void {
    const game = this.game;
    // Smoke
    {
      const arr = game.smoke; const n = Math.min(arr.length, 90);
      const pos = this.smokeGeo.getAttribute('position') as THREE.BufferAttribute;
      const size = this.smokeGeo.getAttribute('aSize') as THREE.BufferAttribute;
      const alpha = this.smokeGeo.getAttribute('aAlpha') as THREE.BufferAttribute;
      for (let i = 0; i < n; i++) {
        const p = arr[i]; const t = clamp(p.life / p.maxLife, 0, 1);
        pos.setXYZ(i, p.x, 0.75 + t * 2.1, p.y);
        size.setX(i, p.size * (0.55 + t * 1.5));
        alpha.setX(i, (1 - t) * 0.7);
      }
      pos.needsUpdate = true; size.needsUpdate = true; alpha.needsUpdate = true;
      this.smokeGeo.setDrawRange(0, n);
    }
    // Sparks
    {
      const arr = game.sparks; const n = Math.min(arr.length, 160);
      const pos = this.sparkGeo.getAttribute('position') as THREE.BufferAttribute;
      const size = this.sparkGeo.getAttribute('aSize') as THREE.BufferAttribute;
      const alpha = this.sparkGeo.getAttribute('aAlpha') as THREE.BufferAttribute;
      for (let i = 0; i < n; i++) {
        const p = arr[i]; const t = clamp(p.life / p.maxLife, 0, 1);
        pos.setXYZ(i, p.x, 0.55 + t * 0.9 + Math.abs(p.vx) * 0.05, p.y);
        size.setX(i, 0.16 + 0.18 * t);
        alpha.setX(i, t * 1.2);
      }
      pos.needsUpdate = true; size.needsUpdate = true; alpha.needsUpdate = true;
      this.sparkGeo.setDrawRange(0, n);
    }
  }

  private updateWeatherFx(dt: number): void {
    const w = this.game.weather;
    const cond = w.condition;
    const wet = cond === 'rain' || cond === 'thunder' || cond === 'drizzle';
    const snow = cond === 'snow';
    this.precip.visible = wet || snow;
    if (!wet && !snow) return;
    this.precipTime += dt;
    const u = this.precipMat.uniforms;
    u.uTime.value = this.precipTime;
    u.uKind.value = snow ? 1 : 0;
    const heavy = cond === 'thunder' || cond === 'rain';
    u.uFall.value = snow ? 1 : heavy ? (cond === 'thunder' ? 1.28 : 1.05) : 0.72;
    u.uOpacity.value = snow ? 0.96 : heavy ? (this.isNight ? 0.5 : 0.62) : 0.36;
    u.uWind.value.set((w.windKmh || 8) * 0.06, (w.windKmh || 8) * 0.03 + (snow ? 0.25 : 0.1));
    const cp = this.camera.position;
    u.uCenter.value.set(cp.x, cp.y * 0.55 + 5, cp.z);
    u.uPR.value = this.dpr;
  }

  /* ================================================================ Traffic ================================================================ */

  private syncTraffic(): void {
    const cars = this.game.traffic.cars;
    const count = cars.length;
    if (!this.trafficBody || !this.trafficGlass || !this.trafficWheels || !this.trafficHead || !this.trafficTail || !this.trafficShadow) return;
    const night = this.isNight;
    const dayLight = this.currentTheme?.headlights ? 1 : 0;
    for (let i = 0; i < count; i++) {
      const c = cars[i];
      _q1.setFromAxisAngle(UP, -c.heading);
      _s1.set(c.scale, 1, c.scale);
      _v1.set(c.x, 0.06, c.y);
      _m1.compose(_v1, _q1, _s1);
      this.trafficBody.setMatrixAt(i, _m1);
      this.trafficGlass.setMatrixAt(i, _m1);
      this.trafficWheels.setMatrixAt(i, _m1);
      this.trafficHead.setMatrixAt(i, _m1);
      this.trafficTail.setMatrixAt(i, _m1);
      _v2.set(c.x, 0.089, c.y);
      _m1.compose(_v2, _q1, _s1);
      this.trafficShadow.setMatrixAt(i, _m1);
      const b = c.braking;
      if (night) _c1.setRGB(b ? 3.9 : 1.75, b ? 0.32 : 0.14, b ? 0.18 : 0.08);
      else _c1.setRGB(b ? 2.2 : 0.95, b ? 0.22 : 0.1, b ? 0.12 : 0.06);
      this.trafficTail.setColorAt(i, _c1);
    }
    this.trafficBody.instanceMatrix.needsUpdate = true;
    this.trafficGlass.instanceMatrix.needsUpdate = true;
    this.trafficWheels.instanceMatrix.needsUpdate = true;
    this.trafficHead.instanceMatrix.needsUpdate = true;
    this.trafficTail.instanceMatrix.needsUpdate = true;
    this.trafficShadow.instanceMatrix.needsUpdate = true;
    if (this.trafficTail.instanceColor) this.trafficTail.instanceColor.needsUpdate = true;
    void dayLight;
  }

  /* ================================================================ Main render ================================================================ */

  render(dt: number): void {
    const game = this.game;
    const adt = game.paused ? 0 : Math.min(dt, 0.05);
    this.time += adt;
    this.checkResize();
    this.applyTheme();
    this.updateCamera(adt);
    this.updatePlayerCar(adt);
    this.city.update(adt, this.time);
    this.syncTraffic();
    this.updateRoute();
    this.updateBeacon(adt);
    this.updateSkids();
    this.updateSmokeSparks();
    this.updateWeatherFx(adt);

    // Sky/fog and weather extras.
    const skyU = this.skyMat.uniforms;
    skyU.uTime.value = this.time;
    if (this.isStorm) {
      this.nextLightning -= adt;
      if (this.nextLightning <= 0) { this.lightning = 1; this.nextLightning = 3.4 + Math.random() * 5.5; }
      this.lightning = Math.max(0, this.lightning - adt * 3.4);
    } else {
      this.lightning = 0;
    }
    const flicker = this.lightning > 0
      ? this.lightning > 0.72 ? (Math.sin(this.time * 92) > 0 ? 1 : 0.25) : this.lightning / 0.72
      : 0;
    skyU.uFlash.value = flicker;
    if (this.isStorm && this.currentTheme) {
      this.sun.intensity = this.currentTheme.sunIntensity + flicker * 2.2;
      this.hemi.intensity = this.currentTheme.hemiIntensity + flicker * 0.9;
    }

    // Keep the sun shadow frustum centred on the hero car.
    const car = game.car;
    const sunDir = this.currentTheme?.sunDir || _v4.set(0.4, 0.7, 0.3);
    this.sun.position.set(car.x + sunDir.x * 130, Math.max(40, sunDir.y * 150), car.y + sunDir.z * 130);
    this.sun.target.position.set(car.x, 0, car.y);
    this.sun.target.updateMatrixWorld();
    this.rimLight.position.set(car.x - sunDir.x * 90, 60, car.y - sunDir.z * 90);
    this.rimLight.target.position.set(car.x, 0, car.y);
    this.rimLight.target.updateMatrixWorld();
    // Keep the camera-side fill light just above the lens, a touch ahead, so the car reads at night.
    this.camera.getWorldDirection(_v4);
    this.heroLight.position.copy(this.camera.position).addScaledVector(_v4, 1.6);
    this.heroLight.position.y += 1.4;
    this.sky.position.copy(this.camera.position);

    if (this.useComposer && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.drawOverlay(adt, flicker);
    this.drawMinimap();
    this.trackPerf();
  }

  private updatePlayerCar(dt: number): void {
    const game = this.game;
    const car = game.car;
    const model = this.playerCar;
    if (game.paintIdx !== this.paintIdx) {
      this.paintIdx = game.paintIdx;
      const pp = CAR_PAINTS[((this.paintIdx % CAR_PAINTS.length) + CAR_PAINTS.length) % CAR_PAINTS.length];
      model.bodyMat.color.set(pp.main);
      model.roofMat.color.set(pp.roof);
      model.stripeMat.color.set(pp.stripe);
    }
    animateCarModel(model, {
      x: car.x, y: car.y, heading: car.heading, vf: car.vf, vr: car.vr, steerAngle: car.steerAngle,
      throttle: game.throttleVisual, brake: game.brakeVisual, handbrake: game.driftActive,
      offRoad: !game.roadInfo.onRoad, drift: game.driftIntensity, time: this.time + 10,
    }, dt, this.wheelSpin);
    if (!this.isNight) {
      const braking = game.brakeVisual > 0.08 || (game.driftActive && Math.abs(car.vf) > 1);
      model.tailMat.emissiveIntensity = braking ? 2.4 : 0.55;
    }

    if (game.splashT > 0) {
      const p = clamp(1 - game.splashT / 1.15, 0, 1);
      const sink = Math.sin(p * Math.PI) * 2.3;
      model.root.position.y = 0.076 - sink;
      model.shadow.visible = sink < 0.22;
    } else {
      model.root.position.y = 0.076;
      model.shadow.visible = true;
    }
  }

  /* ================================================================ 2D overlay ================================================================ */

  private projectPoint(wx: number, wy: number, wz: number): { x: number; y: number; behind: boolean } {
    _v1.set(wx, wy, wz);
    _v2.copy(_v1).applyMatrix4(this.camera.matrixWorldInverse);
    const behind = _v2.z > -0.4;
    _v1.project(this.camera);
    return { x: (_v1.x * 0.5 + 0.5) * this.vw, y: (-_v1.y * 0.5 + 0.5) * this.vh, behind };
  }

  private drawOverlay(adt: number, flicker: number): void {
    const ctx = this.fctx;
    const w = this.vw, h = this.vh;
    const game = this.game;
    ctx.setTransform(this.fxDpr, 0, 0, this.fxDpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const night = this.isNight;

    // Speed streaks at high velocity.
    const kmh = Math.abs(game.car.vf) * 3.6;
    if (kmh > 96 && game.phase === 'driving' && game.splashT <= 0 && !game.finishing) {
      const a = smoothstep(96, 132, kmh) * 0.22;
      ctx.save();
      ctx.strokeStyle = `rgba(255,250,240,${a})`;
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * TAU + Math.sin(i * 7.3) * 0.25;
        const r0 = Math.min(w, h) * (0.43 + ((this.time * 1.8 + rand(i * 3 + 1)) % 1) * 0.22);
        const r1 = r0 + 40 + 50 * rand(i * 5 + 2);
        const cx = w / 2, cy = h * 0.52;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * r0 * 1.25, cy + Math.sin(ang) * r0);
        ctx.lineTo(cx + Math.cos(ang) * r1 * 1.25, cy + Math.sin(ang) * r1);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Lightning flash.
    if (flicker > 0.02) {
      ctx.fillStyle = `rgba(210,225,255,${flicker * 0.16})`;
      ctx.fillRect(0, 0, w, h);
    }

    // Landmark pins.
    if (game.splashT <= 0) this.drawPins(ctx, night);

    // Floating style popups.
    for (const p of game.popups) {
      const lifeF = clamp(p.life / p.maxLife, 0, 1);
      const prog = 1 - lifeF;
      const [px, py] = [p.x, (p.y ?? 0)];
      void py;
      void lifeF;
      const pos = this.projectPoint(p.x, 2.6 + prog * 3.2, p.y);
      if (pos.behind) continue;
      const a = smoothstep(0, 0.16, prog) * smoothstep(1, 0.72, prog);
      if (a <= 0.01) continue;
      const scale = 0.82 + smoothstep(0, 0.18, prog) * 0.18;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(pos.x, pos.y);
      ctx.scale(scale, scale);
      ctx.font = `800 19px ${UI_FONT}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(7,16,22,0.86)';
      ctx.strokeText(p.text, 0, 0);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, 0, 0);
      ctx.restore();
    }

    // Delivery flash rings.
    if (game.deliveryFlash > 0 && game.splashT <= 0) {
      const f = game.deliveryFlash;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,236,206,${f * 0.12})`;
      ctx.fillRect(0, 0, w, h);
      let sx = w / 2, sy = h / 2;
      const target = game.currentTarget();
      if (target) {
        const p = this.projectPoint(target.roadX, 1.2, target.roadY);
        if (!p.behind) { sx = p.x; sy = p.y; }
      }
      const t = 1 - f;
      for (let k = 0; k < 3; k++) {
        const rr = 26 + t * (150 + k * 46) + k * 14;
        ctx.strokeStyle = k === 0 ? `rgba(255,104,69,${f * 0.85})` : `rgba(255,225,180,${f * 0.5})`;
        ctx.lineWidth = Math.max(1, (1 - t) * 4.5 - k);
        ctx.beginPath(); ctx.arc(sx, sy, rr, 0, TAU); ctx.stroke();
      }
      ctx.strokeStyle = `rgba(255,224,160,${f * 0.8})`;
      ctx.lineWidth = 2;
      for (let k = 0; k < 12; k++) {
        const a2 = (k / 12) * TAU + 0.3;
        const r1 = 18 + t * 84, r2 = r1 + (1 - t) * 4 + 10;
        ctx.beginPath();
        ctx.moveTo(sx + Math.cos(a2) * r1, sy + Math.sin(a2) * r1);
        ctx.lineTo(sx + Math.cos(a2) * r2, sy + Math.sin(a2) * r2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Finish confetti.
    if (game.celebrateT > 0 && game.targetIndex >= game.missions.length) {
      const tAll = game.celebrateT;
      ctx.save();
      for (const c of this.confetti) {
        const t2 = tAll - c.delay;
        if (t2 <= 0) continue;
        const x = c.x0 * w + c.vx * t2 + Math.sin(t2 * 3 + c.phase) * 26;
        const y = c.y0 * h + c.vy * t2 + 0.5 * 310 * t2 * t2;
        if (y > h + 24) continue;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(c.rot + c.vr * t2);
        ctx.fillStyle = c.color;
        if (c.shape === 0) ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
        else if (c.shape === 1) { ctx.beginPath(); ctx.arc(0, 0, c.h * 0.7, 0, TAU); ctx.fill(); }
        else { ctx.beginPath(); ctx.moveTo(0, -c.h); ctx.lineTo(c.w / 2, c.h); ctx.lineTo(-c.w / 2, c.h); ctx.closePath(); ctx.fill(); }
        ctx.restore();
      }
      ctx.restore();
    }

    // Splash transition.
    if (game.splashT > 0) {
      const p = clamp(1 - game.splashT / 1.15, 0, 1);
      const a = Math.pow(Math.sin(p * Math.PI), 0.55) * 0.94;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = night ? '#05192c' : '#113a56';
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.5;
      ctx.strokeStyle = 'rgba(190,230,255,0.8)';
      for (let k = 0; k < 4; k++) {
        const r = 40 + k * 36 + p * 90;
        ctx.lineWidth = 3 - k * 0.5;
        ctx.beginPath(); ctx.arc(w / 2, h * 0.56, r, 0, TAU); ctx.stroke();
      }
      ctx.restore();
    }
    void adt;
  }

  private drawPins(ctx: CanvasRenderingContext2D, night: boolean): void {
    const game = this.game;
    const target = game.currentTarget();
    const w = this.vw, h = this.vh;
    const coral = night ? '#ff6b47' : '#f2552c';
    const cream = '#fff8ee';
    const ink = night ? '#fff4e2' : '#14251f';
    const pillBg = night ? 'rgba(13,28,44,0.9)' : 'rgba(255,249,238,0.94)';
    const order = [...game.missions].sort((a, b) => Number(a === target) - Number(b === target));
    let targetOnScreen = false;
    for (const lm of order) {
      const isTarget = lm === target && game.legPause <= 0 && !game.finishing;
      const idx = game.missions.indexOf(lm);
      const delivered = idx < game.targetIndex || (idx === game.targetIndex && (game.legPause > 0 || game.finishing));
      const pinH = this.missionPinHeights[idx] ?? 24;
      const pos = this.projectPoint(lm.x, pinH, lm.y);
      if (pos.behind || pos.x < -60 || pos.x > w + 60 || pos.y < -40 || pos.y > h + 40) {
        continue;
      }
      if (isTarget) targetOnScreen = true;
      const pulse = isTarget ? 0.5 + 0.5 * Math.sin(this.time * 3.6) : 0;
      const r = isTarget ? 15 : 11;
      const bx = pos.x, by = pos.y;
      const fade = smoothstep(0, 60, pos.y + 30);
      ctx.save();
      ctx.globalAlpha = fade;
      if (isTarget) {
        ctx.strokeStyle = coral;
        ctx.globalAlpha = (0.35 + 0.25 * (1 - pulse)) * fade;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(bx, by, r + 6 + pulse * 5, 0, TAU); ctx.stroke();
        ctx.globalAlpha = fade;
      }
      // stem
      ctx.strokeStyle = isTarget ? coral : night ? 'rgba(200,220,245,0.55)' : 'rgba(20,37,31,0.45)';
      ctx.lineWidth = isTarget ? 2 : 1.4;
      ctx.beginPath(); ctx.moveTo(bx, by + r - 1); ctx.lineTo(bx, by + r + 17); ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath(); ctx.arc(bx, by + r + 18, isTarget ? 3.2 : 2.4, 0, TAU); ctx.fill();
      // badge
      ctx.fillStyle = isTarget ? coral : pillBg;
      ctx.strokeStyle = isTarget ? cream : night ? 'rgba(200,220,245,0.35)' : 'rgba(20,37,31,0.24)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(bx, by, r, 0, TAU); ctx.fill(); ctx.stroke();
      drawStar(ctx, bx, by, isTarget ? 7 : 5, isTarget ? 3 : 2.1, 5, isTarget ? cream : night ? cream : ink);
      if (delivered && !isTarget) {
        ctx.fillStyle = coral;
        ctx.beginPath(); ctx.arc(bx + r - 2, by - r + 2, 4.5, 0, TAU); ctx.fill();
        ctx.strokeStyle = cream; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(bx + r - 4.2, by - r + 2); ctx.lineTo(bx + r - 2.5, by - r + 3.6); ctx.lineTo(bx + r + 0.6, by - r + 0.2); ctx.stroke();
      }
      // label pill
      const label = lm.name;
      ctx.font = isTarget ? `700 13px ${UI_FONT}` : `600 11.5px ${UI_FONT}`;
      const tw = ctx.measureText(label).width;
      const padX = isTarget ? 11 : 8;
      const pillW = tw + padX * 2;
      const pillH = isTarget ? 27 : 23;
      let px = bx + r + 9;
      if (px + pillW > w - 10) px = bx - r - 9 - pillW;
      const py = by - pillH / 2;
      ctx.fillStyle = isTarget ? coral : pillBg;
      ctx.strokeStyle = isTarget ? 'rgba(0,0,0,0.14)' : night ? 'rgba(200,220,245,0.25)' : 'rgba(20,37,31,0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(px, py, pillW, pillH, pillH / 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = isTarget ? cream : night ? ink : ink;
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(label, px + padX, py + pillH / 2 + 0.5);
      if (isTarget) {
        ctx.font = `700 8.5px ${LABEL_FONT}`;
        ctx.fillStyle = coral;
        ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        ctx.fillText('POSTCARD STOP', px + 3, py - 5);
      }
      ctx.restore();
    }
    if (target && game.legPause <= 0 && !game.finishing && !targetOnScreen) {
      this.drawOffscreenTarget(ctx, target, night, coral);
    }
  }

  private drawOffscreenTarget(ctx: CanvasRenderingContext2D, target: { name: string; roadX: number; roadY: number }, night: boolean, coral: string): void {
    const game = this.game;
    const w = this.vw, h = this.vh;
    const p = this.projectPoint(target.roadX, 1.5, target.roadY);
    let dx = p.x - w / 2, dy = p.y - h / 2;
    if (p.behind) { dx = -dx; dy = -dy; }
    if (Math.abs(dx) + Math.abs(dy) < 1) { dx = 0; dy = 1; }
    const top = 122, bottom = h - 110, side = 86;
    const cx = w / 2, cy = h / 2;
    const tx = dx === 0 ? Infinity : ((dx > 0 ? w - side : side) - cx) / dx;
    const ty = dy === 0 ? Infinity : ((dy > 0 ? bottom : top) - cy) / dy;
    const t = Math.min(Math.abs(tx), Math.abs(ty));
    const x = clamp(cx + dx * t, side, w - side);
    const y = clamp(cy + dy * t, top, bottom);
    let dist = Math.hypot(target.roadX - game.car.x, target.roadY - game.car.y);
    if (game.route) dist = Math.max(0, game.route.length - clamp(game.progress.sAlong, 0, game.route.length));
    const distTxt = dist < 1000 ? `${Math.max(0, Math.round(dist / 5) * 5)} m` : `${(dist / 1000).toFixed(1)} km`;
    const ang = Math.atan2(dy, dx);
    ctx.save();
    ctx.translate(x, y);
    // arrow badge
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 3.6);
    ctx.fillStyle = coral;
    ctx.strokeStyle = night ? '#fff6e8' : '#fff8ee';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(0, 0, 20 + pulse * 2, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.rotate(ang);
    ctx.fillStyle = '#fff8ee';
    ctx.beginPath();
    ctx.moveTo(10, 0); ctx.lineTo(-4, -7); ctx.lineTo(-1, 0); ctx.lineTo(-4, 7);
    ctx.closePath(); ctx.fill();
    ctx.rotate(-ang);
    // label
    ctx.font = `700 12px ${UI_FONT}`;
    const label = `${target.name} · ${distTxt}`;
    const tw = ctx.measureText(label).width;
    const lw = tw + 22;
    let lx = 0;
    const below = y < h * 0.42;
    const ly = below ? 30 : -30 - 25;
    lx = clamp(lx, -x + 10 + lw / 2, w - x - 10 - lw / 2);
    ctx.fillStyle = night ? 'rgba(13,28,44,0.92)' : 'rgba(255,249,238,0.95)';
    ctx.strokeStyle = night ? 'rgba(200,220,245,0.28)' : 'rgba(20,37,31,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(lx - lw / 2, ly, lw, 25, 12.5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = night ? '#fff4e2' : '#14251f';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, lx, ly + 13);
    ctx.restore();
  }

  /* ================================================================ Minimap ================================================================ */

  private drawMinimap(): void {
    const ctx = this.mctx;
    if (!ctx || !this.minimap) return;
    const S = 150;
    const dpr = this.minimapDpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2 - 1, 0, TAU);
    ctx.clip();
    const night = this.isNight;
    ctx.fillStyle = night ? '#0c1522' : this.isSnow ? '#e9eff2' : '#eae3d4';
    ctx.fillRect(0, 0, S, S);

    const game = this.game;
    const car = game.car;
    const world = game.world;
    const mmRot = -(this.camYaw + Math.PI / 2);
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(mmRot);
    const scale = 0.36;
    ctx.scale(scale, scale);
    ctx.translate(-car.x, -car.y);
    const range = (S / 2) / scale + 60;

    const areaFill = night
      ? ['#183a2f', '#14312b', '#173b30', '#1a4034', '#1c4235', '#3a3f4d', '#16302c', '#2d3348']
      : ['#a9cc92', '#8fbb90', '#a2ca90', '#b6d39a', '#95c38c', '#eedcb4', '#aec7a8', '#dfd2bc'];
    for (const a of world.areas) {
      if (Math.hypot(clamp(car.x, a.minX, a.maxX) - car.x, clamp(car.y, a.minY, a.maxY) - car.y) > range) continue;
      if (a.kind === 8) { ctx.fillStyle = night ? '#0e3a60' : '#62b2d8'; ctx.globalAlpha = 0.9; ctx.fill(a.path); continue; }
      if (a.kind > 7) continue;
      ctx.fillStyle = this.isSnow && a.kind !== 7 ? '#dfe8ec' : areaFill[a.kind] || areaFill[0];
      ctx.globalAlpha = 0.82;
      ctx.fill(a.path);
    }
    ctx.globalAlpha = 1;
    for (const r of world.roads) {
      if (Math.hypot(clamp(car.x, r.minX, r.maxX) - car.x, clamp(car.y, r.minY, r.maxY) - car.y) > range) continue;
      ctx.strokeStyle = r.cls <= 2
        ? (night ? 'rgba(196,210,238,0.7)' : 'rgba(116,86,48,0.78)')
        : (night ? 'rgba(150,175,215,0.36)' : 'rgba(120,104,82,0.45)');
      ctx.lineWidth = Math.max(r.cls <= 2 ? 6 : 3.5, r.width * 0.55);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.stroke(r.path);
    }
    if (game.route && !game.finishing && game.legPause <= 0) {
      const pts = game.route.pts;
      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
      ctx.strokeStyle = night ? 'rgba(8,14,24,0.9)' : 'rgba(255,250,240,0.95)';
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.strokeStyle = night ? '#ff6845' : '#f2552c';
      ctx.lineWidth = 5;
      ctx.stroke();
    }
    for (const lm of world.landmarks) {
      const isTarget = lm === game.currentTarget() && game.legPause <= 0 && !game.finishing;
      ctx.fillStyle = isTarget ? (night ? '#ff6845' : '#f2552c') : (night ? '#f2ecdf' : '#1b2a24');
      ctx.beginPath(); ctx.arc(lm.roadX, lm.roadY, isTarget ? 8 : 5.5, 0, TAU); ctx.fill();
    }
    ctx.restore();

    // car arrow
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.fillStyle = '#fff8ee';
    ctx.strokeStyle = 'rgba(15,20,25,0.78)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, -8.5); ctx.lineTo(6, 6.5); ctx.lineTo(0, 3.2); ctx.lineTo(-6, 6.5);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();

    // north marker
    const nx = S / 2 + Math.sin(mmRot) * 61;
    const ny = S / 2 - Math.cos(mmRot) * 61;
    ctx.fillStyle = night ? 'rgba(242,236,223,0.9)' : 'rgba(27,42,36,0.85)';
    ctx.font = `700 9px ${LABEL_FONT}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny);
    ctx.restore();
  }

  /* ================================================================ Teardown ================================================================ */

  destroy(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.fx.remove();

    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else if (mat) mat.dispose();
    });
    this.city.dispose();
    this.routeTex?.dispose();
    this.trailGlowTex.dispose();
    this.trailBlobTex.dispose();
    this.envTarget.rt?.dispose();
    this.composer?.dispose?.();
    // Do not force-lose the context: the same canvas is reused when the player starts another city.
    this.renderer.dispose();
  }
}

/* ================================================================ helpers ================================================================ */

function drawStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, outer: number, inner: number, points: number, color: string): void {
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
