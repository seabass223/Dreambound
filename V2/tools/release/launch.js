// Inlined after the release descriptor. Start from the selected bytes
// immediately, independently of service worker support and network checks.
const root = new URL('./', location.href).href;
// The installed page can still be running while a newer inventory is
// staged. Identify this page's own build without a network request.
document.documentElement.dataset.release = String(release.version);
const digest = async (bytes) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
    n.toString(16).padStart(2, '0')
  ).join('');
// An installed game can start as soon as its pack is decoded. A new tab
// may already have a controller after an interrupted first installation.
// Wait for the worker's staging message before fetching the large models.
// Only charge the fallback timeout *after* downloading the game module.
// Five seconds without progress releases the online game. On a slow
// connection, registration, activation and the inventory may each take
// seconds while the installation is progressing normally.
let start, timer;
const boot = new Promise((resolve) => {
  start = resolve;
});
function advance() {
  if (timer == null) return;
  clearTimeout(timer);
  timer = setTimeout(start, 5000);
}
async function unpack(item) {
  const response = await fetch(item.key);
  if (!response.ok) throw Error('Missing ' + item.key);
  const bytes = await response.arrayBuffer();
  if (new DataView(bytes).getUint32(0) !== 0x494d5731 || (crypto.subtle && (await digest(bytes)) !== item.hash))
    throw Error('Game download incomplete');
  const gz = new Uint8Array(bytes, 4);
  return typeof DecompressionStream === 'function'
    ? await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
    : new TextDecoder().decode((await import('./inflate.js')).gunzipSync(gz));
}

async function launch() {
  const urls = [];
  const moduleURL = (code) => {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    urls.push(url);
    return url;
  };
  // Attach the worker to its own file in the manifest. Vite references it
  // relative to import.meta.url, so a blob URL works at any hosting depth.
  let code = await unpack(release);
  timer = setTimeout(start, 5000);
  await boot;
  clearTimeout(timer);
  timer = null;
  try {
    const extra = release.workers || [];
    const data = await Promise.all(extra.map(unpack));
    for (let i = 0; i < extra.length; i++) code = code.replaceAll(extra[i].file, moduleURL(data[i]));
    code = code.replaceAll('import.meta.url', JSON.stringify(new URL(release.module, root).href));
    await import(moduleURL(code));
  } finally {
    for (const url of urls) URL.revokeObjectURL(url);
  }
}
const panel = document.getElementById('install');
const button = (label, click) => {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = click;
  panel.append(b);
  return b;
};
launch().catch((error) => {
  console.error(error);
  window.dispatchEvent(new CustomEvent('launcherror', { detail: error }));
});
const size = (n) =>
  n >= 1000000 ? (n / 1000000).toFixed(1) + ' MB' : n >= 1000 ? (n / 1000).toFixed(1) + ' KB' : n + ' B';
const prefix = 'dreambound:' + root;
const status = document.createElement('span');
let checking = false,
  installed,
  busy = false,
  last = 0;
const refresh = (msg) => {
  panel.replaceChildren(status);
  status.textContent = msg;
  const date = new Date(release.version).toISOString().slice(0, 10);
  button('v' + date, () => check(true)).title = 'Check for updates';
};
function ready(msg = 'Offline ready') {
  refresh(msg + ' · ' + size(installed.total));
}
async function verify(cache, item) {
  const r = await cache?.match(root + item.path);
  if (!r) return false;
  const bytes = await r.arrayBuffer();
  return bytes.byteLength === item.size && (await digest(bytes)) === item.hash;
}
async function prepare(manifest, current) {
  const byHash = new Map(current?.files.map((f) => [f.hash, f]));
  const files = manifest.files.map((f) => ({ ...f, reuse: byHash.get(f.hash) }));
  const download = files.reduce((s, f) => s + (f.reuse ? 0 : f.size), 0);
  return { manifest, files, download };
}
async function notifyWorker(type, name, files = []) {
  const channel = new MessageChannel();
  const ready = new Promise((resolve) => {
    channel.port1.onmessage = resolve;
    setTimeout(resolve, 1000);
  });
  navigator.serviceWorker.controller.postMessage({ type, name, files: files.map((f) => f.path) }, [channel.port2]);
  await ready;
  channel.port1.close();
}
// If the page is closed mid-download, the next visit can use its verified
// files. Only an initial install owns this slot. A Web Lock keeps concurrent
// tabs from writing to it together. No lock support means isolated copies.
async function firstInstall(manifest) {
  const plan = await prepare(manifest);
  if (!navigator.locks?.request) return install(plan, true);
  await navigator.locks.request(prefix + 'first', async () => {
    advance();
    const index = await caches.open('dreambound-index:' + root);
    const selected = await index.match(root + 'selected');
    if (selected) {
      // Another tab finished while we were waiting for its write lock.
      const name = await selected.text();
      const inventory = await caches.match(root + 'inventory', { cacheName: name });
      if (!inventory) throw Error('Missing installed inventory');
      const active = await inventory.json();
      if (active.version !== release.version || active.name !== name) throw Error('Installation changed');
      await notifyWorker('pin', name);
      installed = active;
      ready();
      return;
    }
    const key = root + 'incomplete';
    const pending = await index.match(key);
    const previous = pending && (await pending.text());
    const stamp = prefix + manifest.version + ':';
    const resume = previous?.startsWith(stamp);
    const name = resume ? previous : stamp + crypto.randomUUID();
    if (!resume) {
      if (previous?.startsWith(prefix)) await caches.delete(previous);
      await index.put(key, new Response(name));
    }
    await install(plan, true, { name, resume, forget: () => index.delete(key) });
  });
}
async function install(plan, first = false, draft = null) {
  if (busy) return;
  busy = true;
  const { manifest } = plan;
  let files = plan.files;
  let committed = false;
  const name = draft?.name || prefix + manifest.version + ':' + crypto.randomUUID();
  try {
    const target = await caches.open(name);
    const old = installed && (await caches.open(installed.name));
    let received = 0,
      saved = 0,
      download = plan.download;
    panel.replaceChildren(status);
    function progress() {
      status.textContent =
        'Download ' +
        size(received) +
        ' / ' +
        size(download) +
        ' · Saved ' +
        size(saved) +
        ' / ' +
        size(manifest.total);
    }
    progress();
    if (first && !old) {
      if (draft?.resume) {
        // Audit before sharing the cache with the live renderer. An
        // interrupted or damaged file must be fetched again. Previously
        // saved bytes count towards storage only, never the new download.
        const available = new Set((await target.keys()).map((r) => r.url));
        const missing = [];
        for (const item of files) {
          advance();
          const url = root + item.path;
          if (available.has(url) && (await verify(target, item))) {
            saved += item.size;
            download -= item.size;
            progress();
          } else {
            if (available.has(url)) await target.delete(url);
            missing.push(item);
          }
        }
        files = missing;
      }
      await notifyWorker('stage', name, plan.files);
      start();
    }
    // The running game can be far ahead of the offline copy. In Firefox a
    // long shader compilation can outlive the worker that coalesced their
    // fetches. Read its staging cache directly, including after an aborted
    // request. A missing or stale entry gets one independent network read.
    // This path only shares data during the initial install. The selected
    // release and any pending update have separate, immutable inventories.
    async function firstCopy(item) {
      const url = root + item.path;
      if (await verify(target, item)) return;
      const response = await fetch(item.path, { cache: 'force-cache' }).catch(() => null);
      if (response?.ok && !(await target.match(url))) await target.put(url, response);
      if (await verify(target, item)) return;
      const fresh = await fetch(item.path, { cache: 'reload' });
      if (!fresh.ok) throw Error(item.path);
      await target.put(url, fresh);
      if (!(await verify(target, item))) throw Error('Failed integrity check for ' + item.path);
    }
    let next = 0;
    async function copy() {
      while (next < files.length) {
        const item = files[next++];
        if (first && !old) {
          await firstCopy(item);
          // Transfer and commit happened together in this staging cache.
          received += item.size;
          saved += item.size;
          progress();
          continue;
        }
        let response;
        if (item.reuse && (await verify(old, item.reuse))) response = await old.match(root + item.reuse.path);
        else {
          if (item.reuse) {
            download += item.size;
            progress();
          }
          response = await fetch(item.path, { cache: first ? 'no-cache' : 'reload' });
          if (!response.ok) throw Error(item.path);
          received += item.size;
        }
        await target.put(root + item.path, response);
        if (!(await verify(target, item))) throw Error('Failed integrity check for ' + item.path);
        saved += item.size;
        progress();
      }
    }
    const results = await Promise.allSettled(Array.from({ length: 4 }, copy));
    for (const result of results) if (result.status === 'rejected') throw result.reason;
    if (saved !== manifest.total) throw Error('Incomplete install');
    await target.put(root + 'inventory', Response.json({ ...manifest, name }));
    const index = await caches.open('dreambound-index:' + root);
    const select = async (restart) => {
      const previous = installed?.name;
      // Never leave a pointer to a mutable draft once it is selected.
      if (draft) {
        await draft.forget();
        draft = null;
      }
      await index.put(root + 'selected', new Response(name));
      committed = true;
      installed = { ...manifest, name };
      if (previous && previous !== name)
        await index.put(root + 'retired/' + crypto.randomUUID(), new Response(previous)).catch(() => {});
      if (restart) location.reload();
      else {
        // The first navigation was still uncontrolled. Pin it explicitly
        // now so later updates in another tab cannot change its assets.
        await notifyWorker('pin', name);
        ready();
      }
    };
    if (first) await select(false);
    else {
      ready('Update ready');
      button('Restart now', () => select(true));
      button('Later', async () => {
        await caches.delete(name);
        ready();
      });
    }
  } catch (error) {
    console.warn('Offline copy unavailable', error);
    // A lost connection leaves the same resumable copy as a closed tab.
    // Return space on quota failure and discard any isolated update that
    // was never selected. A selected release must survive a failed pin.
    if (!committed && (!draft || error?.name === 'QuotaExceededError')) await caches.delete(name).catch(() => {});
    panel.replaceChildren(status);
    status.textContent = installed ? 'Keeping current version' : 'Online only';
    button('Retry', () => check(true, true));
  } finally {
    if (first) navigator.serviceWorker.controller?.postMessage({ type: 'done' });
    start();
    busy = false;
  }
}
async function check(manual = false, repair = false) {
  if (checking || busy) return;
  if (!repair && Date.now() - last <= 300000) {
    if (manual && installed) {
      const old = status.textContent;
      status.textContent = 'Checked recently';
      setTimeout(() => {
        if (status.textContent === 'Checked recently') status.textContent = old;
      }, 1600);
    }
    return;
  }
  last = Date.now();
  checking = true;
  try {
    const res = await fetch('release.json', { cache: 'no-store' });
    const manifest = await res.json();
    advance();
    const files = manifest?.files;
    if (
      !res.ok ||
      !Number.isSafeInteger(manifest?.version) ||
      !Array.isArray(files) ||
      !files.some((f) => f.path === 'index.html') ||
      !files.some((f) => f.path === 'sw.js') ||
      !files.every(
        (f) =>
          /^[a-zA-Z0-9_./-]+$/.test(f.path) &&
          !f.path.includes('..') &&
          !f.path.startsWith('/') &&
          /^[a-f0-9]{64}$/.test(f.hash) &&
          Number.isSafeInteger(f.size) &&
          f.size >= 0
      ) ||
      new Set(files.map((f) => f.path)).size !== files.length ||
      files.reduce((s, f) => s + f.size, 0) !== manifest.total
    )
      throw Error('Invalid inventory');
    if (!installed && manifest.version === release.version) await firstInstall(manifest);
    else if (installed && manifest.version > installed.version) {
      const plan = await prepare(manifest, installed);
      refresh('Update ' + size(plan.download) + ' · Offline ' + size(manifest.total));
      button('Install', () => install(plan));
      button('Later', () => ready());
    } else if (manual && installed) ready('Up to date');
  } catch {
    if (!installed) {
      panel.replaceChildren(status);
      status.textContent = 'Online only';
      button('Retry', () => check(true, true));
    } else if (manual) ready('Check unavailable');
  } finally {
    checking = false;
  }
}
async function offline() {
  if (!('serviceWorker' in navigator) || !window.caches || !crypto.subtle) return;
  // This lookup is local. It also keeps blocked storage or a denied
  // worker inside the same error boundary as the rest of the installer.
  if (
    navigator.serviceWorker.controller &&
    (await caches.match(root + 'selected', { cacheName: 'dreambound-index:' + root }))
  )
    start();
  if (!(await navigator.serviceWorker.register('./sw.js'))) throw Error('Worker unavailable');
  advance();
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller)
    await new Promise((resolve) => {
      navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
    });
  advance();
  const index = await caches.open('dreambound-index:' + root);
  const selected = await index.match(root + 'selected');
  if (selected) {
    const name = await selected.text();
    const cache = await caches.open(name);
    const inventory = await cache.match(root + 'inventory');
    if (inventory) {
      installed = await inventory.json();
      for (const item of installed.files) {
        if (!(await verify(cache, item))) {
          const repair = await prepare(installed, installed);
          await install(repair, true);
          return;
        }
      }
      ready();
    }
  }
  await check();
}
offline()
  .catch(() => {
    status.textContent = 'Online only';
    panel.append(status);
  })
  .finally(start);
