import { Vector3, Matrix4 } from 'three';

// A plant or piece of furniture can be in a different room, even when
// both the eye and the target are inside the dome. Test the bundle of
// rays to its bounds against opaque parts of the walls. Doors always
// count as open, including the front door and both interior doors.
// Rectangles are inside the real plaster by at least a few cm. Leave
// the sloping roof, west gable glass, mirrors and shadow views alone.
const occluders = [
  [
    1,
    -4.32,
    -6.12,
    6.12,
    [
      [-5.6, -3.4, 0.55, 2.65],
      [-1.95, -0.45, -0.05, 2.87],
      [0.1, 1.9, 0.85, 2.65],
      [3.5, 4.7, 1.55, 2.55],
    ],
  ],
  [
    1,
    4.32,
    -6.12,
    6.12,
    [
      [-1.15, 0.15, 1.15, 2.45],
      [3.4, 5.3, 0.75, 2.6],
    ],
  ],
  [
    0,
    6.32,
    -4.14,
    4.14,
    [
      [-3.3, -1.7, 0.95, 2.35],
      [1.1, 2.9, 2.6, 3.6],
    ],
  ],
  [
    0,
    2.4,
    -4.14,
    4.14,
    [
      [0.55, 1.45, -0.05, 2.2],
      [-1.55, -0.7, -0.05, 2.2],
    ],
  ],
  [1, -0.3, 2.56, 6.14, []],
];
const margin = 0.064;

// A coordinate u(t) along the wall is an affine function of its
// endpoint at fixed depth. For an AABB on the far side of the wall,
// the extrema are at either the near or far pair of corners.
function blocked(axis, wall, start, end, windows, eye, min, max) {
  const z0 = axis ? eye.z : eye.x,
    side = wall - z0;
  const near = (axis ? min.z : min.x) - z0,
    far = (axis ? max.z : max.x) - z0;
  // Don't use a plane clipped by the camera, or a box straddling it.
  if (side > 0.24 ? near < side + 0.04 : side < -0.24 ? far > side - 0.04 : true) return false;
  const t = side / near,
    s = side / far;
  const y0 = eye.y;
  const bottom = y0 + Math.min(t * (min.y - y0), s * (min.y - y0));
  const top = y0 + Math.max(t * (max.y - y0), s * (max.y - y0));
  if (bottom < 0.06 || top > 3.02) return false;
  const u0 = axis ? eye.x : eye.z;
  const lower = (axis ? min.x : min.z) - u0;
  const higher = (axis ? max.x : max.z) - u0;
  const left = u0 + Math.min(t * lower, s * lower);
  const right = u0 + Math.max(t * higher, s * higher);
  if (left < start || right > end) return false;
  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    if (right >= w[0] - margin && left <= w[1] + margin && top >= w[2] - margin && bottom <= w[3] + margin)
      return false;
  }
  return true;
}

export function furnishings(house) {
  const { floorY, houseDX } = house.meta;
  const origin = new Vector3(houseDX, floorY, 0);
  const eye = new Vector3(),
    min = new Vector3(),
    max = new Vector3(),
    inverse = new Matrix4();
  let other;
  function visible(box) {
    if (other && !other(box)) return false;
    min.copy(box.min).sub(origin);
    max.copy(box.max).sub(origin);
    for (let i = 0; i < occluders.length; i++) {
      const p = occluders[i];
      if (blocked(p[0], p[1], p[2], p[3], p[4], eye, min, max)) return false;
    }
    return true;
  }
  return (worldEye, aperture = null) => {
    eye.copy(worldEye).applyMatrix4(inverse.copy(house.root.matrixWorld).invert()).sub(origin);
    other = aperture;
    return visible;
  };
}
