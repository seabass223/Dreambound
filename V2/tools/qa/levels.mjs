// Compare actual Web Audio envelopes on the same signal at both common
// device rates. The old control stream is in the left channel. The right
// receives the ambient tracker's reduced stream. Nothing goes to speakers.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openBrowser } from './browser.mjs';

const code = await readFile(process.argv[2] || 'src/audio/field.js', 'utf8');
const browser = await openBrowser();
try {
  const page = await browser.newPage();
  const readings = await page.evaluate(async (text) => {
    const uri = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
    const { setBedTarget } = await import(uri);
    URL.revokeObjectURL(uri);
    const results = [];
    for (const sampleRate of [44100, 48000]) {
      const ctx = new OfflineAudioContext(2, sampleRate * 12, sampleRate);
      const source = ctx.createConstantSource();
      source.offset.value = 1;
      const left = ctx.createGain(),
        right = ctx.createGain(),
        out = ctx.createChannelMerger(2);
      left.gain.value = right.gain.value = 0;
      source.connect(left).connect(out, 0, 0);
      source.connect(right).connect(out, 0, 1);
      out.connect(ctx.destination);
      source.start(0);
      let scheduled = 0;
      const original = right.gain.setTargetAtTime.bind(right.gain);
      right.gain.setTargetAtTime = (...ev) => {
        scheduled++;
        return original(...ev);
      };
      const n = 720;
      for (let i = 0; i < n; i++) {
        const t = i / 60;
        const target = [1, 0.4, 0.07, 0.07, 0, 0.83, 0, 0.97][Math.floor(i / 90)];
        // During the constant .07 section test a change in ramp speed.
        const tau = [0.35, 0.4, 0.5, 0.12, 0.12, 0.55, 0.8, 0.2][Math.floor(i / 90)];
        left.gain.setTargetAtTime(target, t, tau);
        setBedTarget(right.gain, target, t, tau);
      }
      const result = await ctx.startRendering();
      const a = result.getChannelData(0),
        b = result.getChannelData(1);
      let max = 0,
        errors = 0,
        signal = 0;
      for (let i = 0; i < a.length; i++) {
        const diff = Math.abs(a[i] - b[i]);
        max = Math.max(max, diff);
        errors += diff * diff;
        signal += a[i] * a[i];
      }
      results.push({ sampleRate, samples: a.length, scheduled, n, max, relativeError: Math.sqrt(errors / signal) });
    }
    return results;
  }, code);
  console.log(readings);
  for (const r of readings) {
    assert.equal(r.scheduled, 8);
    assert.ok(r.max < 0.002 && r.relativeError < 0.002);
  }
  console.log('PASS envelopes, level changes and time-constant changes');
} finally {
  await browser.close();
}
