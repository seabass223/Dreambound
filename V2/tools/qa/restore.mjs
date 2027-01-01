// Exercise a true loss of all GPU resources while keeping the JS world.
import { openBrowser, waitForGame, phone } from './browser.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const env = process.env;
const output = env.OUT || 'tools/qa/out/recover';
const browser = await openBrowser();
const size = { width: 512, height: 288 };
const page = await browser.newPage(
  env.MOBILE === '1' ? { ...phone, viewport: size, deviceScaleFactor: 1 } : { viewport: size }
);
const errors = [];
page.on('pageerror', (e) => {
  console.error(e);
  errors.push(e.message);
});
page.on('console', (message) => {
  const s = message.text();
  if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY/i.test(s) && !/CONTEXT_LOST_WEBGL/.test(s)) {
    console.error(s.slice(0, 640));
    errors.push(s.slice(0, 300));
  } else if (/\[preload\]|Context (Lost|Restored)/.test(s)) console.log(s);
});
try {
  await mkdir(output, { recursive: true });
  const url = new URL('?dev&skip&nosave&t=.478', env.GAME_URL || 'http://127.0.0.1:5173/');
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  await page.evaluate((size) => {
    capture.begin(size);
    clock.speed = 0;
    window.recoverSample = () => {
      const gl = renderer.getContext(),
        canvas = renderer.domElement;
      fx.temporal.reset();
      capture.step(0.001);
      const buf = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      let intensity = 0,
        edge = 0;
      for (let i = 5; i < buf.length; i += 4) {
        intensity += buf[i];
        edge += Math.abs(buf[i] - buf[i - 4]);
      }
      // A black mirror is easy to miss in a full-screen average.
      let mirror = 0;
      for (let y = 127; y < 151; y++) for (let x = 56; x < 76; x++) mirror += buf[(y * canvas.width + x) * 4 + 1];
      return {
        mirror: mirror / 480,
        intensity: (intensity * 4) / buf.length,
        edge: (edge * 4) / buf.length,
        position: player.feet.toArray(),
        error: gl.getError(),
        image: canvas.toDataURL().split(',')[1],
      };
    };
  }, size);
  for (const place of (env.AREAS || 'cabin,trail').split(',')) {
    if (place === 'trail')
      await page.evaluate(() => {
        player.place(23, 0.6, 23, 0);
        player.updateCamera(0);
        lookAtPt(0, 2, 0);
      });
    const before = await page.evaluate(() => recoverSample());
    await page.evaluate(async () => {
      const canvas = renderer.domElement;
      const gl = renderer.getContext();
      const control = gl.getExtension('WEBGL_lose_context');
      if (!control) throw Error('WEBGL_lose_context required for this test');
      const event = (name) =>
        new Promise((resolve) => canvas.addEventListener('webglcontext' + name, resolve, { once: true }));
      const lost = event('lost');
      control.loseContext();
      await lost;
      const message = document.getElementById('graphics-recovery');
      if (!message?.offsetWidth) throw Error('Missing recovery state');
      const state = JSON.stringify({ ...saves.snapshot(), time: 0 });
      capture.step(0.05);
      if (state !== JSON.stringify({ ...saves.snapshot(), time: 0 }))
        throw Error('The game advanced during context loss');
      await new Promise((resolve) => setTimeout(resolve, 200));
      const restored = event('restored');
      control.restoreContext();
      await Promise.race([
        restored,
        new Promise((_, reject) => setTimeout(() => reject(Error('Restore timeout')), 90000)),
      ]);
      if (message.isConnected) throw Error('Recovery overlay stayed up');
    });
    const after = await page.evaluate(() => recoverSample());
    const stable = await page.evaluate(() => recoverSample());
    for (const [phase, { image, ...stats }] of Object.entries({ before, after, stable })) {
      await writeFile(output + '/' + place + '-' + phase + '.png', Buffer.from(image, 'base64'));
      console.log(place, phase, stats);
    }
    for (const shot of [before, after, stable]) {
      assert.equal(shot.error, 0);
      if (place === 'cabin')
        assert.ok(
          shot.mirror > 25 && Math.abs(shot.mirror - before.mirror) < 12,
          'Dresser reflection after recovery'
        );
      assert.ok(shot.intensity > 8 && shot.intensity < 245 && shot.edge > 1);
      assert.ok(Math.abs(before.intensity - shot.intensity) < 5, 'Exposure after context restore');
      assert.ok(
        shot.position.every((n, i) => Math.abs(n - before.position[i]) < 0.001),
        'Position after restore'
      );
    }
    assert.deepEqual(errors, []);
  }
  console.log('PASS WebGL context restoration');
} finally {
  await browser.close();
}
