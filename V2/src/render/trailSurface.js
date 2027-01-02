import { MeshStandardMaterial, ShaderChunk, Vector2 } from 'three';
import { atmo } from './atmosphere.js';
import { patchMaterial } from './materials.js';
import { scans } from './scans.js';
import { Textures } from './textures.js';

// The route crosses itself at the shed. Both paths use the same world
// projection and traffic field so there is no rectangular join there.
export function trailGravel(fallback) {
  const p = scans.river || fallback();
  const m = patchMaterial(new MeshStandardMaterial({
    name: 'trail-pebbles', map: p.map, normalMap: p.normal,
    normalScale: new Vector2(.83, .83), roughnessMap: p.rough,
    vertexColors: true, roughness: 1, envMapIntensity: .55,
  }));
  const prior = m.onBeforeCompile;
  m.customProgramCacheKey = () => 'db:gravel';
  m.onBeforeCompile = (sh, renderer) => {
    prior(sh, renderer);
    sh.uniforms.uTrailRain = atmo.uStorm;
    sh.vertexShader = 'attribute vec2 aRut; varying vec2 vRut;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRut = aRut;');
    sh.fragmentShader = 'uniform float uTrailRain; varying vec2 vRut;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', GRAVEL)
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(.66, .94, roughnessFactor) - .27*rain;
      `)
      .replace('#include <normal_fragment_maps>', ShaderChunk.normal_fragment_maps
        .replace('mapN.xy *= normalScale;', `
          // Rotate the finer stones' normals back to the common tangent frame.
          vec2 gritN = (texture2D(normalMap, fineUV).xy*2.-1.) * turn;
          mapN.xy = mix(mapN.xy, gritN*.62, packedDust)*normalScale;
          mapN.z = mix(mapN.z, 1., packedDust);
        `));
  };
  return m;
}

const GRAVEL = /* glsl */ `
  mat2 turn = mat2(.8,.6,-.6,.8);
  vec2 fineUV = turn*vMapUv*2.47 + vec2(.47,.63);
  vec3 gravel = texture2D(map,vMapUv).rgb;
  vec3 grit = texture2D(map,fineUV).rgb;
  float stones = dbNoise(vFogWorld.xz*2.9);
  float shoulder = vRut.x + .38*(stones-.5);
  // Exposed stone clusters break up the tracked strip. The line of
  // traffic is drier, finer and less raised than the loose margins.
  float packedDust = smoothstep(.04,.63,1.-shoulder-.7*(gravel.r-.2)-.23*stones);
  float rain = uTrailRain*(.96-.32*packedDust);
  vec3 dust = vec3(.274,.212,.154)*(.49+2.21*grit.g);
  vec3 stone = mix(gravel, dust, packedDust*.88);
  float side = smoothstep(.82,1.,vRut.x);
  float toe = 1.-smoothstep(-.009,.092,vRut.y);
  stone *= 1.-.40*side;
  stone *= 1.-.51*toe;
  diffuseColor.rgb *= stone*(.91+.18*stones)*(1.-.31*rain);
`;

// The batcher strips nonstandard attributes. Save each face in metres
// before merging and attach the stream in the same order after batching.
// Negative width marks cut ends, negative height marks the top.
export function boardFace(box, du, dv, faces, ends = null) {
  const { width, height, depth } = box.parameters;
  const { normal, uv, position } = box.attributes;
  for (let i = 0; i < uv.count; i++) {
    const cut = normal.getX(i) !== 0, top = normal.getY(i) > 0;
    const span = ends ? ends[position.getX(i) < 0 ? 0 : 1] : depth;
    if (ends) position.setZ(i, position.getZ(i) * span / depth);
    const w = cut ? span : width, h = normal.getY(i) ? span : height;
    const x = uv.getX(i)*w, y = uv.getY(i)*h;
    faces.push(x, y, cut ? -w : w, top ? -h : h);
    uv.setXY(i, x/1.34 + du, (y + (top ? height : 0))/1.12 + dv);
  }
  if (ends) box.computeVertexNormals();
}

export function trailBoards() {
  const scan = scans.grain, wood = scan || Textures.woodGrain();
  const m = patchMaterial(new MeshStandardMaterial({
    name: 'trail-timber', map: wood.map, normalMap: wood.normal,
    color: 0x866e5a, normalScale: new Vector2(.96, .96),
    vertexColors: true, roughness: .85, envMapIntensity: .50,
  }));
  const prior = m.onBeforeCompile;
  m.customProgramCacheKey = () => 'db:trail-boards' + (scan ? '|oak' : '');
  m.onBeforeCompile = (sh, renderer) => {
    prior(sh, renderer);
    sh.uniforms.uTrailRain = atmo.uStorm;
    sh.vertexShader = 'attribute vec4 aBoard; varying vec4 vBoard;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBoard = aBoard;');
    sh.fragmentShader = 'uniform float uTrailRain; varying vec4 vBoard;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', (scan
        ? 'vec2 oak = texture2D(map,vMapUv).rg * 2.;'
        : 'vec2 oak = vec2(texture2D(map,vMapUv).r*1.36,1.);') + BOARDS)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = clamp(roughness*(.68+.32*oak.g) - .14*scrub - .24*uTrailRain, .32,.97);
        roughnessFactor = mix(roughnessFactor,.55,spike);
      `)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = .51*spike;')
      .replace('#include <normal_fragment_maps>', ShaderChunk.normal_fragment_maps
        .replace('mapN.xy *= normalScale;', `
          mapN.xy *= normalScale*(1.-spike);
          mapN.xy += bevel + pinN;
        `));
  };
  return m;
}

const BOARDS = /* glsl */ `
  vec2 size = abs(vBoard.zw), p = vBoard.xy-.5*size;
  vec2 gap = .5*size - abs(p);
  float px = max(.0005,max(length(dFdx(p)),length(dFdy(p))));
  float top = step(vBoard.w,0.);
  // Even a tapered sleeper stays thicker than the 80 mm edging.
  float tie = top*step(.089,size.y);
  float roughGrain = dbNoise(vMapUv*vec2(7.,87.));
  float weather = dbNoise(vFogWorld.xz*2.6+vFogWorld.y*.57);
  float wear = clamp(.37*weather+.56*roughGrain+.41*(oak.r-.78),.0,1.);
  float scrub = smoothstep(.44,.91,wear+.19*top);
  vec2 bevel = sign(p)*(1.-smoothstep(vec2(0.),vec2(.006+.011*wear),gap));
  bevel *= .88*(1.-smoothstep(.008,.04,px));
  float lip = max(abs(bevel.x),abs(bevel.y));
  // Tannin and grime near the soil, grey raised fibres on exposed faces.
  float dark = (1.-top)*smoothstep(.054,.204,size.y-vBoard.y);
  float stain = .88+.32*weather+.49*(roughGrain-.5);
  float grain = max(.16,oak.r*stain);
  if (vBoard.z < 0.) {
    float r = length(p + vec2(.025,.039)) + grain*.003;
    grain *= .81+.19*sin(447.*r)*(1.-smoothstep(.002,.01,px));
  }
  diffuseColor.rgb *= grain * mix(vec3(.78,.77,.76),vec3(1.34,1.57,1.87),scrub);
  diffuseColor.rgb *= (1.+.28*lip)*(1.-.47*dark)*(1.-.34*uTrailRain);

  // The exposed ends of the sleepers are pegged down. Fade the inset
  // iron and the raised head together before either becomes subpixel.
  vec2 pin = vec2(gap.x-.115,p.y);
  float r = length(pin);
  float detail = tie*(1.-smoothstep(.005,.024,px));
  float spike = detail*(1.-smoothstep(.014-px*.47,.016+px*.47,r));
  float socket = detail*(1.-smoothstep(.015,.024+px,r));
  vec2 pinN = vec2(-sign(p.x),1.)*pin/max(.001,r) * (.82*spike-.42*socket);
  diffuseColor.rgb *= 1.-.66*socket;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.097,.072,.056)*(.73+.62*roughGrain),spike);
`;
