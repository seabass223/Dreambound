// Measure submissions and pixels with the real WebGL scene. For every
// cached sun map, draw the same game instant again with a fresh map.
// Keep the camera, weather, AA, trees, post effects and resolution fixed.
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { openBrowser, phone, waitForGame } from './browser.mjs';

const mobile = process.env.MOBILE === '1';
const out = process.env.OUT || 'tools/qa/out/shadows';
const size = { width: 768, height: 432 };
const browser = await openBrowser();
const page = await browser.newPage(
  mobile ? { ...phone, viewport: size, deviceScaleFactor: 1 } : { viewport: size }
);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
    errors.push(m.text().slice(0, 300));
  if (m.text().startsWith('[preload]')) console.log(m.text());
});
try {
  await mkdir(out, { recursive: true });
  const url = new URL('?dev&skip&nosave&t=.478', process.env.GAME_URL || 'http://localhost:4173/');
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  const hz = mobile ? 20 : 30;
  const { report, pair } = await page.evaluate(
    ({ size, hz }) => {
      capture.begin(size);
      player.place(23, 0.6, 23, 0);
      player.updateCamera(0);
      lookAtPt(0, 2, 0);
      player.update = () => player.updateCamera(0);
      fx.economical = true;
      ctx.lod.field = ctx.lod.fieldTarget = 1.64;
      lighting.envHold = true;
      const gl = renderer.getContext();
      const shadow = lighting.sun.shadow;
      const read = () => {
        const { width, height } = size;
        const data = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
        if (gl.getError()) throw Error('Failed WebGL readback');
        const { triangles, calls } = renderer.info.render;
        return { data, triangles, calls };
      };
      let instant = 0;
      const draw = fx.render.bind(fx);
      fx.render = (t) => {
        instant = t;
        draw(t);
      };
      const steps = [];
      const pair = {};
      const png = () => renderer.domElement.toDataURL().split(',')[1];
      shadow.needsUpdate = true;
      for (let i = 0; i < 8; i++) {
        capture.step(1 / hz);
        const fresh = shadow.autoUpdate;
        const a = read();
        const sample = {
          fresh,
          triangles: a.triangles,
          calls: a.calls,
          forced: a.triangles,
          forcedCalls: a.calls,
        };
        if (!fresh) {
          if (!pair.cached) pair.cached = png();
          shadow.needsUpdate = true;
          renderer.info.reset();
          draw(instant);
          const b = read();
          if (!pair.forced) pair.forced = png();
          sample.forced = b.triangles;
          sample.forcedCalls = b.calls;
          let diff = 0,
            pixels = 0,
            sum = 0;
          for (let p = 0; p < a.data.length; p += 4) {
            let max = 0;
            for (let k = p; k < p + 3; k++) {
              const error = Math.abs(a.data[k] - b.data[k]);
              sum += a.data[k];
              diff += error;
              max = Math.max(max, error);
            }
            if (max > 8) pixels++;
          }
          const area = size.width * size.height;
          sample.mean = sum / (area * 3);
          sample.error = diff / (area * 3);
          sample.changed = pixels / area;
        }
        steps.push(sample);
      }
      const totals = {};
      for (const key of ['calls', 'forcedCalls', 'triangles', 'forced'])
        totals[key] = steps.reduce((n, s) => n + s[key], 0);
      return { report: { size, hz, sunMap: shadow.mapSize.x, aa: fx.activeAA, totals, steps }, pair };
    },
    { size, hz }
  );
  console.log(JSON.stringify(report));
  await writeFile(out + '/counts.json', JSON.stringify(report, null, 2));
  for (const [key, data] of Object.entries(pair))
    await writeFile(out + '/' + key + '.png', Buffer.from(data, 'base64'));
  assert.deepEqual(errors, []);
  assert.equal(report.sunMap, mobile ? 1024 : 2048);
  assert.equal(report.aa, 'FXAA');
  for (const [i, f] of report.steps.entries()) {
    assert.equal(f.fresh, !(i % 2));
    if (f.fresh) continue;
    assert.ok(f.forced > f.triangles && f.forcedCalls > f.calls);
    assert.ok(f.mean > 10 && f.mean < 250 && f.error < 2 && f.changed < 0.05);
  }
  console.log('PASS reusing every other shadow map under sustained load', report.totals);
} finally {
  await browser.close();
}
