import { cloudShelf, plateauShadows } from './cloudShelf.js';
import * as THREE from 'three';
import { atmo, STORM_GLSL } from './atmosphere.js';
import { NOISE_GLSL, SKY_UNIFORMS_GLSL, SKY_FUNC_GLSL } from './glsl.js';
import { Textures } from './textures.js';
import { CLOUD_DECK_Y, STACKS } from '../config.js';
import { Rng } from '../core/rng.js';

// The storm (render/storm.js; atmosphere.js STORM_GLSL): its overcast takes the moonlight off the sea, and lightning
// lights the clouds from inside: a faint wash everywhere and a glow round the stroke (k: how tight).
const FLASH_GLSL = /* glsl */ `
${STORM_GLSL}
vec3 cloudFlash(vec3 dir, float k) {
  float toward = max(dot(dir, uFlash.xyz), 0.0);
  return FLASH_TINT * uFlash.w * (0.03 + pow(toward, k) * 0.45);
}
`;

// ---------- Cloud sea far below ----------
// A static, densely tessellated disc around the stacks whose vertices billow upward. Clouds pile up
// around each stack so the cliffs sink into soft, moving domes instead of a flat plane.
const SEA_FUNCS = /* glsl */ `
uniform vec4 uStacks[5];
uniform sampler2D uBank;
uniform vec3 uSunDir;
uniform float uStorm;
varying float vShade;
void bank(vec2 p) {
  // The red channel encodes the height of a cluster. GB store its two
  // derivatives. The numerical gradient of three 5-octave displacements
  // would otherwise repeat at every vertex.
  vec2 drift=uWind*uTime;
  const mat2 R=mat2(.8,.6,-.6,.8);
  vec3 a=textureLod(uBank,p*(1./1900.)+drift*.00068,0.).rgb;
  vec3 b=textureLod(uBank,R*p*(1./713.)+drift*.00124+.271,0.).rgb;
  vec2 offset=vec2(128./255.);
  vec2 slope = (a.gb-offset)*1.74+transpose(R)*(b.gb-offset)*2.1;
  float h=clamp(51.+(a.r-.69)*108.+(b.r-.69)*52.,.4,90.);
  float occlusion=0.;
  vec3 L=normalize(uSunDir+vec3(0.,0.,1e-5));
  vec2 sun=L.xz*inversesqrt(max(.0001,dot(L.xz,L.xz)));
  float tanAlt=L.y/max(.03,length(L.xz));
  // Drifting cloud collars around each pillar. Include the derivative
  // of the exponential rise, and project each island on the clouds.
  for (int i=0;i<5;i++) {
    vec2 q=p-uStacks[i].xy;
    float d=length(q);
    float rim=uStacks[i].z;
    float rise=exp(-max(0.,d-rim)/90.);
    float churn=(.78+.22*b.r);
    h+=117.*rise*churn;
    slope-=(1.16*rise*churn*smoothstep(rim-15.,rim+20.,d)/max(.01,d))*q;
    float along=-dot(q,sun);
    float across=abs(dot(q,vec2(sun.y,-sun.x)));
    float spread=40.+.16*max(0.,along);
    float shade=(1.-smoothstep(.5*rim,rim+spread,across))*smoothstep(-rim,.15*rim,along);
    shade*=1.-smoothstep(205.,310.,along*tanAlt);
    occlusion=max(occlusion,shade);
  }
  vShade=occlusion*smoothstep(-.06,.045,L.y)*(1.-uStorm);
  float fade=1.-smoothstep(2100.,4500.,length(p));
  vHeight=h*fade;
  vNormal2=normalize(vec3(-slope.x*fade,1.,-slope.y*fade));
}
`;

const seaVert = /* glsl */ `
uniform float uTime;
uniform vec2 uWind;
varying vec3 vWorld;
varying vec3 vNormal2;
varying float vHeight;
${SEA_FUNCS}
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  bank(w.xz);
  w.y+=vHeight;
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const seaFrag = /* glsl */ `
${SKY_UNIFORMS_GLSL}
uniform vec3 uSunLight;
uniform vec3 uAmbient;
uniform vec2 uWind;
uniform sampler2D uBank;
varying vec3 vWorld;
varying vec3 vNormal2;
varying float vHeight;
varying float vShade;
${SKY_FUNC_GLSL}
${FLASH_GLSL}

void main() {
  vec3 V = vWorld - cameraPosition;
  float dist = length(V);
  vec3 dir = V / dist;
  float t = uTime;
  // Piled, rounded forms. Two independently advected scales maintain
  // parallax in a dive and remain filtered through the telescope.
  const mat2 rot=mat2(.6,-.8,.8,.6);
  vec2 p = vWorld.xz + vHeight*vec2(.23,-.13);
  vec2 bankUV=p*(1./519.)+uWind*t*.00164;
  vec3 bank=texture2D(uBank,bankUV).rgb;
  vec3 curl=texture2D(uBank, rot*p*(1./152.)+uWind*t*.0023+.4).rgb;
  float nearDetail=1.-smoothstep(480.,1650.,dist);
  float d1=.51+(bank.r-.69)*1.33+(curl.r-.69)*.54*nearDetail;
  vec2 offset=vec2(128./255.);
  vec2 slope=(bank.gb-offset)*2.62 + transpose(rot)*(curl.gb-offset)*1.91*nearDetail;
  vec3 n=normalize(vNormal2-vec3(slope.x,0.,slope.y));

  bool sunUp = uSunDir.y > -0.05;
  vec3 L = sunUp ? uSunDir : uMoonDir;
  float lightAmt = sunUp ? 1.0 : 0.06 * uNight * (1.0 - uStorm);
  vec3 lightCol = sunUp ? uSunLight : vec3(0.32, 0.4, 0.62);
  float wrap = clamp(dot(n, normalize(L + vec3(0.,.11,0.))) * .57+.43,0.,1.);
  // Distant ridges self-shade. A soft penumbra falls behind each stack
  // up to the point where the light ray clears its upper edge.
  // Trace a short distance toward the key through the same filtered
  // height map. A lit tip on a bank casts a blue shadow below itself.
  // Let light bleed through thin crests, especially when backlit.
  float crown=smoothstep(18.,132.,vHeight);
  float lowSun=1.-smoothstep(.01,.85,L.y);
  float reach=.025+.043*lowSun;
  vec3 blocker=texture2D(uBank,bankUV+L.xz*reach,1.45).rgb;
  float thickness=blocker.r-bank.r+.13*(.65-wrap)+.15*(.62-curl.r);
  float trans=1.-(.46+.46*lowSun)*smoothstep(.025,.38,thickness-.11*L.y);
  float ridge=smoothstep(.11,.865,d1*.89+wrap*.24+.082*crown);
  float valley=.50+.21*crown+.37*d1;
  float lighting=lightAmt*(.24+.76*wrap)*(1.-.89*vShade);
  float ao=mix(.44,1.09,ridge)*valley;
  vec3 amb=mix(uZenith,horizonColor(dir),.32)*.80+uAmbient*.44;
  float mu=clamp(dot(dir,uSunDir),0.,1.);
  float fwd=mu*mu;
  fwd*=fwd;
  fwd*=fwd;
  float rim=1.-clamp(dot(n,-dir),0.,1.);
  rim*=rim;
  float silver=rim*(1.-ridge*.68)+.32*(1.-trans);
  vec3 lit=lightCol*(.118+.235*ridge)*lighting;
  vec3 col=amb*ao*(1.-.29*vShade)+lit*valley*trans;
  col+=uSunGlow*(fwd*(.12+.56*silver)+.095*rim)*ridge*(1.-vShade*.8);

  // Match the sky radiance on both sides of the far ring, including
  // scattering below a low sun and the solid edge of the storm ceiling.
  vec3 hor = skyGradient(dir) + sunAndGlow(dir);
  vec3 deck = mix(uHorizonAway, uZenith, smoothstep(-.05, .6, dir.y));
  hor = mix(hor, deck, uStorm * smoothstep(-.12,.05,dir.y));
  float fog = 1.0 - exp(-pow(dist * 0.000308, 1.32));
  col = mix(col, hor, clamp(fog, 0.0, 1.0));
  // Lightning: near, the billows round the stroke light up, crowns most; far, it becomes the sky's own flash at the
  // horizon (sky.js), so the two meet there without a seam.
  if (uFlash.w > 0.0) col += mix(cloudFlash(dir, 5.0) * (0.45 + 0.55 * crown) * (0.9 + d1 * 0.3), skyFlash(dir, 0.5), clamp(fog, 0.0, 1.0));
  if (uUnderground > 0.5) col = vec3(0.0);
  gl_FragColor = vec4(max(col,vec3(0.)), 1.0);
}
`;

// ---------- Billboard sky clouds ----------
const puffVert = /* glsl */ `
uniform float uCumulus;
uniform vec3 uSunDir;
uniform float uTime;
uniform vec2 uWind;
uniform vec4 uStacks[5];
attribute vec4 aCloud; // size, seed, speed, kind (0 high, 1 low drifting, 2 collar around a stack base)
varying vec2 vUv;
varying float vAlpha;
varying float vShade;
varying vec3 vDir;
varying vec3 vDetail;
varying vec3 vWorld;
varying vec4 vStack;   // a collar's stack: its centre (xz) and wall radius; radius < 0 for other clouds
void main() {
  vec3 c = instanceMatrix[3].xyz;
  float span = 9000.0;
  bool collar = aCloud.w > 1.5;
  if (collar) {
    // Collars churn in place around their stack instead of drifting away.
    float ph = aCloud.y * 40.0;
    c.xz += vec2(sin(uTime * 0.021 * aCloud.z + ph), cos(uTime * 0.017 * aCloud.z + ph * 1.3)) * 28.0;
    c.y += sin(uTime * 0.05 + ph) * 7.0;
  } else {
    c.xz += uWind * uTime * aCloud.z;
    c.xz = mod(c.xz - cameraPosition.xz + span * 0.5, span) + cameraPosition.xz - span * 0.5;
  }
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float size = aCloud.x;
  vec3 wp = c + right * position.x * size + up * position.y * size * 0.55;
  vUv = uv;
  vec3 channel=abs(fract(aCloud.y+vec3(0.,.33333,.66667))-.5)*3.;
  vDetail=max(vec3(1.)-channel,vec3(0.));
  if(uCumulus>.5) {
    // Alternate mirrored volumes. Rotate the incident light into the
    // same tangent frame as the baked gradients and keep a mip gutter.
    float tile=floor(aCloud.y*4.);
    float mirror=step(.5,fract(aCloud.y*4.));
    vUv=.5*(mix(vec2(.009),vec2(.991),vec2(abs(uv.x-mirror),uv.y))+
             vec2(mod(tile,2.),floor(.5*tile)));
    vDetail=mat3(viewMatrix)*uSunDir;
    vDetail.x*=1.-2.*mirror;
  }
  float a = 1.0;
  vWorld = wp;
  vStack = vec4(0.0, 0.0, -1.0, 0.0);
  if (collar) {
    // A collar hugs its stack, so it can't be kept off it like the others: it's faded per pixel near the wall instead
    // (see the fragment shader), or its billboard, turning with the view, slices the cliff in a line that moves.
    float best = 1e9, other = 0., nearest = 0.;
    for (int i = 0; i < 5; i++) {
      float d = length(c.xz - uStacks[i].xy);
      float lift = 109. * exp(-max(0.,d-uStacks[i].z)/90.);
      other += lift;
      if (d < best) {
        best = d; nearest = lift;
        vStack.xyz = vec3(uStacks[i].xy, uStacks[i].z / 1.15);
      }
    }
    vStack.w = ${CLOUD_DECK_Y.toFixed(1)} + 63. + other - nearest;
  }
  // Never slice through a stack.
  if (!collar) {
    for (int i = 0; i < 5; i++) {
      float d = length(c.xz - uStacks[i].xy) - uStacks[i].z;
      a *= smoothstep(size * 0.15, size * 0.75, d);
    }
  }
  float cd = length(c - cameraPosition);
  a *= smoothstep(size * 0.4, size * 1.4, cd);
  a *= 1.0 - smoothstep(span * 0.33, span * 0.5, length(c.xz - cameraPosition.xz));
  vAlpha = a;
  vShade = position.y * 0.5 + 0.5;
  vDir = normalize(wp - cameraPosition);
  // All four vertices have the same alpha factor. Fully faded sprites
  // need no rasterization, even when they cross the near plane.
  gl_Position = a < .012 ? vec4(0.,0.,2.,1.) : projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const puffFrag = /* glsl */ `
uniform float uCumulus;
${SKY_UNIFORMS_GLSL}
uniform sampler2D uMap;
uniform vec3 uSunLight;
uniform vec3 uAmbient;
varying vec2 vUv;
varying float vAlpha;
varying float vShade;
varying vec3 vDir;
varying vec3 vDetail;
varying vec3 vWorld;
varying vec4 vStack;
${NOISE_GLSL}
${SKY_FUNC_GLSL}
${FLASH_GLSL}
void main() {
  vec2 uv = vUv;
  vec4 cloud = texture2D(uMap, uv);
  float tex = cloud.a;
  if (tex < .023) discard;
  float n = uCumulus>.5 ? cloud.b : dot(cloud.rgb,vDetail);
  float a = uCumulus>.5 ? tex*vAlpha*.67 :
     smoothstep(0.05, 0.9, tex * (0.55 + n * 0.9)) * vAlpha * 0.8;
  // A collar thins out over its last 40 m to its stack's wall (and is gone inside it): no hard line where it meets the rock.
  if (vStack.z > 0.0) {
    float d=length(vWorld.xz-vStack.xy);
    // Thin the card as it approaches the opaque billows. Approximate
    // their envelope with the same exponential falloff as seaHeight.
    float swell=vStack.w+109.*exp(-max(0.,d-1.15*vStack.z)/90.);
    a*=smoothstep(-4.,40.,d-vStack.z)*smoothstep(-16.,35.,vWorld.y-swell);
  }
  if (a < 0.01) discard;
  float twilight = (1.0 - smoothstep(-0.02, 0.25, uSunDir.y)) * smoothstep(-0.22, -0.04, uSunDir.y);
  vec3 light = uSunLight * 0.1 + uHorizonSun * (0.12 + twilight * 0.7) + uSunGlow * 0.06;
  vec3 amb = mix(horizonColor(vDir), uZenith, 0.45) * 0.85 + uAmbient * 0.4;
  float shade = mix(0.45, 1.0, vShade) * (0.8 + n * 0.4);
  vec3 col = amb * (0.65 + 0.35 * shade) + light * shade * 0.8;
  float fwd = pow(max(dot(vDir, uSunDir), 0.0), 6.0);
  col += uSunGlow * fwd * (1.0 - tex) * 0.5;
  col = mix(col, horizonColor(vDir), 0.25);
  if(uCumulus>.5) {
    // A short optical path admits more orange light near sunset.
    // Under a thick crown the sky remains blue even in late afternoon.
    vec2 grad=cloud.rg*2.-1.;
    float facing=dot(vDetail.xy,grad)+vDetail.z*.49;
    float thick=tex*(1.-cloud.b);
    float skylight=clamp(.79*cloud.b+.43*vShade,0.,1.);
    float edge=1.-tex*tex;
    float sunbeam=smoothstep(-.42,.95,facing+.63*skylight);
    float phase=fwd;
    vec3 indirect=amb*(.44+.64*skylight-.22*thick);
    vec3 direct=(.249*uSunLight+.13*uHorizonSun)*(.19+.83*sunbeam)*(.51+.49*skylight);
    vec3 soft=uSunGlow*phase*(.15+.95*edge)*(.69+.68*skylight);
    col=indirect+direct+soft;
    float distanceSky=length(vWorld-cameraPosition);
    float blend=.08+.76*smoothstep(540.,3100.,distanceSky);
    col=mix(col,skyGradient(normalize(vDir)),blend);
  }
  // Night: dim, moonlit silhouettes.
  col = mix(col, amb * 0.3 + vec3(0.004, 0.005, 0.009), uNight * 0.92);
  // Lightning lights a puff from inside: its thick middle most.
  if (uFlash.w > 0.0) col += cloudFlash(vDir, 3.0) * (0.5 + n * 0.7) * (0.4 + 0.4 * tex);
  gl_FragColor = vec4(col * a, a);
}
`;

export function createClouds() {
  const group = new THREE.Group();
  group.name = 'clouds';

  const stackU = Object.values(STACKS).map((st) => new THREE.Vector4(st.x, st.z, st.r * 1.15, 0));
  // The first frame waits for this single repeatable density/slope tile.
  // Use data channels. No color transform or alpha premultiplication.
  const tile = new THREE.TextureLoader().loadAsync(import.meta.env.BASE_URL + 'pbr/cloud-bank.webp');
  const bank = { value: null };
  const seaReady = tile
    .then((t) => {
      t.flipY = false;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      bank.value = t;
    })
    .catch(() => {
      // A missing optional art asset in a development checkout still leaves
      // a continuous sea with the geometric collars and ambient sky.
      const t = new THREE.DataTexture(new Uint8Array([176, 128, 128, 255]), 1, 1);
      t.needsUpdate = true;
      bank.value = t;
    });
  const seaMat = new THREE.ShaderMaterial({
    uniforms: { ...atmo, uStacks: { value: stackU }, uBank: bank },
    vertexShader: seaVert,
    fragmentShader: seaFrag,
    depthWrite: true,
  });
  const shelf = cloudShelf();
  let occlusion;
  const sea = new THREE.Mesh(shelf.geometry, seaMat);
  sea.name = 'cloud shelf';
  sea.position.y = CLOUD_DECK_Y;
  sea.frustumCulled = false;
  sea.renderOrder = 8;
  group.add(sea);

  // The sparse volume masks are independent of the small, soft puffs
  // used by the waterfall and the blast. Preserve that fallback for dev
  // checkouts missing the generated cloud atlas.
  const uMap = { value:null }, uCumulus={value:0};
  const mistReady = new THREE.TextureLoader()
    .loadAsync(import.meta.env.BASE_URL+'pbr/cumuli.webp')
    .then(t=>{
      uMap.value=t;
      uCumulus.value=1;
    }).catch(()=>{uMap.value=Textures.puff();});
  const ready=Promise.all([seaReady,mistReady]);

  // Sprites
  const r = new Rng(1234);
  const sprites = [];
  const addCloud = (cx, cy, cz, scale, speed, low) => {
    const n = r.int(9, 16);
    const stretch = r.float(1.2, 2.2);
    for (let i = 0; i < n; i++) {
      const u = r.float(-1, 1),
        v = r.float(-1, 1);
      const core = 1 - Math.min(1, Math.hypot(u * 0.8, v));
      sprites.push({
        x: cx + u * scale * stretch,
        y: cy + (core * 0.35 + r.float(-0.08, 0.12)) * scale,
        z: cz + v * scale * 0.8,
        size: scale * r.float(0.35, 0.75) * (0.7 + core * 0.6),
        seed: r.next(),
        speed,
        low,
      });
    }
  };
  for (let i = 0; i < 55; i++)
    addCloud(
      r.float(-4500, 4500),
      r.float(380, 1100),
      r.float(-4500, 4500),
      r.float(160, 380),
      r.float(1.6, 2.4),
      0
    );
  for (let i = 0; i < 40; i++)
    addCloud(
      r.float(-2000, 2000),
      r.float(-230, -70),
      r.float(-2000, 2000),
      r.float(50, 110),
      r.float(0.8, 1.3),
      1
    );
  // Collars of billowing cloud around each stack where it sinks into the sea.
  for (const st of Object.values(STACKS)) {
    const baseR = st.r + 26;
    const n = Math.round(12 + st.r / 4);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r.float(-0.2, 0.2);
      const d = baseR + r.float(0, 30);
      addCloud(
        st.x + Math.cos(a) * d,
        CLOUD_DECK_Y + r.float(110, 210),
        st.z + Math.sin(a) * d,
        r.float(70, 130),
        r.float(0.6, 1.4),
        2
      );
    }
  }

  // Every new cell contains multiple lobes. Pair adjacent puffs into
  // one billow and preserve their seeded centres across all quality modes.
  let active=0;
  for(let j=0;j<sprites.length;j+=2) {
    const item=sprites[j];
    item.size*=item.low===2 ? 1.19 : 1.08;
    sprites[active++]=item;
  }
  sprites.length=active;
  const quad = new THREE.PlaneGeometry(2, 2);
  const geo = new THREE.InstancedBufferGeometry().copy(quad);
  const aCloud = new Float32Array(sprites.length * 4);
  const mesh = new THREE.InstancedMesh(geo, null, sprites.length);
  const m = new THREE.Matrix4();
  sprites.forEach((s, i) => {
    m.makeTranslation(s.x, s.y, s.z);
    mesh.setMatrixAt(i, m);
    aCloud.set([s.size, s.seed, s.speed, s.low], i * 4);
  });
  geo.setAttribute('aCloud', new THREE.InstancedBufferAttribute(aCloud, 4));
  mesh.material = new THREE.ShaderMaterial({
    uniforms: {
      ...atmo,
      uMap,uCumulus,
      uSunLight: atmo.uSunLight,
      uAmbient: atmo.uAmbient,
      uStacks: { value: stackU },
    },
    vertexShader: puffVert,
    fragmentShader: puffFrag,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  group.add(mesh);

  return {
    group,
    ready,
    setCaps(stacks) {
      return (occlusion = plateauShadows(stacks));
    },
    update(camera) {
      if (!group.visible) return;
      occlusion?.update(camera.position);
      shelf.update(camera, occlusion);
      sea.visible = shelf.geometry.drawRange.count > 0;
    },
  };
}
