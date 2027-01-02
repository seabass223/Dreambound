// A/B the actual WebGL image with the cabin visibility planes disabled
// and enabled. Keep lighting, time and temporal jitter identical.
import { openBrowser, waitForGame } from './browser.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const browser = await openBrowser();
const size = { width: 576, height: 324 };
const page = await browser.newPage({ viewport: size });
const output = process.env.OUT || 'tools/qa/out/windows';
const errors = [];
page.on('pageerror', (e) => {
  console.log('Page error', e.message);
  errors.push(e.message);
});
page.on('console', (m) => {
  const s = m.text();
  if (s.startsWith('[preload]')) console.log(s);
  if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(s)) {
    errors.push(s.slice(0, 400));
    console.error(s.slice(0, 400));
  }
});
try {
  await mkdir(output, { recursive: true });
  const url = new URL('?dev&skip&nosave&t=.478', process.env.GAME_URL || 'http://127.0.0.1:5173/');
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  const [x, y, z] = await page.evaluate((size) => {
    capture.begin(size);
    capture.step(0.001);
    return ctx.house.wake.bed.toArray();
  }, size);
  const poses = {
    stand: null,
    // The bed marker is the base of the intro pose, inside the bedding.
    // Use the lying and seated eye offsets from sequences/intro.js.
    bed: [x, y + 0.22, z, -4, 2, 1.4],
    sitting: [x, y + 0.84, z, -4, 2, 1.4],
    curtain: [5.5, 2.25, 0.45, 5.66, 2.25, 4.25],
    bath: [5.15, 2.25, -1.5, 7.55, 2.22, -2.5],
    lounge: [0.3, 2.32, 0.25, -5, 2.32, 0],
    door: [1.19, 2.23, 1.6, 0, 2, -5],
  };
  let total = 0;
  for (const name of Object.keys(poses)) {
    const { before, after, different, mean, max, image, glError, green } = await page.evaluate((pose) => {
      const gl = renderer.getContext(),
        lod = ctx.lod,
        mask = lod.cabinSight;
      if (pose) {
        camera.position.set(...pose.slice(0, 3));
        camera.lookAt(...pose.slice(3));
        camera.updateMatrixWorld();
      }
      function draw(clip) {
        lod.cabinSight = clip ? mask : null;
        for (const a of lod.instanced) a.at.setScalar(1e5);
        lod.update();
        fx.temporal.reset();
        renderer.info.reset();
        fx.render(0);
        const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return { pixels, tri: renderer.info.render.triangles };
      }
      const a = draw(false),
        b = draw(true);
      let max = 0,
        delta = 0,
        different = 0,
        light = 0;
      for (let i = 0; i < a.pixels.length; i += 4) {
        let d = 0;
        for (let j = 0; j < 3; j++) d = Math.max(d, Math.abs(a.pixels[i + j] - b.pixels[i + j]));
        max = Math.max(max, d);
        delta += d;
        light += b.pixels[i + 1];
        if (d > 3) different++;
      }
      return {
        green: (light * 4) / a.pixels.length,
        before: a.tri,
        after: b.tri,
        different,
        mean: (delta * 4) / a.pixels.length,
        max,
        image: renderer.domElement.toDataURL().split(',')[1],
        glError: gl.getError(),
      };
    }, poses[name]);
    await writeFile(output + '/' + name + '.png', Buffer.from(image, 'base64'));
    console.log(name, { before, after, different, mean, max, glError, green });
    assert.ok(green >= 8, 'Underexposed or missing picture at ' + name);
    assert.ok(mean < 0.015 && different < 80, 'Visible losses at ' + name);
    assert.equal(glError, 0);
    total += before - after;
  }
  assert.ok(total > 30000);
  assert.deepEqual(errors, []);
  console.log('PASS cabin visibility,', total, 'triangles saved across', Object.keys(poses).length, 'poses');
} finally {
  await browser.close();
}
