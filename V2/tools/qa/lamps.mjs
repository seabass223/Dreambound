// Run locally without a game server. Render a textured, bellied
// surface with seven versus six lights in Chromium, Firefox or WebKit.
// Alternate which shader draws first. Read back the *same* fragment
// workload and verify that distant and unpowered lamps contribute zero.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { shareZoneLamp } from '../../src/render/lightpool.js';
import { lightWells, wellUniforms } from '../../src/render/lampMist.js';
import { openBrowser } from './browser.mjs';

// A pendant stays wide through the distance fade, even below the power
// of a work light. Losing the last light must leave ambient mist in place.
{
  const u = wellUniforms();
  const camera = new THREE.PerspectiveCamera(68, 16 / 9, .08, 14000);
  const lamp = { world: new THREE.Vector3(), view: new THREE.Vector3(), pendant: true, intensity: 1.85, line: -1 };
  const local = { lamps: [lamp], visible: [], power: { value: new THREE.Vector4(1,0,0,0) }, ready: () => true };
  let previous = Infinity;
  for (let distance = 10; distance <= 25; distance += .1) {
    lamp.world.set(0, 2.6, -distance);
    lightWells(u, camera, local, true);
    assert.equal(u.uCaveMist.value, true);
    const weight = u.uWells.value ? -u.uHalo.value[0].w : 0;
    assert.ok(weight >= 0 && weight <= previous);
    previous = weight;
  }
  assert.equal(previous, 0);
  Object.assign(lamp, { pendant: false, intensity: .58, line: 0 });
  lamp.world.set(0, .91, -7);
  lightWells(u, camera, local, true);
  assert.equal(u.uHalo.value[0].w, .58);
  local.power.value.x = 0;
  lightWells(u, camera, local, true);
  assert.equal(u.uWells.value, 0);
  assert.equal(u.uCaveMist.value, true);
  lightWells(u, camera, local, false);
  assert.equal(u.uCaveMist.value, false);
  local.ready = () => false;
  lightWells(u, camera, local, true);
  assert.equal(u.uCaveMist.value, false);
}

// Check independent flame animation, tunnel intensity and masks installed
// by the preloader. A missing optional hearth must still light the hub.
for (const cabin of [true, false]) {
  const scene = new THREE.Scene();
  const surface = cabin ? new THREE.PointLight(0xef8724, 1.7, 7, 2) : null;
  const hub = new THREE.PointLight(0xffb070, 26, 30, 1.6);
  hub.position.set(-10, -1850, 31);
  if (surface) {
    surface.position.set(4, 3, -2);
    scene.add(surface);
  }
  scene.add(hub);
  const update = shareZoneLamp(scene, surface, hub);
  const lamp = scene.children[0];
  lamp.layers.enable(7);
  for (let i = 0; i < 101; i++) {
    const under = i % 5 >= 3;
    if (surface) surface.intensity = i % 7 ? 3 + Math.cos(i) : 0;
    update(under);
    const src = under ? hub : surface;
    assert.equal(scene.children.length, 1);
    assert.equal(scene.children[0], lamp);
    assert.equal(lamp.visible, true);
    assert.ok(lamp.layers.isEnabled(7));
    assert.equal(lamp.intensity, src?.intensity ?? 0);
    if (src) {
      assert.ok(lamp.color.equals(src.color) && lamp.position.equals(src.position));
      assert.equal(lamp.distance, src.distance);
      assert.equal(lamp.decay, src.decay);
    }
  }
}
console.log('PASS fixed lamp count and layers across cabin and hub transitions');
if (!process.env.RENDER && !process.env.REPEATS) process.exit(0);
const root = new URL('../../node_modules/three/build/', import.meta.url);
const n = Number(process.env.REPEATS || 1);
assert.ok(Number.isInteger(n) && n > 0);
const browser = await openBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 512, height: 288 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
      errors.push(m.text().slice(0, 500));
  });
  const origin = 'http://127.0.0.1:5142';
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/')
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8">' });
    if (!/^\/three(\.core|\.module)\.js$/.test(url.pathname)) return route.abort();
    return route.fulfill({
      path: fileURLToPath(new URL(url.pathname.slice(1), root)),
      contentType: 'application/javascript',
    });
  });
  await page.goto(origin + '/', { timeout: 120000 });
  const data = await page.evaluate(
    async ({ n }) => {
      const T = await import('/three.module.js');
      const w = 512,
        h = 288;
      const r = new T.WebGLRenderer({ antialias: false, alpha: false });
      r.setSize(w, h, false);
      const gl = r.getContext();
      const scene = new T.Scene();
      const camera = new T.PerspectiveCamera(54, w / h, 0.1, 4000);
      camera.position.set(0.15, 0.12, 4.1);
      camera.lookAt(0, 0, 0);
      const geometry = new T.PlaneGeometry(9, 5, 160, 100);
      const p = geometry.attributes.position;
      const colors = [];
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
          y = p.getY(i);
        p.setZ(i, 0.14 * Math.cos(4.5 * x) * Math.sin(5.7 * y) + 0.11 * Math.cos(y + x));
        colors.push(0.3 + x * 0.05, 0.23 + y * 0.06, 0.3 + 0.23 * Math.sin(2 * x));
      }
      geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
      geometry.computeVertexNormals();
      const texture = new Uint8Array(64 * 64 * 4);
      for (let j = 0; j < texture.length; j++) texture[j] = (j * 97 + Math.floor(j / 277) * 23) % 256;
      const map = new T.DataTexture(texture, 64, 64);
      map.minFilter = map.magFilter = T.LinearFilter;
      map.needsUpdate = true;
      const mat = new T.MeshStandardMaterial({
        vertexColors: true,
        metalness: 0.86,
        metalnessMap: map,
        roughnessMap: map,
        normalMap: map,
        normalScale: new T.Vector2(0.18, 0.18),
        roughness: 0.98,
      });
      const b = mat.clone();
      const surface = new T.Mesh(geometry, mat);
      scene.add(surface, new T.HemisphereLight(0xffd9b5, 0x555570, 0.65));
      const sun = new T.DirectionalLight(0xfffee9, 1.1);
      sun.position.set(-10, 7, 10);
      scene.add(sun);
      const lamps = [];
      for (let i = 0; i < 7; i++) {
        const l = new T.PointLight(i % 2 ? 0xffb25b : 0xa2c0fe, 1, 4, 1.8);
        lamps.push(l);
        scene.add(l);
      }
      const out = new T.WebGLRenderTarget(w, h);
      r.setRenderTarget(out);
      const A = new Uint8Array(w * h * 4),
        B = new Uint8Array(A.length);
      const draw = (m, buffer) => {
        const t = performance.now();
        surface.material = m;
        lamps[4].visible = m === mat;
        r.render(scene, camera);
        r.readRenderTargetPixels(out, 0, 0, w, h, buffer);
        return performance.now() - t;
      };
      const shots = [];
      for (const name of ['off', 'distant', 'edge', 'mixed', 'room', 'unbounded', 'dark']) {
        lamps.forEach((l, i) => {
          l.intensity = name === 'off' || name === 'dark' || (name === 'mixed' && i % 2) ? 0 : 2 + i * 1.2;
          const distant = name === 'distant' || (name === 'mixed' && i > 1);
          l.position.set(
            distant ? (i + 1) * 100 : -2.5 + i * 0.85,
            i % 2 ? 1 : -1.05,
            name === 'edge' ? 1.9 : 1.24
          );
          l.distance = name === 'unbounded' ? 0 : name === 'edge' ? 2.33 : name === 'room' ? 9 : 3.7;
        });
        lamps[4].intensity = 0;
        sun.intensity = name === 'dark' ? 0 : 1.1;
        const loops = Math.max(1, n);
        const stats = { name, a: [], b: [], peak: 0, error: 0, mean: 0, count: 0 };
        for (let i = -1; i < loops; i++) {
          let a, bTime;
          if (i % 2) {
            a = draw(mat, A);
            bTime = draw(b, B);
          } else {
            bTime = draw(b, B);
            a = draw(mat, A);
          }
          if (i < 0) continue;
          stats.a.push(Math.round(a * 10) / 10);
          stats.b.push(Math.round(bTime * 10) / 10);
          let sum = 0,
            delta = 0,
            changed = 0,
            peak = 0;
          for (let k = 0; k < A.length; k += 4) {
            let m = 0;
            for (let j = k; j < k + 3; j++) {
              const diff = Math.abs(A[j] - B[j]);
              sum += A[j];
              delta += diff;
              m = Math.max(m, diff);
            }
            if (m > 0) changed++;
            peak = Math.max(peak, m);
          }
          stats.count += changed;
          stats.mean = sum / (w * h * 3);
          stats.error = Math.max(stats.error, delta / (w * h * 3));
          stats.peak = Math.max(stats.peak, peak);
          if (gl.getError()) throw Error('WebGL readback failed');
        }
        shots.push(stats);
      }
      const sources = r.info.programs.map((p) => gl.getShaderSource(p.fragmentShader) || '');
      const found = sources.map((s) => (s.match(/getPointLightInfo\( pointLight, /g) || []).length);
      out.dispose();
      r.dispose();
      return { shots, found };
    },
    { n }
  );
  console.log(JSON.stringify(data));
  assert.deepEqual(errors, []);
  assert.ok(data.found.some((x) => x === 7) && data.found.includes(6));
  for (const sample of data.shots) {
    assert.ok(sample.mean > 0 && sample.mean < 250);
    assert.ok(sample.error < 0.001 && sample.peak <= 1);
  }
  const [off, distant, edge, mixed, room, unbounded, dark] = data.shots.map((s) => s.mean);
  assert.equal(off, distant);
  assert.ok(room > mixed && mixed > off && edge > off && unbounded >= room && off > dark);
  console.log('PASS seven lamp configurations, texture maps and switched, distant, cutoff and unlimited lights');
} finally {
  await browser.close();
}
