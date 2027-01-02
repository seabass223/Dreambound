// Run the continuous route through navigator.getGamepads(). The controller
// and display clock are simulated. All gamepad polling, stick processing,
// focus movement, button handling, puzzle code and the day cycle are live.
// PACED=1 draws each 1/60 second step on its own browser animation callback.
import assert from 'node:assert/strict';
import { openBrowser, waitForGame } from './browser.mjs';
import { expedition } from './expedition.js';

const base = new URL(process.env.GAME_URL || 'http://127.0.0.1:4173/');
const rendered = process.env.PACED === '1';
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname));
const browser = await openBrowser();
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const problems = [];
page.on('pageerror', (error) => problems.push(error.message));
page.on('console', (event) => {
  const s = event.text();
  if (/^(PASS|\[preload\])/.test(s)) console.log(s);
  if (/Shader Error|GL_INVALID|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(s)) problems.push(s.slice(0, 240));
});

function controller(rendered) {
  const pad = {
    index: 2, connected: true, mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
  };
  const slots = [null, null, pad, null];
  const raf = requestAnimationFrame.bind(window);
  let callback, gameLoop, pumping = false, now = 0, polls = 0;
  let submitted = 0, keyEvents = 0;
  document.addEventListener('keydown', event => { if (event.isTrusted) keyEvents++; }, true);
  // Only take over the callback that polls the standard controller.
  // Browser animations and requestAnimationFrame for the UI stay live.
  window.requestAnimationFrame = (fn) => {
    if (pumping && fn === gameLoop) return 0;
    return raf((t) => {
      if (pumping && fn === gameLoop) return;
      callback = fn;
      try { fn(t); } finally { callback = null; }
    });
  };
  Object.defineProperty(navigator, 'getGamepads', { value: () => {
    if (callback) gameLoop = callback;
    polls++;
    return slots;
  } });
  window.canPoll = () => !!gameLoop;
  const setPad = (buttons, axes) => {
    pad.axes = axes;
    pad.buttons.forEach((b, i) => {
      b.pressed = buttons.includes(i);
      b.value = +b.pressed;
    });
  };
  // Preserve the order of turns and single-tick taps, even for a
  // press and release requested in the same navigation decision.
  let pending = Promise.resolve();
  const tick = (buttons = [], axes = [0, 0, 0, 0]) => {
    if (!rendered) {
      setPad(buttons, axes);
      gameLoop(now += 50);
      return;
    }
    const held = buttons.slice();
    pending = pending.then(async () => {
      setPad(held, axes);
      for (let i = 0; i < 3; i++) {
        await new Promise(raf);
        if (document.hidden || renderer.getContext().isContextLost()) throw Error('Interrupted controller test');
        gameLoop(now += 1000 / 60);
      }
    });
    return pending;
  };
  const press = (button) => {
    tick([button]);
    return tick();
  };
  window.beginPad = async () => {
    pumping = true;
    now = performance.now();
    if (rendered) {
      const draw = fx.render;
      fx.render = function (...args) {
        submitted++;
        return draw.apply(this, args);
      };
    } else {
      fx.render = renderer.render = () => {};
      lighting.envHold = true;
    }
    tick();
    await press(0);
    return [capture.input.started, capture.input.padMode];
  };

  // Map a requested movement to a physical stick vector inside the unit
  // circle. A turn beyond the max angular speed uses several display ticks.
  function vector(x, y, exponent) {
    const mag = Math.hypot(x, y);
    if (!mag) return [0, 0];
    const r = 0.16 + 0.82 * Math.min(mag, 1) ** (1 / exponent);
    return [x * r / mag, y * r / mag];
  }
  let held = false, sent = false;
  const input = {
    dx: 0, dy: 0, keys: new Set(), stick: null,
    _press() { held = true; sent = false; },
    _release() {
      if (held && !sent) step(0.05);
      held = false;
    },
  };
  function step(dt) {
    if (dt !== 0.05) throw Error('Use the 20 Hz controller clock');
    const heldButtons = held ? [7] : [];
    const movement = input.keys.has('KeyW') ? { x: 0, y: 1 } : input.stick;
    const left = movement ? vector(movement.x, -movement.y, 1) : [0, 0];
    const x = input.dx / (1420 * dt), y = input.dy / (1060 * dt);
    const turns = Math.max(1, Math.ceil(Math.hypot(x, y)));
    const right = vector(x / turns, y / turns, 1.8);
    input.dx = input.dy = 0;
    for (let i = 1; i < turns; ++i) tick(heldButtons, [0, 0, ...right]);
    if (movement?.run) heldButtons.push(4);
    const done = tick(heldButtons, [...left, ...right]);
    if (held) sent = true;
    return done;
  }
  window.controllerRun = { step, input, rendered };
  let commands = 0;
  window.surveyTerminal = async (line) => {
    if (line == null) return press(1);
    const tap = async (key) => {
      if (key === 'Enter') return press(3);
      const board = document.querySelector('#keypad');
      const targets = [...board.querySelectorAll('button')].filter((el) => el.getClientRects().length);
      const label = key === ' ' ? 'Space' : key;
      const i = targets.findIndex((target) => target.getAttribute('aria-label') === label);
      if (i < 0 || board.hidden) throw Error('Controller cannot reach ' + label);
      for (let n = 0; document.activeElement !== targets[i]; n++) {
        if (n > targets.length) throw Error('Focus stalled at ' + document.activeElement.outerHTML.slice(0, 150));
        const d = (i - targets.indexOf(document.activeElement) + targets.length) % targets.length;
        await press(d <= targets.length / 2 ? 15 : 14);
      }
      await press(0);
    };
    for (const key of Array.isArray(line) ? line : [...line, 'Enter']) {
      const upper = /^[A-Z]$/.test(key);
      if (upper) await tap('Shift');
      await tap(upper ? key.toLowerCase() : key);
      if (upper) await tap('Shift');
    }
    commands++;
  };
  window.controllerReport = () => ({
    polls, commands, submitted, keyEvents, active: capture.input.padMode,
    release: window.preloadStats?.release, error: renderer.getContext().getError(),
    directStick: !!capture.input.stick, keyboard: capture.input.keys.size,
    phase: clock.phase, mode: player.mode, location: player.feet.toArray(),
  });
}

try {
  await page.addInitScript(controller, rendered);
  await page.goto(new URL('?dev&nosave', base).href, { waitUntil: 'domcontentloaded', timeout: 150000 });
  await waitForGame(page);
  await page.waitForFunction(() => window.canPoll(), null, { timeout: 60000 });
  assert.deepEqual(await page.evaluate(() => window.beginPad()), [true, true]);
  const prompt = page.locator('#sound-permission:not([hidden])');
  if (await prompt.isVisible()) {
    // A browser can require its own gesture to unlock sound on pad start.
    // Grant only that permission, before driving any gameplay.
    await prompt.click();
    console.log('PASS sound permission granted at the browser prompt');
  }
  await page.waitForFunction(() => audio.ctx?.state === 'running', null, { timeout: 60000 });
  const checks = await page.evaluate(expedition);
  await page.waitForFunction(() => document.querySelector('.thanks.on')?.textContent === 'Thanks for playing', null, {
    timeout: 120000,
  });
  const data = await page.evaluate(() => window.controllerReport());
  assert.equal(checks.length, 40);
  assert.ok(data.active && data.polls > 10000 && data.commands === 5);
  if (process.env.EXPECTED_RELEASE) assert.equal(data.release, process.env.EXPECTED_RELEASE);
  if (rendered) assert.ok(data.submitted > 50000);
  else assert.equal(data.submitted, 0);
  assert.equal(data.keyEvents, 0);
  assert.equal(data.error, 0);
  assert.equal(data.keyboard, 0);
  assert.equal(data.directStick, false);
  assert.deepEqual(problems, []);
  console.log('PASS controller from title to closing line', data);
} catch (error) {
  console.error(error, problems);
  console.error(await page.evaluate(() => window.controllerReport?.()).catch(() => null));
  process.exitCode = 1;
} finally {
  await browser.close();
}
