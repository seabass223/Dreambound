import * as THREE from 'three';
import { Rng, noise2 } from '../core/rng.js';
import { patchMaterial, thinLeaf } from '../render/materials.js';
import { InstancedLod } from '../render/lod.js';
import { scans } from '../render/scans.js';
import { erodeEdges, looseStone } from '../render/looseStone.js';
import { makeRockGeometry } from './features.js';
import { mat4, mergeParts } from './builders.js';

// Bent, tapered sedge leaves. Each blade has its own roll, bow and lean,
// with pale outer leaves folding out over the water. The wind deforms
// the whole clump from its root, leaving the wet ends of the stems fixed.
function sedge(rng) {
  const vertices = [],
    colors = [],
    indices = [];
  for (let i = 0; i < 14; i++) {
    const a = 2.4 * i,
      c = Math.cos(a),
      s = Math.sin(a);
    const old = i / 14,
      lean = old * 0.55 + rng.float(0.08, 0.31);
    const h = rng.float(0.66, 0.91),
      span = rng.float(0.009, 0.025);
    const reach = 0.03 + old * 0.09,
      roll = rng.float(-1.1, 1.1);
    const color = new THREE.Color().setRGB(0.135 + old * old * 0.3, 0.28 + old * 0.087, 0.047 + old * 0.054);
    const base = vertices.length / 3;
    for (let j = 0; j <= 4; j++) {
      const t = j * 0.25,
        radius = reach + t * 0.084 + t * t * lean * 0.66;
      const y = -0.07 + h * t * (1.22 - lean * t * 0.95);
      const width = span * Math.sqrt(1 - t * t);
      for (const side of [-1, 1]) {
        const k = side * width,
          twist = t * roll + 0.51;
        vertices.push(
          c * radius + s * k * Math.cos(twist),
          y + k * Math.sin(twist),
          s * radius - c * k * Math.cos(twist)
        );
        const l = 0.24 + 0.89 * t;
        colors.push(color.r * l, color.g * l, color.b * l);
      }
      if (j) {
        const k = base + j * 2;
        indices.push(k - 2, k, k - 1);
        if (j < 4) indices.push(k - 1, k, k + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// Cinnamon-coloured cattail spikes above the clump. Cheap polygonal stalks
// keep the slender cylindrical silhouette visible from all directions.
function rush(rng, tuft) {
  const stalk = new THREE.CylinderGeometry(0.005, 0.01, 1.06, 5, 1, true);
  const head = new THREE.SphereGeometry(1, 6, 4);
  const parts = [{ geo: tuft }];
  for (let i = 0; i < 2; i++) {
    const a = i * 2.64 + 0.2;
    const lean = rng.float(0.07, 0.18),
      s = rng.float(0.7, 1.18);
    const stem = mat4(0.08 * Math.sin(a), -0.02, 0.08 * Math.cos(a), a, s, s, s, lean);
    const place = (h, x, y, z) => stem.clone().multiply(mat4(0, h, 0, 0, x, y, z));
    parts.push(
      { geo: stalk, matrix: place(0.53, 1, 1, 1), color: 0x929349 },
      { geo: head, matrix: place(0.96, 0.023, 0.098, 0.024), color: 0x813e23 }
    );
  }
  return mergeParts(parts);
}

export function plantBanks(ctx, stack, { stream, bedAt, start, onRock, path, targets }) {
  if (!scans.river || !scans.rock) return;
  const rng = new Rng(725);
  const beds = { sedge: [], rush: [], stone: [] };
  const colors = { sedge: [], rush: [], stone: [] };
  const up = new THREE.Vector3(0, 1, 0), tilt = new THREE.Quaternion(), rotation = new THREE.Matrix4();
  // Follow the carved surface. An analytic ribbon's width is only an upper
  // bound: measure the waterline on both banks, including on sharp bends.
  const q = {};
  for (const side of [-1, 1])
    for (let t = start + 1; t < stream.total - 5; t += rng.float(0.28, 0.61)) {
      const p = stream.pointAt(t),
        l = side / (Math.hypot(p.dx, p.dz) || 1);
      const nx = -p.dz * l,
        nz = p.dx * l,
        water = bedAt(t) + 0.34;
      let off = 1.05;
      for (; off < 3.4; off += 0.14) {
        if ((stack.heightAt(p.x + nx * off, p.z + nz * off) ?? Infinity) > water - 0.03) break;
      }
      if (off >= 3.4) continue;
      const n = noise2(0.32 * t, side, 419) * 0.61 + noise2(0.11 * t, side, 614) * 0.56;
      const count = n > 0.14 ? 3 : n > -0.12 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const u = off + rng.float(-0.37, 0.72),
          drift = rng.float(-0.21, 0.21);
        const x = p.x + nx * u - nz * drift,
          z = p.z + nz * u + nx * drift;
        const y = stack.heightAt(x, z);
        if (y == null || y > water + 0.41 || y < water - 0.27 || onRock(x, z)) continue;
        path.closest(x, z, q);
        if (q.d < 1.3 || targets.some((v) => Math.hypot(v.x - x, v.z - z) < 3.5)) continue;
        const stone = n < 0.01 || rng.next() < 0.29;
        const rushes = !stone && n > 0.28 && rng.next() < 0.26;
        const species = stone ? 'stone' : rushes ? 'rush' : 'sedge';
        const scale = stone ? rng.float(0.06, 0.225) : rng.float(0.42, 0.87) * (1 + 0.68 * n);
        const turn = rng.next() * 6.28;
        const pose = mat4(
          x, y, z, turn, scale,
          scale * (stone ? rng.float(.58, 1.15) : 1),
          scale * rng.float(.68, 1.22)
        );
        if (stone) {
          // Align the broad face with the bank. Bury part of the stone
          // along the same normal, including on the steeper outer bends.
          const axis = stack.normalAt(x, z);
          pose.setPosition(0, 0, 0);
          pose.premultiply(rotation.makeRotationFromQuaternion(tilt.setFromUnitVectors(up, axis)));
          const bury = .095 * scale;
          pose.setPosition(x - axis.x*bury, y - axis.y*bury, z - axis.z*bury);
        }
        beds[species].push(...pose.elements);
        const light = rng.float(0.59, 1.12);
        if (stone) colors.stone.push(light, .46 + .43*Math.cos(turn), water);
        else colors[species].push(light * rng.float(0.82, 1.21), light, light * 0.85);
      }
    }
  const leaves = sedge(rng);
  const leafMat = thinLeaf(
    patchMaterial(
      new THREE.MeshLambertMaterial({
        side: THREE.DoubleSide,
        vertexColors: true,
      }),
      { wind: { brush:true, sway: 0.17, flutter: 0.021 }, fadeDist: 28 }
    )
  );
  const pebble = erodeEdges(makeRockGeometry(728, 1), .68);
  for (const [key, geometry, material, max] of [
    ['sedge', leaves, leafMat, 28],
    ['rush', rush(rng, leaves), leafMat, 28],
    ['stone', pebble, looseStone(), 19],
  ]) {
    if (!beds[key].length) continue;
    ctx.lod.addInstanced(
      new InstancedLod(ctx.surface, {
        name: 'floor:' + key,
        matrices: new Float32Array(beds[key]),
        colors: new Float32Array(colors[key]),
        step: 2,
        cell: 11,
        levels: [{ parts: [{ geometry, material, colored: true }], max, out: key === 'stone' ? [14, max] : null, zoom: false }],
      })
    );
  }
}
