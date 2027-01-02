// Exercise an actual pre-remaster save, without opening anyone's profile.
// Pass two local origins. Transfer just the saved JSON between temporary
// browser contexts to simulate hosting the new build at the same address.
import assert from 'node:assert/strict';
import { beginGame, openBrowser, phone, waitForGame } from './browser.mjs';
import { journey } from './journey.js';
import { storageKey } from '../../src/core/storage.js';
const original = new URL('?dev', process.env.ORIGINAL_URL || 'http://127.0.0.1:4180/');
const remaster = new URL('?dev', process.env.GAME_URL || 'http://127.0.0.1:4173/');
for (const url of [original, remaster])
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Use two local builds');
assert.notEqual(original.origin, remaster.origin);
const key = 'dreambound.save.v1';
const targetKey = storageKey(key, remaster.pathname);
const browser = await openBrowser();
const errors = [];
async function open(url, options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.on('console', (m) => {
    const message = m.text();
    if (/^(PASS|AUDIO |\[preload\])/.test(message)) console.log(message);
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(message))
      errors.push(message.slice(0, 350));
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  return page;
}
try {
  const old = await open(original, { viewport: { width: 640, height: 360 } });
  assert.equal(await old.locator('#veil.ready .begin').evaluate((el) => el.tagName), 'DIV');
  await old.mouse.click(320, 180);
  const saved = await old.evaluate(journey, 'save');
  assert.ok(saved.includes('Saved through the Game menu'));
  const value = await old.evaluate((k) => localStorage.getItem(k), key);
  await old.context().close();
  const state = JSON.parse(value);
  assert.ok(
    state.v === 1 && state.tor.exploded && state.rocks.released && state.terminal.ran && state.observatory.coords
  );
  console.log('PASS saved from the original desktop edition', value.length, 'characters');
  const next = await open(remaster, {
    ...phone,
    storageState: { cookies: [], origins: [{ origin: remaster.origin, localStorage: [{ name: targetKey, value }] }] },
  });
  assert.equal(await next.locator('.begin').textContent(), 'Continue');
  assert.equal(await next.evaluate((k) => localStorage.getItem(k), targetKey), value);
  const restored = await next.evaluate(() => saves.snapshot());
  for (const prop of [
    'terminal',
    'tor',
    'bunker',
    'lounge',
    'elevators',
    'towerSwitches',
    'switches',
    'power',
    'rocks',
    'observatory',
  ])
    assert.deepEqual(restored[prop], state[prop], prop + ' must survive an upgrade');
  console.log('PASS original save and ten gameplay state groups intact on the new title screen');
  // Pause the animation loop at the trusted tap just like an ordinary
  // resume test. Capture waits for sound before driving the simulation.
  await beginGame(next, true, true);
  const resumed = await next.evaluate(journey, 'resume');
  assert.ok(resumed.includes('Reached the closing line'));
  assert.deepEqual(errors, []);
  console.log('PASS the original desktop save finished on the touch edition');
} finally {
  await browser.close();
}
