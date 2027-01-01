// Small colonies of bracket fungi on the shaded buttresses. A fan is a
// continuous shell, from the brown perennial crown over its new ivory lip
// and back to the tree through the pale pore surface. The Bark sampler is
// shared with the trunk, so branches and fruiting bodies need no ray casts.
import { bracketView } from './bracketView.js';
import * as THREE from 'three';
import { Rng, smoothstep, fbm2, lerp } from '../core/rng.js';
import { patchMaterial } from '../render/materials.js';
import { scans } from '../render/scans.js';

// Width and height here are metres. Angles are in the lift's frame, with
// zero facing out through the doors. Nothing grows along the entry path.
const colonies = [
  // angle, bottom, spread per side, number of bodies, lean
  [-0.96, 0.49, 0.29, 5, 1],
  [-0.84, 1.51, 0.15, 3, -1],
  [0.84, 1.03, 0.22, 4, 1],
  [1.25, 2.12, 0.16, 2, -1],
  [-1.65, 2.74, 0.26, 4, 1],
  [-2.17, 0.84, 0.18, 3, 1],
  [2.39, 0.86, 0.32, 6, -1],
  [2.34, 2.25, 0.22, 4, 1],
  [3.33, 2.99, 0.28, 4, -1],
  [3.42, 4.48, 0.16, 2, 1],
  [1.8, 0.33, 0.14, 3, -1],
];
// Fractional extent, elevation, layer colour, surface occlusion. Close
// growth rings alternate between ochres, iron red and fresh golden ends.
const layers = [
  [0.05, 0.31, 0x542d1a, 0.31],
  [0.29, 0.277, 0x93572d, 0.72],
  [0.46, 0.223, 0x6d3317, 1],
  [0.58, 0.199, 0xb56a29, 0.94],
  [0.68, 0.161, 0x8e4017, 0.96],
  [0.81, 0.136, 0xd38732, 1],
  [0.866, 0.105, 0xc16a20, 1],
  [0.955, 0.087, 0xf8bf63, 1],
  [1, 0.049, 0xffe1a1, 1],
  [0.983, 0.008, 0xf4d8a4, 0.87],
  [0.876, -0.018, 0xe0b579, 0.68],
  [0.52, -0.067, 0xc9935e, 0.56],
  [0.09, -0.191, 0x865336, 0.24],
].map(([r, y, c, shade]) => ({ r, y, tint: new THREE.Color(c).multiplyScalar(shade) }));

export function brackets(shape) {
  const rng = new Rng(712901),
    sample = {};
  const pos = [],
    uv = [],
    color = [],
    index = [];
  const clusters = [];
  for (const [phi, height, base, n, lean] of colonies) {
    let level = height;
    for (let i = 0; i < n; i++) {
      const span = base * (1 - (0.48 * i) / n) * rng.float(0.75, 1.13);
      const angle = phi + (lean * i * 0.046 + (i % 2 ? 0.051 : -0.051)) * base;
      const root = shape.at(angle, level, sample).r;
      const start = pos.length / 3,
        cols = span > 0.18 ? 30 : 18;
      const depth = rng.float(0.69, 0.98),
        pitch = rng.float(-0.22, 0.07);
      const roll = rng.float(-0.16, 0.18),
        tilt = rng.float(0.7, 1.15);
      const seed = rng.float(0, 9),
        tone = rng.float(0.75, 1.15),
        age = rng.float(0.67, 1.17);
      const offsetU = rng.next(),
        offsetV = rng.next();
      for (const [row, layer] of layers.entries()) {
        for (let k = 0; k <= cols; k++) {
          const t = (2 * k) / cols - 1,
            a = t * 1.67;
          const f = Math.sin(a),
            e = Math.cos(a),
            r = layer.r;
          const scallop =
            1 +
            0.091 * Math.sin(3 * a + seed) +
            0.041 * Math.cos(6 * a - seed) -
            0.022 * Math.sin(12 * a + seed) +
            0.033 * fbm2(3 * a, seed + 2 * r, 3, 46);
          const along = f * r * span * scallop;
          const out = e * r * span * depth * scallop;
          const turn = angle + along / root;
          const bend = roll * f + pitch * e + 0.04 * Math.cos(5 * a + seed) + 0.021 * Math.sin(10 * a + 2 * seed);
          const y =
            level +
            span *
              (tilt * layer.y +
                bend * r +
                0.023 * Math.sin(5 * a + seed) * Math.sin(Math.PI * r) +
                0.018 * Math.sin(4 * a - seed) * Math.sin(Math.PI * r));
          // Extend each fan into the furrow both at the root and at its
          // two ends. Grip the bark without copying each high-frequency ridge.
          const bark = shape.at(turn, y, sample).r;
          const radius = lerp(root, bark, 0.82 - 0.56 * r * Math.max(0, e)) + out - 0.032;
          pos.push(Math.sin(turn) * radius, y, Math.cos(turn) * radius);
          uv.push(offsetU + along * 1.34, offsetV + (row < 9 ? out : 2 * span - out) * 1.34);
          const v =
            tone *
            (0.62 + 0.38 * smoothstep(0.1, 0.8, r) + (i === n - 1 ? 0.04 : 0)) *
            (0.89 + 0.1 * e + 0.19 * fbm2(5 * f, 13 * r, 2, 34)) *
            (0.57 + 0.43 * smoothstep(-0.04, 0.38, e * r));
          const c = layer.tint;
          color.push(c.r * v, c.g * v * age, c.b * v * age);
          if (row && k) {
            const p = pos.length / 3 - 1,
              q = p - cols - 1;
            // At the centre, out points down +Z and right points +X.
            // Their cross product is the crown's upward normal.
            index.push(q - 1, p - 1, q, q, p - 1, p);
          }
        }
      }
      clusters.push({ angle, level, span, start, cols, root });
      level += span * rng.float(0.42, 0.74);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return { geo, clusters };
}

// Tinted into the existing shade attribute. Cold green patches reach
// higher into sheltered cracks. Preserve the old burnt scar.
export function moss(phi, y, ridge, burn, r, col, o) {
  if (y > 5.2 || burn > 0.95) return;
  const u = Math.sin(phi) * r,
    v = Math.cos(phi) * r;
  const patch = fbm2(u * 0.85 + y * 0.43, v * 1.45 - y * 0.76, 4, 91);
  const moisture = (1 - smoothstep(-0.5, 4.6, y)) * (0.8 - 0.3 * ridge) + 0.63 * patch;
  const m = smoothstep(0.28, 0.82, moisture) * (1 - burn);
  col[o] *= 1 - 0.38 * m;
  col[o + 1] *= 1 + 0.56 * m;
  col[o + 2] *= 1 - 0.26 * m;
}

export function growBrackets(ctx, shape, world) {
  const { geo, clusters } = brackets(shape);
  // The existing granular scan gives the velvet and pore faces a fine
  // structure in raking light. These maps are already in the material set.
  const grain = scans.plaster;
  const material = patchMaterial(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: grain?.map ?? null,
      color: grain ? new THREE.Color(3.31, 3.91, 4.63) : new THREE.Color(1, 1, 1),
      normalMap: grain?.normal ?? null,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: grain?.rough ?? null,
      roughness: 0.87,
      envMapIntensity: 0.77,
    })
  );
  const m = new THREE.Mesh(geo, material);
  m.applyMatrix4(world);
  m.matrixAutoUpdate = false;
  m.name = 'redwood-brackets';
  const select = bracketView(geo, clusters);
  m.onBeforeRender = (r, s, camera) => geo.setDrawRange(0, select(camera, m.matrixWorld));
  m.receiveShadow = true;
  m.castShadow = false;
  ctx.surface.add(m);
  ctx.lod.add(m, { out: [13, 21], name: m.name });
  return m;
}
