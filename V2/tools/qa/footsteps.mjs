// Exercise the actual game sampler in an OfflineAudioContext. This needs
// a Vite dev server. The ambient layers are checked separately in field.mjs.
import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';

const browser = await openBrowser();
try {
  const page = await browser.newPage();
  const root = process.env.GAME_URL || 'http://127.0.0.1:5173/';
  await page.goto(new URL('NOTICE.txt', root).href, { timeout: 120000 });
  for (const hz of [44100, 48000]) {
    const stats = await page.evaluate(async (hz) => {
      const { AudioEngine } = await import('/src/audio/engine.js');
      const { FieldSound } = await import('/src/audio/field.js');
      let seed = 827;
      Math.random = () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
      const kinds = ['grass', 'dirt', 'gravel', 'rock', 'wood', 'ladder', 'metal', 'cave', 'wade'];
      const n = 24;
      const step = Math.round(hz * 0.62);
      const e = new AudioEngine();
      const ac = (e.ctx = new OfflineAudioContext(2, step * (1 + n * kinds.length), hz));
      e.near = ac.createGain();
      e.near.connect(ac.destination);
      e.white = e.noiseBuffer('white', 1);
      e.brown = e.noiseBuffer('brown', 1);
      const field = (e.field = new FieldSound(e));
      const asset = await fetch('/sound/steps.flac');
      const bank = await ac.decodeAudioData(await asset.arrayBuffer());
      if (bank.numberOfChannels !== 1 || Math.abs(bank.duration - 16) > 2 / hz) throw Error('decode');
      if (field.step('metal', 0, false)) throw Error('Missing bank');
      field.buffers.steps = e.white;
      if (field.step('wood', 0, false)) throw Error('Truncated bank');
      field.buffers.steps = bank;
      if (field.step('unknown', 0, false) || field.step('constructor', 0, false)) throw Error('Unknown floor');
      const src = e.src.bind(e);
      const takes = [];
      e.src = (...args) => {
        const node = src(...args);
        if (args[0] !== bank) return node;
        const start = node.start.bind(node);
        node.start = (t, offset, dur) => {
          if (node.loop || dur > 0.499 || !dur || (offset * 2) % 1 !== 0) throw Error('Slice bounds');
          const rate = node.playbackRate.value;
          takes.push([offset * 2, rate]);
          start(t, offset, dur);
        };
        return node;
      };
      // Isolate the actual contacts from the occasional independent floorboard creak.
      let creaks = 0;
      e.creak = () => creaks++;
      const count = n * kinds.length;
      for (let i = 0; i < count; i++) {
        e.sfx_step({ surface: kinds[Math.floor(i / n)], run: i % n >= n / 2 }, (i * step) / hz + 0.01);
      }
      delete field.buffers.steps;
      e.sfx_step({ surface: 'wade' }, (count * step) / hz + 0.01);
      if (takes.length !== count || !creaks) throw Error('Routing');
      const out = await ac.startRendering();
      const l = out.getChannelData(0);
      const r = out.getChannelData(1);
      let peak = 0;
      let end = 0;
      let fallback = 0;
      const rms = [];
      const last = [];
      const seen = new Set();
      for (let i = 0; i <= count; i++) {
        let a = 0;
        let b = 0;
        for (let j = 0; j < step; j++) {
          const k = i * step + j;
          a += l[k] ** 2;
          b += r[k] ** 2;
          peak = Math.max(peak, Math.abs(l[k]), Math.abs(r[k]));
          if (i < count && j >= step - hz * 0.03) end = Math.max(end, Math.abs(l[k]), Math.abs(r[k]));
        }
        const energy = Math.sqrt((a + b) / (2 * step));
        if (i === count) {
          fallback = energy;
          break;
        }
        const [slot, rate] = takes[i];
        const group = [0, 1, 2, 3, 4, 5, 6, 3, 7][Math.floor(i / n)];
        if (rate < 0.85 || rate > 1.17 || Math.floor(slot / 4) !== group || last[group] === slot)
          throw Error('Contact ' + i + ' unexpected ' + slot + ' at ' + rate);
        last[group] = slot;
        seen.add(slot);
        if (ac.createStereoPanner && (i % 2 ? b <= a : a <= b)) throw Error('Balance at ' + i);
        rms.push(energy);
      }
      return {
        count,
        slots: seen.size,
        min: Math.min(...rms),
        max: Math.max(...rms),
        peak,
        end,
        fallback,
        creaks,
      };
    }, hz);
    console.log(hz, stats);
    assert.equal(stats.slots, 32);
    assert.ok(stats.min > 0.0006 && stats.max < 0.015 && stats.peak < 0.15);
    assert.ok(stats.fallback > 0.0001 && stats.end < 0.00002);
  }
  console.log('PASS walk, run, alternating feet and fallback at both sample rates');
} finally {
  await browser.close();
}
