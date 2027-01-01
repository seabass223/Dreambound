// Exercise every switch pose against the switch's original interaction
// volume. Check articulated clearance against the indicator lenses and
// verify the motion of the separate moving bosses on the glass meters.
import assert from 'node:assert/strict';
import * as T from 'three';
import {readFile} from 'node:fs/promises';
import {MeshBVH} from 'three-mesh-bvh';
import {GLTFLoader} from '../../src/render/gltf.js';
import {stampPanel, generatorBasis,seatKnobs} from '../../src/props/switchgear.js';
import {collectParts, createRig,updateRig} from '../../src/render/rig.js';
const bytes=await readFile('public/models/cave.glb');
const {scene}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
scene.updateMatrixWorld();
const rig=createRig();
const {parts,nodes}=collectParts(scene,rig,'cave');
const local=generatorBasis.clone().invert();
const geo=name=>{
 const o=scene.getObjectByName('cave_'+name);
 return o.geometry.clone().applyMatrix4(o.matrixWorld);
};
const switches=Array.from({length:4},(_,k)=>nodes['SWITCH_'+k].getWorldPosition(new T.Vector3()).applyMatrix4(local));
for(let i=0;i<4;i++)assert(switches[i].distanceTo(new T.Vector3(-.25+i*.8,.95,.91))<.000005);
const plain=geo('plain');
const moved=seatKnobs(plain);
assert.equal(moved,216);
const kit=stampPanel(parts,geo('metal'));
const {position:p,normal:n,aPart:joint,aLmUv:lm,color}=kit.attributes;
assert.equal(color.array.constructor,Uint16Array);
for(const a of Object.values(kit.attributes)) {
 assert.equal(a.count,p.count);
 assert(a.array.every(Number.isFinite));
}
const triangles=kit.index.count/3;
assert(triangles<10800);
const a=new T.Vector3(),b=a.clone(),c=a.clone(),q=a.clone(),v=a.clone();
let degenerate=0;
const fixed=[];
for(let j=0;j<kit.index.count;j+=3) {
 const i=kit.index.getX(j), k=kit.index.getX(j+1), l=kit.index.getX(j+2);
 assert(i<p.count && k<p.count && l<p.count);
 assert(joint.getX(i)===joint.getX(k) && joint.getX(k)===joint.getX(l));
 a.fromBufferAttribute(p,i);
 b.fromBufferAttribute(p,k).sub(a);
 c.fromBufferAttribute(p,l).sub(a);
 b.cross(c);
 if(b.length()<.0000000005)degenerate++;
 if(!joint.getX(i))fixed.push(i,k,l);
}
const probes=[];
for(let i=0;i<p.count;i++){
 assert(lm.getX(i)<0 && lm.getX(i)>-1 && lm.getY(i)>=0 && lm.getY(i)<=1);
 const id=joint.getX(i);
 assert(Math.abs(a.fromBufferAttribute(n,i).length()-1)<.0001);
 if(!id)continue;
 const part=parts[id];
 const k=Number(part.driver.at(-1));
 const sw=part.driver.startsWith('sw');
 assert(sw || part.driver.startsWith('m'));
 b.copy(part.pivot).applyMatrix4(local);
 c.set(sw?-.25+.8*k:2.12+.9*(k%2),sw?.92:2.65-.7*(k>>1),sw?.79:.767);
 assert(b.distanceTo(c)<.000005);
 probes.push({id,k,sw,p:a.fromBufferAttribute(p,i).clone()});
}
let least=1,clear=0,rays=0,minClear=1,motion=0;
for(let t=-30;t<=30;t++) {
 for(let j=1;j<parts.length;j++) rig.uRigP.value[j].w=t/30*(parts[j].driver.startsWith('m')?.8:.6);
 updateRig(rig);
 for(const {id,k,sw,p} of probes){
    a.copy(p).applyMatrix4(rig.transforms[id]).applyMatrix4(local);
    if(sw) {
      b.copy(a).sub(switches[k]);
      const slack=Math.min(.25-Math.abs(b.x),.375-Math.abs(b.y),.30-Math.abs(b.z));
      least=Math.min(least,slack);
      assert(slack>0);
      const separation=a.distanceTo(c.set(switches[k].x,1.36,.75))-.04;
      minClear=Math.min(minClear,separation);
      assert(separation>.21);
    } else {
      const d=Math.hypot(a.x-2.12-.9*(k%2),a.y-2.65+.7*(k>>1));
      assert(d<.0221 && a.z>.771 && a.z<.80);
    }
    motion++;
 }
}
// From normal playing angles, the knobs and trim must leave a clear
// line of sight to the illuminated centre of all ten indicator lenses.
const plates=kit.clone().setIndex(fixed);
const bvhs=[plates,plain].map(g=>new MeshBVH(g,{indirect:true}));
const ray=new T.Ray();
for(let j=0;j<10;j++) {
 const bulb=j<4 ? [-.25+.8*j,1.36,.788] : [-.05+.56*(j-4),1.72,.788];
 for(let i=0;i<16;i++){
    const f=i*Math.PI/8;
    ray.origin.set(bulb[0]+.014*Math.cos(f),bulb[1]+.014*Math.sin(f),bulb[2]).applyMatrix4(generatorBasis);
    for(let x=-3;x<=3;x++)for(let y=-1;y<=2;y++){
       ray.direction.set(.22*x,.19*y,1).transformDirection(generatorBasis);
       if(bvhs.every(b=>!b.raycastFirst(ray,T.DoubleSide,0,.38)))clear++;
       rays++;
    }
 }
}
console.log({triangles,degenerate,motion,least,minClear,moved,clear,rays});
assert.equal(clear,rays);
assert(motion>100000);
assert.equal(degenerate,0);
console.log('PASS switch and meter fit, status strip visibility');
