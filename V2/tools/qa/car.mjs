// Standalone shader and paint inspection. Use with the Vite development server.
// The ride test also checks the assembled car in the full game.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser } from './browser.mjs';
import sharp from 'sharp';
const root = process.env.GAME_URL || 'http://localhost:5173/';
const out = process.env.OUT || 'tools/qa/out/car';
const errors = [];
const browser = await openBrowser();
try {
  await mkdir(out, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (e) => {
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(e.text()))
      errors.push(e.text().slice(0, 600));
  });
  await page.route('**/car.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><body></body>' })
  );
  await page.goto(new URL('car.html', root).href, { timeout: 120000 });
  const info = await page.evaluate(async (compact) => {
    const { loadElevator, createElevator } = await import('/src/props/elevator.js');
    const { showInterior } = await import('/src/render/transit.js');
    const { configureModelMaps } = await import('/src/render/modelMaps.js');
    const T = await import('/node_modules/three/build/three.module.js');
    configureModelMaps(compact);
    const world = new T.Scene(),
      cam = new T.PerspectiveCamera(68, 16 / 9, 0.045, 100);
    const r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setSize(960, 540);
    r.toneMapping = T.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.1;
    const asset = await loadElevator();
    const idle = () => {};
    const ctx = {
      elevatorAsset: asset,
      interact: { add: idle },
      physics: { addOBB: () => ({}) },
      updaters: [],
      power: { dome: true },
    };
    const el = createElevator(ctx, {
      id: 'dome',
      ends: {
        top: { pos: new T.Vector3(), rotY: 0, zone: 'surface', parent: world, collider: { addGeometry: idle } },
      },
    });
    const light = new T.DirectionalLight(0xffeacf, 2.2);
    light.position.set(-3, 3, 4);
    world.add(new T.HemisphereLight(0xbad9ff, 0x654531, 1.4), light);
    const end = el.ends.top;
    const dial = end.interior[1];
    const limited = dial.onBeforeRender;
    const noop = () => {};
    window.draw = (pose, on, trim, open) => {
      dial.onBeforeRender = trim ? limited : noop;
      cam.position.set(...pose.slice(0, 3));
      cam.lookAt(...pose.slice(3));
      ctx.power.dome = on;
      end.target = open;
      for (let i = 0; i < 60 && end.open !== open; i++) el.update(1 / 30);
      el.update(1 / 30);
      if (trim) showInterior(end, cam.position);
      else for (const m of end.interior) m.visible = true;
      if (end.interior[0].visible === false && open) throw Error('hidden open car');

      r.render(world, cam);
      if (dial.geometry.drawRange.count !== Infinity || dial.geometry.drawRange.start !== 0)
        throw Error('unrestored dial range');
      const status = r.getContext().getError();
      const image = r.domElement.toDataURL().split(',')[1];
      return { image, status, calls: r.info.render.calls, triangles: r.info.render.triangles };
    };
    return Object.fromEntries(
      Object.entries(asset)
        .filter(([, v]) => v.isTexture)
        .map(([k, v]) => [k, [v.image.width, v.image.height, v.format]])
    );
  }, process.env.MOBILE !== '0');
  console.log('Textures', JSON.stringify(info));
  const views = {
    front: [0.12, 1.66, -1.22, 0.12, 1.55, -0.1],
    back: [0.8, 1.65, -0.33, -0.38, 1.16, -2.25],
    dial: [-0.67, 1.67, -0.6, -0.825, 1.749, -0.16],
    dialDark: [-0.67, 1.67, -0.6, -0.825, 1.749, -0.16],
    call: [-0.54, 1.47, -0.7, -0.775, 1.255, -0.16],
    floor: [0.3, 1.42, -1.35, -0.39, 0.05, -1.55],
    ceiling: [-0.6, 1.55, -1.03, -0.1, 2.56, -1.25],
    off: [0.12, 1.66, -1.22, 0.12, 1.55, -0.1],
    station: [-0.82, 1.63, 2.45, 0.12, 1.39, 0],
    joint: [-0.18, 1.8, 0.62, 0, 1.95, 0.015],
    outboard: [0.374, 1.22, 1.04, 0.15, 0.5, 0.06],
    sill: [-0.2, 0.25, 1.32, 0.31, 0.3, -0.32],
    seams: [0, 1.76, 1.9, 0, 1.55, 0],
    out: [-0.89, 2.58, 0.62, -0.268, 2.08, 0],
    desk: [0.01, 1.38, 0.76, -0.27, 1.4, 0],
    access: [0.31, 1.56, 0.54, 0.4, 1, -0.1],
    corner: [2.52, 1.6, 0.9, 0.15, 1.6, -1.3],
    backCorner: [-3.2, 1.52, -3.3, -0.15, 1.35, -1.2],
    below: [-1.62, -1.3, -1.5, 0, 1, -1.5],
    roof: [0.1, 3.5, -1.3, 0, 1.5, -1.55],
    step: [0.01, 1.6, 0.97, 0.05, 1.1, 0],
    boarding: [-0.82, 1.4, 3, 0.18, 1.66, -1.22],
    exit: [-0.82, 1.4, -1.4, 0.18, 1.66, 0.44],
  };
  const luminance = {};
  let before = 0,
    after = 0,
    oldCalls = 0,
    newCalls = 0;
  let changed = 0;
  for (const [name, pose] of Object.entries(views)) {
    const take = (trim) =>
      page.evaluate(
        (args) => draw(...args),
        [pose, name !== 'off' && name !== 'dialDark', trim, +(name === 'boarding' || name === 'exit')]
      );
    const origin = await take(false);
    const { image, status, calls, triangles } = await take(true);
    assert.equal(origin.status, 0);
    assert.ok(triangles <= origin.triangles);
    before += origin.triangles;
    after += triangles;
    oldCalls += origin.calls;
    newCalls += calls;
    assert.equal(status, 0);
    assert.ok(calls > 0 && triangles > 400);
    const b = Buffer.from(image, 'base64');
    await writeFile(out + '/' + name + '.png', b);
    const pixels = await sharp(b).removeAlpha().raw().toBuffer();
    if (image !== origin.image) {
      const standard = Buffer.from(origin.image, 'base64');
      await writeFile(out + '/' + name + '-ref.png', standard);
      const ref = await sharp(standard).removeAlpha().raw().toBuffer();
      let n = 0,
        delta = 0;
      for (let j = 0; j < pixels.length; j++)
        if (pixels[j] !== ref[j]) {
          delta = Math.max(delta, Math.abs(pixels[j] - ref[j]));
          n++;
        }
      changed += n;
      if (n) console.error('changed', name, n, delta);
    }
    let sum = 0,
      wall = 0,
      n = 0;
    for (let i = 0; i < pixels.length; i += 3) {
      const y = pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722;
      sum += y;
      const x = (i / 3) % 960;
      if (x > 138 && x < 209) {
        wall += y;
        n++;
      }
    }
    luminance[name] = { mean: +((sum * 3) / pixels.length).toFixed(2), enamel: +(wall / n).toFixed(2) };
    console.log(name, calls, triangles, luminance[name]);
  }
  assert.ok(luminance.front.enamel > 21 && luminance.back.mean > 18 && luminance.floor.mean > 18);
  assert.ok(luminance.front.mean > luminance.off.mean * 1.5);
  assert.ok(luminance.dial.mean > luminance.dialDark.mean * 1.5);
  console.log({ before, after, oldCalls, newCalls, changed });
  assert.equal(changed, 0);
  assert.ok(after < before && newCalls < oldCalls);
  assert.deepEqual(errors, []);
  console.log('PASS lift paint, controls, power and floor visibility');
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
