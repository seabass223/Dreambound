// A small delayed query ring for the optional profiler. Never wait for an
// unfinished result. Some browsers withhold the extension for privacy.
export function gpuTimer(gl) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return null;
  const queries = [];
  const target = ext.TIME_ELAPSED_EXT;
  let read = 0,
    write = 0,
    pending = 0,
    active = false;
  let samples = 0,
    sum = 0;

  function reset() {
    if (active) gl.endQuery(target);
    for (const query of queries) gl.deleteQuery(query);
    queries.length = 0;
    active = false;
    read = write = pending = samples = sum = 0;
  }

  return {
    begin() {
      if (gl.isContextLost() || active) return;
      if (pending && gl.getQueryParameter(queries[read], gl.QUERY_RESULT_AVAILABLE)) {
        if (gl.getParameter(ext.GPU_DISJOINT_EXT)) reset();
        else {
          sum += gl.getQueryParameter(queries[read], gl.QUERY_RESULT) * 1e-6;
          samples++;
          read = (read + 1) % 6;
          pending--;
        }
      }
      if (pending === 6) return;
      const q = queries[write] || gl.createQuery();
      if (!q) return;
      queries[write] = q;
      gl.beginQuery(target, q);
      active = true;
    },
    end() {
      if (!active) return;
      gl.endQuery(target);
      write = (write + 1) % 6;
      pending++;
      active = false;
    },
    average() {
      const ms = samples ? sum / samples : null;
      sum = samples = 0;
      return ms;
    },
    dispose: reset,
  };
}
