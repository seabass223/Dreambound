// Compare the polar horizon used for lighting with rays against the
// exact meshes. Test seam neighbours, holes, both tiers, and the full
// clearance tables at the cheeks of the waterfall.
import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';
import { MeshBVH } from 'three-mesh-bvh';
const {ctx,THREE:T,imp}=await buildHeadless();
const {scans}=await imp('render/scans.js');
const {dressRims}=await imp('world/rim.js');
const {reliefGrid,packRelief,span}=await imp('world/rockField.js');
scans.rock={};
scans.leaves=new T.Texture();
dressRims(ctx);
let assessed=0,sculpted=0,anchored=0,joined=0;
for (const st of Object.values(ctx.stacks)){
  const {position,normal,color}=st.group.getObjectByName('cliff').geometry.attributes;
  const width=st.segs+1;
  for(let i=0;i<position.count;i++){
    const row=Math.floor(i/width),j=i%width;
    const x=position.getX(i)-st.cx,y=position.getY(i),z=position.getZ(i)-st.cz;
    const oldX=st.wallP[i*3],oldZ=st.wallP[i*3+2];
    assessed++;
    assert(y===st.wallP[i*3+1]);
    // Physical fall clearance uses the original outer envelope.
    const dr=Math.hypot(oldX,oldZ)-Math.hypot(x,z);
    assert(dr>-.0001 && dr<=5.6501);
    if(dr>.001)sculpted++;
    const angle=2*Math.PI*j/st.segs;
    const a=angle-st.fallAzimuth;
    const spray=st.fallAzimuth!=null ? Math.abs(Math.atan2(Math.sin(a),Math.cos(a)))*st.r : Infinity;
    const blocked=st.protectAt(angle,0).inward===0 && (spray<=4.9 || spray>=18);
    const opening=st.openings.some(({j0,j1,r0,r1})=>row>=r0 && row<=r1 && (j-j0+st.segs)%st.segs <= (j1-j0+st.segs)%st.segs);
    if(row===0 || blocked || opening) {
       assert(x===oldX && z===oldZ,st.cfg.name+' at '+row+'/'+j);
       anchored++;
    }
    if(!j) {
       for(const attr of [position,normal,color])for(let k=0;k<3;k++)
          assert(Math.abs(attr.getComponent(i,k)-attr.getComponent(i+st.segs,k))<.00001,st.cfg.name+' seam row '+row+' at '+k);
       joined++;
    }
    assert(Number.isFinite(normal.getX(i)) && Number.isFinite(normal.getY(i)) &&Number.isFinite(normal.getZ(i)));
  }
}
console.log({assessed,sculpted,anchored,joined});
assert(sculpted>5000&&anchored>2000&&joined>110);

let total=0, texels=0, columns=0, off=0, sky=0, submerged=0, peak=0, minClearance=Infinity;
const mat=new T.Matrix4(),p=new T.Vector3(),ray=new T.Ray();
for(const e of ctx.lod.terrain.filter(item=>item.rim)) {
  const {owner:st,full,proxy,mesh}=e;
  const start=process.threadCpuUsage();
  const grid=reliefGrid(st,mesh);
  const {top,W,H,floor,scale,result}=packRelief(grid,st);
  const elapsed=process.threadCpuUsage(start);
  texels+=W*H;
  columns+=mesh.count;
  assert.ok(result.length===2*W*H);
  const cliff=st.group.getObjectByName('cliff');
  const positions=[],indices=[];
  let crown=Infinity, clearance=Infinity;
  const add=(g,instanced)=>{
    const a=g.attributes.position,off=positions.length/3;
    for(let i=0;i<a.count;i++){
      p.fromBufferAttribute(a,i);
      if(instanced) {
        p.applyMatrix4(mat);
        crown=Math.min(crown,st.top-p.y);
        const dx=p.x-st.cx,dz=p.z-st.cz;
        const t=Math.atan2(dz,dx);
        const reach=st.buttressAt(t,p.y);
        assert(reach>=Math.hypot(dx,dz)-.0002);
        if(st.fallAzimuth!=null){
          const lat=Math.abs(-Math.sin(st.fallAzimuth)*dx+Math.cos(st.fallAzimuth)*dz);
          const front= Math.cos(st.fallAzimuth)*dx+Math.sin(st.fallAzimuth)*dz;
          const depth=st.top-p.y;
          if(depth<130 && front>st.r-4.3 && lat<22){
            const margin=lat-(depth<47?3.45:5.1);
            minClearance=Math.min(minClearance,margin);
            clearance=Math.min(clearance,margin);
          }
        }
      }
      positions.push(p.x,p.y,p.z);
    }
    for(const i of g.index.array)indices.push(i+off);
  };
  add(cliff.geometry,false);
  for(let i=0;i<mesh.count;i++){
    mesh.getMatrixAt(i,mat);
    add(full,true);
    const a=proxy.attributes.position;
    for(let j=0;j<a.count;j++) {
      p.fromBufferAttribute(a,j).applyMatrix4(mat);
      const dx=p.x-st.cx,dz=p.z-st.cz;
      assert(st.buttressAt(Math.atan2(dz,dx),p.y)>=Math.hypot(dx,dz)-.0002);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setIndex(indices);
  const bvh=new MeshBVH(g);
  let seam=0,measured=0,misses=0,totalErr=0,localSky=0,localSub=0;
  const errs=[];
  for(let i=0;i<9500;i++){
    const x=i<4*H ? [0,W-1,1,W-2][i%4] : (i*293+31)%W;
    const y=i<4*H ? Math.floor(i/4):Math.floor((i*.61803398875%1)*H);
    const theta=(x+.5)*2*Math.PI/W, eye=top-(y+.5)*span/H;
    const k=y*W+x;
    const a=result[2*k+1]/255;
    if(grid.hit[k]<0) continue;
    const encoded=floor+scale*result[2*k]/255;
    assert(Math.abs(encoded-grid.hit[k])<=.51*scale/255);
    if(a>.93)localSky++;
    if(a<.70)localSub++;
    const d=st.r+85,c=Math.cos(theta),s=Math.sin(theta);
    ray.origin.set(st.cx+d*c,eye,st.cz+d*s);
    ray.direction.set(-c,0,-s);
    const h=bvh.raycastFirst(ray,T.DoubleSide,0,d);
    if(!h){misses++;continue;}
    const error=Math.abs(d-h.distance-encoded);
    errs.push(error);
    if(i<4*H&&error>.8)seam++;
    if(error>.8)off++;
    measured++;
    totalErr+=Math.min(3,error);
    peak=Math.max(peak,error);
  }
  errs.sort((a,b)=>a-b);
  assert.equal(misses,0);
  assert.equal(seam,0);
  assert(errs.at(-1)<scale/510+.001);
  total+=measured;
  sky+=localSky;
  submerged+=localSub;
  const stats={crown,clearance,measured,seam,misses,avg:totalErr/measured,p95:errs[Math.floor(.95*errs.length)],p99:errs[Math.floor(.99*errs.length)],peak:errs.at(-1),sky:localSky,crevices:localSub,buildMs:(elapsed.user+elapsed.system)/1000};
  console.log(st.cfg.name,{W,H,scale,full:full.index.count/3,far:proxy.index.count/3},stats);
}
console.log({total,texels,columns,off,sky,submerged,peak,minClearance});
assert(total>42000 && texels<980000 && off===0 && minClearance>.15 && peak<.075);
assert(sky>.16*total && submerged>.033*total);
console.log('PASS cliff lighting, seam, camera and spray clearance');
