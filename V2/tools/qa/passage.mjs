// Query the real rock and shoulders around every station, inside each
// winding run and throughout the hub. The nearest wall, floor or ceiling
// along any of these rays must pass the sight test, as must the segment
// leading up to the surface. Check translation into the tunnel frame too.
import assert from 'node:assert/strict';
import * as T from 'three';
import {readFile} from 'node:fs/promises';
import {MeshBVH} from 'three-mesh-bvh';
import {GLTFLoader} from '../../src/render/gltf.js';
import {passage} from '../../src/render/passage.js';
import {portalRibs,portalBasis,rad} from '../../src/props/portal.js';
const bytes=await readFile('public/models/cave.glb');
const {scene}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
scene.updateMatrixWorld();
const geo=name=>{
 const o=scene.getObjectByName('cave_'+name);
 return o.geometry.clone().applyMatrix4(o.matrixWorld);
};
const rock=geo('rock'),metal=geo('metal');
const test=passage(rock),{spokes}=test;
const bvhs=[rock,geo('plain'),geo('paint'),metal].map(m=>new MeshBVH(m));

const origin=new T.Vector3(11.41,-2403,7.3);
const world=new T.Matrix4().makeTranslation(origin);
const camera=new T.PerspectiveCamera();
const p=new T.Vector3(),size=new T.Vector3(.002,.002,.002),bounds=new T.Box3(),tiny=new T.Box3().setFromCenterAndSize(new T.Vector3(),size),pose=new T.Matrix4();
const ray=new T.Ray();
let closest=Infinity,triangles=0;
const pos=(axis,x,y,z)=>new T.Vector3(z*axis.x-x*axis.z,y,z*axis.z+x*axis.x);
const eyes=[],targets=[];
for(const [i,path] of spokes.entries()){
 const frame=portalBasis(i).invert();
 const rib=portalRibs(metal,i).applyMatrix4(frame);
 triangles+=rib.index.count/3;
 const {position:v,normal:n,aPart:id}=rib.attributes;
 for(let k=0;k<v.count;k++){
    p.fromBufferAttribute(v,k);
    closest=Math.min(closest,Math.hypot(p.x,p.y-rad));
    assert(Math.abs(new T.Vector3().fromBufferAttribute(n,k).length()-1)<.0001);
    assert.equal(id.getX(k),0);
 }
 const axis=path.axis;
 for(const g of path.cuts){
   const x=(g.x0+g.x1)/2;
   const y=g.y0+1.84;
   for(const sign of [0,-1,1])eyes.push(pos(axis,x+sign*.724,y+sign*.26,g.depth));
   targets.push(pos(axis,x,y,g.depth));
 }
 for(const dist of [8.1,12.75,14,15.9])for(const s of [-1.18,0,1.18]){
   const pt=pos(axis,s,1.62,dist);
   eyes.push(pt);
   targets.push(pt);
 }
 const plate=scene.getObjectByName('STATION_'+['tower','mountain','rocks','dome'][i]);
 // Portal surrounds are part of the plain mesh. The lift itself is
 // placed separately. Close the opening with its actual front plate.
 const endframe=new T.Matrix4().makeRotationY(plate.userData.rotY);
 endframe.setPosition(plate.getWorldPosition(new T.Vector3()));
 const plateGeometry=new T.BoxGeometry(3.7,3.3,.10).translate(0,1.65,0).applyMatrix4(endframe);
 bvhs.push(new MeshBVH(plateGeometry));
 for(const depth of [.32,1,2,3,4.25,6]) for(const offset of [-.61,0,.61]){
    eyes.push(new T.Vector3(offset,1.63,depth).applyMatrix4(endframe));
 }
}
console.log({cuts:spokes.map(s=>s.cuts.length),triangles,closest,eyes:eyes.length});
assert(closest>2.25);
assert.deepEqual(spokes.map(q=>q.cuts.length),[51,56,61,50]);
for(let ring=0;ring<4;ring++)for(let i=0;i<(ring?12*(ring+1):1);i++){
  const f=i*Math.PI/(6*(ring+1));
  eyes.push(new T.Vector3(4*ring*Math.cos(f),1.665+.29*Math.sin(5*f),4*ring*Math.sin(f)));
}
let visible=0,far=0,miss=0,faults=0,blocked=0,moving=0,empty=0;
const examine=(keep,i,eye)=>{
 let hit=null;
 for(const bvh of bvhs){
   const found=bvh.raycastFirst(ray,T.FrontSide,.002,hit?.distance??90);
   if(found)hit=found;
 }
 if(!hit){empty++;return}
 if(hit.distance>8)far++;
 visible++;
 ray.at(Math.max(0,hit.distance-.002),p);
 if(!keep(bounds.setFromCenterAndSize(p,size))){
    if(faults<12)console.error('false negative',i,eye.toArray(),hit.distance,hit.point.toArray());
    faults++;
 }
 if((i&15)===0){
   ray.at(hit.distance*.68,p);
   moving++;
   if(!keep(tiny,pose.makeTranslation(p)))miss++;
 }
};
// Far outside the hub, camera-relative gates are disabled. This also
// handles a camera teleported during a closed ride or saved transition.
camera.position.copy(origin).addScalar(170);
camera.updateMatrixWorld();
assert(test.update(camera,world)(tiny));
let index=0;
for(const eye of eyes){
 camera.position.copy(eye).add(origin);
 camera.updateMatrixWorld();
 const keep=test.update(camera,world);
 ray.origin.copy(eye);
 for(let k=0;k<640;k++){
    const t=2.39996322972865*(index+1),y=(k+.5)/320-1,r=Math.sqrt(1-y*y);
    ray.direction.set(r*Math.cos(t),y,r*Math.sin(t));
    examine(keep,index++,eye);
 }
 for(const point of targets){
    if(point.distanceToSquared(eye)<.04)continue;
    ray.direction.subVectors(point,eye).normalize();
    if(!keep(bounds.setFromCenterAndSize(point,size)))blocked++;
    examine(keep,index++,eye);
 }
}
console.log({eyes:eyes.length,index,visible,far,empty,faults,moving,miss,blocked});
assert.equal(faults,0);
assert.equal(miss,0);
assert(visible>760000&&far>91000&&blocked>170000);
console.log('PASS portal clearance and first visible rock');
