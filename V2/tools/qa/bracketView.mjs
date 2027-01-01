// Validate that even the coarsest shells retain both bark contacts
// and that no visible cap falls out at grazing angles or during zoom.
import * as T from 'three';
import assert from 'node:assert/strict';
import { MeshBVH } from 'three-mesh-bvh';
import { Rng } from '../../src/core/rng.js';
import { trunkShape, trunkGeometry } from '../../src/props/sequoia.js';
import { brackets } from '../../src/props/brackets.js';
import { bracketView } from '../../src/props/bracketView.js';
const shape = trunkShape(new Rng(3137));
const trunk = new MeshBVH(trunkGeometry(shape).geo, { indirect: true });
const { geo, clusters } = brackets(shape);
const full = geo.index.array.slice();
const select = bracketView(geo, clusters);
const cam = new T.PerspectiveCamera(68, 16 / 9, 0.04, 500);
const m = new T.Matrix4();
const p = geo.attributes.position,
  v = new T.Vector3(),
  s = new T.Vector3();
const ids = clusters.map(({ start, cols }) => start + 8 * (cols + 1) + cols / 2);
let poses = 0,
  total = 0,
  tips = 0,
  maximum = 0,
  quiet = 0;
const ray = new T.Ray();
const clip = new T.Vector3();
const mask = new Uint8Array(p.count);
const belongs = new Int16Array(p.count);
for (const [i, { start, cols }] of clusters.entries()) belongs.fill(i, start, start + 13 * (cols + 1));
for (const distance of [3.41, 4.8, 6.3, 8, 13, 23, 47]) {
  for (let k = 0; k < 73; k++) {
    const angle = (2 * Math.PI * k) / 73;
    for (const fov of [68, 3.2]) {
      cam.position.set(
        distance * Math.sin(angle),
        0.6 + 4 * Math.cos(angle * 11) ** 2,
        distance * Math.cos(angle)
      );
      const target = ids[(k * 17) % ids.length];
      if (fov === 68) cam.lookAt(0, 2, 0);
      else cam.lookAt(s.fromBufferAttribute(p, target));
      cam.fov = fov;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      const height = k % 2 ? 1080 : 432;
      const n = select(cam, m, height);
      const version = geo.index.version;
      assert.equal(n, select(cam, m, height));
      assert.equal(geo.index.version, version);
      assert.ok(n >= 0 && n <= full.length);
      const arr = geo.index.array;
      mask.fill(0);
      for (let i = 0; i < n; i += 3) {
        const a = arr[i],
          b = arr[i + 1],
          c = arr[i + 2];
        if (belongs[a] !== belongs[b] || belongs[a] !== belongs[c]) throw Error('cross-shell triangle');
        mask[a] = mask[b] = mask[c] = 1;
      }
      for (const [i, { start, cols }] of clusters.entries()) {
        const tip = ids[i];
        if (mask[tip]) {
          assert.ok(
            mask[start] && mask[start + cols] && mask[start + 12 * (cols + 1)] && mask[start + 13 * (cols + 1) - 1]
          );
        }
        v.fromBufferAttribute(p, tip);
        clip.copy(v).project(cam);
        if (Math.max(Math.abs(clip.x), Math.abs(clip.y), Math.abs(clip.z)) > 1) continue;
        ray.origin.copy(cam.position);
        ray.direction.subVectors(v, cam.position).normalize();
        const hit = trunk.raycastFirst(ray, T.DoubleSide);
        if (hit && hit.distance < cam.position.distanceTo(v) - 0.001) continue;
        tips++;
        assert.ok(mask[tip], JSON.stringify([i, fov, distance, k]));
      }
      total += n / 3;
      maximum = Math.max(maximum, n / 3);
      poses++;
      if (n === 0) quiet++;
    }
  }
}
assert.ok(tips > 1000);
assert.ok(total < ((poses * full.length) / 3) * 0.6);
console.log('PASS bracket views', {
  poses,
  tips,
  maximum,
  quiet,
  mean: Math.round(total / poses),
  full: full.length / 3,
});
