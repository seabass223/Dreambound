// The builders hand us unindexed, world-space triangles. Fuse
// coincident vertices at the same millimetre tolerance, in the same
// order as mergeVertices, before the BVH sees them. This path uses
// typed arrays instead of making one string key per triangle corner.
import * as T from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export function colliderMesh(parts) {
  let count = 0;
  for (const g of parts) {
    const p = g.attributes.position;
    if (
      g.index ||
      p.isInterleavedBufferAttribute ||
      p.normalized ||
      p.itemSize !== 3 ||
      !(p.array instanceof Float32Array) ||
      Object.keys(g.attributes).length !== 1
    )
      return mergeVertices(mergeGeometries(parts, false), 0.001);
    count += p.count;
  }
  // An index of zero means unoccupied. Store first-use indices + 1.
  // Compare all three quantised coordinates before accepting a match.
  // Even widely separated terrain must never weld on a hash collision.
  const table = new Uint32Array(2 ** Math.ceil(Math.log2(Math.max(4, 1.6 * count))));
  const mask = table.length - 1;
  const positions = new Float32Array(count * 3),
    ids = new Uint32Array(count);
  let total = 0,
    cursor = 0;
  for (const g of parts) {
    const a = g.attributes.position.array;
    for (let j = 0; j < a.length; j += 3) {
      const x = a[j],
        y = a[j + 1],
        z = a[j + 2];
      // Same asymmetric truncation at zero as Three's BufferGeometryUtils.
      const ix = Math.trunc(x * 1000 + 0.5),
        iy = Math.trunc(y * 1000 + 0.5),
        iz = Math.trunc(z * 1000 + 0.5);
      let k = (Math.imul(73856093, ix) ^ Math.imul(19349663, iy) ^ Math.imul(83492791, iz)) & mask;
      while (table[k]) {
        const offset = 3 * (table[k] - 1);
        if (
          Math.trunc(positions[offset] * 1000 + 0.5) === ix &&
          Math.trunc(positions[offset + 1] * 1000 + 0.5) === iy &&
          Math.trunc(positions[offset + 2] * 1000 + 0.5) === iz
        )
          break;
        k = (k + 1) & mask;
      }
      if (!table[k]) {
        const start = 3 * total;
        table[k] = ++total;
        positions[start] = x;
        positions[start + 1] = y;
        positions[start + 2] = z;
      }
      ids[cursor++] = table[k] - 1;
    }
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(positions.slice(0, total * 3), 3));
  out.setIndex(new T.BufferAttribute(total <= 65535 ? new Uint16Array(ids) : ids, 1));
  return out;
}
