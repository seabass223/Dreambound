import * as THREE from 'three';

// Test the prototype once. The actual leaders taper and have a diamond
// section, so treating them as cylinders would leave toes in midair.
export function findForks(tree) {
  const verts = tree.foliage.attributes.position;
  const index = tree.foliage.index.array;
  const tri = new THREE.Triangle(),
    nearest = new THREE.Vector3();
  const limits = [];
  for (let i = 0; i < index.length; i += 3) {
    const y = Math.min(verts.getY(index[i]), verts.getY(index[i + 1]), verts.getY(index[i + 2]));
    if (y < 5.99) limits.push(i, y);
  }
  const clearance = (p) => {
    let best = 1;
    for (let k = 0; k < limits.length; k += 2) {
      if (limits[k + 1] > p.y + 0.11) continue;
      const i = limits[k];
      tri.setFromAttributeAndIndices(verts, index[i], index[i + 1], index[i + 2]);
      tri.closestPointToPoint(p, nearest);
      best = Math.min(best, nearest.distanceToSquared(p));
      if (best < 0.09 * 0.09) return 0;
    }
    return Math.sqrt(best);
  };
  const out = [];
  const ray = new THREE.Raycaster();
  ray.ray.direction.set(0, -1, 0);
  const mesh = new THREE.Mesh(tree.trunk);
  for (const { a, b, geo } of tree.forks) {
    const axis = b.clone().sub(a);
    const run = Math.hypot(axis.x, axis.z);
    if (run < 0.4 || a.y > 5.7 || Math.abs(axis.y) > 0.43 * run) continue;
    const x = axis.x / run,
      z = axis.z / run;
    const sign = a.z * x - a.x * z < 0 ? -1 : 1;
    const yaw = Math.atan2(-sign * z, sign * x);
    mesh.geometry = geo;
    for (const t of [0.39, 0.31, 0.46]) {
      const mid = a.clone().lerp(b, t);
      const hit = (dx) => {
        ray.ray.origin.set(mid.x + x * dx, mid.y + 0.28, mid.z + z * dx);
        return ray.intersectObject(mesh, false)[0]?.point;
      };
      const l = hit(-sign * 0.016),
        r = hit(sign * 0.016);
      if (!l || !r) continue;
      const root = l.clone().lerp(r, 0.5);
      const centre = root.clone();
      centre.y += 0.1;
      if (clearance(centre) < 0.11) continue;
      // Keep the launch side open, away from the main stem.
      centre.x -= sign * z * 0.23;
      centre.z += sign * x * 0.23;
      if (clearance(centre) < 0.09) continue;
      out.push({ root, yaw, grade: (r.y - l.y) / 0.032 });
      break;
    }
  }
  mesh.material.dispose();
  return out;
}

export function perchList(tree, matrices) {
  const forks = findForks(tree);
  const m = new THREE.Matrix4();
  const out = [];
  for (let i = 0; i < matrices.length; i += 16) {
    m.fromArray(matrices, i);
    const x = matrices[i + 12],
      z = matrices[i + 14],
      scale = matrices[i + 5];
    if (scale < Math.fround(0.65)) continue;
    const turn = Math.atan2(matrices[i + 8], matrices[i]);
    for (const f of forks) {
      const pos = f.root.clone().applyMatrix4(m);
      const bend = f.root.y * f.root.y * 0.0011;
      out.push({ pos, turn: turn + f.yaw, grade: f.grade, wind: new THREE.Vector4(x, z, bend, scale) });
    }
  }
  return out;
}
