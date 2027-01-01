// Reproduce the downloadable edition from a tested portable release.
// The optional device check is beside the game, outside its service worker.
import { readFile, writeFile } from 'node:fs/promises';
import { zipSync, unzipSync } from 'three/addons/libs/fflate.module.js';
import { preparePacked, readPacked } from './packed.mjs';

const path = process.argv[2];
if (!path?.endsWith('.zip')) throw Error('Usage: node tools/deploy/download.mjs ../Dreambound-play.zip');
const { files } = preparePacked(await readPacked());
const source = (name) => readFile(new URL(name, import.meta.url));
const art = (await source('../../ART.md')).toString().split('## Rebuilding optional assets')[0];
const contents = {
  'Play.txt': await source('Play.txt'),
  'Credits.md': Buffer.from(art.trimEnd().replaceAll('public/', 'Dreambound/') + '\n'),
};
for (const file of ['index.html', 'device.css', 'device.js', 'readings.js', 'scenes.js'])
  contents['Device/' + file] = await source('../qa/device/' + file);
for (const { rel, body } of files) contents['Dreambound/' + rel] = body;
const data = Object.fromEntries(
  Object.entries(contents).map(([key, bytes]) => [
    key,
    /\.(html|css|js|json|webmanifest|txt|md|svg)$/.test(key) ? bytes : [bytes, { level: 0 }],
  ])
);
const archive = zipSync(data, { level: 6 });
const decoded = unzipSync(archive);
for (const [key, bytes] of Object.entries(contents)) {
  if (!decoded[key] || !bytes.equals(decoded[key])) throw Error('Archive mismatch at ' + key);
}
await writeFile(path, archive, { flag: 'wx' });
console.log('Verified and wrote', Object.keys(contents).length, 'files in', path, archive.length, 'bytes');
