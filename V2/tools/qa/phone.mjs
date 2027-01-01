// Exercise the packed game's real WebGL targets and real DOM controls
// through portrait expansion, a paused turn to short landscape and back.
// Injected safe-area numbers model an installed viewport. No game module
// is replaced. The fixed-step driver avoids relying on GPU throughput.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { openBrowser, phone, waitForGame } from './browser.mjs';

const env = process.env;
const webkit = env.BROWSER === 'webkit';
const output = env.OUT || 'tools/qa/out/phone';
const browser = await openBrowser();
const page = await browser.newPage({ ...phone, viewport: { width: 402, height: 812 } });
page.setDefaultTimeout(150000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (evt) => {
  const line = evt.text();
  if (line.startsWith('[preload]')) console.log(line);
  if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(line)) errors.push(line.slice(0, 400));
});
async function resize(width, height, t, b, side) {
  await page.setViewportSize({ width, height });
  await page.evaluate(
    ([top, bottom, side]) => {
      for (const [css, value] of Object.entries({ t: top, b: bottom, l: side, r: side }))
        document.documentElement.style.setProperty('--safe-' + css, value + 'px');
    },
    [t, b, side]
  );
  await page.waitForFunction(
    ([w, h]) => {
      const r = renderer.domElement.getBoundingClientRect();
      const c = fx.composer.readBuffer;
      return (
        Math.abs(r.left) <= 1 &&
        Math.abs(r.top) <= 1 &&
        Math.abs(r.right - w) <= 1 &&
        Math.abs(r.bottom - h) <= 1 &&
        c.width === renderer.domElement.width &&
        c.height === renderer.domElement.height &&
        Math.abs(camera.aspect - w / h) < 0.001 &&
        Math.abs(c.width / c.height - w / h) < 0.01 &&
        visualViewport.scale === 1 &&
        Math.abs(visualViewport.width - w) < 1 &&
        Math.abs(visualViewport.height - h) < 1
      );
    },
    [width, height]
  );
  const shape = await page.evaluate(() => {
    const el = renderer.domElement;
    return { width: el.width, height: el.height, aa: fx.aa, scroll: [scrollX, scrollY] };
  });
  assert.equal(shape.aa, 'fxaa');
  assert.ok(shape.width * shape.height <= 1050000);
  assert.deepEqual(shape.scroll, [0, 0]);
  console.log('PASS display', width, height, shape);
}
const render = async (dt = 1 / 60) => {
  const frame = await page.evaluate((dt) => {
    capture.step(dt);
    const gl = renderer.getContext();
    const sample = new Uint8Array(64 * 64 * 4);
    gl.readPixels(
      Math.floor(gl.drawingBufferWidth / 2) - 32,
      Math.floor(gl.drawingBufferHeight / 2) - 32,
      64,
      64,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      sample
    );
    let total = 0;
    for (let i = 0; i < sample.length; i += 4) total += sample[i] + sample[i + 1] + sample[i + 2];
    return {
      error: gl.getError(),
      brightness: total / (3 * 64 * 64),
      calls: renderer.info.render.calls,
      pos: player.feet.toArray(),
    };
  }, dt);
  assert.ok(
    frame.error === 0 && frame.brightness > 1 && frame.brightness < 254 && frame.calls > 10,
    JSON.stringify(frame)
  );
  return frame;
};
async function checkControls(t, b, s) {
  const { width, height } = page.viewportSize();
  const bounds = {};
  for (const id of ['stick', 'use', 'pause']) {
    const el = page.locator('#' + id);
    await el.waitFor({ state: 'visible' });
    const r = await el.boundingBox();
    assert.ok(
      r && r.x >= s - 1 && r.y >= t - 1 && r.x + r.width <= width - s + 1 && r.y + r.height <= height - b + 1,
      id + ' overlaps a safe inset ' + JSON.stringify(r)
    );
    const { x, y } = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    assert.equal(await el.evaluate((el, { x, y }) => el.contains(document.elementFromPoint(x, y)), { x, y }), true);
    bounds[id] = { x, y, width: r.width, height: r.height };
  }
  return bounds;
}
async function snap(name) {
  await page.screenshot({ path: join(output, name + '.png') });
}

try {
  await mkdir(output, { recursive: true });
  await page.goto(new URL('?dev&nosave&skip&t=.478', env.GAME_URL || 'http://127.0.0.1:4173/').href, {
    waitUntil: 'domcontentloaded',
  });
  await waitForGame(page);
  await resize(402, 812, 62, 34, 18);
  await page.locator('.begin').evaluate((button) => {
    button.addEventListener('click', () => queueMicrotask(() => capture.begin({ width: 0 })), { once: true });
  });
  await page.tap('.begin');
  await page.waitForFunction(() => document.querySelector('#veil').inert);
  await render();
  await checkControls(62, 34, 18);
  await resize(402, 874, 62, 34, 18);
  const before = await render();
  const vertical = await checkControls(62, 34, 18);
  await snap('playing-portrait');
  if (!webkit) {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type: 'touch' + type, touchPoints });
    const thumb = { x: vertical.stick.x, y: vertical.stick.y, id: 1 },
      use = { x: vertical.use.x, y: vertical.use.y, id: 2 };
    await touch('Start', thumb, use);
    await touch('Move', { ...thumb, y: thumb.y - vertical.stick.height * 0.48 }, use);
    await page.waitForFunction(
      () => capture.input.interactHeld && capture.input.axis().run && capture.input.axis().y > 0.8
    );
    const after = await render(0.05);
    await touch('End');
    await page.waitForFunction(() => !capture.input.interactHeld && !capture.input.stick && !capture.input.axis().y);
    const distance = Math.hypot(after.pos[0] - before.pos[0], after.pos[2] - before.pos[2]);
    assert.ok(distance > 0.001, 'Touch input should move the player');
    console.log('PASS simultaneous run and interact with real player displacement', distance);
    await cdp.detach();
  }
  await page.tap('#pause');
  await page.waitForFunction(() => ctx.settings.open);
  await resize(708, 320, 8, 20, 42);
  await render();
  await page.locator('#settings>.ui-card').waitFor({ state: 'visible' });
  await snap('rotated-menu');
  await page.getByText('Resume', { exact: true }).tap();
  await page.waitForFunction(() => !ctx.settings.open);
  await render();
  await checkControls(8, 20, 42);
  await snap('playing-landscape');
  await page.tap('#stick');
  await page.tap('#use');
  await resize(402, 874, 62, 34, 18);
  await render();
  await checkControls(62, 34, 18);
  assert.ok(await page.evaluate(() => !capture.input.interactHeld && !capture.input.axis().y && !capture.input.stick));
  assert.deepEqual(errors, []);
  console.log('PASS real WebGL buffers, safe edges, hit targets, pause, resume, return to portrait and touch release');
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
