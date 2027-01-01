import { brushReach } from './brush.js';
// Side planes of a rectangular view. The stored bounds remain valid over
// movement to the next gather and a rotation of 7 degrees. Check all
// four plane normals (roll matters as well as yaw). Near and far clipping
// stay with the renderer. update() allocates no per-instance objects.
const turn = 0.1222;
const minCos = Math.cos(turn);
const slip = 2 * Math.sin(turn / 2) + 0.0002;

export function directionPlanes(camera, planes) {
  const m = camera.matrixWorld.elements;
  const p = camera.projectionMatrix.elements;
  for (let i = 0; i < 4; i++) {
    const axis = i < 2 ? 0 : 4;
    const sign = i & 1 ? 1 : -1;
    const scale = sign * (axis ? p[5] : p[0]);
    const z = sign * (axis ? p[9] : p[8]) - 1;
    const norm = 1 / Math.hypot(scale, z);
    for (let k = 0; k < 3; k++) planes[i * 3 + k] = (m[axis + k] * scale + m[8 + k] * z) * norm;
  }
}

export function changedView(a, b) {
  for (let i = 0; i < 12; i += 3)
    if (a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2] < minCos) return true;
  return false;
}

export function meetsView(planes, x, y, z, r, distanceSquared) {
  // A change in an inward-facing normal by angle α can increase the
  // signed distance by at most 2 sin(α/2) times the eye distance.
  const pad = r + slip * Math.sqrt(distanceSquared);
  for (let j = 0; j < 12; j += 3) {
    if (planes[j] * x + planes[j + 1] * y + planes[j + 2] * z < -pad) return false;
  }
  return true;
}

// These clumps rotate about Y and scale independently in height. Compute
// one radius per clump, including the largest possible wind displacement.
// Position attributes describe the whole tuft, including its buried foot.
// The same fade distance is used by patchMaterial in the fragment shader.
export function tuftBounds(matrices, levels, { sway, flutter = 0, brush = false, rooted = false }) {
  let radius = 0,
    height = 0,
    top = 0;
  for (const level of levels)
    for (const { geometry } of level.parts) {
      const p = geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        radius = Math.max(radius, Math.hypot(p.getX(i), p.getZ(i)));
        top = Math.max(top, p.getY(i));
        height = Math.max(height, Math.abs(p.getY(i)));
      }
    }
  // wind strength <= 3, unit wind plus jitter of length <= .53√2 × .35
  const push = 3.79,
    bend = sway * top * top;
  const drift = push * bend,
    bow = 0.08 * push * push * bend;
  const tip = flutter * top * 2.6;
  const r = new Float32Array(matrices.length / 16);
  for (let i = 0; i < r.length; i++) {
    const j = i * 16;
    const xz = Math.hypot(matrices[j], matrices[j + 2]),
      y = Math.abs(matrices[j + 5]);
    // M10 and M12 hold the height change over a metre of local
    // grass. Bound the resulting extra rise during a gust as well.
    const shear = Math.hypot(matrices[j + 1], matrices[j + 9]);
    const slope = shear / Math.max(0.01, xz);
    r[i] =
      Math.hypot(
        xz * radius + drift,
        y * Math.max(height, bow + Math.max(0, height - top)) + slope * (xz * radius + (rooted ? 0 : drift))
      ) +
      tip * (Math.max(xz, y) + shear) +
      (brush && !rooted ? 1.22 * brushReach * slope : 0) +
      (brush ? 1.22 * brushReach : 0) +
      0.015;
  }
  return r;
}
