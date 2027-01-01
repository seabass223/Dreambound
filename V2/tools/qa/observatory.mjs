// Inspect the assembled observatory console, working lights and rig in
// daylight and after dark. Requires a dev server or local packed build.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { openBrowser, waitForGame } from './browser.mjs';
const root = process.env.GAME_URL || 'http://localhost:5173/';
const out = process.env.OUT || 'tools/qa/out/observatory';
const browser = await openBrowser();
const errors = [];
try {
  const size = { width: Number(process.env.WIDTH) || 960, height: Number(process.env.HEIGHT) || 540 };
  const page = await browser.newPage({ viewport: size });
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e);
  });
  page.on('console', (m) => {
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
      errors.push(m.text().slice(0, 512));
    if (m.text().startsWith('[preload]')) console.log(m.text());
  });
  const url = new URL('?dev&nosave&skip&speed=0&t=.426&at=289,40.33,248.25', root);
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  const setup = await page.evaluate((size) => {
    const T = THREE;
    capture.begin({ width: size.width, height: size.height });
    clock.speed = 0;
    clock.phase = 0.426;
    clock.update(0);
    fx.setAA('fxaa');
    player.update = () => player.updateCamera(0);
    const root = ctx.observatory.root;
    const polar = (a, r, y) =>
      root.localToWorld(new T.Vector3(Math.sin((a * Math.PI) / 180) * r, y, -Math.cos((a * Math.PI) / 180) * r));
    const views = {
      survey: [polar(96, 3.36, 1.96), polar(96, 5, 2.04)],
      keyboard: [polar(108, 3.78, 1.62), polar(108, 4.27, 1.075)],
      teletype: [polar(108.6, 3.91, 1.401), polar(108.6, 4.4, 1.373)],
      validated: [polar(108.6, 3.91, 1.401), polar(108.6, 4.4, 1.373)],
      phone: [polar(135, 3.64, 1.752), polar(135, 4.32, 1.096)],
      cup: [polar(102, 3.88, 1.42), polar(102, 4.34, 1.126)],
      controls: [polar(123, 2.14, 1.935), polar(126, 4.4, 1.417)],
      gears: [polar(215, 3.94, 1.82), polar(215, 2.35, 1.41)],
      back: [polar(198, 1.3, 1.73), polar(215, 2.11, 1.3)],
      desk: [polar(110, 2.05, 1.78), polar(110, 4.8, 1.57)],
      brass: [polar(230, 3.41, 1.46), polar(218, 2.35, 1.3)],
      mount: [polar(163, 3.5, 1.85), polar(195, 0.05, 3.2)],
      dial: [polar(218, 3.066, 2.014), polar(215, 2.35, 1.695)],
      full: [polar(213, 4.8, 1.98), polar(206, 0.15, 2.72)],
    };
    const room = new Set();
    let metal,
      slots = 0;
    root.traverse((m) => {
      if (m.material?.envMap?.name !== 'observatory:interior') return;
      room.add(m.material);
      if (m.material.name === 'instrument-metal') metal = m.material;
    });
    scene.traverse((m) => {
      if (m.isPointLight) slots++;
    });
    window.photo = (name, phase) => {
      const [e, t] = views[name];
      if (name === 'validated') ctx.state.observatory.coords = true;
      if (name === 'teletype' && phase > 0.6) {
        ctx.state.observatory.yaw = 3.224;
        ctx.state.observatory.pitch = 0.832;
      }
      player.zone = 'surface';
      player.place(e.x, e.y - 1.6, e.z);
      player.updateCamera(0);
      lookAtPt(...t.toArray());
      player.updateCamera(0);
      clock.phase = phase;
      clock.update(0);
      fx.temporal.reset();
      capture.step(0.05);
      capture.step(0.015);
      const frame = renderer.domElement.toDataURL('image/png').split(',')[1];
      const { calls, triangles } = renderer.info.render;
      const lamps = ctx.lightPool.active.lights;
      const left = ctx.observatory.controls.az.reachable(camera.position);
      return {
        frame,
        calls,
        triangles,
        gl: renderer.getContext().getError(),
        level: metal?.envMapIntensity,
        fixtures: lamps.length,
        left,
      };
    };
    return {
      count: room.size,
      slots,
      env: metal?.envMap?.image.data.byteLength,
      gl: renderer.getContext().getError(),
    };
  }, size);
  console.log(setup);
  assert.deepEqual([setup.count, setup.slots, setup.env, setup.gl], [6, 6, 344064, 0]);
  await mkdir(out, { recursive: true });
  for (const name of (process.env.SHOTS || 'back,gears,dial,brass,desk,full,mount').split(',')) {
    const probes = [];
    for (const t of [0.426, 0.78]) {
      const { frame, ...stats } = await page.evaluate(({ name, t }) => window.photo(name, t), { name, t });
      await writeFile(out + '/' + name + '-' + t + '.png', Buffer.from(frame, 'base64'));
      console.log(name, t, JSON.stringify(stats));
      assert.equal(stats.gl, 0);
      assert.equal(stats.fixtures, 4);
      if (['back', 'gears', 'brass', 'dial'].includes(name)) assert.equal(stats.left, name !== 'back');
      probes.push(stats.level);
    }
    assert.ok(probes[0] > probes[1] && probes[1] > 0);
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASS local reflection, exposed indicators, six point lights, handwheel reach and day/night exposure'
  );
} finally {
  await browser.close();
}
