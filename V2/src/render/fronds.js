// Native leaf profiles, veins and thin margins on the cabin houseplants.
// UV.x is the transverse section, UV.y the distance along the midrib, offset
// by two per variety. The short stalks and soil omit the vein pattern.
import { thinLeaf } from './materials.js';
export function fronds(m) {
  thinLeaf(m);
  const key = m.customProgramCacheKey,
    patch = m.onBeforeCompile;
  m.onBeforeCompile = function (sh, renderer) {
    patch.call(this, sh, renderer);
    sh.vertexShader =
      'varying vec2 vBlade;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vBlade=uv;');
    sh.fragmentShader =
      'varying vec2 vBlade;\n' +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `
    #include <color_fragment>
    float kind=floor(vBlade.y*.5+.12);
    vec2 blade=vec2(vBlade.x*2.-1.,vBlade.y-2.*kind);
    vec2 spread=fwidth(blade);
    float side=abs(blade.x);
    float width=max(.006,spread.x);
    float detail=1.-smoothstep(.115,.86,width);
    if (kind>.5) {
      float t=blade.y;
      float mid=1.-smoothstep(.006,.026+width*.72,side);
      float rim=smoothstep(.82,1.,side);
      float veins=abs(fract(t*8.4-side*(1.29-.51*side))-.5);
      float line=1.-smoothstep(.004,.058+spread.y*4.,veins);
      diffuseColor.rgb *= mix(vec3(1.),vec3(1.61,1.38,1.13),mid*detail);
      diffuseColor.rgb *= 1.+(.24*line-.19*side)*detail;
      if(kind>1.5&&kind<2.5){
        float fringe=smoothstep(.76,.87+width*.04,side+.043*sin(t*53.)+.028*sin(59.*t+blade.x*8.));
        float stripe=sin(t*198.+sin(30.*t+side*3.4)+.97*sin(34.*blade.x));
        float wave=sin(81.*t+2.2*side+.58*stripe+.39*sin(13.*blade.x+5.));
        diffuseColor.rgb *= vec3(.83,1.11,1.)*(1.+(.30*wave+.21*stripe)*(1.-smoothstep(.003,.045,spread.y)));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.43,.48,.081)*(.7+.3*t),fringe*detail);
      } else {
        diffuseColor.rgb*=mix(vec3(1.),vec3(1.29,1.17,1.06),rim*detail);
      }
      if(kind>2.5&&kind<3.5)diffuseColor.rgb*=vec3(1.14,1.31,1.18);
      if (!gl_FrontFacing)diffuseColor.rgb *= vec3(1.23,1.12,1.21);
    }`
      );
  };
  m.customProgramCacheKey = function () {
    return key.call(this) + '|blades';
  };
  return m;
}
