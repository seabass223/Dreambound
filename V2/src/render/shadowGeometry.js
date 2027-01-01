import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { atmo } from './atmosphere.js';

// Keep the authored vertices, UVs, lightmaps, rig and the original draw
// range for interaction. Additional ranges share the same GPU buffer.
// The opaque camera pass may use a seam-preserving intermediate mesh while
// the shadow pass has a separate, much cheaper silhouette.
function middleRange(m, source, scale) {
  if (
    // The close-up upholstery has a small, separate bounding volume.
    source.length < (m.name.startsWith('cabin_leather') ? 16500 : 25500) ||
    m.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ||
    m.onAfterRender !== THREE.Object3D.prototype.onAfterRender
  )
    return;
  const g = m.geometry,
    { position: p, aPart } = g.attributes;
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (g.boundingSphere.radius > 28) return;
  const count = 3 * Math.ceil(source.length * 0.112);
  const error = 0.024 / Math.max(0.01, scale);
  // Large differences in the part id must not collapse across a joint.
  const [mid, fraction] = aPart
    ? MeshoptSimplifier.simplifyWithAttributes(source, p.array, 3, aPart.array, 1, [1], null, count, error, [])
    : MeshoptSimplifier.simplify(source, p.array, 3, count, error, []);
  if (mid.length < 3 || mid.length > source.length * 0.78) return;
  return { indices: mid, metres: Math.max(0.012, scale * fraction) };
}

// The water source and its stump each have tens of thousands of
// triangles even after the first reduction. A wider view can tolerate
// a second shape, with normals and colours included in the error metric.
// Keep all three versions on the same vertex and instance storage.
export function ridgeRange(m, source, scale) {
  if ((m.name !== 'tor' && m.name !== 'tor:stump') || source.length < 120000) return;
  const { position: p, normal: n, color: c } = m.geometry.attributes;
  if (!n || !c) return;
  const attr = new Float32Array(p.count * 6);
  for (let i = 0; i < p.count; ++i) {
    attr[i * 6] = n.getX(i);
    attr[i * 6 + 1] = n.getY(i);
    attr[i * 6 + 2] = n.getZ(i);
    attr[i * 6 + 3] = c.getX(i);
    attr[i * 6 + 4] = c.getY(i);
    attr[i * 6 + 5] = c.getZ(i);
  }
  const [indices, error] = MeshoptSimplifier.simplifyWithAttributes(
    source,
    p.array,
    3,
    attr,
    6,
    [0.011, 0.011, 0.011, 0.008, 0.008, 0.008],
    null,
    6000,
    0.078 / scale,
    ['Prune', 'Permissive']
  );
  if (indices.length < 3 || indices.length > source.length * 0.21) return;
  return { indices, metres: Math.max(0.06, scale * error) };
}

// Additional levels get computed by the asset cooker. The live fallback
// keeps its smaller CPU budget. Use the original material and UV islands,
// including the second UV set on lightmapped metal. The triplanar batches
// and the canopy have no texture seams to lock.
function scenery(m, source, scale, mid) {
  if (
    m.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ||
    m.onAfterRender !== THREE.Object3D.prototype.onAfterRender
  )
    return;
  const material = m.material,
    kind = material.name;
  const { position: p, normal: n, color: c, uv, uv1, aPart } = m.geometry.attributes;
  if (!n || aPart || !scale) return;
  let first = 0,
    second = 0,
    goal = 0.05,
    seams = true;
  if (kind === 'walkstone') {
    second = 0.046;
  } else if (kind === 'sequoia-mass') {
    first = 0.108;
    second = 0.218;
    seams = false;
  } else if (kind === 'wet coping') {
    first = 0.032;
    second = 0.076;
    seams = false;
  } else if (kind === 'gatehouse-steel') {
    first = 0.032;
    second = 0.075;
    // The baked atlas needs strict topology. Don't merge jambs or treads.
    goal = 0.18;
  } else if (['tower-props', 'rocks-props', 'dome-props'].includes(m.name) && !material.aoMap) {
    first = 0.039;
    second = 0.09;
    seams = !!(material.map && uv);
  } else return;
  // Pass decoded values, including when colours use normalised bytes.
  const channels = [
    [n, 0.013],
    [c, 0.009],
    [seams && uv, 0.019],
    [seams && uv1, 0.16],
  ].filter(([a]) => a);
  const weights = channels.flatMap(([a, weight]) => Array(a.itemSize).fill(weight));
  const stride = weights.length;
  const attr = new Float32Array(p.count * stride);
  let j = 0;
  for (let i = 0; i < p.count; i++)
    for (const [a] of channels) {
      for (let k = 0; k < a.itemSize; k++) attr[j++] = a.getComponent(i, k);
    }
  function reduce(limit, parent, minGoal) {
    if (!limit) return;
    const [indices, error] = MeshoptSimplifier.simplifyWithAttributes(
      source,
      p.array,
      3,
      attr,
      stride,
      weights,
      null,
      3 * Math.ceil((source.length * minGoal) / 3),
      limit / scale,
      seams ? [] : ['Permissive', 'Prune']
    );
    if (indices.length < 3 || indices.length > 0.8 * parent) return;
    // For isolated props the area error can saturate before the limit.
    // Use the full authored allowance at the screen-space cut.
    return { indices, metres: Math.max(limit, scale * error) };
  }
  mid ||= reduce(first, source.length, 0.155);
  if (!mid) return;
  const wide = reduce(second, mid.indices.length, goal);
  return { mid, wide };
}

function useMiddle(m, mid, offset, full, wide) {
  const geo = m.geometry;
  const world = new THREE.Sphere(),
    eye = new THREE.Vector3();
  const midCount = mid.indices.length,
    metres = mid.metres;
  const wideCount = wide?.indices.length || 0,
    distant = wide?.metres || 0;
  let reduced = false,
    remote = false;
  m.onBeforeRender = (renderer, scene, camera) => {
    world.copy(geo.boundingSphere).applyMatrix4(m.matrixWorld);
    eye.setFromMatrixPosition(camera.matrixWorld);
    const d = world.distanceToPoint(eye);
    // Bound the error by projected pixels, with a separate dead band at
    // each cut. Zooming in can restore both levels in a single frame.
    const px = m.matrixWorld.getMaxScaleOnAxis() * camera.projectionMatrix.elements[5] * atmo.uPxH.value * 0.5;
    reduced = d > Math.max(6, (metres * px) / (reduced ? 1.45 : 1.18));
    remote = reduced && wideCount > 0 && d > Math.max(14, (distant * px) / (remote ? 1.45 : 1.18));
    if (remote) geo.setDrawRange(offset + midCount, wideCount);
    else if (reduced) geo.setDrawRange(offset, midCount);
  };
  m.onAfterRender = () => geo.setDrawRange(0, full);
}

export function buildRanges(m, extended = false) {
  const g = m.geometry;
  const full = g.index.array;
  const p = g.attributes.position;
  const scale = MeshoptSimplifier.getScale(p.array, 3);
  const source = full instanceof Uint32Array ? full : new Uint32Array(full);
  // The shadow texel footprint is 2.7 to 10.7 cm wide. Keep silhouette
  // error below 3.2 cm, even for a batch spanning an entire island.
  const [low] = MeshoptSimplifier.simplify(
    source,
    p.array,
    3,
    3 * Math.ceil(full.length * 0.057),
    0.032 / Math.max(0.01, scale),
    ['Permissive', 'Prune']
  );
  if (low.length < 3 || low.length >= full.length * 0.82) return;
  const mid = middleRange(m, source, scale);
  if (extended) {
    const extra = scenery(m, source, scale, mid);
    if (extra) return { low, ...extra };
  }
  const wide = mid && extended ? ridgeRange(m, source, scale) : null;
  return { low, mid, wide };
}

export function shadowGeometry(surface, book, record) {
  const stats = { meshes: 0, original: 0, reduced: 0, middle: [], cooked: 0 };
  if (!MeshoptSimplifier.supported) return stats;
  surface.traverse((m) => {
    const g = m.geometry;
    if (
      !m.isMesh ||
      !m.castShadow ||
      m.isInstancedMesh ||
      m.isSkinnedMesh ||
      m.name === 'cap' ||
      m.name === 'cliff' ||
      !g?.index ||
      g.index.count < 10500 ||
      g.groups.length ||
      g.drawRange.count !== Infinity ||
      m.material.transparent ||
      m.material.alphaTest ||
      m.material.isShaderMaterial ||
      m.onBeforeShadow !== THREE.Object3D.prototype.onBeforeShadow ||
      m.onAfterShadow !== THREE.Object3D.prototype.onAfterShadow
    )
      return;
    const p = g.attributes.position;
    if (!p || p.isInterleavedBufferAttribute || !(p.array instanceof Float32Array)) return;
    const full = g.index.array;
    let levels;
    if (book) {
      try {
        levels = book.read(g);
      } catch {
        /* A stale cache falls through to local generation. */
      }
      if (levels) stats.cooked++;
    }
    if (!levels) levels = buildRanges(m, !!record);
    if (!levels) return;
    record?.(m, levels);
    const { low: lo, mid, wide } = levels;
    const mesh = new THREE.BufferGeometry();
    mesh.name = g.name;
    mesh.boundingSphere = g.boundingSphere;
    mesh.boundingBox = g.boundingBox;
    for (const [name, data] of Object.entries(g.attributes)) mesh.setAttribute(name, data);
    const Index = p.count <= 65535 ? Uint16Array : full.constructor;
    const idx = new Index(full.length + lo.length + (mid?.indices.length || 0) + (wide?.indices.length || 0));
    idx.set(full);
    idx.set(lo, full.length);
    if (mid) idx.set(mid.indices, full.length + lo.length);
    if (wide) idx.set(wide.indices, full.length + lo.length + mid.indices.length);
    mesh.setIndex(new THREE.BufferAttribute(idx, 1));
    mesh.setDrawRange(0, full.length);
    m.geometry = mesh;
    // Only close over numbers. The original and simplification scratch
    // arrays can be reclaimed once the combined index has been built.
    const baseCount = full.length,
      shadowCount = lo.length;
    if (m.castShadow) {
      m.onBeforeShadow = () => mesh.setDrawRange(baseCount, shadowCount);
      m.onAfterShadow = () => mesh.setDrawRange(0, baseCount);
    }
    if (mid) {
      useMiddle(m, mid, baseCount + shadowCount, baseCount, wide);
      stats.middle.push({
        name: m.name || m.material.name,
        original: full.length / 3,
        reduced: mid.indices.length / 3,
        metres: mid.metres,
        farMetres: wide?.metres,
        wide: wide && wide.indices.length / 3,
      });
    }
    stats.meshes++;
    stats.original += full.length / 3;
    stats.reduced += lo.length / 3;
  });
  return stats;
}
