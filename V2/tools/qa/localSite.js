// Some browser backends allow service workers to contact the server
// even after their page goes offline. Stop our listener altogether so
// the second navigation and every request in play must use local data.
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { preparePacked, readPacked } from '../deploy/packed.mjs';

export async function localSite(directory, prefix) {
  const { files } = preparePacked(await readPacked(resolve(directory)));
  const paths = new Map(files.map((f) => [f.rel, f]));
  const hosted = paths.get('index.html').body.includes('<base href="/v2/">');
  prefix ??= hosted ? '/v2/' : '/Dreambound/';
  const mime = {
    '.js': 'text/javascript',
    '.html': 'text/html',
    '.css': 'text/css',
    '.webmanifest': 'application/manifest+json',
    '.woff2': 'font/woff2',
    '.json': 'application/json',
    '.flac': 'audio/flac',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.ico': 'image/x-icon',
  };
  const counts = new Map();
  let bytes = 0;
  const server = createServer((req, res) => {
    let url = req.url.split('?')[0];
    // Azure serves the directory index at both spellings.
    if (hosted && url === '/v2') url = '/v2/';
    const key = url.slice(prefix.length) || 'index.html';
    const file = paths.get(key);
    if (req.method !== 'GET' || !url.startsWith(prefix) || !file) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('Content-Type', file.type || mime[extname(key)] || 'application/octet-stream');
    res.setHeader('Content-Length', file.body.length);
    // Require revalidation on streamed GLBs. With no-store Chromium
    // can signal ERR_ABORTED in DevTools after all bytes have been
    // read and their hashes verified, including without a worker.
    // The launcher and all other files stay out of the HTTP cache.
    res.setHeader('Cache-Control', key.endsWith('.glb') ? 'no-cache' : 'no-store');
    res.once('finish', () => {
      counts.set(key, (counts.get(key) || 0) + 1);
      bytes += file.body.length;
    });
    res.end(file.body);
  });
  await new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', ok);
  });
  return {
    hosted,
    origin: 'http://127.0.0.1:' + server.address().port + prefix,
    async stop() {
      if (!server.listening) return;
      const stopped = new Promise((ok) => server.close(ok));
      server.closeAllConnections();
      await stopped;
      const duplicates = [...counts].filter(([, n]) => n > 1);
      const missing = [...paths.keys()].filter((k) => !counts.has(k));
      paths.clear();
      return { bytes, unique: counts.size, duplicates, missing };
    },
  };
}
