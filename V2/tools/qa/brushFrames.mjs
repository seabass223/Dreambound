// Exercise the player path using the live wind shader under the dev server.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser, waitForGame, phone } from './browser.mjs';
const out = process.env.OUT || 'tools/qa/out/brush',
  size = { width: +process.env.WIDTH || 960, height: +process.env.HEIGHT || 540 };
const browser = await openBrowser(),
  errors = [];
try {
  const page = await browser.newPage({
    ...(process.env.MOBILE === '1' ? phone : {}),
    deviceScaleFactor: 1,
    viewport: size,
  });
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  page.on('console', (m) => {
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text())) {
      errors.push(m.text());
      console.log(m.text().slice(0, 650));
    }
    if (m.text().startsWith('[preload]')) console.log(m.text());
  });
  const url = new URL('?dev&skip&nosave&t=.451&speed=0', process.env.GAME_URL || 'http://localhost:5173/');
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  await mkdir(out, { recursive: true });
  const info = await page.evaluate(async (size) => {
    const { brush } = await import('/src/render/brush.js');
    const T = THREE;
    capture.begin(size);
    clock.speed = 0;
    lighting.envHold = true;
    fx.economical = false;
    fx.setAA('fxaa');
    player.update = () => player.updateCamera(0);
    const render = fx.render.bind(fx);
    let now = 0;
    fx.render = (t) => {
      now = t;
    };
    const gl = renderer.getContext();
    const plant = (id) => ctx.lod.instanced.find((m) => m.name === id);
    const subjects = {};
    const v = new T.Vector3(),
      ref = new T.Vector3();
    for (const [key, target] of Object.entries({
      grass: [23, 0.6, 23],
      blades: [-291, 5, 176],
      tallgrass: [27, 0.56, -22],
      fern: [14, 0.3, 22],
      'floor:sedge': [-277, 5, 174],
      'floor:rush': [-282, 5, 177],
      'floor:bracken': [28, 0.36, 22],
    })) {
      const branch = plant(key);
      if (!branch) continue;
      ref.set(...target);
      let score = Infinity;
      for (let i = 0; i < branch.n; i++) {
        if (branch.skip[i]) continue;
        v.fromArray(branch.pos, 3 * i);
        const d = v.distanceTo(ref);
        if (d < score) {
          subjects[key] = v.toArray();
          score = d;
        }
      }
    }
    const draw = (image) => {
      renderer.info.reset();
      render(now);
      const pixels = new Uint8Array(size.width * size.height * 4);
      gl.readPixels(0, 0, size.width, size.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      if (gl.getError()) throw Error('WebGL');
      return {
        pixels,
        draws: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        src: image ? renderer.domElement.toDataURL().split(',')[1] : undefined,
      };
    };
    const compare = (a, b) => {
      let n = 0,
        max = 0,
        energy = 0;
      if (a.triangles !== b.triangles || a.draws !== b.draws) throw Error('extra work');
      for (let j = 0; j < a.pixels.length; j += 4) {
        let d = 0;
        for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(a.pixels[j + k] - b.pixels[j + k]));
        if (d > 1) n++;
        energy += d;
        max = Math.max(d, max);
      }
      return { n, max, energy };
    };
    window.testBush = (id) => {
      const p = new T.Vector3().fromArray(subjects[id]);
      const eye = p.clone().add(new T.Vector3(0.24, 1.37, 0.7));
      player.place(eye.x, eye.y - 1.6, eye.z);
      player.updateCamera(0);
      lookAtPt(p.x, p.y + 0.06, p.z);
      player.updateCamera(0);
      player.onGround = true;
      player.zone = 'surface';
      capture.step(0.04);
      renderer.shadowMap.needsUpdate = true;
      draw(false);
      renderer.shadowMap.needsUpdate = false;
      brush.clear();
      const base = draw(true);
      const foot = p.clone();
      for (let i = 0; i <= 20; i++) {
        foot.set(p.x + 0.08, p.y + 0.04, p.z + 1.1 - i * 0.071);
        brush.move(foot, 1 / 60);
      }
      const response = draw(true);
      for (let i = 0; i < 105; i++) {
        foot.z -= 0.067;
        brush.move(foot, 1 / 60);
      }
      const rest = draw(false);
      brush.clear();
      foot.copy(p);
      foot.y += 2.3;
      brush.move(foot, 0.05);
      const upstairs = draw(false);
      return {
        changed: compare(base, response),
        recovery: compare(base, rest),
        above: compare(base, upstairs),
        images: [base.src, response.src],
        draws: base.draws,
        triangles: base.triangles,
      };
    };
    return subjects;
  }, size);
  console.log('Subjects', info);
  let n = 0;
  for (const id of process.env.SHOTS?.split(',') || Object.keys(info)) {
    const { images, ...stats } = await page.evaluate((id) => window.testBush(id), id);
    for (let j = 0; j < images.length; j++)
      await writeFile(out + '/' + id.replace(':', '-') + '-' + j + '.png', Buffer.from(images[j], 'base64'));
    console.log(id, JSON.stringify(stats));
    assert.ok(!stats.recovery.n && !stats.above.n);
    n += stats.changed.n;
  }
  assert.ok(n > 300);
  assert.deepEqual(errors, []);
  console.log('PASS close grass, footing, recovery, distant floor and draw count', n);
} finally {
  await browser.close();
}
