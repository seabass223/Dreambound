// Procedural sub-branches for the closest spruce LOD. Build two sprays
// with individual needles and this year's lighter tips from parametric
// limbs. Render into a single 2k texture at release time. Node & sharp.
import sharp from 'sharp';
import { writeFile } from 'node:fs/promises';
import { Rng } from '../../src/core/rng.js';

const N = 1024;
const W = N * 2;
const rgba = new Uint8ClampedArray(N * W * 4);
const zBuffer = new Float32Array(N * W).fill(-1000);
const rng = new Rng(411639);
const TAU = Math.PI * 2;
let count = 0,
  twigs = 0;
const f = (a, b) => rng.float(a, b);
const bound = (x, a, b) => Math.max(a, Math.min(x, b));
function twig(x, y, z, u, v, w, r, R, c, lightness = 1) {
  const dx = u - x,
    dy = v - y,
    len = Math.sqrt(dx * dx + dy * dy) || 0.001;
  const k = 1 / (len * len);
  const radius = Math.max(r, R) + 1;
  const x0 = Math.max(0, Math.floor(Math.min(x, u) - radius)),
    x1 = Math.min(W - 1, Math.ceil(Math.max(x, u) + radius));
  const y0 = Math.max(0, Math.floor(Math.min(y, v) - radius)),
    y1 = Math.min(N - 1, Math.ceil(Math.max(y, v) + radius));
  for (let j = y0; j <= y1; j++)
    for (let i = x0; i <= x1; i++) {
      const a = i + 0.5 - x,
        b = j + 0.5 - y;
      const t = bound((a * dx + b * dy) * k, 0, 1);
      const width = r + (R - r) * t;
      const xx = a - t * dx,
        yy = b - t * dy;
      const d = Math.sqrt(xx * xx + yy * yy);
      const alpha = bound(width - d + 0.5, 0, 1);
      if (alpha <= 0) continue;
      const p = j * W + i,
        o = p * 4;
      const side = (a * dy - b * dx) / (len * (width + 0.5));
      const high = Math.max(0, 1 - (side + 0.26) * (side + 0.26));
      const bright = (0.56 + 0.49 * high + 0.13 * t) * lightness;
      const h = z + (w - z) * t + width * (0.3 + 0.7 * high);
      if (h < zBuffer[p] && rgba[o + 3] > 230) continue;
      if (h < zBuffer[p]) continue;
      zBuffer[p] = h;
      const opacity = rgba[o + 3] * (1 - alpha);
      const weight = (alpha * 255) / (alpha * 255 + opacity);
      for (let channel = 0; channel < 3; channel++)
        rgba[o + channel] += (c[channel] * bright - rgba[o + channel]) * weight;
      rgba[o + 3] = alpha * 255 + opacity;
    }
}
function limb(a, b, bend, r, R, age = 0, hue = 0, leafy = true, drop = 0) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    dz = b[2] - a[2];
  const len = Math.hypot(dx, dy) || 0.01;
  const side = [-dy / len, dx / len];
  const n = Math.max(4, Math.ceil(len / 5.2));
  let prev = a;
  function at(t) {
    const turn =
      4 * t * (1 - t) * (bend + 1.13 * Math.sin(t * 13 + dx * 0.2) + 0.62 * Math.cos(t * 23 + dy * 0.35));
    return [
      a[0] + dx * t + turn * side[0],
      a[1] + dy * t + turn * side[1],
      a[2] + dz * t + drop * Math.sin(Math.PI * t),
    ];
  }
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const next = at(t);
    const d = r + (R - r) * t;
    const grey = f(0.82, 1.15);
    const bark = age > 1 ? [116, 95, 62] : [111, 86, 59];
    twig(...prev, ...next, d + (r - R) / n, d, bark, grey);
    prev = next;
  }
  twigs++;
  if (!leafy) return at;
  const m = Math.floor(len * f(1.24, 1.64));
  const a0 = f(0, TAU);
  const heat = f(0.81, 1.16);
  for (let j = 0; j < m; j++) {
    const t = (j + rng.next() * 0.9) / m;
    if (t < 0.045 && age < 2) continue;
    const point = at(t);
    const next = at(t + 0.006);
    const angle = Math.atan2(next[1] - point[1], next[0] - point[0]);
    const phi = j * 2.399963 + a0;
    const turn = Math.cos(phi);
    const flare = f(0.71, 1.34) * (1 - 0.31 * Math.pow(t, 7));
    const away = angle + flare * turn;
    const tip = t > 0.81;
    const l = f(11.5, 24.8) * (tip ? 0.88 : 1) * (age === 1 ? 1.11 : 1);
    const reach = l * Math.sqrt(1 - 0.64 * Math.sin(phi) ** 2);
    const z = point[2] + l * Math.sin(phi) * 0.8;
    const end = [point[0] + reach * Math.cos(away), point[1] + reach * Math.sin(away), z];
    const light = f(0.67, 1.25) * heat * (1 + 0.19 * Math.sin(phi)) * (0.78 + 0.26 * Math.sqrt(t));
    const w = f(0.75, 1.62);
    const season = bound(hue + Math.max(0, t - 0.77) * 1.27, 0, 1);
    const fresh = season > 0.66;
    const color = [51 + season * 85, 88 + season * 79, 63 + season * 2.9];
    const hinge = [
      point[0] * 0.34 + end[0] * 0.66 + Math.cos(angle) * 1.18,
      point[1] * 0.34 + end[1] * 0.66 + Math.sin(angle) * 1.18,
      point[2] * 0.34 + end[2] * 0.66 + 0.53,
    ];
    twig(...point, ...hinge, w * 0.61, w, color, 0.82 * light);
    twig(...hinge, ...end, w, 0.17, color, light * (fresh ? 1.19 : 1.08));
    count++;
  }
  return at;
}
for (let layer = 0; layer < 2; layer++) {
  const x = N * (layer + 0.5);
  const stem = limb([x, 0, 0], [x + f(-11, 11), 941, 4], f(-15, 15), 11, 2, 0, 0, false);
  for (let j = 0; j < 20; j++) {
    const sign = (j % 2 ? 1 : -1) * (layer === 1 ? -1 : 1);
    const t = (j + 0.46) / 21.8;
    const start = stem(t);
    const width = (0.23 + 0.77 * Math.sin(t * Math.PI) ** 0.65) * f(246, 395);
    const reach = width * sign;
    const drop = Math.min(938 - start[1], f(0.51, 1.12) * width + 43);
    const end = [start[0] + reach, start[1] + drop, start[2] + f(-29, 40)];
    const fresh = layer === 1 && j % 5 !== 4;
    const bare = !fresh && (j === 4 || j === 7 || j === 10 || j === 0);
    const side = limb(start, end, sign * f(4, 39), f(4, 6), 0.92, 1, 0.05 + f(0.005, 0.21), !bare, f(-24, 24));
    const main = Math.atan2(drop, reach);
    const density = Math.floor((width + drop) * f(0.011, 0.017));
    const tilt = f(-0.24, 0.24);
    for (let k = 0; k < density; k++) {
      const q = (k + f(0.65, 0.89)) / (density + 0.14);
      const root = side(q);
      const direction = main + (k % 2 ? 1 : -1) * sign * f(0.35, 1.12) + tilt;
      const length = f(64, 151) * Math.sqrt(1.12 - q);
      const tx = bound(root[0] + length * Math.cos(direction), N * layer + 46, N * (layer + 1) - 46);
      const ty = bound(root[1] + length * Math.sin(direction), 28, 958);
      const branch = [tx, ty, root[2] + f(-18, 21)];
      const shoot = fresh && rng.next() < 0.23 ? f(0.44, 0.78) : f(0.02, 0.28);
      const spar = bare && rng.next() < 0.62;
      if (Math.hypot(tx - root[0], ty - root[1]) > 17) {
        const fork = limb(root, branch, sign * f(-12, 14), 2.14, 0.66, 2, shoot, !spar);
        if (!spar && length > 91 && rng.next() < 0.55) {
          const branch2 = fork(f(0.38, 0.64));
          const heading = direction + rng.sign() * f(0.52, 0.88);
          limb(
            branch2,
            [branch2[0] + Math.cos(heading) * 43, branch2[1] + Math.sin(heading) * 39, branch2[2] + f(1, 18)],
            f(-5, 4),
            1.22,
            0.3,
            3,
            shoot,
            true
          );
        }
      }
    }
    if (!bare || j === 7) {
      const tip = side(0.82);
      const last = [end[0] + sign * f(8, 31), end[1] + f(22, 45), end[2] + f(0, 28)];
      limb(tip, last, sign * f(1, 12), 2.2, 0.4, 2, fresh ? f(0.56, 0.9) : 0.29);
    }
  }
  limb(stem(0.87), [x + f(-35, 29), 996, 23], f(-8, 8), 3.65, 0.45, 1, layer ? 0.6 : 0.18);
}
// Dilate RGB without dilating alpha to protect the green edge at the
// transition to the lower mip levels.
let mask = new Uint8Array(W * N),
  hits = 0;
for (let i = 0; i < mask.length; i++) {
  mask[i] = rgba[4 * i + 3] ? 1 : 0;
  hits += +(rgba[4 * i + 3] > 86);
}
for (let j = 0; j < 4; j++) {
  const out = mask.slice();
  for (let i = W + 1; i < mask.length - W - 1; i++) {
    if (mask[i]) continue;
    const q = mask[i + 1] ? i + 1 : mask[i - 1] ? i - 1 : mask[i - W] ? i - W : mask[i + W] ? i + W : -1;
    if (q < 0) continue;
    out[i] = 1;
    for (let ch = 0; ch < 3; ch++) rgba[i * 4 + ch] = rgba[q * 4 + ch];
  }
  mask = out;
}
const buffer = await sharp(Buffer.from(rgba.buffer), { raw: { width: W, height: N, channels: 4 } })
  .webp({ quality: 88, alphaQuality: 90, effort: 5, smartSubsample: true })
  .toBuffer();
await writeFile(process.argv[2] || 'public/pbr/spruce.webp', buffer);
console.log({ count, twigs, size: buffer.length, coverage: hits / (N * W) });
