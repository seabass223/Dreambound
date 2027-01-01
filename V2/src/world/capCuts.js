import * as THREE from 'three';

// Cut rectangles out of the cap: every triangle that reaches into one is replaced by its parts outside it (clipped
// against the rectangle's four sides, in four convex pieces: beyond each end, and beyond each side between the ends),
// their colours, UVs and normals interpolated, so the hole's edges are straight and the rest of the ground is exactly
// as it was. The original vertices keep their indices (appended ones come after them).
export function cutCapHoles(geo, holes) {
  const A = ['position', 'color', 'uv', 'normal'].filter((k) => geo.attributes[k]);
  const sizes = A.map((k) => geo.attributes[k].itemSize);
  const W = sizes.reduce((a, b) => a + b, 0);
  const src = A.map((k) => geo.attributes[k].array);
  const vert = (i) => {
    const v = new Float64Array(W);
    let o = 0;
    A.forEach((k, j) => {
      for (let c = 0; c < sizes[j]; c++) v[o++] = src[j][i * sizes[j] + c];
    });
    return v;
  };
  const lerp = (a, b, t) => {
    const v = new Float64Array(W);
    for (let c = 0; c < W; c++) v[c] = a[c] + (b[c] - a[c]) * t;
    return v;
  };

  // Four bits identify the outside half spaces. If all three
  // vertices share one of them, the original triangle needs no
  // interpolation, object allocation or clipping. Mark these in a
  // compact pass over positions, once per vertex per cut.
  const count = geo.attributes.position.count;
  const position = geo.attributes.position.array;
  const cutters = holes.map((h) => {
    const ax = Math.cos(h.ry),
      az = -Math.sin(h.ry),
      bx = Math.sin(h.ry),
      bz = Math.cos(h.ry); // local +x, +z in world
    const L = (v) => {
      const dx = v[0] - h.x,
        dz = v[2] - h.z;
      return [dx * ax + dz * az, dx * bx + dz * bz];
    };
    const planes = [
      [(p) => h.x0 - p[0]],
      [(p) => p[0] - h.x1],
      [(p) => p[0] - h.x0, (p) => h.x1 - p[0], (p) => h.z0 - p[1]],
      [(p) => p[0] - h.x0, (p) => h.x1 - p[0], (p) => p[1] - h.z1],
    ];

    const masks = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      const dx = position[3 * i] - h.x,
        dz = position[3 * i + 2] - h.z;
      const x = dx * ax + dz * az,
        z = dx * bx + dz * bz;
      masks[i] = (x <= h.x0 ? 1 : 0) | (x >= h.x1 ? 2 : 0) | (z <= h.z0 ? 4 : 0) | (z >= h.z1 ? 8 : 0);
    }
    return { h, L, planes, masks };
  });
  const idx = geo.index.array;
  const index = [],
    extra = [];
  function cut(tris, { h, L, planes }) {
    const out = [];
    for (const tri of tris) {
      const ls = tri.map((r) => L(r.v));
      const mnx = Math.min(...ls.map((q) => q[0])),
        mxx = Math.max(...ls.map((q) => q[0]));
      const mnz = Math.min(...ls.map((q) => q[1])),
        mxz = Math.max(...ls.map((q) => q[1]));
      if (mxx <= h.x0 || mnx >= h.x1 || mxz <= h.z0 || mnz >= h.z1) {
        out.push(tri);
        continue;
      }
      for (const region of planes) {
        let poly = tri.map((r) => ({ v: r.v, i: r.i }));
        for (const f of region) {
          const next = [];
          for (let k = 0; k < poly.length; k++) {
            const a = poly[k],
              b = poly[(k + 1) % poly.length];
            const fa = f(L(a.v)),
              fb = f(L(b.v));
            if (fa >= 0) next.push(a);
            if (fa >= 0 !== fb >= 0) next.push({ v: lerp(a.v, b.v, fa / (fa - fb)), i: -1 });
          }
          poly = next;
          if (poly.length < 3) break;
        }
        for (let k = 1; k + 1 < poly.length; k++) out.push([poly[0], poly[k], poly[k + 1]]);
      }
    }
    return out;
  }

  for (let t = 0; t < idx.length; t += 3) {
    const i = idx[t],
      j = idx[t + 1],
      k = idx[t + 2];
    let part;
    for (const cutter of cutters) {
      const m = cutter.masks;
      if (m[i] & m[j] & m[k]) continue;
      part ??= [
        [
          { i, v: vert(i) },
          { i: j, v: vert(j) },
          { i: k, v: vert(k) },
        ],
      ];
      part = cut(part, cutter);
      if (!part.length) break;
    }
    if (!part) {
      index.push(i, j, k);
      continue;
    }
    // Preserve the original traversal and the shared edge vertex
    // indices introduced by each individual clipped polygon.
    for (const tri of part)
      for (const r of tri) {
        if (r.i < 0) {
          r.i = count + extra.length;
          extra.push(r.v);
        }
        index.push(r.i);
      }
  }
  const n0 = count;
  A.forEach((k, j) => {
    const size = sizes[j],
      arr = new Float32Array((n0 + extra.length) * size);
    arr.set(src[j].subarray(0, n0 * size));
    let o = sizes.slice(0, j).reduce((a, b) => a + b, 0);
    extra.forEach((v, e) => {
      for (let c = 0; c < size; c++) arr[(n0 + e) * size + c] = v[o + c];
    });
    geo.setAttribute(k, new THREE.BufferAttribute(arr, size));
  });
  geo.setIndex(index);
}
