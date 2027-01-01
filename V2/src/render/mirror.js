import { PerspectiveCamera, Quaternion, Vector3 } from 'three';

// The entire projection fits the mirror, even at a grazing angle. Use
// the player's eye but align the input camera with the glass. Reflector
// will mirror that eye across the plane, looking back along local +Z.
// Its right vector then points along local -X. The near rectangle is the
// physical aperture, with a small guard band around the filtered edge.
export function mirrorFrustum(mirror, radius, layer) {
  const view = new PerspectiveCamera();
  const virtual = mirror.getReflectionCamera(view);
  virtual.layers.set(layer);
  virtual.userData.cabinMirror = true;
  const relative = new Vector3(),
    scale = new Vector3();
  const inverse = new Quaternion();
  return (eye) => {
    mirror.matrixWorld.decompose(relative, view.quaternion, scale);
    view.position.setFromMatrixPosition(eye.matrixWorld);
    relative.subVectors(view.position, relative).applyQuaternion(inverse.copy(view.quaternion).invert());
    const { x, y, z } = relative;
    if (z < 0.005 || z >= eye.far) return null;
    const w = radius * scale.x * 1.01;
    const h = radius * scale.y * 1.01;
    virtual.near = view.near = z;
    view.far = eye.far;
    view.projectionMatrix.makePerspective(x - w, x + w, -y + h, -y - h, z, eye.far);
    view.projectionMatrixInverse.copy(view.projectionMatrix).invert();
    view.updateMatrixWorld();
    return view;
  };
}
