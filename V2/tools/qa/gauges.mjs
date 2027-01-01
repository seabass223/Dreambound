// Geometric clearance through a complete turn of either needle, measured
// against the actual Blender export, not a proxy for its axis or radius.
import * as T from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import assert from 'node:assert/strict';
import { convexDials } from '../../src/props/engraving.js';
import { GLTFLoader } from '../../src/render/gltf.js';
const source = await readFile('public/models/observatory.glb');
const { scene } = await new GLTFLoader().parseAsync(
  source.buffer.slice(source.byteOffset, source.byteOffset + source.length),
  ''
);
scene.updateMatrixWorld(true);
const rad = Math.PI / 180;
const panel = new T.Matrix4()
  .makeRotationY(-35 * rad)
  .multiply(new T.Matrix4().makeTranslation(0, 1.7, 2.35))
  .multiply(new T.Matrix4().makeRotationX(28 * rad));
const inv = panel.clone().invert();
const lenses = convexDials().applyMatrix4(inv),
  { index, attributes: attrs } = lenses;
const p = new T.Vector3(),
  q = new T.Vector3(),
  n = new T.Vector3(),
  a = new T.Vector3(),
  b = new T.Vector3();
assert.equal(index.count, 2160);
for (let i = 0; i < index.count; i += 3) {
  const j = index.getX(i),
    k = index.getX(i + 1),
    l = index.getX(i + 2);
  p.fromBufferAttribute(attrs.position, j);
  q.fromBufferAttribute(attrs.position, k);
  a.fromBufferAttribute(attrs.position, l);
  b.subVectors(q, p).cross(a.sub(p));
  assert.ok(b.y > 0 && b.lengthSq() > 1e-15);
  for (const id of [j, k, l]) {
    n.fromBufferAttribute(attrs.normal, id);
    assert.ok(Math.abs(n.length() - 1) < 0.00001 && n.dot(b) > 0 && n.y > 0);
    assert.equal(attrs.aPart.getX(id), 0);
  }
}
const pairs = [];
let switches = 0,
  faces = 0;
scene.traverse((o) => {
  if (!o.isMesh || o.userData.layer !== 'in') return;
  const m = inv.clone().multiply(o.matrixWorld);
  const { position: pos, normal } = o.geometry.attributes;
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(m);
    if (/^A(lt|z)Needle/.test(o.name)) {
      const anchor = new T.Vector3(o.name.startsWith('Alt') ? 0.38 : -0.38, 0, -0.02);
      pairs.push([p.clone().sub(anchor), anchor]);
    }
    if (o.material.name === 'obs_metal_black' && Math.abs(p.y - 0.0307) < 0.00025 && Math.abs(p.x) < 0.68) {
      n.fromBufferAttribute(normal, i).transformDirection(m);
      if (n.y > 0.999) faces++;
    }
    if (
      o.material.name === 'obs_steel' &&
      p.y > 0.057 &&
      p.y < 0.067 &&
      Math.abs(p.z - 0.13) < 0.011 &&
      Math.abs(p.x) < 0.22
    )
      switches++;
  }
});
assert.ok(pairs.length >= 32 && faces === 4 && switches >= 20);
const bvh = new MeshBVH(lenses, { indirect: true });
const ray = new T.Ray(new T.Vector3(), new T.Vector3(0, 1, 0));
let gap = Infinity,
  checked = 0;
for (const [v, anchor] of pairs) {
  for (let deg = 0; deg < 360; deg += 5) {
    ray.origin
      .copy(v)
      .applyAxisAngle(ray.direction, deg * rad)
      .add(anchor);
    const hit = bvh.raycastFirst(ray, T.DoubleSide);
    assert.ok(hit, 'missing glass at ' + ray.origin.toArray().join(','));
    gap = Math.min(gap, hit.distance);
    checked++;
  }
}
assert.ok(gap > 0.0035 && gap < 0.006);
const { data, info } = await sharp('public/pbr/console.webp')
  .removeAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
assert.equal(info.channels, 3);
assert.equal(info.width, 2016);
assert.equal(info.height, 708);
const sample = (x, y, k) => data[3 * (Math.floor((y + 238) * 1.5) * info.width + Math.floor((x + 672) * 1.5)) + k];
for (const b of [-1, 1]) {
  const x = 380 * b;
  assert.ok(sample(x + 111, -20, 1) > 48, 'dial contact');
  let ink = 0;
  for (let u = x - 85; u < x + 85; u++) for (let z = 121; z < 142; z++) ink += sample(u, z, 0) > 100;
  assert.ok(ink > 590 && ink < 2000, 'engraved label ' + ink);
}
for (let i = 0; i < 7; i++) assert.ok(sample(-270 + 90 * i + 21, -120, 1) > 170);
for (let i = 0; i < 4; i++) assert.ok(sample(-200 + 130 * i + 25, 130, 1) > 170);
console.log('PASS curved gauges, bearing clearance and engraved alignment', {
  glass: index.count / 3,
  axes: pairs.length,
  checked,
  gap,
});
