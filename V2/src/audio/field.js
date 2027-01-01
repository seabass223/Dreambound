// Generated stereo ambience sits under the procedural point emitters. Each layer
// has its own bus, so the lift, sealed rooms and camera feed retain isolation.
const cues = ['canopy', 'depth', 'squall', 'lift', 'collapse', 'steps', 'drops', 'wings', 'dive', 'breaker'];
// Eight sets of four isolated contacts. Each occupies a half-second
// slot. The final 50 ms are silent so a rate change cannot expose a cut.
// The cave shares the stone recordings with a slower tread and more of
// the existing room reverb. Gains are relative to the near bus.
const steps = {
  grass: [0, 0.074, 1],
  dirt: [1, 0.079, 1],
  gravel: [2, 0.067, 1],
  rock: [3, 0.087, 1.02],
  wood: [4, 0.161, 1],
  ladder: [5, 0.152, 1.045],
  metal: [6, 0.154, 1],
  cave: [3, 0.081, 0.9],
  wade: [7, 0.146, 1],
};

const sources = new Map();
export function preloadField() {
  for (const key of cues) {
    const url = import.meta.env.BASE_URL + 'sound/' + key + '.flac';
    sources.set(
      key,
      fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .catch(() => null)
    );
  }
}

// Only for ambient parameters owned exclusively by the frame mixer.
// An exponential approach continues without more events until its
// destination or time constant changes. Never coalesce one-shot envelopes.
const targets = new WeakMap();
export function setBedTarget(param, value, now, tau) {
  if (!param) return;
  const prev = targets.get(param);
  if (prev) {
    if (prev.value === value && prev.tau === tau && now >= prev.time) return;
    prev.value = value;
    prev.tau = tau;
    prev.time = now;
  } else targets.set(param, { value, tau, time: now });
  param.setTargetAtTime(value, now, tau);
}

// Rotate the join inside the clip, blending across the old boundary. The new
// boundary is two consecutive samples in the original recording.
function seam(buffer) {
  const n = Math.floor(1.25 * buffer.sampleRate);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const a = buffer.getChannelData(c);
    for (let i = 0; i < n; i++) {
      const x = (Math.PI * i) / (2 * n);
      a[a.length - n + i] = a[a.length - n + i] * Math.cos(x) + a[i] * Math.sin(x);
    }
  }
  return n / buffer.sampleRate;
}

export class FieldSound {
  constructor(engine) {
    this.engine = engine;
    this.buffers = {};
    this.layers = {};
    for (const [key, pending] of sources) {
      pending
        .then(async (bytes) => {
          if (!bytes) return;
          const buffer = await engine.ctx.decodeAudioData(bytes);
          this.buffers[key] = buffer;
          if (
            key === 'lift' ||
            key === 'collapse' ||
            key === 'steps' ||
            key === 'drops' ||
            key === 'wings' ||
            key === 'dive' ||
            key === 'breaker'
          )
            return;
          const loop = engine.src(buffer);
          loop.loopStart = seam(buffer);
          loop.loopEnd = buffer.duration;
          const gain = engine.gain(0);
          this.layers[key] = gain.gain;
          loop.connect(gain).connect(key === 'depth' ? engine.world : engine.outdoor);
          loop.start(engine.now(), loop.loopStart);
        })
        .catch(() => {}); // browser without FLAC still has the complete synth mix
    }
    sources.clear();
  }

  play(key, bus, t, gain, speed) {
    const clip = this.buffers[key];
    if (!clip) return;
    const shot = this.engine.src(clip, false, speed);
    shot.connect(this.engine.gain(gain)).connect(bus);
    shot.start(t);
  }

  // Play one short take at the perch, with the first downbeat just
  // after lift-off. Drive the wing animation from the same pitch change.
  flutter(pos, t) {
    const clip = this.buffers.wings;
    if (!clip || clip.duration < 4.999) return 1;
    const last = this.lastFlutter;
    const take =
      last === undefined ? Math.floor(Math.random() * 5) : (last + 1 + Math.floor(Math.random() * 4)) % 5;
    this.lastFlutter = take;
    const rate = 0.94 + Math.random() * 0.15;
    const o = this.engine.panner(pos, 3, 1);
    o.connect(this.engine.birdBus);
    const source = this.engine.src(clip, false, rate);
    source.connect(this.engine.gain(0.18)).connect(o);
    source.onended = () => o.disconnect();
    source.start(t, take + 0.033, 0.92);
    return rate;
  }

  // Impulse peaks sit 45 ms from each slot's start. Skip the
  // leading quiet interval so the water and its contact stay together.
  dive(out, t) {
    const clip = this.buffers.dive;
    if (!clip || clip.duration < 1.999) return false;
    const slot = this.entry === undefined ? (Math.random() < 0.5 ? 0 : 1) : 1 - this.entry;
    this.entry = slot;
    const source = this.engine.src(clip, false, 0.923 + 0.17 * Math.random());
    source.connect(this.engine.gain(slot ? 0.243 : 0.207)).connect(out);
    source.start(t, slot + 0.027, 0.942);
    return true;
  }

  // Return spring in the first slot, closing the circuit in the
  // second. The heavier recording ends in the same relay as before.
  breaker(out, t, on) {
    const clip = this.buffers.breaker;
    if (!clip || clip.duration < 1.499) return false;
    const source = this.engine.src(clip, false, 0.971 + 0.058 * Math.random());
    source.connect(this.engine.gain(0.79)).connect(out);
    source.start(t, (on ? 0.75 : 0) + 0.013, 0.71);
    return true;
  }

  drop(out, t) {
    const clip = this.buffers.drops;
    if (!clip || clip.duration < 3.99) return false;
    const prev = this.lastDrip;
    const take =
      prev === undefined ? Math.floor(Math.random() * 8) : (prev + 1 + Math.floor(Math.random() * 7)) % 8;
    this.lastDrip = take;
    const rate = 0.82 + Math.random() * 0.32;
    const source = this.engine.src(clip, false, rate);
    source.connect(this.engine.gain(0.143 + Math.random() * 0.05)).connect(out);
    source.start(t, take * 0.5 + 0.016, 0.45);
    return true;
  }

  // Preserve the procedural step until decoding finishes and whenever
  // the browser lacks a FLAC decoder. Two shared panners make a small
  // change of weight audible in headphones without moving the listener.
  step(surface, t, run) {
    const clip = this.buffers.steps;
    const spec = Object.hasOwn(steps, surface) && steps[surface];
    if (!clip || !spec || clip.duration < 15.999) return false;
    const [group, volume, pitch] = spec;
    const { ctx, near } = this.engine;
    if (!this.feet) {
      this.feet = [-0.085, 0.085].map((x) => {
        if (!ctx.createStereoPanner) return near;
        const pan = ctx.createStereoPanner();
        pan.pan.value = x;
        pan.connect(near);
        return pan;
      });
      this.side = 0;
      this.last = new Int8Array(8).fill(-1);
    }
    const prev = this.last[group];
    const take = prev < 0 ? Math.floor(Math.random() * 4) : (prev + 1 + Math.floor(Math.random() * 3)) % 4;
    this.last[group] = take;
    const rate = pitch * (run ? 1.056 : 1) * (0.958 + Math.random() * 0.084);
    const gain = volume * (run ? 0.75 : 1) * (0.93 + Math.random() * 0.14);
    const source = this.engine.src(clip, false, rate);
    source.connect(this.engine.gain(gain)).connect(this.feet[this.side]);
    this.side = 1 - this.side;
    source.start(t, (4 * group + take) * 0.5, 0.48);
    return true;
  }

  update(now, env, storm) {
    const cave = env.zone === 'tunnel';
    const open = cave ? 0 : 1 - (env.muted || 0);
    const day = Math.min(1, Math.max(0, (env.altDeg + 4) / 14));
    // The forest recording is intentionally very quiet (-59.5 dB RMS).
    setBedTarget(this.layers.canopy, open * day * (1 - storm) * (env.underDome ? 5 : 11), now, 0.8);
    setBedTarget(this.layers.depth, cave ? (env.room ? 0.03 : 0.13) : 0, now, 0.55);
    setBedTarget(this.layers.squall, open * storm * 0.46, now, 0.45);
  }
}
