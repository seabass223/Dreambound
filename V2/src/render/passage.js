// Recover a conservative series of cross sections from the authored
// rock. Intersect every triangle spanning a gate, including flare,
// ledge, gravel and ceiling. All dimensions are in the hub frame.
// A ray to the next stretch of tunnel must cross each previous gate.
// Cumulative slope intervals let us stop at the first blind bend.
import {Box3,Vector3} from 'three';
import {bearings} from '../props/portal.js';

const start=16.5, step=1.25;
const margin=.22;
const frames=bearings.map(a=>({x:Math.cos(a*Math.PI/180),z:Math.sin(a*Math.PI/180)}));
function along(p,b){return p.x*b.x+p.z*b.z}
function across(p,b){return p.z*b.x-p.x*b.z}
function branch(p){
 const length=p.x*p.x+p.z*p.z;
 for(let i=0;i<frames.length;i++){
   const d=along(p,frames[i]);
   if(d>0 && d*d>.73*length)return i;
 }
 return -1;
}
export function sections(geometry) {
 const index=geometry.index.array, p=geometry.attributes.position;
 const point=new Vector3();
 const gates=frames.map(axis=>({axis,cuts:[],left:[],right:[]}));
 const xyz=Array.from({length:3},()=>new Vector3());
 for(let n=0;n<index.length;n+=3){
   point.set(0,0,0);
   for(let j=0;j<3;j++)point.add(xyz[j].fromBufferAttribute(p,index[n+j]));
   const i=branch(point.multiplyScalar(1/3));
   if(i<0)continue;
   const {axis,cuts}=gates[i];
   for(let j=0;j<3;j++){
      const a=xyz[j],b=xyz[(j+1)%3];
      const head=along(a,axis),tail=along(b,axis);
      const lo=Math.max(0,Math.ceil((Math.min(head,tail)-start)/step));
      const hi=Math.floor((Math.max(head,tail)-start)/step);
      for(let k=lo;k<=hi;k++){
         const depth=start+k*step;
         const g=cuts[k]??={x0:Infinity,x1:-Infinity,y0:Infinity,y1:-Infinity,depth};
         if(head===tail)continue;
         const t=(depth-head)/(tail-head);
         const u=across(a,axis)*(1-t)+across(b,axis)*t;
         const y=a.y*(1-t)+b.y*t;
         g.x0=Math.min(g.x0,u-margin);g.x1=Math.max(g.x1,u+margin);
         g.y0=Math.min(g.y0,y-margin);g.y1=Math.max(g.y1,y+margin);
      }
   }
 }
 for(const g of gates){
    let n=0;
    for(const m of g.cuts){
       if(!m || m.x1-m.x0<2.5 || m.y1-m.y0<2.2)break;
       n++;
       g.left.push({});g.right.push({});
    }
    g.cuts.length=n;
 }
 return gates;
}

function scan(g,series,sign){
 let minX=-Infinity,maxX=Infinity,minY=-Infinity,maxY=Infinity;
 for(let j=0;j<series.length;j++){
    const k=sign===1?j:series.length-1-j;
    const gate=g.cuts[k],d=(gate.depth-g.head)*sign;
    const cell=series[k];
    if(d<=.48){cell.active=false;continue;}
    minX=Math.max(minX,(gate.x0-g.side)/d);
    maxX=Math.min(maxX,(gate.x1-g.side)/d);
    minY=Math.max(minY,(gate.y0-g.y)/d);
    maxY=Math.min(maxY,(gate.y1-g.y)/d);
    cell.minX=minX;cell.maxX=maxX;
    cell.minY=minY;cell.maxY=maxY;
    cell.active=true;
    cell.blocked=(minX>maxX || minY>maxY);
 }
}

// Does any part of a box lie within the accumulated sight cone?
// Transform axis-aligned extents into the local right/forward axes.
function crosses(cell,near,far,x,dx,y,dy) {
 if(!cell?.active)return true;
 if(cell.blocked)return false;
 return x+dx>=cell.minX*(cell.minX<0?far:near) && x-dx<=cell.maxX*(cell.maxX>0?far:near)
     && y+dy>=cell.minY*(cell.minY<0?far:near) && y-dy<=cell.maxY*(cell.maxY>0?far:near);
}

export function passage(geometry){
 const spokes=sections(geometry);
 const eye=new Vector3(Infinity,0,0), local=new Vector3(),centre=new Vector3(),moving=new Box3();
 let home,known=false;
 const keep=(bounds,pose)=>{
     if(!known)return true;
     const box=pose?moving.copy(bounds).applyMatrix4(pose):bounds;
     box.getCenter(centre);
     const ex=box.max.x-centre.x, ey=box.max.y-centre.y,ez=box.max.z-centre.z;
     if(home){
        const a=home.axis;
        const r=Math.abs(a.x)*ex+Math.abs(a.z)*ez;
        const d=along(centre,a);
        const k=Math.max(0,Math.ceil((d+r-start)/step));
        if(k<home.left.length&&home.left[k].active) {
            const u=across(centre,a)-home.side, rad=Math.abs(a.x)*ez+Math.abs(a.z)*ex;
            const t=home.head-d;
            if(!crosses(home.left[k],t-r,t+r,u,rad,centre.y-eye.y,ey))return false;
        }
     }
     const i=branch(centre);
     if(i<0)return true;
     const b=spokes[i];
     const a=b.axis,r=Math.abs(a.x)*ex+Math.abs(a.z)*ez;
     const d=along(centre,a);
     const k=Math.min(b.right.length-1,Math.floor((d-r-start)/step));
     if(k<0||!b.right[k].active)return true;
     // A box spanning the hub and two arms has no unique gate.
     const u=across(centre,a), rad=Math.abs(a.x)*ez+Math.abs(a.z)*ex;
     if(Math.abs(u)+rad>(d-r)*.605)return true;
     const t=d-b.head;
     return crosses(b.right[k],t-r,t+r,u-b.side,rad,centre.y-eye.y,ey);
 };
 return {
    spokes,keep,
    update(camera,world){
       local.setFromMatrixPosition(camera.matrixWorld);
       local.x-=world.elements[12];local.y-=world.elements[13];local.z-=world.elements[14];
       if(eye.equals(local))return keep;
       eye.copy(local);
       const k=branch(eye);
       home=k>=0&&along(eye,frames[k])>start?spokes[k]:null;
       known=eye.y>=-3.5&&eye.y<=8.7&&Math.hypot(eye.x,eye.z)<105;
       if(!known)return keep;
       for(const s of spokes){
           s.head=along(eye,s.axis);s.side=across(eye,s.axis);s.y=eye.y;
           if(s===home)scan(s,s.left,-1);
           scan(s,s.right,1);
       }
       return keep;
    }
 };
}
