import * as T from 'three';
import { Rng } from '../core/rng.js';

// A spruce at eye level. Keep the same branching order, crown and bark
// as the cheaper versions. Fold the nearest sprays about the midrib,
// and grow the current year's whorls in and out of the plane. Sampling
// the second half of the atlas here gives the shoots their new growth.
export function spruceTips(source) {
  const g = source.clone();
  const { position: p, uv: u, color: c, normal: n } = g.attributes;
  const rng = new Rng(993406);
  const points = [],
    tex = [],
    tones = [],
    normals = [],
    faces = [];
  const E = new T.Vector3(),
    M = E.clone(),
    U = E.clone(),
    V = E.clone(),
    N = E.clone(),
    axis = E.clone(),
    outward = E.clone();
  const A = E.clone(),
    B = E.clone(),
    C = E.clone(),
    side = E.clone(),
    tangent = E.clone(),
    bottom = E.clone(),
    tip = E.clone();
  const q = new T.Color();
  function put(v, f, layer, x, y) {
    points.push(v.x, v.y, v.z);
    tex.push(0.5 * (layer + x), 1 - y);
    normals.push(N.x, N.y, N.z);
    tones.push(f * q.r, f * q.g, f * q.b);
  }
  // Tight support of the new texture in units of half a branch.
  // Each row includes one bilinear texel at the alpha threshold.
  const widths = [
    [
      [0.73, 0.86],
      [0.75, 0.86],
    ],
    [
      [0.83, 0.75],
      [0.84, 0.75],
    ],
  ];
  const primary = [
    [
      [0.18, 0.15],
      [0.75, 0.86],
      [0.76, 0.86],
    ],
    [
      [0.13, 0.22],
      [0.84, 0.76],
      [0.85, 0.76],
    ],
  ];
  function reshape(start, layout, cols) {
    for (let j = 0; j < layout.length; j++) {
      const first = start + j * (cols + 1),
        last = first + cols;
      const left = u.getX(first),
        right = u.getX(last);
      const layer = Math.floor(left * 2);
      U.fromBufferAttribute(p, first);
      V.fromBufferAttribute(p, last);
      for (const k of [0, 1]) {
        const x = (layer + 0.5 + (k ? 1 : -1) * 0.5 * layout[j][k]) * 0.5;
        const i = k === 0 ? first : last;
        const edge = cols === 2 ? first + 1 : k === 0 ? last : first;
        const prev = u.getX(edge);
        if (cols === 2) {
          E.fromBufferAttribute(p, edge).lerp(k ? V : U, (x - prev) / ((k ? right : left) - prev));
        } else E.copy(U).lerp(V, (x - left) / (right - left));
        p.setXYZ(i, E.x, E.y, E.z);
        u.setX(i, x);
      }
    }
  }
  let iBase = 0;
  for (let i = 0; i < 105; i++) {
    reshape(iBase, primary[i % 2], 2);
    iBase += 9;
    if (i < 54) {
      reshape(iBase, widths[i % 2], 1);
      reshape(iBase + 4, widths[1 - (i % 2)], 1);
      iBase += 8;
    }
  }
  function shoot(start, end, ease, layer, roll, weight) {
    const first = p.count + points.length / 3;
    tangent.subVectors(end, start);
    const len = tangent.length();
    tangent.normalize();
    U.set(-tangent.z, 0, tangent.x).normalize();
    V.crossVectors(tangent, U);
    M.copy(U).multiplyScalar(Math.cos(roll)).addScaledVector(V, Math.sin(roll));
    const w = widths[layer];
    // The two halves tilt in different directions. Keep the crotch
    // exactly attached even where the atlas footprint is asymmetric.
    for (let j = 0; j < 2; j++) {
      for (let k = 0; k < 3; k++) {
        const x = [0.5 - 0.5 * w[j][0], 0.5, 0.5 + 0.5 * w[j][1]][k];
        const lateral = (x - 0.5) * len * ease;
        const wing = Math.abs(lateral);
        E.copy(j ? end : start)
          .addScaledVector(M, lateral)
          .addScaledVector(V, wing * 0.29);
        E.y -= wing * 0.28;
        N.copy(outward)
          .addScaledVector(tangent, 0.42)
          .addScaledVector(M, (x - 0.5) * 1.12);
        N.y += 0.52 + j * 0.37;
        N.normalize();
        put(E, weight * (0.66 + 0.6 * j) * (1 + wing * 0.24), layer, x, j);
      }
    }
    for (let j = first; j < first + 2; ++j) faces.push(j, j + 1, j + 3, j + 3, j + 1, j + 4);
  }
  for (let i = 0; i < 54; i++) {
    const start = i * 17;
    A.fromBufferAttribute(p, start + 1);
    B.fromBufferAttribute(p, start + 4);
    C.fromBufferAttribute(p, start + 7);
    const length = A.distanceTo(B) + B.distanceTo(C);
    axis.subVectors(B, A).normalize();
    outward.set(axis.x, 0, axis.z).normalize();
    side.set(-outward.z, 0, outward.x);
    const roll = rng.float(-0.35, 0.35);
    const colour = c.getY(start + 4);
    q.setRGB(0.76 * colour, colour, 1.09 * colour);
    // The shoulders droop towards their tips. Perturb only the outer
    // edges so the wood and every shoot remain on the original spine.
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k += 2) {
        const at = start + j * 3 + k;
        const a = k - 1;
        E.fromBufferAttribute(p, at);
        const x = V.copy(E).sub([A, B, C][j]).dot(side);
        const curl = x * (a * rng.float(-0.29, 0.12) + roll * (j / 2 - 0.19));
        E.y += curl;
        E.addScaledVector(outward, Math.abs(curl) * -0.38);
        N.fromBufferAttribute(n, at)
          .addScaledVector(side, (k - 1) * 0.36)
          .normalize();
        p.setXYZ(at, E.x, E.y, E.z);
        n.setXYZ(at, N.x, N.y, N.z);
        c.setXYZ(at, c.getX(at) * 1.02, c.getY(at) * 1.08, c.getZ(at) * 0.93);
      }
    for (let j = 0; j < 4; j++) {
      const sign = (i + j) % 2 ? 1 : -1;
      const t = 0.15 + 0.19 * j + rng.float(-0.063, 0.077);
      bottom.copy(t < 0.5 ? A : B).lerp(t < 0.5 ? B : C, t < 0.5 ? 2 * t : 2 * t - 1);
      const sigma = rng.float(0.125, 0.271) * length;
      const toward = 0.65 + 0.053 * j;
      tip
        .copy(bottom)
        .addScaledVector(outward, sigma * toward)
        .addScaledVector(side, sign * sigma * rng.float(0.59, 1.04));
      tip.y += sigma * ((i + j * 3) % 5 > 1 ? rng.float(-1.24, -0.52) : rng.float(0.26, 0.61));
      const turn = sign * rng.float(0.43, 1.46);
      shoot(bottom, tip, rng.float(0.47, 0.93), j % 2, turn, rng.float(0.85, 1.45));
    }
  }
  // Match small section to the lower canopy, all stored in the same
  // vertex buffer and material. The same number of draw calls remains.
  for (const [attr, extra] of Object.entries({ position: points, uv: tex, normal: normals, color: tones })) {
    const orig = g.attributes[attr];
    const full = new Float32Array(orig.array.length + extra.length);
    full.set(orig.array);
    full.set(extra, orig.array.length);
    g.setAttribute(attr, new T.BufferAttribute(full, orig.itemSize));
  }
  g.setIndex([...g.index.array, ...faces]);
  g.computeBoundingSphere();
  return g;
}

// Fade subpixel density only on approach. Where the camera almost
// touches a spray, reveal the individual needles and let the player
// part it. No geometry shader, sorting or alpha blend. Far crowns
// continue to use the original material, including the shadow atlas.
export function tipMaterial(original, atlas) {
  const m = original.clone();
  m.map = atlas;
  m.color.setHex(0xeaffec);
  m.alphaTest = .34;
  const prior = original.onBeforeCompile;
  m.customProgramCacheKey = () => original.customProgramCacheKey() + '|tip';
  m.onBeforeCompile = (sh, r) => {
    prior.call(original, sh, r);
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <map_fragment>',
        `
      vec2 leafUV=vMapUv;
      vec3 toSpray=vFogWorld-cameraPosition;
      float distanceSquared=dot(toSpray,toSpray);
      float closeup=1.-smoothstep(2.25,34.,distanceSquared);
      vec4 needle=texture2D(map,leafUV,-.28*closeup);
      // Recover pigment from the narrow silhouette. Coarser
      // footprints keep the source mask at canopy distance.
      float natural=mix(.276,.486,closeup);
      float entry=smoothstep(.031,.518,distanceSquared);
      diffuseColor.a*=clamp(needle.a+.34-natural,0.,1.)*entry;
      diffuseColor.rgb*=needle.rgb;


      float lightSide=clamp(2.18*(needle.g-needle.r+.09),0.,1.);
      diffuseColor.rgb*=mix(vec3(1.),vec3(1.06,1.02,1.07),closeup*lightSide);
      diffuseColor.rgb*=vec3(1.08,1.18,1.02);
      vec3 relief=vec3(dFdx(needle.g),dFdy(needle.g),0.);
     `
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
       normal=normalize(normal+clamp(relief*2.65,vec3(-.32),vec3(.32))*closeup);
     `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
       roughnessFactor=mix(roughnessFactor,.49+.19*(1.-lightSide),closeup);
     `
      );
  };
  return m;
}
