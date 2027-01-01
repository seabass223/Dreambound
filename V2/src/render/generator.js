import {PORTAL} from './portalLight.js';
// The four buried circuits share the existing baked irradiance and
// fixtures. Add the highlights from the work lamps without adding
// lights to the scene. Coordinates in the power bay are local metres.
export const MACHINED = /* glsl */ `
uniform vec4 uSw;
uniform float uAmp;
uniform sampler2D uScuff, uScuffN;
// The same batch also draws four doorways and the pipes between
// them. Determine the footprint outside the spatial branches. Mip
// selection stays defined on a quad straddling two different finishes.
vec2 faceUV(vec3 p,vec3 n) {
   return abs(n.z)>.53?p.xy:abs(n.y)>.63?p.xz:p.zy;
}
vec3 pLocal(vec3 p) {
  return vec3(-.996194698*p.x-.087155743*p.z,p.y,.087155743*p.x-.996194698*p.z);
}
// Isotropic GGX with Schlick Fresnel and the height-correlated Smith
// term. Broaden small highlights by the lamp's angular diameter.
vec3 switchBRDF(vec3 n,vec3 v,vec3 p,vec3 lamp,vec3 f0,float r,vec3 radiance) {
  vec3 l=lamp-p;
  float d2=dot(l,l)+.001;
  l*=inversesqrt(d2);
  float nv=max(.025,dot(n,v));
  float nl=max(0.,dot(n,l));
  vec3 h=normalize(l+v);
  float nh=clamp(dot(n,h),.001,1.);
  float a=min(1.,r*r+.11*inversesqrt(d2));
  float a2=max(.003,a*a);
  float d=nh*nh*(a2-1.)+1.;
  float D=a2/(3.1415926*d*d);
  float V=.5/(mix(2.*nl*nv,nl+nv,a)+.0001);
  vec3 F=f0+(1.-f0)*pow(1.-clamp(dot(v,h),0.,1.),5.);
  return radiance*min(6.,nl*D*V)*F/(1.+.39*d2);
}
${PORTAL}
float litWedge(float f, float centre, float width) {
  return exp(-abs(f-centre)/width);
}
vec3 gear(vec3 raw,vec3 metalTint,float part) {
  vec3 p=pLocal(vCaveP)+vec3(0.,0.,15.);
  vec3 n=pLocal(normalize(vCaveN));
  vec3 v=pLocal(normalize((cameraPosition-uFloor)-vCaveP));
  vec3 dx=dFdx(vCaveP),dy=dFdy(vCaveP);
  vec3 baked=caveLight();
  vec2 f=vLmUv;
  bool fresh=f.x<-.001;
  float chrome=part<.5?1.:smoothstep(.28,.61,metalTint.b);
  if(p.z>2.6||p.z<-.8||p.y>4.97||abs(p.x)>4.85){
    // Preserve the baked lights on the outlying pillars, lamp guards
    // and pipes, including the unpowered spokes.
    return hardware(raw,metalTint,part,baked,n,v,dx,dy);
  }
  // The end platform was machined from the same stock. Its maps also
  // supply wear and a local tangent gradient here.
  vec2 uv=faceUV(p,n)*1.71;
  vec2 du=faceUV(pLocal(dx),n)*1.71, dv=faceUV(pLocal(dy),n)*1.71;
  vec3 scuff=textureGrad(uScuff,uv,du,dv).rgb;
  vec2 groove=textureGrad(uScuffN,uv,du,dv).rg*2.-1.;
  vec3 detail=abs(n.z)>.53?vec3(groove,0.):abs(n.y)>.63?vec3(groove.x,0.,groove.y):vec3(0.,groove.yx);

  float oxide=smoothstep(.049,.164,raw.r-raw.g);
  float metal=fresh?f.y:part<.5?.81:part<1.5?.13:mix(.42,.875,chrome);
  if(part>1.5&&max(max(metalTint.r,metalTint.g),metalTint.b)<.017)metal=.38;
  float brightness=(raw.r+raw.g+raw.b)*.333;
  float rough=fresh?-f.x:part<.5?.274:part<1.5?.367+oxide*.41:mix(.41,.27,chrome);
  float shade=.65+.27*clamp(n.z*.75+n.y*.85,0.,1.);
  float satin=fresh?clamp(.8+.36*brightness,.72,1.17):1.;
  vec3 base=fresh?metalTint*satin:raw*metalTint;
  float pick=clamp((scuff.r-.22)*2.4,-.58,.44);
  base*=1.+pick*(part<1.5?.63:.45);
  float emboss=mix(.59,.21,chrome);
  if(fresh)emboss=.32;
  n=normalize(n+emboss*(detail-dot(detail,n)*n));
  vec3 refl=reflect(-v,n);
  // The turnback of the doorway and the pale stripe in front of the
  // plate are concrete. Don't let it pick up the copper's highlights.
  bool stone=part>1.5 && (abs(p.x)>4.36 || p.y>=4.26 || p.y<.21 || p.z>2.5);
  if(stone) {
    metal=.026;
    rough=.84;
  }
  rough=clamp(rough+(brightness-.46)*.075-.21*pick,.15,1.);
  vec3 f0=mix(vec3(.042),clamp(.93*base,vec3(.014),vec3(.86)),metal);
  vec3 lux=fresh?vec3(.451,.353,.244)*shade:baked;
  // Recess in the steel around the switches. The housings catch the
  // spill of a live lamp. Neither the marking nor the circuit is faked.
  float k=clamp(floor((p.x+.65)*1.25),0.,3.);
  float on=k<.5?uSw.x:k<1.5?uSw.y:k<2.5?uSw.z:uSw.w;
  vec3 lamp=vec3(-.25+k*.8,1.36,.77);
  vec3 delta=lamp-p;
  float light=on/(1.+dot(delta,delta)*118.);
  vec3 screen=vec3(.55,2.50,.79)-p;
  float screenBounce=exp(-dot(screen,screen)*1.24)*uAmp;
  vec3 amber=vec3(1.,.715,.408);
  vec3 extra=light*1.47*vec3(1.,.429,.127)+screenBounce*vec3(.042,.38,.16);
  vec3 color=base*(lux+extra+vec3(.137,.142,.153)*shade);
  color*=1.-.38*metal;
  float fresnel=pow(1.-clamp(dot(v,n),0.,1.),4.);
  if(!stone){
    vec3 sky=mix(vec3(.038,.032,.031),vec3(.276,.24,.171),.5+.5*refl.y);
    float stripe=1.34*litWedge(refl.y,.65,.077+rough*.18)*smoothstep(-.65,.74,refl.z);
    stripe+=.44*litWedge(refl.x,-.653,.043+.09*rough)*smoothstep(-.2,.75,refl.y);
    vec3 env=sky+stripe*vec3(1.,.78,.49)+vec3(.118,.19,.256)*litWedge(refl.y,-.37,.11);
    color+=env*(mix(f0,vec3(.79),fresnel)*(.81-.53*rough))*(.53+.36*clamp(lux.r,0.,1.));
    color+=switchBRDF(n,v,p,vec3(1.6,3.9,1.12),f0,rough,3.45*amber);
    vec3 wallLamp=p.x<0.?vec3(-2.4,3.63,.34):vec3(4.3,3.63,.34);
    color+=switchBRDF(n,v,p,wallLamp,f0,rough,1.84*amber);
    color+=switchBRDF(n,v,p,vec3(.5,5.74,13.9),f0,rough,97.*vec3(.67,.735,.93));
    color+=mix(f0,vec3(.9),fresnel)*extra*.32;
  }
  if(p.x>-.59&&p.x<2.5&&p.y<1.55&&p.y>.46&&p.z<.73) {
    // Contact around each switch base and lens. Measured in metres
    // on the cabinet, so shadows do not move with the player.
    vec2 d=abs(vec2(delta.x,p.y-.92))-vec2(.115,.202);
    float under=length(max(d,vec2(0.)));
    color*=1.-.58*exp(-under*32.);
    color*=1.-.45*exp(-max(0.,length(delta.xy)-.073)*43.);
  }
  return color;
}
`;

export function metalCase(sh,kind) {
  const pick=kind==='metal'?0:kind==='paint'?1:2;
  sh.fragmentShader=sh.fragmentShader.replace('void main() {',MACHINED+'\nvoid main() {');
  return `gear(triplanar(uTex,uTexScale),vColor.rgb,${pick}.)`;
}

export const GLASS=/* glsl */ `
float glint(vec2 x,vec2 v) {
  vec2 g=(x-.5)*2.;
  vec2 r=vec2(g.x*.62,g.y*.83)+v*.49;
  vec2 d=(r-vec2(-.012,.32))*vec2(.51,2.5);
  float sheen=exp(-dot(d,d)*12.);
  float rail=1.-smoothstep(.01,.042,abs(r.x-r.y*.48+.51));
  return (.28*sheen+.075*rail)*(.62+.36*g.y)+.049*max(0.,g.y);
}
`;
export function enamel(sh) {
 sh.fragmentShader=sh.fragmentShader
    .replace('void main() {',GLASS+`
       vec3 card(){
       vec3 look=normalize((cameraPosition-uFloor)-vCaveP);
       vec2 eye=vec2(-.9961947*look.x-.0871557*look.z,look.y);
       vec2 edge=min(vObsUv,1.-vObsUv)*vec2(1.,.69);
       float rim=smoothstep(-.006,.034,min(edge.x,edge.y));
       float shine=glint(vObsUv,eye);
       vec3 paper=texture2D(uTex,vObsUv).rgb;
       vec3 shade=clamp(caveLight(),vec3(.30,.25,.18),vec3(1.25,1.11,.93));
       return paper*shade*(.52+.52*rim)+vec3(.692,.81,.94)*shine;
       }
       void main() {`);
 return 'card()';
}

// The exported bulbs have flat normals. Reconstruct the lens normal
// from the centres of the ten panel bulbs for a smooth, moving glint.
// Feed their old, circuit-driven light straight through the glass.
export function glassBulb(sh,origin) {
 sh.uniforms.uBase={value:origin};
 sh.vertexShader=sh.vertexShader
 .replace('#include <common>', '#include <common>\nvarying vec3 vLensP;')
 .replace('#include <project_vertex>','#include <project_vertex>\nvLensP=transformed;');
 sh.fragmentShader=sh.fragmentShader
 .replace('void main() {',`
 varying vec3 vLensP;
 uniform vec3 uBase;
 vec3 pilotGlass(vec2 uv) {
    vec3 lamp=lampGlow(uv);
    vec3 p=vec3(-.996194698*vLensP.x-.087155743*vLensP.z,
      vLensP.y,15.+.087155743*vLensP.x-.996194698*vLensP.z);
    if(p.z<.6||p.z>.9||p.y<1.3||p.y>1.79||p.x<-.31||p.x>2.83)return lamp;
    bool pilot=p.y<1.57;
    float pitch=pilot?.8:.56;
    float left=pilot?-.25:-.05;
    float x=left+pitch*floor((p.x-left)/pitch+.5);
    vec3 d=p-vec3(x,pilot?1.36:1.72,pilot?.75:.745);
    vec3 n=normalize(d);
    vec3 view=cameraPosition-uBase-vLensP;
    vec3 eye=normalize(vec3(-.996194698*view.x-.087155743*view.z,view.y,
        .087155743*view.x-.996194698*view.z));
    vec3 refl=reflect(-eye,n);
    float r=length(n.xy);
    float ribs=cos(r*37.)*.5+.5;
    float line=pow(max(0.,dot(refl,vec3(-.313,.714,.626))),35.);
    float glint=pow(max(0.,dot(refl,vec3(.17,.394,.902))),112.);
    float fresnel=pow(1.-clamp(dot(eye,n),0.,1.),4.);
    vec3 body=lamp*(.44+.52*max(0.,n.z)+.17*ribs);
    body*=1.-.49*smoothstep(.50,1.02,r);
    body+=lamp*.57*exp(-r*r*14.);
    return body+vec3(1.,.81,.54)*.35*line+vec3(.68,.82,1.)*(.101*fresnel+.9*glint);
 }
 void main() {`);
}
export const FACE = /* glsl */ `
uniform float uAmp;
varying vec3 vRayToGlass;
vec3 scope(vec2 p) {
  vec2 ray=normalize(vRayToGlass).xy;
  vec2 g=(p-.5)*2.;
  float t=uObsTime;
  vec2 v=.5+g*(.471+.027*dot(g,g));
  vec2 w=max(fwidth(v),vec2(.00017));
  vec2 u=v*vec2(10.,8.);
  vec2 dist=abs(fract(u+.5)-.5)/vec2(10.,8.);
  vec2 minor=abs(fract(u*5.+.5)-.5)/vec2(50.,40.);
  float grid=max(
     1.-smoothstep(.0006,.00151+w.y,dist.y),
     1.-smoothstep(.0006,.00151+w.x,dist.x));
  float zero=1.-smoothstep(.0005,.002+w.x,min(abs(v.x-.5),abs(v.y-.5)));
  vec2 a=abs(v-.5);
  float mark=1.-smoothstep(-.0006,.0008+w.x,min(
    max(a.x-.006,minor.y-.0004),max(a.y-.009,minor.x-.0004)));
  float weight=1.-smoothstep(.003,.014,max(w.x,w.y));
  vec3 lines=(.076*grid+.16*zero+.18*mark*weight)*vec3(.39,.965,.61);
  float A=.353*uAmp;
  float phi=v.x*15.70796327-t*4.;
  float hum=.0024*sin(v.x*201.+t*29.);
  float y=.5+A*sin(phi)+hum;
  float slope=A*15.70796327*cos(phi);
  // First-order normal distance steadies the width on steep sweeps.
  float c=1./sqrt(1.+slope*slope);
  float d=abs(v.y-y)*c;
  float px=max(w.y,w.x);
  float r=1./(.0021+px*.72);
  float core=exp(-d*d*r*r);
  float beam=exp(-d*156.);
  float scatter=exp(-d*37.);
  float last=abs(v.y-.5-A*sin(phi+.084))*c;
  float persistent=.26*exp(-last*141.);
  float travel=fract(t*.62);
  float exposure=1.-fract(travel+1.-v.x);
  float flyback=.49+.51*exposure+.43*exposure*exposure;
  float row=(.5+.5*sin(v.y*987.))*(1.-smoothstep(.002,.005,w.y));
  float value=(core*2.95+beam*.83+scatter*.29+persistent)*(.95+.11*row)*flyback;
  float green=.91+.05*sin(t*61.);
  vec3 glow=vec3(.021,.219,.109)*(.146+.237*scatter)+vec3(.09,1.,.406)*value*green;
  vec2 dEdge=abs(g)-vec2(.883,.867);
  float edge=length(max(dEdge,0.));
  float mask=(1.-smoothstep(.104,.13,edge))*(1.-.19*dot(g,g));
  vec3 glass=vec3(.41,.572,.64)*glint(p,ray);
  return vec3(.004,.0075,.006)+mask*(glow+glass+lines+vec3(1.)*core*.14*flyback);
}
`;
export function headOn(sh) {
  sh.vertexShader=sh.vertexShader
    .replace('#include <common>','#include <common>\nvarying vec3 vRayToGlass;')
    .replace('#include <project_vertex>',`
      #include <project_vertex>
      vec3 e=cameraPosition-(modelMatrix*vec4(transformed,1.)).xyz;
      vRayToGlass=vec3(-.9961947*e.x-.0871557*e.z,e.y,.0871557*e.x-.9961947*e.z);`);
}
// Meter cards retain the original sweep, stops and colour bands. No
// dial numbers or labels suggest a solution to the four-line puzzle.
export function engrave(T,Rng) {
 const w=768,h=536;
 const canvas=document.createElement('canvas');
 canvas.width=w;canvas.height=h;
 const g=canvas.getContext('2d');
 const rng=new Rng(955);
 g.scale(3,3);
 const X=128,Y=h/3*.913,R=112;
 const shade=g.createRadialGradient(124,90,21,138,59,167);
 shade.addColorStop(0,'#fff6de');
 shade.addColorStop(.76,'#efdeb3');shade.addColorStop(1,'#a79578');
 g.fillStyle=shade;g.fillRect(0,0,256,h/3);
 g.save();
 g.strokeStyle='#9b805d';g.lineWidth=.64;g.strokeRect(5,5,246,h/3-10);
 g.lineWidth=.28;g.strokeRect(7,7,242,h/3-14);
 for(let i=0;i<3200;i++){
  g.fillStyle='rgba(102,82,47,'+rng.float(.016,.082)+')';
  g.fillRect(rng.float(0,256),rng.float(0,180),rng.float(.3,2),rng.float(.21,1.62));
 }
 g.translate(X,Y);
 const k=Math.PI/180;
 const arc=(a,b,r,width,color)=>{
   g.strokeStyle=color;g.lineWidth=width;g.beginPath();g.arc(0,0,r,(a-90)*k,(b-90)*k);g.stroke();
 };
 const ink='#271d17';
 arc(-48,48,R+14,.37,ink);arc(-48,48,R,1.5,ink);
 arc(-48,48,R-10,.55,'#4a3c29');
 arc(-10,10,R-5,7,'#28604a');arc(32,48,R-5,7,'#c12c1d');
 arc(32,48,R+17,.99,'#8d2921');
 for(let a=-48;a<=48;a++){
    g.save();g.rotate(a*k);
    const wide=a%12===0,big=a%4===0;
    g.strokeStyle=a>=32?'#922819':ink;
    g.lineWidth=wide?1.87:big?.97:.43;
    g.beginPath();g.moveTo(0,-R);g.lineTo(0,-R-(wide?18:big?11:5));g.stroke();
    if(wide){g.fillStyle=ink;g.beginPath();g.arc(0,-R+14,1.54,0,Math.PI*2);g.fill()}
    g.restore();
 }
 arc(-45,45,64,.58,'#867154');
 for(const x of [-97,97]){
   g.beginPath();g.strokeStyle='#886a4d';g.lineWidth=1.5;g.arc(x,-8,4.5,0,2*Math.PI);g.stroke();
   g.beginPath();g.moveTo(x-3.4,-9);g.lineTo(x+3.4,-7);g.stroke();
 }
 g.fillStyle='#342a20';g.beginPath();g.arc(0,0,12.41,0,Math.PI*2);g.fill();g.restore();
 const t=new T.CanvasTexture(canvas);
 t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;
 return t;
}
