// Capture a short, spoiler-free fly-through of the real game. There are no
// image planes or camera effects outside the normal renderer. The camera
// follows a rail, so this is deliberately distinct from the walking test.
// Sample only endpoints and midpoints by default. FULL=1 renders every
// frame at a fixed simulation rate. Supply an empty OUT for a new build.
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { decoded } from './cues.mjs';
import assert from 'node:assert/strict';
import { openBrowser, waitForGame } from './browser.mjs';
import { shots as deviceShots } from './device/scenes.js';

// Give the timber, gravel and water line a few seconds at walking
// height. Keep the live benchmark's six routes and durations stable.
const shots = [
  ...deviceShots.slice(0, 3),
  ['sleepers', 3.5, [269.16, 21.15, 228.42, 270.38, 21.63, 227.95],
    [271.84, 21.96, 226.91, 275.22, 23.19, 225.31]],
  ['descent', 3, [276.89, 23.40, 224.32, 273, 22.62, 225.90],
    [275.42, 23.01, 225.05, 269.2, 24.39, 225.08]],
  deviceShots[3],
  ['shallows', 3.5, [-273.58, 5.38, 169.22, -275.11, 5.56, 171.93],
    [-275.01, 5.52, 169.42, -278.45, 6.45, 173.61]],
  ...deviceShots.slice(4),
];

const full = process.env.FULL === '1';
const output = process.env.OUT || 'tools/qa/out/reel';
const fps = Number(process.env.FPS || 24);
assert.ok(Number.isInteger(fps) && fps >= 20 && fps % 2 === 0);
const width = Number(process.env.WIDTH || (full ? 1280 : 672));
const height = Number(process.env.HEIGHT || (full ? 720 : 378));
const seconds = shots.reduce((s, a) => s + a[1], 0);
const total = seconds * fps;
const sampleRate = 48000;
await mkdir(output, { recursive: true });
const browser = await openBrowser();
const page = await browser.newPage({ viewport: { width, height } });
const errors = [];
page.on('pageerror', (e) => {
  console.error(e.message);
  errors.push(e.message);
});
page.on('console', (m) => {
  const s = m.text();
  if (s.startsWith('[preload]')) console.log(s);
  if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(s)) {
    console.log(s.slice(0, 360));
    errors.push(s.slice(0, 360));
  }
});
try {
  const url = new URL('?dev&nosave&skip&t=.478', process.env.GAME_URL || 'http://127.0.0.1:5173/');
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  const release = await page.evaluate(() => window.preloadStats.release);
  await page.evaluate(
    ({ width, height, fps, seconds, sampleRate }) => {
      const ac = new OfflineAudioContext(2, (seconds + 1) * sampleRate, sampleRate);
      capture.begin({ width, height, audioContext: ac });
      clock.speed = 0;
      // Only the camera path is scripted. Trees, weather, shadow cadence,
      // changing LOD, reflections and sound emitters all update in game time.
      const draw = fx.render,
        render = renderer.render;
      const noop = () => {};
      player.update = noop;
      window.shoot = ([x, y, z, tx, ty, tz], frame, paint, cut) => {
        renderer.render = paint ? render : noop;
        fx.render = paint ? draw : noop;
        if (cut) {
          fx.temporal.reset();
          lighting.sun.shadow.needsUpdate = true;
        }
        player.zone = y < -2000 ? 'tunnel' : 'surface';
        player.place(x, y, z);
        player.updateCamera(0);
        lookAtPt(tx, ty, tz);
        player.updateCamera(0);
        camera.updateMatrixWorld();
        audio.timeOffset = frame / fps;
        capture.step(1 / fps);
        if (!paint) return;
        const { calls, triangles } = renderer.info.render;
        const gl = renderer.getContext();
        const result = renderer.domElement.toDataURL();
        if (gl.getError() !== gl.NO_ERROR || result.length < 10000) throw Error('Bad render ' + frame);
        return { calls, triangles, data: result.split(',')[1] };
      };
      window.mix = async () => {
        const b = await ac.startRendering();
        const a = b.getChannelData(0),
          c = b.getChannelData(1);
        const bytes = new ArrayBuffer(seconds * sampleRate * 2 * 4);
        const samples = new Float32Array(bytes);
        let peak = 0,
          power = 0;
        for (let i = 0, j = sampleRate; i < samples.length / 2; i++, j++) {
          samples[i * 2] = a[j];
          samples[i * 2 + 1] = c[j];
          peak = Math.max(peak, Math.abs(a[j]), Math.abs(c[j]));
          power += a[j] * a[j] + c[j] * c[j];
        }
        let text = '';
        const u = new Uint8Array(bytes);
        for (let i = 0; i < u.length; i += 32768) text += String.fromCharCode(...u.subarray(i, i + 32768));
        return { peak, rms: Math.sqrt(power / samples.length), data: btoa(text) };
      };
    },
    { width, height, fps, seconds, sampleRate }
  );
  await decoded(page, 120000);
  const frames = [];
  let f = 0;
  // One second of ambience before the edit starts for spatial ramps.
  await page.evaluate(
    ({ fps, pose }) => {
      for (let j = 0; j < fps; j++) shoot(pose, j, false, j === 0);
    },
    { fps, pose: shots[0][2] }
  );
  for (const [name, duration, from, to] of shots) {
    console.log('Scene', name, 'at', f / fps, 's');
    const n = duration * fps;
    let cold = true;
    for (let j = 0; j < n; j++, f++) {
      const file = output + '/' + String(f).padStart(4, '0') + '.png';
      const paint = (full || j === 0 || j === Math.floor(n / 2) || j === n - 1) && !existsSync(file);
      const t = j / (n - 1);
      const pose = from.map((x, i) => x + (to[i] - x) * t);
      const shot = await page.evaluate((args) => window.shoot(...args), [pose, f + fps, paint, cold]);
      if (!paint) continue;
      cold = false;
      const { data, ...stats } = shot;
      await writeFile(file, Buffer.from(data, 'base64'));
      frames.push({ name, frame: f, ...stats });
      if (!full || f % 12 === 0 || j === n - 1) console.log(f + 1, 'of', total, stats);
      assert.deepEqual(errors, []);
    }
  }
  const { data, peak, rms } = await page.evaluate(() => window.mix());
  assert.ok(peak > 0 && Number.isFinite(peak) && rms > 0);
  await writeFile(output + '/mix.f32le', Buffer.from(data, 'base64'));
  await writeFile(
    output + '/reel.json',
    // Only attribute a whole reel to this session when it supplied every frame.
    JSON.stringify({ release: frames.length === total ? release : undefined, width, height, seconds, fps, peak, rms, frames }, null, 2)
  );
  assert.equal(f, total);
  assert.deepEqual(errors, []);
  console.log('PASS', full ? 'All frames' : 'Camera samples', seconds, 'seconds of in-game audio', { peak, rms });
} finally {
  await browser.close();
}
