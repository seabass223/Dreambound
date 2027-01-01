// Test the proposed hidden lines against the source model. Exclude
// furniture, moving panels, glass and the dome from the occluder.
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import { viewThroughDrum } from '../../src/render/drumSight.js';
import { Rng } from '../../src/core/rng.js';
const data = await readFile('public/models/observatory.glb');
const { scene } = await new GLTFLoader().parseAsync(
  data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
  ''
);
scene.updateMatrixWorld(true);
const buffer = mergeGeometries(
  ['obs_plaster', 'obs_stone', 'obs_wood_floor'].map((key) => {
    const mesh = scene.getObjectByName(key);
    assert.ok(mesh?.geometry.index);
    const g = new T.BufferGeometry();
    g.setAttribute('position', mesh.geometry.attributes.position.clone());
    g.setIndex(mesh.geometry.index.clone());
    return g.applyMatrix4(mesh.matrixWorld);
  })
);
const wall = new MeshBVH(buffer);
let mask = viewThroughDrum();
const rng = new Rng(852952);
let concealed = 0,
  passed = 0,
  sampled = 0,
  clear = 0,
  visible = 0,
  bad = 0;
const point = new T.Vector3(),
  view = new T.Vector3(),
  sample = new T.Vector3();
const ray = new T.Ray();
const bounds = new T.Box3(),
  centre = new T.Vector3(),
  size = new T.Vector3();
function test(t) {
  ray.origin.copy(view);
  ray.direction.subVectors(t, view);
  const dist = ray.direction.length();
  ray.direction.multiplyScalar(1 / dist);
  sampled++;
  const hit = wall.raycastFirst(ray, T.FrontSide, 0.15, dist - 0.005);
  if (!hit) {
    clear++;
    if (!mask.accepts(bounds)) {
      if (bad < 3) {
        console.warn('Unprotected ray', view.toArray(), t.toArray());
      }
      bad++;
    }
  }
}
for (let i = 0; i < 16000; i++) {
  const r = rng.float(5.75, 65),
    a = rng.float(0, Math.PI * 2),
    y = rng.float(-38, 29);
  view.set(r * Math.sin(a), y, -r * Math.cos(a));
  mask.prepare(view);
  for (let j = 0; j < 10; j++) {
    const rad = rng.float(0, 5),
      k = rng.float(0, Math.PI * 2);
    centre.set(rad * Math.cos(k), rng.float(0.24, 3.6), rad * Math.sin(k));
    size.set(rng.float(0.02, 0.77), rng.float(0.04, 0.91), rng.float(0.03, 0.74));
    bounds.setFromCenterAndSize(centre, size);
    const pass = mask.accepts(bounds);
    if (pass) passed++;
    else concealed++;
    test(centre);
    if (pass) continue;
    for (let p = 0; p < 8; p++) {
      sample.set(
        p & 1 ? bounds.min.x : bounds.max.x,
        p & 2 ? bounds.min.y : bounds.max.y,
        p & 4 ? bounds.min.z : bounds.max.z
      );
      test(sample);
    }
  }
}
console.log('Drum wall', { sampled, clear, concealed, passed, bad });
assert.ok(bad === 0 && concealed > 12000 && clear > 100);
for (let a of [0, 70, 160, 200, 290]) {
  const nd = (a * Math.PI) / 180;
  for (let j = 0; j < 64; j++) {
    const s = rng.float(-1, 1) * (a ? 0.36 : 0.68);
    const near = a ? rng.float(2.45, 3.4) : rng.float(0.28, 2.5);
    const end = a ? rng.float(2.45, 3.4) : rng.float(0.28, 2.5);
    const dist = rng.float(5.8, 65);
    view.set(Math.sin(nd) * dist + Math.cos(nd) * s, near, -Math.cos(nd) * dist + Math.sin(nd) * s);
    point.set(Math.cos(nd) * s, end, Math.sin(nd) * s);
    mask.prepare(view);
    bounds.set(point, point);
    assert.ok(mask.accepts(bounds));
    visible++;
  }
}
console.log('PASS front door, four clerestories, open dome and steep paths', visible);

// Interior view. Rays are one-sided and start at the eye. Even
// the outer islands far below the floor use the exact authored wall.
mask = viewThroughDrum(true);
sampled = clear = bad = passed = concealed = 0;
for (let i = 0; i < 6000; i++) {
  const r = rng.float(0.02, 4.9),
    a = rng.float(0, Math.PI * 2);
  view.set(r * Math.sin(a), rng.float(0.58, 3.29), -r * Math.cos(a));
  mask.prepare(view);
  for (let j = 0; j < 15; j++) {
    const d = j < 4 ? rng.float(0.1, 18) : rng.float(12, 750),
      angle = rng.float(0, Math.PI * 2);
    centre.set(d * Math.sin(angle), j < 4 ? rng.float(-4, 4) : rng.float(-140, 35), -d * Math.cos(angle));
    size.setScalar(j < 4 ? rng.float(0.01, 0.18) : rng.float(0.02, 14));
    bounds.setFromCenterAndSize(centre, size);
    const pass = mask.accepts(bounds);
    if (pass) passed++;
    else concealed++;
    test(centre);
    if (!pass)
      for (let p = 0; p < 8; p++) {
        sample.set(
          p & 1 ? bounds.min.x : bounds.max.x,
          p & 2 ? bounds.min.y : bounds.max.y,
          p & 4 ? bounds.min.z : bounds.max.z
        );
        test(sample);
      }
  }
}
console.log('Exterior seen from the instrument room', { sampled, clear, passed, concealed, bad });
assert.ok(bad === 0 && concealed > 32000 && clear > 250);
const root = new T.Object3D(),
  camera = new T.PerspectiveCamera(65, 16 / 9, 0.125, 1500),
  frustum = new T.Frustum();
root.position.set(288, 40, 247);
root.rotation.y = 1.42;
root.updateMatrixWorld();
const clip = new T.Matrix4(),
  end = new T.Vector3(),
  origin = new T.Vector3();
let onAxis = 0;
for (const a of [0, 70, 160, 180, 200, 290]) {
  const theta = (a * Math.PI) / 180,
    nx = Math.sin(theta),
    nz = -Math.cos(theta);
  for (let k = 0; k < 100; k++) {
    const h = a === 0 ? rng.float(0.35, 2.48) : a === 180 ? rng.float(1.28, 1.42) : rng.float(2.47, 3.38);
    const w = rng.float(-1, 1) * (a === 0 ? 0.67 : a === 180 ? 0.08 : 0.35);
    origin.set(-w * nz, h, w * nx);
    end.set(nx, 0, nz).multiplyScalar(rng.float(5.7, 820)).add(origin).applyMatrix4(root.matrixWorld);
    camera.position.copy(origin).applyMatrix4(root.matrixWorld);
    camera.lookAt(end);
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    bounds.set(end, end);
    if (h < 0.56 || h > 3.36) continue;
    const testExterior = mask.forView(camera, root.matrixWorld, frustum);
    assert.ok(testExterior && testExterior(bounds));
    onAxis++;
  }
}
console.log('PASS all doors, clerestories and service hatch under rotation', onAxis);
