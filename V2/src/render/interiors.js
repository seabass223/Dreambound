// Three normally sorts opaque surfaces by material. Large distant meshes
// can then shade a whole wall's worth of pixels before the wall gets a
// chance to write depth. Keep the material sort within the occupied room
// and draw its solids first. Leave glass, decals and custom orders alone.
// A doorway changes only the order, never what the camera can see.
export function prioritizeRooms({ house, observatory, mine, bunker }) {
  const rooms = [house, observatory, mine, bunker].map((room) => {
    const solids = [];
    room?.root?.traverse((o) => {
      const m = o.material;
      if (
        o.isMesh &&
        m &&
        !Array.isArray(m) &&
        m.depthWrite &&
        m.depthTest &&
        !m.transparent &&
        o.renderOrder === 0
      )
        solids.push(o);
    });
    return solids;
  });

  const center = observatory?.root?.position;
  function occupied(p) {
    if (house?.inside(p)) return 0;
    // A cutaway above the slit can see both roof and interior.
    if (
      center &&
      p.y > center.y - 0.2 &&
      p.y < center.y + 9 &&
      (p.x - center.x) ** 2 + (p.z - center.z) ** 2 < 5.3 ** 2
    )
      return 1;
    if (mine?.inside(p)) return 2;
    if (bunker?.inside(p)) return 3;
    return -1;
  }

  let current = -1;
  return {
    sizes: rooms.map((o) => o.length),
    get active() {
      return current;
    },
    update(position, enabled = true) {
      const next = enabled ? occupied(position) : -1;
      if (current === next) return;
      if (current !== -1) for (const m of rooms[current]) m.renderOrder = 0;
      current = next;
      if (next !== -1) for (const m of rooms[next]) m.renderOrder = -1;
    },
  };
}
