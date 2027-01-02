// Check the attachment of relief to the exact game mesh. The release
// compressor can rotate each triangle by one or two corners.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { formations, growMinerals } from '../../src/props/flowstone.js';
import { dripMap, seepage } from '../../src/props/seepage.js';
const bytes = await readFile('public/models/cave.glb');
const { scene } = await new GLTFLoader().parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  ''
);
scene.updateMatrixWorld(true);
const mesh = scene.getObjectByName('cave_rock');
const rock = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
const stations = [];
scene.traverse((o) => {
  if (o.name.startsWith('STATION_')) stations.push(o.getWorldPosition(new T.Vector3()));
});
assert.equal(stations.length, 4);
const source = rock.index.array.slice();
const record = [];
const { fans, stone, geo, parts } = growMinerals(rock, stations, (x) =>
  record.push({ ...x, point: x.point.clone(), normal: x.normal.clone() })
);
assert.deepEqual(rock.index.array, source);
assert.equal(geo.attributes.color.itemSize, rock.attributes.color.itemSize);
assert.equal(geo.attributes.color.count, geo.attributes.position.count);
assert.ok(geo.attributes.color.array.every((v, i) => i % 4 !== 3 || v === 255));
const p = geo.attributes.position,
  normal = geo.attributes.normal;
const xyz = new T.Vector3(),
  n = new T.Vector3(),
  ray = new T.Ray();
let cap = 0,
  embedded = 0,
  ribs = 0,
  broken = 0,
  clear = Infinity;
for (const { kind, start, end, point, normal: dir, height, radius, light } of record) {
  assert.ok(light.x > 0 && light.x < 1 && light.y > 0 && light.y < 1);
  let high = -1,
    low = 1;
  for (let j = start; j < end; j++) {
    xyz.fromBufferAttribute(p, j);
    n.fromBufferAttribute(normal, j);
    if (Math.abs(n.length() - 1) > 0.009) assert.fail('Invalid relief normal');
    if (!geo.boundingSphere.containsPoint(xyz)) assert.fail('Relief outside frustum bound');
    if (!kind) for (const stop of stations) clear = Math.min(clear, xyz.distanceTo(stop));
    const v = xyz.sub(point).dot(dir);
    high = Math.max(high, v);
    low = Math.min(low, v);
    if (xyz.lengthSq() > (height * height + radius * radius) * 3.0) assert.fail('Off-axis spike');
  }
  if (kind) ribs++;
  if (low < 0 && high > height * 0.68) embedded++;
  else broken++;
  cap = Math.max(cap, high);
}
console.log('Minerals', {
  ...stone,
  count: record.length,
  triangles: geo.index.count / 3,
  vertices: p.count,
  roots: embedded,
  broken,
  clear,
  cap,
});
assert.ok(embedded === record.length && clear > 3.45 && stone.chips > 400 && ribs > 500);
assert.ok(fans.length >= 100 && stone.hall > 300);
const rotated = rock.clone();
for (let i = 0; i < source.length; i += 3) {
  const j = rotated.index.array;
  [j[i], j[i + 1], j[i + 2]] = [j[i + 1], j[i + 2], j[i]];
}
const changed = formations(rotated);
assert.equal(changed.fans.length, fans.length);
const sites = dripMap(rock, fans);
const rotatedDrops = dripMap(rotated, changed.fans);
assert.ok(sites.length >= 60);
assert.equal(rotatedDrops.length, sites.length);
let checked = 0;
const rc = new T.Raycaster(),
  model = new T.Mesh(rock, new T.MeshBasicMaterial());
for (const [i, s] of sites.entries()) {
  assert.ok(rotatedDrops[i].landing.distanceTo(s.landing) < 0.0001);
  rc.set(s.p, new T.Vector3(0, -1, 0));
  rc.near = 0.01;
  const hit = rc.intersectObject(model, false)[0];
  assert.ok(hit.point.distanceTo(s.landing) < 0.0001);
  assert.ok(s.normal.y > 0.94);
  checked++;
}
const root = new T.Group();
root.position.y = -2403;
root.updateMatrixWorld(true);
const camera = new T.PerspectiveCamera();
let impacts = 0,
  where = new T.Vector3(),
  last = -1,
  stale = 0;
const ctx = {
  camera,
  audio: {
    play(what, { pos }) {
      assert.equal(what, 'drip');
      assert.ok(where.copy(pos).sub(root.position).distanceTo(drops.bead.position) < 0.0001);
      assert.ok(drops.bead.material.uniforms.uAge.value < 0.051);
      impacts++;
    },
  },
};
const drops = seepage(ctx, root, rock, fans, { uLine: { value: new T.Vector4() } });
let longest = 0;
for (let j = 0; j < 130; j++) {
  const s = drops.map[(j * 139) % drops.map.length];
  ctx.riding = j % 12 === 3;
  const dry = j % 12 === 4;
  const muted = dry || ctx.riding;
  const start = impacts;
  camera.position.copy(s.world);
  camera.position.y += 1.61;
  for (let k = 0; k < 200; k++) {
    drops.update(0.02, !dry);
    if (muted) assert.equal(drops.bead.visible, false);
    if (drops.bead.visible) {
      const u = drops.bead.material.uniforms;
      const d = u.uTravel.value;
      longest = Math.max(longest, d);
      if (u.uAge.value < 0) {
        const h = 4.905 * (d * d - (u.uAge.value + d) ** 2);
        assert.ok(h >= 0 && h < 10.6);
      }
    }
  }
  if (muted) assert.equal(start, impacts);
  else if (start === impacts) stale++;
}
console.log('PASS powered and unpowered limestone, dry lift rides and lounge', {
  checked,
  impacts,
  longest,
  stale,
});
assert.ok(impacts > 120 && !stale);

// Distinct levels reuse offsets in exactly the matching surface locations.
// Exercise motion, stillness, the lifted car and changes of aspect ratio.
import { mineralView, mineralRanges, mineralLod } from '../../src/render/mineralLod.js';
const ranges = mineralRanges(geo, parts);
const poll = mineralView(geo, ranges);
assert.equal(parts.length, record.length);
assert.equal(
  ranges.reduce((a, r) => a + r.near.length, 0),
  geo.index.count
);
let high = 0,
  mid = 0,
  low = 0,
  ref = 0,
  plain = 0,
  reduced = 0;
const P = new T.Vector3();
for (const range of ranges) {
  assert.equal(range.far.length % 3, 0);
  assert.ok(range.near.length > range.far.length);
  for (const id of range.far) assert.ok(range.box.containsPoint(P.fromBufferAttribute(p, id)));
}
const vCam = new T.PerspectiveCamera(68, 1.78, 0.02, 1800),
  base = new T.Matrix4().makeTranslation(0, -2403, 0);
const geom = new T.Mesh(geo, new T.MeshBasicMaterial());
geom.matrixWorld.copy(base);
const original = geo.index,
  full = geo.drawRange.count;
const state = mineralLod({ camera: vCam, fx: { economical: false } }, geom, parts);
const world = new T.Vector3(),
  frustum = new T.Frustum(),
  clip = new T.Matrix4();
for (let i = 0; i < 500; i++) {
  const t = i * 0.12;
  vCam.aspect = i % 2 ? 0.57 : 1.82;
  vCam.fov = i % 11 === 0 ? 41 : 68;
  vCam.updateProjectionMatrix();
  vCam.position.set(Math.cos(t) * 17, -2401.4 + Math.sin(i * 0.72), Math.sin(t) * 15);
  vCam.lookAt(Math.sin(i * 0.69) * 6, -2401.4 + ((i % 5) - 2) * 3, Math.cos(i * 0.69) * 6);
  vCam.updateMatrixWorld();
  clip.multiplyMatrices(vCam.projectionMatrix, vCam.matrixWorldInverse).multiply(base);
  frustum.setFromProjectionMatrix(clip);
  const economical = i % 19 === 3;
  const view = poll(vCam, base, economical);
  const dist = vCam.projectionMatrix.elements[5] * 0.675 * (economical ? 0.78 : 1);
  world.copy(vCam.position);
  world.y += 2403;
  let length = 0;
  for (let j = 0; j < ranges.length; j++) {
    const r = ranges[j],
      m = view.mode[j];
    if (!frustum.intersectsBox(r.box)) {
      if (m !== 0) assert.fail('Wrong side of clip planes');
      continue;
    }
    const d = r.box.distanceToPoint(world);
    const radius = (r.kind ? 26 : 20) * dist,
      near = (r.kind ? 8.4 : 5.6) * dist;
    if (d < near && m !== 2) assert.fail('Close mineral simplified');
    if (d < radius && !m) assert.fail('Lost mineral');
    if (d > radius + 1.15 && m) assert.fail('Draw beyond last band');
    if (d > near + 0.94 && m === 2) assert.fail('Full detail too far');
    if (!m) low++;
    else if (m === 2) high++;
    else mid++;
    const indices = m === 2 ? r.near : r.far;
    ref += r.near.length / 3;
    if (!m) continue;
    for (const id of indices) if (view.short.array[length++] !== id) assert.fail('Changed order');
  }
  assert.equal(view.count, length);
  plain += geo.index.count / 3;
  reduced += length / 3;
  const version = view.short.version;
  assert.equal(poll(vCam, base, economical).upload, 0);
  assert.equal(poll(vCam, base, economical).short.version, version);
  geom.onBeforeRender(null, null, vCam);
  geom.onAfterRender();
  assert.equal(geo.index, original);
  assert.equal(geo.drawRange.count, full);
  geom.onBeforeRender(null, null, camera);
  assert.equal(geo.index, original);
  geom.onAfterRender();
}
assert.ok(high > 100 && low > 100 && mid > 100 && reduced < ref * 0.8);
console.log('PASS full and middle range, frustum, restoration, same-frame reuse', {
  groups: state.runs,
  high,
  mid,
  low,
  plain,
  frustum: ref,
  reduced,
});
