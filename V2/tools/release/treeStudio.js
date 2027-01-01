// Render two orthogonal views of the actual hero meshes on transparent
// backgrounds. Only albedo and cavity shading are stored. The sun, sky,
// season and distance fog are evaluated at run time.
import * as THREE from 'three';
import { Forest } from '../../src/world/trees.js';
import { loadScans } from '../../src/render/scans.js';

export async function renderTrees() {
  await loadScans();
  const out = {};
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(768, 1024);
  for (const [name, width, height] of [
    ['pine', 8.5, 13],
    ['broadleaf', 10.5, 10.6],
  ]) {
    const scene = new THREE.Scene(),
      forest = new Forest();
    const camera = new THREE.OrthographicCamera(-width / 2, width / 2, height - 0.25, -0.25, 0.01, 50);
    forest.add(name, 0, 0.1, 0, 1, 0, [1, 1, 1]);
    forest.build(scene, {
      addInstanced(il) {
        const level = il.levels[0];
        for (const m of level.meshes) {
          const src = m.material;
          m.material = new THREE.MeshBasicMaterial({
            map: src.map,
            vertexColors: true,
            color: src.color,
            side: src.side,
            alphaTest: src.alphaTest,
          });
          m.visible = true;
          m.setMatrixAt(0, new THREE.Matrix4());
          m.count = 1;
          if (m.instanceColor) m.setColorAt(0, new THREE.Color(1, 1, 1));
        }
        return il;
      },
    });
    out[name] = [];
    for (const x of [false, true]) {
      camera.position.set(x ? 18 : 0, 0, x ? 0 : 18);
      camera.lookAt(0, 0, 0);
      renderer.render(scene, camera);
      out[name].push(renderer.domElement.toDataURL().split(',')[1]);
    }
  }
  renderer.dispose();
  return out;
}
