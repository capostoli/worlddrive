export type Condition = 'clear' | 'partly' | 'overcast' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'thunder';

export interface WeatherNow {
  tempC: number;
  feelsC: number;
  condition: Condition;
  label: string;
  precip: number;
  windKmh: number;
  isDay: boolean;
  code: number;
  localTime: string; // ISO-ish local time from the weather service, e.g. 2026-12-17T21:30
  timezone: string;
  source: 'live' | 'estimate';
  surface: 'dry' | 'wet' | 'snowy';
}

export interface LandmarkMeta {
  id: string;
  name: string;
  local?: string;
  kind: string;
  blurb: string;
  aka: string[];
}

export interface CityMeta {
  id: string;
  name: string;
  country: string;
  countryCode: string;
  continent: string;
  code: string;
  lat: number;
  lon: number;
  radius: number;
  tz: string;
  blurb: string;
  landmarks: LandmarkMeta[];
  spawn?: { lat: number; lon: number; to?: [number, number] };
  map?: { dx: number; dy: number; anchor?: 'start' | 'end'; mx?: number; my?: number };
  accent?: string;
  custom?: boolean;
  searchQuery?: string;
}

/** Compact city payload produced by scripts/fetch-cities.mjs. Coordinates are local metres (x east, y south). */
export interface RawRoad {
  c: number; // index into ROAD_CLASSES
  w: number; // width in metres
  n: number; // index into roadNames
  o: 0 | 1;
  p: number[]; // flat [x0,y0,x1,y1,...]
}

export interface RawBuilding {
  p: number[];
  h?: number;
  n?: string;
  k?: 0 | 1; // 1 = landmark building
}

export interface RawArea {
  p: number[];
  k: number; // index into AREA_KINDS
  n?: string;
}

export interface RawWaterway {
  p: number[];
  w: number;
  n?: string;
}

export interface RawPoi {
  n: string;
  k: string;
  x: number;
  y: number;
}

export interface RawLandmark {
  id: string;
  n: string;
  l?: string;
  k: string;
  d: string;
  x: number;
  y: number;
  b: string; // blurb
  reach?: boolean;
}

export interface RawCityData {
  id: string;
  center: [number, number];
  radius: number;
  generated: string;
  attribution: string;
  roadNames: string[];
  roads: RawRoad[];
  buildings: RawBuilding[];
  areas: RawArea[];
  waterways: RawWaterway[];
  pois: RawPoi[];
  landmarks: RawLandmark[];
  spawn: { x: number; y: number; a?: number };
  trees: number[];
  stats?: Record<string, number>;
}

export interface StampData {
  time: number;
  distance: number;
  topSpeed: number;
  date: string;
  style?: number;
}

export interface SaveData {
  stamps: Record<string, StampData>;
  paint: number;
  muted: boolean;
  totalDistance: number;
  totalDrives: number;
  dayOverride?: boolean;
}

export interface InputState {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
}

export interface HudState {
  speedKmh: number;
  gear: 'D' | 'R' | 'N';
  roadName: string;
  onRoad: boolean;
  drift: boolean;
  timeSec: number;
  targetIndex: number;
  targetCount: number;
  targetName: string;
  targetSub?: string;
  targetDistM: number;
  delivered: number;
  instruction: { type: 'left' | 'right' | 'straight' | 'arrive' | 'flag' | 'rejoin'; distance: number; road?: string; text: string };
  offRoute: boolean;
  localTime: string;
  weather: WeatherNow;
  isDay: boolean;
  styleScore: number;
  styleMult: number;
  flowActive: boolean;
}
