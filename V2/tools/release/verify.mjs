// Independently decode a portable release. Verify manifest sizes and hashes,
// every available static image pixel, model data and animation samples.
// Meshopt's triangle codec can rotate a triangle a,b,c to b,c,a.
// This preserves its winding, point order around the face and visibility.
import { readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { gunzipSync } from 'node:zlib';
import sharp from 'sharp';
import assert from 'node:assert/strict';
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const path = 'dist-release/';
const plan = JSON.parse(await readFile(path + 'release.json', 'utf8'));
const stats = { files: 0, bytes: 0, models: 0, vertices: 0, images: 0, pixels: 0, archives: 0 };
const hash = (data) => createHash('sha256').update(data).digest('hex');
const rgba = (bytes) => sharp(bytes).ensureAlpha().raw().toBuffer();
const original = new Set(
  (await readdir('public', { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => relative('public', join(entry.parentPath, entry.name)).split(sep).join('/'))
);
const fail = [];
const same = (a, b) =>
  Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));

async function model(a, b) {
  const [x, y] = await Promise.all([a, b].map(async (buf) => (await io.readBinary(new Uint8Array(buf))).getRoot()));
  const transforms = (root) =>
    root
      .listNodes()
      .map((n) => [n.getName(), n.getMatrix(), n.getExtras(), n.listChildren().map((k) => k.getName())]);
  assert.deepEqual(transforms(x), transforms(y), 'node graph');
  const prim = (root) => root.listMeshes().flatMap((m) => m.listPrimitives());
  const first = prim(x),
    second = prim(y);
  assert.equal(first.length, second.length);
  const samples = (root) =>
    root.listAnimations().flatMap((m) => m.listSamplers().flatMap((s) => [s.getInput(), s.getOutput()]));
  const s1 = samples(x),
    s2 = samples(y);
  assert.equal(s1.length, s2.length);
  s1.forEach((s, i) => assert.ok(same(s.getArray(), s2[i].getArray()), 'animation data'));
  first.forEach((p, i) => {
    const q = second[i];
    assert.equal(p.getMode(), q.getMode());
    assert.deepEqual(p.listSemantics().sort(), q.listSemantics().sort());
    for (const key of p.listSemantics()) {
      const u = p.getAttribute(key).getArray(),
        v = q.getAttribute(key).getArray();
      assert.ok(same(u, v), key + ' differs at primitive ' + i);
      if (key === 'POSITION') stats.vertices += u.length / 3;
    }
    const u = p.getIndices()?.getArray(),
      v = q.getIndices()?.getArray();
    assert.equal(u?.length, v?.length);
    if (!u || same(u, v)) return;
    for (let j = 0; j < u.length; j += 3) {
      let r = 0;
      while (
        r < 3 &&
        !(u[j] === v[j + r] && u[j + 1] === v[j + ((r + 1) % 3)] && u[j + 2] === v[j + ((r + 2) % 3)])
      )
        r++;
      assert.ok(r < 3, 'index mismatch');
    }
  });
  stats.models++;
}
for (const { path: file, hash: id, size } of plan.files) {
  try {
    assert.ok(!file.includes('\\'), 'inventory must use URL paths');
    let bytes = await readFile(path + file);
    assert.equal(bytes.length, size, file + ' size');
    assert.equal(hash(bytes), id, file + ' hash');
    stats.files++;
    stats.bytes += bytes.length;
    if (bytes.toString('ascii', 0, 4) === 'IMW1') {
      bytes = gunzipSync(bytes.subarray(4));
      stats.archives++;
    }
    if (!original.delete(file)) continue;
    const src = await readFile('public/' + file);
    if (file.endsWith('.glb')) await model(src, bytes);
    else if (/\.(png|jpg|webp)$/.test(file)) {
      const [a, b] = await Promise.all([src, bytes].map((data) => sharp(data).metadata()));
      assert.deepEqual([a.width, a.height], [b.width, b.height]);
      if (!src.equals(bytes)) assert.ok((await rgba(src)).equals(await rgba(bytes)), 'decoded pixels differ');
      stats.images++;
      stats.pixels += a.width * a.height;
    } else assert.ok(src.equals(bytes), 'static file changed');
  } catch (e) {
    console.error(file, e.message.slice(0, 210));
    fail.push(file);
  }
}
console.log(stats);
assert.deepEqual(fail, []);
assert.deepEqual([...original], [], 'public files missing from the release inventory');
assert.equal(stats.bytes, plan.total);
console.log(
  'PASS inventory, image pixels, mesh attributes, triangle winding, node hierarchy and animation samples'
);
