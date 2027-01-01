import {portalRibs} from './portal.js';
import {scans} from '../render/scans.js';
import { Rng } from '../core/rng.js';
import { stampPanel, seatKnobs } from './switchgear.js';
import { FACE,GLASS,headOn,metalCase,enamel,engrave,glassBulb } from '../render/generator.js';
import { mineralLod } from '../render/mineralLod.js';
import { seepage } from './seepage.js';
import { growMinerals } from './flowstone.js';
import { ModelMapLoader, shareMap, localMap } from '../render/modelMaps.js';
import { caveSurface } from '../render/caveSurface.js';
import * as THREE from 'three';
import { GLTFLoader } from '../render/gltf.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchMaterial } from '../render/materials.js';
import { rigged, UV_VERT, createRig, updateRig, collectParts, partIndex } from '../render/rig.js';

// The underground hub, its four tunnels and the generator that powers them, modeled in Blender
// (tools/blender/cave_design.py). Four power lines run from the generator to the four elevators; the switch
// panel turns each line's lamps (and its elevator) on and off.
//
// The lighting is baked into two lightmaps, one channel per line plus the generator's own lamps and AO, and
// the shaders weight those channels by the line states, so switching a line is instant and needs no lights.
// Baked lighting keeps the cavern to seven material draws. The wet rock
// shader also uses the closest fixtures and a single batch of dust.

export const LINES = ['tower', 'mountain', 'rocks', 'dome'];   // panel order, left to right

export async function loadCave() {
  const loader = new GLTFLoader();
  const tl = new ModelMapLoader();
  const base = import.meta.env.BASE_URL + 'models/';
  const [gltf, lm0, lm1, rock, paint, grime] = await Promise.all([
    loader.loadAsync(base + 'cave.glb'),
    ...['cave_lm0.png', 'cave_lm1.png', 'cave_rock.png', 'cave_paint.png', 'cave_grime.png'].map((f) => tl.loadAsync(base + f)),
  ]);
  for (const t of [lm0, lm1]) {
    t.flipY = false;
    t.colorSpace = THREE.NoColorSpace;
    // An atlas of many small charts: mipmaps would bleed neighbouring charts together at a distance.
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
  }
  for (const t of [rock, paint, grime]) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
  }
  return { gltf, lm0, lm1, rock, paint, grime };
}

// ---------------------------------------------------------------- shaders
const LIGHT_VERT = /* glsl */ `
attribute vec2 aLmUv;
varying vec2 vLmUv;
varying vec3 vCaveP;
varying vec3 vCaveN;
`;
const LIGHT_FRAG = /* glsl */ `
uniform sampler2D uLm0, uLm1, uTex;
uniform vec4 uScale, uLine;
uniform vec3 uFloor;
uniform float uHubS, uGain, uAmb, uTexScale;
varying vec2 vLmUv;
varying vec3 vCaveP;
varying vec3 vCaveN;
// Channels: lm0 = (tower, mountain, rocks), lm1 = (dome, generator lamps, AO); light is stored sqrt-encoded.
vec3 caveLight() {
  vec3 a = texture2D(uLm0, vLmUv).rgb;
  vec3 b = texture2D(uLm1, vLmUv).rgb;
  a *= a;
  float L = dot(a * uScale.xyz, uLine.xyz) + b.r * b.r * uScale.w * uLine.w + b.g * b.g * uHubS;
  return vec3(1.0, 0.76, 0.52) * L * uGain + vec3(0.55, 0.62, 0.75) * uAmb * b.b;
}
vec3 triplanar(sampler2D t, float s) {
  vec3 w = pow(abs(normalize(vCaveN)), vec3(8.0));
  w /= w.x + w.y + w.z;
  vec3 p = vCaveP * s;
  return texture2D(t, p.zy).rgb * w.x + texture2D(t, p.xz).rgb * w.y + texture2D(t, p.xy).rgb * w.z;
}
`;

// Lamps by kind (packed in the UVs): 0 random, 1 steady, 3 chatter, 10+i switch i's bulb, 20+i line i's lamps.
const LAMP_FRAG = /* glsl */ `
uniform vec4 uLine, uSw;
float pick4(vec4 v, float i) { return i < 0.5 ? v.x : i < 1.5 ? v.y : i < 2.5 ? v.z : v.w; }
vec3 lampGlow(vec2 u) {
  float id = floor(u.x), kind = floor(u.y);
  float t = uObsTime;
  if (kind > 19.5) return vec3(1.0, 0.8, 0.55) * mix(0.02, 2.2, pick4(uLine, kind - 20.0));
  if (kind > 9.5) return vec3(1.0, 0.5, 0.14) * mix(0.025, 3.0, pick4(uSw, kind - 10.0));
  float v;
  if (kind < 0.5) { float period = 0.5 + oh1(id) * 2.5; v = step(0.4, oh(vec2(id, floor(t / period + oh1(id + 5.0))))); }
  else if (kind < 1.5) v = 0.94 + 0.06 * sin(t * 3.0 + id);
  else v = step(0.5, oh(vec2(id, floor(t * 9.0 + oh1(id) * 3.0))));
  vec3 c = kind > 0.5 && kind < 1.5 ? vec3(1.0, 0.82, 0.58) : (oh1(id) < 0.5 ? vec3(0.35, 1.0, 0.3) : vec3(1.0, 0.22, 0.12));
  return c * mix(0.04, 2.4, v);
}
`;

// ---------------------------------------------------------------- placement
export function placeCave(ctx, asset, { origin, group, collider }) {
  const { gltf, lm0, lm1 } = asset;
  const src = gltf.scene;
  src.updateMatrixWorld(true);
  const root = new THREE.Group();
  root.position.copy(origin);
  group.add(root);
  root.updateMatrixWorld(true);

  const rig = createRig();
  const { parts, partOf, nodes } = collectParts(src, rig, 'cave');

  // ---- geometry: bake node transforms, tag parts, merge by material; the rock doubles as the collider ----
  const groups = {};
  const cm = new THREE.Matrix4();
  src.traverse((o) => {
    if (!o.isMesh) return;
    const name = (o.material?.name || '').replace(/^cave_/, '');
    if (o.name.startsWith('COLLIDER') || name === 'collider') {
      collider.addGeometry(o.geometry, cm.multiplyMatrices(root.matrixWorld, o.matrixWorld));
      return;
    }
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    if (name === 'rock') collider.addGeometry(g, root.matrixWorld);
    const n = g.attributes.position.count;
    g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(partIndex(o, partOf)), 1));
    if (g.attributes.uv1) { g.setAttribute('aLmUv', g.attributes.uv1); g.deleteAttribute('uv1'); }
    for (const k of Object.keys(g.attributes)) if (k.startsWith('uv') && k !== 'uv') g.deleteAttribute(k);
    if(name === 'plain' && g.attributes.position.count>2000)seatKnobs(g);
    (groups[name] ||= []).push(g);
  });

  // No separate draw, pivot, collider or interaction targets are
  // needed for the fabricated switchgear. Share the metal batch.
  if(groups.metal?.length && parts.some(p=>p?.driver==='sw3')) {
    groups.metal.push(stampPanel(parts,groups.metal[0]));
    for(let i=0;i<4;i++)groups.metal.push(portalRibs(groups.metal[0],i));
  }

  // ---- materials ----
  const meta = nodes.META?.userData || {};
  const time = { value: 0 }, one = { value: 1 };
  const U = {
    uFloor: { value: root.position },
    uLm0: { value: lm0 }, uLm1: { value: lm1 },
    uScale: { value: new THREE.Vector4(meta.lm_tower ?? 1, meta.lm_mountain ?? 1, meta.lm_rocks ?? 1, meta.lm_dome ?? 1) },
    uHubS: { value: meta.lm_hub ?? 1 },
    uLine: { value: new THREE.Vector4() },
    uSw: { value: new THREE.Vector4() },
    uGain: { value: 2.6 }, uAmb: { value: 0.07 },
    uAmp: { value: 1 },
  };
  U.uScuff={value:shareMap('cave',ctx.endPropsAsset?.steel || asset.grime)};
  U.uScuffN={value:shareMap('cave',ctx.endPropsAsset?.steelN || asset.grime)};
  U.uCast={value:shareMap('cave',scans.plaster?.map || asset.grime)};
  const mineral = caveSurface(ctx,root,groups.lamps,time,U);
  const lit = (name, tex, scale, albedo) => rigged(patchMaterial(new THREE.MeshBasicMaterial({ vertexColors: true, name: 'cave_' + name })), rig, (sh) => {
    Object.assign(sh.uniforms, U, { uTex: { value: tex }, uTexScale: { value: scale }, uObsTime: time, uObsK: one });
    if (name === 'poster') UV_VERT(sh, '');
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + LIGHT_VERT)
      .replace('transformed = rigPoint(transformed);', `transformed = rigPoint(transformed);
        vLmUv = aLmUv;
        // Keep the detail maps in local metres. The underground
        // origin is 2.4 km below the sea of clouds.
        vCaveP = transformed;
        vCaveN = rigDir(normal);`);
    const wet = name === 'rock' && mineral;
    const finish = ['paint','metal','plain'].includes(name);
    const appearance = wet ? 'grotto(vColor.rgb)' : finish ? metalCase(sh,name)
      : name === 'poster' ? enamel(sh) : albedo + ' * vColor.rgb * caveLight()';
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + LIGHT_FRAG)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = ${appearance};`);
    if(wet) mineral.patch(sh);

  });
  const M = {
    rock: lit('rock', asset.rock, 0.42, 'triplanar(uTex, uTexScale)'),
    paint: lit('paint', asset.paint, 0.9),
    plain: lit('plain', asset.grime, 0.7),

    metal: lit('metal', asset.grime, 1.3),
    poster: lit('poster', localMap('cave',engrave(THREE,Rng)), 1),
    lamps: rigged(new THREE.MeshBasicMaterial({ vertexColors: true, name: 'cave_lamps' }), rig, (sh) => {
      Object.assign(sh.uniforms, { uLine: U.uLine, uSw: U.uSw, uObsTime: time, uObsK: one });
      UV_VERT(sh, LAMP_FRAG);
      glassBulb(sh,root.position);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vColor.rgb * pilotGlass(vObsUv);');
    }),
    screen: rigged(new THREE.MeshBasicMaterial({ vertexColors: true, name: 'cave_screen' }), rig, (sh) => {
      Object.assign(sh.uniforms, { uAmp: U.uAmp, uObsTime: time, uObsK: one });
      UV_VERT(sh, GLASS + FACE);
      headOn(sh);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = scope(vObsUv);');
    }),
  };
  for (const [key, geos] of Object.entries(groups)) {
    const mat = M[key];
    if (!mat) { console.warn('cave: no material for', key); continue; }
    const geo = mergeGeometries(geos, false);
    if (!geo) { console.warn('cave: could not merge', key); continue; }
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    mesh.name = 'cave_' + key;
    root.add(mesh);
  }

  // ---- markers ----
  const wp = (name) => nodes[name] ? root.localToWorld(nodes[name].getWorldPosition(new THREE.Vector3())) : null;
  const stations = {};
  for (const line of LINES) {
    const n = nodes['STATION_' + line];
    if (!n) continue;
    stations[line] = { pos: wp('STATION_' + line), rotY: n.userData.rotY ?? 0, doorLamp: wp('DOORLAMP_' + line) };
  }

  // The collar of broken stone and calcite is visual. Collision and
  // the original floor, ceiling and seven material batches stay intact.
  let drops, crystals;
  if(mineral && groups.rock?.length) {
    const {geo,stone,fans,parts:relief} = growMinerals(groups.rock[0],Object.values(stations).map(({pos})=>root.worldToLocal(pos.clone())));
    const trimmings = new THREE.Mesh(geo,M.rock);
    trimmings.name='flowstone';
    trimmings.userData.deposits=stone;
    trimmings.matrixAutoUpdate=false;
    root.add(trimmings);
    crystals=mineralLod(ctx,trimmings,relief);
    drops=seepage(ctx,root,groups.rock[0],fans,U);
  }

  // ---- power: the switches, the lines, the elevators ----
  const sw = ctx.state.switches = [false, false, false, true];    // the Dome line is live when you first come down
  ctx.power = {};
  const level = [0, 0, 0, 0];     // lamp brightness per line (flickers as it comes up)
  const since = [9, 9, 9, 9];     // seconds since each line switched on
  const lever = [0, 0, 0, 0];
  const syncPower = () => LINES.forEach((l, i) => { ctx.power[l] = sw[i]; });
  syncPower();
  const leverParts = LINES.map((_, i) => parts.findIndex((q) => q && q.driver === 'sw' + i));
  const needleParts = [0, 1, 2, 3].map((i) => parts.findIndex((q) => q && q.driver === 'm' + i));
  sw.forEach((on, i) => { lever[i] = on ? -0.6 : 0.6; since[i] = 9; });

  const proxyGeo = new THREE.BoxGeometry(0.5, 0.75, 0.6);
  const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  const switches = [];
  for (let i = 0; i < 4; i++) {
    const p = wp('SWITCH_' + i);
    if (!p) continue;
    const m = new THREE.Mesh(proxyGeo, proxyMat);
    m.position.copy(p);
    m.rotation.y = Math.atan2(-Math.cos(Math.PI * 95 / 180), -Math.sin(Math.PI * 95 / 180));
    group.add(m);
    switches[i] = ctx.interact.add({
      name: 'generator-switch:' + i, meshes: [m], range: 2.6, exact: true,
      onPress: () => {
        sw[i] = !sw[i];
        since[i] = 0;
        syncPower();
        ctx.audio?.play('breaker', { pos: p, on: sw[i] });
        ctx.onSwitches?.(sw);
      },
    });
  }

  // While a line is live, its door lamp lights the elevator's (standard-material, metal) plate and doors. The
  // pool light sits out in front of the plate, where the baked lamp's light on the tunnel floor would bounce from.
  for (const [i, line] of LINES.entries()) {
    const st = stations[line];
    if (!st) continue;
    const back = new THREE.Vector3(Math.sin(st.rotY), 0, Math.cos(st.rotY));
    ctx.lightPool.add({
      center: st.pos.clone(), radius: 8,
      lights: [{ pos: st.pos.clone().addScaledVector(back, 2.2).setY(st.pos.y + 2.5), color: new THREE.Color(1, 0.8, 0.6), distance: 11, intensity: () => level[i] * 8 }],
    });
  }

  const genPos = wp('GEN_sound');
  if (genPos) ctx.audio?.registerEmitter?.('generator', genPos, 'tunnel');

  let t = 0, amp = 1;
  ctx.updaters.push((dt) => {
    if (!group.visible) return;
    t += dt;
    time.value = t;
    let nOn = 0;
    for (let i = 0; i < 4; i++) {
      since[i] += dt;
      if (sw[i]) {
        nOn++;
        // Filament lamps catching: a few quick stutters, then full.
        const s = since[i];
        level[i] = s > 0.35 ? 1 : (Math.sin(s * 90 + i) > -0.2 ? 0.55 + 0.45 * Math.random() : 0.12);
      } else {
        level[i] = 0;
      }
      lever[i] += ((sw[i] ? -0.6 : 0.6) - lever[i]) * Math.min(1, dt * 28);
      if (leverParts[i] > 0) rig.uRigP.value[leverParts[i]].w = lever[i];
    }
    U.uLine.value.set(level[0], level[1], level[2], level[3]);
    if (root.visible) mineral?.update();
    drops?.update(dt,root.visible);
    U.uSw.value.set(+sw[0], +sw[1], +sw[2], +sw[3]);
    amp += (1 - 0.2 * nOn - amp) * Math.min(1, dt * 3);
    U.uAmp.value = amp;
    if (ctx.audio) ctx.audio.genLoad = nOn / 4;
    // Meters: voltage sags and current climbs with load; everything trembles with the engine.
    const jit = (k) => Math.sin(t * (7.1 + k * 2.3)) * 0.012 + Math.sin(t * (23.0 + k)) * 0.006;
    const needles = [
      -0.12 + (1 - amp) * 0.4 + jit(0),
      0.72 - nOn * 0.33 + jit(1),
      -0.02 + Math.sin(t * 0.4) * 0.03 + jit(2),
      0.35 - nOn * 0.08 + Math.sin(t * 0.07) * 0.05 + jit(3),
    ];
    needles.forEach((a, k) => { if (needleParts[k] > 0) rig.uRigP.value[needleParts[k]].w = a; });
    updateRig(rig);
  });

  return { root, stations, switches, drops, crystals, power: ctx.power, genPos, center: wp('GEN_center'), uniforms: U };
}
