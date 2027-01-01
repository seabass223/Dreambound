// The camera never needs discarded proxy vertices. Verify both the
// actual island meshes and a synthetic surface with sentinel values.
import assert from 'node:assert/strict';
export function checkDistant(ctx, THREE, bakeFar) {
  const far = ctx.lod.entries.filter((e) => e.fin && ['far', 'obs_far'].includes(e.target.material?.name));
  assert.equal(far.length, 10);
  let memory = 0,
    faces = 0,
    corners = 0;
  const joints = new Set();
  for (const e of far) {
    const g = e.target.geometry;
    const { position, normal, color, aPart } = g.attributes;
    const n = position.count;
    const { index } = g;
    assert.ok(n > 0 && index.count % 3 === 0 && index.count > 0);
    assert.ok(g.boundingBox && g.boundingSphere);
    assert.equal(index.array.BYTES_PER_ELEMENT, n <= 65535 ? 2 : 4);
    memory += index.array.byteLength;
    faces += index.count / 3;
    for (const a of Object.values(g.attributes)) {
      assert.equal(a.count, n);
      memory += a.array.byteLength;
      for (const v of a.array) assert.ok(Number.isFinite(v));
    }
    const used = new Set();
    for (let i = 0; i < index.count; i++) {
      const j = index.array[i];
      assert.ok(j >= 0 && j < n);
      used.add(j);
      if (aPart) {
        assert.equal(aPart.getX(j), aPart.getX(index.array[i - (i % 3)]));
        joints.add(aPart.getX(j));
      }
    }
    console.log(e.name, n, 'vertices', used.size, 'in use', index.count / 3, 'triangles');
    assert.ok(position && normal && color);
    assert.equal(used.size, n);
  }
  assert.deepEqual(
    Array.from(joints).sort((a, b) => a - b),
    [0, 10, 11, 12, 13, 14, 16]
  );
  assert.ok(memory < 6050000);
  // A translated, rotated and mirrored submesh, one indexed and one
  // unindexed draw with traceable per-vertex colors. Validate
  // the remap from positions instead of assuming a particular order.
  const root = new THREE.Group();
  root.rotation.set(0.24, 0.2, 1.7);
  root.position.set(12, 17, -41);
  const sources = [];
  for (let k = 0; k < 2; k++) {
    const src = new THREE.PlaneGeometry(20, 20, 48, 48);
    src.computeBoundingBox();
    const mesh = new THREE.Mesh(
      k ? src.toNonIndexed() : src,
      new THREE.MeshStandardMaterial({ vertexColors: true })
    );
    const g = mesh.geometry;
    const p = g.attributes.position;
    const values = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      values[i * 3] = (p.getX(i) + 10) / 20;
      values[i * 3 + 1] = (p.getY(i) + 10) / 20;
      values[i * 3 + 2] = k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(values, 3));
    root.add(mesh);
    sources.push(mesh);
    mesh.position.z = 13 * k;
    mesh.rotation.z = (k * Math.PI) / 2;
    mesh.scale.x = k ? -1 : 1;
  }
  const g = bakeFar(sources, root);
  const { position: p, normal: n, color: c } = g.attributes;
  assert.ok(g.index.count < 3 * 48 * 48);
  for (let i = 0; i < g.index.count; i++) {
    const j = g.index.getX(i);
    const upper = c.getZ(j);
    assert.ok(Math.abs(p.getZ(j) - upper * 13) < 1e-6);
    const x = upper ? -p.getY(j) : p.getX(j);
    const y = upper ? -p.getX(j) : p.getY(j);
    assert.ok(Math.abs((x + 10) / 20 - c.getX(j)) < 1e-6);
    assert.ok(Math.abs((y + 10) / 20 - c.getY(j)) < 1e-6);
    assert.equal(n.getZ(j), 1);
    corners++;
  }
  console.log('PASS distant island geometry', { memory, faces, corners, joints: [...joints] });
}
