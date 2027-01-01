import * as T from 'three';

// A height field wrapped around a stack. Capture what actually projects
// furthest out at a point, including the jagged tops of the buttresses.
// Both materials sample the same surface. Nothing is drawn to a shadow
// target and the field never changes while the sun moves.
export const rise = 6;
export const span = 154;
const tau = 2*Math.PI;
const H=256;
const blank = -1024;

export function reliefGrid(st, ribs) {
  const W=Math.ceil(st.r*tau*2.25/16)*16;
  const top=st.top+rise;
  const hit=new Float32Array(W*H).fill(blank);
  let lo=Infinity,hi=-Infinity;
  const v=new T.Vector3(), m=new T.Matrix4();
  // Slice each triangle horizontally before projecting its edges.
  // In cylindrical space a straight line becomes a curve. Interpolating
  // radii across texels would bow broad facets and throw a false shadow.
  // At a given row each segment spans less than half a revolution and
  // a radial ray intersects it at most once.
  const n=Math.max(ribs.geometry.attributes.position.count,st.wallGrid.pos.length/3);
  const X=new Float64Array(n),Y=new Float64Array(n),Z=new Float64Array(n);
  const sx=new Float64Array(W),sz=new Float64Array(W),s=W/tau;
  for(let i=0;i<W;i++){
    sx[i]=Math.cos((i+.5)/s);sz[i]=Math.sin((i+.5)/s);
  }
  function raster(g,instanced) {
    const pos=g.attributes.position,idx=g.index.array;
    for(let i=0;i<pos.count;i++) {
      v.fromBufferAttribute(pos,i);
      if(instanced)v.applyMatrix4(m);
      X[i]=v.x-st.cx; Z[i]=v.z-st.cz; Y[i]=(top-v.y)*H/span-.5;
    }
    for(let j=0;j<idx.length;j+=3) {
      let a=idx[j], b=idx[j+1], c=idx[j+2];
      if(Y[a]>Y[b]) [a,b]=[b,a];
      if(Y[b]>Y[c]) [b,c]=[c,b];
      if(Y[a]>Y[b]) [a,b]=[b,a];
      const ay=Y[a],by=Y[b],cy=Y[c];
      const first=Math.max(0,Math.ceil(ay)),last=Math.min(H-1,Math.floor(cy));
      if(first>last||ay===cy)continue;
      const dx=(X[c]-X[a])/(cy-ay), dz=(Z[c]-Z[a])/(cy-ay);
      const bx=by===ay?0:(X[b]-X[a])/(by-ay),bz=by===ay?0:(Z[b]-Z[a])/(by-ay);
      const ex=by===cy?0:(X[c]-X[b])/(cy-by),ez=by===cy?0:(Z[c]-Z[b])/(cy-by);
      for(let row=first;row<=last;row++) {
        const x=X[a]+(row-ay)*dx,z=Z[a]+(row-ay)*dz;
        const nx=row<by ? X[a]+(row-ay)*bx : X[b]+(row-by)*ex;
        const nz=row<by ? Z[a]+(row-ay)*bz : Z[b]+(row-by)*ez;
        const base=Math.atan2(z,x)*s-.5;
        const second=Math.atan2(nz,nx)*s-.5;
        const turn=second-W*Math.round((second-base)/W);
        const u=Math.ceil(Math.min(base,turn)),end=Math.floor(Math.max(base,turn));
        const tx=nx-x,tz=nz-z,nom=x*tz-z*tx;
        if(Math.abs(nom)<1e-10)continue;
        const start=row*W;
        let k=u<0?u+W:u;
        for(let m=u;m<=end;m++) {
          if(k>=W)k=0;
          const r=nom/(sx[k]*tz-sz[k]*tx);
          if(r>hit[start+k]) {
            hit[start+k]=r;
            lo=Math.min(lo,r);
            hi=Math.max(hi,r);
          }
          k++;
        }
      }
    }
  }
  raster(st.group.getObjectByName('cliff').geometry,false);
  for(let i=0;i<ribs.count;i++) {
    ribs.getMatrixAt(i,m);
    raster(ribs.geometry,true);
  }

  return {W,H,top,lo,hi,hit};
}

// Horizon to either side, above and at a diagonal. Only a projecting
// neighbour can occlude the sky. At the base of a column retain the
// contact over more than one scale. The open top sees uninterrupted sky.
export function packRelief({W,H,lo,hi,hit,top},st) {
  const result=new Uint8Array(W*H*2);
  const floor=lo-.02,scale=hi-lo+.04;
  const stride=tau*st.r/W;
  for(let row=0;row<H;row++) {
    const base=row*W, prev=Math.max(0,row-3)*W, high=Math.max(0,row-12)*W;
    for(let x=0;x<W;x++) {
      const i=base+x, r=hit[i];
      if(r===blank) {
        result[i*2+1]=255;
        continue;
      }
      const left=Math.max(0,(hit[base+(x+W-3)%W]-r)/(stride*3),
        (hit[base+(x+W-13)%W]-r)/(stride*13),
        (hit[high+(x+W-18)%W]-r)*.082);
      const right=Math.max(0,(hit[base+(x+3)%W]-r)/(stride*3),
        (hit[base+(x+13)%W]-r)/(stride*13),
        (hit[high+(x+18)%W]-r)*.082);
      const up=Math.max(0,(hit[prev+x]-r)*.554,(hit[high+x]-r)*.139);
      const openness=1-.37*(left/(left+.88)+right/(right+.88))-.35*up/(up+1.15);
      result[i*2]=Math.round(255*(r-floor)/scale);
      result[i*2+1]=Math.round(255*Math.max(.09,openness));
    }
  }
  return {W,H,top,floor,scale,result};
}

export function rockField(st,ribs) {
  const {W,H,top,floor,scale,result}=packRelief(reliefGrid(st,ribs),st);
  const field=new T.DataTexture(result,W,H,T.RGFormat);
  field.name='Horizon of '+st.cfg.name;
  field.wrapS=T.RepeatWrapping;
  field.generateMipmaps=true;
  field.minFilter=T.LinearMipmapLinearFilter;
  field.magFilter=T.LinearFilter;
  field.needsUpdate=true;
  return {
    uCliffHeights:{value:field},
    uCliffAxis:{value:new T.Vector3(st.cx,top,st.cz)},
    uCliffSpan:{value:new T.Vector3(floor,scale,1/span)}
  };
}
