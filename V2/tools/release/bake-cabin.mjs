// Capture the original, fully lit room in six conditions using the same
// layer, centre and reflection sequence as the rolling cabin probe.
// Output is binary RGB9_E5 in PMREM order for the client. Run against Vite.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { openBrowser, waitForGame } from '../qa/browser.mjs';

import { packRadiance } from './radiance.mjs';

const root = process.env.GAME_URL || 'http://localhost:5173/';
const browser = await openBrowser();
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('requestfailed', (req) =>
    console.warn('Request failed', req.url().slice(0, 160), req.failure()?.errorText)
  );
  page.on('response', (res) => {
    if (res.status() >= 400) console.warn(res.status(), res.url().slice(0, 160));
  });
  page.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
      errors.push(m.text().slice(0, 512));
    if (m.text().startsWith('[preload]')) console.log(m.text());
  });
  const url = new URL('?dev&live-cabin&nosave&skip&speed=0&t=.478', root);
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  const phases = [0.769, 0.992, 0.068, 0.267, 0.478, 0.539];
  const atlases = [];
  for (const phase of phases) {
    const setup = await page.evaluate((phase) => {
      const T = THREE;
      if (!window.radiance) {
        capture.begin({ width: 480, height: 270 });
        fx.setAA('fxaa');
        player.update = () => player.updateCamera(0);
        player.place(0.4, 0.63, 0.2, 0);
        player.updateCamera(0);
        lookAtPt(-4, 1.65, 3);
      }
      clock.speed = 0;
      clock.phase = phase;
      clock.update(0);
      lighting.envHold = true;
      if (ctx.prewarm?.length !== 6) throw Error('Live probe required');
      // Reuse a real shadow map and feed lit surfaces into the next
      // bounce. The second capture sees the first bounce in the brass.
      lighting.sun.shadow.needsUpdate = true;
      capture.step(0.01);
      lighting.refreshEnv();
      capture.step(0.01);
      for (const step of ctx.prewarm) step();
      capture.step(0.01);
      const target = new T.WebGLCubeRenderTarget(64, { type: T.HalfFloatType, generateMipmaps: false });
      const cam = new T.CubeCamera(0.1, 150, target);
      cam.layers.set(1);
      cam.position.set(0.4, 1.9, 0.2).add(ctx.house.root.position);
      const auto = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      cam.update(renderer, scene);
      renderer.shadowMap.autoUpdate = auto;
      const pmrem = new T.PMREMGenerator(renderer);
      const table = pmrem.fromCubemap(target.texture);
      const gl = renderer.getContext(),
        old = renderer.getRenderTarget();
      const { width: w, height: h } = table;
      const words = new Uint16Array(w * h * 4);
      renderer.setRenderTarget(table);
      const read = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE);
      if (read === gl.HALF_FLOAT) gl.readPixels(0, 0, w, h, gl.RGBA, gl.HALF_FLOAT, words);
      else {
        const f = new Float32Array(words.length);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, f);
        for (let i = 0; i < f.length; i++) words[i] = T.DataUtils.toHalfFloat(Math.min(100, Math.max(0, f[i])));
      }
      renderer.setRenderTarget(old);
      let max = 0,
        total = 0,
        bright = 0;
      for (let i = 0; i < words.length; i += 4) {
        for (let k = i; k < i + 3; k++) {
          const v = T.DataUtils.fromHalfFloat(words[k]);
          if (!Number.isFinite(v) || v < 0) throw Error('Invalid room radiance');
          max = Math.max(max, v);
          total += v;
          if (v > 0.5) bright++;
        }
        words[i + 3] = 0x3c00;
      }
      window.radiance = words;
      table.dispose();
      target.dispose();
      pmrem.dispose();
      return { phase, w, h, words: words.length, max, mean: total / (3 * w * h), bright, read, gl: gl.getError() };
    }, phase);
    console.log(JSON.stringify(setup));
    assert.deepEqual([setup.w, setup.h, setup.gl], [336, 256, 0]);
    assert.ok(setup.mean > 0.0001 && setup.max > 0.37 && setup.bright > 3);

    const chunks = [];
    for (let first = 0; first < setup.words; first += 24576) {
      chunks.push(
        Buffer.from(
          await page.evaluate((first) => {
            const a = window.radiance.subarray(first, first + 24576);
            return btoa(String.fromCharCode(...new Uint8Array(a.buffer, a.byteOffset, a.byteLength)));
          }, first),
          'base64'
        )
      );
    }
    const raw = Buffer.concat(chunks);
    assert.equal(raw.length, setup.words * 2);
    assert.deepEqual(errors, []);
    const { data, ...stats } = packRadiance(new Uint16Array(raw.buffer, raw.byteOffset, setup.words));
    atlases.push(data);
    console.log('PASS room probe', phase, stats);
  }
  const urlOut = process.env.BAKE_OUT || 'cabin-light.bin';
  await writeFile(urlOut, Buffer.concat(atlases), { flag: 'wx' });
  console.log('PASS all phases', phases.length, urlOut);
} finally {
  await browser.close();
}
