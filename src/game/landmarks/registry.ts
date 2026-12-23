import type { LandmarkCtx, LandmarkBatch } from './kit';

export type { LandmarkCtx, LandmarkBatch };
export type LandmarkBuilder = (b: LandmarkBatch, ctx: LandmarkCtx) => void;

export interface LandmarkDef {
  id: string;
  city: string;
  name: string;
  kind: string;
  /** For the 30 postcard landmarks: matches the OSM snapshot landmark id and uses its projected position. */
  snapshotId?: string;
  /** Extra landmarks sit at their real WGS84 coordinates, projected with the same local projection as the snapshot. */
  lat?: number;
  lon?: number;
  /** Optional local offset (metres) applied to the anchor for fine alignment. */
  dx?: number;
  dy?: number;
  /** Default yaw in radians; models may override via their MODELS entry. 0 => local +Z faces south (+Z world). */
  yaw?: number;
  /** Hide generic OSM building footprints whose centres fall inside this ellipse around the anchor (rx,ry metres). */
  clear?: number | [number, number];
}

/**
 * The 50 curated, hand-modelled landmarks in the ten snapshot cities (5 per city).
 * First three in every city are the postcard stops; the last two are extra drive-by landmarks.
 */
export const LANDMARKS: LandmarkDef[] = [
  // ------------------------------------------------------------ New York
  { id: 'times-square', city: 'new-york', name: 'Times Square', kind: 'square', snapshotId: 'times-square' },
  { id: 'grand-central', city: 'new-york', name: 'Grand Central Terminal', kind: 'station', snapshotId: 'grand-central', clear: 92, dx: 5.4, dy: 12.9, yaw: -0.506 },
  { id: 'empire-state', city: 'new-york', name: 'Empire State Building', kind: 'monument', snapshotId: 'empire-state', clear: [92, 78] },
  { id: 'chrysler-building', city: 'new-york', name: 'Chrysler Building', kind: 'tower', lat: 40.7516028, lon: -73.9753441, clear: 46, yaw: 0 },
  { id: 'nypl', city: 'new-york', name: 'New York Public Library', kind: 'library', lat: 40.7532, lon: -73.9822, clear: [62, 74], yaw: 0 },

  // ------------------------------------------------------------ Paris
  { id: 'notre-dame', city: 'paris', name: 'Notre-Dame Cathedral', kind: 'cathedral', snapshotId: 'notre-dame', clear: [78, 78], yaw: -Math.PI / 2 - 0.426 },
  { id: 'louvre', city: 'paris', name: 'The Louvre', kind: 'museum', snapshotId: 'louvre', clear: [160, 130], dx: 48.4, dy: 51.6, yaw: -0.391 },
  { id: 'orsay', city: 'paris', name: "Musée d'Orsay", kind: 'museum', snapshotId: 'orsay', clear: [112, 70], yaw: -0.433 },
  { id: 'sainte-chapelle', city: 'paris', name: 'Sainte-Chapelle', kind: 'chapel', lat: 48.8553933, lon: 2.3449941, clear: 32, yaw: -Math.PI / 2 },
  { id: 'centre-pompidou', city: 'paris', name: 'Centre Pompidou', kind: 'museum', lat: 48.8604964, lon: 2.3524221, clear: [55, 90], yaw: -Math.PI / 2 - 0.344 },

  // ------------------------------------------------------------ London
  { id: 'big-ben', city: 'london', name: 'Big Ben', kind: 'clocktower', snapshotId: 'big-ben', clear: 15, yaw: 0 },
  { id: 'london-eye', city: 'london', name: 'London Eye', kind: 'observation-wheel', snapshotId: 'london-eye', clear: [18, 76], yaw: 0 },
  { id: 'buckingham', city: 'london', name: 'Buckingham Palace', kind: 'palace', snapshotId: 'buckingham', clear: 70, dx: 0, dy: 45, yaw: Math.PI },
  { id: 'westminster-abbey', city: 'london', name: 'Westminster Abbey', kind: 'church', lat: 51.4993990, lon: -0.1273910, clear: 43, yaw: Math.PI / 2 },
  { id: 'trafalgar-square', city: 'london', name: 'Trafalgar Square', kind: 'square', lat: 51.5074204, lon: -0.1283555, clear: 38, yaw: 0 },

  // ------------------------------------------------------------ Tokyo
  { id: 'tokyo-station', city: 'tokyo', name: 'Tokyo Station', kind: 'station', snapshotId: 'tokyo-station', clear: [68, 164], yaw: Math.PI / 2 },
  { id: 'ichigokan', city: 'tokyo', name: 'Mitsubishi Ichigokan Museum', kind: 'museum', snapshotId: 'ichigokan', clear: 36, yaw: 0 },
  { id: 'kabukiza', city: 'tokyo', name: 'Kabukiza Theatre', kind: 'theatre', snapshotId: 'kabukiza', clear: 42, yaw: 0 },
  { id: 'imperial-palace', city: 'tokyo', name: 'Imperial Palace Nijubashi Bridge', kind: 'bridge', lat: 35.6802215, lon: 139.7535986, clear: 26, yaw: Math.PI / 2 },
  { id: 'ginza-wako', city: 'tokyo', name: 'Ginza Wako', kind: 'clocktower', lat: 35.6717352, lon: 139.7650070, clear: 27, dx: 2.75, dy: 17.1, yaw: 0.86 },

  // ------------------------------------------------------------ Sydney
  { id: 'opera-house', city: 'sydney', name: 'Sydney Opera House', kind: 'opera-house', snapshotId: 'opera-house', clear: [72, 95], yaw: -Math.PI / 2 },
  { id: 'harbour-bridge', city: 'sydney', name: 'Sydney Harbour Bridge', kind: 'bridge', snapshotId: 'harbour-bridge', yaw: 0 },
  { id: 'sydney-tower', city: 'sydney', name: 'Sydney Tower Eye', kind: 'tower', snapshotId: 'sydney-tower', clear: 32, yaw: 0 },
  { id: 'qvb', city: 'sydney', name: 'Queen Victoria Building', kind: 'arcade', lat: -33.8714355, lon: 151.2066693, clear: [26, 96], dx: 1.5, dy: 36.5, yaw: Math.PI / 2 + 0.043 },
  { id: 'st-marys-cathedral', city: 'sydney', name: "St Mary's Cathedral", kind: 'cathedral', lat: -33.8712437, lon: 151.2133629, clear: [56, 62], yaw: 0 },

  // ------------------------------------------------------------ Rio de Janeiro
  { id: 'copacabana-palace', city: 'rio', name: 'Copacabana Palace', kind: 'hotel', snapshotId: 'copacabana-palace', dx: -61, dy: -77, clear: 21, yaw: 0 },
  { id: 'forte-copacabana', city: 'rio', name: 'Forte de Copacabana', kind: 'fort', snapshotId: 'forte-copacabana', clear: [60, 44], yaw: Math.PI },
  { id: 'arpoador', city: 'rio', name: 'Arpoador', kind: 'viewpoint', snapshotId: 'arpoador', yaw: 0 },
  { id: 'copacabana-beach', city: 'rio', name: 'Copacabana Beach Promenade', kind: 'promenade', lat: -22.9757003, lon: -43.1866161, yaw: Math.PI },
  { id: 'ipanema-beach', city: 'rio', name: 'Ipanema Beach', kind: 'beach', lat: -22.9842, lon: -43.1955, yaw: Math.PI },

  // ------------------------------------------------------------ Reykjavik
  { id: 'harpa', city: 'reykjavik', name: 'Harpa Concert Hall', kind: 'concert-hall', snapshotId: 'harpa', clear: [60, 46], yaw: 0 },
  { id: 'sun-voyager', city: 'reykjavik', name: 'Sun Voyager', kind: 'sculpture', snapshotId: 'sun-voyager', yaw: 0 },
  { id: 'hallgrimskirkja', city: 'reykjavik', name: 'Hallgrímskirkja', kind: 'church', snapshotId: 'hallgrimskirkja', clear: [34, 40], yaw: Math.PI },
  { id: 'tjornin', city: 'reykjavik', name: 'Tjörnin & City Hall', kind: 'lake', lat: 64.1445218, lon: -21.9423370, yaw: 0 },
  { id: 'althing', city: 'reykjavik', name: 'Alþingi', kind: 'parliament', lat: 64.1467583, lon: -21.9401680, clear: 14, yaw: Math.PI - .317 },

  // ------------------------------------------------------------ Cape Town
  { id: 'bo-kaap', city: 'cape-town', name: 'Bo-Kaap', kind: 'neighbourhood', snapshotId: 'bo-kaap', clear: 34, yaw: 0 },
  { id: 'castle-good-hope', city: 'cape-town', name: 'Castle of Good Hope', kind: 'fort', snapshotId: 'castle-good-hope', clear: [122, 120], yaw: 0 },
  { id: 'companys-garden', city: 'cape-town', name: "Company's Garden", kind: 'garden', snapshotId: 'companys-garden', yaw: 0 },
  { id: 'cape-town-city-hall', city: 'cape-town', name: 'Cape Town City Hall', kind: 'city-hall', lat: -33.9253797, lon: 18.4236671, clear: 24, yaw: Math.PI },
  { id: 'st-georges-cathedral', city: 'cape-town', name: "St George's Cathedral", kind: 'cathedral', lat: -33.9248668, lon: 18.4194196, clear: [34, 32], yaw: Math.PI },

  // ------------------------------------------------------------ Rome
  { id: 'colosseum', city: 'rome', name: 'Colosseum', kind: 'amphitheatre', snapshotId: 'colosseum', clear: [94, 76], yaw: 0 },
  { id: 'pantheon', city: 'rome', name: 'Pantheon', kind: 'temple', snapshotId: 'pantheon', clear: [34, 46], yaw: Math.PI },
  { id: 'trevi', city: 'rome', name: 'Trevi Fountain', kind: 'fountain', snapshotId: 'trevi', clear: 40, yaw: 0 },
  { id: 'roman-forum', city: 'rome', name: 'Roman Forum', kind: 'ruins', lat: 41.8916414, lon: 12.4867296, clear: [55, 35], yaw: 0 },
  { id: 'vittoriano', city: 'rome', name: 'Vittoriano', kind: 'monument', lat: 41.8946867, lon: 12.4830664, clear: [84, 86], yaw: Math.PI + 0.29 },

  // ------------------------------------------------------------ Singapore
  { id: 'chinatown', city: 'singapore', name: 'Chinatown', kind: 'neighbourhood', snapshotId: 'chinatown', clear: [55, 34], yaw: 0 },
  // The OSM snapshot anchors Merlion Park on the Fullerton Road side; the real 8.6 m statue stands ~90 m south-east on the bay promenade.
  { id: 'merlion', city: 'singapore', name: 'Merlion Park', kind: 'statue', snapshotId: 'merlion', dx: 38.3, dy: -90.5, clear: 16, yaw: 0 },
  { id: 'gardens-bay', city: 'singapore', name: 'Gardens by the Bay', kind: 'garden', snapshotId: 'gardens-bay', clear: [118, 96], yaw: 0 },
  { id: 'marina-bay-sands', city: 'singapore', name: 'Marina Bay Sands', kind: 'hotel', lat: 1.2836965, lon: 103.8607226, clear: [55, 150], yaw: Math.PI / 2 },
  { id: 'singapore-flyer', city: 'singapore', name: 'Singapore Flyer', kind: 'observation-wheel', lat: 1.2894104, lon: 103.8631253, clear: 24, yaw: Math.PI / 2 },
];

/** Hand-built icons of the surveyed Lee County places. */
LANDMARKS.push(
  { id: 'sanibel-lighthouse', city: 'sanibel', name: 'Sanibel Lighthouse', kind: 'lighthouse', snapshotId: 'sanibel-lighthouse', yaw: 0.35 },
);

/** Project WGS84 lat/lon into a snapshot's local metre frame (same formula as scripts/fetch-cities.mjs). */
export function projectLocal(lat: number, lon: number, center: [number, number]): [number, number] {
  const [lat0, lon0] = center;
  return [
    (lon - lon0) * 111320 * Math.cos((lat0 * Math.PI) / 180),
    (lat0 - lat) * 110540,
  ];
}

/** Inverse projection for audit/screenshot tooling. */
export function unprojectLocal(x: number, y: number, center: [number, number]): [number, number] {
  const [lat0, lon0] = center;
  return [
    lat0 - y / 110540,
    lon0 + x / (111320 * Math.cos((lat0 * Math.PI) / 180)),
  ];
}

export const LANDMARKS_BY_CITY: Record<string, LandmarkDef[]> = {};
for (const l of LANDMARKS) (LANDMARKS_BY_CITY[l.city] ||= []).push(l);
