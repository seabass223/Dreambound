// A driver without parallel linking may stall on the first uniform read.
// Make sure the title resolves each new program before issuing the next job.
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import * as T from 'three';
import { warmScenePrograms } from '../../src/render/preload.js';

const scene = new T.Scene(), camera = new T.PerspectiveCamera();
const mesh = new T.Mesh(), line = new T.LineSegments(), points = new T.Points();
const base = mesh.material;
mesh.visible = false;
mesh.customDepthMaterial = new T.MeshDepthMaterial();
scene.add(mesh, line, points);
const lod = { entries: [{ fade: true, meshes: [mesh], base: [base], out: [12, 15] }] };
const fx = { composer: { readBuffer: {} } };
const previous = {}, linked = new Set(), fractions = [];
let pending = 0, pauses = 0, time = 0, target = previous, restored = false;
mock.method(performance, 'now', () => time);
function unchanged() {
  assert.equal(target, previous);
  assert.equal(mesh.visible, false);
  assert.equal(mesh.material, base);
}
const renderer = {
  info: { programs: [{ getUniforms() { assert.fail('Revisited a previously linked program'); } }] },
  getRenderTarget: () => target,
  setRenderTarget: t => { target = t; },
  compile(object, eye, world) {
    assert.equal(target, fx.composer.readBuffer);
    assert.equal(eye, camera);
    assert.equal(world, scene);
    assert.equal(pending, 0);
    const m = object.material;
    if (linked.has(m)) return;
    linked.add(m);
    pending++;
    renderer.info.programs.push({
      getUniforms() {
        unchanged();
        assert.equal(--pending, 0);
        time += 18;
      },
    });
  },
};
const ctx = { scene, renderer, camera, fx, lod };
async function pause() {
  unchanged();
  assert.equal(pending, 0);
  pauses++;
  if (!restored && linked.has(mesh.customDepthMaterial)) {
    // The context and everything linked so far disappear between slices.
    linked.clear();
    renderer.info.programs = [];
    restored = true;
  }
}
const stats = await warmScenePrograms(ctx, pause, f => fractions.push(f));
unchanged();
assert.equal(restored, true);
assert.equal(stats.slices, pauses);
assert.equal(stats.longest, 18);
assert.equal(stats.programs, 5);
for (const m of [base, mesh.customDepthMaterial, points.material, line.material]) assert.ok(linked.has(m));
assert.ok([...linked].some(m => m.userData.lodBase === base));
assert.ok(fractions.some(f => f > 0 && f < 1));
assert.equal(fractions.at(-1), 1);
assert.equal(fractions.filter(f => f === 1).length, 1);

renderer.compile = o => {
  if (o.material !== base) throw new Error('link failed');
};
await assert.rejects(warmScenePrograms(ctx, pause), /link failed/);
unchanged();
mock.restoreAll();
console.log('PASS title shader linking, depth, LOD, progress, restoration and failed links');
