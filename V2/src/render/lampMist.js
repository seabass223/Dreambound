// Integrate fog around the pendant and the work lamps into the existing
// depth/air pass. Each well is an upright Gaussian ellipsoid. A view ray
// becomes a line through the unit sphere after scaling. Its closest
// approach and two smooth cutoffs approximate the bounded line integral.
// The opaque surface clips the far end; the camera clips the near end.
// Comes before temporal reconstruction and bloom. No shaft sprites.
import * as T from 'three';
export const MIST_GLSL=/* glsl */ `
uniform bool uCaveMist;
uniform int uWells;
uniform vec4 uHalo[6];
uniform vec3 uPlumb;
float bounded(float q){
   return .5+.5*q*inversesqrt(q*q+.82);
}
float veilLobe(vec3 ray,float z,vec3 delta,float radius,float stretch){
   // dot(ray,ray) == 1, delta is a vector in view space. Both are
   // stretched along gravity, so the beam stays vertical under roll.
   float k=stretch*stretch-1.;
   float c=dot(delta,uPlumb);
   float e=dot(ray,uPlumb);
   float d2=dot(delta,delta)+c*c*k;
   float proj=dot(ray,delta)+e*c*k;
   float ir=inversesqrt(1.+k*e*e);
   float t=proj*ir;
   float miss=max(0.,d2-t*t);
   if(miss>radius*radius*6.2 || t< -2.*radius || t>z/ir+2.*radius)return 0.;
   float h=(bounded(t/radius)-bounded((t-z/ir)/radius));
   return h*exp(-miss/(radius*radius))*ir;
}
vec3 lampMist(vec3 image,vec2 xy,float z) {
   vec3 ray=vec3(xy,-1.);
   float part=length(ray);
   z*=part;
   ray/=part;
   float amount=0.;
   for(int i=0;i<6;i++){
      if(i>=uWells)break;
      vec3 lampPos=uHalo[i].xyz;
      // The sign encodes the fixture. Its magnitude can fade to zero.
      bool pendant=uHalo[i].w<0.;
      float w=abs(uHalo[i].w);
      float r=pendant?.328:.144;
      float orbit=veilLobe(ray,z,lampPos,r,1.);
      float head=pendant?2.56:.929;
      float haze=veilLobe(ray,z,lampPos-uPlumb*head,pendant?1.65:.70,.53);
      float beam=veilLobe(ray,z,lampPos-uPlumb*(.37*head),pendant?.75:.32,.44);
      amount+=w*(.39*orbit+.047*beam+.015*haze);
   }
   // Faint suspended moisture remains even in an unpowered passage.
   float distanceFade=1.-exp(-max(z-2.,0.)*.017);
   return mix(image,vec3(.039,.061,.088),distanceFade*.453)
     +vec3(1.,.665,.29)*amount;
}
`;

// Of the fifty-one fixtures, very few can illuminate the same pixel.
// Reuse the actual positions recovered from the baked bulbs. Near the hub,
// prefer the hanging pendant and active socket lights. Down a winding
// tunnel fade to zero over the next bend.
export function wellUniforms(){
 return {
   uCaveMist: { value: false },
   uWells: { value: 0 },
   uHalo: { value: Array.from({length:6},()=>new T.Vector4()) },
   uPlumb: { value: new T.Vector3() },
 };
}
export function lightWells(u,camera,local,enabled){
  u.uWells.value=0;
  // The air stays damp when a switch opens or the last lamp leaves view.
  u.uCaveMist.value = !!(enabled && local?.ready());
  if (!u.uCaveMist.value) return;
  const {lamps,power}=local;
  const max=u.uHalo.value.length;
  const up=u.uPlumb.value.set(0,1,0).transformDirection(camera.matrixWorldInverse);
  const aspect=camera.projectionMatrix.elements;
  const energy=power.value;
  let count=0;
  for(let i=0;i<lamps.length;i++) {
    const b=lamps[i], point=b.view, dist=b.world.distanceToSquared(camera.position);
    const { pendant } = b;
    const far=pendant?25:b.hub?21:14;
    if(dist>far*far)continue;
    const power=b.line<0?1:energy.getComponent(b.line);
    if(power<=0)continue;
    const high=pendant?2.6:.91;
    point.copy(b.world).applyMatrix4(camera.matrixWorldInverse).addScaledVector(up,-high);
    const x=Math.abs(point.x)-Math.max(0,-point.z)/aspect[0];
    const y=Math.abs(point.y)-Math.max(0,-point.z)/aspect[5];
    const outside=Math.max(x,y,point.z);
    const scale=pendant?7:3;
    if(outside>=scale)continue;
    const fade=T.MathUtils.smoothstep(far-Math.sqrt(dist),0,far-12)*(1-T.MathUtils.smoothstep(outside,scale*.37,scale));
    b.w=power*b.intensity*fade;
    if(b.w<=0)continue;
    b.score=b.w/(2+dist);
    point.addScaledVector(up,high);
    local.visible[count++]=b;
  }
  local.visible.length=count;
  local.visible.sort((a,b)=>b.score-a.score);
  const cut=count>max?local.visible[max].score:0;
  for(let i=0;i<Math.min(max,count);i++){
    const b=local.visible[i];
    const value=b.w*(cut?T.MathUtils.smoothstep(b.score/cut,1.,1.54):1.);
    if(value<=.005)continue;
    u.uHalo.value[u.uWells.value++].copy(b.view).w=b.pendant ? -value : value;
  }
}
