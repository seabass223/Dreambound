// Inspect both driven buildings with their normal rendering and shadow
// programs, including a piece with its own parent rotating about another axis.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser, waitForGame } from './browser.mjs';
const { env } = process,
  out = env.OUT || 'tools/qa/out/rig',
  browser = await openBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 896, height: 504 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    const s = m.text();
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(s))
      errors.push(s.slice(0, 1100));
    if (s.startsWith('[preload]')) console.log(s);
  });
  await mkdir(out, { recursive: true });
  const url = new URL(
    '?dev&nosave&skip&speed=0&t=.426&at=289,40.33,248.25',
    env.GAME_URL || 'http://localhost:5173/'
  );
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  await page.evaluate(() => {
    capture.begin({ width: 896, height: 504 });
    fx.setAA('fxaa');
    player.update = () => player.updateCamera(0);
    lighting.envHold = true;
    const obs = ctx.observatory,
      root = obs.root,
      yaw = obs.st.yaw;
    const polar = (a, r, y) =>
      root.localToWorld(
        new THREE.Vector3(Math.sin((a * Math.PI) / 180) * r, y, -Math.cos((a * Math.PI) / 180) * r)
      );
    window.drive = ([tag, turn, tilt]) => {
      const cave = tag.startsWith('switch');
      player.zone = cave ? 'tunnel' : 'surface';
      let e, t;
      if (cave) {
        e = new THREE.Vector3(0, -2401.26, 9);
        t = new THREE.Vector3(-0.9, -2401, 13.5);
        ctx.state.switches.fill(tag !== 'switch-off');
      } else if (tag.startsWith('tower')) {
        e = polar(18, 15, 10.9);
        t = polar(12, 0.4, 4.8);
      } else if (tag.startsWith('mount')) {
        e = polar(163, 3.5, 1.85);
        t = polar(195, 0.05, 3.2);
      } else {
        e = polar(215, 3.94, 1.82);
        t = polar(215, 2.35, 1.41);
      }
      obs.st.yaw = yaw + turn;
      obs.st.pitch = tilt;
      player.place(e.x, e.y - 1.6, e.z, 0);
      player.updateCamera(0);
      player.feet.y += e.y - camera.position.y;
      player.updateCamera(0);
      lookAtPt(...t.toArray());
      clock.phase = 0.426;
      clock.update(0);
      lighting.sun.shadow.needsUpdate = true;
      fx.temporal.reset();
      capture.step(0.05);
      capture.step(0.05);
      const snap = renderer.domElement.toDataURL().split(',')[1];
      const error = renderer.getContext().getError();
      const joints = renderer.info.programs.filter((p) => p.getUniforms().map.uJoint).length;
      return { error, joints, snap, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    };
  });
  let n = 0;
  for (const pose of [
    ['gears', 0, 0.22],
    ['turned', 1.22, 0.76],
    ['mount', 0, 0.04],
    ['mount-zenith', 3.23, 1.14],
    ['tower', -0.68, 0.52],
    ['tower-west', 0.9, 0.16],
    ['switch-off', 0, 0.21],
    ['switch-on', 0, 0.21],
  ]) {
    const { snap, error, ...stats } = await page.evaluate((a) => drive(a), pose);
    assert.deepEqual(errors, []);
    assert.equal(error, 0);
    assert.ok(stats.triangles > 3000);
    n = Math.max(n, stats.joints);
    await writeFile(out + '/' + pose[0] + '.png', Buffer.from(snap, 'base64'));
    console.log(pose[0], stats);
  }
  if (!env.BASELINE) assert.ok(n > 5, 'Vertex shader is missing pose rows');
  console.log('PASS live pose, two sun and camera passes, powered and unpowered gauges');
} finally {
  await browser.close();
}
