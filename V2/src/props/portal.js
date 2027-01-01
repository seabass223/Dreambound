// Dimensions and bearings from tools/blender/cave_design.py. The local
// X axis runs across the door, +Z looks into the generator hall. The
// iron collars sit on top of the authored steel and concrete portal.
import {Matrix4} from 'three';
import {press} from './switchgear.js';

export const bearings=[-55,35,155,-140];
export const rad=1.15;
export function portalBasis(i){
  const a=bearings[i]*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  return new Matrix4().set(-s,0,-c,13*c,0,1,0,0,c,0,-s,13*s,0,0,0,1);
}
export function portalRibs(standard,i){
  const kit=press(standard,portalBasis(i));
  const iron=0x454e50, steel=0x7d8986, bronze=0xb68b51, soot=0x202422;
  const a=-Math.asin(1.15/2.41), travel=Math.PI-2*a;
  // A rolled inner lip and an outer flat frame the bearing surface.
  // Segment boundaries and paired tabs are at the casting joints.
  const arc=(r,z,width,depth,count,col,factor)=>{
    for(let j=0;j<count;j++){
       const d=travel/count, ang=a+d*(j+.5);
       const length=r*2*Math.tan(d*.5)*factor;
       kit.box(r*Math.cos(ang),rad+r*Math.sin(ang),z,width,length,depth,col,.495,.785,ang);
    }
  };
  arc(2.303,.145,.039,.025,40,steel,1.011);
  arc(2.52,.145,.036,.037,40,iron,1.012);
  arc(2.423,.14,.014,.013,40,bronze,.968);
  const bolt=(x,y,z,r,col)=>{
     kit.post(x,y,z,r,r*.935,.028,6,col,.39,.86);
  };
  for(let j=0;j<17;j++){
    // The feed line crosses the flange on the right, at 36 degrees.
    const theta=a+(j+.5)*travel/17, r=2.408;
    const x=r*Math.cos(theta),y=rad+r*Math.sin(theta);
    if(x>1.3 && y>2.10 && y<3.04)continue;
    if(j%2===0){
      kit.box(x,y,.153,.268,.117,.044,iron,.435,.81,theta);
      kit.box(x,y,.173,.258,.066,.014,steel,.45,.69,theta);
    }
    bolt(x,y,j%2 ? .154:.184,.041,j%2?steel:bronze);
  }
  // Anchor the hoop; a pair of web plates and shoes carry the load.
  for(const side of [-1,1]){
    const x=side*2.892;
    kit.box(x,1.621,.040,.23,3.21,.092,iron,.51,.82);
    kit.box(x,1.621,.096,.152,3.21,.026,steel,.42,.79);
    kit.box(x,1.616,.114,.037,3.17,.012,soot,.61,.37);
    kit.box(x,.189,.075,.67,.38,.17,iron,.48,.85);
    kit.box(x,.366,.138,.73,.064,.125,steel,.46,.85);
    for(const j of [-1,1])bolt(x+.234*j,.188,.173,.047,steel);
    for(const h of [.84,2.34,3.165]){
       kit.box(x,h,.094,.312,.168,.097,iron,.4,.83);
       bolt(x,h,.153,.043,bronze);
    }
    kit.box(x-.43*side,3.475,.052,.157,1.217,.086,steel,.54,.76,side*.973);
    kit.box(x-.43*side,3.475,.091,.068,1.191,.032,iron,.46,.78,side*.973);
    for (const y of [3.756,4.047])kit.box(.682*side,y,.047,1.321,.025,.032,iron,.51,.71);
    kit.box(1.324*side,3.90,.05,.072,.323,.071,iron,.42,.85);
    bolt(1.325*side,3.9,.092,.029,steel);
  }
  // Service line and the two cleats fixing it to the wall. A smaller
  // return line feeds the socket of the existing overhead work light.
  kit.box(2.05,3.385,.122,.411,.517,.226,iron,.43,.78);
  kit.box(2.05,3.385,.24,.357,.464,.027,steel,.47,.84);
  kit.box(2.05,3.385,.256,.29,.351,.019,soot,.49,.39);
  for(let j=0;j<5;j++)kit.box(2.05,3.255+.065*j,.27,.215,.021,.027,iron,.39,.73);
  for(const h of [3.106,3.672,4.278,4.503]){
     kit.sleeve(2.05,h,.1,.078,.086,bronze,true);
     kit.box(2.05,h,.05,.252,.051,.082,steel,.47,.87);
  }
  kit.tube([[1.921,3.535,.158],[1.682,3.704,.139],[1.497,4.263,.091],[1.23,4.389,.08],
   [.394,4.416,.072],[-.62,4.349,.111],[-.9,4.411,.141]],.022,22,6,0xa66b48);
  for(const [x,h] of [[.85,4.401],[-.45,4.357]]){
    kit.box(x,h,.059,.083,.118,.118,iron,.52,.76);
    kit.box(x,h,.11,.026,.117,.041,steel,.43,.79);
  }
  return kit.finish();
}
