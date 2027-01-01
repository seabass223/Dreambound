// Split the game's four data channels without losing paint in transparent texels.
// Supply the original Blender export when regenerating the maps. With no argument
// the command checks the checked-in channels against the initial decoded atlas.
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const root = 'public/models/elevator_int_';
const albedo = root + 'albedo.png',
  specular = root + 'specular.png';
const hash = (data) => createHash('sha256').update(data).digest('hex');
const original = '6f43d889aeca8a77578d3fe585013808655a645cad8227cbbcc89693d22d66cf';
const source = process.argv[2];
let expected = original;
if (source) {
  if ([albedo, specular].map((p) => resolve(p)).includes(resolve(source)))
    throw Error('Use the unsplit Blender export as the source');
  const { data, info } = await sharp(source).raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.channels, 4);
  const { width, height } = info;
  expected = hash(data);
  const rgb = await sharp(source).removeAlpha().png().toBuffer();
  const alpha = await sharp(source).extractChannel(3).toColourspace('b-w').png().toBuffer();
  const channels = await combine(rgb, alpha);
  assert.deepEqual([channels.width, channels.height], [width, height]);
  assert.ok(channels.raw.equals(data), 'Unable to reconstruct the source channels');
  await writeFile(albedo, rgb);
  await writeFile(specular, alpha);
  console.log('Source pixel hash', expected);
}
async function combine(rgb, alpha) {
  const { data: colour, info } = await sharp(rgb).raw().toBuffer({ resolveWithObject: true });
  const { data: shine, info: mask } = await sharp(alpha)
    .toColourspace('b-w')
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.equal(info.channels, 3);
  assert.equal(mask.channels, 1);
  const { width, height } = info;
  assert.deepEqual([mask.width, mask.height], [width, height]);
  const raw = Buffer.allocUnsafe(width * height * 4);
  let paint = 0;
  for (let i = 0; i < width * height; i++) {
    raw[i * 4] = colour[i * 3];
    raw[i * 4 + 1] = colour[i * 3 + 1];
    raw[i * 4 + 2] = colour[i * 3 + 2];
    raw[i * 4 + 3] = shine[i];
    if (!shine[i] && colour[i * 3] > 8) paint++;
  }
  return { width, height, paint, raw };
}
const { width, height, paint, raw } = await combine(albedo, specular);
assert.equal(hash(raw), expected, 'Different paint or highlight data');
assert.ok(paint > 0);
console.log('PASS elevator paint and highlight channels', { width, height, paint, hash: hash(raw) });
