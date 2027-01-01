import * as T from 'three';
import { Rng } from '../core/rng.js';

// Trace straight down to the authored floor. Use the grid only to
// discover small sets of possible faces. Positions are local to the
// cavern. Angled lips, the ends of walkways and chimneys share charts.
export function dripMap(geo, fans) {
  const pos = geo.attributes.position,
    idx = geo.index.array;
  const cell = (x, z) => Math.floor(x / 3) * 128 + Math.floor(z / 3);
  const sites = [];
  const cells = new Map();
  for (const { point: p, h } of fans) {
    if (h >= 0) continue;
    const site = { p, landing: null };
    sites.push(site);
    const k = cell(p.x, p.z);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(site);
  }
  const a = new T.Vector3(),
    b = a.clone(),
    c = a.clone(),
    n = a.clone(),
    v = a.clone(),
    hit = a.clone();
  const ray = new T.Ray(a.clone(), new T.Vector3(0, -1, 0));
  for (let i = 0; i < idx.length; i += 3) {
    a.fromBufferAttribute(pos, idx[i]);
    b.fromBufferAttribute(pos, idx[i + 1]);
    c.fromBufferAttribute(pos, idx[i + 2]);
    const u0 = Math.floor(Math.min(a.x, b.x, c.x) / 3),
      u1 = Math.floor(Math.max(a.x, b.x, c.x) / 3);
    const v0 = Math.floor(Math.min(a.z, b.z, c.z) / 3),
      v1 = Math.floor(Math.max(a.z, b.z, c.z) / 3);
    for (let u = u0; u <= u1; u++)
      for (let w = v0; w <= v1; w++) {
        const group = cells.get(u * 128 + w);
        if (!group) continue;
        for (const site of group) {
          ray.origin.copy(site.p);
          if (
            !ray.intersectTriangle(a, b, c, true, hit) ||
            hit.y > site.p.y - 0.01 ||
            (site.landing && site.landing.y > hit.y)
          )
            continue;
          site.landing = hit.clone();
          site.normal = n.subVectors(b, a).cross(v.subVectors(c, a)).normalize().clone();
        }
      }
  }
  return sites.filter((s) => s.landing && s.normal.y > 0.94 && s.p.y - s.landing.y > 0.7);
}

// A bead breaks away from a real tip, falls with constant acceleration
// and throws a small crown of spray and two capillary rings. The same
// event triggers the panner. The depth test keeps it behind the walls.
export function seepage(ctx, root, geo, fans, U) {
  const map = dripMap(geo, fans);
  if (!map.length) return;
  for (const s of map) {
    s.world = root.localToWorld(s.landing.clone());
    s.duration = Math.sqrt(((s.p.y - s.landing.y) * 2) / 9.81);
  }
  const rng = new Rng(76291);
  const pos = [],
    index = [],
    seeds = [];
  const add = (type, angle, phase) => {
    const it = pos.length / 3;
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      pos.push(x, y, type);
      seeds.push(angle, phase);
    }
    index.push(it, it + 1, it + 2, it, it + 2, it + 3);
  };
  add(0, 0, 0);
  add(1, 0, 0);
  for (let i = 0; i < 11; i++) add(2, ((i + rng.next() * 0.6) * Math.PI * 2) / 11, rng.next());
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('seed', new T.Float32BufferAttribute(seeds, 2));
  g.setIndex(index);
  const age = { value: 0 },
    travel = { value: 0 },
    slope = { value: new T.Vector2() };
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: { uAge: age, uTravel: travel, uSlope: slope, uLines: U.uLine },
    vertexShader: /* glsl */ `
     uniform float uAge, uTravel;
     uniform vec2 uSlope;
     attribute vec2 seed;
     varying vec3 vUv;
     void main() {
       float t=uAge, k=position.z;
       vec2 d=position.xy;
       vUv=position;
       vec3 p=vec3(0.);
       vec2 size=vec2(0.);
       if(k<.5){
         float fall=uTravel+min(0.,t);
         p.y=max(0.,4.905*(uTravel*uTravel-fall*fall));
         size=vec2(.012,.014+.036*fall)*(1.-step(0.,t));
       } else if(k<1.5){
         p.xz=d*.49*step(0.,t);
         p.y=dot(p.xz,uSlope)+.009;
       } else {
         float dt=max(t,0.);
         p.xz=vec2(cos(seed.x),sin(seed.x))*dt*(.25+.64*seed.y);
         p.y=dt*(.47+1.08*seed.y-4.905*dt);
         size=vec2(.009,.014)*float(p.y>.002);
       }
       vec4 v=modelViewMatrix*vec4(p,1.);
       v.xy+=d*size;
       gl_Position=projectionMatrix*v;
     }
   `,
    fragmentShader: /* glsl */ `
     uniform float uAge;
     uniform vec4 uLines;
     varying vec3 vUv;
     void main(){
       float f=length(vUv.xy);
       float alpha=1.-smoothstep(.05,1.,f);
       if(abs(vUv.z-1.)<.1) {
         float radius=uAge*(1.3-.48*uAge);
         float w=min(.067,max(.009,fwidth(f)));
         vec2 ring=abs(vec2(f-radius,f-radius+.116));
         vec2 wave=1.-smoothstep(vec2(.002),vec2(w),ring);
         alpha=dot(wave,vec2(.43,.22))*(1.-smoothstep(.09,.72,uAge));
       }
       float energy=.135+.31*dot(uLines,vec4(1.));
       gl_FragColor=vec4(vec3(.74,.87,.96)*energy,alpha);
     }
   `,
  });
  const bead = new T.Mesh(g, material);
  bead.name = 'drip';
  bead.visible = false;
  root.add(bead);
  // A frustum sphere must include the entire fall, even when looking up.
  g.boundingSphere = new T.Sphere(new T.Vector3(0, 5, 0), 6.4);
  const candidates = [];
  let active = null,
    last = null,
    wait = 0.3,
    played = false;
  function clear() {
    bead.visible = false;
    active = null;
    wait = rng.float(0.16, 1.3);
  }
  function update(dt, wet) {
    if (!wet || ctx.riding) {
      if (active) clear();
      return;
    }
    const eye = ctx.camera.position;
    if (!active) {
      wait -= dt;
      if (wait > 0) return;
      candidates.length = 0;
      let closest = null,
        best = 12 * 12;
      for (const source of map) {
        const d = eye.distanceToSquared(source.world);
        if (d < best) {
          best = d;
          closest = source;
        }
        if (d < 8.5 * 8.5 && source !== last) candidates.push(source);
      }
      active = candidates.length ? rng.pick(candidates) : closest;
      if (!active) {
        wait = 0.6;
        return;
      }
      last = active;
      played = false;
      age.value = -active.duration;
      travel.value = active.duration;
      slope.value.set(-active.normal.x / active.normal.y, -active.normal.z / active.normal.y);
      bead.position.copy(active.landing);
      bead.visible = true;
      return;
    }
    if (eye.distanceToSquared(active.world) > 16 * 16) {
      clear();
      return;
    }
    age.value += dt;
    if (!played && age.value >= 0) {
      ctx.audio?.play?.('drip', { pos: active.world });
      played = true;
    }
    if (age.value > 0.74) clear();
  }
  return { bead, map, update };
}
