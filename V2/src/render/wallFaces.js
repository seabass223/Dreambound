// A terrain skirt is tall enough for the same bounding sphere to touch
// every camera in the world. Subdivide only its index stream. Bound the
// actual face equations in small strips so even ridges with overhangs
// can be culled without assuming the island is round or convex.
import { Box3, Vector3 } from 'three';

export function profileFaces(table, positions) {
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  for (const part of table.pieces) {
    if (!part.box) continue;
    const { indices } = part,
      centre = part.box.getCenter(new Vector3());
    const n = new Box3();
    let offset = -Infinity;
    for (let k = 0; k < indices.length; k += 3) {
      a.fromBufferAttribute(positions, indices[k]);
      b.fromBufferAttribute(positions, indices[k + 1]).sub(a);
      c.fromBufferAttribute(positions, indices[k + 2]).sub(a);
      const longest = Math.max(b.length(), c.length());
      const area = b.cross(c).length();
      // Winding is less reliable after clip-space rounding for slivers.
      if (area < Math.max(0.002, 0.038 * longest)) {
        n.makeEmpty();
        break;
      }
      b.multiplyScalar(1 / area);
      n.expandByPoint(b);
      // dot(normal,eye-a) = dot(normal,eye-centre) + dot(normal,centre-a)
      offset = Math.max(offset, -a.sub(centre).dot(b));
    }
    if (!n.isEmpty()) part.facets = { centre, n, offset };
  }
  return table;
}

// A face is visible only from its positive half-space. Retain edge-on
// triangles, including a tolerance growing with camera distance for
// floating point error and the reduced raster precision of mobile GPUs.
export function hidesFaces({ centre, n: { min, max }, offset }, eye) {
  const x = eye.x - centre.x,
    y = eye.y - centre.y,
    z = eye.z - centre.z;
  const upper = offset + x * (x > 0 ? max.x : min.x) + y * (y > 0 ? max.y : min.y) + z * (z > 0 ? max.z : min.z);
  return upper < -0.07 - 0.012 * (Math.abs(x) + Math.abs(y) + Math.abs(z));
}
