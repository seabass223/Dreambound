// Steep faces along the mountain's contours. The long axis of each
// ledge is perpendicular to the downhill gradient. The embedded tail
// of the mesh ends under the original terrain. Rocks leave the mine,
// summit, trails, timber edging and tree placement entirely unchanged.
import * as T from 'three';
import { Rng, noise2 } from '../core/rng.js';
import { InstancedLod } from '../render/lod.js';
import { materials } from '../render/materials.js';

const X = new T.Vector3(),
  Z = new T.Vector3(),
  Y = new T.Vector3();
const up = new T.Vector3(0, 1, 0);
const jointY = (x, z, y) => y * 0.48 + x * 0.064 - z * 0.057 + 0.53 * noise2(0.116 * x, 0.116 * z, 408);
const folded = (x, z) => noise2(x * 0.125, z * 0.125, 3071) + noise2(x * 0.261, z * 0.261, 763) * 0.4;

export function escarpment(detailed = true) {
  const g = new T.BufferGeometry();
  const position = [],
    color = [],
    uv = [],
    index = [];
  // Uneven faces with an undercut toe. The bedding planes on either
  // side of the fracture catch thin highlights along the crest.
  const mask = detailed
    ? [
        [-0.94, -0.44],
        [-0.3, -0.95],
        [0.63, -0.88],
        [1, -0.38],
        [0.9, 0.37],
        [0.51, 0.78],
        [0.36, 0.63],
        [-0.03, 0.91],
        [-0.77, 0.74],
        [-0.98, 0.42],
      ]
    : [
        [-0.94, -0.44],
        [0.64, -0.87],
        [1, -0.38],
        [0.84, 0.53],
        [-0.03, 0.89],
        [-0.97, 0.52],
      ];
  const profile = detailed
    ? [
        [-1, 0.83, 0.92, 0, 0.35],
        [-0.13, 1.01, 1, 0.011, 0.76],
        [0.25, 0.94, 0.98, 0.02, 0.93],
        [0.34, 0.92, 0.89, 0.02, 0.75],
        [0.405, 0.94, 0.96, 0.025, 0.99],
        [0.56, 0.92, 0.85, 0.027, 1],
        [0.63, 0.81, 0.67, 0.021, 1],
      ]
    : [
        [-1, 0.82, 0.93, 0, 0.36],
        [0.21, 0.99, 1, 0.022, 0.93],
        [0.61, 0.85, 0.72, 0.021, 1],
      ];
  const rings = profile.map(([h, sx, sz, dx, value], j) =>
    mask.map(([x, z], i) => {
      const k = Math.sin(i * 1.949) * 0.066 + Math.cos(i * 4.7) * 0.057 - 0.13 * z;
      return [x * sx + dx, h + k + 0.063 * x, z * sz - 0.07 * h, value];
    })
  );
  const a = new T.Vector3(),
    b = a.clone(),
    c = a.clone(),
    d = a.clone();
  function triangle(A, B, C) {
    d.crossVectors(b.fromArray(B).sub(a.fromArray(A)), c.fromArray(C).sub(a)).normalize();
    const q = position.length / 3;
    index.push(q, q + 1, q + 2);
    const flat = Math.abs(d.y) > 0.66,
      right = Math.abs(d.x) > Math.abs(d.z);
    for (const [x, y, z, v] of [A, B, C]) {
      position.push(x, y, z);
      // Every ledge shares the cliff material. Choose a stable projection
      // per facet rather than stretching the top across the fracture edge.
      uv.push((flat || !right ? x : z) * 0.69 + 0.083 * y, (flat ? z : y) * 0.63 - 0.042 * x);
      const k = 0.74 * v;
      color.push(k * 0.83, k * 0.94, k * 1.19);
    }
  }
  for (let i = 0; i < mask.length; i++) {
    const j = (i + 1) % mask.length;
    for (let k = 1; k < rings.length; k++) {
      triangle(rings[k - 1][i], rings[k][i], rings[k - 1][j]);
      triangle(rings[k][i], rings[k][j], rings[k - 1][j]);
    }
    triangle(rings.at(-1)[i], [-0.14, 0.69, -0.09, 1.1], rings.at(-1)[j]);
    triangle(rings[0][i], rings[0][j], [0, -1, 0, 0.24]);
  }
  for (const [name, data] of Object.entries({ position, color, uv }))
    g.setAttribute(name, new T.Float32BufferAttribute(data, name === 'uv' ? 2 : 3));
  g.setIndex(index);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export function terraces(ctx, stack, trail, spur, mine, sx, sz) {
  const rng = new Rng(44279),
    P = new T.Vector3(),
    matrix = new T.Matrix4();
  const matrices = [],
    colors = [],
    q = {};
  const centre = new T.Vector3();
  const anchors = [];
  // Sample in thin seams. Leave distinct aprons of loose sand between
  // bands and let narrow shelves turn the corner around each peak.
  for (let i = 0; i < 1820; i++) {
    const a = rng.float(-Math.PI, Math.PI);
    const r = rng.float(11, 48),
      x = sx + Math.cos(a) * r,
      z = sz + Math.sin(a) * r;
    const y = stack.heightAt(x, z);
    if (y == null || y < 5.6) continue;
    const belt = jointY(x, z, y),
      w = folded(x, z);
    if (w < -0.28 || Math.abs(belt - Math.round(belt)) > 0.13 + 0.15 * w) continue;
    const n = stack.normalAt(x, z);
    if (n.y > 0.799 || n.y < 0.32) continue;
    const h = rng.float(0.6, 1.38);
    const length = rng.float(0.65, 1.97);
    const depth = rng.float(0.55, 1.09);
    if (r < 11 + length) continue;
    // Restrict the entire bounding circle of the projecting crown.
    const pad = Math.hypot(length * 1.05, depth * 1.11) + 0.22;
    if (
      mine.near(x, z, pad + 0.41) ||
      trail.nearFar(x, z, q).d < 1.37 + pad ||
      spur.nearFar(x, z, q).d < 1.37 + pad
    )
      continue;
    centre.set(x, y, z);
    if (anchors.some((t) => centre.distanceToSquared(t) < 0.84)) continue;
    P.copy(centre).addScaledVector(n, -0.19 * h);
    Z.set(n.x, 0, n.z).normalize().applyAxisAngle(up, rng.float(-0.41, 0.41));
    X.crossVectors(up, Z).normalize();
    Y.copy(up).addScaledVector(X, rng.float(-0.24, 0.13)).addScaledVector(Z, rng.float(-0.17, 0.08)).normalize();
    X.crossVectors(Y, Z).normalize();
    Z.crossVectors(X, Y);
    matrix.makeBasis(X.multiplyScalar(length), Y.multiplyScalar(h), Z.multiplyScalar(depth)).setPosition(P);
    matrix.toArray(matrices, matrices.length);
    const tint = rng.float(0.69, 1.29);
    colors.push(tint * 0.82, tint * 0.92, tint);
    anchors.push(centre.clone());
    stack.scree.push({ x, y, z, scale: (length + depth) * 0.85 });
  }
  if (matrices.length) {
    const near = escarpment(),
      far = escarpment(false);
    const material = materials().cliff;
    const il = new InstancedLod(ctx.surface, {
      name: 'floor:terraces',
      matrices: new Float32Array(matrices),
      colors: new Float32Array(colors),
      step: 3.2,
      cell: 13,
      levels: [
        { parts: [{ geometry: near, material, colored: true }], out: [14, 21], castShadow: false },
        { parts: [{ geometry: far, material, colored: true }], in: [14, 21], out: [68, 95], castShadow: false },
      ],
    });
    il.reach = 3.12;
    ctx.lod.addInstanced(il);
  }
  return anchors;
}

// Ground shading follows the same strata. Encode the slowly varying
// folds at vertices and retain the scan's own high-frequency grain.
export function paintAlpine(g) {
  const { color: c, position: p, normal: n } = g.attributes;
  const fade = T.MathUtils.smoothstep;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const factor = (1 - fade(n.getY(i), 0.66, 0.9)) * fade(y, 4.5, 10);
    if (!factor) continue;
    const f = folded(x, z);
    const s = jointY(x, z, y);
    const apron = fade(Math.abs(s - Math.round(s)), 0.08, 0.35);
    const weather = fade(f, -0.37, 0.73);
    const grass = fade(f, -0.83, -0.19);
    const tone = 0.88 - 0.36 * weather + 0.18 * apron + 0.16 * (1 - grass);
    const r = 0.79 * tone,
      g = 0.95 * tone,
      b = 1.1 * tone;
    c.setXYZ(
      i,
      c.getX(i) * (1 - factor + factor * r),
      c.getY(i) * (1 - factor + factor * g),
      c.getZ(i) * (1 - factor + factor * b)
    );
  }
}
