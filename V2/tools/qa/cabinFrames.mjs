// Sample the material's actual envMap for each key, including seam-crossing
// transitions, and compare with a conventional 2D PMREM at that same key.
// This is a small WebGL test against a Vite server, independent of the game.
import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';
const root = process.env.GAME_URL || 'http://127.0.0.1:5173/';
const browser = await openBrowser();
try {
  const errors = [];
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/WebGL.*(INVALID|ERROR)|Shader Error|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text())) {
      errors.push(m.text().slice(0, 1500));
      console.warn(m.text().slice(-1200));
    }
  });
  await page.goto(new URL('NOTICE.txt', root).href, { timeout: 150000 });
  const results = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { bindCabinLight, loadCabinVolume, CABIN_PHASES } = await import('/src/render/cabinLight.js');
    const { roomAtlas } = await import('/src/render/roomAtlas.js');
    const r = new T.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
    const gl = r.getContext();
    r.setSize(316, 141);
    gl.disable(gl.DITHER);
    const available = gl.getParameter(gl.MAX_3D_TEXTURE_SIZE);
    if (available < 336) return { fallback: true, available };
    const scene = new T.Scene();
    const camera = new T.OrthographicCamera(-2.8, 2.8, 1.25, -1.25, 0.1, 10);
    camera.position.z = 3;
    const map = await loadCabinVolume('/models/', r);
    const { data, width, height } = map.image;
    const mats = [];
    for (let k = 0; k < 6; k++) {
      const mat = new T.MeshStandardMaterial({
        color: 0xebcc8a,
        metalness: k < 4 ? 1 : 0.3,
        roughness: [0.1, 0.2, 0.35, 0.55, 0.44, 0.96][k],
        envMap: map,
        envMapIntensity: 4,
      });
      const mesh = new T.Mesh(new T.SphereGeometry(0.6, 32, 24), mat);
      mesh.position.set(((k % 3) - 1) * 1.37, k < 3 ? 0.617 : -0.617, 0);
      scene.add(mesh);
      mats.push([mesh, new T.MeshStandardMaterial().copy(mat), mat]);
    }
    const set = bindCabinLight(scene);
    const snap = () => {
      r.render(scene, camera);
      const pixels = new Uint8Array(316 * 141 * 4);
      gl.readPixels(0, 0, 316, 141, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      if (gl.getError()) throw Error('Lighting render failed');
      return pixels;
    };
    const diff = (a, b) => {
      let total = 0,
        worst = 0,
        changes = 0,
        sum = 0;
      for (let i = 0; i < a.length; i++) {
        if (i % 4 === 3) continue;
        sum += a[i];
        const d = Math.abs(a[i] - b[i]);
        if (d > 2) changes++;
        total += d;
        worst = Math.max(worst, d);
      }
      return { total, worst, changes, sum };
    };
    const cuts = [],
      reference = [];
    for (let i = 0; i < CABIN_PHASES.length; i++) {
      const phase = CABIN_PHASES[i];
      const start = i * 4 * width * height;
      const flat = roomAtlas(data.buffer.slice(start, start + 4 * width * height));
      for (const [mesh, mat] of mats) {
        mesh.material = mat;
        mat.envMap = flat;
      }
      const a = snap();
      reference.push(a);
      for (const [mesh, , mat] of mats) mesh.material = mat;
      set({ phase });
      const b = snap();
      cuts.push({ phase, ...diff(a, b) });
      flat.dispose();
    }
    const blends = [];
    for (let i = 0; i < CABIN_PHASES.length; i++) {
      const a = CABIN_PHASES[i],
        j = (i + 1) % CABIN_PHASES.length,
        b = CABIN_PHASES[j];
      const phase = i === 0 ? 0.956 : b === CABIN_PHASES[0] ? 0.575 : ((a + b + (b < a ? 1 : 0)) * 0.5) % 1;
      set({ phase });
      const mix = snap();
      const l = diff(reference[i], mix),
        h = diff(reference[j], mix);
      set({ phase: (a + 1 - 0.00001) % 1 });
      const near = diff(reference[i], snap());
      blends.push({ a, b, phase, left: l.total, right: h.total, near: near.total });
    }
    return { cuts, blends, available, programs: r.info.programs.length };
  });
  console.log(JSON.stringify(results));
  assert.deepEqual(errors, []);
  if (!results.fallback) {
    for (const c of results.cuts) {
      assert.ok(c.sum > 5000);
      assert.ok(c.total < 0.004 * c.sum && c.changes < 70 && c.worst <= 6);
    }
    for (const b of results.blends) {
      assert.ok(b.left > 200 && b.right > 200 && b.near < 0.02 * b.left);
    }
    console.log('PASS all day and night keys, cyclic interpolation and conventional room maps');
  } else console.log('Texture size requires the live fallback');
} finally {
  await browser.close();
}
