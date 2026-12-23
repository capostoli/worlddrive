import type { Condition } from '../types';

const P: Record<string, string> = {
  'arrow-left': '<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>',
  'arrow-right': '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  'chevron-up': '<path d="m6 15 6-6 6 6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'chevron-left': '<path d="m15 6-6 6 6 6"/>',
  'chevron-right': '<path d="m9 6 6 6-6 6"/>',
  'arrow-up-right': '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
  'sound-on': '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
  'sound-off': '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6"/><path d="m21 9-5 6"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  close: '<path d="M6 6l12 12"/><path d="M18 6 6 18"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4c4-2 7 2 11 0v10c-4 2-7-2-11 0"/>',
  'turn-left': '<path d="M19 20v-8a4 4 0 0 0-4-4H6"/><path d="m10 4-4 4 4 4"/>',
  'turn-right': '<path d="M5 20v-8a4 4 0 0 1 4-4h9"/><path d="m14 4 4 4-4 4"/>',
  uturn: '<path d="M17 20V9a5 5 0 0 0-10 0v7"/><path d="m3 12.5 4 4 4-4"/>',
  straight: '<path d="M12 21V4"/><path d="m6 10 6-6 6 6"/>',
  arrive: '<path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  pin: '<path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M9 2h6"/>',
  route: '<circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="5" r="2.2"/><path d="M8.2 19H14a3.5 3.5 0 0 0 0-7h-4a3.5 3.5 0 0 1 0-7h5.8"/>',
  speed: '<path d="M4.5 18a9 9 0 1 1 15 0"/><path d="m12 14 4.5-5"/><circle cx="12" cy="14" r="1.4"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6"/>',
  mouse: '<rect x="7" y="3" width="10" height="18" rx="5"/><path d="M12 7v4"/>',
  handbrake: '<circle cx="12" cy="12" r="8.5"/><path d="M9 19.5V9h2.5a2 2 0 0 1 0 4H9"/><path d="M15 9v.01M15 11.5v.01"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2 12h2.5M19.5 12H22M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>',
  'sun-dim': '<circle cx="12" cy="12" r="3.5"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>',
  star: '<path d="m12 3 2.6 5.6 6.1.8-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6L3.3 9.4l6.1-.8z"/>',
  stamp: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5.5" stroke-dasharray="2.5 3"/><path d="m9 12 2 2 4-4.5"/>',
  wheel: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.4"/><path d="M12 14.4V20.5M9.8 11 4.4 8.2M14.2 11l5.4-2.8"/>',
  navigate: '<path d="m3 11 18-7-7 18-2.5-7.5z"/>',
  car: '<path d="M4 15.5V13l2-5.5h12L20 13v2.5"/><path d="M3 13h18v4H3z"/><circle cx="7" cy="17.5" r="1.6"/><circle cx="17" cy="17.5" r="1.6"/><path d="M6.5 13 8 10h8l1.5 3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5v.01"/>',
  clouds: '<path d="M6.5 18.5h10a3.8 3.8 0 0 0 .6-7.5A5.5 5.5 0 0 0 6.7 9.8a4.4 4.4 0 0 0-.2 8.7z"/>',
  camera: '<path d="M4 8h3l1.2-2h7.6L17 8h3v10H4z"/><circle cx="12" cy="13" r="3.2"/>',
};

export function icon(name: string, size = 20, cls = ''): string {
  const body = P[name] || P.info;
  return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function weatherIconName(cond: Condition, isDay: boolean): string {
  if (cond === 'clear') return isDay ? 'sun' : 'moon';
  if (cond === 'partly') return isDay ? 'cloud-sun' : 'moon';
  if (cond === 'overcast' || cond === 'fog') return 'clouds';
  if (cond === 'drizzle' || cond === 'rain') return 'rain';
  if (cond === 'snow') return 'snow';
  if (cond === 'thunder') return 'thunder';
  return 'sun';
}

/** Slightly richer, multi-element weather glyphs for the forecast pills. */
export function weatherIcon(cond: Condition, isDay: boolean, size = 22): string {
  const open = `<svg class="ico wx-ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">`;
  let body = '';
  switch (cond) {
    case 'clear':
      body = isDay
        ? '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.5 4.5l1.4 1.4M18.1 18.1l1.4 1.4M2.5 12h2M19.5 12h2M4.5 19.5l1.4-1.4M18.1 5.9l1.4-1.4"/>'
        : '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/><path d="M17.5 3.5v2M20.5 6.5h-2"/>';
      break;
    case 'partly':
      body = isDay
        ? '<circle cx="8.5" cy="8.5" r="3"/><path d="M8.5 2.5v1.5M2.5 8.5H4M4.2 4.2l1 1M12.8 4.2l-1 1M2.5 13.5H4"/><path d="M9 20h8.2a3.6 3.6 0 0 0 .5-7.2 5 5 0 0 0-9.7-1.1A4.2 4.2 0 0 0 9 20z"/>'
        : '<path d="M18.5 13.5A8 8 0 0 1 9.5 4a8 8 0 1 0 9 9.5z"/><path d="M16 17.5h3.8a2.8 2.8 0 0 0 .4-5.6 3.8 3.8 0 0 0-7.4-.8A3.3 3.3 0 0 0 16 17.5z"/>';
      break;
    case 'overcast':
    case 'fog':
      body = '<path d="M7 17.5h10a3.8 3.8 0 0 0 .6-7.5A5.5 5.5 0 0 0 7.2 8.8 4.4 4.4 0 0 0 7 17.5z"/>';
      if (cond === 'fog') body += '<path d="M5 20.5h14M8 22.5h8" opacity=".65"/>';
      break;
    case 'drizzle':
      body = '<path d="M7 15.5h10a3.8 3.8 0 0 0 .6-7.5A5.5 5.5 0 0 0 7.2 6.8 4.4 4.4 0 0 0 7 15.5z"/><path d="M9 19v1.2M13 19v1.2M17 19v1.2" opacity=".8"/>';
      break;
    case 'rain':
      body = '<path d="M7 15h10a3.8 3.8 0 0 0 .6-7.5A5.5 5.5 0 0 0 7.2 6.3 4.4 4.4 0 0 0 7 15z"/><path d="m9 18-1 2.4M13 18l-1 2.4M17 18l-1 2.4"/>';
      break;
    case 'snow':
      body = '<path d="M7 15h10a3.8 3.8 0 0 0 .6-7.5A5.5 5.5 0 0 0 7.2 6.3 4.4 4.4 0 0 0 7 15z"/><path d="M8.5 18.5v2.5M7.2 19.3l2.6 1M7.2 20.3l2.6-1M15.5 18.5v2.5M14.2 19.3l2.6 1M14.2 20.3l2.6-1"/>';
      break;
    case 'thunder':
      body = '<path d="M7 14.5h10a3.8 3.8 0 0 0 .6-7.5A5.5 5.5 0 0 0 7.2 5.8 4.4 4.4 0 0 0 7 14.5z"/><path d="m12.5 16-2.3 3.5h2.8l-1.2 3 4-4.2h-2.8l1-2.3z" fill="currentColor" stroke="none"/>';
      break;
  }
  return open + body + '</svg>';
}
