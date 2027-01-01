import * as THREE from 'three';
import { createRig } from '../render/rig.js';

const P = (...a) => new THREE.Vector3(...a);
const X = P(1, 0, 0),
  Y = P(0, 1, 0),
  Z = P(0, 0, 1);

// Model in millimetres, facing +Z. Shared topology and pigments for all
// voices. The wing unfolds at the shoulder and pronates independently,
// so each row of overlapping flight feathers travels as a rigid piece.
export function plumage(fine) {
  const positions = [],
    paint = [],
    joints = [],
    uv = [],
    indices = [];
  const rig = createRig(),
    driver = {};
  const joint = (name, parent, axis, x, y, z) => {
    const id = rig.parts.length;
    rig.parts.push({ parent, axis, pivot: P(x, y, z).multiplyScalar(0.001) });
    driver[name] = id;
    return id;
  };
  let root = joint('body', 0, X, 0, 61, 0);
  let nape = joint('neck', root, Y, 0, 114, 29);
  let head = joint('head', nape, X, 0, 118, 31);
  let lower = joint('jaw', head, X, 0, 130, 64);
  let tail = joint('tail', root, X, 0, 70, -51);
  const throat = joint('throat', head, X, 0, 120, 48);
  const eyes = [-1, 1].map((s) => joint('lids' + s, head, X, 30 * s, 136, 51));
  const ink = 0x101622,
    navy = 0x243645,
    light = 0xfff9e5,
    foot = 0x5d4134,
    tip = 0x2f2932;
  const rgb = new THREE.Color();
  const put = (id, col, v, region = 0, shade = 1) => {
    positions.push(v.x * 0.001, v.y * 0.001, v.z * 0.001);
    rgb.set(col).multiplyScalar(shade);
    paint.push(rgb.r, rgb.g, rgb.b);
    joints.push(id);
    uv.push(region, shade);
  };
  const grid = (nr, ns, point) => {
    const start = joints.length;
    for (let i = 0; i < nr; i++)
      for (let j = 0; j < ns; j++) {
        point(i, (Math.PI * 2 * j) / ns, j);
        if (!i) continue;
        const a = start + (i - 1) * ns + j,
          b = start + (i - 1) * ns + ((j + 1) % ns);
        // ring tangent cross longitudinal direction points outwards
        indices.push(a, b, a + ns, b, b + ns, a + ns);
      }
  };
  const patch = (id, col, x, y, z, rx, ry, rz, region = 0, tilt = 0, steps = 8) => {
    const rows = Math.max(3, Math.round(steps * 0.63));
    grid(rows + 1, steps, (i, a) => {
      const t = Math.PI * (i / rows - 0.5),
        h = Math.cos(t),
        v = Math.sin(t);
      const pt = P(rx * h * Math.cos(a), ry * h * Math.sin(a), rz * v);
      if (tilt) pt.applyAxisAngle(X, tilt);
      put(id, col, pt.add(P(x, y, z)), region, 0.87 + 0.13 * Math.sin(a) * h);
    });
  };
  // Sections running from rump to breast, with the light underside
  // changing into a dark mantle around each shoulder.
  const trunk = [
    [-69, 63, 1, 2],
    [-60, 69, 15, 16],
    [-36, 77, 29, 29],
    [-10, 84, 38, 39],
    [14, 87, 40, 44],
    [34, 92, 34, 41],
    [49, 97, 25, 31],
    [60, 99, 12, 16],
    [63, 98, 1, 2],
  ];
  const body = fine ? trunk : trunk.filter((_, i) => i % 2 === 0);
  grid(body.length, fine ? 20 : 9, (i, a) => {
    const [z, y, rx, ry] = body[i];
    const h = Math.sin(a),
      breast = z > 0 && h < 0.05;
    const region = breast ? 2 : h > 0.2 ? 1 : 0;
    put(
      root,
      region ? 0xffffff : h < -0.25 ? 0xe9d9bc : 0xaca787,
      P(rx * Math.cos(a), y + ry * h, z),
      region,
      (0.84 + 0.1 * h) * (0.8 + (0.2 * rx) / 40)
    );
  });
  // Crown and cheeks. The pale mask runs back from the base of the
  // bill along both cheeks below the dark eye line.
  const cap = [
    [-1, 128, 1, 1],
    [8, 128, 20, 20],
    [22, 132, 30, 29],
    [38, 132, 32.7, 32.5],
    [53, 132, 30, 28.5],
    [65, 132, 22, 19],
    [71, 130, 12, 11],
    [74, 130, 2, 2],
  ];
  const skull = fine ? cap : [cap[0], cap[2], cap[3], cap[5], cap[7]];
  grid(skull.length, fine ? 24 : 10, (i, a) => {
    const [z, y, rx, ry] = skull[i],
      c = Math.sin(a);
    const color = c > 0.46 ? navy : c > 0.17 && z > 12 ? light : c < -0.35 ? light : ink;
    put(head, color, P(rx * Math.cos(a), y + ry * c, z), 0, 0.88 + 0.12 * c);
  });
  patch(throat, 0xffffff, 0, 107, 44, 25, 19, 17, 2, 0, fine ? 11 : 6);
  function bill(id, upper) {
    const h = upper ? 1 : -1;
    const ring = [
      [64, 129, 11, 10],
      [77, 128, 6, 6],
      [93, 126, 0.35, 0.35],
    ];
    grid(ring.length, 6, (i, a) => {
      const [z, y, w, v] = ring[i];
      const s = Math.sin(a);
      const point = P(w * Math.cos(a), y + (h * s > 0 ? v * s : 0) + h * 0.43, z);
      put(id, i === 2 ? tip : upper ? 0x3a3131 : 0xbe884b, point);
    });
  }
  bill(head, true);
  bill(lower, false);
  // A narrow, convex oval, optionally swept to one side or arched.
  // Its transverse ring is kept perpendicular to the central shaft.
  function feather(id, col, from, to, width, depth, side, region = 1, bow = 0, shaft = false) {
    const dir = to.clone().sub(from).normalize();
    const normal = dir.clone().cross(side).normalize();
    const span = normal.clone().cross(dir).normalize();
    const shape = shaft ? [1, 0.85, 0.41] : fine ? [0.4, 1, 0.86, 0.6, 0.07] : [0.33, 1, 0.09];
    grid(shape.length, shaft ? 4 : fine ? 6 : 4, (i, a) => {
      const t = i / (shape.length - 1),
        k = shape[i];
      const uv = Math.sin(a),
        s = Math.cos(a);
      const pt = from
        .clone()
        .lerp(to, t)
        .addScaledVector(span, width * s * k)
        .addScaledVector(normal, uv * k * depth + bow * (4 * t - 4 * t * t));
      put(id, col, pt, region, shaft ? 1 : (0.8 + 0.2 * t) * (0.94 + 0.06 * uv));
    });
  }
  function twig(id, from, to, w, c = foot) {
    const side = Math.abs(from.x - to.x) > 0.8 * from.distanceTo(to) ? Z : X;
    feather(id, c, from, to, w, w, side, 0, 0, true);
  }
  const fan = fine ? 7 : 3;
  for (let k = 0; k < fan; k++) {
    const f = (2 * k) / (fan - 1) - 1,
      outer = Math.abs(f) > 0.9;
    feather(
      tail,
      outer ? 0xe6e0c8 : 0xb3c4d2,
      P(6 * f, 71, -43),
      P(f * 18, 52 - 5 * Math.abs(f), -157 + 9 * Math.abs(f)),
      fine ? 4.8 : 11,
      1.55,
      X,
      outer ? 0 : 1,
      1.7
    );
  }
  for (const s of [-1, 1]) {
    const eye = eyes[s > 0 ? 1 : 0];
    if (fine) {
      patch(head, 0xe3b570, s * 29.8, 136, 50, 2.5, 5.7, 6.2, 0, 0, 9);
      patch(eye, 0x130f11, s * 30.8, 136, 50, 3.45, 4.8, 5.0, 0, 0, 10);
      patch(eye, 0xe6f9ff, s * 33.9, 137.7, 51, 0.55, 1.15, 1.28, 0, 0, 6);
      patch(head, 0xebe8d7, s * 27.6, 122, 45, 3.3, 7.5, 14, 0, -0.18, 8);
      patch(head, ink, s * 29.8, 131.7, 36, 2.3, 5, 15, 0, -0.25, 8);
    }
    const leg = joint('foot' + s, 0, X, s * 16, 56, 0);
    const heel = P(s * 16, 21, -10),
      pad = P(s * 16, 1, 4);
    twig(leg, P(s * 16, 57, 0), heel, 3.6);
    twig(leg, heel, pad, 2.35);
    if (fine) {
      for (let f = -1; f <= 1; f++) {
        const knuckle = P(s * 16 + f * 6, -3, 17 - Math.abs(f) * 3);
        twig(leg, pad, knuckle, 1.6);
        twig(leg, knuckle, knuckle.clone().add(P(f, -10, 4)), 1.29, tip);
      }
      twig(leg, pad, P(s * 16, -4, -17), 1.6);
      twig(leg, P(s * 16, -4, -17), P(s * 16, -12, -20), 1.3, tip);
    }
    const x = 30 * s,
      y = 105,
      z = 19;
    const elbow = joint('flap' + s, root, Z, x, y, z);
    const wrist = joint('spread' + s, elbow, Y, x, y, z);
    const wing = joint('twist' + s, wrist, Z, x, y, z);
    const count = fine ? 8 : 4;
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const p = P(s * (31 + 4 * t), y - 15 + 25 * t, 10 - 11 * t);
      const q = P(s * (28 - 9 * t), 57 + 17 * t, -72 - 37 * Math.sin(t * 1.73));
      feather(wing, t > 0.53 ? 0xa7bbc5 : 0x8493a0, p, q, fine ? 5.5 : 11, 2.25, Y, 1, s * 9);
    }
    patch(wing, 0xefeee4, s * 33, 92, -8, 12, 21, 39, 1, -0.46, fine ? 10 : 6);
    if (fine) {
      for (let i = 0; i < 6; i++) {
        const p = P(s * (43 - i * 0.4), 82 + i * 5.2, 7 - i * 3.2);
        const q = P(s * (41 - i * 0.6), 65 + i * 5.6, -34 - i * 4.2);
        feather(wing, i % 2 ? 0xc7d1d5 : 0xe5e6da, p, q, 5.8, 2, Y, 1, s * 3);
        feather(
          wing,
          light,
          p
            .clone()
            .lerp(q, 0.72)
            .add(P(s, 0, 0)),
          q.clone().add(P(2 * s, 0, -3)),
          4,
          2,
          Y,
          0,
          s
        );
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(paint, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aPart', new THREE.Uint8BufferAttribute(joints, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  // All poses, including the swept tips at the top of the stroke.
  geo.boundingSphere = new THREE.Sphere(P(0, 0.09, 0), 0.235);
  geo.boundingBox = new THREE.Box3().setFromCenterAndSize(geo.boundingSphere.center, P(0.47, 0.47, 0.47));
  return { geo, driver, rig };
}
