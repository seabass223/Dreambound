// The map is periodic in angle. Derivatives in world metres choose
// its mip without ever crossing the angular discontinuity. Four taps
// along the light vector integrate the shadow of nearby shelves. A
// small slope and width bias filters their penumbra in the distance.
const occlusion = /* glsl */ `
uniform sampler2D uCliffHeights;
uniform vec3 uCliffSpan;
uniform vec3 uCliffAxis;
float cliffTrace(vec2 uv,vec3 axis, float r,float dist,float mip) {
  float lateral=axis.x*dist;
  float plane=max(.1,r+axis.z*dist);
  float bend=lateral/plane;
  float theta=bend/(1.+.248*bend*bend);
  vec2 p=uv+vec2(theta*.159154943,dist*axis.y);
  float along=sqrt(plane*plane+lateral*lateral);
  float sampleR=textureLod(uCliffHeights,p,mip).r*uCliffSpan.y+uCliffSpan.x;
  float contact=smoothstep(.055,.35+.055*dist,(sampleR-along));
  return contact * smoothstep(.001,.011,p.y);
}
vec2 rockShade(vec3 world) {
  vec3 q=world-uCliffAxis;
  float depth=-q.y*uCliffSpan.z;
  float width=max(length(dFdx(q)),length(dFdy(q)));
  if(depth>1. || depth<0. || uUnderground>.5)return vec2(1.);
  float r=max(length(q.xz),.01);
  vec2 N=q.xz/r;
  vec2 uv=vec2(atan(N.y,N.x)*.159154943,depth);
  float mip=clamp(log2(max(.01,1.56*width)),0.,2.6);
  vec2 body=textureLod(uCliffHeights,uv,mip).rg;
  float back=smoothstep(.32,2.33,body.r*uCliffSpan.y+uCliffSpan.x-r);
  float ao=mix(.21,1.19,body.g*body.g)*(1.-.54*back);
  float shadow=0.;
  #if NUM_DIR_LIGHTS > 0
    vec3 L=inverseTransformDirection(directionalLights[0].direction,viewMatrix);
    float facing=dot(N,L.xz);
    if(facing>-.67 && depth<.9) {
      vec3 axis=vec3(dot(vec2(-N.y,N.x),L.xz),-L.y*uCliffSpan.z,facing);
      shadow=max(cliffTrace(uv,axis,r,1.32,mip),cliffTrace(uv,axis,r,3.65,mip+.11));
      shadow=max(shadow,max(cliffTrace(uv,axis,r,7.53,mip+.32),cliffTrace(uv,axis,r,13.2,mip+.65)));
      shadow*=1.-smoothstep(.71,.90,depth);
    }
    shadow=max(shadow,(1.-smoothstep(-.75,-.3,facing))*(1.-.55*max(0.,L.y)));
  #endif
  return mix(vec2(ao,1.-.959*shadow),vec2(1.),smoothstep(.75,1.,depth));
}
`;

export function cliffShadows(material,field) {
  const base=material.onBeforeCompile;
  const key=material.customProgramCacheKey();
  material.onBeforeCompile=(shader,renderer)=>{
    base(shader,renderer);
    Object.assign(shader.uniforms,field);
    shader.fragmentShader=shader.fragmentShader
      .replace('void main() {',occlusion+'\nvoid main() {')
      .replace('float projectedSun = bankLight(vFogWorld);',`
        vec2 cliffLight = rockShade(vFogWorld);
        float projectedSun = bankLight(vFogWorld)*cliffLight.y;
      `)
      .replace('#include <aomap_fragment>',`
        #include <aomap_fragment>
        reflectedLight.indirectDiffuse*=cliffLight.x;
        reflectedLight.indirectSpecular*=clamp(cliffLight.x,0.,1.);
      `);
  };
  material.customProgramCacheKey=()=>key+'|horizon';
}
