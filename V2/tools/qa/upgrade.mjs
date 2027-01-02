// Serve two complete portable releases at one temporary address. Check the
// transfer on the server, then turn it off before restarting the new game.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { openBrowser, phone, waitForGame } from './browser.mjs';
import { storageKey } from '../../src/core/storage.js';

async function edition(root) {
  const plan = JSON.parse(await readFile(join(root, 'release.json')));
  const files = new Set(['release.json', ...plan.files.map((item) => item.path)]);
  return { root, plan, files };
}
assert.ok(process.argv[2], 'Pass the previous dist-release directory, then the current one');
const before = await edition(process.argv[2]);
const after = await edition(process.argv[3] || 'dist-release');
assert.ok(before.plan.version < after.plan.version);
const oldHashes = new Set(before.plan.files.map((file) => file.hash));
const patch = after.plan.files.filter((file) => !oldHashes.has(file.hash));
assert.ok(patch.length && patch.length < after.plan.files.length);
const bytes = patch.reduce((size, file) => size + file.size, 0);
const types = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.flac': 'audio/flac',
  '.woff2': 'font/woff2',
};
const prefix = (await readFile(join(after.root, 'index.html'), 'utf8')).includes('<base href="/v2/">') ? '/v2/' : '/dream/';
let current = before;
const transfers = [];
const server = createServer(async (req, res) => {
  const pathname = req.url.split('?')[0];
  const rel = pathname.slice(prefix.length) || 'index.html';
  const { root, files } = current;
  if (!pathname.startsWith(prefix) || !files.has(rel)) return res.writeHead(404).end();
  try {
    const data = await readFile(join(root, rel));
    transfers.push({ rel, size: data.length });
    const type = data.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : types[extname(rel)];
    res.setHeader('Content-Type', type || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.end(data);
  } catch {
    res.writeHead(500).end();
  }
});
const browser = await openBrowser();
const context = await browser.newContext(phone);
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (event) => {
  if (event.text().startsWith('[preload]')) console.log(event.text());
});
const notice = (text) => page.locator('#install').getByText(text, { exact: true });
const selected = () =>
  page.evaluate(async () => {
    const root = new URL('./', location.href).href;
    const db = await caches.open('dreambound-index:' + root);
    const name = await (await db.match(root + 'selected')).text();
    return (await (await caches.match(root + 'inventory', { cacheName: name })).json()).version;
  });
const timeout = Number(process.env.BOOT_TIMEOUT || 600000);
try {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = 'http://127.0.0.1:' + server.address().port + prefix;
  await page.goto(base + '?dev', { waitUntil: 'domcontentloaded', timeout });
  await waitForGame(page, true);
  await waitForGame(page);
  assert.equal(await selected(), before.plan.version);
  const key = storageKey('dreambound.save.v1', prefix);
  const saved = await page.evaluate((key) => saves.save() && localStorage.getItem(key), key);
  assert.ok(JSON.parse(saved).player);
  console.log('PASS original installed release', before.plan.version, 'with a save created by the game');

  current = after;
  await page.reload({ waitUntil: 'domcontentloaded', timeout });
  await notice('Install').waitFor({ timeout });
  console.log('Offer', await page.locator('#install').innerText());
  assert.equal(await selected(), before.plan.version);
  transfers.length = 0;
  await notice('Install').tap({ timeout });
  await notice('Restart now').waitFor({ timeout });
  assert.equal(await selected(), before.plan.version);
  // The browser may independently revalidate the worker script.
  const actual = transfers.filter((t) => t.rel !== 'sw.js' || patch.some((file) => file.path === 'sw.js'));
  assert.deepEqual(actual.map((t) => t.rel).sort(), patch.map((t) => t.path).sort());
  assert.equal(
    actual.reduce((n, f) => n + f.size, 0),
    bytes
  );
  console.log('PASS staged', bytes, 'bytes in', actual.length, 'files with the previous game still selected');
  server.close();
  server.closeAllConnections();
  await Promise.all([page.waitForEvent('domcontentloaded', { timeout }), notice('Restart now').tap({ timeout })]);
  await waitForGame(page, true);
  await waitForGame(page);
  assert.equal(await selected(), after.plan.version);
  assert.equal(await page.evaluate(() => preloadStats.release), String(after.plan.version));
  assert.equal(await page.locator('.begin').textContent(), 'Continue');
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), key), saved);
  assert.deepEqual(errors, []);
  console.log('PASS clean restart from the verified update and intact progress with the HTTP server stopped');
} finally {
  if (server.listening) server.close();
  await browser.close();
}
