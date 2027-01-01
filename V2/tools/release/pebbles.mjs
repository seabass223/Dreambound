// Each original scatter mesh is an irregular polyhedron of flat faces.
// Project its support plane in a Fibonacci sequence of directions. Add the
// point with the largest support error and repeat until the shell covers
// every direction to within one 2K texel on the largest small stone.
import * as THREE from 'three';
import { makeRockGeometry } from '../../src/world/features.js';
import { writeFile, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
// Shadow-only pebble proxy. Pick the convex vertices whose removal would
// change the outline most, including the low edge next to the ground.
// The projector basis is arbitrary. A support plane at each direction
// bounds the silhouette seen by the shadow camera, including at dusk.
function pebbleHull(position) {
  const unique = [];
  const seen = new Set();
  const directions = [];
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3(),
    n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    a.fromBufferAttribute(position, i);
    const key = [a.x, a.y, a.z].join(',');
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(i);
    }
  }
  for (let i = 0; i < 4096; i++) {
    const z = (i + 0.5) / 2048 - 1,
      r = Math.sqrt(1 - z * z),
      phi = i * 2.399963229728653;
    directions.push(new THREE.Vector3(Math.cos(phi) * r, z, Math.sin(phi) * r));
  }
  const supports = directions.map((dir) => unique.map((k) => dir.dot(a.fromBufferAttribute(position, k))));
  const desired = supports.map((s) => Math.max(...s));
  const data = Float64Array.from(desired, (x) => -1.5);
  const selected = [];
  while (selected.length < 21) {
    let worst = -1,
      target = -1;
    for (let k = 0; k < directions.length; k++)
      if (desired[k] - data[k] > worst) {
        worst = desired[k] - data[k];
        target = k;
      }
    if (worst < 0.168 && selected.length >= 9) break;
    const source = supports[target].indexOf(desired[target]);
    selected.push(unique[source]);
    for (let k = 0; k < directions.length; k++) data[k] = Math.max(data[k], supports[k][source]);
  }
  const d = new THREE.Vector3(),
    tri = [];
  for (let i = 0; i < selected.length; i++) {
    a.fromBufferAttribute(position, selected[i]);
    for (let j = i + 1; j < selected.length; j++) {
      b.fromBufferAttribute(position, selected[j]).sub(a);
      for (let k = j + 1; k < selected.length; k++) {
        c.fromBufferAttribute(position, selected[k]).sub(a);
        n.crossVectors(b, c);
        if (n.lengthSq() < 0.000000001) continue;
        n.normalize();
        let hi = false,
          lo = false;
        for (let l = 0; l < selected.length && !(hi && lo); l++) {
          if (l === i || l === j || l === k) continue;
          const dot = n.dot(d.fromBufferAttribute(position, selected[l]).sub(a));
          if (dot >= 0) hi = true;
          else lo = true;
        }
        if (hi === lo) continue;
        tri.push(selected[i], selected[hi ? k : j], selected[hi ? j : k]);
      }
    }
  }
  return tri;
}
const out = new URL('../../src/world/pebbleHull.json', import.meta.url);
const hulls = [0, 1, 2].map((i) => pebbleHull(makeRockGeometry(300 + i, 1).attributes.position));
const data = '[\n' + hulls.map((h) => '  ' + JSON.stringify(h)).join(',\n') + '\n]\n';
if (process.argv.includes('--check')) assert.equal(data, await readFile(out, 'utf8'));
else await writeFile(out, data);
