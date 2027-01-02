// Continue into a cold browser at an outdoor save. The position fixtures
// isolate first-turn stalls. run.mjs tests a full player-created save.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser, waitForGame, beginGame, phone } from './browser.mjs';
import { readings } from './device/readings.js';
import { storageKey } from '../../src/core/storage.js';

const mobile = process.env.MOBILE === '1';
const out = process.env.OUT || 'tools/qa/out/resume-views';
const url = new URL('?dev&speed=0', process.env.GAME_URL || 'http://127.0.0.1:4173/');
const key = storageKey('dreambound.save.v1', url.pathname);
const locations = {
  river: [-290.85, 6.92, 169.35, -306, 6.24, 173],
  forest: [23, 0.6, 23, 0, 2, 0],
  summit: [298, 50.5, 260, 285, 44, 245],
};

await mkdir(out, { recursive: true });
for (const [name, pose] of Object.entries(locations)) {
  // Use a new browser process to avoid sharing the previous shader cache.
  const browser = await openBrowser();
  try {
    const page = await browser.newPage(mobile ? phone : { viewport: { width: 1920, height: 1080 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
        errors.push(m.text().slice(0, 300));
    });
    const [x, y, z, a, b, c] = pose;
    const yaw = Math.atan2(x - a, z - c);
    const pitch = Math.atan2(b - y - 1.6, Math.hypot(a - x, c - z));
    const save = JSON.stringify({
      v: 1, time: Date.now(), player: { x, y, z, yaw, pitch, zone: 'surface' }, clock: { phase: 0.478 },
    });
    await page.addInitScript(({ key, save }) => localStorage.setItem(key, save), { key, save });
    await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    await waitForGame(page);
    assert.equal(await page.locator('.begin').textContent(), 'Continue');
    const start = await page.evaluate(() => player.feet.toArray());
    assert(Math.hypot(start[0] - x, start[1] - y, start[2] - z) < 0.1, name + ' save position');
    await beginGame(page, mobile, false);
    const { samples, ...data } = await page.evaluate(async () => {
      const frame = () => new Promise(requestAnimationFrame);
      const samples = [], centre = player.yaw, start = await frame();
      let last = start;
      try {
        while (last - start < 10800) {
          const t = await frame();
          if (t <= last) continue;
          if (document.hidden || ctx.settings.open || renderer.getContext().isContextLost())
            throw Error('Interrupted');
          const { calls, triangles } = renderer.info.render;
          const { width, height } = renderer.domElement;
          const elapsed = t - start;
          samples.push({
            at: +elapsed.toFixed(2), intervalMs: +(t - last).toFixed(3), width, height, calls, triangles,
            fade: fx.fade, canMove: player.canMove, field: ctx.lod.field, economical: fx.economical,
          });
          // Look over each shoulder and let the actual movement and
          // collision code handle the forward walk on uneven ground.
          if (elapsed >= 2400 && elapsed < 8300)
            player.yaw = centre + 2.8 * Math.sin(2 * Math.PI * (elapsed - 2400) / 5900);
          if (elapsed >= 8300) ctx.input.keys.add('KeyW');
          last = t;
        }
      } finally {
        ctx.input.keys.delete('KeyW');
      }
      return {
        samples, ready: preloadStats, feet: player.feet.toArray(), report: hitchReport(),
        error: renderer.getContext().getError(),
      };
    });
    const overall = readings(samples);
    const visible = readings(samples.filter((s) => s.fade < 0.97));
    const free = readings(samples.filter((s) => s.canMove));
    await writeFile(out + '/' + name + '.json', JSON.stringify({
      browser: browser.version(), mobile, name, start, ...data, overall, visible, free, samples,
    }));
    assert.equal(data.error, 0);
    assert.deepEqual(errors, []);
    assert(Math.hypot(data.feet[0] - x, data.feet[2] - z) > 1, name + ' forward movement');
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), key), save);
    console.log('PASS', name, 'ready', data.ready.readyAt, 'ms, worst visible', visible.slowestMs,
      'ms, in control', free.slowestMs, 'ms, p95', free.p95Ms, 'ms');
  } finally {
    await browser.close();
  }
}
