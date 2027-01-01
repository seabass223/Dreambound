// The cap mesh is a fan of strips. A point within one angular sector
// has the same radial coordinate in both its basis vectors, since all
// rings are scaled copies of the rim. Solve for that strip directly,
// then test the original float vertices, without resampling the terrain.
// Along shared edges use the BVH's exact tie-breaking order instead.
export function capHeight(stack, position) {
  const { cx, cz, top, segs, rings } = stack;
  const ceiling = top + 200,
    scale = segs / (2 * Math.PI);
  const edge = rings * segs;
  const rim = new Float64Array(segs * 2);
  for (let j = 0; j < segs; j++) {
    const a = 3 * (edge + j),
      b = 3 * (edge + ((j + 1) % segs));
    const ax = position[a] - cx,
      az = position[a + 2] - cz,
      bx = position[b] - cx,
      bz = position[b + 2] - cz;
    const inv = 1 / (ax * bz - az * bx);
    rim[2 * j] = (bz - az) * inv;
    rim[2 * j + 1] = (ax - bx) * inv;
  }
  // The same double-sided, watertight test as Ray.intersectTriangle
  // for (0,-1,0), retaining the order of all floating point operations.
  function hit(x, z, a, b, c) {
    const ax = position[a] - x,
      az = position[a + 2] - z;
    const bx = position[b] - x,
      bz = position[b + 2] - z;
    const xx = position[c] - x,
      zz = position[c + 2] - z;
    const u = xx * bz - zz * bx,
      v = ax * zz - az * xx,
      w = bx * az - bz * ax;
    if (!((u > 0 && v > 0 && w > 0) || (u < 0 && v < 0 && w < 0))) return;
    const n = u + v + w;
    if (Math.min(Math.abs(u), Math.abs(v), Math.abs(w)) < Math.abs(n) * 1e-9) return;
    const height =
      u * (position[a + 1] - ceiling) + v * (position[b + 1] - ceiling) + w * (position[c + 1] - ceiling);
    return ceiling - -height / n;
  }
  return (x, z) => {
    const dx = x - cx,
      dz = z - cz;
    const j0 = Math.floor(Math.atan2(dz, dx) * scale);
    const j = j0 < 0 ? j0 + segs : j0;
    const radial = dx * rim[2 * j] + dz * rim[2 * j + 1];
    if (radial > 1.0001) return null;
    const i = Math.floor(rings * Math.pow(radial, 1 / 0.92));
    if (i < 0 || i >= rings || !Number.isFinite(i)) return;
    const a = 3 * (i * segs + j),
      b = 3 * (i * segs + ((j + 1) % segs)),
      stride = 3 * segs;
    return hit(x, z, a, b, a + stride) ?? hit(x, z, b, b + stride, a + stride);
  };
}
