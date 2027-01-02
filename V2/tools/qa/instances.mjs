// Exercise bounded grass buffers and the stone camera prefix at cell
// boundaries. Full caster sets and draw order must survive view changes.
import assert from 'node:assert/strict';
import * as T from 'three';
import { Rng } from '../../src/core/rng.js';
import { InstancedLod, LodSystem } from '../../src/render/lod.js';
import { directionPlanes } from '../../src/render/plantBounds.js';

const n = 4000,
  cell = 11,
  rng = new Rng(5396);
const matrix = new Float32Array(n * 16),
  color = new Float32Array(n * 3);
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(68, 16 / 9, 0.01, 1100),
  mirror = camera.clone();
const transform = new T.Object3D();
const islands = [
  [0, 0],
  [105, -319],
  [-300, 175],
  [285, 245],
  [-336, 278],
];
for (let i = 0; i < n; i++) {
  const [x, z] = islands[i % islands.length];
  transform.position.set(x + rng.float(-45, 45), rng.float(-2, 4), z + rng.float(-45, 45));
  if (i % 17 === 0)
    transform.position.set(
      cell * Math.round(transform.position.x / cell),
      0,
      cell * Math.round(transform.position.z / cell)
    );
  transform.rotation.y = rng.float(0, 6.28);
  transform.scale.setScalar(rng.float(0.06, 2.85));
  transform.updateMatrix();
  transform.matrix.toArray(matrix, 16 * i);
  color.set([rng.next(), rng.next(), rng.next()], 3 * i);
}
const geometry = new T.IcosahedronGeometry(1, 1);
geometry.translate(0.4, 0.1, 0);
const material = new T.MeshStandardMaterial();
const common = { matrices: matrix, colors: color, step: 4, cell };
const parts = [
  { geometry, material, colored: true },
  { geometry, material },
];
const lod = new LodSystem(camera);
const grass = lod.addInstanced(
  new InstancedLod(scene, {
    ...common,
    name: 'close',
    levels: [
      { parts, max: 13, zoom: false },
      { parts, max: 42, zoom: false },
      { parts, max: 16, zoom: false, shadowOnly: true, castShadow: true },
    ],
  })
);
const stone = lod.addInstanced(
  new InstancedLod(scene, {
    ...common,
    name: 'stones:qa',
    staticCasters: true,
    levels: [{ parts, out: [24, 44], castShadow: true }],
  })
);
const a = stone.levels[0];
assert.equal(a.transforms.count, n);
// Opening and lift preparation must find instances behind the camera
// even before the first gather. Include cell boundaries and hidden points.
const origin = new T.Vector3().fromArray(grass.pos);
assert.equal(grass.distanceWithin(origin, 0), 0);
grass.skip[0] = 1;
for (const eye of [origin, new T.Vector3(11, 3, -22), new T.Vector3(-300, -7, 176), new T.Vector3(0, -2400, 0)]) {
  let nearest = Infinity;
  const point = new T.Vector3();
  for (let i = 0; i < n; i++)
    if (!grass.skip[i]) nearest = Math.min(nearest, point.fromArray(grass.pos, i * 3).distanceTo(eye));
  for (const radius of [0, 14, 95])
    assert.equal(grass.distanceWithin(eye, radius), nearest <= radius ? nearest : Infinity);
}
grass.skip[0] = 0;
let saved = 0;
for (const l of grass.levels) {
  assert.equal(l.selected.length, l.transforms.count);
  assert.equal(l.tints.count, l.transforms.count);
  // The two closest islands overlap with a 42 m gather.
  assert.ok(l.transforms.count <= (2 * n) / islands.length);
  saved += n - l.transforms.count;
}
const cam = new T.Vector3(),
  frustum = new T.Frustum(),
  bound = new T.Sphere(),
  tmp = new T.Matrix4();
const forward = new T.Vector3();
const planes = new Float64Array(12);
let selected = 0,
  required = 0,
  rejected = 0,
  reused = 0,
  checked = 0;
const checkBuffers = (l, j) => {
  const i = l.selected[j];
  if (i >= n) throw Error('Overflow');
  if (l.transforms.array[16 * j + 12] !== matrix[16 * i + 12] || l.tints.array[3 * j + 2] !== color[3 * i + 2])
    throw Error('Stale transform');
  checked++;
};
const picked = new Uint8Array(n);
for (let q = 0; q < 500; q++) {
  const [x, z] = islands[Math.floor(q / 100)];
  const phi = q * 0.061;
  camera.position.set(x + 18 * Math.cos(phi), 1.7, z + 16 * Math.sin(phi));
  if (q % 19 === 0) camera.position.set(cell * Math.ceil(x / cell) - 19, 0, cell * Math.floor(z / cell) + 19);
  camera.rotation.set(0.3 * Math.sin(phi), 0.043 * q, 0.2 * Math.sin(0.12 * q), 'YXZ');
  camera.aspect = [16 / 9, 9 / 16, 1, 2.14][Math.floor(q / 23) % 4];
  camera.fov = [68, 82, 51, 3.2, 17][Math.floor(q / 31) % 5];
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  camera.getWorldDirection(forward);
  frustum.setFromProjectionMatrix(tmp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  directionPlanes(camera, planes);
  const scale = Math.tan((camera.fov * Math.PI) / 360) / Math.tan((68 * Math.PI) / 360);
  // No forward or side planes for the non-zoomable range controls.
  grass.update(camera.position, scale, undefined, undefined, 1);
  cam.copy(stone.at);
  stone.update(camera.position, scale, forward, 1, 1, null, planes);
  if (cam.equals(stone.at)) reused++;
  for (const l of [...grass.levels, a]) {
    const rock = l === a;
    const source = rock ? stone : grass;
    const limit = l.hi / (rock ? source.atScale : 1) + 6;
    assert.ok(l.count <= l.transforms.count);
    picked.fill(0);
    for (let k = 0; k < l.count; k++) {
      checkBuffers(l, k);
      const i = l.selected[k];
      if (picked[i]) throw Error('Duplicate');
      picked[i] = k < l.prefix ? 2 : 1;
    }
    for (let i = 0; i < n; i++) {
      const d2 =
        (source.pos[i * 3] - source.at.x) ** 2 +
        (source.pos[i * 3 + 1] - source.at.y) ** 2 +
        (source.pos[i * 3 + 2] - source.at.z) ** 2;
      if (!!picked[i] !== (d2 <= limit * limit && !source.skip[i])) throw Error('Gather mismatch');
      if (!rock || !picked[i]) continue;
      bound.copy(geometry.boundingSphere).applyMatrix4(tmp.fromArray(matrix, i * 16));
      if (frustum.intersectsSphere(bound)) {
        if (picked[i] !== 2) throw Error('Omitted rock');
        required++;
      }
    }
  }
  for (const mesh of a.meshes) {
    mesh.onBeforeRender(null, scene, camera);
    assert.equal(mesh.count, a.prefix);
    mesh.onAfterRender();
    assert.equal(mesh.count, a.count);
    mesh.onBeforeRender(null, scene, mirror);
    assert.equal(mesh.count, a.count);
    mesh.onAfterRender();
    mesh.onBeforeShadow();
    assert.equal(mesh.count, a.count);
    mesh.onAfterShadow();
    assert.equal(mesh.count, a.count);
  }
  if (q === 256) for (const il of [grass, stone]) il.hideWhere((x, y, z) => x + z < -11 && x + z > -65);
  rejected += a.count - a.prefix;
  selected += a.count;
}
console.log({ saved, checked, selected, rejected, required, reused });
assert.ok(reused > 100 && required > 15000 && rejected > selected * 0.27 && saved > 8000);
console.log('PASS bounded scatters, main view, shadow and reflection passes');
