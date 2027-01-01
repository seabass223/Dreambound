import assert from 'node:assert/strict';
import * as T from 'three';
import { Rng } from '../../src/core/rng.js';
import { InstancedLod } from '../../src/render/lod.js';
import { directionPlanes } from '../../src/render/plantBounds.js';
import { turf } from '../../src/world/understory.js';

const rng = new Rng(72550),
  count = 13200;
const parent = new T.Scene();
const m = new T.Object3D();
const matrices = new Float32Array(count * 16),
  colors = new Float32Array(count * 3);
for (let i = 0; i < count; i++) {
  const a = rng.next() * 6.283,
    r = Math.sqrt(rng.next()) * 59;
  const x = Math.cos(a) * r,
    z = Math.sin(a) * r;
  m.position.set(x, 0.6 * Math.sin(x * 0.52) + 0.38 * Math.cos(z * 0.74), z);
  const s = rng.float(0.32, 1.65);
  m.scale.set(s, s * rng.float(0.57, 1.43), s);
  m.rotation.y = rng.next() * 6;
  m.updateMatrix();
  m.matrix.toArray(matrices, 16 * i);
  matrices[16 * i + 1] = Math.sin(i) * 0.47;
  matrices[16 * i + 9] = Math.cos(i) * 0.24;
  colors.set([rng.next(), rng.next(), rng.next()], 3 * i);
}
const opts = {
  name: 'grass',
  matrices,
  colors,
  cell: 16,
  step: 4,
  tuft: { rooted: true, brush: true, sway: 0.43, flutter: 0.014, fadeDist: 39, step: 1.4 },
  levels: [
    {
      zoom: false,
      max: 42,
      parts: [
        { geometry: turf(true), material: new T.MeshLambertMaterial({ vertexColors: true }), colored: true },
      ],
    },
  ],
};
const fast = new InstancedLod(parent, { ...opts, tuft: { ...opts.tuft, compact: true } }),
  slow = new InstancedLod(parent, opts);
const level = fast.levels[0],
  ref = slow.levels[0];
assert.ok(level.packet);
assert.ok(!ref.packet);
const camera = new T.PerspectiveCamera(68, 1.75, 0.01, 1200),
  planes = new Float64Array(12),
  fwd = new T.Vector3();
const seen = new Uint8Array(count);
let old = 0,
  now = 0,
  selected = 0,
  updates = 0,
  oldCalls = 0,
  calls = 0;
const uploaded = new Float32Array(level.transforms.array.length);
const sync = (a, store) => {
  for (const { start, count } of a.updateRanges) {
    assert.ok(start >= 0 && start + count <= a.array.length && count > 0);
    store.set(a.array.subarray(start, start + count), start);
    now += count * 4;
    calls++;
  }
  a.clearUpdateRanges();
};
const mtx = new T.Matrix4(),
  hue = new T.Color();
for (let j = 0; j < 1000; j++) {
  const angle = 0.0152 * j;
  camera.position.set(Math.cos(angle) * 30, 1.66, Math.sin(angle) * 31);
  camera.rotation.set(-0.29 + 0.22 * Math.sin(j * 0.041), j * 0.043, 0.05 * Math.cos(j * 0.14), 'YXZ');
  camera.fov = [68, 56, 68, 88, 6][Math.floor(j / 67) % 5];
  camera.aspect = [1.78, 0.6, 2.16][Math.floor(j / 47) % 3];
  if (j % 136 === 0) camera.position.set(-300, 8, 171);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  camera.getWorldDirection(fwd);
  directionPlanes(camera, planes);
  const field = 1.23 + 0.23 * Math.cos(0.027 * j);
  if (j === 661) {
    const remove = (x, y, z) => Math.hypot(x - 4, z + 26) < 8;
    assert.equal(fast.hideWhere(remove), slow.hideWhere(remove));
  }
  for (const draw of [fast, slow]) draw.update(camera.position, 1, fwd, 1, field, null, planes);
  assert.equal(level.count, ref.count);
  // Pretend the renderer skipped several updates, including travel
  // out of range and changing the selected count without a draw.
  if (j % 13 < 3 || j % 41 < 7) continue;
  for (const a of [ref.transforms, ref.tints]) {
    if (a.updateRanges.length) updates++;
    for (const r of a.updateRanges) {
      old += r.count * 4;
      oldCalls++;
    }
    a.clearUpdateRanges();
  }
  sync(level.transforms, uploaded);

  seen.fill(0);
  const n = level.count;
  for (let k = 0; k < n; k++) seen[ref.selected[k]] = 1;
  for (let k = 0; k < n; k++) {
    const i = level.selected[k];
    if (seen[i] !== 1) throw Error('Duplicate or stale item ' + [i, k, j]);
    if (i !== ref.selected[k]) throw Error('Draw order changed');
    level.meshes[0].getMatrixAt(k, mtx);
    level.meshes[0].getColorAt(k, hue);
    for (let q = 0; q < 16; q++)
      if (matrices[16 * i + q] !== mtx.elements[q]) throw Error('Matrix ' + [i, k, j, q]);
    for (let q = 0; q < 11; q++)
      if (uploaded[k * 11 + q] !== level.transforms.array[k * 11 + q]) throw Error('Dirty data ' + [i, k, q]);
    if (hue.r !== colors[3 * i] || hue.g !== colors[3 * i + 1] || hue.b !== colors[3 * i + 2]) throw Error('Tint');
    selected++;
  }
}
console.log({ old, now, selected, oldCalls, calls, updates });
assert.ok(selected > 450000 && updates > 410);
assert.ok(now < old * 0.61);
assert.equal(calls * 2, oldCalls);
console.log('PASS exact draw order, transforms and tints over 1000 views');
