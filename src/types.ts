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
  source: 'live' | 'estimate' | 'custom';
  /** 0 = light, 0.5 = normal, 1 = extreme. */
  intensity: number;
  surface: 'dry' | 'wet' | 'snowy';
  /** Set when the player has asked for full grip whatever the weather. */
  dryGrip?: boolean;
}

export interface LandmarkMeta {
  id: string;
  name: string;
  local?: string;
  kind: string;
  blurb: string;
  aka: string[];
  /** Latitude and longitude of the entrance to deliver to, where the nearest street is not the way in. */
  stop?: [number, number];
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
  zip?: string;
  /** County or area shown as one group on the home screen. */
  region?: string;
  /** Ground, trees and roofs come from aerial photographs and lidar (scripts/lee). */
  ground?: boolean;
  /** Old downtown grid: buildings that touch the street have a pavement in front. */
  downtown?: boolean;
  /** Streets paved in brick: name, latitude, longitude, reach in metres. */
  brick?: [string, number, number, number][];
  /** Two-way streets with a paver turn lane down the middle: name, latitude, longitude, reach and full width in metres. */
  centre?: [string, number, number, number, number][];
  /** Divided streets with one lane each way: name, latitude, longitude, reach and lane width in metres. */
  narrow?: [string, number, number, number, number][];
}

/** Compact city payload produced by scripts/fetch-cities.mjs. Coordinates are local metres (x east, y south). */
export interface RawRoad {
  c: number; // index into ROAD_CLASSES
  w: number; // width in metres
  n: number; // index into roadNames
  o: 0 | 1;
  p: number[]; // flat [x0,y0,x1,y1,...]
  s?: 0 | 1; // mapped surface: 1 = cobbles, setts or paving stones, 0 = asphalt / concrete
  l?: number; // mapped lane count
  /** Filling of the median on the left, one letter every 8 m: c concrete, m mulch, p planted, g grass, - none seen. */
  md?: string;
  ct?: 1; // centre turn lane in brick pavers
  /** Surveyed kerbside pavement: bit 1 = left of the point order, bit 2 = right. Absent = lay it by street class. */
  k?: 0 | 1 | 2 | 3;
  /** Tarmac beyond the mapped carriageway, left and right of the point order: one base-36 digit of half metres every 8 m. */
  pv?: [string, string];
  /** Posted speed limit in mph, where the map has one. */
  v?: number;
  /** Driving surface is a bridge deck. */
  br?: 1;
  /** Height of the road above the surrounding land in decimetres, one value per point (bridges and embankments). */
  z?: number[];
}

/** Index order matches scripts/osm-detail.mjs. */
export const ROOF_SHAPES = ['flat', 'gabled', 'hipped', 'pyramidal', 'dome', 'skillion', 'mansard', 'round', 'cone'] as const;
export const WALL_MATERIALS = ['stone', 'brick', 'glass', 'concrete', 'plaster', 'panel'] as const;

/** Mapped appearance of a building or building part. Everything is optional: gaps use the city's own style. */
export interface RawLook {
  lv?: number;
  use?: 'home' | 'civic' | 'hotel' | 'office' | 'retail';
  c?: string; // wall colour, RRGGBB
  rc?: string; // roof colour, RRGGBB
  mt?: number; // index into WALL_MATERIALS
  r?: number; // index into ROOF_SHAPES
  rh?: number; // roof height in metres, included in h
  rd?: number; // compass bearing the roof slopes down towards
  ra?: 1; // ridge runs across the building instead of along it
  i?: number[][]; // courtyards: inner rings
  /** Checked on the street: these colours and materials win over the generated shopfronts. */
  seen?: 1;
  /** What shades the shop windows, where the street has been checked. */
  awn?: 'flat' | 'cloth' | 'none';
  /** Colour of the sign band and awnings, RRGGBB. */
  trim?: string;
  /** Metal skirt above the shopfront, RRGGBB. */
  mansard?: string;
  front?: 'glass' | 'cottage';
  portal?: 'square' | 'gable' | 'arch' | 'frame';
  /** Measured roof wings: ridge angle, then cx, cy, length, width, rise for each overlapping rectangle. */
  w?: number[];
}

export interface RawBuilding extends RawLook {
  p: number[];
  h?: number;
  n?: string;
  k?: 0 | 1; // 1 = landmark building
  o?: 0 | 1; // 1 = collision footprint only: its parts carry the real shape
}

/** One volume of a building (OSM building:part), or an elevated block such as a skybridge. Scenery only. */
export interface RawPart extends RawLook {
  p: number[];
  h: number;
  m?: number; // height above ground where the volume starts
  b?: number; // index of the building it belongs to
}

export interface RawArea {
  p: number[];
  k: number; // index into AREA_KINDS
  n?: string;
  i?: number[][]; // holes, such as islands in the sea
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
  /** Street entrance to deliver to, when it is not simply the nearest road. */
  s?: [number, number];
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
  /** Measured tree heights in decimetres, one per tree; negative = palm. */
  treeH?: number[];
  /** Surveyed hedge and shrub-bed bushes: x, y, height in metres. */
  hedges?: number[];
  /** Surveyed wild undergrowth: x, y, height of each clump in metres. */
  scrub?: number[];
  /** Screened pool enclosures seen by the lidar: x, y, heading in degrees, width, depth and height of each. */
  cages?: number[];
  /** Photographed driveways: x and y where each meets its house, heading towards the street in degrees, width, length, colour. */
  drives?: number[];
  /** Detached footpaths (surveyed), centre lines with a width. */
  walks?: RawWaterway[];
  /** Parking bays: x, y and heading in degrees of a car driven in nose first. */
  bays?: number[];
  /** Aerial ground: half-extent in metres of the near and far photographs. */
  ground?: { near: number; far: number; /** White balance that turns this place's asphalt grey (linear RGB). */ tint?: number[]; tiles?: { size: number; have: string[] } };
  parts?: RawPart[];
  /** Mapped street objects: x,y pairs, except crossings (x,y,kind: 0 zebra, 1 plain lines). */
  props?: { signals: number[]; crossings: number[]; lamps: number[]; hydrants: number[] };
  shopNames?: string[];
  shops?: number[]; // x, y, index into shopNames
  survey?: StreetSurvey;
  stats?: Record<string, number>;
}

/** How one sign is painted. */
export interface SignLook {
  /** Take the look of this entry in the brand book (src/data/brands.json or the place's own `brands`). */
  brand?: string;
  /** Lettering; \n starts a new line, '' leaves only the logo. */
  text?: string;
  fg?: string;
  /** Panel colour. Without one the letters stand directly on the wall. */
  bg?: string;
  edge?: string;
  outline?: string;
  round?: number;
  font?: 'sans' | 'light' | 'black' | 'condensed' | 'impact' | 'serif' | 'italic' | 'script' | 'slab' | 'round';
  layout?: 'row' | 'stack';
  /** Logo: [colour, SVG path] shapes drawn in order in a square of `box` units (24). */
  icon?: [string, string][];
  box?: number;
}

/** Street-checked facts for one place: public/data/lee/<id>.json. Positions are [latitude, longitude]; headings are compass degrees. */
export interface StreetSurvey {
  zip: string;
  checked: string;
  /** Names the map still has but the street does not. */
  gone?: string[];
  /** `was`: older name on the map this one replaces. y: height of the sign's centre; h, w: largest size in metres. */
  shops?: { n: string; at: [number, number]; was?: string; look?: SignLook; y?: number; h?: number; w?: number; i?: number }[];
  /** Roadside signs. `a`: direction one face looks. `lift`: height of the bottom edge; above 2 m it stands on posts. */
  pylons?: { at: [number, number]; a: number; names: (string | { n: string; look?: SignLook })[]; w?: number; h?: number; lift?: number; c?: string; post?: string; posts?: true | string; x?: number; z?: number }[];
  /** Fuel canopies. `a`: direction the long side looks; w along it, d across. */
  canopies?: { at: [number, number]; a: number; w?: number; d?: number; h?: number; c?: string; stripe?: string; stripes?: string[]; brand?: string; look?: SignLook; x?: number; z?: number }[];
  /** Real colours, heights and materials for the building standing at a point. */
  buildings?: ({ at: [number, number] } & Partial<Pick<RawBuilding, 'c' | 'rc' | 'mt' | 'use' | 'h' | 'lv' | 'r' | 'awn' | 'trim' | 'mansard' | 'front' | 'portal' | 'p'>>)[];
  /** Streets really paved in brick: name, latitude, longitude, reach in metres. A stretch counts when its middle is within reach. */
  brick?: [string, number, number, number][];
  /** Mapped buildings that are not there, or are really an open canopy: a point inside each. */
  drop?: [number, number][];
  brands?: Record<string, SignLook>;
}

export interface StampData {
  medal?: 'gold' | 'silver' | 'bronze';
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
}

export interface InputState {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
}

export interface HudState {
  par: { gold: number; silver: number; bronze: number };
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
  instruction: { type: 'left' | 'right' | 'uturn' | 'straight' | 'arrive' | 'flag' | 'rejoin'; distance: number; road?: string; text: string };
  offRoute: boolean;
  localTime: string;
  weather: WeatherNow;
  isDay: boolean;
  styleScore: number;
  styleMult: number;
  flowActive: boolean;
}
