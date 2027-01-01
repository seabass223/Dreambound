import { BufferGeometry, BufferAttribute, Vector3, Color, Matrix4 } from 'three';

// Frame of the sloped dashboard in observatory_design.py. Work in model
// space, before placement on the mountain. Positive Z runs down the panel.
const rad = Math.PI / 180;
const panel = new Matrix4()
  .makeRotationY(-35 * rad)
  .multiply(new Matrix4().makeTranslation(0, 1.7, 2.35))
  .multiply(new Matrix4().makeRotationX(28 * rad));
const local = panel.clone().invert();
const front = new Vector3().setFromMatrixColumn(panel, 1);

// The seven bulbs in the GLB stop at 18.6 mm. The steel face covering
// them comes up to 30.7 mm. Bring just those bulbs through their sockets.
// Retain their packed id, animation, colour, depth ordering and rig.
export function seatIndicators(geo) {
  const v = new Vector3(),
    p = geo.attributes.position;
  let count = 0;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(local);
    if (Math.abs(v.z + 0.12) > 0.012 || Math.abs(v.x) > 0.282 || v.y < 0.005 || v.y > 0.019) continue;
    v.fromBufferAttribute(p, i).addScaledVector(front, 0.03);
    p.setXYZ(i, v.x, v.y, v.z);
    count++;
  }
  if (count) p.needsUpdate = true;
  return count;
}

// Turn the socket lips, raised dials, handwheel bosses and the stepped hub
// of each 36-tooth gear. Profiles go from the outside in. Keep hard steps
// between bands and smooth the turning around the axis. A small chamfer
// catches a highlight without relying on a screen-space outline.
export function consoleDetails(parts, white) {
  const positions = [],
    normals = [],
    colors = [],
    uv = [],
    index = [],
    drivers = [];
  const p = new Vector3(),
    n = new Vector3(),
    radial = new Vector3();
  const axis = front.clone(),
    right = new Vector3().setFromMatrixColumn(panel, 0);
  const up = new Vector3().crossVectors(axis, right);
  const gold = new Color(0xeacc86);
  const steel = new Color(0xadbdbe);
  const rim = new Color(0x5c6267);
  const graphite = new Color(0x373c42);

  function turn(center, driver, segments, profile, tint, metallic) {
    for (let j = 1; j < profile.length; j++) {
      const [ra, za] = profile[j - 1],
        [rb, zb] = profile[j];
      const from = drivers.length;
      for (let step = 0; step <= segments; step++) {
        const phi = (step * 2 * Math.PI) / segments;
        radial.copy(right).multiplyScalar(Math.cos(phi)).addScaledVector(up, Math.sin(phi));
        n.copy(radial)
          .multiplyScalar(zb - za)
          .addScaledVector(axis, ra - rb)
          .normalize();
        for (let side = 0; side < 2; side++) {
          const r = side ? rb : ra;
          const z = side ? zb : za;
          p.copy(center).addScaledVector(radial, r).addScaledVector(axis, z);
          positions.push(p.x, p.y, p.z);
          normals.push(n.x, n.y, n.z);
          colors.push(tint.r, tint.g, tint.b, metallic);
          uv.push(step / segments, (r + z) * 8);
          drivers.push(driver);
        }
        if (step) {
          const i = from + (step - 1) * 2;
          index.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
        }
      }
    }
  }
  const seat = (x, z) => new Vector3(x, 0, z).applyMatrix4(panel);
  for (let i = 0; i < 7; i++) {
    const anchor = seat(-0.27 + 0.09 * i, -0.12);
    turn(
      anchor,
      0,
      12,
      [
        [0.022, 0.03],
        [0.021, 0.035],
        [0.018, 0.038],
        [0.015, 0.038],
      ],
      gold,
      0.82
    );
  }
  for (let i = 0; i < 4; i++) {
    const anchor = seat(-0.2 + 0.13 * i, 0.13);
    turn(
      anchor,
      0,
      12,
      [
        [0.027, 0.03],
        [0.026, 0.036],
        [0.007, 0.036],
      ],
      graphite,
      0.38
    );
    turn(
      anchor,
      0,
      6,
      [
        [0.019, 0.036],
        [0.019, 0.042],
        [0.015, 0.044],
        [0.007, 0.044],
      ],
      steel,
      0.71
    );
  }
  for (const side of [-1, 1]) {
    const anchor = seat(0.38 * side, -0.02);
    turn(
      anchor,
      0,
      36,
      [
        [0.108, 0.03],
        [0.102, 0.038],
        [0.087, 0.038],
      ],
      rim,
      0.68
    );
    turn(
      anchor,
      0,
      36,
      [
        [0.098, 0.038],
        [0.097, 0.0395],
        [0.094, 0.0395],
      ],
      gold,
      0.86
    );
    {
      const x = 0.588;
      for (const z of [-0.155, 0.135]) {
        turn(
          seat(x * side, z),
          0,
          8,
          [
            [0.011, 0.03],
            [0.01, 0.036],
            [0.003, 0.038],
          ],
          steel,
          0.7
        );
      }
    }
  }
  up.set(0, 1, 0);
  parts.forEach((part, id) => {
    if (!part || !/^(Az|Alt)(Gear2|Wheel)$/.test(part.name)) return;
    axis.copy(part.axis);
    right.crossVectors(up, axis).normalize();
    if (part.name.endsWith('Wheel')) {
      turn(
        part.pivot,
        id,
        24,
        [
          [0.043, 0.463],
          [0.041, 0.478],
          [0.033, 0.482],
          [0.022, 0.482],
        ],
        steel,
        0.72
      );
      turn(
        part.pivot,
        id,
        16,
        [
          [0.018, 0.494],
          [0.015, 0.498],
          [0.003, 0.498],
        ],
        gold,
        0.91
      );
    } else {
      // The existing four studs, tooth profile, and gear ratios are unchanged.
      turn(
        part.pivot,
        id,
        40,
        [
          [0.124, 0.347],
          [0.121, 0.351],
          [0.11, 0.351],
          [0.108, 0.347],
        ],
        gold,
        0.94
      );
      turn(
        part.pivot,
        id,
        24,
        [
          [0.042, 0.347],
          [0.039, 0.353],
          [0.022, 0.355],
        ],
        rim,
        0.74
      );
      turn(
        part.pivot,
        id,
        32,
        [
          [0.087, 0.347],
          [0.085, 0.3495],
          [0.082, 0.3495],
        ],
        steel,
        0.76
      );
    }
  });
  // The service hatch on the back sits on the cabinet's existing steel
  // wall. Form the louvres as folded, open-bottomed metal. The dark slot
  // behind each row is part of the same opaque batch as the handwheels.
  axis.set(0, 0, -1).applyAxisAngle(up, -35 * rad);
  right.crossVectors(up, axis);
  const rear = new Vector3(0, 1.27, 2.09).applyAxisAngle(up, -35 * rad);
  const at = (x, y, z) => rear.clone().addScaledVector(right, x).addScaledVector(up, y).addScaledVector(axis, z);
  const olive = new Color(0x72715a);
  const recess = new Color(0x1b1c1d);
  const edge = new Color(0x888771);
  const strip = (x, y, width, from, to, tint, metallic) => {
    const start = drivers.length;
    const [y0, z0] = from,
      [y1, z1] = to;
    n.copy(axis)
      .multiplyScalar(y1 - y0)
      .addScaledVector(up, z0 - z1)
      .normalize();
    for (const [v, z] of [from, to])
      for (const sign of [-1, 1]) {
        const w = x + width * 0.5 * sign;
        p.copy(at(w, y + v, z));
        positions.push(p.x, p.y, p.z);
        normals.push(n.x, n.y, n.z);
        colors.push(tint.r, tint.g, tint.b, metallic);
        uv.push((0.65 + w) * 2, (y + v + z) * 3);
        drivers.push(0);
      }
    index.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
  };
  const plate = (x, y, w, h, z, color, m = 0.44) => strip(x, y, w, [-h * 0.5, z], [h * 0.5, z], color, m);
  plate(0, 0, 1.235, 0.591, 0.0015, graphite);
  plate(0, 0, 1.215, 0.564, 0.004, olive);
  strip(0, 0, 1.215, [0.282, 0.004], [0.2875, 0.0015], edge, 0.65);
  for (const side of [-1, 1]) {
    const x = side * 0.299;
    plate(x, 0.015, 0.466, 0.395, 0.006, rim);
    plate(x, 0.015, 0.445, 0.37, 0.008, recess);
    for (let i = 0; i < 8; i++) {
      const y = i * 0.045 - 0.147;
      strip(x, y, 0.429, [0.005, 0.029], [0.013, 0.029], graphite, 0.52);
      strip(x, y, 0.429, [0.013, 0.029], [0.036, 0.014], olive, 0.54);
      strip(x, y, 0.429, [0.036, 0.014], [0.039, 0.006], edge, 0.65);
    }
    for (const row of [-1, 1])
      for (const col of [0, 0.565 * side]) {
        if (!col && side === -1) continue;
        const stud = at(col, 0.25 * row, 0.004);
        turn(
          stud,
          0,
          12,
          [
            [0.019, 0.0],
            [0.018, 0.003],
            [0.01, 0.003],
          ],
          graphite,
          0.49
        );
        turn(
          stud,
          0,
          6,
          [
            [0.013, 0.003],
            [0.013, 0.009],
            [0.011, 0.011],
            [0.001, 0.011],
          ],
          gold,
          0.83
        );
      }
  }

  const g = new BufferGeometry();
  const attr = (key, data, size) => g.setAttribute(key, new BufferAttribute(new Float32Array(data), size));
  attr('position', positions, 3);
  attr('normal', normals, 3);
  attr('uv', uv, 2);
  attr('aPart', drivers, 1);
  const ao = new Float32Array(drivers.length * 2);
  for (let i = 0; i < drivers.length; ++i) ao.set(white, i * 2);
  g.setAttribute('uv1', new BufferAttribute(ao, 2));
  g.setAttribute(
    'color',
    new BufferAttribute(
      Uint16Array.from(colors, (v) => Math.round(65535 * v)),
      4,
      true
    )
  );
  g.setIndex(index);
  return g;
}
