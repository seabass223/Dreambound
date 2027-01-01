// The nearest LOD uses separate woody geometry. Check its winding, UV
// seam, root burial and the transition back to the authored scaffold.
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { closeStem, buttressRoots, spruce } from '../../src/world/canopy.js';

let triangles = 0;
function inspect(g) {
  const { position, uv, normal, color } = g.attributes;
  assert.equal(g.index.count % 3, 0);
  for (const a of [position, normal, color, uv]) {
    assert.equal(a.count, position.count);
    assert.ok(a.array.every(Number.isFinite));
  }
  const v = new Vector3();
  for (let i = 0; i < normal.count; i++) {
    v.fromBufferAttribute(normal, i);
    assert.ok(Math.abs(v.length() - 1) < 1e-4, 'unit normal');
  }
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let i = 0; i < g.index.count; i += 3) {
    const point = (p, k) => {
      const n = g.index.getX(i + k);
      assert.ok(n >= 0 && n < position.count);
      return p.fromBufferAttribute(position, n);
    };
    point(a, 0); point(b, 1); point(c, 2);
    const face = b.sub(a).cross(c.sub(a));
    assert.ok(face.lengthSq() > 1e-13, 'non-degenerate triangle');
    triangles++;
  }
  return g;
}
for (const pine of [false, true]) {
  const stem = inspect(closeStem(pine));
  const { position: p, normal: n, uv } = stem.attributes;
  const a = new Vector3(), b = new Vector3();
  let rings = 0;
  for (let i = 0; i < p.count; ++i) {
    assert.ok(p.getX(i)*n.getX(i) + p.getZ(i)*n.getZ(i) > 0, 'outward winding');
    if (uv.getX(i) !== 0) continue;
    const end = i + 14;
    assert.equal(uv.getX(end), 1);
    for (const attr of [p, n]) {
      a.fromBufferAttribute(attr, i);
      b.fromBufferAttribute(attr, end);
      assert.ok(a.distanceTo(b) <= 1e-6, 'no open bark seam');
    }
    rings++;
  }
  assert.equal(rings * 15, p.count);
  stem.computeBoundingBox();
  assert.ok(stem.boundingBox.min.y < -0.8);
  assert.equal(stem.boundingBox.max.y, pine ? 12 : 5.625);
  const roots = inspect(buttressRoots(pine ? 31 : 53));
  const q = roots.attributes.position;
  for (let k = 0; k < 6; k++) {
    const base = k * q.count / 6;
    for (let i = 0; i < 6; i++) {
      assert.ok(Math.hypot(q.getX(base+i), q.getZ(base+i)) < 0.29);
      assert.ok(q.getY(base+q.count/6-1-i) < 0, 'root ends below ground');
    }
  }
}
const levels=[spruce(false),spruce(false,true),spruce(true)].map(g=>{inspect(g); return g.index.count/3});
assert.ok(levels[0]>levels[1] && levels[1]>levels[2]);
console.log('PASS tree seams, geometry and LOD', { triangles, levels });
