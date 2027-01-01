// Exercise both the live fallback and the packed radiance volume in
// the real scene. Save the paired comparisons straight from the canvas.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { openBrowser, waitForGame } from './browser.mjs';
const out = process.env.OUT || 'tools/qa/out/hearth';
await mkdir(out, { recursive: true });
const browser = await openBrowser(),
  size = { width: +process.env.WIDTH || 704, height: +process.env.HEIGHT || 396 };
const phases = [0.478, 0.5, 0.539, 0.575, 0.769, 0.06, 0.267];
const rooms = {
  bed: null,
  mirror: 'mirror',
  lounge: [0.37, 2.1, 0.27, -4.3, 1.55, 2.2],
  shelves: [-2.1, 2.1, -0.6, -4.1, 1.6, -3.4],
  bath: [5.15, 2.25, -1.5, 7.55, 2.22, -2.5],
  entry: [1.19, 2.23, 1.6, 0, 1.7, -5],
};
const errors = [];
try {
  const records = [];
  for (const live of [true, false]) {
    const tag = live ? 'live' : 'baked';
    const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.log('Page error', tag, e.stack || e.message);
    });
    page.on('requestfailed', (req) => console.log('Request failed', tag, req.url(), req.failure()?.errorText));
    page.on('response', (res) => {
      if (res.status() >= 400) console.log('HTTP error', tag, res.status(), res.url());
    });

    page.on('console', (m) => {
      if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
        errors.push(m.text().slice(0, 1500));
      if (m.text().startsWith('[preload]')) console.log(tag, m.text());
    });
    const url = new URL(
      '?dev&skip&speed=0&nosave&t=.478' + (live ? '&live-cabin' : ''),
      process.env.GAME_URL || 'http://localhost:5173/'
    );
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await waitForGame(page);
    const count = await page.evaluate((size) => {
      capture.begin(size);
      fx.setAA('fxaa');
      clock.speed = 0;
      lighting.envHold = true;
      player.update = () => player.updateCamera(0);
      window.placeEye = (pose) => {
        if (!pose) {
          const { stand, standYaw } = ctx.house.wake;
          player.place(stand.x, stand.y, stand.z, standYaw);
          player.updateCamera(0);
          return;
        }
        if (pose === 'mirror') {
          const point = ctx.surface.getObjectByName('Dresser reflection').getWorldPosition(new THREE.Vector3());
          pose = [point.x + 1.74, point.y + 0.06, point.z - 0.36, ...point.toArray()];
        }
        const [x, y, z, u, v, w] = pose;
        player.place(x, y - 1.6, z, 0);
        player.updateCamera(0);
        player.feet.y += y - camera.position.y;
        player.updateCamera(0);
        lookAtPt(u, v, w);
      };
      return ctx.prewarm?.length || 0;
    }, size);
    assert.equal(count, live ? 6 : 0);
    for (const phase of phases) {
      const stats = await page.evaluate((phase) => {
        placeEye([0.4, 2.18, 0.2, -4, 1.65, 3]);
        clock.phase = phase;
        clock.update(0);
        lighting.sun.shadow.needsUpdate = true;
        capture.step(0.01);
        lighting.refreshEnv();
        capture.step(0.01);
        renderer.info.reset();
        for (const step of ctx.prewarm || []) step();
        const { calls, triangles } = renderer.info.render;
        fx.render(0);
        const refresh = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
        renderer.info.reset();
        fx.render(0);
        const extra = {
          calls: refresh.calls - renderer.info.render.calls,
          triangles: refresh.triangles - renderer.info.render.triangles,
        };
        return { phase, faces: { calls, triangles }, extra };
      }, phase);
      console.log(tag, JSON.stringify(stats));
      assert.equal(stats.faces.calls > 0, live);
      for (const [room, pose] of Object.entries(rooms)) {
        const name = room + '-' + phase;
        const data = await page.evaluate((pose) => {
          placeEye(pose);
          fx.temporal.reset();
          capture.step(0.01);
          const gl = renderer.getContext();
          if (gl.getError()) throw Error('WebGL read error');
          return renderer.domElement.toDataURL('image/png').split(',')[1];
        }, pose);
        const path = out + '/' + tag + '-' + name + '.png';
        await writeFile(path, Buffer.from(data, 'base64'));
        if (!live) {
          const [a, b] = await Promise.all(
            [out + '/live-' + name + '.png', path].map((p) => sharp(p).removeAlpha().raw().toBuffer())
          );
          let mean = 0,
            sum = 0,
            dark = 0,
            max = 0,
            over = 0;
          for (let j = 0; j < a.length; j++) {
            const diff = Math.abs(b[j] - a[j]);
            mean += b[j];
            sum += diff;
            max = Math.max(max, diff);
            if (b[j] < 3) dark++;
            if (diff > 20) over++;
          }
          const r = {
            name,
            mean: mean / b.length,
            mad: sum / b.length,
            over20: over / b.length,
            dark: dark / b.length,
            max,
          };
          records.push(r);
          console.log('pair', JSON.stringify(r));
        }
      }
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  assert.equal(records.length, phases.length * Object.keys(rooms).length);
  for (const r of records) assert.ok(r.mad < 2 && r.over20 < 0.01 && r.mean > 9, r.name);
  console.log('PASS', records.length, 'interior comparisons including dusk and dawn');
} finally {
  if (errors.length) console.log(errors);
  await browser.close();
}
