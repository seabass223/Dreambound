// A development-only CPU profile. A trace file may include local paths.
// The warm CPU series uses real visibility and movement but skips drawing.
// Interrupted browsers, recording tools and other jobs affect these times.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { waitForGame, openBrowser, phone } from './browser.mjs';
const { env } = process,
  out = env.OUT || 'tools/qa/out/profile';
const mobile = env.MOBILE === '1';
const width = Number(env.WIDTH || 854),
  height = Number(env.HEIGHT || 480);
const browser = await openBrowser();
try {
  const page = await browser.newPage({
    ...(mobile ? phone : {}),
    viewport: { width, height },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    const x = m.text();
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(x)) errors.push(x.slice(0, 400));
    if (x.startsWith('[preload]')) console.log(x);
  });
  const cdp = await page.context().newCDPSession(page);
  await mkdir(out, { recursive: true });
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
  async function record(label, action) {
    await cdp.send('Profiler.start');
    const result = await action();
    const { profile } = await cdp.send('Profiler.stop');
    await writeFile(out + '/' + label + '.cpuprofile', JSON.stringify(profile));
    const by = new Map(),
      totals = new Map(),
      names = [];
    for (const { id, hitCount, callFrame: f } of profile.nodes) {
      const key = f.url.split('/').at(-1).split('?')[0] + ':' + (f.lineNumber + 1) + ' ' + f.functionName;
      names[id] = key;
      by.set(key, (by.get(key) || 0) + (hitCount || 0));
    }
    for (let i = 0; i < profile.samples.length; i++) {
      const k = names[profile.samples[i]];
      totals.set(k, (totals.get(k) || 0) + profile.timeDeltas[i] / 1000);
    }
    console.log(label, 'samples', profile.samples.length, 'seconds', (profile.endTime - profile.startTime) * 1e-6);
    const top = Array.from(by.keys(), (k) => [by.get(k), Math.round(totals.get(k) || 0), k])
      .sort((a, b) => b[0] - a[0])
      .slice(0, 35);
    for (const entry of top) console.log(...entry);
    return result;
  }
  const url = new URL('?dev&skip&nosave&t=.478&speed=0', env.GAME_URL || 'http://localhost:5173/');
  const boot = await record('boot', async () => {
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await waitForGame(page);
    return await page.evaluate(() => {
      capture.begin({ width: 0 });
      return preloadStats;
    });
  });
  console.log('opening', boot.opening);
  const warm = await record(
    'steps',
    async () =>
      await page.evaluate(
        (frames) => {
          const original = fx.render;
          fx.render = () => {};
          const initial = player.update;
          const start = camera.position.clone();
          player.update = () => player.updateCamera(0);
          const positions = [
            ['bed', start.x, start.y - 1.63, start.z, 0, 1.92, 2],
            ['trail', 23, 0.6, 23, 0, 2, 0],
            ['hub', 0, -2403, 2, 0, -2400, -11],
            ['valley', -281, 8, 162, -300, 9, 175],
            ['observatory', 286, 40.3, 245, 284, 42, 248],
            ['garden', -1, 0.35, 12, 0, 2, 0],
            ['signal', 105, 10, -319, 95, 15, -335],
            ['headland', -337.96, -9.72, 279.95, -342.86, -9.6, 293.48],
          ];
          const measurements = [];
          for (const [name, x, y, z, a, b, c] of positions) {
            player.zone = y < -2000 ? 'tunnel' : 'surface';
            player.place(x, y, z, 0);
            player.updateCamera(0);
            lookAtPt(a, b, c);
            capture.step(1 / 60);
            const times = [];
            const phase = Math.atan2(a - x, c - z);
            for (let i = 0; i < frames; i++) {
              const swing = i * 0.012 + phase;
              player.place(x + 1.9 * Math.sin(0.03 * i), y, z + 1.2 * Math.cos(0.03 * i), 0);
              player.updateCamera(0);
              lookAtPt(x + 4 * Math.sin(swing), b, z + 4 * Math.cos(swing));
              const t = performance.now();
              capture.step(1 / 60);
              times.push(performance.now() - t);
            }
            times.sort((a, b) => a - b);
            measurements.push({
              name,
              frames,
              median: times[Math.floor(frames * 0.5)],
              p95: times[Math.floor(frames * 0.95)],
              total: times.reduce((a, b) => a + b, 0),
            });
          }
          fx.render = original;
          player.update = initial;
          return measurements;
        },
        Number(env.FRAMES || 540)
      )
  );
  console.log(warm);
  await cdp.send('Profiler.disable');
  await writeFile(out + '/summary.json', JSON.stringify({ boot, warm, errors }, null, 2));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
