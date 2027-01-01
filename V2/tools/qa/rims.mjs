// Exercise the optional surface decoration against every original walking
// and falling route. The geometry and envelopes need no image decoder.
import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';
import { runRoutes, summarize } from '../regress/routes.mjs';
const world = await buildHeadless();
const { scans } = await world.imp('render/scans.js');
const { dressRims } = await world.imp('world/rim.js');
// The untextured headless fixture includes the paper in the adit. The
// observatory print is supplied only in the full browser asset set.
const blueprint = world.ctx.lod.entries.find((e) => e.name === 'mine:blueprint');
assert.deepEqual(blueprint?.out, [12, 19]);
scans.rock = {};
scans.leaves = new world.THREE.Texture();
dressRims(world.ctx);
for (const st of Object.values(world.ctx.stacks)) {
  assert.ok(st.pillarReach > 0, st.cfg.name);
  const ivy = st.group.getObjectByName('rim-ivy');
  if (st.fallAzimuth != null) assert.ok(ivy?.count > 48, 'Missing spray vegetation');
  if (!ivy) continue;
  assert.ok(ivy.count <= ivy.instanceMatrix.count && ivy.count <= ivy.instanceColor.count);
  assert.ok(ivy.instanceMatrix.array.every(Number.isFinite));
  assert.ok(ivy.instanceColor.array.every(Number.isFinite));
}
const results = await runRoutes(world);
console.log(summarize(results));
const failures = results.cases.filter((c) => !c.pass);
if (failures.length) console.warn(failures.slice(0, 4));
assert.equal(failures.length, 0);
