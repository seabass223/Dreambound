// Build from complete GLBs with the same transforms, colour and UV seams
// as the game. Never put a cached range on a mesh with a new topology.
import { buildHeadless } from '../regress/world.mjs';
import { MeshoptEncoder } from 'meshoptimizer';
import { writeFile, readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';

// Source geometry is live only for this build. The output of a far
// simplification is compacted in place immediately, so take a copy.
const baked = [];
const rangeBook = {
  record(g, kind, out) {
    baked.push({
      g: { index: g.index, attributes: { position: g.attributes.position } },
      kind,
      indices: out.slice(),
    });
  },
};
const { ctx, imp } = await buildHeadless({ rangeBook, renderGeometry: true });
const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
await MeshoptDecoder.ready;
const { identify, unpackRanges } = await imp('render/rangeBook.js');
const { shadowGeometry } = await imp('render/shadowGeometry.js');
await MeshoptEncoder.ready;
const payload = [],
  models = [],
  source = [];
let original = 0,
  upload = 0,
  bytes = 0;
const t = process.threadCpuUsage();
const ids = new Set();
function encode(m, levels, kind = 'shadow') {
  const { geometry: g } = m;
  const { low, mid, wide } = levels;
  const key = identify(g, kind);
  if (ids.has(key)) return;
  ids.add(key);
  const full = g.index.count,
    points = g.attributes.position.count;
  const ordered = kind !== 'shadow';
  const entry = { key, points, full, levels: [], ordered };
  for (const { indices, metres } of [{ indices: low, metres: 0 }, mid, wide].filter(Boolean)) {
    const data = new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength);
    // Preserve the precise corner order for material and vertex compaction.
    const write = ordered ? MeshoptEncoder.encodeIndexSequence : MeshoptEncoder.encodeIndexBuffer;
    const packed = write(data, indices.length, indices.BYTES_PER_ELEMENT);
    entry.levels.push({ metres, count: indices.length, span: packed.length });
    payload.push(packed);
    bytes += packed.length;
  }
  models.push(entry);
  source.push({ m, g, levels, kind });
  const count = entry.levels.reduce((x, l) => x + l.count, full);
  original += g.index.array.BYTES_PER_ELEMENT * count;
  upload += (points <= 65535 ? 2 : 4) * count;
  if (mid && !wide) console.log(m.name, m.material.name, full / 3, '→', mid.indices.length / 3);
  if (wide)
    console.log(
      m.name,
      full / 3,
      '→',
      mid.indices.length / 3,
      '→',
      wide.indices.length / 3,
      'at error',
      wide.metres
    );
}
const stats = shadowGeometry(ctx.surface, null, encode);
const cpu = process.threadCpuUsage(t);
console.log('shadow records', models.length, 'bytes', bytes);
for (const { g, kind, indices } of baked) encode({ geometry: g }, { low: indices }, kind);
console.log('island streams', baked.length, 'total', models.length, 'bytes', bytes);
const head = Buffer.from(JSON.stringify({ version: 2, models }), 'utf8');
const n = Buffer.alloc(4);
n.writeUInt32LE(head.length);
const raw = Buffer.concat([n, head, ...payload]);
const out = process.env.RANGES || 'public/models/ranges.bin';
if (process.argv.includes('--check')) assert.ok(raw.equals(await readFile(out)), 'Rebuild geometry ranges');
else await writeFile(out, raw, { flag: 'wx' });
const cold = process.threadCpuUsage();
const data = unpackRanges(new Uint8Array(raw).buffer);
const reads = source.map(({ g, kind }) => data.read(g, kind));
const warm = process.threadCpuUsage(cold);
assert.equal(data.used, source.length);
let corners = 0,
  shifted = 0;
for (let j = 0; j < source.length; ++j) {
  const { levels, g } = source[j];
  const decoded = reads[j];
  for (const label of ['low', 'mid', 'wide']) {
    const target = levels[label]?.indices || levels[label],
      got = decoded[label]?.indices || decoded[label];
    if (!target) {
      assert.ok(!got);
      continue;
    }
    assert.ok(got && got.length === target.length);
    for (let i = 0; i < got.length; i += 3) {
      const a = got[i],
        b = got[i + 1],
        c = got[i + 2];
      const d = target[i],
        e = target[i + 1],
        f = target[i + 2];
      if (a !== d || b !== e || c !== f) {
        assert.ok((a === e && b === f && c === d) || (a === f && b === d && c === e));
        assert.equal(source[j].kind, 'shadow');
        shifted++;
      }
      corners += 3;
    }
  }
}
console.log('PASS cached levels', {
  count: models.length,
  source: stats.meshes,
  raw: raw.length,
  gzip: gzipSync(raw, { level: 9 }).length,
  original,
  upload,
  corners,
  shifted,
  cpu_ms: Math.round(cpu.user / 1000),
  read_ms: Math.round(warm.user / 1000),
});
