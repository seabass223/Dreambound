import { HIGHLAND_AIR } from './glsl.js';
// A sheet of low-iron glass has two dielectric interfaces. Sample the
// already-filtered sky and project the nearest treeline onto a cylinder
// around the shelter. Both follow the eye, including in the cabin mirror.
// No additional world render, transmission framebuffer or screen reads.
import * as T from 'three';
import { atmo } from './atmosphere.js';
import { scans } from './scans.js';
import { localMap } from './modelMaps.js';

const crowns = { value: null };

// Draw the two-view tree atlases once, from the dome's centre. Only
// coverage is needed on the GPU. Incident light and the sky change every
// day, but the positions of the trunks and gaps in the canopy don't.
export function prepareGlazing(ctx) {
  const width = 1024,
    height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d');
  const trees = [];
  for (const [name, w, h] of [
    ['pine', 8.5, 13],
    ['broadleaf', 10.5, 10.6],
  ]) {
    const image = scans[name + '-far']?.image;
    if (!image) continue;
    for (const { x, y, z, scale, rotY } of ctx.forest.items[name]) {
      const d = Math.hypot(x, z);
      if (d < 14 || d > 62) continue;
      const a = Math.atan2(z, x),
        W = (width * Math.atan((0.5 * w * scale) / d)) / Math.PI,
        H = (height * h * scale) / (1.5 * d);
      const u = width * (a / (Math.PI * 2) + 0.5),
        v = (height * (1 - (y - 0.1 - 0.25 * scale - 2.55) / d)) / 1.5;
      trees.push({ image, d, u, v, W, H, right: Math.abs(Math.cos(a + rotY)) > 0.707 });
    }
  }
  for (const { image, d, u, v, W, H, right } of trees.sort((a, b) => b.d - a.d)) {
    c.globalAlpha = 1 - 0.65 * T.MathUtils.smoothstep(d, 29, 62);
    const half = image.width * 0.5;
    for (let x = u - width; x < width + W * 0.5; x += width) {
      if (x + W * 0.5 <= 0) continue;
      c.drawImage(image, right ? half : 0, 0, half, image.height, x - W * 0.5, v - H, W, H);
    }
  }
  const pixels = c.getImageData(0, 0, width, height).data;
  const coverage = new Uint8Array(width * height);
  for (let i = 0; i < coverage.length; i++) coverage[i] = pixels[i * 4 + 3];
  const tex = new T.DataTexture(coverage, width, height, T.RedFormat);
  tex.wrapS = T.RepeatWrapping;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  tex.name = 'Dome treeline';
  crowns.value = localMap('dome', tex);
  canvas.width = canvas.height = 1;
}

export function domeGlass() {
  const skyAtlas = { value: null };
  const glass = new T.ShaderMaterial({
    name: 'Dome glass',
    transparent: true,
    side: T.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
    uniforms: { ...atmo, skyAtlas, crowns },
    vertexShader: /* glsl */ `
   varying vec3 vPane;
   varying vec3 vNormalWorld;
   void main(){
      vec4 p=modelMatrix*vec4(position,1.);
      vPane=p.xyz;
      vNormalWorld=mat3(modelMatrix)*normal;
      gl_Position=projectionMatrix*viewMatrix*p;
   }
   `,
    fragmentShader: /* glsl */ `
   #include <common>
   // The sky generator captures 64px faces, padded to 7 x 48 in width.
   #define ENVMAP_TYPE_CUBE_UV
   #define CUBEUV_TEXEL_WIDTH (1./336.)
   #define CUBEUV_TEXEL_HEIGHT (1./256.)
   #define CUBEUV_MAX_MIP 6.
   #include <cube_uv_reflection_fragment>
   uniform sampler2D skyAtlas,crowns;
   uniform vec3 uSunDir,uSunLight,uSunGlow,uZenith,uHorizonSun,uHorizonAway,uFogTint;
   uniform float uFogDensity,uNight,uStorm;
   ${HIGHLAND_AIR}
   varying vec3 vPane;
   varying vec3 vNormalWorld;
   float canopy(vec3 p,vec3 r){
     // Forward intersection with the mean 26m stand of trees. Use the
     // angular derivative at the seam so mipmaps don't leave a pale line.
     float a=max(dot(r.xz,r.xz),.001);
     float b=dot(p.xz,r.xz);
     float t=(sqrt(max(0.,b*b+(676.-dot(p.xz,p.xz))*a))-b)/a;
     vec3 q=p+t*r;
     vec2 uv=vec2(atan(q.z,q.x)*.1591549431+.5,(1.-q.y/26.)/1.5);
     vec2 dx=dFdx(uv),dy=dFdy(uv);
     dx.x-=floor(dx.x+.5);dy.x-=floor(dy.x+.5);
     return textureGrad(crowns,uv,dx,dy).r * (1.-smoothstep(.83,.99,abs(r.y)));
   }
   void main(){
      vec3 eye=cameraPosition-vPane;
      float dist=max(.001,length(eye));
      vec3 V=eye/dist;
      vec3 N=normalize(vNormalWorld);
      vec3 p=vPane-vec3(0.,2.55,0.);
      float outside=step(0.,dot(p,N)*dot(V,N));
      float c=clamp(abs(dot(N,V)),0.,1.);
      float graze=pow(1.-c,5.);
      float fresnel=.043+.957*graze;
      float sheet=2.*fresnel/(1.+fresnel);
      vec3 R=reflect(-V,N);
      // The small panes are gently bowed and never optically perfect.
      vec3 ripple=sin(vPane.yzx*2.31+vPane.zxy*.79);
      R=normalize(R+ripple*(.0035*(1.-smoothstep(16.,52.,dist))));
      vec3 sky=bilinearCubeUV(skyAtlas,R,6.);
      float land=1.-smoothstep(-.37,-.035,R.y);
      float trees=canopy(p,R)*(1.-smoothstep(46.,88.,dist));
      float shade=max(land,trees);
      vec3 leaves=(uZenith*.21+uHorizonAway*.14+uSunLight*.08)*vec3(.51,.74,.53);
      sky=mix(sky,leaves,shade*.93);
      // Preserve the solar disc even when the environment has been
      // filtered down. Mask it where a trunk intervenes.
      float h=max(0.,1.-dot(uSunDir,R));
      float glint=.0012/(.0012+h);
      sky+=(uSunGlow*.85+uSunLight*.5)*glint*glint*(1.-shade)*(1.-uStorm);
      // The inner interface mainly catches the dark deck and rafters.
      // Let the small amber lights reflect back across the garden glass.
      vec3 bulb=vec3(0.,2.84,11.55)-vPane;
      float highlight=max(dot(R,normalize(bulb)),0.);
      vec3 warm=vec3(1.,.39,.083)*pow(highlight,240.)*(.14+1.3*uNight);
      sky=mix(sky*.51+warm,sky,outside);
      vec3 tint=vec3(.76,.92,1.)*(uHorizonAway*.33+uZenith*.23);
      float alpha=.029+sheet*mix(.52,.83,outside);
      vec3 radiance=mix(sky*vec3(.92,.98,1.),tint,.029/alpha);
      float fog=1.-exp(-pow(dist*uFogDensity,1.35));
      vec3 haze=mix(uHorizonAway,uHorizonSun,pow(.5-.5*dot(V,uSunDir),3.))*.8+uZenith*.12;
      radiance=highlandAir(radiance,-V,dist,vPane.y,haze);
      gl_FragColor=vec4(mix(radiance,haze*uFogTint,fog),alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
   }
   `,
  });
  glass.onBeforeRender = (_r, scene) => {
    if (scene.environment && skyAtlas.value !== scene.environment) {
      skyAtlas.value = scene.environment;
      glass.uniformsNeedUpdate = true;
    }
  };
  return glass;
}
