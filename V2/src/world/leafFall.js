import * as THREE from 'three';
import { Rng } from '../core/rng.js';
import { atmo } from '../render/atmosphere.js';
import { InstancedLod } from '../render/lod.js';
import { scans } from '../render/scans.js';
import { mat4 } from './builders.js';

// The centre vein is a crease. Both halves cup toward the top, so a
// turning leaf still has a silhouette when it is almost edge-on.
function leaf() {
  const p = [],
    c = [],
    idx = [];
  const profile = [
    [-0.081, 0.003],
    [-0.048, 0.034],
    [-0.016, 0.041],
    [0.019, 0.033],
    [0.086, 0.001],
  ];
  for (const [z, width] of profile) {
    const base = p.length / 3;
    const bend = 1.6 * z * z;
    p.push(-width, bend + width * 0.29, z, 0, bend, z, width, bend + width * 0.33, z);
    c.push(0.79, 0.69, 0.54, 1, 0.93, 0.67, 0.84, 0.74, 0.59);
    if (base > 0)
      for (let s = 0; s < 2; s++) {
        const k = base + s;
        idx.push(k - 3, k, k - 2, k - 2, k, k + 1);
      }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export function leafFall(ctx) {
  if (!scans.leaves || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches))
    return;
  const rng = new Rng(1129),
    poses = [],
    tints = [];
  for (const t of ctx.forest.items.broadleaf) {
    if (t.scale < 0.72 || Math.hypot(t.x, t.z) < 19) continue;
    const warmth = Math.sin(t.x * 3.1 + t.z * 19) * 0.5 + Math.cos(t.z * 0.25) * 0.5;
    const n = warmth > 0.16 ? 4 : 2;
    for (let i = 0; i < n; i++) {
      const a = rng.next() * 6.283;
      const d = rng.float(0.9, 1.95) * t.scale;
      poses.push(...mat4(t.x + Math.cos(a) * d, t.y + 3 * t.scale, t.z + Math.sin(a) * d, a, t.scale).elements);
      if (warmth > 0.16) tints.push(0.87, rng.float(0.16, 0.49), 0.047);
      else tints.push(rng.float(0.4, 0.58), rng.float(0.35, 0.54), 0.078);
    }
  }
  if (!poses.length) return;
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexColors: true,
    uniforms: atmo,
    vertexShader: /* glsl */ `
      uniform float uTime,uWindAmp;
      uniform vec2 uWind;
      uniform vec3 uSunLight,uSunDir,uAmbient;
      varying vec3 pigment;
      mat2 rot(float a) {float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
      void main(){
        vec3 root=instanceMatrix[3].xyz;
        float scale=length(instanceMatrix[0].xyz);
        float seed=fract(dot(root.xz,vec2(.87171,.13672)));
        float cycle=fract(uTime*(.045+.041*seed)+seed*5.712);
        float t=cycle*1.92;
        float dist=distance(cameraPosition,root);
        if(t>=1. || dist>29.){gl_Position=vec4(0.,0.,2.,1.);return;}
        float phase=t*13.2+seed*9.47;
        vec3 p=root;
        p.y+=scale*(2.52-5.52*t+.09*sin(phase*2.));
        p.xz+=vec2(.61*sin(phase),.47*cos(phase*.79)) + uWind*t*1.87*min(1.7,uWindAmp);
        vec3 q=position;
        // Autorotation around the stem, bank into the alternating slip.
        vec2 angles=vec2(phase*.91+sin(phase*1.32),sin(phase+1.57)*.83);
        q.xy=rot(angles.y)*q.xy;
        q.yz=rot(.6*cos(phase))*q.yz;
        q.xz=rot(angles.x)*q.xz;
        float extent=(1.-smoothstep(18.,29.,dist))*smoothstep(0.,.095,t)*(1.-smoothstep(.89,1.,t));
        vec3 world=p+q*extent*mix(.74,1.22,seed);
        float glint=.21+.22*abs(sin(phase)*uSunDir.y)+.29*pow(max(0.,dot(normalize(world-cameraPosition),uSunDir)),4.);
        pigment=color*instanceColor*(uAmbient*1.4+uSunLight*glint);
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 pigment;
      void main(){gl_FragColor=vec4(pigment,1.);}
    `,
  });
  const local = new THREE.Group();
  ctx.surface.add(local);
  const il = ctx.lod.addInstanced(
    new InstancedLod(local, {
      name: 'trees:drift',
      matrices: new Float32Array(poses),
      colors: new Float32Array(tints),
      step: 3,
      cell: 14,
      levels: [{ parts: [{ geometry: leaf(), material, colored: true }], max: 32, zoom: false, castShadow: false }],
    })
  );
  il.reach = 8;
  ctx.updaters.push(() => {
    local.visible = !ctx.fx.economical && ctx.fx.scope < 0.1 && atmo.uSunDir.value.y > -0.12;
  });
}
