// Run against Vite. Compare the exact RGBA16F environment to a normal
// synchronous capture of the same sky at the start of each interval.
import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';
const root = process.env.GAME_URL || 'http://127.0.0.1:5173/';
const browser = await openBrowser();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/WebGL.*(INVALID|ERROR)|Shader Error|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text())) {
      errors.push(m.text().slice(0, 1400));
      console.log(m.text().slice(0, 330));
    }
  });
  await page.goto(new URL('NOTICE.txt', root).href, { timeout: 180000 });
  const summary = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { skyConvolution } = await import('/src/render/skyConvolution.js');
    const { createSky } = await import('/src/render/sky.js');
    const { atmo, updateAtmosphere } = await import('/src/render/atmosphere.js');
    const { DayClock } = await import('/src/core/time.js');
    const sky = createSky(),
      clock = new DayClock(),
      r = new T.WebGLRenderer({ antialias: false }),
      gl = r.getContext();
    await sky.ready;
    const scene = new T.Scene(),
      eye = new T.PerspectiveCamera();
    const test = skyConvolution(r, sky.envScene, scene);
    const sample = new T.CubeCamera(
      0.1,
      100,
      new T.WebGLCubeRenderTarget(64, { type: T.HalfFloatType, generateMipmaps: false })
    );
    const pmrem = new T.PMREMGenerator(r),
      small = new T.WebGLRenderTarget(8, 8);
    r.autoClear = true;
    r.info.autoReset = false;
    function skyAt(t) {
      clock.phase = t;
      clock.update(0);
      updateAtmosphere(clock, t * 600);
      atmo.uStorm.value = t === 0.5 ? 0.6 : 0;
      sky.update(eye);
    }
    function read(target) {
      const { width, height } = target;
      const old = r.getRenderTarget();
      r.setRenderTarget(target);
      const type = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE);
      const arr =
        type === gl.HALF_FLOAT ? new Uint16Array(width * height * 4) : new Float32Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, type, arr);
      const e = gl.getError();
      if (e) throw Error('Reading radiance failed ' + e);
      r.setRenderTarget(old);
      return arr;
    }
    const ids = new Set();
    const reports = [];
    let single;
    skyAt(0.478);
    test.refresh();
    r.setRenderTarget(small);
    for (const phase of [0.478, 0.769, 0.539, 0.5, 0.992, 0.267]) {
      skyAt(phase);
      r.info.reset();
      sample.update(r, sky.envScene);
      single = pmrem.fromCubemap(sample.renderTarget.texture, single);
      const calls = r.info.render.calls;
      const truth = read(single);
      const start = test.current;
      let sum = 0,
        diff = 0;
      const pass = [];
      do {
        r.info.reset();
        test.advance();
        pass.push(r.info.render.calls);
        if (test.working && test.current !== start) throw Error('Early swap');
        if (scene.environment !== test.current.texture || !r.autoClear || r.getRenderTarget() !== small)
          throw Error('Bad render state');
        if (pass.length > 12) throw Error('Unfinished environment');
        // No part of the next sky may leak into rough reflections.
        skyAt(0.086);
      } while (test.working);
      const actual = read(test.current);
      ids.add(test.current.texture.uuid);
      for (let j = 0; j < truth.length; j++) {
        if (j % 4 !== 3) sum += truth[j];
        if (truth[j] !== actual[j]) diff++;
      }
      reports.push({ phase, calls, pass, diff, sum, values: truth.length });
    }
    // First reinitialization after discarding a partial cycle.
    test.advance();
    test.advance();
    const pending = test.working;
    test.refresh();
    if (!pending || test.working || !test.ready) throw Error('Stale cycle after refresh');
    return { reports, ids: ids.size };
  });
  console.log(JSON.stringify(summary));
  assert.deepEqual(errors, []);
  assert.equal(summary.ids, 2);
  for (const { phase, calls, pass, diff, sum } of summary.reports) {
    assert.equal(diff, 0, 'Incomplete atlas at ' + phase);
    assert.ok(sum > 0);
    assert.equal(
      calls,
      pass.reduce((a, b) => a + b, 0)
    );
    assert.ok(Math.max(...pass) <= 7);
  }
  console.log(
    'PASS full-precision lighting in every roughness band, state restoration, cancellation and buffer reuse'
  );
} finally {
  await browser.close();
}
