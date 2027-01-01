import assert from 'node:assert/strict';
import sharp from 'sharp';
import { Vector3 } from 'three';
import { aspen, treeProxy, spruce, spruceStem } from '../../src/world/canopy.js';

const { data: mask, info } = await sharp('public/pbr/needles.webp')
  .extractChannel('alpha')
  .raw()
  .toBuffer({ resolveWithObject: true });
assert.equal(info.width, 1024);
assert.equal(info.height, 512);
function inspect(lo, mid) {
  const g = spruce(lo, mid);
  const { position: p, uv, normal } = g.attributes;
  const sheets = new Set();
  let area = 0,
    verts = 0,
    sprays = 0;
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  for (let i = 0; i < g.index.count; i += 3) {
    const j = g.index.getX(i),
      k = g.index.getX(i + 1),
      l = g.index.getX(i + 2);
    a.fromBufferAttribute(p, j);
    b.fromBufferAttribute(p, k);
    c.fromBufferAttribute(p, l);
    assert.ok(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-12);
  }
  const check = (rows, cols) => {
    const stride = cols + 1;
    const start = verts;
    const sheet = Math.floor(uv.getX(start) * 2);
    const extents = [];
    for (let j = 0; j <= rows; j++) {
      const l = verts,
        r = verts + cols;
      const left = uv.getX(l) * 2 - sheet,
        right = uv.getX(r) * 2 - sheet;
      assert.ok(left >= -1e-5 && right < 1.00001 && left < 0.5 && right > 0.5);
      assert.ok(left >= 0 && right <= 1);
      for (let u = l; u <= r; u++) {
        assert.ok(Math.abs(uv.getY(u) - (1 - j / rows)) < 1e-5);
        assert.ok(Math.abs(a.fromBufferAttribute(normal, u).length() - 1) < 1e-4);
      }
      extents.push([left, right]);
      verts += stride;
      if (j) area += ((right - left + (extents[j - 1][1] - extents[j - 1][0])) * 0.5) / rows;
    }
    sprays++;
    const key = sheet + ' ' + extents.toString();
    if (!sheets.has(key)) {
      sheets.add(key);
      let missed = 0;
      for (let y = 0; y < 512; y++) {
        const u = (y * rows) / 511,
          i = Math.min(rows - 1, Math.floor(u)),
          v = u - i;
        const left = extents[i][0] * (1 - v) + extents[i + 1][0] * v;
        const right = extents[i][1] * (1 - v) + extents[i + 1][1] * v;
        for (let x = 0; x < 512; x++) {
          const alpha = mask[y * 1024 + 512 * sheet + x];
          if (alpha >= 86 && (x / 512 < left || (x + 1) / 512 > right)) missed++;
        }
      }
      assert.equal(missed, 0, `cropped needles on ${key}`);
    }
    return start;
  };
  const count = lo ? 52 : mid ? 76 : 105;
  for (let i = 0; i < count; i++) {
    const base = check(mid || lo ? 1 : 2, lo ? 1 : 2);
    if (!mid && !lo && i < 54) {
      for (let j = 0; j < 2; j++) {
        const first = check(1, 1);
        const x = uv.getX(first),
          y = uv.getX(first + 1);
        const t = (Math.floor(2 * x) * 0.5 + 0.25 - x) / (y - x);
        const anchor = a.fromBufferAttribute(p, first).lerp(b.fromBufferAttribute(p, first + 1), t);
        let dist = Infinity;
        for (let k = 0; k < 2; k++) {
          const A = b.fromBufferAttribute(p, base + 1 + 3 * k),
            line = c.fromBufferAttribute(p, base + 4 + 3 * k).sub(A);
          const v = Math.max(0, Math.min(1, anchor.clone().sub(A).dot(line) / line.lengthSq()));
          dist = Math.min(dist, anchor.distanceTo(A.addScaledVector(line, v)));
        }
        assert.ok(dist < 0.00001, 'detached side shoot');
      }
    }
  }
  assert.equal(verts + 12, p.count);
  assert.ok(area < sprays * 0.9, 'empty texels should be removed');
  const label = lo ? 'distant' : mid ? 'middle' : 'near';
  console.log(
    label,
    'sprays',
    sprays,
    'empty coverage removed',
    Math.round((1 - area / sprays) * 1000) / 10 + '%',
    'triangles',
    g.index.count / 3
  );
  if (!mid && !lo) {
    const wood = spruceStem(g);
    for (let i = 0; i < wood.index.count; i += 3) {
      const p = wood.attributes.position;
      const x = wood.index.getX(i),
        y = wood.index.getX(i + 1),
        z = wood.index.getX(i + 2);
      a.fromBufferAttribute(p, x);
      b.fromBufferAttribute(p, y);
      c.fromBufferAttribute(p, z);
      assert.ok(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-12);
    }
    console.log('close wood triangles', wood.index.count / 3);
  }
}
inspect(false, false);
inspect(false, true);
inspect(true, false);
console.log('PASS needle silhouettes and side shoot attachments');

// The tip of every surviving stem must remain in place during a swap.
// The far tips are reconstructed from their edge UVs, without a centre vertex.
const clouds = [];
for (const [lo, mid] of [
  [false, false],
  [false, true],
  [true, false],
]) {
  const { position: p, uv } = spruce(lo, mid).attributes;
  const tips = [];
  for (let i = 0, j = 0; i < p.count - 12; j++) {
    if (lo) {
      const u = 2 * uv.getX(i + 2),
        v = 2 * uv.getX(i + 3);
      tips.push(
        new Vector3()
          .fromBufferAttribute(p, i + 2)
          .lerp(new Vector3().fromBufferAttribute(p, i + 3), (Math.floor(u) + 0.5 - u) / (v - u))
      );
      i += 4;
    } else if (mid) {
      tips.push(new Vector3().fromBufferAttribute(p, i + 4));
      i += 6;
    } else {
      tips.push(new Vector3().fromBufferAttribute(p, i + 7));
      i += j < 54 ? 17 : 9;
    }
  }
  if (clouds.length)
    for (const tip of tips)
      assert.ok(
        clouds.at(-1).some((v) => v.distanceTo(tip) < 1e-5),
        'displaced tip'
      );
  clouds.push(tips);
}
assert.deepEqual(
  clouds.map((c) => c.length),
  [105, 76, 52]
);
console.log('PASS concentric detail levels retain the same branch endpoints');

// Each sheet runs down from a different attachment point. Read the
// actual geometry to check that the cropped UVs include the visible mask.
async function coverage(asset, g, rows, stride, threshold, maxArea) {
  const { data, info } = await sharp('public/pbr/' + asset + '.webp')
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width / 2,
    h = info.height;
  const { uv } = g.attributes;
  const seen = new Set();
  for (let start = 0; start < uv.count; start += rows * stride) {
    const sheet = Math.floor(uv.getX(start) * 2);
    if (seen.has(sheet)) continue;
    seen.add(sheet);
    const points = [];
    for (let i = 0; i < rows; i++) {
      const j = start + i * stride;
      const l = uv.getX(j) * 2 - sheet,
        r = uv.getX(j + stride - 1) * 2 - sheet;
      assert.ok(l >= 0 && r <= 1 && l < 0.5 && r > 0.5);
      const t = 1 - uv.getY(j);
      points.push([t, l, r]);
    }
    const hull = points.sort((p, q) => p[0] - q[0]);
    let area = 0;
    for (let i = 1; i < hull.length; i++) {
      const [a, l, r] = hull[i - 1],
        [b, u, v] = hull[i];
      assert.ok(a < b);
      area += 0.5 * (r - l + v - u) * (b - a);
    }
    assert.ok(area < maxArea);
    let lost = 0;
    for (let y = 0; y < h; y++) {
      const t = (y + 0.5) / h;
      const j = hull.findIndex((v) => v[0] > t);
      const inside = j > 0;
      const [a, l, r] = inside ? hull[j - 1] : [0, 1, 0];
      const [b, u, v] = inside ? hull[j] : [1, 1, 0];
      const d = (t - a) / (b - a),
        x0 = (l + (u - l) * d) * w,
        x1 = (r + (v - r) * d) * w;
      for (let x = 0; x < w; x++) {
        if (data[(y * 2 + sheet) * w + x] >= threshold && (x < x0 || x + 1 > x1)) lost++;
      }
    }
    assert.equal(lost, 0, asset + ' mask cropped');
    console.log(asset, sheet, 'area removed', Math.round((1 - area) * 1000) / 10 + '%');
  }
  assert.equal(seen.size, 2);
}
const tree = { scaffold: [], clusters: [new Vector3(0, 4, 0), new Vector3(1, 4, 0)] };
await coverage('leaves', aspen(tree).foliage, 3, 2, 86, 0.85);
await coverage('pine-far', treeProxy(true), 2, 3, 53, 0.61);
await coverage('broadleaf-far', treeProxy(false), 4, 3, 53, 0.43);
console.log('PASS close broadleaf and both distant tree silhouettes');
