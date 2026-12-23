import { geoNaturalEarth1, geoPath, geoGraticule10 } from 'd3-geo';
import { feature } from 'topojson-client';
import worldAtlas from 'world-atlas/countries-110m.json';
import type { CityMeta, WeatherNow } from '../types';
import { clockInZone, escapeHtml, formatTemp } from '../utils';

type Projection = ReturnType<typeof geoNaturalEarth1>;

interface PinRender {
  id: string;
  x: number;
  y: number;
  selected: boolean;
  visited: boolean;
  html: string;
}

export interface WorldMapController {
  render(selectedId: string, visited: Set<string>, weather: Record<string, WeatherNow>): void;
  projection: Projection;
  project(city: { lat: number; lon: number }): [number, number];
}

const VB_W = 1000;
const VB_H = 560;

const COMPASS = `
<g class="compass-rose" transform="translate(470 492)" opacity="0.55" fill="none" stroke="#FFF6E8" stroke-width="1.2">
  <circle r="25" stroke-opacity=".55"/>
  <circle r="19" stroke-opacity=".25" stroke-dasharray="1.5 4"/>
  <path d="M0 -32 L5 -6 L0 0 L-5 -6 Z" fill="#F2552C" stroke="none"/>
  <path d="M0 32 L5 6 L0 0 L-5 6 Z" fill="#FFF6E8" fill-opacity=".35" stroke="none"/>
  <path d="M-28 0 L-6 4 L0 0 L-6 -4 Z M28 0 L6 4 L0 0 L6 -4 Z" fill="#FFF6E8" fill-opacity=".3" stroke="none"/>
  <text x="0" y="-37" text-anchor="middle" fill="#FFF6E8" stroke="none" font-family="JetBrains Mono Variable, monospace" font-size="8" font-weight="700" letter-spacing=".1em">N</text>
</g>`;

/** Lee County drawn at its own scale: its places sit within 35 km, which is less than one pin on the world map. */
const COUNTY = { region: 'Lee County, Florida', x: 14, y: 286, w: 262, h: 238, west: -82.3, north: 26.79, kx: 354, ky: 395 };
/** Coast and islands as lon, lat pairs: Natural Earth 1:10m, plus Estero Island, which it leaves out. */
const COUNTY_LAND = [
  [-81.82,26.17,-81.827,26.249,-81.82,26.283,-81.82,26.29,-81.823,26.293,-81.852,26.342,-81.856,26.359,-81.849,26.359,-81.849,26.352,-81.841,26.352,-81.845,26.415,-81.849,26.434,-81.856,26.449,-81.877,26.481,-81.881,26.496,-81.881,26.481,-81.877,26.455,-81.881,26.447,-81.888,26.445,-81.895,26.447,-81.899,26.452,-81.903,26.455,-81.924,26.455,-81.978,26.483,-81.993,26.476,-81.996,26.477,-82,26.483,-82.007,26.474,-82.007,26.484,-82.011,26.499,-82.007,26.515,-82,26.523,-81.996,26.523,-81.989,26.511,-81.982,26.51,-81.975,26.511,-81.971,26.515,-81.967,26.52,-81.939,26.535,-81.913,26.559,-81.892,26.586,-81.895,26.611,-81.885,26.624,-81.841,26.663,-81.838,26.672,-81.831,26.682,-81.816,26.685,-81.809,26.68,-81.798,26.687,-81.791,26.694,-81.784,26.704,-81.78,26.716,-81.795,26.71,-81.82,26.697,-81.838,26.695,-81.856,26.689,-81.874,26.673,-81.906,26.643,-81.917,26.626,-81.949,26.548,-81.953,26.543,-81.96,26.54,-81.982,26.533,-81.993,26.53,-81.993,26.543,-82.014,26.537,-82.025,26.528,-82.039,26.528,-82.054,26.543,-82.065,26.56,-82.061,26.574,-82.057,26.587,-82.054,26.611,-82.061,26.629,-82.079,26.665,-82.083,26.68,-82.083,26.702,-82.057,26.819,-82.054,26.84,-82.057,26.866,-82.065,26.874,-82.079,26.881,-82.097,26.896,-81.4,26.9,-81.4,26.1],
  [-82.129,26.461,-82.097,26.454,-82.075,26.455,-82.068,26.467,-82.029,26.447,-82.047,26.444,-82.072,26.425,-82.09,26.42,-82.104,26.422,-82.165,26.454,-82.176,26.462,-82.183,26.474,-82.191,26.489,-82.201,26.52,-82.205,26.55,-82.198,26.545,-82.191,26.537,-82.187,26.526,-82.183,26.516,-82.176,26.494,-82.165,26.479,-82.147,26.469,-82.129,26.461],
  [-82.259,26.702,-82.255,26.702,-82.252,26.7,-82.245,26.695,-82.245,26.672,-82.23,26.634,-82.227,26.611,-82.237,26.634,-82.248,26.655,-82.259,26.702],
  [-82.137,26.584,-82.133,26.609,-82.147,26.64,-82.165,26.672,-82.176,26.702,-82.165,26.702,-82.144,26.695,-82.126,26.677,-82.115,26.655,-82.122,26.619,-82.111,26.596,-82.097,26.575,-82.09,26.56,-82.083,26.51,-82.083,26.491,-82.093,26.496,-82.108,26.516,-82.122,26.565,-82.137,26.584],
  [-82.273,26.803,-82.263,26.78,-82.259,26.758,-82.259,26.737,-82.266,26.716,-82.273,26.736,-82.277,26.785,-82.288,26.803,-82.281,26.81,-82.277,26.81,-82.273,26.803],
  [-81.966,26.459,-81.945,26.452,-81.922,26.428,-81.908,26.402,-81.914,26.401,-81.94,26.434,-81.965,26.453],
];
const countyXY = (lon: number, lat: number): [number, number] => [COUNTY.x + (lon - COUNTY.west) * COUNTY.kx, COUNTY.y + 18 + (COUNTY.north - lat) * COUNTY.ky];

const OCEAN_LABELS = [
  { name: 'NORTH ATLANTIC', lon: -38, lat: 34 },
  { name: 'SOUTH PACIFIC', lon: -128, lat: -22 },
  { name: 'INDIAN OCEAN', lon: 78, lat: -24 },
  { name: 'NORTH PACIFIC', lon: 165, lat: 28 },
];

export function createWorldMap(
  container: HTMLElement,
  cities: CityMeta[],
  onSelect: (id: string) => void,
): WorldMapController {
  const topo = worldAtlas as { objects: { countries: unknown } };
  const fc = feature(topo as never, topo.objects.countries as never) as unknown as {
    features: { id?: string; properties?: { name?: string }; geometry: unknown; type: string }[];
  };
  const countries = fc.features.filter((f) => String(f.id) !== '010' && f.properties?.name !== 'Antarctica');
  const landFeature = { type: 'FeatureCollection', features: countries } as never;

  const projection = geoNaturalEarth1();
  projection.fitExtent(
    [
      [26, 46],
      [VB_W - 26, VB_H - 26],
    ],
    landFeature,
  );
  const path = geoPath(projection);
  const landPaths = countries.map((f) => path(f as never) || '').filter(Boolean).join(' ');
  const gratPath = path(geoGraticule10()) || '';

  const oceanText = OCEAN_LABELS.map((o) => {
    const p = projection([o.lon, o.lat]);
    if (!p) return '';
    return `<text x="${p[0].toFixed(1)}" y="${p[1].toFixed(1)}" text-anchor="middle" fill="#FFF6E8" fill-opacity=".24" font-family="JetBrains Mono Variable, monospace" font-size="8.5" font-weight="600" letter-spacing=".26em">${o.name}</text>`;
  }).join('');

  const lee = cities.filter((c) => c.region === COUNTY.region);
  const home = lee.length ? projection([-81.9, 26.5]) : null;
  const { x: ix, y: iy, w: iw, h: ih } = COUNTY;
  const countyPath = COUNTY_LAND.map((r) => {
    let d = '';
    for (let i = 0; i < r.length; i += 2) { const [x, y] = countyXY(r[i], r[i + 1]); d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; }
    return d + 'Z';
  }).join('');
  const county = !home ? '' : `
      <g class="county-inset" aria-hidden="true">
        <path d="M${home[0]} ${home[1]} L${ix + iw} ${iy + 4} M${home[0]} ${home[1]} L${ix + 14} ${iy}" stroke="#FFF6E8" stroke-opacity=".5" stroke-width="1.1" stroke-dasharray="3 3"/>
        <circle cx="${home[0]}" cy="${home[1]}" r="4" fill="#F2552C" stroke="#FFF6E8" stroke-width="1.6"/>
        <clipPath id="countyClip"><rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" rx="14"/></clipPath>
        <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" rx="14" fill="#1B4A44"/>
        <g clip-path="url(#countyClip)"><path d="${countyPath}" fill="#EADFC8" stroke="#0F2A25" stroke-width="1"/><path d="${countyPath}" fill="url(#landDots)"/></g>
        <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" rx="14" fill="none" stroke="#FFF6E8" stroke-opacity=".6" stroke-width="1.3"/>
        <text x="${ix + 13}" y="${iy + ih - 11}" fill="#FFF6E8" font-family="JetBrains Mono Variable, monospace" font-size="8" font-weight="700" letter-spacing=".12em">LEE COUNTY, FL</text>
      </g>`;

  container.innerHTML = `
    <svg viewBox="0 0 ${VB_W} ${VB_H}" preserveAspectRatio="xMidYMid meet" role="group" aria-label="World atlas map with the drivable places">
      <defs>
        <pattern id="landDots" width="8" height="8" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.05" fill="#14332D" opacity=".17"/>
        </pattern>
        <radialGradient id="pinShadow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#04100E" stop-opacity=".5"/>
          <stop offset="100%" stop-color="#04100E" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <g class="map-layer" aria-hidden="true">
        <path class="graticule" d="${gratPath}" fill="none" stroke="#FFF6E8" stroke-opacity=".11" stroke-width=".7" stroke-dasharray="1 5"/>
        ${oceanText}
        <path class="land-shadow" d="${landPaths}" fill="#061A17" fill-opacity=".35" transform="translate(5 7)"/>
        <path class="land-fill" d="${landPaths}" fill="#EADFC8" stroke="#0F2A25" stroke-width="1.1" stroke-linejoin="round"/>
        <path class="land-dots" d="${landPaths}" fill="url(#landDots)" stroke="#14332D" stroke-opacity=".38" stroke-width=".55" stroke-linejoin="round"/>
      </g>
      ${county}
      <g id="map-pins"></g>
      ${COMPASS}
    </svg>
  `;
  const pinsLayer = container.querySelector('#map-pins') as SVGGElement;

  function render(selectedId: string, visited: Set<string>, weather: Record<string, WeatherNow>) {
    const items: PinRender[] = [];
    // The county inset has more places than room for names: whoever does not fit shows its name on hover.
    const named: [number, number, number, number][] = [], quiet = new Set<string>(), flip = new Map<string, 'start' | 'end'>();
    for (const city of cities.filter((c) => c.region === COUNTY.region).sort((a, b) => Number(b.id === selectedId) - Number(a.id === selectedId))) {
      const [x, y] = countyXY(city.lon, city.lat), w = city.name.length * 5.7 + 13;
      const fits = (['start', 'end'] as const).find((side) => {
        const x0 = side === 'start' ? x + 8 : x - 8 - w;
        if (x0 < COUNTY.x + 2 || x0 + w > COUNTY.x + COUNTY.w - 2 || named.some((q) => x0 < q[2] + 1 && x0 + w > q[0] - 1 && y - 8 < q[3] + 1 && y + 8 > q[1] - 1)) return false;
        if (cities.some((c) => { if (c === city || c.region !== COUNTY.region) return false; const [px, py] = countyXY(c.lon, c.lat); return px > x0 - 4 && px < x0 + w + 4 && Math.abs(py - y) < 11; }) && city.id !== selectedId) return false;
        named.push([x0, y - 8, x0 + w, y + 8]);
        return true;
      });
      if (fits) flip.set(city.id, fits); else quiet.add(city.id);
    }
    for (const city of cities) {
      const inset = city.region === COUNTY.region;
      const p = inset ? countyXY(city.lon, city.lat) : projection([city.lon, city.lat]);
      if (!p) continue;
      const [x, y] = [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
      const selected = city.id === selectedId;
      const done = visited.has(city.id);
      const m = city.map ?? { dx: 10, dy: -8, anchor: 'start' as const };
      const side = flip.get(city.id) ?? (inset && x > COUNTY.x + COUNTY.w / 2 ? 'end' : 'start');
      const anchor = inset ? side : m.anchor ?? 'start';
      const dx = inset ? (side === 'end' ? -8 : 8) : m.dx, dy = inset ? 0 : m.dy;
      const mx = m.mx ?? 0, my = m.my ?? 0;
      // Marker sits on the real city location, optionally nudged aside with a leader line in crowded Europe.
      const px = x + mx, py = y + my;
      const tw = inset ? city.name.length * 5.7 + 13 : Math.max(46, city.name.length * 7.0 + 22) + (selected ? 6 : 0);
      const th = inset ? 16 : 22, r = inset ? 5 : 8.5;
      const pxLabel = px + dx;
      const rectX = anchor === 'end' ? pxLabel - tw : pxLabel;
      const rectY = py + dy - th / 2;
      const w = weather[city.id];
      const local = clockInZone(w?.source === 'live' ? w.timezone || city.tz : city.tz);
      const wxTxt = w ? `${formatTemp(w.tempC)} · ${w.label}${w.source === 'estimate' ? ' (estimate)' : ''}` : 'weather loading…';
      const tip = `${city.name}, ${city.country} · ${local} local · ${wxTxt}${done ? ' · Passport stamped' : ''}`;
      const pulse = selected
        ? `<circle class="pin-pulse" cx="${px}" cy="${py}" r="12" fill="none" stroke="#F2552C" stroke-width="2"/><circle class="pin-pulse pin-pulse-2" cx="${px}" cy="${py}" r="12" fill="none" stroke="#F2552C" stroke-width="2"/>`
        : '';
      const leader = (mx !== 0 || my !== 0)
        ? `<path d="M${x} ${y} L${px} ${py}" stroke="#FFF6E8" stroke-opacity=".62" stroke-width="1.3"/><circle cx="${x}" cy="${y}" r="2.4" fill="#F2552C" stroke="#FFF6E8" stroke-width="1.2"/>`
        : '';
      const badge = done && !selected
        ? `<circle cx="${px + 8}" cy="${py - 8}" r="4.2" fill="#E9A820" stroke="#14332D" stroke-width="1.4"/>`
        : '';
      const html = `
        <g class="city-pin${inset ? ' is-inset' : ''}${quiet.has(city.id) ? ' is-quiet' : ''}${selected ? ' is-selected' : ''}${done ? ' is-visited' : ''}" data-city="${city.id}" tabindex="0" role="button" aria-label="${escapeHtml(tip)}">
          <title>${escapeHtml(tip)}</title>
          ${leader}
          ${pulse}
          <circle cx="${px}" cy="${py + 3}" r="${2 * r}" fill="url(#pinShadow)" opacity=".55"/>
          <g class="pin-label-pin">
            <rect class="pin-label-bg" x="${rectX.toFixed(1)}" y="${rectY.toFixed(1)}" width="${tw.toFixed(1)}" height="${th}" rx="${th / 2}"/>
            <text class="pin-label-text" x="${(rectX + tw / 2).toFixed(1)}" y="${(rectY + (inset ? 11.6 : 15)).toFixed(1)}" text-anchor="middle">${escapeHtml(city.name)}</text>
          </g>
          <circle cx="${px}" cy="${py}" r="${inset ? 9 : 25}" fill="transparent"/>
          <circle class="pin-outer" cx="${px}" cy="${py}" r="${r}" fill="#FFF8EA" stroke="#14332D" stroke-width="2"/>
          <circle class="pin-inner" cx="${px}" cy="${py}" r="${inset ? 2.4 : 4}" fill="#F2552C"/>
          ${badge}
        </g>`;
      items.push({ id: city.id, x: px, y: py, selected, visited: done, html });
    }
    // Draw selected pin last so its label sits above neighbours
    items.sort((a, b) => Number(a.selected) - Number(b.selected));
    pinsLayer.innerHTML = items.map((i) => i.html).join('');
  }

  const pick = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return;
    const pin = target.closest('[data-city]');
    if (pin) onSelect(pin.getAttribute('data-city') || '');
  };
  container.addEventListener('click', (e) => pick(e.target));
  container.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const pin = (e.target as Element | null)?.closest?.('[data-city]');
      if (pin) {
        e.preventDefault();
        onSelect(pin.getAttribute('data-city') || '');
      }
    }
  });

  return {
    render,
    projection,
    project: (c) => {
      const p = projection([c.lon, c.lat]);
      return p ? [p[0], p[1]] : [0, 0];
    },
  };
}
