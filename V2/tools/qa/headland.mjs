import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';

const { ctx, THREE: T, imp } = await buildHeadless();
const stack = ctx.stacks.end,
  dir = stack.cfg.bridgeDir;
const { petalSheet, shedPetals, whirlwind } = await imp('world/windPetals.js');
const { headland, colonies } = await imp('world/headland.js');
const { grasses, flowers, chips } = colonies(stack);
const parent = new T.Group();
parent.position.set(stack.cx, stack.cfg.top, stack.cz);
const swarm = shedPetals(flowers, parent.position);
const petals = whirlwind(parent, { uBeamTime: { value: 0 }, uLevel: { value: 1 } }, flowers);
assert.equal(swarm.length / 8, petals.geometry.instanceCount);
assert.equal(petalSheet().index.count, 72);
assert.ok(swarm.length >= 120 && swarm.every(Number.isFinite));
for (let i = 0; i < swarm.length; i += 8) {
  const r = Math.hypot(swarm[i], swarm[i + 2]);
  assert.ok(r > 3.4 && r < 7.55);
  assert.ok(swarm[i + 4] + swarm[i + 5] < 8.35);
}
console.log('PASS windblown petals', swarm.length / 8);
const before = stack.capGeo.attributes.position.array.slice();
const list = ctx.lod.instanced.length;
const meadow = { fringe: [] };
const samples = headland({ surface: ctx.surface, lod: ctx.lod, meadow }, stack);
assert.ok(meadow.fringe.length > 400 && meadow.fringe.length % 4 === 0);
console.log('Fringe tufts', meadow.fringe.length / 4);
assert.deepEqual(samples, chips);
assert.deepEqual(before, stack.capGeo.attributes.position.array);
const planted = ctx.lod.instanced.slice(list);
assert.equal(planted.length, 2);
let closest = 1e3,
  strip = 1e3,
  tallest = 0,
  farthest = 0,
  underground = 0;
const matrix = new T.Matrix4(),
  p = new T.Vector3(),
  home = p.clone();
for (const item of [...grasses, ...flowers, ...chips]) {
  const { x, y, z } = item,
    dx = x - stack.cx,
    dz = z - stack.cz;
  const r = Math.hypot(dx, dz),
    s = dx * dir.z - dz * dir.x,
    t = dx * dir.x + dz * dir.z;
  closest = Math.min(closest, r);
  if (t < 0) strip = Math.min(strip, Math.abs(s));
  assert.ok(Math.abs(y - stack.heightAt(x, z)) < 1e-4 && stack.edgeDist(x, z) > 1.4);
}
const patches = [];
for (const il of planted) {
  assert.ok(il.adaptive);
  const counts = [];
  for (const level of il.levels) {
    const { geometry: g } = level.parts[0],
      a = g.attributes.position;
    for (const attr of Object.values(g.attributes)) assert.ok(attr.array.every(Number.isFinite));
    assert.ok(g.index.array.every((v) => v < a.count));
    counts.push(g.index.count / 3);
    for (let i = 0; i < il.n; i++) {
      matrix.fromArray(il.matrices, 16 * i);
      home.setFromMatrixPosition(matrix);
      let above = false,
        below = false;
      const y = stack.heightAt(home.x, home.z);
      for (let j = 0; j < a.count; j++) {
        p.fromBufferAttribute(a, j).applyMatrix4(matrix);
        farthest = Math.max(farthest, home.distanceTo(p));
        tallest = Math.max(tallest, p.y - y);
        if (p.y < y - 0.02) below = true;
        if (p.y > y + 0.05) above = true;
      }
      assert.ok(below);
      if (!above) underground++;
    }
  }
  assert.ok(counts[0] > 2 * counts[1]);
  patches.push([il.name, il.n, counts]);
}
assert.ok(grasses.length > 100 && flowers.length > 20 && chips.length > 30);
assert.ok(strip >= 1 && closest > 3.9 && tallest < 1 && farthest < 1.3);
assert.equal(underground, 0);
function view(distance, offset) {
  const player = new T.Vector3(
    stack.cx - dir.x * distance + dir.z * offset,
    stack.cfg.top + 1.62,
    stack.cz - dir.z * distance - dir.x * offset
  );
  const forward = new T.Vector3(dir.x, -0.08, dir.z).normalize();
  let triangles = 0,
    draws = 0;
  for (const il of planted) {
    il.update(player, 1, forward, 1.15, 1);
    for (const level of il.levels)
      if (level.count) {
        triangles += (level.parts[0].geometry.index.count / 3) * level.count;
        draws++;
      }
  }
  return { triangles, draws };
}
const far = view(68, 0);
assert.equal(far.triangles, 0);
const views = Array.from({ length: 35 }, (_, i) => view(18 - i, 0.5 * Math.sin(i * 0.7)));
const peak = Math.max(...views.map((x) => x.triangles));
assert.ok(peak > 100 && peak < 235000);
console.log('PASS final path', { patches, chips: chips.length, closest, strip, tallest, farthest, peak, far });

// A debug jump from the broken stairs can land on the axis while
// the fall still owns the camera. Exercise the look-ahead point too.
const { createFall } = await imp('sequences/fall.js');
for (const [offset, speed] of [[0, 0], [0, 1], [0.25, -1]]) {
  const player = {
    feet: new T.Vector3(stack.cx + stack.wallReach() + 1, stack.top, stack.cz),
    vel: new T.Vector3(speed, -4, 0), pitch: 0, safeSpot: () => null,
  };
  const fall = createFall({ player, fx: {}, audio: { loop() {} }, stacks: { end: stack } });
  player.feet.x = stack.cx + offset;
  fall.update(1 / 60);
  assert.ok(player.feet.toArray().every(Number.isFinite));
}
console.log('PASS finite fall on the island axis');
