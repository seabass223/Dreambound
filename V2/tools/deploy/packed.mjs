// A portable build already has its final bytes. Do not re-encode its maps
// or set Content-Encoding on the packs. Their decoder lives in the game.
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function readPacked(root = fileURLToPath(new URL('../../dist-release/', import.meta.url))) {
  const files = [];
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files.push({ rel: relative(root, path).split(sep).join('/'), body: await readFile(path) });
  }
  return files.sort((a, b) => a.rel.localeCompare(b.rel, 'en'));
}

export function preparePacked(files) {
  const bodies = new Map(files.map(({ rel, body }) => [rel, body]));
  const required = (name) => {
    const data = bodies.get(name);
    if (!data) throw Error('Missing ' + name + ' in dist-release');
    return data;
  };
  const plan = JSON.parse(required('release.json'));
  const entry = required('index.html')
    .toString()
    .match(/const release=(\{[^\n]+\});/);
  const app = entry && JSON.parse(entry[1]);
  if (!Number.isSafeInteger(plan.version) || app?.version !== plan.version)
    throw Error('The launcher and release inventory must describe the same build');
  required('sw.js');
  required('site.webmanifest');
  const seen = new Map();
  let size = 0;
  for (const item of plan.files) {
    const name = item.path;
    if (seen.has(name) || name === 'release.json') throw Error('Unexpected inventory entry ' + name);
    const body = required(name);
    if (body.length !== item.size || createHash('sha256').update(body).digest('hex') !== item.hash)
      throw Error('File differs from release.json at ' + name);
    seen.set(name, item.hash);
    size += body.length;
  }
  if (size !== plan.total || files.length !== seen.size + 1 || bodies.size !== files.length)
    throw Error('The inventory does not match the complete contents of dist-release');
  for (const pack of [app, ...app.workers]) {
    if (!seen.has(pack.key) || seen.get(pack.key) !== pack.hash)
      throw Error('Unverified launcher pack ' + pack.key);
  }
  return {
    sum: {},
    files: files.map(({ rel, body }) => {
      // A losslessly packed model image retains its original URL.
      const header = body.toString('latin1', 0, 12);
      if (header.startsWith('RIFF') && header.endsWith('WEBP')) return { rel, body, type: 'image/webp' };
      if (header.startsWith('IMW1')) return { rel, body, type: 'application/octet-stream' };
      return { rel, body };
    }),
  };
}
