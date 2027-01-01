// Rebuild the small radiance atlas sampled by the observatory mechanisms.
// Use the assembled game, with the source materials before applying their
// room reflections. Only the assembled observatory, lights and sky contribute.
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
  const url = new URL('?dev&bake-observatory&nosave&skip&speed=0&t=.426&at=289,40.33,248.25', root);
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  const setup = await page.evaluate(() => {
    const T = THREE;
    capture.begin({ width: 960, height: 540 });
    clock.speed = 0;
    clock.phase = 0.426;
    clock.update(0);
    fx.setAA('fxaa');
    player.update = () => player.updateCamera(0);
    const root = ctx.observatory.root;
    const polar = (a, r, y) => {
      a *= Math.PI / 180;
      return root.localToWorld(new T.Vector3(Math.sin(a) * r, y, -Math.cos(a) * r));
    };
    const go = (e, t) => {
      player.zone = 'surface';
      player.place(e.x, e.y - 1.6, e.z);
      player.updateCamera(0);
      lookAtPt(...t.toArray());
      player.updateCamera(0);
    };
    go(polar(215, 3.94, 1.82), polar(215, 2.35, 1.41));
    capture.step(0.01);
    lighting.envHold = true;
    const target = new T.WebGLCubeRenderTarget(64, { type: T.HalfFloatType, generateMipmaps: false });
    const cam = new T.CubeCamera(0.065, 85, target);
    const layer = 26;
    cam.layers.set(layer);
    cam.position.copy(polar(198, 1.94, 2.21));
    const included = new Set();
    root.traverse((o) => {
      if (o.isMesh) included.add(o);
    });
    scene.traverse((o) => {
      if (o.isLight) included.add(o);
    });
    included.add(sky.mesh);
    for (const o of included) o.layers.enable(layer);
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    cam.update(renderer, scene);
    for (const o of included) o.layers.disable(layer);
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
    return { w, h, words: words.length, max, mean: total / (3 * w * h), bright, read, gl: gl.getError() };
  });
  console.log(JSON.stringify(setup));
  assert.deepEqual([setup.w, setup.h, setup.gl], [336, 256, 0]);
  assert.ok(setup.mean > 0.001 && setup.max > 1 && setup.bright > 10);
  const urlOut = process.env.BAKE_OUT || 'observatory.bin';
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
  await writeFile(urlOut, data, { flag: 'wx' });
  console.log('PASS room probe', data.length, urlOut, stats);
} finally {
  await browser.close();
}
