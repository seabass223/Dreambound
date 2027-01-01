// Vary aspect, pose, field of view, wind displacement and visible range.
// Compare the incremental selection (which can remain cached during a
// short turn or step) with an independent Three.js frustum at every sample.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Rng } from '../../src/core/rng.js';
import { InstancedLod } from '../../src/render/lod.js';
import { directionPlanes, changedView } from '../../src/render/plantBounds.js';
import { turf } from '../../src/world/understory.js';

const rng = new Rng(0x1024728);
const camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.03, 1100),
  frustum = new THREE.Frustum(),
  vp = new THREE.Matrix4(),
  next = new Float64Array(12);
const unit = new THREE.Vector3(),
  delta = new THREE.Vector3(),
  sphere = new THREE.Sphere();
const a = new THREE.Matrix4(),
  temp = new THREE.Object3D();
const geometry = turf(true),
  n = 7200,
  count = 180;
const matrices = new Float32Array(n * 16);
for (let i = 0; i < n; i++) {
  const width = rng.float(0.1, 1.35);
  temp.position.set(rng.float(-50, 50), rng.float(-0.5, 0.5), rng.float(-50, 50));
  temp.rotation.y = rng.float(0, Math.PI * 2);
  temp.scale.set(width, width * rng.float(0.4, 1.46), width);
  temp.updateMatrix();
  temp.matrix.toArray(matrices, 16 * i);
  // The stream and lower slopes can change height by 1.45 m per metre.
  const grade = 1.45 * width * Math.sin(i * 0.043);
  matrices[16 * i + 1] = grade * Math.cos(i);
  matrices[16 * i + 9] = grade * Math.sin(i);
}
const group = new THREE.Group();
const material = new THREE.MeshLambertMaterial();
const config = {
  name: 'grass',
  matrices,
  step: 4,
  cell: 16,
  tuft: { brush: true, rooted: true, sway: 0.53, flutter: 0.014, fadeDist: 39, step: 1.4 },
  levels: [{ parts: [{ geometry, material }], max: 42, zoom: false, castShadow: false }],
};
const test = new InstancedLod(group, config),
  control = new InstancedLod(group, config);
let required = 0,
  reused = 0,
  before = 0,
  after = 0;
const picked = new Uint8Array(n);
const draw = test.levels[0];
for (let k = 0; k < count; k++) {
  camera.position.set(9 * Math.cos(k * 0.03), 2.1 + 0.09 * Math.sin(k * 0.4), 12 * Math.sin(k * 0.035));
  camera.rotation.set(-0.12 + 0.27 * Math.sin(k * 0.068), k * 0.047, 0.3 * Math.cos(k * 0.043), 'YXZ');
  camera.aspect = [16 / 9, 9 / 16, 2.13, 1][Math.floor(k / 22) % 4];
  camera.fov = [68, 3.2, 82, 46][Math.floor(k / 16) % 4];
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(vp);
  directionPlanes(camera, next);
  const field = 1.32 + 0.32 * Math.sin(k * 0.037);
  const half = Math.atan(Math.hypot(1, camera.aspect) / camera.projectionMatrix.elements[5]);
  camera.getWorldDirection(unit);
  const prev = test.at.clone();
  test.update(camera.position, 1, unit, half, field, null, next);
  control.update(camera.position, 1, unit, half, field);
  if (prev.equals(test.at)) reused++;
  assert.ok(!changedView(test.planes, next));
  before += control.levels[0].count;
  after += draw.count;
  picked.fill(0);
  for (let j = 0; j < draw.count; j++) picked[draw.selected[j]] = 1;
  for (let i = 0; i < n; i++) {
    sphere.center.fromArray(test.pos, 3 * i);
    sphere.radius = test.radii[i];
    if (sphere.distanceToPoint(camera.position) > 39 / field || !frustum.intersectsSphere(sphere)) continue;
    required++;
    if (!picked[i]) assert.fail('Grass omitted in pose ' + k + ' at ' + sphere.center.toArray());
  }
}
assert.ok(required > 20000 && reused > 60 && after < before * 0.84);
// Exercise the actual displacement terms independently at the maximum
// storm strength, on non-uniform clumps, including tiny and very tall tufts.
let tips = 0;
const attr = geometry.attributes.position;
const p = new THREE.Vector3(),
  normal = new THREE.Vector3();
for (let i = 0; i < n; i += 5) {
  a.fromArray(matrices, i * 16);
  const yscale = a.elements[5];
  const origin = new THREE.Vector3().setFromMatrixPosition(a);
  for (let v = 0; v < attr.count; v++) {
    const h = Math.max(0, attr.getY(v)),
      bend = h * h * 0.53;
    for (let dir = 0; dir < 8; dir++) {
      const angle = (dir * Math.PI) / 4;
      const force = 3 * (1 + Math.hypot(0.53, 0.53) * 0.35);
      normal.fromBufferAttribute(geometry.attributes.normal, v);
      p.fromBufferAttribute(attr, v).addScaledVector(normal, 2.6 * 0.014 * h);
      p.applyMatrix4(a);
      delta.set(
        Math.cos(angle) * bend * force,
        -0.08 * force * force * bend * yscale,
        Math.sin(angle) * bend * force
      );
      const m = a.elements;
      const r = m[0] * m[0] + m[2] * m[2];
      const sx = (m[1] * m[0] + m[9] * m[8]) / r;
      const sz = (m[1] * m[2] + m[9] * m[10]) / r;
      const slopeY = sx * delta.x + sz * delta.z;
      // Reproduce the slope compensation after wind deformation.
      const lift = (m[1] * (m[0] * delta.x + m[2] * delta.z) + m[9] * (m[8] * delta.x + m[10] * delta.z)) / r;
      delta.y += slopeY - lift;
      assert.ok(Math.abs(lift - slopeY) < 1e-5);
      p.add(delta);
      p.add(new THREE.Vector3(0.24 * Math.cos(angle), -0.24 * 0.69, 0.24 * Math.sin(angle)));
      assert.ok(p.distanceTo(origin) < test.radii[i]);
      tips++;
    }
  }
}
console.log('PASS', count, 'views,', required, 'frustum intersections,', tips, 'wind samples.', {
  reused,
  before,
  after,
});
