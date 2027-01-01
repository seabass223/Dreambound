// Check slow-frame reporting with real WebGL, then exercise delayed query
// results deterministically even on browsers that withhold the extension.
import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';
import { gpuTimer } from '../../src/render/gpuTimer.js';

const gl = {
  active: null,
  issued: 0,
  ended: 0,
  deleted: 0,
  ready: false,
  disjoint: false,
  getExtension: () => ({ TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 }),
  isContextLost: () => false,
  QUERY_RESULT_AVAILABLE: 3,
  QUERY_RESULT: 4,
  createQuery() {
    return { id: ++this.issued };
  },
  beginQuery(target, query) {
    assert.equal(target, 1);
    assert.equal(this.active, null);
    this.active = query;
  },
  endQuery(target) {
    assert.equal(target, 1);
    assert.ok(this.active);
    this.active = null;
    this.ended++;
  },
  deleteQuery(q) {
    assert.ok(q.id);
    this.deleted++;
  },
  getParameter(p) {
    assert.equal(p, 2);
    return this.disjoint;
  },
  getQueryParameter(q, p) {
    if (p === 3) return this.ready;
    assert.equal(p, 4);
    assert.ok(this.ready && !this.disjoint);
    return q.id * 1e6;
  },
};
assert.equal(gpuTimer({ getExtension: () => null }), null);
const t = gpuTimer(gl);
for (let i = 0; i < 10; i++) {
  t.begin();
  t.end();
}
assert.equal(gl.issued, 6);
assert.equal(gl.ended, 6);
assert.equal(t.average(), null);
gl.ready = true;
for (let i = 0; i < 3; i++) {
  t.begin();
  t.end();
}
assert.equal(t.average(), 2);
assert.equal(gl.issued, 6);
gl.disjoint = true;
t.begin();
t.end();
assert.equal(gl.deleted, 6);
assert.equal(t.average(), null);
gl.disjoint = false;
t.begin();
t.dispose();
assert.equal(gl.active, null);
assert.equal(gl.deleted, 8);

const browser = await openBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 568, height: 320 } });
  const url = process.env.GAME_URL || 'http://127.0.0.1:5173/';
  await page.route(url, (r) =>
    r.fulfill({ contentType: 'text/html', body: '<div id="app"></div><div id="settings"></div>' })
  );
  await page.goto(url);
  const data = await page.evaluate(async () => {
    const { createProfiler } = await import('/src/ui/profiler.js');
    const gl = document.createElement('canvas').getContext('webgl2');
    const profiler = createProfiler({
      renderer: {
        getContext: () => gl,
        getPixelRatio: () => 1,
        info: { render: { calls: 38, triangles: 18145 }, memory: { geometries: 100, textures: 19 }, programs: [] },
      },
      fx: { activeAA: 'TAA' },
      lod: { field: 1.64 },
      player: { zone: 'surface', feet: { x: 1, y: 1, z: 2 } },
      clock: { altDeg: 13 },
    });
    const root = document.getElementById('profiler');
    const values = () =>
      Object.fromEntries([...root.querySelectorAll('[data-k]')].map((el) => [el.dataset.k, el.textContent]));
    profiler.set(true);
    for (let i = 0; i < 17; i++) {
      await new Promise(requestAnimationFrame);
      profiler.beforeRender();
      gl.clear(gl.COLOR_BUFFER_BIT);
      profiler.afterRender();
      profiler.tick(0.08, 3, true);
    }
    const slow = values();
    const { x, y, right, bottom } = root.getBoundingClientRect();
    const hidden = ['app', 'settings'].map((id, i) => {
      const el = document.getElementById(id);
      el.className = i ? 'open' : 'typing';
      const result = !root.offsetWidth;
      el.className = '';
      return result;
    });
    profiler.set(false);
    profiler.set(true);
    profiler.tick(0.016, 2);
    const fast = values();
    profiler.set(false);
    return { slow, fast, hidden, x, y, right, bottom, err: gl.getError(), off: !root.offsetWidth };
  });
  assert.equal(data.slow.p95, '80.0 ms');
  assert.equal(data.slow.fps, '13');
  assert.equal(data.slow.range, '61%');
  assert.equal(data.slow.aa, 'TAA');
  assert.equal(data.fast.p95, '16.0 ms');
  assert.ok(data.x > 65 && data.y >= 0 && data.right < 490 && data.bottom < 215);
  assert.deepEqual(data.hidden, [true, true]);
  assert.equal(data.err, 0);
  assert.ok(data.off);
  console.log('PASS slow frames, reset, layout, delayed/disjoint GPU timer.', data.slow);
} finally {
  await browser.close();
}
