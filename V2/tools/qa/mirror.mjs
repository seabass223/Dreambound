// Exercise Three's actual reflection transform and oblique clip plane
// without needing a GL context. The browser tests check the rendered image.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mirrorFrustum } from '../../src/render/mirror.js';

const radius = 0.393;
const mirror = new Reflector(new THREE.CircleGeometry(radius, 48), {
  textureWidth: 256,
  textureHeight: 256,
  multisample: 0,
  clipBias: 0.0001,
});
const eye = new THREE.PerspectiveCamera(68, 16 / 9, 0.12, 14000);
const project = mirrorFrustum(mirror, radius, 1);
let reflected,
  draws = 0;
const renderer = {
  xr: { enabled: true },
  shadowMap: { autoUpdate: true },
  state: { buffers: { depth: { setMask() {} } } },
  autoClear: true,
  target: null,
  getRenderTarget() {
    return this.target;
  },
  setRenderTarget(target) {
    this.target = target;
  },
  render(scene, camera) {
    assert.equal(mirror.visible, false);
    assert.equal(this.shadowMap.autoUpdate, false);
    assert.equal(camera.layers.mask, 2);
    reflected = camera;
    draws++;
  },
};
const local = new THREE.Vector3(),
  room = new THREE.Vector3();
const incident = new THREE.Vector3(),
  reflectedRay = new THREE.Vector3();
const normal = new THREE.Vector3();
const point = new THREE.Vector3(),
  uv = new THREE.Vector3();
const ray = (alpha) => point.copy(reflected.position).lerp(room, alpha).project(reflected);
let samples = 0,
  worst = 0;
for (let i = 0; i < 512; ++i) {
  mirror.position.set(4 * Math.sin(i), 1.62, 3.35);
  mirror.rotation.set(0.17 * Math.cos(i), Math.PI * 0.5 + 0.7 * Math.sin(i * 0.1), i * 0.02);
  mirror.scale.set(1 + Math.cos(i) * 0.23, 1 + Math.sin(i) * 0.17, 1);
  mirror.updateMatrixWorld();
  normal.set(0, 0, 1).transformDirection(mirror.matrixWorld);
  eye.position.set(2.8 * Math.cos(i), 0.7 * Math.sin(i), 0.04 + (4.95 * i) / 512).applyMatrix4(mirror.matrixWorld);
  eye.rotation.set(i, Math.sin(i), 0.33);
  eye.updateMatrixWorld();
  const view = project(eye);
  assert.ok(view);
  mirror.onBeforeRender(renderer, null, view);
  assert.equal(renderer.target, null);
  assert.ok(renderer.xr.enabled && renderer.shadowMap.autoUpdate && mirror.visible);
  for (let k = 0; k < 24; k++) {
    const theta = (Math.PI * 2 * k) / 24;
    const x = Math.sin(theta),
      y = Math.cos(theta);
    local.set(x * radius, y * radius, 0);
    room.copy(local).applyMatrix4(mirror.matrixWorld);
    incident.subVectors(room, eye.position).normalize().reflect(normal);
    reflectedRay.subVectors(room, reflected.position).normalize();
    assert.ok(incident.distanceTo(reflectedRay) < 1e-9);
    uv.copy(local).applyMatrix4(mirror.material.uniforms.textureMatrix.value);
    worst = Math.max(worst, Math.abs(2 * uv.x - 1 + x / 1.01), Math.abs(2 * uv.y - 1 - y / 1.01));
    assert.ok(ray(0.95).z < -1, 'the glass must hide geometry behind it');
    const visible = ray(1.25);
    assert.ok(Math.abs(visible.z) < 1);
    worst = Math.max(worst, Math.abs(visible.x - (uv.x * 2 - 1)), Math.abs(visible.y - (uv.y * 2 - 1)));
    samples++;
  }
  eye.position.copy(mirror.position).addScaledVector(normal, -0.5);
  eye.updateMatrixWorld();
  assert.equal(project(eye), null);
}
assert.equal(draws, 512);
assert.ok(worst < 1e-8, String(worst));
mirror.dispose();
mirror.geometry.dispose();
console.log('PASS off-axis mirror, reflected rays and near-plane clipping', { views: draws, samples, worst });
