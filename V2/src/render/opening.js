// The title screen covers this one draw. Keep the same programs, render
// target formats, draw buffers, coverage and shadow passes as opening the
// eyes. A small central scissor avoids shading millions of pixels that can
// never be presented. The ordinary passes clear all these targets on use.
// The mirror, light probes and sun have persistent results and stay full size.
import { Frustum, Group, Matrix4, Vector4 } from 'three';

function materialsForOpening(scene, camera) {
  scene.updateMatrixWorld();
  const inside = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
  const visible = new Group();
  scene.traverseVisible((o) => {
    if (!o.material?.visible || !o.layers.test(camera.layers)) return;
    if (!o.isMesh && !o.isLine && !o.isPoints) return;
    if (o.frustumCulled && !inside.intersectsObject(o)) return;
    // Feed just these drawables to compileAsync. Keep their real matrices
    // and callbacks, without asking Three to traverse their children again.
    visible.children.push(o);
  });
  return visible;
}

export async function drawOpening({ renderer, scene, camera, fx }, draw, pause) {
  const { composer, temporal, bloom } = fx;
  const start = performance.now();
  const visible = materialsForOpening(scene, camera);
  const previous = renderer.getRenderTarget();
  let compilation;
  try {
    renderer.setRenderTarget(composer.readBuffer);
    compilation = renderer.compileAsync(visible, camera, scene);
  } finally {
    renderer.setRenderTarget(previous);
  }
  await compilation;
  await pause();
  const t = performance.now();
  const windows = [];
  const gl = renderer.getContext();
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
    draw();
  } finally {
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
    link: Math.round(t - start),
    submit: Math.round(performance.now() - t),
    parallel: !!gl.getExtension('KHR_parallel_shader_compile'),
  };
}
