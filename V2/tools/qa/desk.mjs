// Check the added labels against the authored keyboard faces in the GLB.
// Coordinates below are in metres and use the original desk's local frame.
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import * as T from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { GLTFLoader } from '../../src/render/gltf.js';
import { deskKit, applyLogbook, mitres, ceramic } from '../../src/props/desk.js';
const source = await readFile('public/models/observatory.glb');
const { scene } = await new GLTFLoader().parseAsync(
  source.buffer.slice(source.byteOffset, source.byteOffset + source.length),
  ''
);
scene.updateMatrixWorld(true);
const authored = (name) => {
  const o = scene.getObjectByName('Interior_' + name + '@in');
  assert.ok(o, name);
  return o.geometry.clone().applyMatrix4(o.matrixWorld);
};
const paper = authored('poster'),
  painted = authored('painted');
const trim = authored('wood'),
  cup = authored('ceramic');
const topCount = mitres(painted),
  woodCount = mitres(trim, true),
  glazed = ceramic(cup);
console.log('Fitted desk', topCount, woodCount, glazed);
assert.ok(topCount >= 24 && woodCount >= 24 && glazed >= 28);
const orig = paper.attributes.uv.array.slice();
const n = applyLogbook([paper]);
assert.equal(n, 12);
const all = new Set();
for (let i = 0; i < paper.attributes.uv.count; i++) {
  const { uv } = paper.attributes;
  const u = uv.getX(i),
    v = uv.getY(i);
  if (u > 2) {
    assert.ok(u >= 2.67 && u <= 2.83);
    all.add(Math.floor((v * 1024) / 307));
  } else assert.ok(u === orig[i * 2] && v === orig[i * 2 + 1]);
}
assert.equal(all.size, 3);
const kit = deskKit([3 / 2048, 3 / 2048]),
  position = new T.Vector3(),
  dir = new T.Vector3();
const map = await sharp('public/pbr/survey.webp').metadata();
assert.equal(map.width, 1536);
assert.equal(map.height, 1024);
let triangles = 0;
for (const g of [kit.paint, kit.metal, kit.print]) {
  const { position: p, uv: a, color: c, normal: normal } = g.attributes;
  assert.equal(c.array.constructor, Uint16Array);
  assert.ok(c.normalized && c.itemSize === 4);
  for (const x of Object.values(g.attributes)) {
    assert.equal(x.count, p.count);
    for (const v of x.array) if (!Number.isFinite(v)) throw Error('nonfinite vertex');
  }
  for (const x of g.index.array) if (x >= p.count) throw Error('bad corner');
  for (let i = 0; i < p.count; i++) {
    const r = position.fromBufferAttribute(p, i);
    assert.ok(Math.hypot(r.x, r.z) < 5.157);
    assert.ok(r.y > 1.02 && r.y < 2.82);
    assert.ok(Math.abs(dir.fromBufferAttribute(normal, i).length() - 1) < 0.0001);
    if (g === kit.print) {
      assert.ok(a.getX(i) > 2 && a.getX(i) < 3);
      assert.ok(a.getY(i) > 0 && a.getY(i) < 1);
    }
  }
  triangles += g.index.count / 3;
}
assert.ok(triangles < 8450);
const paintedTree = new MeshBVH(painted, { indirect: true });
const ray = new T.Ray();
let lo = Infinity,
  hi = 0,
  samples = 0;
const under = kit.print.attributes;
for (const key of kit.keys) {
  const a = key.clone().invert();
  for (let i = 0; i < under.position.count; i++) {
    position.fromBufferAttribute(under.position, i).applyMatrix4(a);
    if (Math.abs(position.y - 0.03255) > 0.000001 || Math.abs(position.x) > 0.26 || Math.abs(position.z) > 0.11)
      continue;
    ray.origin.fromBufferAttribute(under.position, i);
    ray.direction.fromBufferAttribute(under.normal, i).negate();
    const hit = paintedTree.raycastFirst(ray, T.DoubleSide);
    assert.ok(hit);
    lo = Math.min(lo, hit.distance);
    hi = Math.max(hi, hit.distance);
    samples++;
  }
}
assert.equal(samples, 576);
assert.ok(lo > 0.0002 && hi < 0.0011, JSON.stringify({ lo, hi }));
const bvh = new MeshBVH(kit.print, { indirect: true });
const casing = new MeshBVH(kit.paint, { indirect: true });
const brass = new MeshBVH(kit.metal, { indirect: true });
let visible = 0;
for (const screen of kit.panels) {
  for (let j = 0; j < 19; j++)
    for (let k = 0; k < 29; k++) {
      const u = 0.349 * (k / 28 - 0.5),
        v = 0.016 + 0.255 * (j / 18 - 0.5);
      for (const a of [-0.22, 0, 0.22]) {
        ray.origin.set(u, v, 0.18).applyMatrix4(screen);
        ray.direction.set(a, 0, 1).transformDirection(screen);
        for (const item of [bvh, casing, brass]) assert.ok(!item.raycastFirst(ray, T.DoubleSide, 0, 0.38));
        visible++;
      }
    }
}
console.log('PASS desk print, keys and clear CRTs', { n, samples, lo, hi, triangles, visible });
