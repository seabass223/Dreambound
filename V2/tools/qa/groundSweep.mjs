// Compare candidate index group sizes using identical camera poses and
// frustum tests. The scene and mesh transforms come from the game.
import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';
const { ctx, imp, THREE } = await buildHeadless();
const { divide, select } = await imp('render/blocks.js');
const { scene, camera, stacks } = ctx;
scene.updateMatrixWorld(true);
const clip = new THREE.Matrix4();
const frustum = new THREE.Frustum();
const meshes = [];
scene.traverse((o) => {
  if (o.isMesh && (o.name === 'cap' || o.name === 'cliff')) {
    const g = o.geometry;
    g.computeBoundingSphere();
    g.computeBoundingBox();
    const sphere = g.boundingSphere.clone().applyMatrix4(o.matrixWorld);
    const box = g.boundingBox.clone().applyMatrix4(o.matrixWorld);
    console.log(
      o.name,
      +sphere.center.x.toFixed(1),
      g.index.count / 3,
      g.index.array.BYTES_PER_ELEMENT,
      g.drawRange
    );
    meshes.push({ o, g, sphere, box });
  }
});
const world = new THREE.Vector3();
const poses = [];
for (const s of Object.values(stacks)) {
  for (const offset of [0, 0.42, 0.8, 1.32]) {
    for (let k = 0; k < 14; k++) {
      const a = k * 2.3999632;
      const x = s.cx + Math.cos(a) * s.r * offset;
      const z = s.cz + Math.sin(a) * s.r * offset;
      const y = offset < 1 ? (s.heightAt(x, z) ?? s.top) + 1.7 : s.top + ((k % 3) - 1) * 12;
      for (let i = 0; i < 3; i++) {
        const az = a + Math.PI - 0.93 * i;
        camera.fov = i === 2 && k % 3 === 0 ? 4 : 68;
        camera.aspect = k % 4 === 1 ? 0.55 : 1.8;
        camera.position.set(x, y, z);
        camera.lookAt(x + Math.cos(az), y - Math.tan((k % 6) * 0.18 - 0.22), z + Math.sin(az));
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        poses.push(camera.clone());
      }
    }
  }
}
for (const type of ['cap', 'cliff']) {
  const batch = meshes.filter((m) => m.o.name === type);
  for (const size of [16, 24, 32, 48, 64, 96, 128]) {
    let tests = 0,
      base = 0,
      kept = 0,
      empty = 0,
      up = 0,
      draws = 0,
      sets = 0,
      maxGroup = 0;
    const entries = batch.map(({ o, g, sphere, box }) => {
      const { pieces, size: len, index } = divide(g, size);
      sets += pieces.length;
      return { o, g, sphere, box, pieces, select: select({ pieces, size: len, index }) };
    });
    const t = performance.now();
    for (const cam of poses) {
      frustum.setFromProjectionMatrix(clip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
      let groups = 0;
      for (const m of entries) {
        if (!frustum.intersectsSphere(m.sphere) || m.box.distanceToPoint(cam.position) > 95) continue;
        const { g } = m;
        const { count, upload } = m.select(cam, m.o.matrixWorld);
        base += g.index.count / 3;
        kept += count / 3;
        up += upload * g.index.array.BYTES_PER_ELEMENT;
        groups += m.pieces.length;
        if (count === 0) empty++;
        draws++;
      }
      maxGroup = Math.max(maxGroup, groups);
      tests += groups;
    }
    console.log(
      type,
      size,
      sets,
      draws,
      empty,
      (100 - (100 * kept) / base).toFixed(1) + '%',
      Math.round((base - kept) / poses.length) + ' tri',
      Math.round(up / poses.length) + ' bytes',
      Math.round(tests / poses.length) + ' avg',
      maxGroup + ' max',
      ((performance.now() - t) / poses.length).toFixed(3) + ' ms'
    );
  }
}
assert.equal(meshes.length, 10);
