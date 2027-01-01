// Verify actual seating on the sculpt using an independent exact ray.
// This file runs outside the game and does not add any triangles at runtime.
import assert from 'node:assert/strict';
import { MeshBVH } from 'three-mesh-bvh';
import { cracks } from '../../src/world/wetWall.js';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from '../../src/render/gltf.js';
import * as T from 'three';
import { torSculpt } from '../../src/world/rockpiles.js';
const load = async (key) => {
  const b = readFileSync('public/models/' + key + '.glb');
  return await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '');
};
const { geos, frame } = torSculpt(await load('tor'), null);
const [g] = geos;

const mesh = g.clone().translate(frame.x, 0, frame.z);
const saved = mesh.index.array.slice();
const bvh = new MeshBVH(mesh, { indirect: true });
const { pts, covered } = cracks(mesh, frame);
assert.deepStrictEqual(saved, mesh.index.array);
assert.deepStrictEqual(cracks(mesh, frame), { pts, covered });
assert.ok(covered > 6500 && pts.length >= 56 && pts.length < 96);
const out = new T.Vector3(Math.cos(frame.spill), 0, Math.sin(frame.spill));
const ray = new T.Ray(new T.Vector3(), out.clone().negate());
let error = 0,
  minGap = Infinity,
  minimumSlope = Infinity;
for (const p of pts) {
  ray.origin.copy(p.hit).addScaledVector(out, 14);
  const around = bvh.raycastFirst(ray, T.DoubleSide);
  assert.ok(around, 'No rock under root');
  error = Math.max(error, around.point.distanceTo(p.hit));
  minimumSlope = Math.min(minimumSlope, around.face.normal.y);
  const pipe = 0.765 + 0.051 * Math.max(0, frame.yW - p.y);
  minGap = Math.min(minGap, Math.abs(p.x) - p.radius - pipe);
  assert.ok(p.rise > 0.048);
}
assert.ok(error < 0.0002, 'Worst root error ' + error + 'm');
assert.ok(minGap >= 0.29, 'Leaves enter the central flow');
console.log('PASS planted shelves', {
  covered,
  roots: pts.length,
  trailing: pts.filter((p) => p.vine).length,
  error,
  minGap,
  minimumSlope,
});
