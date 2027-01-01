// Red carries ink and green carries the softer phosphor response.
// Keep the original three zero-padded box filters per axis. On the last
// pass transpose the result so the vertical filter also reads contiguous
// rows. With alternating buffers no copies of a whole plane are needed.
function axis(src, dst, w, h, r) {
  const inv = 1 / (2 * r + 1);
  for (let pass = 0; pass < 3; pass++) {
    const turn = pass === 2;
    const stride = turn ? h : 1;
    for (let y = 0; y < h; y++) {
      const offset = y * w;
      const end = offset + w;
      let write = turn ? y : offset;
      let sum = 0;
      for (let i = offset; i < Math.min(end, offset + r + 1); i++) sum += src[i];
      for (let i = offset; i < end; i++, write += stride) {
        dst[write] = sum * inv;
        // Summing and subtracting in this order matters for faint pixels.
        if (i + r + 1 < end) sum += src[i + r + 1];
        if (i - r >= offset) sum -= src[i - r];
      }
    }
    const swap = src;
    src = dst;
    dst = swap;
  }
}

export function phosphorBytes(rgba, w, h, r) {
  const n = w * h;
  const first = new Float32Array(n);
  const second = new Float32Array(n);
  for (let j = 0; j < n; j++) first[j] = rgba[j * 4] / 255;
  axis(first, second, w, h, r);
  axis(second, first, h, w, r);
  const out = new Uint8Array(2 * n);
  for (let j = 0; j < n; j++) {
    out[2 * j] = rgba[j * 4];
    out[2 * j + 1] = Math.min(255, Math.round(Math.sqrt(first[j]) * 255));
  }
  return out;
}
