import * as T from 'three';
import { Rng } from '../core/rng.js';

// Paired fans growing from the same thicket. Each whip starts below
// grade, tapers across a knuckle and supports four sprays. The lower
// leaves spread towards gaps, the leaders extend above the crown.
// The distant model still uses the same stem directions and attachments.
export function thicket() {
  const rng = new Rng(193404);
  const cane = mesh(),
    near = mesh(),
    far = mesh();
  const up = new T.Vector3(0, 1, 0);
  const stems = [],
    joints = [];
  const sides = [
    [
      [0.5, 0.24],
      [1, 0.99],
      [0.81, 0.87],
    ],
    [
      [0.12, 0.55],
      [1, 1],
      [0.6, 0.79],
    ],
  ];
  function mesh() {
    const p = [],
      n = [],
      uv = [],
      color = [],
      indices = [];
    function put(P, N, U, V, R, G, B) {
      p.push(P.x, P.y, P.z);
      n.push(N.x, N.y, N.z);
      uv.push(U, V);
      color.push(R, G, B);
      return p.length / 3 - 1;
    }
    function face(a, b, c) {
      indices.push(a, b, c);
    }
    function finish() {
      const g = new T.BufferGeometry();
      for (const [key, buf, d] of [
        ['position', p, 3],
        ['normal', n, 3],
        ['uv', uv, 2],
        ['color', color, 3],
      ])
        g.setAttribute(key, new T.Float32BufferAttribute(buf, d));
      g.setIndex(indices);
      return g;
    }
    return { put, face, finish };
  }
  function wood(path) {
    const radius = [0.019, 0.012, 0.0045],
      d = new T.Vector3();
    for (let i = 0; i < 3; i++) {
      d.subVectors(path[Math.min(2, i + 1)], path[Math.max(0, i - 1)]).normalize();
      const x = new T.Vector3().crossVectors(d, up).normalize();
      for (let j = 0; j < 4; j++) {
        const N = x.clone().applyAxisAngle(d, (j * 2 * Math.PI) / 3);
        const P = path[i].clone().addScaledVector(N, radius[i]);
        const q = 0.32 + i * 0.19;
        const k = cane.put(P, N, j * 0.061, 0.34 * i, 0.96 * q, 0.85 * q, 0.79 * q);
        if (i && j) {
          cane.face(k - 5, k - 4, k);
          cane.face(k - 5, k, k - 1);
        }
      }
    }
  }
  function shoot(src, axis, angle, reach, depth, span, layer, light, small) {
    const width = new T.Vector3().crossVectors(up, axis).normalize().applyAxisAngle(axis, angle);
    const normal = new T.Vector3(),
      direction = axis.clone();
    const p = src.clone();
    // Spread the centre row and curl the tip. The UV cut at each
    // height just clears the outline of the leaf texture.
    for (const isFar of small ? [false] : [false, true]) {
      const rows = isFar ? 1 : 2;
      const target = isFar ? far : near;
      for (let i = 0; i <= rows; i++) {
        const t = i / rows;
        const s = reach * t * (isFar ? 1.21 : 1);
        const drop = depth * t * t;
        const stride = span * (isFar ? 1.32 : 1);
        for (let j = 0; j <= 1; j++) {
          const u = (j ? 1 : -1) * (isFar ? 1 : sides[layer][i][j]);
          p.copy(src)
            .addScaledVector(direction, s)
            .addScaledVector(width, stride * u);
          // A low fan twists into the ground easily. Roll both sides
          // together and lift only the free tip. At t=0 interpolation
          // through the petiole still lands on the supporting cane.
          const centreY = Math.max(0.041, src.y + direction.y * s - drop);
          const rise = width.y * stride;
          p.y = centreY + u * Math.sign(rise) * Math.min(Math.abs(rise), centreY - 0.022);
          normal
            .set(p.x * 1.3, 0.36 + 0.91 * (p.y - 0.45), p.z * 1.3)
            .addScaledVector(axis, 0.22)
            .normalize();
          const value = light * (isFar ? 0.76 : 1) * (0.37 + 0.37 * t + 0.44 * Math.max(0, p.y - 0.23));
          const k = target.put(
            p,
            normal,
            (layer + 0.5 + u * 0.5) * 0.5,
            1 - t,
            value * (0.69 + 0.27 * t),
            value * (1.09 - 0.16 * t),
            value * (0.79 + 0.22 * p.y)
          );
          if (i && j) {
            target.face(k - 3, k - 2, k - 1);
            target.face(k - 1, k - 2, k);
          }
        }
      }
    }
  }
  for (let k = 0; k < 9; k++) {
    const a = k * 2.39996 + rng.float(-0.09, 0.09);
    const r = k === 8 ? 0.085 : rng.float(0.22, 0.47);
    const out = new T.Vector3(Math.sin(a), 0, Math.cos(a));
    const side = new T.Vector3(-out.z, 0, out.x);
    const root = out.clone().multiplyScalar(0.063).setY(-0.02);
    const peak = out
      .clone()
      .multiplyScalar(r)
      .setY(k === 8 ? 0.956 : 1.05 - r * 1.04 + rng.float(-0.16, 0.086));
    const limb = root
      .clone()
      .lerp(peak, 0.53)
      .addScaledVector(side, rng.float(-0.07, 0.07))
      .addScaledVector(out, -0.043);
    stems.push([root, limb, peak]);
    wood(stems.at(-1));
    // Younger basal growth splays between the whips. These darker
    // leaves meet the soil rather than opening up a hole under the bush.
    if (k !== 8) {
      const low = limb.clone().lerp(root, 0.39);
      const d = out
        .clone()
        .addScaledVector(side, 0.87)
        .setY(0.56 + (k % 3) * 0.15)
        .normalize();
      const minor = k % 2 === 1;
      joints.push({ src: low, layer: 0, minor });
      shoot(low, d, k * 0.37, 0.69, 0.34, 0.31, 0, 0.8, minor);
    }
    for (let j = 0; j < 4; j++) {
      const src = j < 2 ? limb : peak;
      const angle = a + (j === 0 ? -1.36 : j === 1 ? 1.09 : j === 2 ? -0.57 : 0.33) + rng.float(-0.25, 0.25);
      const dir = new T.Vector3(
        Math.sin(angle),
        j < 2 ? rng.float(0.61, 1.29) : j === 2 ? rng.float(0.38, 1.09) : rng.float(0.81, 1.46),
        Math.cos(angle)
      ).normalize();
      const dist = rng.float(0.54, 0.78) * (k === 8 ? 0.81 : 1);
      const angleSide = rng.float(-1.42, 1.42) * (j < 2 ? 0.93 : 1);
      const depth = dist * rng.float(0.18, 0.68) * (j < 2 ? 0.51 : j === 3 ? 0.69 : 1);
      const span = dist * rng.float(0.46, 0.564);
      const layer = j === 2 ? 1 : 0;
      const minor = j === 2 || (j === 0 && k % 3 !== 0) || (j === 1 && k % 2 === 0);
      joints.push({ src, layer, minor });
      shoot(src, dir, angleSide, dist, depth, span, layer, rng.float(0.82, 1.08), minor);
    }
  }
  return { cane: cane.finish(), near: near.finish(), far: far.finish(), stems, joints };
}
