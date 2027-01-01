// Drive both throws of the original underground switch through the real
// positional mixer. The return should be quieter than a line going live.
// A missing or truncated recording must leave both procedural cues intact.
import assert from 'node:assert/strict';
import {openBrowser} from './browser.mjs';
const browser=await openBrowser();
try {
 const page=await browser.newPage();
 await page.goto(new URL('NOTICE.txt',process.env.GAME_URL||'http://localhost:5173/').href,{timeout:180000});
 for(const hz of [44100,48000]){
   const data=await page.evaluate(async hz=>{
    const {AudioEngine}=await import('/src/audio/engine.js');
    const {FieldSound}=await import('/src/audio/field.js');
    let seed=279;
    Math.random=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
    const count=24, step=Math.round(hz*.875);
    const e=new AudioEngine(),ac=(e.ctx=new OfflineAudioContext(2,step*(count+2),hz));
    e.route=e.fxBus=ac.createGain();
    e.route.connect(ac.destination);
    e.white=e.noiseBuffer('white',.3);
    const field=e.field=new FieldSound(e);
    const clip=await ac.decodeAudioData(await (await fetch('/sound/breaker.flac')).arrayBuffer());
    let calls=0,expected=false;
    const src=e.src.bind(e);
    e.src=(b,loop,rate)=>{
      const source=src(b,loop,rate);
      if(b===e.white)return source;
      if(b!==clip||loop||rate<.97||rate>1.03)throw Error('Invalid mechanism playback');
      const start=source.start.bind(source);
      source.start=(t,offset,duration)=>{
         if(Math.abs(offset-(expected?.763:.013))>.000001 || duration>.72)throw Error('Wrong throw');
         calls++;
         start(t,offset,duration);
      };
      return source;
    };
    for(let k=0;k<count+2;k++){
      if(k===1)field.buffers.breaker=ac.createBuffer(1,hz,hz);
      if(k===2)field.buffers.breaker=clip;
      const x=(k&2)?-1.44:1.44;
      expected=!!(k&1);
      e.sfx_breaker({pos:{x,y:-.3,z:-1.6},on:expected},k*step/hz+.015);
    }
    const mix=await ac.startRendering();
    const a=mix.getChannelData(0),b=mix.getChannelData(1);
    let peak=0,guard=0,min=1,stereo=Infinity,delay=0;
    let attack=[0,0],coil=[0,0],fallback=[0,0];
    for(let k=0;k<count+2;k++){
      const cid=k&1;
      let l=0,r=0,energy=0,tail=0,onset=Infinity;
      for(let j=0;j<step;j++){
         const i=k*step+j,t=j/hz-.015;
         const p=a[i]*a[i],q=b[i]*b[i];
         l+=p;r+=q;
         const m=Math.max(Math.abs(a[i]),Math.abs(b[i]));
         if(m>.15 && t>.007)onset=Math.min(onset,t);
         if(t>=0&&t<.25)energy+=p+q;
         if(t>.123&&t<.35)tail+=p+q;
         if(t>.794||t<-.004)guard=Math.max(guard,m);
         peak=Math.max(peak,m);
      }
      const rms=Math.sqrt(energy/(hz*.25));
      min=Math.min(min,rms);
      stereo=Math.min(stereo,(k&2)?l/r:r/l);
      if(k<2)fallback[cid]=rms;
      else{
         attack[cid]+=rms/(count/2);
         coil[cid]+=Math.sqrt(tail/(hz*.227))/(count/2);
         delay=Math.max(delay,onset);
      }
    }
    return {hz,peak,guard,min,stereo,delay,calls,count,attack,coil,fallback};
   },hz);
   console.log(data);
   assert.equal(data.calls,data.count);
   assert.ok(data.peak<.94&&data.min>.025&&data.guard<.0002);
   assert.ok(data.delay<.04&&data.stereo>3);
   assert.ok(data.attack[1]>data.attack[0]*1.055);
   assert.ok(data.coil[1]>data.coil[0]*1.5);
   assert.ok(Math.min(...data.fallback)>.027);
 }
 console.log('PASS breaker switching, positional audio and fallback');
} finally{await browser.close()}
