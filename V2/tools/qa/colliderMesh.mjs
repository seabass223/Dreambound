import assert from 'node:assert/strict';
import { Rng } from '../../src/core/rng.js';
import * as T from 'three';
import { colliderMesh } from '../../src/world/colliderMesh.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
const rng = new Rng(876442);
let corners = 0,
  distinct = 0,
  a = 0,
  b = 0;
for (const [n, repeats] of [
  [4, 1],
  [271, 3],
  [65535, 2],
  [65536, 2],
  [96257, 4],
  [198104, 2],
]) {
  const parts = [];
  for (let j = 0; j < repeats; j++) {
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      p[3 * i] = i % 3 === 0 ? Math.trunc(i / 3) + j * 0.00013 : -i * 0.0135;
      p[3 * i + 1] = i % 8 ? -2423.1 + rng.next() * 0.00045 : -0.0015;
      p[3 * i + 2] = i % 9 ? -0.0005 : Math.PI * j;
    }
    parts.push(new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(p, 3)));
  }
  const t = process.threadCpuUsage();
  const fast = colliderMesh(parts);
  const t2 = process.threadCpuUsage(t);
  const ref = mergeVertices(mergeGeometries(parts, false), 0.001);
  const t3 = process.threadCpuUsage(t);
  assert.deepEqual(fast.index.array, ref.index.array);
  assert.deepEqual(fast.attributes.position.array, ref.attributes.position.array);
  a += t2.user + t2.system;
  b += t3.user + t3.system - t2.user - t2.system;
  corners += n * repeats;
  distinct += fast.attributes.position.count;
}
console.log('PASS identical millimetre welds', { corners, distinct, before: b / 1000, now: a / 1000 });
