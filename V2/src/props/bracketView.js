// One batch for the whole tree, including close shots of the rippled lip.
// Only the index prefix is dynamic. Every version retains its exact anchor,
// both corners where the lip enters the bark, and the original UVs.
import * as T from 'three';
import { atmo } from '../render/atmosphere.js';

function weave({ start, cols }, step, rows) {
  const corners = [];
  const half = cols / 2;
  // Keep the exact peak and symmetrical sampling for both shell sizes.
  const stops = [0];
  for (let k = step; k < half; k += step) stops.push(k);
  stops.push(
    half,
    ...stops
      .slice()
      .reverse()
      .map((k) => cols - k)
  );
  for (let i = 1; i < rows.length; i++) {
    const a = start + rows[i - 1] * (cols + 1),
      b = start + rows[i] * (cols + 1);
    for (let j = 1; j < stops.length; j++) {
      const v = stops[j - 1],
        w = stops[j];
      corners.push(a + v, b + v, a + w, a + w, b + v, b + w);
    }
  }
  return Uint16Array.from(corners);
}
const middle = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  distant = [0, 2, 5, 7, 8, 9, 11, 12];
function fans(geo, clusters) {
  const { position: p } = geo.attributes,
    src = geo.index.array;
  const v = new T.Vector3();
  let origin = 0;
  return clusters.map(({ start, cols, span }) => {
    const box = new T.Box3();
    for (let i = start; i < start + 13 * (cols + 1); i++) box.expandByPoint(v.fromBufferAttribute(p, i));
    const s = box.getBoundingSphere(new T.Sphere());
    s.radius += 0.012;
    const item = {
      s,
      span,
      state: -1,
      levels: [
        null,
        weave({ start, cols }, cols === 18 ? 3 : 5, distant),
        weave({ start, cols }, 2, middle),
        src.slice(origin, origin + cols * 72),
      ],
    };
    origin += cols * 72;
    return item;
  });
}

// A solid portion of the sequoia behind the recessed lift. The VIEW
// is in tree space. Test a circular cross section of the whole viewing
// cone to the little sphere. No culling through the door or above the
// solid portion, even when looking down from the security camera.
function covered(eye, s) {
  const x = s.center.x - eye.x,
    z = s.center.z - eye.z;
  const length = x * x + z * z;
  if (length < 1) return false;
  const closest = -(eye.x * x + eye.z * z) / length;
  if (closest <= 0 || closest >= 1) return false;
  // The local bounding cylinder is smaller than the trunk, and entirely
  // outside the rectangular cutout in each tested cross section.
  for (let i = -1; i <= 1; i++) {
    const t = closest + i * 0.16;
    if (t <= 0 || t >= 1) continue;
    const r = t * s.radius;
    const u = eye.x + x * t,
      v = eye.z + z * t;
    if (v + r > -0.55 && Math.abs(u) - r < 2.12) continue;
    const y = eye.y + (s.center.y - eye.y) * t;
    if (y - r < 0.01 || y + r > 8) continue;
    if (u * u + v * v < (2.72 - r) * (2.72 - r)) return true;
  }
  return false;
}

export function bracketView(geo, clusters) {
  const array = geo.index.array,
    groups = fans(geo, clusters);
  const inverse = new T.Matrix4(),
    clip = new T.Matrix4(),
    eye = new T.Vector3(),
    frustum = new T.Frustum();
  const index = geo.index.setUsage(T.DynamicDrawUsage);
  let count = 0;
  return function select(cam, matrix, pixels = atmo.uPxH.value) {
    inverse.copy(matrix).invert();
    eye.setFromMatrixPosition(cam.matrixWorld).applyMatrix4(inverse);
    frustum.setFromProjectionMatrix(
      clip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(matrix)
    );
    const factor = cam.projectionMatrix.elements[5] * pixels;
    let changed = false;
    for (const group of groups) {
      const { s, span, state } = group;
      let next = 0;
      if (frustum.intersectsSphere(s) && !covered(eye, s)) {
        const diameter = (span * factor) / Math.max(0.03, s.distanceToPoint(eye));
        next = diameter > (state === 3 ? 40 : 46) ? 3 : diameter > (state >= 2 ? 12 : 15) ? 2 : 1;
      }
      if (next !== state) {
        changed = true;
        group.state = next;
      }
    }
    if (changed) {
      count = 0;
      for (const group of groups) {
        if (!group.state) continue;
        const idx = group.levels[group.state];
        array.set(idx, count);
        count += idx.length;
      }
      if (count) {
        index.clearUpdateRanges();
        index.addUpdateRange(0, count);
        index.needsUpdate = true;
      }
    }
    return count;
  };
}
