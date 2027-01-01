// Read the tower's actual sequence through the eyepiece. Fix the
// camera and test power, darkness between flashes and repeated lamps.
// This is a render fixture. expedition.js drives the puzzle with inputs.
import { writeFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { openBrowser, waitForGame } from './browser.mjs';
import { TOWER_SEQUENCE, TOWER_SOLUTION, SEQ_PULSE } from '../../src/world/towerPuzzle.js';
import { VIEW_DROP } from '../../src/world/skyTarget.js';
const root = new URL('?dev&skip&nosave&t=.69&speed=0', process.env.GAME_URL || 'http://localhost:5173/');
const out = process.env.OUT || 'tools/qa/out/signals';
const size = { width: +process.env.WIDTH || 896, height: +process.env.HEIGHT || 504 };
const browser = await openBrowser();
const errors = [];
try {
  await mkdir(out, { recursive: true });
  const page = await browser.newPage({ viewport: size });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.text().startsWith('[preload]')) console.log(m.text());
    if (/shader error|webgl.*(invalid|error)|context_lost/i.test(m.text())) errors.push(m.text().slice(0, 320));
  });
  await page.goto(root.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  const setup = await page.evaluate(
    ({ size, solution, drop }) => {
      capture.begin(size);
      clock.speed = 0;
      player.update = () => {};
      fx.economical = false;
      fx.setAA('fxaa');
      const gl = renderer.getContext(),
        render = fx.render.bind(fx);
      let now = 0;
      fx.render = (t) => {
        now = t;
      };
      ctx.state.switches.fill(true);
      ctx.power.tower = true;
      const { towerLEDs: leds, observatory: obs, towerSequence: seq } = ctx;
      const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
      const lights = leds.map((l) => l.mesh.localToWorld(v(0, 1.38, 0)));
      const middle = lights[0].clone().lerp(lights[2], 0.5).lerp(lights[1], 0.27);
      const pivot = obs.root.localToWorld(v(0, 4.3, 0));
      for (let i = 0; i < 6; i++) {
        const d = middle.clone().sub(camera.position);
        obs.st.yaw = Math.atan2(d.z, d.x);
        obs.st.pitch = Math.asin(d.y / d.length()) + drop;
        camera.position
          .copy(pivot)
          .addScaledVector(
            v(
              Math.cos(obs.st.yaw) * Math.cos(obs.st.pitch),
              Math.sin(obs.st.pitch),
              Math.sin(obs.st.yaw) * Math.cos(obs.st.pitch)
            ),
            4.7
          );
      }
      player.zone = 'surface';
      player.place(pivot.x + 3, obs.root.position.y + 0.3, pivot.z, 0);
      obs.controls.viewer.onPress();
      const set = (on) => {
        for (let i = 0; i < 3; i++)
          for (let j = 0; j < 3; j++) ctx.towerSwitches.set(i, j, on ? solution[i][j] : 'center');
      };
      set(true);
      capture.step(0.02);
      if (!obs.viewing() || !seq.active()) throw Error('Could not start signal');
      let tris = [];
      const draw = renderer.renderBufferDirect.bind(renderer);
      renderer.renderBufferDirect = (camera, scene, g, m, o, group) => {
        if (o.name === 'tower-signal') tris.push([m.name || m.type, g.drawRange.count / 3]);
        return draw(camera, scene, g, m, o, group);
      };
      window.signalFrame = (phase, time) => {
        clock.phase = phase;
        clock.update(0);
        if (time < seq.time() || !seq.active()) {
          set(false);
          capture.step(0.01);
          if (seq.active()) throw Error('Signal continued after reset');
          set(true);
          capture.step(0.01);
        }
        for (let i = 0; seq.time() < time - 1e-6 && i < 450; i++) {
          capture.step(Math.min(0.05, time - seq.time()));
        }
        if (!seq.active() || Math.abs(seq.time() - time) > 0.0001)
          throw Error('Bad signal clock ' + seq.time() + ' vs ' + time);
        camera.updateMatrixWorld();
        lighting.envHold = false;
        lighting.refreshEnv();
        tris.length = 0;
        renderer.info.reset();
        render(now);
        const { calls, triangles } = renderer.info.render;
        const { width: w, height: h } = size;
        const px = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
        if (gl.getError()) throw Error('WebGL readback');
        const pixels = lights.map((o) => {
          const pos = o.clone().project(camera);
          const x = Math.round((pos.x + 1) * 0.5 * w),
            y = Math.round((pos.y + 1) * 0.5 * h);
          const rgb = [0, 0, 0];
          const radius = Math.max(1, Math.round(h * 0.022));
          let n = 0;
          for (let a = -radius; a <= radius; a++)
            for (let b = -radius; b <= radius; b++) {
              if (a * a + b * b > radius * radius) continue;
              const p = ((y + a) * w + x + b) * 4;
              for (let k = 0; k < 3; k++) rgb[k] += px[p + k];
              n++;
            }
          return { x, y: h - y, radius, rgb: rgb.map((t) => +(t / n).toFixed(2)) };
        });
        return {
          pixels,
          tris,
          calls,
          triangles,
          mix: leds.map((l) => +(l.mat.emissiveIntensity / l.peak).toFixed(3)),
          image: renderer.domElement.toDataURL().split(',')[1],
        };
      };
      return {
        size,
        yaw: obs.st.yaw,
        pitch: obs.st.pitch,
        clock: seq.length,
        distances: lights.map((l) => l.distanceTo(camera.position)),
      };
    },
    { size, solution: TOWER_SOLUTION, drop: VIEW_DROP }
  );
  console.log(setup);
  const rows = {};
  const take = async (phase, t, id, expected) => {
    const { image, ...info } = await page.evaluate(([phase, t]) => window.signalFrame(phase, t), [phase, t]);
    await writeFile(out + '/' + id + '.png', Buffer.from(image, 'base64'));
    rows[id] = info;
    console.log(id, JSON.stringify(info));
    await writeFile(out + '/signals.json', JSON.stringify({ setup, rows }, null, 2));
    assert.deepEqual(
      info.mix,
      [0, 1, 2].map((i) => +(i === expected))
    );
    assert.ok(
      info.pixels.every(
        (p) => Number.isFinite(p.rgb[0]) && p.x > 0 && p.y > 0 && p.x < size.width && p.y < size.height
      )
    );
    return info;
  };
  for (const [name, phase] of [
    ['night', 0.73],
    ['day', 0.285],
    ['dusk', 0.478],
  ]) {
    const frames = [];
    for (let i = 0; i < TOWER_SEQUENCE.length; i++) {
      if (name !== 'night' && ![0, 1, 4].includes(i)) continue;
      const signal = TOWER_SEQUENCE[i];
      const on = await take(phase, (i + 0.32) * SEQ_PULSE, name + i, signal);
      const off = await take(phase, (i + 0.93) * SEQ_PULSE, name + i + 'off', -1);
      const primary = signal === 0 ? 1 : 0;
      const contrast = on.pixels[signal].rgb[primary] - off.pixels[signal].rgb[primary];
      assert.ok(contrast >= 25, name + ' ' + i + ': signal contrast ' + contrast);
      for (const view of [on, off]) {
        const lenses = view.tris.filter(([id]) => id === 'signal-lens');
        assert.equal(lenses.length, 3);
        for (const [, n] of lenses) assert.ok(n > 0 && n <= (size.height <= 640 ? 1000 : 4100));
      }
      frames.push([signal, on.pixels.map((p, j) => p.rgb.map((c, k) => +(c - off.pixels[j].rgb[k]).toFixed(1)))]);
    }
    console.log('Difference', name, JSON.stringify(frames));
  }
  assert.deepEqual(errors, []);
  console.log('PASS telescope signal timings');
} finally {
  await browser.close();
}
