// Exercise the real release loader and service worker in a subdirectory.
// Tiny game payloads keep corruption and interrupted-update tests inexpensive.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';

const loader = await readFile('tools/release/launch.js', 'utf8');
const pageMarkup = await readFile('index.html', 'utf8');
const recovery = pageMarkup.match(/<script id="launch-recovery">[\s\S]*?<\/script>/)[0];
const retryUI = pageMarkup.match(/<div class="recovery" hidden>[\s\S]*?<\/div>/)[0];
const sw = await readFile('tools/release/sw.js');
const fallback = await readFile('dist-release/inflate.js');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const stamp = Date.UTC(2026, 0, 1);
const timeout = (ms) => Number(process.env.BOOT_TIMEOUT || ms);
const inventory = (version) => {
  const key = 'assets/game-' + version + '.bin';
  const code = 'window.running=' + version + ';window.asset=await (await fetch("world.bin")).text();';
  const bytes = Buffer.concat([Buffer.from('IMW1'), gzipSync(code)]);
  const release = { version, key, hash: hash(bytes), module: key.slice(0, -4) };
  const html =
    '<meta charset="utf-8"><aside id="install"></aside><div id="veil">' +
    retryUI +
    '</div>' +
    recovery +
    '<script type="module">const release=' +
    JSON.stringify(release) +
    ';\n' +
    loader +
    '</script>';
  const assets = {
    'index.html': Buffer.from(html),
    'sw.js': sw,
    'inflate.js': fallback,
    [key]: bytes,
    'world.bin': Buffer.from('a'.repeat(32000)),
    'tint.bin': Buffer.from('v' + version),
  };
  const files = Object.entries(assets).map(([path, bytes]) => ({ path, size: bytes.length, hash: hash(bytes) }));
  const manifest = { version, total: files.reduce((n, f) => n + f.size, 0), files };
  return { assets, manifest, key };
};
const first = inventory(stamp),
  newer = inventory(stamp + 86400000);
let current = first,
  corrupt = false,
  transfer = 0,
  checks = 0,
  offline = false;
let delayedWorker = false,
  holdTint = false;
const blocked = new Set();
const server = createServer((req, res) => {
  const path = req.url.split('?')[0].slice('/island/'.length) || 'index.html';
  if (offline) {
    res.destroy();
    return;
  }
  if (path === 'release.json') {
    checks++;
    res.setHeader('Content-Type', 'application/json');
    const body = JSON.stringify(current.manifest);
    if (holdTint) setTimeout(() => res.end(body), 3400);
    else res.end(body);
    return;
  }
  let data = current.assets[path];
  if (!req.url.startsWith('/island/') || !data) {
    res.writeHead(404);
    res.end();
    return;
  }
  if (corrupt && path === current.key) data = Buffer.from('bad');
  if (path === 'world.bin') transfer++;
  res.setHeader(
    'Content-Type',
    path.endsWith('.html') ? 'text/html' : path.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'
  );
  res.setHeader('Cache-Control', 'no-store');
  if (delayedWorker && path === 'sw.js') {
    delayedWorker = false;
    setTimeout(() => res.end(data), 2200);
  } else if (holdTint && path === 'tint.bin') blocked.add(res);
  else res.end(data);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = 'http://127.0.0.1:' + server.address().port + '/island/';
const browser = await openBrowser();
const ctx = await browser.newContext({ serviceWorkers: 'allow' });
await ctx.addInitScript((stamp) => {
  Object.defineProperty(window, 'DecompressionStream', { value: undefined });
  window.now = stamp;
  Date.now = () => window.now;
}, stamp);
async function open() {
  const p = await ctx.newPage();
  p.on('pageerror', (err) => console.error(err.message));
  await p.goto(base + '?game=1');
  await p.waitForFunction(() => window.running && window.asset?.length === 32000);
  return p;
}
const wait = (p, word) =>
  p.waitForFunction((word) => document.querySelector('#install').textContent.includes(word), word, {
    timeout: timeout(12000),
  });
const tap = (p, label) => p.getByRole('button', { name: label, exact: true }).click({ timeout: timeout(3000) });
const selected = (p) =>
  p.evaluate(
    async (root) => (await (await caches.open('dreambound-index:' + root)).match(root + 'selected')).text(),
    base
  );

function resumeRequests() {
  holdTint = false;
  for (const response of blocked) response.destroy();
  blocked.clear();
}

// Delay the initial worker long enough to expose a race with starting
// the renderer. Keep one body pending, then close the actual tab. A new
// controlled tab must finish the same release with only the missing data.
async function closedDuringInstall(damage) {
  const fresh = await browser.newContext({ serviceWorkers: 'allow' });
  try {
    const p = await fresh.newPage();
    const before = transfer;
    holdTint = true;
    delayedWorker = true;
    await p.goto(base);
    await p.waitForFunction(() => window.asset?.length === 32000);
    const name = await p.evaluate(
      async ({ root, count, damage }) => {
        const index = await caches.open('dreambound-index:' + root);
        const until = performance.now() + 30000;
        while (performance.now() < until) {
          const pending = await index.match(root + 'incomplete');
          if (pending) {
            const name = await pending.text();
            const cache = await caches.open(name);
            if ((await cache.keys()).length === count - 1) {
              if (await index.match(root + 'selected')) throw Error('Incomplete copy was selected');
              if (damage) await cache.put(root + 'world.bin', new Response('damaged'));
              return name;
            }
          }
          await new Promise((ok) => requestAnimationFrame(ok));
        }
        throw Error('Missing partial download');
      },
      { root: base, count: first.manifest.files.length, damage }
    );
    assert.equal(transfer - before, 1, 'the slow worker still serves one world download');
    await p.close();
    resumeRequests();
    const q = await fresh.newPage();
    await q.goto(base);
    await wait(q, 'Offline ready');
    await q.waitForFunction(() => window.asset?.length === 32000);
    assert.equal(await q.evaluate(() => window.asset[0]), 'a');
    assert.equal(await selected(q), name);
    assert.equal(transfer - before, damage ? 2 : 1);
    assert.deepEqual(
      await q.evaluate(async (root) => {
        const index = await caches.open('dreambound-index:' + root);
        if (await index.match(root + 'incomplete')) throw Error('Stale resume pointer');
        return (await caches.keys()).filter((key) => key.startsWith('dreambound:' + root));
      }, base),
      [name]
    );
  } finally {
    resumeRequests();
    await fresh.close();
  }
}

async function lockFallback() {
  const fresh = await browser.newContext({ serviceWorkers: 'allow' });
  try {
    const p = await fresh.newPage();
    await p.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
    await p.goto(base);
    await wait(p, 'Offline ready');
    assert.ok(await selected(p));
    await p.waitForFunction(() => window.asset?.length === 32000);
  } finally {
    await fresh.close();
  }
}

// If registration is blocked indefinitely, the networked game must
// still get past the loading art without claiming it is available offline.
async function stalledWorker() {
  const fresh = await browser.newContext({ serviceWorkers: 'allow' });
  try {
    const p = await fresh.newPage();
    await p.addInitScript(() => {
      navigator.serviceWorker.register = () => new Promise(() => {});
    });
    await p.goto(base);
    await p.waitForFunction(() => window.asset?.length === 32000, null, { timeout: timeout(12000) });
    assert.equal(await p.evaluate(() => running), stamp);
    assert.doesNotMatch(await p.locator('#install').textContent(), /Offline ready/);
    assert.deepEqual(await p.evaluate(() => caches.keys()), []);
  } finally {
    await fresh.close();
  }
}

// Simulate the service worker being suspended around the time a shared
// request finishes. The selected cache must contain the verified bytes
// even when the page never received the original fetch response.
async function firstInstallFaults() {
  for (const scenario of ['already staged', 'before write', 'after write', 'stale', 'permanent']) {
    const fresh = await browser.newContext({ serviceWorkers: 'allow' });
    try {
      const page = await fresh.newPage();
      await page.addInitScript(
        ({ scenario, stamp }) => {
          const match = Cache.prototype.match;
          const read = window.fetch;
          const tint = (s) => String(s).endsWith('tint.bin');
          const body = () => new Response('v' + stamp);
          window.attempts = [];
          let once = true;
          Cache.prototype.match = async function (resource, ...args) {
            if (once && scenario === 'already staged' && tint(resource)) {
              once = false;
              await this.put(resource, body());
            }
            return match.call(this, resource, ...args);
          };
          window.fetch = async (resource, options) => {
            if (!tint(resource) || window.connectionRestored) return read(resource, options);
            attempts.push(options?.cache);
            if (options?.cache === 'reload') {
              if (scenario === 'permanent') return new Response('bad');
              return read(resource, options);
            }
            if (scenario === 'after write') {
              const key = (await caches.keys()).find((name) => name.startsWith('dreambound:'));
              await (await caches.open(key)).put(new URL(resource, location.href), body());
            }
            if (scenario === 'stale') return new Response('stale');
            throw new TypeError('Interrupted shared fetch');
          };
        },
        { scenario, stamp }
      );
      await page.goto(base);
      await wait(page, scenario === 'permanent' ? 'Online only' : 'Offline ready');
      const calls = await page.evaluate(() => window.attempts);
      assert.deepEqual(
        calls,
        {
          'already staged': [],
          'before write': ['force-cache', 'reload'],
          'after write': ['force-cache'],
          stale: ['force-cache', 'reload'],
          permanent: ['force-cache', 'reload'],
        }[scenario]
      );
      const bytes = await page.evaluate(async (root) => {
        const choice = await (await caches.open('dreambound-index:' + root)).match(root + 'selected');
        if (!choice) return null;
        const cache = await caches.open(await choice.text());
        return (await cache.match(root + 'tint.bin')).text();
      }, base);
      assert.equal(bytes, scenario === 'permanent' ? null : 'v' + stamp);
      if (scenario === 'permanent') {
        await page.waitForFunction(() => window.asset?.length === 32000);
        assert.equal(await page.getByRole('button', { name: 'Retry', exact: true }).count(), 1);
        const downloads = transfer;
        await page.evaluate(() => {
          window.connectionRestored = true;
        });
        await tap(page, 'Retry');
        await wait(page, 'Offline ready');
        assert.equal(transfer, downloads, 'Retry must reuse the good world file');
        assert.ok(await selected(page));
        assert.equal(await page.evaluate(async () => (await fetch('tint.bin')).text()), 'v' + stamp);
      }
    } finally {
      await fresh.close();
    }
  }
  console.log('PASS initial staging, interruption before and after write, stale bytes, persistent failure');
}

try {
  const damaged = await browser.newContext({ serviceWorkers: 'block' });
  const firstVisit = await damaged.newPage();
  corrupt = true;
  await firstVisit.goto(base);
  await firstVisit.getByRole('alert').waitFor({ timeout: timeout(5000) });
  assert.equal(await firstVisit.evaluate(() => window.running), undefined);
  corrupt = false;
  await tap(firstVisit, 'Retry launch');
  await firstVisit.waitForFunction(() => window.running && window.asset?.length === 32000);
  await damaged.close();
  assert.equal(transfer, 1);
  transfer = 0;
  console.log('PASS corrupt first visit stays recoverable without a service worker');
  const p = await open();
  await wait(p, 'Offline ready');
  assert.equal(await p.evaluate(() => running), stamp);
  assert.equal(transfer, 1);
  const old = await selected(p);
  await p.evaluate(() => localStorage.setItem('save', 'visited the dome'));
  assert.equal(checks, 1);
  for (const t of [0, 0, 300000]) {
    await p.evaluate((t) => {
      window.now += t;
    }, t);
    await tap(p, 'v2026-01-01');
    await wait(p, 'Checked recently');
    assert.equal(checks, 1);
  }
  await p.evaluate(() => {
    window.now++;
  });
  await tap(p, 'v2026-01-01');
  await wait(p, 'Up to date');
  assert.equal(checks, 2);
  console.log('PASS first install, single transfer, fallback decoder and five-minute cooldown');
  offline = true;
  const q = await open();
  await wait(q, 'Offline ready');
  assert.equal(await q.evaluate(() => running), stamp);
  await q.close();
  offline = false;
  await p.evaluate(
    async ([root, cache]) => {
      await (await caches.open(cache)).put(root + 'world.bin', new Response('damaged'));
    },
    [base, old]
  );
  const r = await open();
  await wait(r, 'Offline ready');
  assert.equal(await r.evaluate(() => asset[0]), 'a');
  assert.equal(transfer, 2);
  console.log('PASS disconnected cold launch and repair of one damaged asset');
  const repaired = await selected(r);
  current = newer;
  const u = await open();
  await wait(u, 'Install');
  const notice = await u.locator('#install').innerText();
  assert.match(notice, /Update [0-9.]+ KB · Offline [0-9.]+ KB/);
  await tap(u, 'Later');
  await wait(u, 'Offline ready');
  assert.equal(await selected(u), repaired);
  await u.reload();
  await wait(u, 'Install');
  assert.equal(await u.evaluate(() => running), stamp);
  corrupt = true;
  await tap(u, 'Install');
  await wait(u, 'Keeping current version');
  assert.equal(await selected(u), repaired);
  corrupt = false;
  await tap(u, 'Retry');
  await wait(u, 'Install');
  await tap(u, 'Install');
  await wait(u, 'Restart now');
  assert.equal(await selected(u), repaired);
  assert.equal(await u.evaluate(() => document.documentElement.dataset.release), String(stamp));
  await Promise.all([u.waitForEvent('load'), tap(u, 'Restart now')]);
  await wait(u, 'Offline ready');
  assert.notEqual(await selected(u), repaired);
  assert.equal(await u.evaluate(() => running), newer.manifest.version);
  assert.equal(await u.evaluate(() => document.documentElement.dataset.release), String(newer.manifest.version));
  assert.equal(await u.evaluate(() => localStorage.getItem('save')), 'visited the dome');
  for (const tab of [p, r]) {
    assert.equal(await tab.evaluate(() => document.documentElement.dataset.release), String(stamp));
    assert.equal(await tab.evaluate(async () => await (await fetch('tint.bin')).text()), 'v' + stamp);
  }
  assert.equal(await u.evaluate(async () => await (await fetch('tint.bin')).text()), 'v' + newer.manifest.version);
  assert.equal(transfer, 2);
  console.log(
    'PASS optional update, deferred restart, corruption rejection, asset reuse, save and tab continuity'
  );
  current = first;
  await firstInstallFaults();
  await closedDuringInstall(false);
  await closedDuringInstall(true);
  await lockFallback();
  await stalledWorker();
  console.log('PASS slow and stalled workers, closed tab, verified resume, damaged draft and Web Locks fallback');
} finally {
  await browser.close();
  server.close();
}
