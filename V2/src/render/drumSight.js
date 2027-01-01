import { Box3, Matrix4, Vector3 } from 'three';

// The moving slit can expose a piece of the telescope at any angle.
// Treat the entire dome above the cylindrical wall as open. Inside
// that wall, an exterior observer can see the instruments only through
// the roof, door, four clerestories or service hatch. Leave the hatch
// unobstructed even with the access panel latched. Apertures use
// conservative margins at the outside radius of the 144-sided shell.
// The door is always tested open.
const openings = [0, 70, 160, 180, 200, 290].map((deg) => {
  const a = (deg * Math.PI) / 180;
  const x = Math.sin(a),
    z = -Math.cos(a);
  if (deg === 180) return { x, z, half: 0.22, bottom: 1.12, top: 1.59 };
  return { x, z, half: deg ? 0.52 : 0.83, bottom: deg ? 2.29 : -0.11, top: deg ? 3.58 : 2.66 };
});
function plane(x, y, z, d) {
  return { x, y, z, d };
}
// Positive values are inside. Test the corner furthest along
// the normal, without computing any intersections or divisions.
function hits(planes, { min, max }) {
  for (let i = 0; i < planes.length; i++) {
    const { x, y, z, d } = planes[i];
    if (x * (x < 0 ? min.x : max.x) + y * (y < 0 ? min.y : max.y) + z * (z < 0 ? min.z : max.z) + d < -0.0001)
      return false;
  }
  return true;
}
// Flip the side planes for the reverse trip. The same six holes that
// frame the instrument room from outdoors also bound the islands that
// can appear in a window when standing inside.
export function viewThroughDrum(inside = false) {
  const inv = new Matrix4(),
    eye = new Vector3();
  const active = [],
    pyramids = openings.map(() => Array.from({ length: inside ? 5 : 4 }, () => plane(0, 0, 0, 0)));
  const top = [],
    tmp = new Box3();
  const apertureBox = new Box3();
  const side = inside ? -1 : 1;
  const rim = inside ? 5.13 : 5.5,
    head = 3.69;
  let unknown = false,
    last = new Vector3(0, Infinity, 0);
  function prepare(o, viewport, world) {
    if (!inside && last.equals(o)) return;
    last.copy(o);
    const { x, y, z } = o;
    active.length = 0;
    // Never cut geometry when close enough to put the near plane
    // through the wall or when walking underneath the eyepiece.
    unknown = inside ? x * x + z * z > 4.91 ** 2 || y < 0.56 || y > 3.36 : x * x + z * z < 5.74 ** 2;
    if (unknown) return;
    for (let i = 0; i < openings.length; i++) {
      const hole = openings[i];
      const { x: nx, z: nz, half, bottom, top: height } = hole;
      const dist = side * (x * nx + z * nz - rim);
      if (viewport && inside) {
        // Enclose the opening at the interior edge of the curved wall.
        const w = Math.abs(nz) * half + Math.abs(nx) * 0.31;
        const d = Math.abs(nx) * half + Math.abs(nz) * 0.31;
        apertureBox.min.set(rim * nx - w, bottom, rim * nz - d);
        apertureBox.max.set(rim * nx + w, height, rim * nz + d);
        if (!viewport.intersectsBox(apertureBox.applyMatrix4(world))) continue;
      }
      if (dist < -0.15) continue;
      if (dist < 0.09) {
        unknown = true;
        return;
      }
      const across = x * -nz + z * nx;
      const planes = pyramids[i];
      function edge(k, tx, ty, tz, delta) {
        // For a segment from the eye to a target corner, evaluate
        // the signed aperture inequality at the plane crossing.
        const p = planes[k];
        // The 5.15 m inner cylinder cuts a chord. Its near and far
        // depths fit inside [5.06,5.20]. Use the most permissive
        // slope through this interval, even at a glancing angle.
        const span = inside ? dist + (delta < 0 ? 0.07 : -0.07) : dist;
        p.x = span * tx - side * delta * nx;
        p.y = span * ty;
        p.z = span * tz - side * delta * nz;
        p.d = -(p.x * x + p.y * y + p.z * z);
      }
      edge(0, -nz, 0, nx, across + half);
      edge(1, nz, 0, -nx, half - across);
      edge(2, 0, 1, 0, y - bottom);
      edge(3, 0, -1, 0, height - y);
      if (inside) {
        const p = planes[4];
        p.x = nx;
        p.z = nz;
        p.d = -5.02;
      }
      active.push(planes);
    }
    if (y > head) {
      const d = y - head;
      if (d < 0.09) {
        unknown = true;
        return;
      }
      // A circumscribed octagon contains the entire roof opening.
      for (let i = 0; i < 8; i++) {
        const k = (i * Math.PI) / 4,
          nx = Math.cos(k),
          nz = Math.sin(k);
        const p = (top[i] ??= plane(0, 0, 0, 0));
        p.x = -d * nx;
        p.z = -d * nz;
        p.y = x * nx + z * nz - 5.43;
        p.d = -(p.x * x + p.y * y + p.z * z);
      }
      active.push(top);
    }
  }
  function accepts(box) {
    if (unknown || box.max.y > 3.63) return true;
    if (inside) {
      // A box reaching the interior can sit in front of the wall.
      // The plateau underneath the solid floor must still meet a portal.
      const x = Math.max(0, box.min.x, -box.max.x),
        z = Math.max(0, box.min.z, -box.max.z);
      if (box.max.y > 0.17 && x * x + z * z < 5.68 ** 2) return true;
    } else {
      if (box.min.y < 0.08) return true;
      const x = Math.max(-box.min.x, box.max.x),
        z = Math.max(-box.min.z, box.max.z);
      if (x * x + z * z > 5.05 ** 2) return true;
    }
    for (let i = 0; i < active.length; i++) if (hits(active[i], box)) return true;
    return false;
  }
  function keep(box, transform) {
    return accepts(transform ? tmp.copy(box).applyMatrix4(transform) : box);
  }
  const outside = (box) => accepts(tmp.copy(box).applyMatrix4(inv));
  return {
    prepare,
    accepts,
    forView(camera, world, frustum) {
      eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inv.copy(world).invert());
      prepare(eye, frustum, world);
      return unknown ? null : inside ? outside : keep;
    },
  };
}
