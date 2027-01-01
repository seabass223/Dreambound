// Compare the actual cabin's opaque surfaces to the analytic wall
// tests. Sample windows, doorways, the olive grove, lower plants and
// the higher fittings, from both sides of the five walls.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MeshBVH } from 'three-mesh-bvh';
import { Rng } from '../../src/core/rng.js';
import { furnishings } from '../../src/render/furnishings.js';
import { divide } from '../../src/render/blocks.js';
const data = await readFile('public/models/cabin.glb');
const { scene: root } = await new GLTFLoader().parseAsync(
  data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
  ''
);
root.updateMatrixWorld(true);
const meta = root.getObjectByName('META').userData;
const visible = furnishings({ root, meta });
const opaque = mergeGeometries(
  ['cabin_plaster', 'cabin_wood'].map((name) => {
    const mesh = root.getObjectByName(name);
    return new T.BufferGeometry()
      .setAttribute('position', mesh.geometry.attributes.position.clone())
      .setIndex(mesh.geometry.index.clone())
      .applyMatrix4(mesh.matrixWorld);
  })
);
const wall = new MeshBVH(opaque);
const rng = new Rng(53306);
const target = new T.Vector3(),
  eye = new T.Vector3(),
  world = new T.Vector3();
const ray = new T.Ray(),
  bounds = new T.Box3(),
  mid = new T.Vector3();
let total = 0,
  rejected = 0,
  clear = 0,
  lost = 0,
  blocks = 0,
  drawn = 0;
const meshes = [];
root.traverse((m) => {
  if (!m.isMesh || m.userData.layer !== 'in' || m.geometry.index.count < 12000) return;
  assert.ok(m.matrix.equals(new T.Matrix4()));
  meshes.push({ position: m.geometry.attributes.position, pieces: divide(m.geometry).pieces });
});
const count = +(process.env.VIEWS || 346);
function check(test, box, point) {
  total++;
  ray.origin.copy(eye);
  ray.direction.subVectors(point, eye);
  const dist = ray.direction.length();
  ray.direction.multiplyScalar(1 / dist);
  const keep = test(box);
  if (!keep) rejected++;
  if (!wall.raycastFirst(ray, T.FrontSide, 0.12, dist - 0.002)) {
    clear++;
    if (!keep) {
      lost++;
      if (lost < 7) console.log('clear', eye.toArray(), point.toArray(), box.min.toArray(), box.max.toArray());
    }
  }
}
for (let i = 0; i < count; i++) {
  const a = i * 2.399963;
  const r = i % 4 === 0 ? rng.float(8, 61) : i % 4 === 1 ? rng.float(4, 10) : rng.float(0.05, 6);
  eye.set(
    meta.houseDX + r * Math.cos(a),
    i % 5 === 2 ? rng.float(-0.56, 7.2) : rng.float(1, 2.75),
    r * Math.sin(a)
  );
  if (i % 9 === 4) eye.set(rng.float(3.8, 7.28), rng.float(0.98, 3.5), rng.float(-4, 4));
  if (i % 53 === 5) {
    root.position.set(i, -17, -130);
    root.rotation.y = i * 0.12;
    root.updateMatrixWorld(true);
  }
  const test = visible(world.copy(eye).applyMatrix4(root.matrixWorld));
  for (const { position, pieces } of meshes) {
    for (const { box, indices } of pieces) {
      blocks += indices.length / 3;
      if (test(box)) drawn += indices.length / 3;
      const j = indices[(i * 311) % indices.length];
      target.fromBufferAttribute(position, j);
      check(test, box, target);
      // Test tight bounds, plus arbitrary points anywhere in this box.
      bounds.min.copy(target).addScalar(-0.004);
      bounds.max.copy(target).addScalar(0.004);
      check(test, bounds, target);
      box.getCenter(mid);
      check(test, box, mid);
      if (i % 3 === 0) {
        target.set(
          rng.float(box.min.x, box.max.x),
          rng.float(box.min.y, box.max.y),
          rng.float(box.min.z, box.max.z)
        );
        check(test, box, target);
      }
    }
  }
}
console.log({ meshes: meshes.length, blocks, drawn, total, clear, rejected, lost });
assert.equal(lost, 0);
assert.ok(drawn < blocks * 0.8);
assert.ok(clear > total * 0.1);
assert.ok(rejected > total * 0.2);
console.log('PASS cabin interior from inside and out');
