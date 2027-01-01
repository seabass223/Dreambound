// Local checks for the Azure staging path. No credentials or uploads.
import assert from 'node:assert/strict';
import { preparePacked, readPacked } from '../deploy/packed.mjs';

const files = await readPacked();
const staged = preparePacked(files).files;
assert.equal(staged.length, files.length);
for (const [i, f] of staged.entries()) {
  assert.equal(f.rel, files[i].rel);
  assert.equal(f.body, files[i].body);
  assert.equal(f.encoding, undefined);
}
assert.ok(staged.some((f) => f.rel.endsWith('.png') && f.type === 'image/webp'));
assert.ok(staged.some((f) => f.rel.endsWith('.glb') && f.type === 'application/octet-stream'));
assert.throws(() => preparePacked([...files, { rel: 'extra', body: Buffer.alloc(0) }]), /inventory/);
assert.throws(() => preparePacked(files.filter((f) => f.rel !== 'sw.js')), /Missing sw.js/);
const inventory = files.find((f) => f.rel === 'release.json');
const plan = JSON.parse(inventory.body);
inventory.body = Buffer.from(JSON.stringify({ ...plan, version: plan.version + 1 }));
assert.throws(() => preparePacked(files), /same build/);
inventory.body = Buffer.from(JSON.stringify(plan));
const pack = files.find((f) => f.rel.endsWith('.js.bin'));
pack.body[pack.body.length - 1] ^= 1;
assert.throws(() => preparePacked(files), /File differs/);
console.log('PASS portable stage, exact bytes, media types, inventory, version and corruption detection');
