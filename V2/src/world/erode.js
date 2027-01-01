// Differential erosion eats into the open wall. Move inward only,
// behind the solid surface the wind sees during a fall. The cap edge,
// authored mouth rims and access routes keep their exact frames. The
// sculpted curtain is also used to seat vegetation and basalt columns.
import * as T from 'three';
import { fbm2, noise2, smoothstep, clamp } from '../core/rng.js';

const tau=Math.PI*2;
export function erode(st) {
  if(!st.wallMaterial.userData.wall || st.r<24)return st;
  const g=st.group.getObjectByName('cliff').geometry;
  const {position,normal,color}=g.attributes;
  const {segs,wallP,wallRows,cx,cz,seed}=st;
  const W=segs+1;
  const view=Object.create(st);
  view.wallP=wallP.slice();
  const veinScale=1.61;
  const narrow=Math.round(tau*st.r/4.82);
  const trench=Math.round(tau*st.r/11);
  const base=new T.Vector3(),p=new T.Vector3(),q=new T.Vector3();
  const depth=new Float32Array(position.count);
  const stamp=new Uint8Array(position.count);
  const c=position.count;
  for(let j=0;j<segs;j++) {
    const angle=j*tau/segs;
    const x=Math.cos(angle), z=Math.sin(angle);
    const rim=position.getY(j);
    const side=st.fallAzimuth==null ? 100 :
      Math.abs(Math.atan2(Math.sin(angle-st.fallAzimuth),Math.cos(angle-st.fallAzimuth)))*st.r;
    const protect=Math.min(...[-2,0,2].map(o=>st.protectAt(angle+o/st.r,0).inward));
    // Only the water is here. Its three veils remain against the
    // original stone and the eroded shoulders are outside their path.
    const waterWard=side<18 ? smoothstep(4.9,10.9,side) : 0;
    const width=Math.max(waterWard,protect);
    if(width<.0001) continue;
    const broad=fbm2(3.82*x,3.82*z,3,seed+352);
    const cut=noise2(11*x,11*z,seed+294);
    const left=noise2(20*x,20*z,seed+62);
    const lip=2.2+cut*1.79+broad;
    const shoulder=12.5+6.5*cut+8.6*broad;
    const pocket=30+15*left-8*cut;
    const river=side<42;
    const drip=clamp(.54+.75*left+.56*cut,0,1);
    const ledge=(1.7+1.2*Math.sin(trench*angle-.51+cut));
    for(let row=1;row<wallRows;row++) {
      const i=row*W+j;
      p.fromBufferAttribute(position,i);
      const y=rim-p.y;
      const amount=width*smoothstep(.96,8.6,y)*(1-smoothstep(66,144,y));
      if(amount<=0)continue;
      const bx=angle*narrow+cut+y*.078+left*.4;
      const grain=.542+.31*Math.cos(bx)+.211*Math.sin(bx*2-.73);
      const under=smoothstep(lip,lip+1.9,y)*(1-smoothstep(shoulder,shoulder+4.3,y));
      const notch=smoothstep(pocket-4.8,pocket,y)*(1-smoothstep(pocket+3,pocket+8,y));
      const rib=(.31+grain*grain)*veinScale;
      const chip=fbm2(28*x + p.y*.065,28*z+p.y*.021,2,seed+538);
      const bank=clamp(.73+.97*broad+.8*cut,0,1.2);
      const offset=amount*Math.min(5.65,Math.max(.14,
        rib+under*(.39+bank*1.26+drip*1.38+ledge*.36)
        + notch*ledge*.78 + chip*1.48 + (river?.67:0)));
      depth[i]=offset;
      p.x-=x*offset;
      p.z-=z*offset;
      position.setXYZ(i,p.x,p.y,p.z);
      view.wallP[i*3]=position.getX(i)-cx;
      view.wallP[i*3+2]=position.getZ(i)-cz;
      const k=1-.33*smoothstep(1.05,3.92,offset);
      const warm=1+.23*chip-.13*left;
      color.setXYZ(i,color.getX(i)*k*warm,color.getY(i)*k,color.getZ(i)*k*(1-.11*chip));
      for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++) {
        const h=i+a*W+((j+b+segs)%segs-j);
        if(h>=W&&h<c)stamp[h]=1;
      }
    }
  }
  for(let row=1;row<wallRows;row++) {
    const a=row*W;
    if(!depth[a])continue;
    const b=a+segs;
    position.copyAt(b,position,a);
    color.copyAt(b,color,a);
    view.wallP[b*3]=view.wallP[a*3];
    view.wallP[b*3+2]=view.wallP[a*3+2];
  }
  // Only recompute normals touched by the cut. Re-weld the cylindrical
  // seam, keep the rounded rim and cave gradients on authored vertices.
  const temp=new T.BufferGeometry();
  temp.setIndex(g.index);
  temp.setAttribute('position',position);
  temp.computeVertexNormals();
  const n=temp.attributes.normal;
  for(let row=1;row<wallRows;row++)for(let j=0;j<segs;j++){
    const i=row*W+j;
    if(!stamp[i])continue;
    base.fromBufferAttribute(normal,i);
    p.fromBufferAttribute(n,i);
    if(!j)p.add(q.fromBufferAttribute(n,i+segs)).normalize();
    if(row===1)p.lerp(base,.52).normalize();
    normal.setXYZ(i,p.x,p.y,p.z);
    if(!j)normal.copyAt(i+segs,normal,i);
  }
  return view;
}
