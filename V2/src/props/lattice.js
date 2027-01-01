// The tower uses one steel draw. Split by structural member, so the
// same draw can show the bolts beside the player and plain steel on
// the opposite side. The static index holds just the shadow casters.
import * as T from 'three';
import { mergeParts, mat4 } from '../world/builders.js';
import { patchMaterial } from '../render/materials.js';
import { atmo } from '../render/atmosphere.js';
import { shareMap } from '../render/modelMaps.js';

function metal(asset, oxide) {
  // The end pedestal and the tower are made of the same steel. Keep
  // the original GPU textures across both landings, never two copies.
  const steel = shareMap('tower', asset.steel),
    relief = shareMap('tower', asset.steelN);
  const m = patchMaterial(
    new T.MeshStandardMaterial({
      name: 'tower steel',
      vertexColors: true,
      map: steel,
      normalMap: relief,
      normalScale: new T.Vector2(0.62, -0.62),
      color: 0xffffff,
      metalness: 0.63,
      roughness: 0.44,
      envMapIntensity: 1.24,
    })
  );
  const apply = m.onBeforeCompile;
  m.customProgramCacheKey = () => 'db:lattice';
  m.onBeforeCompile = (s, r) => {
    apply(s, r);
    s.uniforms.uOxide = { value: oxide };
    s.uniforms.uMetalWet = atmo.uStorm;
    s.fragmentShader =
      'uniform sampler2D uOxide; uniform float uMetalWet;\n' +
      s.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
       vec3 steel=texture2D(map,vMapUv).rgb;
       vec3 stain=texture2D(uOxide,vMapUv*.723+vec2(.7,.3)).rgb;
       vec3 chip=texture2D(uOxide,vMapUv*vec2(4.8,3.2)).rgb;
       float mask=dot(stain-chip*.37,vec3(1,0,-1))+.076*(steel.r-.36);
       float rust=smoothstep(.025,.143,mask);
       float bright=smoothstep(.2,.72,steel.g);
       float enamel=smoothstep(.10,.30,vColor.r-vColor.b);
       vec3 alloy=mix(.225+steel*.43,vec3(.36,.13,.044)*(.34+steel.r),rust*.93);
       diffuseColor.rgb=mix(alloy,vec3(.79+steel.g*.31),enamel*(1.-.72*rust));
       diffuseColor.rgb*=1.-.16*uMetalWet;
    `
        )
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor=clamp(.44+.27*rust+.09*enamel-.115*bright-.11*uMetalWet,.20,.9);'
        )
        .replace(
          '#include <metalnessmap_fragment>',
          'float metalnessFactor=mix(metalness,.155,max(enamel,rust));'
        );
  };
  return m;
}

// Each face is independent. A short diagonal rolls light over the
// mill edge. Cross sections have a closed bottom and top.
export function rolled(w, h, d) {
  const a = w / 2,
    b = h / 2,
    c = d / 2,
    f = Math.min(0.009, 0.092 * w, 0.092 * d);
  const ring = [
    [-a + f, c],
    [a - f, c],
    [a, c - f],
    [a, -c + f],
    [a - f, -c],
    [-a + f, -c],
    [-a, -c + f],
    [-a, c - f],
  ];
  const pos = [],
    n = [],
    idx = [],
    uv = [],
    col = [];
  function push(x, y, z, nx, ny, nz, u, v, k) {
    pos.push(x, y, z);
    n.push(nx, ny, nz);
    uv.push(u, v);
    col.push(k, k, k);
  }

  for (let j = 0; j < 8; j++) {
    const [ax, az] = ring[j],
      [bx, bz] = ring[(j + 1) % 8];
    const x = bx - ax,
      z = bz - az,
      l = Math.hypot(x, z);
    const m = pos.length / 3;
    for (let s = 0; s < 2; s++)
      for (let e = 0; e < 2; e++) {
        const k = j % 2 ? 1.4 : 1;
        push(
          e ? bx : ax,
          s ? b : -b,
          e ? bz : az,
          -z / l,
          0,
          x / l,
          Math.abs(z) > Math.abs(x) ? (e ? bz : az) : e ? bx : ax,
          s ? b : -b,
          k
        );
      }
    idx.push(m, m + 1, m + 2, m + 2, m + 1, m + 3);
  }
  for (const e of [-1, 1]) {
    const m = pos.length / 3;
    for (const [x, z] of ring) push(x, e * b, z, 0, e, 0, x, z, 0.82);
    for (let k = 1; k < 7; k++) {
      if (e > 0) idx.push(m, m + k, m + k + 1);
      else idx.push(m, m + k + 1, m + k);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

const white = 0xffffff;
// Use physical scale on the long pieces. The rust tile would otherwise
// stretch over an entire chord or compress into 20 mm of grating.
function mapping(geo, i, col, rolledEdge = false) {
  const { uv, position: p, normal: n, color } = geo.attributes;
  const a = 0.445 * (i % 11),
    b = 0.238 * (i % 7),
    tint = new T.Color(col ?? white);
  if (color)
    for (let j = 0; j < p.count; j++) {
      color.setXYZ(j, color.getX(j) * tint.r, color.getY(j) * tint.g, color.getZ(j) * tint.b);
    }
  for (let j = 0; j < p.count; j++) {
    let u = uv.getX(j),
      v = uv.getY(j);
    if (geo.type === 'CylinderGeometry') {
      const { radiusTop, radiusBottom, height } = geo.parameters;
      const r = Math.max(radiusTop, radiusBottom);
      if (Math.abs(n.getY(j)) < 0.76) {
        u *= Math.PI * 2 * r;
        v *= height;
      } else {
        u *= 2 * r;
        v *= 2 * r;
      }
    } else if (!rolledEdge) {
      // Local planar mapping of the fabricated faces.
      const x = Math.abs(n.getX(j)),
        y = Math.abs(n.getY(j)),
        z = Math.abs(n.getZ(j));
      if (y > x && y > z) {
        u = p.getX(j);
        v = p.getZ(j);
      } else {
        u = x > z ? p.getZ(j) : p.getX(j);
        v = p.getY(j);
      }
    }
    uv.setXY(j, a + u * 0.87, b + v * 0.87);
  }
}

export function steelStock(parts) {
  const all = [],
    bands = [],
    staticSet = [];
  let n = 0;
  function stock(part, near) {
    const i = bands.length;
    const geo = part.geo;
    mapping(geo, i, part.color, near);
    all.push(part);
    const start = n;
    n += geo.index?.count ?? geo.attributes.position.count;
    return [start, n];
  }
  for (const part of parts) {
    const box = part.geo.parameters;
    const { width: w, height: h, depth: d } = box || {};
    const relax = part.radius || 0;
    part.geo.computeBoundingBox();
    const bound = part.geo.boundingBox.clone();
    if (part.matrix) bound.applyMatrix4(part.matrix);
    const a = stock(part, false);
    if (!relax) staticSet.push(a);
    let fine;
    if (part.roll && Math.min(w, d) > 0.035 && h > 0.1) {
      fine = stock({ geo: rolled(w, h, d), matrix: part.matrix, color: part.color }, true);
    }
    bands.push({ box: bound.expandByScalar(0.013), range: a, fine, limit: relax });
  }
  const g = mergeParts(all);
  // No 32-bit indices on this mesh. Its stock, detail and simplified
  // shadows all refer to the same vertices.
  const source = g.attributes.position.count < 65535 ? new Uint16Array(g.index.array) : g.index.array;
  function extract([i, j]) {
    return source.subarray(i, j);
  }
  const indices = new source.constructor(staticSet.reduce((k, [i, j]) => k + j - i, 0));
  let offset = 0;
  for (const pair of staticSet) {
    indices.set(extract(pair), offset);
    offset += pair[1] - pair[0];
  }
  g.setIndex(new T.BufferAttribute(indices, 1));
  for (const p of bands) {
    p.normal = extract(p.range);
    p.near = p.fine ? extract(p.fine) : null;
  }
  g.computeBoundingSphere();
  return { g, bands, source };
}

export function steelView({ bands, source }) {
  const prev = new Uint8Array(bands.length),
    hysteresis = new Uint8Array(bands.length);
  const clip = new T.Matrix4(),
    inverse = new T.Matrix4(),
    frustum = new T.Frustum(),
    eye = new T.Vector3();
  const capacity = bands.reduce((n, b) => n + (b.near?.length ?? b.normal.length), 0);
  const index = new T.BufferAttribute(new source.constructor(capacity), 1).setUsage(T.DynamicDrawUsage);
  const output = { count: 0, index, uploads: 0, prev };
  return (cam, world, px, economy = false) => {
    eye.setFromMatrixPosition(cam.matrixWorld).applyMatrix4(inverse.copy(world).invert());
    frustum.setFromProjectionMatrix(
      clip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(world)
    );
    const d = T.MathUtils.clamp((px * cam.projectionMatrix.elements[5]) / 935, 0.47, 3.0) * (economy ? 0.79 : 1);
    let dirty = false;
    for (let i = 0; i < bands.length; i++) {
      const p = bands[i];
      let st = 0;
      if (frustum.intersectsBox(p.box)) {
        if (!p.limit && !p.near) st = 1;
        else {
          const dist = p.box.distanceToPoint(eye);
          const threshold = p.limit || 8.5;
          const hit = dist < (threshold + (hysteresis[i] ? 0.93 : 0)) * d;
          st = p.limit ? (hit ? 1 : 0) : hit ? 2 : 1;
          hysteresis[i] = hit ? 1 : 0;
        }
      }
      if (st !== prev[i]) {
        prev[i] = st;
        dirty = true;
      }
    }
    if (dirty) {
      let count = 0;
      for (let i = 0; i < bands.length; i++) {
        if (prev[i] === 0) continue;
        const a = prev[i] === 2 ? bands[i].near : bands[i].normal;
        index.array.set(a, count);
        count += a.length;
      }
      index.clearUpdateRanges();
      if (count) {
        index.addUpdateRange(0, count);
        index.needsUpdate = true;
        output.uploads++;
      }
      output.count = count;
    }
    return output;
  };
}

export function steelFrame(ctx, parts, frame, oxide) {
  const kit = steelStock(parts);
  const mesh = new T.Mesh(kit.g, metal(ctx.endPropsAsset, oxide));
  mesh.name = 'transmission tower';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.applyMatrix4(frame);
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  ctx.surface.add(mesh);
  // The existing anti-aliased line mesh takes over beyond the island.
  ctx.lod.add(mesh, { out: [150, 190], name: 'transmission tower' });
  const render = steelView(kit);
  // shadowGeometry may replace the geometry during world assembly.
  // Use its final index here so the shadow proxy remains available.
  let base, full;
  let applied = false;
  mesh.onBeforeRender = (r, s, camera) => {
    if (camera !== ctx.camera || applied) return;
    base = mesh.geometry.index;
    full = mesh.geometry.drawRange.count;
    const data = render(camera, mesh.matrixWorld, atmo.uPxH.value, ctx.fx?.economical);
    if (data.count) mesh.geometry.setIndex(data.index);
    mesh.geometry.setDrawRange(0, data.count);
    applied = true;
  };
  mesh.onAfterRender = () => {
    if (applied) {
      mesh.geometry.setIndex(base);
      mesh.geometry.setDrawRange(0, full);
      applied = false;
    }
  };
  return mesh;
}

// Clamps and cleats fit the existing steelwork. They live in a
// distance-limited part of the same index, never in the shadow draw.
export function towerHardware(parts, { levels, corners, scale: S, span, deckY, ladderX, ladderZ }) {
  const dark = 0x878986,
    zinc = 0xe0e6e7,
    worn = 0xc77b41,
    safety = 0xe9a631;
  const add = (g, m, color, radius = 14) => parts.push({ geo: g, matrix: m, color, radius });
  const block = (x, y, z, w, h, d, col, r = 14) => add(new T.BoxGeometry(w, h, d), mat4(x, y, z), col, r);
  const nut = (x, y, z, r, axis = 0, shade = zinc, d = 9) => {
    const rot = axis * Math.PI * 0.5;
    const h = r * 0.66;
    add(new T.CylinderGeometry(r * 0.97, r, h, 6, 1, false), mat4(x, y, z, 0, 1, 1, 1, rot), shade, d);
  };
  // Bedplates meet the concrete. Keep the anchor studs well inside
  // the slab. The bolted feet sit clear of the ladder's access aisle.
  for (const v of corners(0)) {
    const x = v.x * 0.983,
      y = 0.5,
      z = v.z * 0.983;
    block(x, y + 0.019, z, 0.97, 0.067, 0.97, 0x858a8a, 26);
    block(x, y + 0.069, z, 0.621, 0.047, 0.621, zinc, 18);
    for (const dx of [-0.355, 0.355])
      for (const dz of [-0.355, 0.355]) {
        const ax = x + dx,
          az = z + dz;
        add(new T.CylinderGeometry(0.09, 0.09, 0.018, 10, 1, true), mat4(ax, y + 0.061, az), dark, 9);
        nut(ax, y + 0.086, az, 0.069, 0, worn, 14);
        add(new T.CylinderGeometry(0.031, 0.031, 0.044, 8), mat4(ax, y + 0.122, az), zinc, 8);
      }
  }
  // Cast collars over the four joints of each horizontal ring.
  for (let j = 1; j < levels.length - 1; j++) {
    const y = levels[j] * S;
    const gauge = (levels[j] < 20 ? 0.22 : 0.16) * S * 1.3;
    const w = gauge * 1.18;
    for (const v of corners(levels[j])) {
      const { x, z } = v;
      block(x, y, z, w, w * 1.5, w, 0xb4b8b4, 25);
      for (const q of [-1, 1]) {
        const front = z - Math.sign(z) * (w / 2 + 0.011);
        nut(x, y + q * w * 0.45, front, 0.038, 1, zinc, 9);
      }
    }
    // Stays project away from the climber, into the cross bracing.
    if (y < deckY - 0.3) {
      const z = corners(levels[j])[2].z;
      for (const side of [-1, 1]) {
        const x = ladderX + side * 0.26;
        const start = ladderZ - 0.2;
        block(x, y, (z + start) / 2, 0.06, 0.061, z - start, 0xadbac3, 20);
        block(x, y, start - 0.02, 0.102, 0.176, 0.101, 0x8e9698, 14);
        nut(x, y, start - 0.083, 0.033, 1, zinc);
      }
    }
  }
  // Warm enamel wear bands indicate the first and last rungs.
  for (const x of [ladderX - 0.26, ladderX + 0.26]) {
    for (const y of [0.6, 0.9, deckY - 0.19, deckY + 0.64, deckY + 0.8]) {
      block(x, y, ladderZ - 0.22, 0.073, 0.101, 0.093, safety, 16);
    }
  }
  // Rubber protective bands on the two guard bars at the access gap.
  for (const y of [deckY + 0.55, deckY + 1]) {
    for (const dx of [-0.294, 0.294]) {
      block(ladderX + dx, y, -0.59, 0.092, 0.057, 0.057, 0x444c54, 12);
    }
  }
  const top = S * 33.2,
    bottom = S * 31,
    plate = 0.029;
  for (let i = 0; i < 15; i++) {
    const x = Math.min(span - 1.6, -span + 1.6 + 1.45 * i) * S;
    const high = i % 2 === 0;
    const y = high ? top : bottom;
    const t = high ? -1 : 1;
    for (const s of [-1, 1]) {
      const z = s * (high ? 0.9 * S + 0.124 : 0.54 * S + 0.111);
      // Two riveted flanges, a broad saddle at the node and a
      // narrower tongue projecting down onto the diagonal.
      block(x, y, z, 0.51, 0.222, plate, 0xc0c5c6, 23);
      block(x, y + 0.168 * t, z - s * 0.04, 0.224, 0.22, 0.119, 0xb8bbba, 20);
      for (const j of [-1, 1]) nut(x + j * 0.168, y, z + s * 0.019, 0.036, 1, worn, 12);
      nut(x, y + 0.18 * t, z + s * 0.03, 0.038, 1, zinc, 12);
    }
  }
}

// Compressed ceramic and a threaded ferrule around a cable's last
// straight section. The axis points outward from the lamp.
export function ferrule(parts, p, axis, scale = 1) {
  const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), axis);
  const s = new T.Vector3().setScalar(scale);
  const add = (g, t, color) => {
    const matrix = new T.Matrix4().compose(p.clone().addScaledVector(axis, t * scale), q, s);
    parts.push({ geo: g, matrix, color, radius: 13 });
  };
  add(new T.CylinderGeometry(0.089, 0.1, 0.054, 8), 0.017, 0xc88d44);
  add(new T.CylinderGeometry(0.043, 0.051, 0.134, 10), 0.082, 0xd7ded5);
  for (const t of [0.058, 0.093, 0.13]) add(new T.CylinderGeometry(0.057, 0.069, 0.016, 10, 1, true), t, 0xe6ebdb);
  add(new T.CylinderGeometry(0.037, 0.045, 0.028, 8), 0.15, 0x747579);
}
