import type { RawCityData } from '../types';

/** Facade archetypes understood by the procedural building shader. */
export const FACADE_STYLES = {
  STONE: 0,        // classical limestone / Haussmann ashlar
  BRICK: 1,        // load-bearing brick with lintels & sills
  GLASS: 2,        // full curtain-wall tower
  RIBBON: 3,       // 1950s–70s concrete office with ribbon glazing
  STUCCO: 4,       // painted stucco / art-deco / Mediterranean
  TILE: 5,         // modern residential tile or panel cladding
  CORRUGATED: 6,   // Nordic painted corrugated metal
  DARK_BRICK: 7,   // industrial / warehouse brick
} as const;

export type StyleWeights = Partial<Record<number, number>>;

export interface CityArchStyle {
  id: string;
  /** Per-style wall base palettes (hex). Vertex colours on the building mesh carry the final base tone. */
  walls: Record<number, string[]>;
  roofs: {
    flat: string[];
    zinc: string[];
    tile: string[];
    metal: string[];
    slate: string[];
  };
  lowMix: StyleWeights;
  tallMix: StyleWeights;
  mansard: number;
  tileRoof: number;
  metalRoof: number;
  slateRoof: number;
  waterTowers: number;
  balconies: boolean;
  shopSigns: string[];
  lamp: 'classic' | 'cobra' | 'modern';
  trees: 'broadleaf' | 'palm' | 'nordic' | 'exotic';
  /** Extra colour wash or haze tint for the city (used by renderer/theme). */
  skylineBias: number;
}

const baseStyle = (over: Partial<CityArchStyle>): CityArchStyle => ({
  id: 'generic',
  walls: {
    [FACADE_STYLES.STONE]: ['#cfc3ad', '#c3b59d', '#d8ccb8', '#b9ab94', '#c9bda9'],
    [FACADE_STYLES.BRICK]: ['#8e5342', '#9e5e48', '#7a4739', '#a76b53', '#86584a'],
    [FACADE_STYLES.GLASS]: ['#5c7387', '#688196', '#4e657a', '#73899a'],
    [FACADE_STYLES.RIBBON]: ['#aaa8a2', '#bab7ae', '#939490', '#c2beb3'],
    [FACADE_STYLES.STUCCO]: ['#d8c8b0', '#cdb99d', '#e2d5be', '#c4ac91', '#d4c2ae'],
    [FACADE_STYLES.TILE]: ['#cac6bd', '#bbb7ae', '#d6d1c7', '#a9a7a2'],
    [FACADE_STYLES.CORRUGATED]: ['#c8c7c1', '#a5a8a8', '#dedbd2'],
    [FACADE_STYLES.DARK_BRICK]: ['#6d463c', '#5f3e36', '#7a4d40', '#68463f'],
  },
  roofs: {
    flat: ['#4c4f53', '#575a5d', '#66625e', '#4d5157', '#5f5b57'],
    zinc: ['#66727c', '#707d86', '#59656f'],
    tile: ['#a65b41', '#b06b4c', '#94553f', '#b57553'],
    metal: ['#b9584b', '#4d7189', '#d8d5cc', '#577768', '#7a6f68'],
    slate: ['#474c55', '#505660', '#3d434c'],
  },
  lowMix: { 4: 35, 1: 25, 0: 22, 5: 10, 7: 8 },
  tallMix: { 2: 38, 5: 24, 3: 22, 0: 10, 1: 6 },
  mansard: 0,
  tileRoof: 0.1,
  metalRoof: 0.05,
  slateRoof: 0.15,
  waterTowers: 0.12,
  balconies: true,
  shopSigns: ['#8f2f25', '#1f4e4b', '#b37b26', '#2e3f5c', '#7a2f3c', '#3d5f3a'],
  lamp: 'cobra',
  trees: 'broadleaf',
  skylineBias: 1,
  ...over,
});

const CITY_ARCH: Record<string, CityArchStyle> = {
  'new-york': baseStyle({
    id: 'new-york',
    walls: {
      // Limestone / granite / cast-stone tones — more midtown masonry than brick.
      [FACADE_STYLES.STONE]: ['#bab3a8', '#b1a99e', '#c6beb3', '#a59d93', '#beb6ab', '#cbc4b9'],
      // Brownstone & red brick: slightly desaturated and darker so they stop glowing orange in full sun.
      [FACADE_STYLES.BRICK]: ['#82483b', '#905446', '#733d34', '#98604f', '#7d4d43', '#683b34'],
      // Midtown curtain walls: mostly neutral bronze, grey and black frames, a few cool ones.
      [FACADE_STYLES.GLASS]: ['#5a6670', '#4a545c', '#6f7a82', '#7f8a90', '#43505c', '#5e5a54', '#8895a0', '#4f6474'],
      // Concrete-and-glass office slabs (ribbon windows) in cool greys.
      [FACADE_STYLES.RIBBON]: ['#868b8f', '#9a9c9b', '#747a80', '#adaca7', '#6b7278'],
      [FACADE_STYLES.STUCCO]: ['#c5bcad', '#b4a999', '#cfc6b8'],
      [FACADE_STYLES.TILE]: ['#9a9da1', '#aeaca5', '#858b91', '#c0bdb5'],
      [FACADE_STYLES.DARK_BRICK]: ['#5f423b', '#553833', '#6b493f'],
      [FACADE_STYLES.CORRUGATED]: ['#b7b9b8'],
    },
    roofs: {
      flat: ['#4c4f52', '#585a5c', '#64615d', '#50545a'],
      zinc: ['#5e6a73'],
      tile: ['#8d5b47', '#9b6750'],
      metal: ['#9d9e9a', '#7b8288'],
      slate: ['#444a54'],
    },
    // Brick & brownstone still lead, but stone, ribbon-window offices and some glass break up the orange wash.
    lowMix: { 1: 26, 0: 30, 3: 16, 7: 11, 4: 9, 2: 5, 5: 3 },
    tallMix: { 2: 44, 3: 25, 5: 17, 0: 8, 1: 6 },
    waterTowers: 0.6,
    tileRoof: 0,
    slateRoof: 0,
    balconies: false,
    shopSigns: ['#a8322b', '#22446e', '#c6922b', '#2c473c', '#763f5b', '#d8cebb'],
    lamp: 'cobra',
    trees: 'broadleaf',
    skylineBias: 1.35,
  }),
  paris: baseStyle({
    id: 'paris',
    walls: {
      [FACADE_STYLES.STONE]: ['#d6c6a9', '#ddcfb4', '#cdbb9d', '#e1d4bc', '#c8b596', '#d2c1a4'],
      [FACADE_STYLES.BRICK]: ['#a36a54', '#8f5a48', '#b17a60'],
      [FACADE_STYLES.GLASS]: ['#5c7488', '#4e667b', '#6a8192'],
      [FACADE_STYLES.RIBBON]: ['#b5b1a8', '#a39f96', '#c2beb4'],
      [FACADE_STYLES.STUCCO]: ['#d9ccb7', '#c9b9a2', '#e0d4c1', '#cdbda8'],
      [FACADE_STYLES.TILE]: ['#c4beb2', '#b3aea3', '#d0cabe'],
      [FACADE_STYLES.CORRUGATED]: ['#c9c3b7'],
      [FACADE_STYLES.DARK_BRICK]: ['#7a5142'],
    },
    roofs: {
      flat: ['#55585b', '#616366', '#6b6864'],
      zinc: ['#68757f', '#737f88', '#5c6873', '#7e8890'],
      tile: ['#a86046', '#97543e', '#b16d50'],
      metal: ['#6d7a84', '#8a9297'],
      slate: ['#4b525c', '#545a64'],
    },
    lowMix: { 0: 80, 4: 10, 1: 8, 7: 2 },
    tallMix: { 0: 45, 2: 22, 3: 15, 5: 12, 4: 6 },
    mansard: 0.9,
    tileRoof: 0.04,
    slateRoof: 0.06,
    waterTowers: 0.04,
    balconies: true,
    shopSigns: ['#7d1f1a', '#1f3f37', '#b68a2c', '#27364d', '#5b2533', '#3f5233', '#8d5a24'],
    lamp: 'classic',
    trees: 'broadleaf',
    skylineBias: 0.9,
  }),
  london: baseStyle({
    id: 'london',
    walls: {
      [FACADE_STYLES.STONE]: ['#c7bca8', '#d1c7b3', '#b9ae9a', '#c2b7a3', '#d6ccba'],
      [FACADE_STYLES.BRICK]: ['#7d4d3e', '#8d5946', '#6f4336', '#95614e', '#835446', '#5f3a31'],
      [FACADE_STYLES.GLASS]: ['#597188', '#496178', '#6b8295', '#7a8d9e'],
      [FACADE_STYLES.RIBBON]: ['#a4a6a4', '#b6b5af', '#8e9293'],
      [FACADE_STYLES.STUCCO]: ['#d6cec0', '#c8c0b3', '#e0d8cb', '#bfb7a9', '#d1c9bd'],
      [FACADE_STYLES.TILE]: ['#b8b6b0', '#a3a4a0', '#c8c4bc'],
      [FACADE_STYLES.CORRUGATED]: ['#b9b8b3'],
      [FACADE_STYLES.DARK_BRICK]: ['#64443b', '#583b34', '#704c41'],
    },
    roofs: {
      flat: ['#505458', '#5c5e60', '#676560'],
      zinc: ['#606d77', '#6b7780'],
      tile: ['#9d5a44', '#ad664d', '#8b4e3b'],
      metal: ['#6a757e', '#899196'],
      slate: ['#454d58', '#4e5560', '#3c444f'],
    },
    lowMix: { 1: 40, 0: 28, 4: 18, 7: 10, 3: 4 },
    tallMix: { 2: 36, 3: 25, 5: 18, 0: 12, 1: 9 },
    mansard: 0.18,
    tileRoof: 0,
    slateRoof: 0.32,
    waterTowers: 0.16,
    balconies: true,
    shopSigns: ['#263d59', '#1f4a3f', '#7e2925', '#b1862f', '#2f2f3a', '#d9d0bd'],
    lamp: 'classic',
    trees: 'broadleaf',
    skylineBias: 0.95,
  }),
  tokyo: baseStyle({
    id: 'tokyo',
    walls: {
      [FACADE_STYLES.STONE]: ['#bdb8ae', '#c9c5bc', '#aaa69f', '#d1ccc2'],
      [FACADE_STYLES.BRICK]: ['#926552', '#7f5848', '#a2725c'],
      [FACADE_STYLES.GLASS]: ['#4e6a82', '#5d7990', '#3f5a73', '#71879a', '#87a0b2', '#435e76'],
      [FACADE_STYLES.RIBBON]: ['#a8a8a3', '#b9b8b2', '#8f9394', '#c4c1b9', '#7d8489'],
      [FACADE_STYLES.STUCCO]: ['#d7d2c8', '#c9c3b7', '#e0dbd2', '#bdb7ac'],
      [FACADE_STYLES.TILE]: ['#cfcbc2', '#b9b6ae', '#ded9cf', '#9e9fa0', '#e3dfd6', '#a8a39a'],
      [FACADE_STYLES.CORRUGATED]: ['#bcbdb9'],
      [FACADE_STYLES.DARK_BRICK]: ['#6a4c42', '#5f463d'],
    },
    roofs: {
      flat: ['#4b4f53', '#585b5d', '#65635f', '#3f454c', '#70706c'],
      zinc: ['#5f6c75'],
      tile: ['#7c6458'],
      metal: ['#7b858c', '#a2a5a4'],
      slate: ['#444b54'],
    },
    lowMix: { 5: 34, 4: 24, 3: 18, 1: 12, 0: 8, 7: 4 },
    tallMix: { 2: 34, 5: 28, 3: 24, 4: 8, 0: 6 },
    mansard: 0,
    tileRoof: 0.02,
    slateRoof: 0,
    waterTowers: 0,
    balconies: true,
    shopSigns: ['#c22b24', '#1f4f82', '#e1a321', '#2a7c6b', '#e8e2d4', '#9a2c54', '#f08a24'],
    lamp: 'cobra',
    trees: 'broadleaf',
    skylineBias: 1.15,
  }),
  sydney: baseStyle({
    id: 'sydney',
    walls: {
      [FACADE_STYLES.STONE]: ['#cdbfa5', '#d8cbb2', '#c1b196', '#d4c5aa'],
      [FACADE_STYLES.BRICK]: ['#955c48', '#a76a52', '#824e3e', '#b1775d'],
      [FACADE_STYLES.GLASS]: ['#53718b', '#627f97', '#43607b', '#7690a4', '#86a0b1'],
      [FACADE_STYLES.RIBBON]: ['#b0afa9', '#c0beb6', '#999c9c'],
      [FACADE_STYLES.STUCCO]: ['#e0d2bd', '#d2c0a8', '#e8dcc8', '#c8b49c', '#dacbb8', '#e6dacb'],
      [FACADE_STYLES.TILE]: ['#c8c4bb', '#b5b2aa', '#d7d3ca'],
      [FACADE_STYLES.CORRUGATED]: ['#c4c3bd'],
      [FACADE_STYLES.DARK_BRICK]: ['#6f4a3f', '#7d5446'],
    },
    roofs: {
      flat: ['#515458', '#5f6162', '#6a6863'],
      zinc: ['#62707a'],
      tile: ['#a65c43', '#b36b4e', '#96533e'],
      metal: ['#8e979d', '#b8594d'],
      slate: ['#48505b'],
    },
    lowMix: { 4: 34, 1: 28, 0: 20, 7: 8, 5: 10 },
    tallMix: { 2: 40, 3: 22, 5: 20, 0: 10, 4: 8 },
    mansard: 0,
    tileRoof: 0.28,
    slateRoof: 0.1,
    waterTowers: 0.12,
    balconies: true,
    shopSigns: ['#9c2d25', '#1f4b52', '#c48a25', '#274568', '#37613d', '#d8cbb6'],
    lamp: 'modern',
    trees: 'broadleaf',
    skylineBias: 1.15,
  }),
  rio: baseStyle({
    id: 'rio',
    walls: {
      [FACADE_STYLES.STONE]: ['#d8ccb8', '#cbbca5', '#e0d5c3', '#c2b39d'],
      [FACADE_STYLES.BRICK]: ['#a86752', '#955947', '#b7775f', '#8d5545'],
      [FACADE_STYLES.GLASS]: ['#567591', '#66859e', '#486580', '#7c96aa'],
      [FACADE_STYLES.RIBBON]: ['#bcb9b0', '#aaa79f', '#c9c5bb'],
      [FACADE_STYLES.STUCCO]: ['#eadfce', '#e7cdbb', '#cfe0d4', '#f0e2b9', '#d7e3e8', '#e9bfae', '#dcae9e', '#f2eadf'],
      [FACADE_STYLES.TILE]: ['#cac5ba', '#b9b4a9', '#d7d2c7'],
      [FACADE_STYLES.CORRUGATED]: ['#c9c8c2'],
      [FACADE_STYLES.DARK_BRICK]: ['#72493e', '#644137'],
    },
    roofs: {
      flat: ['#565759', '#64635f', '#70706c'],
      zinc: ['#62707a'],
      tile: ['#b16448', '#a45940', '#bc7252', '#8f523e'],
      metal: ['#8a9398'],
      slate: ['#50555b'],
    },
    lowMix: { 4: 48, 1: 18, 0: 20, 7: 6, 5: 8 },
    tallMix: { 2: 36, 5: 26, 3: 20, 4: 12, 0: 6 },
    mansard: 0,
    tileRoof: 0.46,
    slateRoof: 0.04,
    waterTowers: 0.02,
    balconies: true,
    shopSigns: ['#1c6b5a', '#c25a2a', '#2b4e7d', '#b4373e', '#d7a12f', '#e9e0cf'],
    lamp: 'modern',
    trees: 'palm',
    skylineBias: 1.05,
  }),
  reykjavik: baseStyle({
    id: 'reykjavik',
    walls: {
      [FACADE_STYLES.STONE]: ['#b9b6af', '#c7c3ba', '#a9a7a2', '#d2cec5'],
      [FACADE_STYLES.BRICK]: ['#92574a', '#a16656', '#7e4a40'],
      [FACADE_STYLES.GLASS]: ['#597389', '#698399', '#4a647a'],
      [FACADE_STYLES.RIBBON]: ['#b4b4b0', '#a3a5a3', '#c5c3bd'],
      [FACADE_STYLES.STUCCO]: ['#dedbd2', '#c9c7c0', '#e7e3da', '#b7b6b2', '#d2cfc6'],
      [FACADE_STYLES.TILE]: ['#c2c0ba', '#b0afab', '#d0cdc6'],
      [FACADE_STYLES.CORRUGATED]: ['#d9d5cd', '#b9483e', '#3f6482', '#4f7670', '#d2a63f', '#8d9296', '#e6e2da', '#6f4f48'],
      [FACADE_STYLES.DARK_BRICK]: ['#624a42', '#6f5148'],
    },
    roofs: {
      flat: ['#5a5c5f', '#666867', '#71716e'],
      zinc: ['#66747e'],
      tile: ['#a65945', '#b56650'],
      metal: ['#b4493f', '#3f6c83', '#4f7a6e', '#d7a73f', '#d9d6ce', '#55785a', '#8c4b45'],
      slate: ['#4b525c'],
    },
    lowMix: { 6: 48, 4: 26, 3: 10, 7: 8, 1: 8 },
    tallMix: { 2: 32, 5: 26, 3: 22, 6: 10, 4: 10 },
    mansard: 0,
    tileRoof: 0.02,
    metalRoof: 0.78,
    slateRoof: 0,
    waterTowers: 0,
    balconies: true,
    shopSigns: ['#b5392f', '#2f5d78', '#d09c2e', '#3a6f63', '#e4dfd4', '#744a40'],
    lamp: 'modern',
    trees: 'nordic',
    skylineBias: 0.75,
  }),
  'cape-town': baseStyle({
    id: 'cape-town',
    walls: {
      [FACADE_STYLES.STONE]: ['#c9bda8', '#d5c9b4', '#b9ad98', '#ddd2be'],
      [FACADE_STYLES.BRICK]: ['#97604c', '#a66c54', '#84513f', '#b37c62'],
      [FACADE_STYLES.GLASS]: ['#53708b', '#627e97', '#44607a', '#7791a5'],
      [FACADE_STYLES.RIBBON]: ['#aeafa9', '#bfbdb5', '#979b9c'],
      [FACADE_STYLES.STUCCO]: ['#e9dfd0', '#e4c4b8', '#f0d9ae', '#c9dccb', '#c6d9e4', '#e6b9a8', '#f2e6d5', '#d9c6a4', '#c7b7cf'],
      [FACADE_STYLES.TILE]: ['#c6c3bb', '#b4b2ac', '#d6d2c9'],
      [FACADE_STYLES.CORRUGATED]: ['#c7c6c0'],
      [FACADE_STYLES.DARK_BRICK]: ['#6d4a3e', '#7b5345'],
    },
    roofs: {
      flat: ['#53565a', '#616364', '#6d6a65'],
      zinc: ['#62707a'],
      tile: ['#a95c42', '#b56a4c', '#97523c'],
      metal: ['#8c959b', '#b55a4c'],
      slate: ['#4a525c'],
    },
    lowMix: { 4: 46, 0: 22, 1: 16, 7: 8, 5: 8 },
    tallMix: { 2: 38, 5: 26, 3: 20, 4: 10, 0: 6 },
    mansard: 0,
    tileRoof: 0.24,
    slateRoof: 0.06,
    waterTowers: 0.05,
    balconies: true,
    shopSigns: ['#b2382c', '#2e5a78', '#d09a2c', '#337265', '#7b3a5e', '#e6dccb'],
    lamp: 'modern',
    trees: 'broadleaf',
    skylineBias: 0.9,
  }),
  rome: baseStyle({
    id: 'rome',
    walls: {
      [FACADE_STYLES.STONE]: ['#cdbb9f', '#d7c6aa', '#c1ae92', '#e0d0b6', '#c8b497'],
      [FACADE_STYLES.BRICK]: ['#9d5d47', '#ad6b51', '#8a503d', '#b6785c'],
      [FACADE_STYLES.GLASS]: ['#5b7286', '#6a8194', '#4c6378'],
      [FACADE_STYLES.RIBBON]: ['#b4b0a6', '#a39f96', '#c2beb3'],
      [FACADE_STYLES.STUCCO]: ['#d8b27e', '#cf9c6a', '#e3c9a1', '#c58a62', '#e2d3b6', '#d6a577', '#b87a57', '#e8d5b3', '#c99b78'],
      [FACADE_STYLES.TILE]: ['#c6bca9', '#b6ab98', '#d4c9b5'],
      [FACADE_STYLES.CORRUGATED]: ['#c8c0b0'],
      [FACADE_STYLES.DARK_BRICK]: ['#7b503f', '#6b4638'],
    },
    roofs: {
      flat: ['#5b5955', '#68645e', '#74706a'],
      zinc: ['#66727b'],
      tile: ['#b06243', '#a5583d', '#bc7050', '#995039', '#c27c59'],
      metal: ['#8c908f'],
      slate: ['#4d5053'],
    },
    lowMix: { 4: 52, 0: 30, 1: 10, 7: 6, 5: 2 },
    tallMix: { 0: 38, 4: 28, 2: 16, 3: 12, 5: 6 },
    mansard: 0,
    tileRoof: 0.62,
    slateRoof: 0.02,
    waterTowers: 0,
    balconies: true,
    shopSigns: ['#8a3123', '#a6691f', '#31533f', '#6c3f27', '#c7a35c', '#374e63'],
    lamp: 'classic',
    trees: 'broadleaf',
    skylineBias: 0.8,
  }),
  singapore: baseStyle({
    id: 'singapore',
    walls: {
      [FACADE_STYLES.STONE]: ['#c6c0b4', '#d1cbc0', '#b8b2a7', '#dad4c9'],
      [FACADE_STYLES.BRICK]: ['#9a614d', '#a96c55', '#875343'],
      [FACADE_STYLES.GLASS]: ['#4c6e89', '#5c7f99', '#3e5f7c', '#6f8fa7', '#84a3b6', '#456881'],
      [FACADE_STYLES.RIBBON]: ['#aaaba7', '#bbbab4', '#939799', '#c6c3bb'],
      [FACADE_STYLES.STUCCO]: ['#e6dccb', '#d6c6b1', '#eee3d3', '#cbb6a0', '#e0cfb8', '#c1d3c8', '#e8c8ba'],
      [FACADE_STYLES.TILE]: ['#d3cfc6', '#bfbcb4', '#e0dcd3', '#a8aaa8', '#c6c4be'],
      [FACADE_STYLES.CORRUGATED]: ['#c5c5c0'],
      [FACADE_STYLES.DARK_BRICK]: ['#704b40', '#7e5547'],
    },
    roofs: {
      flat: ['#4a4e53', '#575a5e', '#63625f', '#6d6e6b'],
      zinc: ['#606d77'],
      tile: ['#9b5a43', '#aa664c'],
      metal: ['#849096', '#a5a7a5'],
      slate: ['#464d56'],
    },
    lowMix: { 4: 30, 5: 26, 3: 16, 1: 14, 0: 10, 7: 4 },
    tallMix: { 2: 44, 5: 26, 3: 18, 4: 7, 0: 5 },
    mansard: 0,
    tileRoof: 0.08,
    slateRoof: 0,
    waterTowers: 0,
    balconies: true,
    shopSigns: ['#b82d27', '#1f527a', '#dca028', '#237463', '#e8e1d3', '#8e2c50'],
    lamp: 'modern',
    trees: 'palm',
    skylineBias: 1.4,
  }),
};

/** Places in Lee County share one local style and set of street furniture. */
const FLORIDA = new Set(['fort-myers', 'cape-coral', 'fort-myers-beach', 'sanibel', 'bell-tower', 'matlacha', 'coconut-point', 'estero', 'alico', 'bonita-springs', 'bonita-beach']);
/** The key a place uses in every per-city style table. */
export const styleId = (cityId: string): string => (FLORIDA.has(cityId) ? 'florida' : cityId);

export function getCityArch(id: string): CityArchStyle {
  const cityId = styleId(id);
  if (id === 'matlacha') return MATLACHA;
  return CITY_ARCH[cityId] || CITY_ARCH.generic || baseStyle({});
}

// Southwest Florida: painted stucco over concrete block, low roofs, hardly any brick or stone.
CITY_ARCH.florida = baseStyle({
  id: 'florida',
  walls: {
    [FACADE_STYLES.STONE]: ['#d9d2c4', '#cfc6b4', '#e0dacd'],
    [FACADE_STYLES.BRICK]: ['#9a6450', '#a87460', '#8d5a49'],
    [FACADE_STYLES.GLASS]: ['#58707c', '#6b828c', '#4c616e'],
    [FACADE_STYLES.RIBBON]: ['#cfcac0', '#bdb9b0', '#d8d3c8'],
    [FACADE_STYLES.STUCCO]: ['#e6dfd0', '#ddd0b8', '#efeadf', '#d8c7a9', '#e8d9bd', '#cdd4cf', '#e3cdb5', '#d5dbdb', '#f0ece4', '#d9bfa2', '#c9c3b6', '#e9dcc9'],
    [FACADE_STYLES.TILE]: ['#ddd8cd', '#cdc8bd', '#e6e2d9'],
    [FACADE_STYLES.CORRUGATED]: ['#d5d7d4', '#c3ccd0', '#e2e2de'],
    [FACADE_STYLES.DARK_BRICK]: ['#7c5546', '#8a6352'],
  },
  roofs: {
    flat: ['#c9c7c1', '#b7b5af', '#d6d4ce', '#a5a39d'],
    zinc: ['#aab3b8'],
    tile: ['#b06c4c', '#a8745a', '#c08a68'],
    metal: ['#c9ced0', '#b4bdc1', '#8fa3a8'],
    slate: ['#77716a', '#8b847a', '#66625d', '#9a9186'],
  },
  lowMix: { 4: 86, 5: 6, 6: 3, 1: 3, 0: 2 },
  tallMix: { 4: 52, 5: 22, 3: 16, 2: 10 },
  tileRoof: 0, metalRoof: 0, slateRoof: 0, waterTowers: 0,
  balconies: false,
  shopSigns: ['#1f6f8b', '#c0452f', '#2f7a5c', '#d9a23a', '#27435f', '#e7e2d6'],
  lamp: 'cobra',
  trees: 'palm',
  skylineBias: 0.2,
});

/** The village repainted itself in every colour of the paint shop. */
const MATLACHA: CityArchStyle = {
  ...CITY_ARCH.florida,
  walls: { ...CITY_ARCH.florida.walls, [FACADE_STYLES.STUCCO]: ['#58b3ad', '#e6dfd0', '#e39a8c', '#efeadf', '#e9cd74', '#d8c7a9', '#a3c98a', '#f0ece4', '#e8d9bd', '#d99a62', '#86b6d3', '#efe3c4', '#d98fae', '#e4e6e2', '#8fc9ba', '#c9d6da'] },
};

// Make sure the generic fallback is registered for live-fetched cities.
CITY_ARCH.generic = baseStyle({ id: 'generic' });

/** Choose a facade archetype from low/tall mixes using a deterministic random number in [0,1). */
export function pickFacadeStyle(arch: CityArchStyle, h: number, area: number, rnd: number): number {
  const mix = h >= 26 ? arch.tallMix : arch.lowMix;
  let total = 0;
  const entries = Object.entries(mix).filter(([, w]) => (w || 0) > 0);
  for (const [, w] of entries) total += w || 0;
  if (total <= 0) return FACADE_STYLES.STUCCO;
  let r = rnd * total;
  let chosen = Number(entries[0][0]);
  for (const [k, w] of entries) {
    r -= w || 0;
    if (r <= 0) { chosen = Number(k); break; }
  }
  // Skinny little sheds should not become glass curtain towers.
  if (area < 60 && h < 30 && chosen === FACADE_STYLES.GLASS) chosen = FACADE_STYLES.STUCCO;
  return chosen;
}

/** Pick a base hex palette colour for a facade style (falls back to stucco if missing). */
export function styleWallPalette(arch: CityArchStyle, style: number): string[] {
  return arch.walls[style] || arch.walls[FACADE_STYLES.STUCCO] || ['#cfc4b2'];
}

export function dominantRoadHeading(raw: RawCityData): number {
  // Length-weighted doubled-angle average gives the dominant street grid orientation modulo 90°.
  let sx = 0, sy = 0;
  for (const r of raw.roads) {
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const dx = r.p[i + 2] - r.p[i], dy = r.p[i + 3] - r.p[i + 1];
      const len = Math.hypot(dx, dy);
      if (len < 2) continue;
      const a = Math.atan2(dy, dx);
      sx += Math.cos(a * 4) * len;
      sy += Math.sin(a * 4) * len;
    }
  }
  return Math.atan2(sy, sx) / 4;
}
