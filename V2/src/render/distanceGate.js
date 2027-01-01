// At the transition between models, one draw can span over a hundred
// metres. A sphere touching the distance band used to send the entire
// draw. Reject a run only when the shader must discard every fragment.
// The test uses the whole box. Testing all three vertices alone is not
// sufficient because an edge can enter the sphere between its endpoints.
import { Box3, Vector3 } from 'three';

const intervals = new WeakMap();
export function registerFade(material, band, scale) {
  intervals.set(material, { band, scale });
}
const eye = new Vector3(),
  world = new Box3();
export function fading(material) {
  return intervals.get(material);
}

export function distanceGate() {
  let inner = 0,
    outer = Infinity,
    matrix = null;
  const point = new Vector3();
  function intersects(box) {
    world.copy(box).applyMatrix4(matrix);
    if (inner) {
      const min = world.min,
        max = world.max;
      const x = Math.max(Math.abs(min.x - eye.x), Math.abs(max.x - eye.x));
      const y = Math.max(Math.abs(min.y - eye.y), Math.abs(max.y - eye.y));
      const z = Math.max(Math.abs(min.z - eye.z), Math.abs(max.z - eye.z));
      if (x * x + y * y + z * z < inner) return false;
    }
    return outer === Infinity || point.copy(eye).clamp(world.min, world.max).distanceToSquared(eye) <= outer;
  }
  return function prepare(gate, camera, object) {
    if (!gate) return null;
    const { band, scale } = gate;
    const factor = scale.value;
    if (!(factor > 0)) return null;
    matrix = object;
    eye.setFromMatrixPosition(camera.matrixWorld);
    // Keep a guard band at each boundary for world-space rounding.
    inner = Math.max(0, band.value.x / factor - 0.14) ** 2;
    outer = band.value.w >= 1e7 ? Infinity : (band.value.w / factor + 0.14) ** 2;
    return intersects;
  };
}
