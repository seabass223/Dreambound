import { Rng, noise2 } from '../core/rng.js';

// Young grass along the upper edge of the shingle. Follow the water
// in short sections and leave gaps between successive rush beds. Keep
// the playable shoreline, the clue stones and every leap into the creek
// clear. This independent seed doesn't move the original flowers.
export function bankGrass(ctx, stack, { stream, bedAt, start, onRock, path, targets, sites }) {
  const rng = new Rng(31726);
  const q = {},
    grasses = ctx.meadow.banks;
  const shade = (stack.driftShade ??= []);
  for (const side of [-1, 1]) {
    for (let t = start + 1; t < stream.total - 5; t += rng.float(0.21, 0.46)) {
      const p = stream.pointAt(t),
        k = side / (Math.hypot(p.dx, p.dz) || 1);
      const nx = -p.dz * k,
        nz = p.dx * k,
        water = bedAt(t) + 0.34;
      const stand = noise2(t * 0.29, side, 419) * 0.6 + noise2(t * 0.09, side, 1234) * 0.47;
      if (stand < -0.42) continue;
      let offset = 1.06;
      while (offset < 3.58 && (stack.heightAt(p.x + nx * offset, p.z + nz * offset) ?? Infinity) < water + 0.076)
        offset += 0.18;
      if (offset >= 3.58) continue;
      const count = 2 + Math.round(4.7 * Math.max(0, stand + 0.09));
      for (let i = 0; i < count; i++) {
        const off = offset + rng.float(-0.02, 1.43 + stand * 0.91),
          drift = rng.float(-0.23, 0.23);
        const x = p.x + nx * off - nz * drift,
          z = p.z + nz * off + nx * drift;
        const y = stack.heightAt(x, z);
        if (y === null || y < water + 0.097 || y > water + 0.95 || onRock(x, z)) continue;
        path.closest(x, z, q);
        if (q.d < 1.48 || targets.some((v) => Math.hypot(v.x - x, v.z - z) < 3.5)) continue;
        const scale = rng.float(0.39, 0.89) * (0.95 + stand * 0.53);
        if (
          sites.some((s) => {
            const a = x - s.shelf.x,
              b = z - s.shelf.z;
            const front = Math.max(0, Math.min(s.distance, a * s.nx + b * s.nz));
            return Math.hypot(a - s.nx * front, b - s.nz * front) < 0.33 + 0.94 * scale;
          })
        )
          continue;
        if (stack.normalAt(x, z).y < 0.84) continue;
        grasses.push(x, y, z, scale);
        if (i === 0) shade.push({ x, y, z, scale: scale * 0.81 });
      }
    }
  }
}
