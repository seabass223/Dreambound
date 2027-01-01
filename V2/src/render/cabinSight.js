import { Box3, Vector3 } from 'three';

// Conservative visibility through the cabin's doors and windows. Dimensions
// come from build_shell() in tools/blender/cabin_design.py. Use separate tests for
// the reusable instance gathers and this frame's exact player view.
const openings = {
  // [perpendicular axis, plane, outward sign, horizontal limits, heights].
  // 0 is an X plane with horizontal coordinates along Z, 1 is a Z plane.
  bed: [
    [0, 2.4, -1, 0.55, 1.45, -0.05, 2.2],
    [0, 6.25, 1, 1.1, 2.9, 2.6, 3.6],
    [1, 4.25, 1, 3.4, 5.3, 0.75, 2.6],
  ],
  bath: [
    [0, 2.4, -1, -1.55, -0.7, -0.05, 2.2],
    [0, 6.25, 1, -3.3, -1.7, 0.95, 2.35],
    [1, -4.25, -1, 3.5, 4.7, 1.55, 2.55],
  ],
  great: [
    [0, -6.3, -1, -4.25, 4.25, 0, 6.3],
    [0, 2.4, 1, 0.55, 1.45, -0.05, 2.2],
    [0, 2.4, 1, -1.55, -0.7, -0.05, 2.2],
    [1, -4.25, -1, -5.6, -3.4, 0.55, 2.65],
    [1, -4.25, -1, -1.95, -0.45, -0.05, 2.87],
    [1, -4.25, -1, 0.1, 1.9, 0.85, 2.65],
    [1, 4.25, 1, -1.15, 0.15, 1.15, 2.45],
  ],
};

const step = 0.12;
const pad = step + 0.09;
function low(u, d) {
  // Widen all four sides to cover small changes of eye position between
  // instance gathers, including translations normal to the window plane.
  return (u - pad) / (d + (u > pad ? pad : -pad));
}

export function cabinSight(origin, meta) {
  const planes = openings.great.map(() => new Float64Array(11));
  const x0 = origin.x + meta.houseDX,
    y0 = origin.y + meta.floorY,
    z0 = origin.z;
  const walls = new Box3(),
    rect = new Box3(),
    point = new Vector3();
  const usable = new Uint8Array(planes.length);
  const sight = {
    // The instance grid reuses its gather over several frames, including
    // changes of view direction. Only narrow the separate box test by FOV.
    project(eye, frustum) {
      point.copy(eye);
      const living = sight.room === openings.great,
        bed = sight.room === openings.bed;
      walls.min.set(x0 + (living ? -6.3 : 2.4), y0, z0 + (bed ? -0.3 : -4.25));
      walls.max.set(x0 + (living ? 2.4 : 6.25), y0 + 6.3, z0 + (living || bed ? 4.25 : -0.3));
      walls.expandByScalar(pad);
      for (let i = 0; i < sight.room.length; i++) {
        const [axis, wall, , a, b, c, e] = sight.room[i];
        rect.min.set(x0 + (axis ? a : wall), y0 + c, z0 + (axis ? wall : a));
        rect.max.set(x0 + (axis ? b : wall), y0 + e, z0 + (axis ? wall : b));
        usable[i] = !frustum || frustum.intersectsBox(rect.expandByScalar(pad));
      }
      return sight.box;
    },
    box(box) {
      // Furniture, floors and the shell may straddle a partition.
      if (box.intersectsBox(walls)) return true;
      const { min, max } = box;
      const dx = (min.x + max.x) * 0.5 - point.x,
        dy = (min.y + max.y) * 0.5 - point.y,
        dz = (min.z + max.z) * 0.5 - point.z;
      const ex = (max.x - min.x) * 0.5 + 0.025,
        ey = (max.y - min.y) * 0.5 + 0.025,
        ez = (max.z - min.z) * 0.5 + 0.025;
      for (let i = 0; i < sight.room.length; i++) {
        if (!usable[i]) continue;
        const p = planes[i],
          u = p[0] ? dx : dz,
          depth = p[1] * (p[0] ? dz : dx);
        const eu = p[0] ? ex : ez,
          ed = p[0] ? ez : ex;
        if (depth + ed < p[2] - pad) continue;
        if (p[3] * depth - u > eu + ed * Math.abs(p[3]) || p[5] * depth + u > eu + ed * Math.abs(p[5])) continue;
        if (p[7] * depth - dy > ey + ed * Math.abs(p[7]) || p[9] * depth + dy > ey + ed * Math.abs(p[9])) continue;
        return true;
      }
      return false;
    },
    step,
    room: null,
    contains(dx, dy, dz, radius) {
      const r = radius + step;
      for (let i = 0; i < sight.room.length; i++) {
        const p = planes[i];
        const u = p[0] ? dx : dz,
          depth = p[1] * (p[0] ? dz : dx);
        if (depth + r < p[2]) continue;
        if (p[3] * depth - u > p[4] * r || p[5] * depth + u > p[6] * r) continue;
        if (p[7] * depth - dy > p[8] * r || p[9] * depth + dy > p[10] * r) continue;
        return true;
      }
      return false;
    },
  };
  return (camera) => {
    const x = camera.x - x0,
      z = camera.z - z0,
      y = camera.y - y0;
    if (!(x > -5.98 && x < 5.95 && Math.abs(z) < 3.95 && y > 0.25 && y < 2.9)) return null;
    const room =
      x < 2.08 ? openings.great : x > 2.72 ? (z > -0.01 ? openings.bed : z < -0.6 ? openings.bath : null) : null;
    if (!room) return null;
    sight.room = room;
    for (let i = 0; i < room.length; i++) {
      const [axis, wall, sign, a, b, c, e] = room[i];
      const u = axis ? x : z,
        d = sign * (wall - (axis ? z : x));
      const p = planes[i];
      p[0] = axis;
      p[1] = sign;
      p[2] = d;
      p[3] = low(a - u, d);
      p[5] = low(u - b, d);
      p[7] = low(c - y, d);
      p[9] = low(y - e, d);
      for (let j = 3; j < 11; j += 2) p[j + 1] = Math.sqrt(1 + p[j] * p[j]);
    }
    return sight;
  };
}
