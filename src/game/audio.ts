/**
 * Procedural Web Audio for WorldDrive: engine + automatic gearbox, tyres/road, wind, weather, city ambience,
 * collisions and UI stings. Everything is synthesised at runtime — custom periodic waves, shaped noise, formant
 * filters, waveshaping and a generated impulse response. No sample files, no network.
 *
 * Signal flow (every node is built once, after unlock(), and then only has its parameters automated):
 *
 *   oscA (power wave) ─gA─┐
 *   oscB (overrun wave) ─gB─┼─ drive ─ shaper ─ hp ─ body ─ mid ─ hi ─ lp ─ engGain ─┬─ world ─ master ─ comp ─ clip ─ out
 *   oscC (half orders) ─gC─┘                              noise ─ engNoiseBP ─ engNoiseG ┘        │
 *                                                                                              └─ space (convolution)
 *   noise ─ roadBP ─ roadGain ────────────── world
 *   noise ─ windBP ─ windGain ────────────── world        ctrl (slow random) ─ windDepth ─ windGain.gain
 *   noise ─ skidBP ─ skidGain ─────────────── world
 *
 * That is 30 persistent nodes. Rain (5), the city bed (6), cobbles / gravel (2 each) and the rev limiter (2) are
 * created the first time they are needed; one-shots are short-lived voices.
 *
 * Each mixer channel (engine, road, weather, city, effects) is a `dry` gain into `world` plus a `wet` gain into the space,
 * so a channel turned to zero is silent in the reverb too. `world` carries everything that belongs to the scene (faded
 * out while paused); UI stings go through their own gain straight to `master`.
 */

import type { EngineVoice, HornStyle, MixChannel, SoundSettings } from '../settings';

export type SurfaceKind = 'asphalt' | 'cobble' | 'gravel';
export type HornKind = 'car' | 'truck' | 'bus';

export interface AmbienceState {
  /** 0 = open country … 1 = dense city centre (distant traffic hum, far horns, faint crowd murmur). */
  city: number;
  /** 0..1 rain amount. Combined with setWeather(): the effective rain is the larger of the two. */
  rain: number;
  /** 0..1 wind strength. Combined with setWeather(): the effective wind is the larger of the two. */
  wind: number;
  /** Night: quieter bed, hardly any crowd murmur, fewer horns, crickets outside the city core. */
  night: boolean;
  /** true = listener inside the cabin: muffled engine, less wind, duller rain on the roof. Defaults to false. */
  indoor?: boolean;
}

export interface EngineFrameOptions {
  /** Road surface under the car. 'offroad' (6th argument) still forces gravel. Defaults to 'asphalt'. */
  surface?: SurfaceKind;
  /** Listener inside the cabin (same as setAmbience({ indoor })). */
  interior?: boolean;
}

export interface AudioEngineOptions {
  /** Inject a context (e.g. an OfflineAudioContext for tests). When omitted a real-time AudioContext is created. */
  context?: BaseAudioContext;
  /** Fix the seed of the generated noise/texture buffers, for reproducible measurements. */
  seed?: number;
  /** Start with a warm engine (no cold-start sequence). For tests. */
  warm?: boolean;
  /** Scale of the engine layer: 1 = normal, 0 = silent engine (to measure the other layers on their own). For tests. */
  engineLevel?: number;
}

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (cur: number, target: number, dt: number, tau: number) => cur + (target - cur) * (1 - Math.exp(-dt / Math.max(tau, 1e-4)));
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/* ------------------------------- Drivetrain model ------------------------------- */

// 7-speed automatic. The ratios only shape the sound: the car physics lives in engine.ts.
const GEARS = [3.9, 2.3, 1.6, 1.2, 0.95, 0.78, 0.66];
const FINAL_DRIVE = 4.3;
const WHEEL_RADIUS = 0.335;
const RPM_PER_MS = (60 * FINAL_DRIVE) / (TAU * WHEEL_RADIUS); // engine rpm per m/s of road speed in 1st gear
const IDLE_COLD = 1250;
const IDLE_WARM = 780;
const REDLINE = 7000;
const LAUNCH_RPM = 2700;
const WARMUP_S = 26;
const V_REF = 38; // m/s, top speed of the car: levels are normalised to it

/* ------------------------------- Engine voice ------------------------------- */

// Exhaust pulse of one cylinder, in crank degrees. Narrow, even pulses under power; wide, uneven ones on the overrun.
const POWER_PULSE = { rise: 3.5, decay: 22, ampVar: 0.07, jitter: 2, tick: 0.05, seed: 0.5 };
const OVERRUN_PULSE = { rise: 12, decay: 42, ampVar: 0.2, jitter: 6.5, tick: 0, seed: 9.2 };
const HALF_ORDER_LOW = [0.2, 0.1, 0.15]; // relative level of the 0.5, 1 and 1.5 engine orders
// Fixed resonances of the exhaust / cabin: [Hz, Q, dB]
const FORMANT = {
  highpass: 30,
  body: [98, 0.7, 6], // boom
  mid: [310, 1.4, 5], // exhaust pipe
  hi: [1250, 1.0, 4], // rasp
} as const;
const DRIVE = { base: 0.3, rpm: 0.1, load: 0.6 }; // into the waveshaper
const BRIGHT = { base: 900, rpm: 2200, load: 2800 }; // low-pass cutoff, Hz
const VOICE = { a0: 0.35, a1: 0.65, b0: 0.32, b1: 0.05, c0: 0.1, c1: 0.24, cCold: 0.1 };
const ENGINE_NOISE = { idle: 0.6, rpm: 0.035, load: 0.42, cold: 0.05, f0: 600, f1: 800 };
const ENGINE_LEVEL = { gain: 0.3, base: 0.4, rpm: 0.13, load: 0.6 };

/**
 * Engine character. The drivetrain is simulated once, on the hot hatch's 0-7000 rpm scale; `revs` stretches that to the
 * real engine, so gear changes land in the same places whatever is under the bonnet.
 */
interface VoiceSpec {
  /** Crank angle of each firing in the 720° cycle. */
  firing: number[];
  revs: number;
  /** Cylinder-to-cylinder unevenness: strength and timing (degrees). This is the burble. */
  uneven: number;
  jitter: number;
  /** Exhaust pulse decay in crank degrees (shorter = brighter). */
  decay: number;
  half: number;
  body: [number, number];
  mid: [number, number];
  hi: [number, number];
  bright: number;
  noise: number;
  /** Matches loudness under full throttle to the hot hatch (measured); the electric motor stays about 2 dB quieter. */
  level: number;
  electric?: boolean;
}
const every = (n: number) => Array.from({ length: n }, (_, i) => (720 / n) * i);
const VOICES: Record<EngineVoice, VoiceSpec> = {
  hatch: { firing: every(4), revs: 1, uneven: 0.07, jitter: 2, decay: 22, half: 1, body: [98, 6], mid: [310, 5], hi: [1250, 4], bright: 1, noise: 1, level: 1 },
  v6: { firing: every(6), revs: 0.98, uneven: 0.1, jitter: 3, decay: 20, half: 0.8, body: [120, 5], mid: [420, 6], hi: [1500, 4], bright: 1.05, noise: 0.9, level: 0.88 },
  // A cross-plane V8: evenly spaced firings, but each bank hears them unevenly, hence the strong half orders.
  v8: { firing: every(8), revs: 0.84, uneven: 0.42, jitter: 13, decay: 30, half: 1.7, body: [74, 9], mid: [220, 6], hi: [900, 3], bright: 0.82, noise: 0.8, level: 0.78 },
  v10: { firing: every(10), revs: 1.22, uneven: 0.08, jitter: 3, decay: 12, half: 0.6, body: [150, 3], mid: [620, 6], hi: [2100, 7], bright: 1.5, noise: 1, level: 0.77 },
  // Two cylinders and a cooling fan: a loping, uneven putter.
  twin: { firing: [0, 372], revs: 0.68, uneven: 0.16, jitter: 9, decay: 34, half: 1.5, body: [130, 7], mid: [380, 7], hi: [1100, 2], bright: 0.8, noise: 1.7, level: 1.05 },
  electric: { firing: every(4), revs: 1, uneven: 0, jitter: 0, decay: 22, half: 0, body: [200, 0], mid: [700, 2], hi: [2400, 3], bright: 1.4, noise: 0.35, level: 1.7, electric: true },
};

/* ------------------------------- Mix levels ------------------------------- */

const MASTER = 0.9;
// Measured against the engine at cruise (≈ -24 dBFS RMS): the city bed and the rain bed sit 12-20 dB under it.
const LVL = { road: 0.24, cobble: 0.2, gravel: 0.17, wind: 0.38, skid: 1.9, rain: 0.1, city: 0.18, crickets: 0.075, tail: 0.06 };
const COMP = { threshold: -18, knee: 10, ratio: 8, attack: 0.003, release: 0.18 };

/* ------------------------------- Offline DSP helpers ------------------------------- */

/** Remove the DC offset, then peak-normalise a buffer in place. */
function normalise(x: Float32Array, peak = 0.9): void {
  let mean = 0;
  for (let i = 0; i < x.length; i++) mean += x[i];
  mean /= Math.max(1, x.length);
  let m = 0;
  for (let i = 0; i < x.length; i++) {
    x[i] -= mean;
    m = Math.max(m, Math.abs(x[i]));
  }
  if (m > 1e-9) {
    const s = peak / m;
    for (let i = 0; i < x.length; i++) x[i] *= s;
  }
}

/** Two-pole band-pass used only to pre-render one-shot textures. */
function bandpass(x: Float32Array, f: number, q: number, sr: number): Float32Array {
  const w = (TAU * f) / sr;
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  const a1 = (-2 * Math.cos(w)) / a0;
  const a2 = (1 - alpha) / a0;
  const b0 = alpha / a0;
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] - b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v;
    y[i] = v;
  }
  return y;
}

/** One engine cycle (720° of crank) as a sum of exhaust pulses, one per firing, optionally with valvetrain ticks. */
function engineCycle(p: { rise: number; decay: number; ampVar: number; jitter: number; tick: number; seed: number }, firing: number[] = every(4)): Float32Array {
  const N = 1024;
  const x = new Float32Array(N);
  const pulse = (deg: number) => (deg < 0 ? 0 : (1 - Math.exp(-deg / p.rise)) * Math.exp(-deg / p.decay));
  for (let c = 0; c < firing.length; c++) {
    // cylinder-to-cylinder differences in strength and timing are what create the half orders
    const a = 1 + p.ampVar * (hash(c * 3.1 + p.seed) * 2 - 1);
    const off = firing[c] + p.jitter * (hash(c * 7.7 + 2.3) * 2 - 1);
    for (let i = 0; i < N; i++) {
      const deg = (i * 720) / N - off;
      x[i] += a * (pulse(deg) + pulse(deg + 720));
    }
  }
  if (p.tick > 0) {
    // Valvetrain ticks: sixteen light, alternating pulses per cycle.
    for (let k = 0; k < 16; k++) {
      const pos = (k + 0.5) * 45 + 3 * (hash(k * 1.9) - 0.5);
      const a = p.tick * (0.6 + 0.8 * hash(k * 5.3)) * (k % 2 ? 1 : -1);
      for (let i = 0; i < N; i++) {
        const d = (i * 720) / N - pos;
        const dd = Math.min(Math.abs(d), 720 - Math.abs(d));
        x[i] += a * Math.exp(-(dd * dd) / 3.2);
      }
    }
  }
  return x;
}

/** Fourier series of one cycle → PeriodicWave (the browser band-limits it and normalises the peak to 1). */
function waveFromCycle(ctx: BaseAudioContext, x: Float32Array, harmonics: number): PeriodicWave {
  const N = x.length;
  let mean = 0;
  for (let i = 0; i < N; i++) mean += x[i];
  mean /= N;
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  for (let k = 1; k <= harmonics; k++) {
    const w = (TAU * k) / N;
    let re = 0, im = 0;
    for (let i = 0; i < N; i++) {
      const v = x[i] - mean;
      re += v * Math.cos(w * i);
      im += v * Math.sin(w * i);
    }
    real[k] = (2 / N) * re;
    imag[k] = (2 / N) * im;
  }
  return ctx.createPeriodicWave(real, imag);
}

/** Harmonic wave from an amplitude function (sine phases unless a phase function is given). */
function harmonicWave(ctx: BaseAudioContext, harmonics: number, amp: (k: number) => number, phase?: (k: number) => number): PeriodicWave {
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  for (let k = 1; k <= harmonics; k++) {
    const a = amp(k);
    const p = phase ? phase(k) : 0;
    real[k] = a * Math.sin(p);
    imag[k] = a * Math.cos(p);
  }
  return ctx.createPeriodicWave(real, imag);
}

/** Final safety stage: linear up to 0.6, then a smooth knee that tops out at 0.97. */
function softClipCurve(): Float32Array<ArrayBuffer> {
  const n = 4097;
  const c = new Float32Array(n);
  const T = 0.6;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= T ? a : T + (1 - T) * (1 - ((1 - a) / (1 - T)) ** 2);
    c[i] = Math.sign(x) * 0.97 * y;
  }
  return c;
}

/** Engine waveshaper: odd-symmetric soft saturation (adds rasp under load, never a DC offset). */
function driveCurve(): Float32Array<ArrayBuffer> {
  const n = 2049;
  const c = new Float32Array(n);
  const k = 1.5;
  const norm = Math.tanh(k);
  for (let i = 0; i < n; i++) c[i] = Math.tanh(k * ((i / (n - 1)) * 2 - 1)) / norm;
  return c;
}

/**
 * Make-up gain a DynamicsCompressorNode applies on its own (WebKit/Blink/Gecko share the same kernel). Compensated in
 * the master gain so quiet material passes at unity.
 */
function compressorMakeup(thresholdDb: number, kneeDb: number, ratio: number): number {
  const lin = (db: number) => Math.pow(10, db / 20);
  const dbOf = (x: number) => 20 * Math.log10(x);
  const T = lin(thresholdDb);
  const kneeCurve = (x: number, k: number) => (x < T ? x : T + (1 - Math.exp(-k * (x - T))) / k);
  const slopeAt = (x: number, k: number) => {
    const x2 = x * 1.001;
    return (dbOf(kneeCurve(x2, k)) - dbOf(kneeCurve(x, k))) / (dbOf(x2) - dbOf(x));
  };
  const kneeT = lin(thresholdDb + kneeDb);
  let lo = 0.1, hi = 10000, k = 5;
  for (let i = 0; i < 15; i++) {
    k = Math.sqrt(lo * hi);
    if (slopeAt(kneeT, k) < 1 / ratio) hi = k;
    else lo = k;
  }
  const fullRangeDb = dbOf(kneeCurve(kneeT, k)) + (0 - (thresholdDb + kneeDb)) / ratio;
  return Math.pow(1 / lin(fullRangeDb), 0.6);
}

export class AudioEngine {
  private ctx: BaseAudioContext | null = null;
  private injected: BaseAudioContext | null = null;
  private seed: number | null = null;
  private warm = false;
  private engineScale = 1;
  private offline = false;
  private started = false;
  private muted: boolean;
  private paused = false;
  private timer = 0;

  // master chain
  private master: GainNode | null = null;
  private world: GainNode | null = null;
  private ui: GainNode | null = null;
  private bus: Record<Exclude<MixChannel, 'ui'>, { dry: GainNode; wet: GainNode }> | null = null;
  private volume = 1;
  private mix: Record<MixChannel, number> = { engine: 1, road: 1, weather: 1, city: 1, effects: 1, ui: 1 };
  private voiceName: EngineVoice = 'hatch';
  private voice: VoiceSpec = VOICES.hatch;
  private popRate = 1;
  private comp: DynamicsCompressorNode | null = null;
  private clip: WaveShaperNode | null = null;
  private space: ConvolverNode | null = null;

  // shared sources and buffers
  private white: AudioBuffer | null = null;
  private brown: AudioBuffer | null = null;
  private noiseSrc: AudioBufferSourceNode | null = null;
  private ctrlSrc: AudioBufferSourceNode | null = null;
  private hornWave: PeriodicWave | null = null;

  // engine
  private oscA: OscillatorNode | null = null;
  private oscB: OscillatorNode | null = null;
  private oscC: OscillatorNode | null = null;
  private gA: GainNode | null = null;
  private gB: GainNode | null = null;
  private gC: GainNode | null = null;
  private drive: GainNode | null = null;
  private shaper: WaveShaperNode | null = null;
  private hp: BiquadFilterNode | null = null;
  private body: BiquadFilterNode | null = null;
  private mid: BiquadFilterNode | null = null;
  private hi: BiquadFilterNode | null = null;
  private lp: BiquadFilterNode | null = null;
  private engNoiseBP: BiquadFilterNode | null = null;
  private engNoiseG: GainNode | null = null;
  private engGain: GainNode | null = null;
  private limOsc: OscillatorNode | null = null;
  private limDepth: GainNode | null = null;

  // road, wind, tyres
  private roadBP: BiquadFilterNode | null = null;
  private roadGain: GainNode | null = null;
  private windBP: BiquadFilterNode | null = null;
  private windDepth: GainNode | null = null;
  private windGain: GainNode | null = null;
  private skidBP: BiquadFilterNode | null = null;
  private skidGain: GainNode | null = null;
  private cobbleSrc: AudioBufferSourceNode | null = null;
  private cobbleGain: GainNode | null = null;
  private gravelSrc: AudioBufferSourceNode | null = null;
  private gravelGain: GainNode | null = null;

  // weather
  private patterSrc: AudioBufferSourceNode | null = null;
  private patterLP: BiquadFilterNode | null = null;
  private patterGain: GainNode | null = null;
  private washBP: BiquadFilterNode | null = null;
  private washGain: GainNode | null = null;

  // city
  private humLP: BiquadFilterNode | null = null;
  private humGain: GainNode | null = null;
  private humDepth: GainNode | null = null;
  private murmurBP: BiquadFilterNode | null = null;
  private murmurGain: GainNode | null = null;
  private murmurDepth: GainNode | null = null;
  private cricketSrc: AudioBufferSourceNode | null = null;
  private cricketGain: GainNode | null = null;

  // one-shot textures (rendered on first use)
  private crunchBuf: AudioBuffer | null = null;
  private glassBuf: AudioBuffer | null = null;

  // simulation state
  private engineOn = false;
  private rpm = 0;
  private gear = 1;
  private load = 0;
  private temp = 0;
  private shiftThr = 0;
  private shiftT = 0;
  private shiftKind = 0;
  private lastShift = -10;
  private lastWasDown = false;
  private startT = 0;
  private startDur = 0.6;
  private quickStart = false;
  private catchT = 0;
  private limiter = false;
  private lastT = 0;
  private lastOff = -100;
  private lastCrash = -10;
  private passes = 0;
  private lastPass = -10;
  private interior = false;
  private surface: SurfaceKind = 'asphalt';

  private wx = { rain: 0, wind: 0, thunder: false };
  private amb: Required<AmbienceState> = { city: 0, rain: 0, wind: 0, night: false, indoor: false };
  private nextThunder = Infinity;
  private nextHorn = Infinity;
  private hornUntil = 0;

  // bookkeeping
  private nodes = 0;
  private voices = 0;
  private rng: () => number = Math.random;

  constructor(muted = false, options: AudioEngineOptions = {}) {
    this.muted = muted;
    this.injected = options.context ?? null;
    this.seed = options.seed ?? null;
    this.warm = !!options.warm;
    this.engineScale = options.engineLevel ?? 1;
  }

  /* ====================================================================== Public API */

  /** Must be called from a user gesture. Safe to call repeatedly. */
  unlock() {
    if (this.started) {
      this.resume();
      return;
    }
    try {
      let ctx = this.injected;
      if (!ctx) {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        ctx = new AC({ latencyHint: 'interactive' });
      }
      this.offline = typeof (ctx as OfflineAudioContext).startRendering === 'function';
      this.ctx = ctx;
      if (this.seed != null) {
        let sd = this.seed >>> 0;
        this.rng = () => {
          sd = (sd + 0x6d2b79f5) | 0;
          let x = Math.imul(sd ^ (sd >>> 15), 1 | sd);
          x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
          return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
        };
      }
      this.build();
      this.started = true;
      this.applyAmbience();
      this.resume();
      if (!this.offline) this.timer = window.setInterval(() => this.tick(), 250);
    } catch {
      this.started = false;
      this.ctx = null;
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.masterGain(), this.ctx.currentTime, 0.03);
  }

  private masterGain(): number {
    // Squared, so the slider moves loudness about evenly.
    return this.muted ? 0 : (this.volume * this.volume * MASTER) / compressorMakeup(COMP.threshold, COMP.knee, COMP.ratio);
  }

  /** Volumes, engine and exhaust from the player's settings. Safe before unlock(); the values are remembered. */
  configure(s: SoundSettings) {
    this.volume = clamp(s.master, 0, 1);
    this.mix = { ...s.mix };
    this.popRate = s.pops === 'off' ? 0 : s.pops === 'wild' ? 3.5 : 1;
    if (this.ctx && this.master && this.bus && this.ui) {
      const t = this.ctx.currentTime;
      this.master.gain.setTargetAtTime(this.masterGain(), t, 0.03);
      this.ui.gain.setTargetAtTime(this.mix.ui, t, 0.03);
      for (const k of Object.keys(this.bus) as Exclude<MixChannel, 'ui'>[]) {
        this.bus[k].dry.gain.setTargetAtTime(this.mix[k], t, 0.03);
        this.bus[k].wet.gain.setTargetAtTime(this.mix[k], t, 0.03);
      }
    }
    if (s.voice !== this.voiceName) {
      this.voiceName = s.voice;
      this.voice = VOICES[s.voice];
      this.applyVoice();
    }
  }

  private applyVoice() {
    const ctx = this.ctx, v = this.voice;
    if (!ctx || !this.oscA || !this.oscB || !this.oscC) return;
    if (v.electric) {
      // Inverter and gear whine: a few clean partials, with the third oscillator a fifth above.
      const whine = harmonicWave(ctx, 8, (k) => [0, 1, 0.3, 0.16, 0.05, 0.08, 0, 0.03, 0.02][k]);
      this.oscA.setPeriodicWave(whine);
      this.oscB.setPeriodicWave(whine);
      this.oscC.setPeriodicWave(whine);
    } else {
      const n = v.firing.length;
      this.oscA.setPeriodicWave(waveFromCycle(ctx, engineCycle({ ...POWER_PULSE, decay: v.decay, ampVar: v.uneven, jitter: v.jitter }, v.firing), 160));
      this.oscB.setPeriodicWave(waveFromCycle(ctx, engineCycle({ ...OVERRUN_PULSE, decay: v.decay * 1.9, ampVar: Math.max(0.2, v.uneven), jitter: Math.max(6.5, v.jitter) }, v.firing), 160));
      // Half orders (0.5, 1, 1.5, 2.5, 3, 3.5 …): everything that is not a multiple of the firing frequency, with scrambled
      // phases. In a four-cylinder the 2.5 and 3.5 orders stand out; the three lowest are kept weak.
      this.oscC.setPeriodicWave(harmonicWave(ctx, 44, (k) => (k % n === 0 ? 0 : ((k % 2 ? 1 : 0.55) / Math.pow(k, 0.85)) * (k <= 3 ? HALF_ORDER_LOW[k - 1] : 1)), (k) => TAU * hash(k * 2.7)));
    }
    const t = ctx.currentTime;
    for (const [node, [f0, db]] of [[this.body, v.body], [this.mid, v.mid], [this.hi, v.hi]] as const) {
      node?.frequency.setTargetAtTime(f0, t, 0.02);
      node?.gain.setTargetAtTime(db, t, 0.02);
    }
  }

  /** Fades the whole scene (engine, tyres, wind, weather, city) to silence; UI stings stay audible. */
  setPaused(p: boolean) {
    this.paused = p;
    if (this.ctx && this.world) {
      this.world.gain.setTargetAtTime(p ? 0 : 1, this.ctx.currentTime, p ? 0.06 : 0.08);
    }
  }

  /** Weather ambience: rain and wind 0..1. May be called before unlock() and at any time afterwards; it is remembered. */
  setWeather(w: { rain: number; wind: number; thunder: boolean }) {
    this.wx = { rain: clamp(w.rain, 0, 1), wind: clamp(w.wind, 0, 1), thunder: w.thunder };
    this.applyAmbience();
  }

  /** Stops the engine and every speed-dependent layer (road, wind, tyres). Weather and city beds keep running. */
  stopEngine() {
    this.engineOn = false;
    this.limiter = false;
    if (this.ctx) {
      this.lastOff = this.ctx.currentTime;
      this.fadeContinuous(this.ctx.currentTime, 0.09);
    }
  }

  /**
   * Called every frame while driving. Simulates the engine and gearbox, then automates the sound.
   * @param speedMs  forward speed in m/s (negative when reversing)
   * @param throttle 0..1
   * @param braking  brake pedal held
   * @param slip     tyre slip amount, 0..5 (the game passes driftIntensity * 5)
   * @param offroad  off the road: gravel instead of asphalt
   * @param active   false silences the car (countdown, splash, finished)
   * @param opts     optional surface / interior overrides
   */
  updateEngine(speedMs: number, throttle: number, braking: boolean, slip: number, offroad: boolean, active: boolean, opts?: EngineFrameOptions) {
    if (!this.started || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const dt = clamp(t - this.lastT, 0, 0.1);
    this.lastT = t;
    // a non-finite input would poison the simulation (and Web Audio rejects NaN), so treat it as zero
    const sp = Number.isFinite(speedMs) ? speedMs : 0;
    const th = Number.isFinite(throttle) ? clamp(throttle, 0, 1) : 0;
    const sl = Number.isFinite(slip) ? slip : 0;
    try {
      this.tick();
      if (opts?.interior !== undefined) this.setInterior(opts.interior);
      if (opts?.surface) this.surface = opts.surface;
      if (this.paused) return;
      if (!active) {
        if (this.engineOn) {
          this.engineOn = false;
          this.limiter = false;
          this.lastOff = t;
          this.fadeContinuous(t, 0.08);
        }
        return;
      }
      this.simulate(dt, t, sp, th, braking);
      this.automate(t, Math.abs(sp), sl, offroad);
    } catch {
      /* audio must never break the game loop */
    }
  }

  /** Continuous scene bed. Cheap to call every frame: identical values are ignored. */
  setAmbience(o: AmbienceState) {
    const next: Required<AmbienceState> = {
      city: clamp(o.city, 0, 1),
      rain: clamp(o.rain, 0, 1),
      wind: clamp(o.wind, 0, 1),
      night: !!o.night,
      indoor: o.indoor === undefined ? this.amb.indoor : !!o.indoor,
    };
    const a = this.amb;
    if (next.city === a.city && next.rain === a.rain && next.wind === a.wind && next.night === a.night && next.indoor === a.indoor) return;
    this.amb = next;
    this.interior = next.indoor;
    this.applyAmbience();
  }

  /** Listener inside the cabin (muffled engine, less wind, duller rain). */
  setInterior(indoor: boolean) {
    indoor = !!indoor;
    if (indoor === this.interior) return;
    this.interior = indoor;
    this.amb.indoor = indoor;
    this.applyAmbience();
  }

  /** Road surface under the car (cobbles and gravel are built the first time they are used). */
  setSurface(surface: SurfaceKind) {
    this.surface = surface;
  }

  /**
   * One ambient vehicle passing by. Call once per vehicle when it comes into range (at most four play at once).
   * @param distanceM       distance of closest approach in metres (1.2 … 80)
   * @param relativeSpeedMs passing speed in m/s; below 1.5 m/s nothing plays
   * @param heavy           truck / bus: lower engine note, more rumble
   * @param pan             -1 (left) … 1 (right)
   */
  trafficPass(distanceM: number, relativeSpeedMs: number, heavy = false, pan = 0) {
    const t = this.worldNow();
    if (t == null || !this.ctx || !this.world || !this.white) return;
    if (this.passes >= 4 || t - this.lastPass < 0.12) return;
    const ctx = this.ctx;
    const d = Number.isFinite(distanceM) ? clamp(distanceM, 1.2, 80) : 30;
    const v = Math.abs(relativeSpeedMs);
    if (!(v >= 1.5)) return;
    this.lastPass = t;
    const dur = clamp((2.6 * d) / v + 0.9, 1.7, 3.2);
    const tc = dur * 0.46; // closest approach
    const wdt = dur * 0.2;
    const peak = (heavy ? 0.75 : 0.53) * (9 / (d + 7)) * (0.55 + 0.45 * Math.min(1, v / 22));
    const doppler = Math.min(0.18, (1.7 * v) / 343);
    const N = 14;
    try {
      const out = ctx.createGain();
      out.gain.setValueAtTime(0, t);
      const tyre = ctx.createBiquadFilter();
      tyre.type = 'bandpass';
      tyre.Q.value = heavy ? 0.6 : 0.8;
      const eng = ctx.createOscillator();
      eng.type = 'sawtooth';
      const engLP = ctx.createBiquadFilter();
      engLP.type = 'lowpass';
      engLP.frequency.value = heavy ? 260 : 420;
      engLP.Q.value = 0.9;
      const engG = ctx.createGain();
      engG.gain.value = heavy ? 0.32 : 0.2;
      const tyreG = ctx.createGain();
      tyreG.gain.value = heavy ? 0.9 : 1;
      for (let i = 1; i <= N; i++) {
        const tt = t + (dur * i) / N;
        const x = ((dur * i) / N - tc) * (v / d);
        const dop = 1 - (doppler * x) / Math.sqrt(1 + x * x); // approaching → receding
        const e = ((dur * i) / N - tc) / wdt;
        const level = i === N ? 0 : peak / (1 + e * e);
        out.gain.linearRampToValueAtTime(level, tt);
        tyre.frequency.linearRampToValueAtTime((heavy ? 620 : 980) * dop, tt);
        eng.frequency.linearRampToValueAtTime((heavy ? 57 : 94) * dop, tt);
      }
      const src = ctx.createBufferSource();
      src.buffer = this.white;
      src.loop = true;
      src.connect(tyre).connect(tyreG).connect(out);
      eng.connect(engLP).connect(engG).connect(out);
      let tail: AudioNode = out;
      if (pan && typeof ctx.createStereoPanner === 'function') {
        const p = ctx.createStereoPanner();
        p.pan.value = clamp(pan, -1, 1);
        out.connect(p);
        tail = p;
      }
      tail.connect(this.bus!.city.dry);
      tail.connect(this.bus!.city.wet);
      const end = t + dur + 0.05;
      src.start(t, Math.random() * 2);
      src.stop(end);
      eng.start(t);
      eng.stop(end);
      this.passes++;
      this.voices += 2;
      eng.onended = () => {
        this.passes--;
        this.voices -= 2;
      };
    } catch {
      /* ignore */
    }
  }

  /** A horn somewhere in the scene. Far horns are quiet, dull and mostly reverberant. */
  horn(distanceM: number, kind: HornKind = 'car', pan = 0) {
    const t = this.worldNow();
    if (t == null || !this.ctx || !this.world || !this.space) return;
    try {
      const ctx = this.ctx;
      const d = Number.isFinite(distanceM) ? clamp(distanceM, 2, 500) : 60;
      const level = 0.26 / (1 + Math.pow(d / 16, 1.4));
      const air = clamp(1 - d / 380, 0.12, 1); // air absorption
      const spec = kind === 'car' ? { f: [418, 526], dur: [0.3, 0.55] } : kind === 'truck' ? { f: [311, 371], dur: [0.45, 0.95] } : { f: [156, 196], dur: [0.7, 1.5] };
      const dur = lerp(spec.dur[0], spec.dur[1], Math.random());
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(level, t + 0.014);
      env.gain.setValueAtTime(level, t + dur);
      env.gain.linearRampToValueAtTime(0, t + dur + 0.06);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 500 + 5200 * air;
      lp.Q.value = 0.8;
      const wet = ctx.createGain();
      wet.gain.value = 1 + 3 * (1 - air); // the further away, the more reverberant
      lp.connect(env);
      env.connect(wet).connect(this.bus!.city.wet);
      let tail: AudioNode = env;
      if (pan && typeof ctx.createStereoPanner === 'function') {
        const p = ctx.createStereoPanner();
        p.pan.value = clamp(pan, -1, 1);
        env.connect(p);
        tail = p;
      }
      tail.connect(this.bus!.city.dry);
      const end = t + dur + 0.1;
      for (const f of spec.f) {
        const o = ctx.createOscillator();
        o.setPeriodicWave(this.hornWave!);
        o.frequency.value = f * (0.985 + 0.03 * Math.random());
        o.connect(lp);
        o.start(t);
        o.stop(end);
      }
      this.voices++;
      setTimeout(() => this.voices--, (dur + 0.2) * 1000);
    } catch {
      /* ignore */
    }
  }

  /** The player's own horn: close, dry and one press long. */
  playerHorn(style: HornStyle) {
    const t = this.worldNow();
    if (t == null || !this.ctx || !this.bus || t < this.hornUntil) return;
    // [frequencies, start, length] of each blast
    const HORNS: Record<HornStyle, { notes: [number[], number, number][]; lp: number; level: number }> = {
      classic: { notes: [[[418, 526], 0, 0.42]], lp: 5200, level: 0.2 },
      compact: { notes: [[[620, 655], 0, 0.13], [[620, 655], 0.2, 0.2]], lp: 6500, level: 0.15 },
      deep: { notes: [[[156, 196, 233], 0, 0.95]], lp: 3200, level: 0.24 },
      air: { notes: [[[311, 370, 466, 554], 0, 0.8]], lp: 4200, level: 0.2 },
      // Postcard bugle: a rising triad and a held top note.
      melody: { notes: [[[392, 494], 0, 0.11], [[494, 587], 0.14, 0.11], [[587, 740], 0.28, 0.11], [[784, 988], 0.42, 0.42]], lp: 4600, level: 0.16 },
    };
    const h = HORNS[style];
    try {
      const ctx = this.ctx;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = h.lp;
      const env = ctx.createGain();
      env.gain.value = 0;
      lp.connect(env);
      env.connect(this.bus.effects.dry);
      env.connect(this.bus.effects.wet);
      let last = 0;
      for (const [freqs, at, len] of h.notes) {
        const t0 = t + 0.005 + at;
        env.gain.setValueAtTime(0, t0);
        env.gain.linearRampToValueAtTime(h.level, t0 + 0.012);
        env.gain.setValueAtTime(h.level, t0 + len - 0.03);
        env.gain.linearRampToValueAtTime(0, t0 + len);
        for (const f of freqs) {
          const o = ctx.createOscillator();
          o.setPeriodicWave(this.hornWave!);
          // The diaphragm sags slightly in pitch as it settles.
          o.frequency.setValueAtTime(f * 1.012, t0);
          o.frequency.linearRampToValueAtTime(f, t0 + 0.05);
          o.connect(lp);
          o.start(t0);
          o.stop(t0 + len + 0.02);
        }
        last = Math.max(last, at + len);
      }
      this.hornUntil = t + last;
      this.voices++;
      setTimeout(() => { this.voices--; env.disconnect(); }, (last + 0.3) * 1000);
    } catch {
      /* ignore */
    }
  }

  /** A startled pedestrian: a short breathy "hey!" with a falling pitch. */
  pedestrianGasp() {
    const t = this.worldNow();
    if (t == null || !this.ctx || !this.world || !this.white) return;
    try {
      const ctx = this.ctx;
      const dur = 0.26 + Math.random() * 0.16;
      const f0 = 250 + Math.random() * 170;
      const out = ctx.createGain();
      out.gain.setValueAtTime(0, t);
      out.gain.linearRampToValueAtTime(0.13, t + 0.045);
      out.gain.setValueAtTime(0.13, t + dur * 0.55);
      out.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      out.gain.linearRampToValueAtTime(0, t + dur + 0.03);
      out.connect(this.bus!.city.dry);
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0 * 0.9, t);
      o.frequency.linearRampToValueAtTime(f0 * 1.12, t + 0.06);
      o.frequency.exponentialRampToValueAtTime(f0 * 0.82, t + dur);
      const voiced = ctx.createGain();
      voiced.gain.value = 0.5;
      o.connect(voiced);
      for (const [ff, q, g] of [[820, 6, 1], [1280, 7, 0.7], [2750, 8, 0.35]]) {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = ff * (0.92 + Math.random() * 0.16);
        bp.Q.value = q;
        const gg = ctx.createGain();
        gg.gain.value = g;
        voiced.connect(bp).connect(gg).connect(out);
      }
      const n = ctx.createBufferSource();
      n.buffer = this.white;
      n.loop = true;
      const nf = ctx.createBiquadFilter();
      nf.type = 'bandpass';
      nf.frequency.value = 1700;
      nf.Q.value = 0.9;
      const ng = ctx.createGain();
      ng.gain.value = 0.45;
      n.connect(nf).connect(ng).connect(out);
      const end = t + dur + 0.05;
      o.start(t);
      o.stop(end);
      n.start(t, Math.random() * 2);
      n.stop(end);
      this.voices++;
      o.onended = () => this.voices--;
    } catch {
      /* ignore */
    }
  }

  /** Short tyre chirp (hard braking, launch wheelspin, handbrake). 0..1. */
  skid(intensity = 0.6) {
    const t = this.worldNow();
    if (t == null || !this.ctx || !this.world) return;
    const k = Number.isFinite(intensity) ? clamp(intensity, 0.1, 1) : 0.6;
    const dur = 0.22 + 0.3 * k;
    this.burst(this.bus!.road.dry, t, dur, 0.55 * k, 'bandpass', 1050 + 200 * k, 820, 9, 0.012);
  }

  /* ------------------------------- UI stings (always audible, even when paused) ------------------------------- */

  click() {
    const t = this.now();
    if (t == null) return;
    this.tone(this.ui!, t, 520, 700, 0.05, 0.04, 'triangle', 0.015);
  }
  select() {
    const t = this.now();
    if (t == null) return;
    this.tone(this.ui!, t, 420, 630, 0.08, 0.045, 'sine', 0.015);
  }
  beep(high = false) {
    const t = this.now();
    if (t == null) return;
    this.tone(this.ui!, t, high ? 880 : 440, high ? 880 : 440, high ? 0.28 : 0.14, 0.075, 'triangle', 0.015);
  }
  chime() {
    const t = this.now();
    if (t == null) return;
    const m = this.ui!;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.tone(m, t + i * 0.085, f, f, 0.45, 0.075, 'sine', 0.015);
      this.tone(m, t + i * 0.085, f * 2, f * 2, 0.25, 0.02, 'triangle', 0.015);
    });
  }
  fanfare() {
    const t = this.now();
    if (t == null) return;
    const m = this.ui!;
    const seq: [number, number][] = [[523.25, 0], [659.25, 0.12], [783.99, 0.24], [1046.5, 0.36], [783.99, 0.54], [1046.5, 0.66], [1318.5, 0.8]];
    for (const [f, off] of seq) {
      this.tone(m, t + off, f, f, 0.55, 0.08, 'triangle', 0.015);
      this.tone(m, t + off, f / 2, f / 2, 0.4, 0.03, 'sine', 0.015);
    }
  }
  stamp() {
    const t = this.now();
    if (t == null) return;
    const m = this.ui!;
    this.burst(m, t, 0.09, 0.5, 'lowpass', 260, 260, 0.8, 0.002);
    this.tone(m, t, 140, 70, 0.16, 0.14, 'sine', 0.003);
  }

  /* ------------------------------- Scene one-shots (silent while paused) ------------------------------- */

  /** Short doppler-ish whoosh for near misses. */
  whoosh() {
    const t = this.worldNow();
    if (t == null || !this.ctx || !this.world || !this.white) return;
    try {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.white;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 1.1;
      f.frequency.setValueAtTime(260, t);
      f.frequency.exponentialRampToValueAtTime(1350, t + 0.17);
      f.frequency.exponentialRampToValueAtTime(300, t + 0.5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.42, t + 0.13);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.52);
      g.gain.linearRampToValueAtTime(0, t + 0.55);
      src.connect(f).connect(g).connect(this.bus!.effects.dry);
      src.start(t, Math.random() * 2);
      src.stop(t + 0.6);
      // the passing car's engine note, pitch dropping through the pass
      this.tone(this.bus!.effects.dry, t + 0.02, 168, 118, 0.46, 0.09, 'triangle', 0.1);
      this.voices++;
      src.onended = () => this.voices--;
    } catch {
      /* ignore */
    }
  }

  /**
   * Collision. Layers: body thump, bang, crumpling crunch, glass/debris tinkle and a short metallic ring.
   * @param intensity about 0.2 (light bump) … 1.3 (head-on); the game passes impact speed / 14
   */
  crash(intensity = 1) {
    const t = this.worldNow();
    if (t == null || !this.ctx || !this.world || !this.white) return;
    const gap = t - this.lastCrash;
    if (gap < 0.09) return; // scraping a wall fires every frame
    this.lastCrash = t;
    const k = Number.isFinite(intensity) ? clamp(intensity, 0.2, 1.3) : 1;
    const a = Math.pow(k, 1.6); // loudness grows faster than the impact speed: a 2.5 m/s bump is a tap, 14 m/s is a crash
    const w = this.bus!.effects.dry;
    try {
      if (gap < 0.4 && k < 0.5) {
        // repeated light contact: metal scrape rather than a full impact
        this.burst(w, t, 0.16 + Math.random() * 0.1, 0.22 * k, 'bandpass', 2300 + Math.random() * 900, 1700, 3.5, 0.01);
        return;
      }
      // body thump and the bang of the impact
      this.tone(w, t, 92, 40, 0.3, 0.4 * a, 'sine', 0.003);
      this.burst(w, t, 0.24, 0.55 * a, 'lowpass', 300, 90, 0.8, 0.003);
      this.burst(w, t, 0.13, 0.45 * a, 'bandpass', 900, 350, 0.7, 0.002);
      // crunch: metal and plastic deforming
      this.crunchBuf ??= this.makeCrunch();
      this.texture(this.crunchBuf, t, 0.9, 0.65 * a, 0.7 + 0.3 * k + Math.random() * 0.4, 0.004, true);
      // glass and debris
      if (k > 0.55) {
        this.glassBuf ??= this.makeGlass();
        this.texture(this.glassBuf, t + 0.02, 1.1, 0.24 * a, 0.9 + Math.random() * 0.35, 0.01, false);
      }
      // metallic ring
      if (k > 0.4) {
        const base = 340 + Math.random() * 160;
        [1, 1.47, 2.09, 2.56].forEach((r, i) => {
          this.tone(w, t + 0.004 * i, base * r, base * r * 0.994, 0.6 - i * 0.09, (0.055 * a) / (i + 1), 'sine', 0.002);
        });
      }
    } catch {
      /* ignore */
    }
  }

  splash() {
    const t = this.worldNow();
    if (t == null || !this.ctx || !this.world) return;
    const w = this.bus!.effects.dry;
    try {
      this.burst(w, t, 0.7, 0.65, 'lowpass', 1100, 300, 0.7, 0.01); // body of water
      this.burst(w, t + 0.04, 0.95, 0.45, 'bandpass', 2600, 1600, 0.6, 0.05); // spray
      this.tone(w, t, 240, 80, 0.3, 0.14, 'sine', 0.005); // plunge
      for (let i = 0; i < 5; i++) {
        const tt = t + 0.12 + Math.random() * 0.5;
        const f = 280 + Math.random() * 500;
        this.tone(w, tt, f, f * (1.6 + Math.random()), 0.06, 0.04, 'sine', 0.004); // bubbles
      }
    } catch {
      /* ignore */
    }
  }

  /* ------------------------------- Introspection ------------------------------- */

  /** Read-only snapshot of the simulated drivetrain, e.g. for a tachometer or gear indicator. */
  get engineState(): { rpm: number; gear: number; load: number; limiter: boolean; warm: number } {
    return { rpm: this.rpm, gear: this.engineOn ? this.gear : 0, load: this.load, limiter: this.limiter, warm: this.temp };
  }

  /** Debug / QA: the live context, the last node before the speakers, and node counts (persistent graph / live one-shots). */
  get debug(): { context: BaseAudioContext | null; output: AudioNode | null; nodes: number; voices: number } {
    return { context: this.ctx, output: this.clip, nodes: this.nodes, voices: this.voices };
  }

  /* ====================================================================== Graph construction */

  private resume() {
    const ctx = this.ctx as AudioContext | null;
    if (!this.offline && ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  private pin<T>(node: T): T {
    this.nodes++;
    return node;
  }

  private gain(v: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = v;
    return this.pin(g);
  }

  private biquad(type: BiquadFilterType, freq: number, q: number, gainDb = 0): BiquadFilterNode {
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.gain.value = gainDb;
    return this.pin(f);
  }

  private loopSource(buffer: AudioBuffer, rate = 1): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.playbackRate.value = rate;
    s.start();
    return this.pin(s);
  }

  private build() {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;

    /* ---------- master: mute gain → compressor → soft clip ---------- */
    this.master = this.gain(this.masterGain());
    this.comp = this.pin(ctx.createDynamicsCompressor());
    this.comp.threshold.value = COMP.threshold;
    this.comp.knee.value = COMP.knee;
    this.comp.ratio.value = COMP.ratio;
    this.comp.attack.value = COMP.attack;
    this.comp.release.value = COMP.release;
    this.clip = this.pin(ctx.createWaveShaper());
    this.clip.curve = softClipCurve();
    this.master.connect(this.comp).connect(this.clip).connect(ctx.destination);
    this.world = this.gain(1);
    this.world.connect(this.master);
    this.ui = this.gain(this.mix.ui);
    this.ui.connect(this.master);

    /* ---------- generated buffers ---------- */
    this.white = this.makeBuffer(2.7, 2, sr, (x) => {
      for (let i = 0; i < x.length; i++) x[i] = this.rng() * 2 - 1;
    }, false);
    this.brown = this.makeBuffer(7.3, 1, sr, (x) => {
      // brown noise without the sub-audio rumble (one-pole high-pass at ~28 Hz), which would only eat headroom
      let b = 0, lp = 0;
      for (let i = 0; i < x.length; i++) {
        b = b * 0.9965 + (this.rng() * 2 - 1) * 0.05;
        lp += (b - lp) * 0.0037;
        x[i] = b - lp;
      }
      normalise(x, 0.95);
    }, true);
    // Control signal: slow gusts (≈0.4 Hz) plus faster buffeting flutter (≈2–9 Hz), seamless. It is generated at 8 kHz
    // (the filter constants are written for that rate); browsers that refuse low-rate buffers get it at context rate.
    const controlNoise = (rate: number) => (x: Float32Array) => {
      const n = x.length;
      const k = 8000 / rate;
      const gust = new Float32Array(n);
      const flut = new Float32Array(n);
      let a = 0, b = 0, c = 0, eg = 0, ef = 0;
      for (let i = 0; i < n; i++) {
        const w = this.rng() * 2 - 1;
        a += (w - a) * 0.00028 * k;
        b += (w - b) * 0.0068 * k;
        c += (w - c) * 0.0016 * k;
        gust[i] = a;
        flut[i] = b - c;
        eg += gust[i] * gust[i];
        ef += flut[i] * flut[i];
      }
      const sg = 0.42 / Math.sqrt(eg / n + 1e-12);
      const sf = 0.24 / Math.sqrt(ef / n + 1e-12);
      for (let i = 0; i < n; i++) x[i] = clamp(gust[i] * sg + flut[i] * sf, -1, 1);
    };
    let ctrl: AudioBuffer;
    try {
      ctrl = this.makeBuffer(27, 1, 8000, controlNoise(8000), true);
    } catch {
      ctrl = this.makeBuffer(12, 1, sr, controlNoise(sr), true);
    }

    this.noiseSrc = this.loopSource(this.white);
    this.ctrlSrc = this.loopSource(ctrl);

    /* ---------- small "street / cabin" space ---------- */
    this.space = this.pin(ctx.createConvolver());
    this.space.normalize = false;
    this.space.buffer = this.makeImpulse();
    this.space.connect(this.world);
    const channel = (k: MixChannel) => {
      const dry = this.gain(this.mix[k]), wet = this.gain(this.mix[k]);
      dry.connect(this.world!);
      wet.connect(this.space!);
      return { dry, wet };
    };
    this.bus = { engine: channel('engine'), road: channel('road'), weather: channel('weather'), city: channel('city'), effects: channel('effects') };

    /* ---------- engine ---------- */
    this.hornWave = harmonicWave(ctx, 24, (k) => 1 / Math.pow(k, 0.55));
    const mkOsc = (f: number) => {
      const o = this.pin(ctx.createOscillator());
      o.frequency.value = f;
      o.start();
      return o;
    };
    this.oscA = mkOsc(6.5);
    this.oscB = mkOsc(6.5);
    this.oscC = mkOsc(6.5);
    this.gA = this.gain(0);
    this.gB = this.gain(0);
    this.gC = this.gain(0);
    this.drive = this.gain(DRIVE.base);
    this.shaper = this.pin(ctx.createWaveShaper());
    this.shaper.curve = driveCurve();
    this.shaper.oversample = '2x';
    this.hp = this.biquad('highpass', FORMANT.highpass, 0.7);
    this.body = this.biquad('peaking', FORMANT.body[0], FORMANT.body[1], FORMANT.body[2]);
    this.mid = this.biquad('peaking', FORMANT.mid[0], FORMANT.mid[1], FORMANT.mid[2]);
    this.hi = this.biquad('peaking', FORMANT.hi[0], FORMANT.hi[1], FORMANT.hi[2]);
    this.lp = this.biquad('lowpass', BRIGHT.base, 0.8); // brightness: rpm + throttle
    this.engNoiseBP = this.biquad('bandpass', ENGINE_NOISE.f0, 0.7); // intake + mechanical noise
    this.engNoiseG = this.gain(0);
    this.engGain = this.gain(0);
    this.oscA.connect(this.gA).connect(this.drive);
    this.oscB.connect(this.gB).connect(this.drive);
    this.oscC.connect(this.gC).connect(this.drive);
    this.drive.connect(this.shaper).connect(this.hp).connect(this.body).connect(this.mid).connect(this.hi).connect(this.lp).connect(this.engGain);
    this.noiseSrc.connect(this.engNoiseBP).connect(this.engNoiseG).connect(this.lp);
    this.engGain.connect(this.bus.engine.dry);
    this.engGain.connect(this.bus.engine.wet);
    this.applyVoice();

    /* ---------- road, wind, tyres ---------- */
    this.roadBP = this.biquad('bandpass', 320, 0.9);
    this.roadGain = this.gain(0);
    this.noiseSrc.connect(this.roadBP).connect(this.roadGain).connect(this.bus.road.dry);
    this.windBP = this.biquad('lowpass', 300, 0.6);
    this.windDepth = this.gain(0);
    this.windGain = this.gain(0);
    this.noiseSrc.connect(this.windBP).connect(this.windGain).connect(this.bus.road.dry);
    this.ctrlSrc.connect(this.windDepth).connect(this.windGain.gain); // gain = level * (1 + gust * ctrl)
    this.skidBP = this.biquad('bandpass', 900, 6);
    this.skidGain = this.gain(0);
    this.noiseSrc.connect(this.skidBP).connect(this.skidGain).connect(this.bus.road.dry);
  }

  private makeBuffer(seconds: number, channels: number, rate: number, fill: (x: Float32Array, ch: number) => void, seamless: boolean): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.max(8, Math.floor(seconds * rate));
    const fade = seamless ? Math.min(len >> 2, Math.floor(rate * 0.25)) : 0;
    const buf = ctx.createBuffer(channels, len, rate);
    for (let ch = 0; ch < channels; ch++) {
      const x = new Float32Array(len + fade);
      fill(x, ch);
      const d = buf.getChannelData(ch);
      if (fade > 0) {
        // fold the overrun back onto the head with an equal-power crossfade so the loop point is inaudible
        d.set(x.subarray(0, len));
        for (let i = 0; i < fade; i++) {
          const w = i / fade;
          d[i] = x[i] * Math.sqrt(w) + x[len + i] * Math.sqrt(1 - w);
        }
      } else {
        d.set(x);
      }
    }
    return buf;
  }

  private makeImpulse(): AudioBuffer {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 0.3);
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      // Early reflections (ground bounce, then a few walls). Fixed times and gains keep the response deterministic and
      // gently combed: a few dB of ripple at most, never the deep random nulls a noise-like burst would give.
      const taps = [[0.0019, 0.16], [0.0063, -0.11], [0.0137, 0.08], [0.0271, -0.05]];
      for (const [tt, g] of taps) d[Math.floor((tt + (ch ? 0.00031 : 0)) * sr)] += g;
      // Diffuse tail, kept well below the early part so its random response cannot colour the engine.
      let lp = 0, e = 0;
      const i0 = Math.floor(0.02 * sr);
      for (let i = i0; i < len; i++) {
        const t = i / sr - 0.02;
        lp += (this.rng() * 2 - 1 - lp) * 0.3;
        const v = lp * Math.exp(-t / 0.05) * Math.min(1, t / 0.006);
        d[i] += v;
        e += v * v;
      }
      const s = LVL.tail / Math.sqrt(e + 1e-12);
      for (let i = i0; i < len; i++) d[i] *= s;
    }
    return buf;
  }

  /** Rain on the bodywork: thousands of tiny taps, stereo, seamless. */
  private makePatter(): AudioBuffer {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const dur = 4.3;
    const len = Math.floor(sr * dur);
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      const drops = Math.floor(190 * dur);
      for (let n = 0; n < drops; n++) {
        const start = Math.floor(this.rng() * len);
        const big = this.rng() < 0.2;
        const amp = Math.pow(this.rng(), 2.6) * 0.9 + 0.05;
        const f = big ? 320 + this.rng() * 600 : 1700 + this.rng() * this.rng() * 5600;
        const tau = (big ? 0.006 + this.rng() * 0.008 : 0.0012 + this.rng() * 0.0035) * sr;
        const ph = this.rng() * TAU;
        const m = Math.floor(tau * 7);
        for (let i = 0; i < m; i++) d[(start + i) % len] += amp * Math.min(1, i / 6) * Math.exp(-i / tau) * Math.sin((TAU * f * i) / sr + ph);
      }
      normalise(d, 0.85);
    }
    return buf;
  }

  /** Cobblestones at a reference 10 m/s: two wheel tracks of jittered stone impacts (played back faster with speed). */
  private makeCobble(): AudioBuffer {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const dur = 2.3;
    const len = Math.floor(sr * dur);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const pitch = 0.11; // metres between stones
    for (const track of [0, 0.37]) {
      let pos = track * pitch;
      while (pos < dur * 10) {
        if (this.rng() > 0.08) {
          const amp = 0.35 + 0.65 * this.rng();
          const start = Math.floor((pos / 10) * sr);
          const f1 = 150 + this.rng() * 60, f2 = 380 + this.rng() * 160, f3 = 850 + this.rng() * 500;
          const n = Math.floor(sr * 0.045);
          for (let i = 0; i < n; i++) {
            const tt = i / sr;
            const s = amp * (0.9 * Math.exp(-tt / 0.011) * Math.sin(TAU * f1 * tt) + 0.5 * Math.exp(-tt / 0.005) * Math.sin(TAU * f2 * tt) + 0.28 * Math.exp(-tt / 0.0018) * Math.sin(TAU * f3 * tt));
            d[(start + i) % len] += s;
          }
        }
        pos += pitch * (0.85 + 0.3 * this.rng());
      }
    }
    normalise(d, 0.9);
    return buf;
  }

  /** Loose gravel: a dense crackle of small stones over a low crunch. */
  private makeGravel(): AudioBuffer {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const dur = 2.9;
    const len = Math.floor(sr * dur);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const events = Math.floor(520 * dur);
    for (let e = 0; e < events; e++) {
      const start = Math.floor(this.rng() * len);
      const amp = Math.pow(this.rng(), 2.2) * 0.8 + 0.08;
      const f = 900 + this.rng() * this.rng() * 5200;
      const tau = (0.0006 + this.rng() * 0.0022) * sr;
      const ph = this.rng() * TAU;
      const m = Math.floor(tau * 7);
      for (let i = 0; i < m; i++) d[(start + i) % len] += amp * Math.min(1, i / 12) * Math.exp(-i / tau) * Math.sin((TAU * f * i) / sr + ph);
    }
    let lp = 0;
    for (let i = 0; i < len; i++) {
      lp += (this.rng() * 2 - 1 - lp) * 0.06;
      d[i] += lp * 0.25;
    }
    normalise(d, 0.7);
    return buf;
  }

  /** Night insects: a few crickets chirping at slightly different pitches and rates. */
  private makeCrickets(): AudioBuffer {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const dur = 4.7;
    const len = Math.floor(sr * dur);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    for (let c = 0; c < 3; c++) {
      const f = 4000 + hash(c * 11.3) * 900;
      const period = 0.43 + hash(c * 5.1) * 0.22;
      const amp = 0.5 + 0.5 * hash(c * 2.9);
      for (let t0 = hash(c * 3.3) * period; t0 < dur; t0 += period) {
        for (let p = 0; p < 3; p++) {
          const start = Math.floor((t0 + p * 0.03) * sr);
          const n = Math.floor(0.019 * sr);
          for (let i = 0; i < n; i++) {
            const w = Math.sin((Math.PI * i) / n);
            d[(start + i) % len] += amp * w * w * Math.sin((TAU * f * i) / sr);
          }
        }
      }
    }
    normalise(d, 0.8);
    return buf;
  }

  /** Crumpling metal / plastic: front-loaded resonant noise grains. */
  private makeCrunch(): AudioBuffer {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 0.8);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    for (let g = 0; g < 22; g++) {
      const start = Math.floor(Math.pow(this.rng(), 1.8) * 0.5 * sr);
      const n = Math.floor((0.012 + this.rng() * 0.07) * sr);
      const grain = new Float32Array(n);
      for (let i = 0; i < n; i++) grain[i] = (this.rng() * 2 - 1) * Math.exp(-i / (n * 0.28));
      const y = bandpass(grain, 300 + this.rng() * 2400, 1.2 + this.rng() * 3, sr);
      const amp = (0.4 + 0.6 * this.rng()) * (1 - (0.6 * start) / (0.5 * sr));
      for (let i = 0; i < n && start + i < len; i++) d[start + i] += y[i] * amp;
    }
    normalise(d, 0.9);
    return buf;
  }

  /** Breaking glass: scattered high pings over a fading sizzle. */
  private makeGlass(): AudioBuffer {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 1.3);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    for (let p = 0; p < 54; p++) {
      const start = Math.floor(Math.pow(this.rng(), 1.5) * 0.85 * sr);
      const f = 2300 + this.rng() * 6200;
      const tau = (0.008 + this.rng() * 0.05) * sr;
      const amp = (0.25 + 0.75 * this.rng()) * (1 - (0.7 * start) / len);
      const m = Math.floor(tau * 6);
      for (let i = 0; i < m && start + i < len; i++) d[start + i] += amp * Math.exp(-i / tau) * Math.sin((TAU * f * i) / sr);
    }
    let hp = 0, prev = 0;
    for (let i = 0; i < len; i++) {
      const w = this.rng() * 2 - 1;
      hp = 0.82 * (hp + w - prev);
      prev = w;
      d[i] += hp * 0.16 * Math.exp(-i / (0.3 * sr));
    }
    normalise(d, 0.9);
    return buf;
  }

  /* ====================================================================== Lazy layers */

  private ensureSurface(kind: 'cobble' | 'gravel') {
    if (!this.world) return;
    if (kind === 'cobble' && !this.cobbleSrc) {
      this.cobbleSrc = this.loopSource(this.makeCobble());
      this.cobbleGain = this.gain(0);
      this.cobbleSrc.connect(this.cobbleGain).connect(this.bus!.road.dry);
    } else if (kind === 'gravel' && !this.gravelSrc) {
      this.gravelSrc = this.loopSource(this.makeGravel());
      this.gravelGain = this.gain(0);
      this.gravelSrc.connect(this.gravelGain).connect(this.bus!.road.dry);
    }
  }

  private ensureRain() {
    if (this.patterSrc || !this.world || !this.noiseSrc) return;
    this.patterSrc = this.loopSource(this.makePatter());
    this.patterLP = this.biquad('lowpass', 6000, 0.5);
    this.patterGain = this.gain(0);
    this.patterSrc.connect(this.patterLP).connect(this.patterGain).connect(this.bus!.weather.dry);
    this.washBP = this.biquad('bandpass', 1800, 0.5);
    this.washGain = this.gain(0);
    this.noiseSrc.connect(this.washBP).connect(this.washGain).connect(this.bus!.weather.dry);
  }

  private ensureCity() {
    if (this.humLP || !this.world || !this.noiseSrc || !this.ctrlSrc) return;
    this.humLP = this.biquad('lowpass', 130, 0.6);
    this.humGain = this.gain(0);
    this.humDepth = this.gain(0);
    this.noiseSrc.connect(this.humLP).connect(this.humGain).connect(this.bus!.city.dry);
    this.ctrlSrc.connect(this.humDepth).connect(this.humGain.gain);
    this.murmurBP = this.biquad('bandpass', 540, 0.8);
    this.murmurGain = this.gain(0);
    this.murmurDepth = this.gain(0);
    this.noiseSrc.connect(this.murmurBP).connect(this.murmurGain).connect(this.bus!.city.dry);
    this.ctrlSrc.connect(this.murmurDepth).connect(this.murmurGain.gain);
  }

  private ensureCrickets() {
    if (this.cricketSrc || !this.world) return;
    this.cricketSrc = this.loopSource(this.makeCrickets());
    this.cricketGain = this.gain(0);
    this.cricketSrc.connect(this.cricketGain).connect(this.bus!.city.dry);
  }

  private ensureLimiter() {
    if (this.limOsc || !this.ctx || !this.drive) return;
    const o = this.pin(this.ctx.createOscillator());
    o.type = 'square';
    o.frequency.value = 11.5;
    const d = this.gain(0);
    o.connect(d).connect(this.drive.gain);
    o.start();
    this.limOsc = o;
    this.limDepth = d;
  }

  /* ====================================================================== Ambience */

  private applyAmbience() {
    if (!this.started || !this.ctx) return;
    const t = this.ctx.currentTime;
    const a = this.amb;
    const rain = Math.max(this.wx.rain, a.rain);
    const city = a.city;
    try {
      if (rain > 0.01) this.ensureRain();
      if (this.patterGain && this.washGain && this.patterSrc && this.patterLP) {
        this.patterGain.gain.setTargetAtTime(LVL.rain * (0.12 + 0.4 * Math.pow(rain, 0.6)), t, 0.5);
        this.patterLP.frequency.setTargetAtTime(this.interior ? 2400 : 6000, t, 0.3);
        this.patterSrc.playbackRate.setTargetAtTime(0.85 + 0.35 * rain, t, 0.5);
        this.washGain.gain.setTargetAtTime(LVL.rain * 0.7 * Math.pow(rain, 1.6), t, 0.5);
      }
      if (city > 0.02) this.ensureCity();
      if (this.humGain && this.murmurGain && this.humDepth && this.murmurDepth) {
        // gain = base * (1 + depth * ctrl): the depth gains must track the base level, since AudioParams add up
        const hum = LVL.city * (0.25 + 0.75 * city) * (a.night ? 0.7 : 1);
        const murmur = LVL.city * 0.58 * city * (a.night ? 0.15 : 1);
        this.humGain.gain.setTargetAtTime(hum, t, 0.8);
        this.humDepth.gain.setTargetAtTime(hum * 0.45, t, 0.8);
        this.murmurGain.gain.setTargetAtTime(murmur, t, 0.8);
        this.murmurDepth.gain.setTargetAtTime(murmur * 0.8, t, 0.8);
      }
      const crickets = a.night && city < 0.6;
      if (crickets) this.ensureCrickets();
      if (this.cricketGain) this.cricketGain.gain.setTargetAtTime(crickets ? LVL.crickets * (1 - city / 0.6) : 0, t, 1.2);
      if (this.wx.thunder && this.nextThunder === Infinity) this.nextThunder = t + 2 + Math.random() * 4;
      if (!this.wx.thunder) this.nextThunder = Infinity;
      if (city > 0.04 && this.nextHorn === Infinity) this.nextHorn = t + 3 + Math.random() * 6;
      if (city <= 0.04) this.nextHorn = Infinity;
    } catch {
      /* ignore */
    }
  }

  /** Slow scheduler for random scene events (thunder, far horns). Runs from a timer and from updateEngine(). */
  private tick() {
    if (!this.started || this.paused || this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.wx.thunder && t >= this.nextThunder) {
      this.nextThunder = t + 7 + Math.random() * 16;
      this.thunder(t + 0.05);
    }
    if (this.amb.city > 0.04 && t >= this.nextHorn) {
      this.nextHorn = t + lerp(26, 6, this.amb.city) * (0.5 + Math.random()) * (this.amb.night ? 2.4 : 1);
      this.horn(90 + Math.random() * 240, Math.random() < 0.12 ? 'truck' : 'car', Math.random() * 1.6 - 0.8);
    }
  }

  /** Thunder: a crack (near strikes only) followed by a long, rolling rumble. */
  private thunder(t: number) {
    if (!this.ctx || !this.world || !this.brown || !this.space) return;
    try {
      const ctx = this.ctx;
      const near = Math.random() < 0.3;
      const dur = 3.2 + Math.random() * 3.2;
      const peak = near ? 0.6 : 0.34;
      const attack = near ? 0.02 : 0.35;
      const src = ctx.createBufferSource();
      src.buffer = this.brown;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = 0.7;
      f.frequency.setValueAtTime(near ? 2600 : 420, t);
      f.frequency.exponentialRampToValueAtTime(110, t + (near ? 0.5 : 1.6));
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + attack);
      for (let k = 0; k < 5; k++) {
        const p = 0.1 + 0.75 * Math.random();
        g.gain.linearRampToValueAtTime(peak * (0.25 + 0.75 * Math.random()) * (1 - p), t + attack + (dur - attack) * p);
      }
      g.gain.exponentialRampToValueAtTime(peak * 0.002, t + dur);
      g.gain.linearRampToValueAtTime(0, t + dur + 0.1);
      src.connect(f).connect(g);
      g.connect(this.bus!.weather.dry);
      g.connect(this.bus!.weather.wet);
      src.start(t, Math.random() * 5);
      src.stop(t + dur + 0.15);
      this.voices++;
      src.onended = () => this.voices--;
    } catch {
      /* ignore */
    }
  }

  /* ====================================================================== Engine simulation */

  private simulate(dt: number, t: number, speedMs: number, th: number, braking: boolean) {
    const v = Math.abs(speedMs);
    const wheelRpm = (g: number) => v * RPM_PER_MS * GEARS[g - 1];

    if (!this.engineOn) {
      // Start-up: a cold engine cranks and catches; a warm restart (short stop) just settles to idle.
      this.engineOn = true;
      this.quickStart = t - this.lastOff < 4;
      this.startDur = this.quickStart ? 0.1 : 0.62;
      this.startT = this.startDur;
      this.gear = 1;
      this.shiftT = 0;
      this.shiftKind = 0;
      this.load = 0;
      this.shiftThr = th;
      this.catchT = 0;
      if (!this.quickStart) {
        this.rpm = 0;
        this.temp = this.warm ? 1 : 0;
        if (!this.warm) this.starter(t);
      }
    }

    const idle = lerp(IDLE_COLD, IDLE_WARM, this.temp);
    this.temp = Math.min(1, this.temp + dt / WARMUP_S);
    let loadT = th;
    let rpmT: number;
    let tau: number;

    if (this.startT > 0) {
      this.startT -= dt;
      const p = 1 - Math.max(0, this.startT) / this.startDur;
      if (this.quickStart) {
        rpmT = idle;
        tau = 0.08;
        loadT = 0.1;
      } else {
        rpmT = lerp(140, 330, p); // the starter turns the engine over: a slow "chug"
        tau = 0.05;
        loadT = 0.22;
        if (this.startT <= 0) {
          this.rpm = 1150; // it catches
          this.catchT = 0.35;
        }
      }
    } else if (braking && v < 1 && th > 0.04) {
      // Brake and throttle together at a standstill: the engine revs freely (and can hit the limiter).
      this.shiftThr = smooth(this.shiftThr, th, dt, 0.1);
      rpmT = idle + th * (REDLINE + 60 - idle);
      tau = rpmT > this.rpm ? 0.2 : 0.38;
    } else {
      this.shiftThr = smooth(this.shiftThr, th, dt, th > this.shiftThr ? 0.22 : 0.08);
      const st = this.shiftThr;
      // Shift up by the (smoothed) throttle; while the throttle is being released only above 5600 rpm (lift-shift).
      const upRpm = th >= st - 0.02 && st > 0.03 ? 2400 + 4300 * Math.pow(st, 0.75) : 5600;
      const holdRpm = 1400 + 2100 * Math.pow(st, 0.9);
      if (speedMs < -0.3) this.gear = 1;
      if (this.shiftT > 0) {
        this.shiftT -= dt;
        if (this.shiftKind > 0) loadT = 0; // torque cut on upshifts
        else if (this.shiftT > 0.1) loadT = Math.max(th, 0.5); // rev-match blip on downshifts
        if (this.shiftT <= 0) this.shiftKind = 0;
      } else if (t - this.lastShift > (this.lastWasDown ? 0.25 : 0.4)) {
        const g = this.gear;
        const lower = g > 1 ? wheelRpm(g - 1) : Infinity;
        // Kick-down: with the throttle well open, drop to the lowest gear that still keeps the engine below the shift point.
        const kick = st > 0.75 && lower > 3900 && lower < upRpm - 400;
        if (g < GEARS.length && this.rpm > upRpm && wheelRpm(g + 1) > idle + 300) {
          this.gear = g + 1;
          this.shiftKind = 1;
          this.shiftT = 0.14;
          this.lastShift = t;
          this.lastWasDown = false;
          this.clunk(t, 0.5 + 0.5 * th);
        } else if (g > 1 && lower < upRpm - 400 && (this.rpm < holdRpm || kick)) {
          this.gear = g - 1;
          this.shiftKind = -1;
          this.shiftT = 0.22;
          this.lastShift = t;
          this.lastWasDown = true;
          this.clunk(t, 0.35 + 0.4 * th);
        }
      }
      const wr = wheelRpm(this.gear);
      const slipRpm = idle + th * (LAUNCH_RPM - idle); // torque-converter flare while the clutch slips
      rpmT = Math.min(REDLINE + 60, Math.max(wr, slipRpm));
      if (this.catchT > 0) {
        this.catchT -= dt;
        rpmT = Math.max(rpmT, idle + 450);
      }
      tau = this.shiftT > 0 ? 0.065 : wr >= slipRpm ? 0.05 : rpmT > this.rpm ? 0.16 : 0.3;
    }

    if (this.rpm > REDLINE - 30 && th > 0.3 && this.startT <= 0) this.limiter = true;
    else if (this.rpm < REDLINE - 280 || th < 0.1) this.limiter = false;

    this.rpm = smooth(this.rpm, rpmT, dt, tau);
    if (this.limiter) loadT = th * 0.6; // the stutter itself comes from an LFO on the drive
    this.load = smooth(this.load, loadT, dt, loadT > this.load ? 0.045 : 0.085);

    // Exhaust pops on the overrun.
    if (this.load < 0.06 && this.rpm > 2400 && this.shiftT <= 0 && !this.limiter && this.startT <= 0 && this.world) {
      if (!this.voice.electric && Math.random() < (this.popRate * dt * (this.rpm - 2200)) / 1500) this.pop(t + Math.random() * 0.02);
    }
  }

  private automate(t: number, v: number, slip: number, offroad: boolean) {
    const rn = clamp((this.rpm - 600) / (REDLINE - 600), 0, 1);
    const fc = Math.max(2, this.rpm / 120); // one engine cycle = two crank revolutions
    const L = this.load;
    const inside = this.interior;

    /* ---------- engine ---------- */
    const drive = DRIVE.base + DRIVE.rpm * rn + DRIVE.load * L * (0.4 + 0.6 * rn);
    const vo = this.voice;
    if (vo.electric) {
      // No gears and no idle: pitch follows the wheels, and lifting off swaps drive whine for softer regeneration.
      const whine = 105 + v * 31;
      const go = clamp(v / 5, 0, 1);
      this.oscA?.frequency.setTargetAtTime(whine, t, 0.03);
      this.oscB?.frequency.setTargetAtTime(whine * 0.5, t, 0.03);
      this.oscC?.frequency.setTargetAtTime(whine * 1.498, t, 0.03);
      this.gA?.gain.setTargetAtTime(0.35 + 0.45 * L, t, 0.05);
      this.gB?.gain.setTargetAtTime(0.4 * (1 - 0.6 * go), t, 0.05);
      this.gC?.gain.setTargetAtTime(0.1 + 0.16 * L, t, 0.05);
      this.drive?.gain.setTargetAtTime(0.32, t, 0.03);
      this.lp?.frequency.setTargetAtTime((2600 + 3400 * L) * (inside ? 0.6 : 1), t, 0.05);
      this.engNoiseBP?.frequency.setTargetAtTime(700 + v * 45, t, 0.05);
      this.engNoiseG?.gain.setTargetAtTime(vo.noise * (0.1 + 0.5 * go * L), t, 0.05);
      const sv = clamp(v / V_REF, 0, 1);
      this.engGain?.gain.setTargetAtTime(ENGINE_LEVEL.gain * this.engineScale * vo.level * (0.1 + go * (0.16 + 0.3 * L + 0.14 * sv)), t, 0.06);
    } else {
      const f0 = fc * vo.revs;
      this.oscA?.frequency.setTargetAtTime(f0, t, 0.02);
      this.oscB?.frequency.setTargetAtTime(f0 * 1.0027, t, 0.02);
      this.oscC?.frequency.setTargetAtTime(f0 * 0.9981, t, 0.02);
      this.gA?.gain.setTargetAtTime(VOICE.a0 + VOICE.a1 * L, t, 0.03);
      this.gB?.gain.setTargetAtTime(VOICE.b0 * (1 - L) + VOICE.b1, t, 0.03);
      this.gC?.gain.setTargetAtTime(vo.half * (VOICE.c0 + VOICE.c1 * (1 - L) * (1 - 0.5 * rn) + VOICE.cCold * (1 - this.temp)), t, 0.04);
      this.drive?.gain.setTargetAtTime(drive, t, 0.03);
      const bright = vo.bright * (BRIGHT.base + BRIGHT.rpm * Math.pow(rn, 1.25) + BRIGHT.load * L * (0.3 + 0.7 * rn)) * (inside ? 0.5 : 1);
      this.lp?.frequency.setTargetAtTime(bright, t, 0.04);
      this.engNoiseBP?.frequency.setTargetAtTime(ENGINE_NOISE.f0 + ENGINE_NOISE.f1 * rn + 500 * (1 - this.temp), t, 0.05);
      this.engNoiseG?.gain.setTargetAtTime(vo.noise * (ENGINE_NOISE.idle + ENGINE_NOISE.rpm * rn + ENGINE_NOISE.load * L * Math.pow(rn, 1.2) + ENGINE_NOISE.cold * (1 - this.temp)), t, 0.04);
      const level = ENGINE_LEVEL.gain * vo.level * this.engineScale * (ENGINE_LEVEL.base + ENGINE_LEVEL.rpm * rn + ENGINE_LEVEL.load * L * (0.45 + 0.55 * rn)) * (inside ? 1.1 : 1);
      this.engGain?.gain.setTargetAtTime(level, t, 0.035);
    }

    if (this.limiter && !vo.electric) {
      this.ensureLimiter();
      this.limDepth?.gain.setTargetAtTime(-0.85 * drive, t, 0.004);
    } else {
      this.limDepth?.gain.setTargetAtTime(0, t, 0.02);
    }

    /* ---------- road ---------- */
    const sv = clamp(v / V_REF, 0, 1.2);
    const wet = clamp(Math.max(this.wx.rain, this.amb.rain), 0, 1);
    const surf: SurfaceKind = offroad ? 'gravel' : this.surface;
    if (surf !== 'asphalt' && v > 0.3) this.ensureSurface(surf);
    const moving = v > 0.3 ? 1 : 0;
    this.roadBP?.frequency.setTargetAtTime((320 + 680 * Math.pow(sv, 0.7)) * (1 + 1.2 * wet), t, 0.08);
    this.roadGain?.gain.setTargetAtTime(LVL.road * Math.pow(sv, 1.25) * (surf === 'asphalt' ? 1 : 0.25) * (1 + 0.9 * wet) * moving, t, 0.08);
    if (this.cobbleGain && this.cobbleSrc) {
      const on = surf === 'cobble' ? moving : 0;
      this.cobbleSrc.playbackRate.setTargetAtTime(clamp(v / 10, 0.25, 2.6), t, 0.08);
      this.cobbleGain.gain.setTargetAtTime(LVL.cobble * Math.pow(Math.min(1.5, v / 10), 0.8) * on, t, 0.1);
    }
    if (this.gravelGain && this.gravelSrc) {
      const on = surf === 'gravel' ? moving : 0;
      this.gravelSrc.playbackRate.setTargetAtTime(clamp(0.55 + v / 16, 0.5, 2.4), t, 0.08);
      this.gravelGain.gain.setTargetAtTime(LVL.gravel * Math.pow(Math.min(1.5, v / 14), 0.7) * on, t, 0.1);
    }

    /* ---------- wind: driving wind + weather wind, gusting and buffeting ---------- */
    const breeze = (1.2 + 9 * Math.max(this.wx.wind, this.amb.wind)) * 1.6;
    const wn = clamp(Math.sqrt(v * v + breeze * breeze) / 40, 0, 1);
    const wind = LVL.wind * Math.pow(wn, 1.6) * (inside ? 0.6 : 1);
    const gust = 0.22 + 0.5 * clamp(v / 30, 0, 1) * (inside ? 0.4 : 1) + 0.25 * clamp(breeze / 14, 0, 1); // deeper buffeting at speed
    this.windBP?.frequency.setTargetAtTime(220 + 620 * Math.pow(wn, 0.8), t, 0.1);
    this.windGain?.gain.setTargetAtTime(wind, t, 0.1);
    this.windDepth?.gain.setTargetAtTime(wind * gust, t, 0.1);

    /* ---------- tyres ---------- */
    const s = clamp(slip, 0, 5);
    const skidOn = s > 0.12 && v > 2.5 ? Math.min(1, s / 2.2) : 0;
    this.skidBP?.frequency.setTargetAtTime(640 + 105 * s, t, 0.04);
    this.skidBP?.Q.setTargetAtTime(1.5 + 2.3 * s, t, 0.05);
    this.skidGain?.gain.setTargetAtTime(LVL.skid * Math.pow(skidOn, 1.2), t, 0.035);
  }

  private fadeContinuous(t: number, tau: number) {
    for (const g of [this.engGain, this.roadGain, this.windGain, this.windDepth, this.skidGain, this.cobbleGain, this.gravelGain]) {
      g?.gain.setTargetAtTime(0, t, tau);
    }
    this.limDepth?.gain.setTargetAtTime(0, t, 0.02);
  }

  /* ====================================================================== One-shot helpers */

  private now(): number | null {
    if (!this.ctx || !this.started || this.muted) return null;
    this.resume();
    return this.ctx.currentTime;
  }

  /** Time for scene one-shots: null while muted or paused. */
  private worldNow(): number | null {
    const t = this.now();
    return t == null || this.paused ? null : t;
  }

  /** Decaying envelope: linear attack, exponential decay to -60 dB at `dur`, then a short ramp to zero. */
  private envelope(param: AudioParam, t: number, peak: number, attack: number, dur: number) {
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(peak, t + attack);
    param.exponentialRampToValueAtTime(peak * 0.001, t + Math.max(dur, attack + 0.01));
    param.linearRampToValueAtTime(0, t + Math.max(dur, attack + 0.01) + 0.02);
  }

  private tone(dest: AudioNode, t: number, f0: number, f1: number, dur: number, peak: number, type: OscillatorType = 'sine', attack = 0.006) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    try {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
      const g = ctx.createGain();
      this.envelope(g.gain, t, peak, attack, dur);
      o.connect(g).connect(dest);
      o.start(t);
      o.stop(t + dur + 0.05);
      this.voices++;
      o.onended = () => this.voices--;
    } catch {
      /* a failed voice must never reach the game loop */
    }
  }

  private burst(dest: AudioNode, t: number, dur: number, peak: number, type: BiquadFilterType, f0: number, f1: number, q: number, attack = 0.004) {
    if (!this.ctx || !this.white) return;
    const ctx = this.ctx;
    try {
      const src = ctx.createBufferSource();
      src.buffer = this.white;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.Q.value = q;
      f.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const g = ctx.createGain();
      this.envelope(g.gain, t, peak, attack, dur);
      src.connect(f).connect(g).connect(dest);
      src.start(t, Math.random() * 2);
      src.stop(t + dur + 0.05);
      this.voices++;
      src.onended = () => this.voices--;
    } catch {
      /* a failed voice must never reach the game loop */
    }
  }

  /** Plays a pre-rendered texture once (optionally also into the space). */
  private texture(buffer: AudioBuffer, t: number, dur: number, peak: number, rate: number, attack: number, wet: boolean) {
    if (!this.ctx || !this.world) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    this.envelope(g.gain, t, peak, attack, dur);
    src.connect(g).connect(this.bus!.effects.dry);
    if (wet) g.connect(this.bus!.effects.wet);
    src.start(t);
    src.stop(t + Math.min(buffer.duration / rate, dur + 0.05) + 0.02);
    this.voices++;
    src.onended = () => this.voices--;
  }

  private clunk(t: number, strength: number) {
    if (!this.world || this.voice.electric) return;
    this.burst(this.bus!.engine.dry, t + 0.02, 0.06, 0.09 * strength, 'lowpass', 420, 160, 0.9, 0.004);
    this.tone(this.bus!.engine.dry, t + 0.02, 120, 62, 0.07, 0.06 * strength, 'sine', 0.004);
  }

  private pop(t: number) {
    if (!this.world) return;
    const a = 0.5 + Math.random() * 0.5;
    this.burst(this.bus!.engine.dry, t, 0.045 + Math.random() * 0.03, 0.3 * a, 'bandpass', 380 + Math.random() * 500, 170, 1.1, 0.002);
    this.tone(this.bus!.engine.dry, t, 135, 58, 0.07, 0.12 * a, 'sine', 0.002);
  }

  private starter(t: number) {
    if (!this.ctx || !this.world || this.voice.electric) return;
    const ctx = this.ctx;
    const dur = this.startDur;
    const end = t + dur + 0.06;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(150, t);
    o.frequency.linearRampToValueAtTime(215, t + dur);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 620;
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.07, t + 0.04);
    g.gain.setValueAtTime(0.07, t + dur - 0.04);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.05);
    // the starter's chug: compression strokes at ~7.5 Hz
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 7.5;
    const lg = ctx.createGain();
    lg.gain.value = 0.05;
    lfo.connect(lg).connect(g.gain);
    o.connect(bp).connect(g).connect(this.bus!.engine.dry);
    o.start(t);
    o.stop(end);
    lfo.start(t);
    lfo.stop(end);
    this.burst(this.bus!.engine.dry, t, dur, 0.1, 'bandpass', 1400, 1100, 1.2, 0.03);
    this.voices++;
    o.onended = () => this.voices--;
  }
}
