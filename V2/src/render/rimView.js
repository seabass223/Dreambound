// Cull the individual buttresses under an island. A whole-ring sphere
// can cover the player even when none of the columns reach the view.
// Keep a second, complete stream for nested cameras by appending the
// rejected transforms. The player draw stops at the visible prefix.
import { Frustum, Matrix4, DynamicDrawUsage } from 'three';

export function rimFrustum() {
  const matrix = new Matrix4(),
    f = new Frustum();
  return (camera) => {
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    // As on the shelf, retain a margin at every depth for the jittered
    // projection. Motion outside of a draw is handled on the next frame.
    for (let i = 0; i < 16; i += 4) {
      matrix.elements[i] *= 0.985;
      matrix.elements[i + 1] *= 0.985;
    }
    f.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
    return f;
  };
}
export function rimPrefix(mesh, boxes, eye) {
  const n = mesh.count;
  if (boxes.length !== n) throw new RangeError('Missing rim bounds');
  const mat = mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const col = mesh.instanceColor.setUsage(DynamicDrawUsage);
  const M = mat.array.slice(0, n * 16),
    C = col.array.slice(0, n * 3);
  const order = Uint16Array.from({ length: n }, (_, j) => j);
  const tail = new Uint16Array(n);
  const state = { n, order, boxes, count: n, updates: 0, changed: 0, masked: 0 };
  mesh.onBeforeRender = (_r, _s, camera) => {
    if (camera === eye) mesh.count = state.count;
  };
  mesh.onAfterRender = () => {
    mesh.count = n;
  };
  state.update = (frustum, plateau) => {
    let front = 0,
      k = 0,
      lo = n,
      hi = 0,
      masked = 0;
    const insert = (slot, src) => {
      if (order[slot] === src) return;
      order[slot] = src;
      lo = Math.min(lo, slot);
      hi = slot + 1;
      for (let j = 0; j < 16; j++) mat.array[slot * 16 + j] = M[src * 16 + j];
      for (let j = 0; j < 3; j++) col.array[slot * 3 + j] = C[src * 3 + j];
    };
    for (let i = 0; i < n; i++) {
      const box = boxes[i];
      if (frustum && !frustum.intersectsBox(box)) tail[k++] = i;
      else if (plateau?.hides(box)) {
        masked++;
        tail[k++] = i;
      } else insert(front++, i);
    }
    for (let i = 0; i < k; i++) insert(front + i, tail[i]);
    state.count = front;
    state.masked = masked;
    state.changed = Math.max(0, hi - lo);
    if (state.changed) {
      state.updates++;
      // A pass may not upload for many frames while hidden by a
      // wall. Cover the union with the previous pending interval.
      for (const a of [mat, col]) {
        const prev = a.updateRanges[0];
        const start = Math.min(lo * a.itemSize, prev?.start ?? Infinity);
        const end = Math.max(hi * a.itemSize, prev ? prev.start + prev.count : 0);
        a.clearUpdateRanges();
        a.addUpdateRange(start, end - start);
        a.needsUpdate = true;
      }
    }
  };
  return state;
}
