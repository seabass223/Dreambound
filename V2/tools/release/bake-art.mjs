// Reproduce the two paintings, including paint relief and the switch clue,
// from the same functions used by the in-game procedural fallback.
import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { paintingTextures, landscapeTextures } from '../../src/render/painting.js';

globalThis.document = {
  createElement(tag) {
    if (tag !== 'canvas') throw Error(tag);
    const canvas = {};
    canvas.getContext = () => ({
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }),
      putImageData: ({ data }) => {
        canvas.pixels = Buffer.from(data);
      },
    });
    return canvas;
  },
};
await mkdir('public/canvas', { recursive: true });
for (const [name, gen] of Object.entries({ painting: paintingTextures, landscape: landscapeTextures })) {
  for (const [layer, texture] of Object.entries(gen())) {
    const { width, height, pixels } = texture.image;
    const bytes = await sharp(pixels, { raw: { width, height, channels: 4 } })
      .webp({ lossless: true, effort: 5 })
      .toBuffer();
    const check = await sharp(bytes).ensureAlpha().raw().toBuffer();
    if (!check.equals(pixels)) throw Error('Art bake mismatch');
    await writeFile('public/canvas/' + name + '-' + layer + '.webp', bytes);
    console.log(name, layer, width, height, bytes.length);
  }
}
