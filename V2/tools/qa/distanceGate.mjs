import assert from 'node:assert/strict';
import * as T from 'three';
import { fadeVariant } from '../../src/render/lod.js';
import { distanceGate, fading } from '../../src/render/distanceGate.js';
import { Rng } from '../../src/core/rng.js';

const r = new Rng(1719),
  vector = () => new T.Vector3(r.float(-1, 1), r.float(-1, 1), r.float(-1, 1));
const cam = new T.PerspectiveCamera(),
  box = new T.Box3(),
  base = new T.MeshStandardMaterial(),
  m = new T.Matrix4();
const p = new T.Vector3(),
  size = p.clone(),
  q = new T.Quaternion(),
  rot = new T.Euler();
const prepare = distanceGate(),
  scale = { value: 1 };
const bands = [{ in: [150, 190] }, { out: [150, 190] }, { in: [12, 15], out: [42, 54] }];
const variants = bands.map((b) => fadeVariant(base, b, scale));
assert.ok(!fading(base));
assert.equal(prepare(null, cam, m), null);
let rejected = 0,
  admitted = 0,
  tested = 0;
for (let i = 0; i < 24000; i++) {
  const j = i % 3,
    b = bands[j],
    mat = variants[j],
    g = fading(mat);
  scale.value = [0.04, 0.16, 0.83, 1, 1.34][i % 5];
  const eye = vector().multiplyScalar(370);
  cam.position.copy(eye);
  cam.updateMatrixWorld();
  const near = (b.in?.[0] ?? 0) / scale.value,
    far = (b.out?.[1] ?? 1e7) / scale.value;
  const offset = vector()
    .normalize()
    .multiplyScalar((r.float(0.02, 1.88) * (b.in?.[0] ?? b.out[1])) / scale.value);
  const center = offset.add(eye);
  m.compose(center, q.setFromEuler(rot.set(r.next() * 6, r.next() * 6, r.next() * 6)), vector().multiplyScalar(2));
  box.setFromCenterAndSize(vector().multiplyScalar(2), size.copy(vector()).multiplyScalar(9));
  for (const k of ['x', 'y', 'z'])
    if (box.min[k] > box.max[k]) [box.min[k], box.max[k]] = [box.max[k], box.min[k]];
  const gate = prepare(g, cam, m);
  if (gate(box)) {
    admitted++;
    continue;
  }
  rejected++;
  for (let k = 0; k < 43; k++) {
    for (const [idx, a] of ['x', 'y', 'z'].entries()) {
      const v = k < 8 ? (k >> idx) & 1 : r.next();
      p[a] = (1 - v) * box.min[a] + v * box.max[a];
    }
    const d = p.applyMatrix4(m).distanceTo(eye);
    assert.ok(d < near || d > far);
    tested++;
  }
}
// Both endpoints are beyond the far boundary. The segment crosses the eye.
cam.position.set(0, 0, 0);
cam.updateMatrixWorld();
m.identity();
scale.value = 1;
box.set(new T.Vector3(-220, 0, 0), new T.Vector3(210, 0.001, 0.001));
assert.ok(prepare(fading(variants[1]), cam, m)(box));
assert.ok(rejected > 6000 && admitted > 6000);
console.log('PASS range tests', { rejected, admitted, tested });
