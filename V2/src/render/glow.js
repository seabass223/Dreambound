import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

// HDR bloom with a dual-filter pyramid. Reuse every downsample as the
// corresponding upsample destination. An additive blend avoids another
// full-resolution copy of the scene. No depth attachments in the pyramid.
const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv=uv;
    gl_Position=vec4(position.xy,0.,1.);
  }
`;
const shared = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D image;
  uniform vec2 stepUV;
  uniform float gain;
`;
const shrink = /* glsl */ `
  uniform bool threshold;
  vec3 readLight(vec2 uv){
    vec3 c=texture2D(image,uv).rgb;
    if(!threshold)return c;
    // A single invalid HDR fragment in the input must never propagate
    // through the pyramid, e.g. along the edge of a light cone with MSAA.
    if(any(isnan(c)) || any(isinf(c))) return vec3(0.);
    c=clamp(c,0.,64.);
    float l=dot(c,vec3(.299,.587,.114));
    return c*smoothstep(.94,1.72,l);
  }
  void main(){
    vec2 d=stepUV;
    vec2 q=vec2(d.x,-d.y);
    vec3 c=readLight(vUv-d)+readLight(vUv+d);
    c+=readLight(vUv-q)+readLight(vUv+q);
    gl_FragColor=vec4(c*.25,1.);
  }
`;
const sampleGlow = /* glsl */ `
  vec3 spreadGlow(sampler2D source,vec2 uv,vec2 delta,float scale) {
    vec2 h=vec2(delta.x,0.), v=vec2(0.,delta.y);
    vec3 c=texture2D(source,uv+h+v).rgb+texture2D(source,uv-h-v).rgb;
    c+=texture2D(source,uv+h-v).rgb+texture2D(source,uv-h+v).rgb;
    return c*(scale*.25);
  }
`;
const spread = /* glsl */ `${sampleGlow}
  void main(){
    gl_FragColor=vec4(spreadGlow(image,vUv,stepUV,gain),1.);
  }
`;
function filter(code, add) {
  return new THREE.ShaderMaterial({
    name: add ? 'Bloom upsample' : 'Bloom downsample',
    uniforms: {
      image: { value: null },
      stepUV: { value: new THREE.Vector2() },
      threshold: { value: false },
      gain: { value: 1 },
    },
    vertexShader,
    fragmentShader: shared + code,
    depthWrite: false,
    depthTest: false,
    // Preserve scene depth stored in destination alpha.
    transparent: add,
    blending: add ? THREE.CustomBlending : THREE.NoBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
}
export class Glow extends Pass {
  constructor() {
    super();
    this.strength = 0.35;
    this.economical = false;
    this.needsSwap = false;
    this.targets = Array.from({ length: 5 }, (_, i) => {
      const t = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
      t.texture.name = 'Glow ' + i;
      return t;
    });
    this.down = filter(shrink, false);
    this.up = filter(spread, true);
    this.quad = new FullScreenQuad(this.down);
  }
  // Fold the full-size spread into the existing HDR output read. This
  // also avoids re-resolving a full multisampled colour buffer. The
  // alpha channel belongs to temporal depth, leave it undisturbed.
  attach(output) {
    const u = (this.display = {
      uBloom: { value: null },
      uGlowStep: { value: new THREE.Vector2() },
      uGlowGain: { value: 0 },
    });
    Object.assign(output.uniforms, u);
    output.material.fragmentShader = output.material.fragmentShader
      .replace(
        'void main()',
        `
        uniform sampler2D uBloom;
        uniform vec2 uGlowStep;
        uniform float uGlowGain;
        ${sampleGlow}
        void main()
      `
      )
      .replace(
        '// tone mapping',
        `
        if(uGlowGain>0.)gl_FragColor.rgb+=spreadGlow(uBloom,vUv,uGlowStep,uGlowGain);
        // tone mapping
      `
      );
  }
  select(combined) {
    this.combined = combined;
    this.display.uGlowGain.value = 0;
    this.display.uBloom.value = null;
  }
  setSize(w, h) {
    for (const target of this.targets) {
      w = Math.max(1, Math.ceil(w * 0.5));
      h = Math.max(1, Math.ceil(h * 0.5));
      target.setSize(w, h);
    }
  }
  draw(renderer, mat, from, to, offset, gain, threshold = false) {
    mat.uniforms.threshold.value = threshold;
    mat.uniforms.image.value = from.texture;
    mat.uniforms.gain.value = gain;
    mat.uniforms.stepUV.value.set(offset / from.width, offset / from.height);
    this.quad.material = mat;
    renderer.setRenderTarget(to);
    this.quad.render(renderer);
  }
  render(renderer, writeBuffer, readBuffer) {
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    const levels = this.targets,
      first = this.economical ? 1 : 0;
    const last = this.economical ? 3 : levels.length - 1;
    try {
      this.draw(renderer, this.down, readBuffer, levels[first], first ? 1 : 0.5, 1, true);
      for (let i = first + 1; i <= last; i++) this.draw(renderer, this.down, levels[i - 1], levels[i], 0.86, 1);
      for (let i = last; i > first; i--) this.draw(renderer, this.up, levels[i], levels[i - 1], 0.69, 0.78);
      const from = levels[first],
        gain = this.strength * (first ? 1.21 : 0.88);
      if (this.combined) {
        this.display.uBloom.value = from.texture;
        this.display.uGlowStep.value.set(0.72 / from.width, 0.72 / from.height);
        this.display.uGlowGain.value = gain;
      } else this.draw(renderer, this.up, from, readBuffer, 0.72, gain);
    } finally {
      renderer.autoClear = clear;
    }
  }
  dispose() {
    for (const t of this.targets) t.dispose();
    this.down.dispose();
    this.up.dispose();
    this.quad.dispose();
  }
}
