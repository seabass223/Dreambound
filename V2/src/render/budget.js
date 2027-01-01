// Work in seconds and fractions of the pixel ceiling. A 4K monitor can
// start below 1x DPR, while a phone may start at 1.6x. Both need room to
// shed GPU work, and the response should not take longer at lower FPS.
// Use the same reduced pass set at the first full resolution cut
// and whenever the player selects the lighter starting profile.
export const PRIORITY_SCALE = 0.8;

export function pixelFloor(mobile, ceiling, priority) {
  return Math.min(mobile ? 0.8 : 0.68, ceiling * (priority ? 0.75 : 0.66));
}

export function frameBudget(mobile, apply, priority = false) {
  let elapsed = 0,
    total = 0,
    bad = 0,
    stalled = 0,
    clean = 0,
    cooldown = 1;
  return (dt, scale, ceiling) => {
    // Display intervals are independent of the 50 ms collision step.
    // Bound a single hitch, but react within a second of sustained stalls.
    dt = Math.min(0.125, dt);
    if (cooldown > 0) {
      cooldown -= dt;
      return;
    }
    elapsed += dt;
    total++;
    if (dt > 0.0208) bad++;
    stalled = dt > 0.05 ? stalled + dt : 0;
    if (stalled < 1 && (elapsed < 1 || total < 20)) return;

    const slow = stalled >= 1 ? 1 : bad / total;
    clean = slow < 0.05 ? clean + elapsed : 0;
    // Keep enough pixels for fine lettering. At 4K the 2.6 MP cap has
    // a roughly 1.1 MP floor. Lower-DPI displays retain a similar ratio.
    const floor = pixelFloor(mobile, ceiling, priority);
    let next = scale;
    if (slow > 0.25) next = Math.max(floor, scale - ceiling * (slow > 0.7 ? 0.2 : 0.1));
    else if (clean >= (mobile ? 14 : 9)) next = Math.min(ceiling, scale + ceiling * 0.075);
    elapsed = total = bad = stalled = 0;
    if (Math.abs(next - scale) > 0.001) {
      apply(next);
      clean = 0;
      cooldown = 1.5;
    }
  };
}

// Only extend effective distance for non-interactive leaves and clumps.
// The first two cuts save roughly a third and a half of the tuft area.
// Keep the island silhouettes, puzzle meshes and shadow footprint intact.
export function fieldBudget(scale, ceiling) {
  return Math.min(1.64, 1 + Math.max(0, 1 - scale / ceiling) * 1.9);
}
