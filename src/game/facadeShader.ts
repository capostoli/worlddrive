import * as THREE from 'three';
import { getMasonry } from './surfaceAssets';

/* ================================================================
 * Facade + street-lamp shader chunks, shared by the generic building material
 * (city3d.ts) and the hand-modelled landmark layer (landmarks/kit.ts) so a
 * landmark wall gets the same interior-mapped windows, shopfronts and
 * lamp light as the buildings around it.
 * ================================================================ */

/* ================================================================ Facade shader ================================================================ */

export const FACADE_VERT_PARS = /* glsl */`
attribute vec4 aFacade;
attribute vec4 aBldg;
attribute vec2 aTangent;
attribute vec2 aAux;
varying vec4 vFacade;
varying vec4 vBldg;
varying vec3 vWPos;
varying vec3 vTanV;
varying vec2 vAux;
`;

export const FACADE_VERT_MAIN = /* glsl */`
vFacade = aFacade;
vBldg = aBldg;
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vTanV = normalize(normalMatrix * vec3(aTangent.x, 0.001, aTangent.y));
vAux = aAux;
`;

export const FACADE_FRAG_PARS = /* glsl */`
varying vec4 vFacade;
varying vec4 vBldg;
varying vec3 vWPos;
varying vec3 vTanV;
varying vec2 vAux;
uniform float uNight;
uniform float uSnow;
uniform float uLate; // 0 = shops open, 1 = the small hours
uniform float uWinGlow;
uniform float uBump;
uniform vec3 uShopA;
uniform vec3 uShopB;
uniform vec3 uShopC;
uniform vec3 uShopD;
uniform sampler2D uShopAtlas;
uniform vec2 uShopGrid;
uniform float uShopSpan; // share of the atlas height holding the generic names (mapped names fill the rest)
uniform vec3 uCanyon;
uniform float uCanyonAmt;
// Set per fragment: how strongly glass should reflect the street canyon instead of the open sky.
float wdCanyonMix = 0.0;
// Small per-pane tilt of the glass (tangent, up): real panes are never coplanar, so each mirrors a slightly different view.
vec2 wdPaneTilt = vec2(0.0);
uniform sampler2D uMasonry;
uniform float uFresh; // 1 = repainted walls and suburban houses (Florida), 0 = weathered city masonry
uniform vec2 uCanyonRoof;

float wdHash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float wdHash11(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
float wdNoise2(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wdHash21(i), wdHash21(i + vec2(1.0, 0.0)), f.x), mix(wdHash21(i + vec2(0.0, 1.0)), wdHash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float wdFbm2(vec2 p) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * wdNoise2(p); p = p * 2.03 + vec2(7.1, 3.7); a *= 0.5; }
  return v;
}
float wdRect(float x, float lo, float hi, float aa) {
  return smoothstep(lo - aa, lo + aa, x) * (1.0 - smoothstep(hi - aa, hi + aa, x));
}

/** The far side of the street as mirrored in glass: varied frontages, a roofline and window rows below the real sky. */
vec3 wdStreetMirror(vec3 r, vec3 tangent, vec3 sky) {
  float along = length(r.xz);
  float t = 19.0 / max(along, 0.05);
  float h = vWPos.y + r.y * t;
  float u = dot(vWPos.xz + r.xz * t, tangent.xz);
  float aaH = max(fwidth(h), 0.05), aaU = max(fwidth(u), 0.02);
  float id = floor(u / 17.0);
  float k = wdHash11(id * 0.713 + 4.7), k2 = wdHash11(id * 1.37 + 9.1);
  float roof = uCanyonRoof.x + uCanyonRoof.y * k;
  vec3 tone = mix(vec3(0.78, 0.74, 0.68), vec3(1.05, 0.86, 0.72), k2) * (0.7 + 0.9 * k);
  float bay = mix(2.6, 3.6, k), fl = 3.4;
  float win = wdRect(fract(u / bay), 0.28, 0.74, aaU / bay) * wdRect(fract(h / fl), 0.22, 0.8, aaH / fl);
  win = mix(win, 0.3, smoothstep(0.25, 0.7, max(aaU / bay, aaH / fl)));
  float lit = step(0.6, wdHash21(vec2(floor(u / bay), floor(h / fl)))) * uNight;
  vec3 street = uCanyon * tone * mix(1.35, 0.42, win) + vec3(0.42, 0.3, 0.17) * win * lit;
  street *= mix(0.5, 1.0, smoothstep(0.0, 12.0, h));
  street = mix(uCanyon * 0.45, street, smoothstep(-aaH, aaH, h));
  return mix(street, sky, smoothstep(roof - aaH, roof + aaH, h));
}

/**
 * Interior mapping: trace the view ray through a virtual room behind the glass.
 * p      entry point on the glass plane, metres inside the room cell
 * slope  lateral metres travelled per metre of depth
 * size   room width / height in metres, depth  room depth in metres
 * rid    per-room random, shop / office  1.0 for retail units / open-plan offices
 * Returns the lit albedo of the surface that was hit; lamp = brightness of light fittings on it (0..1).
 */
vec3 wdRoom(vec2 p, vec2 slope, vec2 size, float depth, float rid, float shop, float office, out float lamp) {
  vec2 s = slope + vec2(slope.x >= 0.0 ? 1e-4 : -1e-4, slope.y >= 0.0 ? 1e-4 : -1e-4);
  vec2 t = mix(-p, size - p, step(0.0, s)) / s;
  float tz = min(min(t.x, t.y), depth);
  vec2 hp = p + slope * tz;
  float back = step(depth - 1e-3, tz);
  float xw = step(t.x, t.y) * (1.0 - back);
  float yw = (1.0 - back) * (1.0 - xw);
  float floorHit = yw * step(slope.y, 0.0);
  float ceilHit = yw - floorHit;

  vec3 paint = mix(vec3(0.80, 0.76, 0.69), vec3(0.70, 0.73, 0.76), fract(rid * 7.13));
  vec3 alb = paint;
  lamp = 0.0;
  if (back > 0.5) {
    if (shop > 0.5) {
      // Shelving: rows of product blocks above a dark kick plate.
      float ry = hp.y / 0.40;
      float row = floor(ry);
      float sx = hp.x / (0.13 + 0.16 * wdHash21(vec2(row, rid * 13.0))) + row * 0.37;
      vec3 goods = 0.5 + 0.5 * cos(6.2831 * (wdHash21(vec2(floor(sx), row) + rid * 91.0) + vec3(0.0, 0.33, 0.67)));
      float shelfGap = smoothstep(0.05, 0.12, fract(ry)) * (1.0 - smoothstep(0.86, 0.95, fract(ry)));
      float itemGap = smoothstep(0.04, 0.1, fract(sx));
      // Stock is mostly pale packaging with a few coloured labels, and each item stands to its own height.
      float tall = 0.55 + 0.4 * wdHash21(vec2(floor(sx) + 7.0, row + rid * 31.0));
      vec3 stock = mix(vec3(0.62, 0.59, 0.54), goods, 0.32) * (0.45 + 0.75 * wdHash21(vec2(floor(sx), row + 3.7)));
      alb = mix(vec3(0.13, 0.12, 0.11), stock * (0.45 + 0.55 * itemGap), shelfGap * step(fract(ry), tall));
      alb = mix(alb, vec3(0.2, 0.19, 0.18), 1.0 - smoothstep(0.0, 0.35, hp.y));
    } else if (office > 0.5) {
      // Open-plan office: far partition wall with a door and a run of cabinets.
      float door = step(abs(hp.x - size.x * (0.25 + 0.5 * fract(rid * 5.3))), 0.45) * step(hp.y, 2.05);
      alb = mix(paint * 0.9, vec3(0.34, 0.27, 0.2), door);
      alb = mix(alb, vec3(0.5, 0.52, 0.54), step(hp.y, 0.75) * (1.0 - door) * step(0.5, fract(hp.x / 0.9)));
    } else {
      // Residential: painted wall with a doorway, a picture and a low sideboard.
      float door = step(abs(hp.x - size.x * (0.2 + 0.6 * fract(rid * 3.7))), 0.42) * step(hp.y, 2.0);
      float frame = step(abs(hp.x - size.x * 0.62), 0.36) * step(abs(hp.y - 1.55), 0.26);
      alb = mix(paint, vec3(0.3, 0.24, 0.18), door);
      alb = mix(alb, mix(vec3(0.2, 0.25, 0.3), vec3(0.55, 0.4, 0.25), fract(rid * 17.0)), frame);
      alb = mix(alb, vec3(0.36, 0.26, 0.18), step(hp.y, 0.8) * step(abs(hp.x - size.x * 0.8), 0.7) * (1.0 - door));
    }
  } else if (xw > 0.5) {
    alb = paint * 0.86;
    if (shop < 0.5 && office < 0.5) {
      // A wardrobe or shelf unit against one side wall.
      float side = slope.x > 0.0 ? 1.0 : 0.0;
      alb = mix(alb, vec3(0.33, 0.25, 0.18), step(0.55, fract(rid * 9.1 + side * 0.5)) * step(tz, depth * 0.55) * step(hp.y, 1.9));
    }
  } else if (floorHit > 0.5) {
    vec3 wood = mix(vec3(0.42, 0.3, 0.2), vec3(0.52, 0.39, 0.26), fract(rid * 23.0));
    float board = smoothstep(0.02, 0.07, fract(hp.x / 0.14 + floor(tz / 1.2) * 0.37));
    vec3 carpet = mix(vec3(0.34, 0.33, 0.32), vec3(0.28, 0.31, 0.36), fract(rid * 31.0));
    vec3 tile = mix(vec3(0.72, 0.7, 0.66), vec3(0.6, 0.59, 0.57), step(0.5, fract(rid * 41.0)));
    float grout = smoothstep(0.0, 0.04, min(min(fract(hp.x / 0.6), 1.0 - fract(hp.x / 0.6)), min(fract(tz / 0.6), 1.0 - fract(tz / 0.6))));
    alb = mix(wood * (0.8 + 0.2 * board), carpet, office);
    if (shop > 0.5) alb = tile * (0.82 + 0.18 * grout);
  } else if (ceilHit > 0.5) {
    alb = office > 0.5 ? vec3(0.62, 0.62, 0.6) : vec3(0.8, 0.79, 0.76);
    if (office > 0.5) {
      vec2 lf = abs(fract(vec2(hp.x / 1.8, tz / 2.4)) - 0.5);
      lamp = step(lf.x, 0.17) * step(lf.y, 0.3);
    } else if (shop > 0.5) {
      lamp = smoothstep(0.13, 0.08, length(fract(vec2(hp.x / 1.3, tz / 1.6)) - 0.5));
    } else {
      lamp = smoothstep(0.2, 0.14, length(fract(vec2(hp.x / 2.2, tz / 2.2) + rid) - 0.5));
    }
  }
  // Daylight falls off with depth from the window.
  float fall = mix(1.0, 0.42, clamp(tz / depth, 0.0, 1.0));
  lamp *= fall;
  return alb * fall;
}
`;

export const FACADE_FRAG_COLOR = /* glsl */`
#include <color_fragment>
float wdWall = step(0.0, vFacade.x);
float wdMetal = 0.0;
float wdRough = 0.88;
float wdRelief = 0.0;
float wdGlass = 0.0;
vec3 wdEmis = vec3(0.0);
float wdBaseGrime = 0.0;
float wdSeed = floor(vFacade.z * 16.0 + 0.5) / 16.0;
vec3 wdRevealN = vec3(0.0);
float wdRevealMix = 0.0;
wdCanyonMix = 0.0;

if (wdWall > 0.5) {
  float wdU = vFacade.x;
  float wdV = vFacade.y;
  float wdStyle = floor(vFacade.w + 0.5);
  // vBldg.x == 0 marks a window-only panel (no shop band); also used for residential and civic frontages.
  float gH = vBldg.x < 0.01 ? 0.0 : max(2.4, vBldg.x);
  float fH = max(2.2, vBldg.y);
  float bayW = max(1.15, vBldg.z);
  vec3 wdBase = diffuseColor.rgb;

  float rs = wdHash11(wdSeed * 1.37 + 3.91);
  float grain = wdFbm2(vec2(wdU * 1.45, wdV * 1.45) + wdSeed * 2.3);
  float streak = wdFbm2(vec2(wdU * 0.55 + wdSeed * 4.0, wdV * 0.085));
  float blotch = wdFbm2(vec2(wdU * 0.16 + wdSeed, wdV * 0.22));
  float edgeW = max(fwidth(wdU), fwidth(wdV));

  // ----------------------------- Wall material -----------------------------
  vec3 wallCol = wdBase;
  float wdJoint = 0.0;
  vec3 wdFrameCol = vec3(0.86, 0.84, 0.78);
  vec3 wdSillCol = wdBase * 1.08;
  float wdShopStyle = (wdStyle > 1.5 && wdStyle < 2.5) ? 1.0 : 0.0; // curtain-wall lobby

  if (wdStyle < 0.5) { // STONE — ashlar limestone
    float courseH = 0.46;
    float row = floor(wdV / courseH);
    float cu = wdU / 0.92 + mod(row, 2.0) * 0.5;
    vec2 cw = vec2(fwidth(wdU / 0.92), fwidth(wdV / courseH));
    float dFade = 1.0 - smoothstep(0.28, 0.82, max(cw.x, cw.y));
    float hLine = smoothstep(0.462, 0.496, abs(fract(wdV / courseH) - 0.5));
    float vLine = smoothstep(0.48, 0.497, abs(fract(cu) - 0.5));
    wdJoint = max(hLine, vLine * 0.6) * dFade;
    float blockTone = wdHash21(vec2(floor(cu), row) + wdSeed * 3.0);
    wallCol *= (0.93 + blockTone * 0.1) * (0.95 + grain * 0.1);
    wallCol = mix(wallCol, wallCol * vec3(0.78, 0.75, 0.7), wdJoint * 0.36);
  } else if ((wdStyle < 1.5 || wdStyle > 6.5) && wdStyle < 7.5) { // BRICK / DARK BRICK
    float bh = 0.078, bl = 0.235;
    float row = floor(wdV / bh);
    float bu = wdU / bl + mod(row, 2.0) * 0.5;
    vec2 bf = vec2(fract(bu), fract(wdV / bh));
    vec2 bw = vec2(fwidth(wdU / bl), fwidth(wdV / bh));
    float dFade = 1.0 - smoothstep(0.16, 0.52, max(bw.x, bw.y));
    float face = smoothstep(0.02, 0.06, min(bf.x, 1.0 - bf.x)) * smoothstep(0.05, 0.11, min(bf.y, 1.0 - bf.y));
    face = mix(0.86, face, dFade);
    float bvar = wdHash21(vec2(floor(bu), row) + wdSeed * 5.0);
    vec3 brick = wdBase * (0.88 + bvar * 0.2) * (0.94 + grain * 0.11);
    vec3 mortar = mix(wdBase * 0.66, vec3(0.5, 0.48, 0.45), 0.24) * (0.92 + grain * 0.1);
    wallCol = mix(mortar, brick, face);
    wdJoint = (1.0 - face) * 0.5 * dFade;
  } else if (wdStyle < 2.5) { // GLASS curtain wall
    wallCol = wdBase * 0.9;
  } else if (wdStyle < 3.5) { // RIBBON concrete office
    wallCol *= (0.88 + grain * 0.18) * (0.9 + blotch * 0.18);
    wdJoint = smoothstep(0.465, 0.497, abs(fract(wdV / 1.28) - 0.5)) * 0.26 * (1.0 - smoothstep(0.02, 0.1, edgeW));
  } else if (wdStyle < 4.5) { // STUCCO
    wallCol *= (0.88 + grain * 0.2);
    wallCol = mix(wallCol, wallCol * vec3(0.84, 0.81, 0.77), smoothstep(0.52, 0.78, blotch) * 0.3);
    wdFrameCol = vec3(0.9, 0.88, 0.82);
  } else if (wdStyle < 5.5) { // TILE / PANEL modern
    vec2 tc = vec2(wdU / 1.3, wdV / 0.86);
    vec2 tf = fract(tc); vec2 tw = fwidth(tc);
    float dFade = 1.0 - smoothstep(0.25, 0.8, max(tw.x, tw.y));
    float seam = (1.0 - smoothstep(0.012, 0.04, min(tf.x, 1.0 - tf.x))) + (1.0 - smoothstep(0.012, 0.04, min(tf.y, 1.0 - tf.y)));
    seam = clamp(seam, 0.0, 1.0) * dFade;
    wallCol *= (0.9 + wdHash21(floor(tc) + wdSeed * 3.1) * 0.13) * (0.94 + grain * 0.1);
    wallCol = mix(wallCol, wdBase * 0.55, seam * 0.55);
    wdJoint = seam * 0.28;
    wdFrameCol = vec3(0.2, 0.23, 0.26);
  } else { // CORRUGATED
    float ribs = 0.5 + 0.5 * sin(wdU * 43.0);
    wallCol *= 0.84 + ribs * 0.2;
    wdJoint = ribs * 0.3;
    wdMetal = 0.28;
    wdFrameCol = vec3(0.24, 0.27, 0.3);
  }

  // Weathering map: pitted grain up close, soot and damp over whole bays, run-off down the height of the wall.
  vec3 wdM1 = texture2D(uMasonry, vec2(wdU, wdV) / 2.4 + wdSeed).rgb;
  vec3 wdM2 = texture2D(uMasonry, vec2(wdU / 27.0 + wdSeed * 3.1, wdV / 34.0)).rgb;
  float wdRun = texture2D(uMasonry, vec2(wdU / 7.0 + wdSeed, wdV / 26.0)).b;
  // Painted stucco is repainted every few years; bare stone, brick and concrete keep their history.
  float wdSmooth = wdStyle > 3.5 && wdStyle < 5.5 ? 0.55 : (wdStyle > 1.5 && wdStyle < 2.5) || (wdStyle > 5.5 && wdStyle < 6.5) ? 0.35 : 0.85;
  wdSmooth *= 1.0 - 0.72 * uFresh;
  wallCol *= mix(1.0, 0.62 + 0.76 * wdM1.r, 0.85 * wdSmooth);
  wallCol *= mix(vec3(1.0), mix(vec3(0.70, 0.69, 0.68), vec3(1.10, 1.08, 1.04), smoothstep(0.24, 0.72, wdM2.g)), 0.8 * wdSmooth);
  wallCol *= 1.0 - 0.30 * wdSmooth * smoothstep(0.52, 0.86, wdRun);

  // Universal weather grime, rain streaks and splash-back near pavement.
  wallCol *= mix(0.94 + streak * 0.11, 1.03, uFresh * 0.8);
  float grime = smoothstep(0.42, 0.9, streak * 0.62 + blotch * 0.45);
  wallCol *= 1.0 - grime * 0.12 * (1.0 - 0.7 * uFresh);
  wallCol *= mix(mix(0.82, 0.94, uFresh), 1.0, smoothstep(0.0, mix(2.3, 0.7, uFresh), wdV));
  wdBaseGrime = grime;
  if (wdStyle < 0.5) wdFrameCol = wdBase * 1.02 + vec3(0.045);
  if (wdStyle >= 0.5 && wdStyle < 1.5) wdFrameCol = mix(wdBase * 1.3, vec3(0.58, 0.54, 0.48), 0.56);
  if (wdStyle > 6.5 && wdStyle < 7.5) wdFrameCol = mix(wdBase * 1.25, vec3(0.5, 0.47, 0.42), 0.5);
  if (wdStyle > 7.5) wdFrameCol = vec3(0.1, 0.11, 0.12);
  if (wdStyle > 3.5 && wdStyle < 4.5) wdFrameCol = wdBase * 0.95 + vec3(0.05);
  if (wdStyle > 2.5 && wdStyle < 3.5) wdFrameCol = vec3(0.16, 0.19, 0.22);
  if (wdStyle > 1.5 && wdStyle < 2.5) wdFrameCol = vec3(0.08, 0.1, 0.13);

  // Landmark panels sit on walls that already carry stone texturing, so the masonry joints are left out (they
  // alias into speckle at grazing angles).
  if (vAux.x > 0.001) wdJoint = 0.0;

  // ----------------------------- Shared masks -----------------------------
  float wdTown = step(7.5, vBldg.w); // arched stucco shopfronts of an open-air shopping street
  float isShop = 1.0 - step(gH, wdV);
  float cellX = 0.0; float cellY = 0.0;
  float fx = 0.0; float fy = 0.0; float cellW = bayW; float floorH = fH;
  float xmin = 0.26, xmax = 0.74, ymin = 0.2, ymax = 0.8;
  float panesX = 2.0, panesY = 2.0;
  float frameW = 0.055;

  if (isShop > 0.5) {
    cellW = (wdStyle > 1.5 && wdStyle < 2.5) ? max(3.6, bayW * 1.9) : max(3.3, bayW * 1.38);
    floorH = gH;
    float su = wdU / cellW + wdSeed * 0.37;
    cellX = floor(su); fx = fract(su);
    float sy = wdV / gH; fy = sy; cellY = 0.0;
    // Keep some glazed entrances between adjoining ground-floor retailers.
    if (vBldg.w > .5 && vBldg.w < 2.5) wdShopStyle = 1.;
    else if (vAux.x < .001 && wdShopStyle > .5) {
      wdShopStyle = step(.62, wdHash21(vec2(floor(cellX * .5), wdSeed + 12.)));
    }
    xmin = wdShopStyle > 0.5 ? 0.035 : 0.06;
    xmax = wdShopStyle > 0.5 ? 0.965 : 0.94;
    if (wdTown > .5) {
      cellW = -vAux.x / max(1., floor(-vAux.x / 4.6 + .5));
      su = (wdU - vAux.y) / cellW;
      cellX = floor(su + .001); fx = su - cellX; cellX += floor(vAux.y);
    }
    ymin = .046;
    ymax = wdShopStyle > 0.5 ? 0.88 : 0.71;
    if (wdTown > .5) { xmin = .13; xmax = .87; ymax = .8; }
    panesX = 3.0;
    panesY = 1.0;
    frameW = 0.038;
  } else {
    float uyy = (wdV - gH) / fH;
    cellY = floor(uyy); fy = fract(uyy);
    // Fit whole window bays between the two corners. Slim returns get a solid pier.
    float ux = wdU / bayW;
    if (vAux.x < 0.) {
      float count = max(1., floor(-vAux.x / bayW + .5));
      cellW = max(1.15, -vAux.x / count);
      ux = -vAux.x < 1.4 ? 0. : (wdU - vAux.y) / cellW;
    }
    cellX = floor(ux); fx = fract(ux);
    if (wdStyle < 0.5) { xmin = 0.27; xmax = 0.73; ymin = 0.15; ymax = 0.82; panesX = 2.0; panesY = 2.0; frameW = 0.038; }
    else if ((wdStyle < 1.5 || wdStyle > 6.5) && wdStyle < 7.5) { xmin = 0.27; xmax = 0.73; ymin = 0.24; ymax = 0.79; panesX = 2.0; panesY = 2.0; frameW = 0.044; }
    else if (wdStyle > 7.5) { xmin = 0.15; xmax = 0.85; ymin = 0.2; ymax = 0.95; panesX = 2.0; panesY = 1.0; frameW = 0.03; } // PIERS: stone piers, steel windows, dark spandrels
    else if (wdStyle < 2.5) { xmin = 0.035; xmax = 0.965; ymin = 0.26; ymax = 0.965; panesX = 2.0; panesY = 1.0; frameW = 0.016; }
    else if (wdStyle < 3.5) { xmin = 0.03; xmax = 0.97; ymin = 0.33; ymax = 0.79; panesX = 4.0; panesY = 1.0; frameW = 0.016; }
    else if (wdStyle < 4.5) { xmin = 0.26; xmax = 0.74; ymin = 0.17; ymax = 0.81; panesX = 2.0; panesY = 2.0; frameW = 0.04; }
    else if (wdStyle < 5.5) { xmin = 0.2; xmax = 0.8; ymin = 0.25; ymax = 0.76; panesX = 2.0; panesY = 1.0; frameW = 0.026; }
    else { xmin = 0.29; xmax = 0.71; ymin = 0.28; ymax = 0.74; panesX = 2.0; panesY = 1.0; frameW = 0.045; }
    // Block houses: wide sliders and single-hung windows with plenty of plain wall between them.
    if (uFresh > 0.5 && vBldg.w > 1.5 && vBldg.w < 2.5) {
      float hw = wdHash21(vec2(cellX + 3.0, wdSeed * 7.0 + cellY));
      panesX = hw > 0.72 ? 3.0 : 2.0; panesY = 1.0; frameW = 0.03;
      float half1 = (hw > 0.72 ? 1.05 : 0.62) / cellW;
      xmin = 0.5 - half1; xmax = 0.5 + half1; ymin = hw > 0.72 ? 0.03 : 0.31; ymax = 0.76;
      if (hw < 0.4 && mod(cellX, 2.0) > 0.5) { xmin = -9.0; xmax = -9.0; }
    }
  }

  if (wdTown > .5 && isShop < .5) {
    // Upstairs: a centred pair or a row of narrow arched windows.
    float wdN = max(1., floor(-vAux.x / 2.3 + .5));
    cellW = -vAux.x / wdN;
    float su = (wdU - vAux.y) / cellW;
    cellX = floor(su + .001); fx = su - cellX;
    float wdOff = abs(cellX + .5 - wdN * .5);
    panesX = 2.; panesY = 2.; frameW = .04;
    xmin = .5 - .48 / cellW; xmax = .5 + .48 / cellW; ymin = .24; ymax = .78;
    if (fH < 2.4 || wdOff > (wdHash21(vec2(floor(vAux.y), wdSeed)) > .5 ? .8 : 1.7)) { xmin = -9.; xmax = -9.; }
    cellX += floor(vAux.y);
  }

  // Condominium front: one wide sliding door behind each balcony.
  if (vBldg.w > 5.5 && wdTown < .5) {
    panesX = 3.0; panesY = 1.0; frameW = 0.022;
    xmin = 0.5 - 1.55 / cellW; xmax = 0.5 + 1.55 / cellW; ymin = 0.02; ymax = 0.78;
    // Its ends: one window above the other, narrower than the bay.
    if (vBldg.w > 6.5) { panesX = 2.0; xmin = 0.5 - 0.75 / cellW; xmax = 0.5 + 0.75 / cellW; ymin = 0.3; ymax = 0.75; }
  }

  // Shopping-centre boxes: plain stucco with score lines above the glazing, which big stores only have at the entrance.
  if (vBldg.w > 2.5 && vBldg.w < 5.5) {
    float wdRun1 = wdU - vAux.y, wdLen = -vAux.x;
    float wdPorch = wdLen / max(1.0, floor(wdLen / (vBldg.w > 3.5 ? 46.0 : 24.0) + 0.5));
    if (isShop < 0.5) { xmin = -9.0; xmax = -9.0; }
    else if (vBldg.w > 4.5 || (vBldg.w > 3.5 && abs(fract(wdRun1 / wdPorch) - 0.5) * wdPorch > 7.5)) { xmin = -9.0; xmax = -9.0; isShop = 0.0; }
    // Each tenant paints its stretch of wall a little differently.
    if (vBldg.w < 3.5) wallCol *= 0.9 + 0.16 * wdHash21(vec2(floor(wdRun1 / wdPorch), wdSeed * 3.0));
    float wdScore = max(1.0 - smoothstep(0.012, 0.03 + edgeW, abs(fract(wdV / 1.8) - 0.5) * 1.8), 1.0 - smoothstep(0.012, 0.03 + edgeW, abs(fract(wdRun1 / 6.0) - 0.5) * 6.0));
    wallCol *= 1.0 - 0.2 * wdScore * (1.0 - smoothstep(0.03, 0.12, edgeW));
    if (isShop < 0.5) wallCol *= mix(0.72, 1.0, smoothstep(0.95, 1.0, wdV)); // darker base course
  }

  // Rain washes soot off the sills and down the wall below each window.
  if (isShop < 0.5) {
    float wdBelow = wdRect(fx, xmin - 0.05, xmax + 0.05, 0.05) * smoothstep(ymin - 0.34, ymin - 0.03, fy) * (1.0 - step(ymin, fy));
    wallCol *= 1.0 - 0.34 * wdSmooth * wdBelow * smoothstep(0.34, 0.7, wdRun);
  }

  // Ground-floor shopfront joinery is usually dark anodised metal, with the odd painted-timber frontage.
  float shopJoineryWhite = step(0.8, wdHash21(vec2(wdSeed * 5.0, 2.3)));
  if (isShop > 0.5) {
    wdFrameCol = mix(vec3(0.1, 0.115, 0.13), wdFrameCol * 0.82, wdShopStyle > 0.5 ? 1.0 : shopJoineryWhite * 0.8);
    frameW = wdShopStyle > 0.5 ? 0.022 : 0.03;
  }

  // Anti-aliased window opening in the wall plane. Derivatives come from the continuous wall coordinates so
  // they stay valid across cell boundaries.
  float aaX = fwidth(wdU / cellW) * 0.72 + 0.0006;
  float aaY = fwidth(wdV / floorH) * 0.72 + 0.0006;
  // Collapse high-frequency facade detail into an averaged window pattern once a bay shrinks toward a few pixels —
  // this is what keeps distant towers clean instead of turning into shimmering moiré.
  float detailFade = 1.0 - smoothstep(0.055, 0.17, max(aaX * 1.05, aaY * 1.45));
  float winMask = wdRect(fx, xmin, xmax, aaX) * wdRect(fy, ymin, ymax, aaY);

  // Landmark panels carry their own opening size in vAux: x = window width / bay, y = window height / floor.
  if (vAux.x > 0.001) {
    if (isShop > 0.5) {
      cellW = max(1.6, bayW);
      float wdSu = wdU / cellW;
      cellX = floor(wdSu); fx = fract(wdSu);
    } else {
      xmin = 0.5 - 0.5 * vAux.x; xmax = 0.5 + 0.5 * vAux.x;
      if (vAux.y > 0.001) { ymin = 0.17; ymax = min(0.96, 0.17 + vAux.y); }
    }
    winMask = wdRect(fx, xmin, xmax, aaX) * wdRect(fy, ymin, ymax, aaY);
  }
  // Round the heads off and frame them with a cream moulding.
  float wdArch = 0.;
  if (wdTown > .5 && xmin > 0.) {
    float hw = (xmax - xmin) * .5 * cellW, rise = min(hw, isShop > .5 ? 1.25 : .6), spring = ymax * floorH - rise;
    vec2 q = vec2((fx - .5) * cellW, max(0., fy * floorH - spring));
    float aa = max(aaX * cellW, aaY * floorH);
    wdArch = (length(q / vec2(hw, rise)) - 1.) * min(hw, rise);
    winMask *= 1. - smoothstep(-aa, aa, wdArch);
    float band = isShop > .5 ? .2 : .13;
    float trim = (1. - smoothstep(band - aa, band + aa, wdArch)) * step(ymin, fy) * (1. - winMask);
    wallCol = mix(wallCol, vec3(.80, .75, .64), trim * detailFade * .85);
    if (isShop > .5) {
      // Stacked-stone plinth between the openings.
      float row = floor(wdV / .14), st = wdHash21(vec2(floor(wdU / .42 + row * .5), row));
      wallCol = mix(wallCol, vec3(.33, .27, .21) * (.7 + .6 * st), (1. - smoothstep(.98, 1.02, wdV)) * detailFade);
    }
  }
  // Raised stucco band around the windows of houses.
  if (uFresh > 0.5 && vBldg.w > 1.5 && vBldg.w < 2.5 && xmin > 0.0) {
    vec2 wdBand = vec2(0.13 / cellW, 0.13 / floorH);
    float wdBm = wdRect(fx, xmin - wdBand.x, xmax + wdBand.x, aaX) * wdRect(fy, max(0.0, ymin - wdBand.y), ymax + wdBand.y, aaY) * (1.0 - winMask);
    wallCol = mix(wallCol, mix(wallCol, vec3(0.84, 0.82, 0.77), 0.75), wdBm * detailFade);
  }
  // PIERS style: dark metal spandrel panels between the floors, flush with the piers' window width.
  if (wdStyle > 7.5) {
    float wdSp = wdRect(fx, xmin, xmax, aaX) * (1.0 - wdRect(fy, ymin - 0.012, ymax + 0.012, aaY));
    wallCol = mix(wallCol, vec3(0.19, 0.21, 0.23), wdSp * 0.86 * detailFade);
  }

  // ----------------------------- Parallax: reveals, frames, rooms -----------------------------
  vec3 wdVv = normalize(vViewPosition);
  vec3 wdNv = normalize(vNormal);
  vec3 wdTv = normalize(vTanV - wdNv * dot(vTanV, wdNv));
  vec3 wdBv = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));
  float wdVz = max(dot(wdVv, wdNv), 0.09);
  vec2 wdSlope = clamp(-vec2(dot(wdVv, wdTv), dot(wdVv, wdBv)) / wdVz, -5.0, 5.0);

  float wdCurtain = (wdStyle > 1.5 && wdStyle < 2.5) ? 1.0 : 0.0;
  float wdPier = wdStyle > 7.5 ? 1.0 : 0.0;
  float wdRevealD = (isShop > 0.5 ? 0.34 : mix(mix(0.2, 0.05, wdCurtain), 0.16, wdPier)) * detailFade;
  vec2 wdP0 = vec2(fx * cellW, fy * floorH);
  vec2 wdOMin = vec2(xmin * cellW, ymin * floorH);
  vec2 wdOMax = vec2(xmax * cellW, ymax * floorH);
  vec2 wdS = wdSlope + vec2(wdSlope.x >= 0.0 ? 1e-4 : -1e-4, wdSlope.y >= 0.0 ? 1e-4 : -1e-4);
  vec2 wdTEx = mix(wdOMin - wdP0, wdOMax - wdP0, step(0.0, wdS)) / wdS;
  float wdZEx = min(wdTEx.x, wdTEx.y);
  float wdReveal = clamp((wdRevealD - wdZEx) / max(fwidth(wdZEx), 1e-4) + 0.5, 0.0, 1.0) * step(0.002, wdRevealD);
  wdRevealN = wdTEx.x < wdTEx.y ? -sign(wdSlope.x) * wdTv : -sign(wdSlope.y) * wdBv;
  vec2 wdGp = wdP0 + wdSlope * wdRevealD;
  vec2 gf = wdGp / vec2(cellW, floorH);

  // Joinery on the recessed glass plane.
  float mullHalf = (isShop > 0.5 ? 0.045 : 0.06);
  float paneU = (gf.x - xmin) / max(0.001, xmax - xmin) * panesX;
  float paneV = (gf.y - ymin) / max(0.001, ymax - ymin) * panesY;
  float mAAx = aaX * panesX / max(0.001, xmax - xmin) * 0.75 + 0.002;
  float mAAy = aaY * panesY / max(0.001, ymax - ymin) * 0.75 + 0.002;
  float mullU = smoothstep(mullHalf - mAAx, mullHalf + mAAx, min(fract(paneU), 1.0 - fract(paneU)));
  float mullV = smoothstep(mullHalf - mAAy, mullHalf + mAAy, min(fract(paneV), 1.0 - fract(paneV)));
  float inner = wdRect(gf.x, xmin + frameW, xmax - frameW, aaX) * wdRect(gf.y, ymin + frameW, ymax - frameW, aaY);
  float paneMask = inner * mullU * mullV;
  // Distance LOD: instead of collapsing windows into a flat wall, blend to a simply-antialiased window rectangle.
  float loWin = wdRect(fx, xmin + frameW * 1.4, xmax - frameW * 1.4, aaX * 1.9 + 0.003)
              * wdRect(fy, ymin + frameW * 1.4, ymax - frameW * 1.4, aaY * 1.9 + 0.003);
  paneMask = mix(loWin, paneMask, detailFade);
  if (wdTown > .5) paneMask *= 1. - smoothstep(-.09, -.06, wdArch);

  // Door hardware lives on the recessed plane so it follows the display under parallax.
  float wdDoor = 0., wdPull = 0., wdRail = 0.;
  if (isShop > .5 && vAux.x < .001) {
    float wdHand = step(.5, wdHash21(vec2(cellX, wdSeed + 7.)));
    float wdX = mix(gf.x, 1. - gf.x, wdHand);
    float wdBay = (xmax - xmin) / 3.;
    wdDoor = wdRect(wdX, xmin, xmin + wdBay, aaX) * detailFade;
    wdRail = wdRect(wdGp.y, 2.31, 2.40, aaY * gH) * detailFade;
    wdRail = max(wdRail, wdDoor * wdRect(wdGp.y, .21, .39, aaY * gH));
    wdPull = wdDoor * wdRect(wdX, xmin + wdBay - .064, xmin + wdBay - .051, aaX)
           * wdRect(wdGp.y, .94, 1.61, aaY * gH);
    paneMask *= 1. - wdRail;
  }
  // The room behind the glass.
  float hv = wdHash21(vec2(cellX + wdSeed * 31.0, cellY + wdSeed * 17.3 + rs * 7.0));
  float hv2 = wdHash21(vec2(cellX * 1.7 + wdSeed * 11.0, cellY * 1.3 + wdSeed * 5.0 + 4.0));
  float rid = wdHash21(vec2(cellX * 3.1 + wdSeed * 17.0, cellY * 5.3 + wdSeed * 29.0));
  float wdOffice = (wdStyle > 1.5 && wdStyle < 3.5 || wdStyle > 7.5) ? 1.0 : 0.0;
  if (isShop > .5 && wdShopStyle > .5) wdOffice = 1.;
  float wdRoomDepth = isShop > 0.5 ? 7.5 : mix(4.3, 10.0, wdOffice);
  vec3 roomAlb = vec3(0.42);
  float roomLamp = 0.0;
  if (winMask * paneMask > 0.002) {
    roomAlb = wdRoom(wdGp, wdSlope, vec2(cellW, floorH), wdRoomDepth, rid, isShop * (1. - wdShopStyle), wdOffice, roomLamp);
    // A separate display plane just inside the glass stays visible from
    // oblique driving angles where the room ray hits a blank side wall.
    if (isShop > .5 && wdShopStyle < .5 && rid > .18 && detailFade > .01) {
      vec2 q = wdGp + wdSlope * (.38 + .34 * hv);
      float aa = max(.012, max(aaX * cellW, aaY * floorH));
      float unit = mix(.13, .34, hv2);
      float bay = wdRect(q.x, .24, cellW - .24, aa);
      float shelf = .84 + .28 * hv2;
      float col = floor(q.x / unit);
      float item = wdHash21(vec2(col, rid * 71.));
      float h = shelf + .10 + .42 * item * item;
      float edge = abs(fract(q.x / unit) - .5) * unit;
      float shape = wdRect(q.y, shelf, h, aa) * (1. - smoothstep(unit*.36-aa, unit*.36+aa, edge));
      vec3 pigment = mix(mix(vec3(.10,.13,.15), vec3(.58,.55,.49), step(.45, fract(item*7.))), .5+.5*cos(6.2831*(item*5.+rid+vec3(0.,.33,.67))), .28);
      pigment = mix(pigment, vec3(.94,.80,.56), wdRect(q.y, h-.15, h-.06, aa));
      float counter = 1. - smoothstep(shelf-aa, shelf+aa, q.y);
      vec3 oak = mix(vec3(.11,.058,.032), vec3(.64,.44,.23), wdRect(q.y, shelf-.09, shelf, aa));
      float display = bay * (1. - wdDoor) * (1. - smoothstep(.08, .22, aa));
      roomAlb = mix(roomAlb, mix(pigment, oak, counter), display * max(shape, counter));
      roomLamp = mix(roomLamp, .26, display * max(shape, counter));
    }
    roomAlb = mix(vec3(0.42), roomAlb, detailFade);
    roomLamp *= detailFade;
  }

  // Shopfront security grille (one bay in ten has the shutter down).
  float shopShut = 0.0;
  if (isShop > 0.5 && wdShopStyle < 0.5) shopShut = step(mix(0.9, 0.38, uLate), wdHash21(vec2(cellX * 1.9 + wdSeed * 13.0, 4.1)));

  // Interior seen through the glass: dim daylight by day, lamps by night.
  vec3 glassTint = mix(vec3(0.84, 0.92, 0.90), vec3(0.72, 0.84, 0.93), wdCurtain);
  float dayIn = mix(0.052, 0.02, uNight) * mix(1.0, 0.8 + hv2 * 0.4, detailFade);
  vec3 interior = roomAlb * glassTint * dayIn;
  float lampOn;
  vec3 lampCol;
  if (isShop > 0.5) {
    lampOn = step(0.16, hv) * (1.0 - shopShut * 0.95) * mix(1.0, step(0.72, hv) * 0.45, uLate);
    lampCol = mix(vec3(1.0, 0.86, 0.66), vec3(0.86, 0.93, 1.0), step(0.62, hv2));
  } else if (wdCurtain > 0.5 || wdPier > 0.5) {
    float grp = wdHash21(vec2(cellY * 0.71 + wdSeed * 5.0, floor(wdU / 9.0) + wdSeed * 3.0));
    lampOn = step(0.7, grp) * step(0.3, hv);
    lampCol = mix(vec3(0.82, 0.9, 1.0), vec3(1.0, 0.82, 0.6), step(0.55, hv));
  } else {
    lampOn = step(mix(0.5, 0.88, uLate), wdHash21(vec2(cellX * 1.37 + wdSeed * 19.0, cellY * 2.11 + wdSeed * 7.0)));
    lampCol = mix(vec3(1.0, 0.74, 0.46), vec3(1.0, 0.88, 0.7), hv2);
  }
  // By day lamps barely register against daylight, except office ceiling panels that are always on.
  float wdLampDay = isShop > 0.5 ? 0.17 : (wdOffice > 0.5 ? 0.16 : 0.05);
  if (wdOffice > 0.5) lampOn = mix(0.75, lampOn, uNight);
  vec3 roomEmis = roomAlb * lampCol * (0.5 + 1.9 * roomLamp) * lampOn * mix(wdLampDay, 1.0, uNight) * uWinGlow;

  // Roller blinds on the glass plane (not on curtain walls).
  float blindAmt = 0.0;
  if (isShop < 0.5 && wdCurtain < 0.5 && wdPier < 0.5) {
    float blindRand = step(0.66, hv2) * detailFade;
    float cover = 0.34 + step(0.6, hv) * 0.24;
    float blindTop = ymax - cover * (ymax - ymin);
    blindAmt = smoothstep(blindTop - 0.02, blindTop + 0.02, gf.y) * blindRand;
  }

  // Glass: a dark specular base (its reflectance comes from the environment) plus the interior as emission.
  // Clear float glass reflects ~6-8% head-on and turns mirror-like at grazing angles; coated curtain walls ~30-40%.
  vec3 specBase = mix(vec3(0.13, 0.14, 0.15), vec3(0.36, 0.48, 0.6), wdCurtain) * mix(1.0, 0.8 + hv * 0.4, detailFade);
  if (isShop > .5 && wdShopStyle < .5) specBase *= .35;
  // Suppress the opaque diffuse lobe. Daylight inside already comes from
  // the room shader, and a second diffuse layer makes panes look frosted.
  float glassMetal = mix(0.84, 0.94, wdCurtain);
  float glassRough = 0.045;
  vec3 openDiff = mix(wdFrameCol * (0.86 + grain * 0.12), specBase, paneMask);
  float openMetal = glassMetal * paneMask;
  float openRough = mix(0.62, glassRough, paneMask);
  openDiff = mix(openDiff, vec3(0.50, 0.48, 0.43) * (0.7 + hv * 0.4), blindAmt * paneMask);
  openMetal *= 1.0 - blindAmt;
  openRough = mix(openRough, 0.16, blindAmt * paneMask);
  if (isShop > 0.5 && shopShut > 0.5) {
    float slat = 0.72 + 0.28 * smoothstep(0.3, 0.5, abs(fract(gf.y * 38.0) - 0.5));
    vec3 grilleCol = mix(vec3(0.3, 0.33, 0.37), vec3(0.5, 0.52, 0.54), hv * 0.55) * slat;
    openDiff = mix(openDiff, grilleCol, paneMask * detailFade * 0.96);
    openMetal = mix(openMetal, 0.34, paneMask * detailFade);
    openRough = mix(openRough, 0.56, paneMask * detailFade);
  }
  // Window reveals: the masonry thickness around the opening, shaded by how deep the ray lands.
  vec3 revealCol = wallCol * mix(0.92, 0.5, clamp(wdZEx / max(wdRevealD, 1e-3), 0.0, 1.0));
  openDiff = mix(openDiff, revealCol, wdReveal);
  openMetal *= 1.0 - wdReveal;
  openRough = mix(openRough, 0.9, wdReveal);

  // Sills / lintels on the wall plane (not on curtain walls or ribbon offices).
  float sillMask = 0.0;
  if (!(wdStyle > 1.5 && wdStyle < 3.5) && wdStyle < 7.5) {
    float sw = (isShop > 0.5) ? 0.022 : 0.065;
    float sh = (isShop > 0.5) ? 0.018 : 0.036;
    sillMask = wdRect(fx, xmin - sw, xmax + sw, aaX) * wdRect(fy, ymin - sh, ymin + 0.005, aaY) * detailFade;
    float lintel = wdRect(fx, xmin - sw * 0.65, xmax + sw * 0.65, aaX) * wdRect(fy, ymax - 0.004, ymax + sh * 0.8, aaY) * detailFade * (1. - wdTown);
    wallCol = mix(wallCol, wdFrameCol * 0.92, lintel * 0.9);
  }

  // Shutters on stucco facades: outside each window, random per bay / floor.
  float shutterMask = 0.0;
  vec3 shutterColV = vec3(0.25, 0.37, 0.35);
  if (wdStyle > 3.5 && wdStyle < 4.5 && isShop < 0.5) {
    float shOn = step(mix(0.56, 0.86, uFresh), wdHash21(vec2(wdSeed * 9.0, 3.1))) * (1. - wdTown);
    float shL = wdRect(fx, xmin - 0.165, xmin - 0.025, aaX) * wdRect(fy, ymin, ymax, aaY);
    float shR = wdRect(fx, xmax + 0.025, xmax + 0.165, aaX) * wdRect(fy, ymin, ymax, aaY);
    float slat = 0.72 + 0.28 * smoothstep(0.35, 0.5, abs(fract(fy * 46.0) - 0.5));
    shutterMask = clamp(shL + shR, 0.0, 1.0) * shOn * detailFade * slat;
    float scHue = wdHash21(vec2(wdSeed * 3.0, 1.7));
    shutterColV = mix(vec3(0.2, 0.34, 0.33), vec3(0.38, 0.33, 0.26), scHue);
    shutterColV = mix(shutterColV, vec3(0.3, 0.39, 0.42), step(0.75, scHue));
  }

  // ----------------------------- Shopfront signage -----------------------------
  float signMask = 0.0;
  float signBandH = clamp(0.92 * cellW / 6.0 / max(gH, 0.1), 0.085, 0.2);
  float signY0 = 0.915 - signBandH;
  vec2 signCellUv = vec2(clamp((fx - 0.04) / 0.92, 0.0, 1.0), clamp((fy - signY0) / signBandH, 0.0, 1.0));
  float wdSlots = uShopGrid.x * uShopGrid.y;
  float signIdx = mod(floor(wdHash11(wdSeed + 3.7) * wdSlots) + cellX * 7., wdSlots);
  vec2 signAtlasUv = vec2(
    (mod(signIdx, uShopGrid.x) + signCellUv.x) / uShopGrid.x,
    1.0 - (floor(signIdx / uShopGrid.x) + 1.0 - signCellUv.y) / uShopGrid.y * uShopSpan
  );
  vec3 signTex = texture2D(uShopAtlas, signAtlasUv).rgb;
  vec3 shopSignCol = signTex;
  if (isShop > 0.5 && wdShopStyle < 0.5 && wdTown < .5) {
    // When a city supplies a real directory the mapped placards carry all lettering.
    signMask = step(.99, uShopSpan) * wdRect(fx, 0.04, 0.96, aaX) * wdRect(fy, signY0, 0.915, aaY) * detailFade;
  }

  // ----------------------------- Main wall composite -----------------------------
  vec3 finalWall = wallCol;
  finalWall = mix(finalWall, wdSillCol * (0.94 + grain * 0.1), sillMask);
  vec3 colMix = mix(finalWall, openDiff, winMask);
  colMix = mix(colMix, shutterColV * (0.82 + grain * 0.25), shutterMask * 0.92);
  // Signboard: a fascia carrying the shop's name from the sign atlas.
  colMix = mix(colMix, signTex * (0.9 + grain * 0.12), signMask);

  // Panelled entry, transom, brass handle and a shallow stone hood on the main bay.
  if (gH == 0. && vBldg.w < 1.5 && vAux.x < -3.2 && cellY < .5 && cellX == floor(-vAux.x / cellW * .5 + .02)) {
    float x = (fx - .5) * cellW;
    float y = wdV;
    float aa = aaX * cellW, ay = aaY * fH;
    float surround = wdRect(x, -.86, .86, aa) * wdRect(y, 0., 2.77, ay);
    float leaf = wdRect(x, -.69, .69, aa) * wdRect(y, .09, 2.54, ay);
    vec3 timber = mix(vec3(.022,.038,.04),vec3(.085,.042,.028),rs);
    float inset = wdRect(abs(x), .09, .57, aa) * (wdRect(y, .24, .85, ay) + wdRect(y, .98, 2.03, ay));
    timber *= 1. - .47 * inset;
    timber = mix(timber, openDiff, wdRect(y, 2.16, 2.48, ay));
    timber += vec3(.48,.31,.09) * wdRect(x,.48,.53,aa) * wdRect(y,.95,1.27,ay);
    colMix = mix(colMix, mix(wdBase * .68, timber, leaf), surround);
    colMix = mix(colMix, wdBase * 1.15, wdRect(x,-.96,.96,aa) * wdRect(y,2.77,2.9,ay));
  }

  // Balconies (wrought iron): full-width at classic French floors, smaller rails elsewhere.
  float balconyMask = 0.0;
  if (isShop < 0.5 && vAux.x < 0.001 && (wdStyle < 0.5 || (wdStyle > 3.5 && wdStyle < 4.5))) {
    float fl = cellY;
    float fullBalcony = (wdStyle < 0.5) ? step(0.5, wdHash11(wdSeed + 1.0)) * (1.0 - step(0.5, mod(fl, 2.0))) : 0.0;
    float smallRail = (fl > 0.5) ? 1.0 : 0.0;
    float railY0 = ymin - 0.095, railY1 = ymin + 0.0;
    if (fullBalcony > 0.5) {
      balconyMask = wdRect(fy, railY0, railY1, aaY) * detailFade;
    } else if (smallRail > 0.5 && wdStyle < 0.5) {
      balconyMask = wdRect(fx, xmin - 0.07, xmax + 0.07, aaX) * wdRect(fy, railY0, railY1, aaY) * detailFade;
    }
    if (balconyMask > 0.001) {
      float bars = mix(smoothstep(0.38, 0.5, abs(fract(fx * 22.0) - 0.5)), 0.24, smoothstep(0.2, 0.55, aaX * 22.0));
      float topRail = smoothstep(0.7, 0.9, (fy - railY0) / max(0.001, railY1 - railY0));
      float ironDensity = clamp(0.25 + bars * 0.55 + topRail, 0.0, 1.0);
      colMix = mix(colMix, vec3(0.07, 0.075, 0.08), balconyMask * ironDensity * 0.88);
      wdMetal = mix(wdMetal, 0.55, balconyMask * ironDensity);
    }
  }

  if (isShop > .5 && vAux.x < .001) {
    // Painted spandrels, a splash-stained stone base and shadow below the fascia.
    float wdFascia = wdRect(fy, .705, .96, aaY) * (1. - wdShopStyle) * (1. - wdTown);
    vec3 wdEnamel = vBldg.w > 2.5 && vBldg.w < 5.5 ? wallCol * 2.2 : mix(uShopA, uShopB, step(.5, rs));
    colMix = mix(colMix, wdEnamel * .42, wdFascia * (1. - signMask));
    colMix *= .62 + .38 * smoothstep(.12, .85, wdV + grain * .18);
    colMix *= 1. - .36 * wdRect(fy, .66, .713, aaY) * (1. - wdShopStyle) * (1. - wdTown);
    colMix = mix(colMix, vec3(.69,.65,.55), wdPull * winMask * (1. - shopShut));
  }
  diffuseColor.rgb = colMix;

  // Glass / metal / roughness computation.
  float openAmt = winMask * (1.0 - wdReveal);
  wdGlass = openAmt * paneMask * (1.0 - blindAmt) * (1.0 - shopShut);
  wdMetal = mix(wdMetal, openMetal, winMask);
  wdRough = mix(wdRough, openRough, winMask);
  wdRough = mix(wdRough, 0.78, shutterMask);
  wdRough = mix(wdRough, 0.66, signMask);
  if (wdStyle > 5.9 && wdStyle < 6.5) wdMetal = max(wdMetal, 0.26);
  wdRevealMix = wdReveal * winMask;
  wdCanyonMix = wdGlass * mix(0.98, uCanyonAmt, smoothstep(3.0, 28.0, vWPos.y));
  {
    vec2 wdPane = vec2(cellX * 7.0 + floor(paneU), cellY * 5.0 + floor(paneV)) + wdSeed * 41.0;
    vec2 wdWave = vec2(wdNoise2(vec2(wdU, wdV) * 1.7 + 3.0), wdNoise2(vec2(wdU, wdV) * 1.5 + 11.0)) - 0.5;
    wdPaneTilt = ((vec2(wdHash21(wdPane), wdHash21(wdPane + 17.3)) - 0.5) * mix(0.022, 0.034, wdCurtain) + wdWave * 0.022) * wdGlass * detailFade;
  }

  // Interior light: daylight-lit room plus lamps.
  wdEmis += (interior * (1.0 - blindAmt) + roomEmis) * openAmt * paneMask * (1.0 - shopShut * detailFade);
  // Backlit shop signs at night.
  wdEmis += signTex * signMask * mix(.13, .6, uNight);

  // Shadow line under sills for depth.
  float sillShadow = wdRect(fx, xmin - 0.05, xmax + 0.10, aaX) * wdRect(fy, ymin - 0.078, ymin - 0.036, aaY) * detailFade;
  diffuseColor.rgb *= 1.0 - clamp(sillShadow - sillMask, 0.0, 1.0) * 0.32;

  // Relief for the bump-normal pass (positive = proud of wall, negative = recessed). Wall masonry relief is
  // masked out beneath glass and joinery — otherwise distant brick courses would shimmer like glitter through
  // the low-roughness window reflections.
  // Joints narrower than a pixel must not reach the bump pass: their screen derivatives turn into black specks.
  wdRelief = -wdJoint * 0.9 * (1.0 - smoothstep(0.010, 0.032, edgeW)) * (1.0 - winMask) * (1.0 - clamp(shutterMask + signMask, 0.0, 1.0));
  wdRelief += sillMask * 0.9 + shutterMask * 0.42 + signMask * 0.8 + balconyMask * 0.33;
  wdRelief += (wdM1.r - 0.5) * 0.24 * (1.0 - smoothstep(0.008, 0.035, edgeW)) * wdSmooth * (1.0 - winMask) * (1.0 - clamp(shutterMask + signMask, 0.0, 1.0));
  wdRelief *= detailFade;

  // Snow catches on sills and ledges.
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.94, 0.96), uSnow * 0.35 * (sillMask + winMask * wdReveal * 0.5) * (1.0 - wdGlass));
} else {
  // ----------------------------- Roofs and facade detail geometry -----------------------------
  float dk = floor(vBldg.w + 0.5);
  float roofKind = floor(vFacade.w + 0.5);
  vec3 rc = diffuseColor.rgb;
  vec2 rp = vWPos.xz;
  float rn = wdFbm2(rp * 0.55 + 3.1);
  if (dk > 0.5) {
    if (dk < 1.5) {
      // Awning fabric: vAux.x = metres across the awning, vAux.y = 0 at the wall .. 1 at the front edge.
      float stripe = smoothstep(0.44, 0.56, abs(fract(vAux.x * 1.55) - 0.5) * 2.0);
      vec3 cream = vec3(0.86, 0.82, 0.74);
      rc = mix(rc, cream, stripe * 0.62) * (0.9 + 0.14 * wdNoise2(vAux * vec2(9.0, 30.0)));
      rc *= mix(1.0, 0.8, smoothstep(0.82, 1.0, vAux.y));
      wdRough = 0.86; wdMetal = 0.0;
      wdRelief = stripe * 0.12;
    } else if (dk < 2.5) {
      // Sign face: vAux = atlas uv.
      rc = texture2D(uShopAtlas, vAux).rgb * 0.92;
      wdRough = 0.55; wdMetal = 0.0;
      wdEmis += rc * uNight * 0.75;
    } else if (dk < 3.5) {
      // Painted metal plant (condensers, ducts, signboard frames) with vent louvres.
      float louvre = smoothstep(0.3, 0.5, abs(fract((vWPos.x + vWPos.z) * 4.0 + vWPos.y * 2.0) - 0.5));
      rc *= 0.82 + 0.18 * louvre;
      wdRough = 0.5; wdMetal = 0.62;
      wdRelief = louvre * 0.3;
    } else if (dk < 4.5) {
      // Parapet / plain masonry: wall colour with rain streaks, no openings.
      float st = wdFbm2(vec2(vWPos.x + vWPos.z, vWPos.y * 0.22) * 0.9);
      rc *= (0.9 + rn * 0.14) * (0.92 + st * 0.14);
      rc *= mix(0.8, 1.0, smoothstep(0.0, 0.5, vWPos.y - floor(vWPos.y / 3.0) * 3.0));
      wdRough = 0.9; wdMetal = 0.0;
    } else if (dk < 5.5) {
      // Ironwork (fire escapes, balcony rails).
      wdRough = 0.55; wdMetal = 0.7;
      rc *= 0.9 + rn * 0.2;
    } else if (dk < 6.5) {
      // Photovoltaic panel: vAux = panel uv.
      vec2 cell = abs(fract(vAux * vec2(6.0, 10.0)) - 0.5);
      float grid = smoothstep(0.42, 0.48, max(cell.x, cell.y));
      rc = mix(rc, vec3(0.55, 0.57, 0.6), grid);
      wdRough = 0.12; wdMetal = 0.5;
    } else if (dk < 7.5) {
      // Small light fitting: dark by day, glowing at night.
      wdRough = 0.4; wdMetal = 0.1;
      wdEmis += rc * uNight * 3.2;
    } else {
      // Iron railing (alpha-tested bars): vAux.x = metres along, vAux.y = 0 at the floor .. 1 at the top rail.
      // Too far away to resolve the bars: keep the rails and drop the balusters instead of letting them moiré.
      float bars = smoothstep(0.3, 0.4, abs(fract(vAux.x * 8.5) - 0.5)) * step(fwidth(vAux.x * 8.5), 0.42);
      float rail = step(vAux.y, 0.06) + step(0.93, vAux.y) + step(abs(vAux.y - 0.52), 0.022);
      if (max(bars, rail) < 0.5) discard;
      rc = vec3(0.07, 0.075, 0.08);
      wdRough = 0.55; wdMetal = 0.7;
    }
  } else if (roofKind > 0.5 && roofKind < 1.5) {
    // Standing-seam zinc / painted metal.
    float rib = 0.5 + 0.5 * sin(rp.x * 26.0 + rp.y * 3.0);
    float seam = smoothstep(0.42, 0.5, abs(fract(rp.x * 0.8 + rp.y * 0.03) - 0.5));
    float fwR = fwidth(rp.x * 0.8);
    seam *= 1.0 - smoothstep(0.08, 0.35, fwR);
    rc *= (0.86 + rib * 0.15 + rn * 0.12) * (1.0 - seam * 0.45);
    rc = mix(rc, rc * vec3(0.8, 0.84, 0.9), smoothstep(0.5, 0.8, rn) * 0.2);
    wdRelief = (rib * 0.3 - seam * 0.9) * (1.0 - smoothstep(0.08, 0.35, fwR));
    wdRough = 0.48; wdMetal = 0.42;
  } else if (roofKind > 1.5 && roofKind < 2.5) {
    // Clay pantile roof.
    vec2 tuv = vec2(rp.x + rp.y, rp.y - rp.x);
    float rowId = floor(tuv.x * 2.1);
    float colId = floor(tuv.y * 3.5 + mod(rowId, 2.0) * 0.5);
    vec2 tf = vec2(fract(tuv.x * 2.1), fract(tuv.y * 3.5 + mod(rowId, 2.0) * 0.5));
    float wave = 0.5 + 0.5 * sin(tf.y * 6.2831 - 0.8);
    float rowShadow = smoothstep(0.36, 0.5, abs(tf.x - 0.5));
    float vvar = wdHash21(vec2(rowId, colId) + wdSeed * 3.0);
    float aaT = 1.0 - smoothstep(0.18, 0.55, max(fwidth(tuv.x * 2.1), fwidth(tuv.y * 3.5)));
    rc *= (0.8 + vvar * 0.32) * (0.82 + wave * 0.26) * (1.0 - rowShadow * 0.42 * aaT);
    rc = mix(rc, rc * vec3(0.72, 0.67, 0.6), smoothstep(0.52, 0.85, rn) * 0.24);
    wdRelief = (wave * 0.5 - rowShadow * 0.8) * aaT;
    wdRough = 0.78; wdMetal = 0.02;
  } else if (roofKind > 2.5) {
    // Slate roof: overlapping courses.
    vec2 suv = vec2(rp.x * 1.55 + rp.y * 0.4, rp.y * 1.55 - rp.x * 0.4);
    float rowId = floor(suv.y * 2.2);
    vec2 sf = vec2(fract(suv.x * 2.4 + mod(rowId, 2.0) * 0.5), fract(suv.y * 2.2));
    float aaS = 1.0 - smoothstep(0.15, 0.5, max(fwidth(suv.x * 2.4), fwidth(suv.y * 2.2)));
    float tileShade = smoothstep(0.07, 0.12, min(sf.x, 1.0 - sf.x) / 0.2) * 0.5 + smoothstep(0.05, 0.15, min(sf.y, 1.0 - sf.y));
    float tv = wdHash21(vec2(floor(suv.x * 2.4 + mod(rowId, 2.0) * 0.5), rowId) + wdSeed);
    rc *= (0.86 + tv * 0.24) * mix(0.78, 1.0, tileShade * aaS + (1.0 - aaS));
    wdRelief = (tileShade - 0.6) * 0.5 * aaS;
    wdRough = 0.62; wdMetal = 0.05;
  } else {
    // Flat tar & gravel roof.
    rc *= 0.84 + rn * 0.34;
    rc = mix(rc, rc * vec3(0.74, 0.72, 0.68), smoothstep(0.55, 0.85, wdFbm2(rp * 0.21)) * 0.42);
    wdRelief = (rn - 0.5) * 0.25;
    wdRough = 0.93; wdMetal = 0.0;
  }
  diffuseColor.rgb = rc;
  if (dk < 2.5 || dk > 4.5) {
    // Snow blanket (not on fabric, signs, masonry or ironwork).
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.97) * (0.93 + rn * 0.12), uSnow * (dk > 0.5 ? 0.55 : 0.88));
    wdRough = mix(wdRough, 0.82, uSnow);
  }
}
`;

export const FACADE_FRAG_NORMAL = /* glsl */`
#include <normal_fragment_maps>
{
  vec3 wdN = normalize(normal);
  if (wdRevealMix > 0.5) {
    normal = normalize(wdRevealN);
  } else if (wdWall > 0.5) {
    vec3 wdT = vTanV - wdN * dot(vTanV, wdN);
    float tl = dot(wdT, wdT);
    if (tl > 1e-5) {
      wdT *= inversesqrt(tl);
      vec3 wdB = normalize(cross(wdN, wdT));
      float dhx = clamp(dFdx(wdRelief), -0.45, 0.45);
      float dhy = clamp(dFdy(wdRelief), -0.45, 0.45);
      normal = normalize(wdN + wdT * (-dhx) * uBump + wdB * dhy * uBump);
    }
  }
  // Geometric specular anti-aliasing: widen the lobe where the shading normal varies faster than a pixel.
  vec3 wdNdx = dFdx(normal);
  vec3 wdNdy = dFdy(normal);
  float wdVar = min(0.5 * (dot(wdNdx, wdNdx) + dot(wdNdy, wdNdy)), 0.25);
  roughnessFactor = sqrt(clamp(roughnessFactor * roughnessFactor + min(2.0 * wdVar, 0.2), 0.0, 1.0));
  if (wdGlass > 0.01) normal = normalize(normal + normalize(vTanV) * wdPaneTilt.x + normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0)) * wdPaneTilt.y);
}
`;

/* ================================================================ Street-lamp light map ================================================================ */

/**
 * Thousands of street lamps cannot be real lights, so their pools are baked once into a top-down map that the
 * road, pavement and facade shaders sample by world position. (posExpr = GLSL expression for the world position.)
 */
export const LAMP_FRAG_PARS = /* glsl */`
uniform sampler2D uLampMap;
uniform float uLampSpan;
uniform float uLampOn;
uniform vec3 uLampColor;
`;
export const lampLightChunk = (posExpr: string): string => /* glsl */`
#include <lights_fragment_end>
vec2 wdBlockUV = (${posExpr}).xz / uLampSpan + 0.5;
vec3 wdStreetMap = texture2D(uLampMap, wdBlockUV).rgb;
float wdContact = wdStreetMap.b * (1.0 - smoothstep(0.2, 2.0, (${posExpr}).y));
float wdBlockLod = max(0.0, log2(6.0 * float(textureSize(uLampMap, 0).x) / uLampSpan));
float wdNearBlock = textureLod(uLampMap, wdBlockUV, wdBlockLod).g;
float wdFarBlock = textureLod(uLampMap, wdBlockUV, wdBlockLod + 2.5).g;
float wdShade = (wdNearBlock * 0.42 + wdFarBlock * 0.52) * (1.0 - smoothstep(0.0, 30.0, (${posExpr}).y));
reflectedLight.indirectDiffuse *= 1.0 - vec3(1.0, 0.92, 0.8) * min(0.8, wdShade + wdContact * 0.5);
reflectedLight.indirectSpecular *= 1.0 - 0.55 * wdShade;
reflectedLight.directDiffuse *= 1.0 - 0.48 * wdContact;
#if NUM_DIR_LIGHTS > 0 && !defined(USE_SHADOWMAP)
  // A short ray towards the sun for devices without shadow maps.
  // Compare footprint heights in their encoded h/(h+10) form.
  if ((${posExpr}).y < 30.0) {
    vec3 sunRay = inverseTransformDirection(directionalLights[0].direction, viewMatrix);
    float blocked = 0.;
    for (int j = 0; j < 4; ++j) {
      float d = 4.0 * exp2(float(j));
      float h = max(0., (${posExpr}).y + d * sunRay.y);
      float mask = textureLod(uLampMap, wdBlockUV + sunRay.xz * d / uLampSpan, float(j) * .52).g;
      blocked = max(blocked, smoothstep(.0, .14, mask - h / (h + 10.)));
    }
    reflectedLight.directDiffuse *= 1. - blocked * .83;
    reflectedLight.directSpecular *= 1. - blocked * .83;
  }
#endif
if (uLampOn > 0.001) {
  float wdLl = wdStreetMap.r * (1.0 - smoothstep(3.5, 13.0, (${posExpr}).y));
  vec3 wdLn = inverseTransformDirection(normal, viewMatrix);
  reflectedLight.directDiffuse += uLampColor * (uLampOn * wdLl * (0.45 + 0.55 * max(wdLn.y, 0.0))) * BRDF_Lambert(diffuseColor.rgb);
}
`;


/* ================================================================ Material hook ================================================================ */

export type FacadeUniformSet = Record<string, THREE.IUniform>;

/** Turn a plain MeshStandardMaterial into the facade material (walls with interior-mapped windows, shopfronts, lamp light). */
export function hookFacadeShader(mat: THREE.MeshStandardMaterial, facadeUniforms: FacadeUniformSet, lampUniforms: FacadeUniformSet, cacheKey: string): void {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, facadeUniforms);
    Object.assign(shader.uniforms, lampUniforms);
    shader.uniforms.uMasonry = { value: getMasonry() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${FACADE_VERT_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${FACADE_VERT_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FACADE_FRAG_PARS}\n${LAMP_FRAG_PARS}`)
      // Street canyons hide most of the sky from the lower floors.
      .replace('#include <lights_fragment_end>', `${lampLightChunk('vWPos')}
if (wdWall > 0.5) reflectedLight.indirectDiffuse *= mix(0.56, 1.0, smoothstep(0.0, 24.0, vWPos.y));`)
      .replace('#include <color_fragment>', FACADE_FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = wdRough;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\nmetalnessFactor = wdMetal;`)
      .replace('#include <normal_fragment_maps>', FACADE_FRAG_NORMAL)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += wdEmis;`)
      // Street-canyon reflections: glass facing the far side of the street mirrors buildings, not open sky.
      .replace('#include <envmap_physical_pars_fragment>', THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
        'return envMapColor.rgb * envMapIntensity;',
        `if (wdCanyonMix > 0.01) {
          vec3 wdTw = inverseTransformDirection(normalize(vTanV), viewMatrix);
          envMapColor.rgb = mix(envMapColor.rgb, wdStreetMirror(reflectVec, wdTw, envMapColor.rgb), wdCanyonMix);
        }
        return envMapColor.rgb * envMapIntensity;`,
      ));
  };
  mat.customProgramCacheKey = () => cacheKey;
}
