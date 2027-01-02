// Keep rendering throughout the expedition. In live mode the game owns
// its clock, resolution and frame budget. For deterministic comparison
// the fixed mode renders one 1/60 s step on each animation callback.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { readings } from './device/readings.js';

export function paceWalk(live) {
  const next = () => new Promise(requestAnimationFrame);
  const samples = [], checkpoints = [], slow = [];
  const uploads = [], night = [];
  const index = () => samples.length + (previous ? 1 : 0);
  const init = renderer.initTexture;
  renderer.initTexture = function (texture, ...args) {
    const start = performance.now();
    const result = init.call(this, texture, ...args);
    const ms = performance.now() - start;
    const { image, name } = texture;
    if (image && (ms > 5 || image.width >= 1024)) {
      uploads.push({
        index: index(), ms: +ms.toFixed(2),
        width: image.width, height: image.height, source: image.constructor.name,
        name: name || (image.src?.startsWith('blob:') ? '' : image.src?.split('/').pop()),
      });
    }
    return result;
  };
  const canvas = renderer.domElement;
  const gl = renderer.getContext();
  let previous, submitted, last, finished = false;
  const interrupted = () => document.hidden || gl.isContextLost();
  const record = (t, driverMs) => {
    if (previous) {
      previous.intervalMs = +(t - last).toFixed(3);
      samples.push(previous);
      if (previous.intervalMs > 20.8) {
        slow.push({
          index: samples.length - 1, ...previous, driverMs,
          position: player.feet.toArray(), yaw: player.yaw, pitch: player.pitch,
        });
      }
      previous = null;
    }
    last = t;
  };
  const observe = (cpuMs) => {
    // Credits run on the DOM compositor. Count only the 3D portion.
    if (ctx.endingProps.credits.rolling) {
      finished = true;
      return;
    }
    const { calls, triangles } = renderer.info.render;
    previous = {
      calls, triangles, width: canvas.width, height: canvas.height, economical: fx.economical,
      field: +ctx.lod.field.toFixed(3), cpuMs, section: ctx.riding ? 'lift' : player.zone,
    };
    if (samples.length && samples.length % 1800 === 0)
      console.log('PACED', samples.length, 'frames', slow.length, 'over 20.8 ms', previous.section);
  };
  let elapsed = 0, waiting, fault;
  // Sample after the game's frame callback, even during asynchronous
  // terminal interaction and route planning. Use the same 50 ms cap as
  // the player simulation only when timing holds. Record the full delay.
  function tick(t) {
    if (interrupted()) fault = 'Interrupted live walk';
    if (last === undefined || t > last) {
      if (waiting && last !== undefined) elapsed += Math.min(50, t - last);
      record(t);
      observe();
    }
    requestAnimationFrame(tick);
    if (waiting && (fault || elapsed >= 49.95)) {
      elapsed -= 50;
      waiting();
      waiting = null;
    }
  }
  if (live)
    document.querySelector('.begin').addEventListener('click', () => requestAnimationFrame(tick), { once: true });
  window.pacedRun = {
    input: capture.input,
    fixed: !live,
    async step(duration) {
      if (duration !== 0.05) throw Error('Unexpected navigation interval');
      if (live) {
        await new Promise((resolve) => { waiting = resolve; });
        if (fault) throw Error(fault);
        return;
      }
      for (let i = 0; i < 3; i++) {
        const queued = performance.now();
        let t;
        do {
          t = await next();
          if (interrupted()) throw Error('Interrupted paced walk');
        } while (t <= last);
        record(t, +(queued - submitted).toFixed(2));
        const start = performance.now();
        capture.step(1 / 60);
        submitted = performance.now();
        observe(+(submitted - start).toFixed(2));
      }
    },
    checkpoint(name) {
      checkpoints.push({ name, end: index() });
    },
    nightBoundary() {
      night.push(index());
    },
    report() {
      return JSON.stringify({
        live, stepHz: live ? null : 60, samples, checkpoints, night, slow, finished, error: gl.getError(), ready: preloadStats,
        allocations: window.hitchReport?.(), uploads, maps: window.imageStats,
      });
    },
  };
}

export async function savePacing(page, out, browser, mobile, partial = false) {
  const raw = JSON.parse(await page.evaluate(() => window.pacedRun.report()));
  const { samples, checkpoints, slow } = raw;
  await mkdir(out, { recursive: true });
  if (partial)
    return writeFile(out + '/interrupted.json', JSON.stringify({ browser, mobile, ...raw }));
  const overall = readings(samples);
  // The long wait for dusk can skew whole-game percentiles. Keep every
  // frame in the total and report a second figure without that wait.
  const [from, to] = raw.night;
  assert.ok(from > 0 && to >= from && to <= samples.length);
  raw.withoutWait = readings(samples.slice(0, from).concat(samples.slice(to)));
  raw.nightWait = to > from ? readings(samples.slice(from, to)) : null;
  const sections = {};
  for (const key of ['surface', 'lift', 'tunnel'])
    sections[key] = readings(samples.filter(s => s.section === key));
  let start = 0;
  for (const checkpoint of checkpoints) {
    if (checkpoint.end > start) checkpoint.stats = readings(samples.slice(start, checkpoint.end));
    start = checkpoint.end;
  }
  await writeFile(out + '/paced.json', JSON.stringify({ browser, mobile, overall, sections, ...raw }));
  assert.equal(raw.error, 0);
  assert.equal(checkpoints.length, 40);
  assert.equal(start, samples.length);
  assert.ok(raw.finished && (raw.live ? overall.elapsedMs > 750000 : samples.length > 50000));
  assert.equal(slow.length, overall.over20_8ms);
  assert.ok(overall.meanDraws > 5 && overall.meanTriangles > 1000);
  console.log('PASS fully rendered walk', raw.live ? 'with adaptive rendering' : 'with fixed 1/60 steps', overall);
}
