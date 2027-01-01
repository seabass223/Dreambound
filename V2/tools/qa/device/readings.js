// A severely overloaded software renderer can deliver one frame a minute.
// Keep small positive values distinct from a stopped animation.
export const rateText = (fps) => (fps < 0.01 ? '<0.01' : fps.toFixed(fps < 1 ? 2 : 1));

// Some browsers only expose a generic renderer name. Record a warning
// for a recognised CPU backend, without saving the GPU name or model.
export function softwareDetected(gl) {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  return /swiftshader|llvmpipe|softpipe|swrast|software rasterizer|microsoft basic render driver/i.test(name);
}

// One sample for each successive animation callback with a real game frame.
// Use the ratio of counts to elapsed time, not the mean of instantaneous FPS.
export function readings(samples) {
  if (!samples.length) throw Error('No animation intervals');
  const times = samples.map((s) => s.intervalMs).sort((a, b) => a - b);
  const n = times.length;
  let elapsedMs = 0,
    draws = 0,
    triangles = 0,
    reduced = 0;
  let smallest = samples[0],
    largest = smallest;
  for (const s of samples) {
    if (!(s.intervalMs > 0 && Number.isFinite(s.intervalMs))) throw Error('Missing frame timestamp');
    elapsedMs += s.intervalMs;
    draws += s.calls;
    triangles += s.triangles;
    if (s.economical) reduced++;
    if (s.width * s.height < smallest.width * smallest.height) smallest = s;
    if (s.width * s.height > largest.width * largest.height) largest = s;
  }
  const round = (v) => Math.round(v * 100) / 100;
  const quantile = (p) => round(times[Math.ceil(p * n) - 1]);
  const rate = (1000 * n) / elapsedMs;
  return {
    intervals: n,
    elapsedMs: round(elapsedMs),
    fps: rate < 1 ? +rate.toPrecision(5) : round(rate),
    medianMs: quantile(0.5),
    p95Ms: quantile(0.95),
    p99Ms: quantile(0.99),
    slowestMs: quantile(1),
    over20_8ms: times.filter((t) => t > 20.8).length,
    meanDraws: Math.round(draws / n),
    meanTriangles: Math.round(triangles / n),
    minBuffer: [smallest.width, smallest.height],
    maxBuffer: [largest.width, largest.height],
    economicalFrames: reduced,
  };
}
