import { blades } from './blades.mjs';
import { saw } from './endGrain.mjs';
import { occlude } from './furnishingAO.mjs';
// Sewn seat and cushion profiles, in the original Blender cabin coordinates.
// This runs once when preparing cabin.glb. All panels, seams and piping join
// their original opaque material batches. No changes to interaction meshes.
import * as T from 'three';
import assert from 'node:assert/strict';
import { NodeIO, VertexLayout } from '@gltf-transform/core';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const [, , source, dest] = process.argv;
if (!source || !dest || resolve(source) === resolve(dest))
  throw Error('Pass an original cabin.glb and a different output path');
const io = new NodeIO().setVertexLayout(VertexLayout.SEPARATE);
const doc = await io.readBinary(await readFile(source));
const root = doc.getRoot();
const node = (name) => root.listNodes().find((x) => x.getName() === name);
assert.equal(
  node('cabin_leather@in').getMesh().listPrimitives()[0].getAttribute('POSITION').getCount(),
  2040,
  'Run on the unmodified Blender export'
);
const { sin, cos, PI } = Math;
const clamp = (v, lo = 0, hi = 1) => Math.min(Math.max(v, lo), hi);
const sCurve = (v) => clamp(v) ** 2 * (3 - 2 * clamp(v));
const vec = (...v) => new T.Vector3(...v);

function replaceParts(name, first, stop, add) {
  const mesh = node(name).getMesh(),
    p = mesh.listPrimitives()[0],
    indices = p.getIndices();

  const original = p.getAttribute('POSITION').getCount();
  const colour = (i) => p.getAttribute('COLOR_0').getElement(i, []).slice(0, 3);
  const positions = [],
    normals = [],
    uv = [],
    colors = [],
    tris = [];
  const tint = (base, mul) => base.map((a, i) => clamp(a * (Array.isArray(mul) ? mul[i] : mul)));
  function vertex(pos, st, color) {
    const i = positions.length / 3;
    positions.push(...pos.toArray());
    uv.push(...st);
    colors.push(...color, 1);
    return i;
  }
  function strip(start, end, n) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      tris.push(start + i, start + j, end + j, start + i, end + j, end + i);
    }
  }
  add({ colour, vertex, strip, tris, tint, p });
  // Compute smooth area-weighted normals on the shared vertices. Keep the
  // originals elsewhere, including the Blender weighted normals on the frame.
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geo.setIndex(tris);
  geo.computeVertexNormals();
  const a = geo.getAttribute('normal');
  for (let i = 0; i < a.count; i++) {
    const normal = vec().fromBufferAttribute(a, i);
    assert.ok(Math.abs(normal.length() - 1) < 1e-5, 'Empty normal ' + i);
    normals.push(...normal.toArray());
  }
  // Interior details without their own cut in the baked atlas use the
  // centre of a measured white patch. They receive ray-baked vertex AO.
  const light = Array.from({ length: (positions.length / 3) * 2 }, (_, i) => (i % 2 ? 164.5 : 654.5) / 2048);
  const replacements = {
    TEXCOORD_1: light,
    POSITION: positions,
    NORMAL: normals,
    TEXCOORD_0: uv,
    COLOR_0: colors,
  };
  const added = positions.length / 3,
    removed = stop - first;
  const remap = (i) => (i < first ? i : i - removed + added);
  const count = indices.getCount();
  const orig = indices.getArray();
  const next = [];
  let inserted = false;
  for (let i = 0; i < count; i += 3) {
    const j = orig[i];
    if (j >= first && j < stop) {
      if (!inserted) {
        for (const t of tris) next.push(first + t);
        inserted = true;
      }
      assert.ok(orig[i + 1] >= first && orig[i + 1] < stop && orig[i + 2] >= first && orig[i + 2] < stop);
    } else next.push(remap(j), remap(orig[i + 1]), remap(orig[i + 2]));
  }
  assert.ok(inserted && original + added - removed < 65536);
  for (const key of p.listSemantics()) {
    const attr = p.getAttribute(key),
      raw = attr.getArray(),
      k = attr.getElementSize(),
      newData = replacements[key];
    assert.equal(newData.length, k * added);
    const array = new raw.constructor(k * (original + added - removed));
    array.set(raw.subarray(0, k * first));
    array.set(raw.subarray(k * stop), k * (first + added));
    attr.setArray(array);
    for (let i = 0; i < added; i++) attr.setElement(first + i, newData.slice(i * k, (i + 1) * k));
  }
  indices.setArray(new orig.constructor(next));
  console.log(
    name,
    original,
    '→',
    original + added - removed,
    'vertices,',
    count / 3,
    '→',
    next.length / 3,
    'triangles'
  );
}

// A rounded rectangle with equally spaced control points on the long
// edges. Keep the same perimeter indices through every folded section.
function loop(w, h, curve, nx, ny) {
  const path = [];
  for (let q = 0; q < 4; q++) {
    const s = q === 1 || q === 2 ? -1 : 1,
      t = q < 2 ? 1 : -1;
    for (let j = 0; j <= 3; j++) {
      const a = (q + j / 3) * PI * 0.5;
      path.push([s * (w - curve) + cos(a) * curve, t * (h - curve) + sin(a) * curve, cos(a), sin(a)]);
    }
    const count = q % 2 ? ny : nx;
    for (let j = 1; j < count; j++) {
      const b = 1 - (2 * j) / count;
      path.push(q % 2 ? [s * w, t * (h - curve) * b, s, 0] : [s * (w - curve) * b, t * h, 0, t]);
    }
  }
  return path;
}

function cushion(builder, seed, center, rot, width, height, depth, corner, base, cloth = false) {
  const { vertex, strip, tris, tint } = builder;
  const halfW = width * 0.5,
    halfH = height * 0.5,
    halfD = depth * 0.5;
  const path = loop(halfW, halfH, corner, 6, cloth ? 6 : 4),
    n = path.length;
  const M = new T.Matrix4().makeRotationFromEuler(rot).setPosition(...center);
  const fold = cloth ? 0.048 : 0.69 * halfD;
  const seam = cloth ? 0.00255 : 0.00325;
  const coord = (u, v, h, ax, ay) => {
    // Gentle asymmetry and folds where the stuffing is drawn into the cord.
    const X = u / halfW,
      Y = v / halfH,
      D = Math.max(Math.abs(X), Math.abs(Y));
    const q = X + Y * 1.57 + seed;
    const rip = (0.64 * sin(15 * q + 1.3 * sin(X * 8.5)) + 0.36 * sin(26 * q + 5 * X)) * sCurve((D - 0.39) * 1.6);
    const edge = 1.0 - (X * X + Y * Y) * 0.5;
    const press = cloth ? 0.012 * sin(7 * X + 4 * Y + seed) : 0.0027 * sin(6 * X + 2 * Y + seed);
    const crown = cloth ? 0.032 : 0.012;
    const sag = cloth ? 0.032 : 0.008;
    const wrinkles = (cloth ? 0.006 : 0.0018) * rip;
    const t = h / halfD;
    return vec(
      u * (1 - sag * Y * Y) + (cloth ? 0.005 * sin(7 * Y + seed) : 0) + ax * wrinkles,
      v * (1 - sag * X * X) + (cloth ? 0.004 * sin(8 * X - seed) : 0) + ay * wrinkles,
      h + t * (edge * edge * (crown + press) + wrinkles) + (cloth ? 0.006 * sin(4 * q) : 0.001 * cos(6 * q))
    ).applyMatrix4(M);
  };
  const layer = (scale, inset, h, k) => {
    let start;
    // Unroll the boxing along the normal of its rounded perimeter.
    // Projecting straight through a cushion would smear the side grain.
    const roll = scale * ((halfD - h) * 0.97 + (inner - inset) * 0.48);
    for (let i = 0; i < n; i++) {
      const [x, y, nx, ny] = path[i];
      const u = (x - nx * inset) * scale,
        v = (y - ny * inset) * scale;
      const mult = k * (0.89 + 0.11 * sCurve((v / halfH + 1) * 2)) * (1 + 0.024 * sin(u * 27 + v * 9 + seed));
      const id = vertex(
        coord(u, v, h, nx, ny),
        [(u + nx * roll) * 2.5 + seed, (v + ny * roll) * 2.5],
        tint(base, mult)
      );
      if (!i) start = id;
    }
    return start;
  };
  let prior;
  function row(...args) {
    const a = layer(...args);
    if (prior !== undefined) strip(prior, a, n);
    prior = a;
    return a;
  }
  const inner = Math.min(corner * 0.81, fold);
  // Concealed rear, folded boxing, raised front, softly crowned centre.
  const rear = row(1, inner, -halfD, 0.75);
  const rearCentre = vertex(coord(0, 0, -halfD, 0, 0), [seed, 0], tint(base, 0.86));
  for (let j = 0; j < n; j++) tris.push(rear + ((j + 1) % n), rear + j, rearCentre);
  row(1, inner * 0.19, -halfD * 0.76, 0.83);
  row(1, 0, -halfD * 0.28, 0.91);
  row(1, 0.001, 0, 0.69);
  row(1, 0, halfD * 0.25, 0.89);
  row(1, inner * 0.1, halfD * 0.64, 0.93);
  row(1, inner * 0.4, halfD * 0.89, 1);
  row(1, inner, halfD, 1);
  row(0.86, inner, halfD, 1.018);
  row(0.65, inner, halfD, 0.975);
  row(0.37, inner, halfD, 1.016);
  const centre = vertex(coord(0, 0, halfD, 0, 0), [seed, 0], base);
  for (let j = 0; j < n; j++) tris.push(prior + j, prior + ((j + 1) % n), centre);

  // Rolled welt. One continuous tube with a darker undercut where the
  // skins join. The two points hidden by the cloth are deliberately open.
  prior = undefined;
  for (let k = 0; k < 5; k++) {
    const angle = (k - 2) * 1.02;
    let start;
    const shift = seam * (0.24 + cos(angle)),
      h = seam * sin(angle);
    for (let i = 0; i < n; i++) {
      const [x, y, nx, ny] = path[i];
      const c = cloth ? tint(base, [0.73, 0.62, 0.51]) : tint(base, [1.1, 1.02, 0.96]);
      const id = vertex(
        coord(x + nx * shift, y + ny * shift, h, nx, ny),
        [(x - nx * h) * 2.5 + seed, (y - ny * h) * 2.5],
        tint(c, [0.5, 0.84, 1.07, 0.94, 0.48][k])
      );
      if (!i) start = id;
    }
    if (prior !== undefined) strip(prior, start, n);
    prior = start;
  }
}

// The Blender pots have a ceramic floor 2cm above the buried soil.
// Move the actual soil up to the rim and add chips of bark and pumice.
function soil(b, first) {
  const pos = b.p.getAttribute('POSITION'),
    v = [];
  const center = vec();
  let min = Number.POSITIVE_INFINITY,
    max = -Infinity;
  for (let j = first; j < first + 72; j++) {
    pos.getElement(j, v);
    min = Math.min(min, v[0]);
    max = Math.max(max, v[0]);
    center.z += v[2] / 72;
    center.y += v[1] / 72;
  }
  center.x = (min + max) * 0.5;
  const radius = (max - min) * 0.5;
  assert.ok(radius > 0.08 && radius < 0.27 && center.y > 0.74 && center.y < 2.6);
  center.y += 0.024;
  let s = first + 71;
  function random() {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  }
  const n = 24;
  const brown = [0.098, 0.063, 0.039];
  const p = b.vertex(center, [0, 0], brown);
  let prev;
  for (let k = 1; k <= 3; k++) {
    let start;
    for (let j = 0; j < n; j++) {
      const angle = (-2 * PI * j) / n,
        d = ((radius * k) / 3) * (k === 3 ? 1.02 : 0.86 + 0.23 * random());
      const x = d * cos(angle),
        z = d * sin(angle);
      const id = b.vertex(
        center.clone().add(vec(x, 0.003 * random() - (k === 3 ? 0.002 : 0), z)),
        [x, z],
        b.tint(brown, (0.75 + random() * 0.44) * (k === 3 ? 0.57 : 1))
      );
      if (!j) start = id;
    }
    if (k > 1) b.strip(start, prev, n);
    else for (let j = 0; j < n; j++) b.tris.push(p, start + j, start + ((j + 1) % n));
    prev = start;
  }
  for (let j = 0; j < 46; j++) {
    const a = 2 * PI * random(),
      d = radius * (0.16 + 0.77 * Math.sqrt(random()));
    const q = center.clone().add(vec(d * cos(a), 0.001, d * sin(a)));
    const hue = random() < 0.18 ? [0.42, 0.317, 0.21] : b.tint([0.137, 0.06, 0.024], 0.37 + 1.06 * random());
    const r = 0.002 + random() * 0.005;
    const theta = 2 * PI * random(),
      c = cos(theta),
      t = sin(theta);
    const k = b.vertex(q.clone().add(vec(0, r * 0.76, 0)), [0, 0], hue);
    for (let i = 0; i < 4; i++) {
      const x = r * (i === 0 ? 1.4 : i === 2 ? -1.08 : 0),
        z = r * (i === 1 ? -0.6 : i === 3 ? 0.68 : 0);
      b.vertex(q.clone().add(vec(x * c + z * t, -0.0012, z * c - x * t)), [x, z], b.tint(hue, 0.71));
      b.tris.push(k, k + 1 + i, k + 1 + ((i + 1) % 4));
    }
  }
}

function drape(prim) {
  // Sculpt the top surface and hem. Original vertex order is 9 rows,
  // each starting at the back and ending at the long loose edge.
  const v = prim.getAttribute('POSITION'),
    c = prim.getAttribute('COLOR_0'),
    n = prim.getAttribute('NORMAL');
  const first = 452;
  const a = [];
  for (let j = first; j < first + 252; j++) {
    const p = vec().fromArray(v.getElement(j, []));
    assert.ok(Math.abs(p.x + 1.9) < 0.211 && p.z > -0.89 && p.z < 0.22);
    const u = (p.x + 2.11) / 0.42;
    const draped = sCurve((p.z + 0.04) / 0.16);
    const down = sCurve((1.23 - p.y) / 0.36);
    const oscillation = sin(u * PI * 5.2 + 1.45 * down - 0.71 * p.z);
    p.z += draped * (0.01 + (0.015 + 0.02 * down) * oscillation);
    p.y += 0.006 + 0.007 * draped + 0.012 * (1 - draped) * oscillation;
    p.y += 0.029 * down * (0.5 * sin(13 * u) + 0.7 * u);
    p.x += down * (0.016 * sin(12 * u) + 0.018);
    v.setElement(j, p.toArray());
    a.push(p);
    const rgb = c.getElement(j, []);
    const band = (j - first) % 28;
    const k = band === 25 ? [0.29, 0.16, 0.13] : band === 23 ? [0.65, 0.39, 0.28] : [0.94, 0.885, 0.821];
    c.setElement(j, [rgb[0] * k[0], rgb[1] * k[1], rgb[2] * k[2], 1]);
  }
  for (let j = 0; j < a.length; j++) {
    const row = Math.floor(j / 28),
      col = j % 28;
    const du = a[row === 8 ? j : j + 28].clone().sub(a[row === 0 ? j : j - 28]);
    const dv = a[col === 27 ? j : j + 1].clone().sub(a[col === 0 ? j : j - 1]);
    const N = dv.cross(du).normalize();
    if (N.dot(vec().fromArray(n.getElement(j + first, []))) < 0) N.multiplyScalar(-1);
    n.setElement(j + first, N.toArray());
  }
}
drape(node('cabin_fabric@in').getMesh().listPrimitives()[0]);

replaceParts('cabin_leather@in', 616, 1512, (b) => {
  for (let i = 0; i < 3; i++) {
    const x = -3.75 + i * 0.7;
    cushion(
      b,
      1 + i,
      [x, 0.92, -0.25],
      new T.Euler(-PI * 0.5, 0, 0),
      0.68,
      0.7,
      0.143,
      0.057,
      b.colour([616, 920, 1216][i])
    );
    cushion(
      b,
      4 + i,
      [x, 1.22, -0.57],
      new T.Euler(-0.12, 0, 0),
      0.66,
      0.46,
      0.193,
      0.076,
      b.colour([768, 1064, 1360][i])
    );
  }
});
replaceParts('cabin_fabric@in', 0, 452, (b) => {
  for (const [i, x, y, z, a] of [
    [0, -3.85, 1.22, -0.43, 0.12],
    [150, -3.58, 1.2, -0.31, -0.06],
    [302, -2.25, 1.22, -0.43, -0.1],
  ]) {
    cushion(b, 7 + i, [x, y, z], new T.Euler(-0.28, 0, a, 'YXZ'), 0.438, 0.438, 0.112, 0.06, b.colour(i), true);
  }
});

// Books keep their measured footprint, orientation and Blender tint.
// Model deckled page blocks, boards, spine panels and gilt ornament.
// New faces share existing chart-free light and get vertex AO at the end.
function bindings({ vertex, tris, colour, tint, p }, first, count, standing) {
  const attr = p.getAttribute('POSITION'),
    norm = p.getAttribute('NORMAL');
  let top = -Infinity;
  for (let start = first; start < first + 24 * count; start += 24) {
    const id = start / 24;
    const cover = colour(start);
    const ink = tint(cover, [0.42, 0.46, 0.53]);
    const paper = [0.683, 0.568, 0.394];
    const gilt = [0.87, 0.526, 0.165];
    const axes = Array.from({ length: 24 }, (_, i) => vec().fromArray(norm.getElement(start + i, [])));
    const xAxis = axes.find((v) => v.x > 0.73 && Math.abs(v.y) < 0.0001);
    assert.ok(xAxis);
    const yAxis = vec(0, 1, 0),
      zAxis = vec().crossVectors(xAxis, yAxis);
    const pos = Array.from({ length: 24 }, (_, i) => vec().fromArray(attr.getElement(start + i, [])));
    const ctr = pos.reduce((c, v) => c.addScaledVector(v, 1 / 24), vec());
    const axis = standing ? [xAxis, yAxis, zAxis] : [yAxis, xAxis.clone().negate(), zAxis];
    const [x, y, z] = axis.map((v) => Math.max(...pos.map((pt) => pt.clone().sub(ctr).dot(v))));
    assert.ok(0.0104 < x && x < 0.028 && 0.095 < y && y < 0.16 && 0.074 < z && z < 0.099);
    if (!standing) {
      if (ctr.y - x - top < 0.026) ctr.y = top + x;
      top = ctr.y + x;
    }
    const world = (a, b, c) =>
      ctr.clone().addScaledVector(axis[0], a).addScaledVector(axis[1], b).addScaledVector(axis[2], c);
    function quad(corners, hue, shadow = 1) {
      let k;
      for (let j = 0; j < 4; j++) {
        const [a, b, c] = corners[j];
        const m = 0.82 + 0.18 * sCurve((b / y + 1) * 1.7);
        const index = vertex(world(a, b, c), [a, b], tint(hue, m * (j < 2 ? shadow : 1)));
        if (!j) k = index;
      }
      tris.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    function solid(l, r, b, t, d, f, hue) {
      quad(
        [
          [l, b, d],
          [l, t, d],
          [r, t, d],
          [r, b, d],
        ],
        hue
      );
      quad(
        [
          [l, b, f],
          [r, b, f],
          [r, t, f],
          [l, t, f],
        ],
        hue
      );
      quad(
        [
          [l, b, d],
          [l, b, f],
          [l, t, f],
          [l, t, d],
        ],
        hue
      );
      quad(
        [
          [r, b, f],
          [r, b, d],
          [r, t, d],
          [r, t, f],
        ],
        hue
      );
      quad(
        [
          [l, t, f],
          [r, t, f],
          [r, t, d],
          [l, t, d],
        ],
        hue
      );
      quad(
        [
          [l, b, d],
          [r, b, d],
          [r, b, f],
          [l, b, f],
        ],
        hue
      );
    }
    const bind = 0.0027,
      thick = x - bind;
    for (const a of [-x, thick]) solid(a, a + bind, -y, y, -z, z, cover);
    // Spine, with a rounded back and raised bands in the cover material.
    const bands = [
      [-x, -z],
      [-thick, -z - 0.0013],
      [0, -z - 0.0024],
      [thick, -z - 0.0013],
      [x, -z],
    ];
    function wrap(b, t, off, hue) {
      for (let i = 0; i < bands.length - 1; i++) {
        const [u, w] = bands[i],
          [v, f] = bands[i + 1];
        quad(
          [
            [u, b, w - off],
            [u, t, w - off],
            [v, t, f - off],
            [v, b, f - off],
          ],
          hue
        );
      }
    }
    wrap(-y, y, 0, tint(cover, 1.34));
    // Gilt head and tail bands. Ruled panels and a central foil
    // device remain decorative. No lettering that could imply a clue.
    for (const sign of [-1, 1]) {
      const h = sign * (y - 0.012);
      wrap(h - 0.0014, h + 0.0014, 0.0005, gilt);
      if (id % 3 === 1) wrap(h - 0.0053, h - 0.0042, 0.0005, gilt);
    }
    const mark = y * (0.35 + 0.12 * (id % 3));
    const stripe = (b, t, w, d, hue) =>
      quad(
        [
          [-w, b, d],
          [-w, t, d],
          [w, t, d],
          [w, b, d],
        ],
        hue
      );
    stripe(mark - 0.022, mark + 0.022, x * 0.82, -z - 0.00272, ink);
    for (let i = 0; i < 3; i++) {
      const b = mark + 0.008 * (1 - i);
      stripe(b - 0.00082, b + 0.00082, thick * (i === 2 ? 0.43 : 0.74), -z - 0.0029, gilt);
    }
    const q = Math.min(x * 0.48, 0.007),
      h = -y * 0.35,
      d = -z - 0.00275;
    quad(
      [
        [0, h - q, d],
        [-q, h, d],
        [0, h + q, d],
        [q, h, d],
      ],
      gilt
    );
    solid(
      -thick,
      thick,
      -y + 0.0029,
      y - 0.0029,
      -z + 0.0004,
      z - 0.0037,
      tint(paper, 0.96 + 0.055 * cos(id * 9.1))
    );
    // Endpapers and recess. Keep a thin shadow at each board.
    for (const a of [-thick, thick - 0.0011]) {
      quad(
        [
          [a, -y + 0.0028, z - 0.0036],
          [a + 0.0011, -y + 0.0028, z - 0.0036],
          [a + 0.0011, y - 0.0028, z - 0.0036],
          [a, y - 0.0028, z - 0.0036],
        ],
        ink
      );
    }
    if (standing) continue;
    // Inlaid cover lines, plus an original sunburst over a mountain.
    const raised = x + 0.00024;
    const panel = (u, v, r, s, c) =>
      quad(
        [
          [raised, u, r],
          [raised, v, r],
          [raised, v, s],
          [raised, u, s],
        ],
        c
      );
    const b = y - 0.012,
      f = z - 0.012;
    for (const side of [-b, b]) panel(side - 0.00063, side + 0.00063, -f, f, gilt);
    for (const side of [-f, f]) panel(-b, b, side - 0.00063, side + 0.00063, gilt);
    const medallion = cover[0] > 0.5 ? tint(ink, 0.72) : gilt;
    const co = (a, r) => [raised, r * cos(a), r * sin(a)];
    for (let j = 0; j < 24; j++) {
      const a = (j * PI) / 12,
        c = ((j + 1) * PI) / 12;
      quad([co(a, 0.032), co(a, 0.033), co(c, 0.033), co(c, 0.032)], medallion);
      const delta = 0.028;
      quad(
        [
          co(a - delta, 0.016),
          co(a - delta, j % 3 ? 0.023 : 0.029),
          co(a + delta, j % 3 ? 0.023 : 0.029),
          co(a + delta, 0.016),
        ],
        medallion
      );
      quad([co(a, 0.009), co(a, 0.011), co(c, 0.011), co(c, 0.009)], medallion);
    }
  }
}
for (const [start, count, row] of [
  [3168],
  [3144, 1, false],
  [2976],
  [2904],
  [2760, 6, false],
  [1584],
  [576],
  [504],
  [456, 2, false],
  [144, 13, true],
  [72],
  [0, 3, false],
]) {
  if (count) replaceParts('cabin_painted@in', start, start + count * 24, (b) => bindings(b, start, count, row));
  else replaceParts('cabin_painted@in', start, start + 72, (b) => soil(b, start));
}

saw(doc);
blades(doc);
occlude(doc);
await io.write(dest, doc);
