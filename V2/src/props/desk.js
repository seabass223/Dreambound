// Physical stationary details in the original observatory's local frame.
// Locations and key pitch from tools/blender/observatory_design.py.
// These are parts of the room's original three opaque batches, so the
// window, shadow, level and lift tests see them as part of the room.
import * as T from 'three';
const pi = Math.PI;
const translate = (x, y, z) => new T.Matrix4().makeTranslation(x, y, z);
const rx = (a) => new T.Matrix4().makeRotationX(a),
  ry = (a) => new T.Matrix4().makeRotationY(a),
  rz = (a) => new T.Matrix4().makeRotationZ(a);
function frame(a, d = 4.38) {
  return ry((-a * pi) / 180).multiply(translate(0, 0.28, -d));
}
const v3 = (...a) => new T.Vector3(...a);
const v = v3();
function layer(white, ink = false) {
  const positions = [],
    normals = [],
    uv = [],
    colors = [],
    ao = [],
    ix = [];
  const add = (geo, base, tint, gloss, sub = null) => {
    const g = geo.applyMatrix4(base);
    const off = positions.length / 3;
    const { position: p, normal: n, uv: tc } = g.attributes;
    const c = new T.Color(tint);
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
      normals.push(n.getX(i), n.getY(i), n.getZ(i));
      const x = tc?.getX(i) ?? 0,
        y = tc?.getY(i) ?? 0;
      if (sub) uv.push(2 + (sub[0] + sub[2] * x) / 1536, (sub[1] + sub[3] * (1 - y)) / 1024);
      else uv.push(x * 0.24, y * 0.32);
      const k = ink ? 1 : 0.67 + 0.31 * Math.max(0, n.getY(i)) + 0.085 * Math.abs(n.getX(i));
      colors.push(c.r * k, c.g * k, c.b * k, gloss);
      ao.push(white[0], white[1]);
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) ix.push(off + geo.index.getX(i));
    else for (let i = 0; i < p.count; i++) ix.push(off + i);
    geo.dispose();
  };
  return {
    box(base, x, y, z, w, h, d, tint, gloss = 0.6) {
      add(new T.BoxGeometry(w, h, d), base.clone().multiply(translate(x, y, z)), tint, gloss);
    },
    point(base, top, bottom, height, tint) {
      add(new T.CylinderGeometry(top, bottom, height, 8), base, tint, 0.56);
    },
    disk(base, r, d, tint, gloss = 0.44, n = 20) {
      add(new T.CylinderGeometry(r, r, d, n), base, tint, gloss);
    },
    ring(base, r, w, tint, gloss = 0.84, n = 22) {
      add(new T.TorusGeometry(r, w, 5, n), base, tint, gloss);
    },
    cord(base, points, r, n, tint, gloss = 0.72, s = 6) {
      const line = new T.CatmullRomCurve3(points.map((p) => v3(...p)));
      add(new T.TubeGeometry(line, n, r, s), base, tint, gloss);
    },
    decal(base, w, h, sub) {
      add(new T.PlaneGeometry(w, h), base, 0xffffff, 1, sub);
    },
    finish() {
      const g = new T.BufferGeometry();
      for (const [name, a, n] of [
        ['position', positions, 3],
        ['normal', normals, 3],
        ['uv', uv, 2],
        ['aPart', new Float32Array(positions.length / 3), 1],
      ])
        g.setAttribute(name, new T.Float32BufferAttribute(a, n));
      if (!ink) g.setAttribute('uv1', new T.Float32BufferAttribute(ao, 2));
      g.setAttribute(
        'color',
        new T.Uint16BufferAttribute(
          colors.map((x) => Math.round(65535 * x)),
          4,
          true
        )
      );
      g.setIndex(ix);
      return g;
    },
  };
}
const dark = 0x302925,
  putty = 0xddcfa9,
  beige = 0xf1e2cb,
  brass = 0xe9ba72,
  wood = 0x6d3929;
export function deskKit(white) {
  const print = layer(white, true),
    paint = layer(white),
    metal = layer(white);
  // The existing lamps are retained. Chrome surrounds and small vents
  // are placed behind the face so neither the readout nor the pan path
  // can be obscured by a new part.
  const keys = [],
    panels = [];
  for (const [i, angle] of [108, 124, 140].entries()) {
    const local = frame(angle);
    const monitor = local
      .clone()
      .multiply(translate([0.05, -0.25, 0.3][i], 1.08, -0.2))
      .multiply(ry([0, 0.12, -0.12][i]));
    panels.push(monitor);
    const key = local
      .clone()
      .multiply(translate([0.05, -0.2, 0.25][i], 0.765, 0.16))
      .multiply(ry([0, 0.1, -0.08][i]))
      .multiply(rx(0.08));
    keys.push(key);
    print.decal(monitor.clone().multiply(translate(-0.049, -0.166, 0.1706)), 0.125, 0.029, [
      12 + i * 245,
      958,
      228,
      52,
    ]);
    for (let j = 0; j < 3; j++) {
      const x = 0.46 * 0.32 - 0.03 * j;
      metal.ring(monitor.clone().multiply(translate(x, -0.168, 0.171)), 0.0123, 0.0017, brass, 0.81, 12);
      paint.box(monitor, x, -0.165, 0.1806, 0.002, 0.009, 0.0015, beige);
    }
    metal.ring(monitor.clone().multiply(translate(-0.1748, -0.168, 0.171)), 0.0094, 0.0019, brass, 0.76, 12);
    for (let j = -8; j <= 8; j++) paint.box(monitor, j * 0.019, 0.2004, -0.073, 0.004, 0.001, 0.074, dark, 0.84);
    for (const s of [-1, 1]) {
      for (let j = -4; j <= 4; j++)
        paint.box(monitor, s * 0.2303, j * 0.023, -0.052, 0.001, 0.007, 0.132, dark, 0.85);
    }
    for (let j = 0; j < 4; j++)
      for (let k = 0; k < 12; k++) {
        const top = translate(-0.2 + k * 0.0365, 0.03255, -0.06 + j * 0.038);
        const row = j * 3 + Math.floor(k / 4);
        print.decal(
          key
            .clone()
            .multiply(top)
            .multiply(rx(-pi / 2)),
          0.022,
          0.022,
          [1295 + (k % 4) * 60, 7 + row * 60, 56, 56]
        );
      }
    // Curved keyboard leads, with short strain relief at each socket.
    const plug = key.clone().multiply(translate(0.022, 0.002, -0.1));
    const socket = v3().applyMatrix4(plug).applyMatrix4(local.clone().invert());
    const x = socket.x;
    paint.cord(
      local,
      [
        [x + 0.055, 0.816, -0.061],
        [x + 0.06, 0.813, -0.02],
        [x + 0.048, 0.797, 0.014],
        [x + 0.016, 0.789, 0.024],
        [x, 0.786, 0.036],
        [x, socket.y, socket.z + 0.009],
      ],
      0.0047,
      11,
      0x252429,
      0.65,
      5
    );
    paint.disk(plug.clone().multiply(rx(pi / 2)), 0.0074, 0.023, 0x433c32, 0.77, 8);
  }
  // Same lunar maria and rayed craters as the eyepiece. Hang the print
  // and film strip left of the ceiling light conduit on the cylindrical
  // wall. Layered rails keep their bevels even in grazing light.
  const chart = frame(96, 5.092).multiply(translate(0, 1.76, 0));
  const phase = frame(105.35, 5.119)
    .multiply(translate(0, 1.775, 0))
    .multiply(rz(-0.024));
  for (const [base, w, h, sheet] of [
    [chart, 1.009, 1.258, [2, 2, 749, 937]],
    [phase, 0.276, 1.09, [771, 2, 241, 950]],
  ]) {
    paint.box(base, 0, 0, -0.013, w + 0.06, h + 0.06, 0.031, 0x291e1a);
    print.decal(base.clone().multiply(translate(0, 0, 0.0035)), w, h, sheet);
    for (const s of [-1, 1]) {
      paint.box(base, s * (w * 0.5 + 0.012), 0, 0.012, 0.028, h + 0.05, 0.028, wood);
      paint.box(base, 0, s * (h * 0.5 + 0.012), 0.012, w, 0.028, 0.028, wood);
      metal.box(base, s * w * 0.5, 0, 0.014, 0.004, h, 0.006, brass);
      metal.box(base, 0, s * h * 0.5, 0.014, w, 0.004, 0.006, brass);
    }
  }
  // Off-white mug, amber enamel band and an inset ellipse of dark coffee.
  const cup = frame(108).multiply(translate(-0.42, 0.76, 0.12));
  paint.cord(
    cup,
    [
      [-0.037, 0.082, 0],
      [-0.071, 0.085, 0],
      [-0.08, 0.055, 0],
      [-0.064, 0.028, 0],
      [-0.033, 0.019, 0],
    ],
    0.0067,
    14,
    beige,
    0.23,
    7
  );
  paint.ring(
    cup
      .clone()
      .multiply(translate(0, 0.08, 0))
      .multiply(rx(-pi / 2)),
    0.041,
    0.0018,
    0xb74425,
    0.32,
    30
  );
  paint.disk(cup.clone().multiply(translate(0, 0.079, 0)), 0.0374, 0.0015, 0x441d0f, 0.147, 32);
  paint.ring(
    cup
      .clone()
      .multiply(translate(0, 0.0803, 0))
      .multiply(rx(-pi / 2)),
    0.0366,
    0.00094,
    0x9a5634,
    0.19,
    32
  );
  // Concentric dial, recessed holes, cradle and a helical cord on the
  // orange handset at the far end of the bank.
  const phone = frame(140).multiply(translate(-0.4, 0.84, 0.1));
  const dial = phone.clone().multiply(translate(0, 0.005, 0.036));
  metal.disk(dial, 0.055, 0.009, 0x3d3931, 0.38, 32);
  metal.ring(
    dial
      .clone()
      .multiply(translate(0, 0.004, 0))
      .multiply(rx(-pi / 2)),
    0.054,
    0.0024,
    brass,
    0.87,
    32
  );
  paint.disk(dial.clone().multiply(translate(0, 0.005, 0)), 0.052, 0.003, putty, 0.3, 32);
  print.decal(
    dial
      .clone()
      .multiply(translate(0, 0.007, 0))
      .multiply(rx(-pi / 2)),
    0.075,
    0.075,
    [1291, 873, 238, 142]
  );
  metal.disk(dial.clone().multiply(translate(0, 0.008, 0)), 0.017, 0.003, brass, 0.7, 24);
  paint.disk(dial.clone().multiply(translate(0, 0.01, 0)), 0.014, 0.002, 0xc5472a, 0.34, 24);
  for (let i = 0; i < 10; i++) {
    const a = 0.44 + (pi * 1.6 * i) / 9;
    const f = dial.clone().multiply(translate(0.0448 * Math.cos(a), 0.007, -0.0448 * Math.sin(a)));
    paint.disk(f, 0.006, 0.002, dark, 0.7, 10);
  }
  for (const side of [-1, 1]) {
    paint.disk(phone.clone().multiply(translate(side * 0.078, 0.021, 0)), 0.026, 0.031, 0xd76230, 0.38, 18);
    paint.disk(phone.clone().multiply(translate(side * 0.078, 0.007, 0)), 0.0267, 0.007, 0x572d24, 0.49, 18);
  }
  const cord = [
    [-0.093, 0.02, -0.013],
    [-0.137, -0.005, -0.023],
    [-0.161, -0.062, -0.015],
  ];
  for (let i = 0; i <= 80; i++) {
    const theta = (pi * 20 * i) / 80;
    cord.push([
      -0.16 + 0.045 * Math.sin((i * pi) / 80) + 0.0064 * Math.cos(theta),
      -0.07 + 0.0064 * Math.sin(theta),
      (0.117 * i) / 80,
    ]);
  }
  cord.push([-0.142, -0.051, 0.125], [-0.101, -0.027, 0.062], [-0.09, -0.026, 0.048]);
  paint.cord(phone, cord, 0.0027, 144, 0x2a2021, 0.43, 4);
  // Octagonal graphite pencils with capped erasers, away from the keys.
  for (const [a, x, z, turn] of [
    [108, -0.289, 0.25, -0.33],
    [108, -0.267, 0.264, -0.42],
    [124, 0.307, 0.18, 0.36],
    [140, -0.144, 0.285, -1.03],
  ]) {
    const pencil = frame(a)
      .multiply(translate(x, 0.7642, z))
      .multiply(ry(turn))
      .multiply(rx(pi / 2));
    paint.disk(pencil, 0.004, 0.162, 0xd17628, 0.66, 8);
    paint.point(pencil.clone().multiply(translate(0, 0.087, 0)), 0.001, 0.004, 0.012, 0xd4bb86);
    paint.point(pencil.clone().multiply(translate(0, 0.095, 0)), 0.0002, 0.0014, 0.005, 0x353330);
    metal.disk(pencil.clone().multiply(translate(0, -0.07, 0)), 0.0042, 0.01, brass, 0.7, 8);
    paint.disk(pencil.clone().multiply(translate(0, -0.082, 0)), 0.0037, 0.011, 0xaf594a, 0.88, 8);
  }
  return { paint: paint.finish(), metal: metal.finish(), print: print.finish(), keys, panels, chart, phase };
}

// Retain the authored wall chart, scales and analog meter UVs. The three
// identical sheets now carry three different plates in the same draw.
export function applyLogbook(geos) {
  const anchor = [108, 124, 140].map((a) => frame(a).invert());
  let count = 0;
  for (const geo of geos) {
    const { uv, position } = geo.attributes;
    for (let j = 0; j < position.count; j++)
      for (let k = 0; k < 3; k++) {
        v.fromBufferAttribute(position, j).applyMatrix4(anchor[k]);
        if (Math.abs(v.y - (0.762 + k * 0.002)) < 0.0004 && Math.abs(v.x) < 0.62 && Math.abs(v.z) < 0.32) {
          const x = (uv.getX(j) - 0.64) / 0.36,
            y = (uv.getY(j) - 0.6) / 0.4;
          if (x < -0.001 || y < -0.001 || x > 1.001 || y > 1.001) continue;
          uv.setXY(j, 2 + (1036 + 232 * x) / 1536, (8 + k * 307 + 288 * y) / 1024);
          count++;
          break;
        }
      }
  }
  return count;
}
export function stock(sh, sheet) {
  sh.uniforms.uPlates = { value: sheet };
  sh.fragmentShader =
    'uniform sampler2D uPlates;\n' +
    sh.fragmentShader.replace(
      '#include <map_fragment>',
      `
   #ifdef USE_MAP
     vec4 oldPrint=texture2D(map,vMapUv);
     vec4 stock=texture2D(uPlates,vMapUv-vec2(2.,0.));
     diffuseColor*=mix(oldPrint,stock,step(1.5,vMapUv.x));
   #endif
 `
    );
}
// Recut the six ends of the three original laminate boards and the
// walnut band against their actual joint planes. Only horizontal faces
// along the top and sidewalls of the boards are changed. The colliders,
// electronics, cabinet pedestals and the original lighting UVs stay put.
export function mitres(g, wood = false) {
  const { position: p } = g.attributes;
  const half = wood ? 0.64 : 0.63,
    a = wood ? 0.37 : -0.38,
    b = wood ? 0.4 : 0.38;
  const bottom = wood ? 0.71 : 0.72,
    top = 0.76;
  const clip = Math.tan((8 * pi) / 180);
  let count = 0;
  for (let i = 0; i < 3; ++i) {
    const local = frame(108 + 16 * i),
      back = local.clone().invert();
    for (let j = 0; j < p.count; j++) {
      v.fromBufferAttribute(p, j).applyMatrix4(back);
      const close = (x, y) => Math.abs(x - y) < 0.00012;
      if (
        !close(Math.abs(v.x), half) ||
        !(close(v.z, a) || close(v.z, b)) ||
        !(close(v.y, bottom) || close(v.y, top))
      )
        continue;
      if (!wood && v.z > 0) v.z = 0.37;
      if ((v.x < 0 && i > 0) || (v.x > 0 && i < 2)) v.x = Math.sign(v.x) * (4.38 - v.z) * clip;
      if (wood && close(v.y, top)) v.y += 0.0007;
      v.applyMatrix4(local);
      p.setXYZ(j, v.x, v.y, v.z);
      count++;
    }
  }
  return count;
}

// Preserve the original mug profile and lightmap. Share the normals
// around the glazed rim instead of reflecting light in sixteen strips.
export function ceramic(g) {
  const { position: p, normal: n } = g.attributes;
  const F = frame(108).multiply(translate(-0.42, 0.76, 0.12));
  const inv = F.clone().invert(),
    axis = v3();
  let count = 0;
  for (let k = 0; k < p.count; ++k) {
    v.fromBufferAttribute(p, k).applyMatrix4(inv);
    const r = Math.hypot(v.x, v.z);
    if (r < 0.035 || r > 0.043 || v.y < -0.0001 || v.y > 0.101) continue;
    axis.fromBufferAttribute(n, k).transformDirection(inv);
    const dx = axis.x * v.x + axis.z * v.z;
    if (Math.abs(dx) < 0.012) continue;
    const high = v.y > 0.097;
    const inward = dx < 0;
    axis
      .set(v.x / r, high ? (inward ? -0.08 : 0.11) : 0.012, v.z / r)
      .multiplyScalar(inward ? -1 : 1)
      .transformDirection(F);
    n.setXYZ(k, axis.x, axis.y, axis.z);
    count++;
  }
  return count;
}
