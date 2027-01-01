// Public prebuilt data is an optional accelerator. This checks the
// fallback, its ordinary render hooks, and the two long-range rock meshes.
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';
import { identify, unpackRanges } from '../../src/render/rangeBook.js';
const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
await MeshoptDecoder.ready;

const buffer = await readFile('public/models/ranges.bin');
const immutable = new Uint8Array(buffer).buffer;
const book = unpackRanges(immutable);
const { ctx, imp, THREE } = await buildHeadless({ rangeBook: book, renderGeometry: true });
ctx.scene.updateMatrixWorld(true);
const streamed = ctx.lod.cachedIslands;
assert.equal(streamed, 15);
const { shadowGeometry } = await imp('render/shadowGeometry.js');
const { atmo } = await imp('render/atmosphere.js');
for (const n of [0, 7, 254, buffer.byteLength - 1]) {
  assert.throws(() => unpackRanges(immutable.slice(0, n)));
}
const saved = [];
ctx.surface.traverse((o) => {
  if (o.name === 'tor' || o.name === 'tor:stump') {
    if (o.geometry) saved.push([o, o.geometry]);
  }
});
assert.equal(saved.length, 2);
const [m, original] = saved[0];
const clone = original.clone();
const key = identify(original);
const ids = clone.index.array;
for (let i = 0; i < ids.length; i += 3) [ids[i], ids[i + 1], ids[i + 2]] = [ids[i + 1], ids[i + 2], ids[i]];
assert.equal(identify(clone), key);
assert.ok(book.read(clone));
const start = clone.attributes.position.getX(23);
clone.attributes.position.setX(23, start + 1);
assert.equal(book.read(clone), undefined);
clone.attributes.position.setX(23, start);
[ids[0], ids[1]] = [ids[1], ids[0]];
assert.equal(book.read(clone), undefined);
const startCPU = process.threadCpuUsage();
const report = shadowGeometry(ctx.surface, book);
const duration = process.threadCpuUsage(startCPU);
assert.ok(report.cooked >= 54);
assert.equal(report.cooked + 1 + streamed, book.used);
assert.ok(report.middle.length >= 14);
assert.equal(report.middle.filter((x) => x.wide && x.name.startsWith('tor')).length, 2);
const camera = ctx.camera;
let samples = 0;
for (const [mesh, initial] of saved) {
  const g = mesh.geometry;
  const n = initial.index.count;
  const entry = report.middle.find((x) => x.name === mesh.name);
  assert.ok(entry.wide < entry.reduced * 0.4);
  assert.ok(g.attributes.position === initial.attributes.position);
  const table = new Set([entry.reduced, entry.wide, entry.original]);
  assert.equal(table.size, 3);
  const seen = new Set();
  atmo.uPxH.value = 1080;
  const volume = g.boundingSphere.clone().applyMatrix4(mesh.matrixWorld);
  const orig = initial.index.array;
  for (let i = 0; i < n; i++) assert.equal(g.index.array[i], orig[i]);
  assert.ok(g.index.array instanceof Uint16Array);
  for (let i = 0; i < g.index.count; i++) assert.ok(g.index.getX(i) < initial.attributes.position.count);
  function draw(h, fov, distance) {
    atmo.uPxH.value = h;
    camera.position.copy(volume.center);
    camera.position.z += distance + volume.radius;
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    mesh.onBeforeRender(null, ctx.scene, camera);
    const value = g.drawRange.count / 3;
    assert.ok(table.has(value));
    assert.ok(g.drawRange.start >= 0 && g.drawRange.start + g.drawRange.count <= g.index.count);
    if (g.drawRange.start > 0) assert.ok(g.drawRange.start >= n);
    seen.add(value);
    samples++;
    mesh.onAfterRender();
    assert.equal(g.drawRange.start, 0);
    assert.equal(g.drawRange.count, n);
    mesh.onBeforeShadow();
    assert.ok(g.drawRange.start === n && g.drawRange.count < n);
    mesh.onAfterShadow();
    assert.equal(g.drawRange.start, 0);
    assert.equal(g.drawRange.count, n);
    return value;
  }
  for (const h of [288, 414, 704, 1080, 1440, 2160]) {
    let previous = Infinity;
    for (let z = 0; z <= 190; z++) {
      const v = draw(h, 68, z);
      assert.ok(v <= previous);
      previous = v;
    }
    for (let z = 190; z >= 0; --z) {
      const v = draw(h, 68, z);
      assert.ok(v >= previous);
      previous = v;
    }
    assert.equal(draw(h, 68, 1), entry.original);
    assert.equal(draw(h, 68, 149), entry.wide);
    assert.equal(draw(h, 3.2, 10), entry.original);
  }
  assert.deepEqual(seen, table);
  const remote = draw(1080, 68, 86);
  assert.equal(remote, entry.wide);
  assert.equal(draw(1080, 3.2, 86), entry.original);
  console.log('PASS levels', entry);
}
console.log('PASS packed geometry', {
  found: report.cooked,
  meshes: report.meshes,
  streamed,
  draws: samples,
  elapsedCPU: Math.round(duration.user / 1000) + 'ms',
});
