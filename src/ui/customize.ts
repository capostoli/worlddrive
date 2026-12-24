/**
 * The Customize panel: car, sound, weather and driving settings in one dialog, opened from the atlas or from a paused
 * drive. It edits the shared Settings object in place and reports every change, so the game can follow live.
 */
import { GARAGE } from '../game/garage';
import { createPaintPreview, type PaintPreviewController } from '../game/paintPreview';
import type { AudioEngine } from '../game/audio';
import { intensityWord } from '../data/weather';
import type { Condition } from '../types';
import {
  ACTION_LABELS, MIX_LABELS, OPTIONS, PAINT_PRESETS, RESERVED_KEYS, SETUP_NOTES, cleanPlate, defaultSettings, keyLabel,
  type Action, type MixChannel, type Settings,
} from '../settings';
import { clamp, escapeHtml, formatTemp, speedUnit, toSpeed } from '../utils';
import { icon, weatherIcon } from './icons';

export type CustomizeTab = 'car' | 'sound' | 'weather' | 'drive';

export interface CustomizeDeps {
  settings: Settings;
  audio: AudioEngine;
  /** Called after every change, with the part that changed. */
  onChange: (tab: CustomizeTab) => void;
  onClose: () => void;
  /** True while a paused drive is behind the panel. */
  inGame: () => boolean;
  muted: () => boolean;
  setMuted: (m: boolean) => void;
}

export interface CustomizeController {
  open(tab?: CustomizeTab): void;
  close(): void;
  readonly isOpen: boolean;
}

const TABS: { id: CustomizeTab; label: string; icon: string }[] = [
  { id: 'car', label: 'Car', icon: 'car' },
  { id: 'sound', label: 'Sound', icon: 'sound-on' },
  { id: 'weather', label: 'Weather', icon: 'clouds' },
  { id: 'drive', label: 'Driving', icon: 'wheel' },
];

const RIM_COLORS: [string, string][] = [['#ffffff', 'Silver'], ['#74797f', 'Gunmetal'], ['#1b1d20', 'Black'], ['#b98a52', 'Bronze'], ['#f0bd4a', 'Gold'], ['#e0603c', 'Copper']];
const CALIPERS: [string, string][] = [['#dd3f38', 'Red'], ['#e8b921', 'Yellow'], ['#2f7fd0', 'Blue'], ['#3aa05a', 'Green'], ['#e8e8e4', 'White'], ['#26282b', 'Black']];
const GLOWS: [string, string][] = [['', 'Off'], ['#ff5a2e', 'Coral'], ['#ffb52e', 'Amber'], ['#38d66b', 'Green'], ['#22c7d6', 'Teal'], ['#3f7bff', 'Blue'], ['#a04bff', 'Violet'], ['#ff4fa3', 'Pink'], ['#f4f4ff', 'White']];
const CONDITIONS = Object.keys(OPTIONS.condition) as Condition[];

const labelId = (path: string) => `cz-${path.replace(/\./g, '-')}`;
const hexInput = (path: string, value: string, label: string) =>
  `<label class="cz-hex" title="${label}"><input type="color" data-color="${path}" value="${value}" aria-label="${label}" /></label>`;

export function createCustomizer(host: HTMLElement, deps: CustomizeDeps): CustomizeController {
  const s = deps.settings;
  let tab: CustomizeTab = 'car';
  let isOpen = false;
  let preview: PaintPreviewController | null = null;
  let returnFocus: HTMLElement | null = null;
  let capturing: Action | null = null;
  let demo = 0;

  const root = document.createElement('div');
  root.className = 'modal-overlay cz-overlay';
  root.hidden = true;
  host.appendChild(root);

  /* ------------------------------- Reading and writing by path ------------------------------- */

  const get = (path: string): unknown => path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], s);
  const put = (path: string, value: unknown) => {
    const keys = path.split('.');
    const last = keys.pop()!;
    (keys.reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], s) as Record<string, unknown>)[last] = value;
  };

  /* ------------------------------- Building blocks ------------------------------- */

  const row = (path: string, title: string, control: string, note = '') =>
    `<div class="cz-row"><div class="cz-label"><b id="${labelId(path)}">${title}</b>${note ? `<span>${note}</span>` : ''}</div>${control}</div>`;
  const choice = (path: string, title: string, options: Record<string, string>, note = '') =>
    row(path, title, `<div class="cz-choices" role="group" aria-labelledby="${labelId(path)}">${Object.entries(options).map(([v, l]) =>
      `<button type="button" data-set="${path}" data-value="${v}">${l}</button>`).join('')}</div>`, note);
  const slider = (path: string, title: string, min: number, max: number, step: number) =>
    `<div class="cz-slider"><label for="${labelId(path)}">${title}</label><input type="range" id="${labelId(path)}" data-range="${path}" min="${min}" max="${max}" step="${step}" value="${get(path)}" /><output for="${labelId(path)}"></output></div>`;
  const swatches = (path: string, title: string, list: [string, string][], custom = true) =>
    row(path, title, `<div class="cz-swatches" role="group" aria-labelledby="${labelId(path)}">${list.map(([v, l]) =>
      `<button type="button" class="swatch${v ? '' : ' is-none'}" data-set="${path}" data-value="${v}" style="${v ? `background:${v}` : ''}" title="${l}" aria-label="${l}"></button>`).join('')}${custom ? hexInput(path, String(get(path)) || '#ffffff', `Pick any ${title.toLowerCase()} colour`) : ''}</div>`);
  const group = (title: string, body: string) => `<section class="cz-group"><h3>${title}</h3>${body}</section>`;

  const panels: Record<CustomizeTab, () => string> = {
    car: () => `
      <div class="cz-stage"><div class="cz-canvas"></div>
        <div class="cz-angles" role="group" aria-label="Inspect car">
          <button type="button" data-angle="26">Front</button>
          <button type="button" data-angle="90">Side</button>
          <button type="button" data-angle="154">Rear</button>
        </div>
        <button type="button" class="btn btn-secondary cz-small" data-act="random">Surprise me</button></div>
      <div class="cz-controls">
      ${group('Garage', `<div class="cz-models cz-choices" role="group" aria-label="Make and model">
        ${Object.entries(GARAGE).map(([id, m]) => `<button type="button" data-set="car.body" data-value="${id}" aria-label="${m.name}" aria-describedby="model-${id}">
          <small>${m.make}</small><strong>${m.model}</strong><span id="model-${id}">${m.trim}<br>${m.character}</span></button>`).join('')}
      </div><p class="cz-name" data-model aria-live="polite"></p><button type="button" class="btn btn-secondary cz-small" data-act="stock">Restore showroom look</button>`)}
      ${group('Body', choice('car.stance', 'Ride height', OPTIONS.stance)
        + choice('car.wing', 'Spoiler', OPTIONS.wing) + choice('car.rack', 'Roof', OPTIONS.rack))}
      ${group('Paint', `<div class="cz-presets" role="group" aria-label="Paint schemes">${PAINT_PRESETS.map((p, i) =>
        `<button type="button" data-preset="${i}" title="${p.name}" aria-label="${p.name}"><i style="background:linear-gradient(${p.roof} 0 34%, ${p.paint} 34%)"></i></button>`).join('')}</div><p class="cz-name" data-paint-name></p>`
        + row('car.paint', 'Your own colours', `<div class="cz-trio">${hexInput('car.paint', s.car.paint, 'Body colour')}<span>Body</span>${hexInput('car.roof', s.car.roof, 'Roof colour')}<span>Roof</span>${hexInput('car.stripe', s.car.stripe, 'Stripe colour')}<span>Stripes</span></div>`)
        + choice('car.finish', 'Finish', OPTIONS.finish) + choice('car.stripes', 'Stripes', OPTIONS.stripes))}
      ${group('Wheels', choice('car.rims', 'Design', OPTIONS.rims) + swatches('car.rimColor', 'Wheel', RIM_COLORS) + swatches('car.caliper', 'Brake caliper', CALIPERS))}
      ${group('Glass, lights and plate', choice('car.glass', 'Window tint', OPTIONS.glass) + choice('car.lamps', 'Headlights', OPTIONS.lamps) + swatches('car.glow', 'Underglow', GLOWS)
        + row('car.plate', 'Number plate', `<input class="cz-plate" type="text" maxlength="7" spellcheck="false" autocomplete="off" value="${escapeHtml(s.car.plate)}" aria-labelledby="${labelId('car.plate')}" />`))}
      ${group('Handling', choice('car.setup', 'Set-up', OPTIONS.setup) + '<p class="cz-note" data-setup-note></p>')}
      </div>`,
    sound: () => `<div class="cz-controls is-wide">
      ${group('Volume', `<div class="cz-row"><div class="cz-label"><b id="cz-mute">Sound</b></div><div class="cz-choices" role="group" aria-labelledby="cz-mute"><button type="button" data-mute="on">On</button><button type="button" data-mute="off">Muted</button></div></div>`
        + slider('sound.master', 'Overall', 0, 1, 0.01)
        + (Object.keys(MIX_LABELS) as MixChannel[]).map((k) => slider(`sound.mix.${k}`, MIX_LABELS[k], 0, 1.5, 0.01)).join(''))}
      ${group('Engine', choice('sound.voice', 'Type', OPTIONS.voice) + choice('sound.pops', 'Exhaust pops', OPTIONS.pops, 'When you lift off at high revs')
        + `<button type="button" class="btn btn-secondary cz-small" data-act="engine">${icon('play', 14)}<span>Hear the engine</span></button>`)}
      ${group('Horn', choice('sound.horn', 'Style', OPTIONS.horn) + `<button type="button" class="btn btn-secondary cz-small" data-act="horn">${icon('play', 14)}<span>Sound the horn</span></button>`)}
      </div>`,
    weather: () => `<div class="cz-controls is-wide">
      ${group('Time of day', choice('weather.sky', 'Light', OPTIONS.sky, 'Live follows the real sun in each city'))}
      ${group('Weather', choice('weather.custom', 'Source', { false: 'Live weather', true: 'My own' })
        + `<div data-custom-only><div class="cz-conditions" role="group" aria-label="Conditions">${CONDITIONS.map((c) =>
          `<button type="button" data-set="weather.condition" data-value="${c}">${weatherIcon(c, true, 22)}<span>${OPTIONS.condition[c]}</span></button>`).join('')}</div>`
        + slider('weather.intensity', 'Intensity', 0, 1, 0.05) + slider('weather.windKmh', 'Wind', 0, 100, 1) + slider('weather.tempC', 'Temperature', -20, 45, 1) + '</div>')}
      ${group('Effects', choice('weather.grip', 'Road grip', OPTIONS.grip) + choice('weather.lightning', 'Lightning flashes', { true: 'On', false: 'Off' }, 'Turn off if flashing light bothers you'))}
      </div>`,
    drive: () => `<div class="cz-controls is-wide">
      ${group('Display', choice('drive.units', 'Units', OPTIONS.units) + choice('drive.quality', 'Graphics', OPTIONS.quality, deps.inGame() ? 'Applies when you restart or pick another city' : 'Auto steps down if the game runs slowly'))}
      ${group('Keys', `<div class="cz-keys">${(Object.keys(ACTION_LABELS) as Action[]).map((a) =>
        `<div><span id="cz-key-${a}">${ACTION_LABELS[a]}</span><button type="button" data-key="${a}"></button></div>`).join('')}</div><p class="cz-note">Click a key, then press its replacement. The arrow keys always steer, and Esc always pauses.</p>`)}
      ${group('Help', choice('drive.learned', 'On-screen key prompts', { false: 'Show until used', true: 'Hide' }))}
      </div>`,
  };

  /* ------------------------------- Rendering ------------------------------- */

  function render() {
    stopDemo();
    capturing = null;
    preview?.dispose();
    preview = null;
    const focused = root.contains(document.activeElement);
    root.classList.toggle('is-ingame', deps.inGame());
    root.innerHTML = `
      <div class="modal-card cz-card" role="dialog" aria-modal="true" aria-labelledby="cz-title">
        <div class="cz-head">
          <h2 id="cz-title">Make it <em>yours</em>.</h2>
          <button type="button" class="modal-close" data-act="close" aria-label="Close">${icon('close', 18)}</button>
          <div class="cz-tabs" role="tablist" aria-label="Customize">${TABS.map((t) =>
            `<button type="button" role="tab" id="cz-tab-${t.id}" data-tab="${t.id}" aria-selected="${t.id === tab}" aria-controls="cz-panel" tabindex="${t.id === tab ? 0 : -1}">${icon(t.icon, 16)}<span>${t.label}</span></button>`).join('')}</div>
        </div>
        <div class="cz-body is-${tab}" id="cz-panel" role="tabpanel" aria-labelledby="cz-tab-${tab}">${panels[tab]()}</div>
        <div class="cz-foot">
          <button type="button" class="btn btn-ghost" data-act="reset">Reset ${TABS.find((t) => t.id === tab)!.label.toLowerCase()}</button>
          <button type="button" class="btn btn-primary" data-act="close">Done</button>
        </div>
      </div>`;
    if (tab === 'car') {
      const canvas = document.createElement('canvas');
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', 'Your car. Drag to turn it.');
      root.querySelector('.cz-canvas')!.appendChild(canvas);
      preview = createPaintPreview(canvas, s.car, true);
    }
    sync();
    revealModel();
    if (focused) root.querySelector<HTMLElement>(`#cz-tab-${tab}`)?.focus();
  }

  function revealModel() {
    const button = root.querySelector<HTMLElement>('.cz-models .is-active');
    if (button) button.parentElement!.scrollTop = button.offsetTop - 6;
  }

  const outputs: Record<string, (v: number) => string> = {
    'weather.intensity': intensityWord,
    'weather.windKmh': (v) => `${Math.round(toSpeed(v))} ${speedUnit()}`,
    'weather.tempC': formatTemp,
  };

  /** Bring every control in line with the settings, without rebuilding the panel (sliders stay grabbed). */
  function sync() {
    root.querySelectorAll<HTMLButtonElement>('[data-set]').forEach((b) => {
      const on = String(get(b.dataset.set!)) === b.dataset.value;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    root.querySelectorAll<HTMLInputElement>('[data-range]').forEach((r) => {
      const path = r.dataset.range!, v = Number(get(path));
      if (Number(r.value) !== v) r.value = String(v);
      const text = (outputs[path] ?? ((x: number) => `${Math.round(x * 100)}%`))(v);
      r.setAttribute('aria-valuetext', text);
      r.style.setProperty('--fill', `${((v - Number(r.min)) / (Number(r.max) - Number(r.min))) * 100}%`);
      (r.nextElementSibling as HTMLOutputElement).textContent = text;
    });
    root.querySelectorAll<HTMLInputElement>('[data-color]').forEach((c) => {
      const v = String(get(c.dataset.color!));
      if (v) c.value = v;
      c.parentElement!.style.setProperty('--c', v || 'transparent');
    });
    root.querySelectorAll<HTMLButtonElement>('[data-mute]').forEach((b) => {
      const on = (b.dataset.mute === 'off') === deps.muted();
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const scheme = PAINT_PRESETS.findIndex((p) => p.paint === s.car.paint && p.roof === s.car.roof && p.stripe === s.car.stripe);
    root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.preset) === scheme)));
    const text = (sel: string, t: string) => { const el = root.querySelector(sel); if (el) el.textContent = t; };
    text('[data-paint-name]', PAINT_PRESETS[scheme]?.name ?? 'Your own mix');
    const model = GARAGE[s.car.body];
    text('[data-model]', `${model.name} · ${model.length.toFixed(3)} m long`);
    text('[data-setup-note]', SETUP_NOTES[s.car.setup]);
    const own = root.querySelector<HTMLElement>('[data-custom-only]');
    if (own) own.hidden = !s.weather.custom;
    const graded = root.querySelector<HTMLInputElement>('[data-range="weather.intensity"]');
    if (graded) graded.closest<HTMLElement>('.cz-slider')!.hidden = s.weather.condition === 'clear';
    root.querySelectorAll<HTMLButtonElement>('[data-set="sound.pops"]').forEach((b) => { b.disabled = s.sound.voice === 'electric'; });
    root.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((b) => {
      const a = b.dataset.key as Action;
      b.textContent = capturing === a ? 'Press a key…' : keyLabel(s.drive.keys[a]);
      b.classList.toggle('is-active', capturing === a);
      b.setAttribute('aria-label', `${ACTION_LABELS[a]}: ${b.textContent}. Change key`);
    });
  }

  function changed() {
    if (tab === 'car') preview?.update(s.car);
    sync();
    deps.onChange(tab);
  }

  /* ------------------------------- Listening to the car ------------------------------- */

  /** Lets the car be heard over a paused scene, then puts everything back. */
  function stopDemo() {
    if (!demo) return;
    window.clearInterval(demo);
    demo = 0;
    deps.audio.stopEngine();
    deps.audio.setPaused(deps.inGame());
    const label = root.querySelector('[data-act="engine"] span');
    if (label) label.textContent = 'Hear the engine';
  }

  function playDemo(kind: 'engine' | 'horn') {
    const wasEngine = demo !== 0 && root.querySelector('[data-act="engine"] span')?.textContent === 'Stop';
    stopDemo();
    if (kind === 'engine' && wasEngine) return;
    if (deps.muted()) deps.setMuted(false);
    sync();
    deps.audio.unlock();
    deps.audio.setPaused(false);
    const t0 = performance.now();
    if (kind === 'horn') deps.audio.playerHorn(s.sound.horn);
    else root.querySelector('[data-act="engine"] span')!.textContent = 'Stop';
    let v = 0, last = t0;
    demo = window.setInterval(() => {
      const now = performance.now(), t = (now - t0) / 1000, dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (kind === 'horn') { if (t > 1.6) stopDemo(); return; }
      // Idle, a full-throttle run through the gears, a lift for the overrun, then brakes.
      const throttle = t > 1.4 && t < 6 ? 1 : 0, brake = t > 7.4;
      v = clamp(v + (throttle ? 9.5 * (1 - v / 46) : brake ? -14 : t > 6 ? -2.5 : 0) * dt, 0, 40);
      deps.audio.updateEngine(v, throttle, brake, 0, false, true);
      if (t > 9.6) stopDemo();
    }, 16);
  }

  /* ------------------------------- Events ------------------------------- */

  function randomise() {
    const any = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
    const keys = <T extends string>(o: Record<T, string>) => Object.keys(o) as T[];
    const p = any(PAINT_PRESETS);
    Object.assign(s.car, {
      body: any(keys(OPTIONS.body)), paint: p.paint, roof: p.roof, stripe: p.stripe, finish: any(keys(OPTIONS.finish)),
      stripes: any(keys(OPTIONS.stripes)), rims: any(keys(OPTIONS.rims)), rimColor: any(RIM_COLORS)[0], caliper: any(CALIPERS)[0],
      glass: any(keys(OPTIONS.glass)), lamps: any(keys(OPTIONS.lamps)), glow: Math.random() < 0.6 ? '' : any(GLOWS)[0],
      wing: any(keys(OPTIONS.wing)), rack: Math.random() < 0.6 ? 'none' : any(keys(OPTIONS.rack)), stance: any(keys(OPTIONS.stance)),
    });
  }

  root.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b) { if (e.target === root) close(); return; }
    const d = b.dataset;
    deps.audio.unlock();
    if (d.act !== 'engine' && d.act !== 'horn') deps.audio.click();
    if (d.angle) { preview?.view(Number(d.angle)); return; }
    if (d.tab) { tab = d.tab as CustomizeTab; render(); return; }
    if (d.act === 'close') { close(); return; }
    if (d.act === 'engine' || d.act === 'horn') { playDemo(d.act); return; }
    if (d.act === 'reset') {
      const fresh = defaultSettings();
      Object.assign(s[tab], fresh[tab]);
      render();
      deps.onChange(tab);
      root.querySelector<HTMLElement>('[data-act="reset"]')?.focus();
      return;
    }
    if (d.mute) { deps.setMuted(d.mute === 'off'); sync(); return; }
    if (d.key) { capturing = capturing === d.key ? null : d.key as Action; sync(); return; }
    if (d.act === 'random') {
      randomise();
      s.sound.voice = GARAGE[s.car.body].voice;
      deps.onChange('sound');
      requestAnimationFrame(revealModel);
    }
    else if (d.act === 'stock') {
      const model = GARAGE[s.car.body];
      Object.assign(s.car, defaultSettings().car, {
        body: s.car.body, paint: model.paint, roof: model.paint, rims: model.rims,
        lamps: 'white', plate: s.car.plate, setup: s.car.setup,
      });
    } else if (d.preset) {
      const p = PAINT_PRESETS[Number(d.preset)];
      s.car.paint = p.paint; s.car.roof = p.roof; s.car.stripe = p.stripe;
    } else if (d.set) {
      put(d.set, d.value === 'true' ? true : d.value === 'false' ? false : d.value);
      if (d.set === 'car.body') {
        const model = GARAGE[s.car.body];
        s.car.rims = model.rims;
        s.sound.voice = model.voice;
        deps.onChange('sound');
      }
      if (d.set === 'weather.condition') {
        // Keep the thermometer believable: no snow at 25 °C, no rain at −10 °C.
        if (d.value === 'snow') s.weather.tempC = Math.min(s.weather.tempC, -1);
        else if (d.value === 'rain' || d.value === 'drizzle' || d.value === 'thunder') s.weather.tempC = Math.max(s.weather.tempC, 6);
      }
    } else return;
    changed();
  });

  root.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.range) put(t.dataset.range, Number(t.value));
    else if (t.dataset.color) put(t.dataset.color, t.value);
    else if (t.classList.contains('cz-plate')) {
      const at = t.selectionStart;
      t.value = s.car.plate = cleanPlate(t.value);
      t.setSelectionRange(at, at);
    } else return;
    changed();
  });

  // Capture phase on the window: the panel owns the keyboard while it is open.
  window.addEventListener('keydown', (e) => {
    if (!isOpen) return;
    if (capturing) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === 'Escape') { capturing = null; sync(); return; }
      if (!e.code || RESERVED_KEYS.includes(e.code) || !/^[A-Z][A-Za-z0-9]+$/.test(e.code)) return;
      const keys = s.drive.keys, a = capturing;
      // A key already in use swaps places, so no action is ever left without one.
      for (const other of Object.keys(keys) as Action[]) if (other !== a && keys[other] === e.code) keys[other] = keys[a];
      keys[a] = e.code;
      capturing = null;
      changed();
      return;
    }
    if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
    const active = document.activeElement as HTMLElement | null;
    if (active?.dataset.tab && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
      const i = TABS.findIndex((t) => t.id === tab);
      tab = TABS[(i + (e.code === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length].id;
      e.preventDefault();
      render();
      return;
    }
    if (e.code === 'Tab') {
      const items = [...root.querySelectorAll<HTMLElement>('button, input')].filter((el) => el.offsetParent !== null && el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled);
      const first = items[0], lastItem = items[items.length - 1];
      if (!root.contains(active)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && active === first) { e.preventDefault(); lastItem.focus(); }
      else if (!e.shiftKey && active === lastItem) { e.preventDefault(); first.focus(); }
    }
    e.stopPropagation();
  }, { capture: true });

  function open(which: CustomizeTab = tab) {
    tab = which;
    if (!isOpen) returnFocus = document.activeElement as HTMLElement | null;
    isOpen = true;
    root.hidden = false;
    render();
    root.querySelector<HTMLElement>(`#cz-tab-${tab}`)?.focus({ preventScroll: true });
  }

  function close() {
    if (!isOpen) return;
    stopDemo();
    isOpen = false;
    capturing = null;
    preview?.dispose();
    preview = null;
    root.hidden = true;
    root.innerHTML = '';
    deps.onClose();
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  }

  return { open, close, get isOpen() { return isOpen; } };
}
