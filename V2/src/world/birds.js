import * as THREE from 'three';
import { rigged, updateRig, createRig } from '../render/rig.js';
import { TREE_GUST, patchMaterial } from '../render/materials.js';
import { lodScaleFor } from '../render/lod.js';
import { plumage } from './plumage.js';

const { smoothstep: ramp, clamp } = THREE.MathUtils;
// Mantle, breast and relative size. Reuse the geometry pair for
// the entire chorus, including the distant bird answering a call.
const plumages = {
  whistle: [0x398aaa, 0xec994d, 0.92],
  carol: [0x436783, 0xf08647, 1],
  trill: [0x698360, 0xfdd762, 0.84],
  chip: [0x7b5f49, 0xf3d497, 0.74],
  dove: [0x8e93a2, 0xe0c3ae, 1.24],
  flute: [0x264f56, 0xf0c455, 0.94],
  song: [0x3b7291, 0xe69354, 0.96],
};

function material(rig, uniforms) {
  const mat = patchMaterial(
    new THREE.MeshStandardMaterial({
      name: 'singer',
      vertexColors: true,
      roughness: 0.8,
      metalness: 0,
    })
  );
  return rigged(mat, rig, (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
      uniform vec4 uBranch;
      uniform vec3 uWing;
      uniform vec3 uBib;
      varying vec4 vFeather;`
      )
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
      if (uv.x > 0.5) vColor.rgb *= (uv.x > 1.5 ? uBib : uWing);
      vFeather=vec4(position,uv.x);`
      )
      .replace(
        'transformed = rigPoint(transformed);',
        `transformed = rigPoint(transformed);
      {
        vec3 wb=vec3(uBranch.x,0.,uBranch.y);
        ${TREE_GUST}
        vec3 offset=vec3(push.x, -dot(push,push)*.08*uBranch.w, push.y) * uBranch.z;
        mat3 rot=mat3(modelMatrix);
        transformed+=transpose(rot)*offset/dot(rot[0],rot[0]);
      }`
      );
    // Fade with the supporting branches, including when looking
    // through optics or using the lowest vegetation distance.
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
       varying vec4 vFeather;
       uniform float uVisible;
       float barb(vec2 p) {
         vec3 a=fract(vec3(p.xyx)*vec3(.10213,.11369,.13787));
         a+=dot(a,a.yzx+19.19);
         return fract((a.x+a.y)*a.z);
       }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Two scales of feathering. Attach fine vanes to the resting
         // mesh so they follow the rig. Fade the linework before it
         // falls below the sampling limit at normal walking distance.
         vec3 p=vFeather.xyz*1000.;
         float pixel=length(fwidth(p));
         float fine=1.-smoothstep(.9,4.2,pixel);
         if(fine>0. && p.y>53.){
           float angle=atan(p.x,p.y-94.);
           vec2 arc=vec2(p.z*.059+angle*.26,angle*6.8+p.z*.032);
           if(p.y>122. && p.z>6.)arc=vec2(p.y*.106,atan(p.x,p.z-34.)*5.7);
           float stripe=floor(arc.x);
           arc.y+=stripe*.53;
           vec2 cell=fract(arc);
           float book=barb(floor(arc));
           float edge=smoothstep(.3,.97,cell.x+.57*abs(cell.y-.5));
           float vane=barb(floor(vec2((arc.y+.46*arc.x)*4.1,arc.x*2.)));
           float pigment=1.+(book-.5)*.18+(edge-.5)*.115+(vane-.5)*.26;
           float paint=clamp(vFeather.w,0.,1.);
           diffuseColor.rgb*=mix(1.,pigment,(.26+.74*paint)*fine);
         }`
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
       if(uVisible<1. && fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))))>=uVisible) discard;`
      );
  });
}

function voice(fine, mid) {
  const rig = createRig();
  rig.parts = fine.rig.parts;
  const d = fine.driver;
  const uniforms = {
    uBranch: { value: new THREE.Vector4() },
    uVisible: { value: 1 },
    uWing: { value: new THREE.Color() },
    uBib: { value: new THREE.Color() },
  };
  const mesh = new THREE.Mesh(mid.geo, material(rig, uniforms));
  mesh.name = 'canopy songbird';
  mesh.visible = false;
  mesh.receiveShadow = true;
  const angle = (j, a) => (rig.uRigP.value[j].w = a);
  const slide = (j, x, y, z) => rig.uRigT.value[j].set(x, y, z, 0);
  function pose(now, singer, elapsed, rate, distance) {
    const { perch, kind } = singer;
    const [mantle, bib, size] = plumages[kind.name] || plumages.song;
    const age = now - singer.born;
    const phase = perch.turn + perch.pos.z * 0.73;
    const takeoff = elapsed !== null;
    const flight = takeoff ? Math.max(elapsed, 0) : 0;
    const onWing = flight * rate;
    // Arrive on a braking upstroke before the first phrase. The
    // voice starts fifty milliseconds after scheduling.
    const arrival = takeoff ? 0 : 1 - ramp(age, 0, 0.27);
    const lift = takeoff ? ramp(elapsed, -0.025, 0.155) : arrival;
    const spread = takeoff ? ramp(elapsed, -0.055, 0.079) : arrival;
    const fall = takeoff ? ramp(elapsed, -0.16, -0.035) * (1 - lift) : 0;
    const beat = onWing * 43 + 0.37 * Math.sin(onWing * 12);
    const stroke = takeoff ? Math.cos(beat + 0.44) : Math.cos(age * 31);
    const pump = takeoff ? Math.sin(beat - 0.28) : 0;
    const bank = 0.46 * Math.sin(flight * 2.3) * lift;
    let call = 0;
    if (!takeoff && singer.notes)
      for (const note of singer.notes) {
        const [a, b, l] = note;
        if (now < a - 0.037) break;
        if (now > b + 0.029) continue;
        call = Math.max(
          call,
          clamp(l, 0, 0.96) * ramp(now, a - 0.037, a + 0.012) * (1 - ramp(now, b - 0.029, b + 0.029))
        );
      }
    const breath = Math.sin(phase + now * 7.1);
    const pause = Math.sin(0.3 + 2.3 * now + phase) + 0.46 * Math.sin(4.2 * now);
    const look = clamp(pause * 1.75, -1, 1);
    const flick = ramp(Math.cos(6.3 * now + phase), 0.61, 0.99);
    const blink = ramp(Math.cos(3.88 * now + phase), 0.988, 0.9998);
    angle(d.neck, 0.57 * look * (1 - lift) * (1 - 0.66 * call));
    angle(d.head, (0.18 * Math.cos(phase + now * 2.19) - 0.53 * call + 0.09 * flick) * (1 - lift) - 0.54 * lift);
    angle(d.jaw, 0.36 * call);
    slide(d.throat, 0, -0.004 * call - 0.0009 * breath, 0.005 * call);
    slide(d['lids1'], -0.0045 * blink, 0, 0);
    slide(d['lids-1'], 0.0045 * blink, 0, 0);
    angle(d.tail, -0.1 + 0.06 * breath + 0.36 * flick * (1 - lift) - 0.25 * lift);
    angle(d.body, 0.04 * breath - 0.066 * call + 0.22 * fall + 0.54 * lift);
    slide(d.body, 0, 0.002 * breath - 0.015 * fall, 0);
    for (const s of [-1, 1]) {
      const dh = 0.016 * s * perch.grade;
      const foot = d['foot' + s];
      // Absorb slope in the legs so both sets of claws meet the twig.
      slide(foot, 0, dh * (1 - lift) + 0.007 * lift, 0);
      angle(foot, 1.8 * lift);
      angle(d['flap' + s], s * lift * (stroke * 1.08 + 0.075));
      angle(d['spread' + s], -s * spread * 1.51);
      angle(d['twist' + s], -s * spread * (1.41 + pump * 0.32));
    }
    updateRig(rig);
    uniforms.uWing.value.setHex(mantle);
    uniforms.uBib.value.setHex(bib);
    uniforms.uBranch.value.copy(perch.wind);
    uniforms.uBranch.value.z *= 1 - ramp(flight, 0, 0.22);
    uniforms.uVisible.value =
      (1 - ramp(distance, 12.2, 17.4)) * (1 - ramp(flight, 1.08, 1.68)) * (takeoff ? 1 : ramp(age, 0, 0.1));
    mesh.visible = uniforms.uVisible.value > 0;
    mesh.geometry = distance < (mesh.geometry === fine.geo ? 5.3 : 4.7) ? fine.geo : mid.geo;
    mesh.scale.setScalar(size);
    const rise = flight * (3.5 + 0.9 * flight) + 0.021 * pump * lift;
    const run = flight * (3.6 + flight * 1.35) - arrival * 0.41;
    const yaw = perch.turn + bank * 0.61;
    mesh.position.copy(perch.pos);
    mesh.position.x += Math.sin(yaw) * run;
    mesh.position.z += Math.cos(yaw) * run;
    mesh.position.y += rise + arrival * 0.22;
    mesh.rotation.set(-lift * 0.19, yaw + bank * 0.46, -bank, 'YXZ');
    return call;
  }
  return { mesh, pose, uniforms, rig, driver: d };
}

export function choosePerch(list, center, candidate, singers, rival) {
  let best = null,
    score = Infinity;
  const bearing = Math.atan2(candidate.x - center.x, candidate.z - center.z);
  const close = !rival && (!singers.length || candidate.distanceToSquared(center) < 24 * 24);
  const target = close ? 6.5 : candidate.distanceTo(center);
  for (const p of list) {
    const { pos, turn } = p;
    const dx = center.x - pos.x,
      dz = center.z - pos.z;
    const flat = Math.sqrt(dx * dx + dz * dz);
    if (flat < (rival ? 18 : 2.4) || flat > (rival ? 62 : 51) || Math.abs(pos.y - center.y) > 16) continue;
    const faces = (dx * Math.sin(turn) + dz * Math.cos(turn)) / flat;
    const error = (flat - target) ** 2 + (Math.abs(pos.y - center.y - 4) * 0.77) ** 2;
    if (error > score) continue;
    if (singers.some((s) => s.pos.distanceToSquared(pos) < 64)) continue;
    const cost =
      error +
      Math.max(0, 0.28 - faces) * 52 +
      Math.max(0, faces - 0.86) * 16 +
      (1 + Math.cos(Math.atan2(dx, dz) - bearing)) * (close ? 13 : 100);
    if (cost < score) {
      score = cost;
      best = p;
    }
  }
  return best;
}

export function woodlandBirds(ctx, parent) {
  const { audio, forest, camera, house, stacks, lod } = ctx;
  const pool = [];
  const tree = forest.roosts.filter(
    ({ pos }) => Math.hypot(pos.x - stacks.dome.cx, pos.z - stacks.dome.cz) > house.domeR + 2.2
  );
  audio.pickPerch = (center, candidate, singers, rival) => choosePerch(tree, center, candidate, singers, rival);
  const fine = plumage(true),
    mid = plumage(false);
  function recruit() {
    const bird = voice(fine, mid);
    pool.push(bird);
    parent.add(bird.mesh);
    return bird;
  }
  // Put both buffers in the preload traversal. The birds share
  // geometry and the same shader program across voices.
  recruit().mesh.geometry = fine.geo;
  recruit();
  return {
    pool,
    tree,
    update(under) {
      if (!audio.ctx) return;
      const now = audio.now();
      const zoom = lodScaleFor(camera);
      const scale = zoom * (1 + (lod.field - 1) * ramp(zoom, 0.13, 0.78));
      for (const v of pool) {
        v.mesh.visible = false;
        if (!v.s) continue;
        if (v.launch === null && !audio.singers.includes(v.s)) {
          v.launch = now + 0.135;
          if (!under && camera.position.distanceToSquared(v.s.pos) < 324)
            v.rate = audio.field?.flutter(v.s.pos, v.launch) ?? 1;
        }
        if (v.launch !== null && now - v.launch > 1.68) v.s = null;
      }
      if (under) return;
      for (const s of audio.singers) {
        if (
          !s.perch ||
          camera.position.distanceToSquared(s.pos) * scale * scale > 18 * 18 ||
          pool.some((v) => v.s === s)
        )
          continue;
        const v = pool.find((v) => !v.s) || (pool.length < 5 ? recruit() : null);
        if (v) Object.assign(v, { s, launch: null, rate: 1 });
      }
      for (const v of pool) {
        if (!v.s) continue;
        const d = camera.position.distanceTo(v.s.pos) * scale;
        if (d < 17.4) v.pose(now, v.s, v.launch === null ? null : now - v.launch, v.rate, d);
      }
    },
  };
}
