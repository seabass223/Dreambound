import * as T from 'three';
import { atmo } from '../render/atmosphere.js';
import { Rng } from '../core/rng.js';

// The shoe pushes water outward in a thin, uneven rim. The rim
// collapses first. The fastest tips detach as individual drops.
// The same two slots carry alternating strides. Even at a full run
// a slot is free well before the next contact on that side.
export const GRAVITY = 9.81;
const SPAN = 0.42;
const RADIUS = 1.55;
export function sheet() {
  const rng = new Rng(50029);
  const positions = [],
    velocities = [],
    faces = [];
  const sectors = 36;
  for (let j = 0; j <= sectors; j++) {
    const a = (j * 2 * Math.PI) / sectors;
    const t = a + 0.034 * Math.sin(7 * a);
    const l = 0.64 + 0.33 * Math.sin(9 * a) + 0.24 * Math.sin(5 * a - 1.4) + 0.13 * Math.cos(17 * a);
    const base = positions.length / 3;
    for (const w of [0, 0.48, 1]) {
      positions.push(t, w, 0);
      velocities.push(l, 0.65 + 0.25 * Math.sin(a * 3.0) + 0.05 * Math.cos(13 * a), 0.5 + 0.5 * Math.cos(a * 9));
    }
    if (j)
      for (let i = 0; i < 2; i++) {
        const k = base + i;
        faces.push(k - 3, k - 2, k, k, k - 2, k + 1);
      }
  }
  // A quad aligned to the projected trajectory. Pressure, gravity
  // and the actual velocity of the player determine its trajectory.
  for (let i = 0; i < 39; i++) {
    const angle = (6.283185 * (i + rng.next())) / 39;
    const vy = rng.float(0.56, 1.72),
      dx = rng.float(0.45, 1.33),
      r = rng.float(0.0022, 0.0086);
    const base = positions.length / 3;
    for (let j = 0; j < 4; j++) {
      positions.push(angle, j === 0 || j === 3 ? -r : r, j < 2 ? -r : r);
      velocities.push(vy, dx, r);
    }
    faces.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new T.InstancedBufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('launch', new T.Float32BufferAttribute(velocities, 3));
  g.setIndex(faces);
  return g;
}

export function waterKick(parent, contacts, bed) {
  const geometry = sheet();
  const hits = new T.InstancedBufferAttribute(new Float32Array(8), 4).setUsage(T.DynamicDrawUsage);
  const push = new T.InstancedBufferAttribute(new Float32Array(8), 4).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('hit', hits);
  geometry.setAttribute('push', push);
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: { uTime: atmo.uTime, uSunLight: atmo.uSunLight, uSunDir: atmo.uSunDir, uAmbient: atmo.uAmbient },
    vertexShader: /*glsl*/ `
    attribute vec3 launch;
    attribute vec4 hit,push;
    uniform float uTime;
    uniform vec3 uSunLight,uSunDir,uAmbient;
    varying vec4 pigment;
    varying vec3 local;
    const float gravity=${GRAVITY};
    void main(){
      float t=max(0.,uTime-hit.w);
      float a=position.x+push.w;
      vec2 radial=vec2(cos(a),sin(a));
      float weight=abs(push.z);
      float scale=push.z<0.?.48:1.;
      vec2 forward=push.xy;
      // The footprint is longer toe to heel. A moving foot throws a
      // broken fan out from its leading edge and a few drops behind.
      vec2 toe=forward*inversesqrt(max(.01,dot(forward,forward)));
      float lead=dot(radial,toe);
      vec2 outline=scale*(radial*.079+toe*lead*.059);
      float rim=1.-smoothstep(.123,.215,t);
      float spread=(.6+.4*weight)*scale;
      vec2 offset=outline+t*forward*.68;
      vec3 world=hit.xyz;
      vec3 tint=vec3(.52,.79,.82);
      float alpha=0.;
      vec4 mv;
      vec3 lit=uAmbient*1.7+uSunLight*(.24+.37*max(0.,dot(radial,uSunDir.xz)));
      if(position.z==0.){
        float h=position.y;
        offset+=radial*(.016+t*launch.y*spread*h);
        float crest=t*(launch.x*weight*(.85+.28*lead)-.5*gravity*t);
        world.y+=.006+h*max(0.,crest);
        world.xz+=offset*(.79+.21*h);
        mv=modelViewMatrix*vec4(world,1.);
        // Droplets leave the strongest parts of the crest later.
        alpha=rim*smoothstep(.0,.024,crest)*(.16+.47*h)*(.36+.64*launch.z);
        local=vec3(h,launch.z,0.);
      }else{
        float rise=launch.x*weight;
        vec2 horizontal=radial*launch.y*spread+forward*.69;
        float h=t*(rise-.5*gravity*t);
        world.xz+=offset+horizontal*t;
        world.y+=.011+h;
        mv=modelViewMatrix*vec4(world,1.);
        vec2 xz=horizontal+.68*forward;
        vec3 traj=mat3(modelViewMatrix)*vec3(xz.x,rise-gravity*t,xz.y);
        vec2 vel=traj.xy;
        vec2 along=dot(vel,vel)>.00001?normalize(vel):vec2(0.,1.);
        vec2 across=vec2(-along.y,along.x);
        local=vec3(sign(position.yz),1.);
        mv.xy+=sqrt(scale)*(across*position.y+along*(position.z*(1.+length(vel)*.56)));
        alpha=smoothstep(.0,.031,h)*(1.-smoothstep(.305,.415,t))*.84;
        tint=vec3(.81,.95,.99);
      }
      pigment=vec4(tint*lit,alpha);
      gl_Position=projectionMatrix*mv;
    }
   `,
    fragmentShader: /*glsl*/ `
     varying vec4 pigment;
     varying vec3 local;
     void main(){
       vec4 c=pigment;
       if(local.z>.5){
         float d=dot(local.xy,local.xy);
         c.a*=1.-smoothstep(.39,1.,d);
         c.rgb*=.48+1.73*smoothstep(.05,.86,-local.x-.66*local.y);
       }else{
         float lip=smoothstep(.68,.89,local.x);
         c.rgb*=.59+.79*lip;
         c.a*=(.42+.58*lip)*(1.-smoothstep(.87,1.,local.x));
       }
       gl_FragColor=c;
     }
   `,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'current:stride';
  mesh.renderOrder = 3.2;
  // Landing warmup uses this position while the spray is hidden.
  if (!bed.boundingSphere) bed.computeBoundingSphere();
  geometry.boundingSphere = new T.Sphere(bed.boundingSphere.center.clone(), RADIUS);
  mesh.visible = false;
  geometry.instanceCount = 0;
  parent.add(mesh);
  const sphere = geometry.boundingSphere;
  const other = new T.Vector3();
  let recent = -Infinity,
    previous = -Infinity;
  // Keep the newest stride in slot zero. Expiry can then drop the
  // older draw using only instanceCount, without another upload.
  const update = (time) => {
    mesh.visible = time >= recent && time < recent + SPAN && time < contacts.expires.value;
    geometry.instanceCount = mesh.visible ? (time < previous + SPAN ? 2 : 1) : 0;
  };
  const impact = (x, y, z, t, strength, velocity, drift, small = false) => {
    const overlap = t >= recent && t < recent + SPAN;
    previous = overlap ? recent : -Infinity;
    recent = t;
    if (overlap) {
      hits.copyAt(1, hits, 0);
      push.copyAt(1, push, 0);
    }
    const f = velocity && Number.isFinite(velocity.x + velocity.z) ? velocity : null;
    const s = f ? Math.min(0.108, 0.61 / Math.max(0.001, Math.hypot(f.x, f.z))) : 0;
    const speed = 0.45 + Math.min(1.24, strength) * 0.49;
    hits.setXYZW(0, x, y, z, t);
    push.setXYZW(
      0,
      (f ? f.x * s : 0) + drift.x,
      (f ? f.z * s : 0) + drift.y,
      small ? -speed : speed,
      (t * 3.61) % 6.28
    );
    sphere.center.set(x, y, z);
    sphere.radius = RADIUS;
    if (overlap) {
      other.fromBufferAttribute(hits, 1);
      sphere.radius += 0.5 * sphere.center.distanceTo(other);
      sphere.center.lerp(other, 0.5);
    }
    hits.needsUpdate = push.needsUpdate = true;
    update(t);
  };
  return { mesh, update, impact };
}
