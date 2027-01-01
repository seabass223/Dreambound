import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';
const { ctx, THREE: T } = await buildHeadless();
const sampleN = +process.env.SAMPLES || 50000;
const ray = new T.Ray(new T.Vector3(), new T.Vector3(0, -1, 0));
let hits = 0,
  misses = 0,
  fast = 0,
  slow = 0,
  timingA = 0,
  timingB = 0;
for (const [name, s] of Object.entries(ctx.stacks)) {
  const test = s.capHeight;
  const exact = (x, z) => {
    ray.origin.set(x, s.top + 200, z);
    return s.capBVH.raycastFirst(ray, T.DoubleSide)?.point.y ?? null;
  };
  const points = [];
  const p = s.capBVH.geometry.attributes.position.array;
  const idx = s.capBVH.geometry.index.array;
  let seed = 1147;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < sampleN; i++) {
    const a = rnd() * Math.PI * 2,
      r = rnd() * s.r * 1.17;
    points.push(s.cx + Math.sin(a) * r, s.cz + Math.cos(a) * r);
  }
  for (let i = 0; i < p.length; i += 3) points.push(p[i], p[i + 2]);
  for (let i = 0; i < idx.length; i += 3) {
    const a = 3 * idx[i],
      b = 3 * idx[i + 1],
      c = 3 * idx[i + 2];
    points.push((p[a] + p[b]) * 0.5, (p[a + 2] + p[b + 2]) * 0.5);
    points.push((p[a] + p[b] + p[c]) / 3, (p[a + 2] + p[b + 2] + p[c + 2]) / 3);
    if (i % 117 === 0) for (const eps of [1e-12, 1e-7, -1e-7]) points.push(p[a] + eps, p[a + 2] - eps);
  }
  const ref = new Float64Array(points.length / 2);
  const now = performance.now();
  for (let i = 0; i < points.length; i += 2) {
    const a = exact(points[i], points[i + 1]);
    ref[i / 2] = a ?? Infinity;
    if (a === null) misses++;
    else hits++;
  }
  const t = performance.now();
  timingA += t - now;
  let errors = 0,
    max = 0;
  for (let i = 0; i < points.length; i += 2) {
    const a = ref[i / 2];
    const b = s.heightAt(points[i], points[i + 1]) ?? Infinity;
    if (a !== b) {
      if (errors < 2) console.warn(name, i / 2, points[i], points[i + 1], a, b);
      max = Math.max(max, Math.abs(a - b));
      errors++;
    }
  }
  timingB += performance.now() - t;
  let checked = 0;
  if (test)
    for (let i = 0; i < 2 * sampleN; i += 2) {
      if (test(points[i], points[i + 1]) === undefined) slow++;
      else {
        fast++;
        checked++;
      }
    }
  console.log(name, JSON.stringify({ tested: ref.length, errors, max, checked, sampleN }));
  assert.equal(errors, 0);
  if (!s.innerHole) assert.ok(checked > sampleN * 0.998);
}
console.log('PASS native height at all corners, edges, centroids and scattered points', {
  hits,
  misses,
  fast,
  slow,
  timingA,
  timingB,
});
