import { Vector3, Vector4, MathUtils } from 'three';

// Two swept segments from samples 180 and 420 ms in the past. Retain
// corners taken at a run and return to rest when the player stands still.
// Sampling is in seconds, independent of the display refresh rate.
export const brushReach = 0.24;
export function createBrush() {
  const tip = new Vector4(0, 0, 0, 0),
    middle = new Vector4(),
    tail = new Vector4();
  const uniforms = { uFoot: { value: tip }, uHeel: { value: middle }, uTrack: { value: tail } };
  const n = 16;
  const points = Array.from({ length: n }, () => new Vector4());
  const previous = new Vector3();
  const stride = 1 / 30;
  let clock = 0,
    id = 0,
    active = false;
  function clear() {
    tip.w = middle.w = tail.w = 0;
    active = false;
  }
  function sample(out, t) {
    let last = points[id];
    for (let k = 1; k < n; k++) {
      const earlier = points[(id + n - k) % n];
      if (earlier.w <= t) {
        const f = MathUtils.clamp((t - earlier.w) / Math.max(0.00001, last.w - earlier.w), 0, 1);
        out.lerpVectors(earlier, last, f);
        return;
      }
      last = earlier;
    }
    out.copy(last);
  }
  function move(p, dt) {
    if (!p || dt < 0 || dt > 0.2 || !Number.isFinite(p.x + p.y + p.z + dt)) return clear();
    if (!active || previous.distanceToSquared(p) > 2.25) {
      for (let i = 0; i < n; i++) points[i].set(p.x, p.y, p.z, -(n - i) * stride);
      clock = 0;
      id = n - 1;
      previous.copy(p);
      active = true;
      dt = 0;
    }
    const last = clock;
    clock += dt;
    let stamp = points[id].w + stride;
    while (stamp <= clock + 1e-8) {
      const t = MathUtils.clamp((stamp - last) / Math.max(0.000001, dt), 0, 1);
      id = (id + 1) % n;
      points[id].set(
        previous.x + (p.x - previous.x) * t,
        previous.y + (p.y - previous.y) * t,
        previous.z + (p.z - previous.z) * t,
        stamp
      );
      stamp += stride;
    }
    sample(middle, clock - 0.18);
    sample(tail, clock - 0.42);
    tip.set(p.x, p.y, p.z, 1);
    const dx = p.x - middle.x,
      dz = p.z - middle.z;
    middle.w = 1 / Math.max(0.0001, dx * dx + dz * dz);
    const x = middle.x - tail.x,
      z = middle.z - tail.z;
    tail.w = 1 / Math.max(0.0001, x * x + z * z);
    previous.copy(p);
  }
  return { move, clear, uniforms };
}
export const brush = createBrush();

// The largest tip offset is capped in true metres. The roots stay
// fixed, including those under water. The closest plants bend aside
// and down. At rest the blades open gently around each foot.
export const BRUSH_PARS = /*glsl*/ `
  uniform vec4 uFoot,uHeel,uTrack;
  vec3 awayFromStride(vec3 point,vec3 first,vec4 second,float start,float end) {
    vec3 axis=second.xyz-first;
    vec3 delta=point-first;
    float u=clamp(dot(delta.xz,axis.xz)*second.w,0.,1.);
    vec3 d=delta-axis*u;
    float strength=(1.-smoothstep(.017,.303,dot(d.xz,d.xz)))
       *(1.-smoothstep(.19,.69,abs(d.y)))*mix(start,end,u);
    vec2 outwards=(d.xz-axis.xz*.135);
    return vec3(outwards*inversesqrt(max(.015,dot(outwards,outwards))),strength);
  }
`;
export const BRUSH_VERT = /*glsl*/ `
  vec3 toFoot=wb-uFoot.xyz;
  if(uFoot.w>0. && hgt>.002 && dot(toFoot,toFoot)<26.){
    vec3 stem=wb;
    // Blend the plant base and each leaf's axis. This folds broad
    // clumps in the middle instead of tipping an entire stand.
    stem.xz+=(iRot*position).xz*.64;
    vec3 front=awayFromStride(stem,uFoot.xyz,uHeel,1.,.64);
    vec3 rear=awayFromStride(stem,uHeel.xyz,uTrack,.64,0.);
    // A weighted direction avoids a visible flip when both pieces
    // touch a stem on the inside of a tight turn.
    float influence=front.z+rear.z;
    vec3 part=vec3((front.xy*front.z+rear.xy*rear.z)/max(.0001,influence),max(front.z,rear.z));
    float lift=max(.001,hgt*abs(iRot[1].y));
    float bendAmount=part.z*smoothstep(.0,.16,lift);
    float lean=bendAmount*min(${brushReach},.73*lift);
    vec3 force=vec3(part.x,-.69,part.y)*lean;
    transformed.xz+=vec2(dot(iRot[0],force),dot(iRot[2],force))/
         max(vec2(.0001),vec2(s2,dot(iRot[2],iRot[2])));
    transformed.y+=force.y/max(.0001,abs(iRot[1].y));
  }
`;
