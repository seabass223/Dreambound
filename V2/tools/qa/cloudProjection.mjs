// Lock the shader light field to the apparent sun on a tracer ray.
// Also exercise low and high sun, full storm and underground fade,
// texture fallback and the 1 km range seen in the telescope.
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import sharp from 'sharp';
import { DayClock } from '../../src/core/time.js';
import { STACKS, DAY_SECONDS, NIGHT_SECONDS } from '../../src/config.js';
import { bank, cloudProjection, CLOUD_HEIGHT, SOLAR_GLSL } from '../../src/render/cloudBank.js';

assert.equal((SOLAR_GLSL.match(/directLight.color \*= projectedSun;/g) || []).length, 1);
const clock = new DayClock(),
  eye = new Vector3();
cloudProjection(eye, new Vector3(0, 1, 0), 0, 0, 0);
assert.equal(bank.uCloudCover.value, 0);
bank.uWeather.value = { isTexture: true };
const {
  data,
  info: { width: n },
} = await sharp('public/pbr/strata.webp').resize(112, 112).raw().toBuffer({ resolveWithObject: true });
function lookup(u, v) {
  const a = Math.floor((u - Math.floor(u)) * n),
    b = Math.floor((v - Math.floor(v)) * n);
  const i = 3 * (a + n * b);
  const w = (0.75 * data[i + 1] + 0.25 * data[i + 2]) / 255;
  const t = Math.max(0, Math.min(1, (w - 0.395) / (0.692 - 0.395)));
  return 1 + bank.uCloudCover.value * (0.061 - 0.64 * t * t * (3 - 2 * t));
}
let error = 0,
  tested = 0,
  count = 0,
  dark = 0,
  bright = 0,
  mean = 0;
const freq = 0.183 / CLOUD_HEIGHT;
for (let k = 0; k < 240; k++) {
  clock.phase = k / 240;
  clock.update(0);
  const s = clock.sunDir,
    t = clock.phase * (DAY_SECONDS + NIGHT_SECONDS);
  for (const a of Object.values(STACKS)) {
    for (let i = -45; i <= 45; i += 3)
      for (let j = -45; j <= 45; j += 3) {
        eye.set(a.x + i, a.top + 2 + (i + 45) * 0.46, a.z + j);
        cloudProjection(eye, s, t, 0, false);
        if (s.y <= 0.16) assert.equal(bank.uCloudCover.value, 0);
        const r = bank.uCloudRay.value;
        const chord = 2 / (Math.sqrt(0.012 + s.y * s.y) + s.y);
        const x = eye.x * freq + r.z - eye.y * r.x,
          z = eye.z * freq + r.w - eye.y * r.y;
        const projectedX = (eye.x + (CLOUD_HEIGHT - eye.y) * s.x * chord) * freq + 0.82 + 0.00056 * t * 1.56;
        const projectedZ = (eye.z + (CLOUD_HEIGHT - eye.y) * s.z * chord) * freq + 0.19 - 0.000219 * t * 1.56;
        error = Math.max(error, Math.abs(x - projectedX), Math.abs(z - projectedZ));
        tested++;
        if (s.y > 0.56) {
          const l = lookup(x, z);
          assert(l >= 0.42 && l <= 1.062);
          dark += l < 0.76;
          bright += l > 1;
          mean += l;
          count++;
        }
      }
  }
  cloudProjection(eye, s, t, 1, false);
  assert.equal(bank.uCloudCover.value, 0);
  cloudProjection(eye, s, t, 0, true);
  assert.equal(bank.uCloudCover.value, 0);
}
assert.ok(error < 2e-13);
mean /= count;
dark /= count;
bright /= count;
console.log('Projected clouds', { tested, error, count, dark, bright, mean });
assert.ok(dark > 0.17 && dark < 0.44 && bright > 0.28 && bright < 0.54 && mean > 0.8 && mean < 0.94);
console.log('PASS shared ground and sky projection, storm and interior fades');
