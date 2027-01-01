// Convert the Poly Haven 1K downloads to neutral architectural materials.
// Expects NAME_{Diffuse,nor_gl,AO,Rough}.jpg from the same GL scan. The
// GLBs already store timber, dye and stone colour on each vertex. Store
// linear variation around 0.5 and preserve that art direction at every LoD.
//
// Run with node tools/release/joinery.mjs <downloads> [output directory].
import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const [, , dir, out = 'public/pbr/joinery'] = process.argv;
if (!dir) throw Error('Pass a directory containing the four CC0 material sets (see ART.md)');
await mkdir(out, { recursive: true });
const recipes = [
  // asset, name, size, diffuse contrast, gloss variation, slope, grain relief
  ['oak_wood_planks', 'boards', 1024, 1.04, 1.13, 2.8, 0.52],
  ['oak_veneer_01', 'grain', 1024, 1.08, 0.65, 1.6, 0.33],
  ['brown_leather', 'hide', 512, 1.32, 1.45, 1.35, 0.32],
  ['stacked_stone_wall', 'stone', 1024, 1.05, 0.75, 0.95, 0],
];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const linear = Array.from({ length: 256 }, (_, i) => (i < 11 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4));
for (const [source, key, s, contrast, gloss, slope, relief] of recipes) {
  const rotated = key === 'grain'; // rotate 90 degrees clockwise, so the grain follows U
  const [albedo, normal, ao, rough] = await Promise.all(
    ['Diffuse', 'nor_gl', 'AO', 'Rough'].map((layer) =>
      sharp(join(dir, source + '_' + layer + '.jpg'))
        .rotate(rotated ? 90 : 0)
        .resize(s, s)
        .toColourspace('srgb')
        .removeAlpha()
        .raw()
        .toBuffer()
    )
  );
  const n = s * s;
  const weight = new Float32Array(n);
  let mean = 0,
    glossMean = 0;
  for (let i = 0; i < n; i++) {
    const j = i * 3;
    const l = 0.2126 * linear[albedo[j]] + 0.7152 * linear[albedo[j + 1]] + 0.0722 * linear[albedo[j + 2]];
    weight[i] = l ** contrast * (ao[j] / 255) ** (key === 'stone' ? 0.72 : 0.38);
    mean += weight[i] / n;
    glossMean += rough[j] / n;
  }
  const finish = Buffer.alloc(n * 3);
  const tangent = Buffer.alloc(n * 3);
  // Lossless RG coding avoids bleed between unrelated channels. Discard
  // noise below perceptible precision prior to prediction and compression.
  const pack = (v, step) => clamp(Math.round(v / step) * step, 0, 255);
  const height = (x, y) => weight[(y & (s - 1)) * s + (x & (s - 1))] / mean;
  let avg = 0,
    roughness = 0;
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      const i = y * s + x,
        j = 3 * i;
      const f = weight[i] / mean;
      finish[j] = pack(f * 127.5, 8);
      finish[j + 1] = pack(128 + (rough[j] - glossMean) * gloss, 16);
      avg += finish[j] / (127.5 * n);
      roughness += finish[j + 1] / (127.5 * n);
      const a = normal[j] - 127.5,
        b = normal[j + 1] - 127.5;
      // Stored normal +Y is up. Image rows increase downwards.
      const u = (rotated ? b : a) * slope + 62 * relief * (height(x - 1, y) - height(x + 1, y));
      const v = (rotated ? -a : b) * slope + 62 * relief * (height(x, y + 1) - height(x, y - 1));
      const r = 127.5 / Math.hypot(u, v, Math.max(4, normal[j + 2] - 127.5));
      const step = key === 'stone' || key === 'hide' ? 8 : 4;
      tangent[j] = pack(127.5 + u * r, step);
      tangent[j + 1] = pack(127.5 + v * r, step);
    }
  const bytes = await Promise.all(
    [finish, tangent].map(
      async (map, i) =>
        (
          await sharp(map, { raw: { width: s, height: s, channels: 3 } })
            .webp({ lossless: true, effort: 5 })
            .toFile(join(out, key + (i ? '-normal' : '-finish') + '.webp'))
        ).size
    )
  );
  console.log(key, bytes, avg.toFixed(5), roughness.toFixed(5));
}
