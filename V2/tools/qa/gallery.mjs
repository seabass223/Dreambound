// Build a file:// viewer of real, unaltered screenshots. Keep this outside
// the game release so the extra PNGs never become a game download.
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import sharp from 'sharp';

const titles = {
  trail: 'The glass dome',
  bed: 'The cabin',
  garden: 'By the campfire',
  tower: 'Pines below the tower',
  hatch: 'The bunker door',
  stairwell: 'The stairs',
  hub: 'The junction',
  machinery: 'The generator',
  sleepers: 'Oak steps',
  hairpin: 'Around the hairpin',
  descent: 'Looking back down',
  mineTrail: 'The mine trail',
  mountain: 'The observatory',
  study: 'Inside the observatory',
  reeds: 'At the water’s edge',
  shallows: 'The shallows',
  bankStone: 'Stones at the bank',
  whitewater: 'The rapids',
  creekBend: 'A bend in the creek',
  river: 'Upstream',
  redwood: 'The old sequoia',
  gorge: 'The falls',
  tunnel: 'The passage',
  source: 'The spring',
  ravine: 'Under the rim',
};
// An optional second set isolates the last material and geometry changes.
// Each folder remains a standalone offline gallery.
const gallery = process.env.GALLERY_SET || 'single';
assert.ok(['single', 'editions', 'islands'].includes(gallery));
const notes = {
  sleepers: 'Look at the iron pins and the grain along each step.',
  hairpin: 'Follow the tapered boards around the inside of the bend.',
  descent: 'Follow the worn gravel down the slope.',
  mineTrail: 'See how the grass meets the edges of the path.',
  shallows: 'Look for the dark band where the water meets the rocks.',
  bankStone: 'Check where the stones meet the sloping bank.',
  whitewater: 'Compare the foam where the water picks up speed.',
  creekBend: 'Trace the wakes around the stones in the shallows.',
};
const [original, remaster, destination, selection] = process.argv.slice(2);
if (!destination) throw new Error('Usage: node tools/qa/gallery.mjs original/ remaster/ output/ [trail,bed,…]');
const output = resolve(destination);
const folders = [resolve(original), resolve(remaster)];
assert.ok(!folders.includes(output) && folders[0] !== folders[1], 'Supply three different directories');
const read = async (dir) => JSON.parse(await readFile(join(dir, 'views.json'), 'utf8'));
const [a, b] = await Promise.all(folders.map(read));
if (gallery === 'islands') {
  for (const capture of [a, b]) assert.match(capture.boot?.release, /^\d{13}$/);
  assert.notEqual(a.boot.release, b.boot.release);
}
const ids = selection ? selection.split(',') : Object.keys(titles).filter((k) => a[k] && b[k]);
assert.ok(ids.length > 1 && new Set(ids).size === ids.length);
await mkdir(join(output, 'images'), { recursive: true });
const views = [];
const costs = ['location,edition,width,height,aa,sample,calls,triangles,scene,shadows,reflection,post'];
for (const id of ids) {
  assert.ok(Object.hasOwn(titles, id) && a[id]?.view && b[id]?.view, 'Need matching camera records for ' + id);
  const { aa: before, ...left } = a[id].view;
  const { aa: after, ...right } = b[id].view;
  for (const key of ['position', 'orientation', 'phase', 'fov', 'width', 'height', 'samples']) {
    const x = [left[key]].flat(),
      y = [right[key]].flat();
    assert.ok(
      x.length === y.length && x.every((n, i) => Math.abs(n - y[i]) < 1e-6),
      'Different ' + key + ' at ' + id + '  ' + x + ' vs ' + y
    );
  }
  const entry = { name: titles[id], id, ...left, aa: [before, after], remasterBuild: b.boot?.release };
  if (gallery === 'islands') {
    assert.equal(before, after, 'Different antialiasing at ' + id);
    entry.earlierBuild = a.boot.release;
    entry.note = notes[id];
  }
  for (const [i, dir] of folders.entries()) {
    const source = join(dir, id + '.png');
    const data = await sharp(source).metadata();
    assert.equal(data.format, 'png');
    assert.equal(data.width, left.width);
    assert.equal(data.height, left.height);
    assert.equal(data.width * 9, data.height * 16);
    const filename = id + (i ? '-remaster.png' : '-original.png');
    const dest = join(output, 'images', filename);
    await copyFile(source, dest);
    assert.ok((await readFile(source)).equals(await readFile(dest)), 'Screenshot changed in transit');
    entry[i ? 'remaster' : 'original'] = 'images/' + filename;
    const shot = i ? b[id] : a[id];
    for (const [n, render] of [
      [1, shot.first],
      [left.samples, shot.repeat],
    ]) {
      if (!render) continue;
      const { calls, triangles } = render.total;
      const passes = ['scene', 'shadow', 'reflections', 'post'].map((k) => render.passes[k]?.triangles || 0);
      assert.equal(
        Object.values(render.passes).reduce((sum, pass) => sum + pass.calls, 0),
        calls,
        'Unaccounted draw in ' + filename
      );
      assert.equal(
        passes.reduce((sum, value) => sum + value, 0),
        triangles,
        'Unaccounted geometry in ' + filename
      );
      costs.push(
        [id, i ? 'remaster' : entry.earlierBuild || 'original', left.width, left.height, entry.aa[i], n, calls, triangles, ...passes].join(
          ','
        )
      );
    }
  }
  if (views.length)
    assert.deepEqual([left.width, left.height, entry.aa], [views[0].width, views[0].height, views[0].aa]);
  views.push(entry);
}
await mkdir(join(output, 'fonts'), { recursive: true });
for (const file of ['interface.woff2', 'title.woff2', 'Manrope.txt', 'Cinzel.txt'])
  await copyFile(join('public/fonts', file), join(output, 'fonts', file));
const credits = (await readFile('ART.md', 'utf8'))
  .split('## Rebuilding optional assets')[0]
  .replaceAll('public/fonts/', 'fonts/')
  .trim();
await writeFile(join(output, 'Credits.md'), credits + '\n');
let page = await readFile(new URL('./gallery.html', import.meta.url), 'utf8');
// Local HTML files may have isolated origins. Embed the small typefaces
// so a browser's font CORS policy cannot change this layout after unzip.
for (const name of ['title', 'interface']) {
  const font = 'fonts/' + name + '.woff2';
  const data = await readFile(join(output, font));
  page = page.replace(font, 'data:font/woff2;base64,' + data.toString('base64'));
}
await writeFile(
  join(output, 'index.html'),
  page.replace('/* CAPTURES */ []', () => JSON.stringify(views))
    .replace("'/* SET */'", JSON.stringify(gallery))
);
await writeFile(join(output, 'cameras.json'), JSON.stringify(views, null, 2) + '\n');
await writeFile(join(output, 'workload.csv'), costs.join('\n') + '\n');
console.log('PASS', views.length, 'identical cameras, phase, dimensions and original PNG copies', views[0].aa);
