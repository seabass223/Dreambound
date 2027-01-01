// Tripods at walking and seated eye height plus close inspections.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser, waitForGame, phone } from './browser.mjs';
const out = process.env.OUT || 'tools/qa/out/parlor';
const size = { width: +process.env.WIDTH || 1280, height: +process.env.HEIGHT || 720 };
const scenes = {
  fireside: [-2.12, 1.95, 1.1, -3.68, 1.88, 3.15],
  settee: [-1.13, 1.88, 0.97, -3.15, 1.34, -0.26],
  floor: [-0.49, 1.5, -0.13, 0.17, 0.64, -0.72],
  cushions: [-2.55, 1.42, 0.51, -3.1, 1.19, -0.25],
  masonry: [-3.75, 1.67, 2.94, -3.52, 1.68, 3.46],
  entry: [1.19, 2.23, 1.6, 0, 1.7, -5],
  galley: [-0.83, 2.17, 0.08, 0.91, 2.04, 3.39],
  parlor: [0.37, 2.1, 0.27, -4.3, 1.55, 2.2],
  books: [-2.1, 2.1, -0.6, -4.1, 1.6, -3.4],
  reading: [-2.4, 1.98, -1.96, -3.1, 1.87, -3.64],
  rosette: [-2.27, 1.7, 0.45, -2.82, 1.71, 0.82],
  ficus: [-4.03, 2.17, -3.11, -4.64, 2.18, -3.8],
  olive: [-3.82, 2.44, 1.66, -4.75, 2.29, 2.56],
  terracotta: [4.61, 1.66, 0.45, 4.02, 1.35, 0.08],
  binding: [-2.42, 1.76, -1.6, -2.75, 1.59, -1.06],
  novels: [-3.59, 1.49, 1, -3.24, 1.16, 0.91],
  stack: [-1.19, 1.58, 2.31, -1.85, 1.18, 3.08],
  beech: [2.3, 1.31, 5.97, 2.8, 0.85, 5.01],
  garden: [1.1, 1.7, 8, 1.95, 0.96, 4.62],
  vanity: [5.15, 2.25, -1.5, 7.55, 2.22, -2.5],
};
const browser = await openBrowser();
const errors = [];
try {
  await mkdir(out, { recursive: true });
  const page = await browser.newPage({
    ...(process.env.MOBILE === '1' ? phone : {}),
    deviceScaleFactor: 1,
    viewport: size,
  });
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on('console', (m) => {
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text())) {
      errors.push(m.text());
      console.error(m.text().slice(0, 1500));
    }
  });
  const url = new URL(
    '?dev&skip&speed=0&nosave&t=' + (process.env.PHASE || 0.478),
    process.env.GAME_URL || 'http://127.0.0.1:5173/'
  );
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  const surfaces = await page.evaluate((size) => {
    capture.begin(size);
    fx.setAA('taa');
    player.update = () => player.updateCamera(0);
    clock.speed = 0;
    lighting.envHold = true;
    const found = new Set();
    ctx.surface.traverse((o) => {
      if (o.material?.map?.userData.neutralLuma && o.material?.normalMap) found.add(o.material.map.name);
    });
    return [...found].sort();
  }, size);
  console.log('Surface sets', surfaces);
  if (process.env.ORIGINAL !== '1') assert.deepEqual(surfaces, ['boards', 'grain', 'hide', 'stone']);
  for (const [key, pose] of Object.entries(scenes)) {
    if (process.env.VIEWS && !process.env.VIEWS.split(',').includes(key)) continue;
    const data = await page.evaluate(
      ({ pose, reps }) => {
        const [x, y, z, u, v, w] = pose;
        player.place(x, y - 1.6, z, 0);
        player.updateCamera(0);
        player.feet.y += y - camera.position.y;
        player.updateCamera(0);
        lookAtPt(u, v, w);
        fx.temporal.reset();
        for (let i = 0; i < reps; i++) capture.step(0.01);
        if (renderer.getContext().getError()) throw Error('WebGL read error');
        const { calls, triangles } = renderer.info.render;
        return { png: renderer.domElement.toDataURL('image/png').split(',')[1], calls, triangles };
      },
      { pose, reps: +process.env.SAMPLES || 8 }
    );
    console.log(key, data.calls, data.triangles);
    await writeFile(out + '/' + key + '.png', Buffer.from(data.png, 'base64'));
  }
  assert.deepEqual(errors, []);
  console.log('PASS parlor');
} finally {
  await browser.close();
}
