// Assemble the actual climbing frame with and without the extra
// hardware, including the three switches and their power leads.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { installDom } from '../regress/world.mjs';
import { buildPowerTower } from '../../src/props/powertower.js';
import { rolled } from '../../src/props/lattice.js';
import { Batcher, ColliderBuilder, mat4 } from '../../src/world/builders.js';
import { configureModelMaps, localMap, ownsMap, stageMaps } from '../../src/render/modelMaps.js';
import { shadowGeometry } from '../../src/render/shadowGeometry.js';
import { atmo } from '../../src/render/atmosphere.js';
import { Rng } from '../../src/core/rng.js';

installDom();
const V = T.Vector3;
const a = new V(),
  b = new V(),
  c = new V(),
  n = new V();
const slot = rolled(0.18, 2, 0.18);
for (let i = 0; i < slot.index.count; i += 3) {
  for (const [j, p] of [a, b, c].entries())
    p.fromBufferAttribute(slot.attributes.position, slot.index.getX(i + j));
  n.fromBufferAttribute(slot.attributes.normal, slot.index.getX(i));
  assert.ok(b.sub(a).cross(c.sub(a)).normalize().dot(n) > 0.999);
}

const bytes = await readFile('public/models/tower_kit.glb');
const file = await new GLTFLoader().parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  ''
);
const kit = { gltf: file, albedo: new T.Texture(), normal: new T.Texture(), orm: new T.Texture() };
const camera = new T.PerspectiveCamera(68, 16 / 9, 0.02, 1500);
const base = new V(93, 8.3, -334);
const rotY = Math.atan2(335, -95) + Math.PI / 2;
const world = mat4(base.x, base.y, base.z, rotY);
const from = (x, y, z) => new V(x, y, z).applyMatrix4(world);
configureModelMaps(true);
const aMap = () => localMap('rocks', new T.Texture({ width: 512, height: 512 }));
const steel = aMap(),
  steelN = aMap(),
  rock = aMap();
function stage(id) {
  const q = [];
  stageMaps(id, new Set(), q);
  for (const t of q) t.onUpdate(t);
  return q;
}
assert.deepEqual(stage('rocks'), [steel, steelN, rock]);
function build(full) {
  const ctx = {
    camera,
    renderer: { isWebGLRenderer: full },
    towerKitAsset: kit,
    endPropsAsset: { steel, steelN },
    surface: new T.Group(),
    updaters: [],
    physics: { ladders: [] },
    state: {},
    interact: { add: (o) => o },
    lod: { add() {}, addFarProxy() {} },
  };
  const collider = new ColliderBuilder('test');
  buildPowerTower(ctx, { base, rotY, batcher: new Batcher(), collider });
  ctx.surface.updateMatrixWorld(true);
  return { ctx, collider };
}
const { ctx, collider } = build(true);
const prev = build(false);
assert.equal(ctx.physics.ladders.length, 1);
const scene = collider.build().geometry;
const before = prev.collider.build().geometry;
assert.deepEqual(scene.attributes.position.array, before.attributes.position.array);
assert.deepEqual(scene.index.array, before.index.array);
assert.deepEqual(ctx.physics.ladders, prev.ctx.physics.ladders);
assert.ok(ownsMap(steel, 'tower') && ownsMap(steel, 'rocks') && !ownsMap(steel, 'dome'));
assert.deepEqual(stage('tower'), []);
assert.deepEqual(stage('rocks'), [rock]);
assert.deepEqual(stage('mountain'), []);
assert.deepEqual(stage('tower'), [steel, steelN]);
assert.deepEqual(stage('dome'), []);
const mesh = ctx.towerSteel;
const source = mesh.geometry;
const num = source.attributes.position.count;
assert.ok(num > 20000 && num < 65535 && source.index.array instanceof Uint16Array);
const stats = shadowGeometry(ctx.surface);
const g = mesh.geometry;
const coarse = { ...g.drawRange };
const size = Math.min(g.index.count, coarse.count) / 3;
const shadow = () => {
  const base = g.index;
  mesh.onBeforeShadow();
  const n = Math.min(g.drawRange.count, g.index.count) / 3;
  assert.ok(n > 0 && n <= size);
  mesh.onAfterShadow();
  assert.equal(g.index, base);
  assert.deepEqual(g.drawRange, coarse);
  return n;
};
const shadowSize = shadow();
const seed = new Rng(12091);
let changes = 0,
  frames = 0,
  triangles = 0;
const view = (eye, look, px = 630, fov = 68) => {
  camera.position.copy(eye);
  camera.lookAt(look);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  atmo.uPxH.value = px;
  const base = g.index;
  let first, version;
  for (let i = 0; i < 2; i++) {
    mesh.onBeforeRender(null, null, camera);
    const count = g.drawRange.count;
    assert.ok(Number.isFinite(count) && count % 3 === 0 && count <= g.index.count);
    if (!i) {
      first = count / 3;
      version = g.index.version;
      frames++;
      triangles += first;
      if (count !== coarse.count) changes++;
      for (let k = 0; k < count; k += 31) assert.ok(g.index.getX(k) < num);
    } else {
      assert.equal(count / 3, first);
      assert.equal(g.index.version, version, 'unnecessary index upload on a stationary camera');
    }
    mesh.onAfterRender();
    assert.equal(g.index, base);
    assert.deepEqual(g.drawRange, coarse);
    assert.equal(shadow(), shadowSize);
  }
  return first;
};
const deck = 37.37;
const rail = view(from(0.3, deck + 1.6, -0.22), from(10, deck + 1.1, 0), 1080);
const outside = view(from(0, 36.3, -126), from(0, 22, 0.3));
assert.ok(outside <= size);
assert.equal(view(from(0, 36.3, -126), from(0, 20, -400)), 0);
const close = view(from(0, 36.3, -52), from(0, 22, 0.3), 1080);
for (let j = 0; j < 200; j++) {
  const x = seed.float(-12, 12);
  view(
    from(x, deck + 1.62, seed.float(-0.45, 0.45)),
    from(x + seed.float(-7, 7), deck + seed.float(-3, 5), seed.float(-2, 2)),
    [316, 504, 720, 1080][j % 4]
  );
  const y = seed.float(1, 38);
  view(from(0.3, y, -1.35), from(0.3, y + seed.float(-2, 4), -0.87), [316, 504, 720, 1080][j % 4]);
}
const ray = new T.Raycaster();
let grips = 0;
for (let i = 0; i < 3; i++)
  for (let j = 0; j < 3; j++)
    for (const pos of ['top', 'center', 'bottom']) {
      const eye = from((i - 1) * 11.6, deck + 1.62, -0.37);
      for (const o of [ctx, prev.ctx]) o.towerSwitches.set(i, j, pos);
      const target = ctx.towerSwitches.gripAt(i, j);
      assert.deepEqual(target, prev.ctx.towerSwitches.gripAt(i, j));
      view(eye, target);
      mesh.onBeforeRender(null, null, camera);
      ray.set(eye, a.copy(target).sub(eye).normalize());
      ray.far = eye.distanceTo(target);
      assert.equal(ray.intersectObject(mesh, false).length, 0);
      mesh.onAfterRender();
      grips++;
    }
assert.ok(changes > frames * 0.92 && triangles < frames * size);
console.log('PASS tower steel', {
  frames,
  vertices: num,
  size,
  shadowSize,
  rail,
  close,
  outside,
  triangles,
  changes,
  grips,
  proxies: stats.meshes,
});
