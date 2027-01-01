import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';

// Check the actual polar mesh, including its seam, from every island.
const world = await buildHeadless(),
  { ctx, THREE } = world;
const { cloudShelf, plateauShadows } = await world.imp('render/cloudShelf.js');
const { CLOUD_DECK_Y } = await world.imp('config.js');
const { scans } = await world.imp('render/scans.js');
const { dressRims } = await world.imp('world/rim.js');
scans.rock = {};
scans.leaves = new THREE.Texture();
dressRims(ctx);
const columns = ctx.lod.terrain.filter((item) => item.below);
assert.equal(columns.length, 5);
const instance = new THREE.Matrix4();
const { rimFrustum } = await world.imp('render/rimView.js');
const prepare = rimFrustum(),
  clip = new THREE.Frustum(),
  matrix = new THREE.Matrix4();
let evaluated = 0,
  submitted = 0,
  masked = 0,
  rimRays = 0;
for (const { mesh, rim, full, proxy } of columns) {
  assert.equal(rim.n, mesh.count);
  rim.original = mesh.instanceMatrix.array.slice();
  rim.tints = mesh.instanceColor.array.slice();
  const p = new THREE.Vector3();
  for (let k = 0; k < rim.n; k++) {
    mesh.getMatrixAt(k, instance);
    for (const g of [full, proxy]) {
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++)
        assert.ok(rim.boxes[k].containsPoint(p.fromBufferAttribute(pos, i).applyMatrix4(instance)));
    }
  }
}
let hidden = 0,
  rockRays = 0;
const shelf = cloudShelf();
const caps = plateauShadows(ctx.stacks);
const g = shelf.geometry,
  all = g.index.count;
const eye = new THREE.PerspectiveCamera(68, 16 / 9, 0.12, 14000);
const vert = g.attributes.position;
const samples = [
  [5.5, 2.3, 0.45, 0, 1, 0],
  [23, 2.3, 23, 0, 2, 0],
  [-95, 31, 85, 0, 0, 0],
  [-281, 9, 162, -300, 9, 175],
  [295, 53, 262, 285, 44, 245],
  [0, 1, 0, 4, 7, -1],
  [0, 30, 0, 0, -80, 0.01],
  [24, -74, 90, 18, -120, 109],
];
const triangles = [];
let i = 0;
for (const stack of Object.values(ctx.stacks)) {
  const { cx, cz } = stack;
  for (let k = 0; k < 24; k++) {
    const a = k * 1.1,
      r = stack.r * (k % 6) * 0.197;
    const x = cx + Math.cos(a) * r,
      z = cz + Math.sin(a) * r,
      y = (stack.heightAt(x, z) ?? stack.top) + 1.66;
    samples.push([x, y, z, x + Math.cos(a + 0.47), y + Math.sin(a) / 2, z + Math.sin(a + 0.47)]);
  }
}
// For vertices of rejected triangles inside the frustum at several possible
// elevations: every one must be blocked by the real cap. Bound the check by
// sampling every few dozen triangles. A separate check catches lost indices.
const frustum = new THREE.Frustum(),
  p = new THREE.Vector3(),
  q = new THREE.Vector3();
const ray = new THREE.Ray();
let cases = 0,
  min = Infinity,
  max = 0;
for (const [x, y, z, lx, ly, lz] of samples) {
  eye.position.set(x, y, z);
  eye.fov = i++ % 7 === 6 ? 3.2 : 68;
  eye.updateProjectionMatrix();
  eye.lookAt(lx, ly, lz);
  caps.update(eye.position);
  for (const { mesh, owner, full, proxy, below } of columns) {
    if (!caps.hides(below, owner)) continue;
    hidden++;
    // Both actual LODs. Test all vertices in the opening views, then
    // sample the rest over the yaw, height, radius and FOV sweep.
    for (let k = 0; k < mesh.count; k += i <= 4 ? 1 : 7) {
      mesh.getMatrixAt(k, instance);
      for (const g of [full, proxy]) {
        const a = g.attributes.position;
        for (let j = 0; j < a.count; j += i <= 4 ? 1 : 7) {
          p.fromBufferAttribute(a, j).applyMatrix4(instance);
          ray.set(eye.position, q.copy(p).sub(eye.position).normalize());
          assert.ok(
            Object.values(ctx.stacks).some((s) =>
              s.capBVH.raycastFirst(ray, THREE.DoubleSide, 0, eye.position.distanceTo(p))
            ),
            'visible pillar rejected ' + [i, owner.cfg.name, k, j]
          );
          rockRays++;
        }
      }
    }
  }
  eye.updateMatrixWorld();
  const expanded = prepare(eye);
  const lens = eye.projectionMatrix.clone();
  // Extreme jitter at the low resolution. Every plane retained by the
  // rasterizer must remain inside the buffered frustum.
  lens.elements[8] += (((i % 2) * 2 - 1) * 0.75) / 188;
  lens.elements[9] += (((i % 4 < 2) * 2 - 1) * 0.78) / 172;
  clip.setFromProjectionMatrix(matrix.multiplyMatrices(lens, eye.matrixWorldInverse));
  for (const { mesh, rim, full, proxy } of columns) {
    const { n, order, boxes } = rim;
    rim.update(expanded, caps);
    const version = mesh.instanceMatrix.version;
    assert.equal(new Set(order).size, n);
    evaluated += n;
    submitted += rim.count;
    masked += rim.masked;
    for (let k = 0; k < n; k++) {
      const src = order[k];
      for (let j = 0; j < 16; j++) assert.equal(mesh.instanceMatrix.array[k * 16 + j], rim.original[src * 16 + j]);
      for (let j = 0; j < 3; j++) assert.equal(mesh.instanceColor.array[k * 3 + j], rim.tints[src * 3 + j]);
      if (k < rim.count || !clip.intersectsBox(boxes[src])) continue;
      assert.ok(caps.hides(boxes[src]), 'column visible in jittered frustum');
      if ((k + i) % 7) continue;
      mesh.getMatrixAt(k, instance);
      for (const g of [full, proxy]) {
        const v = g.attributes.position;
        for (let j = 0; j < v.count; j += 8) {
          p.fromBufferAttribute(v, j).applyMatrix4(instance);
          ray.set(eye.position, q.copy(p).sub(eye.position).normalize());
          assert.ok(
            Object.values(ctx.stacks).some((s) =>
              s.capBVH.raycastFirst(ray, THREE.DoubleSide, 0, eye.position.distanceTo(p))
            )
          );
          rimRays++;
        }
      }
    }
    mesh.onBeforeRender(null, null, ctx.camera);
    assert.equal(mesh.count, rim.count);
    mesh.onAfterRender();
    mesh.onBeforeRender(null, null, eye);
    assert.equal(mesh.count, n);
    mesh.onAfterRender();
    rim.update(expanded, caps);
    assert.equal(mesh.instanceMatrix.version, version);
  }
  shelf.update(eye, caps);
  const count = g.drawRange.count;
  if (i <= 8) triangles.push(count / 3);
  min = Math.min(min, count / 3);
  max = Math.max(max, count / 3);
  const drawn = new Set(g.index.array.subarray(0, count));
  for (const id of drawn) assert.ok(id < vert.count);
  const version = g.index.version;
  shelf.update(eye, caps);
  assert.equal(version, g.index.version, 'stationary view should not upload more indices');
  frustum.setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse)
  );
  for (let j = i % 17; j < vert.count; j += 17) {
    if (drawn.has(j)) continue;
    p.fromBufferAttribute(vert, j);
    for (const h of [0, 31, 65, 90]) {
      p.y = CLOUD_DECK_Y + h;
      if (!frustum.containsPoint(p)) continue;
      ray.set(eye.position, q.copy(p).sub(eye.position).normalize());
      assert.ok(
        Object.values(ctx.stacks).some((s) =>
          s.capBVH.raycastFirst(ray, THREE.DoubleSide, 0, eye.position.distanceTo(p))
        ),
        'visible sample rejected ' + [i, j, h]
      );
      cases++;
    }
  }
}
assert.ok(cases > 1000);
assert.ok(rockRays > 50000);
console.log('PASS column envelopes', { hidden, rockRays });
assert.ok(triangles[0] < (all / 3) * 0.25);
assert.ok(max > (all / 3) * 0.45);
console.log('PASS cloud shelf', { views: samples.length, occluded: cases, full: all / 3, triangles, min, max });

console.log('PASS individual columns', { evaluated, submitted, masked, rimRays });
assert.ok(rimRays > 1000 && submitted < evaluated * 0.6);
