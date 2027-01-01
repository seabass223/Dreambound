// The same vertex and instance buffers serve the visible stones and sun.
// Small stones only. Keep the full mesh for the high resolution shadow
// map. Large stones are also used to mark paths and build garden walls.
import * as THREE from 'three';
import hulls from './pebbleHull.json' with { type: 'json' };

export function stoneShadows(instances, i) {
  const mesh = instances.levels[0].meshes[0];
  const g = mesh.geometry;
  const full = g.index.count;
  const hull = hulls[i];
  if (!hull || full !== 240 || g.attributes.position.count !== 240) return;
  const idx = new Uint16Array(full + hull.length);
  idx.set(g.index.array);
  idx.set(hull, full);
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.setDrawRange(0, full);
  mesh.onBeforeShadow = (renderer, _m, _camera, projector) => {
    const width = renderer.getRenderTarget()?.width;
    if (width && projector.isOrthographicCamera && (projector.right - projector.left) / width >= 0.052)
      g.setDrawRange(full, hull.length);
  };
  mesh.onAfterShadow = () => g.setDrawRange(0, full);
}
