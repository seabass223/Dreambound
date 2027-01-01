import assert from 'node:assert/strict';
import * as T from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { Rng } from '../../src/core/rng.js';
import { brackets } from '../../src/props/brackets.js';
import { trunkShape, trunkGeometry } from '../../src/props/sequoia.js';
const shape = trunkShape(new Rng(3137));
const tree = trunkGeometry(shape).geo;
const bvh = new MeshBVH(tree, { indirect: true });
const { geo, clusters } = brackets(shape);
const { position, normal, uv, color } = geo.attributes;
const ray = new T.Ray(),
  v = new T.Vector3();
const issues = [];
let sticks = 0,
  open = 0,
  ups = 0,
  downs = 0,
  tip = Infinity,
  worst = 0,
  minX = Infinity,
  low = Infinity;
const nrows = 13;
for (const { angle, start, cols, level, span } of clusters) {
  let inner = Infinity,
    outer = -1,
    crest = 0,
    root = -1;

  for (let row = 0; row < nrows; row++)
    for (let col = 0; col <= cols; col++) {
      const i = start + (cols + 1) * row + col;
      v.fromBufferAttribute(position, i);
      if (v.z > 0 && v.y < 3.5) minX = Math.min(minX, Math.abs(v.x));
      low = Math.min(low, v.y);
      const len = Math.hypot(v.x, v.z);
      ray.origin.set(0, v.y, 0);
      ray.direction.set(v.x, 0, v.z).normalize();
      const hit = bvh.raycastFirst(ray, T.DoubleSide);
      assert.ok(hit);
      const rise = len - hit.distance;
      inner = Math.min(inner, rise);
      outer = Math.max(outer, rise);
      if (row === 0 || row === nrows - 1) root = Math.max(root, rise);
      if (row === 8 && col === cols / 2) crest = rise;
      if (rise > 0 && (row === 0 || row === nrows - 1 || !col || col === cols)) {
        open++;
        worst = Math.max(worst, rise);
      }
      if (row === 4 && col === cols / 2 && normal.getY(i) > 0.35) ups++;
      if (row === 11 && col === cols / 2 && normal.getY(i) < -0.35) downs++;
    }
  tip = Math.min(tip, crest / span);
  if (inner < 0 && outer > 0) sticks++;
  if (crest < 0.2 * span || inner >= 0 || root > 0) issues.push({ angle, level, span, crest, inner, root });
}
const bytes = [position, normal, uv, color, geo.index].reduce((s, a) => s + a.array.byteLength, 0);
console.log({
  sticks,
  open,
  worst,
  ups,
  downs,
  minX,
  low,
  tip,
  bytes,
  issues: issues.length,
  vertices: position.count,
  triangles: geo.index.count / 3,
});
if (issues.length) console.log(issues.slice(0, 3));
assert.equal(sticks, clusters.length);
assert.equal(open, 0);
assert.ok(tip > 0.2 && minX > 2.3 && low > 0);
assert.equal(ups, clusters.length);
assert.equal(downs, clusters.length);
console.log('PASS all fungi anchored, clear of the lift and ground, with closed edges');
