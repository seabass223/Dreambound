// Compare the real sun and the same branch shadows through every crown
// transition. An orthographic inspection renders each LOD to the same
// solid angle and measures displayed sRGB on an empty background.
// A second set of tests crops to the rasterized branch outlines.
import { openBrowser } from './browser.mjs';
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import sharp from 'sharp';

const out = process.env.OUT || 'tools/qa/out/crowns';
const base = process.env.GAME_URL || 'http://127.0.0.1:5173/';

// Compare the two ends of a fade at the same resolution. Weight edge
// pixels by coverage so a spray only a fraction of a pixel wide counts.
async function silhouette(a, b, size) {
  const alpha = (name) =>
    sharp(out + '/' + name + '.png').resize(size).extractChannel('alpha').raw().toBuffer();
  const [x, y] = await Promise.all([alpha(a), alpha(b)]);
  let intersection = 0, union = 0;
  for (let i = 0; i < x.length; i++) {
    intersection += Math.min(x[i], y[i]);
    union += Math.max(x[i], y[i]);
  }
  assert(union > 0);
  return 100 * intersection / union;
}

const browser = await openBrowser();
try {
  await mkdir(out, { recursive: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/shader.*error|GL_OUT_OF_MEMORY|CONTEXT_LOST|WebGL.*(INVALID|ERROR)/i.test(m.text()))
      errors.push(m.text().slice(0, 2800));
  });
  await page.goto(new URL('NOTICE.txt', base).href);
  const models = await page.evaluate(
    async (size) => {
      const T = await import('/node_modules/three/build/three.module.js');
      const { Forest } = await import('/src/world/trees.js');
      const { loadScans } = await import('/src/render/scans.js');
      const { createSky } = await import('/src/render/sky.js');
      const { createLighting } = await import('/src/render/lighting.js');
      const { DayClock } = await import('/src/core/time.js');
      const { updateAtmosphere, atmo, atmoState } = await import('/src/render/atmosphere.js');
      const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
      renderer.setSize(size, size);
      renderer.toneMapping = T.ACESFilmicToneMapping;
      const scene = new T.Scene();
      const models = {};
      const sky = createSky(),
        clock = new DayClock(),
        light = createLighting(renderer, scene, sky);
      await Promise.all([loadScans(), sky.ready]);
      const forest = new Forest();
      for (const name of ['pine', 'broadleaf', 'shrub']) forest.add(name, 0, 0.1, 0, 1, 0, [1, 1, 1]);
      forest.build(scene, {
        addInstanced(il) {
          const key = il.name.split(':')[1];
          models[key] = [];
          for (const level of il.levels) {
            if (level.shadowOnly) continue;
            for (const m of level.meshes) {
              m.material = m.material.userData.lodBase || m.material;
              m.frustumCulled = false;
              m.setMatrixAt(0, new T.Matrix4());
              if (m.instanceColor) m.setColorAt(0, new T.Color(1, 1, 1));
              m.count = 1;
            }
            models[key].push(level.meshes);
          }
          return il;
        },
      });
      const camera = new T.OrthographicCamera(-7, 7, 7, -7, 0.01, 1200);
      const focus = new T.Vector3();
      window.crownShot = ([species, index, az, pitch, phase, refresh, pixels]) => {
        if (size !== pixels) {
          renderer.setSize(pixels, pixels);
          size = pixels;
        }
        clock.phase = phase;
        clock.update(0);
        updateAtmosphere(clock, 0);
        atmo.uFogDensity.value = 0;
        const h = species === 'pine' ? 6.4 : species === 'broadleaf' ? 5.6 : 1.5;
        focus.set(0, h - 0.25, 0);
        camera.zoom = 7 / (h + 0.27);
        camera.updateProjectionMatrix();
        camera.position.set(Math.sin(az) * 38, Math.tan(pitch) * 38, Math.cos(az) * 38).add(focus);
        camera.lookAt(focus);
        camera.updateMatrixWorld();
        sky.update(camera);
        light.update(0, clock, focus, false);
        if (refresh) light.refreshEnv();
        for (const entries of Object.values(models))
          for (const meshes of entries) for (const m of meshes) m.visible = false;
        const meshes = models[species][index];
        for (const m of meshes) m.visible = true;
        renderer.toneMappingExposure = atmoState.exposure;
        renderer.clear();
        renderer.render(scene, camera);
        const gl = renderer.getContext();
        const px = new Uint8Array(4 * size * size);
        gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const sums = [0, 0, 0, 0];
        let x0 = size,
          x1 = 0,
          y0 = size,
          y1 = 0;
        for (let j = 0; j < size; j++)
          for (let i = 0; i < size; i++) {
            const k = 4 * (j * size + i);
            if (px[k + 3] < 4) continue;
            for (let c = 0; c < 4; c++) sums[c] += px[k + c];
            if (px[k + 3] > 64) {
              x0 = Math.min(x0, i);
              x1 = Math.max(x1, i);
              y0 = Math.min(y0, j);
              y1 = Math.max(y1, j);
            }
          }
        const avg = sums.slice(0, 3).map((s) => Math.round((s * 255) / Math.max(1, sums[3])));
        const tris = renderer.info.render.triangles;
        const cover = Math.round((10000 * sums[3]) / (255 * size * size)) / 100;
        const luma = +(0.2126 * avg[0] + 0.7152 * avg[1] + 0.0722 * avg[2]).toFixed(2);
        return {
          avg,
          luma,
          cover,
          bounds: [x0, y0, x1, y1],
          tris,
          error: gl.getError(),
          png: renderer.domElement.toDataURL().split(',')[1],
        };
      };
      return Object.fromEntries(Object.entries(models).map(([s, a]) => [s, a.length]));
    },
    Number(process.env.SIZE || 416)
  );
  assert.equal(models.pine, 4, 'Expected all four pine LODs. Check the scans and restart Vite after hot reloads.');
  const result = [];
  for (const pixels of (process.env.SIZES || process.env.SIZE || '416').split(',').map(Number))
    for (const phase of (process.env.SKY || '.19,.478').split(',').map(Number)) {
      let fresh = true;
      for (const [s, n] of Object.entries(models)) {
        if (process.env.SPECIES && !process.env.SPECIES.split(',').includes(s)) continue;
        for (const angle of (process.env.ANGLE || '0,.785,1.58,3.5').split(',').map(Number)) {
          for (let i = 0; i < n; i++) {
            const [az, pitch] = [angle, Number(process.env.PITCH || 0.055)];
            const { png, ...stats } = await page.evaluate(
              (q) => crownShot(q),
              [s, i, az, pitch, phase, fresh, pixels]
            );
            assert.deepEqual(errors, []);
            assert.equal(stats.error, 0);
            assert(stats.cover > 1 && stats.cover < 89);
            fresh = false;
            const name =
              [s, Math.round(phase * 1000), Math.round(angle * 100), i].join('-') +
              (process.env.SIZES ? '-' + pixels : '');
            await writeFile(out + '/' + name + '.png', Buffer.from(png, 'base64'));
            if (i && process.env.OVERLAP === '1') {
              stats.compareSize = Math.max(1, Math.floor(pixels / (2 * i)));
              stats.overlap = await silhouette(result.at(-1).name, name, stats.compareSize);
            }
            result.push({ name, s, i, az, pitch, phase, pixels, ...stats });
            console.log(name, stats.tris, stats.cover, stats.luma, stats.avg);
          }
        }
      }
    }
  await writeFile(out + '/trees.json', JSON.stringify(result, null, 2));
  for (const [key, rows] of Object.entries(Object.groupBy(
    result.filter((r) => r.overlap != null), (r) => r.s + '-' + r.i + ' @ ' + r.compareSize
  ))) {
    const mean = rows.reduce((sum, row) => sum + row.overlap, 0) / rows.length;
    console.log(key, 'mean silhouette overlap', mean.toFixed(3) + '%');
  }
  console.log('PASS tree inspections', result.length);
} finally {
  await browser.close();
}
