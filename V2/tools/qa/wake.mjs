// Separate title preload, the black screen after Begin and the visible
// wake-up. Keep the actual audio gesture, blink, head turn and first step.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser, phone, waitForGame, beginGame } from './browser.mjs';
import { readings } from './device/readings.js';

const mobile = process.env.MOBILE === '1';
const out = process.env.OUT || 'tools/qa/out/wake';
const root = process.env.GAME_URL || 'http://127.0.0.1:4173/';
const browser = await openBrowser();
try {
  const page = await browser.newPage(mobile ? phone : { viewport: { width: 1920, height: 1080 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
      errors.push(m.text().slice(0, 280));
  });
  await page.goto(new URL('?dev&nosave&t=.478&speed=0', root).href, { waitUntil: 'domcontentloaded' });
  await waitForGame(page);
  await page.evaluate(() => {
    window.wakeResult = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Wake-up timed out')), 180000);
      document.querySelector('.begin').addEventListener('click', () => {
        const start = performance.now(), samples = [];
        let sawIntro = false, last, clearAt, walkAt;
        function frame(t) {
          if (document.hidden || renderer.getContext().isContextLost()) return reject(Error('Interrupted'));
          if (player.mode === 'intro') sawIntro = true;
          if (sawIntro && fx.fade < 0.97) clearAt ??= t - start;
          if (sawIntro && player.mode === 'walk' && player.canMove) walkAt ??= t - start;
          if (t > last) {
            const { width, height } = renderer.domElement;
            const { calls, triangles } = renderer.info.render;
            samples.push({
              intervalMs: +(t - last).toFixed(3), at: +(t - start).toFixed(2),
              visible: clearAt != null, width, height, calls, triangles, economical: fx.economical,
            });
          }
          last = t;
          if (walkAt == null || t - start < walkAt + 1500) return requestAnimationFrame(frame);
          clearTimeout(timeout);
          resolve({
            ready: preloadStats, clearMs: Math.round(clearAt), walkMs: Math.round(walkAt),
            aa: fx.aa, error: renderer.getContext().getError(), samples,
          });
        }
        requestAnimationFrame(frame);
      }, { once: true });
    });
  });
  await beginGame(page, mobile, false);
  const { samples, ...info } = await page.evaluate(() => window.wakeResult);
  const all = readings(samples), visible = readings(samples.filter((s) => s.visible));
  await mkdir(out, { recursive: true });
  await writeFile(out + '/wake.json', JSON.stringify({ browser: browser.version(), mobile, ...info, all, visible, samples }));
  assert.deepEqual(errors, []);
  assert.equal(info.error, 0);
  assert(info.clearMs > 0 && info.clearMs < info.walkMs && visible.intervals > 0);
  console.log('PASS wake-up to player control', info, { all, visible });
} finally {
  await browser.close();
}
