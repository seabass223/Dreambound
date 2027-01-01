import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';
const { ctx, imp, THREE: T } = await buildHeadless();
const { cullBatches, divide, select } = await imp('render/blocks.js');
const { profileFaces, hidesFaces } = await imp('render/wallFaces.js');
const { camera, scene } = ctx;
scene.updateMatrixWorld(true);
const state = cullBatches(scene, camera);
const clip = new T.Matrix4(),
  view = new T.Frustum(),
  eye = new T.Vector3(),
  a = new T.Vector3(),
  b = new T.Vector3(),
  c = new T.Vector3(),
  v = new T.Vector3();
const inverse = new T.Matrix4();
let views = 0,
  before = 0,
  after = 0,
  checked = 0,
  backs = 0,
  uploads = 0;
for (const stack of Object.values(ctx.stacks)) {
  const mesh = stack.group.children.find((o) => o.name === 'cliff');
  const g = mesh.geometry;
  const indices = g.index,
    range = { ...g.drawRange };
  const P = g.attributes.position;
  const table = profileFaces(divide(g, 16), P);
  const pick = select(table);
  const untouched = () => {
    assert.equal(g.index, indices);
    assert.deepEqual(g.drawRange, range);
  };
  inverse.copy(mesh.matrixWorld).invert();
  for (let k = 0; k < 145; k++) {
    const angle = k * 1.23344;
    const r = [0.25, stack.r * 0.4, stack.r - 3, stack.r + 1, stack.r + 6, stack.r + 30, 195, 314, 516][k % 9];
    const h = [1.2, -1, -8.7, -27, -55, -300, 62, 21][k % 8];
    camera.position.set(stack.cx + r * Math.cos(angle), stack.top + h, stack.cz + r * Math.sin(angle));
    camera.lookAt(
      stack.cx + stack.r * Math.sin(k * 0.47),
      stack.top - (k % 7) * (k % 3 === 1 ? 19.3 : 2.5),
      stack.cz + stack.r * Math.cos(k * 0.47)
    );
    camera.fov = k % 5 === 4 ? 3.7 : 68;
    camera.aspect = [0.48, 1.33, 2.14][k % 3];
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    view.setFromProjectionMatrix(clip);
    if (!view.intersectsObject(mesh)) continue;
    eye.copy(camera.position).applyMatrix4(inverse);
    const selected = pick(camera, mesh.matrixWorld, null, null, eye);
    let n = 0;
    for (const strip of table.pieces) {
      const reject = strip.facets && hidesFaces(strip.facets, eye);
      const outside = !view.intersectsBox(strip.box);
      const ids = strip.indices;
      for (let i = 0; i < ids.length; i += 3) {
        if (reject) {
          a.fromBufferAttribute(P, ids[i]);
          b.fromBufferAttribute(P, ids[i + 1]).sub(a);
          c.fromBufferAttribute(P, ids[i + 2]).sub(a);
          const d = b.cross(c).normalize().dot(v.subVectors(eye, a));
          if (d > -0.069) assert.fail('A front-facing triangle on ' + stack.cfg.name + ' lost its draw');
          if (!outside) backs++;
        }
        if (selected.short && !reject && !outside) {
          for (let j = 0; j < 3; j++)
            if (selected.short.array[n++] !== ids[i + j]) assert.fail('changed triangle order');
        }
        checked++;
      }
    }
    if (selected.short) assert.equal(n, selected.count);
    uploads += selected.upload;
    views++;
    const draw = () => mesh.onBeforeRender(null, scene, camera, g, mesh.material);
    const restore = () => {
      mesh.onAfterRender();
      untouched();
    };
    state.walls = false;
    draw();
    const source = Math.min(indices.count, g.drawRange.count);
    restore();
    state.walls = true;
    draw();
    const reduced = Math.min(indices.count, g.drawRange.count);
    if (indices.count >= 12000) assert.equal(reduced, selected.count);
    assert(reduced <= source);
    const index = g.index,
      version = index.version;
    before += source / 3;
    after += reduced / 3;
    restore();
    draw();
    assert.equal(index, g.index);
    assert.equal(index.version, version);
    restore();
    const probe = camera.clone();
    mesh.onBeforeRender(null, scene, probe, g, mesh.material);
    untouched();
    restore();
  }
}
console.log({ views, before, after, checked, backs, uploads });
assert(views > 600 && checked > 3e6 && backs > 400000 && after < before * 0.92);
console.log('PASS wall faces, restored indices, unchanged camera and unrelated probes');
