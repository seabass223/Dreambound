import { bank, BANK_LIGHT } from '../render/cloudBank.js';
import * as THREE from 'three';
import { fitChannel } from './creek.js';
import { atmo } from '../render/atmosphere.js';
import { NOISE_GLSL, SKY_UNIFORMS_GLSL, SKY_FUNC_GLSL, SCENE_FOG_GLSL } from '../render/glsl.js';
import { patchMaterial } from '../render/materials.js';
import { Textures } from '../render/textures.js';
import { smoothstep, lerp } from '../core/rng.js';

// fbm3o (NOISE_GLSL, which must come first) with each octave fading to its mean once it gets down to a few
// pixels (fw = noise units per pixel): there is no anti-aliasing, so anything finer shimmers.
export const AFBM_GLSL = /* glsl */ `
float afbm(vec2 p, float fw) {
  float s = 0.0, a = 0.5, f = 1.0;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    s += a * mix(vnoise(p), 0.5, smoothstep(0.15, 0.35, fw * f));
    p = r * p * 2.03 + 11.7;
    f *= 2.03;
    a *= 0.5;
  }
  return s;
}
`;

// ---------------------------------------------------------------------------------------------
// Free-falling water: the creek leaving an island over its lip, and the cascade down a rock face.
// Sheets are row-by-column grids with aFall = (metres below the start, seconds of travel, across -1..1,
// width). Streaks scroll with (travel time - uTime), i.e. at the true local speed, so they stretch as the
// water accelerates; with depth the sheet widens, tears into strands and turns to mist.
// ---------------------------------------------------------------------------------------------
const TAU = Math.PI * 2;
const G = 9.8;
const VT = 22;       // terminal speed of falling water in air, m/s
const KX = 0.35;     // horizontal drag, 1/s
const DRIFT = 1.4;   // wind drift at the foot of the column, metres per unit of atmo.uWind (capped at 1.15 in fallVert)
const LEAN = 0.3;    // how steeply the sheet may lean out ahead of a buttress, m per m of drop
// Mist veils over the fall's centreline: width factor and outward push, near the top -> lower down.
const VEILS = [{ wide: [1.3, 1.9], push: [0.8, 1.7] }, { wide: [1.7, 2.6], push: [1.5, 3.0] }];

// Seconds to fall s metres against quadratic drag.
const fallTime = (s) => (VT / G) * Math.acosh(Math.exp(Math.min(s, 500) * G / (VT * VT)));
// Most the vertex shader moves a column sideways (wind, sway, edge wobble), kept clear of the rock too.
const swayAt = (s, w) => (DRIFT * 1.15 + 0.35) * smoothstep(15, 120, s) + 0.06 * w;

const fallVert = /* glsl */ `
attribute vec4 aFall;
uniform float uTime;
uniform vec2 uWind;
uniform vec3 uOut;
uniform vec4 uShape;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vFall;
varying float vEff;
#ifdef VEIL
attribute float aPhase;
varying float vPhase;
#endif
void main() {
  float s = aFall.x;
  vec3 side = vec3(-uOut.z, 0.0, uOut.x);
  // The lower column drifts with the wind and sways; the solid water near the lip stays put.
  float low = smoothstep(15.0, 120.0, s);
  float gust = 0.85 + 0.15 * sin(uTime * 0.31 + s * 0.013);
  // |uWind| capped at the 1.15 that swayAt budgets for (main.js's wind reaches ~1.28).
  vec2 wind = uWind * min(1.0, 1.15 / max(length(uWind), 1e-4));
  vec3 d = vec3(wind.x, 0.0, wind.y) * (uShape.w * low * gust);
  d += uOut * ((0.25 + 0.25 * sin(uTime * 1.3 - s * 0.08)) * low);
  d += side * (0.35 * low * sin(uTime * 0.45 - s * 0.021 + 1.7));
  // Travelling lobes accelerate along the sheet. The lateral envelope
  // stays within swayAt and the extra relief always bulges away from
  // the wall. Preserve the lip where the sheet joins the stream.
  float k = smoothstep(.12, 2.6, s);
  float age = aFall.y - uTime;
  float lane = aFall.z;
  float fold = sin(4.13 * age + lane * 6.5) * sin(1.85 * age - lane * 3.75);
  float drift = .54 * sin(2.12 * age + lane * 1.6) + .44 * fold;
  d += side * (k * aFall.w * .06 * drift);
  d += uOut * (k * (.095 + .18 * low) * (1. + fold));
#ifdef SPRING
  // Lateral ridges gather and run down at the speed of the water.
  // Keep them attached to the stream at the top and clear of the rock.
  float rope = .5 + .5 * cos(14.72 * lane + 2.5 * drift + .68 * sin(age * 6.18));
  float scallop = .5 + .5 * sin(age * 16.43 + 6.3 * lane);
  d += uOut * k * (.128 * rope + .077 * scallop) * (.7 + rope);
  d += side * k * (.034 * sin(age * 8.2 + lane * 12.46) + .021 * fold);
#endif
  // Never toward the rock.
  d -= uOut * min(dot(d, uOut), 0.0);
  vec4 w = modelMatrix * vec4(position + d, 1.0);
  vWorld = w.xyz;
  vNormal = mat3(modelMatrix) * normal;
  vFall = aFall;
  // Zoom-aware distance (equal to the real one at the default 68 deg FOV), so the telescope keeps detail.
  vEff = length(w.xyz - cameraPosition) / (projectionMatrix[1][1] * 0.6745);
#ifdef VEIL
  vPhase = aPhase;
#endif
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

// Shared by the sheet and veil fragment shaders; needs SKY_UNIFORMS_GLSL and NOISE_GLSL before it.
const FALL_GLSL = /* glsl */ `
${BANK_LIGHT}
uniform sampler2D uRipple;
uniform vec3 uSunLight;
uniform vec3 uAmbient;
uniform vec3 uOut;
uniform vec4 uWall;    // rock column behind the water: centre xz, radius, top y
uniform vec4 uFade;    // world y fully visible, world y gone; drop (m) fully visible, drop gone
uniform vec4 uShape;   // glassy tongue length (m), break-up start and end (m of drop), wind drift
uniform vec2 uFreq;    // streaks per metre across, per second of travel along
uniform float uDry;    // seconds since the source stopped (< 0: running): water that left the top since then is gone
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vFall;
varying float vEff;
// Direct sun reaching P past the rock column (no shadow map reaches this far): the sun ray must clear the
// column's top where it enters it, or pass beside it.
float wallSun(vec3 P) {
  vec2 L = uSunDir.xz;
  float l2 = dot(L, L);
  vec2 d = P.xz - uWall.xy;
  float b = dot(d, L);
  if (l2 < 1e-6 || b >= 0.0) return 1.0;
  float c = dot(d, d) - uWall.z * uWall.z;
  float disc = b * b - l2 * c;
  if (disc <= 0.0) return 1.0;
  float miss = smoothstep(uWall.z - 4.0, uWall.z + 1.0, sqrt(max(dot(d, d) - b * b / l2, 0.0)));
  float lam = max((-b - sqrt(disc)) / l2, 0.0);
  return max(smoothstep(-3.0, 3.0, P.y + uSunDir.y * lam - uWall.w), miss);
}

// Sky light is partly blocked right against the rock.
float rockOcc() {
  return mix(0.72, 1.0, smoothstep(0.0, 14.0, length(vWorld.xz - uWall.xy) - uWall.z));
}
`;

const sheetFrag = /* glsl */ `
${SKY_UNIFORMS_GLSL}
${NOISE_GLSL}
${SKY_FUNC_GLSL}
${SCENE_FOG_GLSL}
${FALL_GLSL}
void main() {
  float s = vFall.x, tau = vFall.y, ac = vFall.z;
  float xm = ac * vFall.w * 0.5;
  float fx = fwidth(xm) * uFreq.x, ft = fwidth(tau) * uFreq.y;
  float fw = max(fx, ft);
  float detail = 1.0 - smoothstep(120.0, 320.0, vEff);

  // Compress time on the fast, short cascade. Every scrolling coordinate
  // wraps on an integer tile. The mip chain filters strands down to a
  // single glint in a telescope. Derivatives never cross a UV seam.
  float flow = tau - mod(uTime,32.);
  float rate = uFreq.y > 1. ? .125 : .0625;
  vec3 eddy = texture2D(uRipple, vec2(.103 * ac + .79, flow * rate + .287)).xyz;
  float wob = eddy.b;
  float lane = ac + (wob-.5)*.19;
  // Bundles of white water separate into ropes. Vary the flow across
  // them with a second current slightly faster than the larger eddies.
  vec3 twist = texture2D(uRipple, vec2(lane*.208 + .143, flow * (rate + .03125) + ac*.027)).xyz;
  float swell = .64*twist.b+.36*wob;
  float foam = smoothstep(.24, .745, swell);
  vec2 coord = vec2(xm * uFreq.x * .0625, flow * rate);
  coord.x += (twist.g-.5)*.021 + (swell-.5)*.039;
  vec3 core = texture2D(uRipple,coord).xyz;
  vec3 pulse = texture2D(uRipple,vec2(.624*coord.x+.712,coord.y*2.5+.073*ac)).xyz;
  float streak = .875*(core.b*.67+twist.b*.33);
  float churn = pulse.b*.875;
  float jit = streak-.4375;
  float fineK = detail * (1.0 - smoothstep(.025,.119,max(fwidth(xm),fwidth(tau))));
  vec3 froth = texture2D(uRipple,vec2(.62*xm+.24*jit,flow*.4375+ac*.13)).xyz*2.-1.;
  vec3 spray = texture2D(uRipple,vec2(1.14*xm+.2*churn,flow*.6875-jit*.2)).xyz*2.-1.;
  float fine = .5+fineK*clamp(1.35*froth.x+.86*spray.y+.177*froth.b,-.5,.5);
  float broad = 1.0 - smoothstep(.38, .9, 2.2*fwidth(ac));

  // Glassy tongue over the lip, a developed sheet, then strands with gaps that turn to mist.
  float glass = 1.0 - smoothstep(uShape.x * 0.35, uShape.x, s + jit * uShape.x * 0.6);
  float brk = smoothstep(uShape.y, uShape.z, s + jit * 12.0);
  float n = streak * 0.74 + fine * 0.28 + (wob-.3)*.16;
  float thr = mix(0.15, 0.53, brk);
  // A softer threshold once the noise has lost its detail, so distant strands average out instead of vanishing.
  float lost = max(1.0 - detail, smoothstep(0.15, 0.35, fw * 2.03));
  float soft = mix(0.3, 0.2, brk) + fwidth(n) * 1.5 + lost * 0.5;
  float cov = smoothstep(thr - soft * 0.5, thr + soft * 0.5, n) * (0.75 + 0.25 * smoothstep(0.2, 0.6, churn));
  float mist = brk * 0.22 * smoothstep(0.2, 0.7, streak);
  // Even the unbroken sheet is thinner in its dark lanes, so it never reads as a solid band.
  float lace = smoothstep(0.28, 0.72, n);
  float body = mix(max(cov * mix(mix(0.62, 0.97, lace), 0.55, brk), mist), 0.82, glass);
  float current = broad * (1.-glass) * (1.-.58*brk);
  float thread = smoothstep(.21,.74,.45*swell+.55*core.b);
  body *= mix(1.,.22+.69*foam+.42*thread,current);
  float e = abs(ac) + (wob - 0.5) * mix(0.52, 0.06, glass)
            + (.25*(fine-.5)+.22*(pulse.b-.5)) * (1.-glass);
  float edge = 1.0 - smoothstep(mix(mix(0.72, 0.3, brk), 0.82, glass) - fwidth(ac), 1.0, e);
  float fade = smoothstep(uFade.y, uFade.x, vWorld.y + jit * 20.0);
  fade *= 1.0 - smoothstep(uFade.z, uFade.w, s + jit * 2.0);
  fade *= mix(0.3, 1.0, smoothstep(0.0, 0.3, tau));
  // The last of the water running off down the face: a ragged trailing edge, thinning as it goes.
  fade *= smoothstep(uDry, uDry + 0.25, tau + jit * 0.35) * mix(1.0, 0.55, smoothstep(0.0, 1.2, uDry) * (1.0 - smoothstep(uDry, uDry + 0.6, tau)));
  float a = body * edge * fade;
  // Use the refracting film and a ragged trace of air at the lip.
  float beads = glass*smoothstep(.03,.38,tau)*smoothstep(.48,.83,streak+fine*.23);

  vec3 V = vWorld - cameraPosition;
  V /= max(length(V), 1e-4);
  float nl = length(vNormal);
  vec3 N = nl > 1e-4 ? vNormal / nl : uOut;
  float sunVis = wallSun(vWorld) * bankLight(vWorld);
  // White water: sky ambient, a little direct sun (more on the sunward face), horizon bounce, and light
  // forward-scattered through the thinner parts when looking toward the sun.
  float mu = max(dot(V, uSunDir), 0.0);
  float fwd = pow(mu, 6.0) * 0.6 + pow(mu, 24.0) * 0.4;
  float moon = uNight * clamp(uMoonDir.y * 3.0, 0.0, 1.0);
  vec3 col = uAmbient * 2.1 * rockOcc() + horizonColor(V) * 0.28
    + uSunLight * sunVis * (0.1 + 0.14 * max(dot(uOut, uSunDir), 0.0))
    + (uSunGlow * 0.55 + uSunLight * 0.05) * fwd * sunVis * (1.5 - cov)
    + vec3(0.32, 0.4, 0.62) * moon * 0.1;
  col *= mix(0.72, 1.08, lace) * (0.92 + churn * 0.16);
  col *= mix(vec3(1.),mix(vec3(.57,.74,.86),vec3(1.16,1.16,1.12),foam),current);
  col *= 1. + fineK * (1.-glass) * clamp(froth.y + spray.x*.64,-.26,.38);
  // Spray further down is greyer and softer.
  col = mix(col, vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), brk * 0.45) * mix(1.0, 0.88, brk);
  // The tongue: dark green-glass water mirroring the sky before it aerates.
  float fres = 0.04 + 0.96 * pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 5.0);
  vec3 deep = vec3(0.16, 0.34, 0.3) * (uAmbient * 1.6 + uSunLight * sunVis * 0.12);
  vec3 lipN = normalize(N + vec3(froth.x,0.,spray.y)*.56*fineK);
  vec3 tongue = mix(deep, skyGradient(reflect(V, lipN)) * 0.9, fres) + col * 0.12;
  col = mix(col, tongue, glass-.72*beads);
  col *= 1. + (.26*(wob-.5) + .41*(pulse.b-.5))*current;
#ifdef SPRING
  // Water concentrates in narrow braided paths before tearing into
  // branches and separate ropes of fast spray. Chase a pulse in travel
  // time so it accelerates as it falls. The thin exterior strands can
  // still silhouette the dark face through the mist.
  vec2 plume = vec2(xm*.57 + .29*jit + .26*(twist.g-.5), flow*.21875);
  vec3 rake = texture2D(uRipple,plume).rgb;
  vec3 pearls = texture2D(uRipple,vec2(1.6*plume.x+.18*(rake.g-.5),flow*1.125)).rgb;
  float ripple = smoothstep(.21,.78,rake.b+.57*(rake.r-.5));
  float rip = (.69*ripple+.31*thread);
  float cove = smoothstep(.285,.731,rip+.231*(pearls.b-.5));
  float bubbles = smoothstep(.484,.733,.62*pearls.b+.38*rake.b+.28*spray.r);
  float surge = (1.-glass)*fineK;
  float detached = smoothstep(.52,1.08,abs(ac));
  float margin = (1.-smoothstep(.76,1.28,abs(ac)-.18*jit));
  float drops = smoothstep(.52,.78,.61*rake.b+.39*pearls.b+.36*spray.y);
  float ribbon = smoothstep(.34,.92,cove+.52*(pearls.b-.5));
  float tint = clamp(.55*rip+.28*bubbles+.25*lace,0.,1.);
  col *= mix(vec3(1.),mix(vec3(.20,.54,.59),vec3(1.27,1.22,1.13),tint),surge);
  col += (uSunLight*.17*sunVis+uAmbient*.66)*surge*bubbles*cove;
  float veilK = clamp(.33+.81*cove+.25*bubbles-.44*detached,.075,1.15);
  a *= mix(1.,veilK,surge);
  // Side channels dissolve before reaching the geometric edge. The
  // particles and turbulence keep moving when two strands briefly align.
  vec2 crestUV = vec2(1.36*xm+.18*rake.r+.043*froth.g,flow*1.625+.16*ac);
  vec3 surgeFoam = texture2D(uRipple,crestUV).rgb;
  float noiseK = .66*surgeFoam.b+.34*pearls.b;
  float filaments = smoothstep(.38,.70,noiseK + .22*froth.r + .28*spray.y);
  float jet = .7*filaments + .3*ripple;
  a = max(a,surge*fade*margin*(.74*drops + .51*ribbon*(1.-.64*detached)));
  a *= (1.+surge*(jet-.56)*(.51+.59*detached));
  a *= 1.-smoothstep(1.22,1.40,abs(ac));
  col *= 1.+surge*1.29*(jet-.53);
  col += .26 * uAmbient * filaments * surge;
  // Curling shoulders scatter at the rim and stay darker through the core.
  vec3 lipRipple=normalize(uOut+vec3(spray.x,.39*spray.y,froth.y));
  float glint=pow(max(0.,dot(lipRipple,normalize(uSunDir-V+vec3(.0001)))),14.);
  col += (.23*uSunLight*sunVis+uAmbient*.58)*glint*surge;
#endif

  float deck;
  col = sceneFog(col, vWorld, deck);
  a = clamp(a * (1.0 - deck), 0.0, 1.0);
  if (a < 0.003) discard;
  gl_FragColor = vec4(col * a, a);
}
`;

const veilFrag = /* glsl */ `
${SKY_UNIFORMS_GLSL}
${NOISE_GLSL}
${SKY_FUNC_GLSL}
${SCENE_FOG_GLSL}
${FALL_GLSL}
varying float vPhase;
void main() {
  float ac = vFall.z;
  float xm = ac * vFall.w * 0.5;
  // Slowly drifting mist and curling outer wisps. Separate clocks:
  // both wrap at 64 seconds, a little over a minute of nonrepeating flow.
  float t = mod(uTime,64.);
  vec2 pa = vec2(xm*.016 + vPhase*.317, vFall.y*.088 - t*.03125 + .435*vPhase);
  vec3 curl = texture2D(uRipple,pa).xyz;
  vec2 pb = vec2(xm*.041 + .015*(curl.y-.5), vFall.y*.17-t*.046875 + .03*curl.b);
  float v = .875*(.73*curl.b + .27*texture2D(uRipple,pb).b);
  float jit = v - 0.44;
  float edge = 1.0 - smoothstep(0.35, 1.0, abs(ac) + jit * 0.5);
  float fade = smoothstep(4.0, 45.0, vFall.x) * smoothstep(uFade.y, uFade.x, vWorld.y + jit * 20.0);
  vec3 V = vWorld - cameraPosition;
  float dist = length(V);
  V /= max(dist, 1e-4);
  fade *= smoothstep(2.0, 10.0, dist);
  float a = mix(0.31, 0.195, vPhase) * smoothstep(0.28, 0.68, v) * edge * fade;

  float sunVis = wallSun(vWorld) * bankLight(vWorld);
  float mu = max(dot(V, uSunDir), 0.0);
  float fwd = pow(mu, 6.0) * 0.6 + pow(mu, 32.0) * 1.2;
  float moon = uNight * clamp(uMoonDir.y * 3.0, 0.0, 1.0);
  vec3 col = (mix(horizonColor(V), uZenith, 0.45) * 0.85 + uAmbient * 1.2) * mix(0.8, 1.0, rockOcc())
    + uSunLight * sunVis * 0.07
    + (uSunGlow * 0.9 + uSunLight * 0.06) * fwd * sunVis * 0.5
    + vec3(0.32, 0.4, 0.62) * moon * 0.12;

  float deck;
  col = sceneFog(col, vWorld, deck);
  a = clamp(a * (1.0 - deck), 0.0, 1.0);
  if (a < 0.003) discard;
  gl_FragColor = vec4(col * a, a);
}
`;

function fallMaterial(name, { out, wall, fade, shape, freq = new THREE.Vector2(1.6, 0.9), veil = false }) {
  return new THREE.ShaderMaterial({
    name,
    uniforms: { ...atmo, ...bank, uOut: { value: out }, uWall: { value: wall }, uFade: { value: fade }, uShape: { value: shape }, uFreq: { value: freq }, uDry: { value: -1 }, uRipple: { value: Textures.water() } },
    defines: veil ? { VEIL: '' } : name === 'cascade' ? { SPRING: '' } : {},
    vertexShader: fallVert,
    fragmentShader: veil ? veilFrag : sheetFrag,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    // Premultiplied over: the shaders write (col * a, a).
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

// Strips of rows ({ p, w, s, tau }) laid across `side`, `cols` vertices per row, in one geometry. Strips with a
// `phase` get an aPhase attribute (the veils). `pad` grows the bounds by the shader's displacement.
function sheetGeometry(strips, side, cols, pad, fringe = 1) {
  const pos = [], fall = [], phase = [], idx = [];
  for (const strip of strips) {
    const base = pos.length / 3;
    strip.rows.forEach(({ p, w, s, tau }, i) => {
      for (let j = 0; j < cols; j++) {
        const a = ((j / (cols - 1)) * 2 - 1) * fringe;
        pos.push(p.x + side.x * a * w / 2, p.y, p.z + side.z * a * w / 2);
        fall.push(s, tau, a, w);
        phase.push(strip.phase);
      }
      if (i) {
        const r0 = base + (i - 1) * cols, r1 = base + i * cols;
        for (let j = 0; j < cols - 1; j++) idx.push(r0 + j, r0 + j + 1, r1 + j, r0 + j + 1, r1 + j + 1, r1 + j);
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFall', new THREE.Float32BufferAttribute(fall, 4));
  if (strips[0].phase !== undefined) g.setAttribute('aPhase', new THREE.Float32BufferAttribute(phase, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  g.boundingSphere.radius += pad;
  return g;
}

// Outermost radius (from the stack axis) of rock at height y around angle a: the horizontal cut through the
// built cliff mesh (coarse, y-jittered rows that can stand proud of cliffRadius between them; the cap rim
// above its top row) together with cliffRadius itself, over a mesh segment either side.
function rockProbe(stack) {
  const P = stack.group.getObjectByName('cliff')?.geometry.attributes.position.array;
  const segs = stack.segs, W = segs + 1, rows = P ? P.length / 3 / W : 0, dA = TAU / segs;
  const rad = (x, z) => Math.hypot(x - stack.cx, z - stack.cz);
  // Radius where the edge between vertices i and k crosses y (0 if it doesn't).
  const cut = (i, k, y) => {
    const y0 = P[i * 3 + 1], y1 = P[k * 3 + 1];
    if ((y - y0) * (y - y1) > 0 || y0 === y1) return 0;
    const t = (y - y0) / (y1 - y0);
    return rad(P[i * 3] + (P[k * 3] - P[i * 3]) * t, P[i * 3 + 2] + (P[k * 3 + 2] - P[i * 3 + 2]) * t);
  };
  return (a, y) => {
    a = ((a % TAU) + TAU) % TAU;   // the cliff mesh samples cliffRadius at 0..2pi
    const depth = stack.top - y;
    let r = 0;
    for (let k = -1; k <= 1; k++) {
      const an = (a + k * dA + TAU) % TAU, er = stack.edgeR(an);
      r = Math.max(r, depth > 0 ? stack.cliffRadius(an, depth, er) : er);
    }
    if (!P) return r;
    const jc = Math.floor(a / dA);
    for (let j = jc - 1; j <= jc + 2; j++) {
      const c0 = ((j % segs) + segs) % segs, c1 = c0 + 1;
      if (y >= P[c0 * 3 + 1]) r = Math.max(r, rad(P[c0 * 3], P[c0 * 3 + 2]));
      for (let ri = 0; ri < rows - 1; ri++) {
        const a0 = ri * W + c0, b0 = a0 + W;
        if (P[a0 * 3 + 1] < y - 4) break;
        if (P[b0 * 3 + 1] > y + 4) continue;
        r = Math.max(r, cut(a0, b0, y), cut(ri * W + c1, b0, y));
      }
    }
    return r;
  };
}

const interp = (xs, ys, x) => {
  let i = 1;
  while (i < xs.length - 1 && xs[i] < x) i++;
  const f = Math.min(Math.max((x - xs[i - 1]) / Math.max(xs[i] - xs[i - 1], 1e-6), 0), 1);
  return ys[i - 1] + (ys[i] - ys[i - 1]) * f;
};

// The creek leaving the island over its lip at stack angle `theta` (outward = (cos, 0, sin)); `lip` is the
// water surface there. It runs on to the rim, curls over and falls `drop` metres along a drag-limited
// trajectory, kept clear of the cliff, fading into the cloud sea between world y fadeY[0] and fadeY[1] (+/-8.8 m
// of noise). Lowering fadeY makes the sea cut it harder: that sea piles up against the stack to about y -148
// half the time and -100 at its highest 1% under the Rocks fall. Call after stack.build() so the clearance
// sees the real cliff mesh. userData: { path (centreline, top first; path[0] is the lip), widths, drop }.
export function edgeWaterfall(stack, { theta, lip, width = 3.2, speed = 2.2, drop = 175, fadeY = [-95, -150] }) {
  const out = new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta));
  const side = new THREE.Vector3(-out.z, 0, out.x);
  const probe = rockProbe(stack);
  const widthAt = (s) => width * (1 + 1.5 * smoothstep(0, 120, s));
  const veilAt = (v, s) => {
    const k = smoothstep(5, 90, s);
    return { w: widthAt(s) * lerp(v.wide[0], v.wide[1], k), push: lerp(v.push[0], v.push[1], k) };
  };
  const lx = lip.x - stack.cx, lz = lip.z - stack.cz;
  const B = lx * out.x + lz * out.z;
  // Smallest offset along `out` from the lip, starting from x, that keeps the point `lat` metres to the side
  // and `push` further out at least `margin` clear of the rock at height y.
  const clearX = (x, lat, push, y, margin) => {
    const qx = lx + side.x * lat, qz = lz + side.z * lat, Q = qx * qx + qz * qz;
    for (let k = 0; k < 4; k++) {
      const u = x + push;
      const R = probe(Math.atan2(qz + out.z * u, qx + out.x * u), y) + margin;
      const need = Math.sqrt(Math.max(B * B - Q + R * R, 0)) - B - push;
      if (need <= x + 1e-3) break;
      x = need;
    }
    return x;
  };
  // The same for every column of the sheet and both veils at drop s, spread by the shader's sway.
  const needX = (x, s, y, margin) => {
    let req = x;
    const strips = [{ w: widthAt(s), push: 0 }, ...(s >= 2 ? VEILS.map((v) => veilAt(v, s)) : [])];
    for (const { w, push } of strips) {
      const half = w / 2 + swayAt(s, w), n = Math.max(7, Math.ceil(half / 0.6) + 1);
      for (let j = 0; j < n; j++) req = Math.max(req, clearX(x, (j / (n - 1) * 2 - 1) * half, push, y, margin));
    }
    return req;
  };

  // The creek runs on over its bed to the rim, dipping slightly, then launches.
  const w0 = widthAt(0);
  let xL = 0.3;
  for (let j = 0; j < 7; j++) xL = clearX(xL, (j / 3 - 1) * w0 / 2, 0, lip.y, 0.05);
  const rows = [];
  const nA = Math.max(2, Math.ceil(xL / 0.25));
  for (let i = 0; i <= nA; i++) {
    const f = i / nA, x = xL * f;
    let y = lip.y - 0.12 * f * f;
    // Stay on top of the bed.
    for (let j = -1; j <= 1 && stack.capBVH; j++) {
      const px = lip.x + out.x * x + side.x * j * w0 / 4, pz = lip.z + out.z * x + side.z * j * w0 / 4;
      const g = stack.heightAt(px, pz);
      if (g !== null) y = Math.max(y, g + 0.04);
    }
    rows.push({ x, y, tau: x / speed });
  }

  // Free fall: a fine envelope of the drag-limited trajectory pushed clear of the rock, leaning out gently
  // ahead of buttresses and never swinging back in.
  const { y: yL, tau: tauL } = rows[nA];
  const sL = lip.y - yL, fallS = Math.max(drop - sL, 1);
  const fs = [], fx = [];
  for (let s1 = 0; ; s1 = Math.min(s1 + Math.min(0.2 + s1 * 0.03, 1.5), fallS)) {
    const s = sL + s1;
    const x = xL + (speed / KX) * (1 - Math.exp(-KX * fallTime(s1)));
    fs.push(s1);
    fx.push(s1 ? needX(x, s, yL - s1, 0.25 + 0.95 * smoothstep(0, 4, s)) : xL);
    if (s1 >= fallS) break;
  }
  for (let k = fx.length - 2; k > 0; k--) fx[k] = Math.max(fx[k], fx[k + 1] - LEAN * (fs[k + 1] - fs[k]));
  for (let k = 1; k < fx.length; k++) fx[k] = Math.max(fx[k], fx[k - 1]);
  // Rows 0.25 m apart at the lip, growing to 6 m; straight between rows, so wherever the envelope pokes
  // through a row segment lift its ends (only the far end of the first one: the launch point stays put).
  const rs = [0];
  for (let ds = 0.25; rs[rs.length - 1] < fallS; ds = Math.min(ds * 1.12, 6)) rs.push(Math.min(rs[rs.length - 1] + ds, fallS));
  const rx = rs.map((s1) => interp(fs, fx, s1));
  for (let i = 0, k = 1; i < rs.length - 1; i++) {
    for (; k < fs.length && fs[k] <= rs[i + 1]; k++) {
      const f = (fs[k] - rs[i]) / (rs[i + 1] - rs[i]);
      const lack = fx[k] - (rx[i] + (rx[i + 1] - rx[i]) * f);
      if (lack <= 0) continue;
      if (i) { rx[i] += lack; rx[i + 1] += lack; } else rx[1] += lack / f;
    }
  }
  for (let i = 1; i < rs.length; i++) {
    rx[i] = Math.max(rx[i], rx[i - 1]);
    rows.push({ x: rx[i], y: yL - rs[i], tau: tauL + fallTime(rs[i]) });
  }

  const sheetRows = rows.map(({ x, y, tau }) => {
    const s = Math.max(lip.y - y, 0);
    return { p: new THREE.Vector3(lip.x + out.x * x, y, lip.z + out.z * x), w: widthAt(s), s, tau };
  });
  const veils = VEILS.map((v, phase) => ({
    phase,
    rows: sheetRows.filter((r) => r.s >= 2).map((r) => {
      const { w, push } = veilAt(v, r.s);
      return { ...r, p: r.p.clone().addScaledVector(out, push), w };
    }),
  }));
  const pad = swayAt(drop, widthAt(drop) * VEILS[1].wide[1]) + 0.5;
  const uni = {
    out,
    wall: new THREE.Vector4(stack.cx, stack.cz, stack.edgeR(theta), stack.top + 1),
    fade: new THREE.Vector4(fadeY[0], fadeY[1], 1e4, 2e4),
    shape: new THREE.Vector4(2.2, 18, 120, DRIFT),
  };
  const sheet = new THREE.Mesh(sheetGeometry([{ rows: sheetRows }], side, 7, pad), fallMaterial('edge-fall', uni));
  sheet.renderOrder = 4;
  const veil = new THREE.Mesh(sheetGeometry(veils, side, 5, pad), fallMaterial('edge-fall-veil', { ...uni, veil: true }));
  veil.renderOrder = 4.1;
  const group = new THREE.Group();
  group.name = 'edge-fall';
  group.add(sheet, veil);
  group.userData = { path: sheetRows.map((r) => r.p.clone()), widths: sheetRows.map((r) => r.w), drop: sheetRows[sheetRows.length - 1].s };
  return group;
}

// A short white-water cascade down a rock face into a pool. points run top to bottom; the ribbon spans the
// horizontal perpendicular of `outward` (the unit direction away from the rock; by default the way the
// cascade runs, top to bottom).
// Its material's uDry stops it from the top (world/torBlast.js): set it to the seconds since the spring dried up and
// the water drains off down the face; userData.tau is how long the last of it takes to reach the bottom.
export function cascadeMesh(points, widths, { outward = null } = {}) {
  const top = points[0];
  const dir = outward ?? points[points.length - 1].clone().sub(top);
  const out = new THREE.Vector3(dir.x, 0, dir.z);
  if (out.lengthSq() < 1e-8) out.set(1, 0, 0);
  out.normalize();
  const side = new THREE.Vector3(-out.z, 0, out.x);
  const v0 = 1.2;
  const rows = [];
  let tau = 0, v = v0;
  points.forEach((p, i) => {
    const s = Math.max(top.y - p.y, 0);
    const v1 = Math.sqrt(v0 * v0 + 2 * G * s);
    if (i) tau += p.distanceTo(points[i - 1]) / ((v + v1) / 2);
    v = v1;
    rows.push({ p, w: widths[i], s, tau });
  });
  const total = rows[rows.length - 1].s;
  const mat = fallMaterial('cascade', {
    out,
    // The rock face as a wide column just behind the water, topped a little above the spill.
    wall: new THREE.Vector4(top.x - out.x * 60.5, top.z - out.z * 60.5, 60, top.y + 0.5),
    fade: new THREE.Vector4(-9000, -10000, total - 0.8, total + 0.3),
    // Breaks into strands down the face, so the rock shows through near the foot.
    shape: new THREE.Vector4(0.6, 2, 18, 0),
    freq: new THREE.Vector2(2.6, 2.4),
  });
  const m = new THREE.Mesh(sheetGeometry([{ rows }], side, 27, 0.84, 1.43), mat);
  m.name = 'cascade';
  m.renderOrder = 4;
  m.userData.tau = rows[rows.length - 1].tau;
  return m;
}

// ---------------------------------------------------------------------------------------------
// Stream: a physically based, refractive water surface.
//  - depth-dependent absorption reveals the creek bed through the ripples
//  - per-vertex true depth drives absorption tint, edge fade, and foam
//  - three flow-aligned normal layers scroll at different rates and scales
//  - caustics dance on the refracted bed; foam streaks gather at banks and rapids
//  - uv.x runs with the water's travel time, not distance: ripples and foam scroll along it at one uniform
//    rate, so they move faster where aSpeed is higher (stretching there) and never shear apart over time
// ---------------------------------------------------------------------------------------------
const FLOW_K = 2.3;   // the water runs (1 + FLOW_K * aSpeed) times as fast as in still stretches

export function streamGeometry(points, widths, depthAt, { across = 17, speedAt = () => 0 } = {}) {
  const pos = [], uv = [], dep = [], spd = [], idx = [], tangent = [];
  // Travel time in still-water metres: equal to the distance where aSpeed is 0.
  const rows = fitChannel(points, widths, depthAt);
  let flow = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const speed = speedAt(i / (points.length - 1));
    if (i) flow += p.distanceTo(points[i - 1]) / (1 + FLOW_K * (speed + spd[spd.length - 1]) / 2);
    const { nx, nz, left, right } = rows[i];
    for (let j = 0; j < across; j++) {
      // Anchor the UV at the centre. A wider bank must not slide the ripples sideways.
      const f = (2 * j) / (across - 1) - 1, o = f * (f < 0 ? left : right);
      const x = p.x + nx * o, z = p.z + nz * o;
      pos.push(x, p.y, z);
      uv.push(flow / 2.2, o / 2.2);
      // Signed, including dry ground. Clamping at the vertices moved
      // the zero contour into the bank on the final row of triangles.
      dep.push(depthAt(x, z, p.y));
      tangent.push(nz, -nx);
      spd.push(speed);
    }
    if (i) {
      const r0 = (i - 1) * across, r1 = i * across;
      for (let j = 0; j < across - 1; j++) idx.push(r0 + j, r0 + j + 1, r1 + j, r0 + j + 1, r1 + j + 1, r1 + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.userData.columns = across;
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1));
  g.setAttribute('aCurrent', new THREE.Float32BufferAttribute(tangent, 2));
  g.setAttribute('aWake', new THREE.BufferAttribute(new Float32Array(pos.length), 3));
  g.setAttribute('aSpeed', new THREE.Float32BufferAttribute(spd, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// A three.js chunk inlined with one line swapped: onBeforeCompile only sees the #include, not the chunk's text.
function chunkWith(name, from, to) {
  const src = THREE.ShaderChunk[name];
  if (!src.includes(from)) console.warn(`water: three.js chunk '${name}' has changed; patch not applied`);
  return src.replace(from, to);
}

const BANK_REFLECTION = /* glsl */ `
// Ray in horizontal metres. Return lateral offset, height at the near
// face and forward distance. The stream slopes, so use the actual ripple
// position, not a single level for an entire reflected camera.
vec3 bankHit(vec3 p, vec3 ray, vec2 centre, float radius) {
  vec2 delta=centre-p.xz;
  float t=dot(delta,ray.xz);
  float lateral=abs(dot(delta,vec2(ray.z,-ray.x)));
  float face=t-sqrt(max(0.,radius*radius-lateral*lateral));
  return vec3(lateral,p.y+max(0.,face)*ray.y,t);
}

// The sequoia, bedrock and cascade account for most of the horizon
// above the creek. These analytic silhouettes track wave displacement,
// sunlight and the state of the spring without another scene render.
vec4 creekMirror(vec3 p, vec3 view, vec3 n) {
  vec3 R=reflect(view,normalize(mix(vec3(0.,1.,0.),n,.53)));
  vec3 ray=R*inversesqrt(max(.0001,dot(R.xz,R.xz)));
  float visible=smoothstep(-.045,.035,R.y);
  vec3 bark=bankHit(p,ray,uRedwood.xz,3.4);
  float h=bark.y-uRedwood.y;
  float trunk=3.4+.94*(1.-smoothstep(0.,3.8,h))-2.58*smoothstep(3.,42.,h);
  float wood=(1.-smoothstep(trunk-.14,trunk+.12,bark.x))*(1.-smoothstep(42.,49.,h));
  float cap=length(vec2(bark.x*.092,(h-31.)*.045));
  float crown=(1.-smoothstep(.78,1.03,cap))*smoothstep(11.,18.,h);
  float tree=max(wood,crown)*smoothstep(.05,1.5,bark.z);
  vec3 crag=bankHit(p,ray,uTor.xz,uTor.w);
  float rock=(1.-smoothstep(uTor.w-.52,uTor.w+.08,crag.x))
    *(1.-smoothstep(uTor.y-.91,uTor.y+.23,crag.y))*smoothstep(0.,1.2,crag.z);
  vec3 chute=bankHit(p,ray,uCascade.xy,.39);
  float spray=uCascade.z*(1.-smoothstep(.21,.81,chute.x))
    *(1.-smoothstep(uTor.y-1.,uTor.y,chute.y))*smoothstep(.01,1.,chute.z);
  float inFront=1.-step(.01,crag.z)*step(crag.z,bark.z)*rock;
  vec3 colour=mix(vec3(.084,.067,.054),vec3(.80,.89,1.),spray);
  vec3 furrows=mix(vec3(.119,.049,.023),vec3(.042,.078,.032),crown);
  colour=mix(colour,furrows,tree*inFront);
  float cover=max(max(rock,spray),tree);
  return vec4(colour*(uAmbient*1.32+uSunLight*.092),cover*visible);
}
`;

export function createStreamMaterial(normalMap, { redwood, tor, cascade }, contacts) {
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  const m = new THREE.MeshPhysicalMaterial({
    // Transparent water uses the already drawn bed. Avoid a second draw
    // of the entire Rocks stack for Three's screen-space refraction.
    color: 0x27585a,
    roughness: 0.083,
    metalness: 0,
    ior: 1.333,
    specularIntensity: 1,
    envMapIntensity: 1.12,
    normalMap,
    normalScale: new THREE.Vector2(0.67, 0.67),
    transparent: true,
    depthWrite: false,
  });
  patchMaterial(m);
  const inner = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    inner(shader, renderer);
    shader.uniforms.uFoot = { value: contacts.hits };
    shader.uniforms.uDrift = { value: contacts.drifts };
    shader.uniforms.uRingsUntil = contacts.expires;
    shader.uniforms.uRedwood = {value:redwood};
    shader.uniforms.uTor = {value:tor};
    shader.uniforms.uCascade = {value:cascade};
    shader.uniforms.uSunLight = atmo.uSunLight;
    shader.uniforms.uAmbient = atmo.uAmbient;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aDepth; attribute vec2 aCurrent; attribute vec3 aWake; attribute float aSpeed;
        varying float vWDepth; varying float vSpeed; varying vec2 vCurrent;
        varying vec2 vFlowUv; varying vec3 vWake;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWDepth = aDepth; vCurrent = aCurrent; vWake = aWake; vSpeed = aSpeed; vFlowUv = uv;
        transformed.y += .023*aWake.y;
        // Gentle surface undulation (uv.x already runs faster in fast water).
        transformed.y += sin(uv.x * 5.0 - mod(uTime * 3.0, 6.2831853) + uv.y * 3.0) * 0.008 * smoothstep(0.02, 0.15, aDepth);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uSunLight; uniform vec3 uAmbient;
        uniform vec3 uRedwood; uniform vec4 uTor; uniform vec3 uCascade;
        varying float vWDepth; varying float vSpeed; varying vec2 vCurrent;
        varying vec2 vFlowUv; varying vec3 vWake;
        uniform vec4 uFoot[4];
        uniform vec2 uDrift[4];
        uniform float uRingsUntil;
        float foamAmt = 0.0;`)
      // After FOG_PARS_FRAG (patchMaterial), which declares uTime.
      .replace('void main() {', `${BANK_REFLECTION}
void main() {`)
      // Three ripple layers scrolling down the creek. The scroll is the same everywhere, so it can wrap by whole
      // texture tiles.
      .replace('#include <normal_fragment_maps>', chunkWith('normal_fragment_maps', 'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', `
        vec3 n1 = texture2D(normalMap, vNormalMapUv * vec2(3.0, 2.0) + vec2(-fract(uTime * 0.27), 0.0)).xyz * 2.0 - 1.0;
        vec3 n2 = texture2D(normalMap, vNormalMapUv * vec2(6.7, 4.7) + vec2(-fract(uTime * 0.48), fract(uTime * 0.04))).xyz * 2.0 - 1.0;
        vec3 n3 = texture2D(normalMap, vNormalMapUv * vec2(0.89, 0.94) + vec2(-fract(uTime * 0.132), 0.31)).xyz * 2.0 - 1.0;
        vec3 mapN = normalize(vec3(n1.xy * 0.8 + n2.xy * 0.55 + n3.xy * 0.9, 1.0));
        // Part the flow around emergent stones. The crest has a
        // shallower upstream edge and turbulent ripples in the lee.
        mapN.xy *= .52 + vSpeed*.74 + .85*vWake.z;
        mapN.xy += vec2(vWake.y*.084,vWake.x*.11);
        float splash = 0.;
        if (uTime < uRingsUntil) {
          vec2 pixel = fwidth(vFogWorld.xz);
          float visible = 1.-smoothstep(.014,.081,max(pixel.x,pixel.y));
          vec2 slope = vec2(0.);
          for(int i=0; i<4; i++){
            float age = uTime-uFoot[i].z;
            vec2 d = vFogWorld.xz-uFoot[i].xy-uDrift[i]*age;
            if (age<0. || age>=.96 || dot(d,d)>2.1) continue;
            float r = sqrt(dot(d,d)+.0004);
            // A short train of expanding ripples. The centre advects
            // with the current, even if the player turns back up stream.
            float crossCurrent=dot(d,vec2(-vCurrent.y,vCurrent.x));
            float grain=.008*n2.z+.014*n1.z+.026*dot(mapN.xy,vec2(1.,.59));
            float wave = r-age*1.17+grain*(.72+.7*age)+crossCurrent*.048;
            float env = max(0.,1.-abs(wave)*3.7);
            float k = env*env*(1.-smoothstep(.06,.96,age))*visible*uFoot[i].w;
            float phase = 57.*wave;
            slope += d/r * sin(phase)*k;
            // Break the crest into beads and streaks, letting the
            // faster pressure wave outrun the entrained air.
            float froth=clamp(.45+.58*n2.z+.42*n1.z+.37*n3.z,0.,1.);
            float bead=(.11+.89*froth)*(.11+.89*cos(phase));
            splash = max(splash,bead*k*(1.-smoothstep(.09,.55,age)));
          }
          mapN.xy += .33*vec2(dot(slope,vCurrent),dot(slope,vec2(-vCurrent.y,vCurrent.x)));
        }
        // Calm at the very edges.
        mapN.xy *= smoothstep(0.0, 0.08, vWDepth);`))
      .replace('#include <transmission_fragment>', `#include <transmission_fragment>
        {
          float deep=smoothstep(.04,.48,vWDepth);
          float grazing=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),4.);
          float waviness=clamp(dot(mapN.xy,mapN.xy)*5.,0.,1.);
          float film = smoothstep(.012,.19,vWDepth);
          float sunAngle = clamp(uSunDir.y,0.,1.);
          // At grazing incidence the sky and dark banks dominate. The
          // vertical view retains the finer detail of submerged stones.
          float path = max(.0,vWDepth)*mix(1.,1.47,grazing);
          vec3 ext=exp2(-path*vec3(4.15,1.42,1.12));
          totalDiffuse*=mix(vec3(1.22,1.19,.81),vec3(.32,.72,.78),deep);
          totalDiffuse+=vec3(.009,.058,.053)*(uAmbient+projectedSun*uSunLight*(.11+.19*sunAngle))*(1.-ext);
          totalSpecular*=1.+1.36*waviness;
          diffuseColor.a=clamp(.125+.134*film+.55*(1.-ext.g)+.69*grazing,0.,.982);
          // Interference of two skewed ripple systems. Evaluate on the
          // pebbles rather than the water's scrolling UV, with the local
          // refracted displacement from the flowing normal. Use analytic
          // footprint smoothing as lines approach a pixel in width.
          vec2 bedP=vFogWorld.xz+mapN.xy*(.13+.65*deep);
          vec2 phase=mat2(12.,-9.,7.,14.)*bedP;
          vec2 swell=sin(phase*.64+1.41*uTime+cos(phase.yx*.35-.81*uTime)*2.);
          vec2 crest=cos(phase+swell.yx*1.72+vec2(.64,-.83)*uTime);
          float fold=crest.x+crest.y+.36*swell.x;
          float feather=max(fwidth(fold),.048);
          float net=(1.-smoothstep(.03,.12+feather,abs(fold)))*(.16/(.16+feather));
          float caustic=net*smoothstep(.025,.18,vWDepth)*(1.-smoothstep(.48,1.,vWDepth));
          totalDiffuse+=caustic*vec3(.76,.94,.85)*(uSunLight*projectedSun*.103+uAmbient*.072);
          // Two scales of foam with different travel times, using the
          // spare blue channel of the existing ripple map. Both repeat
          // exactly and the mip chain filters thin crests at distance.
          vec2 fu = vFlowUv*vec2(.2875,.49);
          // A narrow current was nearly a straight stripe in the rapids.
          // Bend the crest through the coarse ripples, break its edge
          // with small bubbles and stretch only the longer filaments.
          // The accelerating reach stretches the travel UV. Let the
          // crossing swells break those long parallel tracks at the lip.
          fu.y += .026*vWake.x + .009*n3.z + .01*n1.y + vSpeed*(.059*n3.z + .019*n2.z);
          float a = texture2D(normalMap,fu-vec2(fract(uTime*.064),0.)).b;
          float b = texture2D(normalMap,fu*vec2(1.68,1.75)+vec2(-fract(uTime*.106),.341+.007*n1.x)).b;
          float streak = a*.61+b*.39;
          float bubbles = .14*n2.z+.074*n1.z;
          streak += bubbles + .036*n3.b;
          float bank = 1.0-smoothstep(.022,.114,vWDepth);
          float white = vSpeed*.74+bank*.56+vWake.z*.87+.026;
          float fs = fwidth(streak);
          float veil = smoothstep(.561-.24*fs,.866+.48*fs,streak);
          float collar = smoothstep(.04,.6,vWake.y)*(.11+.69*veil);
          foamAmt = clamp(veil*white+collar+splash*(.22+.54*veil),0.,1.);
          diffuseColor.a=mix(diffuseColor.a,1.,foamAmt);
          vec3 foamCol = uAmbient * 1.6 + projectedSun * uSunLight * 0.22;
          totalDiffuse = mix(totalDiffuse, foamCol, foamAmt * 0.85);
          // Light scattering back through the body of the water.
          vec3 Vw = normalize(vFogWorld - cameraPosition);
          vec4 bankLight=creekMirror(vFogWorld,Vw,transformDirectionByInverseViewMatrix(normal,viewMatrix));
          float mirror=bankLight.a*(1.-foamAmt)*smoothstep(.014,.126,vWDepth);
          float gloss=.082+.88*pow(grazing,.71);
          totalSpecular=mix(totalSpecular,bankLight.rgb*gloss,mirror*.97);
          totalDiffuse*=1.-mirror*(.25+.71*gloss);
          diffuseColor.a=mix(diffuseColor.a,.985,mirror*(.33+.67*gloss));
          float scatter = pow(max(dot(Vw, uSunDir), 0.0), 4.0) * smoothstep(0.05, 0.4, vWDepth);
          totalDiffuse += vec3(0.05, 0.24, 0.22) * projectedSun * uSunLight * scatter * 0.13 * (1.-mirror);
        }`)
      .replace('#include <opaque_fragment>', `
        diffuseColor.a *= smoothstep(-.004, .067, vWDepth);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'db:stream';
  return m;
}
