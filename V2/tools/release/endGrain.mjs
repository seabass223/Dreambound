// Cut faces use local XY in a reserved UV range, allowing the shader to
// draw the actual cross-section. Grain on bark runs the length of the log.
// The measured back of the stack and the physical collision bounds stay put.
export function saw(doc) {
  for (const inside of [true, false]) {
    const name = inside ? 'cabin_wood@in' : 'cabin_wood';
    const p = doc
      .getRoot()
      .listNodes()
      .find((n) => n.getName() === name)
      .getMesh()
      .listPrimitives()[0];
    const attr = (k) => p.getAttribute(k);
    const pos = attr('POSITION'),
      normal = attr('NORMAL'),
      color = attr('COLOR_0'),
      uv = attr('TEXCOORD_0');
    const stride = inside ? 36 : 40,
      begin = inside ? 216 : 8256,
      num = inside ? 9 : 117;
    const N = inside ? 7 : 8,
      sign = inside ? -1 : 1;
    const v = [],
      rgb = [],
      n = [];
    for (let j = 0; j < num; j++) {
      const first = begin + j * stride,
        stop = first + stride;
      const hash = (k) => 0.5 + 0.5 * Math.sin((j + 6) * (k + 1) * 32.713 + 2.83 * k);
      let cx = 0,
        cy = 0,
        r = 0;
      for (let i = stop - N; i < stop; i++) {
        pos.getElement(i, v);
        cx += v[0] / N;
        cy += v[1] / N;
      }
      pos.getElement(stop - 1, v);
      r = Math.hypot(v[0] - cx, v[1] - cy);
      if (!(r >= 0.05999 && r < 0.096)) throw Error('Unexpected log radius ' + r);
      const zFront = v[2],
        length = inside ? 0.52 : 0.44;
      const turn = 2 * Math.PI * hash(23);
      const du = 0.13 * (hash(51) - 0.5),
        dv = 0.15 * (hash(40) - 0.5);
      const shift = inside ? 0.011 * (hash(30) - 0.5) : 0.054 * (hash(30) - 0.78);
      const cos = Math.cos(turn),
        sin = Math.sin(turn);
      for (let i = first; i < stop; i++) {
        pos.getElement(i, v);
        normal.getElement(i, n);
        color.getElement(i, rgb);
        let x = (v[0] - cx) / r,
          y = (v[1] - cy) / r;
        const near = Math.abs(v[2] - zFront) < 0.005;
        const a = Math.atan2(y, x);
        const k = 1 - 0.05 * (0.5 + 0.5 * Math.sin(3 * a + turn) ** 3) - 0.026 * Math.cos(2 * a + turn);
        x *= k;
        y *= k;
        const skew = x * (hash(27) - 0.5) * 0.07 + y * (hash(19) - 0.5) * 0.09;
        v[0] = cx + r * x;
        v[1] = cy + r * y;
        if (near) v[2] += sign * (shift + r * skew + 0.002 * Math.sin(5 * a + turn));
        pos.setElement(i, v);
        if (Math.abs(n[2]) > 0.99) {
          if (near) {
            // Integer offset survives texture repeat and supplies a stable seed.
            uv.setElement(i, [
              64 + 3 * (j % 23) + cos * x + sin * y + du,
              3 * Math.floor(j / 23) + cos * y - sin * x + dv,
            ]);
            const t = 0.83 + 0.13 * hash(37);
            const scale = inside ? 1.24 : 1;
            color.setElement(i, [0.56 * t * scale, 0.316 * t * scale, 0.137 * t * scale, 1]);
          }
        } else {
          const d = near ? 0 : length;
          uv.setElement(i, [(d + 0.1) * 0.64 + (j % 3), (x * 0.65 + y * 0.45) * r * 3.2 + turn]);
          const value = (0.76 + 0.24 * Math.sin(3 * a + turn)) * (near ? 1.21 : 0.9);
          color.setElement(i, [rgb[0] * value, rgb[1] * value, rgb[2] * value, 1]);
        }
      }
    }
    console.log(name, num, 'cross sections');
  }
}
