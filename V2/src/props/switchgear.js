// Original control layout from tools/blender/cave_design.py. Fabricated
// surrounds use the existing cabinet, switch and needle pivots and leave
// the original four interaction volumes unchanged.
import * as T from 'three';
const pi=Math.PI;
const angle=95*pi/180;
const s=Math.sin(angle),c=Math.cos(angle);
export const generatorBasis=new T.Matrix4().set(
  -s,0,-c,15*c, 0,1,0,0, c,0,-s,15*s, 0,0,0,1
);
const local=(x,y,z)=>new T.Matrix4().makeTranslation(x,y,z);
const turn=(a)=>new T.Matrix4().makeRotationX(a);
const alloy=0xb58956,edge=0x717a78,gasket=0x1c2221,brass=0xbc823f,gun=0x454842;
export function press(standard, basis = generatorBasis){
 const loc=[],ns=[],chip=[],joints=[],vcol=[],meter=[],tri=[];
 function add(geo,transform,tint,rough=.36,metal=.84,id=0){
   const start=loc.length/3;
   const {position:p,normal:n,uv}=geo.attributes;
   const col=new T.Color(tint);
   geo.applyMatrix4(transform);
   for(let i=0;i<p.count;i++){
     loc.push(p.getX(i),p.getY(i),p.getZ(i));
     ns.push(n.getX(i),n.getY(i),n.getZ(i));
     chip.push(uv?.getX(i)??.5,uv?.getY(i)??.5);
     joints.push(id);
     // Every baked lightmap island is in [0,1]. Use the unused
     // negative half for the finish on the additional machined parts.
     meter.push(-rough,metal);
     const occlusion=.78+.22*Math.max(0,n.getZ(i))+.14*n.getY(i);
     vcol.push(occlusion*col.r,occlusion*col.g,occlusion*col.b,1);
   }
   if(geo.index) for(let j=0;j<geo.index.count;j++)tri.push(start+geo.index.getX(j));
   else for(let j=0;j<p.count;j++)tri.push(start+j);
   geo.dispose();
 }
 const plain=new T.BoxGeometry();
 const shapes=new Map();
 const rod=(r1,r2,h,n,capped=true)=>{
   const key=[r1,r2,h,n,capped].join(',');
   if(!shapes.has(key))shapes.set(key,new T.CylinderGeometry(r2,r1,h,n,1,!capped));
   return shapes.get(key).clone();
 };
 return {
  box(x,y,z,w,h,d,tint,r,m,twist=0) {
    const g=plain.clone().scale(w,h,d);
    add(g,local(x,y,z).multiply(new T.Matrix4().makeRotationZ(twist)),tint,r,m);
  },
  washer(x,y,z,ri,ro,n,tint,r=.41,m=.84,id=0) {
    add(new T.RingGeometry(ri,ro,n),local(x,y,z),tint,r,m,id);
  },
  post(x,y,z,ri,ro,h,n,tint,r,m,id){
    add(rod(ri,ro,h,n),local(x,y,z).multiply(turn(pi/2)),tint,r,m,id);
  },
  lathe(x,y,z,points,tint,r,m,id=0,n=16){
    const g=new T.LatheGeometry(points.map(([x,y])=>new T.Vector2(x,y)),n);
    if(points.at(-1)[0]===0){
      // The last row has one point on the axis, so only the first
      // triangle of each quad spans an area.
      const full=g.index.array,row=(points.length-1)*6;
      g.setIndex(new T.BufferAttribute(full.filter((_,i)=>i%row<row-3),1));
    }
    add(g,local(x,y,z).multiply(turn(pi/2)),tint,r,m,id);
  },
  // A ferrule clipped over a horizontal drum, or over a vertical line.
  sleeve(x,y,z,r,h,tint,vertical=false){
    const base=local(x,y,z);
    if(!vertical)base.multiply(new T.Matrix4().makeRotationZ(pi/2));
    add(rod(r,r,h,r>.5?48:12,false),base,tint,.43,.79,0);
  },
  tube(points,r,segments,n,tint) {
    const line=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
    add(new T.TubeGeometry(line,segments,r,n),new T.Matrix4(),tint,.42,.72);
  },
  finish(){
    const g=new T.BufferGeometry();
    for(const [attr,buf,size] of [['position',loc,3],['normal',ns,3],['uv',chip,2],['aLmUv',meter,2],['aPart',joints,1]])
      g.setAttribute(attr,new T.Float32BufferAttribute(buf,size));
    const C=standard.attributes.color;
    const rgba=new T.BufferAttribute(new C.array.constructor(joints.length*C.itemSize),C.itemSize,C.normalized);
    for(let k=0;k<joints.length;k++){
      for(let j=0;j<C.itemSize;j++)rgba.setComponent(k,j,Math.min(1,vcol[k*4+j]));
    }
    g.setAttribute('color',rgba);
    g.setIndex(tri);
    g.applyMatrix4(basis);
    return g;
  }
 };
}

// Move the three small knob bases into the gaps between the status
// lamps. The exported stations, needle axes and lever pivots stay put.
export function seatKnobs(g) {
 const {position,color}=g.attributes;
 const p=new T.Vector3(),inv=generatorBasis.clone().invert();
 let count=0;
 for(let i=0;i<position.count;i++) {
    const y=position.getY(i);
    const tint=color.getX(i);
    const knob=tint<.009 && y>=1.744 && y<=1.856;
    const sign=y>1.56 && y<2.08;
    const stud=y>.24 && y<3.26 && tint>.0317 && tint<.032;
    if(!knob && !sign && !stud)continue;
    p.fromBufferAttribute(position,i).applyMatrix4(inv);
    if(sign && p.x> -1.799 && p.x< -1.304 && p.z>2.12 &&
      (tint>.7 || tint<.0081 || stud)){
       // The drum's raised band cuts the old warning plate. Seat the
       // plate clear of the cooling ribs with both layers of its paint.
       p.y+=.00995;p.z+=.0264;
       p.applyMatrix4(generatorBasis);
       position.setXYZ(i,p.x,p.y,p.z);
       continue;
    }
    if(stud && p.x>4.115 && p.x<4.145 && p.z>.65 && p.z<.68){
       // A pair of original rivets hangs past the right edge of the lid.
       p.x-=.14;
       p.applyMatrix4(generatorBasis);
       position.setXYZ(i,p.x,p.y,p.z);
       continue;
    }
    if(!knob)continue;
    const j=Math.round((p.x-.15)/.4);
    if(j<0||j>2||p.z<.6599||p.z>.7201||Math.hypot(p.x-.15-.4*j,p.y-1.80)>.0551)continue;
    p.x+=.08+.16*j;
    p.y+=.047;
    p.applyMatrix4(generatorBasis);
    position.setXYZ(i,p.x,p.y,p.z);
    count++;
 }
 return count;
}
export function stampPanel(parts,standard) {
 const kit=press(standard);
 const driver=(d)=>parts.findIndex(p=>p&&p.driver===d);
 const screw=(x,y,z,s=.015)=>{
   kit.post(x,y,z,s,s*.96,s*.53,8,edge,.29,.91);
   kit.box(x,y,z+s*.278,s*1.57,s*.28,.0018,gasket,.82,0,Math.sin(145*x+389*y)*pi);
 };
 // Original lever under a ribbed bakelite grip and brass collar.
 for(let k=0;k<4;k++) {
   const x=-.25+k*.8,y=.92,z=.79,sw=driver('sw'+k);
   kit.lathe(x,y,z,[[.041,.173],[.052,.19],[.06,.215],[.064,.28],[.07,.3],[.072,.342],[.067,.383],[.052,.396],[.002,.397]],0x4c2618,.34,.09,sw);
   kit.post(x,y,z+.183,.049,.054,.03,16,alloy,.29,.78,sw);
   kit.lathe(x,y,z,[[.05,.024],[.046,.051],[.036,.068],[.028,.073]],gun,.28,.91,sw);
   kit.post(x,y,z+.397,.038,.034,.006,16,brass,.31,.89,sw);
   kit.post(x,y,z+.402,.021,.021,.005,12,0x633516,.53,.25,sw);
   for(let j=0;j<3;j++)kit.post(x,y,z+.312+j*.015,.0735,.073,.0064,16,j===0?alloy:0x211917,.35,j===0?.91:.14,sw);
   kit.lathe(x,y,z,[[.079,-.016],[.083,.009],[.075,.022],[.056,.034],[.051,.02]],alloy,.33,.74,0,14);
   kit.washer(x,y,z+.025,.037,.07,16,gasket,.73,.08);
   for(const side of [-1,1]){
     screw(x,y+side*.151,z+.008,.0175);
     kit.box(x+side*.3,1,.714,.011,.978,.017,edge,.37,.82);
     kit.box(x,1+side*.486,.714,.609,.012,.017,edge,.37,.82);
     for(const a of [-1,1])screw(x+side*.266,1+.443*a,.724,.018);
   }
   // Collars behind the indicator lenses. Preserve every lit face.
   kit.lathe(x,1.36,.748,[[.073,-.036],[.077,-.024],[.076,.005],[.066,.013],[.055,.012],[.046,.006]],alloy,.35,.85,0,16);
 }
 for(let j=0;j<6;j++){
   kit.lathe(-.05+j*.56,1.72,.748,[[.084,-.028],[.086,-.01],[.076,.013],[.058,.019],[.048,.014]],edge,.41,.94,0,16);
 }
 const frame=(x,y,z,w,h,t,metal)=>{
   for(const a of [-1,1]) {
     kit.box(x+(w+t)*.5*a,y,z,t,h,.024,metal,.36,.85);
     kit.box(x,y+(h+t)*.5*a,z,w+2*t,t,.024,metal,.36,.85);
   }
 };
 // Recessed glass edges on the cream meters. Each moving brass pivot
 // shares the armature of its original black needle.
 for(let k=0;k<4;k++){
   const x=2.12+(k%2)*.9,y=2.82-Math.floor(k/2)*.7;
   frame(x,y+.02,.759,.667,.465,.0135,alloy);
   frame(x,y,.746,.776,.597,.009,gun);
   for(const a of [-1,1])for(const b of [-1,1])screw(x+.366*a,y+.267*b,.761,.011);
   kit.post(x,y-.17,.78,.022,.017,.014,12,brass,.29,.88,driver('m'+k));
   kit.washer(x,y-.17,.789,.009,.017,12,alloy,.36,.9,driver('m'+k));
 }
 frame(.55,2.50,.785,1.304,.903,.018,edge);
 frame(.55,2.50,.768,1.508,1.088,.012,gun);
 for(let j=0;j<3;j++){
   const x=.23+j*.56;
   kit.lathe(x,1.847,.72,[[.037,0],[.058,.007],[.061,.04],[.055,.052],[0,.054]],0x2d302a,.46,.16,0,16);
   kit.box(x,1.868,.776,.008,.053,.004,0xede0c0,.49,.1,(j-1)*.44);
 }
 // Cabinet seams and louvres. A long worn edge catches the lamps on
 // either side of the switchgear. The four toggles remain unmarked.
 for(const x of [-.636,3.93])kit.box(x,1.75,.671,.028,2.95,.024,gun,.47,.8);
 for(const y of [.435,3.156])kit.box(1.65,y,.667,4.535,.022,.023,edge,.36,.75);
 frame(3.55,1.,.726,.743,1.012,.019,gun);
 for(let i=0;i<10;i++)kit.box(3.55,.58+i*.09,.748,.637,.011,.01,edge,.49,.62);
 // Split flanges, braided leads and copper coolant lines. The service
 // plate and triangular warning sign sit proud of the cylinder.
 for(const x of [-3.75,-3.333333,-1.25]){
   kit.sleeve(x,1.4,1.2,1.119,.015,alloy);
 }
 for(const [x,z,r] of [[-3.4,.9,.13],[3.75,.3,.08],[3.45,.3,.05],[-.45,.3,.06]]){
   const y=x< -2?2.84:3.64;
   kit.sleeve(x,y,z,r*1.21,.127,gun,true);
   kit.sleeve(x,y+.047,z,r*1.29,.027,alloy,true);
   kit.sleeve(x,y-.047,z,r*1.29,.027,alloy,true);
 }
 for(const a of [0,.136]){
   kit.tube([[-2.83,2.32,1.86+a],[-2.53,2.74,1.51+a],[-1.8,2.79,1.36+a],[-1.1,2.91,1.27+a],[-.95,3.05,.86+a],[-.94,3.1,.43+a],[-.65,3.06,.42+a]],.026,20,8,a?gun:0xae612e);
 }
 for(const x of [-3.12,-2.86,-2.60,-2.34,-2.08,-1.82]) {
   for(const a of [-.30,.40])screw(x,1.4+Math.sin(a)*1.118,1.2+Math.cos(a)*1.116,.02);
 }
 return kit.finish();
}
