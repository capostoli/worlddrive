import { loadCar, ready } from './carGlb';
import { US_CARS } from './garage';
import { TRAFFIC_VARIANT_INFO } from './carModel';
import { ShotPlanner, type Shot } from './postcardShot';
import { SHOT_TIME } from './engine';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { MotionBlurPass, LensFlarePass } from './lensFx';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Condition } from '../types';
import type { ParkedCar } from './world';
import type { Game } from './engine';
import { CityScene } from './city3d';
import { BODY_SPECS, LAMPS, TRAFFIC_VARIANT_COUNT, applyCarLook, buildCarModel, animateCarModel, carShapeKey, disposeCarModel, buildTrafficVariant, vehicleContact, type BuiltCar } from './carModel';
import { TRAFFIC_COLORS } from './traffic';
import type { SkyMode } from '../settings';
import { formatDistance, TAU, angleDelta, clamp, damp, lerp, rand, smoothstep } from '../utils';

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
  /** Radiance scale applied to the captured sky for image-based lighting (physical sky-to-sun ratio). */
  envGain: number;
  /** Warm forward-scatter glow added to haze that lies toward the sun. */
  sunScatter: THREE.Color;
  /** Colour of the crepuscular light shafts streaming past buildings. */
  shaft: THREE.Color;
  /** Night-time light-pollution dome on the horizon. */
  cityGlow: number;
}

const themeCache = new Map<string, ThemeCfg>();
const col = (hex: string) => new THREE.Color(hex);

type SkyPhase = Exclude<SkyMode, 'live'>;

/** How much of a low sun still gets through each kind of weather. */
const SUN_THROUGH: Record<Condition, number> = { clear: 1, partly: 0.92, snow: 0.5, overcast: 0.34, drizzle: 0.28, fog: 0.4, rain: 0.2, thunder: 0.12 };

interface PhaseLook {
  zenith: string; mid: string; horizon: string; cloud: string; sun: string; fog: string; hemiSky: string; ground: string; scatter: string;
  sunDir: [number, number, number]; sunIntensity: number; hemiIntensity: number; exposure: number;
}
const PHASES: Record<'sunrise' | 'golden' | 'dusk', PhaseLook> = {
  sunrise: {
    zenith: '#3f6aa6', mid: '#a9a4bd', horizon: '#ffc3a0', cloud: '#ffdcd0', sun: '#ffbf8c', fog: '#e2bfb4', hemiSky: '#c3c2da', ground: '#76655d', scatter: '#ffb491',
    sunDir: [-0.84, 0.2, 0.46], sunIntensity: 3.3, hemiIntensity: 0.46, exposure: 1.14,
  },
  golden: {
    zenith: '#2f5f9e', mid: '#b29a8c', horizon: '#ffbd74', cloud: '#ffe0bd', sun: '#ffac5e', fog: '#e8c197', hemiSky: '#c6b9bd', ground: '#7d6048', scatter: '#ffa860',
    sunDir: [0.82, 0.24, 0.5], sunIntensity: 4.2, hemiIntensity: 0.4, exposure: 1.14,
  },
  dusk: {
    zenith: '#0d1b42', mid: '#35407c', horizon: '#c46d52', cloud: '#6b5470', sun: '#ff9a72', fog: '#473f5c', hemiSky: '#7481bd', ground: '#4a3d3c', scatter: '#000000',
    sunDir: [0.88, -0.05, 0.42], sunIntensity: 0.3, hemiIntensity: 1.15, exposure: 1.34,
  },
};

/** Theme for a time of day, weather and intensity: the day or night base, relit by the low sun and thickened by the weather. */
function buildTheme(phase: SkyPhase, cond: Condition, intensity: number): ThemeCfg {
  const step = Math.round(intensity * 20) / 20;
  const key = `${phase}-${cond}-${step}`;
  const hit = themeCache.get(key);
  if (hit) return hit;
  const src = buildBaseTheme(phase !== 'night' && phase !== 'dusk', cond);
  const t: ThemeCfg = { ...src };
  for (const k of Object.keys(t) as (keyof ThemeCfg)[]) {
    const v = t[k];
    if (typeof v === 'object') (t as unknown as Record<string, unknown>)[k] = v.clone();
  }
  // Doubles or halves the haze at the ends of the slider for fog, less for weather that is mostly precipitation.
  const reach: Record<Condition, number> = { fog: 2.4, overcast: 1.6, thunder: 1.3, rain: 1.5, snow: 1.9, drizzle: 1.3, partly: 0, clear: 0 };
  t.fogDensity *= Math.pow(2, (step - 0.5) * reach[cond]);
  if (cond === 'partly') t.cloud += (step - 0.5) * 0.34;
  if (phase !== 'day' && phase !== 'night') {
    const p = PHASES[phase], k = SUN_THROUGH[cond];
    const mix = (c: THREE.Color, hex: string, a = k) => c.lerp(_themeCol.set(hex), a);
    // Even a grey sky darkens and cools at dusk, so dusk keeps a floor under the blend.
    const wide = phase === 'dusk' ? Math.max(k, 0.55) : k;
    mix(t.zenith, p.zenith, wide); mix(t.mid, p.mid, wide); mix(t.horizon, p.horizon); mix(t.cloudColor, p.cloud);
    mix(t.sunColor, p.sun); mix(t.fogColor, p.fog, k * 0.85); mix(t.hemiSky, p.hemiSky, wide); mix(t.envGround, p.ground, k * 0.8);
    mix(t.sunScatter, p.scatter, k * 0.5); mix(t.shaft, p.scatter, phase === 'dusk' ? 1 : k * 0.35);
    t.sunDir.set(...p.sunDir).normalize();
    t.sunIntensity = lerp(t.sunIntensity, p.sunIntensity, k);
    t.hemiIntensity = lerp(t.hemiIntensity, p.hemiIntensity, k);
    t.exposure = lerp(t.exposure, p.exposure, k);
    t.headlights = true;
    if (phase === 'dusk') { t.moon = 0; t.cityGlow = 0.35; t.fogDensity *= 0.8; }
    else t.fogDensity *= phase === 'sunrise' ? 1.5 : 1.15;
  }
  themeCache.set(key, t);
  return t;
}
const _themeCol = new THREE.Color();

function buildBaseTheme(day: boolean, cond: Condition): ThemeCfg {
  const key = `${day ? 'd' : 'n'}-${cond}`;
  const hit = themeCache.get(key);
  if (hit) return hit;

  const base: ThemeCfg = {
    // Clear day: deeper blue sky, much thinner haze (was 0.00112 and milky from elevated views), crisper sun/shade contrast.
    zenith: col('#1e59a3'), mid: col('#5494cd'), horizon: col('#bed5ea'), cloudColor: col('#ffffff'), cloud: 0.17,
    sunDir: new THREE.Vector3(0.46, 0.6, 0.36).normalize(), sunColor: col('#fff0d8'), sunIntensity: 4.6,
    hemiSky: col('#c2d4e8'), hemiGround: col('#9a9186'), hemiIntensity: 0.36, exposure: 1.16,
    fogColor: col('#c9d9e6'), fogDensity: 0.00072, bloom: 0.15, bloomThreshold: 1.06, bloomRadius: 0.3, moon: 0,
    lampsOn: false, envGround: col('#7b7062'), headlights: false,
    envGain: 1.0, sunScatter: col('#ffe9c4').multiplyScalar(0.3), shaft: col('#fff1d6').multiplyScalar(0.2), cityGlow: 0,
  };
  const nightBase: ThemeCfg = {
    zenith: col('#030812'), mid: col('#08182d'), horizon: col('#17304f'), cloudColor: col('#2a3b55'), cloud: 0.25,
    sunDir: new THREE.Vector3(0.36, 0.52, 0.32).normalize(), sunColor: col('#b9c6e2'), sunIntensity: 0.36,
    hemiSky: col('#5a6c94'), hemiGround: col('#4a4038'), hemiIntensity: 0.95, exposure: 1.3,
    fogColor: col('#0d1a2d'), fogDensity: 0.0019, bloom: 0.48, bloomThreshold: 1.03, bloomRadius: 0.38, moon: 1,
    lampsOn: true, envGround: col('#060b14'), headlights: true,
    envGain: 0.7, sunScatter: col('#000000'), shaft: col('#000000'), cityGlow: 1,
  };
  const set = (o: Partial<ThemeCfg>) => Object.assign(base, o);

  if (day) {
    switch (cond) {
      case 'partly':
        set({ cloud: 0.54, zenith: col('#2663ad'), mid: col('#639dcf'), horizon: col('#bfd4e5'), cloudColor: col('#f7f9fa'), sunIntensity: 3.5, hemiIntensity: 0.6, fogColor: col('#c6d8e4'), fogDensity: 0.00095, bloom: 0.14 });
        break;
      case 'overcast':
        set({ zenith: col('#5f778c'), mid: col('#8a9eae'), horizon: col('#c2ced7'), cloudColor: col('#d4dce2'), cloud: 0.92, sunDir: new THREE.Vector3(0.2, 0.86, 0.1).normalize(), sunColor: col('#eef1f4'), sunIntensity: 0.96, hemiSky: col('#c8d6e1'), hemiGround: col('#878f97'), hemiIntensity: 1.02, exposure: 0.98, fogColor: col('#bccad3'), fogDensity: 0.00195, bloom: 0.13, lampsOn: true, headlights: true, envGround: col('#68727c') });
        break;
      case 'fog':
        set({ zenith: col('#8598a5'), mid: col('#a8b7c1'), horizon: col('#d0d8dc'), cloudColor: col('#d5dcdf'), cloud: 0.85, sunDir: new THREE.Vector3(0.2, 0.86, 0.1).normalize(), sunIntensity: 0.55, hemiSky: col('#d1dade'), hemiGround: col('#929a9f'), hemiIntensity: 0.96, exposure: 0.95, fogColor: col('#c2cdd3'), fogDensity: 0.0105, bloom: 0.12, lampsOn: true, headlights: true, envGround: col('#737c83') });
        break;
      case 'drizzle':
        set({ zenith: col('#587286'), mid: col('#879ca9'), horizon: col('#bbc9d1'), cloudColor: col('#c8d1d7'), cloud: 0.9, sunDir: new THREE.Vector3(0.2, 0.86, 0.1).normalize(), sunColor: col('#e3e8eb'), sunIntensity: 0.65, hemiSky: col('#c2d1da'), hemiGround: col('#7d8891'), hemiIntensity: 1.0, exposure: 0.95, fogColor: col('#a6b5bf'), fogDensity: 0.0038, bloom: 0.14, lampsOn: true, headlights: true, envGround: col('#63707a') });
        break;
      case 'rain':
        set({ zenith: col('#42586b'), mid: col('#637b8c'), horizon: col('#94a6b3'), cloudColor: col('#7f909e'), cloud: 0.96, sunDir: new THREE.Vector3(0.2, 0.86, 0.1).normalize(), sunColor: col('#d9e3e8'), sunIntensity: 0.4, hemiSky: col('#aebfcc'), hemiGround: col('#66747f'), hemiIntensity: 0.96, exposure: 0.93, fogColor: col('#7f909d'), fogDensity: 0.005, bloom: 0.19, lampsOn: true, headlights: true, envGround: col('#4d5a65') });
        break;
      case 'thunder':
        set({ zenith: col('#1f2b38'), mid: col('#3a4a5a'), horizon: col('#647380'), cloudColor: col('#4f5f6d'), cloud: 0.99, sunDir: new THREE.Vector3(0.2, 0.86, 0.1).normalize(), sunColor: col('#d6e2eb'), sunIntensity: 0.28, hemiSky: col('#8fa2b1'), hemiGround: col('#505c66'), hemiIntensity: 0.78, exposure: 0.9, fogColor: col('#576875'), fogDensity: 0.0072, bloom: 0.22, lampsOn: true, headlights: true, envGround: col('#3a4652') });
        break;
      case 'snow':
        set({ zenith: col('#7e99b3'), mid: col('#acc2d3'), horizon: col('#dde6ec'), cloudColor: col('#e1e9ee'), cloud: 0.86, sunDir: new THREE.Vector3(0.3, 0.72, 0.25).normalize(), sunColor: col('#fff5e8'), sunIntensity: 1.05, hemiSky: col('#d7e4ed'), hemiGround: col('#a2adb6'), hemiIntensity: 1.1, exposure: 0.98, fogColor: col('#d0dbe2'), fogDensity: 0.0044, bloom: 0.12, lampsOn: true, headlights: true, envGround: col('#8a96a0') });
        break;
      case 'clear':
      default:
        break;
    }
    // Direct shafts only survive when the sun is actually out.
    if (cond === 'partly') base.shaft.multiplyScalar(0.7);
    else if (cond === 'snow') base.shaft.multiplyScalar(0.4);
    else if (cond !== 'clear') base.shaft.setRGB(0, 0, 0);
    if (cond === 'overcast' || cond === 'fog' || cond === 'drizzle' || cond === 'rain' || cond === 'thunder') base.sunScatter.multiplyScalar(0.25);
    themeCache.set(key, base);
    return base;
  }

  Object.assign(base, nightBase);
  switch (cond) {
    case 'partly':
      set({ cloud: 0.42, horizon: col('#1b3454'), sunIntensity: 0.46, hemiIntensity: 0.64, fogColor: col('#0d1a2c'), fogDensity: 0.0024, bloom: 0.5 });
      break;
    case 'overcast':
      set({ zenith: col('#060d18'), mid: col('#0f1b2c'), horizon: col('#1f3045'), cloudColor: col('#2d3d52'), cloud: 0.9, sunIntensity: 0.32, hemiSky: col('#40567f'), hemiGround: col('#141b2a'), hemiIntensity: 0.62, exposure: 1.12, fogColor: col('#101c2b'), fogDensity: 0.004, bloom: 0.48, moon: 0 });
      break;
    case 'fog':
      set({ zenith: col('#1c2a3b'), mid: col('#32445a'), horizon: col('#5a6d80'), cloudColor: col('#586a7d'), cloud: 0.86, sunIntensity: 0.3, hemiSky: col('#647897'), hemiGround: col('#1d2635'), hemiIntensity: 0.76, exposure: 1.1, fogColor: col('#33455a'), fogDensity: 0.012, bloom: 0.46, moon: 0 });
      break;
    case 'drizzle':
      set({ zenith: col('#040a14'), mid: col('#0c1829'), horizon: col('#192a3e'), cloudColor: col('#203046'), cloud: 0.9, sunIntensity: 0.25, hemiIntensity: 0.58, fogColor: col('#0f1c2d'), fogDensity: 0.005, bloom: 0.52, moon: 0 });
      break;
    case 'rain':
      set({ zenith: col('#040a14'), mid: col('#0b1626'), horizon: col('#18283b'), cloudColor: col('#1f2e42'), cloud: 0.96, sunIntensity: 0.22, hemiSky: col('#3a4f78'), hemiGround: col('#0f1724'), hemiIntensity: 0.58, exposure: 1.05, fogColor: col('#0e1b2b'), fogDensity: 0.0062, bloom: 0.55, moon: 0 });
      break;
    case 'thunder':
      set({ zenith: col('#02060d'), mid: col('#07101c'), horizon: col('#111d2c'), cloudColor: col('#182435'), cloud: 0.99, sunIntensity: 0.16, hemiSky: col('#33466c'), hemiGround: col('#0d141f'), hemiIntensity: 0.46, exposure: 1.02, fogColor: col('#0a1420'), fogDensity: 0.009, bloom: 0.58, moon: 0 });
      break;
    case 'snow':
      set({ zenith: col('#111c2f'), mid: col('#283850'), horizon: col('#56677c'), cloudColor: col('#4b5d74'), cloud: 0.84, sunDir: new THREE.Vector3(0.32, 0.58, 0.26).normalize(), sunColor: col('#c5d6ff'), sunIntensity: 0.55, hemiSky: col('#647999'), hemiGround: col('#2a3547'), hemiIntensity: 0.8, exposure: 1.08, fogColor: col('#35475d'), fogDensity: 0.0065, bloom: 0.4, moon: 0, envGround: col('#17202d') });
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
uniform float uSunDisc;
uniform float uGain;
uniform float uCityGlow;
uniform float uDesat;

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
// Rotated-octave fbm: hides the lattice of the value noise so cloud edges do not look blocky.
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 6; i++) {
    v += a * vnoise(p);
    p = m * p * 2.02 + vec2(11.3, 5.7);
    a *= 0.52;
  }
  return v;
}
float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = m * p * 2.02 + vec2(11.3, 5.7);
    a *= 0.5;
  }
  return v;
}
void main() {
  vec3 d = normalize(vDir);
  float hc = max(d.y, 0.0);
  vec3 sd3 = normalize(uSunDir);
  float sd = max(dot(d, sd3), 0.0);
  float clearSky = 1.0 - smoothstep(0.45, 0.86, uCloud);

  // Rayleigh-like gradient: pale horizon band, mid blue, deep zenith.
  vec3 sky = mix(uHorizon, uMid, pow(smoothstep(0.0, 0.40, hc), 0.70));
  sky = mix(sky, uZenith, smoothstep(0.06, 0.90, pow(hc, 0.80)));

  // Forward scattering: the sky around the sun's azimuth is brighter and slightly warmer.
  vec2 dxz = normalize(d.xz + vec2(1e-5));
  vec2 sxz = normalize(sd3.xz + vec2(1e-5));
  float az = max(dot(dxz, sxz), 0.0);
  float hazeBand = 1.0 - smoothstep(0.0, 0.34, hc);
  sky += uSunColor * (pow(az, 4.0) * hazeBand * 0.16 + pow(sd, 10.0) * 0.10) * (0.3 + 0.7 * clearSky);

  // Sun: hard disc with a tight aureole and a wide Mie glow.
  float disc = smoothstep(0.99990, 0.99997, sd);
  vec3 sun = uSunColor * (disc * 13.0 * uSunDisc + pow(sd, 1400.0) * 1.6 + pow(sd, 180.0) * 0.42 + pow(sd, 22.0) * 0.1);
  sky += sun * (0.2 + 0.8 * clearSky);

  // Moon and stars at night.
  float moonDisc = smoothstep(0.99962, 0.99982, sd);
  float moonHalo = smoothstep(0.982, 0.9994, sd);
  vec3 moonCol = vec3(0.93, 0.95, 1.0) * (0.86 + 0.14 * vnoise(d.xz * 260.0 + d.y * 90.0));
  sky = mix(sky, moonCol, moonDisc * uMoon * (1.0 - smoothstep(0.55, 0.9, uCloud)));
  sky += vec3(0.36, 0.46, 0.72) * moonHalo * 0.14 * uMoon * (1.0 - uCloud * 0.7);
  if (uNight > 0.5) {
    vec2 sp = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * vec2(94.0, 116.0);
    vec2 cell = floor(sp);
    float rnd = hash21(cell);
    float star = step(0.99, rnd) * smoothstep(0.3, 0.02, length(fract(sp) - 0.5));
    star *= 0.65 + 0.35 * sin(uTime * 1.8 + rnd * 80.0);
    float starVis = smoothstep(0.02, 0.24, d.y) * (1.0 - smoothstep(0.2, 0.8, uCloud)) * (1.0 - 0.6 * uCityGlow * (1.0 - hc));
    sky += vec3(0.82, 0.9, 1.0) * star * starVis * 1.8;
    // Light-pollution dome: city nights never have a black horizon.
    sky += vec3(0.30, 0.19, 0.11) * pow(1.0 - hc, 5.0) * uCityGlow;
  }

  // Cloud deck on a flattened perspective plane (puffy cumulus in clear weather, full strata when overcast).
  float horizonFade = smoothstep(0.006, 0.2, d.y);
  vec2 cuv = d.xz / (d.y + 0.22) * 0.62;
  vec2 p = cuv + vec2(uTime * 0.0026, uTime * 0.0009);
  float warp = fbm3(p * 0.85 + 2.0);
  vec2 q = p * 1.2 + vec2(warp * 0.9, warp * 0.34);
  float n = fbm(q);
  float n2 = fbm(q * 3.3 + vec2(5.2, 1.3) + warp * 0.35);
  float field = n * 0.8 + n2 * 0.2;
  float lo = mix(0.60, 0.14, uCloud);
  float hi = mix(0.80, 0.50, uCloud);
  float cover = smoothstep(lo, hi, field) * horizonFade;
  // Wispy high-altitude layer.
  float cover2 = smoothstep(mix(0.62, 0.3, uCloud), mix(0.88, 0.64, uCloud), fbm(p * 2.3 + 9.0 + warp * 0.3)) * horizonFade * 0.36;
  cover = clamp(cover + cover2 * (1.0 - cover), 0.0, 1.0);

  // Cheap directional lighting: sample density one step toward the sun for self-shadowing.
  float heavy = smoothstep(0.5, 0.95, uCloud);
  float shade = fbm3(q * 2.2 + 3.0);
  float nSun = fbm(q + sd3.xz * 0.075);
  float lit = clamp(0.47 + (n - nSun) * (4.6 + heavy * 3.8) + (shade - 0.5) * (0.4 + heavy * 0.55), 0.0, 1.0);
  float heightLit = 0.72 + 0.28 * smoothstep(0.0, 0.5, d.y);
  vec3 cloudDark = uCloudColor * mix(mix(0.58, 0.76, heightLit), mix(0.34, 0.52, heightLit), heavy);
  vec3 cloudLit = uCloudColor * mix(mix(0.99, 1.1, heightLit), mix(0.86, 1.02, heightLit), heavy) + uSunColor * 0.12 * clearSky;
  vec3 cloudCol = mix(cloudDark, cloudLit, clamp(lit + (1.0 - uCloud) * 0.22, 0.0, 1.0));
  // Silver lining: thin cloud edges glow when they sit between the viewer and the sun.
  float edge = cover * (1.0 - cover) * 4.0;
  cloudCol += uSunColor * pow(sd, 14.0) * (0.10 + 0.24 * lit + 0.5 * edge) * 0.5 * (0.3 + 0.7 * clearSky);
  cloudCol = mix(uHorizon * 1.02, cloudCol, smoothstep(0.012, 0.24, d.y));
  sky = mix(sky, cloudCol, clamp(cover, 0.0, 0.97));

  // Lightning flashes storm clouds from within.
  sky += vec3(0.72, 0.8, 1.0) * uFlash * (0.25 + 0.65 * shade) * smoothstep(-0.02, 0.22, d.y);

  // Seamlessly sink into the horizon/fog colour at and below the horizon.
  sky = mix(uHorizon, sky, smoothstep(-0.025, 0.04, d.y));
  // Environment capture desaturates the sky a little: hemispherical skylight is far paler than the zenith looks.
  sky = mix(sky, vec3(dot(sky, vec3(0.2126, 0.7152, 0.0722))), uDesat);
  gl_FragColor = vec4(sky * uGain, 1.0);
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

/* ================================================================ Colour grade ================================================================ */

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uVignette: { value: 0.34 },
    uGrain: { value: 0.022 },
    uSaturation: { value: 1.06 },
    uContrast: { value: 1.035 },
  },
  vertexShader: /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: /* glsl */`
uniform sampler2D tDiffuse;
uniform float uTime;
uniform float uVignette;
uniform float uGrain;
uniform float uSaturation;
uniform float uContrast;
varying vec2 vUv;
float gHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
void main() {
  vec2 uv = vUv;
  vec2 c = uv - 0.5;
  // Tiny lens chromatic aberration toward the frame edges.
  float r2 = dot(c, c);
  vec2 ca = c * r2 * 0.0065;
  vec3 col;
  col.r = texture2D(tDiffuse, uv + ca).r;
  col.g = texture2D(tDiffuse, uv).g;
  col.b = texture2D(tDiffuse, uv - ca).b;
  // Filmic S-curve and gentle saturation.
  col = clamp(col, 0.0, 1.0);
  vec3 curved = col * col * (3.0 - 2.0 * col);
  col = mix(col, curved, 0.14);
  col = (col - 0.44) * uContrast + 0.44;
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(lum), col, uSaturation);
  // Split tone: cool shadows, faintly warm highlights.
  col += (1.0 - smoothstep(0.0, 0.45, lum)) * vec3(-0.008, 0.0, 0.014);
  col += smoothstep(0.55, 1.0, lum) * vec3(0.012, 0.005, -0.008);
  // Natural vignette.
  float vig = smoothstep(1.18, 0.38, length(c) * 1.32);
  col *= mix(1.0 - uVignette, 1.0, vig);
  // Subtle film grain (less in highlights).
  float g = gHash(gl_FragCoord.xy + fract(uTime) * 131.0) - 0.5;
  col += g * uGrain * (1.0 - lum * 0.55);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`,
};

/* ================================================================ Atmosphere (haze glow + light shafts) ================================================================ */

const FSQ_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** Quarter-resolution occlusion mask: sky pixels weighted by proximity to the sun. */
const SHAFT_MASK_FRAG = /* glsl */`
uniform sampler2D tDepth;
uniform vec2 uSunUv;
uniform float uAspect;
varying vec2 vUv;
void main() {
  float depth = texture2D(tDepth, vUv).x;
  float sky = step(0.999999, depth);
  vec2 dd = (vUv - uSunUv) * vec2(uAspect, 1.0);
  float fall = exp(-dot(dd, dd) * 2.6);
  gl_FragColor = vec4(vec3(sky * fall), 1.0);
}`;

/** Radial blur toward the sun: gaps between buildings turn into crepuscular rays. */
const SHAFT_BLUR_FRAG = /* glsl */`
uniform sampler2D tMask;
uniform vec2 uSunUv;
varying vec2 vUv;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  const int N = 28;
  vec2 stepv = (uSunUv - vUv) * (0.92 / float(N));
  vec2 uv = vUv + stepv * ign(gl_FragCoord.xy);
  float acc = 0.0;
  float wsum = 0.0;
  for (int i = 0; i < N; i++) {
    float w = 1.0 - 0.55 * float(i) / float(N);
    acc += texture2D(tMask, uv).r * w;
    wsum += w;
    uv += stepv;
  }
  gl_FragColor = vec4(vec3(acc / wsum), 1.0);
}`;

/** Half-resolution scalable ambient obscurance from the scene depth buffer (no extra geometry pass). */
const AO_FRAG = /* glsl */`
uniform sampler2D tDepth;
uniform mat4 uProjInv;
uniform vec2 uTexel;
uniform float uProjScale;
uniform float uRadius;
uniform float uIntensity;
varying vec2 vUv;
vec3 viewPos(vec2 uv) {
  // Rebuild from the exact depth texel: at half resolution the pixel centre falls on a texel corner, and the rounding
  // flips along certain rows, which used to show up as dark horizontal bands across flat ground.
  uv = (floor(uv / uTexel) + 0.5) * uTexel;
  float d = texture2D(tDepth, uv).x;
  vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec2 vUv = vUv + 0.5 * uTexel;
  float d0 = texture2D(tDepth, vUv).x;
  if (d0 >= 0.999999) { gl_FragColor = vec4(1.0); return; }
  vec3 P = viewPos(vUv);
  vec3 Pr = viewPos(vUv + vec2(uTexel.x, 0.0)), Pl = viewPos(vUv - vec2(uTexel.x, 0.0));
  vec3 Pu = viewPos(vUv + vec2(0.0, uTexel.y)), Pd = viewPos(vUv - vec2(0.0, uTexel.y));
  vec3 dx = abs(Pr.z - P.z) < abs(P.z - Pl.z) ? Pr - P : P - Pl;
  vec3 dy = abs(Pu.z - P.z) < abs(P.z - Pd.z) ? Pu - P : P - Pd;
  vec3 N = normalize(cross(dx, dy));
  float dist = max(0.1, -P.z);
  float rPx = min(uRadius * uProjScale / dist, 120.0);
  float R2 = uRadius * uRadius;
  float bias = 0.02 + 0.0035 * dist;
  float sum = 0.0;
  float rot = ign(gl_FragCoord.xy) * 6.2831853;
  for (int i = 0; i < 10; i++) {
    float a = rot + float(i) * 2.3999632;
    float rr = sqrt((float(i) + 0.5) / 10.0) * rPx;
    vec3 v = viewPos(vUv + vec2(cos(a), sin(a)) * rr * uTexel) - P;
    float vv = dot(v, v), vn = dot(v, N);
    float f = max(R2 - vv, 0.0);
    sum += f * f * f * max((vn - bias) / (vv + 0.01), 0.0);
  }
  float ao = max(0.0, 1.0 - sum * uIntensity / (R2 * R2 * R2) * 0.5);
  ao = mix(ao, 1.0, smoothstep(55.0, 105.0, dist));
  gl_FragColor = vec4(ao, ao, ao, 1.0);
}`;

/** Depth-aware 4x4 box blur that removes the sampling pattern without smearing across edges. */
const AO_BLUR_FRAG = /* glsl */`
uniform sampler2D tAo;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform vec2 uNearFar;
varying vec2 vUv;
float linZ(float d) { return uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x)); }
void main() {
  float z0 = linZ(texture2D(tDepth, vUv).x);
  float sum = 0.0;
  float wsum = 0.0;
  for (int y = -2; y <= 1; y++) {
    for (int x = -2; x <= 1; x++) {
      vec2 uv = vUv + (vec2(float(x), float(y)) + 0.5) * uTexel;
      float z = linZ(texture2D(tDepth, uv).x);
      float w = max(0.0, 1.0 - abs(z - z0) / (0.035 * z0 + 0.04)) + 0.0005;
      sum += texture2D(tAo, uv).r * w;
      wsum += w;
    }
  }
  gl_FragColor = vec4(vec3(sum / wsum), 1.0);
}`;

// Store material response in the opaque HDR buffer's unused alpha. Values below
// .5 identify the player for camera blur. Preserve any existing facade/road hooks.
function tagSurface(mat: THREE.Material, response: string, hero = false): void {
  const hook = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + response + hero;
  mat.onBeforeCompile = (shader, renderer) => {
    hook.call(mat, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>',
      `#include <opaque_fragment>\ngl_FragColor.a = ${hero ? '0.4' : '1.0'} - (${response});`);
  };
}

const ATMOSPHERE_FRAG = /* glsl */`
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform sampler2D tShafts;
uniform mat4 uProj;
uniform bool uSSR;
uniform sampler2D tAo;
uniform float uAoStrength;
uniform mat4 uProjInv;
uniform mat4 uViewInv;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunScatter;
uniform float uFogDensity;
uniform vec3 uShaftColor;
varying vec2 vUv;
// Short view-space rays. Misses leave the existing environment lighting intact.
vec3 reflectedScene(vec3 p, vec3 n, vec3 base, float weight) {
  vec3 dir = reflect(normalize(p), n);
  float prev = 0.;
  for (int i = 1; i <= 12; ++i) {
    float t = .16 * float(i*i);
    vec3 q = p + n * .055 + dir*t;
    if (q.z > -.3) break;
    vec4 clip = uProj * vec4(q, 1.);
    vec2 uv = clip.xy / clip.w * .5 + .5;
    vec2 edge = min(uv, 1.-uv);
    if (min(edge.x, edge.y) < .001) break;
    float d = textureLod(tDepth,uv,0.).r;
    float sceneZ = uProj[3][2] / (2.*d - 1. + uProj[2][2]);
    float gap = -q.z - sceneZ;
    if (gap > 0. && prev <= 0. && gap < .28 + .28*float(i)) {
      float fade = smoothstep(.0,.09,min(edge.x,edge.y)) * (1.-smoothstep(13.,24.,t));
      return mix(base,min(textureLod(tDiffuse,uv,0.).rgb,vec3(6.)),weight*fade);
    }
    prev = gap;
  }
  return base;
}
void main() {
  vec4 src = texture2D(tDiffuse, vUv);
  vec3 col = src.rgb;
  float depth = texture2D(tDepth, vUv).x;
  float shaftWeight = 1.;
  if (depth < 0.999999) {
    // Ambient occlusion first, so contact shading sits under the haze rather than on top of it.
    col *= mix(1.0, texture2D(tAo, vUv).r, uAoStrength);
    vec4 clip = vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 vp = uProjInv * clip;
    vp /= vp.w;
    vec3 normal = normalize(cross(dFdx(vp.xyz), dFdy(vp.xyz)));
    float response = (src.a < .5 ? .4 : 1.) - src.a;
    if (uSSR && response > .015 && -vp.z < 75.) {
      col = reflectedScene(vp.xyz, normal, col, response * (1.-smoothstep(45.,75.,-vp.z)));
    }
    vec3 ray = (uViewInv * vec4(vp.xyz, 1.0)).xyz - uCamPos;
    float dist = length(ray);
    vec3 rd = ray / max(dist, 1e-4);
    // Limit veiling light to the air between the camera and each surface.
    shaftWeight = 1. - exp(-dist * .009);
    float fogAmt = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
    float s = max(dot(rd, uSunDir), 0.0);
    // Forward scattering: haze lying toward the sun glows warm and bright.
    col += uSunScatter * fogAmt * (pow(s, 5.0) * 0.9 + pow(s, 48.0) * 1.8);
  }
  col += texture2D(tShafts, vUv).r * uShaftColor * shaftWeight;
  // One non-finite pixel would spread over the whole frame in the blur passes that follow.
  if (!(dot(col, vec3(1.0)) < 1e6)) col = vec3(0.0);
  gl_FragColor = vec4(max(col, 0.0), src.a);
}`;

class AtmospherePass extends Pass {
  readonly uniforms: Record<string, THREE.IUniform>;
  private readonly maskMat: THREE.ShaderMaterial;
  private readonly blurMat: THREE.ShaderMaterial;
  private readonly aoMat: THREE.ShaderMaterial;
  private readonly aoBlurMat: THREE.ShaderMaterial;
  private readonly compMat: THREE.ShaderMaterial;
  private readonly maskRT: THREE.WebGLRenderTarget;
  private readonly blurRT: THREE.WebGLRenderTarget;
  private readonly aoRT: THREE.WebGLRenderTarget;
  private readonly aoBlurRT: THREE.WebGLRenderTarget;
  private readonly maskQuad: FullScreenQuad;
  private readonly blurQuad: FullScreenQuad;
  private readonly aoQuad: FullScreenQuad;
  private readonly aoBlurQuad: FullScreenQuad;
  private readonly compQuad: FullScreenQuad;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sunWorld = new THREE.Vector3(0, 1, 0);
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpD = new THREE.Vector3();
  private readonly shaftColor = new THREE.Color(0, 0, 0);
  private fullW = 1;
  private fullH = 1;
  aoEnabled = true;

  constructor(camera: THREE.PerspectiveCamera) {
    super();
    this.camera = camera;
    const mk = (w: number, h: number) => {
      const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
      rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
      return rt;
    };
    this.maskRT = mk(64, 64);
    this.blurRT = mk(64, 64);
    this.aoRT = mk(64, 64);
    this.aoBlurRT = mk(64, 64);
    this.maskMat = new THREE.ShaderMaterial({
      vertexShader: FSQ_VERT, fragmentShader: SHAFT_MASK_FRAG, depthTest: false, depthWrite: false,
      uniforms: { tDepth: { value: null }, uSunUv: { value: new THREE.Vector2(0.5, 0.5) }, uAspect: { value: 1 } },
    });
    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: FSQ_VERT, fragmentShader: SHAFT_BLUR_FRAG, depthTest: false, depthWrite: false,
      uniforms: { tMask: { value: this.maskRT.texture }, uSunUv: { value: new THREE.Vector2(0.5, 0.5) } },
    });
    this.aoMat = new THREE.ShaderMaterial({
      vertexShader: FSQ_VERT, fragmentShader: AO_FRAG, depthTest: false, depthWrite: false,
      uniforms: {
        tDepth: { value: null }, uProjInv: { value: new THREE.Matrix4() }, uTexel: { value: new THREE.Vector2(1, 1) },
        uProjScale: { value: 500 }, uRadius: { value: 0.9 }, uIntensity: { value: 1.0 },
      },
    });
    this.aoBlurMat = new THREE.ShaderMaterial({
      vertexShader: FSQ_VERT, fragmentShader: AO_BLUR_FRAG, depthTest: false, depthWrite: false,
      uniforms: { tAo: { value: this.aoRT.texture }, tDepth: { value: null }, uTexel: { value: new THREE.Vector2(1, 1) }, uNearFar: { value: new THREE.Vector2(0.25, 1400) } },
    });
    this.uniforms = {
      tDiffuse: { value: null }, tDepth: { value: null }, tShafts: { value: this.blurRT.texture },
      tAo: { value: this.aoBlurRT.texture }, uAoStrength: { value: 0 },
      uProj: { value: camera.projectionMatrix }, uSSR: { value: false },
      uProjInv: { value: new THREE.Matrix4() }, uViewInv: { value: new THREE.Matrix4() },
      uCamPos: { value: new THREE.Vector3() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunScatter: { value: new THREE.Color(0, 0, 0) }, uFogDensity: { value: 0.001 },
      uShaftColor: { value: new THREE.Color(0, 0, 0) },
    };
    this.compMat = new THREE.ShaderMaterial({
      vertexShader: FSQ_VERT, fragmentShader: ATMOSPHERE_FRAG, depthTest: false, depthWrite: false, uniforms: this.uniforms,
    });
    this.maskQuad = new FullScreenQuad(this.maskMat);
    this.blurQuad = new FullScreenQuad(this.blurMat);
    this.aoQuad = new FullScreenQuad(this.aoMat);
    this.aoBlurQuad = new FullScreenQuad(this.aoBlurMat);
    this.compQuad = new FullScreenQuad(this.compMat);
  }

  setSize(width: number, height: number): void {
    this.fullW = width;
    this.fullH = height;
    const w = Math.max(16, Math.round(width / 4)), h = Math.max(16, Math.round(height / 4));
    this.maskRT.setSize(w, h);
    this.blurRT.setSize(w, h);
    const aw = Math.max(16, Math.round(width / 2)), ah = Math.max(16, Math.round(height / 2));
    this.aoRT.setSize(aw, ah);
    this.aoBlurRT.setSize(aw, ah);
    this.maskMat.uniforms.uAspect.value = width / Math.max(1, height);
    this.aoMat.uniforms.uTexel.value.set(1 / width, 1 / height);
    this.aoBlurMat.uniforms.uTexel.value.set(1 / aw, 1 / ah);
  }

  /** Configure for the current frame. */
  configure(sunDir: THREE.Vector3, sunScatter: THREE.Color, fogDensity: number, shaftColor: THREE.Color, aoStrength: number): void {
    this.sunWorld.copy(sunDir).normalize();
    this.uniforms.uSunDir.value.copy(this.sunWorld);
    this.uniforms.uSunScatter.value.copy(sunScatter);
    this.uniforms.uFogDensity.value = fogDensity;
    this.shaftColor.copy(shaftColor);
    this.uniforms.uAoStrength.value = aoStrength;
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const u = this.uniforms;
    const depthTex = readBuffer.depthTexture;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = depthTex;
    u.uProjInv.value.copy(this.camera.projectionMatrixInverse);
    u.uViewInv.value.copy(this.camera.matrixWorld);
    u.uCamPos.value.setFromMatrixPosition(this.camera.matrixWorld);

    if (depthTex) {
      // Ambient occlusion from depth (half resolution) + depth-aware blur.
      if (u.uAoStrength.value > 0.001) {
        const au = this.aoMat.uniforms;
        au.tDepth.value = depthTex;
        au.uProjInv.value.copy(this.camera.projectionMatrixInverse);
        au.uProjScale.value = (0.5 * this.fullH) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov) * 0.5);
        renderer.setRenderTarget(this.aoRT);
        this.aoQuad.render(renderer);
        const bu = this.aoBlurMat.uniforms;
        bu.tDepth.value = depthTex;
        bu.uNearFar.value.set(this.camera.near, this.camera.far);
        renderer.setRenderTarget(this.aoBlurRT);
        this.aoBlurQuad.render(renderer);
      }
      // Sun position in screen space; shafts fade out as the sun leaves the view.
      const sc = u.uShaftColor.value as THREE.Color;
      const facing = this.sunWorld.dot(this.camera.getWorldDirection(this.tmpD));
      // Always start from the configured light. The last frame may have
      // faced another direction and its occlusion texture may still be bound.
      sc.setRGB(0, 0, 0);
      const vis = this.shaftColor.r > 0 ? THREE.MathUtils.smoothstep(facing, 0.25, 0.8) : 0;
      if (vis > 0.01) {
        const v = this.tmpV.copy(this.sunWorld).multiplyScalar(1000).add(u.uCamPos.value).project(this.camera);
        const su = v.x * 0.5 + 0.5, sv = v.y * 0.5 + 0.5;
        this.maskMat.uniforms.tDepth.value = depthTex;
        this.maskMat.uniforms.uSunUv.value.set(su, sv);
        this.blurMat.uniforms.uSunUv.value.set(su, sv);
        renderer.setRenderTarget(this.maskRT);
        this.maskQuad.render(renderer);
        renderer.setRenderTarget(this.blurRT);
        this.blurQuad.render(renderer);
        sc.copy(this.shaftColor).multiplyScalar(vis);
        renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
        this.compQuad.render(renderer);
        return;
      }
    }
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.compQuad.render(renderer);
  }

  override dispose(): void {
    this.maskRT.dispose(); this.blurRT.dispose(); this.aoRT.dispose(); this.aoBlurRT.dispose();
    this.maskMat.dispose(); this.blurMat.dispose(); this.aoMat.dispose(); this.aoBlurMat.dispose(); this.compMat.dispose();
    this.maskQuad.dispose(); this.blurQuad.dispose(); this.aoQuad.dispose(); this.aoBlurQuad.dispose(); this.compQuad.dispose();
  }
}

/* ================================================================ Textures ================================================================ */

function makeRouteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  // U scrolls along the route. Fade across V so drivers can see the
  // pavement through the guide, with narrow coral rails for contrast.
  const grad = g.createLinearGradient(0, 0, 0, 128);
  for (const [stop, alpha] of [[0, 0], [.09, .72], [.16, .32], [.5, .22], [.84, .32], [.91, .72], [1, 0]]) {
    grad.addColorStop(stop, 'rgba(255,83,30,' + alpha + ')');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(255,250,240,0.96)';
  g.lineWidth = 13;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(53, 26); g.lineTo(75, 64); g.lineTo(53, 102);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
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

// Traffic tires and rims are baked into two meshes per body style. Rotate
// around each axle in local space, sharing one phase attribute per car.
function attachAxles(geometry: THREE.BufferGeometry, wheel: { xf: number; xr: number; r: number }, phase: THREE.InstancedBufferAttribute) {
  const pos = geometry.getAttribute('position');
  const axle = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
  for (let i = 0; i < pos.count; ++i) axle.setXY(i, pos.getX(i) > 0 ? wheel.xf : wheel.xr, wheel.r);
  geometry.setAttribute('axle', axle);
  geometry.setAttribute('phase', phase);
}

function rollingMaterial(mat: THREE.MeshStandardMaterial): void {
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute vec2 axle; attribute float phase;\n' + shader.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float c = cos(phase), s = sin(phase);
        mat2 spin = mat2(c,s,-s,c);
        objectNormal.xy = spin * objectNormal.xy;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.xy = axle + spin * (transformed.xy - axle);`);
  };
}

function makeTrafficBeams(capacity: number): THREE.InstancedMesh {
  const plane = new THREE.PlaneGeometry(13, 7);
  plane.rotateX(-Math.PI / 2);
  plane.translate(6.5, 0, 0);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 v;
      void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.); }`,
    fragmentShader: `varying vec2 v;
      void main(){
        float spread = .055 + .26*v.x;
        float side = (abs(v.y-.5)-.105) / spread;
        float glow = exp(-side*side) * smoothstep(0.,.13,v.x) * (1.-smoothstep(.12,1.,v.x));
        gl_FragColor = vec4(.95,.78,.52,.16*glow);
        #include <colorspace_fragment>
      }`,
  });
  const beams = new THREE.InstancedMesh(plane, mat, capacity);
  beams.frustumCulled = false;
  beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return beams;
}


/* ================================================================ Renderer ================================================================ */

interface ConfettiBit {
  x0: number; y0: number; vx: number; vy: number; rot: number; vr: number; w: number; h: number; color: string; delay: number; phase: number; shape: number;
}

type Quality = 'high' | 'medium' | 'low';

interface TrafficGroup {
  variant: number;
  carIdx: number[];
  parked: ParkedCar[];
  phase: THREE.InstancedBufferAttribute;
  angles: Float32Array;
  radius: number;
  nose: number;
  parkedCap: number;
  body: THREE.InstancedMesh;
  glass: THREE.InstancedMesh;
  dark: THREE.InstancedMesh;
  wheels: THREE.InstancedMesh;
  rims: THREE.InstancedMesh;
  head: THREE.InstancedMesh;
  tail: THREE.InstancedMesh;
  shadow: THREE.InstancedMesh;
}

const UI_FONT = '"Space Grotesk Variable", "Space Grotesk", system-ui, sans-serif';
const LABEL_FONT = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace';

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m1 = new THREE.Matrix4();
const _s1 = new THREE.Vector3();
const _c1 = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

/** Drops or flakes at the heaviest setting; normal weather draws half of them. */
const PRECIP_MAX = 3400;

export class Renderer {
  /** Optional look overrides from URL parameters (QA / tuning aid): ?exp=1.1&sun=3.6&hemi=0.5&env=0.9&envGain=0.8&tm=agx */
  static tuning: { exposure?: number; sun?: number; hemi?: number; env?: number; envGain?: number; toneMapping?: string } | null = null;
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
  private readonly gradePass: ShaderPass | null = null;
  private readonly lampLights: THREE.PointLight[] = [];
  private lampArmReach = 2.0;

  private readonly city: CityScene;
  private playerCar: BuiltCar;
  private wheelSpin = { value: 0 };
  viewShift = 0;
  private carShape = '';
  private carLook = '';
  /** Marks a material's reflectivity for screen-space reflections; null when that pass is off. */
  private tagForReflections: ((m: THREE.Material, hero: boolean) => void) | null = null;

  private readonly sky: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly envSkyMat: THREE.ShaderMaterial;
  private atmoPass: AtmospherePass | null = null;
  private motionBlur: MotionBlurPass | null = null;
  private lensFlare: LensFlarePass | null = null;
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
  private routeMesh: THREE.Mesh | null = null;
  private routeCoreMat: THREE.MeshBasicMaterial | null = null;
  private routeRef: unknown = null;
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

  private beams?: THREE.InstancedMesh;
  private readonly cameraFrustum = new THREE.Frustum();
  private readonly trafficBounds = new THREE.Sphere();
  private readonly trafficGroups: TrafficGroup[] = [];
  private trafficHeadMat: THREE.MeshBasicMaterial | null = null;

  private readonly trailGlowTex: THREE.CanvasTexture;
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
  private planner: ShotPlanner | null = null;
  /** The view being held on a landmark, how long for, and whether the picture has been taken. */
  private shot: (Shot & { t: number; taken: boolean }) | null = null;
  private camRise = 0;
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
  private debugCam: { pos: THREE.Vector3; target: THREE.Vector3; fov: number } | null = null;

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
    gl.info.autoReset = false;
    gl.outputColorSpace = THREE.SRGBColorSpace;
    gl.toneMapping = THREE.AgXToneMapping;
    gl.toneMappingExposure = 1.0;
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFShadowMap;

    const params = new URLSearchParams(window.location.search);
    {
      const num = (k: string) => { const v = params.get(k); return v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined; };
      const t = { exposure: num('exp'), sun: num('sun'), hemi: num('hemi'), env: num('env'), envGain: num('envGain'), toneMapping: params.get('tm') || undefined };
      if (Object.values(t).some((v) => v !== undefined)) Renderer.tuning = t;
    }
    const q = params.get('quality') ?? game.settings.drive.quality;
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
    this.camera = new THREE.PerspectiveCamera(56, 1, 0.25, 2800); // real supertalls are seen from across the whole city
    this.camera.position.set(0, 12, 20);

    /* ------------------------------ City ------------------------------ */
    this.city = new CityScene(game.world, { detail: this.quality === 'high' ? 'high' : this.quality === 'medium' ? 'medium' : 'low' });
    this.scene.add(this.city.group);

    /* ------------------------------ Sky dome ------------------------------ */
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color('#3b7ca3') }, uMid: { value: new THREE.Color('#87b9c8') },
        uHorizon: { value: new THREE.Color('#f7dfc4') }, uCloudColor: { value: new THREE.Color('#fff3e1') },
        uSunColor: { value: new THREE.Color('#fff0d2') }, uSunDir: { value: new THREE.Vector3(0.42, 0.66, 0.34).normalize() },
        uCloud: { value: 0.34 }, uNight: { value: 0 }, uMoon: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 },
        uSunDisc: { value: 1 }, uGain: { value: 1 }, uCityGlow: { value: 0 }, uDesat: { value: 0 },
      },
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 36, 22), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
    // Environment-capture twin of the sky: shares every live uniform, but omits the sun disc (the analytic sun light
    // already supplies it) and scales radiance to a physically plausible sky-to-sun ratio for image-based lighting.
    const su = this.skyMat.uniforms;
    this.envSkyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uZenith: su.uZenith, uMid: su.uMid, uHorizon: su.uHorizon, uCloudColor: su.uCloudColor,
        uSunColor: su.uSunColor, uSunDir: su.uSunDir, uCloud: su.uCloud, uNight: su.uNight, uMoon: su.uMoon,
        uTime: su.uTime, uFlash: su.uFlash,
        uSunDisc: { value: 0 }, uGain: { value: 0.55 }, uCityGlow: su.uCityGlow, uDesat: { value: 0.62 },
      },
    });

    /* ------------------------------ Lights ------------------------------ */
    this.hemi = new THREE.HemisphereLight(0xc2e4ff, 0xd8c5a4, 1.15);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d2, 2.55);
    this.sun.castShadow = this.quality !== 'low';
    const sm = this.quality === 'high' ? 3072 : 1024;
    this.sun.shadow.mapSize.set(sm, sm);
    const se = this.quality === 'high' ? 74 : 86;
    this.sun.shadow.camera.left = -se; this.sun.shadow.camera.right = se;
    this.sun.shadow.camera.top = se; this.sun.shadow.camera.bottom = -se;
    this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = 340;
    this.sun.shadow.bias = -0.00028;
    this.sun.shadow.normalBias = 0.28;
    this.sun.shadow.radius = 2.2;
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
    // Practical streetlamp lights around the car (repositioned to the nearest lamps each frame).
    if (this.quality !== 'low') {
      for (let i = 0; i < 4; i++) {
        const pl = new THREE.PointLight(0xffd49c, 0, 38, 2);
        pl.position.set(0, -100, 0);
        this.scene.add(pl);
        this.lampLights.push(pl);
      }
    }

    /* ------------------------------ Hero car ------------------------------ */
    this.playerCar = buildCarModel(game.settings.car, { headlights: true });
    applyCarLook(this.playerCar, game.settings.car, !!game.world.raw.ground);
    this.carShape = carShapeKey(game.settings.car);
    this.carLook = JSON.stringify(game.settings.car);
    this.scene.add(this.playerCar.root);

    /* ------------------------------ Traffic visuals ------------------------------ */
    const t = this.initTraffic();
    for (const g of t.groups) this.trafficGroups.push(g);
    this.trafficHeadMat = t.headMat;

    /* ------------------------------ Beacon ------------------------------ */
    this.trailGlowTex = makeGlowTexture();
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
      const N = PRECIP_MAX;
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
        depthBuffer: true,
      });
      // Depth is resolved from the MSAA buffer so screen-space passes (atmosphere, light shafts) can read it.
      msaaTarget.depthTexture = new THREE.DepthTexture(1, 1);
      msaaTarget.depthTexture.type = THREE.UnsignedIntType;
      const composer = new EffectComposer(gl, msaaTarget);
      composer.addPass(new RenderPass(this.scene, this.camera));
      // Ambient occlusion, haze glow and light shafts are computed from the resolved depth buffer by one pass.
      if (params.get('atmo') !== '0') {
        const atmo = new AtmospherePass(this.camera);
        if (params.get('ao') === '0') atmo.aoEnabled = false;
        composer.addPass(atmo);
        if (this.quality === 'high') {
          atmo.uniforms.uSSR.value = params.get('ssr') !== '0';
          tagSurface(this.city.roadMat, '0.28 * (1.0 - smoothstep(.4,.72,roughness))');
          const surfaced = new Set<THREE.Material>(); // building chunks share one material
          this.city.group.traverse(o => {
            if (!(o instanceof THREE.Mesh) || surfaced.has(o.material)) return;
            if (/^(buildings|landmarks-(facade|glass))$/.test(o.name)) surfaced.add(o.material);
            if (o.name === 'buildings' || o.name === 'landmarks-facade') tagSurface(o.material, '.23 * (1. - smoothstep(.08,.32,roughnessFactor))');
            if (o.name === 'landmarks-glass') tagSurface(o.material, '.28');
          });
          const tagged = new Set<THREE.Material>();
          const tag = (m: THREE.Material, hero: boolean) => {
            if (tagged.has(m) || m.transparent) return;
            tagged.add(m);
            tagSurface(m, m instanceof THREE.MeshPhysicalMaterial && !m.userData.skyOnly ? 'roughness < .05 ? 0. : mix(.33,.16,smoothstep(.08,.3,roughness))' : '0.', hero);
          };
          this.tagForReflections = tag;
          this.playerCar.root.traverse(o => {
            if (o instanceof THREE.Mesh) tag(o.material, true);
          });
          for (const g of this.trafficGroups) {
            tag(g.body.material as THREE.Material, false);
            tag(g.glass.material as THREE.Material, false);
          }
          this.motionBlur = new MotionBlurPass(this.camera);
          composer.addPass(this.motionBlur);
        }
        this.lensFlare = new LensFlarePass(this.camera);
        composer.addPass(this.lensFlare);
        this.atmoPass = atmo;
      }
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.4, 0.55, 0.8);
      if (params.get('bloom') === '0') this.bloomPass.enabled = false;
      composer.addPass(this.bloomPass);
      this.outputPass = new OutputPass();
      composer.addPass(this.outputPass);
      const grade = new ShaderPass(GradeShader);
      if (params.get('grade') === '0') grade.enabled = false;
      composer.addPass(grade);
      this.gradePass = grade;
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

  private lodQueue: TrafficGroup[] = [];
  private lodStarted = false;
  private async loadTraffic(): Promise<void> {
    while (this.lodQueue.length) {
      const group = this.lodQueue.shift()!;
      const asset = await loadCar(US_CARS[group.variant - 8], true);
      if (!asset || !this.trafficGroups.includes(group)) continue;
      const geo = buildTrafficVariant(group.variant);
      const contact = vehicleContact(geo);
      const old = group.shadow.material as THREE.MeshBasicMaterial;
      old.map?.dispose(); old.dispose();
      group.shadow.material = contact.material;
      group.shadow.geometry.dispose();
      group.shadow.geometry = contact.geometry;
      group.radius = geo.wheel.r; group.nose = geo.length / 2;
      for (const k of ['body', 'glass', 'dark', 'wheels', 'rims', 'head', 'tail'] as const) {
        const mesh = group[k];
        mesh.geometry.dispose();
        mesh.geometry = geo[k];
        if (k === 'wheels' || k === 'rims') attachAxles(mesh.geometry, geo.wheel, group.phase);
      }
      group.dark.material = this.lodDark;
      group.rims.material = this.lodRim;
    }
  }

  private readonly lodDark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .68, metalness: .2, side: THREE.DoubleSide });
  private readonly lodRim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .3, metalness: .88 });

  private initTraffic(): { groups: TrafficGroup[]; headMat: THREE.MeshBasicMaterial | null } {
    const cars = this.game.traffic.cars;
    if (!cars.length && !this.game.world.parkedCars.length) return { groups: [], headMat: null };
    const bodyMat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.32, metalness: 0.46, clearcoat: 0.88, clearcoatRoughness: 0.09, envMapIntensity: 1.15 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: '#0b1118', roughness: 0.06, metalness: 0.8, clearcoat: 1.0, clearcoatRoughness: 0.03, envMapIntensity: 1.55 });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#181b1f', roughness: 0.68, metalness: 0.2, side: THREE.DoubleSide });
    const tireMat = new THREE.MeshStandardMaterial({ color: '#0e1012', roughness: 0.9, metalness: 0.02 });
    const rimMat = new THREE.MeshStandardMaterial({ color: '#aeb4ba', roughness: 0.3, metalness: 0.88 });
    const headMat = new THREE.MeshBasicMaterial({ color: '#fff0c4', toneMapped: false });
    const tailMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
    rollingMaterial(tireMat);
    rollingMaterial(rimMat);
    rollingMaterial(this.lodRim);
    this.beams = makeTrafficBeams(cars.length);
    this.scene.add(this.beams);

    // Group moving traffic and kerbside-parked cars by body variant. Each variant owns one set of instanced
    // meshes: the first slots hold the moving cars, the tail slots are refreshed each frame with only the
    // parked cars close to the player (so the thousands city-wide stay cheap).
    const NV = TRAFFIC_VARIANT_COUNT;
    const PARKED_CAP = 40;
    const byVariant: number[][] = Array.from({ length: NV }, () => []);
    cars.forEach((c, i) => byVariant[((c.variant % NV) + NV) % NV].push(i));
    const parkedByVariant: ParkedCar[][] = Array.from({ length: NV }, () => []);
    this.tallParked = this.game.world.parkedCars.filter((p) => TRAFFIC_VARIANT_INFO[((p.variant % NV) + NV) % NV].height > 1.65);
    for (const p of this.game.world.parkedCars) parkedByVariant[((p.variant % NV) + NV) % NV].push(p);
    const groups: TrafficGroup[] = [];
    for (let v = 0; v < NV; v++) {
      const idxs = byVariant[v];
      const parked = parkedByVariant[v];
      if (!idxs.length && !parked.length) continue;
      const loaded = v >= 8 && ready(US_CARS[v - 8] + '-lod');
      const geo = buildTrafficVariant(v);
      const cap = idxs.length + PARKED_CAP;
      const body = new THREE.InstancedMesh(geo.body, bodyMat, cap);
      const glass = new THREE.InstancedMesh(geo.glass, glassMat, cap);
      const dark = new THREE.InstancedMesh(geo.dark, loaded ? this.lodDark : darkMat, cap);
      const phase = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1).setUsage(THREE.DynamicDrawUsage);
      attachAxles(geo.wheels, geo.wheel, phase);
      attachAxles(geo.rims, geo.wheel, phase);
      const wheels = new THREE.InstancedMesh(geo.wheels, tireMat, cap);
      const rims = new THREE.InstancedMesh(geo.rims, loaded ? this.lodRim : rimMat, cap);
      const head = new THREE.InstancedMesh(geo.head, headMat, cap);
      const tail = new THREE.InstancedMesh(geo.tail, tailMat, cap);
      const contact = vehicleContact(geo);
      const shadow = new THREE.InstancedMesh(contact.geometry, contact.material, cap);
      body.castShadow = this.quality !== 'low';
      for (const m of [body, glass, dark, wheels, rims]) m.receiveShadow = true;
      for (const m of [body, glass, dark, wheels, rims, head, tail, shadow]) {
        m.frustumCulled = false;
        m.count = idxs.length; m.visible = m.count > 0;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.scene.add(m);
      }
      shadow.renderOrder = 1;
      body.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
      tail.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
      groups.push({ variant: v, carIdx: idxs, parked, phase, angles: new Float32Array(idxs.length), radius: geo.wheel.r, nose: geo.length / 2, parkedCap: PARKED_CAP, body, glass, dark, wheels, rims, head, tail, shadow });
      if (v >= 8 && !loaded) this.lodQueue.push(groups[groups.length - 1]);
    }
    return { groups, headMat };
  }

  /* ================================================================ Debug / photo-mode camera ================================================================ */

  /** Diagnostics helper (only wired up under ?debug=1): pin the camera to an arbitrary pose for QA screenshots. */
  setDebugCamera(pos: [number, number, number], target: [number, number, number], fov = 55, hideHud = true): void {
    this.debugCam = { pos: new THREE.Vector3(...pos), target: new THREE.Vector3(...target), fov };
    if (hideHud) {
      const fx = document.getElementById('fx-canvas'); if (fx) fx.style.display = 'none';
    }
    if (this.playerCar?.root) this.playerCar.root.visible = false;
    if (this.routeMesh) this.routeMesh.visible = false;
    if (this.beacon) this.beacon.visible = false;
  }

  clearDebugCamera(): void {
    this.debugCam = null;
    if (this.playerCar?.root) this.playerCar.root.visible = true;
    if (this.routeMesh) this.routeMesh.visible = true;
    if (this.beacon) this.beacon.visible = true;
    const fx = document.getElementById('fx-canvas'); if (fx) fx.style.display = '';
  }

  /** Current frame statistics (after post-processing passes) for performance diagnostics. */
  getFrameStats(): { calls: number; triangles: number; geometries: number; textures: number; programs: number } {
    const info = this.renderer.info;
    return {
      calls: info.render.calls, triangles: info.render.triangles,
      geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length ?? 0,
    };
  }

  /** Traffic-signal state for a vehicle at (x, z) travelling along `heading`, or null when no signal governs it. */
  signalState(x: number, z: number, heading: number, range?: number): 'green' | 'amber' | 'red' | null {
    return this.city.signals?.stateFor(x, z, heading, range) ?? null;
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
      this.city.detailRange = 260;
      if (this.motionBlur) this.motionBlur.enabled = false;
      if (this.atmoPass) this.atmoPass.uniforms.uSSR.value = false;
      this.dprCap = 1.25;
      this.renderer.shadowMap.enabled = true;
      this.perfWarmup = 0; this.perfAccum = 0; this.perfFrames = 0;
    } else if (this.quality === 'medium') {
      this.quality = 'low';
      this.city.detailRange = 140;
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
    const phase = this.game.sky();
    const { intensity } = this.game.weather;
    // Shops close and people go home from about ten at night until six.
    const hour = Number(/T(\d\d)/.exec(this.game.weather.localTime)?.[1] ?? 20);
    const late = phase !== 'night' ? 0 : hour < 5 ? 1 : hour < 6 ? 0.7 : hour >= 23 ? 0.7 : hour >= 22 ? 0.35 : 0;
    const key = `${phase}|${cond}|${intensity.toFixed(2)}|${late}`;
    if (!force && key === this.themeKey) return;
    this.themeKey = key;
    const cfg = buildTheme(phase, cond, intensity);
    this.currentTheme = cfg;
    this.isNight = !day;
    this.isWet = cond === 'rain' || cond === 'thunder' || cond === 'drizzle';
    this.isSnow = cond === 'snow';
    this.isFoggy = cond === 'fog' || cond === 'overcast';
    this.isStorm = cond === 'thunder';
    this.lampsOn = cfg.lampsOn;

    this.city.applyLook({ day, condition: cond, lampsOn: cfg.lampsOn, late, storm: this.isStorm || cond === 'rain' });

    const u = this.skyMat.uniforms;
    u.uZenith.value.copy(cfg.zenith); u.uMid.value.copy(cfg.mid); u.uHorizon.value.copy(cfg.horizon);
    u.uCloudColor.value.copy(cfg.cloudColor); u.uSunColor.value.copy(cfg.sunColor); u.uSunDir.value.copy(cfg.sunDir);
    u.uCloud.value = cfg.cloud; u.uNight.value = day ? 0 : 1; u.uMoon.value = cfg.moon; u.uFlash.value = 0;
    u.uCityGlow.value = cfg.cityGlow;
    this.envSkyMat.uniforms.uGain.value = cfg.envGain;

    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(cfg.fogColor); fog.density = cfg.fogDensity;
    this.atmoPass?.configure(cfg.sunDir, cfg.sunScatter, cfg.fogDensity, cfg.shaft, this.atmoPass.aoEnabled ? 0.85 : 0);
    this.hemi.color.copy(cfg.hemiSky); this.hemi.groundColor.copy(cfg.hemiGround); this.hemi.intensity = cfg.hemiIntensity;
    this.sun.color.copy(cfg.sunColor); this.sun.intensity = cfg.sunIntensity;
    this.rimLight.color.set(this.isNight ? '#6d9bf0' : this.isSnow ? '#e2ecff' : '#8eb9ff');
    this.rimLight.intensity = this.isNight ? 0.46 : this.isSnow ? 0.34 : 0.3;
    this.heroLight.intensity = this.isNight ? 28 : this.isFoggy || this.isWet ? 5 : 0;
    this.playerCar.bodyMat.envMapIntensity = this.isNight ? 1.9 : 1.45;
    this.renderer.toneMappingExposure = cfg.exposure;
    const tune = Renderer.tuning;
    if (tune) {
      if (tune.exposure !== undefined) this.renderer.toneMappingExposure = tune.exposure;
      if (tune.sun !== undefined) this.sun.intensity = tune.sun;
      if (tune.hemi !== undefined) this.hemi.intensity = tune.hemi;
      if (tune.env !== undefined) this.scene.environmentIntensity = tune.env;
      if (tune.envGain !== undefined) this.envSkyMat.uniforms.uGain.value = tune.envGain;
      if (tune.toneMapping !== undefined) {
        const map: Record<string, THREE.ToneMapping> = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping, linear: THREE.LinearToneMapping };
        const tm = map[tune.toneMapping];
        if (tm !== undefined && this.renderer.toneMapping !== tm) {
          this.renderer.toneMapping = tm;
          this.scene.traverse((o) => {
            const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
            for (const mat of Array.isArray(m) ? m : m ? [m] : []) mat.needsUpdate = true;
          });
        }
      }
    }
    if (this.bloomPass) {
      // Keep bloom as a controlled kiss of light on lamps, neon and chrome rather than a milky haze.
      this.bloomPass.strength = cfg.bloom * (this.isNight ? 0.7 : 0.62);
      this.bloomPass.threshold = cfg.bloomThreshold;
      this.bloomPass.radius = cfg.bloomRadius;
    }
    if (this.gradePass) {
      const gu = this.gradePass.uniforms;
      // AgX is deliberately flat: add back a little contrast and colour so daylight reads like a photograph.
      gu.uSaturation.value = this.isNight ? 1.1 : this.isSnow ? 1.02 : 1.16;
      gu.uContrast.value = this.isNight ? 1.08 : 1.2;
      gu.uVignette.value = this.isNight ? 0.3 : 0.14;
      gu.uGrain.value = this.isNight ? 0.028 : 0.02;
    }
    if (this.trafficHeadMat) {
      if (this.isNight) this.trafficHeadMat.color.setRGB(2.6, 2.1, 1.35);
      else if (cfg.headlights) this.trafficHeadMat.color.setRGB(1.8, 1.5, 1.1);
      else this.trafficHeadMat.color.setRGB(1.05, 0.98, 0.82);
    }
    if (this.playerCar.headLight) {
      const l = this.playerCar.headLight;
      if (this.isNight) l.intensity = 300;
      else if (cfg.headlights) l.intensity = 95;
      else l.intensity = 0;
      l.visible = l.intensity > 1;
      l.color.set(LAMPS[this.game.settings.car.lamps].beam);
    }
    this.playerCar.amberMat.emissiveIntensity = this.isNight ? .85 : .08;
    this.playerCar.headMat.emissiveIntensity = this.isNight ? 2.8 : 0.42;
    this.playerCar.glow.material.opacity = this.isNight ? 0.85 : 0.4;

    const envKey = `${phase}|${cond}|${cfg.cloud.toFixed(2)}`;
    if (envKey !== this.envKey || Renderer.tuning?.envGain !== undefined) {
      this.envKey = envKey;
      this.rebuildEnvironment(cfg);
    }
    this.scene.environmentIntensity = this.isWet ? 1.15 : this.isSnow ? 0.95 : 1.0;
    if (this.city.lamps) void this.city.lamps.length;
  }

  /** Park a few practical point lights at the closest streetlamps so night tarmac, glass and paint pick up warm pools. */
  private updateLampLights(carX: number, carY: number): void {
    if (!this.lampLights.length) return;
    const on = this.lampsOn || this.currentTheme?.headlights || false;
    if (!on) {
      for (const pl of this.lampLights) pl.intensity = 0;
      return;
    }
    const lamps = this.city.lamps;
    if (!lamps.length) { for (const pl of this.lampLights) pl.intensity = 0; return; }
    const nearest: { d: number; x: number; z: number }[] = [];
    const reach = this.lampArmReach;
    for (let i = 0; i < lamps.length; i++) {
      const l = lamps[i];
      const dx = l.x - carX, dz = l.y - carY;
      const d = dx * dx + dz * dz;
      if (d > 72 * 72) continue;
      const hx = l.x + Math.sin(l.angle) * reach;
      const hz = l.y + Math.cos(l.angle) * reach;
      const item = { d, x: hx, z: hz };
      if (nearest.length < this.lampLights.length) { nearest.push(item); nearest.sort((a, b) => a.d - b.d); }
      else if (d < nearest[nearest.length - 1].d) { nearest[nearest.length - 1] = item; nearest.sort((a, b) => a.d - b.d); }
    }
    const base = this.isNight ? 95 : this.isStorm ? 46 : 32;
    for (let i = 0; i < this.lampLights.length; i++) {
      const pl = this.lampLights[i];
      const n = nearest[i];
      if (!n) { pl.intensity = 0; continue; }
      pl.position.set(n.x, 6.6, n.z);
      const fade = 1 - smoothstep(44 * 44, 72 * 72, n.d) * 0.75;
      pl.intensity = base * fade;
      pl.color.set(this.isNight ? 0xffd096 : 0xffe0b6);
    }
  }

  private rebuildEnvironment(cfg: ThemeCfg): void {
    // Image-based lighting comes from the game's own sky (clouds, haze and sun glow included) plus a lit ground
    // plane, so reflections on glass, paint and wet tarmac match what is actually on screen.
    const envScene = new THREE.Scene();
    const sky = new THREE.Mesh(this.sky.geometry, this.envSkyMat);
    sky.scale.setScalar(0.05);
    envScene.add(sky);
    const groundGeo = new THREE.CircleGeometry(60, 32);
    groundGeo.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(groundGeo, new THREE.MeshBasicMaterial({ color: cfg.envGround }));
    ground.position.y = -1.2;
    envScene.add(ground);

    try {
      const cubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: false });
      const cubeCam = new THREE.CubeCamera(0.1, 100, cubeRT);
      cubeCam.update(this.renderer, envScene);
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const rt = pmrem.fromCubemap(cubeRT.texture);
      if (this.envTarget.rt) this.envTarget.rt.dispose();
      this.envTarget.rt = rt;
      this.scene.environment = rt.texture;
      pmrem.dispose();
      cubeRT.dispose();
    } catch {
      /* environment reflections are nice-to-have */
    }
    groundGeo.dispose();
    (ground.material as THREE.Material).dispose();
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
    this.orbitTargetPitch = this.game.cameraMode === 'street'
      ? clamp(this.orbitTargetPitch + dy * 0.005, -1.25, 1.45)
      : clamp(this.orbitTargetPitch + dy * 0.004, -0.32, 0.85);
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

  /** Landmarks modelled for this city that are not on the delivery list. */
  bonusLandmarks(): { id: string; name: string; x: number; y: number }[] {
    return this.city.resolvedLandmarks.filter((r) => !r.def.snapshotId).map((r) => ({ id: r.def.id, name: r.def.name, x: r.x, y: r.y }));
  }

  /** Work out the landmark picture on the way there, and hold it once the stop is reached. */
  private updateShot(dt: number): void {
    const game = this.game, target = game.currentTarget();
    if (game.legPause <= 0 || !target) {
      if (this.shot) { this.shot = null; this.camInit = false; this.camRise = 0; }
      if (target && this.planner?.target !== target) {
        const sun = this.currentTheme?.sunDir;
        this.planner = new ShotPlanner(target, game.world, sun?.x ?? 0.4, sun?.z ?? 0.3);
      }
      if (game.phase === 'driving') this.planner?.step(3);
      return;
    }
    if (!this.shot && this.planner?.target === target) {
      this.planner.step(Infinity);
      if (this.planner.best) this.shot = { ...this.planner.best, t: 0, taken: false };
    }
    if (this.shot) this.shot.t += dt;
  }

  private poseCamera(s: Shot & { t: number }): void {
    // A slow sideways drift gives the still some depth.
    const len = Math.hypot(s.tx - s.x, s.ty - s.y) || 1, slide = (s.t - SHOT_TIME / 2) * Math.min(1.1, len * 0.012);
    this.camera.position.set(s.x - ((s.ty - s.y) / len) * slide, s.h, s.y + ((s.tx - s.x) / len) * slide);
    this.camera.lookAt(s.tx, s.th, s.ty);
    this.camera.fov = s.fov - s.t * 0.5;
    this.camera.updateProjectionMatrix();
    this.sky.position.copy(this.camera.position);
  }

  /** Copy the frame that was just drawn, before the browser clears it. */
  private takePicture(): void {
    const W = 640, H = 420, src = this.canvas, out = document.createElement('canvas');
    out.width = W; out.height = H;
    const k = Math.min(src.width / W, src.height / H), sw = W * k, sh = H * k;
    out.getContext('2d')?.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, W, H);
    try { this.game.pictureTaken(out.toDataURL('image/jpeg', 0.84)); } catch { /* the drive goes on without a picture */ }
  }

  /** Extra camera height needed to see the car over whatever stands between it and the lens. */
  private riseOver(cx: number, cy: number, camX: number, camZ: number, height: number): number {
    let need = height;
    const EYE = 1.2;
    const test = (x: number, y: number, heading: number, variant: number) => {
      if ((x - cx) ** 2 + (y - cy) ** 2 > 21 * 21) return;
      const info = TRAFFIC_VARIANT_INFO[variant], hl = info.length / 2 + 0.3, hw = info.width / 2 + 0.3;
      const c = Math.cos(heading), s = Math.sin(heading);
      for (let k = 2; k <= 13; k++) {
        const t = k / 12, dx = cx + (camX - cx) * t - x, dy = cy + (camZ - cy) * t - y;
        if (Math.abs(dx * c + dy * s) > hl || Math.abs(dy * c - dx * s) > hw) continue;
        need = Math.max(need, EYE + (info.height + 0.45 - EYE) / Math.min(1, t));
      }
    };
    for (const v of this.game.traffic.cars) test(v.x, v.y, v.heading, v.variant);
    for (const p of this.tallParked) test(p.x, p.y, p.heading, p.variant);
    return Math.min(8.5, need) - height;
  }

  private updateCamera(dt: number): void {
    this.updateShot(dt);
    const game = this.game;
    const car = game.car;
    const mode = game.cameraMode;
    this.playerCar.chassis.visible = mode !== 'street';
    if (this.debugCam) {
      this.camera.position.copy(this.debugCam.pos);
      this.camera.lookAt(this.debugCam.target);
      this.camera.fov = this.debugCam.fov;
      this.camera.updateProjectionMatrix();
      this.sky.position.copy(this.camera.position);
      return;
    }
    if (this.shot) { this.playerCar.chassis.visible = true; this.poseCamera(this.shot); return; }
    if (mode !== this.lastMode) {
      this.lastMode = mode;
      this.orbitTargetYaw = 0; this.orbitTargetPitch = 0;
      this.orbitYaw = 0; this.orbitPitch = 0;
      this.zoomTarget = 1;
    }
    const step = dt > 0 ? dt : 1 / 60;

    if (!this.dragging) {
      this.orbitHold += step;
      if (mode !== 'drone' && (mode !== 'street' || Math.abs(car.vf) > 1) && this.orbitHold > 1.35) {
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

    this.camLift += (game.lift + game.ride - this.camLift) * (this.camInit ? damp(mode === 'hood' || mode === 'street' ? 30 : 9, step) : 1);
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
      this.camera.position.y += this.camLift;
      this.camera.lookAt(this.camLook.x, this.camLook.y + this.camLift, this.camLook.z);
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
      // Bolted to the body: any smoothing here would let the lens slide back over the roof as speed builds.
      const { eyeX, eyeY } = BODY_SPECS[game.settings.car.body];
      const hx = Math.cos(car.heading), hz = Math.sin(car.heading);
      this.camPos.set(cx + hx * eyeX, eyeY, cy + hz * eyeX);
      this.camLook.set(cx + hx * 24, 1.15 + (eyeY - 1.74) * 0.6, cy + hz * 24);
    } else if (mode === 'street') {
      // Stabilised roof camera. Keep the horizon level and zoom optically.
      desiredFov = clamp(69 * this.zoom, 48, 92);
      this.camYaw = targetYaw;
      this.camPos.set(cx, 2.48, cy);
      this.camLook.set(cx + Math.cos(targetYaw), 2.48 + Math.tan(this.orbitPitch - 0.07), cy + Math.sin(targetYaw));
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
      const flat = (3.85 + speedF * 0.35 + this.orbitPitch * 5.4) * (0.9 + 0.1 * this.zoom);
      const rise = this.riseOver(cx, cy, cx - fx * dist, cy - fz * dist, flat);
      this.camRise += (rise - this.camRise) * damp(rise > this.camRise ? 7 : 1.8, step);
      const height = flat + this.camRise;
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

    const shakeAmp = mode !== 'street' && sh > 0.02 ? sh * (mode === 'hood' ? 0.012 : 0.02) : 0;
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
    // Everything above is worked out as if the road were flat; ride up with the deck at the end.
    this.camera.position.y += this.camLift;
    this.camera.lookAt(this.camLook.x, this.camLook.y + this.camLift + (mode === 'hood' ? 24 : mode === 'chase' ? 5 : 0) * this.game.slope, this.camLook.z);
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

  private camLift = 0;
  private tallParked: { x: number; y: number; heading: number; variant: number }[] = [];
  private readonly trafficLift = new Map<object, number>();

  private updateRoute(): void {
    const game = this.game;
    const route = game.route;
    if (route !== this.routeRef) {
      this.routeRef = route;
      if (this.routeMesh) { this.scene.remove(this.routeMesh); this.routeMesh = null; }
      this.routeCoreGeo?.dispose();
      this.routeCoreGeo = null;
      if (route && route.pts.length >= 4) {
        if (!this.routeTex) {
          this.routeTex = makeRouteTexture();
          this.routeTex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        }
        this.routeCoreGeo = this.buildRouteGeometry(route.pts, 0.61, 0.092);
        {
          const pos = this.routeCoreGeo.getAttribute('position');
          let h = game.lift;
          for (let i = 0; i < pos.count; i++) { h = game.world.deckAt(pos.getX(i), pos.getZ(i), h, 1); pos.setY(i, 0.092 + h); }
        }
        this.routeCoreMat ??= new THREE.MeshBasicMaterial({
          map: this.routeTex, transparent: true, opacity: 0.92, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
          polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
        });
        this.routeMesh = new THREE.Mesh(this.routeCoreGeo, this.routeCoreMat);
        this.routeMesh.renderOrder = 4;
        this.scene.add(this.routeMesh);
      }
    }
    const visible = !this.debugCam && game.cameraMode !== 'street' && Boolean(route && this.routeMesh && !game.finishing && game.legPause <= 0);
    if (this.routeMesh) this.routeMesh.visible = visible;
    if (this.routeTex && visible) {
      this.routeTex.offset.x = -((this.time * 0.85) % 1);
    }
  }

  private updateBeacon(dt: number): void {
    const game = this.game;
    const target = game.currentTarget();
    const visible = !this.debugCam && game.cameraMode !== 'street' && Boolean(target && !game.finishing && game.legPause <= 0);
    this.beacon.visible = visible;
    if (!target || !visible) return;
    this.beacon.position.set(target.roadX, game.world.deckAt(target.roadX, target.roadY, 99), target.roadY);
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
    const y = 0.088 + this.game.lift;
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
        pos.setXYZ(i, p.x, 0.75 + t * 2.1 + game.lift, p.y);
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
        pos.setXYZ(i, p.x, 0.55 + t * 0.9 + Math.abs(p.vx) * 0.05 + game.lift, p.y);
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
    const k = clamp(w.intensity, 0, 1);
    this.precip.geometry.setDrawRange(0, Math.round(PRECIP_MAX * (0.12 + 0.76 * k)));
    u.uFall.value = snow ? 1 : heavy ? (cond === 'thunder' ? 1.28 : 1.05) : 0.72;
    u.uOpacity.value = Math.min(1, (snow ? 0.96 : heavy ? (this.isNight ? 0.5 : 0.62) : 0.36) * (0.75 + 0.5 * k));
    u.uWind.value.set(w.windKmh * 0.06, w.windKmh * 0.03 + (snow ? 0.25 : 0.1));
    const cp = this.camera.position;
    u.uCenter.value.set(cp.x, cp.y * 0.55 + 5, cp.z);
    u.uPR.value = this.dpr;
  }

  /* ================================================================ Traffic ================================================================ */

  private syncTraffic(dt: number): void {
    if (!this.trafficGroups.length) return;
    const cars = this.game.traffic.cars;
    const night = this.isNight;
    const beams = this.beams!;
    beams.count = 0;
    const bounds = this.trafficBounds;
    for (const g of this.trafficGroups) {
      let moving = 0;
      for (let i = 0; i < g.carIdx.length; i++) {
        const c = cars[g.carIdx[i]];
        g.angles[i] = (g.angles[i] - c.speed * dt / (g.radius * c.scale)) % (2 * Math.PI);
        const lift = this.game.world.deckAt(c.x, c.y, this.trafficLift.get(c) ?? 0);
        this.trafficLift.set(c, lift);
        bounds.center.set(c.x, 1 + lift, c.y);
        bounds.radius = night ? 21 : 9;
        if (!this.cameraFrustum.intersectsSphere(bounds) && bounds.center.distanceToSquared(this.camera.position) > 32 ** 2) continue;
        const slot = moving++;
        g.phase.setX(slot, g.angles[i]);
        g.body.setColorAt(slot, _c1.set(TRAFFIC_COLORS[c.colorIdx % TRAFFIC_COLORS.length]));
        _q1.setFromAxisAngle(UP, -c.heading);
        if (lift > 0.05) {
          const cx = Math.cos(c.heading) * 1.4, cz = Math.sin(c.heading) * 1.4;
          _q1.multiply(_q2.setFromAxisAngle(_v2.set(0, 0, 1), Math.atan2(this.game.world.deckAt(c.x + cx, c.y + cz, lift) - this.game.world.deckAt(c.x - cx, c.y - cz, lift), 2.8)));
        }
        _s1.set(c.scale, c.scale, c.scale);
        _v1.set(c.x, 0.043 + lift, c.y);
        _m1.compose(_v1, _q1, _s1);
        g.body.setMatrixAt(slot, _m1);
        g.glass.setMatrixAt(slot, _m1);
        g.dark.setMatrixAt(slot, _m1);
        g.wheels.setMatrixAt(slot, _m1);
        g.rims.setMatrixAt(slot, _m1);
        g.head.setMatrixAt(slot, _m1);
        g.tail.setMatrixAt(slot, _m1);
        _v2.set(c.x, 0.057 + lift, c.y);
        _m1.compose(_v2, _q1, _s1);
        g.shadow.setMatrixAt(slot, _m1);
        if (night) {
          const nose = c.scale * g.nose;
          _v2.set(c.x + nose * Math.cos(c.heading), .066 + lift, c.y + nose * Math.sin(c.heading));
          beams.setMatrixAt(beams.count++, _m1.compose(_v2, _q1, _s1));
        }
        const b = c.braking;
        if (night) _c1.setRGB(b ? 3.9 : 1.55, b ? 0.3 : 0.11, b ? 0.16 : 0.06);
        else _c1.setRGB(b ? 2.0 : 0.82, b ? 0.2 : 0.08, b ? 0.1 : 0.045);
        g.tail.setColorAt(slot, _c1);
      }
      // Refresh the kerbside-parked slots with cars within ~120 m of the player; everything farther is not drawn.
      const R2 = 124 * 124;
      const px = this.game.car.x, pz = this.game.car.y;
      let pCount = 0;
      for (const p of g.parked) {
        if (pCount >= g.parkedCap) break;
        const dx = p.x - px, dz = p.y - pz;
        if (dx * dx + dz * dz > R2) continue;
        bounds.center.set(p.x, 1, p.y);
        bounds.radius = 9;
        if (!this.cameraFrustum.intersectsSphere(bounds) && dx*dx + dz*dz > 32 ** 2) continue;
        const slot = moving + pCount;
        g.phase.setX(slot, 0);
        _q1.setFromAxisAngle(UP, -p.heading);
        _s1.set(p.scale, p.scale, p.scale);
        _v1.set(p.x, 0.043, p.y);
        _m1.compose(_v1, _q1, _s1);
        g.body.setMatrixAt(slot, _m1); g.glass.setMatrixAt(slot, _m1); g.dark.setMatrixAt(slot, _m1);
        g.wheels.setMatrixAt(slot, _m1); g.rims.setMatrixAt(slot, _m1); g.head.setMatrixAt(slot, _m1); g.tail.setMatrixAt(slot, _m1);
        _v2.set(p.x, 0.057, p.y);
        _m1.compose(_v2, _q1, _s1);
        g.shadow.setMatrixAt(slot, _m1);
        g.body.setColorAt(slot, _c1.set(TRAFFIC_COLORS[p.colorIdx % TRAFFIC_COLORS.length]));
        g.tail.setColorAt(slot, _c1.setRGB(0.3, 0.03, 0.02));
        pCount++;
      }
      g.phase.needsUpdate = true;
      const total = moving + pCount;
      for (const m of [g.body, g.glass, g.dark, g.wheels, g.rims, g.head, g.tail, g.shadow]) {
        m.count = total;
        m.visible = total > 0;
        if (!total) continue;
        m.instanceMatrix.needsUpdate = true;
      }
      if (g.body.instanceColor) g.body.instanceColor.needsUpdate = true;
      if (g.tail.instanceColor) g.tail.instanceColor.needsUpdate = true;
    }
    beams.visible = beams.count > 0;
    if (beams.visible) beams.instanceMatrix.needsUpdate = true;
  }

  /* ================================================================ Main render ================================================================ */

  /**
   * Compile all scene materials through KHR_parallel_shader_compile. The synchronous path links ~80 programs one after
   * another on the main thread, which froze the loading screen for about ten seconds on a cold shader cache.
   */
  async compileAll(): Promise<void> {
    // Firefox does not expose the extension; its first frame compiles on demand, as before.
    this.render(0, true);
    if (!this.renderer.getContext().getExtension('KHR_parallel_shader_compile')) return this.uploadTextures();
    // Programs depend on the target they draw into (linear HDR for the composer, tone-mapped sRGB for the canvas).
    const previous = this.renderer.getRenderTarget();
    if (this.composer) this.renderer.setRenderTarget(this.composer.readBuffer);
    const done = this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.setRenderTarget(previous);
    await done;
    await this.uploadTextures();
  }

  /**
   * Send every texture to the graphics card while the loading screen is up. Otherwise each waits until something wearing
   * it first comes into view, and a colour and normal map arriving together cost 40 ms in the middle of a drive.
   */
  private async uploadTextures(): Promise<void> {
    const found = new Set<THREE.Texture>();
    const take = (v: unknown): void => {
      const t = v as THREE.Texture | null;
      if (t?.isTexture && !t.isRenderTargetTexture && t.image && t.version > 0) found.add(t);
    };
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
        Object.values(mat).forEach(take);
        const { uniforms } = this.renderer.properties.get(mat) as { uniforms?: Record<string, { value: unknown }> };
        for (const u of Object.values(uniforms ?? {})) take(u?.value);
      }
    });
    let since = performance.now();
    for (const t of found) {
      this.renderer.initTexture(t);
      if (performance.now() - since > 24) { await new Promise((r) => setTimeout(r)); since = performance.now(); }
    }
  }

  render(dt: number, setupOnly = false): void {
    const game = this.game;
    // Count every pass (shadow, beauty, GTAO, bloom, grade, output) in the diagnostic frame stats.
    this.renderer.info.reset();
    const adt = game.paused ? 0 : Math.min(dt, 0.1);
    this.time += adt;
    this.checkResize();
    this.applyTheme();
    this.updateCamera(adt);
    this.updateHeroView();
    if (this.viewShift > 0) this.camera.setViewOffset(this.vw, this.vh, this.viewShift, 0, this.vw, this.vh);
    else if (this.camera.view?.enabled) this.camera.clearViewOffset();
    this.updatePlayerCar(adt);
    this.city.update(adt, this.time, { x: game.car.x, y: game.car.y });
    this.camera.updateMatrixWorld();
    this.cameraFrustum.setFromProjectionMatrix(_m1.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    this.city.streamGround(this.renderer, this.camera.position.x, this.camera.position.z);
    this.city.updateTreeVisibility(this.cameraFrustum, this.camera.position.x, this.camera.position.z);
    this.syncTraffic(adt);
    if (!setupOnly && !this.lodStarted) {
      this.lodStarted = true;
      requestAnimationFrame(() => { void this.loadTraffic(); void this.loadTraffic(); });
    }
    this.updateRoute();
    this.updateBeacon(adt);
    this.updateSkids();
    this.updateSmokeSparks();
    this.updateWeatherFx(adt);

    // Sky/fog and weather extras.
    const skyU = this.skyMat.uniforms;
    skyU.uTime.value = this.time;
    if (this.isStorm && game.settings.weather.lightning) {
      this.nextLightning -= adt;
      if (this.nextLightning <= 0) { this.lightning = 1; this.nextLightning = (3.4 + Math.random() * 5.5) * Math.pow(2, 1 - 2 * game.weather.intensity); }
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
    if (this.lensFlare) {
      const lit = this.currentTheme && this.currentTheme.sunIntensity > 0.05 ? 1 : 0;
      this.lensFlare.setSun(sunDir, this.sun.color, lit * (this.isStorm ? 0.25 : 1) * Math.min(1, Math.max(0, sunDir.y) * 3));
    }
    // During a landmark picture the shadows belong there instead.
    const sx = this.shot ? (this.shot.tx + this.shot.x) / 2 : car.x, sy = this.shot ? (this.shot.ty + this.shot.y) / 2 : car.y;
    this.sun.position.set(sx + sunDir.x * 130, Math.max(40, sunDir.y * 150), sy + sunDir.z * 130);
    this.sun.target.position.set(sx, 0, sy);
    this.sun.target.updateMatrixWorld();
    this.rimLight.position.set(car.x - sunDir.x * 90, 60, car.y - sunDir.z * 90);
    this.rimLight.target.position.set(car.x, 0, car.y);
    this.rimLight.target.updateMatrixWorld();
    // Keep the camera-side fill light just above the lens, a touch ahead, so the car reads at night.
    this.camera.getWorldDirection(_v4);
    this.heroLight.position.copy(this.camera.position).addScaledVector(_v4, 1.6);
    this.heroLight.position.y += 1.4;
    this.sky.position.copy(this.camera.position);
    this.updateLampLights(car.x, car.y);
    if (this.gradePass) this.gradePass.uniforms.uTime.value = this.time;

    if (setupOnly) return;
    if (this.useComposer && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.shot && !this.shot.taken && this.shot.t > 1.2) { this.shot.taken = true; this.takePicture(); }
    this.drawOverlay(adt, flicker);
    this.drawMinimap();
    this.trackPerf();
  }

  private updateHeroView(): void {
    const hero = this.city.heroView.value, mode = this.game.cameraMode;
    if (this.shot || this.debugCam || (mode !== 'chase' && mode !== 'drone')) { hero.set(0, 0, 0); return; }
    this.camera.updateMatrixWorld();
    hero.set(this.game.car.x, 0.8 + this.game.lift, this.game.car.y).applyMatrix4(this.camera.matrixWorldInverse);
    hero.z = Math.max(0, -hero.z);
  }

  /** Follow changes made in the garage while the drive is running. */
  private syncPlayerCar(): void {
    const s = this.game.settings.car;
    const look = JSON.stringify(s);
    if (look === this.carLook && this.playerCar.fromGlb === !!ready(s.body)) return;
    const shape = carShapeKey(s);
    this.carLook = look;
    if (shape === this.carShape) {
      applyCarLook(this.playerCar, s);
    } else {
      this.carShape = shape;
      disposeCarModel(this.playerCar);
      this.playerCar = buildCarModel(s, { headlights: true });
      applyCarLook(this.playerCar, s, !!this.game.world.raw.ground);
      this.playerCar.root.traverse((o) => {
        if (o instanceof THREE.Mesh) this.tagForReflections?.(o.material as THREE.Material, true);
      });
      this.scene.add(this.playerCar.root);
      this.game.syncBody();
    }
    this.applyTheme(true);
  }

  private updatePlayerCar(dt: number): void {
    const game = this.game;
    const car = game.car;
    this.syncPlayerCar();
    const model = this.playerCar;
    animateCarModel(model, {
      x: car.x, y: car.y, heading: car.heading, vf: car.vf, vr: car.vr, steerAngle: car.steerAngle,
      throttle: game.throttleVisual, brake: game.brakeVisual, handbrake: game.driftActive,
      offRoad: !game.roadInfo.onRoad, drift: game.driftIntensity, time: this.time + 10,
    }, dt, this.wheelSpin);
    model.glow.visible = game.settings.car.glow !== '' && game.splashT <= 0;
    if (!this.isNight) {
      const braking = game.brakeVisual > 0.08 || (game.driftActive && Math.abs(car.vf) > 1);
      model.tailMat.emissiveIntensity = braking ? 2.4 : model.fromGlb ? 0.12 : 0.55;
    }

    if (game.splashT > 0) {
      const p = clamp(1 - game.splashT / 1.15, 0, 1);
      const sink = Math.sin(p * Math.PI) * 2.3;
      model.root.position.y = 0.045 - sink;
      model.shadow.visible = sink < 0.22;
    } else {
      model.root.position.y = 0.045 + game.lift + game.ride;
      model.shadow.visible = true;
    }
    {
      model.root.rotation.order = 'YXZ';
      model.root.rotation.z = Math.atan(game.slope) + game.ridePitch;
      model.root.rotation.x = -game.rideRoll;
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
    if (game.splashT <= 0 && game.cameraMode !== 'street' && !this.shot) {
      this.drawPins(ctx, night);
      this.drawBonusPins(ctx, night);
    }

    // Floating style popups.
    const popupYs: { x: number; y: number }[] = [];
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
      // Several awards at once stack upwards instead of printing over each other.
      for (const o of popupYs) if (Math.abs(o.x - pos.x) < 190 && Math.abs(o.y - pos.y) < 25) pos.y = o.y - 25;
      popupYs.push({ x: pos.x, y: pos.y });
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

  /** Boxes of the labels drawn so far this frame: [left, top, right, bottom]. */
  private readonly labelBoxes: [number, number, number, number][] = [];

  /** Slide a label down past any label it would cover, and return its top. `cap` is the caption space above it. */
  private placeLabel(x: number, y: number, w: number, h: number, cap: number): number {
    for (let pass = 0; pass < 6; pass++) {
      const hit = this.labelBoxes.find((b) => x < b[2] + 4 && x + w > b[0] - 4 && y - cap < b[3] + 3 && y + h > b[1] - 3);
      if (!hit) break;
      y = hit[3] + 4 + cap;
    }
    this.labelBoxes.push([x, y - cap, x + w, y + h]);
    return y;
  }

  private drawPins(ctx: CanvasRenderingContext2D, night: boolean): void {
    this.labelBoxes.length = 0;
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
      const py = this.placeLabel(px, by - pillH / 2, pillW, pillH, isTarget ? 13 : 0);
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

  /** Subtle discovery pins for the two bonus hand-modelled landmarks in each city (not postcard stops). */
  private drawBonusPins(ctx: CanvasRenderingContext2D, night: boolean): void {
    const game = this.game;
    const car = game.car;
    const w = this.vw, h = this.vh;
    const ink = night ? '#fff4e2' : '#14251f';
    const pillBg = night ? 'rgba(13,28,44,0.88)' : 'rgba(255,249,238,0.92)';
    const accent = night ? '#ff8a63' : '#d94a25';
    const extras = this.city.resolvedLandmarks.filter((r) => !r.def.snapshotId);
    for (const ex of extras) {
      const dist = Math.hypot(ex.x - car.x, ex.y - car.y);
      if (dist > 310) continue;
      const tall = /tower|clocktower|monument|observation-wheel|bridge/.test(ex.def.kind);
      const pinH = tall ? 44 : 15;
      const pos = this.projectPoint(ex.x, pinH, ex.y);
      if (pos.behind || pos.x < -40 || pos.x > w + 40 || pos.y < -30 || pos.y > h + 20) continue;
      const alpha = smoothstep(310, 235, dist) * smoothstep(0, 46, pos.y + 24);
      if (alpha <= 0.015) continue;
      const r = 9;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = night ? 'rgba(210,224,244,0.5)' : 'rgba(20,37,31,0.42)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(pos.x, pos.y + r - 1); ctx.lineTo(pos.x, pos.y + r + 15); ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath(); ctx.arc(pos.x, pos.y + r + 16, 2.2, 0, TAU); ctx.fill();
      ctx.fillStyle = pillBg;
      ctx.strokeStyle = night ? 'rgba(210,224,244,0.35)' : 'rgba(20,37,31,0.22)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(pos.x, pos.y, r, 0, TAU); ctx.fill(); ctx.stroke();
      // diamond icon
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y - 4.4); ctx.lineTo(pos.x + 4.2, pos.y); ctx.lineTo(pos.x, pos.y + 4.4); ctx.lineTo(pos.x - 4.2, pos.y);
      ctx.closePath(); ctx.fill();
      const label = ex.def.name;
      ctx.font = `600 11px ${UI_FONT}`;
      const tw = ctx.measureText(label).width;
      const padX = 8, pillW = tw + padX * 2 + 10, pillH = 22;
      let px = pos.x + r + 8;
      if (px + pillW > w - 10) px = pos.x - r - 8 - pillW;
      const py = this.placeLabel(px, pos.y - pillH / 2, pillW, pillH, dist < 190 ? 12 : 0);
      ctx.fillStyle = pillBg;
      ctx.strokeStyle = night ? 'rgba(210,224,244,0.28)' : 'rgba(20,37,31,0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(px, py, pillW, pillH, pillH / 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(px + 10, py + pillH / 2 - 3.2); ctx.lineTo(px + 13.2, py + pillH / 2); ctx.lineTo(px + 10, py + pillH / 2 + 3.2); ctx.lineTo(px + 6.8, py + pillH / 2);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = ink;
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(label, px + padX + 7, py + pillH / 2 + 0.5);
      if (dist < 190) {
        ctx.font = `700 8px ${LABEL_FONT}`;
        ctx.fillStyle = accent;
        ctx.textBaseline = 'alphabetic';
        ctx.fillText('BONUS LANDMARK', px + 3, py - 4);
      }
      ctx.restore();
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
    const distTxt = formatDistance(dist);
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
      if (a.kind === 8) { ctx.fillStyle = night ? '#0e3a60' : '#62b2d8'; ctx.globalAlpha = 0.9; ctx.fill(a.path, 'evenodd'); continue; }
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
    // Bonus hand-modelled landmarks: small hollow diamonds so they read as discovery points, not stops.
    for (const ex of this.city.resolvedLandmarks) {
      if (ex.def.snapshotId) continue;
      if (Math.abs(ex.x - car.x) > range + 40 || Math.abs(ex.y - car.y) > range + 40) continue;
      ctx.strokeStyle = night ? 'rgba(255,190,140,0.9)' : '#b64321';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(ex.x, ex.y - 9); ctx.lineTo(ex.x + 9, ex.y); ctx.lineTo(ex.x, ex.y + 9); ctx.lineTo(ex.x - 9, ex.y);
      ctx.closePath(); ctx.stroke();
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
    this.lodQueue.length = this.trafficGroups.length = 0;
    disposeCarModel(this.playerCar);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.fx.remove();

    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m instanceof THREE.InstancedMesh) m.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      const disposeOne = (x: THREE.Material) => {
        const owned = x.userData?.ownTextures as THREE.Texture[] | undefined;
        if (owned) for (const t of owned) t.dispose();
        x.dispose();
      };
      if (Array.isArray(mat)) mat.forEach(disposeOne);
      else if (mat) disposeOne(mat);
    });
    this.city.dispose();
    this.routeCoreGeo?.dispose();
    this.routeCoreMat?.dispose();
    this.routeTex?.dispose();
    this.trailGlowTex.dispose();
    this.envTarget.rt?.dispose();
    for (const pass of this.composer?.passes ?? []) pass.dispose();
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
