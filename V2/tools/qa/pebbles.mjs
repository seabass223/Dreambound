import * as THREE from 'three';
import assert from 'node:assert/strict';
import { makeRockGeometry } from '../../src/world/features.js';
import { stoneShadows } from '../../src/world/pebbleShadows.js';
import { InstancedLod } from '../../src/render/lod.js';
let largest = 0,
  triangles = 0;
for (let i = 0; i < 3; i++) {
  const g = makeRockGeometry(300 + i, 1);
  const original = Array.from(g.index.array);
  const parent = new THREE.Group();
  const args = {
    name: 'stones' + i,
    staticCasters: true,
    matrices: new Float32Array(new THREE.Matrix4().elements),
    levels: [
      { parts: [{ geometry: g, material: new THREE.MeshStandardMaterial() }], out: [45, 60], castShadow: true },
    ],
  };
  const small = new InstancedLod(parent, args);
  const large = new InstancedLod(parent, args);
  stoneShadows(small, i);
  const mesh = small.levels[0].meshes[0];
  const big = large.levels[0].meshes[0];
  const p = g.attributes.position;
  assert.deepEqual(Array.from(g.index.array.slice(0, 240)), original);
  const projector = new THREE.OrthographicCamera(-55, 55, 55, -55, 1, 400);
  for (const width of [4096, 1024, 4096, 2048, 4096, 2048, 1024]) {
    const target = { getRenderTarget: () => ({ width }) };
    const skip = width === 4096;
    for (const m of [big, mesh, big]) {
      const full = skip || m === big;
      m.onBeforeShadow(target, m, null, projector);
      assert.equal(g.drawRange.count, full ? 240 : 90);
      assert.equal(g.drawRange.start, full ? 0 : 240);
      m.onAfterShadow();
      assert.deepEqual(g.drawRange, { start: 0, count: 240 });
    }
  }
  const v = Array.from({ length: p.count }, (_, k) => new THREE.Vector3().fromBufferAttribute(p, k));
  const proxy = [];
  const edges = new Set();
  for (let k = 240; k < g.index.count; k += 3) {
    const [a, b, c] = g.index.array.subarray(k, k + 3);
    for (const [u, w] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      assert.ok(!edges.has(u + ':' + w));
      edges.add(u + ':' + w);
    }
    const t = new THREE.Triangle(v[a], v[b], v[c]);
    const n = t.getNormal(new THREE.Vector3());
    assert.ok(n.dot(t.a) > 0);
    proxy.push(t);
    triangles++;
  }
  for (const key of edges) assert.ok(edges.has(key.split(':').reverse().join(':')));
  // For a convex shell, furthest points are among the source vertices.
  // The Euclidean bound is conservative for any light direction.
  const d = new THREE.Vector3();
  const point = new THREE.Vector3();
  for (const x of v) {
    if (proxy.every((t) => t.getNormal(d).dot(point.subVectors(x, t.a)) <= 1e-7)) continue;
    const nearest = Math.min(...proxy.map((t) => t.closestPointToPoint(x, d).distanceTo(x)));
    largest = Math.max(largest, nearest * 0.26);
  }
}
assert.ok(largest < 110 / 2048, largest);
console.log('PASS pebble silhouette', { triangles, largest, texel: 110 / 2048 });
