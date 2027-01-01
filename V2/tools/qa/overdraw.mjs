// Compare opaque passes before and after selecting the occupied room.
// The first pair use the normal game frame. A second pair renders just
// opaque surfaces into an extra colour target using the same shaders,
// depth state and alpha tests. The target's alpha counts layers of
// opaque coverage which passed the depth test, including the sky.
// This is a count of stored samples, not a fragment timer or FPS test.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser, phone, waitForGame } from './browser.mjs';

const mobile = process.env.MOBILE === '1';
const out = process.env.OUT || 'tools/qa/out/order';
const size = { width: 576, height: 324 };
const browser = await openBrowser();
const page = await browser.newPage(
  mobile ? { ...phone, viewport: size, deviceScaleFactor: 1 } : { viewport: size }
);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
    errors.push(m.text().slice(0, 300));
  if (m.text().startsWith('[preload]')) console.log(m.text());
});
const poses = {
  bedroom: [],
  dresser: [4.84, 0.65, 3.3, 3.68, 2.12, 3.35],
  kitchen: [4, 0.65, 2, -4, 2, -3],
  hearth: [-2, 0.66, -2, -4, 2, 3],
  front: [-0.4, 0.66, 1, -6, 2, 0],
  back: [-2.8, 0.66, 0, 4, 2, 1],
  bathroom: [3.9, 0.66, -2, 6.25, 1.9, -2.1],
  garden: [-1, 0.35, 12, 0, 2, 0],
  study: [289, 40.3, 244, 285, 42, 248],
  console: [283, 40.3, 242, 286, 42, 246],
  slit: [285, 40.3, 246, 285, 53, 244],
  drum: [284.8, 40.3, 246, 285, 42, 240],
  terrace: [278, 40, 243, 285, 41.5, 245],
  mine: [-7, -2],
  heading: [-3, -11],
  bunker: [0],
  opposite: [Math.PI],
  forest: [23, 0.6, 23, 0, 2, 0],
  falls: [-181, 6, 111, -296, -18, 171],
};

try {
  await mkdir(out, { recursive: true });
  const url = new URL('?dev&skip&nosave&t=.478&speed=0', process.env.GAME_URL || 'http://localhost:4173/');
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  const setup = await page.evaluate(({ width, height }) => {
    capture.begin({ width, height });
    clock.speed = 0;
    player.update = () => player.updateCamera(0);
    fx.economical = false;
    fx.setAA('fxaa');
    lighting.envHold = true;
    const T = THREE;
    const target = new T.WebGLRenderTarget(width, height, { depthBuffer: true });
    const gl = renderer.getContext();
    const paint = fx.render.bind(fx);
    let instant = 0;
    fx.render = (t) => {
      instant = t;
    };
    const priority = ctx.roomOrder;
    const select = (enabled) => priority.update(camera.position, enabled);
    const sample = (enabled) => {
      select(enabled);
      ctx.house.resetMirror?.();
      renderer.info.reset();
      lighting.sun.shadow.needsUpdate = true;
      paint(instant);
      const data = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
      if (gl.getError()) throw Error('Full image readback failed');
      const { calls, triangles } = renderer.info.render;
      return { room: priority.active, calls, triangles, data };
    };
    const measure = (enabled) => {
      select(enabled);
      const direct = renderer.renderBufferDirect;
      const prev = renderer.getRenderTarget(),
        clear = renderer.getClearAlpha();
      const auto = renderer.autoClear,
        shadow = renderer.shadowMap.autoUpdate;
      const oldFog = scene.background;
      const restore = [
        'blending',
        'blendSrc',
        'blendDst',
        'blendEquation',
        'blendSrcAlpha',
        'blendDstAlpha',
        'blendEquationAlpha',
        'blendAlpha',
      ];
      const touched = new Map();
      const pixels = new Uint8Array(width * height * 4);
      const seen = [];
      try {
        renderer.renderBufferDirect = function (cam, world, g, m, o, group) {
          if (cam !== camera) return direct.call(this, cam, world, g, m, o, group);
          if (m.transparent || !m.colorWrite || m.transmission > 0) return;
          if (!touched.has(m)) {
            touched.set(
              m,
              restore.map((k) => m[k])
            );
            m.blending = T.CustomBlending;
            m.blendSrc = T.OneFactor;
            m.blendDst = T.ZeroFactor;
            m.blendEquation = m.blendEquationAlpha = T.AddEquation;
            m.blendSrcAlpha = T.ConstantAlphaFactor;
            m.blendDstAlpha = T.OneFactor;
            m.blendAlpha = 1 / 255;
          }
          seen.push(o.name || m.name || m.type);
          return direct.call(this, cam, world, g, m, o, group);
        };
        renderer.setRenderTarget(target);
        renderer.shadowMap.autoUpdate = false;
        renderer.autoClear = false;
        scene.background = null;
        renderer.setClearAlpha(0);
        renderer.clear(true, true, false);
        renderer.render(scene, camera);
        renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
        if (gl.getError()) throw Error('Opaque readback failed');
      } finally {
        for (const [m, values] of touched) restore.forEach((k, i) => (m[k] = values[i]));
        renderer.renderBufferDirect = direct;
        scene.background = oldFog;
        renderer.setClearAlpha(clear);
        renderer.autoClear = auto;
        renderer.shadowMap.autoUpdate = shadow;
        renderer.setRenderTarget(prev);
      }
      let layers = 0,
        peak = 0,
        covered = 0;
      for (let j = 3; j < pixels.length; j += 4) {
        const n = pixels[j];
        layers += n;
        if (n) covered++;
        peak = Math.max(peak, n);
      }
      return { layers, covered, peak, draws: seen.length, start: seen.slice(0, 5) };
    };
    window.compareOrder = (pose) => {
      select(false);
      if (pose.length === 1) {
        const { pos, yaw } = ctx.bunker.spawn;
        player.place(pos.x, pos.y + 0.03, pos.z, yaw + pose[0]);
        player.updateCamera(0);
      } else if (pose.length === 2) {
        // On the normal route the Mountain line powers both this
        // elevator and the mine lamps. Starting from the bedroom skips
        // the visit to the generator, so set that line on for these views.
        ctx.power.mountain = true;
        const f = ctx.mine.frame;
        const [x, z] = f.toWorld(0, pose[0]),
          [tx, tz] = f.toWorld(-0.2, pose[1]);
        player.place(x, f.y + 0.02, z, 0);
        player.updateCamera(0);
        lookAtPt(tx, f.y + 1.7, tz);
      } else if (pose.length) {
        player.place(...pose.slice(0, 3), 0);
        player.updateCamera(0);
        lookAtPt(...pose.slice(3));
      }
      capture.step(0.02);
      const selected = priority.active;
      const { data: a, ...base } = sample(false);
      const { data: b, ...next } = sample(true);
      if (next.room !== selected) throw Error('Game and instrumented room differ');
      const image = renderer.domElement.toDataURL().split(',')[1];
      let changed = 0,
        max = 0,
        sum = 0,
        light = 0;
      for (let i = 0; i < a.length; i += 4) {
        let d = 0;
        for (let j = i; j < i + 3; j++) {
          const diff = Math.abs(b[j] - a[j]);
          sum += diff;
          light += a[j];
          d = Math.max(d, diff);
        }
        if (d) changed++;
        max = Math.max(max, d);
      }
      const before = measure(false),
        after = measure(true);
      select(false);
      return {
        base,
        next,
        before,
        after,
        changed,
        max,
        sum,
        mean: light / (width * height * 3),
        position: camera.position.toArray(),
        image,
      };
    };
    capture.step(0.02);
    sample(false);
    return {
      width,
      height,
      priority: priority.sizes,
      center: ctx.observatory.root.position.toArray(),
    };
  }, size);
  console.log('Rooms', JSON.stringify(setup));
  let before = 0,
    after = 0,
    changed = 0;
  const rows = {};
  for (const id of process.env.SHOTS?.split(',') || Object.keys(poses)) {
    const { image, ...row } = await page.evaluate((pose) => window.compareOrder(pose), poses[id]);
    rows[id] = row;
    await writeFile(out + '/' + id + '.png', Buffer.from(image, 'base64'));
    console.log(
      id,
      row.next.room,
      row.changed,
      row.max,
      row.sum,
      row.before.layers,
      row.after.layers,
      row.before.peak,
      row.after.peak,
      row.mean.toFixed(1)
    );
    await writeFile(out + '/layers.json', JSON.stringify({ setup, rows }, null, 2));
    before += row.before.layers;
    after += row.after.layers;
    changed += row.changed;
  }
  assert.deepEqual(errors, []);
  console.log('Layers', { before, after, changed });
  for (const [name, r] of Object.entries(rows)) {
    assert.equal(r.changed, 0, name);
    assert.equal(r.before.draws, r.after.draws, name);
    assert.equal(r.base.calls, r.next.calls, name);
    assert.equal(r.base.triangles, r.next.triangles, name);
    assert.ok(r.before.peak > 0 && r.before.peak < 255 && r.after.peak < 255);
    assert.ok(r.before.covered > setup.width * setup.height * 0.9);
    assert.ok(r.mean > 5 && r.mean < 248, name + ' luminance ' + r.mean);
  }
  if (!process.env.SHOTS) assert.ok(after < before);
  console.log('PASS identical frames and coverage counts');
} finally {
  await browser.close();
}
