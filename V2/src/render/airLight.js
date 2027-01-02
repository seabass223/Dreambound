import { MIST_GLSL, wellUniforms, lightWells } from './lampMist.js';
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { atmo } from './atmosphere.js';

// Evaluate opposed depth slopes at five radii. Opposing samples cancel on
// flat walls, and a depth discontinuity larger than the radius contributes
// nothing. Reuse scene depth for light shafts through branches and mullions.
// Both run in HDR, before the bloom threshold, with no geometry prepass.
export function airLight(camera, composer) {
  const pass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      tDepth: { value: null },
      tShafts: { value: null },
      lens: { value: new THREE.Vector4() },
      sun: { value: new THREE.Vector3() },
      scatter: { value: new THREE.Color() },
      seed: { value: 0 },
      ...wellUniforms(),
    },
    vertexShader: `
      varying vec2 vUv;
      void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader: `
      uniform sampler2D tDiffuse, tDepth, tShafts;
      uniform vec4 lens;
      uniform float seed;
      uniform vec3 sun, scatter;
      varying vec2 vUv;
      ${MIST_GLSL}
      float depthAt(vec2 uv) {
        float d=texture2D(tDepth,uv).x;
        return lens.x/(1.-d*(1.-lens.x/lens.y));
      }
      float slope(vec2 q,float z,float r) {
        float h=(z-depthAt(q))/r;
        return h*inversesqrt(1.+h*h)*(1.-smoothstep(1.,3.5,abs(h)));
      }
      void main() {
        vec3 c=texture2D(tDiffuse,vUv).rgb;
        float z=depthAt(vUv);
        float noise=fract(seed+52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
        if(z<36.) {
          float a=noise*3.14159;
          vec2 dir=vec2(cos(a),sin(a));
          float cavity=0.;
          for(int i=0;i<5;i++){
            float r=(.026+.19*float(i*i)/16.)*min(1.,z*1.35);
            vec2 q=dir*r*lens.zw/z;
            float pair=slope(vUv+q,z,r)+slope(vUv-q,z,r);
            cavity+=clamp(pair-.11,0.,1.);
            dir=mat2(.362,.932,-.932,.362)*dir;
          }
          c*=1.-.132*cavity*(1.-smoothstep(12.,36.,z));
        }
        if(sun.z>0.001){
          vec2 ray=sun.xy-vUv;
          float v=texture2D(tShafts,vUv).r * 9.;
          ray.x*=lens.w/lens.z;
          float glow=exp(-3.2*length(ray))*smoothstep(.25,5.,z);
          c+=scatter*(sun.z*v*glow*.018);
        }
        if(uCaveMist)c=lampMist(c,(vUv-.5)/lens.zw,z);
        gl_FragColor=vec4(c,z);
      }`,
  });
  const u = pass.uniforms,
    v = new THREE.Vector3();
  // The long radial integral changes very slowly across the image.
  // Filter only that term. Local occlusion, foreground rejection and
  // the depth sent to the temporal resolve stay at native resolution.
  // The sum of the twelve weights is in [8.425, 8.975].
  const field = new THREE.WebGLRenderTarget(1, 1, {
    format: THREE.RedFormat,
    depthBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  field.texture.name = 'Sky visibility';
  u.tShafts.value = field.texture;
  const rays = new ShaderPass(
    new THREE.ShaderMaterial({
      name: 'Branch light',
      depthTest: false,
      depthWrite: false,
      uniforms: { tDepth: u.tDepth, seed: u.seed, sun: u.sun },
      vertexShader: pass.material.vertexShader,
      fragmentShader: `
      uniform sampler2D tDepth;
      uniform float seed;
      uniform vec3 sun;
      varying vec2 vUv;
      void main() {
          float noise=fract(seed+52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          vec2 ray=sun.xy-vUv;
          float v=0.;
          for(int i=0;i<12;i++){
            float t=(float(i)+noise)/12.;
            vec2 q=vUv+ray*(t*.93);
            float openSky=smoothstep(.99945,.99995,texture2D(tDepth,q).x);
            v+=openSky*(1.-t*.55);
          }
          gl_FragColor=vec4(v/9.,0.,0.,1.);
      }`,
    })
  );
  const dispose = pass.dispose.bind(pass);
  pass.releaseTarget = () => field.dispose();
  pass.dispose = () => {
    pass.releaseTarget();
    rays.dispose();
    dispose();
  };
  const draw = pass.render.bind(pass);
  pass.render = (renderer, write, read, dt, mask) => {
    u.tDepth.value = read.depthTexture;
    const f = camera.projectionMatrix.elements[5] * 0.5;
    u.lens.value.set(camera.near, camera.far, f / camera.aspect, f);
    v.copy(atmo.uSunDir.value).transformDirection(camera.matrixWorldInverse);
    const fade =
      THREE.MathUtils.smoothstep(-v.z, 0.43, 0.86) * (1 - atmo.uUnderground.value) * (1 - atmo.uStorm.value);
    // A perpendicular sun has a singular homogeneous projection.
    if (fade > 0) v.applyMatrix4(camera.projectionMatrix);
    const gate = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(v.x), Math.abs(v.y)), 0.88, 1.28);
    u.sun.value.set(0.5 + 0.5 * v.x, 0.5 + 0.5 * v.y, fade * gate);
    u.scatter.value.copy(atmo.uSunGlow.value);
    if (u.sun.value.z > 0.001 && u.scatter.value.r + u.scatter.value.g + u.scatter.value.b > 0) {
      field.setSize(Math.ceil(read.width / 2), Math.ceil(read.height / 2));
      rays.render(renderer, field, read);
    } else {
      u.sun.value.z = 0;
    }
    lightWells(u,camera,pass.lamps,atmo.uUnderground.value>.5);
    draw(renderer, write, read, dt, mask);
  };
  pass.select = (on, temporal = false, frame = 0) => {
    u.seed.value = temporal ? (frame * 0.618034) % 1 : 0;
    if ((on || temporal) && !composer.readBuffer.depthTexture) {
      for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
        rt.dispose();
        rt.depthTexture = new THREE.DepthTexture(rt.width, rt.height);
      }
    }
    pass.enabled = on;
  };
  return pass;
}
