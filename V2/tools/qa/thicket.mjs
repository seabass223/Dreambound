import assert from 'node:assert/strict';
import { Vector3, Line3 } from 'three';
import sharp from 'sharp';
import { thicket } from '../../src/world/thicket.js';
import { spruce } from '../../src/world/canopy.js';

const { near, far, cane, joints, stems } = thicket();
const nearP = near.attributes.position,
  farP = far.attributes.position;
const A = new Vector3(),
  B = A.clone(),
  C = A.clone(),
  temp = A.clone();
const reading = (p, i, v) => v.fromBufferAttribute(p, i);
let rounded = 0,
  empty = 0,
  area = 0,
  check = 0;
const emit = (s) => s.index.count / 3;
function geometry(g) {
  const { position: p, normal: n } = g.attributes;
  for (const a of Object.values(g.attributes)) {
    assert(a.array.every(Number.isFinite));
    assert.equal(a.count, p.count);
  }
  for (let i = 0; i < n.count; i++) assert.ok(Math.abs(reading(n, i, A).length() - 1) < 1e-5);
  for (let i = 0; i < g.index.count; i += 3) {
    const at = (v, k) => reading(p, g.index.getX(i + k), v);
    at(A, 0);
    at(B, 1);
    at(C, 2);
    const w = B.sub(A).cross(C.sub(A)).length();
    assert(w > 1e-8);
    check++;
  }
  g.computeBoundingBox();
  g.computeBoundingSphere();
}
for (const g of [near, far, cane]) {
  geometry(g);
  const p = g.attributes.position;
  for (let k = 0; k < p.count; k++) {
    reading(p, k, A);
    assert(A.length() < 2.05);
    assert(A.y > -0.09);
    if (g !== cane) assert(A.y > 0.009);
  }
}
assert.equal(emit(near) + emit(cane), 284);
assert(emit(far) <= 40);
let i = 0,
  j = 0,
  placed = 0;
const u = near.attributes.uv;
const masks = new Map();
for (const { src, layer, minor } of joints) {
  // The middle of the stem in the actual texture is 1/2 of a sheet.
  const t0 = u.getX(i) * 2 - layer,
    t1 = u.getX(i + 1) * 2 - layer;
  reading(nearP, i, A);
  reading(nearP, i + 1, B);
  A.lerp(B, (0.5 - t0) / (t1 - t0));
  const err = A.distanceTo(src);
  assert(err < 2e-6);
  let nearest = Infinity;
  for (const path of stems)
    for (let k = 1; k < path.length; k++) {
      new Line3(path[k - 1], path[k]).closestPointToPoint(A, true, temp);
      nearest = Math.min(nearest, temp.distanceTo(A));
    }
  rounded = Math.max(rounded, nearest);
  assert(nearest < 2e-6);
  if (!minor) {
    reading(farP, j, B);
    reading(farP, j + 1, C);
    assert(B.lerp(C, 0.5).distanceTo(src) < 2e-6);
    placed++;
    j += 4;
  }
  const l = Array.from({ length: 3 }, (_, k) => [
    u.getX(i + k * 2) * 2 - layer,
    u.getX(i + k * 2 + 1) * 2 - layer,
  ]);
  masks.set('leaves/' + layer, l);
  i += 6;
}
assert.equal(j, farP.count);
assert.equal(i, nearP.count);
for (const low of [true, false]) {
  const orig = spruce(low, !low);
  const g = spruce(low, !low, true);
  geometry(g);
  assert.equal(emit(g), emit(orig));
  const { uv, position } = g.attributes;
  const stride = low ? 2 : 3;
  assert.deepEqual(position.array.slice(-36), orig.attributes.position.array.slice(-36));
  for (let i = 0; i < uv.count - 12; i += 2 * stride) {
    const layer = Math.floor(uv.getX(i) * 2);
    const bounds = [];
    for (let j = 0; j < 2; j++) {
      const k = i + j * stride;
      const l = uv.getX(k) * 2 - layer,
        r = uv.getX(k + stride - 1) * 2 - layer;
      bounds.push([l, r]);
      assert(l >= 0 && l < 0.5 && r <= 1 && r > 0.5);
      const centre = (g, v) => {
        const a = g.attributes.position;
        if (!low) return reading(a, k + 1, v);
        const u = g.attributes.uv;
        const t = (0.5 + layer - u.getX(k) * 2) / (2 * (u.getX(k + 1) - u.getX(k)));
        return reading(a, k, v).lerp(reading(a, k + 1, C), t);
      };
      centre(g, A);
      centre(orig, B);
      assert(A.distanceTo(B) < 1e-5);
    }
    masks.set('spruce/' + layer, bounds);
  }
}
let pixels = 0;
for (const [id, profile] of masks) {
  const [asset, layer] = id.split('/');
  const { data: t, info } = await sharp('public/pbr/' + asset + '.webp')
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const threshold = asset === 'leaves' ? 86 : 65;
  const n = info.height;
  assert.equal(info.width, n * 2);
  for (let y = 0; y < n; y++) {
    const s = ((profile.length - 1) * y) / (n - 1),
      k = Math.min(profile.length - 2, Math.floor(s));
    const value = (side) => n * (profile[k][side] * (1 - s + k) + profile[k + 1][side] * (s - k));
    const a = value(0),
      b = value(1);
    for (let x = 0; x < n; x++) {
      if (t[y * 2 * n + n * +layer + x] < threshold) continue;
      assert(x >= a && x + 1 <= b, id + ' lost visible leaf on row ' + y + ' at ' + x + ' (' + a + ',' + b + ')');
      pixels++;
    }
    area += n;
    empty += n - b + a;
  }
}
console.log('PASS joined shoots, unchanged bough anchors and intact leaf contours', {
  check,
  stems: stems.length,
  shoots: joints.length,
  placed,
  rounded,
  pixels,
  empty: empty / area,
});
