// Test one dive at each original creek call site, including clearance
// of the actual rendered bank, airborne pose, water entry and a return trip.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { openBrowser, waitForGame } from './browser.mjs';
const browser = await openBrowser();
const size = { width: +process.env.WIDTH || 1280, height: +process.env.HEIGHT || 720 };
const out = process.env.OUT || 'tools/qa/out/banks';
const errors = [];
try {
  const page = await browser.newPage({ viewport: size });
  page.on('console', (m) => {
    const txt = m.text();
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(txt)) {
      errors.push(txt.slice(0, 2700));
      console.log(errors.at(-1));
    }
    if (txt.startsWith('[preload]')) console.log(txt);
  });
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  await mkdir(out, { recursive: true });
  await page.goto(
    new URL('?dev&skip&nosave&t=.446&speed=0', process.env.GAME_URL || 'http://localhost:5173/').href,
    { waitUntil: 'domcontentloaded', timeout: 180000 }
  );
  await waitForGame(page);
  const checks = await page.evaluate(async (size) => {
    capture.begin(size);
    fx.setAA('fxaa');
    fx.economical = false;
    clock.speed = 0;
    lighting.envHold = true;
    const {
      chorus: c,
      creek,
      audio,
      stacks: { rocks },
    } = ctx;
    const { atmo } = await import('/src/render/atmosphere.js');
    if (!c) throw Error('no clear landing sites');
    const { pathAt } = await import('/src/world/bankSites.js');
    const playerStart = player.feet.clone();
    let t = 100,
      groups = 0,
      count = 0,
      min = 1e3;
    const view = (eye, target) => {
      camera.position.copy(eye);
      camera.lookAt(target);
      camera.updateMatrixWorld();
    };
    const play = audio.play,
      calls = [];
    audio.play = (event, params) => calls.push([event, params.pos.toArray()]);
    const topology = [];
    for (const g of [c.fine, c.low, c.pads.geometry, ...c.animals.map((a) => a.margin.geometry)]) {
      const { position: p, extend: e } = g.attributes;
      const v = new THREE.Vector3(),
        w = new THREE.Vector3();
      for (const a of Object.values(g.attributes)) if (!a.array.every(Number.isFinite)) throw Error('nonfinite');
      if (g.index.array.some((j) => j >= p.count)) throw Error('index');
      for (let j = 0; j < p.count; j++) {
        v.fromBufferAttribute(p, j);
        if (
          g.boundingSphere.distanceToPoint(v) > 1e-6 ||
          (e && !g.boundingSphere.containsPoint(v.add(w.fromBufferAttribute(e, j))))
        )
          throw Error(
            'bounds at ' + topology.length + ' vertex ' + j + ' by ' + g.boundingSphere.distanceToPoint(v)
          );
      }
      topology.push(g.index.count / 3);
    }
    for (const a of c.animals) {
      const { s, mesh } = a;
      const v = mesh.position.clone();
      const dry = rocks.heightAt(s.shelf.x, s.shelf.z);
      const wet = rocks.heightAt(s.target.x, s.target.z);
      if (!creek.immersed(s.target.x, wet, s.target.z) || Math.abs(dry - s.shelf.y) > 0.14)
        throw Error('water/grade');
      for (let j = 0; j <= 90; j++) {
        pathAt(s, j / 90, v);
        min = Math.min(min, v.y - rocks.heightAt(v.x, v.z));
        const dt = (s.flight * j) / 90;
        if (
          Math.abs(v.y - s.shelf.y - s.rise * dt + 4.905 * dt * dt) > 1e-6 ||
          Math.abs(Math.hypot(v.x - s.shelf.x, v.z - s.shelf.z) - (s.distance * j) / 90) > 1e-6
        )
          throw Error('acceleration');
        count++;
      }
      camera.position.copy(s.shelf).addScalar(0.74);
      c.update(t, t, null);
      c.emitter.beginCall(s.i);
      c.emitter.pulse(s.i, t, 0.27, 1);
      c.update(t + 0.04, t + 0.04, null);
      if (!mesh.visible || mesh.geometry !== c.fine || a.pose.x < 0.85) throw Error('call at ' + s.i);
      camera.position.copy(s.shelf).addScalar(3.5);
      c.update(t + 0.6, t + 0.6, null);
      if (!mesh.visible || mesh.geometry !== c.low || a.pose.x > 0.01) throw Error('mid');
      c.update(t + 1, t + 1, s.shelf);
      if (a.leap === null || c.emitter.canCall(s.i)) throw Error('startle');
      const start = a.leap;
      c.update(start + s.flight * 0.66, t + 1.1, s.shelf);
      if (mesh.position.y <= s.shelf.y || a.pose.y < 0.8) throw Error('spring');
      c.update(start + s.flight + 0.004, t + 1.6, s.shelf);
      if (!a.away || mesh.visible || !creek.kick.mesh.visible || c.emitter.canCall(s.i)) throw Error('splash');
      c.update(t + 12, t + 12, s.shelf);
      if (mesh.visible) throw Error('respawn at feet');
      camera.position.copy(playerStart);
      c.update(t + 14, t + 14, null);
      if (c.animals.some((a) => a.mesh.visible || a.margin.visible) || c.pads.visible || !c.emitter.canCall(s.i))
        throw Error('cull');
      t += 17;
      groups++;
    }
    if (!calls.every(([k]) => k === 'dive') || calls.length !== groups)
      throw Error('contacts ' + calls.length + ' ' + groups);
    // Leave while the animal is still airborne, cross the islands
    // and wait outside its bounding sphere. The next call is audible.
    const remote = c.animals[0];
    camera.position.copy(remote.s.shelf);
    c.update(t, t, remote.s.shelf);
    if (remote.leap === null) throw Error('no last jump');
    camera.position.copy(playerStart);
    for (const dt of [0.02, 1, 2, 14]) c.update(t + dt, t + dt, null);
    if (!c.emitter.canCall(remote.s.i) || calls.length !== groups) throw Error('return after flight');
    creek.expires.value = -1;
    creek.kick.update(0);
    for (const h of creek.hits) h.set(0, 0, -1, 0);
    const gl = renderer.getContext(),
      draw = fx.render.bind(fx);
    let now = 0;
    fx.render = (time) => (now = time);
    player.update = () => player.updateCamera(0);
    const id = c.animals.findIndex((a) => a.s.i === 5);
    const selected = c.animals[id];
    const s = selected.s;
    const fw = new THREE.Vector3(s.nx, 0, s.nz),
      side = new THREE.Vector3(s.nz, 0, -s.nx);
    const Y = new THREE.Vector3(0, 1, 0);

    player.place(s.shelf.x, dryY(), s.shelf.z, 0);
    function dryY() {
      return rocks.heightAt(s.shelf.x, s.shelf.z);
    }
    player.onGround = true;
    capture.step(0.03);
    if (selected.leap === null) throw Error('no jump from player proximity');
    player.onGround = false;
    player.updateCamera(0);
    capture.step(0.03);
    selected.leap = null;
    selected.away = false;
    window.bankShot = (label) => {
      const [x, y, z, look, alt, unit] = {
        song: [0.237, 0.101, 0.191, 0.01, 0.032, -1],
        grass: [1.14, 0.736, -0.84, 0, 0.09, -1],
        eye: [0.142, 0.076, -0.196, 0.027, 0.04, -1],
        bank: [0.197, 0.123, -0.29, 0, 0.033, -1],
        brook: [1.79, 1.76, 1.47, 0, 0.08, -1],
        takeoff: [0.34, 0.17, -0.78, 0.32, 0.095, 0.09],
        bound: [0.4, 0.19, -0.52, 0.41, 0.194, 0.52],
        legs: [0.56, 0.206, -0.57, 0.53, 0.196, 0.68],
        contact: [0.77, 0.145, -0.56, 0.8, -0.074, 0.963],
        rings: [0.82, 0.273, -0.57, 0.84, -s.drop, 0.05 + 1],
        wake: [0.82, 0.34, -0.43, 0.84, -s.drop, 1.26],
      }[label];
      const point = (x, y, z) =>
        s.shelf.clone().addScaledVector(fw, x).addScaledVector(side, z).addScaledVector(Y, y);
      const target = point(look, alt, 0);
      view(point(x, y, z), target);
      ctx.lod.update(false);
      const when = unit < 0 ? 1 : 3 + s.flight * unit;
      atmo.uTime.value = when;
      if (unit < 0) {
        c.emitter.beginCall(s.i);
        if (label === 'song') c.emitter.pulse(s.i, 0.97, 0.24, 1);
      }
      if (unit >= 0 && unit <= 1) selected.leap = 3;
      c.update(when, when, null);
      creek.kick.update(when);
      renderer.info.reset();
      draw(when);
      const data = renderer.domElement.toDataURL().split(',')[1];
      const err = gl.getError();
      if (err) throw Error('gl ' + err);
      return {
        data,
        visible: selected.mesh.visible,
        limbs: selected.pose.toArray(),
        water: creek.kick.mesh.visible,
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      };
    };
    return {
      groups,
      count,
      min,
      topology,
      indices: c.sites.map((s) => s.i),
      maxError: Math.max(...c.sites.map((s) => s.error)),
      minDepth: Math.min(...c.sites.map((s) => s.depth)),
    };
  }, size);
  console.log('checks', checks);
  assert.ok(checks.min > 0.005 && checks.groups === 10);
  if (!process.env.SKIP_PHOTOS)
    for (const id of [
      'song',
      'bank',
      'eye',
      'grass',
      'brook',
      'takeoff',
      'bound',
      'legs',
      'contact',
      'rings',
      'wake',
    ]) {
      const { data, ...rest } = await page.evaluate((id) => bankShot(id), id);
      await writeFile(out + '/' + id + '.png', Buffer.from(data, 'base64'));
      console.log(id, rest);
    }
  assert.deepEqual(errors, []);
  console.log('PASS calls, launch pads, flight and water contact');
} finally {
  await browser.close();
}
