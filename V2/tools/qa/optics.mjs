// Validate the physical panel clearance, original rig bindings and packed HDR atlas.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import * as T from 'three';
import { GLTFLoader } from '../../src/render/gltf.js';
import { collectParts, createRig } from '../../src/render/rig.js';
import { roomAtlas } from '../../src/render/roomAtlas.js';
import { unpackModel } from '../../src/core/unpack.js';
import { packRadiance } from '../release/radiance.mjs';
import { consoleDetails, seatIndicators } from '../../src/props/instruments.js';
const clean = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const source = await readFile('public/models/observatory.glb');
const asset = await new GLTFLoader().parseAsync(clean(source), '');
const scene = asset.scene;
scene.updateMatrixWorld(true);
const { parts } = collectParts(scene, createRig());
const white = [3 / 2048, 3 / 2048];
const g = consoleDetails(parts, white);
const { position, normal, aPart, color, uv, uv1 } = g.attributes;
const ids = new Set();
for (const attr of [position, normal, aPart, color, uv, uv1]) {
  assert.equal(attr.count, position.count);
  assert.ok(attr.array.every(Number.isFinite));
}
const a = new T.Vector3(),
  b = new T.Vector3(),
  c = new T.Vector3(),
  n = new T.Vector3();
let triangles = 0;
for (let i = 0; i < g.index.count; i += 3) {
  const j = g.index.getX(i);
  const id = aPart.getX(j);
  ids.add(id);
  a.fromBufferAttribute(position, j);
  b.fromBufferAttribute(position, g.index.getX(i + 1));
  c.fromBufferAttribute(position, g.index.getX(i + 2));
  const face = b.sub(a).cross(c.sub(a));
  assert.ok(face.lengthSq() > 1e-14);
  for (let k = 0; k < 3; k++) {
    const v = g.index.getX(i + k);
    assert.equal(aPart.getX(v), id);
    n.fromBufferAttribute(normal, v);
    assert.ok(Math.abs(n.length() - 1) < 1e-5);
    assert.ok(face.dot(n) > 0, 'back-facing triangle on console trim');
    assert.equal(uv1.getX(v), white[0]);
    assert.equal(uv1.getY(v), white[1]);
    assert.ok(color.getW(v) > 0.3 && color.getW(v) <= 1);
  }
  triangles++;
}
assert.ok(triangles > 0 && triangles < 3800, 'trim budget: ' + triangles);
assert.deepEqual([...ids].map((i) => parts[i]?.name || 'fixed').sort(), [
  'AltGear2',
  'AltWheel',
  'AzGear2',
  'AzWheel',
  'fixed',
]);
// The back plate and louvres clear the original steel (.26m from
// centre) and stay within the existing .31m half depth collision.
const rear = [];
for (let i = 0; i < position.count; i++) {
  if (aPart.getX(i) !== 0) continue;
  a.fromBufferAttribute(position, i).applyAxisAngle(new T.Vector3(0, 1, 0), (35 * Math.PI) / 180);
  if (a.z >= 2.09) continue;
  assert.ok(Math.abs(a.x) < 0.66 && a.y > 0.89 && a.y < 1.63 && a.z > 2.04);
  rear.push(a.z);
}
assert.ok(rear.length > 500 && Math.max(...rear) < 2.0895);
const inverse = new T.Matrix4()
  .makeRotationY((-35 * Math.PI) / 180)
  .multiply(new T.Matrix4().makeTranslation(0, 1.7, 2.35))
  .multiply(new T.Matrix4().makeRotationX((28 * Math.PI) / 180))
  .invert();
const lamps = new Map();
let lifted = 0;
scene.traverse((m) => {
  if (m.material?.name !== 'obs_lamps' || m.userData.layer !== 'in') return;
  const x = m.geometry.clone().applyMatrix4(m.matrixWorld);
  const positions = x.attributes.position,
    orig = positions.clone(),
    uv = x.attributes.uv.clone();
  lifted += seatIndicators(x);
  assert.deepEqual(x.attributes.uv.array, uv.array);
  for (let i = 0; i < positions.count; i++) {
    const before = a.fromBufferAttribute(orig, i),
      after = b.fromBufferAttribute(positions, i);
    if (before.equals(after)) continue;
    assert.ok(Math.abs(before.distanceTo(after) - 0.03) < 1e-5);
    before.applyMatrix4(inverse);
    after.applyMatrix4(inverse);
    const key = Math.floor(uv.getX(i));
    if (!lamps.has(key)) lamps.set(key, new T.Box3());
    assert.ok(before.y < 0.019 && after.y > 0.035);
    lamps.get(key).expandByPoint(after);
  }
  assert.equal(seatIndicators(x), 0);
});
assert.equal(lamps.size, 7);
const centers = [...lamps.values()].map((box) => box.getCenter(new T.Vector3())).sort((a, b) => a.x - b.x);
for (let i = 0; i < 7; i++) assert.ok(centers[i].distanceTo(new T.Vector3(-0.27 + 0.09 * i, 0.042, -0.12)) < 1e-5);
console.log('PASS rotating gear trim and exposed bulbs', {
  lamps: lamps.size,
  lifted,
  triangles,
  riggedParts: ids.size - 1,
});

const atlas = await readFile('public/models/observatory.bin');
const packed = Buffer.concat([Buffer.from('IMW1'), gzipSync(atlas)]);
assert.equal(unpackModel(clean(atlas)), null);
const raw = await unpackModel(clean(packed));
assert.deepEqual(Buffer.from(raw), atlas);
assert.throws(() => roomAtlas(raw.slice(4)));
const t = roomAtlas(raw);
assert.equal(t.mapping, T.CubeUVReflectionMapping);
assert.equal(t.type, T.UnsignedInt5999Type);
assert.equal(t.format, T.RGBFormat);
assert.equal(t.colorSpace, T.LinearSRGBColorSpace);
assert.ok(!t.flipY && !t.generateMipmaps);
const { data, width, height } = t.image;
assert.equal(data.length, 336 * 256);
assert.equal(width * height, data.length);
function read(word, ch) {
  return ((word >>> (ch * 9)) & 511) * 2 ** ((word >>> 27) - 24);
}
let max = 0,
  total = 0;
for (const word of data)
  for (let channel = 0; channel < 3; channel++) {
    const v = read(word, channel);
    total += v;
    max = Math.max(max, v);
  }
const mean = total / (3 * data.length);
assert.ok(max > 1 && max < 64 && mean > 0.001 && mean < 1);
// End points of the mantissa, shared exponent and subnormal range.
const values = [0, 2 ** -24, 2 ** -19, 0.01, 0.125, 0.9985, 0.9995, 1, 1.4, 2.01, 13.25, 65000];
const words = Uint16Array.from(
  values.flatMap((v) => [v, v / 3, v / 5, 1]),
  T.DataUtils.toHalfFloat
);
const q = packRadiance(words);
for (let j = 0; j < values.length; j++) {
  const word = q.data.readUInt32LE(j * 4);
  const err = 2 ** ((word >>> 27) - 25);
  for (let ch = 0; ch < 3; ch++) {
    const expected = T.DataUtils.fromHalfFloat(words[j * 4 + ch]);
    assert.ok(Math.abs(read(word, ch) - expected) <= err);
  }
}
assert.throws(() => packRadiance(new Uint16Array(4)));
for (const bad of [0x7c00, 0x7e20, 0xbc00, 0x7bff])
  assert.throws(() => packRadiance(Uint16Array.of(0x3c00, bad, 0, 0)));
console.log('PASS surface radiance packing, decoding and range', {
  mean,
  max,
  bytes: raw.byteLength,
  compressed: packed.length,
});
