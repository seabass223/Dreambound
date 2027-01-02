// Reference for live.mjs and the paced walks. Measure animation callbacks
// with just a changing WebGL clear at the same buffer size as each layout.
// Keep every measured interval. This is a separate run, never a correction
// factor for frames or stalls recorded by the game.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser, phone } from './browser.mjs';
import { readings } from './device/readings.js';

const mobile = process.env.MOBILE === '1';
const layout = mobile ? 'touch' : 'desktop';
const out = process.env.OUT || 'tools/qa/out/cadence-' + layout;
const viewport = mobile ? phone.viewport : { width: 1920, height: 1080 };
const browser = await openBrowser();
try {
  const page = await browser.newPage(mobile ? phone : { viewport });
  await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>body { margin: 0 } canvas { display: block; width: 100vw; height: 100vh }</style><canvas></canvas>`);
  const data = await page.evaluate(async mobile => {
    const canvas = document.querySelector('canvas');
    const dpr = Math.min(devicePixelRatio, mobile ? 1.6 : 2);
    const width = canvas.width = Math.floor(canvas.clientWidth * dpr);
    const height = canvas.height = Math.floor(canvas.clientHeight * dpr);
    const gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance', stencil: false });
    if (!gl) throw Error('WebGL 2 unavailable');
    const next = () => new Promise(requestAnimationFrame);
    const samples = [];
    const first = await next();
    let start, previous = first;
    do {
      if (document.hidden || gl.isContextLost()) throw Error('Interrupted cadence test');
      gl.clearColor(.1 + .05 * Math.sin(previous / 800), .13, .16, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const t = await next();
      if (start !== undefined && t > previous)
        samples.push({ intervalMs: +(t - previous).toFixed(3), width, height, calls: 0, triangles: 0 });
      if (t - first >= 2000) start ??= t;
      previous = t;
    } while (start === undefined || previous - start < 60000);
    return { width, height, samples, error: gl.getError() };
  }, mobile);
  assert.equal(data.error, 0);
  assert.deepEqual([data.width, data.height], mobile ? [1184, 608] : [1920, 1080]);
  const stats = readings(data.samples);
  assert.ok(stats.elapsedMs >= 60000);
  const result = { layout, viewport, browser: browser.version(), stats, ...data };
  await mkdir(out, { recursive: true });
  await writeFile(out + '/cadence.json', JSON.stringify(result) + '\n');
  console.log('PASS WebGL clear only', layout, result.browser, stats);
} finally {
  await browser.close();
}
