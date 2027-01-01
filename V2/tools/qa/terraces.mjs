import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';
const { ctx, THREE: T, imp } = await buildHeadless();
const { terraces, paintAlpine } = await imp('world/terraces.js');
const stack = ctx.stacks.mountain;
const [trail, spur] = [ctx.mountainTrail, ctx.mountainSpur];
const sx = stack.cx + 3,
  sz = stack.cz + 2;
stack.scree = [];
const before = stack.capGeo.attributes.position.array.slice();
const anchors = terraces(ctx, stack, trail, spur, ctx.mine.frame, sx, sz);
paintAlpine(stack.capGeo);
assert.deepEqual(stack.capGeo.attributes.position.array, before);
const il = ctx.lod.instanced.find((x) => x.name === 'floor:terraces');
const mat = new T.Matrix4(),
  p = new T.Vector3(),
  org = p.clone();
let minD = 1e3,
  mine = 0,
  below = 0,
  above = 0,
  visible = 0,
  hidden = 0,
  maxR = 0;
const q = {};
for (let i = 0; i < il.n; i++) {
  mat.fromArray(il.matrices, 16 * i);
  org.setFromMatrixPosition(mat);
  assert.ok(mat.determinant() > 0);
  const a = anchors[i];
  const n = stack.normalAt(a.x, a.z);
  assert.ok(n.y < 0.82);
  assert.ok(Math.abs(stack.heightAt(a.x, a.z) - a.y) < 0.00001);
  for (const level of il.levels) {
    const geo = level.parts[0].geometry;
    const { position, normal } = geo.attributes;
    let under = false,
      up = false;
    for (let j = 0; j < position.count; j++) {
      p.fromBufferAttribute(position, j).applyMatrix4(mat);
      maxR = Math.max(maxR, p.distanceTo(org));
      const d = Math.min(trail.nearFar(p.x, p.z, q).d, spur.nearFar(p.x, p.z, q).d);
      minD = Math.min(minD, d);
      if (ctx.mine.frame.near(p.x, p.z, 0.38)) mine++;
      if (p.y < stack.heightAt(p.x, p.z)) {
        below++;
        under = true;
      } else {
        above++;
        up = true;
      }
    }
    if (up) visible++;
    else hidden++;
    assert.ok(under);
  }
}
const { meshes } = il.levels[0];
const a = meshes[0].geometry,
  b = il.levels[1].meshes[0].geometry;
console.log({
  count: anchors.length,
  minD,
  mine,
  below,
  above,
  visible,
  hidden,
  maxR,
  near: a.index.count / 3,
  far: b.index.count / 3,
});
assert.ok(minD > 1.25 && mine === 0 && maxR < il.reach && anchors.length > 80);
assert.equal(hidden, 0);
const tests = [];
const cam = ctx.lod.camera;
for (const id of [0.06, 0.17, 0.29, 0.39, 0.43, 0.56, 0.76, 0.89, 0.933]) {
  const s = trail.total * id;
  const near = trail.path.pointAt(s),
    ahead = trail.path.pointAt(s + 4);
  cam.position.set(near.x, near.y + 1.6, near.z);
  cam.lookAt(ahead.x, ahead.y + 1.6, ahead.z);
  ctx.lod.update(false);
  tests.push(il.levels.map((l) => l.count));
}
console.log('PASS shelf coverage', JSON.stringify(tests));
