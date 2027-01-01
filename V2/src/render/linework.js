import * as THREE from 'three';
import { patchMaterial } from './materials.js';

// At ordinary field of view a steel member can subtend a fraction of a
// pixel from the other islands. Rasterize a smooth coverage profile around
// its centre line so the far lattice cannot dissolve into isolated lamps.
// The real, solid steel takes over in the telescope and while approaching.
export function addLattice(ctx, bars, transform) {
  if (!ctx.renderer?.isWebGLRenderer) return;
  const pos = [],
    opposite = [],
    width = [],
    idx = [];
  for (const [a, b, t] of bars) {
    const i = pos.length / 3;
    for (const p of [a, b]) {
      const q = p === a ? b : a;
      for (const s of [-1, 1]) {
        pos.push(p.x, p.y, p.z);
        opposite.push(q.x, q.y, q.z);
        width.push(t * s * (p === a ? 1 : -1));
      }
    }
    idx.push(i, i + 1, i + 2, i + 1, i + 2, i + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('endPoint', new THREE.Float32BufferAttribute(opposite, 3));
  geometry.setAttribute('gauge', new THREE.Float32BufferAttribute(width, 1));
  geometry.setIndex(idx);
  const viewport = { value: new THREE.Vector2() };
  const mat = patchMaterial(
    new THREE.MeshBasicMaterial({
      color: 0x273139,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  mat.forceSinglePass = true;
  const compile = mat.onBeforeCompile;
  mat.customProgramCacheKey = () => 'db:steel-lines';
  mat.onBeforeCompile = function (sh, r) {
    compile.call(this, sh, r);
    sh.uniforms.uPx = viewport;
    sh.vertexShader =
      'attribute vec3 endPoint; attribute float gauge; uniform vec2 uPx; varying vec3 vLine;\n' +
      sh.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 farEnd = projectionMatrix * modelViewMatrix * vec4(endPoint,1.);
        vec2 dir = (farEnd.xy / farEnd.w - gl_Position.xy / gl_Position.w) * uPx;
        vec2 normalPx = vec2(-dir.y,dir.x) / max(length(dir),0.0001);
        float f = projectionMatrix[1][1];
        float rPx = clamp(abs(gauge)*.25*uPx.y*f/gl_Position.w,.14,.94);
        float offset = sign(gauge)*(rPx+.6);
        gl_Position.xy += 2.*offset*normalPx*gl_Position.w/uPx;
        vLine = vec3(offset * (mod(float(gl_VertexID),4.) < 2. ? 1. : -1.),rPx,
          smoothstep(150.,190.,length(mvPosition.xyz)/(f*.6745)));
      `
      );
    sh.fragmentShader =
      'varying vec3 vLine;\n' +
      sh.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        float p=abs(vLine.x);
        float edge=clamp(vLine.y+.5-p,0.,min(1.,2.*vLine.y));
        diffuseColor.a *= edge * vLine.z * .84;
        #include <opaque_fragment>`
      );
  };
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.name = 'steel-lattice';
  mesh.applyMatrix4(transform);
  mesh.onBeforeRender = (r) => r.getDrawingBufferSize(viewport.value);
  ctx.surface.add(mesh);
  ctx.lod.add(mesh, { in: [150, 190], fade: false, name: 'distant steel' });
}
