// Run on the complete game. A caged entrance light, its reflected pool
// and the car itself must all follow the same physical breaker.
import assert from 'node:assert/strict';
import { openBrowser, waitForGame } from './browser.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
const browser = await openBrowser(),
  out = process.env.OUT || 'tools/qa/out/landings';
await mkdir(out, { recursive: true });
const errors = [];
try {
  const size = { width: +process.env.WIDTH || 1024, height: +process.env.HEIGHT || 576 };
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('requestfailed', (r) => console.log('Request failed', r.url(), r.failure()?.errorText));
  page.on('console', (m) => {
    if (/WebGL.*(INVALID|ERROR)|Shader Error|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
      errors.push(m.text().slice(0, 1600));
    if (m.text().startsWith('[preload]')) console.log(m.text());
  });
  const url = new URL('?dev&skip&speed=0&nosave&t=.478', process.env.GAME_URL || 'http://localhost:5173/');
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 220000 });
  await waitForGame(page);
  const stations = await page.evaluate((size) => {
    capture.begin(size);
    fx.setAA('fxaa');
    clock.speed = 0;
    lighting.envHold = true;
    player.update = () => player.updateCamera(0);
    window.paintLanding = ({ id, pose, on, t }) => {
      const w = ctx.elevators.find((e) => e.id === id),
        m = w.ends.top.root;
      const pt = (a) => m.localToWorld(new THREE.Vector3(...a));
      const pos = pt(pose.slice(0, 3)),
        look = pt(pose.slice(3));
      player.zone = 'surface';
      player.place(pos.x, pos.y - 1.6, pos.z, 0);
      player.updateCamera(0);
      player.feet.y += pos.y - camera.position.y;
      player.updateCamera(0);
      lookAtPt(...look.toArray());
      for (const [other] of Object.entries(ctx.power)) ctx.power[other] = other === id ? on : !on;
      clock.phase = t;
      lighting.sun.shadow.needsUpdate = true;
      capture.step(0.01);
      lighting.refreshEnv();
      fx.temporal.reset();
      capture.step(0.01);
      const gl = renderer.getContext();
      if (gl.getError()) throw Error('GL error');
      const lens = ctx.surface.getObjectByName('lift lens: ' + id);
      const lamps = ctx.lightPool.lights.map((l) => l.intensity);
      return {
        id,
        t,
        on,
        lamps,
        glass: lens?.material.color.toArray(),
        draws: renderer.info.render.calls,
        tris: renderer.info.render.triangles,
        png: renderer.domElement.toDataURL().split(',')[1],
      };
    };
    return ctx.elevators.map((e) => e.id);
  }, size);
  console.log(stations);
  for (const id of ['rocks', 'tower', 'dome', 'mountain']) {
    const frames = {};
    for (const [label, on, t, pose] of [
      ['approach', true, 0.478, [0, 1.67, id === 'rocks' ? 6.6 : 3.18, 0, 1.7, 0]],
      ['night', true, 0.769, [-0.19, 1.66, 2.61, 0.14, 1.78, 0]],
      ['off', false, 0.769, [-0.19, 1.66, 2.61, 0.14, 1.78, 0]],
      ['switch', true, 0.478, [0.32, 1.49, 1.46, 1.1, 1.35, 0]],
      ['lamp', true, 0.5, [-0.53, 2.36, 1.36, 0, 2.75, 0.25]],
    ]) {
      if (id === 'mountain' && label !== 'approach') continue;
      const { png, ...r } = await page.evaluate((v) => paintLanding(v), { id, pose, on, t });
      console.log(label, JSON.stringify(r));
      const file = out + '/' + id + '-' + label + '.png';
      await writeFile(file, Buffer.from(png, 'base64'));
      if (id !== 'mountain') {
        assert.equal(r.glass[0] > 1, on);
        assert.equal(
          r.lamps.some((x) => x > 0.1),
          on
        );
        if (label === 'night' || label === 'off') frames[label] = await sharp(file).removeAlpha().raw().toBuffer();
      }
    }
    if (frames.night) {
      let lit = 0;
      for (let i = 0; i < frames.night.length; i += 3) lit += frames.night[i] - frames.off[i];
      console.log('brightness', id, (lit * 3) / frames.night.length);
      assert.ok(lit > size.width * size.height);
    }
  }
  assert.deepEqual(errors, []);
  console.log('PASS three independent circuits and the hoist house');
} finally {
  if (errors.length) console.log(errors);
  await browser.close();
}
