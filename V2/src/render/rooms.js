import { viewThroughDrum } from './drumSight.js';
import { Box3, Frustum, Matrix4, Vector3 } from 'three';

// Only include rigid surfaces with conservative vertex bounds. In
// particular the shader-driven forest and animated machinery have
// their own visibility paths. A proxy can replace a terrain geometry
// between frames, so read the actual geometry for this draw.
const eligible =
  /^(?:cap$|cliff(?:$|-cave-mouth$)|(?:dome|rocks|mountain|tower|end)-props$|cabin_|DomeDoor_|elevator[_:]|tor(?::(?:stump|debris))?(?::far)?$|sequoia-canopy|gatehouse|iris-|boulder$|mine:|tower-capacitors$)/;
function supported(m) {
  // Retain the porch deck. Removing its wood draw changed the
  // rasterization of a few pixels at the edge of the wake-up view
  // in Chromium, even with the other surfaces held constant.
  // The rim instances have a precomputed bound for both LODs.
  if (m.isInstancedMesh && m.boundingBox && m.name.startsWith('basalt:')) return true;
  const g = m.geometry;
  return (
    m.isMesh &&
    m.frustumCulled &&
    !m.isInstancedMesh &&
    !m.isSkinnedMesh &&
    !m.isBatchedMesh &&
    !Array.isArray(m.material) &&
    !m.material.displacementMap &&
    !m.material.isShaderMaterial &&
    !g.morphAttributes.position &&
    !g.attributes.aPart &&
    eligible.test(m.name || m.material.name || m.parent?.name)
  );
}
export function roomViews({ scene, camera, surface, lod, observatory }) {
  const eye = new Vector3(),
    clip = new Matrix4(),
    view = new Frustum(),
    tmp = new Box3();
  const meshes = new WeakSet();
  const outlook = viewThroughDrum(true);
  const drum = observatory?.root;
  let active = null,
    world = null;
  const stack = [];
  function accepts(box) {
    return active(tmp.copy(box).applyMatrix4(world));
  }
  const state = {
    enabled: true,
    rejected: 0,
    meshes: 0,
    forMesh(mesh) {
      if (!active || !meshes.has(mesh)) return null;
      world = mesh.matrixWorld;
      return accepts;
    },
  };
  const before = scene.onBeforeRender,
    after = scene.onAfterRender;
  scene.onBeforeRender = function (renderer, root, cam) {
    before.apply(this, arguments);
    stack.push(active);
    active = null;
    if (cam !== camera) return;
    state.rejected = 0;
    if (!state.enabled || !surface.visible || !cam.layers.isEnabled(0)) return;
    eye.setFromMatrixPosition(cam.matrixWorld);
    const cabin = lod.cabinSight?.(eye);
    if (!cabin && (!drum || eye.distanceToSquared(drum.position) > 37)) return;
    view.setFromProjectionMatrix(
      clip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
      cam.coordinateSystem,
      cam.reversedDepth
    );
    active = cabin ? cabin.project(eye, view) : outlook.forView(cam, drum.matrixWorld, view);
  };
  scene.onAfterRender = function () {
    active = stack.pop();
    after.apply(this, arguments);
  };
  function intersects(f) {
    if (!f.intersectsObject(this)) return false;
    // The shadow map runs inside the same renderer call. Only narrow
    // visibility for the player's projection. All other frusta pass
    // unchanged, including a reflection nested in this frame.
    if (!active || !view.planes[0].equals(f.planes[0]) || !view.planes[4].equals(f.planes[4])) return true;
    const g = this.isInstancedMesh ? this : this.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    tmp.copy(g.boundingBox).applyMatrix4(this.matrixWorld);
    if (this.name.startsWith('sequoia-canopy')) tmp.expandByScalar(3);
    if (active(tmp)) return true;
    state.rejected++;
    return false;
  }
  surface.traverse((m) => {
    if (!supported(m)) return;
    meshes.add(m);
    state.meshes++;
    m.intersectsFrustum = intersects;
  });
  return state;
}
