import { checkDistant } from './distant.mjs';
import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';

const { ctx, imp, THREE } = await buildHeadless();
checkDistant(ctx, THREE, (await imp('render/lod.js')).bakeFar);
const { shadowGeometry } = await imp('render/shadowGeometry.js');
const { atmo } = await imp('render/atmosphere.js');
ctx.scene.updateMatrixWorld(true);
const originals = new Map();
ctx.surface.traverse((m) => {
  if (m.geometry?.index) originals.set(m, m.geometry);
});
const stats = shadowGeometry(ctx.surface);
console.log(stats);
const { camera } = ctx;
let tested = 0,
  middle = 0;
for (const [m, original] of originals) {
  const geo = m.geometry;
  if (geo === original) continue;
  const count = original.index.count;
  const full = () => {
    assert.equal(geo.drawRange.count, count);
    assert.equal(geo.drawRange.start, 0);
  };
  const check = () => {
    assert.ok(geo.drawRange.start + geo.drawRange.count <= geo.index.count);
    assert.ok(geo.drawRange.count >= 3 && geo.drawRange.count % 3 === 0);
  };
  assert.ok(geo.index.array.BYTES_PER_ELEMENT <= original.index.array.BYTES_PER_ELEMENT);
  assert.equal(geo.index.array.BYTES_PER_ELEMENT, geo.attributes.position.count <= 65535 ? 2 : 4);
  for (let i = 0; i < count; i++) assert.equal(geo.index.array[i], original.index.array[i]);
  m.onBeforeShadow();
  check();
  assert.ok(geo.drawRange.count < count);
  m.onAfterShadow();
  full();
  tested++;
  if (m.onBeforeRender === THREE.Object3D.prototype.onBeforeRender) continue;
  const world = geo.boundingSphere.clone().applyMatrix4(m.matrixWorld);
  const view = (fov, dist) => {
    atmo.uPxH.value = 1080;
    camera.position.copy(world.center);
    camera.position.z += dist + world.radius;
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    m.onBeforeRender(null, null, camera);
    check();
    const reduced = geo.drawRange.count < count;
    m.onAfterRender();
    full();
    return reduced;
  };
  assert.ok(!view(68, 1));
  assert.ok(view(68, 80));
  assert.ok(!view(3.2, 80));
  middle++;
}
assert.ok(tested > 10 && middle > 0);
console.log('PASS', tested, 'shadow ranges and', middle, 'camera LOD ranges at 68° and telescope FOV');

// Check instance matrix and colour copies against the unculled source at
// different yaw, distances and zoom. Include off-camera updates between draws.
const { InstancedLod } = await imp('render/lod.js');
const xforms = [],
  colors = [];
for (let i = 0; i < 101; i++) {
  const a = i * 2.31,
    d = 1 + Math.sqrt(i) * 2;
  xforms.push(...new THREE.Matrix4().makeRotationY(a).setPosition(Math.cos(a) * d, 0, Math.sin(a) * d).elements);
  colors.push(i * 0.01, 0.37, 0.18);
}
for (const sort of [false, true]) {
  const src = new Float32Array(xforms),
    rgb = new Float32Array(colors);
  const mat = new THREE.MeshBasicMaterial(),
    geometry = new THREE.BoxGeometry();
  const parts = [
    { geometry, material: mat },
    { geometry, material: mat, colored: true },
  ];
  const set = new InstancedLod(new THREE.Group(), {
    name: 'trees:sample',
    matrices: src,
    colors: rgb,
    step: 1,
    cell: 5,
    sort,
    levels: [
      { max: 14, parts },
      { max: 43, parts, castShadow: true },
    ],
  });
  const eye = new THREE.Vector3(),
    forward = new THREE.Vector3();
  const mock = new Map();
  for (let i = 0; i < 45; i++) {
    eye.set(4 * Math.sin(i * 0.41), 0, 4 * Math.cos(i * 0.41));
    forward.set(Math.cos(i * 0.32), 0, Math.sin(i * 0.32));
    const zoom = i % 3 === 0 ? 0.07 : 1;
    if (i === 24) set.hideWhere((x, y, z) => x < 0 && z < 0);
    set.update(eye, zoom, forward, 0.62);
    for (const level of set.levels) {
      assert.equal(level.meshes[0].instanceMatrix, level.meshes[1].instanceMatrix);
      // Verify each pending GPU range also covers changes from a skipped frame.
      if (i % 7 === 1) continue;
      for (const [attr, base, width] of [
        [level.transforms, src, 16],
        [level.tints, rgb, 3],
      ]) {
        if (!mock.has(attr)) mock.set(attr, new Float32Array(attr.array.length));
        const gpu = mock.get(attr);
        for (const { start, count } of attr.updateRanges)
          gpu.set(attr.array.subarray(start, start + count), start);
        attr.clearUpdateRanges();
        for (let k = 0; k < level.count; k++) {
          const id = level.selected[k];
          assert.ok(!set.skip[id]);
          for (let j = 0; j < width; j++) assert.equal(gpu[k * width + j], base[id * width + j]);
        }
      }
    }
  }
}
console.log(
  'PASS shared vegetation buffers, hidden instances, sorted and unsorted selections, and pending dirty regions'
);

// The low-cost redwood casts exactly its distant geometry. It shares the
// attribute buffers, has a private draw range, and must never reach the
// colour pass. The telescope should bring the close silhouette back.
{
  const { scans } = await imp('render/scans.js');
  const { buildSequoia } = await imp('props/sequoia.js');
  const { LodSystem } = await imp('render/lod.js');
  const view = new THREE.PerspectiveCamera(68, 16 / 9, 0.05, 5000);
  const lod = new LodSystem(view);
  const surface = new THREE.Group();
  const ignore = () => {};
  scans.needles = new THREE.Texture();
  const {
    canopy: [near, far],
  } = buildSequoia(
    { surface, lod },
    {
      x: 0,
      y: 0,
      z: 0,
      doorDir: { x: 0.8, z: 0.6 },
      batcher: { add: ignore },
      collider: { addGeometry: ignore, addBox: ignore, addCylinder: ignore },
    }
  );
  const cast = near.getObjectByName('sequoia-shadow');
  const a = near.geometry,
    b = far.geometry,
    c = cast.geometry;
  assert.ok(!near.castShadow && cast.castShadow);
  assert.ok(c !== b && c.index === b.index);
  assert.ok(b.index.count <= a.index.count * 0.25);
  assert.equal(c.drawRange.count, 0);
  cast.onBeforeShadow();
  assert.equal(c.drawRange.count, b.index.count);
  cast.onAfterShadow();
  assert.equal(c.drawRange.count, 0);
  assert.equal(b.drawRange.count, Infinity);
  for (const [name, attribute] of Object.entries(b.attributes)) {
    assert.equal(c.attributes[name], attribute);
    assert.ok(attribute.array.every(Number.isFinite));
  }
  assert.ok(b.index.array.every((i) => i < b.attributes.position.count));
  // Compare silhouette support along horizontal, vertical and oblique
  // directions, including arbitrary rotations around the trunk.
  let error = 0;
  for (let i = 0; i < 64; i++) {
    const y = 1 - (i * 2) / 63;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const x = r * Math.cos(i * 2.39996),
      z = r * Math.sin(i * 2.39996);
    function reach(geo) {
      const v = geo.attributes.position.array;
      let f = -Infinity;
      for (let j = 0; j < v.length; j += 3) f = Math.max(f, x * v[j] + y * v[j + 1] + z * v[j + 2]);
      return f;
    }
    error = Math.max(error, Math.abs(reach(a) - reach(b)));
  }
  console.log('Redwood crown', { near: a.index.count / 3, shadow: c.index.count / 3, maxTipChange: error });
  assert.ok(error < 2);
  for (const [distance, fov, expected] of [
    [22, 68, [true, false]],
    [100, 68, [true, true]],
    [340, 68, [false, true]],
    [340, 3, [true, false]],
  ]) {
    view.fov = fov;
    view.updateProjectionMatrix();
    view.position.set(0, 31, distance);
    lod.update();
    assert.deepEqual([near.visible, far.visible], expected);
  }
  console.log('PASS redwood camera, transition, telescope and shared shadow geometry');
}

const { checkBlocks } = await import('./blocks.mjs');
await checkBlocks({ ctx, imp, THREE });

// Pick against the actual GLB handwheel cylinders, from the operator side
// and behind the steel cabinet. The cone assist must also obey the gate.
{
  const { Interactions } = await imp('core/interact.js');
  const { az, alt } = ctx.observatory.controls;
  const eye = new THREE.PerspectiveCamera(68, 16 / 9, 0.1, 100);
  const reach = new Interactions(eye);
  const wheel = [az, alt];
  for (const source of wheel) reach.add(source);
  const target = new THREE.Vector3(),
    box = new THREE.Box3();
  for (const [x, z, visible] of [
    [289, 248.25, false],
    [289.14, 250.62, true],
  ]) {
    eye.position.set(x, 42, z);
    for (const item of wheel) {
      box.setFromObject(item.meshes[0]).getCenter(target);
      eye.lookAt(target);
      eye.updateMatrixWorld();
      assert.equal(reach.pick()?.item.name, visible ? item.name : undefined);
      const intersect = reach.ray.intersectObjects(item.meshes, false);
      assert.ok(intersect.length > 0 && intersect[0].distance < item.range);
      const ray = reach.ray.intersectObjects;
      reach.ray.intersectObjects = () => [];
      assert.equal(reach.pick()?.item.name, visible ? item.name : undefined);
      reach.ray.intersectObjects = ray;
    }
  }
  console.log('PASS both sides of the observatory handwheels, direct and assisted picking');
}
// Exercise selection and independent flicker in the assembled scene.
{
  const active = [];
  ctx.scene.traverse((o) => {
    if (o.isPointLight) active.push(o);
  });
  const shared = active.find((o) => o.name === 'hearth / hub');
  assert.equal(active.length, 6);
  const hearth = ctx.house.hearthLight;
  const initial = hearth.intensity;
  for (const [zone, level] of [
    [false, 2.5],
    [false, 4.1],
    [true, 7],
    [false, 0],
    [true, 1],
  ]) {
    hearth.intensity = level;
    ctx.updateZoneLamp(zone);
    const ref = zone ? ctx.hubLight : hearth;
    assert.ok(shared.position.equals(ref.position) && shared.color.equals(ref.color));
    assert.equal(shared.intensity, zone ? 26 : level);
    assert.equal(shared.distance, zone ? 30 : 7);
    assert.equal(shared.decay, zone ? 1.6 : 2);
  }
  hearth.intensity = initial;
  ctx.updateZoneLamp(false);
  console.log('PASS six lights in the assembled scene with active fires, dark fires and elevator travel');
}
