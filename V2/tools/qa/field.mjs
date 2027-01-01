// Run against the Vite development server. Render the five atmospheric and interaction recordings
// through their real source and gain code. Keep this separate from the
// synth routing tests so a missing audio codec cannot hide in the mix.
import { cues } from './cues.mjs';
import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';
const browser = await openBrowser();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  const root = process.env.GAME_URL || 'http://127.0.0.1:5173/';
  await page.goto(new URL('NOTICE.txt', root).href);
  const stats = await page.evaluate(async (expect) => {
    const { preloadField, FieldSound } = await import('/src/audio/field.js');
    const { AudioEngine } = await import('/src/audio/engine.js');
    const engine = new AudioEngine();
    const hz = 48000;
    const ac = (engine.ctx = new OfflineAudioContext(2, 35 * hz, hz));
    engine.world = ac.createGain();
    engine.world.connect(ac.destination);
    engine.outdoor = ac.createGain();
    engine.outdoor.connect(engine.world);
    const loops = [];
    const src = engine.src.bind(engine);
    engine.src = (...args) => {
      const s = src(...args);
      if (s.loop) loops.push(s);
      return s;
    };
    const decode = ac.decodeAudioData.bind(ac);
    const failures = [];
    ac.decodeAudioData = async (bytes) => {
      try {
        return await decode(bytes);
      } catch (e) {
        failures.push(String(e));
        throw e;
      }
    };
    preloadField();
    const field = new FieldSound(engine);
    const deadline = performance.now() + 60000;
    while (Object.keys(field.buffers).length < expect.length && performance.now() < deadline && !failures.length)
      await new Promise((resolve) => setTimeout(resolve, 100));
    if (failures.length) throw Error(failures.join(', '));
    if (!expect.every((k) => field.buffers[k]?.duration > 0))
      throw Error('Decoded only ' + Object.keys(field.buffers));
    const joins = {};
    for (const source of loops) {
      const buf = source.buffer;
      const key = Object.keys(field.buffers).find((k) => field.buffers[k] === buf);
      if (source.loopEnd !== buf.duration || source.loopStart !== 1.25) throw Error('Loop interval ' + key);
      let error = 0;
      for (let i = 0; i < buf.numberOfChannels; i++) {
        const a = buf.getChannelData(i),
          cut = Math.round(hz * source.loopStart);
        // The sample after the join must continue the original signal.
        error = Math.max(error, Math.abs(a[a.length - 1] - a[cut - 1]));
      }
      joins[key] = error;
    }
    field.update(0, { zone: 'surface', altDeg: 15 }, 0);
    field.play('lift', engine.world, 7, 0.68, 1);
    field.update(11, { zone: 'tunnel', altDeg: 15 }, 0);
    field.play('collapse', engine.world, 18, 0.78, 1.04);
    field.update(26, { zone: 'surface', altDeg: 15 }, 1);
    const rendered = await ac.startRendering(),
      a = rendered.getChannelData(0),
      b = rendered.getChannelData(1);
    const windows = [];
    for (const [name, start, end] of [
      ['canopy', 3, 6],
      ['lift', 7, 11],
      ['depth', 15, 18],
      ['collapse', 18, 23],
      ['squall', 29, 34],
    ]) {
      let peak = 0,
        power = 0,
        side = 0;
      for (let i = start * hz; i < end * hz; i++) {
        peak = Math.max(peak, Math.abs(a[i]), Math.abs(b[i]));
        power += a[i] ** 2 + b[i] ** 2;
        side += (a[i] - b[i]) ** 2;
      }
      windows.push({
        name,
        channels: field.buffers[name].numberOfChannels,
        peak,
        rms: Math.sqrt(power / (2 * (end - start) * hz)),
        width: Math.sqrt(side / power),
      });
    }
    return { windows, joins };
  }, cues);
  console.log(stats);
  assert.deepEqual(Object.keys(stats.joins).sort(), ['canopy', 'depth', 'squall']);
  for (const delta of Object.values(stats.joins)) assert.ok(delta < 0.0001);
  for (const w of stats.windows) {
    assert.ok(w.peak < 1 && w.rms > 0.0001, w.name);
    assert.ok(w.channels === 2 && w.width > 0.001, w.name);
  }
  assert.deepEqual(errors, []);
  console.log('PASS decoded FLAC, three loop joins, both triggered cues and stereo levels');
} finally {
  await browser.close();
}
