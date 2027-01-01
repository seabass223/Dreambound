// Game-space inspections of the trunk from the path, the lift threshold
// and the security lens. Measure which poses need a close-detail draw.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { openBrowser, waitForGame, phone } from './browser.mjs';
const out = process.env.OUT || 'tools/qa/out/redwood';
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
  const poses = await page.evaluate((size) => {
    capture.begin(size);
    fx.setAA('fxaa');
    clock.speed = 0;
    lighting.envHold = true;
    player.update = () => player.updateCamera(0);
    const mesh = ctx.surface.getObjectByName('redwood-brackets');
    const plate = mesh.matrixWorld;
    const draw = mesh.onBeforeRender;
    const pt = (phi, r, y) =>
      new THREE.Vector3(r * Math.sin(phi), y, r * Math.cos(phi)).applyMatrix4(plate).toArray();
    const { pos, look } = ctx.stacks.rocks.hiddenCam;
    window.renderBark = (pose) => {
      const [x, y, z, u, v, w, phase = 0.478] = pose;
      clock.phase = phase;
      player.place(x, y - 1.6, z, 0);
      player.updateCamera(0);
      player.feet.y += y - camera.position.y;
      player.updateCamera(0);
      lookAtPt(u, v, w);
      let draws = 0;
      let fruit = 0;
      mesh.onBeforeRender = (...args) => {
        draw(...args);
        fruit = mesh.geometry.drawRange.count / 3;
        draws++;
      };
      lighting.sun.shadow.needsUpdate = true;
      capture.step(0.016);
      lighting.refreshEnv();
      fx.temporal.reset();
      renderer.info.reset();
      draws = 0;
      fx.render(0);
      const gl = renderer.getContext();
      if (gl.getError()) throw Error('Invalid WebGL operation');
      const png = renderer.domElement.toDataURL('image/png').split(',')[1];
      return {
        draws,
        fruit,
        calls: renderer.info.render.calls,
        tris: renderer.info.render.triangles,
        visible: mesh.visible,
        png,
      };
    };
    return {
      entry: [...pt(0.02, 9.5, 1.62), ...pt(0, 3.55, 1.84)],
      fan: [...pt(-0.75, 4.89, 1.45), ...pt(-0.935, 3.9, 0.92), 0.29],
      lip: [...pt(-0.86, 4.29, 0.86), ...pt(-0.944, 3.83, 0.87), 0.3],
      branch: [...pt(0.64, 5.15, 1.58), ...pt(1.02, 3.71, 1.66), 0.087],
      doorway: [...pt(0, 3.44, 1.55), ...pt(-0.85, 3.94, 1.48)],
      roots: [...pt(2.39, 6.82, 1.41), ...pt(2.36, 4, 1.35)],
      scars: [...pt(3.38, 7.27, 2.13), ...pt(3.35, 3.35, 3.6)],
      medium: [...pt(0, 18, 1.4), ...pt(0, 3.2, 3.5)],
      far: [...pt(0, 31, 1.4), ...pt(0, 0, 10)],
      camera: [...pos.toArray(), ...look.toArray()],
      river: [...pt(2.95, 39, 6), ...pt(0, 0, 2.5)],
    };
  }, size);
  const result = {};
  for (const [name, pose] of Object.entries(poses)) {
    const { png, ...stats } = await page.evaluate((p) => renderBark(p), pose);
    await writeFile(out + '/' + name + '.png', Buffer.from(png, 'base64'));
    console.log(name, JSON.stringify(stats));
    result[name] = stats;
  }
  assert.ok(result.lip.draws === 1 && result.branch.draws === 1);
  assert.ok(result.lip.fruit > 0 && result.branch.fruit > 0);
  assert.ok(result.medium.fruit < 9000);
  assert.ok(!result.far.visible && !result.river.visible);
  assert.deepEqual(errors, []);
  console.log('PASS near detail, middle distance, culling and security camera');
} finally {
  if (errors.length) console.log(errors);
  await browser.close();
}
