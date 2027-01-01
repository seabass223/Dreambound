// Compare uploaded pose rows with the original three-level rotation
// order across every real driver and all four switch states.
import * as T from 'three';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createRig, collectParts, updateRig, partIndex } from '../../src/render/rig.js';
import { Rng } from '../../src/core/rng.js';
import assert from 'node:assert/strict';
const rng = new Rng(33754);
const actual = new T.Vector3(),
  expected = actual.clone(),
  source = actual.clone(),
  offset = actual.clone();
for (const name of ['cave', 'observatory']) {
  const bytes = await readFile('public/models/' + name + '.glb');
  const asset = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
    ''
  );
  const root = asset.scene;
  root.updateMatrixWorld();
  const rig = createRig(),
    { parts, partOf } = collectParts(root, rig);
  assert.equal(parts.length, name === 'cave' ? 9 : 26);
  const all = parts.map(() => []);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const n = partIndex(o, partOf);
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 17)
      all[n].push(new T.Vector3().fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld));
  });
  const rows = rig.uJoint.value;

  let checked = 0,
    worst = 0;
  for (let j = 0; j < 137; j++) {
    const yaw = rng.float(-60, 60),
      pitch = rng.float(0.04, 1.15);
    for (let i = 1; i < parts.length; i++) {
      const p = parts[i];
      assert.ok(p.parent < i);
      if (j % 5 === 0 && p.driver !== 'yaw') continue;
      const a =
        { yaw, pitch, wind: j * 0.074, door: (j % 17) / 16, hatch: (j % 9) / 8 }[p.driver] ?? rng.float(-0.7, 0.7);
      if (p.slide) {
        rig.uRigT.value[i].set(p.slide.x, p.slide.y, p.slide.z, 0).multiplyScalar(a * p.ratio);
      } else {
        rig.uRigP.value[i].w = a * (p.ratio ?? 1);
      }
    }
    updateRig(rig);
    const prev = rows.slice();
    updateRig(rig);
    assert.ok(!rig.dirty.some(Boolean));
    assert.deepEqual(rows, prev);
    for (let i = 0; i < parts.length; i++) {
      const samples = all[i];
      for (let k = 0; k < 85; k++) {
        const point = k < 68;
        if (point && samples.length) source.copy(samples[Math.floor(rng.next() * samples.length)]);
        else source.set(rng.next() - 0.5, rng.next() - 0.5, rng.next() - 0.5).normalize();
        expected.copy(source);
        let id = i;
        for (let level = 0; level < 3 && id; level++) {
          const p = parts[id];
          if (point) expected.sub(p.pivot);
          expected.applyAxisAngle(p.axis, rig.uRigP.value[id].w);
          if (point) expected.add(p.pivot).add(offset.copy(rig.uRigT.value[id]));
          id = p.parent;
        }
        assert.equal(id, 0);
        const a = source.x,
          b = source.y,
          c = source.z;
        const value = (q) => rows[q] * a + rows[q + 1] * b + rows[q + 2] * c + (point ? rows[q + 3] : 0);
        actual.set(value(12 * i), value(12 * i + 4), value(12 * i + 8));
        worst = Math.max(worst, expected.distanceTo(actual));
        checked++;
      }
    }
  }
  assert.ok(worst < 0.000002);
  console.log('PASS', name, { joints: parts.length - 1, checked, worst });
}
