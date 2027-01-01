// Round-trip the six baked layers and exercise every clock interval,
// including the two seams at phase zero and the middle of the night.
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { unpackModel } from '../../src/core/unpack.js';
import { CABIN_PHASES, lightSlice, cabinVolume, bindCabinLight } from '../../src/render/cabinLight.js';
const file = await readFile('public/models/cabin-light.bin');
const pack = Buffer.concat([Buffer.from('IMW1'), gzipSync(file)]);
const clean = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const decoded = await unpackModel(clean(pack));
assert.deepEqual(Buffer.from(decoded), file);
const layer = 336 * 256,
  n = CABIN_PHASES.length;
assert.equal(file.length, layer * n * 4);
assert.throws(() => cabinVolume(decoded.slice(4)));
const map = cabinVolume(decoded);
assert.equal(map.image.depth, n);
assert.equal(map.type, T.UnsignedInt5999Type);
assert.ok(map.isData3DTexture && !map.flipY && !map.generateMipmaps);
assert.equal(map.mapping, T.CubeUVReflectionMapping);
assert.equal(map.wrapR, T.RepeatWrapping);
assert.equal(map.colorSpace, T.LinearSRGBColorSpace);
const values = [];
for (let i = 0; i < n; i++) {
  const phase = CABIN_PHASES[i];
  assert.ok(Math.abs(lightSlice(phase) - (i + 0.5) / n) < 1e-5);
  let max = 0,
    sum = 0;
  for (const p of map.image.data.subarray(i * layer, (i + 1) * layer)) {
    for (let k = 0; k < 3; k++) {
      const v = ((p >>> (k * 9)) & 511) * 2 ** ((p >>> 27) - 24);
      sum += v;
      max = Math.max(max, v);
    }
  }
  const mean = sum / (3 * layer);
  assert.ok(mean > 0.0001 && mean < 1 && max > 0.37 && max < 128);
  values.push({ phase, mean, max });
}
const room = new T.Group(),
  m = new T.MeshStandardMaterial({ envMap: map });
room.add(new T.Mesh(new T.BoxGeometry(), m));
const update = bindCabinLight(room);
const program = { uniforms: {}, fragmentShader: T.ShaderLib.standard.fragmentShader };
m.onBeforeCompile(program);
assert.match(program.fragmentShader, /uniform sampler3D envMap/);
assert.equal((program.fragmentShader.match(/textureLod\(envMap,vec3/g) || []).length, 2);
assert.doesNotMatch(program.fragmentShader, /sampler2D envMap/);
for (const phase of [0.611, 0.62, 0.7, 0.769, 0.8, 0.92]) {
  assert.ok(Math.abs((lightSlice(phase) % 1) - 0.5 / n) < 1e-6);
}
let before = lightSlice(0);
for (let step = 0; step <= 10000; step++) {
  const phase = step / 10000;
  update({ phase });
  const x = program.uniforms.uRoom.value;
  const delta = (x - before + 1) % 1;
  assert.ok(delta < 0.0006);
  before = x;
}
console.log(values);
console.log('PASS cabin clock interpolation and radiance archive', file.length, pack.length);
