// Catch changes that disable the batch visibility and shadow optimizations.
// Optional second parameter compares the finished mesh against the Blender export.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readFile } from 'node:fs/promises';
import { Vector3 } from 'three';
import assert from 'node:assert/strict';
import sharp from 'sharp';
async function load(file) {
  const bytes = await readFile(file);
  return (
    await new GLTFLoader().parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      ''
    )
  ).scene;
}
const scene = await load('public/models/cabin.glb');
const baseline = process.argv[2] && (await load(process.argv[2]));
const name = (n) => scene.getObjectByName(n);
const index = (n) => name(n).geometry.index;
const v = new Vector3();
const summary = { draws: 0, profiles: [0, 0, 0, 0, 0], cuts: 0, triangles: 0, leafCorners: 0 };
const countEnd = ({ attributes: { uv } }) => {
  let found = 0;
  for (let j = 0; j < uv.count; j++) {
    const x = uv.getX(j);
    if (x < 48) {
      assert.ok(x <= 26);
      continue;
    }
    const u = x - 64,
      v = uv.getY(j);
    assert.ok(Math.hypot(u - 3 * Math.round(u / 3), v - 3 * Math.round(v / 3)) < 1.15);
    found++;
  }
  return found;
};
for (const [n, sign, side] of [
  ['cabin_wood', 1, 8],
  ['cabin_wood@in', -1, 7],
]) {
  const g = name(n).geometry;
  const found = countEnd(g);
  assert.equal(found, (sign === 1 ? 117 : 9) * side);
  summary.cuts += found / side;
  for (let j = 0; j < g.index.count; j += 3) {
    const isCut = [0, 1, 2].map((k) => g.attributes.uv.getX(g.index.getX(j + k)) > 48);
    assert.ok(isCut.every((b) => b === isCut[0]));
    if (isCut[0]) assert.equal(g.attributes.normal.getZ(g.index.getX(j)), sign);
  }
}
scene.traverse((o) => {
  if (!o.isMesh) return;
  summary.draws++;
  const g = o.geometry;
  const a = g.attributes;
  assert.ok(!a.position.isInterleavedBufferAttribute);
  const small = /cabin_(leather|fabric|painted|leaf)/.test(o.name);
  if (!small) return;
  assert.ok(g.index.array instanceof Uint16Array);
  assert.ok(a.position.count < 65536);
  for (const attr of Object.values(a)) {
    assert.equal(attr.count, a.position.count);
    assert.ok(attr.array.every(Number.isFinite));
  }
  const leaves = o.material.name === 'cabin_leaf';
  if (leaves) {
    assert.ok(a.position.count < 28000);
    assert.equal(g.index.count, o.userData.layer === 'in' ? 81264 + 46 * 18 : 7104);
  }
  summary.triangles += g.index.count / 3;
  for (let j = 0; j < g.index.count; j += 3) {
    const points = [];
    for (let k = 0; k < 3; k++) {
      const idx = g.index.getX(j + k);
      assert.ok(idx < a.position.count);
      points.push(idx);
      assert.ok(Math.abs(v.fromBufferAttribute(a.normal, idx).length() - 1) < 0.0001);
    }
    if (leaves) {
      const kind = points.map((i) => Math.floor(a.uv.getY(i) * 0.5 + 0.12));
      assert.ok(kind[0] >= 0 && kind[0] <= 4 && kind.every((t) => t === kind[0]));
      summary.profiles[kind[0]]++;
      for (const i of points) {
        assert.ok(a.uv.getX(i) >= 0 && a.uv.getX(i) <= 1);
        const t = a.uv.getY(i) - kind[0] * 2;
        assert.ok(t >= 0 && t <= 1);
      }
    }
  }
});
assert.equal(summary.draws, 48);
assert.deepEqual(summary.profiles.slice(1), [3118 * 8, 24 * 16, 46 * 12, 48 * 20]);
assert.deepEqual(name('META').userData.houseDX, 1.2);
assert.equal(index('cabin_leather@in').count, 7392 * 3);
if (baseline) {
  const checked = new Set();
  baseline.traverse((old) => {
    if (!old.name) return;
    const o = name(old.name);
    assert.ok(o, old.name);
    assert.deepEqual(o.userData, old.userData);
    assert.deepEqual(o.matrix.elements, old.matrix.elements);
    if (!o.isMesh) return;
    if (/COLLIDER|door|PIT_|dome|mirror|glass|wall/i.test(o.name)) {
      assert.deepEqual(o.geometry.index.array, old.geometry.index.array);
      for (const [attr, a] of Object.entries(old.geometry.attributes))
        assert.deepEqual(o.geometry.attributes[attr].array, a.array);
      checked.add(o.name);
    }
    if (o.material.name !== 'cabin_leaf') return;
    const a = o.geometry,
      b = old.geometry;
    assert.equal(a.index.count, b.index.count + (o.userData.layer === 'in' ? 46 * 18 : 0));
    for (let j = 0; j < b.index.count; j++) {
      const P = a.attributes.position,
        Q = b.attributes.position;
      assert.deepEqual(
        v.fromBufferAttribute(P, a.index.getX(j)).toArray(),
        v.fromBufferAttribute(Q, b.index.getX(j)).toArray()
      );
      summary.leafCorners++;
    }
  });
  assert.ok(checked.has('COLLIDER') && checked.size >= 5);
  console.log('Unchanged meshes', checked.size);
}
const atlas = await sharp('public/models/cabin_ao.png')
  .extractChannel(0)
  .raw()
  .toBuffer({ resolveWithObject: true });
assert.equal(atlas.info.width, 2048);
for (let y = 163; y <= 165; y++) for (let x = 653; x <= 655; x++) assert.equal(atlas.data[y * 2048 + x], 255);
const totals = { maps: 0, bytes: 0 };
for (const key of ['boards', 'grain', 'hide', 'stone'])
  for (const suffix of ['finish', 'normal']) {
    const bytes = await readFile('public/pbr/joinery/' + key + '-' + suffix + '.webp');
    const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const size = key === 'hide' ? 512 : 1024;
    assert.deepEqual([info.width, info.height, info.channels], [size, size, 3]);
    for (let channel = 0; channel < 2; channel++) {
      let sum = 0,
        sq = 0;
      for (let j = channel; j < data.length; j += 3) {
        sum += data[j];
        sq += data[j] * data[j];
      }
      const mean = sum / (size * size),
        dev = Math.sqrt(sq / (size * size) - mean * mean);
      // The tilted strata in the stone scan have a genuine +Y bias.
      // Its 1K source has mean G=137.97 and SD=71.75. Keep that direction.
      const target = key === 'stone' && suffix === 'normal' && channel === 1 ? 138 : 128;
      assert.ok(
        Math.abs(target - mean) < 4 && dev > 2,
        key + '-' + suffix + ' ' + channel + ': ' + mean + ' ± ' + dev
      );
    }
    totals.bytes += bytes.length;
    totals.maps++;
  }
console.log('PASS separate buffers, mapped leaf faces, end grain and neutral finish', summary, totals);
