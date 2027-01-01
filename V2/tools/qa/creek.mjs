import assert from 'node:assert/strict';
import { buildHeadless } from '../regress/world.mjs';
const { ctx, THREE } = await buildHeadless();
const {
  creek,
  stacks: { rocks },
} = ctx;
const g = ctx.surface.getObjectByName('creek').geometry;
const { position: pos, aWake: wake, aDepth: depth } = g.attributes;
const cols = g.userData.columns;
const v = new THREE.Vector3(),
  a = new THREE.Vector3(),
  b = new THREE.Vector3(),
  c = new THREE.Vector3();
const center = (i) => v.fromBufferAttribute(pos, i + ((cols - 1) >> 1));
let wet = 0,
  dry = 0,
  stones = 0,
  negative = 0,
  cliff = 0,
  edge = 0,
  omitted = 0,
  max = 0;
const idx = g.index.array;
const failures = [];
for (let k = 0; k < idx.length; k += 3) {
  a.fromBufferAttribute(pos, idx[k]);
  b.fromBufferAttribute(pos, idx[k + 1]);
  c.fromBufferAttribute(pos, idx[k + 2]);
  const area = b.sub(a).cross(c.sub(a)).y;
  if (area <= 1e-6) {
    negative++;
    failures.push(['fold', idx[k], area]);
  }
}
for (let i = 0; i < pos.count; i += cols) {
  const pt = center(i);
  const ground = rocks.heightAt(pt.x, pt.z);
  if (ground !== null && pt.y > ground + 0.04) {
    const actual = creek.immersed(pt.x, ground, pt.z);
    assert.ok(Math.abs(actual - (pt.y - ground)) < 0.0005, 'Bed level ' + i + ': ' + actual);
    assert.equal(creek.immersed(pt.x, pt.y + 0.01, pt.z), 0);
    assert.equal(creek.immersed(pt.x, pt.y - 1.2, pt.z), 0);
    // Stand parallel to the row normal, with both feet over the water,
    // even on the very first row at the upstream end of the pool.
    const nx = pos.getX(i + cols - 1) - pos.getX(i),
      nz = pos.getZ(i + cols - 1) - pos.getZ(i);
    const yaw = Math.atan2(-nz, nx);
    const stride = pt.clone().setY(ground);
    if (i === 0) {
      stride.x -= 0.03 * Math.sin(yaw);
      stride.z -= 0.03 * Math.cos(yaw);
    }
    if (i === pos.count - cols) {
      stride.x += 0.03 * Math.sin(yaw);
      stride.z += 0.03 * Math.cos(yaw);
    }
    assert.equal(creek.step(stride, yaw, i % 2 === 1, 500 + 0.3 * wet), true, 'Step ' + i);
    wet++;
  }
  for (const j of [i, i + cols - 1]) {
    const p = a.fromBufferAttribute(pos, j);
    const h = rocks.heightAt(p.x, p.z);
    if (h !== null) {
      if (p.y - h > 0.012) {
        failures.push(['edge', i / cols, j - i, p.y - h]);
        edge++;
      } else {
        assert.equal(creek.immersed(p.x, h, p.z), 0, 'Dry ' + i);
        dry++;
      }
    } else cliff++;
    if (i >= cols) {
      const q = b.fromBufferAttribute(pos, j - cols);
      for (let k = 1; k < 5; k++) {
        const sample = c.copy(p).lerp(q, k * 0.2);
        const d = sample.y - (rocks.heightAt(sample.x, sample.z) ?? sample.y);
        if (d > 0.012) {
          omitted++;
          max = Math.max(max, d);
        }
      }
    }
  }
}
for (let i = 0; i < pos.count; i++) {
  if (wake.getZ(i) > 0.1) stones++;
  assert.ok(Math.abs(wake.getX(i)) <= 1 && wake.getY(i) >= 0 && wake.getY(i) <= 1);
}
const expiry = creek.expires.value;
assert.equal(creek.step(new THREE.Vector3(0, 2, 0), 0, true, 99), false);
assert.equal(creek.expires.value, expiry);
assert.equal(new Set(creek.hits.map((h) => h.z)).size, 4);
assert.ok(creek.drifts.every((d) => Math.abs(d.length() - 0.31) < 0.0001));
assert.ok([...depth.array].every(Number.isFinite));
const stats = { triangles: idx.length / 3, wet, dry, stones, negative, edge, cliff, omitted, max };
console.log('stream geometry and contact tests', stats, failures.slice(0, 21));
assert.ok(stones > 20 && wet > 110 && dry > 250);
assert.equal(negative, 0);
assert.equal(edge, 0);
assert.equal(omitted, 0);
console.log('PASS contacts, flow, banks and dry edges');

const {kick}=creek;
const {mesh}=kick;
const geom=mesh.geometry;
assert.equal(mesh.material.transparent,true);
assert.equal(mesh.material.forceSinglePass,true);
assert.equal(mesh.material.depthWrite,false);
assert.equal(geom.index.count/3,222);
const { hit,push,launch,position }=geom.attributes;
assert.equal(hit.count,2);
assert.equal(push.count,2);
assert.equal(launch.count,position.count);
const buf=[hit.array,push.array];
let samples=0;
const drift=new THREE.Vector2(.31,0);
const vel=new THREE.Vector3(72,0,0);
const r=geom.boundingSphere;
function step(t,x){
  creek.expires.value=t+.96;
  kick.impact(x,5,0,t,1.24,vel,drift);
  assert.ok(Math.abs(push.getX(0)-.92)<1e-6);
  assert.equal(hit.getX(0),x);
  assert.equal(mesh.visible,true);
  for(let i=0;i<geom.instanceCount;i++){
    const center = new THREE.Vector3().fromBufferAttribute(hit,i);
    const range = r.radius-r.center.distanceTo(center);
    const weight = push.getZ(i);
    const speed = Math.hypot(push.getX(i),push.getY(i));
    for(let j=0;j<launch.count;j++){
      const spray = position.getZ(j)!==0;
      const rise=launch.getX(j)*weight*(spray?1:1.13);
      for(let k=0;k<42;k++){
        const time=k*.01;
        const height=time*(rise-4.905*time);
        if(height<=0)continue;
        const reach=.154+time*(launch.getY(j)*(.6+.4*weight)+speed*(spray?1.37:.68));
        assert.ok(Math.hypot(reach,height+.011)+.04<=range);
        samples++;
      }
    }
  }
}
step(700,17);
assert.equal(geom.instanceCount,1);
step(700.23,19);
assert.equal(geom.instanceCount,2);
assert.equal(hit.getX(1),17);
step(700.46,21);
assert.equal(geom.instanceCount,2);
assert.equal(hit.getX(1),19);
const version = hit.version;
kick.update(700.66);
assert.equal(geom.instanceCount,1);
assert.equal(hit.version,version);
kick.update(700.89);
assert.equal(geom.instanceCount,0);
assert.equal(mesh.visible,false);
step(701,22);
assert.equal(geom.instanceCount,1);
step(1,37);
assert.equal(geom.instanceCount,1);
creek.expires.value=-1;
kick.update(1.09);
assert.equal(mesh.visible,false);
assert.equal(geom.instanceCount,0);
assert.equal(buf[0],hit.array);
assert.equal(buf[1],push.array);
assert.ok(samples>24000);
console.log('PASS current, spray extent, running cadence and prompt retirement',samples);
