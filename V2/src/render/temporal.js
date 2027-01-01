import { atmo } from './atmosphere.js';
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// One subpixel sample per frame. The previous clean picture is warped
// through camera-space depth, before the reticle, film grain or eyepiece
// are added. Keep only the portion supported by the current neighbourhood.
// Movement of foliage and characters has no velocity buffer, so constrain
// those changes in luminance and both chroma channels instead.
// Rotate the screen-door thresholds only when the resolve can integrate
// them. Both sides of any one LOD transition see the same sample. Keep
// FXAA and the eyepiece stable at their original, fixed threshold.
const coverage = [0, 0.5, 0.25, 0.75, 0.125, 0.625, 0.375, 0.875];
const jitter = [
  [0, -3],
  [-4, 3],
  [4, -7],
  [-6, -1],
  [2, 5],
  [-2, -5],
  [6, 1],
  [0, 7],
];
const shader = {
  uniforms: {
    tDiffuse: { value: null },
    history: { value: null },
    tDepth: { value: null },
    useAlpha: { value: 0 },
    valid: { value: 0 },
    previous: { value: new THREE.Matrix4() },
    pixel: { value: new THREE.Vector2() },
    optics: { value: new THREE.Vector4() },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv=uv;
      gl_Position=vec4(position.xy,0.,1.);
    }`,
  fragmentShader: `
    varying vec2 vUv;
    uniform sampler2D tDiffuse, history, tDepth;
    uniform mat4 previous;
    uniform vec2 pixel;
    uniform vec4 optics;
    uniform float valid, useAlpha;
    vec3 encode(vec3 c) {
      return vec3(.25*c.r+.5*c.g+.25*c.b,.5*(c.r-c.b),.5*c.g-.25*(c.r+c.b));
    }
    vec3 decode(vec3 c) {
      return vec3(c.x+c.y-c.z, c.x+c.z, c.x-c.y-c.z);
    }
    void main(){
      vec4 src=texture2D(tDiffuse,vUv);
      float z=src.a;
      if(useAlpha<.5) {
        float d=texture2D(tDepth,vUv).x;
        z=optics.z/(1.-d*(1.-optics.z/optics.w));
      }
      vec3 c=encode(src.rgb);
      vec3 a=encode(texture2D(tDiffuse,vUv+vec2(pixel.x,0.)).rgb);
      vec3 b=encode(texture2D(tDiffuse,vUv-vec2(pixel.x,0.)).rgb);
      vec3 d=encode(texture2D(tDiffuse,vUv+vec2(0.,pixel.y)).rgb);
      vec3 e=encode(texture2D(tDiffuse,vUv-vec2(0.,pixel.y)).rgb);
      vec3 avg=(a+b+d+e)*.25;
      vec3 blended=mix(c,avg,.12);
      if(valid>.5) {
        vec4 old=previous*vec4((vUv*2.-1.)*optics.xy*z,-z,1.);
        vec2 q=old.xy/max(.0001,old.w)*.5+.5;
        if(old.w>0. && all(greaterThan(q,vec2(0.))) && all(lessThan(q,vec2(1.)))) {
          vec4 sampleOld=texture2D(history,q);
          vec3 h=encode(sampleOld.rgb);
          vec3 lo=min(c,min(min(a,b),min(d,e)));
          vec3 hi=max(c,max(max(a,b),max(d,e)));
          vec3 centre=.5*(hi+lo);
          vec3 extent=.5*(hi-lo)+vec3(.004,.002,.002);
          vec3 offset=h-centre;
          vec3 rel=abs(offset)/extent;
          h=centre+offset/max(1.,max(rel.x,max(rel.y,rel.z)));
          // Reject disocclusion in motion, while keeping subpixel coverage
          // at still silhouettes (where successive samples alternate depth).
          float speed=length((q-vUv)/pixel);
          float arc=smoothstep(.2,4.,speed);
          float depart=abs(old.w-sampleOld.a)/max(.1,old.w);
          float trust=(.88-.19*arc)*(1.-smoothstep(15.,54.,speed));
          trust*=1.-.89*arc*smoothstep(.015,.115,depart);
          float flicker=smoothstep(.06,.42,abs(h.x-c.x));
          trust*=1.-.26*flicker;
          vec3 fresh=c+(c-avg)*.066;
          blended=mix(fresh,h,trust);
        }
      }
      gl_FragColor=vec4(clamp(decode(blended),0.,1.),z);
    }`,
};

export class TemporalAA extends ShaderPass {
  constructor(camera) {
    super(shader);
    this.camera = camera;
    this.needsSwap = false;
    this.enabled = false;
    this.last = new THREE.Matrix4();
    this.projection = new THREE.Matrix4();
    this.frames = 0;
    this.history = [0, 1].map((i) => {
      const t = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
      t.texture.name = 'Temporal ' + i;
      return t;
    });
  }
  setSize(w, h) {
    for (const target of this.history) target.setSize(w, h);
    this.uniforms.pixel.value.set(1 / w, 1 / h);
    this.frames = 0;
  }
  reset(dispose = false) {
    this.frames = 0;
    if (dispose) for (const target of this.history) target.dispose();
  }
  prepare(enabled, air, dream) {
    this.enabled = enabled;
    atmo.uLodPhase.value = enabled ? coverage[this.frames % coverage.length] : 0;
    dream.textureID = enabled ? null : 'tDiffuse';
    if (!enabled) {
      this.frames = 0;
      return;
    }
    const u = this.uniforms,
      cam = this.camera;
    const n = this.frames % 2;
    u.history.value = this.history[1 - n].texture;
    dream.uniforms.tDiffuse.value = this.history[n].texture;
    u.useAlpha.value = air.enabled ? 1 : 0;
    u.valid.value = this.frames > 0 ? 1 : 0;
    this.projection.copy(cam.projectionMatrix);
    cam.updateMatrixWorld();
    u.previous.value.multiplyMatrices(this.last, cam.matrixWorld);
    this.last.multiplyMatrices(this.projection, cam.matrixWorldInverse);
    const p = cam.projectionMatrix.elements;
    u.optics.value.set(1 / p[0], 1 / p[5], cam.near, cam.far);
    const sample = jitter[this.frames % jitter.length],
      px = u.pixel.value;
    p[8] += (sample[0] * px.x) / 8;
    p[9] += (sample[1] * px.y) / 9;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }
  finish() {
    atmo.uLodPhase.value = 0;
    if (!this.enabled) return;
    this.camera.projectionMatrix.copy(this.projection);
    this.camera.projectionMatrixInverse.copy(this.projection).invert();
    this.frames++;
  }
  render(renderer, write, read) {
    // When atmospheric shading is on the view-space depth survives in
    // alpha through additive bloom and tone mapping. Otherwise the original
    // scene depth attachment is still intact on the alternate buffer.
    this.uniforms.tDepth.value = this.uniforms.useAlpha.value ? null : write.depthTexture;
    super.render(renderer, this.history[this.frames % 2], read);
  }
}
