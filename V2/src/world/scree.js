import { headland } from './headland.js';
import { terraces, paintAlpine } from './terraces.js';
import * as THREE from 'three';
import { Rng, noise2 } from '../core/rng.js';
import { InstancedLod } from '../render/lod.js';
import { materials } from '../render/materials.js';
import { scans } from '../render/scans.js';

// Split faces keep the main fracture hard. The small bevel at the crown
// catches a ribbon of sunlight even when the ledge is almost in silhouette.
function shale() {
  const pos = [],
    uv = [],
    color = [];
  const contour = [
    [0.94, 0.18, 0.3],
    [0.51, 0.62, 0.45],
    [-0.37, 0.58, 0.37],
    [-0.94, 0.17, 0.48],
    [-0.81, -0.29, 0.49],
    [-0.19, -0.62, 0.54],
    [0.78, -0.47, 0.32],
  ];
  const rings = [
    contour.map(([x, z]) => [x * 0.68, -0.62, z * 0.76]),
    contour.map(([x, z, h]) => [x, h - 0.18, z]),
    contour.map(([x, z, h]) => [x * 0.92 - 0.04, h, z * 0.83]),
  ];
  function face(a, b, c) {
    for (const [x, y, z] of [a, b, c]) {
      pos.push(x, y, z);
      uv.push(x * 0.44 + y * 0.16, z * 0.41 + y * 0.33);
      const k = THREE.MathUtils.clamp(0.55 + 0.74 * y, 0.13, 1);
      color.push(0.67 * k, 0.88 * k, 1.17 * k);
    }
  }
  for (let i = 0; i < contour.length; i++) {
    const j = (i + 1) % contour.length;
    for (let k = 0; k < 2; k++) {
      const bottom = rings[k],
        top = rings[k + 1];
      face(bottom[i], top[i], bottom[j]);
      face(top[i], top[j], bottom[j]);
    }
    face(rings[2][i], [-0.07, 0.55, 0.04], rings[2][j]);
  }
  const geo = new THREE.BufferGeometry();
  for (const [name, data] of Object.entries({ position: pos, uv, color }))
    geo.setAttribute(name, new THREE.Float32BufferAttribute(data, name === 'uv' ? 2 : 3));
  geo.computeVertexNormals();
  return geo;
}

// Tangential seams of exposed shale restricted to the unwalkable flanks.
// Reuse the exact terrain normals, and keep every ledge clear of both
// trails, the observatory plateau and the entire cut into the mine.
export function scree(ctx, stack, trail, spur, mine, sx, sz) {
  if (!scans.rock) return;
  const rng = new Rng(4317);
  const matrices = [],
    colors = [],
    shadow = [];
  const up = new THREE.Vector3(0, 1, 0),
    turn = new THREE.Quaternion(),
    pose = new THREE.Object3D(),
    q = {};
  for (let i = 0; i < 304; i++) {
    const a = rng.float(0, Math.PI * 2),
      r = rng.float(10.2, 46);
    const x = sx + Math.cos(a) * r,
      z = sz + Math.sin(a) * r;
    const band = noise2(x * 0.166, z * 0.166, 417);
    if (band < -0.12) continue;
    const width = 0.44 + 1.24 * rng.next() ** 0.66;
    const fracture = a + rng.float(-0.87, 0.87);
    const shards = rng.int(2, 8);
    for (let j = 0; j < shards; j++) {
      const f = j === 0 ? 0 : rng.float(-2.6, 2.6) * width;
      const xx = x - Math.sin(fracture) * f + rng.float(-0.46, 0.46);
      const zz = z + Math.cos(fracture) * f + rng.float(-0.46, 0.46);
      const s = width * (j === 0 ? 1 : rng.float(0.2, 0.92));
      if (Math.hypot(xx - sx, zz - sz) < 9.5 + s || mine.near(xx, zz, s + 0.5)) continue;
      if (trail.near(xx, zz, q).d < 1.51 + s || spur.near(xx, zz, q).d < 1.51 + s) continue;
      const n = stack.normalAt(xx, zz);
      if (n.y > 0.762 || n.y < 0.19) continue;
      const y = stack.heightAt(xx, zz);
      if (y == null) continue;
      pose.position.set(xx, y - rng.float(0.08, 0.23) * s, zz);
      pose.quaternion.setFromUnitVectors(up, n);
      turn.setFromAxisAngle(up, 1.57 - fracture + rng.float(-0.63, 0.63));
      pose.quaternion.multiply(turn);
      pose.scale.set(s, s * rng.float(0.73, 1.17), s * rng.float(0.39, 1.02));
      pose.updateMatrix();
      matrices.push(...pose.matrix.elements);
      const k = rng.float(0.67, 1.15);
      colors.push(k, k, k * rng.float(0.87, 1.19));
      shadow.push({ x: xx, y, z: zz, scale: s });
    }
  }
  if (!matrices.length) return;
  stack.scree = shadow;
  paintAlpine(stack.capGeo);
  terraces(ctx, stack, trail, spur, mine, sx, sz);
  ctx.lod.addInstanced(
    new InstancedLod(ctx.surface, {
      name: 'floor:shale',
      matrices: new Float32Array(matrices),
      colors: new Float32Array(colors),
      step: 2.8,
      cell: 12,
      levels: [
        {
          parts: [{ geometry: shale(), material: materials().cliff, colored: true }],
          out: [58, 77],
          castShadow: false,
        },
      ],
    })
  );
}

// End is windswept and almost bare. Shallow fractured ridges break up
// the turf at the lip. Keep the bridge approach and the aperture clear.
// Each crown rises less than a normal step above the walkable cap.
export function shore(ctx, stack) {
  if (!scans.rock) return;
  const rng = new Rng(88031),
    pose = new THREE.Object3D(),
    up = new THREE.Vector3(0, 1, 0);
  const matrices = [],
    colors = [],
    shadow = [];
  const dir = stack.cfg.bridgeDir;
  for (let i = 0; i < 83; i++) {
    const a = ((i + rng.next()) * Math.PI * 2) / 83,
      c = Math.cos(a),
      s = Math.sin(a);
    if (c * dir.x + s * dir.z < -0.91 || noise2(c * 3, s * 3, 76) < -0.18) continue;
    const root = stack.edgeR(a) - rng.float(0.65, 1.85);
    const bank = rng.float(0.3, 1.1);
    const n = rng.int(3, 8);
    for (let j = 0; j < n; j++) {
      const r = root - rng.float(0, j === 0 ? 0.13 : 2.8);
      const side = rng.float(-1.13, 1.13);
      const x = stack.cx + r * c - side * s,
        z = stack.cz + r * s + side * c;
      const y = stack.heightAt(x, z);
      if (y == null) continue;
      const normal = stack.normalAt(x, z);
      const size = bank * (j === 0 ? 1 : rng.float(0.12, 0.68));
      // The blade of stone points along the cliff, with its narrow
      // dimension crossing the rim. Sink the broad foot into the soil.
      pose.position.set(x, y - 0.044 * size, z);
      pose.quaternion.setFromUnitVectors(up, normal);
      pose.rotateY(1.57 - a + rng.float(-0.52, 0.52));
      pose.scale.set(size, 0.38 * size, size * rng.float(0.38, 0.86));
      pose.updateMatrix();
      matrices.push(...pose.matrix.elements);
      const v = rng.float(0.55, 1.16);
      colors.push(v * 1.06, v * 0.86, v * 0.74);
      shadow.push({ x, y, z, scale: size });
    }
  }
  // Embed the small chips beside the last trail in the same draw.
  for (const { x, y, z, scale, warm, angle } of headland(ctx, stack)) {
    pose.position.set(x, y - 0.079 * scale, z);
    pose.quaternion.setFromUnitVectors(up, stack.normalAt(x, z));
    pose.rotateY(angle);
    pose.scale.set(scale, 0.61 * scale, 0.91 * scale);
    pose.updateMatrix();
    matrices.push(...pose.matrix.elements);
    colors.push(warm * 0.77, warm * 0.73, warm * 0.78);
    shadow.push({ x, y, z, scale });
  }
  stack.scree = shadow;
  if (!matrices.length) return;
  ctx.lod.addInstanced(
    new InstancedLod(ctx.surface, {
      name: 'floor:shore',
      matrices: new Float32Array(matrices),
      colors: new Float32Array(colors),
      step: 2.5,
      cell: 16,
      levels: [
        {
          parts: [{ geometry: shale(), material: materials().cliff, colored: true }],
          out: [65, 90],
          castShadow: false,
        },
      ],
    })
  );
}

// Bake soft occlusion into existing terrain vertices. The grid holds just
// static geometry, never the movable boulders or the destructible tor.
// This costs no fragments, textures or passes on the GPU.
export function bakeGroundShade(ctx) {
  if (!scans.ground) return;
  const field = new Map(),
    cell = 4,
    key = (x, z) => x * 2048 + z;
  function add({ x, y, z }, r, k) {
    if (r < 0.32 || y < -100) return;
    const l = Math.floor((x - r) / cell),
      b = Math.floor((z - r) / cell);
    for (let i = l; i <= Math.floor((x + r) / cell); i++)
      for (let j = b; j <= Math.floor((z + r) / cell); j++) {
        const id = key(i, j),
          bucket = field.get(id) ?? [];
        bucket.push({ x, y, z, inv: 1 / (r * r), k });
        field.set(id, bucket);
      }
  }
  for (const tree of [...ctx.forest.items.pine, ...ctx.forest.items.broadleaf]) add(tree, tree.scale * 2.85, 0.49);
  for (const shrub of ctx.forest.items.shrub) add(shrub, shrub.scale * 1.1, 0.32);
  for (const batch of ctx.pebbles.items) for (const stone of batch) add(stone, stone.s * 2.6, 0.42);
  for (const stack of Object.values(ctx.stacks)) {
    for (const tuft of stack.driftShade ?? []) add(tuft, tuft.scale * 1.86, 0.24);
    for (const rock of stack.scree ?? []) add(rock, rock.scale * 1.45, 0.48);
    const { position: p, color: c } = stack.capGeo.attributes;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        z = p.getZ(i),
        y = p.getY(i);
      const list = field.get(key(Math.floor(x / cell), Math.floor(z / cell)));
      if (!list) continue;
      let f = 1;
      for (const t of list) {
        const r2 = ((t.x - x) ** 2 + (t.y - y) ** 2 + (t.z - z) ** 2) * t.inv;
        if (r2 < 1) f *= 1 - t.k * (1 - r2) ** 2;
      }
      f = Math.max(0.36, f);
      c.setXYZ(i, c.getX(i) * f, c.getY(i) * f, c.getZ(i) * (0.1 + 0.9 * f));
    }
  }
}
