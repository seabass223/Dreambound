// Profile allocations requested from WebGL, including mips. This is not the
// process's GPU memory. It excludes drivers, the backbuffer and compression.
export function profileMemory() {
  const gl = WebGL2RenderingContext.prototype;
  const tex = new Map(),
    buffers = new Map(),
    fb = new Map();
  const sizes = new Map([
    [gl.R8, 1],
    [gl.RG8, 2],
    [gl.RGB8, 3],
    [gl.RGB9_E5, 4],
    [gl.RGBA8, 4],
    [gl.SRGB8_ALPHA8, 4],
    [gl.RGBA16F, 8],
    [gl.RG16F, 4],
    [gl.R16F, 2],
    [gl.RGBA32F, 16],
    [gl.R32F, 4],
    [gl.DEPTH_COMPONENT16, 2],
    [gl.DEPTH_COMPONENT24, 4],
    [gl.DEPTH24_STENCIL8, 4],
  ]);
  const bytes = { tex: 0, buffers: 0, samples: 0, peak: 0 };
  function put(group, key, bucket, n = 0) {
    bytes[bucket] += n - (group.get(key) || 0);
    if (n) group.set(key, n);
    else group.delete(key);
    bytes.peak = Math.max(bytes.peak, bytes.tex + bytes.buffers + bytes.samples);
  }
  function watch(name, fn) {
    const original = gl[name];
    gl[name] = function (...a) {
      fn(...a);
      return original.apply(this, a);
    };
  }
  const bound = {},
    unitBindings = {};
  let unit = gl.TEXTURE0,
    rb;
  watch('activeTexture', (u) => (unit = u));
  watch('bindTexture', (target, o) => {
    (unitBindings[unit] ??= {})[target] = o;
  });
  watch('deleteTexture', (o) => put(tex, o, 'tex'));
  watch('texStorage2D', (t, levels, format, w, h) => {
    const obj = unitBindings[unit]?.[t];
    const layers = t === gl.TEXTURE_CUBE_MAP ? 6 : 1;
    let n = 0;
    for (let i = 0; i < levels; i++) n += Math.max(1, w >> i) * Math.max(1, h >> i);
    put(tex, obj, 'tex', n * layers * (sizes.get(format) ?? 4));
  });
  watch('texStorage3D', (t, levels, format, w, h, depth) => {
    const obj = unitBindings[unit]?.[t];
    let n = 0;
    for (let i = 0; i < levels; i++)
      n += Math.max(1, w >> i) * Math.max(1, h >> i) * (t === gl.TEXTURE_3D ? Math.max(1, depth >> i) : depth);
    put(tex, obj, 'tex', n * (sizes.get(format) ?? 4));
  });
  watch('bindRenderbuffer', (t, o) => (rb = o));
  watch('renderbufferStorage', (t, f, w, h) => put(fb, rb, 'samples', w * h * (sizes.get(f) ?? 4)));
  watch('renderbufferStorageMultisample', (t, k, f, w, h) =>
    put(fb, rb, 'samples', k * w * h * (sizes.get(f) ?? 4))
  );
  watch('deleteRenderbuffer', (o) => put(fb, o, 'samples'));
  watch('bindBuffer', (t, o) => (bound[t] = o));
  watch('bufferData', (t, d) => put(buffers, bound[t], 'buffers', typeof d === 'number' ? d : d?.byteLength));
  watch('deleteBuffer', (o) => put(buffers, o, 'buffers'));
  // Return the current totals without traversing the scene during play.
  window.resourceBytes = () => ({ ...bytes });
  window.resources = () => {
    const allocated = new Set(),
      textures = new Map();
    let cpu = 0;
    function attr(a) {
      const b = a?.array?.buffer;
      if (!b || allocated.has(b)) return;
      allocated.add(b);
      cpu += b.byteLength;
    }
    const register = (t, name) => {
      if (!t?.isTexture || !t.image?.width || textures.has(t.source)) return;
      const size = t.image.width * t.image.height * (t.image.depth || 1);
      const gpu = tex.get(renderer.properties.get(t)?.__webglTexture) || 0;
      textures.set(t.source, { name: t.image.src?.split('/').pop()?.slice(0, 56) || name, size, gpu });
    };
    scene.traverse((o) => {
      const g = o.geometry;
      if (g) {
        attr(g.index);
        Object.values(g.attributes).forEach(attr);
        attr(o.instanceMatrix);
        attr(o.instanceColor);
      }
      const m = o.material;
      if (!m) return;
      for (const [k, v] of Object.entries(m)) register(v, o.name + ' ' + k);
      for (const [k, v] of Object.entries(m.uniforms || {})) register(v.value, o.name + ' ' + k);
    });
    const names = [...textures.values()].sort((a, b) => b.size - a.size);
    return {
      bytes: { ...bytes },
      meshes: cpu,
      sourcePixels: names.reduce((v, t) => v + t.size, 0),
      names,
      info: { ...renderer.info.memory },
    };
  };
}
