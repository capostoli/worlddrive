// Node 22.18+ can load these TypeScript modules without a browser or bundler.
import assert from 'node:assert/strict';
import { GARAGE } from '../src/game/garage.ts';
import { buildPlayerGeo } from '../src/game/vehicleGen.ts';

function close(actual, expected, what) {
  assert.ok(Math.abs(actual - expected) < .001, `${what}: ${actual} vs ${expected}`);
}

for (const [body, model] of Object.entries(GARAGE)) {
  let axles;
  for (const options of [
    { rims: model.rims, stripes: 'none', rack: 'none', wing: 'none' },
    { rims: 'multi', stripes: 'offset', rack: 'box', wing: 'gt' },
    { rims: 'five', stripes: 'rocker', rack: 'lights', wing: 'lip' },
  ]) {
    const { g, wheel, lettering, plates } = buildPlayerGeo({ body, ...options });
    close(wheel.xf - wheel.xr, model.wheelbase, model.name + ' wheelbase');
    if (axles) assert.deepEqual(wheel, axles, model.name + ' accessories shifted axles');
    axles = wheel;
    assert.ok(lettering.length && lettering.every(Number.isFinite));
    assert.ok(plates.every(p => Math.abs(p.x) <= model.length / 2 + .025));
    let front = -Infinity, rear = Infinity, top = 0;
    for (const [key, mesh] of Object.entries(g)) {
      for (const arr of [mesh.p, mesh.n, mesh.u, mesh.c])
        assert.ok(arr.every(Number.isFinite), model.name + ' ' + key);
      assert.ok(mesh.i.every(i => i >= 0 && i < mesh.vcount));
      if (['rim', 'tire', 'caliper'].includes(key)) continue;
      for (let i = 0; i < mesh.p.length; i += 3) {
        rear = Math.min(rear, mesh.p[i]);
        front = Math.max(front, mesh.p[i]);
        top = Math.max(top, mesh.p[i+1]);
      }
    }
    if (options.rack === 'none') {
      close(front - rear, model.length, model.name + ' length');
      close(top, model.height, model.name + ' height');
    }
  }
  console.log(model.name, 'OK');
}
