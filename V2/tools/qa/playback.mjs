// Test the game's own playback coordinator against a real browser
// AudioContext. The page and WebGL events are injected into a small page.
// No synthetic context state is used and no audible signal is required.
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { openBrowser, phone } from './browser.mjs';
const moduleText = await readFile(new URL('../../src/audio/playback.js', import.meta.url), 'utf8');
const browser = await openBrowser();
const desktop = process.env.BROWSER === 'firefox' || process.env.MOBILE === '0';
const page = await browser.newPage(desktop ? { viewport: { width: 920, height: 540 } } : phone);
const press = (selector) => (desktop ? page.click(selector) : page.tap(selector));
page.setDefaultTimeout(90000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  await page.setContent(
    '<meta name=viewport content="width=device-width,initial-scale=1"><main><button id=activate>Begin</button><canvas width=20 height=20></canvas></main>'
  );
  await page.evaluate(async (code) => {
    const uri = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    const { startPlayback } = await import(uri);
    URL.revokeObjectURL(uri);
    window.starts = 0;
    const engine = {
      unlock() {
        this.unlocked = new AudioContext();
        window.ac = this.unlocked;
      },
      start() {
        this.ctx = this.unlocked;
        starts++;
      },
    };
    window.canvas = document.querySelector('canvas');
    window.finishSound = () => engine.finishPlayback();
    document.querySelector('#activate').onclick = () => startPlayback(engine, document.querySelector('main'), canvas);
  }, moduleText);
  await press('#activate');
  const running = async () => {
    await page.waitForFunction(
      () =>
        ac.state === 'running' &&
        ac.currentTime > 0 &&
        starts === 1 &&
        document.querySelector('#sound-permission').hidden
    );
  };
  await running();
  const check = async (source, off, on) => {
    const event = (name) =>
      page.evaluate(
        ([source, name]) => {
          (source === 'page' ? window : canvas).dispatchEvent(new Event(name));
        },
        [source, name]
      );
    await event(off);
    await page.waitForFunction(() => ac.state === 'suspended' && document.querySelector('#sound-permission').hidden);
    await event(on);
    await running();
    console.log('PASS', source, 'suspend, resume and single start');
  };
  await check('page', 'pagehide', 'pageshow');
  await check('canvas', 'webglcontextlost', 'webglcontextrestored');
  await page.evaluate(async () => {
    window.dispatchEvent(new Event('pagehide'));
    canvas.dispatchEvent(new Event('webglcontextlost'));
    window.dispatchEvent(new Event('pageshow'));
  });
  await page.waitForFunction(() => ac.state === 'suspended');
  await page.evaluate(() => canvas.dispatchEvent(new Event('webglcontextrestored')));
  await running();
  console.log('PASS combined backgrounding and context recovery');
  await page.evaluate(() => ac.suspend());
  await page.locator('#sound-permission').waitFor({ state: 'visible' });
  await press('#sound-permission');
  await running();
  console.log('PASS external suspension and user-visible control to resume');
  for (const [host, off, on, repeats] of [
    ['page', 'pagehide', 'pageshow', 1],
    ['page', 'pagehide', 'pageshow', 5],
    ['canvas', 'webglcontextlost', 'webglcontextrestored', 3],
  ]) {
    const result = await page.evaluate(
      async ([name, off, on, count]) => {
        const target = name === 'page' ? window : canvas;
        const initial = ac.currentTime;
        for (let i = 0; i < count; i++) {
          target.dispatchEvent(new Event(off));
          target.dispatchEvent(new Event(on));
        }
        await new Promise((r) => setTimeout(r, 600));
        return {
          state: ac.state,
          prompt: !document.querySelector('#sound-permission').hidden,
          starts,
          advancing: ac.currentTime > initial,
        };
      },
      [host, off, on, repeats]
    );
    console.log('Rapid return', host, repeats, result);
    assert.deepEqual(result, { state: 'running', prompt: false, starts: 1, advancing: true });
  }
  await page.evaluate(() => finishSound());
  await page.waitForFunction(() => ac.state === 'suspended');
  await page.evaluate(() => {
    window.dispatchEvent(new Event('pageshow'));
    canvas.dispatchEvent(new Event('webglcontextrestored'));
  });
  await press('canvas');
  assert.ok(
    await page.evaluate(
      () => ac.state === 'suspended' && document.querySelector('#sound-permission').hidden && starts === 1
    )
  );
  console.log('PASS credits stay silent on tab return, graphics recovery and input');
  await page.evaluate(() => ac.close());
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
