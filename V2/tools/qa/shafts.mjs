// Compare the filtered sky integral to the twelve samples per full-size
// pixel used before this pass. Inject synthetic depth in device units:
// a window lattice, twigs, sky, layers of haze and a near occluder.
import { strict as assert } from 'node:assert';
import { openBrowser } from './browser.mjs';
const browser = await openBrowser();
const faults = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => faults.push(e.message));
  page.on('console', (m) => {
    if (/Shader Error|GL_(INVALID|ERROR|OUT_OF_MEMORY)|CONTEXT_LOST/i.test(m.text())) {
      faults.push(m.text().slice(0, 1200));
      console.log(faults.at(-1));
    }
  });
  await page.route('**/rays.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto(new URL('rays.html', process.env.GAME_URL ?? 'http://localhost:5173/').href);
  const rows = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { airLight } = await import('/src/render/airLight.js');
    const { atmo } = await import('/src/render/atmosphere.js');
    const { ShaderPass } = await import('/node_modules/three/examples/jsm/postprocessing/ShaderPass.js');
    const r = new T.WebGLRenderer({ antialias: false });
    r.info.autoReset = false;
    const gl = r.getContext();
    const camera = new T.PerspectiveCamera(68, 1, 0.12, 10000);
    const input = { texture: null, depthTexture: null };
    const pass = airLight(camera, { readBuffer: input });
    const prior = new ShaderPass(
      new T.ShaderMaterial({
        vertexShader: pass.material.vertexShader,
        fragmentShader: pass.material.fragmentShader.replace(
          /float v=texture2D\(tShafts[^;]+;/,
          `float v=0.;
          for(int i=0;i<12;i++){
            float t=(float(i)+noise)/12.;
            vec2 q=vUv+ray*(t*.93);
            float openSky=smoothstep(.99945,.99995,texture2D(tDepth,q).x);
            v+=openSky*(1.-t*.55);
          }`
        ),
        uniforms: pass.uniforms,
      })
    );
    if (prior.material.fragmentShader === pass.material.fragmentShader) throw new Error('reference');
    // Vite serves Three via optimised and raw module paths here. If
    // instanceof failed ShaderPass cloned the uniforms at creation.
    prior.material.uniforms = prior.uniforms = pass.uniforms;
    // Compare *both* integrations against a much denser reference.
    // The original twelve taps themselves sparkle on narrow branches.
    const high = new ShaderPass({
      vertexShader: pass.material.vertexShader,
      fragmentShader: prior.material.fragmentShader
        .replace('i<12;', 'i<96;')
        .replace('(float(i)+noise)/12.', '(float(i)+.5)/96.')
        .replace('v+=openSky', 'v+=.125*openSky'),
    });
    high.material.uniforms = high.uniforms = prior.uniforms;
    const target = new T.WebGLRenderTarget(1, 1);
    const rows = [];
    for (const [w, h] of [
      [427, 241],
      [320, 240],
      [704, 316],
      [177, 375],
    ]) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      target.setSize(w, h);
      const rgba = new Uint8Array(w * h * 4);
      const z = new Float32Array(w * h);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const u = x / w,
            v = y / h,
            i = x + w * y;
          rgba[4 * i] = 24 + Math.floor(65 * u);
          rgba[4 * i + 1] = 15 + Math.floor(38 * v);
          rgba[4 * i + 2] = 30 + Math.floor(105 * v);
          rgba[4 * i + 3] = 255;
          const d =
            u < 0.05
              ? 0.21
              : u > 0.68 && v < 0.35
                ? 300 + 1000 * v
                : x % 113 < 7 || y % 173 < 11
                  ? 6
                  : (x + y) % 19 === 0 || Math.sin(u * 48) * Math.cos(v * 24) > 0.36
                    ? 41
                    : 9000;
          z[i] = (1 - 0.12 / d) / (1 - 0.12 / 10000);
        }
      input.texture = new T.DataTexture(rgba, w, h);
      input.depthTexture = new T.DataTexture(z, w, h, T.RedFormat, T.FloatType);
      input.width = w;
      input.height = h;
      input.texture.needsUpdate = input.depthTexture.needsUpdate = true;
      const frame = new Uint8Array(w * h * 4),
        ref = new Uint8Array(frame.length),
        dense = new Uint8Array(frame.length);
      for (const [x, y, dir, amp, storm] of [
        [1, 0, 0, 1, 0],
        [0, 0, -1, 1, 0],
        [0.07, 0.17, -1, 1, 0],
        [-0.36, 0.12, -1, 0.96, 0.25],
        [0.82, -0.18, -1, 0.67, 0],
        [-0.21, -0.16, -1, 1, 1],
        [0, 0, -1, 0, 0],
        [0.12, -0.01, 1, 1, 0],
      ]) {
        atmo.uSunDir.value.set(x, y, dir).normalize();
        atmo.uSunGlow.value.setRGB(amp * 1.25, amp * 0.56, amp * 0.24);
        atmo.uUnderground.value = 0;
        atmo.uStorm.value = storm;
        pass.select(true, rows.length % 2 === 0, rows.length + 1);
        r.info.reset();
        pass.render(r, target, input);
        const calls = r.info.render.calls;
        r.readRenderTargetPixels(target, 0, 0, w, h, frame);
        prior.render(r, target, input);
        r.readRenderTargetPixels(target, 0, 0, w, h, ref);
        if (calls > 1) {
          high.render(r, target, input);
          r.readRenderTargetPixels(target, 0, 0, w, h, dense);
        }
        const err = gl.getError();
        if (err) throw new Error('GL ' + err);
        const sun = pass.uniforms.sun.value;
        if (!Number.isFinite(sun.x + sun.y + sun.z)) throw new Error('projection');
        const lit = sun.z > 0;
        if (calls !== 1 + Number(lit)) throw new Error('calls');
        const field = pass.uniforms.tShafts.value.image;
        if (lit && (field.width !== Math.ceil(w / 2) || field.height !== Math.ceil(h / 2)))
          throw new Error('resolution');
        let sum = 0,
          total = 0,
          max = 0,
          bias = 0,
          near = 0,
          filtered = 0,
          original = 0,
          filtered2 = 0,
          original2 = 0;
        for (let i = 0; i < frame.length; i++)
          if (i % 4 !== 3) {
            const delta = frame[i] - ref[i],
              d = Math.abs(delta);
            sum += d;
            bias += delta;
            total += frame[i];
            max = Math.max(max, d);
            if (lit) {
              original += Math.abs(ref[i] - dense[i]);
              filtered += Math.abs(frame[i] - dense[i]);
              original2 += (ref[i] - dense[i]) ** 2;
              filtered2 += (frame[i] - dense[i]) ** 2;
            }
            if (((i >> 2) % w) / w < 0.05) near += d;
          }
        rows.push({
          w,
          h,
          lit,
          original,
          filtered,
          original2,
          filtered2,
          calls,
          near,
          mean: total / (w * h * 3),
          mad: sum / (w * h * 3),
          max,
          bias: bias / (w * h * 3),
        });
      }
      input.texture.dispose();
      input.depthTexture.dispose();
    }
    // Pan past the last lamp in a dark passage. Only the cone should
    // disappear, with no flash over the rest of the screen. Check the
    // pendant at the former 1.7 changeover and at half power as well.
    {
      const w = 160, h = 90;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      target.setSize(w, h);
      const pixels = new Uint8Array(w * h * 4);
      const depths = new Float32Array(w * h).fill((1 - camera.near / 38) / (1 - camera.near / camera.far));
      for (let i = 0; i < depths.length; i++) if (i % w < w / 4) depths[i] = 0;
      input.texture = new T.DataTexture(pixels, w, h);
      input.depthTexture = new T.DataTexture(depths, w, h, T.RedFormat, T.FloatType);
      input.texture.needsUpdate = input.depthTexture.needsUpdate = true;
      input.width = w;
      input.height = h;
      atmo.uUnderground.value = 1;
      const power = new T.Vector4();
      const lamp = { world: new T.Vector3(0, 1, -7), view: new T.Vector3(), pendant: true, intensity: 1.85, line: 0 };
      let ready = true;
      pass.lamps = { ready: () => ready, lamps: [lamp], visible: [], power: { value: power } };
      const draw = (strength) => {
        power.x = strength / lamp.intensity;
        pass.render(r, target, input);
        const rgb = new Uint8Array(pixels.length);
        r.readRenderTargetPixels(target, 0, 0, w, h, rgb);
        return rgb;
      };
      const off = draw(0), faint = draw(.006), low = draw(.85), before = draw(1.699), after = draw(1.701);
      ready = false;
      const sealed = draw(1);
      let lit = 0;
      for (let i = 0; i < pixels.length; i++) {
        if (i % 4 === 3) continue;
        if (sealed[i]) throw Error('Mist outside the cave');
        if ((i >> 2) % w < w / 4) {
          if (off[i] || after[i]) throw Error('Mist in front of near plane');
        } else if (!off[i]) throw Error('Haze missing in dark corridor');
        if (Math.abs(faint[i] - off[i]) > 1 || Math.abs(before[i] - after[i]) > 1)
          throw Error('Discontinuous lamp fade');
        if (Math.abs(2 * low[i] - after[i] - off[i]) > 2) throw Error('Pendant changed shape');
        if (after[i] - off[i] > 3) lit++;
      }
      if (lit < 60 || gl.getError()) throw Error('Missing lamp or GL error');
      input.texture.dispose();
      input.depthTexture.dispose();
    }
    high.dispose();
    prior.dispose();
    pass.dispose();
    target.dispose();
    r.dispose();
    return rows;
  });
  assert.deepEqual(faults, []);
  const on = rows.filter((q) => q.lit);
  console.log(
    'projection',
    rows.length,
    'rays',
    on.length,
    'maximum',
    Math.max(...on.map((q) => q.max)),
    'MAD',
    Math.max(...on.map((q) => q.mad)),
    'bias',
    Math.max(...on.map((q) => Math.abs(q.bias)))
  );
  const sum = (k) => on.reduce((acc, q) => acc + q[k], 0);
  const madRatio = sum('filtered') / sum('original');
  const mseRatio = sum('filtered2') / sum('original2');
  console.log('Absolute/squared error vs 96 taps', madRatio, mseRatio);
  console.log(on.map((q) => [q.w, Number(q.mad.toFixed(3)), q.max, Number((q.filtered / q.original).toFixed(4))]));
  assert.ok(madRatio < 1 && mseRatio < 1);
  for (const q of rows) {
    assert.ok(q.mean > 20 && q.mean < 120);
    assert.equal(q.near, 0);
    assert.ok(
      q.lit ? q.filtered < q.original * 1.1 && Math.abs(q.bias) < 0.055 && q.mad < 0.85 : q.max === 0,
      JSON.stringify(q)
    );
  }
  assert.ok(on.length >= 12 && on.some((q) => q.mad > 0.04));
  console.log('PASS filtered shafts, continuous pendant fade, dark passage haze and near-plane clipping');
} finally {
  await browser.close();
}
