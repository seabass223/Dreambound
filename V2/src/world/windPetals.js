// A gust from the opening starts in the flowers and rolls up into
// the beam. Compute age from shaft time (never wall time) so the last
// cut is repeatable through a pause, resume or fixed-step recording.
import * as T from 'three';
import { Rng } from '../core/rng.js';
import { atmo } from '../render/atmosphere.js';

export function petalSheet() {
  const g = new T.InstancedBufferGeometry();
  const position = [],
    index = [],
    uv = [];
  // Five creases turn the papery edge forward from the central fold.
  for (let j = 0; j <= 3; j++) {
    const v = j / 3,
      w = [0.003, 0.018, 0.024, 0.022][j];
    for (let i = 0; i <= 4; i++) {
      const u = i * 0.5 - 1;
      const z = (v - 0.43) * 0.056 - 0.011 * u * u * v + 0.0035 * Math.sin(i * 7 + j * 0.6) * v;
      position.push(u * w, 0.014 * u * u * v + 0.005 * v * v - 0.003 * (i % 2) * v, z);
      uv.push(i / 4, v);
      if (i && j) {
        const p = j * 5 + i;
        index.push(p - 6, p - 1, p - 5, p - 5, p - 1, p);
      }
    }
  }
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function shedPetals(plants, center) {
  const rng = new Rng(3185),
    swarm = [];
  for (const { x, y, z, scale, angle } of plants) {
    const dx = x - center.x,
      dz = z - center.z,
      d = Math.hypot(dx, dz);
    if (d > 7.1) continue;
    const n = rng.int(2, 5);
    for (let j = 0; j < n; j++) {
      // The first flower on each stem faces along its local +X.
      const u = 0.114 + 0.082 + 0.067;
      swarm.push(
        dx + Math.cos(angle) * u * scale,
        y - center.y + 0.398 * scale - 0.018,
        dz - Math.sin(angle) * u * scale,
        rng.float(0.9, 1.7) * scale,
        rng.float(0.03, 1.72) + 0.23 * (d - 3.91),
        rng.float(3.04, 5.87),
        rng.next(),
        rng.next()
      );
    }
  }
  return new Float32Array(swarm);
}

export function whirlwind(parent, shaft, plants) {
  if (
    !parent ||
    !plants.length ||
    (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  )
    return;
  const particles = shedPetals(plants, parent.position);
  if (!particles.length) return;
  const g = petalSheet();
  const data = new T.InstancedInterleavedBuffer(particles, 8);
  g.instanceCount = particles.length / 8;
  g.setAttribute('origin', new T.InterleavedBufferAttribute(data, 4, 0));
  g.setAttribute('flight', new T.InterleavedBufferAttribute(data, 4, 4));
  const material = new T.ShaderMaterial({
    name: 'aperture:petals',
    side: T.DoubleSide,
    uniforms: { uBeamTime: shaft.uBeamTime, uLevel: shaft.uLevel, uAmbient: atmo.uAmbient, uStorm: atmo.uStorm },
    vertexShader: /* glsl */ `
    attribute vec4 origin,flight;
    uniform float uBeamTime,uLevel,uStorm;
    uniform vec3 uAmbient;
    varying vec3 vColour;
    varying vec2 vPetal;
    mat2 turn(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
    void main(){
     float age=(uBeamTime-flight.x)/flight.y;
     vPetal=uv;
     if(age<=0.||age>=1.){
       vColour=vec3(0.);
       gl_Position=vec4(0.,0.,2.,1.);return;
     }
     float t=age,a=t*flight.y;
     vec3 center=origin.xyz;
     float radius=length(center.xz);
     float inflow=smoothstep(0.,.65,t);
     float angle=(.29+flight.z*.54)*a*(.28+inflow);
     float oscillate=sin(6.283*flight.w+a*6.4);
     float spread=1.11+1.23*flight.w+1.17*t*t+.29*oscillate;
     center.xz=turn(angle)*center.xz*mix(1.,spread/radius,inflow);
     center.y+=t*(.94+3.74*t+3.8*flight.z)+.12*sin(a*4.85)+.042*oscillate;
     vec3 q=position,N=normal;
     // Spin, tumble and wobble in the moving air. Normals follow the
     // actual creases so rim light flashes on the turn.
     mat2 pitch=turn(a*(3.57+1.83*flight.w)+.61*oscillate);
     mat2 roll=turn(.71+sin(angle*3.+a*2.)*1.05);
     mat2 yaw=turn(angle+a*(1.47+flight.z)+6.28*flight.z);
     q.yz=pitch*q.yz;N.yz=pitch*N.yz;
     q.xy=roll*q.xy;N.xy=roll*N.xy;
     q.xz=yaw*q.xz;N.xz=yaw*N.xz;
     float k=smoothstep(0.,.055,t)*(1.-smoothstep(.79,1.,t));
     vec4 eye=modelViewMatrix*vec4(center,1.);
     float screenFade=smoothstep(1.17,2.66,-eye.z);
     q*=origin.w*k*screenFade;
     gl_Position=projectionMatrix*modelViewMatrix*vec4(center+q,1.);
     float shine=.29+.71*abs(dot(N,normalize(vec3(-center.x,-.37,-center.z))));
     vec3 tint=mix(vec3(.43,.011,.005),vec3(.97,.076,.018),flight.w);
     float light=uLevel*shine*(1.-smoothstep(1.,5.8,length(center.xz)));
     vColour=tint*(uAmbient*(1.12-.48*uStorm)+vec3(.031,.026,.021)+light*vec3(1.18,.84,.44));
    }`,
    fragmentShader: /* glsl */ `
    varying vec3 vColour;
    varying vec2 vPetal;
    void main(){
      float edge=smoothstep(.72,.99,vPetal.y);
      gl_FragColor=vec4(vColour*(.25+.75*smoothstep(.0,.51,vPetal.y))*(1.+.38*edge),1.);
    }`,
  });
  const mesh = new T.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.name = material.name;
  mesh.raycast = () => {};
  // A single short wave behind the clock. Remove the draw at its tail.
  parent.add(mesh);
  return mesh;
}
