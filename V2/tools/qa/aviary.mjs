// Verify contact on actual tapered leaders. Also test whole-tree
// transforms, steep slopes, directional selection and vocal turn taking.
import assert from 'node:assert/strict';
import * as T from 'three';
globalThis.window ??= globalThis;
const { broadleaf } = await import('../../src/world/trees.js');
const { aspen } = await import('../../src/world/canopy.js');
const { findForks, perchList } = await import('../../src/world/perches.js');
const { choosePerch } = await import('../../src/world/birds.js');
const { plumage } = await import('../../src/world/plumage.js');
const tree = aspen(broadleaf(7));
const forks = findForks(tree);
assert(forks.length >= 3);
const data = [];
for (const size of [0.65, 0.93, 1.02, 1.31, 1.48])
  for (let i = 0; i < 15; i++) {
    const m = new T.Matrix4().makeRotationY(i * 0.456);
    m.scale(new T.Vector3(size, size, size));
    m.setPosition(-291 + (size - 1) * 90, 5.3, 135 + i * 5);
    data.push(...m.elements);
  }
const matrices = new Float32Array(data);
const perches = perchList(tree, matrices);
assert.equal(perches.length, (data.length * forks.length) / 16);
const mesh = new T.Mesh(tree.trunk);
mesh.matrixAutoUpdate = false;
const ray = new T.Raycaster();
ray.ray.direction.set(0, -1, 0);
let count = 0,
  max = 0;
for (const [i, p] of perches.entries()) {
  mesh.matrixWorld.fromArray(matrices, Math.floor(i / forks.length) * 16);
  for (const size of [0.74, 0.84, 0.92, 0.94, 0.96, 1, 1.24])
    for (const s of [-1, 1]) {
      const x = 0.016 * s * size;
      const foot = new T.Vector3(x, x * p.grade, 0).applyAxisAngle(new T.Vector3(0, 1, 0), p.turn).add(p.pos);
      ray.ray.origin.copy(foot);
      ray.ray.origin.y += 0.012;
      const hits = ray.intersectObject(mesh, false);
      const err = Math.min(...hits.map((h) => Math.abs(h.point.y - foot.y)));
      assert(err < 0.001);
      max = Math.max(max, err);
      count++;
    }
}
let pairs = 0;
for (let i = 0; i < 250; i++) {
  const c = new T.Vector3(-318 + (i % 50), 6, 133 + (i % 66)),
    a = new T.Vector3(-300 + 25 * Math.sin(i), 11, 160 + 28 * Math.cos(i));
  const p = choosePerch(perches, c, a, [], false);
  assert(p);
  const reply = choosePerch(perches, c, a, [p], true);
  assert(reply && reply.pos.distanceTo(p.pos) >= 8 && reply.pos.distanceTo(c) >= 18);
  pairs++;
}
const fine = plumage(true),
  mid = plumage(false);
assert.deepEqual(fine.driver, mid.driver);
for (const { geo, rig } of [fine, mid]) {
  for (const a of Object.values(geo.attributes)) assert(a.array.every(Number.isFinite));
  assert(Math.max(...geo.attributes.aPart.array) < rig.parts.length);
  assert(geo.index.array.every((n) => n < geo.attributes.position.count));
}
console.log(
  'PASS',
  forks.length,
  'forks',
  count,
  'individual foot heights, worst difference',
  max * 1000,
  'mm,',
  pairs,
  'duets',
  fine.geo.index.count / 3,
  mid.geo.index.count / 3,
  'triangles'
);
