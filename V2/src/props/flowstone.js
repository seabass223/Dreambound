import * as THREE from 'three';
import { Rng } from '../core/rng.js';

// Find the seven-sided fans authored in cave_design.py using their
// coincident end points, not vertex ordinals. Each side can carry a
// different UV and the triangle codec may rotate the three corners.
export function formations(g) {
  const { position: p, aLmUv, uv1 } = g.attributes;
  const lm = aLmUv || uv1;
  const ii = g.index.array;
  const fans = [],
    shelves = [];
  const a = new THREE.Vector3(),
    b = a.clone(),
    c = a.clone(),
    surface = a.clone(),
    e1 = a.clone(),
    e2 = a.clone(),
    mid = a.clone();
  const uv = (i) => new THREE.Vector2().fromBufferAttribute(lm, i);
  function tip(i) {
    const i0 = ii[i],
      i1 = ii[i + 1],
      i2 = ii[i + 2];
    const y0 = p.getY(i0),
      y1 = p.getY(i1),
      y2 = p.getY(i2);
    if (Math.abs(y1 - y2) < 0.001 && Math.abs(y0 - y1) > 0.2) return 0;
    if (Math.abs(y2 - y0) < 0.001 && Math.abs(y1 - y2) > 0.2) return 1;
    if (Math.abs(y0 - y1) < 0.001 && Math.abs(y2 - y0) > 0.2) return 2;
    return -1;
  }
  function fan(i) {
    if (i + 21 > ii.length || tip(i) < 0) return;
    let point,
      ring = [],
      light = new THREE.Vector2();
    for (let j = i; j < i + 21; j += 3) {
      const k = tip(j);
      if (k < 0) return;
      a.fromBufferAttribute(p, ii[j + k]);
      if (!point) point = a.clone();
      if (a.distanceToSquared(point) > 1e-8) return;
      if (j === i) {
        for (let m = 0; m < 3; m++) light.add(uv(ii[j + m]));
        light.multiplyScalar(1 / 3);
      }
      ring.push(new THREE.Vector3().fromBufferAttribute(p, ii[j + ((k + 1) % 3)]));
    }
    const h = point.y - ring[0].y;
    for (const q of ring) {
      const r = Math.hypot(q.x - point.x, q.z - point.z);
      if (r < 0.015 || r > 0.95 || Math.abs(q.y + h - point.y) > 0.001) return;
    }
    return { point, ring, h, light };
  }
  for (let i = 0; i < ii.length; i += 3) {
    const spike = fan(i);
    if (spike) {
      fans.push(spike);
      i += 18;
      continue;
    }
    a.fromBufferAttribute(p, ii[i]);
    b.fromBufferAttribute(p, ii[i + 1]);
    c.fromBufferAttribute(p, ii[i + 2]);
    mid
      .copy(a)
      .add(b)
      .add(c)
      .multiplyScalar(1 / 3);
    const d = Math.hypot(mid.x, mid.z);
    // Broad floor around the flanks of the hall. Preserve all four
    // entrances and the recess facing the bank of switches.
    const hall = d < 13.35;
    if (hall) {
      if (d < 10.8 || Math.abs(mid.y) > 0.065) continue;
      const theta = (Math.atan2(mid.z, mid.x) * 180) / Math.PI;
      if ([35, 155, -55, -140, 95].some((w) => Math.abs(w - theta) < (w === 95 ? 24 : 14))) continue;
    } else if (d < 17.6 || d > 93) continue;
    surface.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
    const area = 0.5 * surface.length();
    if (area < 0.045) continue;
    surface.normalize();
    // Gravel only on the sloping lip of a tunnel, away from its
    // walkable centre line and the rectangular station housings.
    if (hall ? surface.y < 0.88 : surface.y < 0.46 || surface.y > 0.905) continue;
    const light = uv(ii[i])
      .add(uv(ii[i + 1]))
      .add(uv(ii[i + 2]))
      .multiplyScalar(1 / 3);
    shelves.push({
      a: a.clone(),
      b: b.clone(),
      c: c.clone(),
      mid: mid.clone(),
      surface: surface.clone(),
      light,
      area,
      hall,
    });
  }
  return { fans, shelves };
}

// Mineral ribs and fallen shale grow out of the authored rock. All
// vertices use the light chart of their point of attachment, including
// the five separately powered channels and contact shadowing. No ray
// queries, blended surfaces or new light sources in the render loop.
export function growMinerals(rock, stations = [], inspect) {
  const { fans, shelves } = formations(rock),
    rng = new Rng(218198);
  const positions = [],
    normals = [],
    colors = [],
    lighting = [],
    indices = [];
  const vec = new THREE.Vector3(),
    u = vec.clone(),
    v = vec.clone(),
    base = vec.clone(),
    axis = vec.clone(),
    col = vec.clone(),
    zero = vec.clone();
  const tau = Math.PI * 2;
  const parts = [];
  const stone = { chips: 0, ribs: 0, spires: 0, hall: 0 };
  const byte = (value) => Math.round(255 * Math.min(1, Math.max(0, value)));
  function emit(p, n, s, uv) {
    positions.push(p.x, p.y, p.z);
    normals.push(Math.round(n.x * 127), Math.round(n.y * 127), Math.round(n.z * 127));
    // Match the baked rock's RGBA layout. Both draws use the same
    // material and can now share one program as well.
    colors.push(byte(s * col.x), byte(s * col.y), byte(s * col.z), 255);
    lighting.push(Math.round(uv.x * 65535), Math.round(uv.y * 65535));
  }
  const q = new THREE.Vector3(),
    normal = q.clone();
  // Three intersecting mineral habits. Each section has an edge of its
  // own. The last ring forms a near-flat facet, bevel or taper.
  function outcrop(kind, origin, up, radius, height, width, tint, light) {
    const shard = kind === 0;
    const count = shard ? 5 : 6;
    let offset = positions.length / 3;
    const start = offset;
    const i0 = indices.length;
    const spin = rng.float(0, tau);
    const slope = rng.float(-0.17, 0.17);
    u.set(0, 0, 1).cross(up).normalize();
    v.crossVectors(up, u);
    col.copy(tint);
    const n = shard ? 3 : 4;
    const aspect = height / radius;
    for (let k = 0; k < n; k++) {
      const h = shard ? [-0.62, 0.48, 0.89][k] : [-0.18, 0.19, 0.66, 0.97][k];
      const w = shard ? [0.68, 1, 0.75][k] : [1.13, 0.82, 0.49, 0.126][k];
      const shade = shard ? [0.17, 0.59, 1.12][k] : [0.32, 0.66, 1.06, 1.26][k];
      const slopeN = shard ? [-0.25, 0.34, 1.25][k] : [0.06, 0.47, 0.66, 1.54][k];
      const last = k === n - 1;
      for (let j = 0; j < count; j++) {
        const angle = spin + (j * tau) / count;
        const x = Math.cos(angle),
          z = Math.sin(angle),
          radii = radius * w * rng.float(0.83, 1.17);
        q.copy(origin)
          .addScaledVector(u, radii * x + height * h * slope)
          .addScaledVector(v, radii * z * width);
        q.addScaledVector(
          up,
          height * (h + x * (shard ? 0.12 : 0.029) + (last ? 0.024 : 0.052) * rng.float(-1, 1))
        );
        normal
          .copy(u)
          .multiplyScalar(x)
          .addScaledVector(v, z / width)
          .addScaledVector(up, slopeN / aspect)
          .normalize();
        emit(q, normal, shade * rng.float(0.84, 1.09), light);
        if (k) {
          const a = offset - count + j,
            b = offset - count + ((j + 1) % count);
          indices.push(a, b, b + count, a, b + count, a + count);
        }
      }
      offset += count;
    }
    for (let j = 1; j < count - 1; j++) indices.push(offset - count, offset - count + j, offset - count + j + 1);
    parts.push({ start, end: offset, kind, i0, i1: indices.length });
    if (inspect) inspect({ kind, start, end: offset, point: origin, normal: up, radius, height, light });
  }
  const t = new THREE.Vector3(),
    chip = t.clone();
  for (const f of fans) {
    const { point, ring, h, light } = f;
    const sign = Math.sign(h),
      length = Math.abs(h);
    const r = ring.reduce((sum, p) => sum + Math.hypot(p.x - point.x, p.z - point.z), 0) / ring.length;
    const number = Math.max(3, Math.min(9, Math.floor(length * 4.9)));
    for (let j = 0; j < number; j++) {
      const a = ((j + rng.float(-0.21, 0.21)) * tau) / number;
      const radial = rng.float(0.52, 0.84);
      const k = rng.float(0.03, 0.28);
      base.set(
        point.x + r * Math.cos(a) * (1 - k) * radial,
        point.y - h * (1 - k),
        point.z + r * Math.sin(a) * (1 - k) * radial
      );
      axis.set(Math.cos(a) * 0.026, sign, Math.sin(a) * 0.026).normalize();
      const len = length * rng.float(0.34, 0.92) * (1 - k);
      t.set(0.93, 0.89, 0.76).multiplyScalar(rng.float(0.82, 1.15));
      outcrop(1, base, axis, r * rng.float(0.25, 0.59), len, rng.float(0.7, 1.14), t, light);
      stone.ribs++;
    }
    // Chalky aprons around the original floor columns. Grow well
    // inside each column's protected base. Keep paths clear.
    if (h > 0) {
      for (let j = 0; j < 8; j++) {
        const a = (tau * (j + rng.next() * 0.38)) / 8,
          b = r * rng.float(0.8, 1.31);
        base.set(point.x + Math.cos(a) * b, ring[0].y + 0.03, point.z + Math.sin(a) * b);
        axis.set(Math.cos(a) * 0.17, 1, Math.sin(a) * 0.17).normalize();
        outcrop(
          2,
          base,
          axis,
          r * rng.float(0.26, 0.66),
          length * rng.float(0.084, 0.34),
          rng.float(0.69, 1.03),
          t,
          light
        );
        stone.spires++;
      }
    }
  }
  // A few grouped talus fans along each tunnel, irregular enough to
  // leave large gaps of bare rock around paths, stations and conduits.
  for (const f of shelves) {
    const { mid, surface, hall, a, b, c, light } = f;
    if (stations.some((p) => mid.distanceToSquared(p) < 18)) continue;
    if (!hall && mid.y > 1.7) continue;
    const density =
      0.48 + 0.17 * Math.sin(0.83 * mid.x + 0.94 * mid.z) + 0.18 * Math.sin(1.7 * mid.x - 1.23 * mid.z);
    if (rng.next() > (hall ? 0.64 : 0.43) * density * 1.38) continue;
    const no = rng.next() < 0.46 ? 3 : 1;
    const radius = (hall ? 0.26 : 0.164) * rng.float(0.32, 1.25);
    // Use a barycentric point on the sloped floor. Adjacent pieces
    // lie on the same triangle even where its light chart has a seam.
    const bu = rng.float(0.07, 0.65),
      bv = rng.float(0.08, 0.86 - bu);
    zero
      .copy(a)
      .multiplyScalar(1 - bu - bv)
      .addScaledVector(b, bu)
      .addScaledVector(c, bv);
    const gray = rng.next();
    t.set(0.83, 0.83, 0.84);
    if (gray < 0.14) t.set(0.98, 0.83, 0.53);
    else if (gray > 0.42) t.set(0.48, 0.59, 0.72);
    t.multiplyScalar(rng.float(0.71, 1.14));
    for (let j = 0; j < no; j++) {
      const radiusJ = j ? radius * rng.float(0.23, 0.54) : radius;
      chip.copy(zero);
      if (j) chip.lerp(j === 1 ? a : b, rng.float(0.33, 0.98));
      outcrop(0, chip, surface, radiusJ, radiusJ * rng.float(0.32, 0.89), rng.float(0.46, 1), t, light);
      stone.chips++;
      if (hall) stone.hall++;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Int8BufferAttribute(normals, 3, true));
  geo.setAttribute('color', new THREE.Uint8BufferAttribute(colors, 4, true));
  geo.setAttribute('aLmUv', new THREE.Uint16BufferAttribute(lighting, 2, true));
  geo.setAttribute('aPart', new THREE.BufferAttribute(new Uint8Array(positions.length / 3), 1));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return { geo, stone, fans, parts };
}
