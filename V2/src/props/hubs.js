import * as T from 'three';
import { InstancedLod } from '../render/lod.js';
import { patchMaterial } from '../render/materials.js';

// A split blackened-steel hub with a turned bronze washer and hexagonal
// clamping nut, seen from either side. The plate and nut are one draw.
export function roseGeometry() {
  const position = [],
    normal = [],
    color = [],
    index = [];
  const shade = new T.Color();
  function ring(r, y, nx, ny, hex, tint) {
    const k = position.length / 3,
      n = hex ? 6 : 12;
    shade.setHex(tint);
    for (let i = 0; i < n; i++) {
      const a = (i * 2 * Math.PI) / n,
        c = Math.cos(a),
        s = Math.sin(a);
      position.push(c * r, y, s * r);
      normal.push(c * nx, ny, s * nx);
      color.push(shade.r, shade.g, shade.b);
    }
    return k;
  }
  // The +Y face is built counter-clockwise from above, then repeated facing inward.
  function band(a, b, n, sign) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (sign > 0) index.push(a + i, b + i, b + j, a + i, b + j, a + j);
      else index.push(a + i, b + j, b + i, a + i, a + j, b + j);
    }
  }
  const alloy = 0x424043,
    edge = 0x927858;
  band(ring(0.122, -0.06, 1, 0, false, alloy), ring(0.122, 0.06, 1, 0, false, alloy), 12, 1);
  for (const sign of [-1, 1]) {
    const a = ring(0.122, 0.06 * sign, 0.86, 0.51 * sign, false, alloy);
    const b = ring(0.106, 0.076 * sign, 0.36, 0.933 * sign, false, edge);
    const c = ring(0.063, 0.078 * sign, 0, sign, false, 0x242833);
    band(a, b, 12, sign);
    band(b, c, 12, sign);
    // A pressed brass washer leads into a weathered iron fastener.
    const d = ring(0.063, 0.078 * sign, 0, sign, false, 0xc5844e);
    const e = ring(0.031, 0.083 * sign, 0.1, 0.995 * sign, false, 0xb88966);
    band(d, e, 12, sign);
    const f = ring(0.039, 0.082 * sign, 0.98, 0.199 * sign, true, 0x393333);
    const g = ring(0.034, 0.101 * sign, 0.77, 0.638 * sign, true, 0x967247);
    band(f, g, 6, sign);
    const face = ring(0.034, 0.101 * sign, 0, sign, true, 0x7b6752);
    for (let i = 1; i < 5; i++) index.push(face, face + i + (sign > 0 ? 1 : 0), face + i + (sign < 0 ? 1 : 0));
  }
  const geometry = new T.BufferGeometry();
  for (const [key, array] of Object.entries({ position, normal, color }))
    geometry.setAttribute(key, new T.Float32BufferAttribute(array, 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

// Frame vertices have already been bevelled and split by the steel
// wireframe modifier. Recover the joints from the original panes instead.
// Reject the curb and the planes used to cut the door in cabin_design.py.
export function hubMatrices(panes, origin) {
  const seen = new Set(),
    matrices = [];
  const up = new T.Vector3(0, 1, 0),
    p = new T.Vector3(),
    n = new T.Vector3(),
    q = new T.Quaternion(),
    m = new T.Matrix4();
  const c = new T.Vector3(0, 2.4, 0);
  for (let i = 0; i < panes.count; i++) {
    p.fromBufferAttribute(panes, i);
    if (
      p.y < 0.31 ||
      Math.abs(Math.abs(p.x) - 1.3) < 0.002 ||
      Math.abs(p.y - 3.36) < 0.002 ||
      Math.abs(p.distanceTo(c) - 13.985) > 0.002
    )
      continue;
    // Each shared vertex is present on several flat-shaded faces.
    const key = (Math.round(p.x * 100) + 1500) * 1e7 + Math.round(p.y * 100) * 4000 + Math.round(p.z * 100);
    if (seen.has(key)) continue;
    seen.add(key);
    n.copy(p).sub(c).normalize();
    q.setFromUnitVectors(up, n);
    p.copy(c).addScaledVector(n, 14).add(origin);
    m.makeRotationFromQuaternion(q).setPosition(p).toArray(matrices, matrices.length);
  }
  return new Float32Array(matrices);
}

export function placeHubs(ctx, root, origin) {
  const panes = root.getObjectByName('cabin_dome_glass')?.geometry.attributes.position;
  if (!panes) return;
  const matrices = hubMatrices(panes, origin);
  if (!matrices.length) return;
  const material = patchMaterial(
    new T.MeshStandardMaterial({
      vertexColors: true,
      metalness: 0.72,
      roughness: 0.33,
      envMapIntensity: 0.87,
    })
  );
  ctx.lod.addInstanced(
    new InstancedLod(ctx.surface, {
      name: 'floor:dome-hubs',
      matrices,
      step: 0.7,
      cell: 7,
      levels: [{ parts: [{ geometry: roseGeometry(), material }], out: [6.5, 11], castShadow: false }],
    })
  );
}
