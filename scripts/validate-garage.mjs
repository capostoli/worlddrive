// Node 22.18+ can load these TypeScript modules without a browser or bundler.
import { existsSync, readFileSync } from 'node:fs';
import { parseCar, dressCar } from '../src/game/carGlb.ts';
import assert from 'node:assert/strict';
import { GARAGE, US_CARS } from '../src/game/garage.ts';
import { buildPlayerGeo, buildVariantGeo, TRAFFIC_VARIANT_INFO } from '../src/game/vehicleGen.ts';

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
  if (model.glb) {
    const kind = 8 + US_CARS.indexOf(body);
    const traffic = buildVariantGeo(kind);
    close(traffic.wheel.xf - traffic.wheel.xr, model.wheelbase, model.name + ' traffic wheelbase');
    for (const key of ['length', 'width', 'height']) close(TRAFFIC_VARIANT_INFO[kind][key], model[key], key);
    for (const mesh of Object.values(traffic.g)) assert.ok(mesh.p.every(Number.isFinite) && mesh.n.every(Number.isFinite));
  }
  console.log(model.name, 'OK');
}

function validate(asset, model, lod) {
  const { g, wheel, roof, wing, plates } = asset;
  const near = (a, b, key) => assert.ok(Math.abs(a - b) <= .006, key + ': ' + a + ' vs ' + b);
  for (const key of ['length', 'width', 'height']) near(asset[key], model[key], 'meta ' + key);
  for (const key of ['xf','xr','z','zr','r','w']) assert.ok(Number.isFinite(wheel[key]), 'wheel.' + key);
  assert.ok(wheel.r > 0 && wheel.w > 0 && wheel.z > 0 && wheel.zr > 0);
  near(wheel.xf - wheel.xr, model.wheelbase, 'wheelbase');
  assert.ok(plates.length && plates.every(p => [p.x,p.y,p.z,p.ry].every(Number.isFinite)), 'plates');
  assert.ok(roof.y.length === 3 && [roof.x0,roof.x1,roof.z,...roof.y,wing.x,wing.y,wing.z].every(Number.isFinite), 'mounts');
  for (const key of ['body','glass','dark','head','tail','tire','rim']) assert.ok(g[key].tris, 'missing ' + key);
  let rear = Infinity, front = -Infinity, left = Infinity, right = -Infinity, top = 0, triangles = 0, drawn = 0;
  const tires = [[Infinity,-Infinity],[Infinity,-Infinity]];
  for (const [key, mesh] of Object.entries(g)) {
    const rolling = ['tire','rim','caliper'].includes(key);
    triangles += mesh.tris;
    drawn += mesh.tris * (rolling && !lod ? 4 : 1);
    for (const a of [mesh.p, mesh.n, mesh.c, mesh.u]) assert.ok(a.every(Number.isFinite), key + ' nonfinite');
    assert.ok(mesh.i.every(i => Number.isInteger(i) && i >= 0 && i < mesh.vcount), key + ' index');
    for (let i = 0; i < mesh.p.length; i += 3) {
      const x = mesh.p[i], y = mesh.p[i+1], z = mesh.p[i+2];
      if (key === 'tire') {
        const range = tires[Number(lod && x > 0)];
        range[0] = Math.min(range[0], x); range[1] = Math.max(range[1], x);
      }
      if (rolling && !lod) continue;
      rear = Math.min(rear, x); front = Math.max(front, x); top = Math.max(top, y);
      // Mirrors project beyond the beltline. Measure the lower body and wheel arches.
      if (!rolling && y < .60 * model.height) {
        left = Math.min(left, z); right = Math.max(right, z);
      }
    }
  }
  near(front - rear, model.length, 'length'); near(top, model.height, 'height');
  near(right - left, model.width, 'width');
  if (lod) near((tires[1][0]+tires[1][1]-tires[0][0]-tires[0][1])/2, model.wheelbase, 'baked axles');
  else {
    near((tires[0][1]-tires[0][0])/2, wheel.r, 'tire radius');
    for (const stripes of ['single','twin','offset','rocker']) {
      const dressed = dressCar(asset, { body: asset.name, stripes, rack: 'box', wing: 'gt', rims: 'five' });
      assert.ok(dressed.g.stripe.tris && dressed.g.stripe.p.every(Number.isFinite), stripes);
    }
  }
  assert.ok(triangles <= (lod ? 10500 : 62000), triangles + ' triangles');
  return lod ? triangles : triangles + ' stored, ' + drawn + ' assembled';
}

for (const id of US_CARS) for (const lod of [false, true]) {
  const file = 'public/data/blender/cars/' + id + (lod ? '-lod' : '') + '.glb';
  if (!existsSync(file)) {
    console.log('Missing ' + file);
    if (process.argv.includes('--strict')) process.exitCode = 1;
    continue;
  }
  try {
    const bytes = readFileSync(file);
    assert.ok(bytes.length <= 1250000, bytes.length + ' bytes');
    const asset = await parseCar(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), id);
    // Accessories go on a copy: the cached model must stay as loaded.
    if (!lod) {
      const size = () => Object.values(asset.g).map(g => g.vcount).join();
      const before = size();
      for (const rack of ['rack', 'box', 'lights']) for (const wing of ['lip', 'gt'])
        dressCar(asset, { body: id, stripes: 'twin', rims: 'multi', rack, wing });
      assert.equal(size(), before, 'accessories changed the cached model');
    }
    console.log(file, validate(asset, GARAGE[id], lod), 'triangles', bytes.length, 'bytes OK');
  } catch (e) {
    console.error(file, e.message);
    process.exitCode = 1;
  }
}
