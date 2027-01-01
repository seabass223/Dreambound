// Tether a camera to the sky sphere without the rest of the world.
// Useful for matching colour, judging the disc, checking at extreme
// fields of view and replaying the moving layers across a storm.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { openBrowser } from './browser.mjs';
const env = process.env,
  base = env.GAME_URL || 'http://localhost:5173/',
  out = env.OUT || 'tools/qa/out/sky';
const browser = await openBrowser();
try {
  await mkdir(out, { recursive: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    const s = m.text();
    if (/Shader Error|GL_OUT_OF_MEMORY|CONTEXT_LOST|WebGL.*(INVALID|ERROR)/i.test(s))
      errors.push(s.slice(0, 1200));
  });
  await page.goto(new URL('NOTICE.txt', base).href, { timeout: 180000 });
  await page.evaluate(
    async ({ width, height }) => {
      const T = await import('/node_modules/three/build/three.module.js');
      const { createSky } = await import('/src/render/sky.js');
      const { updateAtmosphere, atmo, atmoState } = await import('/src/render/atmosphere.js');
      const { CENTER_DIR } = await import('/src/render/constellation.js');
      const { DayClock } = await import('/src/core/time.js');
      const r = new T.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
      r.toneMapping = T.ACESFilmicToneMapping;
      r.setSize(width, height);
      const sky = createSky(),
        scene = new T.Scene(),
        clock = new DayClock(),
        cam = new T.PerspectiveCamera(68, width / height, 0.12, 14000);
      scene.add(sky.mesh);
      await sky.ready;
      window.renderSky = ([phase, axis, pitch, amplitude, time, fov]) => {
        clock.phase = phase;
        clock.update(0);
        updateAtmosphere(clock, time ?? phase * 600);
        atmo.uStorm.value = amplitude || 0;
        sky.stars.value = 1 - (amplitude || 0);
        r.toneMappingExposure = atmoState.exposure;
        cam.fov = fov || 68;
        cam.updateProjectionMatrix();
        const aim =
          axis === 'constellation'
            ? CENTER_DIR.clone()
            : axis === 'moon'
              ? clock.moonDir.clone()
              : axis === 'sun'
                ? clock.sunDir.clone()
                : new T.Vector3(Math.cos(axis), 0, Math.sin(axis));
        if (pitch !== null)
          aim
            .setY(0)
            .normalize()
            .setY(Math.tan((pitch * Math.PI) / 180));
        cam.lookAt(aim);
        cam.updateMatrixWorld();
        sky.update(cam);
        r.render(scene, cam);
        const gl = r.getContext();
        const error = gl.getError();
        const shot = r.domElement.toDataURL().split(',')[1];
        return { shot, error, draws: r.info.render.calls, triangles: r.info.render.triangles };
      };
    },
    { width: +env.WIDTH || 896, height: +env.HEIGHT || 504 }
  );
  const views = {
    golden: [0.478, 'sun', 23],
    sunrise: [0.064, 'sun', 23],
    river: [0.468, 2.86, 18],
    midday: [0.27, 0, 30],
    sunset: [0.528, 'sun', 15],
    blue: [0.554, -0.24, 23],
    midnight: [0.77, 'moon', 45],
    galaxy: [0.773, 0.22, 49],
    constellation: [0.782, 'constellation', null],
    dawn: [0.996, 1.49, 20],
    noon: [0.223, 0.74, 48],
    upper: [0.468, 1.5, 77],
    cloudy: [0.442, -1.67, 30],
    storm: [0.79, 1.4, 27, 1],
    distant: [0.371, -0.4, 15, 0, 444, 17],
    lunar: [0.755, 'moon', null, 0, 24, 2.5],
    star: [0.782, 'constellation', null, 0, 490, 3.4],
  };
  for (const [name, args] of Object.entries(views)) {
    if (env.SHOTS && !env.SHOTS.split(',').includes(name)) continue;
    const { shot, error, draws, triangles } = await page.evaluate((a) => renderSky(a), args);
    assert.equal(error, 0);
    assert.equal(draws, 1);
    assert.ok(triangles > 500);
    const data = Buffer.from(shot, 'base64');
    await writeFile(out + '/' + name + '.png', data);
    assert.deepEqual(errors, []);
    assert.ok(data.length > 7500);
    console.log(name, data.length);
  }
  console.log('PASS sky, one draw at every field of view');
} finally {
  await browser.close();
}
