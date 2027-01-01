import { whirlwind } from './windPetals.js';
// The exposed headland. Silvery oat heads stream with the prevailing
// wind. Low red flowers grow in the shelter of the stones. Their runs
// loosely follow the contours, leaving a worn strip from the last stair
// to the control. This seed is separate from the puzzle and meadow.
import * as T from 'three';
import { Rng, noise2, smoothstep } from '../core/rng.js';
import { InstancedLod } from '../render/lod.js';
import { patchMaterial, thinLeaf } from '../render/materials.js';
import { mat4 } from './builders.js';
import { sprig } from './ledgePlants.js';

const tau = Math.PI * 2;
const oat = [0.48, 0.315, 0.083],
  flag = [0.186, 0.173, 0.042],
  silver = [0.96, 0.746, 0.426];
const poppyLeaf = [0.105, 0.15, 0.039],
  silk = [0.85, 0.039, 0.01],
  ink = [0.021, 0.007, 0.014];

// Both levels use the same seed and head positions. The close plant has
// pinched ribbons and the individual grains and awns cast tiny silhouettes.
// Across the path a pair of folded strips replaces each head.
export function oats(close) {
  const g = sprig(),
    r = new Rng(85705);
  for (let i = 0; i < 11; i++) {
    const a = i * 2.397,
      x0 = Math.sin(a) * (0.032 + 0.024 * i),
      z0 = Math.cos(a) * (0.032 + 0.024 * i);
    const h = r.float(0.38, 0.72) * (1 - (0.22 * i) / 10);
    const run = r.float(0.05, 0.155) + x0 * 0.29,
      side = r.float(-0.105, 0.105) + z0 * 0.31;
    const y0 = -0.071;
    const warm = r.float(0.68, 1.05);
    const core = (t) => [x0 + run * t * t + 0.018 * t, y0 + (h - y0) * t, z0 + side * t];
    if (!close && i >= 5) continue;
    if (i < 6) {
      const c = Math.cos(a + 0.17),
        s = Math.sin(a + 0.17);
      for (const t of close ? [0, 0.44, 0.76, 1] : [0, 1]) {
        const [x, y, z] = core(t),
          width = (close ? 0.0039 : 0.0079) * (1 - 0.51 * t);
        const q = g.vertex(x - width * c, y, z - width * s, (0.22 + t * 0.7) * warm, oat, s, 0.54, -c);
        g.vertex(x + width * c, y, z + width * s, (0.22 + t * 0.7) * warm, oat, s, 0.54, -c);
        if (t) g.strip(q);
      }
      const [x, y, z] = core(1);
      const head = (t, off = 0, d = 0) => [
        x + (run + 0.07) * t + off,
        y + 0.159 * t - 0.078 * t * t + d,
        z + side * t * 0.5,
      ];
      // Far stalks keep the glint, bow and silhouette at the height
      // of the actual seed. Two triangles follow the bowed spine of the plume.
      if (!close) {
        const [cx, cy, cz] = head(0.43),
          [ex, ey, ez] = head(1.12);
        const q = g.vertex(x, y, z, 0.58 * warm, silver, 0.13, 0.88, 0.3);
        g.vertex(cx, cy - 0.016, cz - 0.014, 0.81 * warm, silver, 0.15, 0.54, 0.87);
        g.vertex(cx, cy + 0.019, cz + 0.016, 1.09 * warm, silver, 0.21, 0.82, -0.5);
        g.vertex(ex, ey, ez, 1.14 * warm, silver, 0.13, 0.87, 0.29);
        g.tri(q, q + 1, q + 2, q + 1, q + 3, q + 2);
        if (i > 2) continue;
      } else {
        // The central spike and two faces of the grain.
        for (let k = 0; k < 2; k++) {
          const nx = k ? 0 : 0.21,
            ny = k ? 0.09 : 0.98,
            nz = k ? 0.99 : 0.02;
          for (const t of [0, 0.37, 0.79, 1.08]) {
            const w = 0.0125 * (t > 1 ? 0.041 : t < 0.2 ? 0.28 : t > 0.78 ? 0.72 : 1);
            const [cx, cy, cz] = head(t);
            const q = g.vertex(
              cx,
              cy - (k ? w : 0),
              cz - (k ? 0 : w),
              (0.58 + 0.45 * t) * warm,
              silver,
              nx,
              ny,
              nz
            );
            g.vertex(cx, cy + (k ? w : 0), cz + (k ? 0 : w), (0.73 + 0.4 * t) * warm, silver, nx, ny, nz);
            if (t) g.strip(q);
          }
        }
        for (let j = 0; j < 9; j++) {
          const t = 0.035 + 0.095 * j,
            phi = 3.79 * j + a;
          const m = Math.sin(phi),
            n = Math.cos(phi),
            [x1, y1, z1] = head(t);
          const [x2, y2, z2] = head(t + 0.194, -0.009, 0.02 * m);
          const [x3, y3, z3] = head(t + 0.327, -0.013, 0.055 * m);
          const q = g.vertex(x1, y1, z1, 0.56 * warm, oat, 0.12, 0.75, n);
          g.vertex(x2, y2 - 0.005 * n, z2 + 0.014 * n + 0.006 * m, 0.86 * warm, silver, -0.2, 0.8, n);
          g.vertex(x2, y2 + 0.005 * n, z2 + 0.014 * n - 0.006 * m, 1.17 * warm, silver, 0.2, 0.9, n);
          g.vertex(x3, y3, z3 + 0.035 * n, 1.22 * warm, silver, 0.1, 0.6, n);
          g.tri(q, q + 2, q + 1, q + 1, q + 2, q + 3);
        }
      }
    }
    // Living blades below the straw. Lower, wider and more curved.
    const c = Math.cos(a),
      s = Math.sin(a);
    const length = h * (i < 6 ? 0.44 : 0.69);
    for (const t of close ? [0, 0.34, 0.62, 0.83, 1] : [0, 1]) {
      const dx = (0.219 + 0.205 * c) * t * t + run * t;
      const x = x0 + dx,
        y = y0 + length * (1.7 * t - 0.89 * t * t),
        z = z0 + (0.2 * s * t + side) * t;
      const w = close ? 0.013 * (0.08 + 0.92 * (1 - t * t)) : 0.036 * (1 - 0.96 * t);
      const q = g.vertex(x - w * s, y, z + w * c, (0.16 + 0.7 * t) * warm, flag, c, 0.34 + t * 0.61, s);
      g.vertex(x + w * s, y - 0.35 * w, z - w * c, (0.22 + 0.89 * t) * warm, flag, c, 0.45 + t * 0.55, s);
      if (t) g.strip(q);
    }
  }
  return g.finish();
}

// Four cupped, overlapping petals with a dark basal stain. Both sides
// transmit light. The anther ring picks up the sun at grazing angles.
export function fieldPoppy(close) {
  const g = sprig();
  for (let i = 0; i < 3; i++) {
    if (!close && i === 2) break;
    const a = i * 2.39,
      c = Math.cos(a),
      s = Math.sin(a);
    const x = c * 0.114,
      z = s * 0.114,
      h = [0.398, 0.297, 0.23][i];
    const dx = 0.082 + 0.067 * c,
      dz = 0.062 * s;
    const stem = (t) => [x + dx * t * t, -0.044 + (h + 0.044) * t, z + dz * t];
    for (const t of close ? [0, 0.38, 0.68, 1] : [0, 1]) {
      const [xx, yy, zz] = stem(t),
        w = close ? 0.0037 : 0.0063;
      const q = g.vertex(xx - w * c, yy, zz - w * s, 0.33 + 0.84 * t, poppyLeaf, -s, 0.69, c);
      g.vertex(xx + w * c, yy, zz + w * s, 0.41 + 0.92 * t, poppyLeaf, -s, 0.69, c);
      if (t) g.strip(q);
    }
    if (close)
      for (let j = 0; j < 5; j++) {
        const u = a + j * 2.72,
          v = Math.cos(u),
          w = Math.sin(u);
        const [bx, by, bz] = stem(j * 0.104 + 0.12);
        const l = 0.107 - 0.008 * j;
        const k = g.vertex(bx, by, bz, 0.5, poppyLeaf);
        for (let n = 0; n < 3; n++) {
          const t = 0.23 + n * 0.23,
            b = n === 0 ? 0.017 : n === 1 ? 0.021 : 0.012;
          const q = g.vertex(
            bx + l * t * v + b * w,
            by + l * t * 0.42,
            bz + l * t * w - b * v,
            0.67,
            poppyLeaf,
            -0.5 * v,
            0.92,
            -0.5 * w
          );
          g.vertex(
            bx + l * t * v - b * w,
            by + l * t * 0.39,
            bz + l * t * w + b * v,
            0.9,
            poppyLeaf,
            -0.36 * v,
            0.72,
            -0.36 * w
          );
          if (n) g.strip(q);
          else g.tri(k, q, q + 1);
        }
        const q = g.vertex(bx + l * v, by + 0.079, bz + l * w, 0.94, poppyLeaf);
        g.tri(q - 2, q - 1, q);
      }
    const [xx, yy, zz] = stem(1);
    function flower(u, rad, lift, tint, lum, angle) {
      const tx = Math.cos(u) * rad,
        tz = Math.sin(u) * rad;
      return g.vertex(
        xx + tx,
        yy + lift + tx * 0.37 * c - tz * 0.42 * s,
        zz + tz,
        lum,
        tint,
        -Math.cos(u) * angle - 0.24 * c,
        0.87,
        -Math.sin(u) * angle + 0.3 * s
      );
    }
    for (let j = 0; j < 4; j++) {
      const mid = a + j * Math.PI * 0.5;
      const rows = close ? 6 : 2;
      const r = 0.061 - i * 0.008;
      const centre = flower(mid, 0.001, 0.001, ink, 0.9, 0);
      for (let k = 0; k <= rows; k++) {
        const v = (k / rows) * 2 - 1,
          u = mid + v * 1.01;
        const t = (0.97 - v * v * 0.29 + 0.08 * Math.sin(4.31 * k + a + j)) * r;
        if (!close) {
          const q = flower(u, t * 1.19, 0.026 - 0.009 * v, silk, 1.08, 0.66);
          if (k) g.tri(centre, q, q - 1);
          continue;
        }
        const q = flower(u, r * 0.225, 0.004, ink, 1, 0.3);
        flower(u, t * 0.66, 0.015 + 0.009 * v, silk, 0.83 + 0.19 * v, 0.48);
        flower(
          u,
          t,
          0.034 + 0.009 * (j % 2) - 0.014 * v + 0.005 * Math.sin(a + 5 * k),
          silk,
          1.07 + 0.14 * v,
          0.89
        );
        if (k)
          g.tri(centre, q, q - 3, q - 3, q, q + 1, q - 3, q + 1, q - 2, q - 2, q + 1, q + 2, q - 2, q + 2, q - 1);
      }
    }
    if (close)
      for (let j = 0; j < 13; j++) {
        const b = (j * tau) / 13;
        const q = flower(b, 0.004, 0.004, ink, 1, 0.07);
        flower(b - 0.15, 0.013, 0.019, ink, 1, 0.17);
        flower(b + 0.15, 0.013, 0.019, ink, 1, 0.17);
        flower(b, 0.014, 0.023, [0.85, 0.46, 0.07], 1, 0.17);
        g.tri(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }
  }
  return g.finish();
}

export function colonies(stack) {
  const rng = new Rng(94111),
    grasses = [],
    flowers = [],
    chips = [];
  const { x: dx, z: dz } = stack.cfg.bridgeDir;
  const taken = new Set();
  function scatter(s, t, r, w, density, red = 0) {
    const spin = rng.float(-0.65, 0.65),
      cs = Math.cos(spin),
      sn = Math.sin(spin);
    for (let n = 0; n < density; n++) {
      const f = Math.sqrt(rng.next()),
        a = rng.next() * tau;
      const u = r * f * Math.sin(a),
        v = w * f * Math.cos(a);
      const sx = s + cs * u + sn * v,
        sz = t + cs * v - sn * u;
      const xx = dz * sx + dx * sz,
        zz = -dx * sx + dz * sz;
      const x = stack.cx + xx,
        z = stack.cz + zz;
      const radius = Math.hypot(xx, zz),
        edge = stack.edgeDist(x, z);
      if (radius < 3.91 || edge < 1.44 || (sz < 0 && Math.abs(sx) < 1.28 + 0.23 * Math.sin(sz * 1.4))) continue;
      const bucket = Math.floor(sx * 3) * 500 + Math.floor(sz * 3);
      if (taken.has(bucket)) continue;
      const y = stack.heightAt(x, z);
      if (y == null) continue;
      taken.add(bucket);
      const b = rng.next();
      const scale = rng.float(0.63, 1.19) * (1 - 0.25 * f) * (0.68 + 0.32 * smoothstep(3.94, 5.63, radius));
      const shade = noise2(0.48 * x, 0.48 * z, 119);
      if (b < red)
        flowers.push({
          x,
          y,
          z,
          scale: scale * rng.float(0.88, 1.22),
          warm: rng.float(0.69, 1.11),
          angle: rng.float(0, tau),
        });
      else if (b < red + 0.15)
        chips.push({
          x,
          y,
          z,
          scale: rng.float(0.06, 0.32),
          warm: rng.float(0.59, 1.17),
          angle: rng.float(0, tau),
        });
      else
        grasses.push({
          x,
          y,
          z,
          scale,
          angle: rng.float(-1.02, .72),
          warm: rng.float(0.66, 1.09) + shade * 0.25,
        });
    }
  }
  for (const [s, t, r, w, n, p] of [
    [-3.8, -10.9, 2.93, 1.3, 89, 0.07],
    [4.9, -11.6, 3.66, 1.54, 130, 0.04],
    [-2.8, -5.17, 1.68, 1.09, 46, 0.24],
    [2.4, -6.38, 1.43, 1.62, 65, 0.19],
    [-4.14, -1.55, 1.48, 2.38, 58, 0.16],
    [4.39, -0.48, 1.1, 2.02, 41, 0.12],
    [-2.67, 4.32, 1.34, 1.11, 33, 0.18],
    [3.48, 5.67, 2.86, 1.27, 45, 0.04],
    [-0.28, 8.17, 2.16, 1.23, 31, 0.1],
    [2.21, -3.36, 0.88, 0.91, 21, 0.36],
  ])
    scatter(s, t, r, w, n, p);
  for (let i = 0; i < 23; i++) {
    const a = rng.next() * tau,
      d = rng.float(7.14, 14.05);
    scatter(
      Math.sin(a) * d,
      Math.cos(a) * d,
      rng.float(1.3, 3.78),
      rng.float(0.68, 1.54),
      rng.int(16, 54),
      rng.next() < 0.36 ? 0.13 : 0
    );
  }
  return { grasses, flowers, chips };
}

export function headland(ctx, stack) {
  const { grasses, flowers, chips } = colonies(stack);
  const wind = { brush: true, sway: 0.32, flutter: 0.013 };
  const material = thinLeaf(
    patchMaterial(
      new T.MeshStandardMaterial({
        roughness: 0.74,
        side: T.DoubleSide,
        vertexColors: true,
        envMapIntensity: 0.68,
      }),
      { wind }
    )
  );
  function patch(type, plants, make, near, far) {
    if (!plants.length) return;
    const matrices = new Float32Array(plants.length * 16),
      colors = new Float32Array(plants.length * 3);
    plants.forEach(({ x, y, z, angle, scale, warm }, i) => {
      mat4(x, y - 0.018, z, angle, scale).toArray(matrices, 16 * i);
      colors.set([warm, warm * (type === 'oats' ? 0.99 : 1), warm * 0.97], i * 3);
    });
    const part = (close) => ({
      parts: [{ geometry: make(close), material, colored: true }],
      castShadow: false,
      zoom: false,
    });
    ctx.lod.addInstanced(
      new InstancedLod(ctx.surface, {
        name: 'floor:' + type,
        matrices,
        colors,
        step: 1.41,
        tuft: { compact: true, ...wind, fadeDist: far[1], step: 0.58 },
        cell: 6,
        levels: [
          { ...part(true), out: near },
          { ...part(false), in: near, out: far },
        ],
      })
    );
  }
  patch('oats', grasses, oats, [2.75, 4.59], [16, 24]);
  patch('poppy', flowers, fieldPoppy, [3.25, 5.21], [16, 23]);
  if (ctx.lightShafts) {
    const { group, material } = ctx.lightShafts;
    const petals = whirlwind(group, material.uniforms, flowers);
    if (petals) ctx.lightShafts.petals = petals;
  }
  // Reuse the lower grass geometry, textures and draw call. Appending
  // these *after* the five stacks have placed their tufts preserves their
  // random streams. Small crowns shelter the bases of the dry stalks.
  if (ctx.meadow?.fringe) {
    const rng = new Rng(23431);
    const shade = [];
    for (const group of [grasses, flowers])
      for (const { x, y, z, scale } of group) {
        if (group === flowers || rng.next() < 0.82) {
          const size = 0.45 + 0.36 * scale;
          shade.push({ x, y, z, scale: 0.42 * size });
          ctx.meadow.fringe.push(x, y, z, size);
        }
      }
    stack.driftShade = shade;
  }
  return chips;
}
