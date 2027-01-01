// Stimulate the real songs and panning in Web Audio. Check both common
// decoder rates, all takes and the path before a FLAC becomes available.
import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';
const browser = await openBrowser();
try {
  const page = await browser.newPage();
  await page.goto(new URL('NOTICE.txt', process.env.GAME_URL || 'http://localhost:5173/').href);
  for (const hz of [44100, 48000]) {
    const stats = await page.evaluate(async (hz) => {
      const { AudioEngine } = await import('/src/audio/engine.js');
      const { FieldSound } = await import('/src/audio/field.js');
      const T = await import('/node_modules/three/build/three.module.js');
      let seed = 12002;
      Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      const n = 25;
      const e = new AudioEngine(),
        ac = (e.ctx = new OfflineAudioContext(2, (n + 13) * hz * 1.2, hz));
      const field = (e.field = new FieldSound(e));
      e.birdBus = ac.createGain();
      e.birdBus.connect(ac.destination);
      const anchor = new T.Vector3(4, 2, -1);
      if (field.flutter(anchor, 0) !== 1) throw Error('no fallback before decode');
      const buf = (field.buffers.wings = await ac.decodeAudioData(
        await (await fetch('/sound/wings.flac')).arrayBuffer()
      ));
      const takes = [],
        rates = [];
      const src = e.src.bind(e);
      e.src = (...args) => {
        const s = src(...args);
        if (args[0] === buf) {
          const start = s.start.bind(s);
          s.start = (t, offset, duration) => {
            const k = Math.floor(offset);
            if (k === takes.at(-1) || Math.abs(offset - k - 0.033) > 1e-5 || k < 0 || k > 4 || duration > 0.94)
              throw Error('take offset');
            if (s.loop || s.playbackRate.value < 0.939 || s.playbackRate.value > 1.091) throw Error('envelope');
            takes.push(k);
            rates.push(s.playbackRate.value);
            start(t, offset, duration);
          };
        }
        return s;
      };
      for (let j = 0; j < n; j++) {
        anchor.x = j % 2 ? -4 : 4;
        const rate = field.flutter(anchor, j * 1.2);
        if (Math.abs(rate - rates[j]) > 1e-6) throw Error('sync');
      }
      e.white = e.noiseBuffer('white');
      e.altDeg = 20;
      e.pickPerch = () => ({ pos: anchor });
      const center = new T.Vector3(0, 0, 0);
      let notes = 0,
        singers = 0;
      for (let j = 0; j < 3; j++) {
        e.timeOffset = 1.2 * n + j * 4;
        const i = e.singers.length;
        e.bird(center, 1);
        const singer = e.singers[i];
        if (!singer.perch || !singer.pos.equals(anchor) || singer.pos === anchor || singer.born !== e.timeOffset)
          throw Error('perch');
        for (const [start, end, level] of singer.notes) {
          if (start < e.timeOffset + 0.049 || end > singer.end || !(level > 0) || !(end > start))
            throw Error('note');
          notes++;
        }
        singers++;
      }
      const sound = await ac.startRendering();
      const channels = [0, 1].map((i) => sound.getChannelData(i));
      let min = 1,
        peak = 0,
        max = 0,
        leaks = 0,
        attacks = 0,
        early = 0,
        late = 0;
      const rms = (x, a, b) => {
        let v = 0,
          count = 0;
        for (let i = Math.floor(a * hz); i < Math.floor(b * hz); i++) {
          v += x[i] * x[i];
          count++;
          peak = Math.max(peak, Math.abs(x[i]));
        }
        return Math.sqrt(v / count);
      };
      for (let j = 0; j < n; j++) {
        const t = j * 1.2;
        const left = rms(channels[0], t, t + 1),
          right = rms(channels[1], t, t + 1);
        const signal = Math.max(left, right);
        if ((j % 2 ? left : right) < signal) leaks++;
        min = Math.min(min, signal);
        max = Math.max(max, signal);
        const channel = channels[j % 2 ? 0 : 1];
        const before = rms(channel, t, t + 0.015);
        const attack = rms(channel, t + 0.035, t + 0.12);
        if (attack > signal * 1.1) attacks++;
        early = Math.max(early, before);
        late = Math.max(late, rms(channel, t + 1.035, t + 1.17));
      }
      const voice = Math.max(...channels.map((ch) => rms(ch, n * 1.2, n * 1.2 + 11)));
      return {
        hz,
        n,
        distinct: new Set(takes).size,
        singers,
        notes,
        voice,
        min,
        max,
        peak,
        leaks,
        attacks,
        early,
        late,
      };
    }, hz);
    console.log(stats);
    assert.equal(stats.distinct, 5);
    assert.equal(stats.leaks, 0);
    assert(
      stats.min > 0.001 &&
        stats.max < 0.05 &&
        stats.attacks === stats.n &&
        stats.peak < 0.75 &&
        stats.late < 0.0001
    );
    assert(stats.singers === 3 && stats.notes >= 3 && stats.voice > 0.0001);
  }
  console.log('PASS launch attacks and stereo pan, no repeated takes, note schedules and positional songs');
} finally {
  await browser.close();
}
