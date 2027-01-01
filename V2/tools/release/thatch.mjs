// Winter bent, blue fescue, orchard grass and ripening rye. Four
// independent rows share a texture and one draw. Draw the blades back to
// front with a sunlit fold along the midrib. All curves taper at the end.
import sharp from 'sharp';
import { Rng } from '../../src/core/rng.js';
import { writeFile, readFile } from 'node:fs/promises';

const W = 768,
  H = 384,
  buf = new Uint8ClampedArray(W * H * 4 * 4);
const rng = new Rng(121391);
const f = (a, b) => rng.float(a, b),
  saturate = (x) => Math.max(0, Math.min(1, x));
let band = 0,
  total = 0,
  seeds = 0;
const palette = [
  [
    [65, 85, 38],
    [135, 158, 73],
    [194, 157, 98],
  ],
  [
    [60, 83, 39],
    [117, 146, 82],
    [165, 149, 84],
  ],
  [
    [92, 96, 42],
    [174, 170, 73],
    [185, 156, 90],
  ],
  [
    [89, 80, 46],
    [167, 151, 92],
    [206, 173, 107],
  ],
];
function dab(x, y, u, v, r, t, c, b, spec) {
  const dx = u - x,
    dy = v - y;
  const length = Math.hypot(dx, dy) || 0.001;
  const den = 1 / (length * length);
  const radius = Math.max(r, t) + 0.55;
  const left = Math.max(0, Math.floor(Math.min(x, u) - radius)),
    right = Math.min(W, Math.ceil(Math.max(x, u) + radius));
  const top = Math.max(0, Math.floor(Math.min(y, v) - radius)),
    bottom = Math.min(H, Math.ceil(Math.max(y, v) + radius));
  for (let j = top; j < bottom; j++)
    for (let i = left; i < right; i++) {
      const ax = i + 0.5 - x,
        ay = j + 0.5 - y;
      const k = saturate((dx * ax + dy * ay) * den);
      const tx = ax - k * dx,
        ty = ay - k * dy;
      const w = r + (t - r) * k;
      const opacity = saturate(w + 0.52 - Math.sqrt(tx * tx + ty * ty));
      if (!opacity) continue;
      const a = (ax * dy - ay * dx) / (length * (w + 0.32));
      const light = b * (0.89 + 0.15 * a + 0.21 * Math.max(0, 1 - 6 * Math.abs(a + 0.17)) + spec * Math.max(0, a));
      const p = 4 * (i + (j + band * H) * W);
      const before = buf[p + 3] / 255,
        vis = saturate(opacity + before * (1 - opacity)),
        amount = saturate(opacity / (vis + 0.00001));
      for (let q = 0; q < 3; q++) buf[p + q] += (c[q] * light - buf[p + q]) * amount;
      buf[p + 3] = vis * 255;
    }
}
function sow(x, h, span, k, back) {
  const slope = (x - W * 0.5) / (W * 0.5);
  const base = x + f(-span, span);
  const seed = back && rng.next() < [0.077, 0.024, 0.106, 0.17][band];
  const dry = rng.next() < [0.16, 0.08, 0.21, 0.39][band];
  const scale = f(0.8, 1.16) * k;
  const rad = seed ? 0.94 : f(1.08, 3.05) * (1 - 0.085 * band);
  const rise = h * (seed ? f(1.05, 1.31) : f(0.36, 1.05));
  const drift = f(-0.48, 0.51) + 0.16 * slope - 0.04;
  const curve = f(-0.16, 0.17);
  const droop = seed ? 0.05 : Math.abs(drift) * f(0.85, 1.43);
  const wiggle = f(-9, 9);
  const wax = f(0.023, 0.36);
  let px = base,
    py = H - 3.5,
    r = rad;
  for (let i = 1; i <= 14; i++) {
    const t = i / 14;
    const u = base + rise * (0.51 * curve * t + drift * t * t) + wiggle * Math.sin(t * 5) * t;
    const v = H - 3.5 - rise * (t * (1 + 0.43 * droop) - 1.23 * droop * t * t * t);
    const w = seed ? 0.85 : rad * (1 - Math.pow(t, 1.73)) * (0.83 + 0.36 * Math.abs(Math.sin(4 * t + curve * 16)));
    const c = palette[band][dry ? 2 : 0];
    const leaf = palette[band][seed || dry ? 2 : 1];
    const tint = c.map((value, j) => value + (leaf[j] - value) * t);
    const gloss = scale * (0.53 + 0.61 * Math.min(1, t * 1.55)) * (1 + 0.097 * Math.sin(t * 8.2 + base));
    dab(px, py, u, v, r, w, tint, gloss, wax);
    px = u;
    py = v;
    r = w;
  }
  if (seed) {
    seeds++;
    const a = drift * 0.84,
      dx = Math.sin(a),
      dy = -Math.cos(a);
    const tinge = palette[band][2];
    const len = f(14, 37);
    const breadth = f(1.2, 2.7);
    for (let i = 0; i < 11; i++) {
      const t = i * 0.09,
        sgn = i % 2 ? 1 : -1;
      const x = px + dx * t * len,
        y = py + dy * t * len;
      const ux = x + dx * 6 + sgn * breadth * (1 - t * 0.62),
        uy = y + dy * 6;
      dab(x, y, ux, uy, 1.03, 1.36, tinge, f(0.93, 1.32), 0.15);
      dab(ux, uy, ux + dx * 11 + sgn * 1.7, uy + dy * 9, 0.48, 0.14, tinge, 1.35, 0);
    }
  }
  total++;
}
for (band = 0; band < 4; band++) {
  const roots = [];
  for (let i = 0; i < 19; i++) {
    const x = ((i + 1.6) * W) / 21.2 + f(-16, 16);
    const strength = 1 - 0.47 * Math.pow(Math.abs(x / W - 0.5) * 2, 1.32);
    const h = f(0.47, 0.835) * H * strength * (1 + 0.1 * Math.sin(i * 2.2 + band));
    roots.push([x, h, f(8, 21), f(0.88, 1.07)]);
  }
  for (let j = 0; j < 18; j++)
    for (const [x, h, spread, k] of roots)
      sow(x, h * (1 - j * 0.022), spread, k * (0.86 + (0.18 * j) / 18), j < 7);
  // Keep mip seams off the tips and use fine edge breakup at the foot.
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const p = 4 * (i + (j + band * H) * W);
      const edge = saturate((Math.min(i, W - 1 - i) - 8) / 32);
      const maxHeight = 0.92 - 0.33 * Math.abs(((i + 0.5) / W) * 2 - 1);
      const top = saturate((maxHeight - (1 - j / H)) / 0.061);
      const bottom = saturate((H - 5 - j) / 11);
      // Coverage-weighted sRGB under fractional alpha limits darkening
      // against neighbouring transparent texels when the mip shrinks.
      buf[p + 3] *= edge * top * bottom;
      if (buf[p + 3] < 1) buf[p] = buf[p + 1] = buf[p + 2] = 0;
    }
}
const crop = sharp(buf, { raw: { width: W, height: H * 4, channels: 4 } });
const tex = await crop.webp({ quality: 91, alphaQuality: 95, effort: 5, smartSubsample: true }).toBuffer();
const output = process.env.THATCH || 'public/pbr/thatch.webp';
if (process.argv.includes('--check')) {
  const current = await readFile(output);
  if (!current.equals(tex)) throw Error('Regenerate the grass atlas');
} else await writeFile(output, tex, { flag: 'wx' });
console.log('PASS grass texture', { total, seeds, bytes: tex.length });
