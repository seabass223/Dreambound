// Restore the midribs of the original leaf strips. Blender's flat UV
// projections and split corner normals left 20 vertices per small olive
// leaf. Merge only within each blade (never across neighbouring leaves),
// keeping the original triangles, position values and two-sided outlines.
import * as T from 'three';
import assert from 'node:assert/strict';
export function blades(doc) {
  for (const area of ['in', 'near']) {
    const node = doc
      .getRoot()
      .listNodes()
      .find((n) => n.getName() === 'cabin_leaf@' + area);
    const p = node.getMesh().listPrimitives()[0];
    const pos = p.getAttribute('POSITION'),
      color = p.getAttribute('COLOR_0'),
      norm = p.getAttribute('NORMAL');
    const orig = p.getIndices().getArray();
    const output = { POSITION: [], COLOR_0: [], NORMAL: [], TEXCOORD_0: [] };
    const indices = [];
    let leaves = 0,
      snake = 0;
    // Geometry order in dbkit.emit is one closed index range per object,
    // including the paired leaves whose bases share the same 3D position.
    const stems = [];
    const ends = [];
    let last = -1;
    for (let t = 0; t < orig.length; t += 3) {
      const a = orig[t],
        b = orig[t + 1],
        c = orig[t + 2];
      if (Math.min(a, b, c) > last && last >= 0) ends.push([last + 1, t]);
      last = Math.max(last, a, b, c);
    }
    ends.push([pos.getCount(), orig.length]);
    let start = 0,
      tri = 0;
    for (const [end, stop] of ends) {
      const vertices = new Map(),
        local = [];
      for (let i = start; i < end; i++) {
        const key = pos.getElement(i, []).join(',');
        if (!vertices.has(key)) vertices.set(key, vertices.size);
        local.push(vertices.get(key));
      }
      const n = (vertices.size + 1) / 3;
      const isBlade = Number.isInteger(n) && n >= 3 && n <= 6 && stop - tri === 3 * (4 * n - 4);
      const k0 = output.POSITION.length / 3;
      const points = [],
        normals = [],
        colors = [],
        count = [];
      for (let i = start; i < end; i++) {
        const j = isBlade ? local[i - start] : i - start;
        if (!points[j]) {
          points[j] = new T.Vector3().fromArray(pos.getElement(i, []));
          normals[j] = new T.Vector3();
          colors[j] = [0, 0, 0, 0];
          count[j] = 0;
        }
        normals[j].add(new T.Vector3().fromArray(norm.getElement(i, [])));
        const tint = color.getElement(i, []);
        for (let ch = 0; ch < 4; ch++) colors[j][ch] += tint[ch];
        count[j]++;
      }
      for (let i = tri; i < stop; i++) {
        const t = orig[i] - start;
        assert.ok(t >= 0 && t < local.length);
        indices.push(k0 + (isBlade ? local[t] : t));
      }
      const tip = points.at(-1);
      const len = tip.distanceTo(points[0]);
      let type = 0;
      if (isBlade) {
        // The long blades have opposite shoots sharing a basal rosette.
        type = n === 5 ? 2 : n === 4 ? 3 : n === 6 ? 4 : 1;
        if (type === 2) snake++;
        leaves++;
        assert.ok(len > 0.013 && len < 1);
        for (let i = 0; i < n - 1; i++) {
          const mid = points[1 + i * 3];
          const edge = points[2 + i * 3].clone().lerp(points[3 + i * 3], 0.5);
          assert.ok(mid.distanceTo(edge) < len * 0.34);
        }
      }
      for (let i = 0; i < points.length; i++) {
        const rgb = colors[i].map((c) => c / count[i]);
        const N = normals[i].normalize();
        assert.ok(N.lengthSq() > 0.99);
        let u = 0.5,
          v = 0.5;
        if (type) {
          const side = i > 0 && i < points.length - 1 ? (i - 1) % 3 : 0;
          const t = i === 0 ? 0 : i === points.length - 1 ? 1 : (1 + Math.floor((i - 1) / 3)) / n;
          u = side === 1 ? 0 : side === 2 ? 1 : 0.5;
          v = t;
          // Light emerging tips, shade the root, and keep the original
          // per-leaf palette. The olive changes from dark to pale glaucous.
          const gain = (type === 2 ? 1.68 : type === 3 ? 1.38 : 1.08) * (0.75 + t * 0.52);
          for (let ch = 0; ch < 3; ch++) rgb[ch] = Math.min(1, rgb[ch] * gain);
        }
        output.POSITION.push(...points[i].toArray());
        output.NORMAL.push(...N.toArray());
        output.COLOR_0.push(...rgb);
        output.TEXCOORD_0.push(u, v + type * 2);
      }
      if (type === 3) stems.push(points[0]);
      start = end;
      tri = stop;
    }
    if (area === 'in') assert.equal(stems.length, 46);
    for (const q of stems) petiole(q, output, indices);
    const before = pos.getCount();
    for (const [key, values] of Object.entries(output)) {
      const a = p.getAttribute(key);
      const size = a.getElementSize();
      const next = new (a.getArray().constructor)(values.length);
      a.setArray(next);
      for (let i = 0; i < values.length; i += size) a.setElement(i / size, values.slice(i, i + size));
    }
    const index = new Uint16Array(indices);
    assert.equal(index.length, orig.length + stems.length * 18);
    assert.ok(output.POSITION.length / 3 < 65536);
    p.getIndices().setArray(index);
    console.log('Leaf profiles', area, { leaves, snake, before, after: pos.getCount() });
  }
}

// Every fig blade has its original petiole endpoint. Its other
// end follows the piecewise linear trunk in cabin_design.py.
function petiole(q, out, index) {
  const trunk = [
    [-4.65, 0.85, -3.85],
    [-4.61, 1.3775, -3.87],
    [-4.67, 1.9625, -3.82],
    [-4.63, 2.35, -3.85],
  ];
  const h = Math.min(q.y - 0.035, 2.35);
  let j = h < 1.3775 ? 0 : h < 1.9625 ? 1 : 2;
  const a = new T.Vector3(...trunk[j]),
    b = new T.Vector3(...trunk[j + 1]);
  const start = a.lerp(b, (h - a.y) / (b.y - a.y));
  const stop = q.clone().lerp(start, -0.017);
  const dir = stop.clone().sub(start).normalize();
  const x = new T.Vector3().crossVectors(dir, new T.Vector3(0, 1, 0)).normalize(),
    y = dir.clone().cross(x);
  const i = out.POSITION.length / 3;
  for (const [k, r] of [
    [start, 0.004],
    [stop, 0.0021],
  ]) {
    for (let t = 0; t < 3; t++) {
      const angle = (t * Math.PI * 2) / 3;
      const n = x.clone().multiplyScalar(Math.cos(angle)).addScaledVector(y, Math.sin(angle));
      out.POSITION.push(...k.clone().addScaledVector(n, r).toArray());
      out.NORMAL.push(...n.toArray());
      out.COLOR_0.push(0.176, 0.167, 0.043, 1);
      out.TEXCOORD_0.push(0.5, 0.5);
    }
  }
  for (let t = 0; t < 3; t++) {
    const u = i + t,
      v = i + ((t + 1) % 3);
    index.push(u, v, v + 3, u, v + 3, u + 3);
  }
}
