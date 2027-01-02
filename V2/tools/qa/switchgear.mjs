// View the unchanged control layout in the actual generator bay.
// Include all four lever poses, lamp settling and current response.
// The isolated test intentionally needs no input or world assets.
import sharp from 'sharp';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {openBrowser} from './browser.mjs';

const root=process.env.GAME_URL||'http://127.0.0.1:5173/';
const out=process.env.OUT||'tools/qa/out/switchgear';
if(process.env.COVERAGE)assert.ok(process.env.COMPARE&&!process.env.ECO,'Coverage needs COMPARE and the full air pass');
const browser=await openBrowser();
try {
 await mkdir(out,{recursive:true});
 const page=await browser.newPage();
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{
  if(/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST|could not merge|no material/i.test(m.text())){
    errors.push(m.text().slice(0,2200));console.log(errors.at(-1));
  }
 });
 await page.goto(new URL('NOTICE.txt',root).href);
 const loaded=await page.evaluate(async ([w,h,eco,compare,coverage])=>{
   const T=await import('/node_modules/three/build/three.module.js');
   const {softwareDetected}=await import('/tools/qa/device/readings.js');
   const {sections}=await import('/src/render/passage.js');
   const {cullBatches}=await import('/src/render/blocks.js');
   const {loadCave,placeCave,LINES}=await import('/src/props/cave.js');
   const {scans}=await import('/src/render/scans.js');
   const {createPostFX}=await import('/src/render/postfx.js');
   const {DayClock}=await import('/src/core/time.js');
   const {updateAtmosphere,atmoState,atmo}=await import('/src/render/atmosphere.js');
   const {configureModelMaps}=await import('/src/render/modelMaps.js');
   const {loadEndProps}=await import('/src/props/pedestal.js');
   const {Rng}=await import('/src/core/rng.js');
   const seed=new Rng(13018);
   Math.random=seed.next;
   configureModelMaps(eco);
   const quality=async(key,asset)=>{
      const load=async (file,linear=true)=>{
        const t=await new T.TextureLoader().loadAsync(file);
        t.wrapS=t.wrapT=T.RepeatWrapping;
        if(!linear)t.colorSpace=T.SRGBColorSpace;
        t.anisotropy=4;
        return t;
      };
      const [map,normal,rough]=await Promise.all([
        load('/pbr/'+asset+'_Diffuse.jpg',false),load('/pbr/'+asset+'_nor_gl.jpg'),load('/pbr/'+asset+'_Rough.webp')
      ]);
      scans[key]={map,normal,rough};
   };
   const [asset,endPropsAsset]=await Promise.all([loadCave(),loadEndProps(),quality('plaster','grey_plaster'),quality('rock','rock_face_03'),quality('river','ganges_river_pebbles')]);
   const group=new T.Group(),scene=new T.Scene();
   scene.add(group);
   const origin=new T.Vector3(0,-2403,0);
   const camera=new T.PerspectiveCamera(68,w/h,.08,14000);
   const renderer=new T.WebGLRenderer({antialias:false,stencil:false,preserveDrawingBuffer:true});
   renderer.setSize(w,h,false);renderer.toneMapping=T.ACESFilmicToneMapping;
   renderer.info.autoReset=false;
   const clock=new DayClock(),fx=createPostFX(renderer,scene,camera);
   fx.setAA('fxaa');fx.fade=0;fx.economical=eco;fx.setSize(w,h);
   atmo.uPxH.value=h;
   atmo.uUnderground.value=1;
   const empty=()=>{};
   const ctx={endPropsAsset,camera,scene,fx,renderer,state:{},lightPool:{add:empty},interact:{add:obj=>obj},updaters:[]};
   const cave=placeCave(ctx,asset,{origin,group,collider:{addGeometry:empty}});
   const cull=cullBatches(scene,camera,null,null,null,cave.root);
   const gl=renderer.getContext();
   const air=fx.composer.passes.find(p=>p.uniforms?.uWells);
   if(!air?.lamps?.lamps.length||!cave.root.getObjectByName('flowstone'))
     throw Error('Missing cave detail. Check the scans and restart Vite after hot reloads.');
   // Capture actual opaque depth before the composer reuses its buffers.
   // No replacement materials: this preserves vertex shaders and alpha tests.
   let depth;
   if(coverage){
     const {ShaderPass}=await import('/node_modules/three/examples/jsm/postprocessing/ShaderPass.js');
     const target=new T.WebGLRenderTarget(w,h,{depthBuffer:false});
     const pack=new ShaderPass({
       uniforms:{surface:{value:null}},
       vertexShader:air.material.vertexShader,
       fragmentShader:`
         #include <packing>
         varying vec2 vUv;
         uniform sampler2D surface;
         void main(){gl_FragColor=packDepthToRGBA(texture2D(surface,vUv).r);}`
     });
     const render=air.render;
     let captured=false;
     air.render=(r,write,read,...rest)=>{
       if(!read.depthTexture)throw Error('Missing scene depth');
       pack.uniforms.surface.value=read.depthTexture;
       pack.render(r,target,read);
       captured=true;
       render(r,write,read,...rest);
     };
     depth=(subset=false)=>{
       if(!captured)throw Error('Depth pass did not run');
       captured=false;
       const pixels=new Uint8Array(w*h*4);
       renderer.readRenderTargetPixels(target,0,0,w,h,pixels);
       // Only the bisection can select an entirely offscreen group.
       if(!subset&&!pixels.some(v=>v>0&&v<255))throw Error('Empty cave depth');
       return pixels;
     };
   }
   // On a mismatch, ask the original material which indexed triangle
   // wrote the suspect depth in the uncropped scene. Keep the full
   // projection and pixel grid so clipping at an edge stays identical.
   function isolateDepth(i, full) {
     const direct=renderer.renderBufferDirect;
     let target, geometry, start, count;
     renderer.renderBufferDirect=function(cam,s,g,m,o,...rest) {
       if(cam!==camera)return direct.call(this,cam,s,g,m,o,...rest);
       if(o!==target||!g.index)return;
       geometry=g;
       const saved={...g.drawRange};
       try {
         g.setDrawRange(start,count);
         return direct.call(this,cam,s,g,m,o,...rest);
       } finally {g.setDrawRange(saved.start,saved.count);}
     };
     function matches(first,n) {
       start=3*first;count=3*n;
       fx.render(0);
       const sample=depth(true);
       return full.subarray(i,i+4).every((v,k)=>v===sample[i+k]);
     }
     try {
       for(const mesh of cave.root.children) {
         if(!mesh.isMesh||!mesh.visible)continue;
         target=mesh;geometry=null;
         if(!matches(0,Infinity)||!geometry)continue;
         let lo=0,hi=geometry.index.count/3;
         while(hi-lo>1) {
           const mid=Math.floor((hi+lo)/2);
           if(matches(lo,mid-lo))hi=mid;
           else lo=mid;
         }
         if(!matches(lo,1))continue;
         const points=[0,1,2].map(k=>new T.Vector3()
           .fromBufferAttribute(geometry.attributes.position,geometry.index.getX(3*lo+k))
           .applyMatrix4(mesh.matrixWorld));
         return {
           name:mesh.name,triangle:lo,
           viewDepths:points.map(p=>-p.clone().applyMatrix4(camera.matrixWorldInverse).z),
           ndc:points.map(p=>p.project(camera).toArray()),
         };
       }
     } finally {renderer.renderBufferDirect=direct;}
     return null;
   }
   const az=95*Math.PI/180;
   const at=(x,y,z)=>origin.clone()
      .addScaledVector(new T.Vector3(Math.cos(az),0,Math.sin(az)),15-z)
      .add(new T.Vector3(-Math.sin(az)*x,y,Math.cos(az)*x));
   let t=0;
   window.gearShot=([x,y,z,a,b,c,fov,mask,dt])=>{
      const set=(x,y,z)=>fov<0?new T.Vector3(x,y,z).add(origin):at(x,y,z);
      camera.position.copy(set(x,y,z));
      camera.fov=Math.abs(fov);camera.updateProjectionMatrix();
      camera.lookAt(set(a,b,c));camera.updateMatrixWorld();
      clock.phase=.478;clock.update(0);
      updateAtmosphere(clock,t);
      renderer.toneMappingExposure=1.35;
      atmo.uFogDensity.value=.02;atmo.uFogLow.value=0;
      for(let i=0;i<4;i++) {
        if(ctx.state.switches[i]!==!!(mask&(1<<i)))cave.switches[i].onPress();
        if(ctx.power[LINES[i]]!==ctx.state.switches[i])throw Error('Wrong circuit');
      }
      for(let k=0;k<dt;k++){
        t+=1/60;
        for(const f of ctx.updaters)f(1/60);
      }
      let before=0,v0,full,num=0,peak=0,mad=0,diagnostic;
      const data=()=>{
        const a=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,a);
        return a;
      };
      if(compare){
        cull.tunnels=false;
        renderer.info.reset();fx.render(0);
        v0=data();before=renderer.info.render.triangles-(coverage?1:0);
        if(coverage)full=depth();
        cull.tunnels=true;
      }
      renderer.info.reset();fx.render(0);
      const calls=renderer.info.render.calls-(coverage?1:0),triangles=renderer.info.render.triangles-(coverage?1:0);
      const png=renderer.domElement.toDataURL().split(',')[1];
      if(compare){
         const v=data();
         for(let i=0;i<v.length;i++) {
            const d=Math.abs(v[i]-v0[i]);
            if(d>1)num++;
            peak=Math.max(peak,d);
            mad+=d;
         }
         mad/=w*h*3;
         if(coverage){
            const near=depth();
            const difference=(a,b)=>{
              let changed=0,peak=0;
              for(let i=0;i<a.length;i++)if(a[i]!==b[i]){
                changed++;
                peak=Math.max(peak,Math.abs(a[i]-b[i]));
              }
              return {changed,peak};
            };
            fx.render(0);
            const repeatCulled=difference(v,data());
            const repeatDepthCulled=difference(near,depth());
            cull.tunnels=false;
            fx.render(0);
            const repeatFull=difference(v0,data());
            const repeatDepthFull=difference(full,depth());
            const surface=difference(near,full);
            if(surface.changed){
              const i=near.findIndex((v,i)=>v!==full[i])&~3;
              const x=i/4%w,y=Math.floor(i/(4*w));
              const z=a=>{
                const d=(a[i]+(a[i+1]+(a[i+2]+a[i+3]/255)/256)/256)/256;
                return camera.near/(1-d*(1-camera.near/camera.far));
              };
              // Independently check the pixel centre against the original
              // triangles. WebGL framebuffers put the origin at bottom left.
              const ray=new T.Raycaster();
              ray.setFromCamera(new T.Vector2((x+.5)*2/w-1,(y+.5)*2/h-1),camera);
              const hit=ray.intersectObjects(cave.root.children.filter(o=>o.isMesh&&o.visible),false)[0];
              surface.first={x,y,culled:z(near),full:z(full),
                ray:hit&&{name:hit.object.name,triangle:hit.faceIndex,z:-hit.point.applyMatrix4(camera.matrixWorldInverse).z}};
              if(z(full)<z(near))surface.first.writer=isolateDepth(i,full);
            }
            cull.tunnels=true;
            diagnostic={surface,repeatCulled,repeatFull,repeatDepthCulled,repeatDepthFull};
         }
      }
      return {before,num,peak,mad,diagnostic,png,calls,triangles,
        load:cave.uniforms.uAmp.value,levels:cave.uniforms.uLine.value.toArray(),error:gl.getError()};
   };
   const bay=[];
   cave.root.traverse((o)=>{if(o.geometry)bay.push([o.name,o.geometry.index?.count/3||0])});
   const edges=sections(cave.root.getObjectByName('cave_rock').geometry).map(s=>s.cuts.map(g=>[(g.x0+g.x1)*.5,g.y0+1.81,g.depth]));
   return {width:w,height:h,softwareDetected:softwareDetected(gl),coverage,
     edges,batches:cull.meshes,bay,switches:cave.switches.map(({meshes:[m]})=>m.position.toArray()),delta:at(1,1.6,2.5).distanceTo(cave.center)};
 },[+(process.env.WIDTH||1104),+(process.env.HEIGHT||621),!!process.env.ECO,!!process.env.COMPARE,!!process.env.COVERAGE]);
 console.log({...loaded,edges:loaded.edges.map(e=>e.length)});assert.ok(loaded.delta<.001);
 const poses={
    panel:[.66,1.48,2.47,.77,1.23,.65,56,10,148],
    lit:[.72,1.59,4.17,.83,1.82,.76,56,11,155],
    wide:[-1.15,1.63,7.78,0,2.,1.1,53,8,25],
    levers:[.86,1.61,2.61,.94,1.17,.77,56,8,5],
    cold:[1.32,1.65,3.84,1.28,1.79,.6,59,0,140],
    switching:[.77,1.34,2.04,.71,.94,.74,52,5,6],
    live:[1.04,1.66,3.18,1.11,1.59,.61,61,15,140],
    meters:[2.27,1.68,2.06,2.56,2.48,.75,54,15,6],
    scope:[.4,1.62,2.08,.55,2.47,.71,45,9,140],
    breaker:[-.08,1.51,1.64,-.16,1.11,.71,51,10,55],
    motor:[-1.24,1.71,4.32,-2.57,1.60,1.37,53,14,45],
    end:[-4.32,1.59,3.45,-2.11,1.78,1.11,60,8,45],
    entrance:[1.15,1.63,12.81,0,2.1,.85,64,13,77],
    junction:[.72,1.62,12.18,1,1.92,23,68,15,75]
 };
 if(process.env.MASKS)for(let mask=0;mask<16;mask++)poses['state'+mask]=[.99,1.53,3.45,.95,1.42,.82,59,mask,150];
 const doorViews=[];
 const spoke=(name,angle,eye,look,power,framing=60)=>{
    const a=angle*Math.PI/180;
    const p=([x,y,z])=>[Math.cos(a)*z-x*Math.sin(a),y,Math.sin(a)*z+x*Math.cos(a)];
    poses[name]=[...p(eye),...p(look),-framing,power,38];
    doorViews.push(name);
 };
 spoke('door',-55,[0,1.63,5],[0,1.84,13],1,57);
 spoke('closed',-55,[0,1.63,5],[0,1.84,13],0,57);
 spoke('pair',0,[0,1.63,-3],[0,2.3,11],3,66);
 spoke('dark',0,[0,1.63,-3],[0,2.3,11],0,66);
 spoke('halls',-100,[-6,1.63,-4.4],[0,2.12,11],15,70);
 spoke('drip',190,[0,1.63,6],[0,1.99,14],15,69);
 spoke('intake',155,[3.7,1.63,10],[-.75,2.18,13.5],15,65);
 spoke('release',155,[-4.,1.63,11],[.39,1.62,13.5],15,65);
 spoke('inside',-55,[.4,1.63,11.8],[.4,1.61,20],15,71);
 spoke('throat',-55,[.15,1.63,15],[0,1.61,24],15,68);
 spoke('clamp',35,[-2.02,1.63,11.51],[-2.43,2.35,12.992],15,50);
 spoke('line',35,[1.08,1.63,11.13],[1.97,3.01,12.89],15,65);
 spoke('lamp',-140,[-1.5,1.63,10.4],[-.55,3.77,12.9],15,43);
 spoke('lip',-140,[.9,1.63,11.5],[.15,2.57,13.3],15,64);
 spoke('deck',-140,[0,1.63,4.6],[0,.16,7.45],15,61);
 spoke('vault',75,[0,1.63,-6.3],[.6,6.28,3.1],15,64);
 spoke('approach',35,[.16,1.63,16.65],[-.35,2.,4],15,69);
 spoke('across',-140,[0,1.63,12],[0,1.72,-13],15,64);
 spoke('shade',-90,[0,1.63,5.3],[0,2.16,12],8,66);
 if(process.env.SPOKES){
   for(const [i,angle] of [-55,35,155,-140].entries()){
      const points=loaded.edges[i];
      const count=Math.min(points.length-1,+(process.env.SPOKES)||10);
      for(let k=0;k<count;k++) {
         const j=Math.round(k*(points.length-4)/(count-1));
         const [x,y,z]=points[j];
         for(const dir of [-1,1]){
            const m=Math.min(points.length-1,Math.max(0,j+dir*4));
            const end=points[m];
            const goal=m===j?[0,1.6,5]:end;
            const pos=[x+.287*Math.sin(k*1.7),y,z];
            spoke('spoke'+i+'_'+k+(dir>0?'out':'in'),angle,pos,
              [goal[0]+Math.sin(k*1.43)*1.7,goal[1]+.71*Math.cos(k*1.83),goal[2]],15,71);
         }
      }
   }
 }
 const report={};
 let dark=0,light=255,readings=0;
 // The actual rendered lenses must follow the same circuit indices as
 // the four movers. Sample the cores of their calibrated front view.
 async function pilots(bytes,mask) {
    const {data,info:{width,height}}=await sharp(bytes).removeAlpha().raw().toBuffer({resolveWithObject:true});
    const scale=height/711;
    const r=Math.max(0,Math.round(4*scale));
    const y=Math.floor(366*scale);
    for(const [index,x0] of [354,539,725,911].entries()){
       const x=Math.floor(width/2+(x0-632)*scale);
       if(x-r<0||x+r>=width)continue;
       let v=0;
       for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++){
         const k=((y+j)*width+x+i)*3;
         v+=data[k]+data[k+1]+data[k+2];
       }
       v/=3*(2*r+1)**2;
       if(mask&(1<<index))light=Math.min(light,v);
       else dark=Math.max(dark,v);
       readings++;
    }
 }
 for(const name of (process.env.SHOTS?.split(',')||(process.env.DOORS?doorViews:process.env.SPOKES?doorViews.filter(k=>k.startsWith('spoke')):Object.keys(poses)))) {
   const pose=poses[name];
   const {png,...stats}=await page.evaluate(p=>window.gearShot(p),pose);
   assert.deepEqual(errors,[]);
   assert.equal(stats.error,0);
   if(pose.at(-1)>25)assert.deepEqual(stats.levels.map(Math.round),[0,1,2,3].map(k=>+(!!(pose[7]&(1<<k)))));
   if(pose.at(-1)>130)assert(Math.abs(stats.load-(1-.2*stats.levels.reduce((a,b)=>a+b)))<.0015);
   report[name]=stats;
   console.log(name,stats.calls,stats.triangles,stats.load,stats.before,stats.num,stats.peak,stats.mad);
   if(stats.diagnostic)console.log('Diagnosis',name,JSON.stringify(stats.diagnostic));
   const bytes=Buffer.from(png,'base64');
   if(/^state\d+$/.test(name))await pilots(bytes,pose[7]);
   await writeFile(out+'/'+name+'.png',bytes);
 }
 if(readings){
   console.log('Lamp levels',{dark,light,readings});
   assert(dark<83&&light>195);
   if(!process.env.SHOTS)assert.equal(readings,64);
 }
 await writeFile(out+'/stats.json',JSON.stringify({browser:browser.browserType().name(),version:browser.version(),loaded,report},null,2));
 if(process.env.COMPARE){
    const all=Object.values(report);
    const total=k=>all.reduce((s,v)=>s+v[k],0);
    console.log('Comparison',{views:all.length,full:total('before'),next:total('triangles'),differingChannels:total('num'),peak:Math.max(...all.map(v=>v.peak))});
    if(process.env.COVERAGE)for(const [name,v] of Object.entries(report)){
       for(const key of ['repeatCulled','repeatFull','repeatDepthCulled','repeatDepthFull','surface'])
         assert.equal(v.diagnostic[key].changed,0,name+' '+key);
    }
    assert.equal(total('num'),0);
 }
 console.log('PASS generator bay and breaker states');
} finally {await browser.close()}
