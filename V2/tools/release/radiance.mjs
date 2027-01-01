import { DataUtils } from 'three';

// Three floating-point radiance channels share a five-bit exponent.
// Store the optimal exponent for each texel, including subnormals.
export function packRadiance(words) {
  const pixels = new Uint32Array(words.length / 4);
  let squaredError = 0,
    energy = 0,
    worst = 0,
    max = 0;
  const channels = [0, 0, 0];
  for (let j = 0; j < pixels.length; j++) {
    for (let k = 0; k < 3; k++) {
      const v = DataUtils.fromHalfFloat(words[j * 4 + k]);
      if (!Number.isFinite(v) || v < 0 || v > 65408) throw Error('Invalid room radiance');
      channels[k] = v;
    }
    const top = Math.max(...channels);
    max = Math.max(max, top);
    let exponent = Math.max(0, Math.floor(Math.log2(top)) + 16);
    let unit = 2 ** (exponent - 24);
    if (Math.round(top / unit) === 512) {
      exponent++;
      unit *= 2;
    }
    let pixel = exponent << 27;
    for (let c = 0; c < 3; c++) {
      const v = channels[c],
        mantissa = Math.round(v / unit);
      const error = Math.abs(v - unit * mantissa);
      squaredError += error * error;
      energy += v * v;
      worst = Math.max(worst, error);
      pixel |= mantissa << (9 * c);
    }
    pixels[j] = pixel;
  }
  if (!energy || squaredError > energy * 0.00000625) throw Error('Invalid room atlas');
  return { data: Buffer.from(pixels.buffer), max, worst, relativeRMS: Math.sqrt(squaredError / energy) };
}
