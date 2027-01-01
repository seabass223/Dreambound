// The close texture must fit the folded, tightly cropped branch outline.
// Compare every opaque texel and verify that every new shoot starts on
// the actual central spine. Also check the unchanged source lower LOD.
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { Vector3 } from 'three';
import { spruce } from '../../src/world/canopy.js';
import { spruceTips } from '../../src/world/spruceTips.js';
const { data, info } = await sharp('public/pbr/spruce.webp')
  .extractChannel(3)
  .raw()
  .toBuffer({ resolveWithObject: true });
const N = info.height;
assert.equal(info.width, N * 2);
const src = spruce(false),
  before = src.attributes.position.array.slice();
const g = spruceTips(src);
assert.deepEqual(src.attributes.position.array, before);
const { position: p, normal: n, color: c, uv } = g.attributes;
const origin = new Vector3(),
  A = origin.clone(),
  B = origin.clone(),
  C = origin.clone(),
  D = origin.clone();
for (const a of [n, c, p, uv]) {
  assert.equal(a.count, p.count);
  assert.ok(a.array.every(Number.isFinite));
}
for (let i = 0; i < p.count; i++) {
  const a = A.fromBufferAttribute(n, i).length();
  assert.ok(Math.abs(1 - a) < 0.001);
  assert.ok(g.boundingSphere.distanceToPoint(B.fromBufferAttribute(p, i)) < 0.00001);
  assert.ok(B.distanceTo(origin) < 13.25);
}
for (let i = 0; i < g.index.count; i += 3) {
  A.fromBufferAttribute(p, g.index.getX(i));
  B.fromBufferAttribute(p, g.index.getX(i + 1));
  C.fromBufferAttribute(p, g.index.getX(i + 2));
  assert.ok(B.sub(A).cross(C.sub(A)).lengthSq() > 1e-12);
}
function attached(base, tip) {
  let d = 1e4;
  for (const k of [1, 4]) {
    A.fromBufferAttribute(p, base + k);
    B.fromBufferAttribute(p, base + k + 3).sub(A);
    const t = Math.min(1, Math.max(0, D.subVectors(tip, A).dot(B) / B.lengthSq()));
    d = Math.min(d, A.addScaledVector(B, t).distanceTo(tip));
  }
  assert.ok(d < 1e-5, 'detached by ' + d);
}
let count = 0,
  verts = 0,
  texels = 0,
  empty = 0;
const masks = new Set();
function support(layer, rows, cols) {
  const first = verts;
  const sides = [];
  for (let j = 0; j <= rows; j++) {
    const k = first + j * (cols + 1);
    const left = uv.getX(k) * 2 - layer,
      right = uv.getX(k + cols) * 2 - layer;
    assert.ok(left >= -0.0001 && left < 0.5 && right > 0.5 && right <= 1.0001);
    assert.ok(Math.abs(uv.getY(k) + j / rows - 1) < 1e-6);
    sides.push([left, right]);
    if (j) empty += (1 - 0.5 * (right - left + sides[j - 1][1] - sides[j - 1][0])) / rows;
  }
  const key = layer + ':' + JSON.stringify(sides);
  if (!masks.has(key)) {
    let lost = 0;
    for (let i = 0; i < N; i++) {
      const t = (i * rows) / (N - 1),
        k = Math.min(Math.floor(t), rows - 1);
      const a = sides[k],
        b = sides[k + 1];
      const l = a[0] + (b[0] - a[0]) * (t - k),
        r = a[1] + (b[1] - a[1]) * (t - k);
      for (let j = 0; j < N; j++) {
        if (data[(2 * i + layer) * N + j] < 66) continue;
        texels++;
        if ((j - 0.8) / N < l || (j + 1.8) / N > r) lost++;
      }
    }
    assert.equal(lost, 0, 'cut area ' + key + ' ' + lost);
    masks.add(key);
  }
  count++;
  verts += (rows + 1) * (cols + 1);
  return first;
}
for (let i = 0; i < 105; i++) {
  const base = support(i % 2, 2, 2);
  if (i >= 54) continue;
  for (let j = 0; j < 2; j++) {
    const first = support((i + j) % 2, 1, 1);
    const left = uv.getX(first),
      right = uv.getX(first + 1);
    const frac = (0.25 + 0.5 * ((i + j) % 2) - left) / (right - left);
    const pos = origin.fromBufferAttribute(p, first).lerp(A.fromBufferAttribute(p, first + 1), frac);
    attached(base, pos);
  }
}
verts += 12;
for (let i = 0; i < 54; i++)
  for (let j = 0; j < 4; j++) {
    const first = support(j % 2, 1, 2);
    const pos = origin.fromBufferAttribute(p, first + 1);
    attached(i * 17, pos);
  }
assert.equal(verts, p.count);
assert.equal(count, 429);
assert.equal(g.index.count / 3, 1926);
assert.ok(empty / count > 0.19);
console.log(
  'PASS',
  count,
  'sprays',
  masks.size,
  'masks',
  texels,
  'opaque samples',
  (100 * empty) / count,
  'percent area avoided'
);
