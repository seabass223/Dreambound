// Optional re-bake using the CC0 1k glTF downloads listed in ART.md.
// Input layout: <collection>/<id>/<id>.gltf + original .bin & textures/
// and <id>/textures/alpha.jpg for foliage (periwinkle uses Opacity).
import { NodeIO, Document } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
const collection = process.argv[2];
if (!collection) throw Error('Pass the extracted Poly Haven model directory.');
const out = 'public/pbr/woodland';
await mkdir(out, { recursive: true });
const io = new NodeIO(),
  doc = new Document(),
  scene = doc.createScene(),
  buffer = doc.createBuffer();
await MeshoptSimplifier.ready;
for (const [name, key, variant, budget, alpha] of [
  ['bracken', 'fern_02', 2, 770, true],
  ['outcrop', 'rock_moss_set_01', 2, 780, false],
  ['stump', 'tree_stump_01', 0, 1340, false],
  ['astilbe', 'shrub_03', 3, 750, true],
  ['vinca', 'periwinkle_plant', 1, 730, true],
  ['roots', 'pine_roots', 0, 690, false],
]) {
  const path = join(collection, key);
  const src = await io.read(join(path, key + '.gltf'));
  const primitive = src.getRoot().listMeshes()[variant].listPrimitives()[0];
  const p = primitive.getAttribute('POSITION').getArray();
  const uv = primitive.getAttribute('TEXCOORD_0').getArray();
  const indices = Uint32Array.from(primitive.getIndices().getArray());
  const [reduced, error] = MeshoptSimplifier.simplifyWithAttributes(
    indices,
    p,
    3,
    uv,
    2,
    [0.35, 0.35],
    null,
    budget * 3,
    0.023,
    ['Permissive', 'Prune']
  );
  const [remap, n] = MeshoptSimplifier.compactMesh(reduced);
  const result = doc.createPrimitive();
  for (const key of ['POSITION', 'NORMAL', 'TEXCOORD_0']) {
    const data = primitive.getAttribute(key);
    const a = data.getArray(),
      w = data.getElementSize(),
      packed = new Float32Array(n * w);
    for (let i = 0; i < remap.length; i++) {
      if (remap[i] < n) packed.set(a.subarray(i * w, i * w + w), remap[i] * w);
    }
    result.setAttribute(key, doc.createAccessor().setArray(packed).setType(data.getType()).setBuffer(buffer));
  }
  result.setIndices(doc.createAccessor().setArray(new Uint16Array(reduced)).setType('SCALAR').setBuffer(buffer));
  const mesh = doc.createMesh(name).addPrimitive(result);
  scene.addChild(doc.createNode(name).setMesh(mesh));
  const file = key + (name === 'roots' ? '_a' : '');
  for (const [src, dest] of [
    [file + '_diff_1k', 'map'],
    [file + '_nor_gl_1k', 'normal'],
    ...(alpha ? [['alpha', 'mask']] : []),
  ]) {
    await copyFile(join(path, 'textures', src + '.jpg'), join(out, name + '-' + dest + '.jpg'));
  }
  console.log(name, indices.length / 3, 'to', reduced.length / 3, 'triangles, error', error.toFixed(4));
}
await io.write('public/models/woodland.glb', doc);
