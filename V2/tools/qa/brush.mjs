import { Vector3 } from 'three';
import assert from 'node:assert/strict';
import { createBrush } from '../../src/render/brush.js';
const ref = new Vector3();
let n = 0,
  max = 0;
for (const hz of [15, 20, 24, 30, 40, 55, 60, 72, 90, 100, 119, 120, 144, 240]) {
  const effect = createBrush();
  const {
    uFoot: { value: f },
    uHeel: { value: m },
    uTrack: { value: t },
  } = effect.uniforms;
  assert.equal(f.w, 0);
  const p = new Vector3(29, 15, -23);
  for (let i = 0; i <= hz * 6; i++) {
    const tm = i / hz;
    p.set(29 + Math.min(tm, 3) * 5, 15 - 0.4 * tm, -23 - 2 * tm);
    effect.move(p, 1 / hz);
    assert.equal(f.w, 1);
    for (const [delay, v] of [
      [0, f],
      [0.18, m],
      [0.42, t],
    ]) {
      const test = Math.max(tm - delay, 0);
      ref.set(29 + Math.min(test, 3) * 5, 15 - 0.4 * test, -23 - 2 * test);
      const delta = ref.distanceTo(v);
      max = Math.max(max, delta);
      n++;
      assert.ok(delta < 1e-5, 'Unexpected response at ' + [hz, i, delay, delta, test]);
    }
  }
  const still = p.clone();
  for (let i = 0; i < hz; i++) effect.move(still, 1 / hz);
  assert.ok(still.distanceTo(t) < 1e-6 && still.distanceTo(m) < 1e-6);
  effect.move(new Vector3(250, 3, -32), 1 / hz);
  assert.equal(t.x, 250);
  effect.move(null, 1 / hz);
  assert.equal(f.w, 0);
  effect.move(still, 1 / hz);
  assert.ok(still.distanceTo(m) < 1e-6);
  effect.move(still, 1.8);
  assert.equal(f.w, 0);
  effect.move({ x: NaN, y: 12, z: 36 }, 1 / hz);
  assert.equal(f.w, 0);
}
console.log('PASS movement, turn, rest, elevator and discontinuities', { n, max });
