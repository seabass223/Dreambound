// Render the actual half-second slots on both Web Audio sample grids.
// Verify a wet cave in stereo and the oscillator-only path.
import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';
const browser = await openBrowser();
try {
  const page = await browser.newPage();
  await page.goto(new URL('NOTICE.txt', process.env.GAME_URL || 'http://localhost:5173/').href, {
    timeout: 180000,
  });
  for (const hz of [44100, 48000]) {
    const stats = await page.evaluate(async (hz) => {
      const { AudioEngine } = await import('/src/audio/engine.js');
      const { FieldSound } = await import('/src/audio/field.js');
      let seed = 26;
      Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      const count = 64,
        step = Math.round(hz * 0.7),
        e = new AudioEngine(),
        ac = (e.ctx = new OfflineAudioContext(2, step * (count + 2), hz));
      e.route = e.fxBus = ac.createGain();
      e.fxBus.connect(ac.destination);
      const field = (e.field = new FieldSound(e));
      const buf = await ac.decodeAudioData(await (await fetch('/sound/drops.flac')).arrayBuffer());
      const takes = [];
      let last = -1;
      const src = e.src.bind(e);
      e.src = (...args) => {
        const n = src(...args);
        const start = n.start.bind(n);
        n.start = (t, first, length) => {
          const take = Math.floor(first / 0.5);
          if (args[0] !== buf || Math.abs(first - take * 0.5 - 0.016) > 1e-6 || take === last || take > 7)
            throw Error('Invalid take or adjacent repeat ' + take);
          if (length > 0.47 || args[2] < 0.82 || args[2] > 1.14) throw Error('Invalid timing');
          takes[take] = 1 + (takes[take] || 0);
          last = take;
          start(t, first, length);
        };
        return n;
      };
      e.sfx_drip({ pos: { x: 0, y: 0, z: -2 } }, 0.01);
      field.buffers.drops = ac.createBuffer(1, hz, hz);
      if (field.drop(e.route, 0)) throw Error('Accepted damaged asset');
      field.buffers.drops = buf;
      for (let i = 0; i < count; i++)
        e.sfx_drip({ pos: { x: i % 2 ? 1.5 : -1.5, y: -0.4, z: -1.35 } }, 0.01 + ((i + 1) * step) / hz);
      const mix = await ac.startRendering(),
        a = mix.getChannelData(0),
        b = mix.getChannelData(1);
      let max = 0,
        guard = 0,
        min = 1,
        stereo = Infinity,
        peakTime = 0;
      for (let i = 0; i < count + 1; i++) {
        let peak = 0,
          el = 0,
          er = 0,
          instant = 0;
        for (let k = 0; k < step; k++) {
          const id = i * step + k;
          const m = Math.max(Math.abs(a[id]), Math.abs(b[id]));
          if (m > peak) {
            peak = m;
            instant = k;
          }
          if (k > hz * 0.55) guard = Math.max(guard, m);
          el += a[id] * a[id];
          er += b[id] * b[id];
        }
        if (i) stereo = Math.min(stereo, i % 2 ? el / er : er / el);
        max = Math.max(max, peak);
        min = Math.min(min, peak);
        peakTime = Math.max(peakTime, instant / hz);
      }
      return {
        hz,
        min,
        max,
        guard,
        stereo,
        peakTime,
        takes,
        seconds: buf.duration,
        channels: buf.numberOfChannels,
      };
    }, hz);
    console.log('Impact mix', stats);
    assert.ok(stats.stereo > 1.8 && stats.guard < 1e-6 && stats.min > 0.004 && stats.max < 0.25);
    assert.equal(stats.channels, 1);
    assert.ok(Math.abs(stats.seconds - 4) < 0.001);
    assert.equal(stats.takes.length, 8);
    for (const count of stats.takes) assert.ok(count > 0);
  }
  console.log('PASS variation, spatial falloff, sample guard and synthesizer fallback');
} finally {
  await browser.close();
}
