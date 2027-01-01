import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';
const { ctx, rec, THREE: T, imp } = await buildHeadless();
const { buildCliffPath } = await imp('world/cliffPath.js');
const { ledgePlants } = await imp('world/ledgePlants.js');
const { scans } = await imp('render/scans.js');
const { Batcher } = await imp('world/builders.js');
const stack = ctx.stacks.dome;
const { samples, geometry } = rec.calls.find((e) => e.name === 'buildCliffPath' && e.info.stack === 'dome').info;
const shelf = buildCliffPath(stack, samples, new Batcher(), null, { seed: 7 });
assert.deepEqual(geometry.attributes.position.array, shelf.top.attributes.position.array);
const P = shelf.side.attributes.position,
  U = shelf.side.attributes.uv;
const p = new T.Vector3(),
  o = p.clone(),
  m = new T.Matrix4();
for (let i = 1; i < P.count; i++)
  if (i % 6) {
    const edge = p.fromBufferAttribute(P, i).distanceTo(o.fromBufferAttribute(P, i - 1));
    assert(Math.abs(edge + 1.8 * (U.getY(i) - U.getY(i - 1))) < 0.00001);
  }
scans.fern = new T.Texture();
for (const owner of ['dome', 'tower']) {
  const walk = ctx.stacks[owner].group.children.filter((o) => o.material?.name === 'path');
  assert(walk.length > 0);
  for (const mesh of walk) {
    const { color, position } = mesh.geometry.attributes;
    let interior = 0,
      sky = 0,
      transition = 0;
    for (let i = 0; i < color.count; i++) {
      const v = color.getZ(i);
      assert(v >= 0 && v <= 1);
      if (v === 0) interior++;
      else if (v === 1) sky++;
      else transition++;
      assert(1.11 * color.getX(i) > 0.11 * color.getY(i));
    }
    assert(interior > 0 && sky > 0 && transition > 0);
    console.log(owner, { interior, sky, transition });
  }
}
const groups = [];
ledgePlants(
  { surface: new T.Group(), lod: { addInstanced: (i) => groups.push(i) } },
  stack,
  samples,
  shelf,
  -Math.PI / 2
);
const path = shelf.top.attributes.position;
const grid = [];
for (let i = 0; i < samples.length - 1; i++)
  for (let j = 0; j < 20; j++) {
    const f = j / 20;
    const low = p
      .fromBufferAttribute(path, i * 5 + 2)
      .lerp(o.fromBufferAttribute(path, i * 5 + 3), 0.42)
      .clone();
    const high = p
      .fromBufferAttribute(path, (i + 1) * 5 + 2)
      .lerp(o.fromBufferAttribute(path, (i + 1) * 5 + 3), 0.42)
      .clone();
    grid.push(low.lerp(high, f));
  }
const results = {};
for (const il of groups) {
  const name = il.name.slice(12);
  let checked = 0,
    minClear = 99,
    maxR = 0;
  const tris = il.levels.map((l) => l.meshes[0].geometry.index.count / 3);
  for (let i = 0; i < il.n; i++) {
    m.fromArray(il.matrices, i * 16);
    o.setFromMatrixPosition(m);
    const near = grid.filter((b) => Math.abs(b.x - o.x) < 3.2 && Math.abs(b.z - o.z) < 3.2);
    for (const level of il.levels) {
      const { geometry: g } = level.meshes[0];
      for (let j = 0; j < g.attributes.position.count; j++) {
        p.fromBufferAttribute(g.attributes.position, j).applyMatrix4(m);
        assert(Number.isFinite(p.x + p.y + p.z));
        maxR = Math.max(maxR, p.distanceTo(o));
        checked++;
        for (const b of near)
          if (p.y > b.y + 0.07 && p.y < b.y + 1.95) {
            const d2 = (p.x - b.x) ** 2 + (p.z - b.z) ** 2;
            if (d2 < minClear ** 2) minClear = Math.sqrt(d2);
          }
      }
    }
  }
  let maxWork = 0,
    avg = 0;
  for (let k = 0; k < grid.length; k += 5) {
    const eye = grid[k].clone();
    eye.y += 1.6;
    const forward = grid[Math.min(grid.length - 1, k + 12)].clone().sub(grid[k]).normalize();
    il.update(eye, 1, forward, 0.82, 1);
    const work = il.levels.reduce((n, l, i) => n + l.count * tris[i], 0);
    avg += work;
    maxWork = Math.max(maxWork, work);
  }
  il.update(new T.Vector3(0, 0, 0), 1, null, 0, 1);
  assert.ok(il.levels.every((l) => l.count === 0));
  results[name] = {
    n: il.n,
    checked,
    minClear,
    maxR,
    reach: il.reach,
    tris,
    maxWork,
    avg: Math.round((avg * 5) / grid.length),
  };
}
console.log(JSON.stringify(results, null, 2));
assert.equal(Object.keys(results).length, 4);
for (const r of Object.values(results)) {
  assert(r.maxR <= r.reach);
  assert(r.minClear > 0.54);
}
console.log('PASS cliff path', P.count - P.count / 6, 'UV spans', grid.length, 'positions');
