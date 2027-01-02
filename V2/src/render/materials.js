import { bank, BANK_LIGHT, SOLAR_GLSL } from './cloudBank.js';
import { HIGHLAND_AIR } from './glsl.js';
import { brush, BRUSH_PARS, BRUSH_VERT } from './brush.js';
import { scans } from './scans.js';
import * as THREE from 'three';
import { atmo } from './atmosphere.js';
import { Textures } from './textures.js';
import { CLOUD_DECK_Y } from '../config.js';

// The interiors (the cabin, the observatory, the Tower bunker, the mine adit) as masks of a world point, from their
// atmo uniforms: interiorMask(p) is 1 inside, 0 outside. Shared by the fog below and the storm's rain (render/storm.js),
// which keeps out of them.
export const INTERIOR_GLSL = /* glsl */ `
uniform vec4 uIntA;
uniform vec4 uIntB;
uniform vec4 uObsA;
uniform vec4 uObsB;
uniform vec4 uBunA, uBunB, uBunC, uBunD;
uniform vec4 uMineA, uMineB;
// Return interior coverage and depth into the bunker. Test horizontal
// bounds first. Only the room containing a fragment needs the roof curve,
// stair coordinates or mine falloff. Bounds include every feathered edge.
// Use horizontal tests for the bunker. Its mask goes below the stairwell.
// The four-centimetre transition uses the difference of the rounded
// endpoints. Negating the slope in smoothstep moves the leaf cut by a
// fragment on some backends. Reversed smoothstep edges are undefined.
float edgeUnder(float roofY, float y) {
  float f = clamp((y - roofY) / ((roofY - 0.04) - roofY), 0.0, 1.0);
  return f*f*(3.0 - 2.0*f);
}
vec2 roomLighting(vec3 p) {
  float m = 0.0, dark = 0.0;
  if (p.x > uIntA.x && p.x < uIntA.z && p.z > uIntA.y && p.z < uIntA.w) {
    float hd = (uIntA.w - uIntA.y) * 0.5;
    float roofY = mix(uIntB.z, uIntB.y, clamp(abs(p.z - uIntB.w) / hd, 0.0, 1.0)) + 0.03;
    m = smoothstep(uIntA.x, uIntA.x + 0.12, p.x) * smoothstep(-uIntA.z, -uIntA.z + 0.12, -p.x)
      * smoothstep(uIntA.y, uIntA.y + 0.12, p.z) * smoothstep(-uIntA.w, -uIntA.w + 0.12, -p.z)
      * step(uIntB.x - 0.3, p.y) * edgeUnder(roofY, p.y);
  }
  // Observatory, measured from the centre of its drum.
  vec2 obs = p.xz - uObsA.xy;
  float bound = max(uObsA.z, uObsB.z) + 0.2;
  if (uObsB.w > 0.5 && dot(obs,obs) < bound * bound) {
    float r = length(obs);
    float drum = smoothstep(-uObsA.z - 0.12, -uObsA.z - 0.05, -r) * step(uObsA.w - 0.3, p.y) * step(p.y, uObsB.x + 0.1);
    float dome = smoothstep(-uObsB.z + 0.035, -uObsB.z + 0.045, -distance(p, vec3(uObsA.x, uObsB.y, uObsA.y))) * step(uObsB.x - 0.2, p.y);
    m = max(m, max(drum, dome));
  }
  // uBunA.xy and uMineA.xy are cos and sin of their frame yaw.
  vec2 d = p.xz - uBunA.zw;
  float hwB = max(uBunC.x,uBunC.z) + 0.1;
  if (uBunD.y >= 0.5 && dot(d,d) < hwB*hwB + uBunD.x*uBunD.x + 0.1) {
    float lx = d.x * uBunA.x - d.y * uBunA.y, lz = d.x * uBunA.y + d.y * uBunA.x, ly = p.y - uBunB.x;
    float room = step(uBunC.y, lz);
    float hw = mix(uBunC.x, uBunC.z, room) + 0.06;
    float ceiling = mix(uBunB.y - max(0.0, lz - uBunB.z) * uBunB.w, uBunC.w, room) + 0.05;
    float inside = step(abs(lx), hw) * step(0.12, lz) * step(lz, uBunD.x) * step(ly, ceiling);
    m = max(m,inside);
    if (uBunD.w > uBunD.z) dark = inside * smoothstep(uBunD.z, uBunD.w, lz);
  }
  // The mine's local +z points out of the portal. A 1.75 m half-width,
  // 0.3 m apron and full depth fit in this circle at any yaw.
  d = p.xz - uMineA.zw;
  if (uMineB.w >= 0.5 && dot(d,d) < uMineB.z*uMineB.z + 3.3) {
    float lx = d.x * uMineA.x - d.y * uMineA.y, lz = d.x * uMineA.y + d.y * uMineA.x, ly = p.y - uMineB.x;
    float adit = step(abs(lx), 1.75) * smoothstep(-0.3, 1.6, -lz) * step(-uMineB.z, lz) * step(-0.4, ly) * step(ly, uMineB.y);
    m = max(m,adit);
  }
  return vec2(m,dark);
}
float interiorMask(vec3 p) { return roomLighting(p).x; }

`;

// Aerial-perspective fog: color follows the sky gradient by view azimuth and thickens toward the cloud deck.
const FOG_PARS_FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uHorizonAway;
uniform vec3 uHorizonSun;
uniform vec3 uSunGlow;
uniform float uUnderground;
uniform float uFogDensity;
uniform vec3 uCloudColor;
uniform float uTime;
uniform float uFogLow;
uniform vec3 uFogTint;
${BANK_LIGHT}
${HIGHLAND_AIR}
${INTERIOR_GLSL}
varying vec3 vFogWorld;
float dbHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float dbNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(dbHash(i), dbHash(i + vec2(1, 0)), u.x), mix(dbHash(i + vec2(0, 1)), dbHash(i + vec2(1, 1)), u.x), u.y);
}
`;

const FOG_FRAG = /* glsl */ `
{
  vec3 fv = vFogWorld - cameraPosition;
  float fd = length(fv);
  vec3 fdir = fv / max(fd, 1e-4);
  float low = 1.0 - smoothstep(-300.0, -30.0, vFogWorld.y);
  float dens = uFogDensity * (1.0 + uFogLow * low);
  float ff = 1.0 - exp(-pow(dens * fd, 1.35));
  vec3 fcol;
  if (uUnderground > 0.5) {
    fcol = vec3(0.0);
  } else {
    vec2 d2 = normalize(fdir.xz + 1e-5);
    vec2 s2 = normalize(uSunDir.xz + 1e-5);
    float toward = pow(dot(d2, s2) * 0.5 + 0.5, 3.0);
    fcol = mix(uHorizonAway, uHorizonSun, toward) * 0.8 + uZenith * 0.12;
    fcol += uSunGlow * pow(max(dot(fdir, uSunDir), 0.0), 10.0) * 0.18;
    gl_FragColor.rgb = highlandAir(gl_FragColor.rgb, fdir, fd, vFogWorld.y, fcol);
    fcol *= uFogTint;
  }
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fcol, clamp(ff, 0.0, 1.0));
  // Cliffs dissolve into the cloud sea as they descend toward it.
  if (uUnderground < 0.5 && vFogWorld.y < ${(CLOUD_DECK_Y + 300).toFixed(1)}) {
    // Billowy, drifting boundary rather than a flat gradient.
    vec2 q = vec2(vFogWorld.x + vFogWorld.z * 0.6, vFogWorld.y * 1.4 + vFogWorld.z * 0.3) * 0.018 + vec2(uTime * 0.03, -uTime * 0.012);
    float n = dbNoise(q) * 0.6 + dbNoise(q * 2.3 + 7.1) * 0.3 + dbNoise(q * 5.1 - 3.0) * 0.1;
    float y = vFogWorld.y + (n - 0.5) * 140.0;
    float deck = 1.-smoothstep(${(CLOUD_DECK_Y + 90).toFixed(1)}, ${(CLOUD_DECK_Y + 250).toFixed(1)}, y);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uCloudColor, deck);
  }
}
`;

const FOG_VERT = /* glsl */ `
{
  vec4 fogWP = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  fogWP = instanceMatrix * fogWP;
  #endif
  vFogWorld = (modelMatrix * fogWP).xyz;
}
`;

export const TREE_GUST = /* glsl */ `
  float t = uTime;
  float ph = fract(sin(dot(wb.xz, vec2(12.9898, 78.233))) * 43758.5453);
  // Layered, non-harmonic gusts traveling across the world: mostly calm with irregular pushes.
  float g = sin(t * 0.31 + wb.x * 0.011 + wb.z * 0.007) * 0.5
          + sin(t * 0.53 - wb.z * 0.015 + 1.7) * 0.3
          + sin(t * 0.97 + wb.x * 0.021 + ph * 6.28) * 0.2;
  g = g * 0.5 + 0.5;
  g = g * g * g;
  vec2 w = uWind * (0.15 + g * 0.85);
  vec2 jitter = vec2(sin(t * (1.1 + ph * 0.6) + ph * 20.0), cos(t * (0.9 + ph * 0.5) + ph * 13.0)) * (0.18 + g * 0.35);
  vec2 push = (w + jitter * 0.35) * uWindAmp;   // uWindAmp: the storm's harder sway (render/storm.js)
`;

const WIND_VERT = /* glsl */ `
{
  vec3 iPos = vec3(0.0);
  mat3 iRot = mat3(1.0);
  #ifdef USE_INSTANCING
  iPos = instanceMatrix[3].xyz;
  iRot = mat3(instanceMatrix);
  #endif
  vec3 wb = (modelMatrix * vec4(iPos, 1.0)).xyz;
  ${TREE_GUST}
  float hgt = max(position.y, 0.0);
  float bend = hgt * hgt * uSwayAmount;
  vec3 worldPush = vec3(push.x, 0.0, push.y) * bend;
  float s2 = max(dot(iRot[0], iRot[0]), 1e-4);
  vec3 localPush = (transpose(iRot) * worldPush) / s2;
  transformed += localPush;
  transformed.y -= dot(push, push) * bend * 0.08;
  #ifdef FLUTTER
  float fl = sin(t * (5.0 + ph * 3.0) + dot(position, vec3(3.1, 2.3, 4.7))) * (0.3 + g) * (0.5 + 0.5 * uWindAmp);
  transformed += normal * fl * uFlutter * hgt;
  #endif
  #include <player_brush>
}
`;

// indoorEnv: the material reflects a local interior probe, so its reflections are not cut indoors.
export function patchMaterial(mat, { wind = null, fadeDist = 0, indoorEnv = false } = {}) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    Object.assign(shader.uniforms, {
      uCloudRay: bank.uCloudRay, uCloudCover: bank.uCloudCover, uWeather: bank.uWeather,
      uSunDir: atmo.uSunDir, uZenith: atmo.uZenith, uHorizonAway: atmo.uHorizonAway,
      uHorizonSun: atmo.uHorizonSun, uSunGlow: atmo.uSunGlow, uUnderground: atmo.uUnderground,
      uFogDensity: atmo.uFogDensity, uTime: atmo.uTime, uWind: atmo.uWind, uWindAmp: atmo.uWindAmp, uCloudColor: atmo.uCloudColor,
      uFogLow: atmo.uFogLow, uFogTint: atmo.uFogTint, uIntA: atmo.uIntA, uIntB: atmo.uIntB, uObsA: atmo.uObsA, uObsB: atmo.uObsB,
      uBunA: atmo.uBunA, uBunB: atmo.uBunB, uBunC: atmo.uBunC, uBunD: atmo.uBunD, uMineA: atmo.uMineA, uMineB: atmo.uMineB,
    });
    let vs = shader.vertexShader;
    vs = vs.replace('#include <common>', '#include <common>\nvarying vec3 vFogWorld;\nuniform float uTime;\nuniform vec2 uWind;\nuniform float uWindAmp;\nuniform float uSwayAmount;\nuniform float uFlutter;');
    // (uTime is also declared for the fragment shader in FOG_PARS_FRAG.)
    if (wind) {
      shader.uniforms.uSwayAmount = { value: wind.sway };
      shader.uniforms.uFlutter = { value: wind.flutter || 0 };
      if (wind.flutter) vs = '#define FLUTTER\n' + vs;
      let motion = WIND_VERT.replace('#include <player_brush>', wind.brush ? BRUSH_VERT : '');
      if (wind.rooted) {
        // Compensate for the slope in a packed grass transform. Keep
        // the wind and foot force in world metres, including uphill.
        motion += `
          #ifdef USE_INSTANCING
          {
            vec2 grade = vec2(instanceMatrix[0].y,instanceMatrix[2].y);
            transformed.y -= dot(grade,transformed.xz-position.xz) /
                             max(.0001,instanceMatrix[1].y);
          }
          #endif
        `;
      }
      if (wind.brush) {
        Object.assign(shader.uniforms, brush.uniforms);
        vs = BRUSH_PARS + vs;
      }
      vs = vs.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + motion);
    }
    vs = vs.replace('#include <fog_vertex>', '#include <fog_vertex>\n' + FOG_VERT);
    shader.vertexShader = vs;
    let fs = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FOG_PARS_FRAG)
      .replace('#include <fog_fragment>', FOG_FRAG)
      .replace('#include <lights_fragment_begin>', 'float projectedSun = bankLight(vFogWorld);\n' + SOLAR_GLSL)
      // Indoors, the open sky only reaches in through the windows: cut ambient/IBL light.
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { vec2 interior = roomLighting(vFogWorld);
          float im = interior.x, bd = 1.0 - 0.94 * interior.y;
          reflectedLight.indirectDiffuse *= mix(1.0, 0.22, im) * bd;
          reflectedLight.indirectSpecular *= mix(1.0, ${indoorEnv ? '1.0' : '0.3'}, im) * bd; }`);
    if (fadeDist) {
      shader.uniforms.uPlantScale = atmo.uPlantScale;
      fs = 'uniform float uPlantScale;\n'+fs.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        { float gd = distance(vFogWorld, cameraPosition) * uPlantScale;
          float gn = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          if (gd > ${fadeDist.toFixed(1)} - gn * ${Math.min(14,fadeDist*.52).toFixed(1)}) discard; }`);
    }
    shader.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => 'db:' + (wind ? `w${wind.flutter ? 'f' : ''}${wind.brush ? 'b' : ''}${wind.rooted ? 's' : ''}` : 'n') + (fadeDist ? 'g' + fadeDist : '') + (indoorEnv ? 'i' : '');
  return mat;
}

const std = (o, patch) => patchMaterial(new THREE.MeshStandardMaterial(o), patch);

// Bunker stairwell. The lamps are down in the relay, beyond the reach
// of the middle steps. Model warm diffuse spill from that opening and
// a cooler return from the landing. Only the board-formed concrete uses
// this shader. The outer walls and the room's own lightmaps are untouched.
function stairConcrete() {
  const c = Textures.concrete();
  const m = std({ vertexColors: true, map: c.map, normalMap: c.normal, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.93, envMapIntensity: 0.45 });
  const prior = m.onBeforeCompile;
  m.customProgramCacheKey = () => 'db:stair';
  m.onBeforeCompile = (sh, renderer) => {
    prior(sh, renderer);
    sh.uniforms.uStairNight = atmo.uNight;
    sh.fragmentShader = 'uniform float uStairNight;\n' + sh.fragmentShader.replace('#include <aomap_fragment>', `
      #include <aomap_fragment>
      {
        vec2 p = vFogWorld.xz - uBunA.zw;
        float x = abs(dot(p, vec2(uBunA.x, -uBunA.y)));
        float z = dot(p, uBunA.yx);
        float h = uBunB.x + uBunB.y - max(0., z-uBunB.z)*uBunB.w - vFogWorld.y;
        if (x <= uBunC.x + .01 && z > .12 && z < uBunC.y + .01 && h > -.01) {
          vec3 n = transformDirectionByInverseViewMatrix(normal, viewMatrix);
          float back = dot(n.xz, uBunA.yx);
          float d = uBunC.y - z;
          float warm = (.078 + .16 / (1. + .42*d*d)) * (.82 + .6*back + .2*n.y);
          float sky = (.64 / (1. + .33*z*z)) * (.72 - .5*back + .5*n.y);
          // Contact darkening at the ceiling joint and the tread edges.
          float edge = mix(1.0, .48, smoothstep(uBunC.x-.15, uBunC.x, x) * abs(n.y));
          edge *= .8 + .2 * smoothstep(0., .2, h);
          // The ceiling follows the pitch of the steps. The foot of
          // each riser is one rise below that line of nosings.
          edge *= 1. - .65*smoothstep(2.39, 2.54, h);
          vec3 spill = warm*vec3(1.,.68,.4) + sky*vec3(.58,.74,1.);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * spill * edge / (1. + 1.45*uStairNight);
        }
      }`);
  };
  return m;
}

let M = null;
export function materials() {
  if (M) return M;
  const rock = Textures.rock(), ground = Textures.ground(), bark = Textures.bark(), wood = Textures.wood();
  const metal = Textures.metal();
  M = {
    cap: forestSoil(ground),
    // The tor, the rock piles and the cave hoods (each stack's walls have their own material, render/wallMaterial.js).
    // Shadows from both sides: three.js casts from the back faces by default, so a rock's shaded side, which meets
    // the ground, set the shadow's depth, and the ground within the sun's depth bias (about 16 cm) of it counted as
    // lit, a bright rim round every rock's foot. Both sides keep the nearest (the sunny side) for the solid rocks, and
    // the hoods, open shells, still cast from whichever side faces the sun.
    cliff: std({ vertexColors: true, color:scans.rock?0xc7e7ff:0xffffff, map: rock.map, normalMap: rock.normal, roughnessMap: rock.rough || null, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.95, envMapIntensity: 0.6, shadowSide: THREE.DoubleSide }),
    stone: std({ vertexColors: true, map: rock.map, normalMap: rock.normal, roughnessMap: rock.rough || null, roughness: 0.9, color: 0xd8d2c8 }),
    // The Dome's ledge path (world/cliffPath.js): laid flagstones, with a sheen at grazing light.
    path: (() => {
      const f = Textures.flagstone();
      const m = std({ vertexColors:true, map: f.map, normalMap: f.normal, normalScale: new THREE.Vector2(1.2, 1.2), roughnessMap: f.rough, roughness: 1, metalness: 0, envMapIntensity: 0.55, name: 'path' });
      const patch=m.onBeforeCompile;
      m.onBeforeCompile=(sh,r)=>{
        patch(sh,r);
        sh.uniforms.uWet=atmo.uStorm;
        sh.fragmentShader='uniform float uWet;\n'+sh.fragmentShader
          .replace('#include <color_fragment>', `
            diffuseColor.rgb *= vec3(vColor.rg,1.11*vColor.r-.11*vColor.g);
          `)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
            // Packed shade near the edges, with lichen favouring joints.
            float edge = max(0.,vColor.g-vColor.r);
            float dirt = smoothstep(.0,.25,edge+.075-1.3*diffuseColor.g);
            diffuseColor.rgb *= mix(vec3(1.),vec3(.36,.77,.27),dirt*min(1.,6.*edge));
            // Leave the covered stretch inside the cliff dry.
            float rain = uWet*vColor.b;
            diffuseColor.rgb *= 1. - .26*rain;
            roughnessFactor = mix(roughnessFactor,.12+.31*roughnessFactor,rain);`);
      };
      m.customProgramCacheKey=()=> 'db:flagstone';
      return m;
    })(),
    bark: std({ vertexColors: true, map: bark.map, normalMap: bark.normal, roughnessMap: bark.rough || null, roughness: 1 }, { wind: { sway: 0.0009 } }),
    wood: std({ vertexColors: true, map: wood.map, normalMap: wood.normal, roughness: 0.85, color: 0xcfc0a8 }),
    metal: std({ vertexColors: true, map: metal.map, roughnessMap: metal.rough, roughness: 1.0, metalness: 0.75, color: 0xb8b8b8 }),
    darkMetal: std({ vertexColors: true, map: metal.map, roughness: 0.6, metalness: 0.8, color: 0x5a5a5e }),
    brass: std({ vertexColors: true, roughness: 0.35, metalness: 1.0, color: 0xc9a060 }),
    pavers: (() => {
      const m=std({name:'wet coping',vertexColors:true,map:rock.map,normalMap:rock.normal,
        normalScale:new THREE.Vector2(.48,.48),roughnessMap:rock.rough || null,roughness:.91});
      const inner=m.onBeforeCompile;
      m.onBeforeCompile=(sh,r)=>{
        inner(sh,r);
        sh.uniforms.uWet=atmo.uStorm;
        sh.fragmentShader='uniform float uWet;\n'+sh.fragmentShader
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
            diffuseColor.rgb *= 1. - .23*uWet;
            roughnessFactor = mix(roughnessFactor, .18+.2*roughnessFactor, uWet);`);
      };
      m.customProgramCacheKey=()=> 'db:wet-stone';
      return m;
    })(),
    glass: patchMaterial(new THREE.MeshPhysicalMaterial({ color: 0xcfe6f0, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.16, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false, specularIntensity: 1 })),
    plaster: std({ vertexColors: true, roughness: 0.9, color: 0xd9d2c4 }),
    rope: std({ vertexColors: true, roughness: 1.0, color: 0x9a8565 }),
    // Board-formed concrete (the Tower's bunker): UVs in metres / 2, the boards' rows along u.
    concrete: stairConcrete(),
  };
  return M;
}

export function foliageMaterial(map, sway, flutter, tint = 0xffffff, crown = false, brush = false) {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, color: tint, envMapIntensity: 0.5 });
  patchMaterial(m, { wind: { sway, flutter, brush } });
  thinLeaf(m, crown);
  return m;
}

// The existing colour functions mark the path, tree duff and shore. A
// single extra scalar on the Rocks cap follows the actual carved river.
export function riverBank(stack,wet) {
  if(!scans.river || !scans.ground || !scans.forest ||
    wet.length!==stack.capGeo.attributes.position.count) return;
  stack.capGeo.setAttribute('wet',new THREE.Float32BufferAttribute(wet,1));
  stack.capMesh.material=forestSoil(scans.ground,scans.river);
}

export function alpineSoil(stack, exposed = false) {
  if (scans.forest && scans.rock && scans.ground)
    stack.capMesh.material = forestSoil(scans.ground, null, exposed ? .55 : 0);
}

function forestSoil(ground,river=null,scree=null) {
  if (!scans.ground || !scans.forest) return std({
    vertexColors:true,map:ground.map,normalMap:ground.normal,
    normalScale:new THREE.Vector2(.8,.8),roughness:.96,envMapIntensity:.6,
  });
  const alpine = scree !== null;
  const m = std({ vertexColors:true, map:ground.map, normalMap:ground.normal,
    normalScale:new THREE.Vector2(.92,.92), roughnessMap:ground.rough || null, roughness:1, envMapIntensity:.72 });
  const patch = m.onBeforeCompile;
  m.onBeforeCompile = (sh,r) => {
    patch(sh,r);
    sh.uniforms.litter = {value:scans.litter || scans.forest.map};
    sh.uniforms.duff = {value:scans.forest.map};
    sh.uniforms.duffN = {value:scans.forest.normal};
    sh.uniforms.duffR = {value:scans.forest.rough};
    sh.uniforms.rain = atmo.uStorm;
    if (alpine) {
      sh.uniforms.crag={value:scans.rock.map};
      sh.uniforms.cragN={value:scans.rock.normal};
      sh.uniforms.exposureFloor={value:scree};
      sh.vertexShader='varying vec3 vRockN;\n'+sh.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRockN = normal;');
    }
    if(river) {
      sh.uniforms.shingle={value:river.map};
      sh.uniforms.shingleN={value:river.normal};
      sh.uniforms.shingleR={value:river.rough};
      sh.vertexShader='attribute float wet; varying float vBank;\n'+sh.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBank = wet;');
    }
    const pars=`
      uniform sampler2D litter, duff, duffN, duffR;
      uniform float rain;
      ${alpine?'varying vec3 vRockN; uniform sampler2D crag,cragN; uniform float exposureFloor;':''}
      ${river?'varying float vBank; uniform sampler2D shingle, shingleN, shingleR;':''}
    `;
    const normal=THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;',`
      vec3 forestN = texture2D(duffN,duffUV).xyz * 2. - 1.;
      mapN = mix(mapN,forestN,blend);
      ${river?`
        mapN=mix(mapN,texture2D(shingleN,shingleUV).xyz*2.-1.,damp);
        mapN.xy += reliefN;`:''}
      mapN.xy *= normalScale;`);
    sh.fragmentShader=pars+sh.fragmentShader
      .replace('#include <map_fragment>', `
        vec2 soil = vMapUv;
        vec2 duffUV=soil*1.81+vec2(.3,.1);
        vec3 grassSample = texture2D(map,soil).rgb;
        vec3 floorSample = texture2D(duff,duffUV).rgb;
        vec3 drySample = texture2D(litter,soil.yx*1.25+.124).rgb;
        float patchiness=sin(soil.x*1.82+sin(soil.y*2.4))+cos(soil.y*1.59-soil.x*.8);
        float blend = smoothstep(.02,1.55,patchiness+2.6*(floorSample.g-.2));
        vec3 turf = grassSample * vec3(4.1,5.2,4.1);
        vec3 mulch = floorSample * vec3(4.26,3.9,3.9);
        vec3 groundAlbedo = mix(turf,mulch,blend);
        float fallen = smoothstep(.09,.21,drySample.r-drySample.g);
        groundAlbedo=mix(groundAlbedo,drySample*3.15,fallen*.84);
        ${alpine?`
          vec3 cragUV = vFogWorld*.28;
          vec3 rockN=normalize(vRockN);
          vec3 axis=rockN*rockN;
          axis*=axis;
          axis/=max(.001,dot(axis,vec3(1.)));
          vec3 slab = texture2D(crag,cragUV.zy).rgb*axis.x
                    + texture2D(crag,cragUV.xz).rgb*axis.y
                    + texture2D(crag,cragUV.xy).rgb*axis.z;
          float shelf = sin(vFogWorld.y*2.1 + soil.x*.83 + soil.y*.75 + 3.*slab.r);
          float exposure = max(1.-smoothstep(.55,.90,rockN.y),exposureFloor);
          float stone = smoothstep(.13,.76,exposure + patchiness*.16 + (slab.r-.24)*1.96)
                      * smoothstep(0.,.23,exposure);
          // Alternate dark beds of broken slate and lichen on the
          // mountain. Keep the low, wind-scoured final island distinct.
          float cliff = (1.-exposureFloor*1.81818)*smoothstep(.03,.61,exposure);
          float grit = clamp((slab.g-.094)*4.8,0.,1.);
          float line=sin(2.6*vFogWorld.y+soil.x*.91-soil.y*.63+grit*.8);
          float joint = 1.-smoothstep(-.98,-.69,line+grit*.17);
          vec3 strata=mix(vec3(.58,.64,.78),vec3(1.28,1.25,1.21),grit);
          strata*=1.-.38*joint;
          vec3 shale = slab*vec3(2.85,3.93,6.1)*(.93+.13*shelf);
          shale*=mix(vec3(1.),strata,cliff);
          groundAlbedo = mix(groundAlbedo,shale,stone);
        `:''}
        ${river?`
          vec2 shingleUV = soil*3.8;
          vec3 pebbles = texture2D(shingle,shingleUV).rgb;
          // Wet cobbles break up the bank according to the height of
          // the pebbles and the surrounding moss. Pigment carries from
          // wet dark earth to drier shingle in the middle of the blend.
          float border = (pebbles.r-.24)*.57 - (floorSample.g-.18)*.56;
          float damp = smoothstep(.074,.86,vBank+border*(1.-abs(2.*vBank-1.)));
          float rim = 4.*damp*(1.-damp);
          groundAlbedo*=mix(vec3(1.),vec3(.68,.54,.47),rim);
          groundAlbedo=mix(groundAlbedo,pebbles*vec3(3.2,3.75,4.7)*(1.-.29*rim),damp);
          // Resolve sand and leaf fragments when looking down. The
          // footprint gate avoids sub-pixel detail and minification shimmer.
          vec2 grainUV=soil*17.3 + vec2(.26,.31);
          vec2 ddx=dFdx(grainUV), ddy=dFdy(grainUV);
          float sharp=(1.-smoothstep(.005,.037,max(length(ddx),length(ddy)))) *
                      (1.-smoothstep(2.1,5.8,length(vViewPosition)));
          vec2 reliefN=vec2(0.);
          if(sharp>.001){
             vec3 grains=textureGrad(duff,grainUV,ddx,ddy).rgb;
             reliefN=(textureGrad(duffN,grainUV,ddx,ddy).xy*2.-1.)*(.62-.23*damp)*sharp;
             float luma=dot(grains,vec3(.3,.56,.14));
             vec3 variation=clamp(.49+.77*vec3(luma)+grains*1.68,vec3(.63),vec3(1.72));
             groundAlbedo*=mix(vec3(1.),variation,sharp*(.97-.27*damp));
          }`:''}
        float soak = smoothstep(.09,.36,grassSample.r+floorSample.r*.58);
        diffuseColor.rgb*=groundAlbedo*(1.-(.22+.21*soak)*rain);
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor=max(.71,mix(roughnessFactor,texture2D(duffR,duffUV).g,blend));
        ${river?'roughnessFactor=mix(roughnessFactor,.19+texture2D(shingleR,shingleUV).g*.47,damp);':''}
        roughnessFactor*=1.-rain*(.34+.4*soak);
      `)
      .replace('#include <normal_fragment_maps>',normal+(alpine?`
        vec2 slopeX = texture2D(cragN,cragUV.zy).xy*2.-1.;
        vec2 slopeY = texture2D(cragN,cragUV.xz).xy*2.-1.;
        vec2 slopeZ = texture2D(cragN,cragUV.xy).xy*2.-1.;
        vec3 relief = vec3(0.,slopeX.yx)*axis.x + vec3(slopeY.x,0.,slopeY.y)*axis.y
                    + vec3(slopeZ,0.)*axis.z;
        vec3 jagged = rockN+(1.08+.32*cliff)*(relief-dot(rockN,relief)*rockN);
        normal=normalize(mix(normal,mat3(viewMatrix)*jagged,stone));
        // Ripples are anchored to the wet ground, including when the
        // camera moves. Analytic attenuation below a pixel avoids sparkle.
        float footprint=length(fwidth(vFogWorld.xz));
        if(rain>.31 && footprint<.052 && rockN.y>.78){
          vec2 patchUV = vFogWorld.xz*2.27;
          vec2 cell = floor(patchUV);
          float clock = uTime*1.42+dbHash(cell*1.011);
          vec2 pick = cell+floor(clock)*vec2(7.31,1.23);
          vec2 centre=.32+.36*vec2(dbHash(pick),dbHash(pick.yx+13.92));
          vec2 delta=fract(patchUV)-centre;
          float age=fract(clock);
          float radial=length(delta);
          float band=(radial-.298*age)*70.;
          float strength=(1.-smoothstep(.003,.045,footprint))*smoothstep(.29,.88,rain);
          float waves=sin(band)*exp(-abs(band)*.43)*(1.-age)*soak*strength;
          vec2 ring=delta*(.34*waves/max(.025,radial));
          normal=normalize(normal+mat3(viewMatrix)*vec3(ring.x,0.,ring.y));
        }
      `:''));
  };
  m.customProgramCacheKey = () => river ? 'db:river-bed' : alpine ? 'db:alpine' : 'db:forest-floor';
  return m;
}

// Wrapped sky irradiance on two-sided leaf cards, plus forward scattering
// through the thin mesophyll, strongest when looking towards the light.
export function thinLeaf(m, crown = false) {
  const patch = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (sh,r) => {
    patch(sh,r);
    sh.uniforms.uLeafLight = atmo.uSunLight;
    // Only the redwood is deep enough to shade its own sprays over tens
    // of metres. Its lobes use rounded normals on both sides of the leaf.
    // Estimate the sun path inside its 22 x 44 m crown at each vertex.
    // The second max removes empty air when a tip is outside the volume.
    if (crown) {
      sh.vertexShader = 'uniform vec3 uSunDir; varying float vTransmission;\n' + sh.vertexShader
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            vec3 p = (position-vec3(0.,31.,0.))*vec3(1.,.5,1.)/11.;
            vec3 dir = normalize(uSunDir * vec3(1.,.5,1.));
            float along = dot(p,dir);
            float halfChord = sqrt(max(0.,1.-dot(p,p)+along*along));
            float depth = max(0.,halfChord-along)-max(0.,-halfChord-along);
            vTransmission = .09+.91*exp2(-3.25*depth);
          }
        `);
      sh.fragmentShader = 'varying float vTransmission;\n' + sh.fragmentShader;
    }
    sh.fragmentShader = 'uniform vec3 uLeafLight;\n' + sh.fragmentShader
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        normal *= faceDirection;
        ${crown ? 'diffuseColor.rgb *= mix(vec3(.70,.86,.92),vec3(1.),vTransmission);'
                : 'normal = normalize(normal + (viewMatrix * vec4(0.,.52,0.,0.)).xyz);'}
      `)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        vec3 leafView = normalize(vFogWorld-cameraPosition);
        float through = max(0.,dot(leafView,uSunDir));
        through *= through; through *= through;
        reflectedLight.indirectDiffuse += diffuseColor.rgb * (projectedSun * uLeafLight * vec3(1.,.88,.46)) *
          (.022 + .20 * through * through) * smoothstep(-.04,.12,uSunDir.y) ${crown ? '* vTransmission' : ''};
      `);
  };
  m.customProgramCacheKey = () => key.call(m) + (crown ? '|crown' : '|thin');
  return m;
}
