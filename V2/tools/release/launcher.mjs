// Reissue only the inline installer for an already tested game. No rebuild
// of the game module (including its debug timestamp), workers or art.
// Read the local dist-release, write a fresh sibling and leave the original
// in place. Run the normal build for any change outside launch.js.
import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { join, resolve, relative, dirname, basename, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preparePacked, readPacked } from '../deploy/packed.mjs';

const name = process.argv[2];
if (!name) throw Error('Usage: node tools/release/launcher.mjs new-directory');
const source = await realpath(fileURLToPath(new URL('../../dist-release/', import.meta.url)));
const output = join(await realpath(dirname(resolve(name))), basename(resolve(name)));
const rel = relative(source, output);
if (rel !== '..' && !rel.startsWith('..' + sep)) throw Error('Choose a new folder outside dist-release');
const files = await readPacked();
preparePacked(files);
const entry = files.find((f) => f.rel === 'index.html');
const inventory = files.find((f) => f.rel === 'release.json');
const plan = JSON.parse(inventory.body);
const launcher = await readFile(new URL('launch.js', import.meta.url), 'utf8');
const page = entry.body.toString();
const tag = /<script type="module">\nconst release=(\{[^\n]+\});\n([\s\S]*?)\n<\/script>/;
const old = page.match(tag);
if (!old || /<\/script/i.test(launcher)) throw Error('Expected a single inline launch script');
if (old[2] === launcher) throw Error('The launcher is already current');
const release = JSON.parse(old[1]);
const version = Date.now();
if (version <= plan.version) throw Error('The new release must be later than the existing one');
release.version = plan.version = version;
entry.body = Buffer.from(
  page.replace(
    tag,
    () => '<script type="module">\nconst release=' + JSON.stringify(release) + ';\n' + launcher + '\n</script>'
  )
);
const record = plan.files.find((item) => item.path === entry.rel);
plan.total += entry.body.length - record.size;
record.size = entry.body.length;
record.hash = createHash('sha256').update(entry.body).digest('hex');
inventory.body = Buffer.from(JSON.stringify(plan));
preparePacked(files);
await mkdir(output);
for (const file of files) {
  const path = join(output, file.rel);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, file.body, { flag: 'wx' });
}
console.log({ version, offline: plan.total, update: record.size, reused: plan.files.length - 1 });
