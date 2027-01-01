// Cloud density and slopes. A toroidal lattice of rounded cells inside
// drifting value noise, sampled at three scales by the shelf shader.
// The blue and green channels carry scaled derivatives in cloud space.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { Rng } from '../../src/core/rng.js';
import sharp from 'sharp';
const N = 512;
const field = new Float32Array(N * N);
const rng = new Rng(11966);
const smooth = (t) => t * t * (3 - 2 * t);
const wrap = (i, n) => (i + n) % n;
function layer(count, cell) {
  const data = Float32Array.from({ length: count * count * 2 }, () => rng.float(0.08, 0.92));
  return (u, v) => {
    const a = u * count,
      b = v * count,
      x = Math.floor(a),
      y = Math.floor(b);
    const fx = a - x,
      fy = b - y;
    if (cell) {
      let best = 2;
      for (let j = y - 1; j <= y + 1; j++)
        for (let i = x - 1; i <= x + 1; i++) {
          const k = 2 * (wrap(j, count) * count + wrap(i, count));
          const px = a - (i + data[k]),
            py = b - (j + data[k + 1]);
          best = Math.min(best, px * px + py * py);
        }
      return Math.sqrt(Math.max(0, 1 - best * 0.89));
    }
    const ix = wrap(x, count) * 2,
      ix1 = wrap(x + 1, count) * 2;
    const iy = wrap(y, count) * count * 2,
      iy1 = wrap(y + 1, count) * count * 2;
    const sx = smooth(fx),
      sy = smooth(fy);
    return (
      (data[iy + ix] * (1 - sx) + data[iy + ix1] * sx) * (1 - sy) +
      (data[iy1 + ix] * (1 - sx) + data[iy1 + ix1] * sx) * sy
    );
  };
}
const lo = layer(6),
  mid = layer(13),
  cluster = layer(14, true),
  tuft = layer(31, true),
  puff = layer(59, true),
  n = layer(87),
  high = layer(153);
const warp = layer(18),
  warp2 = layer(17);
let min = 1,
  max = 0;
for (let j = 0; j < N; j++)
  for (let i = 0; i < N; i++) {
    const u = i / N,
      v = j / N;
    const x = u + 0.032 * (warp(u, v) - 0.5),
      y = v + 0.032 * (warp2(u, v) - 0.5);
    const h =
      0.285 * lo(x, y) +
      0.16 * mid(x, y) +
      0.26 * cluster(x, y) +
      0.16 * tuft(x, y) +
      0.077 * puff(x, y) +
      0.043 * n(x, y) +
      0.015 * high(x, y);
    field[j * N + i] = h;
    min = Math.min(h, min);
    max = Math.max(h, max);
  }
const pixels = new Uint8ClampedArray(N * N * 3);
const read = (i, j) => field[wrap(j, N) * N + wrap(i, N)];
for (let j = 0; j < N; j++)
  for (let i = 0; i < N; i++) {
    const k = j * N + i;
    pixels[k * 3] = (255 * (field[k] - 0.305)) / 0.57;
    pixels[k * 3 + 1] = 128 + 1430 * (read(i + 1, j) - read(i - 1, j));
    pixels[k * 3 + 2] = 128 + 1430 * (read(i, j + 1) - read(i, j - 1));
  }
const encoder = sharp(pixels, { raw: { width: N, height: N, channels: 3 } }).webp({ lossless: true, effort: 6 });
const file = 'public/pbr/cloud-bank.webp';
const bytes = await encoder.toBuffer();
if (process.argv.includes('--write')) await writeFile(file, bytes);
const raw = await sharp(await readFile(file))
  .removeAlpha()
  .raw()
  .toBuffer();
assert.equal(Buffer.compare(Buffer.from(pixels), raw), 0);
console.log('PASS seamless cloud tile', N, bytes.length, min, max);
