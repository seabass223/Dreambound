import * as THREE from 'three';
import { CLOUD_DECK_Y, STACKS } from '../config.js';

// Lower bound on the occluding plateau. Only closed caps can serve as
// occluders. Any line from an eye above the ground which hits this disc
// must first pass through solid terrain. This remains true on mountains.
export function plateauShadows(stacks) {
  const caps = [];
  for (const s of Object.values(stacks)) {
    if (s.capHoles.length || s.innerHole) continue;
    const v = s.capGeo.attributes.position;
    let low = Infinity,
      r = Infinity;
    for (let j = 0; j < v.count; j++) low = Math.min(low, v.getY(j));
    // The first row of the wall is the actual polygon bordering the cap.
    for (let j = 0; j < s.segs; j++) r = Math.min(r, Math.hypot(s.wallP[j * 3], s.wallP[j * 3 + 2]));
    caps.push({ s, y: low - 0.08, r: r * Math.cos(Math.PI / s.segs) - 0.05 });
  }
  let stack, eyeX, eyeZ, radial, altitude;
  const last = new THREE.Vector3(Infinity, Infinity, Infinity);
  return {
    update(p) {
      if (last.equals(p)) return;
      last.copy(p);
      stack = null;
      for (const cap of caps) {
        const d = Math.hypot(p.x - cap.s.cx, p.z - cap.s.cz);
        if (d >= cap.r || p.y <= cap.y) continue;
        const y = cap.s.heightAt(p.x, p.z);
        if (y === null || y > p.y) continue;
        stack = cap;
        eyeX = p.x;
        eyeZ = p.z;
        radial = d;
        altitude = p.y - cap.y;
        break;
      }
    },
    hides(box, owner) {
      if (!stack || box.max.y >= stack.y) return false;
      // Project onto the plane *beneath* the whole cap from the eye.
      // Max height gives the largest t. All lower points lie on segments
      // from that footprint to the eye, both inside the same convex disc.
      const t = altitude / (altitude + stack.y - box.max.y);
      if (owner === stack.s && owner.pillarReach) {
        // The rim is a ring rather than the corners of a square. The
        // reach includes every transformed vertex of both meshes.
        return radial + (owner.pillarReach - radial) * t < stack.r;
      }
      const x = eyeX * (1 - t) - stack.s.cx,
        z = eyeZ * (1 - t) - stack.s.cz;
      const dx = Math.max(Math.abs(x + t * box.max.x), Math.abs(x + t * box.min.x));
      const dz = Math.max(Math.abs(z + t * box.max.z), Math.abs(z + t * box.min.z));
      return dx * dx + dz * dz < stack.r * stack.r;
    },
  };
}

// One indexed draw for the moving sea. Buckets of triangles can be rejected
// en masse before the expensive height field. The bounds include the largest
// possible uplift for each vertex under all five island collars. A fixed
// topology avoids cracks, retessellation and popping during telescope zoom.
export function cloudShelf() {
  const ring = [0];
  const N = 105;
  for (let i = 1; i <= N; i++) ring.push(1600 * Math.pow(i / N, 1.6));
  for (let r = 1900; r <= 14000; r *= 1.35) ring.push(r);
  const sectors = 196,
    islands = Object.values(STACKS);
  const pos = [0, 0, 0],
    upper = [];
  const peak = (x, z) => {
    let h = CLOUD_DECK_Y + 93;
    for (const s of islands) {
      const d = Math.max(0, Math.hypot(x - s.x, z - s.z) - 1.15 * s.r);
      h += 126 * Math.exp(-d / 90);
    }
    return h;
  };
  upper.push(peak(0, 0));
  for (let i = 1; i < ring.length; i++)
    for (let j = 0; j < sectors; j++) {
      const a = (j / sectors) * Math.PI * 2;
      const x = Math.cos(a) * ring[i],
        z = Math.sin(a) * ring[i];
      pos.push(x, 0, z);
      upper.push(peak(x, z));
    }
  const id = (i, j) => (i ? 1 + (i - 1) * sectors + (j % sectors) : 0);
  const blocks = [];
  const point = new THREE.Vector3();
  let total = 0;
  for (let i = 0; i < ring.length - 1; i += 12)
    for (let j = 0; j < sectors; j += 14) {
      const box = new THREE.Box3(),
        idx = [];
      const end = Math.min(i + 12, ring.length - 1);
      for (let k = i; k < end; k++)
        for (let m = j; m < j + 14; m++) {
          const a = id(k, m),
            b = id(k, m + 1),
            c = id(k + 1, m),
            d = id(k + 1, m + 1);
          if (k) idx.push(a, b, c);
          idx.push(b, d, c);
        }
      for (let k = i; k <= end; k++)
        for (let m = j; m <= j + 14; m++) {
          const q = id(k, m);
          box.expandByPoint(point.set(pos[q * 3], upper[q], pos[q * 3 + 2]));
        }
      box.min.y = CLOUD_DECK_Y;
      box.expandByScalar(1);
      blocks.push({ box, indices: new Uint16Array(idx), visible: false });
      total += idx.length;
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const index = new THREE.BufferAttribute(new Uint16Array(total), 1);
  index.setUsage(THREE.DynamicDrawUsage);
  geometry.setIndex(index);
  geometry.setDrawRange(0, 0);
  const frustum = new THREE.Frustum(),
    vp = new THREE.Matrix4();
  const update = (camera, occlusion) => {
    camera.updateMatrixWorld();
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    // Leave room for temporal jitter at every depth, out to the horizon.
    for (let i = 0; i < 16; i += 4) {
      vp.elements[i] *= 0.985;
      vp.elements[i + 1] *= 0.985;
    }
    frustum.setFromProjectionMatrix(vp);
    let changed = false;
    for (const block of blocks) {
      const visible = frustum.intersectsBox(block.box) && !occlusion?.hides(block.box);
      if (visible !== block.visible) {
        block.visible = visible;
        changed = true;
      }
    }
    if (!changed) return;
    let n = 0;
    for (const block of blocks)
      if (block.visible) {
        index.array.set(block.indices, n);
        n += block.indices.length;
      }
    geometry.setDrawRange(0, n);
    if (n) {
      index.clearUpdateRanges();
      index.addUpdateRange(0, n);
      index.needsUpdate = true;
    }
  };
  return { geometry, update };
}
