// The unlabelled apertures react to their original four power lines.
// Work in each portal's own axes for stains and seams. The metal and
// concrete share their source maps with the outdoor steel and plaster.
export const PORTAL=/* glsl */ `
uniform sampler2D uCast;
vec2 castUV(vec3 p,vec3 n) {
  return (abs(n.z)>.48?p.xy:abs(n.x)>.78?p.zy:p.xz)*.49;
}
vec3 collar(vec3 raw,vec3 pigment,float part,vec3 lux,vec3 q,vec2 axis,float power,vec3 dx,vec3 dy){
  vec2 right=vec2(-axis.y,axis.x);
  vec3 p=vec3(dot(q.xz,right),q.y,13.-dot(q.xz,axis));
  vec3 look=normalize((cameraPosition-uFloor)-vCaveP), gn=normalize(vCaveN);
  vec3 n=vec3(dot(gn.xz,right),gn.y,-dot(gn.xz,axis));
  vec3 v=vec3(dot(look.xz,right),look.y,-dot(look.xz,axis));
  vec2 uv=castUV(p,n)+axis;
  vec2 du=castUV(vec3(dot(dx.xz,right),dx.y,-dot(dx.xz,axis)),n);
  vec2 dv=castUV(vec3(dot(dy.xz,right),dy.y,-dot(dy.xz,axis)),n);
  vec3 grain=textureGrad(uScuff,uv,du,dv).rgb;
  vec2 coarse=textureGrad(uScuffN,uv,du,dv).rg*2.-1.;
  vec2 d=p.xy-vec2(0.,1.15);
  float radius=length(d);
  vec3 a=vec3(-.9,4.20,.42)-p;
  vec3 l=normalize(a);
  float d2=dot(a,a);
  bool fresh=vLmUv.x<-.001;
  bool concrete=!fresh && part>1.5 && pigment.r>.29 && pigment.r<.315;
  vec3 valley=vec3(1.,.744,.477);
  vec3 orange=vec3(.371,.151,.049);
  vec3 ambient=vec3(.16,.185,.227)*(.46+.54*max(n.z,0.));
  float chip=clamp(2.45*(grain.r-.2),-.43,.59);
  vec2 wear=vec2(3.46,.242);
  float slant=textureGrad(uScuff,uv*wear,du*wear,dv*wear).r;
  float age=slant+.185*chip+.042*(1.-max(0.,p.y/3.));
  vec3 press=vec3(coarse,0.);
  n=normalize(n+mix(.51,.82,float(concrete))*(press-dot(press,n)*n));
  float cosine=max(.0,dot(l,n));
  float area=(.082+cosine)*power/(.36+d2);
  vec3 deck=valley*(.31+.29*cosine);
  float film=1.-smoothstep(.04,.934,p.y+chip*.36);
  float damp=film+.34*smoothstep(.22,.46,slant);
  float graze=1.-clamp(dot(n,v),0.,1.);
  float roll=1.-smoothstep(.0,.135,abs(radius-2.415)-.137);
  float pillar=1.-smoothstep(.0,.156,abs(abs(p.x)-2.892)-.114);
  pillar*=1.-smoothstep(3.14,3.368,p.y);
  if(concrete){
    vec3 cement=textureGrad(uCast,uv*.564,du*.564,dv*.564).rgb;
    float grit=clamp(.54+.69*cement.r+grain.g*.76,.33,1.36);
    vec3 wall=mix(vec3(.448,.421,.358),vec3(.385,.479,.48),.33);
    float mark=smoothstep(.344,.542,age);
    float shadow=max(roll,pillar);
    float stripe=1.-smoothstep(.0,.13,abs(abs(p.x)-2.93)-.15);
    stripe*=max(1.-smoothstep(2.72,3.28,p.y),.33);
    float seam=1.-smoothstep(.0,.022,abs(fract((p.y-.442)*.88+.5)-.5));
    float seamX=1.-smoothstep(.0,.014,abs(fract((p.x+.42)*.54+.5)-.5));
    float value=grit*(.78+.17*raw.r)*(1.-.153*(seam+.77*seamX));
    vec3 tint=mix(wall,orange,.41*mark*(.46+stripe*.64));
    tint*=1.-.37*shadow-.26*damp;
    vec3 color=tint*value*(lux*1.07+valley*(.40*area)+.065*ambient);
    return color+vec3(.015,.052,.073)*damp*graze*graze;
  }
  float stripe=step(.61,pigment.r)*step(pigment.b,.061);
  float rough=fresh?-vLmUv.x:mix(.52,.77,stripe);
  float oxide=smoothstep(.27,.54,age+.03*film);
  float patina=1.-.43*oxide;
  vec3 base=pigment*mix(vec3(1.),raw,.63)*(1.+chip*.58);
  base=mix(base,orange*min(.74,3.7*base.r),oxide*patina);
  float metal=fresh?vLmUv.y:mix(.79,.068,stripe);
  float edge=clamp(.53*graze+pow(graze,4.),.0,.81);
  vec3 f0=mix(vec3(.046),base,metal*patina);
  vec3 refl=reflect(-v,n);
  float cut=exp(-abs(refl.y-.468)*6.37);
  float stripeLight=exp(-abs(refl.x+.36)*5.)*max(.0,refl.y);
  vec3 env=vec3(.185,.233,.275)*(.48+.55*refl.y)+deck*(.99*cut+.56*stripeLight);
  vec3 ambientL=fresh?.69*ambient+.255*deck+4.21*area*valley:lux+.34*ambient;
  vec3 color=base*ambientL*(1.-.232*metal)*(1.-.38*film);
  color+=mix(f0,vec3(.723),edge)*(env*(.58-rough*.31));
  color+=switchBRDF(n,v,p,vec3(-.9,4.2,.42),f0,rough,valley*power*9.);
  color+=switchBRDF(n,v,p,vec3(0.,6.31,13.),f0,rough,vec3(57.,63.,67.));
  float shadow=smoothstep(.36,.76,slant)*.27+.18*film;
  float contact=1.-.375*(1.-smoothstep(.006,.094,abs(p.z-.137)))*(1.-smoothstep(.0,.08,abs(radius-2.436)));
  return color*contact*(1.-shadow);
}
vec3 hardware(vec3 raw,vec3 tint,float kind,vec3 baked,vec3 n,vec3 v,vec3 dx,vec3 dy){
   vec3 q=vCaveP;
   float r=dot(q.xz,q.xz);
   if(q.y<4.69 && r>139.24 && r<235. && q.y>-.13) {
     vec2 a=vec2(.573576,-.819152);
     vec2 b=vec2(.819152,.573576);
     vec2 c=vec2(-.906308,.422618);
     vec2 d=vec2(-.766044,-.642788);
     if(dot(a,q.xz)>11.74) return collar(raw,tint,kind,baked,q,a,uLine.x,dx,dy);
     if(dot(b,q.xz)>11.74) return collar(raw,tint,kind,baked,q,b,uLine.y,dx,dy);
     if(dot(c,q.xz)>11.74) return collar(raw,tint,kind,baked,q,c,uLine.z,dx,dy);
     if(dot(d,q.xz)>11.74) return collar(raw,tint,kind,baked,q,d,uLine.w,dx,dy);
   }
   float sheen=kind<.5?.7+1.1*pow(max(0.,1.-abs(dot(n,v))),3.):kind>1.5?1.15:1.;
   return raw*tint*(baked*sheen);
}
`;
