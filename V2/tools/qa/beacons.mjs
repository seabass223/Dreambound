// Verify the lamp's entire optical path, LOD hysteresis and the
// shared buffer across alternating shadow and colour passes.
import assert from 'node:assert/strict';
import * as T from 'three';
import { beaconGeometry, beaconLens } from '../../src/props/beacon.js';
import { atmo } from '../../src/render/atmosphere.js';
const shared = beaconGeometry();
const { geometry: g, ranges } = shared;
const p = g.attributes.position,
  n = g.attributes.normal;
const v = new T.Vector3(),
  a = new T.Vector3(),
  b = new T.Vector3(),
  c = new T.Vector3();
assert.ok(p.count < 65536);
for (let i = 0; i < p.count; i++) {
  assert.ok(Math.abs(v.fromBufferAttribute(n, i).length() - 1) < 0.00001);
  v.fromBufferAttribute(p, i);
  assert.ok(v.y >= 0 && v.y < 3.302 && Math.hypot(v.x, v.z) <= 1.20001);
}
const fixtures = [0x27de68, 0xffc930, 0xff3a2a].map((x) => beaconLens(shared, new T.Color(x), new T.Color(x)));
const lamp = fixtures[0];
const ray = new T.Raycaster();
let intersections = 0,
  triangles = 0;
for (const { start, count } of ranges) {
  g.setDrawRange(start, count);
  assert.ok(count % 3 === 0 && count >= 240);
  for (let i = start; i < start + count; i += 3) {
    const t = [a, b, c];
    for (let j = 0; j < 3; j++) t[j].fromBufferAttribute(p, g.index.getX(i + j));
    assert.ok(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-16, 'degenerate ' + i);
    triangles++;
  }
  // Test every view side, including the socket where the two feeds enter.
  for (let i = 0; i < 96; i++)
    for (const [y, r, tol] of [
      [0.14, 1.1865, 0.031],
      [0.8, 1.05, 0.029],
      [1.38, 1.05, 0.029],
      [2.175, 1.05, 0.032],
      [2.65, Math.sqrt(1.05 ** 2 - 0.45 ** 2), 0.035],
    ]) {
      const u = (i * Math.PI) / 48;
      ray.set(a.set(4 * Math.sin(u), y, 4 * Math.cos(u)), b.set(-Math.sin(u), 0, -Math.cos(u)));
      const h = ray.intersectObject(lamp, false)[0];
      assert.ok(h && Math.abs(4 - h.distance - r) < tol, 'gap ' + [i, y, r, 4 - h?.distance]);
      assert.ok(h.face.normal.dot(ray.ray.direction) < 0);
      intersections++;
    }
}
const cam = new T.PerspectiveCamera(62, 16 / 9, 0.05, 5000);
atmo.uPxH.value = 540;
function check(mesh, radius, level) {
  mesh.scale.setScalar(1.2);
  mesh.updateMatrixWorld();
  cam.position.copy(g.boundingSphere.center).multiplyScalar(1.2);
  cam.position.z += (cam.projectionMatrix.elements[5] * 0.53 * 1.2 * atmo.uPxH.value) / radius;
  cam.updateMatrixWorld();
  mesh.onBeforeRender(null, null, cam);
  assert.deepEqual(g.drawRange, ranges[level]);
  mesh.onAfterRender();
  assert.deepEqual(g.drawRange, ranges[0]);
  mesh.onBeforeShadow();
  assert.deepEqual(g.drawRange, ranges[2]);
  mesh.onAfterShadow();
  assert.deepEqual(g.drawRange, ranges[0]);
}
for (let i = 0; i < 100; i++) {
  check(fixtures[1], 69, 0);
  check(fixtures[0], 2.2, 2);
  check(fixtures[2], 23, 1);
  check(fixtures[0], 7, 2);
  check(fixtures[1], 36, 0);
  check(fixtures[2], 37, 1);
  check(fixtures[1], 29, 1);
  check(fixtures[1], 7, 1);
  check(fixtures[0], 9, 1);
}
assert.ok(ranges[1].count < ranges[0].count * 0.25 && ranges[2].count < ranges[1].count * 0.5);
console.log(
  'PASS signal levels',
  ranges.map((x) => x.count / 3),
  { intersections, triangles, vertices: p.count }
);
