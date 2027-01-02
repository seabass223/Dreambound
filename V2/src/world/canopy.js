import * as THREE from 'three';
import { Rng } from '../core/rng.js';
import { mat4, mergeParts } from './builders.js';

// The canopy clearance used to position trees is still computed from the
// original envelope. Only the visible instanced meshes are dressed here.
// A lofted stem for the nearest level. A twist in the flutes carries the
// broad base into the smooth upper bole. The centre line returns to the
// original axis at the branch collars. Lower rings extend into the hill.
export function closeStem(pine) {
  const ys = pine
    ? [-0.95, -0.045, 0.16, 0.44, 0.95, 1.85, 3.3, 5.9, 9.5, 12]
    : [-0.95, -0.045, 0.16, 0.44, 0.95, 1.85, 3.3, 4.62, 5.625];
  const sides = 14;
  const stride = sides + 1;
  const xyz = [],
    uv = [],
    tint = [],
    index = [];
  for (let j = 0; j < ys.length; j++) {
    const y = ys[j],
      h = Math.max(0, y);
    const core = pine ? 0.3 - (0.23 * h) / 12 : 0.26 - (0.1 * h) / 5.625;
    const swell = Math.exp(-h * 3.35);
    const bend = Math.sin(h * 1.04) * Math.max(0, 1 - h / 3.1);
    for (let i = 0; i <= sides; i++) {
      const t = i / sides;
      const a = (i % sides) * ((2 * Math.PI) / sides) + Math.sin(y * 1.3) * 0.07;
      const ridge = Math.sin(5 * a + h * 0.85) * 0.74 + Math.cos(3 * a + 1.8) * 0.26;
      const r = core * (1 + 0.058 * ridge + swell * (0.49 + 0.39 * ridge));
      xyz.push(Math.sin(a) * r + 0.067 * bend, y, Math.cos(a) * r + 0.037 * bend);
      uv.push(t, y * 0.47);
      const l = (1.0 - 0.37 * Math.exp(-h * 1.68)) * (0.95 + 0.085 * ridge);
      tint.push(l, l * (1 + 0.056 * swell), l * (1 - 0.065 * swell));
      if (!j || i === sides) continue;
      const k = (j - 1) * stride + i;
      index.push(k, k + 1, k + stride, k + 1, k + stride + 1, k + stride);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [key, data] of Object.entries({ position: xyz, uv, color: tint }))
    g.setAttribute(key, new THREE.Float32BufferAttribute(data, key === 'uv' ? 2 : 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // Average both sides of the bark seam without welding its texture UV.
  const n = g.attributes.normal;
  const sum = new THREE.Vector3(),
    end = new THREE.Vector3();
  for (let i = 0; i < n.count; i += stride) {
    sum
      .fromBufferAttribute(n, i)
      .add(end.fromBufferAttribute(n, i + sides))
      .normalize();
    for (const k of [i, i + sides]) n.setXYZ(k, sum.x, sum.y, sum.z);
  }
  return g;
}

export function buttressRoots(seed) {
  const rng = new Rng(seed);
  const position = [],
    uv = [],
    color = [],
    index = [];
  const profile = [-1, -0.76, -0.28, 0.3, 0.75, 1];
  const radii = [0, 0.082, 0.18, 0.31, 0.5, 0.74, 1];
  const crests = [0.78, 0.49, 0.29, 0.174, 0.115, 0.077, -0.096];
  for (let k = 0; k < 6; k++) {
    const start = position.length / 3;
    const theta = k * 2.4 + rng.float(-0.19, 0.19);
    const bend = rng.float(-0.52, 0.52);
    const length = rng.float(0.82, 1.38);
    const high = rng.float(0.82, 1.23);
    const half = rng.float(0.125, 0.18);
    // Align the grain at the junction and unwrap the rest along the
    // root. A cylindrical projection would stretch at the narrow tip.
    const grain = theta + bend * 0.21 + 0.091 * Math.sin(1.22 + k * 2.98);
    // The outer edges bury themselves first. The crest curves towards
    // the horizontal and disappears under the ground at the narrow tip.
    for (let i = 0; i < radii.length; i++) {
      const t = radii[i];
      const a = theta + bend * t * (1.51 - t * 0.36) + 0.091 * Math.sin(t * 8.16 + k * 2.98);
      const s = Math.sin(a),
        c = Math.cos(a);
      const r = 0.16 + length * t;
      const y = high * crests[i];
      const w = half * (1 - t * 0.68);
      for (const u of profile) {
        const f = Math.sqrt(1 - u * u);
        const h = (y + 0.078) * f - 0.078;
        position.push(c * r - s * w * u, h, s * r + c * w * u);
        const arc = grain + (Math.asin(u) * w) / 0.31;
        uv.push(0.25 - arc / (2 * Math.PI), (h + 0.035 - Math.max(0, r - 0.32)) * 0.47);
        const l = (0.31 + 0.43 * f) * (1 - t * 0.61);
        color.push(l, l * 1.012, l * 0.9);
      }
      if (i)
        for (let j = 0; j < 5; j++) {
          const a = start + 6 * i + j - 6;
          index.push(a, a + 1, a + 6, a + 1, a + 7, a + 6);
        }
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [key, data] of Object.entries({ position, uv, color }))
    g.setAttribute(key, new THREE.Float32BufferAttribute(data, key === 'uv' ? 2 : 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // The trunk and roots use different transforms on a slope. Turn the
  // shading outward as each root meets the stem to soften that junction.
  const n = g.attributes.normal;
  const normal = new THREE.Vector3(),
    radial = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    const x = position[3 * i],
      y = position[3 * i + 1],
      z = position[3 * i + 2];
    const r = Math.hypot(x, z);
    const contact = 1 - THREE.MathUtils.smoothstep(r, 0.27, 0.51);
    const pitch = 0.05 + 0.46 * Math.exp(-3.2 * Math.max(y, 0));
    radial.set(x, r * pitch, z).normalize();
    normal.fromBufferAttribute(n, i).lerp(radial, contact).normalize();
    n.setXYZ(i, normal.x, normal.y, normal.z);
  }
  return g;
}

// Fit the two masks at their join, widest point and tip. Each number is
// an extent from the rachis as a fraction of the half-width of the image.
// Preserve the texture scale and the translucent silhouette, skip empty air.
// Screen areas and source alpha coverage are checked in tools/qa/sprays.mjs.
const needleOutline = [
  [
    [0.31, 0.29],
    [0.84, 1],
    [1, 0.73],
  ],
  [
    [0.1, 0.68],
    [1, 0.81],
    [0.56, 1],
  ],
];
const leafOutline = [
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
const longOutline = [
  [
    [0.59, 0.96],
    [1, 0.88],
  ],
  [
    [0.83, 0.65],
    [1, 1],
  ],
];

// Each shoot follows a raised rib and hangs lower at its outer edges.
// Near the ground a second generation hangs from either side. Their
// short axes roll away from the plane of the parent under their weight.
// Mip coverage of the high-resolution spruce is different from the older
// needle sheet. Fit its two visible fans, including one texel of border,
// onto the same taper and attachment points at every viewing distance.
const spruceFit = [
  [[.73,.86],[.75,.86]],
  [[.83,.75],[.84,.75]],
];
export function spruce(lo, mid = false, fresh = false) {
  const rng = new Rng(193),
    variation = new Rng(492);
  const position = [],
    uv = [],
    normal = [],
    color = [],
    index = [];
  const rows = lo || mid ? 1 : 2,
    cols = lo ? 1 : 2;
  const count = 105;
  const keep = lo ? 52 : mid ? 76 : count;
  const p = new THREE.Vector3(),
    n = new THREE.Vector3(),
    side = new THREE.Vector3();
  function vertex(j, k, start, stride, sheet, u, v, q, t) {
    position.push(p.x, p.y, p.z);
    uv.push((sheet + 0.5 + 0.5 * u) * 0.5, 1 - v);
    n.normalize();
    normal.push(n.x, n.y, n.z);
    color.push(q * (0.78 + 0.21 * t), q, q * (1.3 - 0.35 * t));
    if (j && k) {
      const i = start + j * stride + k;
      index.push(i - stride - 1, i - stride, i - 1, i - 1, i - stride, i);
    }
  }
  for (let i = 0; i < count; i++) {
    const t = (i + 0.32) / count,
      a = i * 2.399963 + rng.float(-0.32, 0.32);
    const y = 2.52 + t * 9.71 + rng.float(-0.17, 0.17);
    const c = Math.cos(a),
      s = Math.sin(a);
    const length = (0.48 + 3.21 * Math.pow(1 - t, 0.77)) * rng.float(0.83, 1.06);
    const breadth = length * (fresh ? (lo ? .934 : .768) : lo ? 0.74 : mid ? 0.6 : 0.49);
    const tilt = rng.float(-0.06, 0.12),
      twist = rng.float(-0.35, 0.35);
    const start = position.length / 3,
      sheet = i & 1;
    const tip = rng.float(0.79, 1),
      weight = rng.float(0.7, 1.14);
    // Retain the same stems through both fades. A stride of 52 across
    // 105 heights keeps alternate sprays at distance and puts extra
    // midrange sprays on the lower crown where the side shoots fade.
    if ((i * 52 + 25) % count >= keep) continue;
    const outline = (rows === 1 ? (fresh ? spruceFit : longOutline) : needleOutline)[sheet];
    for (let j = 0; j <= rows; j++)
      for (let k = 0; k <= cols; k++) {
        const v = j / rows,
          u = k === 0 ? -outline[j][0] : k === cols ? outline[j][1] : 0;
        const x = u * breadth;
        const b = (lo ? 0 : 0.075) * Math.abs(u);
        const reach = (tip * v - b) * length;
        // Let the shoulders hang off the midrib. Two-triangle sprays
        // lack a central vertex, so roll them about the same axis.
        const curl = fresh && mid ? Math.abs(x) * v * 0.085 : 0;
        const roll = x * twist * (fresh && lo ? 1.32 : 1);
        p.set(c * reach - s * x, y + length * (tilt * v - 0.38 * v * v - b) + roll - curl, s * reach + c * x);
        n.set(c * (0.55 + v) - s * u * 0.38, 0.25 + 0.84 * t + v * 0.33, s * (0.55 + v) + c * u * 0.38);
        vertex(j, k, start, cols + 1, sheet, u, v, weight * (0.28 + 0.45 * t + 0.58 * v), t);
      }
    if (lo || mid || i >= 54) continue;
    for (const sign of [-1, 1]) {
      const branchStart = position.length / 3;
      const at = variation.float(0.3, 0.68);
      // Interpolate the actual polyline, including its central bend.
      const reach = tip * at * length;
      const fall = at <= 0.5 ? at * 0.5 : 1.5 * at - 0.5;
      const base = y + length * (tilt * at - 0.38 * fall);
      const angle = a + sign * variation.float(0.55, 1.48);
      const dx = Math.cos(angle),
        dz = Math.sin(angle);
      const size = length * variation.float(0.22, 0.365);
      const drop = variation.float(0.29, 0.72);
      const roll = variation.float(-0.95, 0.95);
      const q = weight * variation.float(0.5, 0.9);
      side.set(-dz * Math.cos(roll), Math.sin(roll), dx * Math.cos(roll));
      const alt = sign > 0 ? 1 - sheet : sheet;
      for (let j = 0; j < 2; j++)
        for (let k = 0; k < 2; k++) {
          const u = (k ? 1 : -1) * longOutline[alt][j][k];
          p.set(c * reach + dx * j * size, base - drop * j * size, s * reach + dz * j * size).addScaledVector(
            side,
            u * size * 0.38
          );
          n.set(dx * 0.72 + c, 0.45 + j * 0.16, dz * 0.72 + s).addScaledVector(side, u * 0.29);
          vertex(j, k, branchStart, 2, alt, u, j, q * (0.76 + 0.49 * j), t);
        }
    }
  }

  // The upright leader catches the light above the spiralling shoots.
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI) / 3,
      c = Math.cos(a),
      s = Math.sin(a);
    const start = position.length / 3;
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]) {
      position.push((u - 0.5) * c, 12.52 - v * 1.18, (u - 0.5) * s);
      normal.push(-s * 0.6, 0.8, c * 0.6);
      color.push(0.8, 0.95, 0.74);
      uv.push(((i & 1) + u) * 0.5, v);
    }
    for (const j of [0, 1, 2, 1, 3, 2]) index.push(start + j);
  }
  const g = new THREE.BufferGeometry();
  for (const [key, data] of Object.entries({ position, normal, color, uv }))
    g.setAttribute(key, new THREE.Float32BufferAttribute(data, key === 'uv' ? 2 : 3));
  g.setIndex(index);
  return g;
}

// Tapered three-sided wood behind the nearest sprays. Use the same
// branch axes as the leaf mesh so the bark stays seated as the tree
// moves. One set of indices in the stem batch, no separate draw.
export function spruceStem(sprays) {
  const { position } = sprays.attributes;
  const p = [],
    color = [],
    uv = [],
    idx = [],
    normals = [];
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3(),
    dir = new THREE.Vector3();
  const left = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0),
    normal = new THREE.Vector3();
  const south = new THREE.Vector3();
  for (let i = 0; i < 54; i++) {
    const first = i * 17;
    a.fromBufferAttribute(position, first + 1);
    b.fromBufferAttribute(position, first + 4);
    c.fromBufferAttribute(position, first + 7);
    c.lerp(b, 0.37);
    dir.subVectors(c, a).normalize();
    left.crossVectors(up, dir).normalize();
    south.crossVectors(dir, left);
    const width = Math.min(0.034, 0.013 + 0.008 * b.distanceTo(a));
    const base = p.length / 3;
    for (let j = 0; j <= 2; j++) {
      const point = [a, b, c][j];
      for (let k = 0; k < 4; k++) {
        const phi = ((k % 3) * 2 * Math.PI) / 3;
        normal.copy(left).multiplyScalar(Math.cos(phi)).addScaledVector(south, Math.sin(phi));
        const r = width * [1.43, 0.6, 0.105][j];
        normals.push(normal.x, normal.y, normal.z);
        p.push(point.x + r * normal.x, point.y + r * normal.y, point.z + r * normal.z);
        uv.push(i * 0.37 + k * 0.062, j * 0.65);
        color.push(0.65, 0.6, 0.6);
        if (!j || !k) continue;
        const z = base + j * 4 + k;
        idx.push(z - 5, z - 4, z - 1, z - 1, z - 4, z);
      }
    }
  }
  const limbs = new THREE.BufferGeometry();
  for (const [key, data] of Object.entries({ position: p, color, uv, normal: normals }))
    limbs.setAttribute(key, new THREE.Float32BufferAttribute(data, key === 'uv' ? 2 : 3));
  limbs.setIndex(idx);
  return mergeParts([{ geo: closeStem(true) }, { geo: limbs }]);
}

// Bend the outer corners of individual leaf clusters and shade their
// attachment points. Keep the envelope of the original survey trees.
export function leafClusters(g, seed, span = 1) {
  const r = new Rng(seed);
  const { position: p, normal: n, color, uv } = g.attributes;
  for (let i = 0; i < p.count; i += 4) {
    if (span !== 1) {
      const cx = (p.getX(i)+p.getX(i+3))*.5;
      const cy = (p.getY(i)+p.getY(i+3))*.5;
      const cz = (p.getZ(i)+p.getZ(i+3))*.5;
      for(let k=i;k<i+4;k++)p.setXYZ(k,cx+(p.getX(k)-cx)*span,cy+(p.getY(k)-cy)*span,cz+(p.getZ(k)-cz)*span);
    }
    const offset = r.float(-0.18, 0.18),
      light = r.float(0.54, 1.12);
    for (let k = i; k < i + 4; k++) {
      // Alternate dense and open sprays from the same texture atlas.
      uv.setX(k, (uv.getX(k) + (i % 12 === 0 ? 1 : 0)) * 0.5);
      const curl = (k % 3 === 0 ? 0.68 : -0.45) * offset;
      p.setXYZ(k, p.getX(k) + n.getX(k) * curl, p.getY(k) + curl, p.getZ(k) + n.getZ(k) * curl);
      const l = light * (0.72 + 0.35 * n.getY(k));
      color.setXYZ(k, l * 0.97, l, l * 1.04);
    }
  }
  return g;
}

// Close canopy. Small tapering leaders grow out of the original six scaffold
// limbs. Every leafy spray starts on a leader, then droops under its own
// weight. The tangent changes around each shoot to give the crown depth.
export function aspen(tree) {
  const rng = new Rng(734);
  const p = [],
    normal = [],
    uv = [],
    color = [],
    idx = [];
  const forks = [];
  const wood = [{ geo: closeStem(false) }, ...tree.scaffold];
  const up = new THREE.Vector3(0, 1, 0),
    mid = new THREE.Vector3();
  const limb = (a, b, width, bare = false) => {
    const dir = b.clone().sub(a);
    const geo = new THREE.CylinderGeometry(width * 0.38, width, dir.length(), bare ? 7 : 4, 1, true);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, uv.getX(i) * width * 7, uv.getY(i) * dir.length() * 0.86 + mid.y * 0.7);
    const q = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());
    mid.lerpVectors(a, b, 0.5);
    geo.applyQuaternion(q).translate(mid.x, mid.y, mid.z);
    wood.push({ geo, color: new THREE.Color(0.56, 0.52, 0.46) });
    if (bare) forks.push({ a, b, geo });
  };
  // The live crown catches sunlight above. Older, shaded spurs along
  // its lower edge carry a few dead tips. Use the scaffold's actual
  // taper centre, without changing the crown or collision silhouette.
  for (const [i, arm] of tree.scaffold.entries()) {
    if (i === 5 || i === 4) continue;
    const length = arm.geo.parameters.height;
    const base = new THREE.Vector3(0, length * ((i === 0 ? 0.39 : 0.26) - 0.5), 0).applyMatrix4(arm.matrix);
    const out = base.clone().setY(0).normalize();
    const tangent = new THREE.Vector3(-out.z, 0, out.x);
    const side = i % 2 === 0 ? 1 : -1;
    const elbow = base
      .clone()
      .addScaledVector(out, 0.58)
      .addScaledVector(tangent, 0.21 * side);
    elbow.y -= 0.056;
    limb(base, elbow, 0.061);
    // Cover the open end grain where the leader turns.
    wood.push({
      geo: new THREE.SphereGeometry(0.036, 6, 4).translate(elbow.x, elbow.y, elbow.z),
      color: new THREE.Color(0.39, 0.35, 0.32),
    });
    const tip = elbow
      .clone()
      .addScaledVector(out, 0.17)
      .addScaledVector(tangent, 0.73 * side);
    tip.y += 0.093 + 0.04 * Math.sin(i * 4);
    limb(elbow, tip, 0.035, true);
    const stub = tip.clone().addScaledVector(out, 0.13);
    stub.y += 0.18;
    limb(tip, stub, 0.014);
    const thumb = tip.clone().lerp(elbow, 0.22);
    const bud = thumb
      .clone()
      .addScaledVector(out, -0.14)
      .addScaledVector(tangent, 0.24 * side);
    bud.y += 0.085;
    limb(thumb, bud, 0.016);
  }
  const spray = (anchor, dir, size, v) => {
    const side = new THREE.Vector3().crossVectors(up, dir).normalize().applyAxisAngle(dir, v);
    const light = rng.float(0.69, 1.05);
    const sheet = rng.next() < 0.45 ? 1 : 0;
    const width = size * rng.float(0.44, 0.62);
    const start = p.length / 3;
    for (let j = 0; j <= 2; j++)
      for (let k = 0; k <= 1; k++) {
        const t = j * 0.5;
        const u = (k ? 1 : -1) * leafOutline[sheet][j][k];
        const point = anchor
          .clone()
          .addScaledVector(dir, t * size)
          .addScaledVector(side, u * width);
        point.y -= t * t * 0.37 * size;
        p.push(point.x, point.y, point.z);
        const n = new THREE.Vector3(point.x * 0.55, 0.76 + (point.y - 5.3) * 0.37, point.z * 0.55)
          .addScaledVector(dir, 0.32)
          .normalize();
        normal.push(n.x, n.y, n.z);
        const l = light * (0.68 + 0.22 * n.y + 0.31 * t);
        color.push(l * 0.97, l, l * 1.09);
        uv.push((sheet + 0.5 + 0.5 * u) * 0.5, 1 - t);
        if (j > 0 && k > 0) {
          const q = start + j * 2;
          idx.push(q - 2, q - 1, q, q, q - 1, q + 1);
        }
      }
  };
  for (const [i, c] of tree.clusters.entries()) {
    let origin = c.clone();
    if (i < 12) origin.y -= i % 2 ? 0.44 : 0.32;
    else {
      origin.set(0, 5.5, 0);
      limb(origin, c, 0.095);
      origin.copy(c);
    }
    for (let j = 0; j < 4; j++) {
      const a = j * 1.5708 + 1.53 * i + rng.float(-0.43, 0.43);
      const dir = new THREE.Vector3(Math.cos(a), rng.float(-0.18, 0.97), Math.sin(a)).normalize();
      const end = origin.clone().addScaledVector(dir, rng.float(0.58, 1.02));
      end.y += 0.25;
      limb(origin, end, 0.032);
      for (let k = 0; k < 5; k++) {
        const dir2 = dir.clone().applyAxisAngle(up, (k - 2) * 0.67);
        dir2.y = rng.float(-0.54, 1.06);
        spray(
          origin.clone().lerp(end, 0.5 + 0.12 * k),
          dir2.normalize(),
          rng.float(0.74, 1.28),
          rng.float(-1.14, 1.14)
        );
      }
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [key, v] of Object.entries({ position: p, normal, color, uv }))
    g.setAttribute(key, new THREE.Float32BufferAttribute(v, key === 'uv' ? 2 : 3));
  g.setIndex(idx);
  return { trunk: mergeParts(wood), foliage: g, forks };
}

// Two orthogonal albedo views, lit and bent in the same wind as the
// closer trees. Fit strips around both silhouettes to reduce the number
// of transparent fragments. Profile pairs are height and relative width.
// The centre seams keep rounded normals without a third view.
export function treeProxy(pine) {
  const height = pine ? 13 : 10.6;
  const width = pine ? 8.5 : 10.5;
  const profile = pine
    ? [
        [1, 0.195],
        [0, 0.99],
      ]
    : [
        [0.9, 0.11],
        [0.425, 0.97],
        [0.28, 0.27],
        [0, 0.145],
      ];
  const parts = [];
  for (let i = 0; i < 2; i++) {
    const geo = new THREE.PlaneGeometry(width, height, 2, profile.length - 1);
    const { position: p, normal: n, uv } = geo.attributes;
    for (let j = 0; j < p.count; j++) {
      const [t, f] = profile[Math.floor(j / 3)];
      const s = (uv.getX(j) - 0.5) * f;
      p.setXY(j, s * width, t * height - 0.25);
      n.setXYZ(j, s * 1.7, 0.42 + 0.58 * t, 0.34);
      uv.setXY(j, (i + s + 0.5) * 0.5, t);
    }
    parts.push({ geo: geo.rotateY((i * Math.PI) / 2) });
  }
  return mergeParts(parts);
}

// Each tip needs support. A terrain triangle under the trunk is a good
// tangent plane, but can extend out into the air near a ledge. Test the
// outer two rings against the actual terrain once as the forest is built.
// Reduce the spread on sharp bends and omit only the exposed roots at
// cut-outs. The tree and its collider keep their authored positions.
export function placeRoots(stack, tree, geometry) {
  const { x, y, z, rotY, scale } = tree;
  const n = stack.normalAt(x, z);
  if (n.y < 0.45) return null;
  const p = geometry.attributes.position;
  const a = mat4(x, y - 0.065, z, rotY, scale * n.y, scale, scale * n.y).elements;
  // Keep the y axis vertical and put x and z on the local tangent plane.
  for (const k of [0, 8]) a[k + 1] = -(n.x * a[k] + n.z * a[k + 2]) / n.y;
  const stride = p.count / 6;
  for (let trial = 0; trial < 3; trial++) {
    let sink = 0;
    for (let end = stride; end <= p.count; end += stride) {
      for (const k of [end - 12, end - 7, end - 6, end - 1]) {
        const u = p.getX(k),
          v = p.getZ(k);
        const ground = stack.heightAt(a[0] * u + a[8] * v + a[12], a[2] * u + a[10] * v + a[14]);
        if (ground == null) {
          sink = Infinity;
          break;
        }
        const edge = a[1] * u + a[5] * p.getY(k) + a[9] * v + a[13];
        sink = Math.max(sink, edge - ground + 0.035);
      }
      if (sink > 0.095 * a[5]) break;
    }
    if (sink <= 0.095 * a[5]) {
      a[13] -= sink;
      return a;
    }
    for (const k of [0, 1, 2, 8, 9, 10]) a[k] *= 0.74;
  }
  return null;
}
