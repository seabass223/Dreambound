import * as T from 'three';
import { Rng } from '../core/rng.js';
import { scans } from '../render/scans.js';
import { patchMaterial, thinLeaf } from '../render/materials.js';
import { atmo } from '../render/atmosphere.js';
import { curtain } from './ledgePlants.js';
import { swordFern } from './understory.js';
import { mat4 } from './builders.js';

// Place trailing vines and young ferns on the existing sculpt. One
// projection through the uphill-facing triangles finds the visible
// surface at all planting sites. The grid is transient, never a collider.
export function cracks(geometry, frame) {
  const dx = Math.cos(frame.spill),
    dz = Math.sin(frame.spill);
  const W = 128,
    H = 112,
    edge = 9,
    low = frame.g0 + 0.26;
  const X = W / (edge * 2),
    Y = H / (frame.yRim + 1 - low);
  const { position } = geometry.attributes,
    ids = geometry.index.array;
  const depth = new Float32Array(W * H).fill(-Infinity),
    slope = new Float32Array(W * H);
  const U = new Float32Array(position.count),
    V = new Float32Array(position.count),
    Z = new Float32Array(position.count);
  for (let j = 0; j < position.count; j++) {
    const x = position.getX(j) - frame.x,
      z = position.getZ(j) - frame.z;
    U[j] = (-x * dz + z * dx + edge) * X - 0.5;
    V[j] = (position.getY(j) - low) * Y - 0.5;
    Z[j] = dx * x + dz * z;
  }
  let covered = 0;
  for (let i = 0; i < ids.length; i += 3) {
    const a = ids[i],
      b = ids[i + 1],
      c = ids[i + 2];
    if (Math.max(Z[a], Z[b], Z[c]) < 2) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(U[a], U[b], U[c]))),
      x1 = Math.min(W - 1, Math.floor(Math.max(U[a], U[b], U[c]))),
      y0 = Math.max(0, Math.ceil(Math.min(V[a], V[b], V[c]))),
      y1 = Math.min(H - 1, Math.floor(Math.max(V[a], V[b], V[c])));
    if (x1 < x0 || y1 < y0) continue;
    const bx = U[b] - U[a],
      cx = U[c] - U[a],
      by = V[b] - V[a],
      cy = V[c] - V[a],
      d = bx * cy - by * cx;
    if (Math.abs(d) < 1e-7) continue;
    const dzdu = (((Z[b] - Z[a]) * cy - (Z[c] - Z[a]) * by) / d) * X;
    const dzdy = (((Z[c] - Z[a]) * bx - (Z[b] - Z[a]) * cx) / d) * Y;
    const up = -dzdy / Math.sqrt(1 + dzdu * dzdu + dzdy * dzdy);
    for (let r = y0; r <= y1; r++)
      for (let k = x0; k <= x1; k++) {
        const x = k - U[a],
          y = r - V[a],
          u = (x * cy - y * cx) / d,
          v = (y * bx - x * by) / d;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const dist = Z[a] + u * (Z[b] - Z[a]) + v * (Z[c] - Z[a]);
        const id = r * W + k;
        if (dist <= depth[id]) continue;
        if (depth[id] === -Infinity) covered++;
        depth[id] = dist;
        slope[id] = up;
      }
  }
  const rng = new Rng(8064),
    pts = [];
  for (let attempt = 0; attempt < 5200 && pts.length < 114; attempt++) {
    const j = rng.int(6, H - 3),
      i = rng.int(7, W - 8);
    const x = (i + 0.5) / X - edge,
      y = (j + 0.5) / Y + low,
      k = j * W + i;
    const d = depth[k],
      rise = slope[k];
    const side = Math.abs(x),
      drop = frame.yW - y;
    const gap = 0.765 + 0.051 * Math.max(drop, 0);
    if (side < gap + 0.39 || side > 7.27 || d < 3.2 || y > frame.yRim - 0.06 || rise < 0.05) continue;
    const behind = depth[k + W],
      approach = d - depth[k - 4 * W];
    if (!Number.isFinite(behind + approach) || approach < -0.28) continue;
    const crack = d - behind;
    if (rise < 0.35 && crack < 0.072) continue;
    // Strongest growth sits on the shelves and either side of
    // the central chute. Leave clear bands of exposed stone.
    const trend = Math.sin(2.71 * x + 0.8 * y) + Math.sin(0.76 * y - 1.56 * x);
    if (side > 4.92 && trend < 0.23) continue;
    const vine = approach > -0.11 && rise < 0.68 && (side > 2.1 || rng.next() < 0.65);
    const scale = (vine ? rng.float(0.48, 1.48) : rng.float(0.23, 1.1)) * (side < 2 ? 0.79 : 1);
    const radius = scale * (vine ? 0.415 : 0.35);
    if (side < gap + radius + 0.29) continue;
    if (pts.some((q) => (x - q.x) ** 2 + (y - q.y) ** 2 * 0.86 + (d - q.d) ** 2 < (q.radius + radius + 0.19) ** 2))
      continue;
    const hit = new T.Vector3(frame.x + d * dx - x * dz, y, frame.z + d * dz + x * dx);
    pts.push({ x, y, d, hit, radius, vine, scale, rise });
  }
  return { pts, covered };
}

// The granite joints darken around the runoff rather than tinting
// the entire stack. Moisture, lichens and streaks use world metres
// measured from this particular lip, not fixed screen coordinates.
export function granite(base, frame) {
  const mat = base.clone();
  mat.name = 'spring granite';
  mat.customProgramCacheKey = () => base.customProgramCacheKey() + '|spring';
  const flow = new T.Vector4(frame.x, frame.z, Math.cos(frame.spill), Math.sin(frame.spill));
  mat.onBeforeCompile = (sh, r) => {
    base.onBeforeCompile(sh, r);
    sh.uniforms.uSpill = { value: flow };
    sh.uniforms.uRain = atmo.uStorm;
    sh.uniforms.uHead = { value: new T.Vector3(frame.g0, frame.lipY, frame.uFoot) };
    sh.uniforms.uFelt = { value: scans.ground.map };
    sh.fragmentShader =
      'uniform sampler2D uFelt; uniform vec4 uSpill; uniform float uRain; uniform vec3 uHead;\n' +
      sh.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
        vec2 delta=vFogWorld.xz-uSpill.xy;
        float path=dot(delta,uSpill.zw);
        float edge=dot(delta,vec2(-uSpill.w,uSpill.z));
        float high=vFogWorld.y-uHead.x;
        float drop=uHead.y-vFogWorld.y;
        vec2 coord=vec2(edge+.31*path,vFogWorld.y-.53*path);
        vec2 slateUV=coord*vec2(.762,.931);
        vec2 duffUV=coord*vec2(.287,.328);
        vec3 detail=texture2D(map,slateUV).rgb;
        vec3 growth=texture2D(uFelt,duffUV).rgb;
        float ridge=.47*dbNoise(coord*.89)+.27*dbNoise(coord*2.36)+.26*dbNoise(coord*5.48);
        float face=smoothstep(1.04,4.38,path);
        float slot=abs(edge)-.63-.047*clamp(drop,0.,13.);
        float mossBand=1.-smoothstep(1.,5.6,slot);
        float ramp=smoothstep(-.81,.66,drop)*face;
        float mossLine=.19+.27*ridge+.052*sin(21.*edge+6.*ridge);
        float moisture=1.-smoothstep(.09,.835,slot+.35*(ridge-.5)-mossLine);
        float drip=.54+.24*sin(17.*edge+ridge*4.)+.15*sin(33.*edge+high*.62);
        float sheen=ramp*clamp(moisture+.36*mossBand*drip,0.,1.);
        float pool=face*(1.-smoothstep(.37,2.31,high));
        float wetness=clamp(max(sheen,pool*.84)+uRain*.54,0.,1.);
        vec3 worldN=normalize(inverseTransformDirection(normalize(vNormal),viewMatrix));
        float exposed=smoothstep(.08,.74,worldN.y);
        float mott=clamp(growth.g*2.+.51*(ridge-.45)+.34*detail.g,0.,1.);
        float moss=smoothstep(.38,.81,mott+.21*exposed+.23*pool+.24*mossBand*ramp)*(.29+.64*face);
        moss*=1.-.58*wetness;
        vec3 umber=vec3(.126,.11,.069);
        vec3 fern=vec3(.136,.157,.043);
        vec3 tint=mix(umber,fern,smoothstep(.15,.78,mott+.21*exposed));
        vec3 lichen=tint*(.41+3.0*growth.g+detail.g*1.54);
        vec3 rock=diffuseColor.rgb*mix(vec3(.90),vec3(1.89),clamp(detail*3.,0.,1.));
        float vein=sin(14.*high+3.2*coord.x+8.*ridge);
        rock*=1.+.23*vein*(1.-exposed);
        diffuseColor.rgb=mix(rock,lichen,.72*moss)*(1.-wetness*.28);
      `
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
       roughnessFactor=mix(roughnessFactor,.212+.22*ridge,wetness);
       roughnessFactor=mix(roughnessFactor,.83,moss);
     `
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
       vec3 grain=texture2D(normalMap,slateUV).rgb*2.-1.;
       vec3 axisX=vec3(-uSpill.w,0.,uSpill.z);
       vec3 bump=grain.x*axisX+grain.y*vec3(0.,1.,0.);
       bump-=worldN*dot(worldN,bump);
       normal=normalize(normal+mat3(viewMatrix)*bump*(.66-.32*exposed));
     `
        );
  };
  return mat;
}

export function addBanks(ctx, intact, geo, frame) {
  const { pts, covered } = cracks(geo, frame);
  const rng = new Rng(661);
  const group = new T.Group();
  group.name = 'spring shelves';
  intact.add(group);
  const angle = Math.PI * 0.5 - frame.spill;
  function grow(name, items, geometry, material, limit) {
    if (!items.length) return;
    const mesh = new T.InstancedMesh(geometry, material, items.length);
    mesh.name = name;
    mesh.receiveShadow = true;
    const vine = items[0].vine;
    const colour = new T.Color();
    for (let i = 0; i < items.length; i++) {
      const { hit: p, scale: s } = items[i];
      const a = angle + rng.float(-0.49, 0.49);
      mesh.setMatrixAt(
        i,
        mat4(
          p.x,
          p.y - (vine ? 0.05 : 0.07) * s,
          p.z,
          a,
          s,
          s,
          s,
          vine ? 0 : rng.float(0.28, 1.43),
          vine ? Math.PI : 0
        )
      );
      const light = rng.float(0.69, 1.14);
      mesh.setColorAt(i, colour.setRGB(light * rng.float(1.03, 1.48), light, 0.84 * light));
    }
    mesh.computeBoundingSphere();
    group.add(mesh);
    ctx.lod.add(mesh, { out: limit, name });
    return mesh;
  }
  function foliage(map, wind) {
    return thinLeaf(
      patchMaterial(
        new T.MeshStandardMaterial({
          name: 'seep foliage',
          vertexColors: true,
          map,
          alphaTest: map ? 0.4 : 0,
          side: T.DoubleSide,
          roughness: 0.76,
        }),
        { wind }
      )
    );
  }
  const ferns = pts.filter((p) => !p.vine),
    ivy = pts.filter((p) => p.vine);
  if (scans.fern)
    grow(
      'spring ferns',
      ferns,
      swordFern(new Rng(2741)),
      foliage(scans.fern, { sway: 0.16, flutter: 0.025 }),
      [22, 34]
    );
  grow('spring ivy', ivy, curtain(false), foliage(null, { sway: 0.047, flutter: 0.011 }), [26, 39]);
  return { covered, count: pts.length, ferns: ferns.length, vines: ivy.length };
}
