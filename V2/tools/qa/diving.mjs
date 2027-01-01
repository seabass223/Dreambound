// Check water entries against both audio sample grids. Drive the actual
// creek emitter, including replies, short calls and long tremolos.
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
      const count = 22,
        step = Math.round(hz * 1.21),
        e = new AudioEngine(),
        ac = (e.ctx = new OfflineAudioContext(2, step * (count + 2), hz));
      e.route = e.fxBus = ac.createGain();
      e.fxBus.connect(ac.destination);
      const field = (e.field = new FieldSound(e));
      const buf = await ac.decodeAudioData(await (await fetch('/sound/dive.flac')).arrayBuffer());
      const takes = [];
      let last = -1;
      const src = e.src.bind(e);
      e.src = (...args) => {
        const n = src(...args);
        const start = n.start.bind(n);
        n.start = (t, first, length) => {
          const take = Math.floor(first);
          if (args[0] !== buf || Math.abs(first - take - 0.027) > 1e-6 || take === last || take > 1)
            throw Error('Invalid take or adjacent repeat ' + take);
          if (length > 0.945 || args[2] < 0.92 || args[2] > 1.095) throw Error('Invalid timing');
          takes[take] = 1 + (takes[take] || 0);
          last = take;
          start(t, first, length);
        };
        return n;
      };
      e.sfx_dive({ pos: { x: 0, y: 0, z: -2 } }, 0.01);
      field.buffers.dive = ac.createBuffer(1, hz, hz);
      if (field.dive(e.route, 0)) throw Error('Accepted damaged asset');
      field.buffers.dive = buf;
      for (let i = 0; i < count; i++)
        e.sfx_dive({ pos: { x: i % 2 ? 1.5 : -1.5, y: -0.4, z: -1.35 } }, 0.01 + ((i + 1) * step) / hz);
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
          if (k > hz * 1.08) guard = Math.max(guard, m);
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
    assert.ok(Math.abs(stats.seconds - 2) < 0.001);
    assert.equal(stats.takes.length, 2);
    for (const count of stats.takes) assert.equal(count, 11);
    assert.ok(stats.peakTime < 0.06);
    const calls = await page.evaluate(async (hz) => {
      const { AudioEngine } = await import('/src/audio/engine.js');
      const { Vector3 } = await import('/node_modules/three/build/three.module.js');
      const { volume } = await import('/src/world/chorus.js');
      const engine = new AudioEngine();
      let seed = 460007;
      Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      const n = 16;
      let i = -1,
        start = -1,
        begin = 0,
        pan = 0,
        notes = 0,
        duration = 0,
        now = 0;
      const spots = Array.from({ length: 10 }, (_, i) => new Vector3((i - 5) * 2, 0, -3.5));
      const ctx = (engine.ctx = new OfflineAudioContext(2, 8 * hz * n, hz));
      engine.now = () => now;
      engine.outdoor = ctx.createGain();
      engine.outdoor.connect(ctx.destination);
      engine.altDeg = -8;
      engine.listenerPos.set(0, 0, 0);
      const panner = engine.panner.bind(engine);
      engine.panner = (p, ...rest) => {
        if (spots[i] !== p) throw Error('site ' + i);
        pan++;
        return panner(p, ...rest);
      };
      const schedule = [];
      const e = engine.registerEmitter('frogs', new Vector3(), 'surface', {
        spots,
        canCall: (k) => k !== 2 && k !== 7,
        beginCall: (k) => {
          if (k === 2 || k === 7 || spots[k].length() <= 4.5) throw Error('busy');
          begin++;
          i = k;
          start = now;
        },
        pulse: (k, t, d, level) => {
          if (k !== i || start < 0 || t < start || d < 0.065 || d > 0.86 || level < 0.1 || level > 1)
            throw Error('pulse');
          const cue = [t, t + d, level];
          if (volume([cue], t + 0.01) < level * 0.98 || volume([cue], t + d + 0.09) !== 0) throw Error('pose');
          notes++;
          duration += d;
          schedule.push(t);
        },
      });
      e.node.gain.value = 0.28;
      for (let j = 0; j < n; j++) {
        now = j * 8;
        e.tick(127);
      }
      e.canCall = () => false;
      const prior = notes;
      for (let j = 0; j < 20; j++) e.tick(120);
      if (notes !== prior) throw Error('still singing underwater');
      const mix = await ctx.startRendering();
      const left = mix.getChannelData(0),
        right = mix.getChannelData(1);
      let min = Infinity,
        max = 0;
      for (const t of schedule) {
        const index = Math.floor(t * hz);
        let sample = 0;
        for (let j = index; j < Math.min(index + hz * 0.09, left.length); ++j) {
          sample = Math.max(sample, Math.abs(left[j]), Math.abs(right[j]));
        }
        min = Math.min(min, sample);
        max = Math.max(max, sample);
      }
      return { notes, duration, begin, pan, min, max };
    }, hz);
    console.log('Calls', hz, calls);
    assert.equal(calls.pan, calls.begin);
    assert.ok(calls.pan > 12 && calls.notes >= 25 && calls.min > 0.00018 && calls.max < 0.42);
  }
  console.log('PASS variation, spatial falloff, sample guard and synthesizer fallback');
} finally {
  await browser.close();
}
