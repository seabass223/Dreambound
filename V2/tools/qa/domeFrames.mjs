// Compare the articulated distant observatory to its full geometry using the dev server.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { openBrowser, waitForGame } from './browser.mjs';
const root = process.env.GAME_URL || 'http://localhost:5173/';
const out = process.env.OUT || 'tools/qa/out/dome';
const browser = await openBrowser();
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e);
  });
  page.on('console', (m) => {
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
      errors.push(m.text().slice(0, 512));
    if (m.text().startsWith('[preload]')) console.log(m.text());
  });
  const url = new URL('?dev&nosave&skip&speed=0&t=.426&at=289,40.33,248.25', root);
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  const width = +process.env.WIDTH || 256,
    height = width;
  await mkdir(out, { recursive: true });
  const setup = await page.evaluate(
    async ({ width, height }) => {
      const { bakeFar, reduceJoints } = await import('/src/render/lod.js');
      const T = THREE;
      capture.begin({ width: 480, height: 270 });
      clock.speed = 0;
      lighting.envHold = true;
      fx.setAA('fxaa');
      fx.render = () => {};
      player.update = () => player.updateCamera(0);
      const { st, root } = ctx.observatory;
      const group = ctx.lod.entries.filter((e) => e.name === 'observatory');
      // Work from the original corner streams. Shadow and camera ranges
      // can be appended to the index after the LOD is registered.
      const shell = group.map((e) => {
        const m = e.target;
        const item = new T.Mesh(m.geometry, e.base[0]);
        item.matrixWorld.copy(m.matrixWorld);
        const g = m.geometry;
        if (g.drawRange.count < g.index.count) {
          item.geometry = new T.BufferGeometry();
          for (const [key, a] of Object.entries(g.attributes)) item.geometry.setAttribute(key, a);
          item.geometry.setIndex(new T.BufferAttribute(g.index.array.slice(0, g.drawRange.count), 1));
        }
        return item;
      });
      const far = ctx.lod.entries.find((e) => e.name === 'observatory:far');
      const full = bakeFar(shell, root, {
        keep: ['aPart'],
        aoTexture: shell.find((m) => m.material.aoMap).material.aoMap,
      });
      const test = far.target.geometry;
      const models = [full, test, reduceJoints(full, 0.018), reduceJoints(full, 0.031)];
      const colors = new T.Scene();
      colors.environment = scene.environment;
      colors.fog = scene.fog;
      colors.background = new T.Color(0x557789);
      colors.matrixWorldAutoUpdate = false;
      scene.traverseVisible((o) => {
        if (o.isLight) colors.children.push(o);
      });
      const copy = new T.Mesh(full, far.base[0]);
      copy.matrixAutoUpdate = false;
      copy.matrixWorld.copy(far.target.matrixWorld);
      copy.frustumCulled = false;
      copy.receiveShadow = true;
      colors.add(copy);
      const other = new T.PerspectiveCamera(68, 16 / 9, 0.06, 1550);
      const rt = new T.WebGLRenderTarget(width, height, { colorSpace: T.SRGBColorSpace });
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const cc = canvas.getContext('2d');
      const render = (g, picture = false) => {
        renderer.info.reset();
        copy.geometry = g;
        renderer.setRenderTarget(rt);
        renderer.render(colors, other);
        const bytes = new Uint8Array(width * height * 4);
        renderer.readRenderTargetPixels(rt, 0, 0, width, height, bytes);
        renderer.setRenderTarget(null);
        if (renderer.getContext().getError()) throw Error('GL');
        let b64;
        if (picture) {
          const rgba = new Uint8ClampedArray(bytes.length);
          for (let j = 0; j < height; j++)
            rgba.set(bytes.subarray(4 * width * j, 4 * width * (j + 1)), 4 * width * (height - j - 1));
          cc.putImageData(new ImageData(rgba, width, height), 0, 0);
          b64 = canvas.toDataURL().split(',')[1];
        }
        return { bytes, b64, triangles: renderer.info.render.triangles };
      };
      window.scan = (i, phase) => {
        const a = i * 1.21;
        const dist = [194, 270, 156, 440][i % 4],
          rise = 0.22 + 0.35 * Math.sin(a * 1.7);
        const target = root.localToWorld(new T.Vector3(0, 4.2, 0));
        other.position.set(Math.sin(a), rise, Math.cos(a)).setLength(dist).add(target);
        other.lookAt(target);
        other.setViewOffset(3840, 2160, (3840 - width) / 2, (2160 - height) / 2, width, height);
        other.updateMatrixWorld(true);
        clock.phase = phase;
        clock.update(0);
        st.pitch = 0.61 + 0.54 * Math.sin(a * 1.27);
        st.yaw = i * 2.52;
        capture.step(0.05);
        colors.environment = scene.environment;
        colors.environmentIntensity = scene.environmentIntensity;
        renderer.shadowMap.needsUpdate = false;
        renderer.shadowMap.autoUpdate = false;
        const reference = render(full, i < 7);
        const compare = ({ bytes, b64, triangles }) => {
          let silhouette = 0,
            inside = 0,
            touched = 0,
            high = 0,
            sum = 0,
            peak = 0,
            worst = 0;
          const a = reference.bytes,
            b = bytes;
          const land = (v, k) => v[k] !== v[0] || v[k + 1] !== v[1] || v[k + 2] !== v[2];
          for (let k = 0; k < a.length; k += 4) {
            const aa = land(a, k),
              bb = land(b, k);
            if (aa || bb) inside++;
            if (aa !== bb) silhouette++;
            let d = 0;
            for (let j = k; j < k + 3; j++) {
              d = Math.max(d, Math.abs(a[j] - b[j]));
              sum += Math.abs(a[j] - b[j]);
            }
            peak = Math.max(peak, d);
            if (d > 0) touched++;
            if (d > 8) high++;
            if (d > 36) worst++;
          }
          return { inside, silhouette, touched, high, worst, peak, sum, mean: sum / (inside * 3), triangles, b64 };
        };
        return { dist, phase, ref: reference.b64, models: models.slice(1).map((g) => compare(render(g, i < 7))) };
      };
      return {
        counts: models.map((g) => g.index.count / 3),
        parts: models.map((g) => [...new Set(g.attributes.aPart.array)].sort()),
      };
    },
    { width, height }
  );
  console.log(setup);
  assert.equal(setup.counts[0], 69792);
  assert.ok(setup.counts[1] < 35000);
  for (const parts of setup.parts) assert.deepEqual(parts, setup.parts[0]);
  const results = [];
  for (let i = 0; i < Number(process.env.REPEAT || 28); i++) {
    const shot = await page.evaluate((x) => window.scan(x, [0.384, 0.56, 0.48, 0.75, 0.41, 0.265][x % 6]), i);
    for (let j = -1; j < shot.models.length; j++) {
      const view = shot.models[j];
      const data = j === -1 ? shot.ref : view.b64;
      if (data) await writeFile(out + '/' + i + '-' + (j + 1) + '.png', Buffer.from(data, 'base64'));
      if (view) delete view.b64;
    }
    delete shot.ref;
    results.push(shot);
    const r = shot.models[0];
    console.log(i, shot.dist, r.inside, r.mean.toFixed(2), r.silhouette, r.high, r.worst);
  }
  await writeFile(out + '/models.json', JSON.stringify(results));
  for (let j = 0; j < 3; j++) {
    const sum = (k) => results.reduce((s, r) => s + r.models[j][k], 0);
    const inside = sum('inside');
    if (j === 0) {
      assert.ok(inside > 10000);
      assert.ok(sum('sum') / inside / 3 < 1.8);
      assert.ok(sum('silhouette') / inside < 0.0024);
      assert.ok(sum('worst') / inside < 0.012);
    }
    console.log(j, {
      inside,
      mad: sum('sum') / inside / 3,
      silhouette: sum('silhouette') / inside,
      large: sum('worst') / inside,
    });
  }
  assert.deepEqual(errors, []);
  console.log('PASS separate joints and silhouette at 4K');
} finally {
  await browser.close();
}
