// Render the actual cloud shelf, billboards and sky without a level or
// a pre-recorded image. Includes the eyepiece, night lighting and a flash.
import * as T from 'three';
import { createClouds } from '../../src/render/clouds.js';
import { createSky } from '../../src/render/sky.js';
import { atmo, updateAtmosphere, atmoState } from '../../src/render/atmosphere.js';
import { DayClock } from '../../src/core/time.js';
import { createPostFX } from '../../src/render/postfx.js';
const setups = {
  pass: [295, 51, 262, 285, 44, 245, 0.478, 12],
  west: [-181, 6, 111, -296, -18, 171, 0.478, 20],
  down: [-40, 23, 35, -220, -125, 350, 0.26, 47],
  ship: [-325, 22, 177, -423, -18, 209, 0.49, 75],
  white: [-40, 20, 35, -195, -143, 400, 0.14, 100],
  drift: [0, 18, 120, -1640, -45, 580, 0.71, 136],
  storm: [-320, 1, 175, -354, -8, 243, 0.7, 214],
  scope: [290, 43, 249, -290, -125, 173, 0.4, 351],
};
export async function initialize(width, height) {
  const clouds = createClouds(),
    sky = createSky(),
    clock = new DayClock();
  await Promise.all([clouds.ready,sky.ready]);
  const renderer = new T.WebGLRenderer({ powerPreference: 'high-performance', antialias: false, stencil: false });
  const gl = renderer.getContext();
  renderer.setSize(width, height, false);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.info.autoReset = false;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(68, width / height, 0.12, 14000);
  scene.add(sky.mesh, clouds.group);
  const fx = createPostFX(renderer, scene, camera);
  fx.setAA('fxaa');
  fx.setSize(width, height);
  fx.fade = 0;
  clock.speed = 0;
  atmo.uPxH.value = height;
  const prepare = (id, time = 0) => {
    const setup = setups[id];
    const [x, y, z, tx, ty, tz, phase, elapsed] = setup;
    camera.fov = id === 'scope' ? 7 : 68;
    camera.updateProjectionMatrix();
    camera.position.set(x, y, z);
    camera.lookAt(tx, ty, tz);
    camera.updateMatrixWorld();
    clock.phase = phase;
    clock.update(0);
    updateAtmosphere(clock, elapsed + time);
    renderer.toneMappingExposure = atmoState.exposure;
    atmo.uWind.value.set(0.93, 0.38);
    atmo.uStorm.value = id === 'storm' ? 1 : 0;
    atmo.uFlash.value.set(-0.47, -0.18, 0.863, id === 'storm' ? 2.7 : 0);
    sky.update(camera);
    clouds.update(camera);
  };
  const check = (id) => {
    prepare(id);
    renderer.info.reset();
    fx.render(setups[id][7]);
    const rgba = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    let sum = 0,
      sq = 0;
    for (let k = 1; k < rgba.length; k += 4) {
      sum += rgba[k];
      sq += rgba[k] ** 2;
    }
    const avg = sum / (width * height);
    return {
      image: renderer.domElement.toDataURL().split(',')[1],
      mean: avg,
      spread: Math.sqrt(sq / (width * height) - avg ** 2),
      error: gl.getError(),
      ...renderer.info.render,
    };
  };
  // Isolate this draw, including all uploads and the readback needed for a
  // portable finish point. These timings must never be interpreted as FPS.
  function time(id, seq, onlySea) {
    prepare(id, seq / 30);
    sky.mesh.visible = false;
    if (onlySea) for (const o of clouds.group.children) if (o.name !== 'cloud shelf') o.visible = false;
    renderer.setRenderTarget(null);
    const start = performance.now();
    renderer.render(scene, camera);
    const pixel = new Uint8Array(4);
    gl.readPixels(width >> 1, height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const elapsed = performance.now() - start;
    renderer.setRenderTarget(null);
    sky.mesh.visible = true;
    for (const o of clouds.group.children) if (o.name !== 'cloud shelf') o.visible = true;
    return { ms: elapsed, error: gl.getError(), sample: pixel[1] };
  }
  window.cloudView = { check, time };
  return Object.keys(setups);
}
