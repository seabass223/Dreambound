// Three tileable fields, one trip through the texture cache. Draw the
// high-altitude fibres along curved streamlines in a periodic noise
// field. The other channels carry denser clouds and a rougher dust map.
import { Rng } from '../../src/core/rng.js';
import { writeFile, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import sharp from 'sharp';

const N = 512,
  data = new Uint8ClampedArray(3 * N * N);
const rng = new Rng(92456);
const smooth = (t) => t * t * (3 - 2 * t);
function noise(n, m = n) {
  const a = Float32Array.from({ length: n * m }, () => rng.next() - 0.5);
  return (x, y) => {
    const u = (x - Math.floor(x)) * n,
      v = (y - Math.floor(y)) * m;
    const i = Math.floor(u),
      j = Math.floor(v),
      s = smooth(u - i),
      t = smooth(v - j);
    const p = (i + 1) % n,
      q = ((j + 1) % m) * n;
    return ((1 - s) * a[i + n * j] + s * a[p + n * j]) * (1 - t) + ((1 - s) * a[i + q] + s * a[p + q]) * t;
  };
}
const fields = [6, 12, 24, 48, 96, 192, 384].map((k) => noise(k));
const fibres = [6, 13, 25, 41, 87].map((k, i) => noise(k, [42, 93, 172, 262, 397][i]));
const curls = [5, 11, 21, 46, 90].map((k) => noise(k));
const weight = [0.52, 0.28, 0.18, 0.113, 0.07];
function flow(u, v) {
  let w = 0;
  for (let i = 0; i < curls.length; i++) w += weight[i] * curls[i](u, v);
  return w;
}

const m = [0, 0, 0],
  variance = [0, 0, 0];
for (let j = 0; j < N; j++)
  for (let i = 0; i < N; i++) {
    const u = i / N,
      v = j / N;
    const x = flow(u, v),
      y = flow(u + 0.341, v - 0.276);
    const a = u + x * 0.11,
      b = v + y * 0.11;
    let cumulus = 0,
      whorl = 0,
      ridge = 0;
    for (let k = 0; k < fields.length; k++) {
      const n = fields[k](a, b);
      cumulus += Math.pow(0.59, k) * n;
      ridge += Math.pow(0.62, k) * (0.245 - Math.abs(n));
      whorl += Math.pow(0.671, k) * fields[k](u + 0.154 + 0.031 * y, v - 0.029 * x);
    }
    const w = v + y * 0.125 + 0.008 * Math.sin((3 * u + 2 * v + x * 1.44) * 2 * Math.PI);
    let f = 0;
    for (let k = 0; k < fibres.length; k++) f += fibres[k](u + x * 0.063, w) * Math.pow(0.736, k);
    const id = 3 * (j * N + i);
    data[id] = 128 + 255 * (f * 0.51 + y * 0.55 + whorl * 0.23);
    data[id + 1] = 128 + 255 * (cumulus * 0.57 + whorl * 0.21 + ridge * 0.51 - 0.07);
    data[id + 2] = 128 + 255 * (whorl * 0.52 + ridge * 0.49 - 0.065 + x * 0.49);
    for (let k = 0; k < 3; k++) {
      const d = data[id + k];
      m[k] += d;
      variance[k] += d * d;
    }
  }
const file = 'public/pbr/strata.webp';
if (process.argv.includes('--write'))
  await writeFile(
    file,
    await sharp(data, { raw: { width: N, height: N, channels: 3 } })
      .webp({ lossless: true, effort: 6 })
      .toBuffer()
  );
const bytes = await readFile(file);
const raw = await sharp(bytes).removeAlpha().raw().toBuffer();
assert.ok(raw.equals(Buffer.from(data)));
for (let k = 0; k < 3; k++) {
  let seam = 0,
    internal = 0;
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const here = data[(j * N + i) * 3 + k];
      const right = Math.abs(here - data[(j * N + ((i + 1) % N)) * 3 + k]);
      const below = Math.abs(here - data[(((j + 1) % N) * N + i) * 3 + k]);
      if (i === N - 1) seam += right;
      else internal += right;
      if (j === N - 1) seam += below;
      else internal += below;
    }
  const mean = m[k] / N / N,
    dev = Math.sqrt(variance[k] / N / N - mean * mean);
  assert.ok(seam * (N - 1) < internal * 1.37);
  assert.ok(mean > 115 && mean < 148 && dev > 23 && dev < 66);
  console.log('PASS', ['ice', 'billows', 'galaxy'][k], {
    mean,
    dev,
    seam: seam / (2 * N),
    normal: internal / (2 * N * (N - 1)),
  });
}
console.log('PASS', bytes.length, 'bytes');
