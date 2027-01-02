// Run from V2 after npm run release. Only a disposable browser profile is used.
// Set V2_SITE to check the same behavior on the public /v2/ deployment.
import assert from 'node:assert/strict';
import { storageKey } from '../../src/core/storage.js';
import { beginGame, openBrowser, waitForGame } from './browser.mjs';
import { localSite } from './localSite.js';

const original = {
  'dreambound.save.v1': JSON.stringify({ v: 1, time: 1234, player: { x: 12, y: 3, z: 4 } }),
  'dreambound.save.pending.v1': 'original pending save',
  'dreambound.settings.v1': JSON.stringify({ volume: 0.23 }),
  'dreambound.debug.v1': '{}',
  'dreambound.loadProfile.v1': '{}',
  travel: '1',
};
const browser = await openBrowser();
let server;
try {
  if (!process.env.V2_SITE) server = await localSite('dist-release', '/v2/');
  const base = new URL(process.env.V2_SITE || server.origin);
  assert.equal(base.pathname, '/v2/');
  const key = storageKey('dreambound.save.v1', base.pathname);
  const settings = storageKey('dreambound.settings.v1', base.pathname);
  assert.equal(storageKey('dreambound.save.v1', '/'), 'dreambound.save.v1');
  assert.equal(storageKey('dreambound.save.v1', '/v2/index.html'), key);
  const localStorage = Object.entries(original).map(([name, value]) => ({ name, value }));
  const context = await browser.newContext({
    viewport: { width: 1024, height: 576 },
    storageState: { cookies: [], origins: [{ origin: base.origin, localStorage }] },
  });
  const errors = [];
  const start = new URL('?dev&skip#start', base);
  const short = new URL('/v2?dev&skip#start', base);
  context.on('request', (r) => {
    if (r.isNavigationRequest() && r.url().split('#')[0] === short.href.split('#')[0]) return;
    if (/^https?:/.test(r.url()) && !r.url().startsWith(base.href)) errors.push(new URL(r.url()).pathname);
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  const navigation = { waitUntil: 'domcontentloaded', timeout: 150000 };
  const ready = async (label) => {
    await waitForGame(page, true);
    await waitForGame(page);
    assert.equal(await page.locator('.begin').textContent(), label);
    const state = await page.evaluate(() => ({ ...window.localStorage }));
    for (const [k, v] of Object.entries(original)) assert.equal(state[k], v, k);
    assert.equal(JSON.parse(state[settings]).volume, 1);
    assert.deepEqual(errors, []);
    return state[key];
  };
  const checkAlias = !server || server.hosted;
  if (checkAlias) {
    await page.goto(short.href, { waitUntil: 'commit', timeout: navigation.timeout });
    await page.waitForURL(start.href, navigation);
    assert.equal(page.url(), start.href);
    assert.equal(await page.evaluate(() => document.baseURI), base.href);
  } else await page.goto(start.href, navigation);
  assert.equal(await ready('Begin dream'), undefined);
  const registration = await page.evaluate(async () => ({
    scope: (await navigator.serviceWorker.ready).scope,
    root: !!(await navigator.serviceWorker.getRegistration('/')),
    names: await caches.keys(),
    version: window.preloadStats.release,
  }));
  assert.equal(registration.scope, base.href);
  assert.equal(registration.root, false);
  assert.ok(registration.names.length && registration.names.every((n) => n.includes(base.href)));
  if (process.env.EXPECTED_RELEASE) assert.equal(registration.version, process.env.EXPECTED_RELEASE);
  console.log('PASS offline installation limited to /v2/', registration.version);
  await beginGame(page, false, false);
  await page.evaluate(() => { window.ctx.settings.openPage('game'); });
  const game = page.locator('#settings .game-row');
  await game.getByRole('button', { name: 'Save', exact: true }).click();
  const saved = await ready('Begin dream');
  assert.ok(JSON.parse(saved).player);
  console.log('PASS V2 manual save and independent preferences');
  if (server) assert.deepEqual((await server.stop()).missing, []);
  await context.setOffline(true);
  await page.reload(navigation);
  assert.equal(await ready('Continue'), saved);
  await beginGame(page, false, false);
  await page.evaluate(() => { window.ctx.settings.openPage('game'); });
  await game.getByRole('button', { name: 'Restart' }).click();
  await Promise.all([
    page.waitForEvent('domcontentloaded', { timeout: navigation.timeout }),
    page.getByRole('alertdialog').getByRole('button', { name: 'Restart' }).click(),
  ]);
  assert.equal(await ready('Begin dream'), undefined);
  console.log('PASS offline Continue and Restart with the original save and settings intact');
} finally {
  await browser.close();
  await server?.stop();
}
