import * as THREE from 'three';
import { Rng } from '../core/rng.js';

// The old paving was a set of boxes, each UV-mapped with an entire sheet
// of bricks. Build the voussoirs to the actual arc of each course. The
// survey of missing stones, heights and tilts is kept in stacks/end.js.
export function copingStone(radius, count, course, id, tint) {
  const rng = new Rng(107 * course + id + 143);
  const offsetU = rng.next(),
    offsetV = rng.next();
  const warm = rng.float(0.56, 0.85),
    light = [1, 0.73, 0.81, 0.87, 0.62, 1.07][course] ?? 1;
  // A distinct chip on one or two corners, a narrow worn bevel elsewhere.
  const corners = Array.from({ length: 4 }, () => rng.float(0.006, 0.024));
  corners[id % 4] *= 1.55;
  const joint = rng.float(0.004, 0.01);
  const slope = rng.float(-0.006, 0.006);
  // Order the outline clockwise in xz (upward-facing), in the stone's
  // local frame. x follows the ring and z points away from the shaft.
  const row = (inset, y, k) => {
    const d = 0.104 - inset;
    const loop = [];
    for (const [i, sign, outer] of [
      [0, -1, -1],
      [1, -1, 1],
      [2, 1, 1],
      [3, 1, -1],
    ]) {
      const z = outer * d;
      const x = Math.tan(Math.PI / count) * (radius + z) - joint - inset;
      const chip = corners[i];
      const a = [sign * (x - chip), y + slope * sign, z, k];
      const b = [sign * x, y + slope * sign, z - outer * chip, k];
      if (sign === outer) loop.push(a, b);
      else loop.push(b, a);
    }
    return loop;
  };
  const foot = row(0, -0.032, 0.28),
    shoulder = row(0, 0.039, 0.62);
  const top = row(rng.float(0.008, 0.018), 0.054, 1);
  const position = [],
    color = [],
    uv = [],
    idx = [];
  const face = (points) => {
    const start = position.length / 3;
    for (const [x, y, z, k] of points) {
      const a = k * light * tint;
      position.push(x, y, z);
      color.push(a * 1.18, a * warm * 1.16, a * (0.99 - warm * 0.35));
      uv.push(offsetU + x * 1.14 + y * 0.76, offsetV + z * 1.14 + y * 0.65);
    }
    for (let j = 2; j < points.length; j++) idx.push(start, start + j - 1, start + j);
  };
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    face([foot[i], foot[j], shoulder[j], shoulder[i]]);
    face([shoulder[i], shoulder[j], top[j], top[i]]);
  }
  face(top);
  const geo = new THREE.BufferGeometry();
  for (const [name, array] of Object.entries({ position, uv, color }))
    geo.setAttribute(name, new THREE.Float32BufferAttribute(array, name === 'uv' ? 2 : 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
