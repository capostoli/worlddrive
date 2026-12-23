import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/fraunces/full-italic.css';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import './style.css';

import { CITIES, getCityMeta, loadRawCity, loadWeatherForCities, loadWeatherForCity } from './data/cities';
import { geocodePlace, fetchLiveCityData } from './data/customCity';
import { estimateWeather, weatherDrivingNote, conditionLabel } from './data/weather';
import { Game, type CameraMode, type DriveSummary, type GameCallbacks, type SkyMode } from './game/engine';
import { CityWorld } from './game/world';
import { CAR_PAINTS } from './game/carModel';
import { createPaintPreview, type PaintPreviewController } from './game/paintPreview';
import { loadSurfaceAssets } from './game/surfaceAssets';
import { AudioEngine } from './game/audio';
import { createWorldMap, type WorldMapController } from './ui/worldMap';
import { icon, weatherIcon as wxIcon } from './ui/icons';
import type { CityMeta, HudState, RawCityData, SaveData, WeatherNow } from './types';
import { clamp, clockInZone, escapeHtml, formatDistance, formatTime } from './utils';
import { LANDMARKS } from './game/landmarks/registry';

/* ---------------------------------- DOM ---------------------------------- */
const $id = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const screenHome = $id('screen-home');
const screenGame = $id('screen-game');
const homeEl = screenHome;
const headerStamped = $id('header-stamped');
const passportStamps = $id('passport-stamps');
const passportNote = $id('passport-note');
const paintSwatches = $id('paint-swatches');
const paintName = $id('paint-name');
const paintPreview = $id<HTMLCanvasElement>('paint-preview-canvas');
const worldMapEl = $id('world-map');
const cityCardEl = $id('city-card');
const searchForm = $id<HTMLFormElement>('search-form');
const searchInput = $id<HTMLInputElement>('search-input');
const searchBtn = $id<HTMLButtonElement>('search-btn');
const searchIconEl = $id('search-icon');
const searchErrorEl = $id('search-error');

const gameCanvas = $id<HTMLCanvasElement>('game-canvas');
const minimapCanvas = $id<HTMLCanvasElement>('minimap');
const btnExit = $id<HTMLButtonElement>('btn-exit');
const btnSound = $id<HTMLButtonElement>('btn-sound');
const btnSky = $id<HTMLButtonElement>('btn-sky');
const btnCamera = $id<HTMLButtonElement>('btn-camera');
const btnPause = $id<HTMLButtonElement>('btn-pause');
const hudCityEl = $id('hud-city');
const hudCitySubEl = $id('hud-city-sub');
const hudWeatherEl = $id('hud-weather');
const missionCardEl = $id('mission-card');
const missionEyebrow = $id('mission-eyebrow');
const missionPips = $id('mission-pips');
const missionPin = $id('mission-pin');
const missionTarget = $id('mission-target');
const missionSub = $id('mission-sub');
const missionDist = $id('mission-dist');
const missionTimer = $id('mission-timer');
const missionRoad = $id('mission-road');
const turnRow = $id('turn-row');
const turnIcon = $id('turn-icon');
const turnText = $id('turn-text');
const turnDist = $id('turn-dist');
const speedoRoad = $id('speedo-road');
const speedoNum = $id('speedo-num');
const speedoGear = $id('speedo-gear');
const speedoFill = $id('speedo-fill');
const driftChip = $id('drift-chip');
const offroadChip = $id('offroad-chip');
const speedoStyleEl = $id('speedo-style');
const styleScoreEl = $id('style-score');
const styleComboEl = $id('style-combo');
const hudHints = $id('hud-hints');
const countdownEl = $id('countdown');
const toastStack = $id('toast-stack');
const srLive = $id('sr-live');

const pauseOverlay = $id('pause-overlay');
const pauseCity = $id('pause-city');
const pauseWeatherLine = $id('pause-weather-line');
const pauseSkyNote = $id('pause-sky-note');
const pauseSkyToggle = $id('pause-sky-toggle');
const pauseSoundToggle = $id('pause-sound-toggle');
const btnResume = $id<HTMLButtonElement>('btn-resume');
const btnRestart = $id<HTMLButtonElement>('btn-restart');
const btnPauseExit = $id<HTMLButtonElement>('btn-pause-exit');
const pauseClose = $id<HTMLButtonElement>('pause-close');

const finishOverlay = $id('finish-overlay');
const finishCode = $id('finish-code');
const finishCity = $id('finish-city');
const finishCopy = $id('finish-copy');
const finishStats = $id('finish-stats');
const finishLandmarks = $id('finish-landmarks');
const btnNextCity = $id<HTMLButtonElement>('btn-next-city');
const btnDriveAgain = $id<HTMLButtonElement>('btn-drive-again');
const btnFinishAtlas = $id<HTMLButtonElement>('btn-finish-atlas');

const loadingOverlay = $id('loading-overlay');
const loaderKicker = $id('loader-kicker');
const loaderTitle = $id('loader-title');
const loaderStatus = $id('loader-status');
const loaderBarFill = $id('loader-bar-fill');
const loaderCancel = $id<HTMLButtonElement>('loader-cancel');

/* --------------------------------- State --------------------------------- */

const SAVE_KEY = 'worlddrive.save.v2';
const DEFAULT_SAVE: SaveData = { stamps: {}, paint: 0, muted: false, totalDistance: 0, totalDrives: 0 };

function loadSave(): SaveData {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null') as Partial<SaveData> | null;
    if (raw && typeof raw === 'object') {
      return {
        ...DEFAULT_SAVE,
        ...raw,
        stamps: raw.stamps && typeof raw.stamps === 'object' ? raw.stamps : {},
        paint: clamp(Number(raw.paint) || 0, 0, CAR_PAINTS.length - 1),
        muted: Boolean(raw.muted),
      };
    }
  } catch {
    /* private mode / corrupt */
  }
  return { ...DEFAULT_SAVE };
}
let save: SaveData = loadSave();
function persistSave() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* ignore */ }
}

const CITY_ACCENTS: Record<string, string> = {
  'new-york': '#F2552C', paris: '#E9A820', london: '#1C7C74', tokyo: '#D94F70', sydney: '#2A8FA3',
  rio: '#E9A820', reykjavik: '#4B7DA6', 'cape-town': '#D98A2B', rome: '#C8553D', singapore: '#1C7C74',
};

const audio = new AudioEngine(save.muted);
const cityWeather: Record<string, WeatherNow> = {};
for (const c of CITIES) cityWeather[c.id] = estimateWeather(c.tz, c.lat, c.lon);

let selectedCityId = CITIES.find((c) => !save.stamps[c.id])?.id || CITIES[0].id;
let skyMode: SkyMode = 'live';
let worldMap: WorldMapController | null = null;
let game: Game | null = null;
let currentMeta: CityMeta | null = null;
let currentRaw: RawCityData | null = null;
let currentWeather: WeatherNow | null = null;
let paused = false;
let searchBusy = false;
let launchSeq = 0;
let freshStampId: string | null = null;
let finishNextMeta: CityMeta | null = null;
let hintsTimer = 0;
let searchErrorTimer = 0;
let paintPreview3D: PaintPreviewController | null = null;
let cameraModeUI: CameraMode = 'chase';

/* ------------------------------- Small utils ------------------------------- */

const htmlSig = new WeakMap<Element, string>();
function setHtml(el: Element | null, html: string) {
  if (!el) return;
  if (htmlSig.get(el) === html) return;
  htmlSig.set(el, html);
  el.innerHTML = html;
}
function setText(el: Element | null, text: string) {
  if (!el) return;
  if (el.textContent !== text) el.textContent = text;
}
const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function localClock(weather: WeatherNow | null | undefined, meta: CityMeta | null): string {
  const tz = weather?.source === 'live' ? weather.timezone || meta?.tz : meta?.tz;
  if (!tz) return '--:--';
  return clockInZone(tz);
}
function isLiveDay(): boolean {
  if (currentWeather) return currentWeather.source === 'live' ? currentWeather.isDay : currentWeather.isDay;
  return true;
}
function fallbackWeather(meta: CityMeta): WeatherNow {
  return estimateWeather(meta.tz, meta.lat, meta.lon);
}

/* ------------------------------ Static icons ------------------------------ */

function bindStaticIcons() {
  setHtml(btnExit, icon('arrow-left', 20));
  updateCameraUI('chase');
  setHtml(btnPause, icon('pause', 19));
  setHtml(pauseClose, icon('close', 18));
  setHtml(searchIconEl, icon('search', 16));
  setHtml(missionPin, icon('pin', 18));
  setHtml(turnIcon, icon('straight', 19));
  setHtml($id('touch-reset'), icon('reset', 20));
  const tc: Record<string, string> = { left: icon('chevron-left', 26), right: icon('chevron-right', 26), throttle: icon('chevron-up', 28), brake: icon('chevron-down', 24), handbrake: icon('handbrake', 20) };
  document.querySelectorAll<HTMLButtonElement>('[data-control]').forEach((b) => {
    const name = b.dataset.control || '';
    setHtml(b, tc[name] || '');
  });
}

/* ------------------------------ Paint shop ------------------------------ */

function drawPaintPreview(idx: number) {
  const ctx = paintPreview.getContext('2d');
  if (!ctx) return;
  const p = CAR_PAINTS[clamp(idx, 0, CAR_PAINTS.length - 1)];
  const W = paintPreview.width, H = paintPreview.height;
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2 - 2, H / 2 + 2);
  ctx.rotate(-0.08);
  ctx.scale(27, 27);

  // shadow
  ctx.fillStyle = 'rgba(20, 32, 28, 0.26)';
  ctx.beginPath(); ctx.roundRect(-2.0, -0.74, 4.6, 1.9, 0.62); ctx.fill();
  // wheels
  ctx.fillStyle = '#15171b';
  for (const [wx, wy] of [[1.45, -0.93], [1.45, 0.93], [-1.42, -0.93], [-1.42, 0.93]] as [number, number][]) {
    ctx.beginPath(); ctx.roundRect(wx - 0.37, wy - 0.17, 0.74, 0.34, 0.1); ctx.fill();
  }
  // body path
  const body = new Path2D();
  const L = 2.26, Wd = 0.97;
  body.moveTo(-L + 0.55, -Wd); body.lineTo(L - 0.9, -Wd);
  body.quadraticCurveTo(L - 0.28, -Wd * 0.94, L + 0.06, -Wd * 0.5);
  body.quadraticCurveTo(L + 0.16, 0, L + 0.06, Wd * 0.5);
  body.quadraticCurveTo(L - 0.28, Wd * 0.94, L - 0.9, Wd);
  body.lineTo(-L + 0.55, Wd);
  body.quadraticCurveTo(-L - 0.08, Wd * 0.86, -L - 0.06, 0);
  body.quadraticCurveTo(-L - 0.08, -Wd * 0.86, -L + 0.55, -Wd);
  body.closePath();
  const grad = ctx.createLinearGradient(0, -Wd, 0, Wd);
  grad.addColorStop(0, p.light); grad.addColorStop(0.42, p.main); grad.addColorStop(1, p.dark);
  ctx.fillStyle = grad; ctx.fill(body);
  ctx.save(); ctx.clip(body);
  ctx.globalAlpha = p.stripeAlpha; ctx.fillStyle = p.stripe;
  ctx.fillRect(-2.3, -0.29, 4.8, 0.17); ctx.fillRect(-2.3, 0.12, 4.8, 0.17);
  ctx.restore();
  // glass
  ctx.fillStyle = '#14212f';
  ctx.beginPath(); ctx.moveTo(0.2, -0.68); ctx.lineTo(0.86, -0.57); ctx.quadraticCurveTo(0.98, 0, 0.86, 0.57); ctx.lineTo(0.2, 0.68); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-0.98, -0.62); ctx.lineTo(-1.55, -0.52); ctx.quadraticCurveTo(-1.67, 0, -1.55, 0.52); ctx.lineTo(-0.98, 0.62); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.roundRect(-0.9, -0.79, 1.0, 0.14, 0.06); ctx.fill();
  ctx.beginPath(); ctx.roundRect(-0.9, 0.65, 1.0, 0.14, 0.06); ctx.fill();
  ctx.strokeStyle = 'rgba(20, 16, 12, 0.5)'; ctx.lineWidth = 0.06; ctx.stroke(body);
  // lights
  ctx.fillStyle = '#fff2c6';
  ctx.beginPath(); ctx.ellipse(2.16, -0.64, 0.13, 0.2, 0.25, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(2.16, 0.64, 0.13, 0.2, -0.25, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ff5a45';
  ctx.beginPath(); ctx.roundRect(-2.22, -0.78, 0.12, 0.32, 0.05); ctx.fill();
  ctx.beginPath(); ctx.roundRect(-2.22, 0.46, 0.12, 0.32, 0.05); ctx.fill();
  ctx.restore();
}

function renderPaintShop() {
  paintSwatches.innerHTML = CAR_PAINTS.map((p, i) =>
    `<button type="button" class="swatch" data-paint="${i}" style="background:${p.main}" title="${escapeHtml(p.name)}" aria-label="${escapeHtml(p.name)}" aria-pressed="${i === save.paint}"></button>`,
  ).join('');
  paintSwatches.querySelectorAll<HTMLButtonElement>('.swatch').forEach((b) => {
    b.addEventListener('click', () => {
      save.paint = Number(b.dataset.paint) || 0;
      persistSave();
      audio.unlock();
      audio.click();
      renderPaintShop();
      if (game) game.setPaint(save.paint);
    });
  });
  setText(paintName, CAR_PAINTS[save.paint]?.name || '');
  if (paintPreview3D) paintPreview3D.setPaint(save.paint);
  else drawPaintPreview(save.paint);
}

function updateCameraUI(mode: CameraMode) {
  cameraModeUI = mode;
  const labels: Record<CameraMode, string> = { chase: 'CHASE', hood: 'HOOD', drone: 'DRONE' };
  setHtml(btnCamera, `${icon('camera', 18)}<span>${labels[mode]}</span>`);
  btnCamera.title = `Camera: ${labels[mode]} — click or press C to cycle. Drag the view to look around, scroll to zoom.`;
  btnCamera.setAttribute('aria-label', `Camera: ${labels[mode]}. Cycle camera`);
  btnCamera.classList.toggle('is-on', mode !== 'chase');
}

/* ------------------------------ Passport & home ------------------------------ */

function visitedSet(): Set<string> {
  return new Set(CITIES.filter((c) => save.stamps[c.id]).map((c) => c.id));
}

function renderPassport(freshId: string | null = null) {
  const count = CITIES.filter((c) => save.stamps[c.id]).length;
  setText(headerStamped, String(count));
  setText(passportNote, count === 0 ? '10 cities await a stamp' : count >= CITIES.length ? 'All ten stamped — a true world driver.' : `${count} of ${CITIES.length} stamped · ${CITIES.length - count} to go`);
  passportStamps.innerHTML = CITIES.map((c) => {
    const done = Boolean(save.stamps[c.id]);
    const st = save.stamps[c.id];
    const title = done ? `${c.name} · stamped ${new Date(st.date).toLocaleDateString()} · best ${formatTime(st.time)}` : `${c.name} · not stamped yet`;
    return `<div class="stamp${done ? ' is-done' : ''}${freshId === c.id ? ' is-fresh' : ''}" title="${escapeHtml(title)}">
      <div class="stamp-circle">${escapeHtml(c.code)}</div>
      <div class="stamp-name">${escapeHtml(c.name.replace('Rio de Janeiro', 'Rio').replace('Reykjavík', 'Reykjavik').replace('Cape Town', 'Cape Town'))}</div>
    </div>`;
  }).join('');
}

function skySegmentedHtml(prefix: string): string {
  const mk = (val: SkyMode, label: string) => `<button type="button" data-sky="${val}" class="${skyMode === val ? 'is-active' : ''}" aria-pressed="${skyMode === val}">${label}</button>`;
  return mk('live', 'Live sky') + mk('day', 'Daylight') + mk('night', 'Night');
}

function renderCityCard(animate = false) {
  const meta = getCityMeta(selectedCityId);
  if (!meta) return;
  const w = cityWeather[meta.id] || fallbackWeather(meta);
  const tz = w.source === 'live' ? w.timezone || meta.tz : meta.tz;
  const clock = clockInZone(tz);
  const stamped = save.stamps[meta.id];
  const accent = CITY_ACCENTS[meta.id] || 'var(--coral)';
  cityCardEl.style.setProperty('--city-accent', accent);
  const stops = meta.landmarks.slice(0, 3);
  cityCardEl.innerHTML = `
    <div class="cc-main">
      <div class="cc-eyebrow">
        <span>${escapeHtml(meta.country)}</span><span class="cc-dot">/</span><span class="cc-continent">${escapeHtml(meta.continent)}</span><span class="cc-dot">/</span><span>${clock} local</span>
        ${stamped ? '<span class="cc-stamped">STAMPED ✓</span>' : ''}
      </div>
      <div class="cc-title-row"><h2>${escapeHtml(meta.name)}</h2><span class="cc-code">${escapeHtml(meta.code)}</span></div>
      <div class="cc-weather-row">
        <span class="cc-weather-chip">${wxIcon(w.condition, w.isDay, 18)}<b>${Math.round(w.tempC)}°C</b> ${escapeHtml(conditionLabel(w.condition))}</span>
        <span class="cc-weather-note">${w.source === 'live' ? 'Live sky' : 'Offline estimate'} · ${escapeHtml(weatherDrivingNote(w))}</span>
      </div>
      <p class="cc-blurb">${escapeHtml(meta.blurb)}</p>
    </div>
    <div class="cc-landmarks">
      <div class="cc-label">Today's three postcards</div>
      <ol class="cc-stops">
        ${stops.map((l, i) => `<li><span>${i + 1}</span><b>${escapeHtml(l.name)}</b></li>`).join('')}
      </ol>
      <div class="cc-meta" style="margin-top:8px">5 hand-modelled landmarks in this city · 2 bonus icons to spot en route</div>
    </div>
    <div class="cc-action">
      <div class="cc-sky">
        <span class="cc-sky-label">Lighting preview</span>
        <div class="segmented" id="card-sky-toggle" role="group" aria-label="Lighting preview">${skySegmentedHtml('card')}</div>
      </div>
      <button class="cc-start" id="start-drive-btn" type="button">
        <span>Start the engine</span><span class="start-arrow">${icon('arrow-right', 16)}</span>
      </button>
      <div class="cc-meta"><b>${escapeHtml(meta.code)}</b> · real OSM streets · best ${stamped ? formatTime(stamped.time) : '—'}</div>
    </div>`;
  $id('start-drive-btn').addEventListener('click', () => {
    audio.unlock(); audio.click();
    void startCity(meta);
  });
  cityCardEl.querySelectorAll<HTMLButtonElement>('#card-sky-toggle button').forEach((b) => {
    b.addEventListener('click', () => {
      skyMode = (b.dataset.sky as SkyMode) || 'live';
      audio.unlock(); audio.click();
      updateSkyUI();
    });
  });
  if (animate) {
    cityCardEl.classList.remove('is-swapping');
    void cityCardEl.offsetWidth;
    cityCardEl.classList.add('is-swapping');
    window.setTimeout(() => cityCardEl.classList.remove('is-swapping'), 420);
  }
}

function refreshMap() {
  if (!worldMap) return;
  worldMap.render(selectedCityId, visitedSet(), cityWeather);
}

function selectCity(id: string, opts: { sound?: boolean; scrollCard?: boolean } = {}) {
  if (!getCityMeta(id)) return;
  const changed = id !== selectedCityId;
  selectedCityId = id;
  if (opts.sound !== false) { audio.unlock(); audio.select(); }
  refreshMap();
  renderCityCard(true);
  if (changed && opts.scrollCard && window.innerWidth <= 1020) {
    window.setTimeout(() => cityCardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80);
  }
}

function showSearchError(msg: string | null) {
  window.clearTimeout(searchErrorTimer);
  if (!msg) { searchErrorEl.hidden = true; searchErrorEl.textContent = ''; return; }
  searchErrorEl.textContent = msg;
  searchErrorEl.hidden = false;
  searchErrorTimer = window.setTimeout(() => { searchErrorEl.hidden = true; }, 9500);
}

async function refreshWeather() {
  try {
    const res = await loadWeatherForCities(CITIES);
    Object.assign(cityWeather, res);
    refreshMap();
    if (!screenHome.hidden && !game && !cityCardEl.classList.contains('is-swapping')) renderCityCard(false);
  } catch {
    /* fall back to the clearly-labelled offline estimates already in cityWeather */
  }
}

/* ------------------------------- Loading UI ------------------------------- */

function showLoading(kicker: string, title: string, status: string, percent: number) {
  setText(loaderKicker, kicker);
  setText(loaderTitle, title);
  setText(loaderStatus, status);
  loaderBarFill.style.width = `${clamp(percent, 4, 100)}%`;
  loaderBarFill.style.opacity = '1';
  loadingOverlay.hidden = false;
}
function updateLoading(status: string, percent?: number) {
  setText(loaderStatus, status);
  if (typeof percent === 'number') loaderBarFill.style.width = `${clamp(percent, 4, 100)}%`;
}
function hideLoading() {
  loadingOverlay.hidden = true;
  loaderCancel.hidden = true;
}

/* ------------------------------- Start a drive ------------------------------- */

async function startCity(meta: CityMeta, opts: { live?: boolean; rawData?: RawCityData } = {}) {
  const seq = ++launchSeq;
  audio.unlock();
  audio.setPaused(false);
  audio.stopEngine();
  if (game) game.setPaused(true);
  paused = false;
  pauseOverlay.hidden = true;
  finishOverlay.hidden = true;
  showSearchError(null);
  showLoading(opts.live ? 'LIVE EXPEDITION' : 'PREPARING THE STREETS', meta.name,
    opts.live ? `Finding ${meta.name} on the open map…` : 'Pulling real streets from OpenStreetMap…', opts.live ? 5 : 22);
  loaderCancel.hidden = !(opts.live && !opts.rawData);

  try {
    let raw = opts.rawData;
    let weather: WeatherNow;
    if (opts.live && !raw) {
      raw = await fetchLiveCityData(meta, (label, pct) => {
        if (seq === launchSeq) updateLoading(label, pct);
      });
      if (seq !== launchSeq) return;
      loaderCancel.hidden = true;
      updateLoading('Checking the live sky above town…', 92);
      weather = await loadWeatherForCity(meta);
    } else {
      if (!raw) {
        updateLoading('Pulling real streets from OpenStreetMap…', 34);
        raw = await loadRawCity(meta.id);
      }
      if (seq !== launchSeq) return;
      updateLoading(`Checking the live sky above ${meta.name}…`, 68);
      weather = await loadWeatherForCity(meta);
    }
    if (seq !== launchSeq) return;
    if (weather.source === 'live' && weather.timezone) meta.tz = weather.timezone;
    if (!opts.live) cityWeather[meta.id] = weather;
    updateLoading('Raising the 3D city and warming the engine…', 86);
    await loadSurfaceAssets();
    if (seq !== launchSeq) return;
    const world = new CityWorld(raw);
    if (world.missions.length < 3) {
      throw new Error(opts.live
        ? `${meta.name} only gave up ${world.missions.length} drivable landmark${world.missions.length === 1 ? '' : 's'} from OpenStreetMap. Try a nearby larger city.`
        : `The map around ${meta.name} is missing its postcard stops. Try another city.`);
    }
    await delay(240);
    if (seq !== launchSeq) return;
    updateLoading('Developing the street scene…', 94);
    if (!await startDriveSession(meta, raw, world, weather, () => seq === launchSeq)) return;
    hideLoading();
  } catch (err) {
    if (seq !== launchSeq) return;
    hideLoading();
    const rawMsg = err instanceof Error ? err.message : 'Something went wrong while preparing that drive. Try again or pick another city.';
    const msg = /overpass/i.test(rawMsg)
      ? 'OpenStreetMap’s live servers are busy right now. Try again in a moment — or pick one of the ten ready-to-drive cities.'
      : rawMsg;
    showSearchError(msg);
    srAnnounce(msg);
    // If the failure happened while not on home, make sure home is visible with the error
    if (screenHome.hidden) goHome(false);
  }
}

async function startDriveSession(meta: CityMeta, raw: RawCityData, world: CityWorld, weather: WeatherNow, current: () => boolean): Promise<boolean> {
  if (game) { game.destroy(); game = null; }
  window.clearTimeout(hintsTimer);
  currentMeta = meta;
  currentRaw = raw;
  currentWeather = weather;
  paused = false;
  finishNextMeta = null;
  pauseOverlay.hidden = true;
  finishOverlay.hidden = true;
  toastStack.innerHTML = '';
  countdownEl.innerHTML = '';
  htmlSig.delete(countdownEl);

  // Static HUD bits
  setText(hudCityEl, meta.name);
  setText(hudCitySubEl, `${meta.country} · ${localClock(weather, meta)} local`);
  setWeatherChip(weather);
  updateSoundUI();
  updateSkyUI();
  setText(speedoNum, '000');
  setText(speedoGear, 'N');
  setText(speedoRoad, '—');
  speedoFill.style.width = '0%';
  driftChip.classList.remove('is-on');
  offroadChip.classList.remove('is-on');
  setText(styleScoreEl, '0');
  setText(styleComboEl, '×1');
  speedoStyleEl.classList.remove('is-active', 'is-hot');
  updateCameraUI('chase');
  htmlSig.delete(missionEyebrow); htmlSig.delete(missionPips); htmlSig.delete(missionTarget); htmlSig.delete(missionSub);
  htmlSig.delete(missionDist); htmlSig.delete(missionTimer); htmlSig.delete(missionRoad);
  htmlSig.delete(turnIcon); htmlSig.delete(turnText); htmlSig.delete(turnDist);

  screenHome.hidden = true;
  screenGame.hidden = false;
  (document.activeElement as HTMLElement | null)?.blur?.();

  const callbacks: GameCallbacks = {
    onHud: (h) => updateHud(h, meta, weather),
    onCountdown: (label) => updateCountdown(label),
    onToast: (t) => pushToast(t),
    onMissionAdvance: (p) => {
      if (!p.done) srAnnounce(`Postcard delivered. Next stop: ${world.missions[Math.min(p.index, world.missions.length - 1)]?.name || ''}`);
    },
    onFinish: (summary) => handleFinish(summary, meta, weather),
    onCamera: (mode) => updateCameraUI(mode),
  };
  game = new Game(gameCanvas, minimapCanvas, meta, world, weather, audio, { paintIdx: save.paint, skyMode }, callbacks);
  const session = game;
  await session.prepare();
  // Another launch (or leaving to the atlas) may have replaced this session while shaders were compiling.
  if (!current() || game !== session) return false;
  session.start();

  if (!document.body.classList.contains('is-touch')) {
    hudHints.classList.remove('is-dim');
    hintsTimer = window.setTimeout(() => hudHints.classList.add('is-dim'), 9000);
  }
  return true;
}

/* ------------------------------- Weather UI ------------------------------- */

function setWeatherChip(w: WeatherNow) {
  const label = w.source === 'live' ? w.label : `${w.label} (est.)`;
  hudWeatherEl.innerHTML = `${wxIcon(w.condition, w.isDay, 22)}<b>${Math.round(w.tempC)}°C</b><span class="hud-wx-label">${escapeHtml(label)}</span>`;
  hudWeatherEl.title = `${w.label}, ${w.tempC}°C · feels ${w.feelsC}°C · wind ${w.windKmh} km/h · ${weatherDrivingNote(w)}${w.source === 'live' ? ' · live from Open-Meteo' : ' · offline estimate'}`;
}

/* --------------------------------- HUD update --------------------------------- */

function updateHud(h: HudState, meta: CityMeta, weather: WeatherNow) {
  setText(speedoNum, String(h.speedKmh).padStart(3, '0'));
  setText(speedoGear, h.gear);
  speedoFill.style.width = `${clamp((h.speedKmh / 140) * 100, 0, 100).toFixed(1)}%`;
  setText(speedoRoad, h.onRoad ? h.roadName.toUpperCase() : 'OFF-ROAD');
  speedoRoad.classList.toggle('is-off', !h.onRoad);
  driftChip.classList.toggle('is-on', h.drift);
  offroadChip.classList.toggle('is-on', !h.onRoad);
  setText(styleScoreEl, h.styleScore.toLocaleString('en-US'));
  setText(styleComboEl, `×${h.styleMult}`);
  speedoStyleEl.classList.toggle('is-active', h.flowActive && h.styleMult > 1);
  speedoStyleEl.classList.toggle('is-hot', h.styleMult >= 3);

  const isDoneDelivered = h.delivered > h.targetIndex;
  let eyebrow: string;
  if (!h.targetName || h.targetIndex >= h.targetCount) eyebrow = 'ALL POSTCARDS DELIVERED';
  else if (isDoneDelivered) eyebrow = `POSTCARD ${h.delivered} OF ${h.targetCount} · DELIVERED`;
  else eyebrow = `POSTCARD ${h.targetIndex + 1} OF ${h.targetCount}`;
  setText(missionEyebrow, eyebrow);

  let pips = '';
  for (let i = 0; i < h.targetCount; i++) {
    const done = i < h.delivered;
    const cur = !done && i === h.targetIndex && Boolean(h.targetName);
    pips += `<i class="mission-pip${done ? ' is-done' : cur ? ' is-current' : ''}"></i>`;
  }
  setHtml(missionPips, pips);

  setText(missionTarget, h.targetName || 'Route complete');
  setText(missionSub, h.targetSub && h.targetName && h.targetSub !== h.targetName ? h.targetSub : '');
  if (!h.targetName) setText(missionDist, 'ALL DONE');
  else if (isDoneDelivered) setText(missionDist, 'DELIVERED ✓');
  else setText(missionDist, formatDistance(h.targetDistM));
  setText(missionTimer, formatTime(h.timeSec));
  setText(missionRoad, `${localClock(weather, meta)} local`);

  const ins = h.instruction;
  const iconName = ins.type === 'left' ? 'turn-left' : ins.type === 'right' ? 'turn-right' : ins.type === 'arrive' ? 'arrive' : ins.type === 'rejoin' ? 'navigate' : ins.type === 'flag' ? 'flag' : 'straight';
  setHtml(turnIcon, icon(iconName, 19));
  setText(turnText, ins.text);
  let distTxt = '';
  if (ins.type === 'left' || ins.type === 'right') distTxt = `in ${formatDistance(ins.distance)}`;
  else if (ins.type === 'arrive') distTxt = ins.distance > 25 ? formatDistance(ins.distance) : 'ARRIVE';
  else if (ins.type === 'rejoin') distTxt = 'OFF ROUTE';
  else if (ins.distance > 0) distTxt = formatDistance(ins.distance);
  setText(turnDist, distTxt);
  missionCardEl.classList.toggle('is-turn', ins.type === 'left' || ins.type === 'right');
  missionCardEl.classList.toggle('is-arrive', ins.type === 'arrive');
  missionCardEl.classList.toggle('is-rejoin', ins.type === 'rejoin');

  setText(hudCitySubEl, `${meta.country} · ${localClock(weather, meta)} local`);
}

function updateCountdown(label: string | null) {
  if (!label) {
    countdownEl.innerHTML = '';
    htmlSig.delete(countdownEl);
    return;
  }
  const html = `<span class="${label === 'GO!' ? 'go' : ''}">${escapeHtml(label)}</span>`;
  htmlSig.delete(countdownEl);
  setHtml(countdownEl, html);
}

function srAnnounce(msg: string) {
  srLive.textContent = '';
  window.setTimeout(() => { srLive.textContent = msg; }, 30);
}

/* --------------------------------- Toasts --------------------------------- */

function pushToast(t: { eyebrow?: string; title: string; body?: string; tone?: 'good' | 'info' | 'warn' }) {
  const tone = t.tone || 'info';
  while (toastStack.children.length >= 2) toastStack.firstElementChild?.remove();
  const icoName = tone === 'good' ? 'stamp' : tone === 'warn' ? 'reset' : 'info';
  const el = document.createElement('div');
  el.className = `toast tone-${tone}`;
  el.innerHTML = `
    <span class="toast-icon">${icon(icoName, 19)}</span>
    <div class="toast-body">
      ${t.eyebrow ? `<div class="toast-eyebrow">${escapeHtml(t.eyebrow)}</div>` : ''}
      <div class="toast-title">${escapeHtml(t.title)}</div>
      ${t.body ? `<div class="toast-text">${escapeHtml(t.body)}</div>` : ''}
    </div>`;
  toastStack.appendChild(el);
  const ttl = tone === 'good' ? 5200 : 4300;
  window.setTimeout(() => {
    el.classList.add('is-leaving');
    window.setTimeout(() => el.remove(), 320);
  }, ttl);
  srAnnounce(`${t.eyebrow ? t.eyebrow + ': ' : ''}${t.title}`);
}

/* ------------------------------ Sound & sky UI ------------------------------ */

function updateSoundUI() {
  setHtml(btnSound, icon(save.muted ? 'sound-off' : 'sound-on', 20));
  btnSound.classList.toggle('is-muted', save.muted);
  btnSound.title = save.muted ? 'Unmute sound (M)' : 'Mute sound (M)';
  btnSound.setAttribute('aria-label', save.muted ? 'Unmute sound' : 'Mute sound');
  pauseSoundToggle.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
    const on = (b.dataset.sound === 'off') === save.muted;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

function setMuted(m: boolean) {
  save.muted = m;
  persistSave();
  audio.unlock();
  audio.setMuted(m);
  updateSoundUI();
}

function effectiveDay(): boolean {
  if (skyMode === 'day') return true;
  if (skyMode === 'night') return false;
  return isLiveDay();
}

function updateSkyUI() {
  if (game) game.setSkyMode(skyMode);
  const day = effectiveDay();
  setHtml(btnSky, `${icon(day ? 'sun' : 'moon', 18)}<span>${skyMode === 'live' ? 'LIVE' : skyMode === 'day' ? 'DAY' : 'NIGHT'}</span>`);
  btnSky.classList.toggle('is-day', skyMode === 'day');
  btnSky.title = skyMode === 'live'
    ? 'Lighting: live local sky — click to preview another time of day (weather grip stays real)'
    : 'Lighting: preview override — click to return to the live local sky';
  const mark = (root: ParentNode | null) => {
    root?.querySelectorAll<HTMLButtonElement>('button[data-sky]').forEach((b) => {
      const on = b.dataset.sky === skyMode;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
  };
  mark(pauseSkyToggle);
  mark(cityCardEl.querySelector('#card-sky-toggle'));
  if (currentWeather && currentMeta) {
    const liveDay = currentWeather.isDay;
    setText(pauseSkyNote, skyMode === 'live'
      ? `Live local sky · ${liveDay ? 'daytime' : 'night'} in ${currentMeta.name}`
      : skyMode === 'day' ? 'Daylight preview · grip stays live' : 'Night-lights preview · grip stays live');
  }
}

function cycleSky() {
  if (skyMode === 'live') skyMode = isLiveDay() ? 'night' : 'day';
  else skyMode = 'live';
  audio.unlock(); audio.click();
  updateSkyUI();
}

/* --------------------------------- Pause --------------------------------- */

function openPause() {
  if (!game || paused || game.phase === 'finished' || game.finishing) return;
  paused = true;
  game.setPaused(true);
  setText(pauseCity, currentMeta?.name || '');
  pauseWeatherLine.textContent = currentWeather && currentMeta
    ? `${currentWeather.label}, ${Math.round(currentWeather.tempC)}°C in ${currentMeta.name} — ${weatherDrivingNote(currentWeather)}.`
    : 'Take a breath. The streets aren’t going anywhere.';
  updateSoundUI();
  updateSkyUI();
  pauseOverlay.hidden = false;
  setHtml(btnPause, icon('play', 19));
  btnPause.title = 'Resume';
  window.setTimeout(() => btnResume.focus(), 40);
}

function closePause(restoreFocus = true) {
  if (!paused) return;
  paused = false;
  game?.setPaused(false);
  pauseOverlay.hidden = true;
  setHtml(btnPause, icon('pause', 19));
  btnPause.title = 'Pause';
  if (restoreFocus) (document.activeElement as HTMLElement | null)?.blur?.();
}

function togglePause() {
  if (!game || game.phase === 'finished') return;
  if (paused) closePause(); else openPause();
}

/* --------------------------------- Finish --------------------------------- */

function handleFinish(summary: DriveSummary, meta: CityMeta, weather: WeatherNow) {
  const prev = save.stamps[summary.cityId];
  const isBest = !prev || summary.timeSec < prev.time;
  save.stamps[summary.cityId] = {
    time: isBest ? summary.timeSec : prev.time,
    distance: summary.distanceM,
    topSpeed: summary.topSpeedKmh,
    date: new Date().toISOString(),
    style: Math.max(prev?.style ?? 0, summary.styleScore),
  };
  save.totalDrives = (save.totalDrives || 0) + 1;
  save.totalDistance = (save.totalDistance || 0) + summary.distanceM;
  persistSave();
  freshStampId = summary.cityId;

  const idx = CITIES.findIndex((c) => c.id === summary.cityId);
  const order = idx >= 0 ? [...CITIES.slice(idx + 1), ...CITIES.slice(0, idx)] : CITIES;
  finishNextMeta = order.find((c) => !save.stamps[c.id]) || null;

  setText(finishCode, (meta.code || meta.name.slice(0, 3)).toUpperCase());
  setText(finishCity, meta.name);
  if (finishNextMeta && !meta.custom) {
    const realSky = `${weather.source === 'live' ? 'Live' : 'Estimated'} weather: ${weather.label.toLowerCase()}, ${Math.round(weather.tempC)}°C.`;
    finishCopy.textContent = isBest
      ? `Three postcards delivered in a new best time. ${realSky} Another stamp for the atlas.`
      : `Three postcards delivered. Your best in ${meta.name} still stands at ${formatTime(save.stamps[summary.cityId].time)} — the atlas keeps the stamp.`;
  } else if (meta.custom) {
    finishCopy.textContent = `Fetched live from OpenStreetMap and driven in ${formatTime(summary.timeSec)}. Three real postcards delivered in ${meta.name}.`;
  } else {
    finishCopy.textContent = `That's all ten cities stamped. Every street real, every postcard delivered — a proper world driver.`;
  }

  const avgKmh = summary.timeSec > 0 ? (summary.distanceM / summary.timeSec) * 3.6 : 0;
  const distTxt = (summary.distanceM / 1000).toFixed(2);
  const driftTxt = summary.driftM >= 1000 ? `${(summary.driftM / 1000).toFixed(2)}` : `${Math.round(summary.driftM)}`;
  const driftUnit = summary.driftM >= 1000 ? 'km' : 'm';
  const styleSub = summary.styleScore >= 12000 ? 'street legend' : summary.styleScore >= 6000 ? 'flow state' : summary.styleScore >= 3000 ? 'smooth operator' : summary.styleScore >= 1000 ? 'finding the flow' : 'chain up drifts & near misses';
  finishStats.innerHTML = `
    <div class="finish-stat"><div class="fs-label">Time</div><div class="fs-value">${formatTime(summary.timeSec)}</div><div class="fs-sub">${isBest ? (prev ? 'NEW BEST' : 'FIRST STAMP') : `BEST ${formatTime(save.stamps[summary.cityId].time)}`}</div></div>
    <div class="finish-stat"><div class="fs-label">Distance</div><div class="fs-value">${distTxt}<small>km</small></div><div class="fs-sub">${Math.round(avgKmh)} km/h avg</div></div>
    <div class="finish-stat"><div class="fs-label">Top speed</div><div class="fs-value">${Math.round(summary.topSpeedKmh)}<small>km/h</small></div><div class="fs-sub">${summary.resets === 0 ? '0 resets · clean' : `${summary.resets} reset${summary.resets === 1 ? '' : 's'}`}</div></div>
    <div class="finish-stat"><div class="fs-label">Drifting</div><div class="fs-value">${driftTxt}<small>${driftUnit}</small></div><div class="fs-sub">${summary.driftM > 90 ? 'tyre whisperer' : summary.driftM > 25 ? 'sideways fun' : 'grip kept'}</div></div>
    <div class="finish-stat finish-stat-style"><div class="fs-label">Style</div><div class="fs-value">${summary.styleScore.toLocaleString('en-US')}</div><div class="fs-sub">${styleSub}</div></div>`;
  finishLandmarks.innerHTML = summary.landmarks.map((l) =>
    `<div class="fl-row"><span class="fl-check">${icon('check', 12)}</span>${escapeHtml(l.name)}${l.local ? `<em>${escapeHtml(l.local)}</em>` : ''}</div>`,
  ).join('');

  btnNextCity.innerHTML = finishNextMeta
    ? `Next stop · ${escapeHtml(finishNextMeta.name)} ${icon('arrow-right', 16)}`
    : `All cities stamped ${icon('check', 16)}`;
  finishOverlay.hidden = false;
  setHtml(btnPause, icon('pause', 19));
  window.setTimeout(() => btnNextCity.focus(), 80);
}

/* --------------------------------- Go home --------------------------------- */

function goHome(selectNext = true) {
  launchSeq++;
  window.clearTimeout(hintsTimer);
  closePause(false);
  if (game) { game.destroy(); game = null; }
  audio.stopEngine();
  audio.setPaused(false);
  pauseOverlay.hidden = true;
  finishOverlay.hidden = true;
  loadingOverlay.hidden = true;
  countdownEl.innerHTML = '';
  htmlSig.delete(countdownEl);
  toastStack.innerHTML = '';
  currentMeta = null;
  currentRaw = null;
  currentWeather = null;
  paused = false;
  screenGame.hidden = true;
  screenHome.hidden = false;
  homeEl.scrollTop = 0;
  const fresh = freshStampId;
  freshStampId = null;
  if (selectNext) {
    const nextUnstamped = CITIES.find((c) => !save.stamps[c.id]);
    if (nextUnstamped) selectedCityId = nextUnstamped.id;
    else if (!getCityMeta(selectedCityId)) selectedCityId = CITIES[0].id;
  }
  renderPassport(fresh);
  refreshMap();
  renderCityCard(false);
  updateSkyUI();
  updateSoundUI();
  srAnnounce('Back at the world atlas.');
  window.setTimeout(() => {
    const target = fresh ? document.querySelector(`[data-city="${fresh}"]`) : worldMapEl.querySelector(`[data-city="${selectedCityId}"]`);
    (target as HTMLElement | SVGElement | null)?.focus?.({ preventScroll: true });
  }, 60);
}

/* ------------------------------- Restart flow ------------------------------- */

function restartCurrent() {
  const meta = currentMeta;
  const raw = currentRaw;
  if (!meta) return;
  closePause(false);
  pauseOverlay.hidden = true;
  finishOverlay.hidden = true;
  if (raw) void startCity(meta, { rawData: raw });
  else void startCity(meta);
}

/* ------------------------------- Search flow ------------------------------- */

async function handleSearchSubmit(e: SubmitEvent) {
  e.preventDefault();
  if (searchBusy) return;
  const q = searchInput.value.trim();
  if (!q) { searchInput.focus(); return; }
  audio.unlock();
  searchBusy = true;
  showSearchError(null);
  searchForm.classList.add('is-loading');
  searchBtn.textContent = '…';
  try {
    const meta = await geocodePlace(q);
    searchInput.value = '';
    searchInput.blur();
    await startCity(meta, { live: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Could not find that place.';
    showSearchError(msg);
    srAnnounce(msg);
  } finally {
    searchBusy = false;
    searchForm.classList.remove('is-loading');
    searchBtn.textContent = 'Go';
  }
}

/* ------------------------------- Event wiring ------------------------------- */

function detectTouch() {
  const coarse = window.matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && window.matchMedia('(hover: none)').matches);
  document.body.classList.toggle('is-touch', coarse);
}

function bindEvents() {
  detectTouch();
  try { window.matchMedia('(pointer: coarse)').addEventListener('change', detectTouch); } catch { /* older browsers */ }
  worldMap = createWorldMap(worldMapEl, CITIES, (id) => selectCity(id, { scrollCard: true }));
  refreshMap();
  renderCityCard(false);
  renderPassport();
  paintPreview3D = createPaintPreview(paintPreview);
  renderPaintShop();
  bindStaticIcons();
  updateSoundUI();
  updateSkyUI();
  void refreshWeather();

  searchForm.addEventListener('submit', (e) => { void handleSearchSubmit(e as SubmitEvent); });

  // Cancel a long live Overpass fetch and stay on the atlas
  loaderCancel.addEventListener('click', () => {
    launchSeq++;
    hideLoading();
    audio.unlock(); audio.click();
    searchBusy = false;
    searchForm.classList.remove('is-loading');
    searchBtn.textContent = 'Go';
    srAnnounce('Live fetch cancelled. You are back at the atlas.');
  });

  // Keep the HUD's local clock honest during long drives
  window.setInterval(() => {
    if (game && currentMeta) {
      setText(hudCitySubEl, `${currentMeta.country} · ${localClock(currentWeather, currentMeta)} local`);
    }
  }, 30000);

  // ---- Game buttons ----
  btnExit.addEventListener('click', () => {
    audio.click();
    if (game && game.phase !== 'finished' && !paused && !game.finishing) openPause();
    else goHome();
  });
  btnExit.title = 'Pause / exit to atlas';
  btnSound.addEventListener('click', () => { setMuted(!save.muted); audio.click(); });
  btnSky.addEventListener('click', cycleSky);
  btnCamera.addEventListener('click', () => { audio.unlock(); game?.cycleCamera(); });
  btnPause.addEventListener('click', () => { audio.click(); togglePause(); });

  // Pause modal
  pauseClose.addEventListener('click', () => { audio.click(); closePause(); });
  btnResume.addEventListener('click', () => { audio.click(); closePause(); });
  btnRestart.addEventListener('click', () => { audio.click(); restartCurrent(); });
  btnPauseExit.addEventListener('click', () => { audio.click(); goHome(); });
  pauseSkyToggle.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
    b.addEventListener('click', () => {
      skyMode = (b.dataset.sky as SkyMode) || 'live';
      audio.unlock(); audio.click();
      updateSkyUI();
    });
  });
  pauseSoundToggle.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
    b.addEventListener('click', () => {
      setMuted(b.dataset.sound === 'off');
      audio.click();
    });
  });
  pauseOverlay.addEventListener('pointerdown', (e) => { if (e.target === pauseOverlay) closePause(); });

  // Finish modal
  btnNextCity.addEventListener('click', () => {
    audio.click();
    const next = finishNextMeta;
    finishOverlay.hidden = true;
    if (next) void startCity(next);
    else goHome();
  });
  btnDriveAgain.addEventListener('click', () => {
    audio.click();
    restartCurrent();
  });
  btnFinishAtlas.addEventListener('click', () => { audio.click(); goHome(); });

  // Touch controls
  document.querySelectorAll<HTMLButtonElement>('[data-control]').forEach((btn) => {
    const name = btn.dataset.control as 'throttle' | 'brake' | 'left' | 'right' | 'handbrake';
    const press = (down: boolean) => {
      btn.classList.toggle('is-held', down);
      game?.setVirtualControl(name, down);
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      audio.unlock();
      try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      press(true);
    });
    const release = () => press(false);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  });
  const touchReset = $id<HTMLButtonElement>('touch-reset');
  touchReset.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    audio.unlock(); audio.click();
    game?.resetCar();
  });
  touchReset.addEventListener('contextmenu', (e) => e.preventDefault());

  // Global keyboard shortcuts for pause / mute (works even while engine has focus)
  window.addEventListener('keydown', (e) => {
    const tgt = e.target as HTMLElement | null;
    if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA')) return;
    if (!loadingOverlay.hidden) {
      if (e.code === 'Escape' && !loaderCancel.hidden) { e.preventDefault(); loaderCancel.click(); }
      return;
    }
    if (screenGame.hidden) return;
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (!finishOverlay.hidden) return;
      e.preventDefault();
      togglePause();
    } else if (e.code === 'KeyM') {
      setMuted(!save.muted);
    }
  }, { capture: true });

  // Auto-pause if the tab loses focus mid-drive
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game && !paused && game.phase === 'driving' && !game.finishing) openPause();
  });
}

/* ---------------------------------- Boot ---------------------------------- */

bindEvents();

// Opt-in diagnostics for automated playtests: add ?debug=1 to the URL. Nothing is exposed without it.
if (new URLSearchParams(window.location.search).has('debug')) {
  (window as unknown as Record<string, unknown>).__worlddrive = {
    get game() { return game; },
    get save() { return save; },
    get cameraModeUI() { return cameraModeUI; },
    startCity,
    goHome,
    setSky(mode: SkyMode) { skyMode = mode; updateSkyUI(); },
    /** Photo-mode camera for automated landmark audit screenshots. */
    setFreeCamera(pos: [number, number, number], target: [number, number, number], fov = 55, hideHud = true) {
      if (!game) return false;
      game.paused = true;
      (game as unknown as { renderer: { setDebugCamera: (p: [number, number, number], t: [number, number, number], f: number, h: boolean) => void } }).renderer.setDebugCamera(pos, target, fov, hideHud);
      if (hideHud) { const hud = document.getElementById('hud'); if (hud) hud.style.display = 'none'; }
      return true;
    },
    clearFreeCamera() {
      if (!game) return;
      (game as unknown as { renderer: { clearDebugCamera: () => void } }).renderer.clearDebugCamera();
      game.paused = false;
      const hud = document.getElementById('hud'); if (hud) hud.style.display = '';
    },
    frameStats() {
      if (!game) return null;
      return (game as unknown as { renderer: { getFrameStats: () => unknown } }).renderer.getFrameStats();
    },
    /** Resolved curated landmarks (id, name, local x/y, yaw) for the current city. */
    landmarks() {
      if (!game) return [];
      const city = (game as unknown as { renderer: { city: { resolvedLandmarks: { def: { id: string; name: string; kind: string }; x: number; y: number; yaw: number }[] } } }).renderer.city;
      return city.resolvedLandmarks.map((r) => ({ id: r.def.id, name: r.def.name, kind: r.def.kind, x: r.x, y: r.y, yaw: r.yaw }));
    },
    /** All landmarks defined for every city (for QA/audit tooling). */
    landmarkRegistry: LANDMARKS.map((l) => ({ id: l.id, city: l.city, name: l.name, kind: l.kind })),
    setWeather(condition: WeatherNow['condition']) {
      if (!currentWeather || !game) return;
      const labels: Record<WeatherNow['condition'], string> = {
        clear: 'Clear', partly: 'Partly cloudy', overcast: 'Overcast', fog: 'Fog',
        drizzle: 'Light drizzle', rain: 'Rain', snow: 'Snow', thunder: 'Thunderstorm',
      };
      const surface: WeatherNow['surface'] = condition === 'snow' ? 'snowy' : ['rain', 'drizzle', 'thunder'].includes(condition) ? 'wet' : 'dry';
      currentWeather = { ...currentWeather, condition, label: labels[condition], surface };
      game.weather = currentWeather;
      setWeatherChip(currentWeather);
    },
  };
}

// The game itself is a self-contained static page; diagnostics only switch on with the ?debug=1 query flag.
