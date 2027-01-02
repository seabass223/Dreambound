import * as THREE from 'three';
import { Rng } from '../core/rng.js';
import { scans } from './scans.js';

// Bulbs in cave.glb are grouped by an integer id in U and circuit in V.
// Recover the actual centres. This keeps drifts and specular lobes attached
// to fixtures even if the tunnel curves are reauthored.
function fixtures(pieces, origin) {
  const bulbs = new Map();
  for (const geo of pieces) {
    const { position, uv } = geo.attributes;
    for (let i = 0; i < position.count; i++) {
      const id = Math.floor(uv.getX(i));
      const circuit = Math.floor(1 - uv.getY(i));
      if (circuit !== 1 && circuit < 20) continue;
      let bulb = bulbs.get(id);
      if (!bulb) {
        bulb = { local: new THREE.Vector3(), count: 0, line: circuit - 20 };
        bulbs.set(id, bulb);
      }
      bulb.local.x += position.getX(i);
      bulb.local.y += position.getY(i);
      bulb.local.z += position.getZ(i);
      bulb.count++;
    }
  }
  const list = [];
  for (const bulb of bulbs.values()) {
    const p = bulb.local.divideScalar(bulb.count);
    const r = Math.hypot(p.x, p.z);
    if (r < 18 && p.y < 2.4) continue; // the generator's status panel
    bulb.world = p.clone().add(origin);
    bulb.hub=r<15;
    bulb.view=new THREE.Vector3();
    bulb.pendant = r < 1;
    bulb.intensity = bulb.pendant ? 1.85 : bulb.hub ? 0.9 : 0.58;
    list.push(bulb);
  }
  return list;
}

const STRATA = /* glsl */ `
uniform sampler2D uBasalt, uBasaltN, uBeach, uBeachN;
uniform vec4 uSpill[5];
uniform float uCaveTime;


// Use the same axis weights for colour and tangent-space normal gradients.
// Project the perturbation into the geometric tangent plane where axes meet.
vec3 grotto(vec3 tint) {
  vec3 p = vCaveP;
  vec3 g = normalize(vCaveN);
  vec3 eye = normalize((cameraPosition - uFloor) - vCaveP);
  vec3 weights = g*g;
  weights *= weights;
  weights /= dot(weights, vec3(1.));
  vec3 q = p * .265;
  vec2 nx = texture2D(uBasaltN,q.zy).rg * 2. - 1.;
  vec2 ny = texture2D(uBasaltN,q.xz).rg * 2. - 1.;
  vec2 nz = texture2D(uBasaltN,q.xy).rg * 2. - 1.;
  vec3 fine = weights.x * vec3(0.,nx.yx) + weights.y * vec3(ny.x,0.,ny.y)
    + weights.z * vec3(nz,0.);
  vec3 bed = texture2D(uBasalt,q.zy).rgb * weights.x +
             texture2D(uBasalt,q.xz).rgb * weights.y +
             texture2D(uBasalt,q.xy).rgb * weights.z;
  float grit = texture2D(uTex,p.xz*.104 + p.y*vec2(.07,.15)).r;
  vec2 beach = p.xz*.51;
  vec3 chips = texture2D(uBeach,beach).rgb;
  vec2 chipsN = texture2D(uBeachN,beach).rg * 2. - 1.;
  float upward = smoothstep(.78,.99,g.y);
  float gravel = upward * smoothstep(.228,.315,grit+.09*(bed.r-.22));
  // A grey-blue mineral wash over the ochre bedding. Damp streaks collect
  // on the walls and run into shallow hollows on the footpaths.
  float band = sin(2.9*p.y+.53*p.z+.31*p.x+3.3*(bed.g-.19)+.64*sin(.54*p.x));
  float calcite = smoothstep(.63,1.27,band + 1.7*(grit-.21));
  vec3 rock = bed * vec3(1.03,1.52,2.22) * mix(.83,1.34,calcite);
  rock = mix(rock,chips*vec3(1.,1.13,1.31),.71*gravel);
  fine = mix(fine,vec3(chipsN.x,0.,chipsN.y),gravel);
  float seep = smoothstep(.19,.38,grit + bed.b*.44);
  float puddle = upward * (1.-smoothstep(.215,.253,grit+.12*chips.r+.085*bed.r));
  float wet = max(puddle,.67*seep);
  vec2 ripple = vec2(sin(26.*p.z+uCaveTime),sin(36.*p.x-uCaveTime*.8));
  vec3 detail = mix(fine, .009*vec3(ripple.x,0.,ripple.y),puddle);
  vec3 n = normalize(g + .92*(detail - dot(detail,g)*g));
  float grazing = 1. - clamp(dot(n,eye),0.,1.);
  float fresnel = .048 + .83*pow(grazing,5.);
  vec3 lux = caveLight();
  vec3 base = rock * tint * mix(1.08,.55,wet);
  vec3 light = base * lux;
  float lobe = mix(15.,144.,wet*wet);
  // The lightmaps still drive all diffuse and occlusion, including dark
  // circuits. Evaluate specular only for nearby lamps. They fade at the
  // budget radius, so replacing a lamp never switches a highlight abruptly.
  for (int i=0;i<5;i++) {
    vec3 delta = uSpill[i].xyz-vCaveP;
    float d2 = dot(delta,delta);
    vec3 l = delta*inversesqrt(max(.0001,d2));
    vec3 h = normalize(l+eye);
    float spec = pow(max(0.,dot(n,h)),lobe);
    float w = uSpill[i].w * (1.-smoothstep(74.,215.,d2)) / (1.+d2*.52);
    float front = max(0.,dot(g,l));
    float angular = dot(n,l)-dot(g,l);
    light *= clamp(1.+angular*w*4.,.68,1.38);
    light += vec3(1.,.69,.36) * w * (spec*(lobe+2.)*.56) *
      (.058+fresnel) * smoothstep(-.04,.24,front) * (.38+wet);
  }
  // Soft blue skylight trapped in the wet facets, modulated by baked light.
  light += vec3(.064,.129,.19)*wet*fresnel*min(1.,lux.g*3.);
  return light;
}
`;

// A few hundred dust flecks carried by the draft in the lamp wells. All
// positions and intensities evolve on the GPU in one depth-tested draw.
function drift(root, lamps, lines, time) {
  const rng = new Rng(1836),
    points = [],
    seeds = [];
  for (const lamp of lamps) {
    const { pendant } = lamp;
    const radius = pendant ? 2.1 : 0.76,
      height = pendant ? 5.4 : 1.8;
    for (let i = 0; i < (pendant ? 165 : 26); i++) {
      const a = rng.float(0, Math.PI * 2),
        r = radius * Math.sqrt(rng.next());
      const { x, y, z } = lamp.local;
      points.push(x + r * Math.cos(a), y - rng.float(0.12, height), z + r * Math.sin(a));
      seeds.push(rng.next(), rng.next(), lamp.line, lamp.intensity);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uLine: lines, uTime: time },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform vec4 uLine;
      uniform float uTime;
      varying float intensity;
      void main(){
        float f=seed.x*36.2+uTime*(.32+seed.y*.57);
        vec3 p=position+vec3(.19*sin(f*.73),.24*cos(f),.21*sin(f*.49));
        vec4 mv=modelViewMatrix*vec4(p,1.);
        float activeLine=seed.z<0.?1.:uLine[int(clamp(seed.z,0.,3.))];
        intensity=activeLine*seed.w*(.17+.47*seed.y)*pow(.5+.5*sin(f*1.34),3.)*
          smoothstep(.5,1.7,-mv.z)*(1.-smoothstep(6.,14.,-mv.z));
        gl_PointSize=clamp(9./max(.2,-mv.z),1.2,4.);
        gl_Position=projectionMatrix*mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float intensity;
      void main(){
        vec2 d=gl_PointCoord*2.-1.;
        gl_FragColor=vec4(vec3(1.,.79,.47),intensity*(1.-smoothstep(.02,1.,dot(d,d))));
      }
    `,
  });
  const dust = new THREE.Points(geo, mat);
  dust.name = 'Lamp dust';
  root.add(dust);
  return dust;
}

export function caveSurface(ctx, root, bulbs, time, U) {
  if (!bulbs?.length || !scans.rock || !scans.river) return;
  const lamps = fixtures(bulbs, root.position);
  ctx.fx.setCaveLights?.({lamps,power:U.uLine,visible:[],ready:()=>root.visible && root.parent.visible && !ctx.riding});
  const spill = Array.from({ length: 5 }, () => new THREE.Vector4());
  const motes = drift(root, lamps, U.uLine, time);
  const old = new THREE.Vector3(Infinity, 0, 0);
  return {
    patch(sh) {
      Object.assign(sh.uniforms, {
        uBasalt: { value: scans.rock.map },
        uBasaltN: { value: scans.rock.normal },
        uBeach: { value: scans.river.map },
        uBeachN: { value: scans.river.normal },
        uSpill: { value: spill },
        uCaveTime: time,
      });
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', STRATA + '\nvoid main() {');
    },
    update() {
      const eye = ctx.camera.position;
      motes.visible = !ctx.fx.economical && !ctx.riding;
      if (old.distanceToSquared(eye) > 0.15) {
        old.copy(eye);
        for (const bulb of lamps) bulb.d = eye.distanceTo(bulb.world);
        lamps.sort((a, b) => a.d - b.d);
      }
      const far = Math.min(18, lamps[spill.length]?.d ?? 18);
      for (let i = 0; i < spill.length; i++) {
        const b = lamps[i];
        if (!b) {
          spill[i].w = 0;
          continue;
        }
        const fade = THREE.MathUtils.smoothstep(far - eye.distanceTo(b.world), 0, 3.5);
        const k = b.line < 0 ? 1 : U.uLine.value.getComponent(b.line);
        spill[i].copy(b.local).w = k * fade * b.intensity;
      }
    },
  };
}
