import * as THREE from 'three';
import { Rng } from '../core/rng.js';
import { InstancedLod } from '../render/lod.js';
import { once, tex } from '../render/textures.js';
import { scans } from '../render/scans.js';
import { patchMaterial, thinLeaf } from '../render/materials.js';
import { mat4, mergeParts } from './builders.js';

// A fan of arching, gently twisted leaves. The midrib is a ridge, not a plane.
// All fronds in the forest share this one mesh and material.
export function swordFern(rng) {
  const parts = [];
  for (let i = 0; i < 8; i++) {
    const frond = new THREE.PlaneGeometry(1, 1, 2, 5);
    const { position: p, uv } = frond.attributes;
    const length = rng.float(0.45, 0.9);
    const spread = 0.24 + 0.068 * i;
    for (let j = 0; j < p.count; j++) {
      const t = uv.getY(j),
        x = uv.getX(j) - 0.5;
      p.setXYZ(
        j,
        length * x * 0.61,
        length * (t * (1.3 - spread * 0.2) - t * t * spread * 0.9 + Math.abs(x) * 0.08),
        length * (1.34 * spread * t + Math.sin(t * 3 + i) * 0.035 + x * t * 0.12)
      );
    }
    frond.computeVertexNormals();
    parts.push({
      geo: frond,
      matrix: mat4(0, 0, 0, i * 2.4),
      color: new THREE.Color(0.38 + i * 0.025, 0.55 + i * 0.025, 0.36),
    });
  }
  return mergeParts(parts);
}

// Low sedge. Each tuft grows from several separate sites. A few dry
// stems arc over the blades, which taper and twist at the tip. The
// folded ribbons below put the sites at different depths in the clump.
export function sedge() {
  return once('sedge', () => {
    const c = document.createElement('canvas');
    const W = (c.width = 512),
      H = (c.height = 256);
    const g = c.getContext('2d'),
      r = new Rng(4203);
    const rgb = (a, b, c) => `rgb(${a | 0},${b | 0},${c | 0})`;
    for (let i = 0; i < 13; i++) {
      const base = (i + r.float(1.2, 1.8)) * (W / 15),
        rise = r.float(0.51, 0.97);
      const bent = r.float(-25, 30);
      for (let j = 0; j < 12; j++) {
        const young = j < 3,
          straw = !young && r.next() < 0.085;
        const shade = r.float(0.68, 1.14);
        const x = base + r.float(-21, 21),
          h = rise * H * r.float(0.27, straw ? 1.03 : 0.95);
        const curve = bent + r.float(-53, 53),
          droop = Math.abs(curve) * r.float(0.04, 0.67);
        const y = H - h + droop,
          w = r.float(1.14, 2.8);
        const tint = g.createLinearGradient(0, H, 0, H - h);
        tint.addColorStop(0, '#2f361c');
        tint.addColorStop(0.53, rgb(74 * shade, 90 * shade, 42 * shade));
        tint.addColorStop(1, straw ? '#ceb378' : rgb(129 * shade, 145 * shade, 71 * shade));
        g.fillStyle = tint;
        g.beginPath();
        g.moveTo(x - w, H);
        g.bezierCurveTo(x - w, H - h * 0.41, x + curve * 0.44 - w, H - h * 1.02, x + curve, y);
        g.bezierCurveTo(x + curve * 0.48 + w, H - h * 0.95, x + w, H - h * 0.49, x + w, H);
        g.fill();
        if (straw) {
          g.fillStyle = rgb(189 * shade, 159 * shade, 91 * shade);
          g.beginPath();
          g.ellipse(x + curve, y, 1.46, 9, Math.atan2(curve, h * 0.36) - Math.PI * 0.5, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    return tex(c, { repeat: false, aniso: 2 });
  });
}

// Asymmetrical, folded ribbons. Each has its own base and direction
// of growth, so close overhead views don't reveal a shared centre line.
export function turf(atlas = false) {
  const pos = [],
    uv = [],
    normal = [],
    color = [],
    idx = [];
  for (const [a, ox, oz, l, h] of [
    [0.23, 0.04, 0.02, 1.56, 0.59],
    [2.28, 0.015, 0.11, 1.28, 0.46],
    [3.97, -0.17, -0.11, 1.41, 0.51],
  ]) {
    const start = pos.length / 3;
    for (let i = 0; i < 3; i++) {
      const c = Math.cos(a),
        s = Math.sin(a);
      for (let j = 0; j < 2; j++) {
        const reach = (i - 1) * l * (0.45 + 0.067 * j),
          bend = (i === 1 ? 0.072 : -0.062) + 0.042 * j;
        const x = reach * c - bend * s,
          z = reach * s + bend * c;
        // The top edge follows the tallest seed heads. Keep the same
        // texel pitch on the shoulders and at the tip. The integer part
        // of U names the ribbon and is stripped in the vertex shader.
        const v = atlas ? (j ? (i === 1 ? 0.956 : 0.629) : 0.006) : j;
        const u = a > 3 ? 1 - i * 0.5 : i * 0.5;
        pos.push(x + ox, h * v * (atlas ? 1.23 : 1) - 0.055, z + oz);
        normal.push(0.44 * x, 1, 0.44 * z);
        uv.push(atlas ? start / 6 + 0.004 + 0.992 * u : u, v);
        const shade = 0.55 + v * (atlas ? 0.81 : 0.58);
        color.push(shade * 0.99, shade * 1.04, shade * 0.91);
      }
      if (i) {
        const k = start + i * 2;
        idx.push(k - 2, k - 1, k, k, k - 1, k + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [k, v] of Object.entries({ position: pos, uv, normal, color }))
    g.setAttribute(k, new THREE.Float32BufferAttribute(v, k === 'uv' ? 2 : 3));
  g.setIndex(idx);
  return g;
}

// Arching ribbons with a bend along their length and a pointed tip. The
// clump has seven sites of growth, each splaying out in its own direction.
function blades(rng) {
  const pos = [],
    normal = [],
    color = [],
    idx = [];
  for (let i = 0; i < 7; i++) {
    const angle = i * 2.39996,
      d = Math.sqrt(rng.next()) * 0.65;
    const x = Math.cos(angle) * d,
      z = Math.sin(angle) * d;
    const scale = rng.float(0.74, 1.15);
    for (let j = 0; j < 6; j++) {
      const a = rng.float(0, 6.28),
        c = Math.cos(a),
        s = Math.sin(a);
      const h = rng.float(0.135, 0.365) * scale,
        lean = rng.float(0.04, 0.205),
        width = rng.float(0.006, 0.015);
      const first = pos.length / 3;
      const sun = rng.float(0.75, 1.1);
      for (const [t, side] of [
        [0, -1],
        [0, 1],
        [0.61, -1],
        [0.61, 1],
        [1, 0],
      ]) {
        const w = width * side * (1 - 0.68 * t),
          out = lean * t * t + 0.052;
        pos.push(x + c * w + s * out, h * t - 0.033, z + s * w - c * out);
        normal.push(s * 0.47, 0.88, -c * 0.47);
        const l = (0.1 + t * t) * sun;
        color.push(l * 0.245, l * 0.32, l * 0.066);
      }
      for (const k of [0, 1, 2, 2, 1, 3, 2, 3, 4]) idx.push(k + first);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [k, v] of Object.entries({ position: pos, normal, color }))
    g.setAttribute(k, new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  return g;
}

export function understory(parent, lod, matrices, colors) {
  if (!scans.fern) return;
  const rng = new Rng(791);
  const mats = [],
    shades = [],
    clumps = [],
    hues = [];
  for (let i = 0; i < matrices.length; i += 16) {
    const x = matrices[i + 12],
      z = matrices[i + 14],
      scale = matrices[i + 5];
    // Existing meadow seeds already exclude architecture, puzzle markers
    // and trails. Thin the ferns on exposed highlands and inside the dome.
    const patch = Math.sin(x * 0.63 + Math.sin(z * 0.93)) + Math.cos(z * 0.53 - x * 0.4);
    // Occasional dense stands of flowering fescue toward the banks.
    if (scale > 0.52 && patch < -0.54 && rng.next() < 0.14) {
      const size = rng.float(0.44, 0.76) * scale;
      clumps.push(...mat4(x, matrices[i + 13], z, rng.float(0, 6.28), size).elements);
      hues.push(rng.float(0.32, 0.59), rng.float(0.28, 0.43), 0.38);
    }
    if (scale <= 0 || patch < 0.1 || rng.next() > (Math.hypot(x, z) < 15 ? 0.022 : scans.woodland ? 0.084 : 0.29))
      continue;
    const size = rng.float(0.42, 1.22) * scale;
    mats.push(...mat4(x, matrices[i + 13], z, rng.float(0, 6.28), size).elements);
    const k = rng.float(0.7, 1.12);
    shades.push(k, k, k);
  }
  const fern = thinLeaf(
    patchMaterial(
      new THREE.MeshStandardMaterial({
        map: scans.fern,
        alphaTest: 0.44,
        side: THREE.DoubleSide,
        vertexColors: true,
        roughness: 0.69,
      }),
      { wind: { brush:true, sway: 0.16, flutter: 0.025 }, fadeDist: 26 }
    )
  );
  const bladeWind={brush:true,rooted:!!scans.thatch,sway:.54}, bladeLimit=8;
  const grass = thinLeaf(
    patchMaterial(
      new THREE.MeshLambertMaterial({
        side: THREE.DoubleSide,
        vertexColors: true,
      }),
      { wind: bladeWind, fadeDist: bladeLimit }
    )
  );
  const plant = (name, geometry, material, transforms, tints, max) =>
    lod.addInstanced(
      new InstancedLod(parent, {
        name,
        matrices: transforms,
        colors: tints,
        step: 2,
        tuft: name==='blades' ? {compact:true,...bladeWind,fadeDist:bladeLimit,step:.65} : null,
        cell: 8,
        levels: [{ parts: [{ geometry, material, colored: true }], max, zoom: false, castShadow: false }],
      })
    );
  plant('fern', swordFern(rng), fern, new Float32Array(mats), new Float32Array(shades), 26);
  plant('blades', blades(rng), grass, matrices, colors, 9);
  if (scans.grass) {
    const tuft = thinLeaf(
      patchMaterial(
        new THREE.MeshLambertMaterial({
          side: THREE.DoubleSide,
          map: scans.grass,
          alphaTest: 0.48,
        }),
        { wind: { brush:true, sway: 0.37 }, fadeDist: 22 }
      )
    );
    const plume = new THREE.PlaneGeometry(1, 1, 3, 2);
    const { position: p, uv, normal } = plume.attributes;
    for (let i = 0; i < p.count; i++) {
      const s = uv.getX(i) - 0.5,
        t = uv.getY(i);
      p.setXYZ(i, s, t - 0.04, Math.abs(s) * 0.52 + 0.17 * t * t);
      normal.setXYZ(i, s, 0.89, -0.35);
    }
    const clump = mergeParts([{ geo: plume }, { geo: plume.clone().rotateY(2.64).scale(0.79, 0.85, 1) }]);
    plant('grass', clump, tuft, new Float32Array(clumps), new Float32Array(hues), 24);
  }
}
