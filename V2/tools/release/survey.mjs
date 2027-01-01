// Print room assets onto a single sRGB sheet. The broadside is exposed
// from the same terrain, albedo, impact rays and maria as the night sky.
// All the fine type, registration marks and halftones bake offline.
import { buildMoonData, MOON_EXT, MOON_SLOPE, MOON_MAP_SIZE } from '../../src/render/moonMapGen.js';
import { Rng } from '../../src/core/rng.js';
import sharp from 'sharp';
import { writeFile } from 'node:fs/promises';
const master = buildMoonData(),
  N = MOON_MAP_SIZE;
const W = 1536,
  H = 1024;
const data = Buffer.alloc(W * H * 3),
  rng = new Rng(473382),
  els = [];
const midnight = '#172b36',
  dark = '#262d30',
  gold = '#b07844',
  ochre = '#c77045',
  cream = '#f5ebd4',
  slate = '#356074';
const face = 'DejaVu Sans',
  note = 'DejaVu Sans Mono',
  title = 'DejaVu Serif';
function label(x, y, value, size, c = midnight, opt = {}) {
  const { font = face, anchor = 'start', weight = 400, spacing = 0, style = '' } = opt;
  els.push(
    '<text x="' +
      x +
      '" y="' +
      y +
      '" font-family="' +
      font +
      '" font-size="' +
      size +
      '" text-anchor="' +
      anchor +
      '" fill="' +
      c +
      '" font-weight="' +
      weight +
      '" letter-spacing="' +
      spacing +
      '" ' +
      style +
      '>' +
      value +
      '</text>'
  );
}
function rect(x, y, w, h, c, rad = 0, stroke = 'none', width = 1) {
  els.push(
    '<rect x="' +
      x +
      '" y="' +
      y +
      '" width="' +
      w +
      '" height="' +
      h +
      '" fill="' +
      c +
      '" rx="' +
      rad +
      '" stroke="' +
      stroke +
      '" stroke-width="' +
      width +
      '"/>'
  );
}
function ring(x, y, r, c, w = 1, fill = 'none') {
  els.push(
    '<circle cx="' +
      x +
      '" cy="' +
      y +
      '" r="' +
      r +
      '" fill="' +
      fill +
      '" stroke="' +
      c +
      '" stroke-width="' +
      w +
      '"/>'
  );
}
function stroke(path, c, w = 1, opt = '') {
  els.push('<path d="M' + path + '" stroke="' + c + '" fill="none" stroke-width="' + w + '" ' + opt + '/>');
}
function ln(x, y, u, v, c, w = 1) {
  stroke([x, y, 'L', u, v].join(' '), c, w);
}
const cx = 377,
  cy = 465,
  r = 274;
for (let j = 0; j < H; j++)
  for (let i = 0; i < W; i++) {
    const k = (i + j * W) * 3;
    const x = (i - cx) / r,
      y = (cy - j) / r,
      len = Math.hypot(x, y);
    const edge = Math.min(i, 748 - i, j, 937 - j);
    const age = 7 * Math.sin(j * 0.016 + i * 0.0044) + 2 * Math.sin(i * 0.12 + j * 0.002);
    const grain = (rng.next() + rng.next() - 1) * 11;
    const a = 0.98 - Math.exp(-Math.abs(edge) * 0.022) * 0.087 + 0.002 * age;
    let color = [239 * a, 225 * a, 195 * a];
    if (i < 748 && j > 117 && j < 823 && i > 20 && i < 734) {
      const fleck = rng.next() < 0.003 ? rng.next() * 115 : 0;
      color = [16 + 12 * len + fleck, 34 + 11 * len + fleck, 46 + 10 * len + fleck];
      if (len < 1) {
        const u = Math.floor(N * 0.5 * (1 + x / MOON_EXT)),
          v = Math.floor(N * 0.5 * (1 + y / MOON_EXT));
        const e = (u + v * N) * 4;
        const z = Math.sqrt(1 - x * x - y * y),
          dx = ((master[e + 1] - 128) * MOON_SLOPE) / 127,
          dy = ((master[e + 2] - 128) * MOON_SLOPE) / 127;
        const light = Math.max(
          0,
          ((-x + dx) * 0.63 + (y - dy) * 0.38 + z * 0.64) / Math.sqrt(1 + dx * dx + dy * dy)
        );
        const b = (master[e] / 255) * (0.62 + 0.83 * light);
        const ink = 0.9 + Math.sin(i * 1.57) * Math.sin(j * 1.57) * 0.027;
        color = [19 + 245 * b * ink, 33 + 227 * b * ink, 43 + 197 * b * ink];
      }
    }
    for (let h = 0; h < 3; h++) data[k + h] = Math.min(255, Math.max(0, Math.round(color[h] + grain)));
  }
const center = { anchor: 'middle' };
rect(7, 8, 740, 924, 'none', 0, dark, 2);
rect(16, 16, 723, 907, 'none', 0, gold, 1);
label(38, 51, 'MOUNTAIN OBSERVATORY', 20, midnight, { spacing: 3, weight: 700 });
label(38, 96, 'THE VISIBLE MOON', 41, dark, { spacing: 3, font: title });
label(708, 50, 'LUNAR SURVEY', 15, midnight, { anchor: 'end', font: note });
label(708, 94, 'NEAR SIDE', 15, midnight, { anchor: 'end', font: note });
ln(518, 65, 708, 65, gold, 1);
ring(cx, cy, r + 5, '#a5946977');
ring(cx, cy, r + 33, '#d2ac7399');
for (let i = 0; i < 360; i++) {
  const a = (i * Math.PI) / 180,
    q = i % 30 === 0 ? 19 : i % 5 === 0 ? 12 : 4;
  const X = (rad) => cx + Math.cos(a) * rad,
    Y = (rad) => cy + Math.sin(a) * rad;
  ln(X(r + 33 - q), Y(r + 33 - q), X(r + 33), Y(r + 33), '#eacb8eb2', i % 30 === 0 ? 1.7 : 0.8);
}
const pin = '#ffe3a0';
const tags = [
  ['Grimaldi', -0.93, -0.1, 46, 580],
  ['Kepler', -0.62, 0.14, 42, 366],
  ['Plato', -0.09, 0.8, 72, 195],
  ['Copernicus', -0.33, 0.17, 60, 270],
  ['Clavius', -0.17, -0.88, 92, 741],
  ['Tycho', -0.13, -0.7, 629, 737],
  ['Langrenus', 0.84, -0.16, 703, 588],
  ['Proclus', 0.66, 0.28, 687, 300],
  ['Theophilus', 0.34, -0.46, 689, 671],
];
for (const [name, x, y, u, v] of tags) {
  const a = cx + x * r,
    b = cy - y * r,
    sgn = Math.sign(u - cx),
    end = u - sgn * 8;
  const elbow = sgn === 1 ? Math.max(a + 10, u - 50) : Math.min(a - 10, u + 50);
  ring(a, b, 8, pin, 1.3);
  stroke(a + ' ' + b + ' L' + elbow + ' ' + (v + 9) + ' L' + end + ' ' + (v + 9), pin, 1.2);
  label(u, v, name.toUpperCase(), 14.5, cream, { font: note, anchor: sgn === 1 ? 'end' : 'start', weight: 700 });
}
label(cx, 146, 'N', 16, pin, center);
label(cx, 800, 'S', 16, pin, center);
label(39, 859, 'Impact basins and bright ray systems', 20, midnight, { font: title });
label(39, 890, 'Orthographic projection   /   north at top', 15, slate, { font: note });
for (let s = 0; s < 6; s++) rect(545 + s * 26, 856, 26, 7, s % 2 ? cream : midnight, 0, midnight);
label(542, 889, '0', 13, dark);
label(705, 889, '1 000 km', 14, dark, { anchor: 'end' });
// Narrow contact sheet. Offset the terminator while keeping the same face
// towards the lens. Each aperture has the outline of a film gate.
rect(770, 0, 244, 954, '#111e26');
for (let i = 0; i < 5; i++) {
  const y = 23 + 185 * i;
  const temp = [];
  for (let k = 0; k < 2; k++)
    for (let h = 0; h < 6; h++) rect(777 + 218 * k, y + 7 + h * 26, 10, 14, '#bd9f73', 3);
  rect(801, y, 182, 175, 'none', 3, '#77684d', 1);
  els.push(
    '<clipPath id="phase' +
      i +
      '"><path d="M377 191 A274 274 0 0 1 377 739 A' +
      Math.max(1, Math.abs(253 - i * 126.5)) +
      ' 274 0 0 ' +
      (i < 2 ? 0 : 1) +
      ' 377 191"/></clipPath>'
  );
  els.push('<g transform="translate(892 ' + (y + 83) + ') scale(.252) translate(-377 -465)">');
  ring(377, 465, r, '#827963', 3);
  els.push('<g clip-path="url(#phase' + i + ')"><use href="#disc" xlink:href="#disc"/></g></g>');
  label(813, y + 164, ['CRESCENT', 'WAXING', 'QUARTER', 'GIBBOUS', 'FULL'][i], 10, cream, {
    font: note,
    spacing: 1.6,
  });
}
// Three different observation forms. Pencil curves, graph, timecard.
for (let i = 0; i < 3; i++) {
  const x = 1035,
    y = 6 + 307 * i,
    rule = '#58727d',
    pen = '#214665';
  rect(x, y, 234, 292, ['#eee7cb', '#b8d4ce', '#ede0b7'][i]);
  label(x + 14, y + 29, ['Night log', 'Photometry', 'Exposure'][i], 20, dark, { font: title, weight: 700 });
  ln(x + 14, y + 38, x + 220, y + 38, dark, 2);
  label(x + 14, y + 52, 'OBSERVING RECORD', 8, rule, { spacing: 1.3, font: note });
  for (let j = 0; j < 11; j++) ln(x + 12, y + 69 + j * 20, x + 219, y + 69 + j * 20, rule, 0.5);
  if (i === 1) {
    for (let j = 0; j < 17; j++) ln(x + 16 + j * 12, y + 69, x + 16 + j * 12, y + 268, rule, 0.4);
    let trail = '';
    for (let k = 0; k < 98; k++)
      trail +=
        x +
        16 +
        k * 2 +
        ' ' +
        (y + 136 + 0.55 * k - 26 * Math.sin(k * 0.18) - 37 * Math.sin(k * 0.05) + rng.float(-4, 4)) +
        ' ';
    stroke(trail, pen, 2.3);
  } else {
    ln(x + 70, y + 69, x + 70, y + 269, rule, 0.5);
    for (let j = 0; j < 9; j++) {
      let dx = x + 81 + j * 0.7,
        dy = y + 82 + j * 20;
      label(x + 16, dy, '0' + j + '.' + (i ? '48' : '30'), 8, pen, { font: note });
      const end = dx + rng.float(53, 126);
      while (dx < end - 4) {
        const gap = rng.float(5, 12);
        stroke([dx, dy, 'q', gap * 0.38, -rng.float(5, 13), gap, 0.34].join(' '), pen, 1.4);
        dx += gap + (rng.next() < 0.22 ? 5 : 0);
      }
    }
  }
}
rect(1290, 0, 246, 420, '#d0b783');
// Physical key caps use a separate tile on the print sheet for each key.
const keys = [
  'ESC 1 2 3 4 5 6 7 8 9 0 CLR',
  'TAB Q W E R T Y U I O P :',
  'CTL A S D F G H J K L + ENT',
  '↑ Z X C V B N M , . / ↵',
];
for (let j = 0; j < 4; j++)
  for (let i = 0; i < 12; i++) {
    const x = 1294 + (i % 4) * 60,
      y = 6 + (j * 3 + Math.floor(i / 4)) * 60;
    const k = keys[j].split(' ')[i],
      hot = i === 0 || i === 11 || j === 3;
    rect(x - 1, y - 1, 60, 60, hot ? '#745035' : '#c8bf9f');
    label(x + 29, y + 38, k, k.length === 1 ? 30 : 20, hot ? '#f7deb3' : '#2a251e', {
      ...center,
      font: note,
      weight: 700,
    });
  }
rect(1290, 738, 240, 110, midnight, 6, gold, 2);
label(1410, 783, 'MERIDIAN', 32, cream, { ...center, spacing: 4, font: title, weight: 700 });
label(1410, 818, 'OBSERVATORY', 21, '#ddb483', { ...center, spacing: 2.6 });
for (let i = 0; i < 3; i++) {
  const x = 10 + i * 245;
  rect(x, 956, 232, 56, midnight, 6, gold, 2);
  label(x + 116, 992, ['TELETYPE', 'TRACKING', 'GUIDER'][i], 25, cream, { ...center, spacing: 2, font: note });
}
rect(1290, 872, 240, 144, '#eee7ca');
for (let i = 0; i < 10; i++) {
  const a = 0.44 + (Math.PI * 1.6 * i) / 9;
  label(1410 + 94 * Math.cos(a), 947 - 55 * Math.sin(a), String((i + 1) % 10), 24, midnight, {
    ...center,
    weight: 700,
  });
}
const plate = sharp(data, { raw: { width: W, height: H, channels: 3 } });
const pic = await plate.clone().extract({ left: 100, top: 188, width: 554, height: 554 }).png().toBuffer();
const raw =
  '<svg width="' +
  W +
  '" height="' +
  H +
  '" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><defs><image id="disc" x="100" y="188" width="554" height="554" xlink:href="data:image/png;base64,' +
  pic.toString('base64') +
  '"/></defs>' +
  els.join('') +
  '</svg>';
const result = await plate
  .composite([{ input: Buffer.from(raw) }])
  .removeAlpha()
  .webp({ quality: 89, effort: 5, smartSubsample: true })
  .toBuffer();
await writeFile(process.env.SURVEY || 'public/pbr/survey.webp', result);
console.log('PASS lunar survey', W, H, result.length);
