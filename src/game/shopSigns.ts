import * as THREE from 'three';
import type { CityArchStyle } from './cityStyle';

/* ------------------------------------------------------------------ *
 *  Shop-sign atlas: real shop names painted once per city onto a      *
 *  canvas, sampled by the facade shader so every storefront fascia    *
 *  carries legible lettering instead of abstract blocks.              *
 * ------------------------------------------------------------------ */

export const SHOP_ATLAS_COLS = 5;
export const SHOP_ATLAS_ROWS = 16;
const CELL_W = 384;
const CELL_H = 64;
/** Mapped business names use smaller cells below the generic directory. */
const REAL_SCALE = 0.375;
const REAL_COLS = 13, REAL_ROWS = 128;
export const MAX_REAL_SIGNS = REAL_COLS * REAL_ROWS;

export interface ShopSignAtlas {
  texture: THREE.CanvasTexture;
  /** Share of the atlas height used by the generic directory. */
  span: number;
  /** Atlas rectangle [u0, v0, u1, v1] of each mapped business name. */
  cells: Map<string, [number, number, number, number]>;
}

const LATIN = '"Arial Narrow", "Helvetica Neue", Arial, "Segoe UI", sans-serif';
const JP = '"Yu Gothic", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Meiryo", "MS Gothic", sans-serif';
const CJK = '"Microsoft YaHei", "SimHei", "PingFang SC", "Noto Sans SC", "Yu Gothic", sans-serif';

const FONT_SETS: Record<string, string[]> = {
  latin: [
    '700 40px "Arial Black", "Arial", sans-serif',
    '700 40px "Impact", "Arial Narrow", sans-serif',
    '700 38px Georgia, "Times New Roman", serif',
    'italic 700 38px Georgia, "Times New Roman", serif',
    '600 38px "Trebuchet MS", "Segoe UI", sans-serif',
    '700 38px "Verdana", "Segoe UI", sans-serif',
    '700 36px "Franklin Gothic Medium", "Arial Narrow", sans-serif',
    '700 38px "Century Gothic", "Trebuchet MS", sans-serif',
    '700 38px "Rockwell", Georgia, serif',
    'italic 600 36px "Palatino Linotype", "Book Antiqua", Georgia, serif',
    '700 36px "Courier New", Consolas, monospace',
    '600 38px "Segoe UI", "Helvetica Neue", Arial, sans-serif',
    'italic 700 40px "Segoe Script", "Brush Script MT", "Lucida Handwriting", cursive',
    '700 36px "Bahnschrift", "DIN Alternate", "Arial Narrow", sans-serif',
    '700 38px "Cambria", Georgia, serif',
    '700 36px "Candara", "Segoe UI", sans-serif',
  ],
  jp: [
    `700 40px ${JP}`, `900 40px ${JP}`, `700 38px "Yu Mincho", "Hiragino Mincho ProN", "MS Mincho", serif`, `500 40px ${JP}`,
  ],
  cjk: [
    `700 40px ${CJK}`, `900 40px ${CJK}`, `700 38px "SimSun", "Songti SC", serif`, `500 40px ${CJK}`,
  ],
};

const NAMES: Record<string, string[]> = {
  florida: [
    'SEAFOOD', 'BAIT & TACKLE', 'SURF SHOP', 'REALTY', 'DENTAL', 'NAILS', 'PIZZA', 'SUBS', 'TACOS', 'CUBAN CAFE',
    'POOL SUPPLY', 'BOAT RENTALS', 'GOLF CARTS', 'BIKE RENTALS', 'ICE CREAM', 'RAW BAR', 'TIKI BAR', 'GRILL', 'PHARMACY', 'BARBER',
    'HAIR SALON', 'INSURANCE', 'ATTORNEY', 'TITLE & ESCROW', 'CIGARS', 'WINE & SPIRITS', 'BAKERY', 'COFFEE', 'GALLERY', 'GIFTS',
    'BEACHWEAR', 'JEWELRY', 'ANTIQUES', 'FLOORING', 'BLINDS', 'PET GROOMING', 'VET', 'CHIROPRACTIC', 'EYE CARE', 'YOGA',
    'LAUNDRY', 'AUTO PARTS', 'TIRES', 'MARINE', 'HARDWARE', 'THRIFT', 'BOOKS', 'BBQ', 'WINGS', 'BREAKFAST',
  ],
  'new-york': [
    'DELI', 'PIZZA', 'COFFEE', 'BOOKS', 'PHARMACY', 'BAGELS', 'BARBER', 'LAUNDROMAT', 'GROCERY', 'LIQUOR',
    'FLOWERS', 'BAKERY', 'JEWELRY', 'ELECTRONICS', 'NAILS', 'TAILOR', 'HARDWARE', 'RECORDS', 'CAMERA', 'DINER',
    'SUSHI', 'NOODLES', 'TACOS', 'BURGERS', 'OPTICAL', 'SHOES', 'CLOTHING', 'FURNITURE', 'GALLERY', 'THEATRE',
    'HOTEL', 'BANK', 'CAFE', 'PUB', 'JAZZ', 'COMICS', 'TOYS', 'PET SHOP', 'WINE', 'CHEESE',
    'PASTA', 'DUMPLINGS', 'RAMEN', 'CURRY', 'THAI', 'KOREAN BBQ', 'CHINESE FOOD', 'CLEANERS', 'LOCKSMITH', 'PRINT & COPY',
    'CELL PHONES', 'SMOKE SHOP', 'TATTOO', 'GYM', 'YOGA', 'MUSIC', 'ART SUPPLIES', 'STATIONERY', 'NEWS', 'CHOCOLATE',
    'ICE CREAM', 'JUICE', 'SANDWICHES', 'SEAFOOD', 'STEAKHOUSE', 'BBQ', 'TAPAS', 'CREPERIE', 'SALAD', 'SOUP',
  ],
  paris: [
    'BOULANGERIE', 'PATISSERIE', 'CAFÉ', 'BRASSERIE', 'BISTRO', 'TABAC', 'PHARMACIE', 'BOUCHERIE', 'FROMAGERIE', 'FLEURISTE',
    'LIBRAIRIE', 'COIFFEUR', 'BIJOUTERIE', 'CHOCOLATERIE', 'CAVE À VINS', 'MODE', 'CHAUSSURES', 'OPTIQUE', 'BANQUE', 'HÔTEL',
    'RESTAURANT', 'TRAITEUR', 'ÉPICERIE', 'QUINCAILLERIE', 'CORDONNERIE', 'PRESSING', 'IMMOBILIER', 'ASSURANCE', 'VOYAGES', 'PARFUMERIE',
    'JOUETS', 'SPORTS', 'MUSIQUE', 'PHOTO', 'INFORMATIQUE', 'TÉLÉPHONE', 'TABAC PRESSE', 'AUTO ÉCOLE', 'GARAGE', 'GLACIER',
    'CRÊPERIE', 'PIZZERIA', 'SUSHI', 'FLEURS', 'PAPIETERIE', 'HORLOGERIE', 'DROGUERIE', 'MERCERIE', 'ANTIQUITÉS', 'GALERIE',
    'BOULANGER', 'CONFITURERIE', 'SALON DE THÉ', 'VINS FINS', 'CHARCUTERIE', 'POISSONNERIE', 'PRIMEUR', 'HERBORISTERIE', 'ESTHÉTIQUE', 'ONGLERIE',
  ],
  london: [
    'PUB', 'CHEMIST', 'NEWSAGENT', 'OFF LICENCE', 'GREENGROCER', 'BUTCHER', 'BAKER', 'BOOKSHOP', 'CHARITY SHOP', 'CAFE',
    'TEA ROOMS', 'FISH & CHIPS', 'CURRY', 'NAIL BAR', 'BARBER', 'HAIRDRESSER', 'DRY CLEANERS', 'LAUNDERETTE', 'TAILOR', 'COBBLER',
    'JEWELLER', 'OPTICIAN', 'FLORIST', 'GROCER', 'DELI', 'WINE SHOP', 'RESTAURANT', 'BISTRO', 'PIZZERIA', 'KEBAB',
    'BURGERS', 'SANDWICHES', 'COFFEE', 'BANK', 'POST OFFICE', 'ESTATE AGENT', 'TRAVEL', 'PHARMACY', 'DENTAL', 'VET',
    'GYM', 'RECORDS', 'CYCLES', 'HARDWARE', 'ELECTRICALS', 'MOBILE PHONES', 'COMPUTERS', 'PRINT', 'PHOTO', 'GALLERY',
    'THEATRE', 'CINEMA', 'HOTEL', 'BETTING', 'PAWNBROKERS', 'CARPET', 'FURNITURE', 'KITCHENS', 'BATHROOMS', 'GARDEN CENTRE',
  ],
  tokyo: [
    'ラーメン', 'カフェ', '居酒屋', '寿司', '焼肉', '薬', '本', '酒', '定食', '喫茶',
    'そば', 'うどん', '天ぷら', 'カレー', '焼鳥', '中華', '歯科', '眼科', '美容室', '理容',
    '不動産', '銀行', '郵便局', 'コンビニ', 'スーパー', '花', '時計', '眼鏡', '写真', '古着',
    '楽器', '映画', 'カラオケ', 'ホテル', '温泉', '整体', '薬局', '弁当', 'パン', 'ケーキ',
    '和菓子', '精肉', '鮮魚', '青果', 'たばこ', 'クリーニング', '修理', '中古', '買取', '学習塾',
    '英会話', 'ネイル', 'マッサージ', '整骨院', 'ITALIAN', 'RAMEN', 'BAR', 'COFFEE', 'BOOKS', 'MUSIC',
    'DRUG', 'KARAOKE', 'SAKE', 'SUSHI', 'YAKINIKU', 'IZAKAYA', '24H', 'HOTEL', 'TEA', 'CAFE',
  ],
  sydney: [
    'CAFE', 'BOTTLE SHOP', 'NEWSAGENT', 'BAKERY', 'BUTCHER', 'GREENGROCER', 'PHARMACY', 'BOOKSHOP', 'OP SHOP', 'SURF SHOP',
    'FISH & CHIPS', 'THAI', 'VIETNAMESE', 'SUSHI', 'PIZZA', 'BURGERS', 'COFFEE', 'GELATO', 'BAR', 'PUB',
    'TAB', 'LOTTO', 'POST', 'BANK', 'TRAVEL', 'REAL ESTATE', 'HAIR', 'NAILS', 'TATTOO', 'GYM',
    'YOGA', 'BIKES', 'HARDWARE', 'ELECTRONICS', 'MOBILE', 'COMPUTERS', 'PRINT', 'PHOTO', 'FLORIST', 'JEWELLERY',
    'OPTOMETRIST', 'DENTAL', 'MEDICAL', 'VET', 'LAUNDRY', 'DRY CLEAN', 'TAILOR', 'SHOES', 'FASHION', 'SPORTS',
    'TOYS', 'MUSIC', 'RECORDS', 'ART', 'GALLERY', 'DUMPLINGS', 'NOODLES', 'RAMEN', 'SALADS', 'JUICE',
  ],
  rio: [
    'PADARIA', 'FARMÁCIA', 'LANCHONETE', 'BAR', 'CAFÉ', 'RESTAURANTE', 'PIZZARIA', 'CHURRASCARIA', 'SORVETERIA', 'AÇAÍ',
    'MERCADINHO', 'MERCEARIA', 'AÇOUGUE', 'PEIXARIA', 'HORTIFRUTI', 'FLORICULTURA', 'LIVRARIA', 'PAPELARIA', 'CÂMBIO', 'HOTEL',
    'POUSADA', 'CABELEIREIRO', 'BARBEARIA', 'MANICURE', 'ESTÉTICA', 'ACADEMIA', 'LAVANDERIA', 'SAPATARIA', 'ÓTICA', 'JOALHERIA',
    'RELÓGIOS', 'ELETRÔNICOS', 'CELULARES', 'INFORMÁTICA', 'FOTOS', 'DISCOS', 'ESPORTES', 'BRINQUEDOS', 'MODA', 'CALÇADOS',
    'PERFUMARIA', 'COSMÉTICOS', 'TABACARIA', 'LOTERIA', 'CORREIOS', 'IMOBILIÁRIA', 'SEGUROS', 'VIAGENS', 'AUTO ESCOLA', 'OFICINA',
    'CONVENIÊNCIA', 'PASTELARIA', 'DELICATESSEN', 'CHOCOLATES', 'PRESENTES', 'DECORAÇÃO', 'MÓVEIS', 'FERRAGENS', 'CHAVEIRO', 'GRÁFICA',
    'BICICLETAS', 'PEÇAS', 'ACESSÓRIOS', 'TAPIOCARIA', 'CREPERIA', 'EMPÓRIO', 'BOMBONIERE', 'COLCHÕES', 'ELETRODOMÉSTICOS', 'MATERIAL DE CONSTRUÇÃO',
  ],
  reykjavik: [
    'BÓKABÚÐ', 'KAFFIHÚS', 'BAKARÍ', 'MATVÖRUR', 'APÓTEK', 'HÁRSTOFA', 'RAKSTOFAN', 'FATNAÐUR', 'SKÓR', 'GJAFAVARA',
    'BLÓM', 'VÍNBÚÐ', 'TAKI', 'PIZZA', 'HAMBURGARI', 'SUSHI', 'INDIAN', 'THAI', 'KÍNA', 'VEGAN',
    'SÚPA', 'BAR', 'HÓTEL', 'BÍLALEIGA', 'HJÓL', 'ÚTIVIST', 'SPORT', 'TÓNLIST', 'GITARAR', 'LJÓSMYNDIR',
    'BANK', 'PÓSTHÚS', 'TRYGGINGAR', 'FASTEIGNASALA', 'FERÐASKRIFSTOFA', 'TANNLÆKNIR', 'LÆKNIR', 'DÝRALÆKNIR', 'ÞVOTTAHÚS', 'LÖGFRÆÐINGAR',
    'LISTASAFN', 'GALLERÍ', 'BÍÓ', 'LEIKHÚS', 'BÓKASAFN', 'SUNDLAUG', 'LÍKAMSRÆKT', 'JÓGA', 'NUDD', 'SKARTGRIPIR',
    'KLUKKUR', 'GLERAUGU', 'RAFTÆKI', 'TÖLVUR', 'SÍMAR', 'LJÓS', 'HÚSGÖGN', 'MÁLNING', 'BYGGINGAVÖRUR', 'VERKFÆRI',
    'BÍLAPARTAR', 'DEKK', 'BÍLAVIRKSTÆÐI', 'BENSÍNSTÖÐ', 'HEILSA', 'LÍFRÆNT', 'GRÆNMETI', 'OSTAR', 'KJÖT', 'FISKUR',
  ],
  'cape-town': [
    'CAFE', 'COFFEE', 'BAKERY', 'BUTCHERY', 'PHARMACY', 'BOOKSHOP', 'CLOTHING', 'SHOES', 'GIFTS', 'CURIO',
    'WINE', 'PUB', 'GRILL', 'SEAFOOD', 'SUSHI', 'BURGERS', 'PIZZA', 'CAPPUCCINO', 'ROOIBOS', 'BILTONG',
    'VLEIS', 'BROOD', 'KOFFIE', 'APTEEK', 'BOEKWINKEL', 'KLERE', 'SKOENE', 'GESKENKE', 'WYN', 'KROEG',
    'RESTAURANT', 'HAARKAPPER', 'TANDARTS', 'DOKTER', 'VEEARTS', 'BANK', 'POS', 'EIENDOM', 'REIS', 'VERSEKERING',
    'MOTOR', 'ONDERDELE', 'FIETS', 'SPOR', 'MUSIEK', 'FOTO', 'REKENAARS', 'TELEFONE', 'ELEKTRIES', 'MEUBELS',
    'VERF', 'BOU', 'YSTER', 'SLEUTELS', 'DRUKKERY', 'WASGOED', 'SKOENMAKER', 'JUWELIER', 'OOGKUNDIGE', 'GESONDHEID',
    'CHISA NYAMA', 'KOTA', 'VETKOEK', 'BOEREWORS', 'BRAAI', 'MARKET', 'GALLERY', 'CRAFT', 'TOYS', 'OUTDOOR',
    'CAMPING', 'SURF', 'DIVE', 'CYCLE', 'GYM', 'SPA', 'NAILS', 'BARBER', 'TATTOO', 'HARDWARE',
  ],
  rome: [
    'BAR', 'CAFFÈ', 'PIZZA', 'TRATTORIA', 'OSTERIA', 'ENOTECA', 'GELATERIA', 'PASTICCERIA', 'PANIFICIO', 'MACELLERIA',
    'PESCHERIA', 'FRUTTA E VERDURA', 'FARMACIA', 'TABACCHERIA', 'EDICOLA', 'LIBRERIA', 'CARTOLERIA', 'FERRAMENTA', 'FIORI', 'GIOIELLERIA',
    'OTTICA', 'ALIMENTARI', 'ABBIGLIAMENTO', 'CALZATURE', 'PELLETTERIA', 'ESTETISTA', 'PARRUCCHIERE', 'LAVANDERIA', 'IMMOBILIARE', 'ASSICURAZIONI',
    'AGENZIA VIAGGI', 'BANCA', 'HOTEL', 'RISTORANTE', 'PIZZERIA', 'SUSHI', 'HAMBURGER', 'KEBAB', 'CINESE', 'INDIANO',
    'GELATO', 'CIOCCOLATO', 'VINO', 'SALUMI', 'FORMAGGI', 'PANE', 'BISCOTTI', 'TORREFAZIONE', 'CAMBIO', 'POSTE',
    'TELEFONIA', 'INFORMATICA', 'ELETTRONICA', 'FOTOGRAFIA', 'MUSICA', 'STRUMENTI', 'SPORT', 'GIOCATTOLI', 'ARTICOLI REGALO', 'BRICOLAGE',
    'COLORE', 'TENDE', 'ARREDAMENTO', 'LAMPADE', 'CERAMICHE', 'ANTIQUARIATO', 'GALLERIA', 'CINEMA', 'TEATRO', 'MUSEO',
  ],
  singapore: [
    'KOPI', 'KOPITIAM', 'HAWKER', 'FOOD COURT', 'CAFE', 'BAKERY', 'PATISSERIE', 'PROVISION SHOP', 'MINIMART', 'SUPERMARKET',
    'PHARMACY', 'MEDICAL HALL', 'OPTICAL', 'WATCH', 'JEWELLERY', 'GOLD', 'FASHION', 'BOUTIQUE', 'TAILOR', 'SHOES',
    'BAGS', 'PERFUME', 'COSMETICS', 'SALON', 'BARBER', 'SPA', 'MASSAGE', 'NAIL', 'LAUNDRY', 'FLORIST',
    'BOOKS', 'STATIONERY', 'TOYS', 'SPORTS', 'MUSIC', 'ELECTRONICS', 'MOBILE', 'COMPUTERS', 'CAMERA', 'PHOTO',
    'PRINT', 'TRAVEL', 'MONEY CHANGER', 'BANK', 'INSURANCE', 'PROPERTY', 'CLINIC', 'DENTAL', 'VET', 'GYM',
    'YOGA', 'TUITION', 'HOTEL', 'BAR', 'BISTRO', 'RESTAURANT', 'SEAFOOD', 'CHILLI CRAB', 'LAKSA', 'NASI PADANG',
    'TEH TARIK', 'SATAY', 'BBQ', 'HOTPOT', 'SUSHI', 'RAMEN', 'DIM SUM', 'PASTA', 'PIZZA', 'BURGER',
    'JUICE', 'BUBBLE TEA', 'GELATO', 'CAKE', 'DESSERT', '咖啡', '茶餐厅', '面包', '药房', '中药',
    '眼镜', '钟表', '珠宝', '金行', '服装', '裁缝', '鞋', '包', '香水', '发廊',
    '按摩', '洗衣', '花店', '书店', '文具', '玩具', '电器', '手机', '电脑', '相机',
    '旅行社', '兑换', '银行', '保险', '房地产', '诊所', '牙科', '健身', '瑜伽', '补习',
    '酒店', '酒吧', '餐厅', '海鲜', '火锅', '寿司', '拉面', '点心', '披萨', '汉堡',
    '果汁', '珍珠奶茶', '冰淇淋', '蛋糕', '甜品', 'RESTORAN', 'KEDAI', 'WARUNG', 'MAMAK', 'SOTO',
  ],
  generic: [
    'CAFE', 'BAKERY', 'BOOKS', 'PHARMACY', 'GROCERY', 'RESTAURANT', 'BAR', 'HOTEL', 'BANK', 'FLOWERS',
    'SHOES', 'CLOTHING', 'JEWELRY', 'OPTICAL', 'HARDWARE', 'ELECTRONICS', 'MOBILE', 'COMPUTERS', 'PRINT', 'PHOTO',
    'TAILOR', 'BARBER', 'HAIR', 'NAILS', 'LAUNDRY', 'CLEANERS', 'TOYS', 'SPORTS', 'MUSIC', 'RECORDS',
    'PIZZA', 'SUSHI', 'BURGERS', 'COFFEE', 'ICE CREAM', 'WINE', 'DELI', 'MARKET', 'GALLERY', 'THEATRE',
  ],
};

const BG_EXTRA = ['#f1ede2', '#16191d', '#1c2a48', '#7a1f1c', '#0f3b2c', '#2b2b2b', '#e8d9b0', '#243447'];
const FG = ['#ffffff', '#f4ecd8', '#111315', '#d9b45c', '#f7f3ea'];

function pick<T>(arr: T[], i: number, salt: number): T {
  // Avoid short palette cycles when its size is a multiple of the stride.
  const n = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca6b);
  return arr[((n ^ (n >>> 16)) >>> 0) % arr.length];
}

// Shape cues remain readable at distances where the lettering drops below a pixel per stroke.
function tradeMark(name: string): string | null {
  if (/^(PHARMAC[YIE]+|CHEMIST|FARM[ÁA]CIA|APÓTEK|APTEEK|薬局?|药房|中药|DRUG)$/.test(name))
    return 'M-6 -17H6V-6H17V6H6V17H-6V6H-17V-6H-6Z';
  if (/^(COFFEE|CAF[ÉE]|CAFFÈ|KOPI(TIAM)?|TEA( ROOMS)?|KAFFIHÚS|KOFFIE|カフェ|喫茶|咖啡)$/.test(name))
    return 'M-16 -5H10V0Q10 12 -3 12Q-16 12 -16 0Z M10 -4H12Q23 -4 17 4Q15 7 8 7L9 4Q16 4 15 0Q15 -1 10 -1Z M-18 14H15V17H-18Z M-9 -8L-11 -17H-7L-5 -8Z M-1 -8L1 -17H5L3 -8Z';
  if (/^(BOOKS(HOP)?|LIBRAIRIE|LIBRERIA|LIVRARIA|BÓKABÚÐ|BOEKWINKEL|本|书店)$/.test(name))
    return 'M-18 -14Q-9 -16 -2 -10V15Q-8 10 -18 11Z M18 -14Q9 -16 2 -10V15Q8 10 18 11Z';
  if (/^(OPTICAL|OPTIQUE|OPTICIAN|OPTOMETRIST|OTTICA|ÓTICA|GLERAUGU|眼鏡|眼镜)$/.test(name))
    return 'M-20 0Q0 -25 20 0Q0 25 -20 0Z M-8 0A8 8 0 1 0 8 0A8 8 0 1 0 -8 0 M-4 0A4 4 0 1 0 4 0A4 4 0 1 0 -4 0';
  return null;
}

function hasNonLatin(s: string): 'jp' | 'cjk' | null {
  for (const ch of s) {
    const c = ch.codePointAt(0) || 0;
    if (c >= 0x3040 && c <= 0x30ff) return 'jp';
    if (c >= 0x4e00 && c <= 0x9fff) return 'cjk';
  }
  return null;
}

/**
 * Build the per-city shop-sign atlas. Returns null when the 2D canvas is unavailable.
 * The atlas is fully deterministic for a given city.
 */
export function makeShopSignAtlas(arch: CityArchStyle, realNames: string[] = []): ShopSignAtlas | null {
  if (typeof document === 'undefined') return null;
  const names = NAMES[arch.id] || NAMES.generic;
  const canvas = document.createElement('canvas');
  canvas.width = SHOP_ATLAS_COLS * CELL_W;
  const genericH = SHOP_ATLAS_ROWS * CELL_H;
  const real = realNames.slice(0, MAX_REAL_SIGNS);
  canvas.height = real.length ? genericH * 4 : genericH;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const bgs = [...arch.shopSigns, ...BG_EXTRA];
  const count = SHOP_ATLAS_COLS * SHOP_ATLAS_ROWS;
  const paint = (name: string, i: number, left0: number, top0: number, scale: number) => {
    const x = 0, y = 0;
    g.save();
    g.translate(left0, top0);
    g.scale(scale, scale);
    const style = (i * 3 + Math.floor(i / 5) * 2) % 5; // fascia, lightbox, serif, script, block
    const mark = tradeMark(name);
    let bg = pick(bgs, i, 1);
    let fg = pick(FG, i, 2);
    const script = hasNonLatin(name);
    let font = script ? pick(FONT_SETS[script], i, 3) : pick(FONT_SETS.latin, i, 3);
    if (style === 1) { bg = i % 2 ? '#f4f0e6' : '#fbfaf6'; fg = pick([...arch.shopSigns, '#16191d', '#7a1f1c', '#1c2a48'], i, 4); }
    else if (style === 2) { bg = pick(['#14171a', '#1b2430', '#2a1a17', '#10261f'], i, 5); fg = '#d9b45c'; if (!script) font = pick(['700 38px Georgia, "Times New Roman", serif', 'italic 700 38px Georgia, "Times New Roman", serif', '700 36px "Palatino Linotype", "Book Antiqua", Georgia, serif'], i, 6); }
    else if (style === 3 && !script) { bg = pick(['#f4f0e6', '#efe6d2', '#e9eef0', '#f6ecec'], i, 7); fg = pick(['#7a1f1c', '#1c2a48', '#0f3b2c', '#3a2a20'], i, 8); font = 'italic 700 40px "Segoe Script", "Brush Script MT", "Lucida Handwriting", cursive'; }
    else if (style === 4 && !script) { font = pick(['700 42px "Impact", "Arial Narrow", sans-serif', '900 40px "Arial Black", Arial, sans-serif', '700 42px "Bahnschrift", "Arial Narrow", sans-serif'], i, 9); }
    // Contrast guard: keep the lettering readable against its panel.
    const lum = (hex: string) => { const c = new THREE.Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };
    const dark = lum(bg) < 0.2;
    if ((Math.max(lum(bg), lum(fg)) + 0.05) / (Math.min(lum(bg), lum(fg)) + 0.05) < 3.5)
      fg = dark ? '#ffffff' : '#111315';
    g.save();
    g.beginPath();
    g.rect(x, y, CELL_W, CELL_H);
    g.clip();
    g.fillStyle = bg;
    g.fillRect(x, y, CELL_W, CELL_H);
    // Subtle panel shading: lighter top edge, darker bottom edge and a hairline border.
    const grad = g.createLinearGradient(0, y, 0, y + CELL_H);
    grad.addColorStop(0, 'rgba(255,255,255,0.10)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.16)');
    g.fillStyle = grad;
    g.fillRect(x, y, CELL_W, CELL_H);
    if (style === 1 || style === 2) {
      g.strokeStyle = style === 2 ? 'rgba(217,180,92,0.75)' : 'rgba(20,24,28,0.35)';
      g.lineWidth = 2;
      g.strokeRect(x + 5, y + 5, CELL_W - 10, CELL_H - 10);
    }
    // Fit the name into the cell.
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let size = Number(font.match(/(\d+)px/)?.[1] ?? 40);
    const maxW = CELL_W - (mark ? 90 : 34);
    for (let k = 0; k < 12; k++) {
      const m = g.measureText(name);
      if (m.width <= maxW) break;
      size -= 3;
      g.font = font.replace(/\d+px/, `${size}px`);
    }
    g.fillStyle = fg;
    if (mark) {
      const left = x + (CELL_W - Math.min(maxW, g.measureText(name).width) - 56) / 2;
      g.save();
      g.translate(left + 20, y + CELL_H / 2);
      g.fill(new Path2D(mark), 'evenodd');
      g.restore();
    } else if (style === 2) {
      // Small-caps look with flanking rules.
      const m = g.measureText(name);
      const half = m.width / 2 + 12;
      g.fillRect(x + 18, y + CELL_H / 2 - 1, Math.max(0, CELL_W / 2 - half - 18), 2);
      g.fillRect(x + CELL_W / 2 + half, y + CELL_H / 2 - 1, Math.max(0, CELL_W / 2 - half - 18), 2);
    }
    if (style === 4) {
      // Painted enamel bands and a shallow shadow below raised block lettering.
      g.fillRect(x, y + 3, CELL_W, 3);
      g.fillRect(x, y + CELL_H - 6, CELL_W, 3);
      g.shadowColor = 'rgba(0,0,0,0.45)';
      g.shadowOffsetY = 2;
    }
    g.fillText(name, x + CELL_W / 2 + (mark ? 28 : 0), y + CELL_H / 2 + 2, maxW);
    g.restore();
    g.restore();
  };
  for (let i = 0; i < count; i++) {
    // Spread longer bilingual directories over all available cells.
    const name = names[names.length > count ? Math.floor(i * names.length / count) : i % names.length];
    paint(name, i, (i % SHOP_ATLAS_COLS) * CELL_W, Math.floor(i / SHOP_ATLAS_COLS) * CELL_H, 1);
  }
  const cells: ShopSignAtlas['cells'] = new Map();
  const rw = CELL_W * REAL_SCALE, rh = CELL_H * REAL_SCALE;
  real.forEach((name, i) => {
    const x = (i % REAL_COLS) * rw, y = genericH + Math.floor(i / REAL_COLS) * rh;
    paint(name, i + count, x, y, REAL_SCALE);
    cells.set(name, [x / canvas.width, 1 - (y + rh) / canvas.height, (x + rw) / canvas.width, 1 - y / canvas.height]);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.name = 'shop-sign-atlas';
  return { texture: tex, span: genericH / canvas.height, cells };
}
