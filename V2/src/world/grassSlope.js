// Tilt the root plane onto the ground but leave the Y axis vertical.
// Blades grow up even on a sloping bank. The instance matrix carries
// the fit, with no extra attribute, texture or work during movement.
export function rootGrass(matrices, stacks, geometry) {
  let stack;
  const roots = geometry.attributes.position;
  for (let i = 0; i < matrices.length; i += 16) {
    const x = matrices[i + 12],
      z = matrices[i + 14];
    const width = Math.hypot(matrices[i], matrices[i + 2]);
    if (width < 0.02) continue;
    if (!stack || Math.abs(x - stack.cx) > stack.r * 1.2 || Math.abs(z - stack.cz) > stack.r * 1.2) {
      stack = stacks.find((s) => Math.hypot(s.cx - x, s.cz - z) < s.r * 1.2);
      if (!stack) continue;
    }
    const y = matrices[i + 13] + 0.03;
    const xx = matrices[i],
      xz = matrices[i + 2],
      zx = matrices[i + 8],
      zz = matrices[i + 10];
    // At a switchback two triangles can be radically different in
    // grade, even left and right of a single tuft. Try a wide tuft,
    // then pull the tips in if it has to be buried too far.
    // The tuft fits a unit disc. Allow the tips to brush the timber,
    // then fit every root of that smaller disc to the bank as usual.
    let size = stack.grassRadius ? Math.min(1, Math.max(.15, stack.grassRadius(x, z) + .10) / width) : 1;
    for (let pass = 0; pass < 4; pass++) {
      const step = 0.49 * width * size;
      const a = stack.heightAt(x - step, z) ?? y,
        b = stack.heightAt(x + step, z) ?? y,
        c = stack.heightAt(x, z - step) ?? y,
        d = stack.heightAt(x, z + step) ?? y;
      const s = size / Math.max(2 * step, Math.hypot(b - a, d - c) / 1.45);
      const dx = (b - a) * s,
        dz = (d - c) * s;
      const riseX = xx * dx + xz * dz,
        riseZ = zx * dx + zz * dz;
      let offset = 0;
      for (let j = 0; j < roots.count; j += 2) {
        const u = roots.getX(j),
          v = roots.getZ(j);
        const ground = stack.heightAt(x + (xx * u + zx * v) * size, z + (xz * u + zz * v) * size);
        if (ground === null) continue;
        const above = matrices[i + 13] + roots.getY(j) * matrices[i + 5] + riseX * u + riseZ * v - ground;
        offset = Math.max(offset, above + 0.014);
      }
      if (pass === 3 || offset < 0.039 * Math.max(1, matrices[i + 5])) {
        matrices[i] = xx * size;
        matrices[i + 2] = xz * size;
        matrices[i + 8] = zx * size;
        matrices[i + 10] = zz * size;
        matrices[i + 1] = riseX;
        matrices[i + 9] = riseZ;
        matrices[i + 13] -= offset;
        break;
      }
      size *= 0.685;
    }
  }
}
