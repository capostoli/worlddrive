// node scripts/blender/cars/pack.mjs <file.glb>: quantise finely (0.1 mm, 16 bit normals) and meshopt-compress in place.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptEncoder } from 'meshoptimizer';
await MeshoptEncoder.ready;
const file = process.argv[2], src = readFileSync(file);
const jl = src.readUInt32LE(12), j = JSON.parse(src.subarray(20, 20 + jl)), bin = src.subarray(28 + jl);
const read = i => {
  const a = j.accessors[i], v = j.bufferViews[a.bufferView], n = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
  const T = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType];
  const s = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), d = new T(bin.buffer.slice(bin.byteOffset + s, bin.byteOffset + s + a.count * n * T.BYTES_PER_ELEMENT));
  return { n, count: a.count, d: a.normalized ? Float32Array.from(d, x => x / (2 ** (8 * T.BYTES_PER_ELEMENT) - 1)) : d };
};
const views = [], accessors = [], chunks = [];
let at = 0, raw = 0;
const add = (bytes, count, stride, mode, acc) => {
  while (at % 4) { chunks.push(Buffer.alloc(1)); at++; }
  chunks.push(Buffer.from(bytes));
  views.push({ buffer: 1, byteOffset: raw, byteLength: count * stride, ...(mode === 'ATTRIBUTES' ? { byteStride: stride, target: 34962 } : { target: 34963 }),
    extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: at, byteLength: bytes.length, byteStride: stride, count, mode } } });
  at += bytes.length; raw += count * stride; raw += (4 - raw % 4) % 4;
  accessors.push({ bufferView: views.length - 1, count, ...acc });
  return accessors.length - 1;
};
for (const node of j.nodes) {
  if (node.mesh === undefined) continue;
  const pr = j.meshes[node.mesh].primitives[0], at = pr.attributes;
  const P = read(at.POSITION), N = read(at.NORMAL), C = at.COLOR_0 !== undefined && read(at.COLOR_0), I = Uint32Array.from(read(pr.indices).d);
  const [remap, unique] = MeshoptEncoder.reorderMesh(I, true, true);
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (let i = 0; i < P.d.length; i++) { min[i % 3] = Math.min(min[i % 3], P.d[i]); max[i % 3] = Math.max(max[i % 3], P.d[i]); }
  const size = Math.max(...max.map((v, k) => v - min[k])), n = unique;
  const pos = new Uint16Array(n * 4), nor = new Int16Array(n * 4), col = new Uint16Array(n * 4).fill(65535);
  for (let i = 0; i < P.count; i++) {
    const t = remap[i];
    if (t >= n) continue;
    for (let k = 0; k < 3; k++) {
      pos[t * 4 + k] = Math.round((P.d[i * 3 + k] - min[k]) / size * 65535);
      nor[t * 4 + k] = Math.round(N.d[i * 3 + k] * 32767);
      if (C) col[t * 4 + k] = Math.round(Math.min(1, C.d[i * C.n + k]) * 65535);
    }
  }
  const attr = a => MeshoptEncoder.encodeVertexBuffer(new Uint8Array(a.buffer), n, 8);
  const hi = max.map((v, k) => Math.round((v - min[k]) / size * 65535));
  pr.attributes = { POSITION: add(attr(pos), n, 8, 'ATTRIBUTES', { componentType: 5123, normalized: true, type: 'VEC3', min: [0, 0, 0], max: hi }),
    NORMAL: add(attr(nor), n, 8, 'ATTRIBUTES', { componentType: 5122, normalized: true, type: 'VEC3' }) };
  if (C) pr.attributes.COLOR_0 = add(attr(col), n, 8, 'ATTRIBUTES', { componentType: 5123, normalized: true, type: 'VEC3' });
  pr.indices = add(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(I.buffer), I.length, 4), I.length, 4, 'TRIANGLES', { componentType: 5125, type: 'SCALAR' });
  node.translation = min; node.scale = [size, size, size];
}
while (at % 4) { chunks.push(Buffer.alloc(1)); at++; }
j.accessors = accessors; j.bufferViews = views;
j.buffers = [{ byteLength: at }, { byteLength: raw, extensions: { EXT_meshopt_compression: { fallback: true } } }];
j.extensionsUsed = j.extensionsRequired = ['EXT_meshopt_compression', 'KHR_mesh_quantization'];
let text = Buffer.from(JSON.stringify(j)); text = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 32)]);
const head = Buffer.alloc(20), mid = Buffer.alloc(8);
head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + at, 8); head.writeUInt32LE(text.length, 12); head.write('JSON', 16);
mid.writeUInt32LE(at, 0); mid.write('BIN\0', 4);
writeFileSync(file, Buffer.concat([head, text, mid, ...chunks]));
