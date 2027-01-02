// Portable static distribution, served under any path. No server-specific
// Content-Encoding or Azure dependencies. Keep npm run build for deployment.
import { build } from 'vite';
import { readFile, writeFile, mkdir, readdir, rename, stat } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { stage } from '../deploy/compress.mjs';
import path from 'node:path';

const out = 'dist-release';
const hash = (data) => createHash('sha256').update(data).digest('hex');
const gzip = (bytes) => {
  const gz = gzipSync(bytes, { level: 9 });
  if (!gunzipSync(gz).equals(bytes)) throw Error('Failed gzip round-trip');
  return Buffer.concat([Buffer.from('IMW1'), gz]);
};
const here = (file) => path.join(out, file);
// Inventory names are URL paths, including on Windows. The worker and
// model packing filters below must see exactly the same names as the SW.
const files = async () =>
  (await readdir(out, { recursive: true })).map((name) => name.split(path.sep).join('/')).sort();
await build({
  base: './',
  build: { outDir: out, emptyOutDir: true, rolldownOptions: { output: { codeSplitting: false } } },
});
const sizes = async () => {
  let n = 0;
  for (const f of await files()) {
    const st = await stat(here(f));
    if (st.isFile()) n += st.size;
  }
  return n;
};
const raw = await sizes();
const version = Date.now();
let html = await readFile(here('index.html'), 'utf8');
// Azure serves the same HTML at /v2 and /v2/. Set the base before the
// browser can preload styles or images from the original game at /.
if (process.argv.includes('--v2-site')) {
  const head = await readFile('tools/release/v2-head.html', 'utf8');
  html = html.replace('<head>', () => '<head>\n' + head);
}
const entry = html.match(/<script type="module"[^>]*src="\.\/(assets\/index-.*?\.js)"><\/script>/);
if (!entry) throw Error('Missing game module');
const js = await readFile(here(entry[1]));
const pack = gzip(js);
const key = entry[1] + '.bin';
await rename(here(entry[1]), here(key));
await writeFile(here(key), pack);
// Workers are stand-alone Vite bundles. Keep them in individual archives
// so a gameplay edit can reuse them byte for byte across installations.
const workers = [];
for (const rel of await files()) {
  if (!/^assets\/[^/]+\.worker-[^/]+\.js$/.test(rel)) continue;
  const file = path.basename(rel);
  if (!js.includes(file)) throw Error('Untracked worker ' + rel);
  const packed = gzip(await readFile(here(rel)));
  await rename(here(rel), here(rel + '.bin'));
  await writeFile(here(rel + '.bin'), packed);
  workers.push({ file, key: rel + '.bin', hash: hash(packed) });
}
// Keep full linear precision in the roughness levels of the room probe.
for (const name of ['observatory','cabin-light','ranges']) {
  const roomFile = here('models/'+name+'.bin');
  await writeFile(roomFile, gzip(await readFile(roomFile)));
}
// Lossless re-encoding the original AO atlases can take minutes. Only
// reuse a result when the recipe, the input and the stored output match.
const cacheDir = 'node_modules/.cache/dreambound';
await mkdir(cacheDir, { recursive: true });
const recipe = hash(await readFile('tools/deploy/compress.mjs'));
const prior = await readFile(cacheDir + '/cache.json', 'utf8')
  .then(JSON.parse)
  .catch(() => null);
const entries = {};
let reused = 0;
for (const rel of await files()) {
  if (!rel.startsWith('models/') || !/\.(png|glb|jpg)$/.test(rel)) continue;
  const body = await readFile(here(rel));
  const input = hash(body);
  const hit = prior?.recipe === recipe && prior.entries[rel];
  let data;
  // Preserve the sign of zero in the End mechanism's authored JSON
  // rotation axes. JSON serialization by glTF Transform normalizes -0.
  if (rel === 'models/endprops.glb') data = gzip(body);
  else if (hit?.input === input && /^[0-9a-f]{64}$/.test(hit.id)) {
    const stored = await readFile(path.join(cacheDir, hit.id)).catch(() => null);
    if (stored && hash(stored) === hit.id) {
      data = stored;
      reused++;
    }
  }
  if (!data) {
    const staged = await stage([{ rel, body }], {
      meshopt: 'lossless',
      textures: 'webp-lossless',
      textureInclude: ['**/*'],
      textureExclude: [],
      encode: 'none',
    });
    data = staged.files[0].body;
    if (rel.endsWith('.glb')) {
      const packed = gzip(data);
      if (packed.length < data.length) data = packed;
    }
    if (data.length >= body.length) data = body;
    await writeFile(path.join(cacheDir, hash(data)), data);
  }
  entries[rel] = { input, id: hash(data) };
  if (data.length < body.length) await writeFile(here(rel), data);
}
await writeFile(cacheDir + '/cache.json', JSON.stringify({ recipe, entries }));
const fallback = await build({
  configFile: false,
  logLevel: 'silent',
  build: {
    write: false,
    lib: { entry: 'tools/release/fallback.js', formats: ['es'] },
    minify: true,
  },
});
await writeFile(here('inflate.js'), fallback[0].output[0].code);
const launcher = await readFile('tools/release/launch.js', 'utf8');
const manifest = { version, key, hash: hash(pack), module: entry[1], workers };
html = html.replace(
  entry[0],
  () => '<script type="module">\nconst release=' + JSON.stringify(manifest) + ';\n' + launcher + '\n</script>'
);
await writeFile(here('index.html'), html);
await writeFile(here('sw.js'), await readFile('tools/release/sw.js'));
const inventory = [];
for (const rel of await files()) {
  if (!(await stat(here(rel))).isFile()) continue;
  const bytes = await readFile(here(rel));
  inventory.push({ path: rel, hash: hash(bytes), size: bytes.length });
}
const total = inventory.reduce((n, item) => n + item.size, 0);
const json = JSON.stringify({ version, total, files: inventory });
await writeFile(here('release.json'), json);
console.log({ raw, packed: await sizes(), offline: total, reused, version, files: inventory.length });
