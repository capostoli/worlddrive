/**
 * Play-test a place in a real browser: look from given spots, then drive the route on autopilot.
 *   node scripts/play.mjs <city id> [--at lat,lon,heading[,eye height]]... [--drive seconds] [--sky day|night|golden] [--weather clear|rain] [--out folder] [--size 1280x720] [--url deployed url]
 * --at looks from a street position along a compass heading, as Street View does. Pictures and report.json land in the folder.
 * Exit code 1 when the page threw, the place failed to load or the car never got anywhere.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const args = process.argv.slice(2), id = args[0], all = (k) => args.flatMap((a, i) => (a === k ? [args[i + 1]] : [])), one = (k, d) => all(k)[0] ?? d;
if (!id || id.startsWith('--')) { console.error('Usage: node scripts/play.mjs <city id> [--at lat,lon,heading] [--drive seconds]'); process.exit(2); }
const out = one('--out', join('output', 'play', id)), [width, height] = one('--size', '1280x720').split('x').map(Number);
mkdirSync(out, { recursive: true });
const server = one('--url') ? null : await createServer({ logLevel: 'error', server: { port: 0, strictPort: false, hmr: false, watch: null }, cacheDir: join('node_modules', '.vite-play') });
if (server) await server.listen();
const url = one('--url') ?? `http://127.0.0.1:${server.httpServer.address().port}/`;
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--window-position=-2400,0'] });
const report = { id, errors: [], warnings: [], shots: [] };
let code = 0;
try {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => report.errors.push(String(e.stack ?? e).slice(0, 600)));
  page.on('console', (m) => { if (m.type() === 'error' && !/open-meteo|ERR_FAILED/.test(m.text() + m.location().url)) report.errors.push(m.text().slice(0, 400)); else if (/^Survey|unavailable/.test(m.text())) report.warnings.push(m.text()); });
  // Tests set their own weather, so leave the public forecast service alone.
  await page.route(/open-meteo\.com/, (r) => r.abort());
  await page.goto(`${url}?debug=1&quality=${one('--quality', 'high')}`, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__worlddrive, null, { timeout: 60000 });
  const meta = JSON.parse(await (await import('node:fs/promises')).readFile('src/data/cities.json', 'utf8')).find((c) => c.id === id);
  if (!meta) throw new Error(`No place called ${id}`);
  const t0 = Date.now();
  await page.evaluate(([m, sky, wx]) => { const w = window.__worlddrive; w.setSky(sky); w.setWeather(wx); return w.startCity(m); }, [meta, one('--sky', 'day'), one('--weather', 'clear')]);
  // A place that cannot start sends the player back to the atlas with a message: report that at once.
  await page.waitForFunction(() => window.__worlddrive.game || !document.getElementById('search-error').hidden, null, { timeout: 120000 });
  const refused = await page.evaluate(() => window.__worlddrive.game ? '' : document.getElementById('search-error').textContent);
  if (refused) throw new Error(refused);
  report.loadSec = (Date.now() - t0) / 1000;
  await page.waitForTimeout(3500);
  let n = 0;
  for (const spec of all('--at')) {
    const [lat, lon, a = 0, eye = 2.5] = spec.split(',').map(Number), file = join(out, `at${n++}.jpg`);
    await page.evaluate(([x, z, r, e]) => window.__worlddrive.setFreeCamera([x, e, z], [x + Math.sin(r) * 40, e + 1.5, z - Math.cos(r) * 40], 62), [(lon - meta.lon) * 111320 * Math.cos((meta.lat * Math.PI) / 180), (meta.lat - lat) * 110540, (a * Math.PI) / 180, eye]);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: file, type: 'jpeg', quality: 82 });
    report.shots.push({ file, at: spec });
  }
  const secs = Number(one('--drive', 0));
  if (secs) {
    await page.evaluate(() => {
      const w = window.__worlddrive, g = w.game;
      w.clearFreeCamera();
      const s = window.__auto = { dist: 0, stuck: 0, unstuck: 0, back: 0, x: g.car.x, y: g.car.y, off: 0, n: 0, slow: [], frames: 0, t: performance.now() };
      const frame = () => { s.frames++; requestAnimationFrame(frame); }; frame();
      setInterval(() => {
        const c = g.car, r = g.route, v = Math.hypot(c.vx, c.vy);
        s.dist += Math.hypot(c.x - s.x, c.y - s.y); s.x = c.x; s.y = c.y; s.n++;
        if (!g.roadInfo.onRoad) s.off++;
        const set = (k, on) => g.setVirtualControl(k, on);
        if (!r || g.phase !== 'driving') { set('throttle', false); return; }
        // Pure pursuit: aim at the route a little ahead of the car, on the right-hand side.
        const p = r.pts; let bi = 0, bd = Infinity, bt = 0;
        for (let i = 0; i + 3 < p.length; i += 2) {
          const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], t = Math.max(0, Math.min(1, ((c.x - p[i]) * dx + (c.y - p[i + 1]) * dy) / (dx * dx + dy * dy || 1)));
          const d = Math.hypot(p[i] + dx * t - c.x, p[i + 1] + dy * t - c.y);
          if (d < bd) { bd = d; bi = i; bt = t; }
        }
        let left = 7 + v * 0.7, i = bi, x = p[bi] + (p[bi + 2] - p[bi]) * bt, y = p[bi + 1] + (p[bi + 3] - p[bi + 1]) * bt, hx = 0, hy = 0;
        while (i + 3 < p.length) {
          const dx = p[i + 2] - x, dy = p[i + 3] - y, l = Math.hypot(dx, dy);
          if (l > 0.01) { hx = dx / l; hy = dy / l; }
          if (l >= left) { x += hx * left; y += hy * left; break; }
          left -= l; x = p[i + 2]; y = p[i + 3]; i += 2;
        }
        const lane = g.roadInfo.road && !g.roadInfo.road.oneway ? Math.min(2.2, g.roadInfo.road.width / 4) : 0;
        x -= hy * lane; y += hx * lane;
        let e = Math.atan2(y - c.y, x - c.x) - c.heading; e = Math.atan2(Math.sin(e), Math.cos(e));
        const want = Math.abs(e) > 0.5 ? 4.5 : Math.abs(e) > 0.2 ? 8 : 14;
        if (v < 0.6 && !(g.celebrateT > 0 || g.legPause > 0)) s.stuck++; else s.stuck = 0; // parked for a delivery picture is not stuck
        if (s.stuck > 60) { s.back = 22; s.stuck = 0; s.unstuck++; s.slow.push([Math.round(c.x), Math.round(c.y), g.roadInfo.name]); }
        const rev = s.back > 0; if (rev) s.back--;
        set('left', rev ? e > 0.04 : e < -0.04); set('right', rev ? e < -0.04 : e > 0.04);
        set('throttle', !rev && v < want); set('brake', rev || v > want + 3);
      }, 50);
    });
    for (let t = 0, k = 0; t < secs; t += 8) {
      await page.waitForTimeout(Math.min(8, secs - t) * 1000);
      const file = join(out, `drive${k++}.jpg`);
      await page.screenshot({ path: file, type: 'jpeg', quality: 80 });
      report.shots.push({ file });
    }
    report.drive = await page.evaluate(() => { const s = window.__auto, g = window.__worlddrive.game; return { metres: Math.round(s.dist), offRoadShare: +(s.off / Math.max(1, s.n)).toFixed(2), timesStuck: s.unstuck, stuckAt: s.slow, delivered: g.targetIndex, resets: g.resets, fps: Math.round(s.frames / ((performance.now() - s.t) / 1000)) }; });
    if (report.drive.metres < secs * 1.5) { report.errors.push('The car hardly moved'); }
  }
  if (report.errors.length) code = 1;
} catch (e) { report.errors.push(String(e.stack ?? e)); code = 1; }
writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 1));
await browser.close();
await server?.close();
process.exit(code);
