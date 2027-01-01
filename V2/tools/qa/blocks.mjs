// Check the real meshes after the shadow ranges have been appended.
// Express the six clip inequalities independently in homogeneous coordinates.
// If all three corners fail the same inequality, no part of that triangle
// can contribute, even if the triangle spans the entire viewport.
import assert from 'node:assert/strict';

function side(m, p, id) {
  const x = p.getX(id),
    y = p.getY(id),
    z = p.getZ(id);
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  const u = m[0] * x + m[4] * y + m[8] * z + m[12];
  const v = m[1] * x + m[5] * y + m[9] * z + m[13];
  const q = m[2] * x + m[6] * y + m[10] * z + m[14];
  return +(u < -w) | ((u > w) << 1) | ((v < -w) << 2) | ((v > w) << 3) | ((q < -w) << 4) | ((q > w) << 5);
}

export async function checkBlocks({ ctx, imp, THREE }) {
  const { cullBatches, divide, select, stripSize } = await imp('render/blocks.js');
  const { poseOf, updateRig } = await imp('render/rig.js');
  const { camera, scene } = ctx;
  const callbacks = new Map();
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (o.isMesh) callbacks.set(o, o.onBeforeRender);
  });
  const stats = cullBatches(scene, camera);
  stats.walls = false; // The finer, view-dependent skirt has its own proof in wallFaces.mjs.
  assert.ok(stats.meshes >= 32 && stats.runs > 5000 && stats.triangles > 500000);
  const active = Array.from(callbacks.keys()).filter((o) => o.onBeforeRender !== callbacks.get(o));
  assert.equal(active.length, stats.meshes);
  const probe = camera.clone();
  const eyeReflection = probe.clone();
  eyeReflection.userData.cabinMirror = true;
  const clip = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  let removed = 0,
    retained = 0,
    moving = 0,
    empty = 0,
    reused = 0,
    shadows = 0,
    middle = 0;
  let shadowFull = 0,
    shadowDraw = 0,
    shadowPairs = 0;
  let driven = 0,
    changed = 0;
  let terrainHidden = 0,
    standIns = 0;
  const widths = new Set();
  for (const mesh of active) {
    const g = mesh.geometry;
    const { position: p, aPart } = g.attributes;
    const original = g.index;
    const { count: full } = g.drawRange;
    const rig = poseOf(mesh.material);
    const { pieces, size } = divide(g, stripSize(mesh), rig);
    const saved = rig?.uRigP.value.map((v) => v.w);
    const savedT = rig?.uRigT.value.map((v) => v.clone());
    function pose(j) {
      if (!rig) return;
      for (let i = 1; i < rig.parts.length; i++) {
        const p = rig.parts[i];
        if (p.slide)
          rig.uRigT.value[i].set(p.slide.x, p.slide.y, p.slide.z, 0).multiplyScalar(0.6 * Math.cos(j * 0.8 + i));
        else rig.uRigP.value[i].w = p.driver === 'az' ? 0.98 * j : 0.85 * Math.sin(i + j * 0.39);
      }
      updateRig(rig);
      changed++;
    }
    const world = g.boundingSphere.clone().applyMatrix4(mesh.matrixWorld);
    const reset = () => {
      assert.equal(g.index, original);
      assert.equal(g.drawRange.start, 0);
      assert.equal(g.drawRange.count, full);
    };
    const shadow = () => {
      mesh.onBeforeShadow();
      assert.equal(g.index, original);
      if (g.drawRange.start) {
        assert.equal(g.drawRange.start, full);
        assert.ok(g.drawRange.count > 0 && g.drawRange.start + g.drawRange.count <= original.count);
        shadows++;
      }
      mesh.onAfterShadow();
      reset();
    };
    const before = (view) => mesh.onBeforeRender(null, scene, view, g, mesh.material);
    const after = () => {
      mesh.onAfterRender();
      reset();
    };
    const draws = new Map();
    const terrain = mesh.name === 'cap' || mesh.name === 'cliff';
    if (terrain && mesh.name === 'cap') {
      const light = new THREE.OrthographicCamera(-55, 55, 55, -55, 1, 400);
      const v1 = new THREE.Vector3(),
        v2 = new THREE.Vector3(),
        v3 = new THREE.Vector3(),
        dir = new THREE.Vector3();
      const inv = new THREE.Matrix4().copy(mesh.matrixWorld).invert();
      const cast = (side = THREE.BackSide, source = g) =>
        mesh.onBeforeShadow(null, mesh, camera, light, source, { side });
      const finish = () => {
        mesh.onAfterShadow();
        reset();
      };
      for (let step = 0; step < 36; step++) {
        const e = (step % 12) * 0.142 + 0.03,
          az = step * 1.819;
        dir.set(Math.cos(e) * Math.sin(az), Math.sin(e), Math.cos(e) * Math.cos(az)).normalize();
        light.position.copy(world.center).addScaledVector(dir, 200);
        light.lookAt(world.center);
        light.updateMatrixWorld(true);
        clip.multiplyMatrices(light.projectionMatrix, light.matrixWorldInverse).multiply(mesh.matrixWorld);
        dir.transformDirection(inv);
        if (step === 0) {
          for (const side of [THREE.FrontSide, THREE.DoubleSide]) {
            cast(side);
            reset();
            finish();
          }
          stats.sun = false;
          cast();
          reset();
          finish();
          stats.sun = true;
          cast(THREE.BackSide, {});
          reset();
          finish();
        }
        cast();
        const length = Math.min(g.drawRange.count, g.index.count);
        shadowFull += size / 3;
        shadowDraw += length / 3;
        if (length !== size) {
          shadowPairs++;
          const data = g.index.array;
          let offset = 0;
          for (const { indices } of pieces) {
            if (
              offset + indices.length <= length &&
              data[offset] === indices[0] &&
              data[offset + 1] === indices[1] &&
              data[offset + 2] === indices[2]
            ) {
              for (let i = 0; i < indices.length; i++) {
                if (indices[i] !== data[offset++]) assert.fail('Shadow face order');
              }
              continue;
            }
            for (let i = 0; i < indices.length; i += 3) {
              const a = indices[i],
                b = indices[i + 1],
                c = indices[i + 2];
              if (side(clip.elements, p, a) & side(clip.elements, p, b) & side(clip.elements, p, c)) continue;
              v1.fromBufferAttribute(p, a);
              v2.fromBufferAttribute(p, b).sub(v1);
              v3.fromBufferAttribute(p, c).sub(v1);
              const dot = v2.cross(v3).normalize().dot(dir);
              if (dot <= 0.0379) assert.fail('Visible depth triangle ' + dot);
            }
          }
          assert.equal(offset, length);
        }
        const buffer = g.index,
          version = g.index.version;
        finish();
        cast();
        assert.equal(g.index, buffer);
        assert.equal(g.index.version, version);
        finish();
      }
      const lod = ctx.lod.terrain.find((entry) => entry.mesh === mesh);
      if (lod) {
        mesh.geometry = lod.proxy;
        const i = lod.proxy.index,
          range = { ...lod.proxy.drawRange };
        before(camera);
        reset();
        assert.equal(lod.proxy.index, i);
        assert.deepEqual(lod.proxy.drawRange, range);
        after();
        mesh.geometry = g;
        ++standIns;
      }
    }
    // Camera inside each building, panning across corners, then zoom and
    // a distant view. Leave an unrelated probe camera unmodified.
    for (let j = 0; j < 10; j++) {
      pose(j);
      const view = j === 7 ? eyeReflection : j === 8 ? probe : camera;
      const angle = j * 2.3;
      view.fov = j === 6 ? 3.2 : 68;
      view.aspect = j % 2 ? 0.53 : 1.9;
      view.position.copy(world.center);
      view.position.x += Math.sin(angle) * world.radius * 0.35;
      view.position.z += Math.cos(angle) * world.radius * 0.45;
      if (j === 9) view.position.z += 1000 + world.radius;
      view.lookAt(
        view.position.clone().add(new THREE.Vector3(Math.cos(angle), (j % 3) / 3 - 0.33, Math.sin(angle)))
      );
      view.updateProjectionMatrix();
      view.updateMatrixWorld(true);
      stats.enabled = false;
      before(view);
      const plain = { ...g.drawRange };
      assert.equal(g.index, original);
      after();
      stats.enabled = true;
      before(view);
      if (plain.start || view === probe || j === 9) {
        assert.deepEqual(g.drawRange, plain);
        assert.equal(g.index, original);
        if (plain.start) middle++;
        after();
        continue;
      }
      if (g.index === original && g.drawRange.count === full) {
        after();
        continue;
      }
      const length = g.drawRange.count;
      assert.ok(length <= 0.7 * size && g.drawRange.start === 0);
      const buf = g.index;
      if (length) {
        assert.notEqual(buf, original);
        assert.equal(buf.array.constructor, original.array.constructor);
        widths.add(buf.array.BYTES_PER_ELEMENT);
        if (draws.has(view)) assert.equal(draws.get(view), buf);
        draws.set(view, buf);
        if (draws.size === 2) assert.notEqual(draws.get(camera), draws.get(eyeReflection));
      } else empty++;
      clip.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse).multiply(mesh.matrixWorld);
      frustum.setFromProjectionMatrix(clip);
      let n = 0;
      const jointClip = new THREE.Matrix4();
      const jointPlanes = new THREE.Frustum();
      for (const { box, indices, joint } of pieces) {
        const matrix = joint > 0 ? jointClip.multiplyMatrices(clip, rig.transforms[joint]) : clip;
        const planes = joint > 0 ? jointPlanes.setFromProjectionMatrix(matrix) : frustum;
        if (!box || planes.intersectsBox(box)) {
          for (const id of indices) {
            if (buf.array[n++] !== id) assert.fail('Reordered triangle in ' + mesh.name);
          }
          if (!box || joint) moving += indices.length / 3;
          retained += indices.length / 3;
        } else {
          for (let i = 0; i < indices.length; i += 3) {
            let mask = 63;
            for (let k = 0; k < 3; k++) {
              const id = indices[i + k];
              if (aPart && aPart.getX(id) !== joint) assert.fail('Wrong joint in ' + mesh.name);
              mask &= side(matrix.elements, p, id);
            }
            if (!mask) assert.fail('Removed potentially visible triangle in ' + mesh.name);
            if (joint > 0) driven++;
            removed++;
            if (terrain) ++terrainHidden;
          }
        }
      }
      assert.equal(n, length);
      const version = buf.version;
      after();
      shadow();
      before(view);
      assert.equal(g.index, buf);
      assert.equal(g.drawRange.count, length);
      assert.equal(g.index.version, version);
      if (length) reused++;
      after();
    }
    shadow();
    if (rig) {
      rig.uRigP.value.forEach((v, i) => (v.w = saved[i]));
      rig.uRigT.value.forEach((v, i) => v.copy(savedT[i]));
      updateRig(rig);
    }
  }
  assert.ok(shadowDraw < shadowFull * 0.8 && shadowPairs > 20);
  console.log('PASS terrain sun visibility and topology', { shadowFull, shadowDraw, shadowPairs });
  assert.ok(driven > 5000 && changed > 20, JSON.stringify({ driven, changed }));
  assert.ok(terrainHidden > 50000 && standIns >= 3);
  assert.ok(removed > 500000 && retained > 10000 && moving > 0 && reused > 10 && middle > 0 && shadows > 5);
  // A one-triangle tail and a moving piece also exercise 16- and
  // 32-bit indices independent of asset exporter choices.
  for (const Index of [Uint16Array, Uint32Array]) {
    const g = new THREE.BufferGeometry();
    const count = 193;
    const points = new Float32Array(count * 9);
    const ids = new Index(count * 3);
    for (let i = 0; i < ids.length; i++) {
      ids[i] = i;
      points[i * 3 + 2] = 2;
    }
    const rig = new Float32Array(ids.length);
    rig[5] = 1;
    g.setIndex(new THREE.BufferAttribute(ids, 1));
    g.setAttribute('position', new THREE.BufferAttribute(points, 3));
    g.setAttribute('aPart', new THREE.BufferAttribute(rig, 1));
    const draw = select(divide(g));
    const eye = new THREE.PerspectiveCamera(70, 1, 0.12, 1000);
    const mat = new THREE.Matrix4();
    const a = draw(eye, mat);
    assert.equal(a.count, 288);
    assert.equal(a.upload, 288);
    assert.equal(a.short.array.constructor, Index);
    assert.equal(draw(eye, mat).upload, 0);
    assert.equal(draw(eye, mat.makeTranslation(0, 0, -4)).count, ids.length);
    assert.equal(draw(eye, mat.identity()).count, 288);
  }
  console.log('PASS clip planes, ordering, draw ranges and reuse', {
    ...stats,
    removed,
    terrainHidden,
    driven,
    changed,
    standIns,
    retained,
    moving,
    empty,
    reused,
    middle,
    shadows,
    widths: [...widths],
  });
}
