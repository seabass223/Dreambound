// Trailing ivy, wall ferns and self-seeded flowers interrupt
// the long bare seam between the built shelf and the hand-cut cliff.
// Placement has its own seed and samples the triangulated wall. No new
// collision or changes to the trail, ladder, retaining wall or tunnel.
import * as T from 'three';
import { Rng } from '../core/rng.js';
import { InstancedLod } from '../render/lod.js';
import { patchMaterial, thinLeaf, materials } from '../render/materials.js';
import { scans } from '../render/scans.js';
import { mat4 } from './builders.js';
import { swordFern } from './understory.js';
import { escarpment } from './terraces.js';

// Linear colour variation across each leaf. A raised midrib runs from
// the petiole to the tip. Smaller veins fork toward the serrations.
// Shared across all vines, with mipmaps for the lower detail arc.
function leafSurface() {
  const size = 128,
    samples = new Uint8Array(size * size * 4),
    rng = new Rng(429);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const u = (i + 0.5) / size,
        v = (j + 0.5) / size;
      const side = v - 0.5,
        d = Math.abs(side);
      const rib = Math.exp(-d * d * 9200) * (1 - u);
      const off = u - d * (0.67 + 0.54 * u) - 0.12 * side * side;
      const branch = Math.abs(Math.sin(off * 24.18 + Math.sin(v * 9.6 + u * 3.1) * 0.27));
      const fine = Math.abs(Math.sin((off + d * 0.85 + Math.sin(d * 41) * 0.013) * 79.3));
      const fleck = rng.float(0.95, 1.04) + 0.09 * Math.cos(off * 49 + 0.37) * Math.cos(v * 47 + u * 17);
      const vein = 0.24 * Math.exp(-branch * branch * 43) + 0.09 * Math.exp(-fine * fine * 22);
      const t = rib * 0.58 + vein * (1 - 1.38 * d);
      const shade = (0.65 + 0.095 * Math.sin(off * 48.36) + 0.123 * Math.sin(0.92 + u * 1.7 - 5.9 * side)) * fleck;
      const pos = 4 * (j * size + i);
      samples[pos] = Math.min(255, 255 * (shade + t));
      samples[pos + 1] = Math.min(255, 255 * (shade + t * 0.77));
      samples[pos + 2] = Math.min(255, 255 * (shade + t * 0.42));
      samples[pos + 3] = 255;
    }
  const map = new T.DataTexture(samples, size, size, T.RGBAFormat);
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export function sprig() {
  const position = [],
    color = [],
    normal = [],
    index = [];
  const uv = [];
  const data = { position, normal, color, uv };
  return {
    vertex(x, y, z, lum, tone, nx = 0, ny = 1, nz = 0, u = 0.5, v = 0.5) {
      position.push(x, y, z);
      uv.push(u, v);
      normal.push(nx, ny, nz);
      color.push(...tone.map((v) => v * lum));
      return position.length / 3 - 1;
    },
    strip(k) {
      index.push(k - 2, k - 1, k, k, k - 1, k + 1);
    },
    tri(...ns) {
      index.push(...ns);
    },
    finish() {
      const g = new T.BufferGeometry();
      for (const [attr, a] of Object.entries(data))
        g.setAttribute(attr, new T.Float32BufferAttribute(a, attr === 'uv' ? 2 : 3));
      g.setIndex(index);
      g.computeBoundingSphere();
      return g;
    },
  };
}

// Local +Y is down. The transform flips X and Y at placement so that
// the existing wind function fixes the roots and flexes the tips.
export function curtain(full) {
  const rng = new Rng(72061);
  const g = sprig();
  const stem = [0.096, 0.122, 0.016];
  for (let k = 0; k < 6; k++) {
    const x0 = (k - 2.5) * 0.127;
    const length = [0.57, 1.12, 0.88, 0.51, 1.35, 0.88][k];
    const drift = rng.float(-0.13, 0.13);
    const count = Math.round(length * (full ? 12 : 6));
    const a = rng.float(0, 6.28),
      mode = k % 3;
    const tint = [
      [0.075, 0.161, 0.022],
      [0.137, 0.194, 0.021],
      [0.049, 0.133, 0.025],
    ][mode];
    let last;
    for (let j = 0; j <= count; j++) {
      const f = j / count;
      const m = Math.min(1, f * 5);
      const x = x0 + drift * f + 0.03 * Math.sin(11 * f + a),
        y = f * length,
        z = -0.28 + (0.39 + 0.047 * mode + 0.042 * Math.sin(9 * f + a)) * m;
      const w = 0.006 * (1 - f * 0.59);
      const idx = g.vertex(x - w, y, z, 0.9, stem, 0.3, -0.4, 0.8);
      g.vertex(x + w, y, z, 0.8, stem, -0.3, -0.4, 0.8);
      if (last !== undefined) g.tri(last, last + 1, idx, idx, last + 1, idx + 1);
      last = idx;
      if (!j) continue;
      const dir = j % 2 ? 1 : -1;
      const size = rng.float(0.074, 0.125) * (full ? 1 : 1.28) * (1 - 0.37 * f);
      const out = rng.float(0.29, 0.79);
      const tilt = rng.float(-0.48, 0.8);
      const shade = rng.float(0.58, 1.09) * (0.8 + 0.38 * f);
      const light = f > 0.84 && k === 4 ? [0.32, 0.255, 0.041] : tint;
      // A heart shaped, folded leaf. The lateral lobes sit higher than
      // the petiole, with a single point drooping toward the cloud sea.
      function knot(u, v, depth, l) {
        let u0 = u * 0.87 + v * tilt * 0.55,
          v0 = v * 0.86 - u * tilt * 0.42;
        return g.vertex(
          x + dir * size * u0,
          y + size * v0,
          z + size * (out * u + depth),
          shade * l,
          light,
          dir * (-out + 0.32 * v),
          -0.73 + 0.28 * v,
          0.68 + 0.34 * depth,
          Math.max(0, Math.min(1, (u + 0.38 * v) / 1.49)),
          Math.max(0.01, Math.min(0.99, 0.5 + (v - u * 0.452) * 0.59))
        );
      }
      const base = knot(0, 0, 0, 0.35);
      if (!full) {
        knot(0.52, -0.62, 0.03, 1.15);
        knot(1.34, 0.62, 0.23, 1.25);
        knot(0.27, 0.72, -0.04, 0.7);
        g.tri(base, base + 1, base + 2, base, base + 2, base + 3);
      } else {
        knot(0.086, -0.44, -0.08, 0.82);
        knot(0.39, -0.613, 0.05, 0.97);
        knot(0.74, -0.52, 0.13, 1.04);
        knot(0.71, -0.19, 0.12, 1.16);
        knot(1.04, -0.145, 0.06, 1.28);
        knot(1.29, 0.582, 0.23, 1.45);
        knot(0.595, 0.593, 0.084, 0.98);
        knot(0.49, 0.86, -0.08, 0.79);
        knot(0.18, 0.72, -0.1, 0.7);
        knot(-0.04, 0.365, -0.06, 0.54);
        const r = knot(0.546, 0.247, 0.343, 1.38);
        for (let i = 0; i < 11; i++) g.tri(base + i, base + ((i + 1) % 11), r);
        // One lifted stipule in the shadow of each leaf.
        knot(0.16, -0.38, 0.47, 1.11);
        knot(0.53, -0.24, 0.76, 1.41);
        g.tri(base, r + 1, r + 2);
      }
    }
  }
  return g.finish();
}

// One root for the sprays and their flowers. Bowed stems at varying
// heights end in five folded petals and a raised centre.
export function saxifrage() {
  const g = sprig(),
    rng = new Rng(316);
  for (let i = 0; i < 29; i++) {
    const a = rng.float(0, 6.28),
      s = Math.sin(a),
      c = Math.cos(a);
    const x = rng.float(-0.18, 0.18),
      z = rng.float(-0.064, 0.09);
    const flower = i < 5,
      h = flower ? rng.float(0.17, 0.33) : rng.float(0.07, 0.18);
    const d = rng.float(0.035, 0.113),
      w = flower ? 0.0032 : rng.float(0.012, 0.023);
    const hue = i % 3 === 0 ? [0.148, 0.254, 0.034] : [0.08, 0.144, 0.025];
    const X = x + d * c,
      Z = z + d * s;
    for (let j = 0; j < 4; j++) {
      const f = j / 3,
        u = x + d * c * f * f,
        v = z + d * s * f * f;
      const width = w * (flower ? 0.91 : Math.sin(f * 2.9 + 0.17));
      const start = g.vertex(u - s * width, f * h, v + c * width, 0.23 + f, hue, c, 0.69, -s);
      g.vertex(u + s * width, f * h, v - c * width, 0.2 + 0.89 * f, hue, c, 0.49, -s);
      if (j) g.strip(start);
    }
    if (!flower) continue;
    const petal = [1, 0.9, 0.59],
      pollen = [1, 0.49, 0.012];
    const r = rng.float(0.019, 0.036);
    const at = (dist, b, up, lum, tint) =>
      g.vertex(X + dist * r * Math.cos(b), h + r * up, Z + dist * r * Math.sin(b), lum, tint, 0.28, 0.88, 0.24);
    const base = at(0, a, 0, 0.9, petal),
      peak = at(0, a, 0.46, 1.92, pollen);
    for (let j = 0; j < 5; j++) {
      const b = a + j * Math.PI * 0.4;
      const left = at(0.86, b - 0.44, 0.08 + 0.34 * Math.sin(b), 1.32, petal);
      at(1.08, b, 0.33 + 0.34 * Math.sin(b), 1.56, petal);
      at(0.87, b + 0.44, 0.18 + 0.34 * Math.sin(b), 1.18, petal);
      at(0.37, b - 0.63, 0.17, 1.21, pollen);
      at(0.37, b + 0.63, 0.17, 1.32, pollen);
      g.tri(base, left, left + 1, base, left + 1, left + 2, peak, left + 3, left + 4);
    }
  }
  return g.finish();
}

export function ledgePlants(ctx, stack, samples, shelf, ladder) {
  const rng = new Rng(9532);
  const a = new T.Vector3(),
    b = a.clone(),
    c = a.clone(),
    up = new T.Vector3(0, 1, 0);
  const ray = new T.Ray(a.clone(), up.clone().negate());
  const pointAt = new T.Vector3();
  const cut = stack.openings[0].j1 * ((Math.PI * 2) / stack.segs) - Math.PI * 2;
  const groups = {};
  // Measure contact against the actual triangles, including camber.
  function plant(group, p, ry, sx, sy, sz, rx, rz, r, g, b) {
    const patch = (groups[group] ??= { m: [], colors: [] });
    patch.m.push(...mat4(p.x, p.y, p.z, ry, sx, sy, sz, rx, rz).elements);
    patch.colors.push(r, g, b);
  }
  function paving(x, z) {
    ray.origin.set(x, stack.top, z);
    const {
      index,
      attributes: { position },
    } = shelf.top;
    for (let j = 0; j < index.count; j += 3) {
      a.fromBufferAttribute(position, index.getX(j));
      b.fromBufferAttribute(position, index.getX(j + 1));
      c.fromBufferAttribute(position, index.getX(j + 2));
      if (ray.intersectTriangle(a, b, c, false, pointAt)) return pointAt.y;
    }
    return null;
  }
  function wall(t, y, o = 0) {
    const r = stack.wallRadius(t, y);
    if (r === null) return null;
    return new T.Vector3(stack.cx + Math.cos(t) * (r + o), y, stack.cz + Math.sin(t) * (r + o));
  }
  function tuft(p, ry, scale) {
    const shade = rng.float(0.75, 1.14);
    plant('fern', p, ry, scale * 0.86, scale, scale * 0.86, 0.12, 0, shade, shade, 0.96 * shade);
  }
  function vine(p, ry, scale) {
    const shade = rng.float(0.74, 1.12);
    plant('vine', p, ry, scale, scale, scale, 0, Math.PI, rng.float(0.85, 1.15) * shade, shade, 0.8 * shade);
  }
  const rail = shelf.side.attributes.position;
  for (let k = 0; k < samples.length - 1; k++) {
    const q = samples[k],
      end = samples[k + 1];
    function spot(u) {
      const t = q.theta + (end.theta - q.theta) * u;
      const y = stack.top - q.depth - (end.depth - q.depth) * u;
      return { t, y, ry: Math.PI * 0.5 - t };
    }
    if (Math.abs(q.theta - ladder) < 0.061) continue;
    // Wet clefts along the outside. Interpolate the actual upper edge
    // of the exposed rock course, including its offset from the wall.
    for (let n = 0; n < 3; n++) {
      const u = rng.float(0.07, 0.93),
        { t, y, ry } = spot(u);
      const lip = a
        .fromBufferAttribute(rail, 6 * k + 1)
        .lerp(b.fromBufferAttribute(rail, 6 * (k + 1) + 1), u)
        .clone();
      if ((n === 1 && k % 3 !== 0) || (k % 4 === 2 && n === 2)) {
        lip.x += Math.cos(t) * 0.1;
        lip.z += Math.sin(t) * 0.1;
        vine(lip, ry, rng.float(0.56, 1.34));
      }
      const r = Math.hypot(lip.x - stack.cx, lip.z - stack.cz) - rng.float(0.52, 0.79);
      const edge = new T.Vector3(stack.cx + Math.cos(t) * r, y, stack.cz + Math.sin(t) * r);
      const floor = paving(edge.x, edge.z);
      if (floor === null) continue;
      edge.y = floor - 0.021;
      if (n === 2 && k % 2) tuft(edge, ry, rng.float(0.18, 0.34));
      else if (n === 0 || k % 3 === 0) {
        const s = rng.float(0.53, 1);
        plant('bloom', edge, ry, s, s, s, 0, 0, 1, 1, 1);
      }
    }
    if (end.theta < cut + 0.012 || Math.abs(end.theta - ladder) < 0.06) continue;
    // Angular chips, flowers and low ferns in the damp margin.
    for (let n = 0; n < 10; n++) {
      const { t, y, ry } = spot(rng.float(0.02, 0.98));
      const offset = rng.float(0.02, 0.35);
      const p = wall(t, y, offset);
      if (!p) continue;
      const floor = paving(p.x, p.z);
      if (floor === null) continue;
      p.y = floor - 0.016;
      if (!n || (n === 1 && k % 2)) {
        tuft(p, ry + rng.float(-2, 2), rng.float(0.37, 0.7));
      } else if (n === 2) {
        const s = rng.float(0.88, 1.39);
        plant('bloom', p, ry, s, s, s, 0, 0, 0.91, 1, 0.89);
      } else {
        const size = rng.float(0.035, 0.13) * (0.92 - offset);
        const v = rng.float(0.49, 0.95);
        p.y += 0.013;
        plant(
          'chink',
          p,
          ry + rng.float(-2, 2),
          size * 1.65,
          size * 0.78,
          size,
          0.19,
          rng.float(-0.26, 0.26),
          v,
          v * 0.93,
          v * 0.84
        );
      }
    }
    // Follow the slope of a seam. Two or three short dark plates
    // meet almost flush with the face. Bare wall between seams.
    const bands = rng.int(1, 3);
    for (let n = 0; n < bands; n++) {
      const start = rng.float(0.25, 0.75);
      const high = n === 0 || rng.next() < 0.56;
      const h = high ? rng.float(2.04, Math.min(5.3, q.depth - 0.66)) : rng.float(0.34, 1.36);
      const { t, y, ry } = spot(start);
      const tilt = rng.float(-0.19, 0.19);
      const base = y + h;
      const size = rng.float(0.74, 1.15);
      for (let j = -1; j <= 1; j++) {
        const hit = spot(start + j * 0.17);
        const b = wall(hit.t, base + j * 0.46 * tilt, -0.125);
        if (!b) continue;
        const width = (j === 0 ? 0.62 : 0.42) * rng.float(0.84, 1.29);
        const value = rng.float(0.44, 0.71);
        plant(
          'chink',
          b,
          hit.ry,
          width,
          0.084 * size * (j === 0 ? 1.6 : 1),
          j === 0 ? 0.239 : 0.185,
          0.174,
          -tilt,
          value * 0.87,
          value,
          value * 0.77
        );
      }
      const leaf = wall(t, base + 0.062, 0.011);
      if (!leaf) continue;
      if (high) {
        if (n === 0 || rng.next() < 0.68) vine(leaf, ry, rng.float(0.63, 1.34));
        if (rng.next() < 0.46) tuft(leaf, ry, rng.float(0.53, 0.86));
      } else tuft(leaf, ry, rng.float(0.36, 0.61));
    }
  }
  const leaf = (sway, flutter, map = null) =>
    thinLeaf(
      patchMaterial(
        new T.MeshStandardMaterial({
          map,
          alphaTest: map ? 0.44 : 0,
          roughness: 0.76,
          side: T.DoubleSide,
          vertexColors: true,
        }),
        { wind: { sway, flutter } }
      )
    );
  function place(type, material, near, bands, far) {
    const patch = groups[type];
    if (!patch) return;
    const part = (geometry, options) => ({
      parts: [{ geometry, material, colored: true }],
      ...options,
      castShadow: false,
      zoom: false,
    });
    const levels = [part(near, { out: bands[0] })];
    if (far) levels.push(part(far, { in: bands[0], out: bands[1] }));
    ctx.lod.addInstanced(
      new InstancedLod(ctx.surface, {
        name: 'floor:ledge-' + type,
        matrices: new Float32Array(patch.m),
        colors: new Float32Array(patch.colors),
        step: 1.37,
        cell: 10,
        levels,
      })
    );
  }
  place(
    'vine',
    leaf(0.036, 0.01, leafSurface()),
    curtain(true),
    [
      [3.4, 6.8],
      [22, 33],
    ],
    curtain(false)
  );
  place('chink', materials().stone, escarpment(false), [[12, 20]]);
  place('bloom', leaf(0.37, 0.012), saxifrage(), [[7, 13]]);
  if (scans.fern) place('fern', leaf(0.16, 0.025, scans.fern), swordFern(new Rng(856)), [[11, 21]]);
}
