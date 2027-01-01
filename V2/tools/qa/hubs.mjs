import * as T from 'three';
import { NodeIO } from '@gltf-transform/core';
import assert from 'node:assert/strict';
import { hubMatrices, roseGeometry } from '../../src/props/hubs.js';
const g = roseGeometry();
const { position: p, normal: n } = g.attributes;
const a = new T.Vector3(),
  b = a.clone(),
  c = a.clone(),
  d = a.clone();
for (let i = 0; i < g.index.count; i += 3) {
  const j = g.index.getX(i);
  a.fromBufferAttribute(p, j);
  b.fromBufferAttribute(p, g.index.getX(i + 1)).sub(a);
  c.fromBufferAttribute(p, g.index.getX(i + 2)).sub(a);
  d.fromBufferAttribute(n, j);
  assert.ok(b.cross(c).normalize().dot(d) > 0.45, 'Reversed face or bad normal at triangle ' + i / 3);
  assert.ok(Math.abs(d.length() - 1) < 0.002);
}
assert.ok(g.boundingSphere.radius < 0.142);
const io = new NodeIO();
const mesh = (await io.read('public/models/cabin.glb'))
  .getRoot()
  .listMeshes()
  .find((m) => m.getName() === 'DB_dome_glass');
const src = new T.BufferAttribute(mesh.listPrimitives()[0].getAttribute('POSITION').getArray(), 3);
const origin = new T.Vector3(0, 0.15, 0);
const m = hubMatrices(src, origin);
assert.equal(m.length / 16, 378);
const M = new T.Matrix4(),
  points = [];
let near = Infinity;
for (let i = 0; i < m.length; i += 16) {
  M.fromArray(m, i);
  assert.ok(Math.abs(M.determinant() - 1) < 1e-6);
  a.setFromMatrixPosition(M).sub(origin);
  assert.ok(a.z > -9 || Math.abs(a.x) > 1.3 || a.y > 3.36);
  for (const t of points) near = Math.min(near, a.distanceTo(t));
  points.push(a.clone());
  a.y -= 2.4;
  assert.ok(Math.abs(a.length() - 14) < 1e-5);
  assert.ok(a.normalize().dot(d.setFromMatrixColumn(M, 1)) > 0.99999);
}
// The five-way joints at the original icosahedron vertices have the shortest struts.
assert.ok(near > 1.66 && near < 1.69);
console.log('PASS dome joints', { joints: m.length / 16, spacing: near, triangles: g.index.count / 3 });
