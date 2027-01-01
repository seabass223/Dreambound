// Validate lazy stair and door bounds against a full recomputation at
// every animation step. The production objects own both mesh and LOD.
import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';
const { ctx, THREE, imp } = await buildHeadless();
const { scene, lod, camera, gatehouse: gate } = ctx;
const { prioritizeRooms } = await imp('render/interiors.js');
const order = prioritizeRooms(ctx);

scene.updateMatrixWorld(true);
const parts = lod.entries.filter((e) => e.name === 'gatehouse:stair' || e.name === 'gatehouse:doors');
assert.equal(parts.length, gate.sections + 1);
const sorted = new Map();
scene.traverse((o) => {
  if (o.isMesh) sorted.set(o, o.renderOrder);
});
const room = (position, id) => {
  order.update(position);
  assert.equal(order.active, id);
  let early = 0;
  for (const [obj, rank] of sorted) {
    if (obj.renderOrder === rank) continue;
    assert.equal(rank, 0);
    assert.equal(obj.renderOrder, -1);
    assert.ok(!obj.material.transparent && obj.material.depthWrite && obj.material.depthTest);
    early++;
  }
  assert.equal(early, order.sizes[id] || 0);
};
const from = new THREE.Vector3(4, 2, 2);
const dome = ctx.observatory.root.position.clone().add(new THREE.Vector3(0, 2, 1));
const { y } = ctx.mine.frame;
const [u, v] = ctx.mine.frame.toWorld(0, -5);
room(from, 0);
room(dome, 1);
room(new THREE.Vector3(u, y + 1, v), 2);
room(ctx.bunker.spawn.pos, 3);
room(gate.frame.sill, -1);
room(from, 0);
room(new THREE.Vector3(1, 20, 1), -1);
const bounds = lod.bounds.bind(lod);
let checks = 0,
  recomputed = 0,
  idle = 0;
const touched = new Map();
lod.bounds = (entry) => {
  if (parts.includes(entry)) {
    recomputed++;
    touched.set(entry, 1 + (touched.get(entry) || 0));
  }
  bounds(entry);
};
const expected = new THREE.Sphere();
const box = new THREE.Box3();
const cam = new THREE.Vector3();
const step = (rest = false) => {
  const n = recomputed;
  gate.update(1 / 30);
  camera.position.copy(gate.frame.sill).addScaledVector(gate.frame.out, 100 + Math.sin(checks * 0.0333) * 480);
  camera.position.y += 2;
  lod.update(true, 1 / 30);
  if (rest) {
    assert.equal(recomputed, n, 'static bounds should stay cached');
    idle++;
  }
  for (const e of parts) {
    e.target.updateWorldMatrix(true, true);
    box.setFromObject(e.target).getBoundingSphere(expected);
    assert.ok(e.sphere.equals(expected), e.name + ' stale at step ' + checks);
    const d = expected.center.distanceTo(camera.getWorldPosition(cam));
    const state =
      (d - expected.radius) * lod.scale >= e.out[1] ? 0 : (d + expected.radius) * lod.scale > e.out[0] ? 1 : 2;
    assert.equal(state, e.state, 'LOD state ' + checks + ' ' + e.name);
  }
  checks++;
};
gate.setState();
step();
for (let i = 0; i < 90; i++) step(true);
for (let i = 1; i <= 30; i++) {
  gate.setDoors(i / 30);
  step();
}
for (let i = 0; i < gate.sections; i++)
  for (let j = 1; j <= 6; j++) {
    gate.setExtended(i, j / 6);
    step();
  }
for (let i = 0; i < 90; i++) step(true);
for (let i = 0; i < gate.sections; i++) {
  gate.drop(i);
  step();
}
for (let i = 0; i < 420; i++) step();
for (let i = 0; i < 20; i++) step(true);
for (const opts of [{ doors: 1, extended: true }, { fallen: true }, { doors: 0, extended: false }]) {
  gate.setState(opts);
  step();
  step(true);
}
assert.ok(parts.every((e) => touched.get(e) > 12));
assert.ok(recomputed < checks * parts.length * 0.6);
console.log('PASS occupancy, room order and gate bounds', {
  checks,
  idle,
  parts: parts.length,
  recomputed,
  formerly: checks * parts.length,
});
