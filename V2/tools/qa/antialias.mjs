// Read composited frames at a fixed time, through the real camera pipeline.
// Edge energy helps spot lost detail. It is not an image-quality rating.
import { waitForGame, openBrowser } from './browser.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const env = process.env,
  dir = env.OUT || 'tools/qa/out/edges';
const size = { width: Number(env.WIDTH || 512), height: Number(env.HEIGHT || 288) };
const browser = await openBrowser();
const page = await browser.newPage({ viewport: size });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.text().startsWith('[preload]')) console.log(m.text());
  if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text())) {
    console.warn(m.text().slice(0, 800));
    errors.push(m.text());
  }
});
try {
  await mkdir(dir, { recursive: true });
  const url = new URL('?dev&skip&nosave&t=.478', env.GAME_URL || 'http://localhost:5173/');
  await page.goto(url.href, { timeout: 120000, waitUntil: 'domcontentloaded' });
  await waitForGame(page);
  await page.evaluate((size) => {
    capture.begin(size);
    window.renderSample = (mode, air, count, pan) => {
      const metrics = [];
      if (fx.aa !== mode) fx.setAA(mode);
      fx.atmosphere = air;
      if (pan) {
        lookAtPt(...pan);
        player.updateCamera(0);
        ctx.lod.update();
      }
      const saved = camera.projectionMatrix.clone();
      let last;
      const canvas = renderer.domElement;
      const gl = renderer.getContext();
      for (let i = 0; i < count; i++) {
        fx.render(2);
        if (!camera.projectionMatrix.equals(saved)) throw Error('Projection drift');
        const a = new Uint8Array(canvas.width * canvas.height * 4);
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, a);
        let l = 0,
          edge = 0,
          diff = 0;
        for (let j = 4; j < a.length; j += 4) {
          l += a[j + 1];
          edge += Math.abs(a[j + 1] - a[j - 3]);
          if (last) diff += Math.abs(a[j + 1] - last[j + 1]);
        }
        metrics.push([l, edge, diff].map((v) => Math.round((v * 400) / a.length) / 100));
        last = a;
      }
      return { metrics, image: canvas.toDataURL().split(',')[1] };
    };
    player.place(23, 0.6, 23, 0);
    player.updateCamera(0);
    lookAtPt(0, 2, 0);
    capture.step(0.01);
  }, size);
  const check = async (name, mode, air = true, count = 1, pan) => {
    const { metrics, image } = await page.evaluate((args) => renderSample(...args), [mode, air, count, pan]);
    console.log(name, JSON.stringify(metrics));
    assert.ok(metrics.every(([light, edge]) => light > 8 && light < 249 && edge > 1));
    await writeFile(dir + '/' + name + '.png', Buffer.from(image, 'base64'));
    return metrics;
  };
  // Only change the non-interactive gathering range here. Keep the eye,
  // shadow work, resolution and AA path identical for both measurements.
  const cost = await page.evaluate(() => {
    const draw = (range) => {
      ctx.lod.field = ctx.lod.fieldTarget = range;
      ctx.lod.update();
      fx.temporal.reset();
      lighting.sun.shadow.needsUpdate = true;
      renderer.info.reset();
      fx.render(2);
      const { calls, triangles } = renderer.info.render;
      return { calls, triangles };
    };
    const full = draw(1);
    const underPressure = draw(1.64);
    const recovered = draw(1);
    return { full, underPressure, recovered };
  });
  console.log('Trail geometry', cost);
  assert.deepEqual(cost.full, cost.recovered);
  assert.ok(cost.underPressure.triangles < cost.full.triangles * 0.95);
  const [fast] = await check('fast', 'fxaa');
  const temporal = await check('temporal', 'taa', true, 8);
  assert.ok(Math.abs(fast[0] - temporal.at(-1)[0]) < 10);
  assert.ok(temporal.at(-1)[2] < temporal[1][2]);
  await check('pan', 'taa', true, 1, [3, 2, 0]);
  await check('noair', 'taa', false, 2);
  await check('msaa', 'msaa');
  await check('off', 'off');
  await check('reset', 'taa', true, 2);
  assert.deepEqual(errors, []);
  console.log('PASS AA switches, temporal stability and projection restore');
} finally {
  await browser.close();
}
