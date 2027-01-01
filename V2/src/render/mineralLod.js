import { Frustum, Matrix4, BufferAttribute, Box3, Vector3, DynamicDrawUsage } from 'three';

// At a distance, fluted ribs simplify to cones and chips keep the
// silhouette of their broadest two rings. Both levels share the same
// positions, light coordinates and normals. No material change.
// Keep each deposit intact, and adjacent ones together in space.
export function mineralRanges(geo, parts) {
  const p = geo.attributes.position,
    source = geo.index.array;
  const runs = [],
    pt = new Vector3();
  let last;
  const far = [];
  for (const part of parts) {
    const { start, end, kind, i0, i1 } = part;
    const mid = pt.fromBufferAttribute(p, start);
    const key = Math.floor(mid.x / 2.7) * 4096 + Math.floor(mid.y / 2.7) * 128 + Math.floor(mid.z / 2.7);
    let r = last;
    if (!r || key !== r.key || Boolean(kind) !== Boolean(r.kind) || r.last - r.first > 1818) {
      r = { key, kind, box: new Box3(), first: i0, last: i1, start: far.length, end: 0 };
      runs.push(r);
      last = r;
    }
    for (let j = start; j < end; j++) r.box.expandByPoint(pt.fromBufferAttribute(p, j));
    // Ribs and spires still have their original six folds in the
    // base. Their distant facets close to the central tip. Keep
    // all five walls on chips so they do not change footprint.
    const count = kind ? 6 : 5;
    const ring = end - count;
    for (let j = 0; j < count; j++) {
      const a = start + j,
        b = start + ((j + 1) % count);
      if (kind) far.push(a, b, ring);
      else far.push(a, b, b + count, a, b + count, a + count);
    }
    if (!kind) {
      for (let j = 1; j < count - 1; j++) far.push(start + count, start + count + j, start + count + j + 1);
    }
    r.last = i1;
    r.end = far.length;
  }
  const proxy = new source.constructor(far);
  for (const r of runs) {
    r.near = source.subarray(r.first, r.last);
    r.far = proxy.subarray(r.start, r.end);
    r.box.expandByScalar(0.035);
  }
  return runs;
}

export function mineralView(geo, runs) {
  const mode = new Uint8Array(runs.length),
    detail = new Uint8Array(runs.length);
  const clip = new Matrix4(),
    planes = new Frustum(),
    eye = new Vector3(),
    worldToLocal = new Matrix4();
  const short = new BufferAttribute(new geo.index.array.constructor(geo.index.count), 1).setUsage(
    DynamicDrawUsage
  );
  const result = { count: 0, short, mode, upload: 0 };
  let dirty = true;
  return (cam, world, economical = false) => {
    clip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(world);
    planes.setFromProjectionMatrix(clip);
    eye.setFromMatrixPosition(cam.matrixWorld).applyMatrix4(worldToLocal.copy(world).invert());
    const d = Math.min(2.75, Math.max(0.6, cam.projectionMatrix.elements[5] * 0.675)) * (economical ? 0.78 : 1);
    let count = 0;
    for (let j = 0; j < runs.length; j++) {
      const r = runs[j];
      let state = 0;
      if (planes.intersectsBox(r.box)) {
        const dist = r.box.distanceToPoint(eye);
        const out = (r.kind ? 26 : 20) * d;
        const full = (r.kind ? 8.4 : 5.6) * d;
        if (dist < out + (detail[j] ? 1.15 : 0)) {
          state = dist < full + (detail[j] === 2 ? 0.94 : 0) ? 2 : 1;
          count += state === 2 ? r.near.length : r.far.length;
        }
        detail[j] = state;
      }
      if (state !== mode[j]) {
        dirty = true;
        mode[j] = state;
      }
    }
    result.upload = 0;
    if (count && dirty) {
      let n = 0;
      for (let j = 0; j < runs.length; j++) {
        if (!mode[j]) continue;
        const a = mode[j] === 2 ? runs[j].near : runs[j].far;
        short.array.set(a, n);
        n += a.length;
      }
      short.clearUpdateRanges();
      short.addUpdateRange(0, n);
      short.needsUpdate = true;
      result.upload = n;
      dirty = false;
    }
    result.count = count;
    return result;
  };
}
export function mineralLod(ctx, mesh, parts) {
  const geo = mesh.geometry,
    base = geo.index,
    full = geo.drawRange.count;
  const runs = mineralRanges(geo, parts),
    view = mineralView(geo, runs);
  const state = { enabled: true, runs: runs.length, indices: 0 };
  let cut = false;
  mesh.onBeforeRender = (renderer, scene, camera) => {
    if (!state.enabled || camera !== ctx.camera || geo.index !== base) return;
    const result = view(camera, mesh.matrixWorld, ctx.fx.economical);
    state.indices = result.count;
    if (result.count) geo.setIndex(result.short);
    geo.setDrawRange(0, result.count);
    cut = true;
  };
  mesh.onAfterRender = () => {
    if (cut) {
      geo.setDrawRange(0, full);
      geo.setIndex(base);
      cut = false;
    }
  };
  return state;
}
