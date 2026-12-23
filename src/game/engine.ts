import { medalFor, parFor, type Medal, type Par } from './par';
import type { CityMeta, HudState, InputState, WeatherNow } from '../types';
import { CityWorld, type GameLandmark, type NearestRoad, type Route, type RouteProgress } from './world';
import { Renderer } from './render';
import { AudioEngine } from './audio';
import { TrafficSystem } from './traffic';
import { angleDelta, clamp, damp } from '../utils';
import { weatherGrip } from '../data/weather';
import { GARAGE } from './garage';
import { BODY_SPECS } from './carModel';
import type { Action, BodyStyle, Settings, Setup, SkyMode } from '../settings';

export interface ToastInfo {
  eyebrow?: string;
  title: string;
  body?: string;
  tone?: 'good' | 'info' | 'warn';
}

export interface DriveSummary {
  cityId: string;
  cityName: string;
  timeSec: number;
  distanceM: number;
  topSpeedKmh: number;
  driftM: number;
  resets: number;
  styleScore: number;
  landmarks: { name: string; local?: string }[];
  medal: Medal | null;
  par: Par;
  errands: boolean;
  found: number;
}

export interface GameCallbacks {
  onHud: (h: HudState) => void;
  onCountdown: (label: string | null) => void;
  onToast: (t: ToastInfo) => void;
  onMissionAdvance: (p: { index: number; total: number; done: boolean }) => void;
  onFinish: (s: DriveSummary) => void;
  onCamera?: (mode: CameraMode) => void;
  /** A stop was reached: the camera is about to hold on it. */
  onDelivered?: (p: { index: number; total: number; target: GameLandmark }) => void;
  /** The picture taken of that stop, as a JPEG data URL. */
  onPicture?: (p: { index: number; url: string }) => void;
}

export interface ScorePopup {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export type CameraMode = 'chase' | 'hood' | 'street' | 'drone';

export interface CarState {
  x: number;
  y: number;
  heading: number;
  vx: number;
  vy: number;
  steer: number;
  steerAngle: number;
  vf: number;
  vr: number;
}

export interface SkidMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
}

export interface SmokePuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

export interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

export type Phase = 'countdown' | 'driving' | 'finished';
export type { SkyMode };

const ARRIVAL_RADIUS = 19;
/** Seconds the camera holds on a landmark. The clock stops meanwhile, and any pedal cuts it short after a moment. */
export const SHOT_TIME = 4.2;
const SHOT_MIN = 1.5;
/** Seconds added to the clock for a recovery or a splash, and taken off for finding a bonus landmark. */
const RECOVERY_TIME = 5;
const FIND_TIME = 15;
// Collision uses the real oriented car hull (five 0.94 m discs along the 4.36 m body — see world.resolveCarBuildingCollision).
const MAX_OFFROAD = 14.5;
const MAX_REVERSE = 11.5;
/** Longest slice of time the physics may take in one go, and the most real time one frame may catch up on. */
const MAX_STEP = 1 / 40;
const MAX_CATCH_UP = 0.25;

interface Handling { accel: number; top: number; brake: number; grip: number; slide: number; steer: number; offroad: number; weather: number }
/** Multipliers on the standard car. `slide` is grip under the handbrake; `weather` scales how much grip bad weather takes. */
const HANDLING: Record<Setup, Handling> = {
  touring: { accel: 1, top: 1, brake: 1, grip: 1, slide: 1, steer: 1, offroad: 1, weather: 1 },
  sport: { accel: 1.16, top: 1.08, brake: 1.15, grip: 0.9, slide: 0.95, steer: 1.03, offroad: 0.9, weather: 1.15 },
  drift: { accel: 1.06, top: 0.94, brake: 1, grip: 0.62, slide: 0.72, steer: 1.18, offroad: 0.95, weather: 1 },
  rally: { accel: 1.02, top: 0.92, brake: 1.05, grip: 0.96, slide: 0.95, steer: 1.05, offroad: 1.5, weather: 0.4 },
};

/** Impacts softer than this (m/s, about 9 km/h) are parking nudges: no style penalty. */
const CRASH_IMPACT = 2.4;
/** Style lost for a manual recovery or a splash. */
const RECOVERY_PENALTY = 250;

export class Game {
  readonly canvas: HTMLCanvasElement;
  readonly meta: CityMeta;
  readonly world: CityWorld;
  readonly audio: AudioEngine;
  readonly traffic: TrafficSystem;
  private readonly callbacks: GameCallbacks;
  private renderer: Renderer;

  weather: WeatherNow;
  /** Shared with the menus, so changes made while paused apply at once. */
  readonly settings: Settings;
  private body: BodyStyle;
  phase: Phase = 'countdown';
  paused = false;
  finishing = false;
  timeSec = 0;
  distanceM = 0;
  topSpeedKmh = 0;
  driftM = 0;
  resets = 0;
  targetIndex = 0;
  missions: GameLandmark[];
  legPause = 0; // short celebration delay before advancing target
  finishT = 0;
  countdownT = 2.6;
  goT = 0;
  splashT = 0;
  shake = 0;
  readonly par: Par;
  found = 0;
  deliveryFlash = 0;
  celebrateT = 0;
  edgeWarnT = 0;
  offRoute = false;
  driftIntensity = 0;
  driftActive = false;
  throttleVisual = 0;
  brakeVisual = 0;

  cameraMode: CameraMode = 'chase';
  /** Height of the road under the car above the surrounding land, and its gradient along the car. */
  lift = 0;
  slope = 0;
  /** How far kerbs raise the body, and how they tilt it nose-up and right-side-up, in metres and radians. */
  ride = 0; ridePitch = 0; rideRoll = 0;
  private wheelH = [0, 0, 0, 0];
  private axleH = [0, 0];
  private kerbT = 0;
  styleScore = 0;
  styleMult = 1;
  flowChain = 0;
  flowT = 0;
  popups: ScorePopup[] = [];
  private driftChainT = 0;
  private crashCooldown = 0;

  car: CarState;
  route: Route | null = null;
  progress: RouteProgress = { segIndex: 0, sAlong: 0, distToRoute: 0 };
  roadInfo: NearestRoad = { dist: 18, onRoad: false, road: null, name: '' };
  lastSafe = { x: 0, y: 0, heading: 0 };

  skids: SkidMark[] = [];
  smoke: SmokePuff[] = [];
  sparks: Spark[] = [];

  private keys = new Set<string>();
  private virtual = { throttle: false, brake: false, left: false, right: false, handbrake: false };
  private steerTarget = 0;
  private padHorn = false;
  private steer = 0;
  private routeCooldown = 0;
  private offRouteTimer = 0;
  private lastSafeTimer = 0;
  private hudTimer = 0;
  private ambTimer = 0;
  private hornTimer = 0;
  /** The weather object the audio engine was last told about (it only needs telling again when it changes). */
  private lastAudioWeather: WeatherNow | null = null;
  /** Ambient cars whose pass-by has already been voiced (reset once they are out of earshot). */
  private readonly heardPasses = new Set<unknown>();
  private lastCountdownLabel: string | null = null;
  private lastTime = 0;
  private raf = 0;
  private destroyed = false;
  private smokeAccum = 0;
  private finishedEmitted = false;
  /** True until the pedals held on arrival are let go, so they do not skip the picture. */
  private poseHeld = false;
  private edgeToastArmed = true;
  private splashResetScheduled = false;

  constructor(
    canvas: HTMLCanvasElement,
    minimap: HTMLCanvasElement | null,
    meta: CityMeta,
    world: CityWorld,
    weather: WeatherNow,
    audio: AudioEngine,
    settings: Settings,
    callbacks: GameCallbacks,
  ) {
    this.canvas = canvas;
    this.meta = meta;
    this.world = world;
    this.weather = weather;
    this.audio = audio;
    this.settings = settings;
    this.body = settings.car.body;
    world.setPlayerHull(BODY_SPECS[this.body].half);
    this.callbacks = callbacks;
    this.missions = world.missions;
    this.par = parFor(world);
    this.car = {
      x: world.spawnX,
      y: world.spawnY,
      heading: world.spawnHeading,
      vx: 0,
      vy: 0,
      steer: 0,
      steerAngle: 0,
      vf: 0,
      vr: 0,
    };
    // Safety: if the spawn point clips a building, nudge the full oriented hull free
    const fixed = world.resolveCarBuildingCollision(this.car.x, this.car.y, this.car.heading);
    if (fixed.hit) { this.car.x = fixed.x; this.car.y = fixed.y; }
    this.lastSafe = { x: this.car.x, y: this.car.y, heading: this.car.heading };
    this.roadInfo = world.nearestRoad(this.car.x, this.car.y);
    this.recalcRoute(world.spawnNode);
    // Face along the first leg of the route so the player never has to guess which way to pull out.
    if (this.route && this.route.nodes.length >= 2) {
      const n1 = this.route.nodes[1];
      const dx = world.nodeX[n1] - this.car.x, dy = world.nodeY[n1] - this.car.y;
      if (Math.hypot(dx, dy) > 1.5) {
        this.car.heading = Math.atan2(dy, dx);
        this.lastSafe = { x: this.car.x, y: this.car.y, heading: this.car.heading };
      }
    }
    this.traffic = new TrafficSystem(world, meta);
    this.traffic.playerHL = BODY_SPECS[this.body].half;
    this.renderer = new Renderer(canvas, minimap, this);
    // Ambient traffic obeys the city's traffic signals once the street furniture exists.
    this.traffic.signalQuery = (x, z, heading, range) => this.renderer.signalState(x, z, heading, range);
    this.syncWeatherAudio();
    // The previous session's Game may have left the scene paused (startCity() pauses the old game *after* it
    // un-pauses the audio), which would keep this drive silent: world bus faded out and updateEngine() a no-op.
    this.audio.setPaused(false);
    this.emitHud(true);
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  /** Build every GPU pipeline while the loading card is still up. Resolves once the first full frame has been drawn. */
  async prepare(): Promise<void> {
    try {
      await this.renderer.compileAll();
      if (!this.destroyed) this.renderer.render(0);
    } catch { /* non-fatal: the frame loop compiles whatever is missing */ }
  }

  start() {
    this.lastTime = performance.now();
    this.lastCountdownLabel = '3';
    this.callbacks.onCountdown('3');
    this.audio.beep(false);
    const tick = (now: number) => {
      if (this.destroyed) return;
      this.raf = requestAnimationFrame(tick);
      const rawDt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      // A slow machine takes several short steps per frame, so the mission clock and the car keep real time.
      const frame = clamp(rawDt, 0, MAX_CATCH_UP);
      const steps = Math.max(1, Math.ceil(frame / MAX_STEP));
      for (let i = 0; i < steps && !this.paused; i++) this.update(frame / steps);
      this.renderer.render(frame);
    };
    this.raf = requestAnimationFrame(tick);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.audio.stopEngine();
    this.renderer.destroy();
  }

  setPaused(p: boolean) {
    if (this.phase === 'finished') return;
    this.paused = p;
    if (p) this.keys.clear();
    this.audio.setPaused(p);
    if (!p) this.lastTime = performance.now();
  }

  /** Apply a changed body to the collision hull (the renderer rebuilds the model by itself). */
  syncBody() {
    if (this.body === this.settings.car.body) return;
    this.body = this.settings.car.body;
    const { half } = BODY_SPECS[this.body];
    this.world.setPlayerHull(half);
    this.traffic.playerHL = half;
    // A longer body can now reach into a wall it was parked against.
    const free = this.world.resolveCarBuildingCollision(this.car.x, this.car.y, this.car.heading);
    if (free.hit) { this.car.x = free.x; this.car.y = free.y; }
  }

  /** Move the picture this many pixels to the left, so a docked panel does not cover the car. */
  setViewShift(px: number) {
    this.renderer.viewShift = px;
  }

  sky(): Exclude<SkyMode, 'live'> {
    const mode = this.settings.weather.sky;
    return mode === 'live' ? (this.weather.isDay ? 'day' : 'night') : mode;
  }

  soundHorn() {
    if (this.paused || this.phase === 'finished') return;
    this.audio.playerHorn(this.settings.sound.horn);
  }

  cycleCamera() {
    const order: CameraMode[] = ['chase', 'hood', 'street', 'drone'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.cameraMode = next;
    this.audio.click();
    this.callbacks.onCamera?.(next);
  }

  setVirtualControl(name: 'throttle' | 'brake' | 'left' | 'right' | 'handbrake', down: boolean) {
    this.virtual[name] = down;
  }

  /** Daylight for the city: street lamps and windows take over at dusk. */
  isEffectiveDay(): boolean {
    const sky = this.sky();
    return sky !== 'night' && sky !== 'dusk';
  }

  currentTarget(): GameLandmark | null {
    return this.missions[this.targetIndex] ?? null;
  }

  /* ------------------------------- Input ------------------------------- */

  private onKeyDown = (e: KeyboardEvent) => {
    const tgt = e.target as HTMLElement | null;
    if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA')) return;
    if (this.paused) return;
    const code = e.code;
    const keys = this.settings.drive.keys;
    if (code.startsWith('Arrow') || code === 'Space' || (!e.ctrlKey && !e.metaKey && Object.values(keys).includes(code))) e.preventDefault();
    if (e.repeat) return;
    if (code === keys.camera) { this.cycleCamera(); return; }
    this.keys.add(code);
    if (code === keys.recover) this.resetCar();
    if (code === keys.horn) this.soundHorn();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onBlur = () => {
    this.keys.clear();
  };

  private readInput(dt: number): InputState & { handbrake: boolean } {
    const bound = this.settings.drive.keys;
    const held = (a: Action, arrow = '') => this.keys.has(bound[a]) || (arrow !== '' && this.keys.has(arrow));
    let throttle = held('throttle', 'ArrowUp') || this.virtual.throttle ? 1 : 0;
    let brake = held('brake', 'ArrowDown') || this.virtual.brake ? 1 : 0;
    let steer = (held('right', 'ArrowRight') || this.virtual.right ? 1 : 0) - (held('left', 'ArrowLeft') || this.virtual.left ? 1 : 0);
    let handbrake = held('handbrake') || this.virtual.handbrake;

    // Gamepad (standard mapping)
    try {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (const pad of pads) {
        if (!pad || !pad.connected) continue;
        const ax = pad.axes[0] ?? 0;
        if (Math.abs(ax) > 0.14) steer = clamp(steer + ax, -1, 1);
        const rt = pad.buttons[7]?.value ?? 0;
        const lt = pad.buttons[6]?.value ?? 0;
        if (rt > 0.08) throttle = Math.max(throttle, rt);
        if (lt > 0.08) brake = Math.max(brake, lt);
        if (pad.buttons[0]?.pressed || pad.buttons[1]?.pressed) handbrake = true;
        const horn = Boolean(pad.buttons[2]?.pressed);
        if (horn && !this.padHorn) this.soundHorn();
        this.padHorn = horn;
        break;
      }
    } catch {
      /* ignore */
    }

    if (this.legPause > 0) {
      // Posing for the picture: roll to a stop, and let an impatient driver carry on.
      if ((throttle > 0.3 || brake > 0.3) && !this.poseHeld && this.legPause < SHOT_TIME - SHOT_MIN) this.legPause = 0.001;
      if (throttle < 0.1 && brake < 0.1) this.poseHeld = false;
      throttle = 0; brake = this.car.vf > 0.9 ? 1 : 0; handbrake = false;
    }
    if (this.finishing) { throttle = 0; brake = this.car.vf > 0.9 ? 0.7 : 0; steer = 0; handbrake = false; }
    this.steerTarget = steer;
    const rate = Math.abs(steer) > 0.05 ? 7.5 : 10.5;
    this.steer += (steer - this.steer) * damp(rate, dt);
    if (Math.abs(this.steer) < 0.002) this.steer = 0;
    return { throttle, brake, steer: this.steer, handbrake };
  }

  /* ------------------------------- Update ------------------------------- */

  private update(dt: number) {
    this.deliveryFlash = Math.max(0, this.deliveryFlash - dt);
    this.shake = Math.max(0, this.shake - dt * 26);
    this.edgeWarnT = Math.max(0, this.edgeWarnT - dt);
    if (this.edgeWarnT === 0) this.edgeToastArmed = true;
    this.routeCooldown = Math.max(0, this.routeCooldown - dt);
    this.crashCooldown = Math.max(0, this.crashCooldown - dt);
    this.updatePopups(dt);
    if (this.flowT > 0 && this.phase === 'driving' && !this.paused) {
      this.flowT -= dt;
      if (this.flowT <= 0) {
        this.flowT = 0;
        this.flowChain = 0;
        this.styleMult = 1;
        this.driftChainT = 0;
      }
    }

    // Particles
    this.updateParticles(dt);

    if (this.phase === 'countdown') {
      this.countdownT -= dt;
      const label = this.countdownT > 1.9 ? '3' : this.countdownT > 1.2 ? '2' : this.countdownT > 0.5 ? '1' : 'GO!';
      if (label !== this.lastCountdownLabel) {
        this.lastCountdownLabel = label;
        this.callbacks.onCountdown(label);
        this.audio.beep(label === 'GO!');
      }
      if (this.countdownT <= 0.5) {
        this.phase = 'driving';
        this.goT = 0.95;
        this.timeSec = 0;
      }
      this.hudTimer -= dt;
      if (this.hudTimer <= 0) { this.emitHud(true); this.hudTimer = 0.085; }
      return;
    }

    if (this.phase === 'finished') {
      this.celebrateT += dt;
      this.emitHud();
      return;
    }

    // go banner timer
    if (this.goT > 0) {
      this.goT -= dt;
      if (this.goT <= 0) this.callbacks.onCountdown(null);
    }

    if (this.splashT > 0) {
      this.splashT -= dt;
      if (this.splashT <= 0 && this.splashResetScheduled) {
        this.splashResetScheduled = false;
        this.respawnAtSafe();
      }
      this.emitHud();
      this.audio.updateEngine(0, 0, false, 0, false, false);
      return;
    }

    const input = this.readInput(dt);
    this.throttleVisual = input.throttle;
    this.brakeVisual = input.brake;

    if (!this.finishing && this.legPause <= 0) this.timeSec += dt;

    // Ambient traffic follows the real street graph while we drive.
    if (!this.finishing && this.phase === 'driving') {
      this.traffic.update(dt, this.car);
    }

    // Handle delivery pause timer
    if (this.legPause > 0) {
      this.legPause -= dt;
      if (this.legPause <= 0) {
        this.legPause = 0;
        this.advanceTarget();
      }
    }

    if (this.finishing) {
      this.finishT -= dt;
      if (this.finishT <= 0 && !this.finishedEmitted) {
        this.finishedEmitted = true;
        this.phase = 'finished';
        this.celebrateT = 0;
        this.audio.stopEngine();
        this.audio.fanfare();
        this.callbacks.onFinish(this.summary());
        this.emitHud(true);
        return;
      }
    }

    this.stepPhysics(dt, input);

    // Route / mission logic
    if (!this.finishing) {
      this.updateNavigation(dt);
      if (this.legPause <= 0) { this.checkArrival(); this.checkFinds(); }
    }

    // Audio
    const active = this.phase === 'driving' && !this.finishing && !this.paused;
    this.audio.updateEngine(this.car.vf, input.throttle, input.brake > 0.05, this.driftIntensity * 5, !this.roadInfo.onRoad, active);
    this.ambTimer -= dt;
    if (this.ambTimer <= 0) {
      this.ambTimer = 0.25;
      const w = this.weather;
      // Weather can change mid-drive from the pause menu.
      if (w !== this.lastAudioWeather) this.syncWeatherAudio();
      this.audio.setAmbience({ city: 1, rain: 0, wind: Math.min(1, w.windKmh / 60), night: !this.isEffectiveDay(), indoor: this.cameraMode === 'hood' });
    }
    if (active) {
      // A driver stuck behind the player's car leans on the horn.
      this.hornTimer -= dt;
      if (this.hornTimer <= 0) {
        let worst: { blocked: number; x: number; y: number; variant: number } | null = null;
        for (const t of this.traffic.cars) if (t.blocked > 1.6 && (!worst || t.blocked > worst.blocked)) worst = t;
        if (worst) {
          this.audio.horn(Math.hypot(worst.x - this.car.x, worst.y - this.car.y), worst.variant === 5 ? 'bus' : worst.variant === 6 ? 'truck' : 'car', 0);
          this.hornTimer = 2.5 + Math.random() * 3;
        }
      }
      const sh = Math.sin(this.car.heading), ch = Math.cos(this.car.heading);
      for (const t of this.traffic.cars) {
        const dx = t.x - this.car.x, dy = t.y - this.car.y;
        const d = Math.hypot(dx, dy);
        if (d > 34) { this.heardPasses.delete(t); continue; }
        if (d < 26 && !this.heardPasses.has(t)) {
          const rel = Math.hypot(t.vx - this.car.vx, t.vy - this.car.vy);
          if (rel >= 1.5) {
            const right = -sh * dx + ch * dy; // metres to the right of the player's heading
            this.audio.trafficPass(Math.max(1.5, Math.abs(right)), rel, t.variant === 5 || t.variant === 6, Math.max(-1, Math.min(1, right / 6)));
            this.heardPasses.add(t);
          }
        }
      }
    }

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) { this.emitHud(true); this.hudTimer = 0.085; }
  }

  private syncWeatherAudio() {
    const w = this.weather;
    this.lastAudioWeather = w;
    const rain = { thunder: 1, rain: 0.8, drizzle: 0.4 }[w.condition as string] ?? 0;
    // A breeze goes with wet weather, but the player's own wind setting is taken literally.
    const breeze = w.source === 'custom' ? 0 : { thunder: 0.82, rain: 0.59, drizzle: 0.3, snow: 0.3 }[w.condition as string] ?? 0.1;
    this.audio.setWeather({ rain: Math.min(1, rain * (0.6 + 0.8 * w.intensity)), wind: breeze, thunder: w.condition === 'thunder' });
  }

  private stepPhysics(dt: number, input: InputState & { handbrake: boolean }) {
    const car = this.car;
    const tune = HANDLING[this.settings.car.setup];
    const model = GARAGE[this.body];
    const maxFwd = model.speed * tune.top, maxOffroad = MAX_OFFROAD * tune.offroad;

    // Steering geometry
    const speedAbs = Math.abs(car.vf);
    const onRoad = this.roadInfo.onRoad;
    let maxSteer = (0.54 * tune.steer) / (1 + Math.pow(speedAbs / 15.5, 1.45));
    if (!onRoad) maxSteer *= 0.86;
    car.steerAngle = input.steer * maxSteer;

    // Yaw from front-wheel bicycle model
    const yawRate = (car.vf / model.wheelbase) * Math.tan(car.steerAngle);
    const yawDelta = yawRate * dt;

    // Decompose world velocity into car frame (current heading)
    const fx = Math.cos(car.heading), fy = Math.sin(car.heading);
    const rx = -fy, ry = fx;
    let vf = car.vx * fx + car.vy * fy;
    let vr = car.vx * rx + car.vy * ry;

    // Longitudinal forces
    let aLong = 0;
    const sgn = Math.sign(vf);
    const absV = Math.abs(vf);
    const isReverse = vf < -0.4;

    if (input.throttle > 0.01) {
      if (vf < -0.6) {
        aLong += model.braking * tune.brake * input.throttle; // braking out of reverse
      } else {
        const ratio = clamp(vf / maxFwd, 0, 1.05);
        const power = 1 - 0.68 * ratio * ratio;
        aLong += model.acceleration * tune.accel * input.throttle * power * (onRoad ? 1 : Math.min(1, 0.68 * tune.offroad));
      }
    }
    if (input.brake > 0.01) {
      if (vf > 0.5) {
        aLong -= model.braking * tune.brake * input.brake;
      } else if (vf > -MAX_REVERSE) {
        aLong -= 6.8 * input.brake * (1 - 0.45 * clamp(-vf / MAX_REVERSE, 0, 1));
      }
    }

    // Handbrake: locks rear wheels, lightly slows and drops lateral grip
    const hb = input.handbrake && absV > 0.1;
    if (hb) aLong -= sgn * 6.2;

    // Passive drag & rolling resistance
    if (input.throttle > 0.01 || input.brake > 0.01) {
      aLong -= sgn * Math.min(absV / Math.max(dt, 1e-4), 0.22 + 0.03 * absV + 0.0012 * absV * absV);
    } else {
      const coastDecel = 0.85 + 0.045 * absV + 0.0012 * absV * absV;
      aLong -= sgn * Math.min(absV / Math.max(dt, 1e-4), coastDecel);
    }

    // Climbing a bridge costs speed, rolling down the far side gives it back.
    if (this.lift > 0.05) {
      const ahead = this.world.deckAt(car.x + fx * 3, car.y + fy * 3, this.lift), behind = this.world.deckAt(car.x - fx * 3, car.y - fy * 3, this.lift);
      this.slope += (clamp((ahead - behind) / 6, -0.12, 0.12) - this.slope) * Math.min(1, dt * 8);
      if (absV > 0.3 || input.throttle > 0.01) aLong -= 9.81 * this.slope;
    } else this.slope *= Math.exp(-6 * dt);

    // Off-road penalty
    if (!onRoad) {
      aLong -= sgn * Math.min(absV / Math.max(dt, 1e-4), 1.4 + 0.035 * absV);
      if (absV > maxOffroad) aLong -= sgn * (absV - maxOffroad) * 3.2;
    }

    vf += aLong * dt;

    // Stop tiny creep when neither pedal is pressed
    if (Math.abs(vf) < 0.16 && input.throttle < 0.02 && input.brake < 0.02) vf = 0;
    if (vf > maxFwd) vf = maxFwd + (vf - maxFwd) * 0.2;
    if (vf < -MAX_REVERSE) vf = Math.max(-MAX_REVERSE, vf + 20 * dt);

    // Lateral grip
    const gripBase = 1 - (1 - weatherGrip(this.weather)) * tune.weather;
    let gripRate = 9.2 * tune.grip * gripBase * (onRoad ? 1 : Math.min(0.95, 0.7 * tune.offroad));
    if (hb) gripRate = (1.55 * gripBase + 0.35) * tune.slide;
    // Slight grip loss at very high speed
    gripRate *= 1 - 0.18 * clamp(absV / maxFwd, 0, 1);
    vr *= Math.exp(-gripRate * dt);

    // Recompose velocity in world with old heading, then rotate the car body
    car.vx = fx * vf + rx * vr;
    car.vy = fy * vf + ry * vr;
    car.heading += yawDelta;
    car.steer = input.steer;

    // Move in short substeps and resolve the oriented car hull against building footprints. Substepping
    // stops fast cars tunnelling through a thin corner and keeps glancing hits smooth.
    const totalDx = car.vx * dt, totalDy = car.vy * dt;
    const travel = Math.hypot(totalDx, totalDy);
    const subSteps = Math.max(1, Math.min(8, Math.ceil(travel / 0.34)));
    const stepDx = totalDx / subSteps, stepDy = totalDy / subSteps;
    let nx = car.x, ny = car.y;
    let wallImpact = 0, wallNx = 0, wallNy = 0;
    for (let s = 0; s < subSteps; s++) {
      const tx = nx + stepDx, ty = ny + stepDy;
      const res = this.world.resolveCarBuildingCollision(tx, ty, car.heading);
      const resP = this.world.resolveParkedCollision(res.x, res.y, car.heading);
      const resS = this.world.resolveSolidCollision(resP.x, resP.y, car.heading, car.vx, car.vy);
      if (resS.snapped) {
        const v = Math.hypot(car.vx, car.vy);
        car.vx *= 0.8; car.vy *= 0.8;
        this.shake = Math.min(13, this.shake + v * 0.4);
        this.audio.crash(Math.min(0.7, v / 22));
        this.spawnSparks(resS.snapped.x, resS.snapped.y, 7);
        this.crashPenalty(Math.max(CRASH_IMPACT, v * 0.4));
      }
      if (!res.hit && !resP.hit && !resS.hit) { nx = tx; ny = ty; continue; }
      nx = resS.x; ny = resS.y;
      if (resS.hit) {
        const vn = car.vx * resS.nx + car.vy * resS.ny;
        if (vn < 0) {
          if (-vn > wallImpact) { wallImpact = -vn; wallNx = resS.nx; wallNy = resS.ny; }
          car.vx -= vn * resS.nx * 1.12; car.vy -= vn * resS.ny * 1.12;
          car.vx *= 0.88; car.vy *= 0.88;
        }
      }
      if (res.hit) {
        const vn = car.vx * res.nx + car.vy * res.ny;
        if (vn < 0) {
          const impact = -vn;
          if (impact > wallImpact) { wallImpact = impact; wallNx = res.nx; wallNy = res.ny; }
          car.vx -= vn * res.nx * 1.1;
          car.vy -= vn * res.ny * 1.1;
          car.vx *= 0.9; car.vy *= 0.9;
        }
      }
      if (resP.hit) {
        const vn = car.vx * resP.nx + car.vy * resP.ny;
        if (vn < 0) {
          const impact = -vn;
          if (impact > wallImpact) { wallImpact = impact; wallNx = resP.nx; wallNy = resP.ny; }
          car.vx -= vn * resP.nx * 1.12;
          car.vy -= vn * resP.ny * 1.12;
          car.vx *= 0.88; car.vy *= 0.88;
        }
      }
    }
    if (wallImpact > 2.4) {
      this.shake = Math.min(13, this.shake + wallImpact * 0.85);
      this.audio.crash(wallImpact / 14);
      this.spawnSparks(nx - wallNx * 1.35, ny - wallNy * 1.35, Math.min(9, Math.round(wallImpact * 0.6)));
      this.crashPenalty(wallImpact);
    }
    const rail = this.world.parapet(nx, ny, this.lift, 1.05);
    if (rail) {
      nx = rail.x; ny = rail.y;
      const vn = car.vx * rail.nx + car.vy * rail.ny;
      if (vn < 0) {
        car.vx -= vn * rail.nx * 1.15; car.vy -= vn * rail.ny * 1.15;
        if (-vn > 2.4) { this.shake = Math.min(13, this.shake - vn * 0.8); this.audio.crash(-vn / 14); this.spawnSparks(nx, ny, 6); this.crashPenalty(-vn); }
      }
    }
    car.x = nx; car.y = ny;
    this.lift = this.world.deckAt(car.x, car.y, this.lift);
    this.rideKerbs(dt);

    // Traffic collisions (the traffic system also yields/slows near us, so most bumps are gentle)
    const trafficHits = this.traffic.collidePlayer(car);
    if (trafficHits.length) {
      let worst: typeof trafficHits[number] | null = null;
      for (const h of trafficHits) if (!worst || h.impact > worst.impact) worst = h;
      if (worst && worst.impact > 1.2) {
        this.shake = Math.min(13, this.shake + worst.impact * 0.8);
        this.audio.crash(worst.impact / 14);
        this.spawnSparks(worst.x, worst.y, Math.min(8, Math.round(worst.impact * 0.55)));
        this.crashPenalty(worst.impact);
      }
    }

    // Refresh car-frame components for HUD/effects
    const fx2 = Math.cos(car.heading), fy2 = Math.sin(car.heading);
    const rx2 = -fy2, ry2 = fx2;
    car.vf = car.vx * fx2 + car.vy * fy2;
    car.vr = car.vx * rx2 + car.vy * ry2;

    // Surface query (used next frame + effects)
    this.roadInfo = this.world.nearestRoad(car.x, car.y, 20);
    if (!this.roadInfo.onRoad && this.world.isLot(car.x, car.y)) this.roadInfo = { ...this.roadInfo, dist: 0, onRoad: true, name: 'Parking lot' };

    // Drift detection & marks
    const slip = Math.abs(car.vr);
    const speed = Math.abs(car.vf);
    const drifting = speed > 4.5 && (slip > 2.3 || (hb && speed > 5.5));
    this.driftIntensity = drifting ? clamp((slip - 1.5) / 7) : Math.max(0, this.driftIntensity - dt * 4);
    this.driftActive = drifting;
    if (drifting) {
      this.driftM += speed * dt;
      this.smokeAccum += dt * (0.6 + Math.min(1.5, slip / 4));
      // add skid marks at rear wheels
      const cos = Math.cos(car.heading), sin = Math.sin(car.heading);
      const rearX = car.x - cos * 1.28, rearY = car.y - sin * 1.28;
      const sideX = -sin * 0.78, sideY = cos * 0.78;
      for (const s of [-1, 1]) {
        const wx = rearX + sideX * s, wy = rearY + sideY * s;
        const last = this.lastSkid[s === -1 ? 0 : 1];
        if (last && Math.hypot(wx - last.x, wy - last.y) > 0.25) {
          this.skids.push({ x1: last.x, y1: last.y, x2: wx, y2: wy, life: 7, maxLife: 7 });
          last.x = wx; last.y = wy;
        } else if (!last) {
          this.lastSkid[s === -1 ? 0 : 1] = { x: wx, y: wy };
        }
      }
      if (this.skids.length > 300) this.skids.splice(0, this.skids.length - 300);

      // Style chain: hold a drift for a beat and the flow multiplier climbs.
      this.driftChainT += dt;
      if (this.driftChainT >= 1.1) {
        this.driftChainT = 0;
        const base = Math.round(55 + speed * 4);
        this.awardStyle('DRIFT', base, car.x - Math.cos(car.heading) * 2.2, car.y - Math.sin(car.heading) * 2.2, '#ffd16a');
      }
    } else {
      this.lastSkid[0] = null; this.lastSkid[1] = null;
      this.driftChainT = Math.max(0, this.driftChainT - dt * 0.7);
    }

    // Track safe respawn point
    this.lastSafeTimer -= dt;
    if (this.roadInfo.onRoad && speed > 1.5 && this.lastSafeTimer <= 0) {
      this.lastSafe = { x: car.x, y: car.y, heading: car.heading };
      this.lastSafeTimer = 0.35;
    }

    // Water hazard
    if (this.world.isWaterAt(car.x, car.y)) {
      this.triggerSplash();
      return;
    }

    // Stats
    const dist = Math.hypot(car.vx, car.vy) * dt;
    this.distanceM += dist;
    const kmh = Math.abs(car.vf) * 3.6;
    if (kmh > this.topSpeedKmh) this.topSpeedKmh = kmh;

    // Near-miss style bonuses for threading past ambient traffic.
    if (this.phase === 'driving' && !this.finishing) {
      // The faster and tighter the pass, the more it is worth.
      for (const m of this.traffic.detectNearMisses(car)) {
        const base = Math.round(40 + m.closing * 5 + (1 - m.gap) * 70);
        this.awardStyle('NEAR MISS', base, (car.x + m.car.x) * 0.5, (car.y + m.car.y) * 0.5, '#8fe3d0');
        this.audio.whoosh();
      }
    }

    // Continuous smoke while drifting
    if (drifting && this.smokeAccum > 0.035) {
      this.smokeAccum = 0;
      const rxw = -Math.sin(car.heading), ryw = Math.cos(car.heading);
      for (const s of [-1, 1]) {
        this.smoke.push({
          x: car.x - Math.cos(car.heading) * 1.35 + rxw * s * 0.8,
          y: car.y - Math.sin(car.heading) * 1.35 + ryw * s * 0.8,
          vx: rxw * s * 1.8 + (Math.random() - 0.5) * 1.2,
          vy: ryw * s * 1.8 + (Math.random() - 0.5) * 1.2,
          life: 0, maxLife: 0.7 + Math.random() * 0.5, size: 0.8 + Math.random() * 0.7,
        });
      }
      if (this.smoke.length > 90) this.smoke.splice(0, this.smoke.length - 90);
    }
  }

  private lastSkid: ({ x: number; y: number } | null)[] = [null, null];

  /* ----------------------------- Style / flow ----------------------------- */

  addPopup(text: string, x: number, y: number, color = '#ffe3c2') {
    this.popups.push({ x, y, text, color, life: 1.5, maxLife: 1.5 });
    if (this.popups.length > 14) this.popups.splice(0, this.popups.length - 14);
  }

  private updatePopups(dt: number) {
    for (let i = this.popups.length - 1; i >= 0; i--) {
      this.popups[i].life -= dt;
      if (this.popups[i].life <= 0) this.popups.splice(i, 1);
    }
  }

  /** Wheels climb kerbs one axle at a time: the body tilts, thumps and loses a little speed. */
  private rideKerbs(dt: number): void {
    const car = this.car, c = Math.cos(car.heading), s = Math.sin(car.heading), speed = Math.hypot(car.vx, car.vy);
    const target = [[1.32, -0.74], [1.32, 0.74], [-1.3, -0.74], [-1.3, 0.74]].map(([f, r]) =>
      this.lift > 0.05 ? 0 : this.world.kerbHeight(car.x + c * f - s * r, car.y + s * f + c * r));
    const k = Math.min(1, dt * 24), h = this.wheelH;
    for (let i = 0; i < 4; i++) h[i] += (target[i] - h[i]) * k;
    this.ride = (h[0] + h[1] + h[2] + h[3]) / 4;
    this.ridePitch = (h[0] + h[1] - h[2] - h[3]) / 2 / 2.62;
    this.rideRoll = (h[1] + h[3] - h[0] - h[2]) / 2 / 1.48;
    this.kerbT -= dt;
    for (const axle of [0, 1]) {
      const now = Math.max(target[axle * 2], target[axle * 2 + 1]), step = now - this.axleH[axle];
      this.axleH[axle] = now;
      if (Math.abs(step) < 0.05 || speed < 1.5 || this.kerbT > 0) continue;
      this.kerbT = 0.06;
      const up = step > 0 ? 1 : 0.45;
      this.shake = Math.min(13, this.shake + Math.min(4.5, speed * 0.24) * up);
      this.audio.crash(clamp(speed / 60, 0.08, 0.38) * up);
      if (step > 0) { const keep = 1 - Math.min(0.1, speed * 0.006); car.vx *= keep; car.vy *= keep; }
    }
  }

  /** Add an event to the flow chain: bumps the multiplier, then scores base × multiplier. */
  awardStyle(label: string, base: number, x: number, y: number, color: string) {
    this.flowChain = Math.min(999, this.flowChain + 1);
    this.flowT = 4.6;
    this.styleMult = 1 + Math.min(4, Math.floor(this.flowChain / 2));
    const pts = Math.round(base * this.styleMult);
    this.styleScore += pts;
    this.addPopup(`${label} +${pts}`, x, y, color);
  }

  /** Take style points away, never below zero. */
  private loseStyle(label: string, points: number) {
    const lost = Math.min(this.styleScore, points);
    if (lost > 0) this.addPopup(`${label} −${lost}`, this.car.x, this.car.y, '#ff9a82');
    this.styleScore -= lost;
  }

  /** Any real knock ends the flow chain and costs style in proportion to how hard it was. */
  private crashPenalty(impact: number) {
    if (impact < CRASH_IMPACT) return;
    this.breakFlow(false);
    if (this.crashCooldown > 0) return; // one accident, one penalty, however long the scrape
    this.crashCooldown = 0.9;
    this.loseStyle('CRASH', Math.round((60 + impact * 22) / 10) * 10);
  }

  /** Break the chain after a crash, splash or manual reset. */
  breakFlow(showPopup = true) {
    const had = this.flowChain > 0 || this.styleMult > 1;
    this.flowChain = 0;
    this.flowT = 0;
    this.styleMult = 1;
    this.driftChainT = 0;
    if (showPopup && had) this.addPopup('FLOW LOST', this.car.x, this.car.y, '#ff9a82');
  }

  private updateParticles(dt: number) {
    for (let i = this.skids.length - 1; i >= 0; i--) {
      this.skids[i].life -= dt;
      if (this.skids[i].life <= 0) this.skids.splice(i, 1);
    }
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const p = this.smoke[i];
      p.life += dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 0.95; p.vy *= 0.95;
      if (p.life >= p.maxLife) this.smoke.splice(i, 1);
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i];
      p.life -= dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 0.9; p.vy *= 0.9;
      if (p.life <= 0) this.sparks.splice(i, 1);
    }
  }

  private spawnSparks(x: number, y: number, count: number) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 3 + Math.random() * 9;
      this.sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.25 + Math.random() * 0.3, maxLife: 0.55 });
    }
  }

  /* ----------------------------- Navigation ----------------------------- */

  recalcRoute(fromNode?: number) {
    const target = this.currentTarget();
    if (!target) { this.route = null; return; }
    const from = fromNode ?? this.world.nearestReachableNode(this.car.x, this.car.y);
    this.route = this.world.findRoute(from, target.node) ?? this.world.findRoute(from, target.node, true);
    this.routeCooldown = 1.15;
    this.offRouteTimer = 0;
    if (this.route) {
      this.progress = this.world.routeProgress(this.car.x, this.car.y, this.route);
    } else {
      this.progress = { segIndex: 0, sAlong: 0, distToRoute: 999 };
    }
  }

  private updateNavigation(dt: number) {
    const target = this.currentTarget();
    if (!target) return;
    if (!this.route) {
      if (this.routeCooldown <= 0) this.recalcRoute();
      return;
    }
    this.progress = this.world.routeProgress(this.car.x, this.car.y, this.route);
    this.offRoute = this.progress.distToRoute > 23 && this.legPause <= 0;
    if (this.offRoute && this.routeCooldown <= 0) {
      this.offRouteTimer += dt;
      if (this.offRouteTimer > 0.5) {
        this.recalcRoute();
      }
    } else {
      this.offRouteTimer = Math.max(0, this.offRouteTimer - dt * 0.5);
    }
  }

  private checkArrival() {
    const target = this.currentTarget();
    if (!target || this.legPause > 0 || this.finishing) return;
    const d = Math.hypot(this.car.x - target.roadX, this.car.y - target.roadY);
    if (d <= ARRIVAL_RADIUS) {
      this.deliverCurrent(target);
    }
  }

  private deliverCurrent(target: GameLandmark) {
    this.legPause = SHOT_TIME;
    this.poseHeld = true;
    this.deliveryFlash = 1;
    this.audio.chime();
    this.awardStyle(this.world.errands ? 'PARCEL' : 'POSTCARD', 500, target.roadX, target.roadY, '#ffc08f');
    this.callbacks.onDelivered?.({ index: this.targetIndex, total: this.missions.length, target });
    // little celebratory shake on delivery (positive)
    this.shake = Math.min(4, this.shake + 1.5);
    this.emitHud(true);
  }

  /** The renderer hands over the picture it took while the camera held on the current stop. */
  pictureTaken(url: string) {
    this.callbacks.onPicture?.({ index: this.targetIndex, url });
  }

  /** Driving past a bonus landmark for the first time takes time off the clock. */
  private checkFinds() {
    this.findTimer = (this.findTimer + 1) % 12;
    if (this.findTimer) return;
    for (const f of this.renderer.bonusLandmarks()) {
      if (this.finds.has(f.id) || Math.hypot(f.x - this.car.x, f.y - this.car.y) > 70) continue;
      this.finds.add(f.id);
      this.found++;
      this.timeSec = Math.max(0, this.timeSec - FIND_TIME);
      this.audio.chime();
      this.awardStyle('LANDMARK FOUND', 300, this.car.x, this.car.y, '#ffd16a');
      this.callbacks.onToast({ eyebrow: `LANDMARK FOUND · −${FIND_TIME} s`, title: f.name, body: 'Not on your route, so it takes time off the clock.', tone: 'good' });
    }
  }
  private findTimer = 0;
  private readonly finds = new Set<string>();

  private advanceTarget() {
    const total = this.missions.length;
    this.targetIndex++;
    this.offRoute = false;
    this.offRouteTimer = 0;
    this.callbacks.onMissionAdvance({ index: this.targetIndex, total, done: this.targetIndex >= total });
    if (this.targetIndex >= total) {
      this.finishing = true;
      this.finishT = 1.65;
      this.celebrateT = 0.001;
      this.route = null;
      this.emitHud(true);
      return;
    }
    this.recalcRoute();
    this.emitHud(true);
  }

  private summary(): DriveSummary {
    return {
      cityId: this.meta.id,
      cityName: this.meta.name,
      timeSec: this.timeSec,
      distanceM: this.distanceM,
      topSpeedKmh: this.topSpeedKmh,
      driftM: this.driftM,
      resets: this.resets,
      styleScore: Math.round(this.styleScore),
      landmarks: this.missions.map((m) => ({ name: m.name, local: m.local })),
      medal: medalFor(this.par, this.timeSec),
      par: this.par,
      errands: this.world.errands,
      found: this.found,
    };
  }

  /* ----------------------------- Reset / hazards ----------------------------- */

  private triggerSplash() {
    if (this.splashT > 0 || this.splashResetScheduled) return;
    this.splashT = 1.15;
    this.splashResetScheduled = true;
    this.resets++;
    this.timeSec += RECOVERY_TIME;
    this.breakFlow(false);
    this.loseStyle('SPLASH', RECOVERY_PENALTY);
    this.car.vx = 0; this.car.vy = 0; this.car.vf = 0; this.car.vr = 0;
    this.audio.splash();
    this.shake = Math.max(this.shake, 5);
    this.callbacks.onToast({ eyebrow: 'SPLASH', title: 'Into the water!', body: `Back to the last dry stretch of road, ${RECOVERY_TIME} seconds poorer.`, tone: 'warn' });
  }

  private respawnAtSafe() {
    this.car.x = this.lastSafe.x;
    this.car.y = this.lastSafe.y;
    this.car.heading = this.lastSafe.heading;
    // The last dry spot may be half on the pavement and aimed at the water: line up in the lane instead.
    const f = this.world.roadFrame(this.car.x, this.car.y);
    if (f) {
      let along = Math.cos(this.car.heading) * f.dx + Math.sin(this.car.heading) * f.dy < 0 ? -1 : 1;
      // Overshot a stop at the end of a canal street? Then face the way the route goes, not the water again.
      this.recalcRoute();
      const ahead = this.route?.pts ?? [];
      for (let i = 0; i + 1 < ahead.length; i += 2) {
        const rx = ahead[i] - f.x, ry = ahead[i + 1] - f.y;
        if (Math.hypot(rx, ry) < 9) continue;
        const way = (rx * f.dx + ry * f.dy) / Math.hypot(rx, ry);
        if (Math.abs(way) > 0.5 && !f.road.oneway) along = way < 0 ? -1 : 1;
        break;
      }
      const off = f.road.oneway ? 0 : Math.min(1.8, f.road.width / 4) * (this.traffic.leftHanded ? -1 : 1) * along;
      this.car.x = f.x - f.dy * off;
      this.car.y = f.y + f.dx * off;
      this.car.heading = Math.atan2(f.dy * along, f.dx * along);
      this.lastSafe = { x: this.car.x, y: this.car.y, heading: this.car.heading };
    }
    this.lift = this.world.deckAt(this.car.x, this.car.y, this.lift); this.slope = 0;
    this.car.vx = 0; this.car.vy = 0; this.car.vf = 0; this.car.vr = 0; this.car.steer = 0; this.steer = 0;
    this.roadInfo = this.world.nearestRoad(this.car.x, this.car.y);
    this.recalcRoute();
    this.emitHud(true);
  }

  /** Manual reset (R key / touch button): hop to the nearest comfortable street in the drivable network. */
  resetCar() {
    if (this.phase !== 'driving' || this.finishing || this.splashT > 0 || this.legPause > 0) return;
    const node = this.world.recoveryNode(this.car.x, this.car.y, this.currentTarget()?.node ?? -1);
    if (node < 0) return;
    const nx = this.world.nodeX[node], ny = this.world.nodeY[node];
    // Prefer heading toward the current target if close, else align with previous heading via an adjacent road edge
    let heading = this.car.heading;
    const target = this.currentTarget();
    let bestScore = -Infinity;
    for (const e of this.world.adj[node]) {
      const ex = this.world.nodeX[e.to], ey = this.world.nodeY[e.to];
      const ang = Math.atan2(ey - ny, ex - nx);
      const align = Math.cos(angleDelta(this.car.heading, ang));
      let toward = 0;
      if (target) {
        const ta = Math.atan2(target.roadY - ny, target.roadX - nx);
        toward = Math.cos(angleDelta(ang, ta));
      }
      const score = align * 0.6 + toward * 0.8 - e.cls * 0.02;
      if (score > bestScore) { bestScore = score; heading = ang; }
    }
    this.car.x = nx; this.car.y = ny; this.car.heading = heading;
    this.car.vx = 0; this.car.vy = 0; this.car.vf = 0; this.car.vr = 0; this.car.steer = 0; this.steer = 0;
    this.steerTarget = 0;
    this.lastSafe = { x: nx, y: ny, heading };
    this.roadInfo = this.world.nearestRoad(nx, ny);
    this.resets++;
    this.timeSec += RECOVERY_TIME;
    this.breakFlow(false);
    this.loseStyle('RECOVERY', RECOVERY_PENALTY);
    this.recalcRoute();
    // Face along the first route segment, not merely "roughly towards" the landmark — dual carriageways and
    // curving old towns otherwise tempt the player (and autopilots) into an impossible U-turn.
    if (this.route && this.route.nodes.length >= 2) {
      const n1 = this.route.nodes[1];
      const rdx = this.world.nodeX[n1] - nx, rdy = this.world.nodeY[n1] - ny;
      if (Math.hypot(rdx, rdy) > 1.5) {
        heading = Math.atan2(rdy, rdx);
        this.car.heading = heading;
        this.lastSafe = { x: nx, y: ny, heading };
      }
    }
    this.shake = 0;
    this.deliveryFlash = Math.max(this.deliveryFlash, 0.25);
    this.callbacks.onToast({ eyebrow: `RECOVERED · +${RECOVERY_TIME} s`, title: 'Back on the road', body: 'Repositioned onto the nearest street. Follow the coral line.', tone: 'info' });
    this.emitHud(true);
  }

  /* ------------------------------- HUD ------------------------------- */

  private computeInstruction(): HudState['instruction'] {
    const target = this.currentTarget();
    if (!target) return { type: 'arrive', distance: 0, text: 'Route complete' };
    if (this.finishing) return { type: 'arrive', distance: 0, text: this.world.errands ? 'All parcels delivered' : 'All postcards delivered' };
    if (this.legPause > 0) return { type: 'arrive', distance: 0, text: 'Delivered!' };
    if (!this.route) {
      return { type: 'straight', distance: Math.hypot(target.roadX - this.car.x, target.roadY - this.car.y), text: `Head for ${target.name}` };
    }
    const pts = this.route.pts;
    const n = pts.length / 2;
    const prog = this.progress;
    if (prog.distToRoute > 22) {
      return { type: 'rejoin', distance: prog.distToRoute, text: 'Rejoin the coral route' };
    }
    // prefix lengths
    const prefix = new Array<number>(n).fill(0);
    for (let i = 1; i < n; i++) prefix[i] = prefix[i - 1] + Math.hypot(pts[i * 2] - pts[(i - 1) * 2], pts[i * 2 + 1] - pts[(i - 1) * 2 + 1]);
    const total = prefix[n - 1];
    const s = clamp(prog.sAlong, 0, total);
    const remaining = total - s;
    const startSeg = Math.min(Math.max(prog.segIndex >> 1, 0), Math.max(0, n - 2));
    // The route leads off behind the car: say so, instead of naming a turn that is only reachable after turning round.
    if (this.phase === 'driving' && n >= 2 && this.car.vf > -1) {
      const along = Math.atan2(pts[(startSeg + 1) * 2 + 1] - pts[startSeg * 2 + 1], pts[(startSeg + 1) * 2] - pts[startSeg * 2]);
      if (Math.abs(angleDelta(this.car.heading, along)) > 2.2) return { type: 'uturn', distance: 0, text: 'Turn around when you can' };
    }
    // Start one node back, so a turn stays on screen until the car is through the junction.
    for (let i = Math.max(0, startSeg - 1); i + 2 < n; i++) {
      const inX = pts[(i + 1) * 2] - pts[i * 2], inY = pts[(i + 1) * 2 + 1] - pts[i * 2 + 1];
      const outX = pts[(i + 2) * 2] - pts[(i + 1) * 2], outY = pts[(i + 2) * 2 + 1] - pts[(i + 1) * 2 + 1];
      if (Math.hypot(inX, inY) < 0.05 || Math.hypot(outX, outY) < 0.05) continue;
      const cross = inX * outY - inY * outX;
      const dot = inX * outX + inY * outY;
      const ang = Math.atan2(cross, dot);
      const dToNode = prefix[i + 1] - s;
      if (Math.abs(ang) > 0.52 && dToNode > -9) {
        const type: 'left' | 'right' = ang > 0 ? 'right' : 'left';
        const road = this.world.edgeRoadName(this.route.nodes[i + 1], this.route.nodes[i + 2]);
        return {
          type, distance: Math.max(0, dToNode), road: road || undefined,
          text: road ? `Turn ${type} onto ${road}` : `Turn ${type} ahead`,
        };
      }
    }
    if (remaining < 28 || Math.hypot(this.car.x - target.roadX, this.car.y - target.roadY) < 24) {
      return { type: 'arrive', distance: remaining, text: `Arrive at ${target.name}` };
    }
    let road = '';
    if (startSeg + 1 < n) road = this.world.edgeRoadName(this.route.nodes[startSeg], this.route.nodes[startSeg + 1]);
    return {
      type: 'straight', distance: remaining, road: road || undefined,
      text: road ? `Continue on ${road}` : 'Continue straight',
    };
  }

  emitHud(force = false) {
    const target = this.currentTarget();
    const instruction = this.computeInstruction();
    let targetDist = 0;
    if (target) {
      if (this.legPause > 0 || this.finishing) targetDist = 0;
      else if (this.route) targetDist = Math.max(0, this.route.length - clamp(this.progress.sAlong, 0, this.route.length));
      else targetDist = Math.hypot(target.roadX - this.car.x, target.roadY - this.car.y);
    }
    const vf = this.car.vf;
    const kmh = Math.abs(vf) * 3.6;
    const gear: HudState['gear'] = vf < -0.4 ? 'R' : Math.abs(vf) < 0.2 && this.throttleVisual < 0.05 && this.brakeVisual < 0.05 ? 'N' : 'D';
    const hud: HudState = {
      speedKmh: Math.round(kmh),
      gear,
      roadName: this.roadInfo.onRoad && this.roadInfo.road ? this.roadInfo.road.name || 'Unnamed street' : 'Off-road',
      onRoad: this.roadInfo.onRoad,
      drift: this.driftActive,
      timeSec: this.timeSec,
      targetIndex: this.targetIndex,
      targetCount: this.missions.length,
      targetName: target?.name ?? '',
      targetSub: target?.local,
      targetDistM: targetDist,
      delivered: Math.min(this.missions.length, this.targetIndex + (this.legPause > 0 || this.finishing ? 1 : 0)),
      instruction,
      offRoute: this.offRoute,
      localTime: '',
      weather: this.weather,
      isDay: this.isEffectiveDay(),
      styleScore: Math.round(this.styleScore),
      styleMult: this.styleMult,
      flowActive: this.flowT > 0 && this.flowChain > 0,
      par: this.par,
    };
    void force;
    this.callbacks.onHud(hud);
  }

}
