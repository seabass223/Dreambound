// Reference the old sliding windows, float precision and quantization.
// Include non-square atlases, a radius greater than a side and isolated
// emitters on the boundary. This is a CPU byte comparison.
import { phosphorBytes } from '../../src/render/phosphor.js';
import { EXTRA_GLYPHS } from '../../src/props/terminalShell.js';
import assert from 'node:assert/strict';
function reference(rgba, w, h, r) {
  const n = w * h;
  let s = new Float32Array(n);
  for (let j = 0; j < n; j++) s[j] = rgba[4 * j] / 255;
  const t = new Float32Array(n);
  const scale = 1 / (2 * r + 1);
  for (const vertical of [false, true]) {
    const height = vertical ? w : h;
    const width = vertical ? h : w;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < height; j++) {
        const at = (k) => (vertical ? k * w + j : j * w + k);
        let v = 0;
        for (let k = 0; k <= r && k < width; k++) v += s[at(k)];
        for (let k = 0; k < width; k++) {
          t[at(k)] = v * scale;
          if (k + r + 1 < width) v += s[at(k + r + 1)];
          if (k >= r) v -= s[at(k - r)];
        }
      }
      s.set(t);
    }
  }
  const out = new Uint8Array(2 * n);
  for (let j = 0; j < n; j++) {
    out[j * 2] = rgba[j * 4];
    out[j * 2 + 1] = Math.min(255, Math.round(Math.sqrt(s[j]) * 255));
  }
  return out;
}

const real = [640, 64 * Math.ceil((2 * (95 + EXTRA_GLYPHS.length)) / 16), 4];
let pixels = 0;
let seed = 0x651600;
for (const [w, h, r] of [[1, 1, 0], [1, 5, 4], [9, 1, 4], [17, 96, 0], [511, 23, 4], [79, 90, 7], real]) {
  const b = new Uint8Array(w * h * 4);
  for (let j = 0; j < b.length; j++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    b[j] = seed >>> 24;
  }
  for (let k = 0; k < 2; k++) {
    if (k) {
      b.fill(0);
      for (const i of [0, w - 1, w * (h - 1), w * h - 1, w * (h >> 1) + (w >> 1)]) b[4 * i] = 255;
    }
    const old = reference(b, w, h, r);
    const now = phosphorBytes(b, w, h, r);
    assert.equal(now.length, old.length);
    assert.equal(Buffer.compare(now, old), 0, 'byte mismatch ' + [w, h, r, k]);
    pixels += w * h;
  }
}
console.log('PASS', pixels, 'ink and glow samples, real atlas', real, 'including isolated corner pixels');
