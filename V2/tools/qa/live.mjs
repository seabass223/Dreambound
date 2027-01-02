// Real-time profiler companion to the accelerated route and transit tests.
// Jump to each setup, then use the current game loop, physics, door timers
// and adaptive settings. Report first-use stalls separately from steady pans.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser, waitForGame, beginGame, phone } from './browser.mjs';
import { readings } from './device/readings.js';
import { summarizeLive } from './liveSummary.mjs';
import { profileMemory } from './resources.js';
import { storageKey } from '../../src/core/storage.js';

const out = process.env.OUT || 'tools/qa/out/live';
await mkdir(out, { recursive: true });
const browser = await openBrowser();
try {
  const mobile = process.env.MOBILE === '1';
  const viewport = {
    width: +(process.env.WIDTH || (mobile ? phone.viewport.width : 1920)),
    height: +(process.env.HEIGHT || (mobile ? phone.viewport.height : 1080)),
  };
  const page = await browser.newPage(mobile ? { ...phone, viewport } : { viewport });
  if (process.env.MEMORY === '1') await page.addInitScript(profileMemory);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', e => {
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(e.text()))
      errors.push(e.text().slice(0, 300));
    if (e.text().startsWith('[preload]')) console.log(e.text());
  });
  const url = new URL('?dev&nosave&skip&t=.478&speed=0', process.env.GAME_URL || 'http://127.0.0.1:4173/');
  await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ profiler: true })),
    storageKey('dreambound.settings.v1', url.pathname));
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await waitForGame(page);
  await beginGame(page, mobile, false, process.env.NO_WEB_AUDIO === '1');
  await page.locator('#profiler.on').waitFor();
  const { phases, ...data } = await page.evaluate(async () => {
    const frame = () => new Promise(requestAnimationFrame);
    const canvas = renderer.domElement;
    const gl = renderer.getContext();
    const gpu = document.querySelector('#profiler [data-k="gpu"]');
    const counter = document.querySelector('#profiler [data-k="frame"]');
    // Keep one unbroken clock through door closures and openings. Sending
    // samples to Node mid-test could hide the first frame after a change.
    const phases = [];
    let lastCounter, last = await frame();
    async function phase(name, done, start = () => {}, move = () => {}) {
      window.hitchLabel = name;
      const samples = [], timers = [];
      const first = last;
      start();
      do {
        const now = await frame();
        if (now <= last) continue;
        const { calls, triangles } = renderer.info.render;
        samples.push({
          intervalMs: +(now - last).toFixed(3), calls, triangles,
          width: canvas.width, height: canvas.height, economical: fx.economical,
          field: +ctx.lod.field.toFixed(3),
        });
        // The HUD reports a rolling GPU average four times a second.
        // Read each update only once and keep unavailable times missing.
        if (counter.textContent !== lastCounter) {
          lastCounter = counter.textContent;
          timers.push(parseFloat(gpu.textContent));
        }
        last = now;
        if (now - first > 60000 || gl.isContextLost() || ctx.settings.open || document.hidden)
          throw Error(name + ' interrupted');
        move(now - first);
      } while (!done(last - first));
      phases.push({ name, samples, timers, bytes: window.resourceBytes?.() });
    }
    async function pan(name, x, y, z, a, b, c) {
      await phase(name + '-cut', t => t > 1500, () => {
        player.zone = y < -1500 ? 'tunnel' : 'surface';
        player.place(x, y, z);
        player.updateCamera(0);
        lookAtPt(a, b, c);
        fx.temporal.reset();
      });
      const yaw = player.yaw;
      await phase(name, t => t > 5200, undefined, t => {
        player.yaw = yaw + 0.59 * Math.sin(t * Math.PI / 2600);
      });
    }
    async function ride(id, from, to) {
      const el = ctx.elevators.find(e => e.id === id), a = el.ends[from], b = el.ends[to];
      if (el.at !== from || el.busy) throw Error('Wrong stop for ' + id);
      const name = [id, from, to].join('-');
      await phase(name + '-board', t => t >= 2000 && a.open === 1, () => {
        const p = a.root.localToWorld(new THREE.Vector3(0.12, 0.05, -1.22));
        player.zone = a.def.zone;
        player.place(p.x, p.y, p.z, a.root.rotation.y + Math.PI);
        player.pitch = -0.11;
        el.call(from);
      });
      const down = from === 'top' || to === 'lounge';
      await phase(name + '-close', () => ctx.riding, () => down ? el.downPress(from) : el.press(from, 'top'));
      if (down) el.downRelease(from);
      await phase(name + '-ride', () => !ctx.riding);
      await phase(name + '-open', () => b.open === 1 && !el.busy);
      if (el.at !== to || player.zone !== b.def.zone) throw Error('Failed landing ' + name);
    }
    await pan('mirror', 5.43, .67, 2.77, 3.69, 2.18, 3.41);
    await pan('trees', 23, .6, 23, 0, 2, 0);
    const start = player.feet.clone();
    await phase('walk', t => t >= 3400, () => ctx.input.keys.add('KeyW'));
    ctx.input.keys.delete('KeyW');
    const walked = start.distanceTo(player.feet);
    if (walked < 1) throw Error('The player did not move on the trail');
    ctx.state.switches.fill(true);
    for (const key of Object.keys(ctx.power)) ctx.power[key] = true;
    await ride('dome', 'top', 'bottom');
    await pan('generator', 1.58, -2403, 7.24, -1.3, -2401, 13.5);
    await ride('mountain', 'bottom', 'top');
    await pan('summit', 295, 51, 262, 285, 44, 245);
    await ride('mountain', 'top', 'bottom');
    await ride('tower', 'bottom', 'lounge');
    await ride('study', 'bottom', 'top');
    await ride('study', 'top', 'bottom');
    await ride('tower', 'lounge', 'bottom');
    await ride('tower', 'bottom', 'top');
    await pan('tower', 105, 10, -319, 95, 15, -335);
    await ride('tower', 'top', 'bottom');
    await ride('rocks', 'bottom', 'top');
    await pan('creek', -292, 6.7, 170, -306, 6, 173);
    await ride('rocks', 'top', 'bottom');
    await ride('dome', 'bottom', 'top');
    return {
      phases, walked, ready: preloadStats, report: hitchReport(),
      parallel: !!gl.getExtension('KHR_parallel_shader_compile'),
      webAudio: !!audio.ctx, error: gl.getError(),
    };
  });
  const results = {};
  for (const { name, samples, timers, bytes } of phases) {
    const stats = readings(samples);
    const gpu = timers.filter(Number.isFinite);
    const field = samples.map(s => s.field);
    const gpuMs = gpu.length ? +(gpu.reduce((a, b) => a + b, 0) / gpu.length).toFixed(2) : null;
    results[name] = { ...stats, gpuMs, field: [Math.min(...field), Math.max(...field)], bytes, samples };
    console.log(name, stats.intervals, stats.fps, stats.p95Ms, stats.slowestMs, stats.meanDraws, stats.minBuffer, gpuMs);
  }
  const overall = readings(phases.flatMap(p => p.samples));
  const profile = { browser: browser.version(), viewport, mobile, overall, results, ...data };
  await writeFile(out + '/profile.json', JSON.stringify(profile));
  if (process.env.EXPECTED_RELEASE) assert.equal(data.ready.release, process.env.EXPECTED_RELEASE);
  if (process.env.MEMORY === '1') {
    for (const { bytes } of phases) {
      assert.ok(bytes.tex > 0 && bytes.buffers > 0 && bytes.samples >= 0);
      assert.ok(bytes.peak >= bytes.tex + bytes.buffers + bytes.samples);
    }
    console.log('WebGL bytes after return', phases.at(-1).bytes);
  }
  assert.equal(data.error, 0);
  assert.equal(Object.keys(results).filter(key => key.endsWith('-ride')).length, 12);
  assert.deepEqual(errors, []);
  console.log('Movement and lifts', summarizeLive(profile).inMotion);
  console.log('PASS live profiler, trail walk, twelve rides and six camera pans', overall);
} finally {
  await browser.close();
}
