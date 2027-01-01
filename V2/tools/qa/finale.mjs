// Exercise the actual final sequence under its own storm and lighting.
// Keep the camera, easing, clock and simulation moving on the original
// fixed ticks. Submit graphics only at the requested inspection frames.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { openBrowser, waitForGame, phone } from './browser.mjs';
const env = process.env,
  out = env.OUT || '/tmp/dream-finale';
await fs.mkdir(out, { recursive: true });
const width = +(env.WIDTH || 960),
  height = (width * 9) / 16;
const browser = await openBrowser();
const errors = [];
try {
  const page = await browser.newPage(env.MOBILE ? phone : { viewport: { width, height } });
  page.on('console', (m) => {
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text())) {
      const text = m.text().slice(0, 1280);
      errors.push(text);
      console.log(text);
    }
    if (m.text().startsWith('[preload]')) console.log(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  const url = new URL(
    '?dev&skip&nosave&t=0.76923076923&speed=0&storm=1',
    env.GAME_URL || 'http://localhost:5173/'
  );
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  const ready = await page.evaluate(
    ({ width, height, aa }) => {
      capture.begin({ width, height });
      let seed = 19;
      Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      if (aa) fx.setAA(aa);
      clock.holdAt(10 / 13, 0);
      const { gatehouse: gh, pedestal: ped, aperture: pit } = ctx;
      const pos = ped.buttonPos.clone().addScaledVector(gh.frame.out, -1.25);
      pos.y = ctx.stacks.end.heightAt(pos.x, pos.z) ?? pit.center.y;
      player.zone = 'surface';
      player.place(pos.x, pos.y + 0.005, pos.z, 0);
      player.updateCamera(0);
      lookAtPt(...ped.buttonPos.toArray());
      window.tick = 0;
      const draw = fx.render;
      fx.render = () => {};
      for (let i = 0; i < 45; i++) capture.step(1 / 60);
      fx.render = draw;
      fx.temporal.reset();
      capture.step(1 / 60);
      const eye = camera.position.toArray();
      capture.ending();
      return {
        eye,
        pit: pit.center.toArray(),
        ped: ped.buttonPos.toArray(),
        running: ctx.inSequence(),
        fov: camera.fov,
        p: clock.phase,
      };
    },
    { width, height, aa: env.AA }
  );
  console.log(ready);
  assert(ready.running);
  const data = [];
  for (const f of (env.TIMES || '.08,1.6,3.15,4,4.9,5.8,6.3,7.2,8.4,9.9,11.4,13.55,16.2,18.6,19.6,22.6').split(
    ','
  )) {
    const { image, ...stats } = await page.evaluate((t) => {
      const target = Math.round(t * 60);
      if (target <= tick) throw Error('times out of order');
      const draw = fx.render;
      fx.render = () => {};
      while (tick < target - 1) {
        capture.step(1 / 60);
        tick++;
      }
      fx.render = draw;
      fx.temporal?.reset();
      capture.step(1 / 60);
      tick++;
      const gl = renderer.getContext(),
        w = gl.drawingBufferWidth,
        h = gl.drawingBufferHeight;
      const pix = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pix);
      let y = 0,
        max = 0,
        lit = 0,
        clip = 0;
      for (let i = 0; i < pix.length; i += 4) {
        const v = pix[i] * 0.21 + pix[i + 1] * 0.72 + pix[i + 2] * 0.07;
        if (v > 162) lit++;
        if (v > 252) clip++;
        y += v;
        max = Math.max(max, v);
      }
      return {
        image: renderer.domElement.toDataURL().split(',')[1],
        t,
        mean: +(y / w / h).toFixed(2),
        max: Math.round(max),
        lit: +((lit / w / h) * 100).toFixed(2),
        clip: +((clip / w / h) * 100).toFixed(3),
        iris: ctx.aperture.open,
        credits: ctx.endingProps.credits.rolling,
        flash: storm.flash,
        calls: renderer.info.render.calls,
        tris: renderer.info.render.triangles,
        petals: ctx.lightShafts.petals?.geometry.instanceCount ?? 0,
        flying: !!(ctx.lightShafts.group.visible && ctx.lightShafts.petals?.visible),
      };
    }, Number(f));
    console.log(JSON.stringify(stats));
    data.push(stats);
    await fs.writeFile(out + '/' + f + '.png', Buffer.from(image, 'base64'));
    if (stats.t > 4.9 && stats.t < 12) {
      assert(stats.petals >= 15 && stats.petals <= 220);
      assert(stats.flying);
    }
    if (stats.t > 13.5) assert(!stats.flying);
    if (stats.t > 6.1) assert(stats.iris > 0.999);
    if (stats.t > 22.4) assert(stats.credits);
    if (stats.t < 19.4) assert(stats.max > 10);
    if (stats.t > 19.4 && stats.t < 22.4) assert(stats.max <= 1);
  }
  await fs.writeFile(out + '/moments.json', JSON.stringify(data, null, 2));
  assert.deepEqual(errors, []);
  console.log('PASS', data.length, 'ending moments');
} finally {
  await browser.close();
}
