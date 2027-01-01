// Playwright passes this function to the page. The navigation driver
// decides what to hold every 50 ms. Simulate the same duration at a
// different frequency, with the game's normal per-frame input consumption,
// collision substeps, LOD, world logic, sequences and audio updates.
// expedition() suppresses renderer calls and holds the environment map.
// These wall times include VM pauses and scheduling. They cannot give FPS.
export function timeSteps(hz) {
  const original = capture.step;
  const steps = hz / 20;
  const fixed = 1 / hz;
  const samples = { surface: [], tunnel: [], lift: [] };
  let decisions = 0;
  capture.step = (duration) => {
    if (duration !== 0.05) throw Error('Unexpected navigation interval ' + duration);
    decisions++;
    for (let n = 0; n < steps; n++) {
      const section = ctx.riding ? 'lift' : player.zone;
      const t = performance.now();
      original(fixed);
      samples[section].push(performance.now() - t);
    }
  };
  function stats(ms) {
    ms.sort((a, b) => a - b);
    const round = (t) => Math.round(t * 1000) / 1000;
    const pct = (p) => round(ms[Math.ceil(ms.length * p) - 1]);
    return {
      steps: ms.length,
      meanMs: round(ms.reduce((a, b) => a + b, 0) / ms.length),
      medianMs: pct(0.5),
      p95Ms: pct(0.95),
      p99Ms: pct(0.99),
      maxMs: pct(1),
      over16ms: ms.filter((t) => t > 16).length,
    };
  }
  window.stepSummary = () => {
    capture.step = original;
    return {
      hz,
      decisions,
      total: stats(Object.values(samples).flat()),
      surface: stats(samples.surface),
      tunnel: stats(samples.tunnel),
      lift: stats(samples.lift),
    };
  };
}
