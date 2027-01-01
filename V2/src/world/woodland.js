import * as THREE from 'three';
import { Rng, noise2 } from '../core/rng.js';
import { InstancedLod } from '../render/lod.js';
import { scans } from '../render/scans.js';
import { thinLeaf, patchMaterial } from '../render/materials.js';
import { mat4 } from './builders.js';

// Extra detail is sown from the same surveyed meadow / trunk locations,
// with independent random streams. No new colliders or interaction surfaces.
export function plantWoodland(ctx) {
  const kit = scans.woodland;
  if (!kit) return;
  const seeds = {};
  const rng = new Rng(4082);
  const scatter = (name, x, y, z, r, s, brightness = 1) => {
    const bed = (seeds[name] ??= { transforms: [], colors: [] });
    bed.transforms.push(...mat4(x, y, z, r, s).elements);
    const tint = rng.float(0.78, 1.12) * brightness;
    bed.colors.push(tint * rng.float(0.92, 1.15), tint, tint * rng.float(0.9, 1.12));
  };
  for (const t of [...ctx.forest.items.pine, ...ctx.forest.items.broadleaf]) {
    if (t.scale < 0.7 || Math.hypot(t.x, t.z) < 15) continue;
    const st = Object.values(ctx.stacks).find((s) => Math.hypot(t.x - s.cx, t.z - s.cz) < s.r);
    if (!st || st.normalAt(t.x, t.z).y < 0.92) continue;
    const a = t.rotY + 0.27;
    const sx = t.x + Math.cos(a) * 0.29,
      sz = t.z - Math.sin(a) * 0.29;
    const y = st.heightAt(sx, sz);
    if (y == null || Math.abs(t.y - y) > 0.18) continue;
    scatter('roots', sx, y - 0.025, sz, a, t.scale, 2.09);
    if (rng.next() < 0.23) {
      // An embedded stone in the tree's existing collision footprint.
      scatter(
        'outcrop',
        t.x - 0.25 * Math.cos(a),
        t.y - 0.08,
        t.z + 0.25 * Math.sin(a),
        a + 0.6,
        rng.float(0.41, 0.71)
      );
    }
  }
  const M = ctx.meadow.items;
  for (let i = 0; i < M.length; i += 4) {
    const x = M[i],
      y = M[i + 1],
      z = M[i + 2],
      s = M[i + 3];
    if (s < 0.38 || y < -100 || Math.hypot(x, z) < 15.4) continue;
    const n = noise2(x * 0.24, z * 0.24, 53);
    const p = rng.next();
    if (n > 0.23 && p < 0.18) {
      scatter('bracken', x, y - 0.017, z, rng.next() * 6.28, rng.float(0.8, 1.7) * Math.min(1.1, s), 1.22);
    } else if (n < -0.47 && p < 0.078) {
      const name = Math.sin(x * 0.39) + Math.cos(z * 0.21) > 0 ? 'vinca' : 'astilbe';
      const size = rng.float(1.05, 1.89);
      scatter(name, x, y - 0.015, z, rng.next() * 6.28, size, 1.23);
    } else if (n < -0.18 && p > 0.991) {
      scatter('outcrop', x, y - 0.068, z, rng.next() * 6.28, rng.float(0.23, 0.49), 0.92);
    } else if (p < 0.0019 && y < 10) {
      scatter('stump', x, y - 0.09, z, rng.next() * 6.28, rng.float(0.74, 1.01), 0.93);
    }
  }
  plantButtresses(ctx, scatter);
  const ranges = {
    roots: [11, 16],
    bracken: [10, 15],
    vinca: [11, 16],
    astilbe: [12, 17],
    outcrop: [21, 32],
    stump: [21, 31],
  };
  for (const [key, bed] of Object.entries(seeds)) {
    const { geometry, map, normalMap, alphaMap } = kit[key];
    const material = new THREE.MeshStandardMaterial({
      map,
      normalMap,
      alphaMap,
      alphaTest: alphaMap ? 0.42 : 0,
      roughness: alphaMap ? 0.78 : 0.91,
      envMapIntensity: 0.72,
      side: alphaMap ? THREE.DoubleSide : THREE.FrontSide,
      name: 'floor:' + key,
    });
    patchMaterial(material, alphaMap ? { wind: { brush: true, sway: 0.25, flutter: 0.043 } } : {});
    if (alphaMap) thinLeaf(material);
    const il = new InstancedLod(ctx.surface, {
      name: 'floor:' + key,
      matrices: new Float32Array(bed.transforms),
      colors: new Float32Array(bed.colors),
      step: 1.75,
      cell: 14,
      levels: [{ parts: [{ geometry, material, colored: true }], out: ranges[key], castShadow: false }],
    });
    ctx.lod.addInstanced(il);
  }
}

// Understorey in the lee of the sequoia. The existing bracken and
// wildflower batches carry these few dozen roots. Use their own seed so
// adding detail never moves a landmark, meadow patch or thrown rock.
export function plantButtresses(ctx, scatter) {
  const tree = ctx.surface.getObjectByName('redwood-brackets');
  const st = ctx.stacks.rocks;
  if (!tree || !st) return;
  const rng = new Rng(4394);
  const foot = new THREE.Vector3();
  const world = tree.matrix;
  const occupied = [];
  // Each colony straddles a root, with the tall ferns nearest the bark.
  // Keep the entire jamb and a wide approach to the lift clear.
  for (const [azimuth, density] of [
    [-0.86, 8],
    [0.87, 8],
    [-1.55, 5],
    [1.6, 5],
    [-2.64, 5],
    [2.63, 4],
    [3.13, 6],
  ]) {
    for (let i = 0; i < density; i++) {
      const angle = azimuth + rng.float(-0.19, 0.19),
        side = Math.sin(angle);
      const radius = rng.float(3.72, 5.23) + (Math.abs(angle) > 1.18 ? 0.84 : 0);
      const x = radius * side,
        z = radius * Math.cos(angle);
      if (z > 0 && Math.abs(x) < 2.84) continue;
      foot.set(x, 0, z).applyMatrix4(world);
      const soil = st.heightAt(foot.x, foot.z);
      if (soil == null || Math.abs(soil - foot.y) > 0.26 || ctx.creek?.immersed(foot.x, soil, foot.z) > 0.008)
        continue;
      foot.y = soil;
      if (occupied.some((p) => p.distanceToSquared(foot) < 0.078)) continue;
      occupied.push(foot.clone());
      const name = i === 1 ? 'outcrop' : i % 3 === 2 ? 'astilbe' : 'bracken';
      const s =
        name === 'outcrop'
          ? rng.float(0.19, 0.36)
          : name === 'bracken'
            ? rng.float(0.65, 1.67)
            : rng.float(0.9, 1.34);
      scatter(
        name,
        foot.x,
        soil - (name === 'outcrop' ? 0.061 : 0.018),
        foot.z,
        rng.float(0, Math.PI * 2),
        s,
        name === 'outcrop' ? 0.85 : 1.13
      );
    }
  }
  return occupied.length;
}
