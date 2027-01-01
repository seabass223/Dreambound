// Isolate the real HDR, bloom and display passes. The test pattern
// has diagonal edges, one-pixel detail, an overbright patch, ramps
// through black and a dark band with strong channel differences.
import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';
const root = process.env.GAME_URL || 'http://localhost:5173/';
const errors = [];
const browser = await openBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 512, height: 288 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text())) {
      errors.push(m.text().slice(0, 1200));
      console.log(m.text().slice(0, 1200));
    }
  });
  await page.route('**/film.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8">' })
  );
  await page.goto(new URL('film.html', root).href);
  const rows = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { createPostFX } = await import('/src/render/postfx.js');
    const r = new T.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera(68, 16 / 9, 0.12, 10000);
    r.toneMapping = T.ACESFilmicToneMapping;
    r.outputColorSpace = T.SRGBColorSpace;
    r.info.autoReset = false;
    const gl = r.getContext(),
      w = 456,
      h = 257;
    r.setSize(w, h);
    const fx = createPostFX(r, scene, camera);
    const mt = new T.ShaderMaterial({
      vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,.96,1.);}',
      fragmentShader: `
        varying vec2 v;
        void main(){
          vec2 p=gl_FragCoord.xy;
          vec3 c=vec3(v.x,v.x*v.y,v.y)*2.;
          if(v.x<.18)c*=.0005;
          if(v.x>.79)c*=step(.5,fract(.43*p.y+.05*p.x));
          if(v.y<.13)c=vec3(.15,.011,.04)*step(.5,fract(.33*p.x));
          if(abs(v.x-v.y)<.017)c=vec3(.15,.9,.03);
          if(distance(v,vec2(.42,.58))<.077)c=vec3(5.,14.,24.);
          if(abs(v.x-.66)<.047)c=vec3(0.);
          gl_FragColor=vec4(c,1.);
        }`,
    });
    scene.add(new T.Mesh(new T.PlaneGeometry(2, 2), mt));
    fx.fade = 0;
    const rows = [];
    function render(combine, idx) {
      fx.combineFilm = combine;
      fx.combineBloom = combine;
      fx.temporal.reset();
      const a = new Uint8Array(w * h * 4);
      r.info.reset();
      fx.render(15.5 + idx * 0.06);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a);
      const err = gl.getError();
      if (err) throw Error('GL ' + err);
      const { calls, triangles } = r.info.render;
      return { a, calls, triangles, single: !fx.dream.enabled, aa: fx.activeAA };
    }
    const effects = [
      {},
      { gamma: 0.91 },
      { fade: 0.32 },
      { white: 0.17 },
      { vignette: 0.66 },
      { bloomStrength: 0 },
      { economical: true },
      { inLift: true },
      { scope: 1 },
      { scope: 0.3 },
      { feed: 1, glitch: 0.2 },
      { glitch: 0.23 },
      { shake: 0.03 },
      { blur: 0.124 },
      { edgeBlur: 0.32 },
      { bloomStrength: 1.2 },
      { aa: 'off' },
      { aa: 'taa' },
      { aa: 'taa', economical: true },
      { aa: 'taa', inLift: true },
      { aa: 'msaa' },
      { aa: 'fxaa', gamma: 1.13 },
      { feed: 1, feedNight: 1 },
      { scope: 1, scopeAz: 1.28, scopeAlt: 0.08 },
      {},
    ];
    for (let i = 0; i < effects.length; i++) {
      const { aa = 'fxaa', ...change } = effects[i];
      const budget = !!(change.economical || change.inLift);
      Object.assign(
        fx,
        {
          gamma: 1,
          scope: 0,
          scopeAz: 0,
          scopeAlt: 0,
          feed: 0,
          feedNight: 0,
          glitch: 0,
          shake: 0,
          blur: 0,
          edgeBlur: 0,
          fade: 0,
          white: 0,
          vignette: 0.24,
          bloomStrength: 0.37,
          economical: false,
          inLift: false,
        },
        change
      );
      fx.grade.blend = (i % 3) * 0.46;
      fx.grade.balance = 0.23;
      fx.grade.shadows.setRGB(0.46, 0.49, 0.62);
      fx.grade.mids.setRGB(0.59, 0.54, 0.47);
      fx.grade.highs.setRGB(0.57, 0.53, 0.43);
      r.toneMappingExposure = 0.76 + 0.73 * (i % 3);
      fx.setAA(aa);
      const test =
        (aa === 'fxaa' || (aa === 'taa' && budget)) &&
        !(change.scope || change.feed || change.shake || change.glitch || change.blur || change.edgeBlur);
      const { a, ...before } = render(false, i);
      const { a: b, ...after } = render(true, i);
      let sum = 0,
        error = 0,
        max = 0,
        changed = 0,
        saturated = 0;
      for (let j = 0; j < a.length; j++) {
        if (j % 4 === 3) continue;
        const d = Math.abs(a[j] - b[j]);
        sum += b[j];
        error += d;
        max = Math.max(max, d);
        changed += +(d > 0);
        saturated += +(d > 1);
      }
      rows.push({
        saved: +test + (before.aa!=='FXAA' && fx.bloomStrength > 0 ? 1 : 0),
        i,
        before,
        after,
        test,
        mean: sum / (w * h * 3),
        mad: error / (w * h * 3),
        max,
        changed,
        saturated,
      });
    }
    return rows;
  });
  assert.deepEqual(errors, []);
  for (const q of rows) {
    console.log(
      q.i,
      q.before.aa,
      q.after.single,
      q.before.calls,
      q.after.calls,
      q.mean.toFixed(2),
      q.mad.toFixed(5),
      q.max,
      q.saturated
    );
    assert.equal(q.after.single, q.test, 'mode ' + q.i);
    assert.equal(q.before.calls - q.after.calls, q.saved, 'passes ' + q.i);
    assert.equal(q.before.triangles - q.after.triangles, q.saved, 'triangles ' + q.i);
    assert.ok(q.mean > 5 && q.mean < 245);
    assert.ok(q.max <= 2 && q.mad < 0.035);
  }
  console.log(
    'PASS display path',
    rows.length,
    'frames',
    rows.filter((q) => q.test).length,
    'combined',
    Math.max(...rows.map((r) => r.mad)),
    Math.max(...rows.map((r) => r.max))
  );
} finally {
  await browser.close();
}
