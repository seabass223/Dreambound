import { bank, BANK_SKY, cloudProjection } from './cloudBank.js';
import * as THREE from 'three';
import { atmo, STORM_GLSL } from './atmosphere.js';
import { NOISE_GLSL, SKY_UNIFORMS_GLSL, SKY_FUNC_GLSL } from './glsl.js';
import { CENTER_DIR } from './constellation.js';
import { MOON_GLSL, moonMap, moonMapFlat, moonExtinction } from './moon.js';

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.99999, p.w); // pin to the far plane
}
`;

const frag = /* glsl */ `
${SKY_UNIFORMS_GLSL}
uniform float uStars;
uniform sampler2D uWeather;
${BANK_SKY}
uniform vec3 uConstDir;
varying vec3 vDir;
${NOISE_GLSL}
${SKY_FUNC_GLSL}
${MOON_GLSL}
${STORM_GLSL}

vec3 rotY(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z); }
vec3 rotX(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x, c * v.y - s * v.z, s * v.y + c * v.z); }

float starLayer(vec3 d, float scale, float density, float size, float seed) {
  vec3 p = d * scale;
  vec3 cell = floor(p);
  float h = hash13(cell + seed);
  if (h > density) return 0.0;
  vec3 off = vec3(hash13(cell + 1.7 + seed), hash13(cell + 3.1 + seed), hash13(cell + 5.3 + seed)) * 0.6 + 0.2;
  vec3 sp = normalize(cell + off) * scale;
  float dist = length(p - sp);
  float b = smoothstep(size, 0.0, dist);
  float tw = 0.65 + 0.35 * sin(uTime * (2.0 + h * 40.0) + h * 91.0);
  return b * tw * (0.3 + 0.7 * fract(h * 57.3));
}

void main() {
  vec3 dir = normalize(vDir);
  if (uUnderground > 0.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec3 col = skyGradient(dir);
  // Project onto the curved upper troposphere. Unlike a flat cloud
  // plane this has a finite path length and level of detail at the horizon.
  // Sliding fields encode thin ice, the denser layer and torn filaments.
  float attenuation=1.;
  if(dir.y>0. && uNight<.992 && uStorm<.995) {
    float chord=2./(sqrt(.012+dir.y*dir.y)+dir.y);
    vec2 plane=dir.xz*chord;
    vec2 drift=vec2(.00056,-.000219)*uTime;
    mat2 wind=mat2(.844,.536,-.536,.844);
    vec2 base=wind*plane*vec2(.115,.153)+vec2(.59,.267)+drift;
    vec3 ice=texture2D(uWeather,base).rgb;
    vec2 nearUV=nearClouds(plane,drift);
    vec3 banks=texture2D(uWeather,nearUV).rgb;
    float field=texture2D(uWeather,wind*nearUV*2.3-drift*.29+ice.b*.042).r;
    float thick=texture2D(uWeather,nearUV+uSunDir.xz*.013).g;
    float side=clamp(.42+(banks.g-thick)*2.77,0.,1.);
    float forward=pow(max(0.,dot(dir,uSunDir)),5.);
    float horizon=smoothstep(.007,.125,dir.y)*(1.-uNight*uNight)*(1.-uStorm);
    float veil=smoothstep(.35,.91,.63*ice.r+.37*ice.b+.155*(field-.48));
    float mass=banks.g*.66+banks.b*.22+ice.g*.12;
    float fleck=smoothstep(.524,.753,mass+.17*(field-.49));
    float rim=clamp(.23+.45*side+.24*field+.19*(1.-fleck),0.,1.);
    vec3 skylight=mix(uHorizonAway,uZenith,.34);
    float low=1.-smoothstep(.01,.5,uSunDir.y);
    vec3 silver=mix(vec3(.97,1.,1.04),vec3(1.18,.93,.78),low);
    vec3 transmit=uSunGlow*(.53+1.2*forward);
    vec3 crystals=skylight*(.7+.25*ice.r)+transmit*silver*(.82+.42*ice.b);
    vec3 underside=skylight*mix(1.16,.49,fleck)*mix(vec3(1.),vec3(.93,.85,.98),low);
    vec3 deck=underside+silver*transmit*(.15+1.06*rim*rim);
    col=mix(col,crystals,veil*horizon*.63);
    col=mix(col,deck,fleck*horizon*.81);
    attenuation=1.-horizon*(.12*veil+.44*fleck);
  }
  col += sunAndGlow(dir)*attenuation;
  // The moon (render/moon.js): where this pixel falls on its disc (derivatives, so out here in uniform control flow).
  Moon moon = moonAt(dir);
  float moonCov = moon.cov * smoothstep(-0.02, 0.02, dir.y);

  float starVis = uStars * uNight * smoothstep(-0.02, 0.18, dir.y) * (1.0 - moonCov);   // the disc hides them
  // A dark patch round the Rocks constellation (render/constellation.js), so the turning field never crowds it:
  // no stars within 1.5 deg of its centre, all back by 3 deg.
  float starMask = smoothstep(0.99863, 0.99966, dot(dir, uConstDir));
  if (starVis > 0.001) {
    vec3 sd = rotX(rotY(dir, uTime * 0.0035), 0.45);
    float s = starLayer(sd, 150.0, 0.18, 0.09, 0.0) * 0.5;
    s += starLayer(sd, 60.0, 0.06, 0.07, 13.0) * 1.8;
    s += starLayer(sd, 300.0, 0.25, 0.1, 29.0) * 0.18;
    // Dust along the galactic plane. Wrap in longitude, with a broad
    // mottled core behind a finer network of dark molecular clouds.
    float longitude=atan(sd.z,sd.x)*.159154943+.5;
    vec2 uv=vec2(longitude,sd.y*.7+.249);
    vec2 derivX=dFdx(uv),derivY=dFdy(uv);
    derivX.x-=floor(derivX.x+.5);derivY.x-=floor(derivY.x+.5);
    vec3 nebula=textureGrad(uWeather,uv,derivX,derivY).rgb;
    vec3 fine=textureGrad(uWeather,uv*3.+.077,derivX*3.,derivY*3.).rgb;
    float lat=sd.y+.05*sin(sd.x*4.)+.096*(nebula.g-.47);
    float band=exp(-18.*lat*lat);
    float lane=exp(-220.*lat*lat);
    float volume=clamp(nebula.b*.61+fine.g*.39+.15*(fine.r-.5),0.,1.);
    float glow=smoothstep(.28,.88,volume);
    float absorb=smoothstep(.38,.65,nebula.g*.56+.44*fine.b);
    vec3 milky=(vec3(.006,.009,.016)+vec3(.017,.019,.031)*glow)*band;
    milky+=vec3(.034,.024,.017)*lane*glow;
    milky*=(1.-.84*absorb*max(.58,lane))*(1.-.89*starMask);
    float sparkle = starLayer(sd, 520.0, 0.5 * band, 0.12, 51.0) * 0.25;
    vec3 starCol = mix(vec3(0.8, 0.85, 1.0), vec3(1.0, 0.86, 0.7), fract(s * 13.0));
    col += (starCol * (s + sparkle) * 0.9 * (1.0 - starMask) + milky) * starVis;
  }

  // Its light, dimmed and reddened by the air low down. By day the sky's own light lies over it (added, so its dark
  // side is sky and its lit side pale and low in contrast, with no aureole); at night it is brighter on screen (the
  // exposure opens) with a soft aureole and earthshine.
  col += moonGlow(moon) * uMoonExt * uNight * smoothstep(-0.05, 0.05, dir.y);
  if (moonCov > 0.0) col += moonSurface(moon) * uMoonExt * mix(0.5, 0.2, uNight) * moonCov;

  // The storm (render/storm.js): a heavy overcast over the whole sky, its colours the sky's own (storm.js has already
  // greyed and darkened them), lumpy underneath and drifting slowly; the horizon stays a band of haze. Lightning lights
  // it from inside, most round the stroke and through its thicker parts.
  // (uFlash.w is 0 in the environment map's copy.)
  if (uStorm > 0.001) {
    vec2 cp = dir.xz / (max(dir.y, 0.0) + 0.09);   // onto a flat ceiling: its lumps shrink toward the horizon
    vec2 drift = vec2(uTime * 0.012, uTime * 0.005);
    float n = texture2D(uWeather,cp*.137+drift*.19).g;
    float m = texture2D(uWeather,cp*.378-drift*.23+.236).b;
    // The lumps fade into an even haze toward the horizon (below it the projection would only smear them into
    // streaks), where the far cloud sea meets it in the same colour and the same lightning (clouds.js).
    float lumps = smoothstep(0.0, 0.18, dir.y);
    float d0 = smoothstep(0.3, 0.8, n * 0.75 + m * 0.4);
    float dens = mix(0.5, d0, lumps);
    vec3 deck = mix(uHorizonAway, uZenith, smoothstep(-0.05, 0.6, dir.y)) * mix(1.0, mix(0.62, 1.08, d0), lumps);
    col = mix(col, deck, uStorm * smoothstep(-0.12, 0.05, dir.y));
    col += skyFlash(dir, dens);
  }

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createSky() {
  const { uWeather, uWeatherEye } = bank;
  const ready=new THREE.TextureLoader().loadAsync(import.meta.env.BASE_URL+'pbr/strata.webp')
    .then(t=>{
      t.flipY=false;
      t.wrapS=t.wrapT=THREE.RepeatWrapping;
      uWeather.value=t;
    })
    .catch(()=>{
      const fallback=new THREE.DataTexture(new Uint8Array([74,111,118,255]),1,1);
      fallback.needsUpdate=true;
      uWeather.value=fallback;
    });
  const moonExt = { value: new THREE.Color(1, 1, 1) };
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...atmo, uWeather, uWeatherEye, uStars: { value: 1 }, uConstDir: { value: CENTER_DIR.clone() }, uMoonMap: { value: moonMap() }, uMoonExt: moonExt },
    vertexShader: vert,
    fragmentShader: frag,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 9; // shade only pixels left uncovered by solid geometry
  mesh.name = 'sky';

  // A low-cost copy (no stars, a plain moon: moonMapFlat) used to render the environment map for image-based lighting.
  // The storm's overcast reaches it, its lightning doesn't (the map is kept for seconds; render/storm.js holds its
  // refresh while a flash lights the shared sky colours).
  const envMat = mat.clone();
  envMat.uniforms = { ...atmo, uWeather, uWeatherEye, uStars: { value: 0 }, uConstDir: { value: CENTER_DIR.clone() }, uMoonMap: { value: moonMapFlat() }, uMoonExt: moonExt,
    uFlash: { value: new THREE.Vector4(0, 1, 0, 0) } };
  const envScene = new THREE.Scene();
  const envMesh = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), envMat);
  envScene.add(envMesh);

  return {
    mesh,
    ready,
    envScene,
    // For the storm (render/storm.js): the stars' brightness (1; the environment map's copy has none) and the moon's
    // extinction, rewritten by update() every frame (scale it after).
    stars: mat.uniforms.uStars,
    moonExt,
    update(camera) {
      cloudProjection(camera.position, atmo.uSunDir.value, atmo.uTime.value, atmo.uStorm.value, atmo.uUnderground.value);
      mesh.position.copy(camera.position);
      moonExtinction(atmo.uMoonDir.value, moonExt.value);
    },
  };
}
