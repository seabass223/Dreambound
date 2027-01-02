// Check the actual render detail used for the range cache. The collider
// is the original smooth ribbon. None of the sleepers get a collider.
import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';

const { ctx, THREE: T, imp } = await buildHeadless({ renderGeometry: true });
const { TRAIL } = await imp('world/mountainPath.js');
const { mountainTrail: trail, mountainSpur: spur, stacks: { mountain } } = ctx;
const findMesh = name => {
  const meshes = mountain.group.children.filter(m => m.material?.name === name);
  assert.equal(meshes.length, 1, name);
  return meshes[0].geometry;
};
const gravel = findMesh('trail-pebbles'), boards = findMesh('trail-timber');
const { position: pos, aRut: rut } = gravel.attributes;
const { position: corners, aBoard: faces, normal } = boards.attributes;
for (const [a, p, width] of [[rut, pos, 2], [faces, corners, 4]]) {
  assert.equal(a.itemSize, width);
  assert.equal(a.count, p.count);
  assert.ok(a.array.every(Number.isFinite));
}
const point = new T.Vector3(), tri = new T.Triangle(), n = new T.Vector3();
const index = gravel.index.array;
for (let i = 0; i < index.length; i += 3) {
  tri.setFromAttributeAndIndices(pos, index[i], index[i+1], index[i+2]);
  assert.ok(tri.getArea() > 1e-6);
  // Vertical returns are perpendicular to the horizontal treads.
  assert.ok(tri.getNormal(n).y >= -1e-5, 'Back-facing gravel triangle ' + i/3);
}
const ties = trail.steps.flatMap(f => f.ties);
const boxes = [];
assert.ok(ties.length > 100);
let tapered = 0;
for (let i = 0; i < faces.count; i += 24) {
  for (let j = i; j < i+24; j++) {
    const w = faces.getZ(j), h = faces.getW(j);
    assert.ok(faces.getX(j) === 0 || faces.getX(j) === Math.abs(w));
    assert.ok(faces.getY(j) === 0 || faces.getY(j) === Math.abs(h));
    assert.equal(w < 0, j < i+8);
    assert.equal(h < 0, j >= i+8 && j < i+12);
  }
  if (i >= ties.length * 24) continue;
  const points = Array.from({length:8}, (_,j) => new T.Vector3().fromBufferAttribute(corners, i+j));
  const mid = points.reduce((v,p) => v.add(p), new T.Vector3()).multiplyScalar(1/8);
  const x = new T.Vector3().fromBufferAttribute(normal, i);
  const y = new T.Vector3().fromBufferAttribute(normal, i+8);
  const z = new T.Vector3().crossVectors(x, y);
  const left = -faces.getZ(i+4), right = -faces.getZ(i), width = faces.getZ(i+8);
  // The iron peg mask must select both ends even where the tie tapers.
  assert.ok(Math.min(left, right) > .089, 'Sleeper narrower than peg mask at ' + i/24);
  if (Math.abs(left-right) > 1e-5) tapered++;
  boxes.push({ points, mid, x, y, z, left, right, width });
}
// Project the eight corners onto the plan-view edge normals.
// Even at the inside of a hairpin the neighbouring footprints must part.
function separation(a,b) {
  let gap = -Infinity;
  for (const { points } of [a,b]) for (let i = 0; i < 8; i++) for (let j = i+1; j < 8; j++) {
    const dx = points[i].x-points[j].x, dz = points[i].z-points[j].z, length = Math.hypot(dx,dz);
    if (length < 1e-6) continue;
    const project = p => (p.x*dz-p.z*dx)/length;
    const u = a.points.map(project), v = b.points.map(project);
    gap = Math.max(gap, Math.min(...v)-Math.max(...u), Math.min(...u)-Math.max(...v));
  }
  return gap;
}
let minGap = Infinity, minDepth = Infinity, ends = Infinity, top = Infinity;
for (let i = 1; i < boxes.length; i++) {
  const gap = separation(boxes[i-1], boxes[i]);
  minGap = Math.min(minGap, gap);
}
// Ten vertices per vertical seam (five each across the top and bottom).
// Project them back into the measured, rotated and tapered sleepers.
let joints = 0;
for (let i = 0; i < rut.count; i++) {
  assert.ok(rut.getX(i) >= 0 && rut.getX(i) <= 1);
  if (rut.getY(i) !== 0) continue;
  const box = boxes[Math.floor(joints++/10)];
  point.fromBufferAttribute(pos, i).sub(box.mid);
  const along = point.dot(box.x)/box.width + .5;
  const depth = T.MathUtils.lerp(box.left, box.right, along);
  minDepth = Math.min(minDepth, .5*depth-Math.abs(point.dot(box.z)));
  top = Math.min(top, TRAIL.tieH/2-Math.abs(point.dot(box.y)));
  ends = Math.min(ends, Math.min(along, 1-along)*box.width);
}
const grass = ctx.lod.instanced.find(g => g.name === 'grass' && g.tuft);
const roots = grass.levels[0].parts[0].geometry.attributes.position;
const m = new T.Matrix4(), q = {};
let verge = 0, nearest = Infinity, narrow = Infinity;
for (let i = 0; i < grass.n; i++) {
  if (grass.skip[i]) continue;
  m.fromArray(grass.matrices, i*16);
  if (mountain.grassRadius(m.elements[12], m.elements[14]) > 1.2) continue;
  verge++;
  for (let j = 0; j < roots.count; j++) {
    point.fromBufferAttribute(roots,j).applyMatrix4(m);
    const edge = mountain.grassRadius(point.x, point.z);
    if (spur.near(point.x, point.z, q).d < 1 && q.s > spur.ends.narrow) narrow = Math.min(narrow, edge);
    else nearest = Math.min(nearest, edge);
  }
}
assert.ok(tapered > 0 && tapered < ties.length);
assert.equal(joints, ties.length * 10);
assert.ok(minGap > .02 && minDepth > .03 && ends > .01 && top > .005);
assert.ok(verge > 1400);
assert.ok(nearest >= -.10 && narrow >= -.17);
console.log('PASS switchbacks', { sleepers: ties.length, tapered, joints, minGap, minDepth, ends, top, verge, nearest, narrow });
