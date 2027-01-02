// A daytime stress test, independent of the expedition's night puzzle.
// Stage the player at the two cars and then at the viewer, set the initial
// angle, and measure real rides and magnified sweeps without camera cuts
// or screenshots during the measurements.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser, waitForGame, beginGame, phone } from './browser.mjs';
import { readings } from './device/readings.js';

const out = process.env.OUT || 'tools/qa/out/eyepiece';
await mkdir(out, { recursive: true });
const browser = await openBrowser();
try {
  const mobile = process.env.MOBILE === '1';
  const page = await browser.newPage(mobile ? phone : { viewport: { width: 1920, height: 1080 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', e => {
    if (/Shader Error|GL_OUT_OF_MEMORY|CONTEXT_LOST|WebGL.*(ERROR|INVALID)/i.test(e.text()))
      errors.push(e.text().slice(0, 240));
    if (e.text().startsWith('PHASE ')) console.log(e.text());
  });
  const url = new URL('?dev&nosave&skip&t=.426&speed=0', process.env.GAME_URL || 'http://127.0.0.1:4173/');
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await waitForGame(page);
  await page.waitForTimeout(5000);
  await beginGame(page, mobile, false, process.env.NO_WEB_AUDIO === '1');
  const { rows, images, ...results } = await page.evaluate(async () => {
    const rows = {}, images = {};
    const frame = () => new Promise(requestAnimationFrame);
    const gl = renderer.getContext(), canvas = renderer.domElement;
    const w = ctx.observatory;
    let last = await frame();
    async function phase(name, done, setup = () => {}, drive = () => {}) {
      window.hitchLabel = name;
      const samples = [], start = last;
      setup();
      do {
        const t = await frame();
        if (t <= last) continue;
        const { calls, triangles } = renderer.info.render;
        samples.push({
          calls, triangles, intervalMs: +(t - last).toFixed(3), economical: fx.economical,
          width: canvas.width, height: canvas.height, scale: +ctx.lod.scale.toFixed(4),
          yaw: +w.st.yaw.toFixed(5), pitch: +w.st.pitch.toFixed(5),
        });
        last = t;
        if (t - start > 60000 || document.hidden || gl.isContextLost() || ctx.settings.open)
          throw Error(name + ' interrupted');
        drive(t - start);
      } while (!done(last - start));
      rows[name] = samples;
      console.log('PHASE', name, samples.length, Math.max(...samples.map(s => s.intervalMs)));
    }
    ctx.state.switches.fill(true);
    for (const id of Object.keys(ctx.power)) ctx.power[id] = true;
    for (const [id, from, to] of [['dome', 'top', 'bottom'], ['mountain', 'bottom', 'top']]) {
      const car = ctx.elevators.find(e => e.id === id), a = car.ends[from], b = car.ends[to];
      await phase(id + '-board', t => t > 2300 && a.open === 1, () => {
        const feet = a.root.localToWorld(new THREE.Vector3(0.12, 0.05, -1.22));
        player.zone = a.def.zone;
        player.place(feet.x, feet.y, feet.z, a.root.rotation.y + Math.PI);
        car.call(from);
      });
      await phase(id + '-shut', () => ctx.riding, () => from === 'top' ? car.downPress(from) : car.press(from, 'top'));
      if (from === 'top') car.downRelease(from);
      await phase(id + '-ride', () => !ctx.riding);
      await phase(id + '-open', () => !car.busy && b.open === 1);
    }

    const tor = w.hatch.target();
    const toward = (x, y, z) => ({
      yaw: Math.atan2(z - 245, x - 285),
      pitch: 0.32 + Math.atan2(y - 46, Math.hypot(z - 245, x - 285)),
    });
    const dome = toward(0, 2, 0), tower = toward(95, 28, -335), shore = toward(-320, 1, 184);
    await phase('chamber', t => t > 4200, () => {
      player.zone = 'surface';
      player.place(286.97, 40.33, 250.21);
      player.updateCamera(0);
      const centre = new THREE.Box3().setFromObject(w.controls.viewer.meshes[0]).getCenter(new THREE.Vector3());
      lookAtPt(...centre.toArray());
      w.hatch.align();
      fx.temporal.reset();
    });
    if (ctx.interact.pick()?.item !== w.controls.viewer || w.st.hatch !== 1)
      throw Error('Eyepiece or the rear hatch was unreachable');
    function click() {
      ctx.input._press();
      ctx.input._release();
    }
    await phase('tor', t => t > 3000, click);
    if (!w.viewing() || fx.scope !== 1 || camera.fov !== 3.2 || ctx.lod.scale > 0.05)
      throw Error('Missing magnified detail');

    // Invert the handwheel's fine adjustment below 16 input units.
    function drag(delta, ratio) {
      const u = Math.abs(delta) / ratio;
      const offset = 0.25 / 0.09375;
      return Math.sign(delta) * (u >= 16 ? u : Math.sqrt(offset * offset + u / 0.046875) - offset);
    }
    async function sweep(name, goal, seconds) {
      const { yaw, pitch } = w.st;
      const change = goal.yaw - yaw;
      const shift = Math.atan2(Math.sin(change), Math.cos(change));
      await phase(name, t => t > seconds * 1000 + 1200, undefined, t => {
        const f = Math.min(1, t / (seconds * 1000));
        ctx.input.dx += drag(yaw + shift * f - w.st.yaw, 0.00016);
        ctx.input.dy -= drag(pitch + (goal.pitch - pitch) * f - w.st.pitch, 0.00012);
      });
      if (Math.cos(w.st.yaw - goal.yaw) < 0.9999995 || Math.abs(w.st.pitch - goal.pitch) > 0.001)
        throw Error('Missed ' + name);
    }
    await sweep('dome', dome, 8);
    await sweep('tower', tower, 7);
    await sweep('return', tor, 10);
    await sweep('shore', shore, 3);
    await phase('exit', t => t > 2400, click);
    if (w.viewing() || fx.scope !== 0 || camera.fov < 50) throw Error('Stuck in scope');
    const report = structuredClone(hitchReport());
    window.hitchLabel = 'photos';
    const { x, y, z } = ctx.bunker.frame;
    const bunker = toward(x, y + 1.2, z);
    const { albedo, distant } = ctx.towerKitAsset;
    const rail = ctx.surface.getObjectByName('tower-switches');
    const controls = toward(...new THREE.Box3().setFromObject(rail).getCenter(new THREE.Vector3()).toArray());
    const atlas = { near: albedo.image.width, far: (distant || albedo).image.width };
    for (const [name, goal] of Object.entries({ tor, dome, tower, shore, bunker, controls })) {
      Object.assign(w.st, { yaw: goal.yaw, pitch: goal.pitch });
      if (!w.viewing()) w.controls.viewer.onPress();
      fx.temporal.reset();
      for (let i = 0; i < 14; ++i) await frame();
      images[name] = canvas.toDataURL().split(',')[1];
    }
    const kit = ctx.surface.children.filter(o => o.material?.name === 'tower_kit');
    if (kit.length !== 5 || kit.some(o => o.material.map !== (distant || albedo)))
      throw Error('Missing tower atlas in the eyepiece');
    w.controls.viewer.onPress();
    for (let i = 0; i < 3; ++i) await frame();
    if (w.viewing() || kit.some(o => o.material.map !== albedo) || atlas.near !== 2048)
      throw Error('Lost the full-size tower labels after leaving the eyepiece');
    return {
      rows, images, report, atlas, ready: preloadStats, maps: imageStats,
      parallel: !!gl.getExtension('KHR_parallel_shader_compile'),
      webAudio: !!audio.ctx, error: gl.getError(),
    };
  });
  for (const [id, data] of Object.entries(images))
    await writeFile(out + '/' + id + '.png', Buffer.from(data, 'base64'));
  const phases = {};
  for (const [id, samples] of Object.entries(rows)) phases[id] = { ...readings(samples), samples };
  await writeFile(out + '/views.json', JSON.stringify({ browser: browser.version(), phases, mobile, ...results }));
  if (process.env.EXPECTED_RELEASE) assert.equal(results.ready.release, process.env.EXPECTED_RELEASE);
  if (process.env.EXPECTED_ATLAS) assert.equal(results.atlas.far, Number(process.env.EXPECTED_ATLAS));
  assert.equal(results.error, 0);
  assert.deepEqual(errors, []);
  console.log('PASS both rides, the hatch, tor, dome, tower, shore and exit');
} finally {
  await browser.close();
}
