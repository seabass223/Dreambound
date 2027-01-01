// Verify the red and green signals retained in each resident
// data texture. Fetch EVERY texel at the original mip, including maps
// resized for phones. Test the renderer and the browser image decoder
// rather than comparing source image files.
import { openBrowser } from './browser.mjs';
import assert from 'node:assert/strict';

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
  await page.goto(new URL('maps.html', root).href, { timeout: 150000 });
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
