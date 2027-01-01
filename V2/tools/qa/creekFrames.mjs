// Pair a dry render of the stream with a footfall at the same camera,
// lighting and world time. No changes should remain when the rings fade.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { openBrowser, waitForGame, phone } from './browser.mjs';
const out = process.env.OUT || 'tools/qa/out/creek';
const browser = await openBrowser();
const size = { width: +process.env.WIDTH || 912, height: +process.env.HEIGHT || 513 };
const page = await browser.newPage({
  ...(process.env.MOBILE === '1' ? phone : {}),
  viewport: size,
  deviceScaleFactor: 1,
});
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  const msg = m.text();
  if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(msg)) {
    errors.push(msg.slice(0, 2700));
    console.log('GL', msg.slice(0, 1100));
  }
  if (msg.startsWith('[preload]')) console.log(msg);
});
try {
  await mkdir(out, { recursive: true });
  const url = new URL('?dev&skip&nosave&t=.478&speed=0', process.env.GAME_URL || 'http://localhost:5173/');
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  console.log(
    await page.evaluate((size) => {
      capture.begin(size);
      fx.setAA('fxaa');
      fx.economical = false;
      clock.speed = 0;
      lighting.envHold = true;
      player.update = () => player.updateCamera(0);
      const gl = renderer.getContext();
      const paint = fx.render.bind(fx);
      const water = ctx.surface.getObjectByName('creek');
      const falls = ctx.surface.getObjectByName('edge-fall');
      const spring = ctx.surface.getObjectByName('cascade');
      window.waterPoses = {};
      for (const [id, height, dist, across, rise] of [
        ['lip', 2, 9, 2, 1.7],
        ['roar', 28, 18, 2, 6],
        ['angled', 44, 11, -17, 9],
        ['mist', 85, 24, 4, 11],
        ['behind', 16, -1.7, 6, 2.5],
      ]) {
        const { path } = falls.userData;
        const focus = path.find((p) => p.y < path[0].y - height);
        const N = falls.children[0].material.uniforms.uOut.value;
        const eye = focus.clone().addScaledVector(N, dist);
        eye.x -= N.z * across;
        eye.z += N.x * across;
        eye.y += rise;
        window.waterPoses[id] = [...eye.toArray(), ...focus.toArray()];
      }
      const { creek } = ctx;
      const g = water.geometry,
        cols = g.userData.columns;
      const i = 58 * cols + ((cols - 1) >> 1);
      const pt = new THREE.Vector3().fromBufferAttribute(g.attributes.position, i);
      const bed = ctx.stacks.rocks.heightAt(pt.x, pt.z);
      const feet = new THREE.Vector3(pt.x, bed, pt.z);
      const view = (x, y, z, u, v, w) => {
        player.place(x, y, z, 0);
        player.updateCamera(0);
        lookAtPt(u, v, w);
      };
      let now = 0;
      fx.render = (t) => {
        now = t;
      };
      const draw = () => {
        renderer.info.reset();
        paint(now);
        const data = new Uint8Array(size.width * size.height * 4);
        gl.readPixels(0, 0, size.width, size.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
        if (gl.getError()) throw Error('readback failed');
        return {
          data,
          draws: renderer.info.render.calls,
          tris: renderer.info.render.triangles,
          count: renderer.info.programs.length,
        };
      };
      view(pt.x - 0.45, bed + 0.29, pt.z - 0.46, pt.x + 0.09, pt.y, pt.z);
      capture.step(0.02);
      draw();
      const calls = [];
      const play = ctx.audio.play;
      ctx.audio.play = (k, o) => calls.push([k, o?.surface]);
      try {
        player.onStep(new THREE.Vector3(8, 2, 4), false);
        const originalVelocity = player.vel.clone();
        player.vel.set(2.8, 0, 1.42);
        player.onStep(feet, true);
        player.vel.copy(originalVelocity);
        player.onStep(feet, false, 'ladder');
      } finally {
        ctx.audio.play = play;
      }
      if (calls.length !== 3 || calls[0][1] === 'wade' || calls[1][1] !== 'wade' || calls[2][1] !== 'ladder')
        throw Error('sound routing ' + JSON.stringify(calls));
      const start = now;
      window.creekPair = (age) => {
        capture.step(age + start - now);
        const stop = creek.expires.value;
        const kick = creek.kick;
        const active = kick?.mesh.visible;
        if (kick) kick.mesh.visible = false;
        creek.expires.value = -1;
        const ref = draw();
        creek.expires.value = stop;
        if (kick) kick.mesh.visible = active;
        const shot = draw();
        const png = renderer.domElement.toDataURL().split(',')[1];
        let changed = 0,
          max = 0,
          peak = 0,
          mean = 0;
        for (let j = 0; j < ref.data.length; j += 4) {
          let diff = 0;
          for (let k = 0; k < 3; k++) {
            diff = Math.max(diff, Math.abs(ref.data[j + k] - shot.data[j + k]));
            peak = Math.max(peak, shot.data[j + k]);
            mean += shot.data[j + k];
          }
          if (diff > 1) changed++;
          max = Math.max(max, diff);
        }
        const extra = shot.draws - ref.draws,
          delta = shot.tris - ref.tris;
        if (extra !== (active ? 1 : 0) || delta !== (active ? 222 : 0) || !!active !== age < 0.42)
          throw Error('Unexpected splash cost ' + JSON.stringify({ active, age, extra, delta }));
        return {
          age,
          changed,
          max,
          mean: (mean * 4) / (ref.data.length * 3),
          peak,
          draws: shot.draws,
          extra,
          delta,
          tris: shot.tris,
          png,
        };
      };
      window.creekView = (pose) => {
        view(...pose);
        capture.step(0.03);
        const img = draw(),
          png = renderer.domElement.toDataURL().split(',')[1];
        return { png, draws: img.draws, tris: img.tris };
      };
      window.fallCheck = (which, test) => {
        view(...(which === 'spring' ? [-315.32, 6.48, 183.62, -327.7, 9.4, 190.67] : window.waterPoses.roar));
        capture.step(0.02);
        const water = which === 'spring' ? [spring] : falls.children;
        // Give just the falling water its own clock. Date, atmosphere,
        // shadows, spray, particle lifetime and camera stay fixed.
        const local = { value: 0 };
        const old = water.map((m) => m.material.uniforms.uTime);
        for (const m of water) m.material.uniforms.uTime = local;
        const oldDry = spring.material.uniforms.uDry.value;
        function go(t, dry = -1) {
          local.value = t;
          if (which === 'spring') spring.material.uniforms.uDry.value = dry;
          return draw();
        }
        const measure = (a, b) => {
          let diff = 0,
            count = 0,
            peak = 0;
          for (let i = 0; i < a.data.length; i++) {
            const d = Math.abs(a.data[i] - b.data[i]);
            if (d > 2) count++;
            peak = Math.max(d, peak);
            diff += d;
          }
          return { diff, count, peak };
        };
        try {
          go(1);
          const a = go(test - 0.0005);
          const b = go(test + 0.0005);
          const c = go(test + 0.26);
          const d = go(test + 0.6);
          const result = { wrap: measure(a, b), move: measure(b, c), further: measure(c, d) };
          if (which === 'spring') {
            // The camera can be below the lip. Use the drop's travel
            // time to sample the visible, lower part of the curtain.
            const cut = go(test + 0.6, spring.userData.tau * 0.77);
            const dry = go(test + 0.6, 100);
            spring.visible = false;
            const none = draw();
            spring.visible = true;
            Object.assign(result, { cut: measure(d, cut), dry: measure(d, dry), empty: measure(dry, none) });
          }
          return result;
        } finally {
          spring.material.uniforms.uDry.value = oldDry;
          for (let i = 0; i < water.length; i++) water[i].material.uniforms.uTime = old[i];
        }
      };
      return { at: pt.toArray(), bed, start, calls, until: creek.expires.value };
    }, size)
  );
  for (const age of [0.048, 0.09, 0.156, 0.24, 0.55, 1.12]) {
    const { png, ...r } = await page.evaluate((age) => window.creekPair(age), age);
    await writeFile(out + '/ring-' + age + '.png', Buffer.from(png, 'base64'));
    console.log('ring', JSON.stringify(r));
    assert.ok(r.mean > 8 && r.peak > 70);
    if (age < 0.8) assert.ok(r.changed > 100, 'no ring at ' + age);
    else assert.equal(r.changed, 0);
  }
  for (const [id, pose] of Object.entries({
    gorge: [-181, 6, 111, -296, -18, 171],
    ...(process.env.FALLS ? await page.evaluate(() => window.waterPoses) : {}),
    reeds: [-292, 6.7, 170, -306, 6, 173],
    stream: [-300, 6.01, 172.7, -316, 7.56, 183.8],
    upstream: [-287.8, 5.65, 173.7, -295.4, 5.42, 171.8],
    over: [-277, 11.98, 166, -276, 5.25, 171],
    edge: [-262.34, 5.66, 162.69, -254.8, 4.65, 164.2],
    source: [-315.32, 6.48, 183.62, -327.7, 9.4, 190.67],
  })) {
    const { png, ...r } = await page.evaluate((pose) => window.creekView(pose), pose);
    await writeFile(out + '/' + id + '.png', Buffer.from(png, 'base64'));
    console.log(id, JSON.stringify(r));
  }
  if (process.env.FALLS) {
    for (const [area, time] of [
      ['spring', 32],
      ['gorge', 32],
      ['gorge', 64],
    ]) {
      const { wrap, move, further, cut, dry, empty } = await page.evaluate(
        ([a, t]) => window.fallCheck(a, t),
        [area, time]
      );
      console.log(area, time, { wrap, move, further, cut, dry, empty });
      assert.ok(move.diff > 1000 && further.diff > 1000 && wrap.diff < 0.16 * move.diff);
      if (cut) assert.ok(cut.diff > 300 && dry.diff > cut.diff && !empty.diff);
    }
    console.log('PASS moving water, time wraps and draining the spring');
  }
  assert.deepEqual(errors, []);
  console.log('PASS surface routing, expanding waves, one transient spray and no idle draws');
} finally {
  await browser.close();
}
