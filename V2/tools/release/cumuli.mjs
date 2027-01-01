// Orthographic volume bake. Each quarter of the atlas is a different
// growth of a cumulus tower. Integrate both skylight from above and the
// optical depth looking through the volume. A weighted surface normal
// lets the live shader follow the azimuth of the sun. No ray marching
// in the game, even when a cloud occupies the entire field of view.
import { noise3, Rng } from '../../src/core/rng.js';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import sharp from 'sharp';

const n = 256,
  d = 88,
  pitch = n * n,
  w = 2 * n;
const map = new Uint8ClampedArray(4 * w * w);
const sat = (x) => Math.min(1, Math.max(0, x));
const ramp = (x) => sat(x) ** 2 * (3 - 2 * sat(x));
const path = 'public/pbr/cumuli.webp';
const rng = new Rng(367407);
let occupied = 0,
  weighted = 0,
  bounds = 0,
  lit = 0;
for (let k = 0; k < 4; k++) {
  const baseX = n * (k % 2),
    baseY = n * (k >> 1);
  const lobes = [
    [0, -0.186, 0, 0.68, 0.33, 0.61],
    [rng.float(-0.24, 0.18), 0.15, 0, 0.48, 0.55, 0.59],
  ];
  const twist = rng.sign();
  for (let i = 0; i < 9; i++) {
    const a = i * 2.39996 + rng.float(-0.21, 0.21),
      r = rng.float(0.33, 0.69);
    const x = Math.sin(a) * r,
      z = Math.cos(a) * r;
    const rise = rng.float(-0.32, 0.58) * (1.06 - r * 0.7);
    const b = rng.float(0.23, 0.44);
    lobes.push([x, rise, z, b, b * rng.float(0.71, 1.17), b * 0.94]);
  }
  const prior = lobes.slice();
  for (const [px, py, pz, r, s] of prior) {
    for (let j = 0; j < 4; j++) {
      const a = j * 1.6 + px * 3 + rng.float(-0.2, 0.2);
      const u = px + Math.cos(a) * r * 0.77,
        v = py + Math.sin(a) * s * 0.77;
      const b = rng.float(0.32, 0.58) * s;
      lobes.push([u, v, pz + rng.float(-0.1, 0.18), b, b, b * 0.91]);
    }
  }
  // Rasterize lobe distances into the density grid. The extra border
  // is transparent so central differences and trilinear taps stay valid.
  const sdf = new Float32Array(pitch * d).fill(-4);
  for (const [px, py, pz, a, b, c] of lobes) {
    const x0 = Math.max(1, Math.floor((px - a * 1.8 + 1) * n * 0.5));
    const x1 = Math.min(n - 2, Math.ceil((px + a * 1.8 + 1) * n * 0.5));
    const y0 = Math.max(1, Math.floor((py - b * 1.8 + 1) * n * 0.5));
    const y1 = Math.min(n - 2, Math.ceil((py + b * 1.8 + 1) * n * 0.5));
    const z0 = Math.max(1, Math.floor((pz - c * 1.8 + 1) * d * 0.5));
    const z1 = Math.min(d - 2, Math.ceil((pz + c * 1.8 + 1) * d * 0.5));
    for (let z = z0; z <= z1; z++)
      for (let y = y0; y <= y1; y++) {
        const e = (((2 * z) / d - 1 - pz) / c) ** 2 + (((2 * y) / n - 1 - py) / b) ** 2;
        if (e > 3.2) continue;
        const start = z * pitch + y * n;
        for (let x = x0; x <= x1; x++) {
          const q = e + (((2 * x) / n - 1 - px) / a) ** 2;
          const rho = b * (1 - Math.sqrt(q));
          const old = sdf[start + x];
          const t = Math.max(0.056 - Math.abs(rho - old), 0);
          sdf[start + x] = Math.max(old, rho) + t * t * (0.25 / 0.056);
        }
      }
  }
  const sky = new Float32Array(pitch * d);
  for (let z = 1; z < d - 1; z++)
    for (let y = n - 2; y > 0; y--)
      for (let x = 1; x < n - 1; x++) {
        const i = z * pitch + y * n + x,
          val = sdf[i];
        const u = (2 * x) / n - 1,
          v = (2 * y) / n - 1,
          t = (2 * z) / d - 1;
        const r2 = u * u + v * v;
        let m = 0;
        if (val > -0.225 && r2 < 0.91 && v > -0.82) {
          const broad = noise3(3.2 * u, 3.2 * v, 3.2 * t, 58764 + k);
          const a = u - 0.047 * twist * broad,
            b = v + 0.121 * broad;
          const detail =
            noise3(a * 8.2, b * 8.2, t * 8.2, k * 173) +
            0.54 * noise3(17 * a, 17 * b, 16 * t, 8831 + k) +
            0.29 * noise3(33 * b, 33 * a, 31 * t, k + 91) +
            0.18 * noise3(63 * a, 66 * t, 63 * b, 1601 + k);
          const surface = val + 0.133 * broad + 0.112 * detail;
          m =
            ramp((surface + 0.063) / 0.21) *
            ramp((0.9 - r2 + 0.066 * detail) / 0.38) *
            ramp((v + 0.81 + 0.084 * detail) / 0.27);
        }
        sdf[i] = m;
        // Optical depth in a column of air above this sample.
        sky[i] = sky[i + n] + m * (5.7 / n);
      }
  let local = 0;
  for (let y = 1; y < n - 1; y++)
    for (let x = 1; x < n - 1; x++) {
      let tr = 1,
        a = 0,
        b = 0,
        energy = 0;
      for (let z = d - 2; z >= 1; z--) {
        const i = z * pitch + y * n + x,
          m = sdf[i];
        if (m < 0.0001) continue;
        const q = tr * (1 - Math.exp((-m * 4.7) / d));
        tr -= q;
        // Volume gradient averaged along the view ray. Include the
        // depth direction so uniform regions don't become grazing fibres.
        const dx = (sdf[i - 1] - sdf[i + 1]) * n,
          dy = (sdf[i - n] - sdf[i + n]) * n;
        const dz = (sdf[i - pitch] - sdf[i + pitch]) * d;
        const h = q / Math.sqrt(14 + dx * dx + dy * dy + dz * dz);
        a += dx * h;
        b += dy * h;
        energy += q * Math.exp(-1.42 * sky[i]);
      }
      const s = 1 - tr;
      const out = 4 * ((baseY + n - 1 - y) * w + baseX + x);
      if (s > 0.002) {
        map[out] = 128 + (126 * a) / s;
        map[out + 1] = 128 + (126 * b) / s;
        map[out + 2] = (255 * energy) / s;
        map[out + 3] = 255 * s;
        if (x < 3 || y < 3 || x > n - 4 || y > n - 4) bounds++;
        local++;
        occupied++;
        weighted += s;
        lit += energy;
      }
    }
  console.log('cell', k, local);
}
const bytes = await sharp(map, { raw: { width: w, height: w, channels: 4 } })
  .webp({ lossless: true, effort: 6 })
  .toBuffer();
if (process.argv.includes('--write')) {
  await writeFile(path + '.new', bytes);
  await (await import('node:fs/promises')).rename(path + '.new', path);
}
const decoded = await sharp(await readFile(path))
  .raw()
  .toBuffer();
// A lossless WebP encoder can choose arbitrary RGB beneath alpha=0.
for (let i = 0; i < decoded.length; i += 4) {
  if (decoded[i + 3] === 0) decoded.fill(0, i, i + 3);
}
assert.equal(Buffer.compare(Buffer.from(map), decoded), 0);
assert.equal(bounds, 0);
assert(occupied > 90000 && weighted > 40000);
assert(lit > 0.14 * weighted && lit < 0.92 * weighted);
console.log('PASS cumulus density, falloff and relighting', { occupied, weighted, lit, bytes: bytes.length });
