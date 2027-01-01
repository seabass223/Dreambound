// Compare the faster periodic sampler bit for bit with the old
// four-corner implementation, including negative coordinates, repeated
// cells, per-plank seeds, exact borders and the two-axis grain.
import assert from 'node:assert/strict';
import { tnoise, tnoiseA, tfbm, tfbmA, periodicHash } from '../../src/render/textures.js';
import { Rng } from '../../src/core/rng.js';
function hash(ix, iy, p, seed) {
  ix = ((ix % p) + p) % p;
  iy = ((iy % p) + p) % p;
  let h = (ix * 374761393 + iy * 668265263 + seed * 144269504) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
function value(u, v, px, py, seed) {
  const x = u * px,
    y = v * py,
    ix = Math.floor(x),
    iy = Math.floor(y);
  let fx = x - ix,
    fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  function sample(a, b) {
    return hash(((a % px) + px) % px, ((b % py) + py) % py, 1 << 20, seed);
  }
  const a = sample(ix, iy),
    b = sample(ix + 1, iy),
    c = sample(ix, iy + 1),
    d = sample(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a + (a - b + d - c) * fx) * fy;
}
function layers(u, v, px, py, oct, seed) {
  let s = 0,
    a = 0.5,
    n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * value(u, v, px << i, py << i, seed + 7 * i);
    n += a;
    a *= 0.5;
  }
  return s / n;
}
const r = new Rng(52893);
let count = 0;
const check = (a, b) => {
  assert.equal(a, b);
  count++;
};
for (const p of [1, 2, 3, 13, 32, 191, 512, 997, 9973]) {
  for (let i = 0; i < 24000; i++) {
    const x = r.int(-p * 6, p * 6),
      y = r.int(-p * 6, p * 6),
      q = r.int(1, 255);
    const u = i % 3 ? x / p : r.float(-1.25, 2.75),
      v = i % 2 ? y / p : r.float(-4, 6);
    const seed = r.int(-1e6, 1e6);
    check(periodicHash(x, y, p, seed), hash(x, y, p, seed));
    check(tnoise(u, v, p, seed), value(u, v, p, p, seed));
    check(tnoiseA(u, v, p, q, seed), value(u, v, p, q, seed));
    if (i % 5 === 0) {
      check(tfbmA(u, v, p, q, 4, seed), layers(u, v, p, q, 4, seed));
      check(tfbm(u, v, p, 6, seed), layers(u, v, p, p, 6, seed));
    }
  }
}
for (const p of [1048576, 1048583, 2097191]) {
  for (let i = 0; i < 2000; ++i) {
    const u = r.float(-3, 4), v = r.float(-1, 6);
    check(tnoiseA(u, v, p, p - 11, 3), value(u, v, p, p - 11, 3));
  }
}
console.log('PASS seamless procedural grain', count);
