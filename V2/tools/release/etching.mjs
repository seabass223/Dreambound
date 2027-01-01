// Raised type, pinstriping and recessed enamel on the original instrument
// panel. Work in millimetres to align the print with the actual sockets.
// The two channels are the fill and the signed profile of the embossing.
// No browser canvas or platform font is needed in the game.
import { writeFile } from 'node:fs/promises';
import { Rng } from '../../src/core/rng.js';
import sharp from 'sharp';

const cx = 672,
  cy = 238,
  width = 1344,
  height = 472,
  res = 1.5;
const W = width * res,
  H = height * res;
const ink = [],
  guide = [],
  cut = [];
const color = (v) => 'rgb(' + [v, v, v].join(',') + ')';
const rng = new Rng(3951);
const paths = {
  A: '0 14 5 0 10 14 M2 9 8 9',
  B: '0 7 6 7 Q9 7 9 3.5 Q9 0 6 0 L0 0 0 14 6 14 Q10 14 10 10.5 Q10 7 6 7',
  E: '10 0 0 0 0 14 10 14 M0 7 7.5 7',
  H: '0 0 0 14 M10 0 10 14 M0 7 10 7',
  I: '2.5 0 7.5 0 M5 0 5 14 M2.5 14 7.5 14',
  U: '0 0 0 9 Q0 14 5 14 Q10 14 10 9 L10 0',
  T: '0 0 10 0 M5 0 5 14',
  L: '0 0 0 14 10 14',
  Z: '0 0 10 0 0 14 10 14',
  M: '0 14 0 0 5 8 10 0 10 14',
  D: '0 0 0 14 4.5 14 Q10 14 10 8 L10 6 Q10 0 4.5 0 Z',
};
function line(a, b, v = 233, w = 1.2, arr = ink) {
  arr.push(
    '<path stroke="' + color(v) + '" stroke-width="' + w + '" d="M' + a.join(' ') + 'L' + b.join(' ') + '"/>'
  );
}
function ring(x, y, r, v = 255, w = 1.6, arr = ink) {
  arr.push(
    '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" stroke="' + color(v) + '" stroke-width="' + w + '"/>'
  );
}
function box(x, y, w, h, r, v = 211, size = 1.7, arr = ink) {
  arr.push(
    '<rect x="' +
      (x - w / 2) +
      '" y="' +
      (y - h / 2) +
      '" rx="' +
      r +
      '" width="' +
      w +
      '" height="' +
      h +
      '" stroke="' +
      color(v) +
      '" stroke-width="' +
      size +
      '"/>'
  );
}
function label(s, x, y, pitch) {
  for (let i = 0; i < s.length; i++) {
    const d = paths[s[i]];
    if (!d) throw Error(s[i]);
    const a = 1.31;
    const xx = x + pitch * (i - (s.length - 1) / 2) - 5 * a;
    ink.push(
      '<path transform="translate(' +
        xx +
        ' ' +
        (y - 7 * a) +
        ') scale(' +
        a +
        ')" stroke="white" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" d="M' +
        d +
        '"/>'
    );
  }
}
box(0, -13.1, 1278, 397.5, 20, 151, 1.4);
box(0, -13.1, 1267, 386.5, 15, 244, 2.45);
for (const s of [-1, 1]) {
  const x = 380 * s;
  label(s < 0 ? 'AZIMUTH' : 'ALTITUDE', x, 132, 21);
  box(x, 132, 224, 40, 4, 224, 1.7);
  box(x, 132, 233, 49, 6, 104, 1.2);
  for (const dir of [-1, 1]) {
    ring(x + 99 * dir, 132, 3.2, 230, 2.5);
    line([x + 41 * dir, 98], [x + 109 * dir, 98], 177, 1.4);
  }
  ring(x, -20, 112, 240, 2.6);
  ring(x, -20, 118, 142, 1.4);
  ring(x, -20, 111, 122, 13, guide);
  ring(x, -20, 114, 123, 4, cut);
  for (let i = 0; i < 60; i++) {
    const a = (i * Math.PI) / 30;
    const q = (r) => [x + Math.cos(a) * r, -20 + Math.sin(a) * r];
    line(q(122), q(i % 5 ? 126 : 131), i % 5 ? 136 : 226, i % 5 ? 1.4 : 2.5);
  }
  for (const y of [-155, 135]) {
    ring(s * 588, y, 17, 196, 1.45);
    ring(s * 588, y, 11, 200, 10, guide);
  }
  line([s * 556, -121], [s * 556, 101], 147, 1.4);
  line([s * 560, -108], [s * 560, 89], 189, 1.75);
  for (let i = 0; i < 13; i++) {
    const v = -102 + i * 15;
    line([s * 570, v], [s * (i % 3 ? 575 : 582), v], 146, 1.35);
  }
  const d = s;
  line([d * 78, 6], [d * 204, 6], 227, 2.3);
  line([d * 73, 13], [d * 199, 13], 141, 1.45);
  line([d * 78, -1], [d * 199, -1], 141, 1.45);
  line([d * 204, 6], [d * 211, 0], 208, 2);
  line([d * 211, 0], [d * 218, 6], 208, 2);
  line([d * 218, 6], [d * 211, 12], 208, 2);
  line([d * 211, 12], [d * 204, 6], 208, 2);
}
for (let i = 0; i < 7; i++) {
  const x = -270 + i * 90;
  ring(x, -120, 26.75, 214, 1.6);
  ring(x, -120, 21, 213, 12, guide);
  line([x - 10, -155], [x + 10, -155], 166, 2);
  line([x, -157], [x, -164], 244, 2.1);
}
for (let i = 0; i < 4; i++) {
  const x = -200 + i * 130;
  ring(x, 130, 33, 173, 1.6);
  ring(x, 130, 25, 220, 14, guide);
  for (let j = 0; j < 5; j++) {
    const a = -Math.PI / 2 + (j - 2) * 0.28;
    line(
      [x + Math.cos(a) * 37, 130 + Math.sin(a) * 37],
      [x + Math.cos(a) * 43, 130 + Math.sin(a) * 43],
      j === 2 ? 235 : 149,
      1.8
    );
  }
}
for (const [r, l] of [
  [51, 1.6],
  [46, 1.1],
  [36, 2.7],
  [12, 2],
])
  ring(0, 6, r, 208, l);
for (let i = 0; i < 16; i++) {
  const a = (i * Math.PI) / 8;
  const step = (r, theta = a) => [Math.cos(theta) * r, 6 + Math.sin(theta) * r];
  const edge = i % 4 ? (i % 2 ? 21 : 33) : 62;
  for (const s of [-1, 1]) line(step(13, a + s * 0.173), step(edge), i % 2 ? 170 : 234, i % 2 ? 1.2 : 2.05);
}
for (let i = 0; i < 1220; i++) {
  const a = rng.float(0, Math.PI * 2),
    x = rng.float(-659, 659),
    y = rng.float(-219, 197);
  const len = Math.pow(rng.next(), 4) * 29 + 2;
  line([x, y], [x + len * Math.cos(a), y + len * Math.sin(a)], rng.int(40, 217), rng.float(0.27, 1.2), cut);
}
const raster = async (arr) =>
  sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
        W +
        '" height="' +
        H +
        '" viewBox="-' +
        cx +
        ' -' +
        cy +
        ' ' +
        width +
        ' ' +
        height +
        '"><g fill="none">' +
        arr.join('') +
        '</g></svg>'
    ),
    { density: 144 }
  )
    .flatten({ background: '#000' })
    .resize(W, H)
    .greyscale()
    .raw()
    .toBuffer();
const [mark, shade, scratches] = await Promise.all([ink, guide, cut].map(raster));
const out = new Uint8Array(W * H * 3);

for (let i = 0; i < W * H; i++) {
  const r = mark[i],
    a = scratches[i],
    b = shade[i];
  out[i * 3] = Math.round(r * (1 - 0.0032 * a));
  out[i * 3 + 1] = Math.min(255, b + a * 0.31);
  out[i * 3 + 2] = Math.min(255, a);
}
const web = await sharp(Buffer.from(out), { raw: { width: W, height: H, channels: 3 } })
  .webp({ lossless: true, effort: 6 })
  .toBuffer();
const verify = await sharp(web).removeAlpha().raw().toBuffer();
if (!verify.equals(out)) throw Error('Profile mismatch');
await writeFile(process.argv[2] || 'public/pbr/console.webp', web);
console.log('PASS etched dashboard', W, H, web.length);
