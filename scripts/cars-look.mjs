// node scripts/cars-look.mjs <outdir> [rav4,civic,...]
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { GARAGE, US_CARS } from '../src/game/garage.ts';

const [out, ...args] = process.argv.slice(2);
if (!out) throw Error('Supply an output directory');
const ids = args.length ? args.flatMap(s => s.split(',')) : US_CARS;
for (const id of ids) if (!Object.hasOwn(GARAGE, id)) throw Error('Unknown car ' + id);
mkdirSync(out, { recursive: true });
const server = await createServer({ configFile: false, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  cacheDir: 'scripts/out/cars/work/game/vite-' + process.pid });
let browser;
const errors = [];
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
  const page = await browser.newPage({ viewport: { width: 1120, height: 760 } });
  page.on('pageerror', e => errors.push(e.stack));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text() + ' ' + msg.location().url);
    if (msg.type() === 'warning' && /generated car|THREE/.test(msg.text())) console.warn(msg.text().slice(0, 240));
  });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, r => r.abort());
  await page.route(/open-meteo\.com/, r => r.fulfill({ json: [] }));
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/?debug=1&quality=high', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__worlddrive, null, { timeout: 60000 });
  console.log('Home car and decoder requests', await page.evaluate(() =>
    performance.getEntriesByType('resource').filter(r => /cars\/.*glb|GLTFLoader|meshopt_decoder/.test(r.name)).map(r => r.name)));
  const shoot = async (name, delay = 650) => {
    await page.waitForTimeout(delay);
    await page.screenshot({ path: out + '/' + name + '.jpg', quality: 92 });
    console.log(name);
  };
  for (const id of ids) {
    await page.evaluate(() => window.__worlddrive.openCustomizer('car'));
    await page.locator('.cz-models [data-value="' + id + '"]').click();
    await page.locator('[data-act="stock"]').click();
    await page.evaluate(() => {
      const b = document.querySelector('.cz-models .is-active');
      b.parentElement.scrollTop = b.offsetTop - 6;
      document.querySelector('.cz-controls').scrollTop = 0;
    });
    if (existsSync('public/data/blender/cars/' + id + '.glb')) {
      const loaded = await page.evaluate(async id => !!await (await import('/src/game/carGlb.ts')).loadCar(id), id);
      if (!loaded) errors.push('Failed to load ' + id);
    }
    await shoot(id + '-garage');
    await page.keyboard.press('Escape');
  }
  const city = JSON.parse(readFileSync('src/data/cities.json', 'utf8')).find(c => c.id === 'bonita-springs');
  await page.evaluate(m => {
    const w = window.__worlddrive;
    w.setSky('day'); w.setWeather('clear');
    return w.startCity(m);
  }, city);
  await page.waitForFunction(() => window.__worlddrive.game, null, { timeout: 120000 });
  await page.waitForTimeout(2200);
  const spawn = await page.evaluate(() => {
    const { x, y, heading } = window.__worlddrive.game.car;
    return { x, y, heading };
  });
  for (const id of ids) {
    await page.evaluate(({ id, model, spawn }) => {
      const w = window.__worlddrive, game = w.game;
      w.clearFreeCamera(); w.setSky('day');
      Object.assign(w.settings.car, { body: id, paint: model.paint, roof: model.paint, rims: model.rims });
      w.applySettings('car');
      game.cameraMode = 'chase';
      Object.assign(game.car, spawn, { vx: 0, vy: 0 });
    }, { id, model: GARAGE[id], spawn });
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(950);
    await page.keyboard.up('KeyW');
    await shoot(id + '-chase', 100);
    for (const view of ['front', 'rear', 'night']) {
      await page.evaluate(view => {
        const w = window.__worlddrive, game = w.game, car = game.renderer.playerCar;
        const { x, y, heading: a } = game.car;
        const l = car.length, dx = (view === 'rear' ? -.94 : .94) * l, dz = -.92 * l;
        if (view === 'night') w.setSky('night');
        w.setFreeCamera([x + Math.cos(a)*dx - Math.sin(a)*dz, game.lift + car.height + .55, y + Math.sin(a)*dx + Math.cos(a)*dz],
          [x, game.lift + car.height * .48, y], 34);
        car.root.visible = true;
      }, view);
      await shoot(id + '-' + view);
    }
  }
  for (const sky of ['day', 'night']) {
    await page.evaluate(sky => {
      const w = window.__worlddrive, g = w.game;
      w.setSky(sky);
      const cars = g.traffic.cars;
      const score = c => cars.filter(o => Math.hypot(c.x-o.x, c.y-o.y) < 45).length + Number(c.variant >= 8);
      const c = [...cars].sort((a,b) => score(b)-score(a))[0] ?? g.car;
      g.car.x = c.x; g.car.y = c.y;
      const a = c.heading + .52;
      w.setFreeCamera([c.x+12*Math.cos(a), 4, c.y+12*Math.sin(a)], [c.x, 1, c.y], 48);
    }, sky);
    await shoot('traffic-' + sky, 1100);
  }
  await page.evaluate(spawn => {
    const w = window.__worlddrive;
    Object.assign(w.game.car, spawn, { vx: 0, vy: 0 });
    w.clearFreeCamera(); w.setSky('day');
  }, spawn);
  await page.waitForTimeout(1800);
  console.log(await page.evaluate(async () => {
    const w = window.__worlddrive;
    const groups = w.game.renderer.trafficGroups;
    const traffic = groups.map(g => [g.variant, g.carIdx.length, g.parked.length, !!g.rims.geometry.attributes.color]);
    const start = performance.now();
    let frames = 0;
    while (performance.now() - start < 2500) { await new Promise(requestAnimationFrame); frames++; }
    return { fps: Math.round(frames * 1000 / (performance.now() - start)), frameStats: w.frameStats(), traffic };
  }));
} finally {
  console.log('Console errors', errors.length, [...new Set(errors)]);
  await browser?.close();
  await server.close();
}
