// Verify the red and green signals retained in each resident
// data texture. Fetch EVERY texel at the original mip, including maps
// resized for phones. Test the renderer and the browser image decoder
// rather than comparing source image files.
import { openBrowser } from './browser.mjs';
import assert from 'node:assert/strict';
import { basename, join } from 'node:path';

const root = process.env.GAME_URL || 'http://127.0.0.1:5173/';
const browser = await openBrowser();
const names = [
  ...['grain', 'boards', 'stone', 'hide'].flatMap((n) =>
    ['finish', 'normal'].map((k) => 'pbr/joinery/' + n + '-' + k + '.webp')
  ),
  ...['cabin', 'deck', 'endprops', 'gatehouse', 'mine', 'observatory'].map((n) => 'models/' + n + '_ao.png'),
  'models/bunker_floor_rough.png',
  'models/walkstone_rough.png',
  'models/elevator_int_specular.png',
  'models/gatehouse_grating_mask.png',
  ...[
    'deck_wood',
    'elevator_ext',
    'endprops_steel',
    'gatehouse_concrete',
    'gatehouse_steel',
    'gatehouse_paint',
    'mine_wood',
    'mine_paint',
    'mine_rust',
    'tower_kit',
    'walkstone',
  ].map((n) => 'models/' + n + '_normal.png'),
  ...['landscape', 'painting'].map((n) => 'canvas/' + n + '-normal.webp'),
  'pbr/grey_plaster_nor_gl.jpg',
  ...['astilbe', 'bracken', 'vinca'].flatMap((n) =>
    ['mask', 'normal'].map((k) => 'pbr/woodland/' + n + '-' + k + '.jpg')
  ),
  ...[
    'forest_leaves_02',
    'leafy_grass',
    'ganges_river_pebbles',
    'grey_plaster',
    'japanese_hackberry_bark',
    'pine_bark',
    'rock_face_03',
  ].map((n) => 'pbr/' + n + '_Rough.webp'),
];
try {
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
      errors.push(m.text().slice(0, 400));
  });
  await page.route('**/maps.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
  );
  // Keep imports on the dev origin and optionally feed the two decoders
  // the PNGs from a portable release, including its packed lightmaps.
  if (process.env.PACKED_DIR) {
    await page.route('**/models/*.png', (route) => {
      const file = basename(new URL(route.request().url()).pathname);
      return route.fulfill({ path: join(process.env.PACKED_DIR, 'models', file) });
    });
    await page.route('**/pbr/survey.webp', (route) =>
      route.fulfill({ path: join(process.env.PACKED_DIR, 'pbr/survey.webp') })
    );
  }
  await page.goto(new URL('maps.html', root).href, { timeout: 150000 });
  // An ImageBitmap ignores WebGL's flip and premultiply flags. Check all
  // four source channels, including packed light and material data.
  const sources = await page.evaluate(async () => {
    const { ModelMapLoader, SurfaceMapLoader, configureModelMaps, mapUpload, telescopeMap, ownsMap, stageMaps } =
      await import('/src/render/modelMaps.js');
    const T = await import('/node_modules/three/build/three.module.js');
    const fast = new ModelMapLoader(), standard = new T.TextureLoader();
    const survey = new SurfaceMapLoader().setPath('/pbr/');
    const load = async (name) => {
      const papers = name === 'survey';
      const url = papers ? '/pbr/survey.webp' : '/models/' + name + '.png';
      const ref = await standard.loadAsync(url);
      const t = papers ? await survey.loadAsync('survey.webp') : await fast.loadAsync(url);
      return { ref, t };
    };
    const gl = document.createElement('canvas').getContext('webgl2');
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    function pixels(image) {
      const { width, height } = image;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      const data = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
      if (gl.getError() !== gl.NO_ERROR) throw Error('Texture readback failed');
      return data;
    }
    function differences(ref, image, name) {
      const a = pixels(ref), b = pixels(image);
      if (image.width !== ref.width || a.length !== b.length) throw Error('Size mismatch ' + name);
      let changed = 0;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) changed++;
      return { source: image.constructor.name, changed };
    }
    const desktop = {}, touch = {};
    for (const name of [
      'cave_lm0', 'cave_lm1', 'elevator_ext_albedo', 'elevator_int_albedo', 'shed_atlas', 'observatory_ao',
      'mine_ao', 'lounge_lm', 'lounge_map', 'lounge_rug', 'lounge_prints',
      'tower_kit_albedo', 'bunker_lm', 'bunker_decal', 'bunker_floor', 'bunker_floor_rough', 'survey',
    ]) {
      const { ref, t } = await load(name);
      desktop[name] = differences(ref.image, t.image, name);
      t.image.close?.();
    }
    // Compare the temporary source during submission, before its backing
    // store is released. The restored source must survive another upload.
    configureModelMaps(true);
    let example, atlas;
    for (const name of [
      'cave_lm0', 'cave_lm1', 'elevator_int_albedo', 'lounge_lm', 'lounge_map', 'lounge_prints',
      'tower_kit_albedo', 'bunker_lm', 'bunker_decal', 'survey',
    ]) {
      const { ref, t } = await load(name);
      const original = t.image, version = t.version;
      t.flipY = false;
      if (name === 'tower_kit_albedo') {
        t.colorSpace = T.SRGBColorSpace;
        t.anisotropy = 8;
        const view = await telescopeMap(t);
        if (view) {
          if (view.image.width !== 1024 || view.image.height !== 1024 || view.colorSpace !== t.colorSpace ||
              view.flipY || view.anisotropy !== 8 || ownsMap(view, 'tower') || !ownsMap(view, 'mountain') ||
              ownsMap(t, 'mountain') || original.width !== 2048) throw Error('Unexpected telescope map');
          const queue = [];
          stageMaps('mountain', new Set(), queue);
          if (!queue.includes(view) || queue.includes(t)) throw Error('Wrong mountain upload');
          let released = false;
          view.addEventListener('dispose', () => { released = true; });
          view.onUpdate(view);
          stageMaps('cave', new Set(), []);
          if (!released || !view.image.width) throw Error('Telescope map could not be restored');
          atlas = [original.width, view.image.width];
        }
      }
      let submitted;
      const upload = mapUpload({
        initTexture(map) {
          submitted = map.image;
          touch[name] = differences(ref.image, map.image, name);
        },
      });
      while (!upload.step(t)) await new Promise(requestAnimationFrame);
      if (t.image !== original || t.version !== version || !original.width) throw Error('Lost source ' + name);
      if (submitted !== original) {
        if (submitted.width) throw Error('Leaked bitmap ' + name);
        example = t;
      }
    }
    if (example) {
      // Drive the asynchronous paths without depending on decoder speed.
      const t = example, image = t.image, native = window.createImageBitmap;
      const sent = [];
      let deliver, fail = false;
      const queue = mapUpload({
        initTexture(map) {
          sent.push(map.image);
          if (fail) throw Error('Upload failure');
        },
      });
      const start = () => {
        window.createImageBitmap = () => new Promise((resolve) => { deliver = resolve; });
        if (queue.step(t)) throw Error('Expected a deferred upload');
      };
      const finish = async (width = image.width) => {
        const bitmap = { width, height: image.height, close() { this.closed = true; } };
        deliver(bitmap);
        await Promise.resolve();
        return bitmap;
      };
      try {
        start();
        queue.cancel();
        if (!(await finish()).closed || sent.length) throw Error('Late decode after cancellation');
        start();
        const ready = await finish();
        queue.cancel();
        if (!ready.closed || sent.length) throw Error('Cancellation after decode');
        start();
        let frames = 1;
        while (!queue.step(t)) if (++frames > 16) throw Error('Unbounded wait');
        if (sent.pop() !== image || !(await finish()).closed) throw Error('Timeout fallback');
        window.createImageBitmap = () => Promise.reject(new Error('Unsupported decode'));
        if (queue.step(t)) throw Error('Expected asynchronous rejection');
        await Promise.resolve();
        if (!queue.step(t) || sent.pop() !== image) throw Error('Decode fallback');
        start();
        const small = await finish(1);
        if (!queue.step(t) || !small.closed || sent.pop() !== image) throw Error('Size fallback');
        start();
        const submitted = await finish();
        fail = true;
        let caught;
        try { queue.step(t); } catch (e) { caught = e.message; }
        if (caught !== 'Upload failure' || sent.pop() !== submitted || t.image !== image || !submitted.closed)
          throw Error('Failed to restore after upload error');
      } finally {
        queue.cancel();
        window.createImageBitmap = native;
      }
    }
    configureModelMaps(false);
    return { desktop, touch, atlas, exercised: !!example };
  });
  console.log('Map uploads', sources);
  for (const budget of [sources.desktop, sources.touch])
    for (const [name, result] of Object.entries(budget)) assert.equal(result.changed, 0, name);
  if (!process.env.BROWSER || process.env.BROWSER === 'chromium') {
    assert.ok(sources.exercised, 'Temporary bitmap never uploaded');
    assert.deepEqual(sources.atlas, [2048, 1024]);
  }
  await page.evaluate(async () => {
    const { configureModelMaps, ModelMapLoader, dataFormat, fitMap } = await import('/src/render/modelMaps.js');
    const T = await import('/node_modules/three/build/three.module.js');
    const renderer = new T.WebGLRenderer({ antialias: false });
    const gl = renderer.getContext();
    gl.disable(gl.DITHER);
    const loader = new ModelMapLoader();
    const standard = new T.TextureLoader();
    const scene = new T.Scene();
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
    camera.position.z = 1;
    const uniforms = {
      reference: { value: null },
      narrow: { value: null },
      selectGreen: { value: false },
      level: { value: 0 },
      fractional: { value: false },
    };
    const material = new T.ShaderMaterial({
      uniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `
       uniform sampler2D reference, narrow;
       uniform bool selectGreen, fractional;
       uniform float level;
       varying vec2 vUv;
       void main(){
         ivec2 coords=ivec2(gl_FragCoord.xy);
         vec4 a = fractional ? textureLod(reference,vUv*vec2(.979,.984)+.011,level) : texelFetch(reference,coords,0);
         vec4 b = fractional ? textureLod(narrow,vUv*vec2(.979,.984)+.011,level) : texelFetch(narrow,coords,0);
         vec2 pair=selectGreen?vec2(a.g,b.g):vec2(a.r,b.r);
         gl_FragColor=vec4(pair,a.r,b.r);
       }`,
    });
    scene.add(new T.Mesh(new T.PlaneGeometry(2, 2), material));
    const bind = gl.texStorage2D.bind(gl);
    let allocated = 0;
    gl.texStorage2D = (kind, n, fmt, w, h) => {
      const channels = fmt === gl.R8 ? 1 : fmt === gl.RG8 ? 2 : fmt === gl.RGBA8 ? 4 : 0;
      for (let j = 0; j < n; j++) allocated += channels * Math.max(1, w >> j) * Math.max(1, h >> j);
      return bind(kind, n, fmt, w, h);
    };
    window.compareMap = async (url, small) => {
      configureModelMaps(small);
      const pbr = !url.startsWith('models');
      const plant = url.startsWith('pbr/woodland');
      const normal = /(?:[-_]normal|_nor_gl)\./.test(url);
      const aot = url.endsWith('_ao.png');
      const green =
        normal ||
        url.includes('joinery/') ||
        /(?:_Rough\.webp|walkstone_rough\.png|[-_]mask\.(?:jpg|png))$/.test(url);
      const t = await (pbr ? standard : loader).loadAsync('/' + url);
      if (pbr) {
        t.format = dataFormat(url);
        if (small) await fitMap(t, 512, !plant);
      }
      t.flipY = pbr && !plant;
      t.generateMipmaps = !aot;
      t.minFilter = aot ? T.LinearFilter : T.LinearMipmapLinearFilter;
      const format = t.format;
      if (format !== (green ? T.RGFormat : T.RedFormat)) throw Error('Unassigned format ' + url);
      const ref = t.clone();
      ref.format = T.RGBAFormat;
      let orig = allocated;
      renderer.initTexture(ref);
      orig = allocated - orig;
      let narrow = allocated;
      renderer.initTexture(t);
      narrow = allocated - narrow;
      const w = t.image.width,
        h = t.image.height;
      uniforms.reference.value = ref;
      uniforms.narrow.value = t;
      uniforms.selectGreen.value = green;
      let count = 0,
        changed = 0,
        delta = 0,
        maxErr = 0,
        lo = 255,
        hi = 0,
        base = 0,
        minified = 0;
      for (const lod of aot ? [-1, 0] : [-1, 0, 1.59, 3.41]) {
        uniforms.level.value = lod;
        uniforms.fractional.value = lod >= 0;
        const width = lod < 0 ? w : 137,
          height = lod < 0 ? h : 191;
        const rt = new T.WebGLRenderTarget(width, height, { depthBuffer: false });
        renderer.setRenderTarget(rt);
        renderer.render(scene, camera);
        const pixels = new Uint8Array(width * height * 4);
        renderer.readRenderTargetPixels(rt, 0, 0, width, height, pixels);
        const code = gl.getError();
        if (code) throw Error('GL ' + code + ' ' + url);
        for (let j = 0; j < pixels.length; j += 4) {
          const val = pixels[j],
            err = Math.max(Math.abs(val - pixels[j + 1]), normal ? Math.abs(pixels[j + 2] - pixels[j + 3]) : 0);
          if (err) {
            changed++;
            if (lod < 0) base++;
            else minified++;
            maxErr = Math.max(maxErr, err);
            delta += err;
          }
          count++;
          lo = Math.min(lo, val);
          hi = Math.max(hi, val);
        }
        renderer.setRenderTarget(null);
        rt.dispose();
      }
      ref.dispose();
      t.dispose();
      t.image.close?.();
      return { w, h, count, changed, base, minified, maxErr, delta, lo, hi, orig, narrow };
    };
  });
  for (const small of [true, false]) {
    let count = 0,
      base = 0,
      orig = 0,
      narrow = 0,
      changed = 0,
      filtered = 0;
    for (const name of names) {
      const r = await page.evaluate(([n, s]) => window.compareMap(n, s), [name, small]);
      count += r.count;
      base += r.base;
      filtered += r.minified;
      changed += r.changed;
      orig += r.orig;
      narrow += r.narrow;
      console.log(small ? 'mobile' : 'desktop', name, JSON.stringify(r));
      assert.equal(r.base, 0, 'Base level ' + name);
      assert.ok(r.hi - r.lo > (/normal/.test(name) ? 0 : 6), 'Blank ' + name);
      assert.ok(r.maxErr <= 1, 'Unexpected interpolation ' + name);
      assert.ok(r.orig >= 2 * r.narrow && r.narrow > 0, 'Bytes ' + name);
    }
    console.log(
      'Total',
      JSON.stringify({ small, count, base, filtered, changed, orig, narrow, saved: orig - narrow })
    );
  }
  assert.deepEqual(errors, []);
  console.log('PASS sampled maps on both texture budgets');
} finally {
  await browser.close();
}
