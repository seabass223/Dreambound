// Measure actual contact along all nine roots in a tuft, on every
// island. Against the same seeds, compare projected and unprojected
// ribbon bases. Test both the creek and the higher slopes separately.
import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';
const { ctx, THREE, imp } = await buildHeadless({ renderGeometry: true });
const { meadow, stacks, lod } = ctx;
const grass = lod.instanced.find((x) => x.name === 'grass' && x.tuft);
assert.ok(grass?.levels.length === 1);
assert.ok(grass.n > 5000);
const g = grass.levels[0].parts[0].geometry;
const p = g.attributes.position;
const { coverMap } = await imp('world/groundCover.js');
const start = process.threadCpuUsage();
const { texture, frames } = coverMap(stacks, grass, ctx.forest, lod.instanced);
const cpu = process.threadCpuUsage(start);
const { data, width, height } = texture.image;
assert.equal(texture.format, THREE.RGFormat);
assert.equal(texture.generateMipmaps, true);
const regions = new Int16Array(width * height);
let sum = 0,
  hits = 0,
  worst = 1;
const rects = [];
for (const [name, { ox, oz, pitch, stack }] of Object.entries(frames)) {
  const { cx, cz, r } = stack;
  const index = rects.length + 1;
  const u = ox + cx * pitch,
    v = oz + cz * pitch,
    t = r * 1.135 * pitch;
  const left = Math.floor(u - t),
    right = Math.ceil(u + t),
    top = Math.floor(v - t),
    bottom = Math.ceil(v + t);
  assert.ok(left >= 0 && top >= 0 && right <= width && bottom <= height);
  let total = 0;
  for (let j = top; j < bottom; j++) {
    for (let i = left; i < right; i++) {
      const key = j * width + i;
      if (regions[key] !== 0) throw Error('Overlapping tiles ' + name);
      regions[key] = index;
      total += data[2 * key];
    }
  }
  assert.ok(total > 45000);
  rects.push([name, left, right, top, bottom, Math.round(total / 255)]);
}
let leaks = 0;
for (let k = 0; k < regions.length; k++) if (!regions[k] && data[2 * k]) leaks++;
assert.equal(leaks, 0);
console.log('Contact map', { cpu: cpu.user / 1000, bytes: data.byteLength, rects });
const totals = {};
let tested = 0,
  visible = 0,
  fits = 0;
const rows = Object.entries(stacks);
const point = new THREE.Vector3();
const m = new THREE.Matrix4();
const y0 = (i) =>
  i < meadow.items.length / 4
    ? meadow.items[4 * i + 1]
    : i < (meadow.items.length + meadow.fringe.length) / 4
      ? meadow.fringe[i * 4 - meadow.items.length + 1]
      : meadow.banks[i * 4 - meadow.items.length - meadow.fringe.length + 1];
for (let i = 0; i < grass.n; i++) {
  if (grass.skip[i]) continue;
  m.fromArray(grass.matrices, 16 * i);
  const a = m.elements;
  const [island, st] = rows.find(([, s]) => Math.hypot(a[12] - s.cx, a[14] - s.cz) < 1.2 * s.r);
  const bank = i >= grass.n - meadow.banks.length / 4;
  const key = bank ? 'bank' : island;
  const data = (totals[key] ??= {
    tufts: 0,
    base: 0,
    floatingBefore: 0,
    floatingAfter: 0,
    original: 0,
    error: 0,
    embedded: 0,
    narrowed: 0,
  });
  const s = Math.hypot(a[0], a[2]);
  if (s === 0) continue;
  if (bank) {
    assert.equal(island, 'rocks');
    assert.ok(Math.abs(y0(i) - st.heightAt(a[12], a[14])) < 0.00016);
    assert.equal(ctx.creek.immersed(a[12], y0(i), a[14]), 0);
    assert.ok(ctx.boulders.targets.every((t) => Math.hypot(t.x - a[12], t.z - a[14]) > 3.49));
  }
  const { window } = frames[island];
  const u = Math.floor(width * (window.x * a[12] + window.z)),
    v = Math.floor(height * (window.y * a[14] + window.w));
  const sample = texture.image.data[2 * (v * width + u)] / 255;
  sum += sample;
  hits++;
  worst = Math.min(worst, sample);
  data.tufts++;
  if (i < meadow.items.length / 4 && s < 0.99 * meadow.items[4 * i + 3]) data.narrowed++;
  assert.ok(Math.hypot(a[1], a[9]) <= 1.45001 * s);
  if (Math.abs(a[1]) + Math.abs(a[9]) > 0.0002) fits++;
  let rooted = false;
  for (let j = 0; j < p.count; j += 2) {
    point.fromBufferAttribute(p, j).applyMatrix4(m);
    const y = st.heightAt(point.x, point.z);
    if (y === null) continue;
    const orig = y0(i) - 0.03 + a[5] * p.getY(j);
    const old = orig - y,
      now = point.y - y;
    data.original += Math.abs(old + 0.03 - a[5] * p.getY(j));
    data.error += Math.abs(now + 0.03 - a[5] * p.getY(j));
    if (old > 0.002) data.floatingBefore++;
    if (now > 0.002) data.floatingAfter++;
    if (now < -0.02) rooted = true;
    data.base++;
    tested++;
    if (now > 0.002) visible++;
  }
  if (rooted) data.embedded++;
}
let before = 0,
  after = 0,
  tufts = 0;
for (const row of Object.values(totals)) {
  before += row.floatingBefore;
  after += row.floatingAfter;
  tufts += row.tufts;
  for (const k of ['original', 'error']) row[k] = Number(((1000 * row[k]) / row.base).toFixed(2));
}
console.table(totals);
console.log({ tested, visible, before, after, tufts, fits, bank: meadow.banks.length / 4 });
assert.ok(tested > 45000 && fits > 0.77 * tufts);
assert.ok(totals.bank.tufts >= 150);
assert.ok(after < 0.27 * before);
assert.equal(visible, 0);
console.log('Coverage', { hits, average: sum / hits, worst, leaks });
assert.ok(worst > 0.23 && sum / hits > 0.74);
assert.equal(after, 0);
console.log('PASS terrain fit on all islands');
