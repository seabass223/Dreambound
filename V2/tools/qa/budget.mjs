import assert from 'node:assert/strict';
import * as THREE from 'three';
import { frameBudget, fieldBudget, PRIORITY_SCALE } from '../../src/render/budget.js';
import { shadowClock } from '../../src/render/lighting.js';
import { DayClock } from '../../src/core/time.js';

for (const mobile of [false, true])
  for (const ceiling of [0.42, 0.56, 0.84, 1, 1.3, 1.6, 2]) {
    const changes = [];
    let scale = ceiling;
    const tick = frameBudget(mobile, (dpr) => {
      scale = dpr;
      changes.push(dpr);
    });
    const feed = (hz, seconds) => {
      for (let i = 0; i < hz * seconds; i++) tick(1 / hz, scale, ceiling);
    };
    // Occasional spikes interspersed with smooth camera frames.
    for (let i = 0; i < 24; i++) {
      feed(60, 1);
      tick(0.05, scale, ceiling);
    }
    assert.equal(changes.length, 0);
    feed(25, 4);
    assert.ok(scale <= ceiling * 0.81);
    feed(25, 28);
    const floor = Math.min(mobile ? 0.8 : 0.68, ceiling * 0.66);
    assert.equal(scale, floor);
    assert.equal(fieldBudget(scale, ceiling), 1.64);
    feed(60, 6);
    assert.equal(scale, floor);
    feed(90, 180);
    assert.ok(Math.abs(scale - ceiling) < 0.001);
    assert.ok(Math.abs(fieldBudget(scale, ceiling) - 1) < 1e-8);
    assert.ok(changes.every((dpr) => dpr >= floor && dpr <= ceiling));
  }
console.log('PASS 14 sustained GPU pressure, transient spike and high refresh recovery scenarios');

for (const mobile of [false, true]) {
  let scale = 1;
  const sample = frameBudget(mobile, (s) => {
    scale = s;
  });
  // A single long task cannot trigger a cut or skip the initial settling time.
  sample(45, scale, 1);
  for (let i = 0; i < 120; i++) sample(1 / 60, scale, 1);
  assert.equal(scale, 1);
  for (let i = 0; i < 16; i++) sample(0.125, scale, 1);
  assert.ok(scale <= 0.8);
  for (let i = 0; i < 2000; i++) sample(1 / 60, scale, 1);
  assert.ok(Math.abs(scale - (mobile ? 0.95 : 1)) < 1e-8);
  for (let i = 0; i < 1200; i++) sample(1 / 60, scale, 1);
  assert.equal(scale, 1);
}
console.log('PASS genuine display intervals, isolated long tasks and sustained 8 Hz overload');

for (const size of [1024, 2048, 4096]) {
  const fps = [20, 30, 60, 90, 120];
  const counts = (economical) =>
    fps.map((hz) => {
      const sun = new THREE.DirectionalLight();
      const update = shadowClock(sun);
      const focus = new THREE.Vector3();
      const clock = new DayClock();
      sun.shadow.mapSize.setScalar(size);
      sun.shadow.map = {};
      let draws = 0;
      for (let i = 0; i < 10 * hz; i++) {
        clock.update(1 / hz);
        focus.x += 4 / hz;
        sun.target.position.copy(focus);
        sun.position.copy(focus).addScaledVector(clock.sunDir, 200);
        update(1 / hz, focus, false, economical, false);
        if (sun.shadow.autoUpdate) draws++;
      }
      return draws;
    });
  const full = counts(false),
    reduced = counts(true);
  assert.deepEqual(full, size === 1024 ? [200, 150, 200, 225, 240] : [200, 300, 300, 300, 300]);
  assert.deepEqual(reduced, size === 1024 ? [100, 100, 120, 113, 120] : [100, 150, 150, 150, 150]);
  console.log('PASS steady walking shadow updates in 10 s', { size, fps, full, reduced });
}

const sun = new THREE.DirectionalLight(),
  focus = new THREE.Vector3();
const update = shadowClock(sun);
const tick = (expected, { dt = 1 / 120, hidden = false, flash = false } = {}) => {
  update(dt, focus, hidden, true, flash);
  assert.equal(sun.shadow.autoUpdate, expected);
};
tick(false, { hidden: true });
assert.equal(sun.shadow.needsUpdate, true);
sun.shadow.map = {};
sun.shadow.needsUpdate = false;
tick(true);
tick(false);
focus.x += 2;
tick(true);
tick(false);
sun.position.set(100, 100, 0);
tick(true);
tick(false);
tick(true, { flash: true });
tick(true, { flash: true });
tick(true); // The first frame following the flash.
tick(false);
tick(true, { dt: 0 });
sun.shadow.needsUpdate = true;
tick(true);
sun.shadow.needsUpdate = false;
sun.intensity = 0;
tick(false);
sun.intensity = 1;
tick(true);
console.log('PASS underground launch, cut, sun direction, flash, recovery, forced redraw and dawn');
// Reset and resize with both low-DPI screens and supersampling.
for (const mobile of [false, true])
  for (const ratio of [0.5, 0.8, 1, 1.25, 1.6, 2]) {
    const ceiling = ratio * PRIORITY_SCALE;
    let scale = ceiling;
    const tick = frameBudget(
      mobile,
      (v) => {
        scale = v;
      },
      true
    );
    assert.ok(fieldBudget(scale, ratio) >= 1.379);
    for (let n = 0; n < 375; n++) tick(0.08, scale, ceiling);
    assert.equal(scale, Math.min(mobile ? 0.8 : 0.68, 0.75 * ceiling));
    for (let n = 0; n < 12000; n++) tick(1 / 90, scale, ceiling);
    assert.ok(Math.abs(scale - ceiling) < 1e-5);
  }
console.log('PASS 12 performance profile floor and recovery cases');
