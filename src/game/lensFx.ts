import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/* ================================================================ lensFx ================================================================
 *  Two screen-space lens passes for the EffectComposer chain, written to sit between the scene render and bloom:
 *
 *    MotionBlurPass  camera-motion blur from depth reprojection (current depth + previous view-projection), with the
 *                    hero car masked out so it stays crisp.
 *    LensFlarePass   a restrained sun flare (soft ghosts, faint streak, small starburst) that fades in and out with
 *                    the sun's visibility.
 *
 *  Both run in the composer's linear HDR space, before OutputPass: no tone mapping, no colour-space conversion, and
 *  the source alpha is passed through untouched.
 *
 *  Reading depth. The composer alternates between two render targets and both carry their own depth attachment.
 *  Only the one RenderPass drew into holds this frame's scene depth; the other is cleared to 1.0 by a full-screen
 *  pass (or was never rendered and reads 0.0). Every pass here therefore samples both attachments and picks per
 *  pixel, and never samples the depth of the target it is drawing into (that would be a feedback loop): the
 *  depth-dependent work always renders into a private target first.
 * ================================================================ */

/** Full-screen triangle vertex shader (matches three's FullScreenQuad geometry + orthographic camera). */
const FSQ_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const COPY_FRAG = /* glsl */`
uniform sampler2D tDiffuse;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D(tDiffuse, vUv);
}`;

/** See "Reading depth" above: pick the attachment that actually holds this frame's scene depth. */
const DEPTH_PICK = /* glsl */`
float pickDepth(float a, float b) {
  if (a <= 0.0) return b;
  if (b <= 0.0) return a;
  return min(a, b);
}`;

/** Linear view-space distance (metres) from a perspective depth buffer value. */
const LINEAR_DEPTH = /* glsl */`
float linearDepth(float d, vec2 nearFar) {
  return nearFar.x * nearFar.y / (nearFar.y - d * (nearFar.y - nearFar.x));
}`;

/* ================================================================ Motion blur ================================================================ */

const VELOCITY_FRAG = /* glsl */`
uniform sampler2D tDepthA;
uniform sampler2D tDepthB;
uniform mat4 uCurInvVP;
uniform mat4 uPrevVP;
uniform vec2 uNearFar;
uniform vec2 uResolution;
uniform float uScale;
uniform float uMaxBlurPx;
uniform float uNearCut;
varying vec2 vUv;
${DEPTH_PICK}
void main() {
  float d = pickDepth(texture2D(tDepthA, vUv).x, texture2D(tDepthB, vUv).x);
  // Reconstruct the world position of this pixel, then where it was on screen last frame.
  vec4 wp = uCurInvVP * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  wp /= wp.w;
  vec4 pc = uPrevVP * vec4(wp.xyz, 1.0);
  vec2 vel = vec2(0.0);
  if (pc.w > 1e-5) vel = (vUv - (pc.xy / pc.w * 0.5 + 0.5)) * uScale;
  float viewZ = uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x));
  // Clamp to a maximum blur length in pixels, and keep anything inside the near cut-off sharp.
  float len = length(vel * uResolution);
  if (len > uMaxBlurPx) vel *= uMaxBlurPx / len;
  vel *= smoothstep(uNearCut, uNearCut * 2.5, viewZ);
  gl_FragColor = vec4(vel, viewZ, 1.0);
}`;

const BLUR_FRAG = /* glsl */`
uniform sampler2D tDiffuse;
uniform sampler2D tVel;
uniform float uNearCut;
varying vec2 vUv;
// Interleaved gradient noise: a stable per-pixel offset that hides the tap pattern without flickering.
float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
void main() {
  vec4 src = texture2D(tDiffuse, vUv);
  vec4 v = texture2D(tVel, vUv);
  vec2 vel = v.xy;
  // The hero car travels with the camera: give it zero velocity so it stays as crisp as without the pass.
  if (src.a < 0.5) vel = vec2(0.0);
  if (dot(vel, vel) < 1e-9) {
    gl_FragColor = src;
    return;
  }
  float zc = v.z;
  float jitter = ign(gl_FragCoord.xy);
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    float t = (float(i) + jitter) / float(SAMPLES) - 0.5;
    vec2 uv2 = vUv + vel * t;
    float zs = texture2D(tVel, uv2).z;
    // Depth similarity: a tap that crosses a depth discontinuity (sky behind a building, a post in front of a
    // wall) is rejected, so nothing smears across silhouettes.
    float rel = abs(zs - zc) / max(zc, 0.5);
    float w = (1.0 - smoothstep(0.12, 0.5, rel)) * smoothstep(uNearCut, uNearCut * 2.5, zs);
    // Clamp extreme HDR taps so one hot pixel cannot dominate the average.
    acc += min(texture2D(tDiffuse, uv2).rgb, vec3(24.0)) * w;
    wsum += w;
  }
  vec3 col = wsum > 1e-4 ? acc / wsum : src.rgb;
  gl_FragColor = vec4(col, src.a);
}`;

export interface MotionBlurOptions {
  /** Shutter fraction of a 1/60 s frame: 0.5 is a 180 degree shutter. */
  strength?: number;
  /** Taps along the blur vector (8-12). */
  samples?: number;
  /** Maximum blur length in pixels. Defaults to 3% of the buffer height. */
  maxBlurPx?: number;
  enabled?: boolean;
}

const _corner = new THREE.Vector3();

export class MotionBlurPass extends Pass {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly velRT: THREE.WebGLRenderTarget;
  private readonly velMat: THREE.ShaderMaterial;
  private readonly blurMat: THREE.ShaderMaterial;
  private readonly copyMat: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private readonly curVP = new THREE.Matrix4();
  private readonly curInvVP = new THREE.Matrix4();
  private readonly prevVP = new THREE.Matrix4();
  private hasPrev = false;
  private lastStamp = 0;
  private fullW = 1;
  private fullH = 1;
  private maxBlurAuto = true;
  private samplesCount: number;

  /** Shutter fraction (see MotionBlurOptions.strength). */
  strength: number;
  /** Maximum blur length in pixels; assign a number to override the automatic 3%-of-height default. */
  maxBlurPx: number;
  /** Pixels nearer than this (metres) never blur. */
  nearCut = 1.5;

  constructor(camera: THREE.PerspectiveCamera, opts: MotionBlurOptions = {}) {
    super();
    this.camera = camera;
    this.strength = opts.strength ?? 0.5;
    this.samplesCount = Math.max(4, Math.min(24, Math.round(opts.samples ?? 10)));
    this.maxBlurAuto = opts.maxBlurPx === undefined;
    this.maxBlurPx = opts.maxBlurPx ?? 24;
    if (opts.enabled !== undefined) this.enabled = opts.enabled;

    this.velRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.velRT.texture.minFilter = this.velRT.texture.magFilter = THREE.LinearFilter;
    this.velRT.texture.generateMipmaps = false;


    this.velMat = new THREE.ShaderMaterial({
      vertexShader: FSQ_VERT,
      fragmentShader: VELOCITY_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDepthA: { value: null }, tDepthB: { value: null },
        uCurInvVP: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() },
        uNearFar: { value: new THREE.Vector2(0.25, 1400) }, uResolution: { value: new THREE.Vector2(1, 1) },
        uScale: { value: 0.5 }, uMaxBlurPx: { value: this.maxBlurPx }, uNearCut: { value: this.nearCut },
      },
    });
    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: FSQ_VERT,
      fragmentShader: BLUR_FRAG,
      depthTest: false,
      depthWrite: false,
      defines: { SAMPLES: this.samplesCount },
      uniforms: {
        tDiffuse: { value: null }, tVel: { value: this.velRT.texture },
        uNearCut: { value: this.nearCut },
      },
    });
    this.copyMat = new THREE.ShaderMaterial({
      vertexShader: FSQ_VERT, fragmentShader: COPY_FRAG, depthTest: false, depthWrite: false,
      uniforms: { tDiffuse: { value: null } },
    });
    this.quad = new FullScreenQuad(this.copyMat);
  }

  /** Taps along the blur vector. Changing it recompiles the blur shader. */
  get samples(): number {
    return this.samplesCount;
  }

  set samples(value: number) {
    const n = Math.max(4, Math.min(24, Math.round(value)));
    if (n === this.samplesCount) return;
    this.samplesCount = n;
    this.blurMat.defines.SAMPLES = n;
    this.blurMat.needsUpdate = true;
  }

  override setSize(width: number, height: number): void {
    this.fullW = Math.max(1, width);
    this.fullH = Math.max(1, height);
    this.velRT.setSize(Math.max(2, Math.round(this.fullW / 2)), Math.max(2, Math.round(this.fullH / 2)));
    if (this.maxBlurAuto) this.maxBlurPx = Math.max(6, Math.round(this.fullH * 0.03));
    this.velMat.uniforms.uResolution.value.set(this.fullW, this.fullH);
    // A resize invalidates the previous frame's projection; start clean so the first frame does not smear.
    this.hasPrev = false;
  }

  /** True when the camera did not move since the previous frame (or moved too little to see). */
  private isStatic(dtScale: number): boolean {
    if (!this.hasPrev) return true;
    const a = this.curVP.elements;
    const b = this.prevVP.elements;
    for (let i = 0; i < 16; i++) if (Math.abs(a[i] - b[i]) > 1e-7) return this.cornerMotionPx(dtScale) < 0.35;
    return true;
  }

  /** Worst-case screen velocity (pixels) at the four frame corners, for a surface just past the near cut-off. */
  private cornerMotionPx(scale: number): number {
    const cam = this.camera;
    const pe = cam.projectionMatrix.elements;
    const m = this.prevVP.elements;
    const z = -this.nearCut;
    let worst = 0;
    for (let i = 0; i < 4; i++) {
      const nx = i & 1 ? 1 : -1;
      const ny = i & 2 ? 1 : -1;
      // That corner of the frustum, at the cut-off distance, in view space and then world space.
      _corner.set(-nx * z / pe[0], -ny * z / pe[5], z).applyMatrix4(cam.matrixWorld);
      const px = _corner.x, py = _corner.y, pz = _corner.z;
      const w = m[3] * px + m[7] * py + m[11] * pz + m[15];
      if (w > 1e-5) {
        const dx = (nx - (m[0] * px + m[4] * py + m[8] * pz + m[12]) / w) * 0.5 * this.fullW;
        const dy = (ny - (m[1] * px + m[5] * py + m[9] * pz + m[13]) / w) * 0.5 * this.fullH;
        worst = Math.max(worst, Math.hypot(dx, dy));
      } else {
        worst = Math.max(worst, this.maxBlurPx);
      }
    }
    return worst * scale;
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget, deltaTime?: number): void {
    const cam = this.camera;
    const target = this.renderToScreen ? null : writeBuffer;
    const depthA = readBuffer.depthTexture ?? null;
    const depthB = writeBuffer.depthTexture ?? null;
    const prevAutoClear = renderer.autoClear;
    // Never clear: the depth of the buffer this pass writes into is the scene depth that later passes still need.
    renderer.autoClear = false;

    const now = performance.now();
    const rawDt = deltaTime !== undefined && Number.isFinite(deltaTime) && deltaTime > 0
      ? deltaTime
      : this.lastStamp > 0 ? (now - this.lastStamp) / 1000 : 1 / 60;
    this.lastStamp = now;
    // Shutter time is fixed (a fraction of a 1/60 s frame) so the blur length does not depend on the frame rate.
    const dt = Math.min(1 / 15, Math.max(1 / 480, rawDt));
    const scale = this.strength * (1 / 60) / dt;

    this.curVP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const moving = this.strength > 0 && depthA !== null && depthB !== null && !this.isStatic(scale);

    if (!moving) {
      // Static camera (or no depth): a straight copy keeps the composer's buffer swap intact.
      this.quad.material = this.copyMat;
      this.copyMat.uniforms.tDiffuse.value = readBuffer.texture;
      renderer.setRenderTarget(target);
      this.quad.render(renderer);
      renderer.autoClear = prevAutoClear;
      this.prevVP.copy(this.curVP);
      this.hasPrev = true;
      return;
    }


    this.curInvVP.copy(this.curVP).invert();
    const vu = this.velMat.uniforms;
    vu.tDepthA.value = depthA;
    vu.tDepthB.value = depthB;
    vu.uCurInvVP.value.copy(this.curInvVP);
    vu.uPrevVP.value.copy(this.prevVP);
    vu.uNearFar.value.set(cam.near, cam.far);
    vu.uScale.value = scale;
    vu.uMaxBlurPx.value = this.maxBlurPx;
    vu.uNearCut.value = this.nearCut;
    this.quad.material = this.velMat;
    renderer.setRenderTarget(this.velRT);
    this.quad.render(renderer);

    const bu = this.blurMat.uniforms;
    bu.tDiffuse.value = readBuffer.texture;
    bu.uNearCut.value = this.nearCut;
    this.quad.material = this.blurMat;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);

    renderer.autoClear = prevAutoClear;
    this.prevVP.copy(this.curVP);
    this.hasPrev = true;
  }

  override dispose(): void {
    this.velRT.dispose();
    this.velMat.dispose();
    this.blurMat.dispose();
    this.copyMat.dispose();
    this.quad.dispose();
  }
}

/* ================================================================ Lens flare ================================================================ */

/**
 * One texel, ping-ponged: how much of the sun's disc is currently open sky, smoothed over time. Kept on the GPU so
 * no pixel ever has to be read back to the CPU.
 */
const VISIBILITY_FRAG = /* glsl */`
uniform sampler2D tDepthA;
uniform sampler2D tDepthB;
uniform sampler2D tPrev;
uniform vec2 uSunUv;
uniform vec2 uSpread;
uniform float uBlend;
uniform float uNow;
varying vec2 vUv;
${DEPTH_PICK}
void main() {
  float open = 0.0;
  float total = 0.0;
  for (int i = 0; i < 13; i++) {
    // Sunflower distribution: the centre sample counts double, the rest cover the disc and its rim.
    float r = sqrt(float(i) / 13.0);
    float a = float(i) * 2.39996323;
    vec2 uv = uSunUv + vec2(cos(a), sin(a)) * r * uSpread;
    float d = pickDepth(texture2D(tDepthA, uv).x, texture2D(tDepthB, uv).x);
    float w = i == 0 ? 2.0 : 1.0;
    open += step(0.999999, d) * w;
    total += w;
  }
  float now = open / total * uNow;
  float prev = texture2D(tPrev, vec2(0.5)).r;
  gl_FragColor = vec4(mix(prev, now, uBlend), 0.0, 0.0, 1.0);
}`;

/** Shared flare body: every element is a smooth falloff, so nothing in the frame has a hard edge. */
const FLARE_COMMON = /* glsl */`
uniform sampler2D tVis;
uniform vec2 uSun;
uniform float uAspect;
uniform vec3 uColor;
uniform float uGain;
varying vec2 vUv;
float blob(vec2 p, vec2 c, float radius) {
  vec2 d = (p - c) / radius;
  return exp(-dot(d, d) * 2.2);
}
vec3 flare(vec2 uv) {
  vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);
  vec2 q = p - uSun;
  float rad = length(q);
  vec3 acc = vec3(0.0);

  // Ghosts strung along the sun-to-centre axis, mirrored through the middle of the frame.
  vec2 ax = -uSun;
  acc += vec3(1.00, 0.86, 0.62) * 0.180 * blob(p, uSun + ax * 0.45, 0.042);
  acc += vec3(0.62, 0.86, 1.00) * 0.130 * blob(p, uSun + ax * 0.95, 0.082);
  acc += vec3(0.90, 1.00, 0.74) * 0.110 * blob(p, uSun + ax * 1.45, 0.128);
  acc += vec3(1.00, 0.72, 0.56) * 0.090 * blob(p, uSun + ax * 2.05, 0.058);
  acc += vec3(0.74, 0.90, 1.00) * 0.060 * blob(p, uSun + ax * 1.72, 0.220);

  // Faint horizontal streak through the sun.
  float streak = exp(-q.y * q.y / (2.0 * 0.0065 * 0.0065)) * exp(-abs(q.x) / 0.40);
  acc += vec3(0.70, 0.85, 1.00) * 0.150 * streak;

  // Small starburst: six soft rays that fade out with distance from the sun.
  float ang = atan(q.y, q.x);
  float rays = pow(abs(cos(ang * 3.0)), 22.0);
  float star = rays * exp(-rad / 0.040) * smoothstep(0.0, 0.012, rad);
  acc += vec3(1.00, 0.95, 0.85) * 0.260 * star;

  // Soft veil hugging the sun.
  acc += vec3(1.00, 0.93, 0.80) * 0.070 * exp(-rad * rad / (2.0 * 0.10 * 0.10));

  return acc * uColor * uGain * texture2D(tVis, vec2(0.5)).r;
}`;

const FLARE_FRAG = /* glsl */`
${FLARE_COMMON}
void main() {
  gl_FragColor = vec4(flare(vUv), 0.0);
}`;

/** Same flare, composited over a copy of the scene: used only when this pass is the last one and draws to screen. */
const FLARE_COPY_FRAG = /* glsl */`
uniform sampler2D tDiffuse;
${FLARE_COMMON}
void main() {
  vec4 src = texture2D(tDiffuse, vUv);
  gl_FragColor = vec4(src.rgb + flare(vUv), src.a);
}`;

export interface LensFlareOptions {
  /** Overall multiplier on the flare (1 = the tuned default, which is deliberately restrained). */
  intensity?: number;
  enabled?: boolean;
}

const _dir = new THREE.Vector3();

export class LensFlarePass extends Pass {
  private readonly camera: THREE.PerspectiveCamera;
  private visA: THREE.WebGLRenderTarget;
  private visB: THREE.WebGLRenderTarget;
  private readonly visMat: THREE.ShaderMaterial;
  private readonly flareMat: THREE.ShaderMaterial;
  private readonly flareCopyMat: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private readonly sunDir = new THREE.Vector3(0, 1, 0);
  private readonly sunColor = new THREE.Color(1, 1, 1);
  private sunStrength = 0;
  private lastStamp = 0;
  private cleared = false;
  private aspect = 1;
  /** Overall multiplier on the flare. */
  intensity: number;
  /** Visibility fade rate (1/s). */
  fadeRate = 9;

  constructor(camera: THREE.PerspectiveCamera, opts: LensFlareOptions = {}) {
    super();
    this.camera = camera;
    this.intensity = opts.intensity ?? 1;
    if (opts.enabled !== undefined) this.enabled = opts.enabled;
    // The flare is drawn on top of the buffer it reads from, so the composer must not swap buffers afterwards.
    this.needsSwap = false;

    const mk = (): THREE.WebGLRenderTarget => {
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
      rt.texture.minFilter = rt.texture.magFilter = THREE.NearestFilter;
      rt.texture.generateMipmaps = false;
      return rt;
    };
    this.visA = mk();
    this.visB = mk();

    const flareUniforms = {
      tVis: { value: this.visA.texture as THREE.Texture | null },
      uSun: { value: new THREE.Vector2(0, 0) },
      uAspect: { value: 1 },
      uColor: { value: new THREE.Color(1, 1, 1) },
      uGain: { value: 0 },
    };
    this.visMat = new THREE.ShaderMaterial({
      vertexShader: FSQ_VERT, fragmentShader: VISIBILITY_FRAG, depthTest: false, depthWrite: false,
      uniforms: {
        tDepthA: { value: null }, tDepthB: { value: null }, tPrev: { value: this.visA.texture },
        uSunUv: { value: new THREE.Vector2(0.5, 0.5) }, uSpread: { value: new THREE.Vector2(0.01, 0.01) },
        uBlend: { value: 1 }, uNow: { value: 0 },
      },
    });
    // Additive, alpha untouched: the flare only ever adds light to the frame it reads.
    this.flareMat = new THREE.ShaderMaterial({
      vertexShader: FSQ_VERT, fragmentShader: FLARE_FRAG, depthTest: false, depthWrite: false,
      uniforms: flareUniforms,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      transparent: true,
    });
    this.flareCopyMat = new THREE.ShaderMaterial({
      vertexShader: FSQ_VERT, fragmentShader: FLARE_COPY_FRAG, depthTest: false, depthWrite: false,
      uniforms: { ...flareUniforms, tDiffuse: { value: null } },
    });
    this.quad = new FullScreenQuad(this.flareMat);
  }

  /** World-space direction TOWARD the sun (normalised). */
  setSun(dir: THREE.Vector3, color: THREE.Color, strength: number): void {
    this.sunDir.copy(dir).normalize();
    this.sunColor.copy(color);
    this.sunStrength = Math.min(1, Math.max(0, strength));
  }

  override setSize(width: number, height: number): void {
    this.aspect = width / Math.max(1, height);
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget, deltaTime?: number): void {
    const cam = this.camera;
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;

    const now = performance.now();
    const dt = deltaTime !== undefined && Number.isFinite(deltaTime) && deltaTime > 0
      ? deltaTime
      : this.lastStamp > 0 ? (now - this.lastStamp) / 1000 : 1 / 60;
    this.lastStamp = now;

    // Sun position on screen, from the view-space direction (a point at infinity).
    _dir.copy(this.sunDir).transformDirection(cam.matrixWorldInverse);
    const facing = -_dir.z;
    const pe = cam.projectionMatrix.elements;
    let ndcX = 0;
    let ndcY = 0;
    const inFront = facing > 0.02;
    if (inFront) {
      ndcX = (pe[0] * _dir.x + pe[8] * _dir.z) / facing;
      ndcY = (pe[5] * _dir.y + pe[9] * _dir.z) / facing;
    }
    // Fade out as the sun approaches and leaves the frame edge, and when it swings behind the camera.
    const edge = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(ndcX), Math.abs(ndcY)), 0.9, 1.03);
    const facingFade = THREE.MathUtils.smoothstep(facing, 0.05, 0.3);
    const gain = this.sunStrength * this.intensity * edge * facingFade;

    const depthA = readBuffer.depthTexture ?? null;
    const depthB = writeBuffer.depthTexture ?? null;

    if (!this.cleared) {
      // Start both texels at zero so the flare fades in rather than popping on the first frame.
      renderer.setRenderTarget(this.visA);
      renderer.clear(true, false, false);
      renderer.setRenderTarget(this.visB);
      renderer.clear(true, false, false);
      this.cleared = true;
    }

    // Always run the one-texel visibility update, even when the flare itself is off, so it stays current.
    const vu = this.visMat.uniforms;
    vu.tDepthA.value = depthA;
    vu.tDepthB.value = depthB;
    vu.tPrev.value = this.visA.texture;
    vu.uSunUv.value.set(ndcX * 0.5 + 0.5, ndcY * 0.5 + 0.5);
    vu.uSpread.value.set(0.011 / Math.max(0.1, this.aspect), 0.011);
    vu.uBlend.value = depthA && depthB ? 1 - Math.exp(-dt * this.fadeRate) : 1;
    vu.uNow.value = inFront && depthA && depthB ? 1 : 0;
    this.quad.material = this.visMat;
    renderer.setRenderTarget(this.visB);
    this.quad.render(renderer);
    const t = this.visA;
    this.visA = this.visB;
    this.visB = t;

    if (gain > 0.0005) {
      const fu = this.flareMat.uniforms;
      fu.tVis.value = this.visA.texture;
      fu.uSun.value.set(ndcX * 0.5 * this.aspect, ndcY * 0.5);
      fu.uAspect.value = this.aspect;
      fu.uColor.value.copy(this.sunColor);
      fu.uGain.value = gain;
      if (this.renderToScreen) {
        // Last pass in the chain: the frame has to reach the screen, so composite over a copy instead.
        this.quad.material = this.flareCopyMat;
        this.flareCopyMat.uniforms.tDiffuse.value = readBuffer.texture;
        renderer.setRenderTarget(null);
        this.quad.render(renderer);
      } else {
        this.quad.material = this.flareMat;
        renderer.setRenderTarget(readBuffer);
        this.quad.render(renderer);
      }
    }
    renderer.autoClear = prevAutoClear;
  }

  override dispose(): void {
    this.visA.dispose();
    this.visB.dispose();
    this.visMat.dispose();
    this.flareMat.dispose();
    this.flareCopyMat.dispose();
    this.quad.dispose();
  }
}
