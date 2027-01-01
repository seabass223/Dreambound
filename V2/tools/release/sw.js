// Every navigation pins its client to a single, completely verified release.
// A new worker never chooses a game build on its own.
const root = self.registration.scope;
const meta = 'dreambound-index:' + root;
const prefix = 'dreambound:' + root;
const firstDownloads = new Map();
function pin(db, id, name) {
  return db.put(root + 'client/' + id, new Response(name, { headers: { 'X-Pinned': String(Date.now()) } }));
}
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// The first online game and its installer request the same assets. Let both
// read from one in-flight download and write it directly to staging. The
// launcher still validates every byte before making that cache selectable.
self.addEventListener('message', (e) => {
  const { type, name, files } = e.data || {};
  const id = e.source?.id;
  if (!id) return;
  if (type === 'stage' && name.startsWith(prefix)) {
    const session = { name, urls: new Set(files.map((p) => root + p)), pending: new Map() };
    firstDownloads.set(id, session);
    e.ports[0]?.postMessage(true);
  } else if (type === 'done') firstDownloads.delete(id);
  else if (type === 'pin') {
    e.waitUntil(
      (async () => {
        const db = await caches.open(meta);
        const current = await db.match(root + 'selected');
        if (current && (await current.text()) === name) await pin(db, id, name);
        e.ports[0]?.postMessage(true);
      })()
    );
  }
});

async function download(session, request) {
  const url = request.url;
  const cache = await caches.open(session.name);
  const saved = await cache.match(url);
  if (saved) return saved;
  if (!session.pending.has(url)) {
    const p = fetch(request, { cache: 'force-cache' })
      .then(async (response) => {
        if (response.ok) await cache.put(url, response.clone()).catch(() => {});
        return response;
      })
      .finally(() => session.pending.delete(url));
    session.pending.set(url, p);
  }
  return (await session.pending.get(url)).clone();
}

// A damaged file must never reach the decoder, including on a cold start
// while the launcher is still auditing the rest of the inventory. Network
// recovery is accepted only when it matches the *pinned* version's hash.
const inventories = new Map();
const reading = new Map();
async function readAsset(name, key, request) {
  if (!inventories.has(name)) {
    inventories.set(
      name,
      caches
        .match(root + 'inventory', { cacheName: name })
        .then((res) => res?.json())
        .then((plan) => new Map(plan?.files.map((item) => [root + item.path, item])))
    );
  }
  const item = (await inventories.get(name)).get(key);
  if (!item) return fetch(request);
  const correct = async (response) => {
    if (!response?.ok) return false;
    const bytes = await response.clone().arrayBuffer();
    if (bytes.byteLength !== item.size) return false;
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') === item.hash;
  };
  const cache = await caches.open(name);
  const saved = await cache.match(key);
  if (await correct(saved)) return saved;
  const fresh = await fetch(key, { cache: 'reload' });
  if (!(await correct(fresh))) return Response.error();
  // A repair restores identical bytes. Never substitute a newer file.
  await cache.put(key, fresh.clone()).catch(() => {});
  return fresh;
}

async function verified(name, key, request) {
  const id = name + '|' + key;
  if (!reading.has(id))
    reading.set(
      id,
      readAsset(name, key, request).finally(() => reading.delete(id))
    );
  return (await reading.get(id)).clone();
}

async function retire(index) {
  // Snapshot the pins first. The navigation request can create a new client
  // before it appears in clients.matchAll. Keep very recent pins until a
  // later cleanup so two overlapping navigations cannot unpin one another.
  const keys = await index.keys();
  const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'all' });
  const ids = new Set(clients.map((c) => c.id));
  const used = new Set();
  const selected = await index.match(root + 'selected');
  if (selected) used.add(await selected.text());
  for (const key of keys) {
    if (!key.url.startsWith(root + 'client/')) continue;
    const id = key.url.slice((root + 'client/').length);
    const pinned = await index.match(key);
    if (!pinned) continue;
    const age = Date.now() - Number(pinned.headers.get('X-Pinned') || 0);
    if (!ids.has(id) && age > 30000) await index.delete(key);
    else used.add(await pinned.text());
  }
  for (const key of keys) {
    if (!key.url.startsWith(root + 'retired/')) continue;
    const ref = await index.match(key);
    if (!ref) continue;
    const name = await ref.text();
    if (name.startsWith(prefix) && !used.has(name)) {
      inventories.delete(name);
      await caches.delete(name);
      await index.delete(key);
    }
  }
  for (const id of firstDownloads.keys()) if (!ids.has(id)) firstDownloads.delete(id);
}

self.addEventListener('fetch', (e) => {
  const href = e.request.url;
  if (e.request.method !== 'GET' || !href.startsWith(root) || href === root + 'release.json') return;
  const nav = e.request.mode === 'navigate';
  // Update and repair fetches must never loop back to an older version.
  if (!nav && e.request.cache === 'reload') return;
  const stage = firstDownloads.get(e.clientId);
  if (!nav && stage?.urls.has(href)) {
    e.respondWith(download(stage, e.request));
    return;
  }
  const index = caches.open(meta);
  if (nav) e.waitUntil(index.then(retire).catch(() => {}));
  e.respondWith(
    (async () => {
      const db = await index;
      let pinned = !nav && e.clientId && (await db.match(root + 'client/' + e.clientId));
      if (!pinned) pinned = await db.match(root + 'selected');
      if (!pinned) return fetch(e.request);
      const cache = await pinned.text();
      if (e.resultingClientId) await pin(db, e.resultingClientId, cache);
      return verified(cache, nav ? root + 'index.html' : href, e.request);
    })()
  );
});
