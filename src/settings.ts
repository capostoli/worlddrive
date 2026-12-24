/**
 * Everything the player can customise: the car, the sound mix, the weather and the driving preferences.
 * One plain object, shared by reference with the running game, saved to localStorage and validated on load.
 */
import { GARAGE } from './game/garage';
import type { Condition } from './types';

export type SkyMode = 'live' | 'sunrise' | 'day' | 'golden' | 'dusk' | 'night';

/* ------------------------------------ Car ------------------------------------ */

export type GeneratedBody = 'crossover' | 'hatch' | 'saloon' | 'suv' | 'pickup' | 'van';
export type BodyStyle = GeneratedBody | 'f150' | 'modely' | 'rav4' | 'civic' | 'silverado' | 'wrangler' | 'corvette' | 'rogue';
export type PaintFinish = 'gloss' | 'metallic' | 'pearl' | 'satin' | 'matte' | 'chrome';
export type StripeStyle = 'none' | 'twin' | 'single' | 'offset' | 'rocker';
export type RimStyle = 'factory' | 'twin' | 'five' | 'multi' | 'aero' | 'steel';
export type WingStyle = 'none' | 'lip' | 'gt';
export type RackStyle = 'none' | 'rack' | 'box' | 'lights';
export type Stance = 'low' | 'standard' | 'raised';
export type LampColor = 'warm' | 'white' | 'ice' | 'yellow';
export type GlassTint = 'privacy' | 'smoke' | 'bronze' | 'blue' | 'green';
export type Setup = 'touring' | 'sport' | 'drift' | 'rally';

export interface CarSettings {
  body: BodyStyle;
  paint: string;
  roof: string;
  stripe: string;
  finish: PaintFinish;
  stripes: StripeStyle;
  rims: RimStyle;
  rimColor: string;
  caliper: string;
  glass: GlassTint;
  lamps: LampColor;
  /** Underglow colour, or '' for none. */
  glow: string;
  wing: WingStyle;
  rack: RackStyle;
  stance: Stance;
  plate: string;
  setup: Setup;
}

/* ----------------------------------- Sound ----------------------------------- */

export type MixChannel = 'engine' | 'road' | 'weather' | 'city' | 'effects' | 'ui';
export type EngineVoice = 'hatch' | 'v6' | 'v8' | 'v10' | 'twin' | 'electric';
export type HornStyle = 'classic' | 'compact' | 'deep' | 'air' | 'melody';
export type Pops = 'off' | 'normal' | 'wild';

export interface SoundSettings {
  /** 0..1 */
  master: number;
  /** Channel gains, 0..1.5 where 1 is the standard mix. */
  mix: Record<MixChannel, number>;
  voice: EngineVoice;
  pops: Pops;
  horn: HornStyle;
}

/* ---------------------------------- Weather ---------------------------------- */

export interface WeatherSettings {
  sky: SkyMode;
  /** false follows the live weather. */
  custom: boolean;
  condition: Condition;
  /** 0 = light, 0.5 = normal, 1 = extreme. */
  intensity: number;
  windKmh: number;
  tempC: number;
  /** 'real' lets rain and snow take grip away. */
  grip: 'real' | 'dry';
  lightning: boolean;
  /** The player has picked a time of day (or already had the daylight first drive). */
  skyChosen: boolean;
}

/* ---------------------------------- Driving ---------------------------------- */

export type Action = 'throttle' | 'brake' | 'left' | 'right' | 'handbrake' | 'camera' | 'recover' | 'horn' | 'mute' | 'pause';
export type QualitySetting = 'auto' | 'high' | 'medium' | 'low';

export interface DriveSettings {
  units: 'metric' | 'imperial';
  quality: QualitySetting;
  keys: Record<Action, string>;
  /** The on-screen key prompt stays up until every main control has been used once. */
  learned: boolean;
}

export interface Settings {
  car: CarSettings;
  sound: SoundSettings;
  weather: WeatherSettings;
  drive: DriveSettings;
}

/* ---------------------------------- Options ---------------------------------- */

export interface PaintPreset { name: string; paint: string; roof: string; stripe: string }

/** The first five keep the order of the original paint shop, so old saves map straight onto them. */
export const PAINT_PRESETS: PaintPreset[] = [
  { name: 'Sunset Coral', paint: '#c53d27', roof: '#e3dacb', stripe: '#f6efe3' },
  { name: 'Golden Mustard', paint: '#c68b14', roof: '#22252a', stripe: '#f7edda' },
  { name: 'Harbour Teal', paint: '#16615c', roof: '#e5dccb', stripe: '#f3ebde' },
  { name: 'Atlas Cream', paint: '#d9cebb', roof: '#28343b', stripe: '#c53d27' },
  { name: 'Midnight Blue', paint: '#1b2942', roof: '#e2d9c9', stripe: '#ce8f1e' },
  { name: 'Racing Green', paint: '#12402a', roof: '#12402a', stripe: '#e8c65a' },
  { name: 'Signal Red', paint: '#a80f16', roof: '#15171a', stripe: '#f4f4f0' },
  { name: 'Tangerine', paint: '#d9560b', roof: '#1b1d20', stripe: '#1b1d20' },
  { name: 'Alpine White', paint: '#e6e8e8', roof: '#17191c', stripe: '#1f5fa8' },
  { name: 'Silver Arrow', paint: '#8f979e', roof: '#8f979e', stripe: '#a3161c' },
  { name: 'Graphite', paint: '#34383d', roof: '#101214', stripe: '#d9560b' },
  { name: 'Jet Black', paint: '#0c0d0f', roof: '#0c0d0f', stripe: '#c9a44a' },
  { name: 'Riviera Blue', paint: '#1273a8', roof: '#e6e8e8', stripe: '#f4f4f0' },
  { name: 'Plum', paint: '#4a1c45', roof: '#1a1218', stripe: '#d8a7c8' },
  { name: 'Sakura', paint: '#d98ea2', roof: '#f1e6e4', stripe: '#ffffff' },
  { name: 'Lime Zest', paint: '#7fa31a', roof: '#16181a', stripe: '#16181a' },
];

export const OPTIONS = {
  body: Object.fromEntries(Object.entries(GARAGE).map(([key, car]) => [key, car.name])) as Record<BodyStyle, string>,
  finish: { gloss: 'Solid', metallic: 'Metallic', pearl: 'Pearl', satin: 'Satin', matte: 'Matte', chrome: 'Chrome' },
  stripes: { none: 'None', twin: 'Twin', single: 'Centre', offset: 'Offset', rocker: 'Side' },
  rims: { factory: 'Original', twin: 'Twin-spoke', five: 'Five-spoke', multi: 'Multi-spoke', aero: 'Aero disc', steel: 'Steel' },
  glass: { privacy: 'Black', smoke: 'Smoke', bronze: 'Bronze', blue: 'Blue', green: 'Green' },
  lamps: { warm: 'Warm', white: 'White', ice: 'Ice blue', yellow: 'Yellow' },
  wing: { none: 'Standard', lip: 'Lip', gt: 'GT wing' },
  rack: { none: 'None', rack: 'Bars', box: 'Roof box', lights: 'Light bar' },
  stance: { low: 'Lowered', standard: 'Standard', raised: 'Raised' },
  setup: { touring: 'Touring', sport: 'Sport', drift: 'Drift', rally: 'Rally' },
  voice: { hatch: 'Hot hatch', v6: 'V6', v8: 'V8', v10: 'V10', twin: 'Classic twin', electric: 'Electric' },
  pops: { off: 'Off', normal: 'Some', wild: 'Lots' },
  horn: { classic: 'Classic', compact: 'Compact', deep: 'Truck', air: 'Air horn', melody: 'Melody' },
  sky: { live: 'Live', sunrise: 'Sunrise', day: 'Daylight', golden: 'Golden hour', dusk: 'Dusk', night: 'Night' },
  condition: { clear: 'Clear', partly: 'Partly cloudy', overcast: 'Overcast', fog: 'Fog', drizzle: 'Drizzle', rain: 'Rain', snow: 'Snow', thunder: 'Thunder' },
  grip: { real: 'Follows weather', dry: 'Always dry' },
  units: { metric: 'km/h · °C', imperial: 'mph · °F' },
  quality: { auto: 'Auto', high: 'High', medium: 'Medium', low: 'Low' },
} as const;

export const SETUP_NOTES: Record<Setup, string> = {
  touring: 'The standard balance of grip and pace.',
  sport: 'Quicker off the line with stronger brakes, but less forgiving when it slides.',
  drift: 'Loose at the back and quick to turn in. Lower top speed.',
  rally: 'Keeps its pace off-road and in rain or snow. Lower top speed on tarmac.',
};

export const ACTION_LABELS: Record<Action, string> = {
  throttle: 'Accelerate', brake: 'Brake · reverse', left: 'Steer left', right: 'Steer right', handbrake: 'Handbrake',
  camera: 'Cycle camera', recover: 'Recover to road', horn: 'Horn', mute: 'Mute', pause: 'Pause',
};

export const MIX_LABELS: Record<MixChannel, string> = {
  engine: 'Engine', road: 'Tyres & wind', weather: 'Rain & thunder', city: 'City & traffic', effects: 'Horn & impacts', ui: 'Menus & chimes',
};

/* ---------------------------------- Defaults ---------------------------------- */

export function defaultSettings(): Settings {
  const p = PAINT_PRESETS[0];
  return {
    car: {
      body: 'crossover', paint: p.paint, roof: p.roof, stripe: p.stripe, finish: 'metallic', stripes: 'none',
      rims: 'twin', rimColor: '#ffffff', caliper: '#dd3f38', glass: 'privacy', lamps: 'warm', glow: '',
      wing: 'none', rack: 'none', stance: 'standard', plate: 'WD 3D', setup: 'touring',
    },
    sound: {
      master: 1, mix: { engine: 1, road: 1, weather: 1, city: 1, effects: 1, ui: 1 },
      voice: 'hatch', pops: 'normal', horn: 'classic',
    },
    weather: { sky: 'live', custom: false, condition: 'clear', intensity: 0.5, windKmh: 12, tempC: 18, grip: 'real', lightning: true, skyChosen: false },
    drive: {
      units: typeof navigator !== 'undefined' && /^en-(US|LR)|^my/i.test(navigator.language) ? 'imperial' : 'metric', quality: 'auto', learned: false,
      keys: {
        throttle: 'KeyW', brake: 'KeyS', left: 'KeyA', right: 'KeyD', handbrake: 'Space',
        camera: 'KeyC', recover: 'KeyR', horn: 'KeyH', mute: 'KeyM', pause: 'KeyP',
      },
    },
  };
}

/* ------------------------------- Load, save, check ------------------------------- */

const KEY = 'worlddrive.settings.v1';

type Loose = Record<string, unknown>;
const obj = (v: unknown): Loose => (v && typeof v === 'object' ? v as Loose : {});
const pick = <T extends string>(v: unknown, options: Record<T, unknown>, fallback: T): T =>
  (typeof v === 'string' && Object.prototype.hasOwnProperty.call(options, v) ? v as T : fallback);
const num = (v: unknown, lo: number, hi: number, fallback: number): number =>
  (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback);
const color = (v: unknown, fallback: string): string => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : fallback);

export function cleanPlate(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9 -]/g, '').slice(0, 7);
}

/** Anything missing, unknown or out of range falls back to the default. */
export function parseSettings(raw: unknown): Settings {
  const d = defaultSettings();
  const root = obj(raw), c = obj(root.car), s = obj(root.sound), w = obj(root.weather), v = obj(root.drive);
  const mix = obj(s.mix), keys = obj(v.keys);
  const O = OPTIONS;
  const car: CarSettings = {
    body: pick(c.body, O.body, d.car.body),
    paint: color(c.paint, d.car.paint), roof: color(c.roof, d.car.roof), stripe: color(c.stripe, d.car.stripe),
    finish: pick(c.finish, O.finish, d.car.finish), stripes: pick(c.stripes, O.stripes, d.car.stripes),
    rims: pick(c.rims, O.rims, d.car.rims), rimColor: color(c.rimColor, d.car.rimColor), caliper: color(c.caliper, d.car.caliper),
    glass: pick(c.glass, O.glass, d.car.glass), lamps: pick(c.lamps, O.lamps, d.car.lamps),
    glow: color(c.glow, ''), wing: pick(c.wing, O.wing, d.car.wing), rack: pick(c.rack, O.rack, d.car.rack),
    stance: pick(c.stance, O.stance, d.car.stance),
    plate: typeof c.plate === 'string' ? cleanPlate(c.plate) : d.car.plate,
    setup: pick(c.setup, O.setup, d.car.setup),
  };
  const sound: SoundSettings = {
    master: num(s.master, 0, 1, 1),
    mix: Object.fromEntries((Object.keys(d.sound.mix) as MixChannel[]).map((k) => [k, num(mix[k], 0, 1.5, 1)])) as SoundSettings['mix'],
    voice: pick(s.voice, O.voice, d.sound.voice), pops: pick(s.pops, O.pops, d.sound.pops), horn: pick(s.horn, O.horn, d.sound.horn),
  };
  const weather: WeatherSettings = {
    sky: pick(w.sky, O.sky, d.weather.sky), custom: w.custom === true,
    condition: pick(w.condition, O.condition, d.weather.condition),
    intensity: num(w.intensity, 0, 1, 0.5), windKmh: num(w.windKmh, 0, 100, d.weather.windKmh), tempC: num(w.tempC, -20, 45, d.weather.tempC),
    grip: pick(w.grip, O.grip, d.weather.grip), lightning: w.lightning !== false, skyChosen: w.skyChosen === true,
  };
  const bound = { ...d.drive.keys };
  const usable = (code: unknown): code is string => typeof code === 'string' && /^[A-Z][A-Za-z0-9]+$/.test(code) && !RESERVED_KEYS.includes(code);
  for (const a of Object.keys(bound) as Action[]) if (usable(keys[a])) bound[a] = keys[a];
  return {
    car, sound, weather,
    drive: {
      units: pick(v.units, O.units, d.drive.units), quality: pick(v.quality, O.quality, d.drive.quality), learned: v.learned === true,
      // Two actions on one key would leave one of them unreachable.
      keys: new Set(Object.values(bound)).size === Object.keys(bound).length ? bound : d.drive.keys,
    },
  };
}

/** Always available as a second way to steer, or needed by the browser and the menus. */
export const RESERVED_KEYS = ['Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Enter', 'MetaLeft', 'MetaRight', 'ContextMenu'];

/** `legacyPaint` is the paint index of a save made before this file existed. */
export function loadSettings(legacyPaint = 0): Settings {
  let raw: unknown = null;
  try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* private mode or corrupt */ }
  const s = parseSettings(raw);
  if (!raw) {
    const p = PAINT_PRESETS[legacyPaint] ?? PAINT_PRESETS[0];
    s.car.paint = p.paint; s.car.roof = p.roof; s.car.stripe = p.stripe;
  }
  return s;
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore quota and private mode */ }
}

export function keyLabel(code: string): string {
  const named: Record<string, string> = {
    Space: 'Space', ShiftLeft: 'L Shift', ShiftRight: 'R Shift', ControlLeft: 'L Ctrl', ControlRight: 'R Ctrl', AltLeft: 'L Alt', AltRight: 'R Alt',
    Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`',
  };
  return named[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');
}
