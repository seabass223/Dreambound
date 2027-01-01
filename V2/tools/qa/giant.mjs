// Look at a forest giant from the creek, the plateau and the telescope.
// The camera sees the actual growth, shader, LOD bands, sun and shadow
// map in isolation so there are no other trees influencing coverage.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser } from './browser.mjs';

const root = process.env.GAME_URL || 'http://127.0.0.1:5173/';
const out = process.env.OUT || 'tools/qa/out/giant';
const browser = await openBrowser();
try {
  await mkdir(out, { recursive: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
      errors.push(m.text().slice(0, 2100));
  });
  await page.goto(new URL('NOTICE.txt', root).href);
  const inventory = await page.evaluate(
    async ([w, h]) => {
      const T = await import('/node_modules/three/build/three.module.js');
      const { LodSystem } = await import('/src/render/lod.js');
      const { buildSequoia } = await import('/src/props/sequoia.js');
      const { loadScans } = await import('/src/render/scans.js');
      const { Batcher } = await import('/src/world/builders.js');
      const { createSky } = await import('/src/render/sky.js');
      const { createLighting } = await import('/src/render/lighting.js');
      const { DayClock } = await import('/src/core/time.js');
      const { atmo, updateAtmosphere, atmoState } = await import('/src/render/atmosphere.js');
      const { createPostFX } = await import('/src/render/postfx.js');
      const scene = new T.Scene(),
        surface = new T.Group();
      scene.add(surface);
      const sky = createSky();
      scene.add(sky.mesh);
      await Promise.all([loadScans(), sky.ready]);
      const camera = new T.PerspectiveCamera(46, w / h, 0.08, 14000);
      const lod = new LodSystem(camera);
      const engine = new T.WebGLRenderer({ antialias: false, stencil: false, preserveDrawingBuffer: true });
      engine.setSize(w, h, false);
      engine.toneMapping = T.ACESFilmicToneMapping;
      engine.info.autoReset = false;
      engine.shadowMap.enabled = true;
      engine.shadowMap.type = T.PCFShadowMap;
      const light = createLighting(engine, scene, sky);
      const clock = new DayClock(),
        fx = createPostFX(engine, scene, camera);
      fx.setAA('fxaa');
      fx.fade = 0;
      fx.setSize(w, h);
      atmo.uPxH.value = h;
      const world = new T.Vector3(-313, 5.34, 186);
      const toWorld = (x, y, z) => world.clone().add(new T.Vector3(x, y, z));
      const doorDir = new T.Vector3(-13, 0, 11).normalize();
      const blank = () => {};
      const batcher = new Batcher();
      const {
        canopy: [near, far],
        height,
      } = buildSequoia(
        { surface, lod },
        {
          x: world.x,
          y: world.y,
          z: world.z,
          doorDir,
          batcher,
          collider: { addGeometry: blank, addBox: blank, addCylinder: blank },
        }
      );
      const batches = batcher.build(surface);
      const focus = toWorld(0, 22, 0);
      const gl = engine.getContext();
      window.giantShot = ([x, y, z, u, v, j, fov, phase, time]) => {
        camera.position.copy(toWorld(x, y, z));
        camera.fov = fov;
        camera.updateProjectionMatrix();
        camera.lookAt(toWorld(u, v, j));
        camera.updateMatrixWorld();
        clock.phase = phase;
        clock.update(0);
        updateAtmosphere(clock, time);
        engine.toneMappingExposure = atmoState.exposure;
        sky.update(camera);
        light.update(0, clock, focus, false);
        light.refreshEnv();
        light.updateShadows(0, focus, false, false, false);
        lod.update();
        engine.info.reset();
        fx.render(0);
        const png = engine.domElement.toDataURL().split(',')[1];
        const stats = {
          near: near.visible,
          far: far.visible,
          triangles: engine.info.render.triangles,
          calls: engine.info.render.calls,
          error: gl.getError(),
        };
        return { png, ...stats };
      };
      return {
        height,
        near: near.geometry.index.count / 3,
        far: far.geometry.index.count / 3,
        groups: batches.map((b) => [b.material.name, b.geometry.index.count / 3]),
      };
    },
    [+(process.env.WIDTH || 816), +(process.env.HEIGHT || 816)]
  );
  console.log(inventory);
  assert.deepEqual(errors, []);
  const shots = {
    creek: [58, 18, -63, 0, 27, 0, 39, 0.19, 0],
    summit: [-68, 39, 17, 0, 31, 0, 43, 0.2, 28],
    rim: [-9, 4, 29, 0, 31, 0, 62, 0.478, 42],
    bough: [7, 17, 8, 3, 22, 6, 60, 0.19, 21],
    root: [14, 1.2, -7, -3, 8, 0, 58, 0.19, 49],
    thin: [-6, 60, 31, 1, 45, 0, 47, 0.355, 0],
    front: [48, 23, 33, 0, 35, 0, 42, 0.19, 90],
    lens: [305, 24, -157, 0, 31, 0, 7.68, 0.478, 181],
    beyond: [118, 1, -142, 0, 31, 0, 61, 0.302, 21],
    edge: [92, 9, 47, 0, 33, 0, 27, 0.19, 0],
    high: [-8, 74, -16, 0, 43, 0, 49, 0.32, 54],
    side: [-4, 24, 20, 0, 30, 0, 74, 0.42, 130],
    dusk: [19, 4, 41, 0, 28, 0, 70, 0.48, 16],
  };
  for (const name of process.env.SHOTS?.split(',') || Object.keys(shots)) {
    const { png, ...stats } = await page.evaluate((p) => giantShot(p), shots[name]);
    assert.deepEqual(errors, []);
    assert.equal(stats.error, 0);
    assert.ok(stats.near || stats.far);
    if (['lens', 'bough'].includes(name)) assert(stats.near);
    if (name === 'beyond') assert(stats.far);
    await writeFile(out + '/' + name + '.png', Buffer.from(png, 'base64'));
    console.log(name, JSON.stringify(stats));
  }
  console.log('PASS giant in sunlight');
} finally {
  await browser.close();
}
