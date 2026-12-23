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
<g class="compass-rose" transform="translate(72 486)" opacity="0.55" fill="none" stroke="#FFF6E8" stroke-width="1.2">
  <circle r="25" stroke-opacity=".55"/>
  <circle r="19" stroke-opacity=".25" stroke-dasharray="1.5 4"/>
  <path d="M0 -32 L5 -6 L0 0 L-5 -6 Z" fill="#F2552C" stroke="none"/>
  <path d="M0 32 L5 6 L0 0 L-5 6 Z" fill="#FFF6E8" fill-opacity=".35" stroke="none"/>
  <path d="M-28 0 L-6 4 L0 0 L-6 -4 Z M28 0 L6 4 L0 0 L6 -4 Z" fill="#FFF6E8" fill-opacity=".3" stroke="none"/>
  <text x="0" y="-37" text-anchor="middle" fill="#FFF6E8" stroke="none" font-family="JetBrains Mono Variable, monospace" font-size="8" font-weight="700" letter-spacing=".1em">N</text>
</g>`;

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

  container.innerHTML = `
    <svg viewBox="0 0 ${VB_W} ${VB_H}" preserveAspectRatio="xMidYMid meet" role="group" aria-label="World atlas map with ten drivable cities">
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
      <g id="map-pins"></g>
      ${COMPASS}
    </svg>
  `;
  const pinsLayer = container.querySelector('#map-pins') as SVGGElement;

  function render(selectedId: string, visited: Set<string>, weather: Record<string, WeatherNow>) {
    const items: PinRender[] = [];
    for (const city of cities) {
      const p = projection([city.lon, city.lat]);
      if (!p) continue;
      const [x, y] = [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
      const selected = city.id === selectedId;
      const done = visited.has(city.id);
      const m = city.map ?? { dx: 10, dy: -8, anchor: 'start' as const };
      const anchor = m.anchor ?? 'start';
      const dx = m.dx, dy = m.dy;
      const mx = m.mx ?? 0, my = m.my ?? 0;
      // Marker sits on the real city location, optionally nudged aside with a leader line in crowded Europe.
      const px = x + mx, py = y + my;
      const tw = Math.max(46, city.name.length * 7.0 + 22) + (selected ? 6 : 0);
      const pxLabel = px + dx;
      const rectX = anchor === 'end' ? pxLabel - tw : pxLabel;
      const rectY = py + dy - 11;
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
        <g class="city-pin${selected ? ' is-selected' : ''}${done ? ' is-visited' : ''}" data-city="${city.id}" tabindex="0" role="button" aria-label="${escapeHtml(tip)}">
          <title>${escapeHtml(tip)}</title>
          ${leader}
          ${pulse}
          <circle cx="${px}" cy="${py + 3}" r="17" fill="url(#pinShadow)" opacity=".55"/>
          <g class="pin-label-pin">
            <rect class="pin-label-bg" x="${rectX.toFixed(1)}" y="${rectY.toFixed(1)}" width="${tw.toFixed(1)}" height="22" rx="11"/>
            <text class="pin-label-text" x="${(rectX + tw / 2).toFixed(1)}" y="${(rectY + 15).toFixed(1)}" text-anchor="middle">${escapeHtml(city.name)}</text>
          </g>
          <circle cx="${px}" cy="${py}" r="25" fill="transparent"/>
          <circle class="pin-outer" cx="${px}" cy="${py}" r="8.5" fill="#FFF8EA" stroke="#14332D" stroke-width="2"/>
          <circle class="pin-inner" cx="${px}" cy="${py}" r="4" fill="#F2552C"/>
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
