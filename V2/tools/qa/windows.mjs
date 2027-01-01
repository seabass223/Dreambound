// Project samples through each real cabin opening, including small camera
// motion before the next gather, and require that every sample survives.
import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';

const { ctx, THREE } = await buildHeadless();
const { camera, lod, house } = ctx;
const { Vector3 } = THREE;
const mask = lod.cabinSight,
  origin = house.root.position.clone();
origin.x += house.meta.houseDX;
origin.y += house.meta.floorY;
const u = new Vector3();
const v = new Vector3();
let rays = 0;
for (const [eye, ports] of [
  [
    [5, 1.7, 1],
    [
      [2.4, 0.55, 1.45],
      [6.25, 1.1, 2.9],
      [-4.25, 3.4, 5.3],
    ],
  ],
  [
    [3, 1.5, -1],
    [
      [2.4, -1.55, -0.7],
      [6.25, -3.3, -1.7],
      [4.25, 3.5, 4.7],
    ],
  ],
  [
    [0, 1.7, 1],
    [
      [2.4, 0.55, 1.45],
      [2.4, -1.55, -0.7],
      [-6.3, -4.25, 4.25],
      [4.25, -5.6, -3.4],
      [4.25, -1.95, -0.45],
      [4.25, 0.1, 1.9],
      [-4.25, -1.15, 0.15],
    ],
  ],
]) {
  u.set(...eye).add(origin);
  const p = mask(u);
  assert.ok(p);
  const testBox = p.project(u, null);
  const sample = new Vector3();
  const extent = new THREE.Box3();
  for (const [plane, a, b] of ports) {
    const alongX = Math.abs(plane) !== 4.25;
    // Heights from build_shell(), matched by the horizontal interval.
    const [bottom, top] = {
      '.55': [-0.05, 2.2],
      1.1: [2.6, 3.6],
      3.4: [0.75, 2.6],
      '-1.55': [-0.05, 2.2],
      '-3.3': [0.95, 2.35],
      3.5: [1.55, 2.55],
      '-4.25': [0, 6.3],
      '-5.6': [0.55, 2.65],
      '-1.95': [-0.05, 2.87],
      '.1': [0.85, 2.65],
      '-1.15': [1.15, 2.45],
    }[String(a).replace(/^0\./, '.')];
    for (const t of [0, 0.25, 0.5, 0.75, 1])
      for (const h of [bottom, (bottom + top) / 2, top]) {
        const m = a + (b - a) * t;
        for (let k = 0; k < 48; k++) {
          const ang = (k * Math.PI) / 24;
          const delta = new Vector3(Math.cos(ang), Math.sin(ang), Math.cos(2 * ang)).setLength(p.step);
          const portal = new Vector3(alongX ? plane : m, h, alongX ? m : -plane).add(origin);
          for (const d of [1.02, 3, 10, 100]) {
            v.copy(portal).sub(u).sub(delta).multiplyScalar(d).add(delta);
            assert.ok(p.contains(v.x, v.y, v.z, 0), [...eye, plane, m, h, k, d].join(','));
            sample.addVectors(u, v);
            extent.min.copy(sample).addScalar(-0.005);
            extent.max.copy(sample).addScalar(0.03);
            assert.ok(testBox(extent), 'lost window ' + [...eye, plane, m, h, k, d].join(','));
            rays++;
          }
        }
      }
  }
}
for (const point of [
  [2.4, 2, 1],
  [0, 1.5, -4.1],
  [1, 4, 2],
  [-20, 1.6, 0],
])
  assert.equal(mask(u.set(...point).add(origin)), null);

// Measure both the camera list and the independent caster list.
function census(at, angle, clip) {
  const counts = { visible: 0, casters: 0 };
  lod.cabinSight = clip ? mask : null;
  for (const a of lod.instanced) a.at.setScalar(1e6);
  camera.position.copy(at);
  camera.rotation.set(0, angle, 0);
  camera.fov = 68;
  camera.aspect = 16 / 9;
  camera.updateProjectionMatrix();
  lod.update();
  for (const il of lod.instanced)
    for (const l of il.levels) {
      if (l.castShadow) counts.casters += l.count;
      if (!l.shadowOnly)
        for (const m of l.meshes)
          counts.visible += (l.count * (m.geometry.index || m.geometry.attributes.position).count) / 3;
    }
  return counts;
}
let before = 0,
  after = 0;
const wake = house.wake.stand.clone();
wake.y += 1.6;
for (const at of [
  wake,
  house.wake.bed,
  origin.clone().add(new Vector3(3.1, 1.6, -2)),
  origin.clone().add(new Vector3(-1, 1.5, 0.4)),
]) {
  for (let i = 0; i < 12; i++) {
    const a = census(at, (i * Math.PI) / 6, false),
      b = census(at, (i * Math.PI) / 6, true);
    assert.equal(a.casters, b.casters);
    assert.ok(a.visible >= b.visible);
    before += a.visible;
    after += b.visible;
  }
}
console.log('PASS', rays, 'window samples, 48 camera angles. Instanced triangles', before, 'to', after);
assert.ok(after < before * 0.9);

// Use the game's real terrain and placements. The four lower outside
// corners on each root must remain buried, including after conversion
// to the Float32 transforms passed to the GPU.
{
  const { placeRoots, buttressRoots } = await import('../../src/world/canopy.js');
  const stacks = Object.values(ctx.stacks);
  const v = new THREE.Vector3();
  let trees = 0,
    planted = 0,
    shortened = 0,
    corners = 0;
  let cover = Infinity;
  const world = new THREE.Matrix4();
  for (const species of ['pine', 'broadleaf']) {
    const shape = buttressRoots(species === 'pine' ? 31 : 53);
    const p = shape.attributes.position;
    const stride = p.count / 6;
    for (const t of ctx.forest.items[species]) {
      trees++;
      const stack = stacks.find((s) => Math.hypot(t.x - s.cx, t.z - s.cz) < s.r);
      if (!stack) continue;
      const a = placeRoots(stack, t, shape);
      if (!a) continue;
      planted++;
      world.fromArray(new Float32Array(a));
      if (Math.hypot(a[0], a[2]) < 0.99 * t.scale * stack.normalAt(t.x, t.z).y) shortened++;
      for (let end = stride; end <= p.count; end += stride) {
        for (const offset of [12, 7, 6, 1]) {
          v.fromBufferAttribute(p, end - offset).applyMatrix4(world);
          const y = stack.heightAt(v.x, v.z);
          assert.ok(y !== null, 'root over the rim');
          cover = Math.min(cover, y - v.y);
          corners++;
        }
      }
    }
  }
  console.log('Root contacts', { trees, planted, shortened, corners, cover });
  assert.ok(cover > 0.034 && planted > 0.8 * trees);
}
