import assert from 'node:assert/strict';
import { openBrowser, waitForGame, phone } from './browser.mjs';
import { storageKey } from '../../src/core/storage.js';
const browser = await openBrowser();
const url = new URL('?dev&skip&nosave&t=.478&speed=0', process.env.GAME_URL || 'http://localhost:5173/');
const key = storageKey('dreambound.settings.v1', url.pathname);
const mobile = process.env.MOBILE === '1';
const size = { width: 736, height: 414 };
const page = await browser.newPage({ ...(mobile ? phone : {}), viewport: size, deviceScaleFactor: 1 });
const errors = [];
page.setDefaultTimeout(240000);
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
    errors.push(m.text().slice(0, 1200));
});
const choice = page.getByRole('switch', { name: 'Prioritize frame rate' });
const start = async (init) => {
  if (init)
    await page.addInitScript((key) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ aa: 'taa', atmosphere: true }));
    }, key);
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  await page.evaluate(() => {
    capture.begin({ width: 0 });
    ctx.settings.openPage('graphics');
  });
  await choice.waitFor({ timeout: 60000 });
};
const read = async (on) => {
  const result = await page.evaluate((key) => {
    // Compare the same camera after every resize has settled. The
    // first frame after navigation also constructs a full shadow map.
    capture.step(1 / 60);
    ctx.lod.update(false, 0);
    const shadow = lighting.sun.shadow;
    const auto = shadow.autoUpdate;
    shadow.autoUpdate = false;
    renderer.info.reset();
    try {
      fx.render(0);
    } finally {
      shadow.autoUpdate = auto;
    }
    const { width, height } = renderer.domElement;
    const { aa, frameFirst, atmosphere } = JSON.parse(localStorage[key]);
    return {
      width,
      height,
      aa,
      frameFirst,
      atmosphere,
      rt: fx.aa,
      economical: fx.economical,
      applied: fx.activeAA,
      range: ctx.lod.fieldTarget,
      draws: renderer.info.render.calls,
      tris: renderer.info.render.triangles,
    };
  }, key);
  console.log(JSON.stringify(result));
  const size = page.viewportSize(),
    scale = on ? 0.8 : 1;
  assert.equal(await choice.getAttribute('aria-checked'), String(on));
  assert.equal(result.frameFirst, on);
  assert.equal(result.economical, on);
  assert.equal(result.width, Math.floor(size.width * scale));
  assert.equal(result.height, Math.floor(size.height * scale));
  assert.equal(result.aa, 'taa');
  assert.ok(result.atmosphere);
  assert.equal(result.applied, on ? 'FXAA' : 'TAA');
  assert.ok(Math.abs(result.range - (on ? 1.38 : 1)) < 1e-4);
  return result;
};
try {
  for (const reload of [false, true]) {
    await start(!reload);
    const a = await read(reload);
    if (mobile) await choice.tap();
    else await choice.click();
    const b = await read(!reload);
    assert.ok(reload ? a.draws < b.draws : a.draws > b.draws);
    if (!reload) {
      await page.setViewportSize({ width: 414, height: 736 });
      await page.waitForFunction(() => renderer.domElement.width === 331);
      await read(true);
      await page.setViewportSize(size);
    }
  }
  assert.deepEqual(errors, []);
  console.log('PASS profile, orientation, reload, TAA and foliage restoration');
} finally {
  if (errors.length) console.log(errors);
  await browser.close();
}
