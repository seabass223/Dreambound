import { BackSide, Box3, Matrix4, Vector3 } from 'three';

// The directional light writes only back faces to its depth texture.
// Bound the unit face normals of each strip. The minimum dot product
// with the direction to the sun is attained at one of eight corners.
// Positive throughout means the rasterizer would reject every face.
// No change in silhouette, topology, stair openings or shadow bias.
export function faceBounds(table, position) {
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  for (const piece of table.pieces) {
    const ii = piece.indices;
    const box = new Box3();
    for (let j = 0; j < ii.length; j += 3) {
      a.fromBufferAttribute(position, ii[j]);
      b.fromBufferAttribute(position, ii[j + 1]).sub(a);
      c.fromBufferAttribute(position, ii[j + 2]).sub(a);
      const edge = Math.max(b.length(), c.length());
      b.cross(c);
      const area = b.length();
      // Preserve long slivers and the centre fan at its degenerate
      // pole. Keep marginal faces even at very low sun angles.
      if (area < Math.max(1e-6, 0.026 * edge)) {
        box.makeEmpty();
        break;
      }
      box.expandByPoint(b.multiplyScalar(1 / area));
    }
    if (!box.isEmpty()) piece.faces = box;
  }
}
export function facesLight({ min, max }, dir) {
  const { x, y, z } = dir;
  return x * (x > 0 ? min.x : max.x) + y * (y > 0 ? min.y : max.y) + z * (z > 0 ? min.z : max.z) > 0.038;
}

export function sunStrips(mesh, table, state, select) {
  const geo = mesh.geometry,
    index = geo.index,
    count = geo.drawRange.count;
  faceBounds(table, geo.attributes.position);
  const pick = select(table, 0.73);
  const inverse = new Matrix4(),
    dir = new Vector3();
  const before = mesh.onBeforeShadow,
    after = mesh.onAfterShadow;
  let applied = false;
  mesh.onBeforeShadow = function (renderer, object, eye, light, geometry, depth) {
    before.apply(this, arguments);
    // The far stand-in has its own triangle list. The regular camera
    // and the mirror use different selection buffers as well.
    if (
      !state.enabled ||
      !state.sun ||
      !light?.isOrthographicCamera ||
      depth?.side !== BackSide ||
      mesh.geometry !== geo ||
      geometry !== geo ||
      index !== geo.index ||
      geo.drawRange.count !== count ||
      geo.drawRange.start
    )
      return;
    dir.setFromMatrixColumn(light.matrixWorld, 2).transformDirection(inverse.copy(mesh.matrixWorld).invert());
    const choice = pick(light, mesh.matrixWorld, dir);
    if (choice.count === table.size) return;
    applied = true;
    if (choice.count) geo.setIndex(choice.short);
    geo.setDrawRange(0, choice.count);
  };
  mesh.onAfterShadow = function () {
    if (applied) {
      geo.setIndex(index);
      geo.setDrawRange(0, count);
      applied = false;
    }
    after.apply(this, arguments);
  };
}
