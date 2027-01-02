// Run alongside npm run dev, or point GAME_URL at a served production build.
// Set OFFLINE=1 for a disconnected cold start of the compressed release.
// OFFLINE_DIR=dist-release also shuts the server before the second visit.
// WALK=1 for the full continuous, input-driven route (no save replay).
// CONTACTS=1 WALK=1 for actual Chromium touch contacts throughout.
// Combine with PACED=1 to render three 60 Hz steps per control decision.
// Contact dispatch time is included. Keep these runs out of FPS tables.
// FRAMES=lift,lounge,terminal,storm optionally renders QA screenshots.
// SIM_HZ=60 WALK=1 runs three game updates per navigation decision and
// measures simulation time only. Keep screenshots and GPU measurements off.
// PACED=1 WALK=1 renders each 1/60 s step on its own animation callback.
// PACED=live WALK=1 leaves the game clock and adaptive rendering running.
// EARLIER_V2=1 with EXPECTED_RELEASE compares an older online V2 build
// which used arrow keys and Q on the touch workbook.
import { beginGame, waitForGame, openBrowser, phone } from './browser.mjs';
import { storageKey } from '../../src/core/storage.js';
import { profileMemory } from './resources.js';
import { timeSteps } from './stepTiming.js';
import { paceWalk, savePacing } from './paceWalk.mjs';
import { driveTouch } from './touchWalk.mjs';
import { expedition } from './expedition.js';
import { journey } from './journey.js';
import { mkdir } from 'node:fs/promises';
import { decoded, cues } from './cues.mjs';
import assert from 'node:assert/strict';

const walk = process.env.WALK === '1' || process.argv.includes('--walk');
// Playwright WebKit on Windows can lack the entire Web Audio API.
// Test the game's silent fallback explicitly, never mask a blocked context.
const noWebAudio = process.env.NO_WEB_AUDIO === '1';
if (noWebAudio) assert.ok(walk, 'NO_WEB_AUDIO requires a full walk');
const contacts = process.env.CONTACTS === '1';
const live = process.env.PACED === 'live';
const earlier = process.env.EARLIER_V2 === '1';
if (earlier) assert.ok(live && process.env.EXPECTED_RELEASE && !process.env.OFFLINE && !process.env.OFFLINE_DIR,
  'EARLIER_V2 requires a live online walk with an explicit baseline release');
const paced = live || process.env.PACED === '1';
if (paced)
  assert.ok(walk && !(live && contacts) && !process.env.SIM_HZ && !process.env.FRAMES && !process.env.MEMORY,
    'Use PACED with a full walk, no capture or memory probes, and fixed steps for CONTACTS');
if (contacts)
  assert.ok(
    walk &&
      process.env.MOBILE !== '0' &&
      !process.env.SIM_HZ &&
      (!process.env.BROWSER || process.env.BROWSER === 'chromium'),
    'Use CONTACTS with the Chromium mobile walk'
  );
assert.ok(!(walk && process.env.RESUME), 'WALK needs a fresh start');
const hz = Number(process.env.SIM_HZ || 0);
if (process.env.SIM_HZ) {
  assert.ok(walk && !process.env.FRAMES && !process.env.MEMORY, 'Use SIM_HZ with WALK and no FRAMES or MEMORY');
  assert.ok(Number.isInteger(hz / 20) && hz >= 20 && hz <= 240, 'Use multiples of 20 Hz between 20 and 240');
}
const browser = await openBrowser();
const mobile = process.env.MOBILE !== '0';
const viewport = paced ? { width: 1920, height: 1080 } : { width: 1120, height: 630 };
const context = await browser.newContext(mobile ? phone : { viewport });
let origin = process.env.GAME_URL || 'http://localhost:5173/';
const resume = !!process.env.RESUME;
const problems = [];
const frames = (process.env.FRAMES || '').split(',').filter(Boolean);
const out = process.env.OUT || 'tools/qa/out';
if (frames.length) await mkdir(out, { recursive: true });
const open = async () => {
  const page = await context.newPage();
  if (process.env.INSTALL_TRACE === '1') {
    // Firefox represents an Error passed to console.warn as JSHandle@object.
    // Include its name and message in the trace while the page is still open.
    await page.addInitScript(() => {
      const warn = console.warn.bind(console);
      console.warn = (...args) => {
        if (args[0] === 'Offline copy unavailable') {
          const err = args[1];
          console.log('INSTALL failed', err?.name, err?.message, err?.stack?.slice(0, 420));
        }
        warn(...args);
      };
    });
  }
  page.on('console', (m) => {
    const line = m.text();
    if (/PASS|^PACED |^VRAM|^AUDIO |\[preload\]|^START |^INSTALL |Offline copy unavailable/.test(line)) console.log(line);
    if (/WebGL.*(ERROR|INVALID)|Shader Error|GL_INVALID|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(line))
      problems.push(line.slice(0, 260));
  });
  page.on('pageerror', (e) => problems.push(e.stack?.slice(0, 500) || e.message));
  page.on('requestfailed', (req) => {
    if (process.env.INSTALL_TRACE === '1') console.log('REQUEST failed', req.url(), req.failure()?.errorText);
    if (!req.url().endsWith('release.json')) problems.push(req.url() + ' ' + req.failure()?.errorText);
  });
  page.on('crash', () => console.error('Browser tab crashed'));
  if (process.env.MEMORY) await page.addInitScript(profileMemory);
  await page.addInitScript((frames) => {
    window.surveyFrames = frames;
  }, frames);
  await page.exposeFunction('survey', async (name, stats) => {
    console.log(name, stats);
    // Fixed-step movement can finish the intro before the CSS fade.
    if (name === 'bedroom') await page.locator('#veil').waitFor({ state: 'hidden' });
    await page.screenshot({ path: out + '/' + name + '.png', timeout: 180000 });
  });
  if (walk && mobile && !earlier)
    await page.exposeFunction('surveyCell', (address) =>
      page.locator('#keypad.sheet [data-cell="' + address + '"]').tap({ timeout: 30000 }));
  if (walk)
    await page.exposeFunction('surveyTerminal', async (line) => {
      if (mobile) {
        if (line == null) return page.locator('.term-exit.on').tap({ timeout: 30000 });
        const tap = (key) => page.locator('#keypad button[aria-label="' + key + '"]').tap({ timeout: 30000 });
        for (const char of Array.isArray(line) ? line : [...line, 'Enter']) {
          const upper = /^[A-Z]$/.test(char);
          if (upper) await tap('Shift');
          await tap(char === ' ' ? 'Space' : upper ? char.toLowerCase() : char);
          if (upper) await tap('Shift');
        }
      } else {
        if (typeof line === 'string') {
          await page.bringToFront();
          await page.locator('.term-exit.on').waitFor({ state: 'visible', timeout: 30000 });
        }
        if (line == null) return page.keyboard.press('Escape');
        if (Array.isArray(line)) {
          for (const key of line) await page.keyboard.press(key);
          return;
        }
        await page.keyboard.type(line);
        await page.keyboard.press('Enter');
      }
    });
  await page.goto(new URL(resume ? '?dev' : '?dev&nosave', origin).href, {
    waitUntil: 'domcontentloaded',
    timeout: 150000,
  });
  if (process.env.INSTALL_TRACE === '1') {
    await page.evaluate(() => {
      const panel = document.querySelector('#install');
      if (!panel) return;
      let last = -Infinity;
      const report = () => {
        if (performance.now() - last < 8000 && panel.textContent.startsWith('Download')) return;
        last = performance.now();
        console.log('INSTALL', Math.round(last), panel.textContent);
      };
      new MutationObserver(report).observe(panel, { childList: true, characterData: true, subtree: true });
      report();
    });
  }
  return page;
};

let page, site;
async function verifyBuild() {
  let id = await page.evaluate(() => window.preloadStats?.release);
  if (earlier) {
    // The original loader did not record the installed release in its
    // timing report. Verify the isolated baseline server independently.
    const response = await page.request.get(new URL('release.json', origin).href);
    assert.ok(response.ok());
    const served = String((await response.json()).version);
    if (id != null) assert.equal(id, served);
    id = served;
  }
  if (process.env.EXPECTED_RELEASE) assert.equal(id, process.env.EXPECTED_RELEASE, 'Unexpected game build');
  if (id) console.log('Playing release', id, browser.browserType().name(), browser.version());
}
try {
  if (process.env.OFFLINE_DIR) {
    const { localSite } = await import('./localSite.js');
    site = await localSite(process.env.OFFLINE_DIR);
    origin = site.origin;
  }
  page = await open();
  if (process.env.OFFLINE || site) {
    await waitForGame(page, true);
    // The cache may finish while the opening scene is compiling. Verify
    // both first boot and offline boot, without interrupting a busy GPU.
    await waitForGame(page);
    await verifyBuild();
    console.log(await page.locator('#install').innerText());
    await page.close();
    if (site) {
      const report = await site.stop();
      console.log('Stopped the HTTP server', JSON.stringify(report));
      assert.deepEqual(report.missing, [], 'First visit should fetch the entire release');
    }
    await context.setOffline(true);
    page = await open();
    if (site) {
      await waitForGame(page, true);
      assert.ok(await page.evaluate(() => !navigator.onLine && !!navigator.serviceWorker.controller));
      console.log('PASS complete verified offline inventory with the server shut down');
    }
  }
  await waitForGame(page);
  await verifyBuild();
  const stats = await page.evaluate(() => window.imageStats);
  if (stats) {
    console.log('Static model textures', stats);
    if (mobile) assert.ok(stats.reduced > 10 && stats.loadedPixels < 0.85 * stats.originalPixels);
  }
  if (frames.includes('title')) await page.screenshot({ path: out + '/title.png' });
  const { height, width } = page.viewportSize();
  const buffers = await page.evaluate(() => [
    renderer.domElement.getBoundingClientRect().toJSON(),
    renderer.domElement.width,
    fx.composer.readBuffer.width,
  ]);
  assert.deepEqual([buffers[0].left, buffers[0].top, buffers[0].width, buffers[0].height], [0, 0, width, height]);
  assert.equal(buffers[1], buffers[2]);
  // Give the title-screen preparation five seconds, like a player
  // reading the controls before starting the long rendered walk.
  if (paced) {
    await page.waitForTimeout(5000);
    await page.evaluate(paceWalk, live);
  }
  await beginGame(page, mobile, !resume && !live, noWebAudio);
  const touchReport = contacts && (await driveTouch(page));
  if (hz) await page.evaluate(timeSteps, hz);
  const checks = walk ? await page.evaluate(expedition, noWebAudio) : await page.evaluate(journey, resume ? 'save' : 'full');
  if (paced) await savePacing(page, out, browser.version(), mobile);
  if (contacts) await touchReport();
  if (hz) {
    const summary = await page.evaluate(() => window.stepSummary());
    assert.equal(summary.total.steps, summary.decisions * (hz / 20));
    assert.ok(summary.decisions > 10000 && summary.lift.steps && summary.surface.steps && summary.tunnel.steps);
    console.log('SIMULATION', JSON.stringify(summary));
  }
  if (walk) {
    assert.equal(checks.length, 40, 'Every full-route checkpoint');
    await page.waitForFunction(
      () => document.querySelector('.thanks.on')?.textContent === 'Thanks for playing',
      null,
      {
        timeout: 120000,
      }
    );
    checks.push('Closing line');
    await page.evaluate(() => observeSound('closing line'));
    console.log('PASS Watched the full credits to the closing line');
  }
  if (resume) {
    const key = storageKey('dreambound.save.v1', new URL(page.url()).pathname);
    const stored = await page.evaluate((k) => localStorage.getItem(k), key);
    assert.ok(stored);
    await page.close();
    page = await open();
    await waitForGame(page);
    await verifyBuild();
    assert.equal(await page.locator('.begin').textContent(), 'Continue');
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), key), stored);
    await beginGame(page, mobile, true);
    checks.push(...(await page.evaluate(journey, 'resume')));
  }
  if (!noWebAudio) await decoded(page, 25000);
  if (walk && process.env.MEMORY) {
    const summary = await page.evaluate(() => ({ storage: window.resources().bytes, maps: window.imageStats }));
    console.log(summary);
    if (mobile) assert.ok(summary.maps.evictions > 20, 'GPU textures should leave memory during elevator travel');
  }
  // The master fades three seconds before this intentional suspension.
  // A tap or tab return must not bring the mix back over the closing line.
  if (!noWebAudio) await page.waitForFunction(
    () =>
      audio.ctx?.state === 'suspended' &&
      document.querySelector('#sound-permission')?.hidden &&
      ctx.endingProps.credits.rolling
  );
  const idle = await page.evaluate((silent) => {
    const original = fx.render;
    let renders = 0;
    fx.render = () => renders++;
    try {
      for (let i = 0; i < 120; ++i) capture.step(1 / 60);
    } finally {
      fx.render = original;
    }
    if (silent) return [renders, !!audio.ctx, !!document.querySelector('#sound-permission:not([hidden])')];
    return [renders, Object.keys(audio.field.buffers).length, Object.keys(audio.field.layers).length];
  }, noWebAudio);
  assert.deepEqual(idle, noWebAudio ? [0, false, false] : [0, cues.length, 3]);
  console.log('PASS silent credits with no 3D draws in 120 steps and no unlock prompt');
  assert.deepEqual(problems, []);
  console.log('PASS', checks.length, 'journey checkpoints,', noWebAudio ? 'no Web Audio API (silent fallback)' : 'sound', 'and render buffer sizes');
} catch (err) {
  console.error(err, problems);
  if (paced && page)
    await savePacing(page, out, browser.version(), mobile, true).catch(() => {});
  console.error(
    await page
      ?.evaluate(() => ({
        mode: window.player?.mode,
        terminal: {
          focus: document.hasFocus(),
          activeElement: document.activeElement?.className,
          open: window.ctx?.uiOpen?.(),
          active: window.ctx?.bunker?.terminal?.active?.(),
          overlay: document.querySelector('.term-exit')?.className,
          input: window.ctx?.bunker?.terminal?.shell?.input,
        },
        contacts: window.touchReport?.(),
        power: window.ctx?.power,
        zone: window.player?.zone,
        shell: window.ctx?.bunker?.terminal?.shell
          .screen()
          ?.rows.map((row) => row.t.trim())
          .filter(Boolean),
        observation: window.ctx?.state?.observatory,
        lifts: window.ctx?.elevators.map((e) => [e.id, e.at, e.busy]),
      }))
      .catch(() => null)
  );
  process.exitCode = 1;
} finally {
  await site?.stop();
  await browser.close();
}
