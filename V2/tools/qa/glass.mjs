// Inspect the dome from either side under the day/night sky.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { openBrowser, waitForGame, phone } from './browser.mjs';
const out = process.env.OUT || 'tools/qa/out/glass';
const browser = await openBrowser();
const size = { width: +process.env.WIDTH || 1024, height: +process.env.HEIGHT || 576 };
const page = await browser.newPage({
  ...(process.env.MOBILE === '1' ? phone : {}),
  viewport: size,
  deviceScaleFactor: 1,
});
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
    errors.push(m.text().slice(0, 1700));
  if (m.text().startsWith('[preload]')) console.log(m.text());
});
try {
  await mkdir(out, { recursive: true });
  const url = new URL('?dev&skip&nosave&t=.478&speed=0', process.env.GAME_URL || 'http://localhost:5173/');
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  await page.evaluate((size) => {
    capture.begin(size);
    fx.setAA('fxaa');
    clock.speed = 0;
    lighting.envHold = true;
    player.update = () => player.updateCamera(0);

    const glass = [];
    const hubs = ctx.surface.getObjectByName('floor:dome-hubs');
    ctx.surface.traverse((o) => {
      if (o.name?.includes('dome_glass') && o.isMesh) glass.push(o);
    });
    window.renderGlass = (pose) => {
      const [x, y, z, u, v, w, phase = 0.478] = pose;
      clock.phase = phase;
      player.place(x, y - 1.6, z, 0);
      player.updateCamera(0);
      player.feet.y += y - camera.position.y;
      player.updateCamera(0);
      lookAtPt(u, v, w);
      lighting.sun.shadow.needsUpdate = true;
      capture.step(0.016);
      lighting.refreshEnv();
      fx.temporal.reset();
      renderer.info.reset();
      fx.render(0);
      const gl = renderer.getContext();
      if (gl.getError()) throw Error('Invalid WebGL operation');
      const png = renderer.domElement.toDataURL('image/png').split(',')[1];

      const m = glass[0]?.material;
      if (m?.uniforms?.skyAtlas && m.uniforms.skyAtlas.value !== scene.environment)
        throw Error('Filtered sky was not exchanged.');
      return {
        joints: hubs?.visible ? hubs.count : 0,
        type: m?.type,
        calls: renderer.info.render.calls,
        tris: renderer.info.render.triangles,
        png,
      };
    };
  }, size);
  const poses = {
    nut: [1.9, 2.67, -14.5, 2.135, 2.55, -13.82],
    hinge: [1.77, 2.31, -12.75, 2.135, 2.55, -13.82],
    rib: [4.77, 1.76, -15.11, 2.135, 2.55, -13.82],
    knee: [5.93, 1.77, -14.93, 3.41, 0.7, -13.48],
    hall: [0, 1.91, -19, 0, 2.6, -13],
    bed: [5.5, 2.27, 0.45, -5.1, 2.5, 1.3],
    distant: [29.5, 3.1, -17.2, 0, 3.4, 0],
    trail: [23, 2.2, 23, 0, 3, 0],
    cottage: [4, 2.65, 20, 0, 3, 0],
    garden: [-1, 1.95, 12, 0, 2, 0],
    door: [-3, 1.8, -19, 0, 3, 0],
    east: [21, 2, 7, 0, 4, 0],
    arc: [11, 2, 13, 6, 4, 9],
    night: [0.6, 1.94, 18.3, 0, 3, 2, 0.764],
    patio: [2.1, 2, 8.7, 0, 2.4, 15, 0.514],
    noon: [4, 3.4, 23, 0, 3, 0, 0.283],
    morning: [-13, 2.8, -11, -5, 4, -2, 0.066],
    apex: [0, 2.15, 9, 0, 13, 0, 0.465],
    overlook: [-7, 21, 24, 0, 3, 0, 0.478],
    limb: [18.5, 3, -8, 4, 6, 4, 0.497],
    inside: [0, 2, 12, 3, 2, 20, 0.291],
  };
  const result = {};
  for (const [name, pose] of Object.entries(poses)) {
    if (process.env.SHOTS && !process.env.SHOTS.split(',').includes(name)) continue;
    const { png, ...stats } = await page.evaluate((p) => renderGlass(p), pose);
    await writeFile(out + '/' + name + '.png', Buffer.from(png, 'base64'));
    console.log(name, JSON.stringify(stats));
    result[name] = stats;
  }
  if (result.nut) assert.ok(result.nut.joints > 0 && result.nut.joints < 70);
  if (result.distant) assert.equal(result.distant.joints, 0);
  assert.deepEqual(errors, []);
  console.log('PASS dome glass, glancing angles, exterior and interior lighting');
} finally {
  if (errors.length) console.log(errors);
  await browser.close();
}
