// A cliff's decorative relief can rise by more than a capsule radius over
// a short drop. A capsule touching a projecting joint then gets a spurious
// upward impulse, which looks like a landing. As soon as the player is off
// the cap, maintain horizontal clearance until the fall sequence takes over.
// Actual ladders, authored ledges, stairs and cave floors remain collidable.
export function keepClear(feet, radius, height, walls, dt) {
  for (const st of walls) {
    const x = feet.x - st.cx,
      z = feet.z - st.cz;
    const d = Math.hypot(x, z);
    if (d < st.r * 0.72 || d > st.r * 1.26 + 7 || feet.y > st.top + 5) continue;
    const a = Math.atan2(z, x);
    const r = st.edgeR(a);
    if (d < r + 0.085 || d > r + 6) continue;
    // Don't push a player out of a doorway cut into a wall. The solid
    // portions to either side of the opening still get their clearance.
    if (st.openings.length) {
      // Protection arcs cover long stretches of the access road. Only
      // the actual cut-out (plus the capsule margin) admits a player.
      const j = (a * st.segs) / (2 * Math.PI);
      const margin = (radius * st.segs) / (2 * Math.PI * d);
      if (
        st.openings.some(
          (o) => (j - o.j0 + margin + 2 * st.segs) % st.segs < ((o.j1 - o.j0 + st.segs) % st.segs) + 2 * margin
        )
      )
        continue;
    }
    const low = st.wallRadius(a, feet.y);
    if (low === null) continue;
    const atEye = st.wallRadius(a, feet.y + height);
    const mid = st.wallRadius(a, feet.y + radius);
    const limit = Math.max(low + radius + 0.09, (mid ?? 0) + radius + 0.075, (atEye ?? 0) + 0.5);
    if (d < limit) {
      // Ease out over the first rounded lip. Once the foot is fully
      // below that lip the wall can flare out more quickly than gravity.
      const step = mid === null ? Math.min(limit - d, 1.9 * dt) : limit - d;
      feet.x += (x * step) / d;
      feet.z += (z * step) / d;
    }
  }
}

// The short downhill step ray can intersect the beveled upper wall. Floor
// contacts on independently modeled platforms and stairs must still work.
export function cliffHit(point, walls) {
  for (const st of walls) {
    const x = point.x - st.cx,
      z = point.z - st.cz;
    const d = Math.hypot(x, z);
    if (d < st.r * 0.72 || d > st.r * 1.26 + 7) continue;
    const a = Math.atan2(z, x);
    if (d < st.edgeR(a) - 0.035) continue;
    const r = st.wallRadius(a, point.y);
    if (r !== null && Math.abs(r - d) < 0.01) return true;
  }
  return false;
}
