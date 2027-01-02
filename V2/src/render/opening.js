// The title screen covers this one draw. Keep the same programs, render
// target formats, draw buffers, coverage and shadow passes as opening the
// eyes. A small central scissor avoids shading millions of pixels that can
// never be presented. The ordinary passes clear all these targets on use.
// The mirror, light probes and sun have persistent results and stay full size.
import { Frustum, Group, Matrix4, Vector4 } from 'three';
import { warmScenePrograms, warmTextures } from './preload.js';

function materialsForOpening({ scene, camera, lod, chorus }, restoring) {
  scene.updateMatrixWorld();
  const inside = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
  const visible = new Group();
  scene.traverseVisible((o) => {
    if (!o.material?.visible || !o.layers.test(camera.layers)) return;
    if (!o.isMesh && !o.isLine && !o.isPoints) return;
    // A saved player can turn immediately after the short fade. Include
    // the other headings at the selected LOD, even behind the camera.
    if (!restoring && o.frustumCulled && !inside.intersectsObject(o)) return;
    // Feed just these drawables to compileAsync. Keep their real matrices
    // and callbacks, without asking Three to traverse their children again.
    visible.children.push(o);
  });
  // The first head turn can reveal nearby instances culled behind us
  // during the opening draw. Link the closest tier without drawing it.
  const range = restoring ? 32 : 14;
  for (const il of lod.instanced) {
    if (il.distanceWithin(camera.position, range) > range) continue;
    for (const o of il.levels[0].meshes)
      if (!o.visible && o.material.visible) visible.children.push(o);
  }
  if (restoring && chorus && chorus.pads.geometry.boundingSphere.distanceToPoint(camera.position) < 18)
    visible.children.push(...chorus.warmMeshes);
  return visible;
}

export async function drawOpening(ctx, draw, pause, restoring, progress) {
  const { renderer, scene, camera, fx } = ctx;
  const { composer, temporal, bloom } = fx;
  const start = performance.now();
  const visible = materialsForOpening(ctx, restoring);
  const parallel = renderer.extensions.has('KHR_parallel_shader_compile');
  const staged = parallel ? undefined : await warmScenePrograms(ctx, pause, progress);
  const previous = renderer.getRenderTarget();
  let compilation;
  try {
    renderer.setRenderTarget(composer.readBuffer);
    compilation = Promise.all([renderer.compileAsync(visible, camera, scene), fx.compileTransitions()]);
  } finally {
    renderer.setRenderTarget(previous);
  }
  await compilation;
  const linked = performance.now();
  if (restoring) {
    // Upload textures behind the eye without moving the camera.
    await warmTextures(renderer, new Set(visible.children.map((o) => o.material)), pause);
  }
  await pause();
  const t = performance.now();
  const windows = [];
  // Shader linking leaves vertex buffers and some driver work until
  // first draw. Submit the other headings under the same small scissor.
  // Keep hidden rooms, inactive LODs and ordinary gameplay unchanged.
  const around = restoring ? visible.children.filter((o) => o.visible && o.frustumCulled) : [];
  const screen = renderer.getScissor(new Vector4());
  const enabled = renderer.getScissorTest();
  try {
    for (const target of [composer.renderTarget1, composer.renderTarget2, ...temporal.history, ...bloom.targets]) {
      windows.push([target, target.scissor.clone(), target.scissorTest]);
      const w = Math.min(48, target.width),
        h = Math.min(48, target.height);
      target.scissor.set((target.width - w) >> 1, (target.height - h) >> 1, w, h);
      target.scissorTest = true;
    }
    // Even the last fullscreen pass is covered by the DOM until begin.
    renderer.setScissor(0, 0, 24, 24);
    renderer.setScissorTest(true);
    for (const o of around) o.frustumCulled = false;
    draw();
  } finally {
    for (const o of around) o.frustumCulled = true;
    renderer.setScissor(screen);
    renderer.setScissorTest(enabled);
    for (const [target, scissor, test] of windows) {
      target.scissor.copy(scissor);
      target.scissorTest = test;
    }
    temporal.reset();
    renderer.setRenderTarget(previous);
  }
  return {
    drawables: visible.children.length,
    link: Math.round(linked - start),
    maps: Math.round(t - linked),
    submit: Math.round(performance.now() - t),
    parallel,
    staged,
  };
}
