// Ordinary launch, with no dev hooks, URL switches or mocked services.
// For end-to-end puzzle coverage see run.mjs and expedition.js.
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { openBrowser, phone } from './browser.mjs';

const browser = await openBrowser();
const mobile = process.env.MOBILE === '1';
const page = await browser.newPage(
  mobile ? { ...phone, deviceScaleFactor: 1 } : { viewport: { width: 1152, height: 648 } }
);
const origin = process.env.GAME_URL || 'http://127.0.0.1:4173/';
const output = process.env.OUT || 'tools/qa/out/startup';
const errors = [];
const problems = [];
const tick = Date.now();
page.on('pageerror', (e) => {
  errors.push(e.message);
  console.error(e.message);
});
page.on('requestfailed', (r) => problems.push(r.url() + ' ' + r.failure()?.errorText));
page.on('response', (r) => {
  if (r.status() >= 400) problems.push(r.status() + ' ' + r.url());
});
page.on('console', (m) => {
  const text = m.text();
  if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(text))
    errors.push(text.slice(0, 450));
  if (m.type() === 'error') console.warn(text.slice(0, 280));
});
page.setDefaultTimeout(90000);
try {
  await mkdir(output, { recursive: true });
  const start = await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 180000 });
  assert.equal(start.status(), 200);
  console.log('Launch shell', Date.now() - tick, 'ms');
  await page.waitForFunction(() => document.querySelector('#veil.ready, #veil.failed'), null, { timeout: 600000 });
  console.log('Ready after', Date.now() - tick, 'ms');
  const info = await page.evaluate(() => {
    const el = document.querySelector('#app canvas');
    const gl = el?.getContext('webgl2');
    const rasterizer = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      fatal: document.querySelector('#veil.failed [role="alert"]')?.textContent,
      dev: !!window.capture || !!window.ctx,
      width: el?.width,
      height: el?.height,
      webgl: !!gl,
      device: rasterizer && gl.getParameter(rasterizer.UNMASKED_RENDERER_WEBGL),
      error: gl?.getError(),
      service: !!navigator.serviceWorker,
      install: document.querySelector('#install').textContent,
      title: document.querySelector('.begin').textContent,
      loaded: [...performance.getEntriesByType('resource')].length,
    };
  });
  console.log(info, problems.slice(0, 10));
  assert.ok(!info.fatal && !info.dev && info.webgl && info.error === 0);
  assert.ok(info.width > 320 && info.height > 200);
  assert.equal(info.title, 'Begin dream');
  if (process.env.OFFLINE === '1') {
    await page.waitForFunction(
      () => document.getElementById('install').textContent.includes('Offline ready'),
      null,
      { timeout: 180000 }
    );
    console.log('Ready for offline play after', Date.now() - tick, 'ms');
  }
  await page.screenshot({ path: output + '/title.png' });
  if (mobile) await page.tap('.begin');
  else await page.click('.begin');
  await page.waitForFunction(() => document.getElementById('veil').inert);
  assert.ok(
    await page.evaluate(() => !!document.querySelector('#app canvas') && !document.querySelector('#veil.failed'))
  );
  assert.deepEqual(problems, []);
  assert.deepEqual(errors, []);
  console.log('PASS non-dev launch and Begin dream', Date.now() - tick, 'ms');
} finally {
  await browser.close();
}
