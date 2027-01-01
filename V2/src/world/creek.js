import { Vector2, Vector4 } from 'three';

// Keep the channel's original bed, width samples and flow times. At a few
// bends the soft bank is still submerged where a strip used to end.
// Extend each side independently into real, dry land. A wider stencil
// through sharp bends keeps adjacent rows from folding over one another.
export function fitChannel(points, widths, depthAt) {
  const last = points.length - 1;
  const rows = points.map((p, i) => {
    const a = points[Math.max(0, i - 1)],
      b = points[Math.min(last, i + 1)];
    const prev = points[Math.max(0, i - 3)],
      next = points[Math.min(last, i + 3)];
    const dir = new Vector2(b.x - a.x, b.z - a.z).normalize();
    const broad = new Vector2(next.x - prev.x, next.z - prev.z).normalize();
    dir.lerp(broad, 0.7).normalize();
    const nx = -dir.y,
      nz = dir.x;
    const side = (sign) => {
      const half = widths[i] * 0.5;
      let w = half;
      while (w < half + 0.92 && depthAt(p.x + sign * w * nx, p.z + sign * w * nz, p.y) > -0.035) w += 0.08;
      return w;
    };
    return { nx, nz, left: side(-1), right: side(1) };
  });
  return rows.map(({ nx, nz, left, right }, i) => {
    const a = rows[Math.max(i - 1, 0)],
      b = rows[Math.min(i + 1, last)];
    const limit = (extent, before, after) => Math.max(extent, before - 0.11, after - 0.11);
    return { nx, nz, left: limit(left, a.left, b.left), right: limit(right, a.right, b.right) };
  });
}

// A field baked once into the creek vertices, in the tangent frame of
// the flow. X bends the current around a stone, Y raises its upstream
// pressure wave, Z describes two lines of turbulent water in its lee.
export function addStoneWakes(geo, stones) {
  const { position: p, aWake: w, aDepth: depth } = geo.attributes;
  const across = geo.userData.columns;
  for (let i = 0; i < p.count; i++) {
    if (depth.getX(i) < -0.04) continue;
    const j = across * Math.floor(i / across),
      k = j + across - 1;
    let nx = p.getX(k) - p.getX(j),
      nz = p.getZ(k) - p.getZ(j);
    const inv = 1 / (Math.hypot(nx, nz) || 1);
    nx *= inv;
    nz *= inv;
    const x = p.getX(i),
      z = p.getZ(i);
    let bank = 0,
      head = 0,
      wake = 0;
    for (const rock of stones) {
      const dx = x - rock.x,
        dz = z - rock.z;
      if (dx * dx + dz * dz > 9) continue;
      const clearance = rock.y + rock.r * 0.71 - p.getY(i);
      if (clearance <= 0) continue;
      const r = rock.r;
      const u = (dx * nz - dz * nx) / r,
        v = (dx * nx + dz * nz) / r;
      if (u < -3.6 || u > 8 || Math.abs(v) > 4) continue;
      const strength = Math.min(1, clearance / 0.104);
      const ring = Math.hypot(u * 0.92, v) - 1.05;
      const crest = Math.exp(-ring * ring * 2.7) * strength;
      bank += Math.tanh(v * 2) * crest;
      head = Math.max(head, crest * Math.min(1, Math.max(0, 0.47 - 0.52 * u)));
      if (u > 0) {
        const a = Math.abs(v) - 0.79 - 0.245 * u;
        wake = Math.max(wake, Math.exp(-a * a * 2.6 - 0.32 * u) * strength);
      }
    }
    w.setXYZ(i, Math.max(-1, Math.min(1, bank)), head, wake);
  }
  w.needsUpdate = true;
}

// Test a footfall against the water actually drawn. The banks slope and
// the last few rows drop towards the waterfall. Neither a distance from
// the path nor one global water level can distinguish gravel from water.
export function creekContacts(geometry) {
  const { position: p, aDepth: depth } = geometry.attributes;
  const cols = geometry.userData.columns,
    index = geometry.index.array;
  const boxes = [];
  const streams = [];
  for (let i = 0; i < p.count - cols; i += cols) {
    let x0 = Infinity,
      x1 = -Infinity,
      z0 = Infinity,
      z1 = -Infinity;
    for (let j = i; j < i + 2 * cols; j++) {
      const x = p.getX(j),
        z = p.getZ(j);
      x0 = Math.min(x, x0);
      x1 = Math.max(x, x1);
      z0 = Math.min(z, z0);
      z1 = Math.max(z, z1);
    }
    const at = (i / cols) * (cols - 1) * 6;
    boxes.push({ x0, x1, z0, z1, at, end: at + (cols - 1) * 6 });
    const center = i + Math.floor(cols * 0.5);
    streams.push(
      new Vector2(p.getX(center + cols) - p.getX(center), p.getZ(center + cols) - p.getZ(center)).normalize()
    );
  }
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  let flow;
  function immersed(x, y, z) {
    if (x < min.x || x > max.x || z < min.z || z > max.z || y < min.y - 0.88 || y > max.y) return 0;
    for (let r = 0; r < boxes.length; r++) {
      const { x0, x1, z0, z1, at, end } = boxes[r];
      if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      for (let k = at; k < end; k += 3) {
        const ia = index[k],
          ib = index[k + 1],
          ic = index[k + 2];
        const ax = p.getX(ia),
          az = p.getZ(ia),
          bx = p.getX(ib) - ax,
          bz = p.getZ(ib) - az,
          cx = p.getX(ic) - ax,
          cz = p.getZ(ic) - az;
        const det = bx * cz - bz * cx;
        if (Math.abs(det) < 1e-8) continue;
        const b = ((x - ax) * cz - (z - az) * cx) / det;
        if (b < -0.0001) continue;
        const c = (bx * (z - az) - bz * (x - ax)) / det,
          a = 1 - b - c;
        if (c < -0.0001 || a < -0.0001) continue;
        const actual = a * p.getY(ia) + b * p.getY(ib) + c * p.getY(ic) - y;
        if (actual > 0.8 || actual < 0.023) return 0;
        const bed = a * depth.getX(ia) + b * depth.getX(ib) + c * depth.getX(ic);
        flow = streams[r];
        return bed > 0.012 ? actual : 0;
      }
    }
    return 0;
  }

  // One shared material, no new render targets or splash sprites. The
  // uniform branch is dormant once the last wave dies. Four slots cover
  // the normal walking and running cadence even with overlapping rings.
  const hits = Array.from({ length: 4 }, () => new Vector4(0, 0, -1, 0));
  const drifts = Array.from({ length: 4 }, () => new Vector2());
  const expires = { value: -1 };
  let next = 0,
    side = -1;
  function step(p, yaw, run, time, velocity) {
    // Alternate for every grounded stride, including gravel on the
    // other side of the bank. A dry step must not leave one foot stuck.
    const offset = side * 0.12;
    side = -side;
    const x = p.x + Math.cos(yaw) * offset,
      z = p.z - Math.sin(yaw) * offset;
    const d = immersed(x, p.y, z);
    if (!d) return false;
    return wave(x, p.y + d, z, time, (0.28 + Math.min(d * 3, 0.72)) * (run ? 1.24 : 1), velocity);
  }
  function dive(p, bottom, time, velocity) {
    const d = immersed(p.x, bottom, p.z);
    if (!d) return false;
    return wave(p.x, bottom + d, p.z, time, 0.37, velocity, true);
  }
  function wave(x, y, z, time, strength, velocity, small = false) {
    hits[next].set(x, z, time, strength);
    drifts[next].copy(flow).multiplyScalar(0.31);
    const k = next;
    next = (next + 1) % hits.length;
    expires.value = time + 0.96;
    contacts.kick?.impact(x, y, z, time, hits[k].w, velocity, drifts[k], small);
    return true;
  }
  const contacts = { step, dive, immersed, hits, drifts, expires, kick: null };
  return contacts;
}
