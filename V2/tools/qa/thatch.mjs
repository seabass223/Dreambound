import assert from 'node:assert/strict';
import sharp from 'sharp';
import { turf } from '../../src/world/understory.js';
import * as THREE from 'three';

const g = turf(true);
const { uv, position, normal, color } = g.attributes;
assert.equal(g.index.count, 36);
assert.equal(position.count, 18);
const a = new THREE.Vector3(),
  b = a.clone(),
  c = a.clone();
let trimmed = 0,
  full = 0;
for (let i = 0; i < g.index.count; i += 3) {
  const [u, v, w] = g.index.array.slice(i, i + 3);
  const area =
    b
      .fromBufferAttribute(position, v)
      .sub(a.fromBufferAttribute(position, u))
      .cross(c.fromBufferAttribute(position, w).sub(a))
      .length() * 0.5;
  assert.ok(area > 0.069);
  const row = Math.floor(u / 6);
  for (const idx of [u, v, w]) {
    assert.equal(row, Math.floor(uv.getX(idx)));
    assert.ok(uv.getY(idx) > 0.001 && uv.getY(idx) < 0.98);
    assert.ok(normal.getY(idx) === 1 && color.getY(idx) > 0.49);
    assert.equal(Math.floor(idx / 6), row);
  }
  full +=
    Math.abs(
      (uv.getX(v) - uv.getX(u)) * (uv.getY(w) - uv.getY(u)) - (uv.getY(v) - uv.getY(u)) * (uv.getX(w) - uv.getX(u))
    ) / 2;
}
trimmed = 1 - full / 3;
assert.ok(trimmed > 0.19);
const bytes = await sharp('public/pbr/thatch.webp').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width, height } = bytes.info;
assert.equal(width, 768);
assert.equal(height, 1536);
let pixels = 0;
const tiers = [];
for (const size of [768, 384, 192, 96, 48, 24, 12]) {
  const factor = width / size;
  const layer = size >> 1;
  let cut = 0,
    edge = 0,
    weight = 0;
  const rows = [0, 0, 0, 0];
  for (let k = 0; k < 4; k++) {
    const base = layer * k;
    for (let y = 0; y < layer; y++)
      for (let x = 0; x < size; x++) {
        let coverage = 0;
        const v = 1 - (y + 0.5) / layer,
          u = (x + 0.5) / size;
        const shoulder = 0.956 - 0.327 * Math.abs((u - 0.5) / 0.496);
        const inside = u >= 0.004 && u <= 0.996 && v <= shoulder && v >= 0.006;
        for (let j = 0; j < factor; j++)
          for (let i = 0; i < factor; i++) {
            const off = 4 * (((y + base) * factor + j) * width + x * factor + i);
            coverage += bytes.data[off + 3];
          }
        const alpha = coverage / (factor * factor * 255);
        weight += alpha;
        if (alpha < 0.32) continue;
        if (!inside) cut++;
        if (x === 0 || y === 0 || x === size - 1 || y === layer - 1) edge++;
        rows[k]++;
        if (size === 768) pixels++;
      }
  }
  const area = size * layer,
    n = rows.reduce((a, b) => a + b, 0);
  assert.ok(
    rows.every((x) => x > area * 0.066 && x < area * 0.42),
    'grass coverage ' + size
  );
  if (size >= 96) assert.ok(edge === 0 && cut === 0, 'cut tips at mip ' + size);
  if (size >= 24) assert.equal(cut, 0);
  assert.ok(n / weight > 0.75 && n / weight < 1.91);
  tiers.push({ size, edge, cut, ...rows });
}
console.table(tiers);
console.log('PASS four grass varieties, fitted edges and seven mip levels', { pixels, trimmed });
