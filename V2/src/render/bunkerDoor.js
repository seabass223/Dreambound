import { Float32BufferAttribute, MeshStandardMaterial } from 'three';
import { patchMaterial } from './materials.js';
import { Textures } from './textures.js';
import { atmo } from './atmosphere.js';

// Keep the original boxes, including the door clearance and hit surface.
// Specify each face in metres so a narrow locking bar and the sheet steel
// have the same grain size. All the parts still draw together.
export function doorFace(box, grip = false) {
  const { width, height, depth } = box.parameters;
  const n = box.getAttribute('normal');
  const face = new Float32BufferAttribute(new Float32Array(4 * n.count), 4);
  for (let i = 0; i < n.count; i++)
    face.setXYZW(i, n.getX(i) ? depth : width, n.getY(i) ? depth : height, grip ? 1 : 0, n.getZ(i));
  box.setAttribute('aDoorFace', face);
  return box.toNonIndexed();
}

export function doorSteel() {
  const metal = Textures.metal();
  const paint = patchMaterial(new MeshStandardMaterial({
    name: 'bunker_door', map: metal.map, roughnessMap: metal.rough,
    roughness: .92, metalness: .16, envMapIntensity: .5,
  }));
  const prior = paint.onBeforeCompile;
  paint.customProgramCacheKey = () => 'db:bunker-door';
  paint.onBeforeCompile = (sh, renderer) => {
    prior(sh, renderer);
    sh.uniforms.uDoorNight = atmo.uNight;
    sh.vertexShader = 'attribute vec4 aDoorFace; varying vec4 vFace;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFace = aDoorFace;');
    sh.fragmentShader = 'uniform float uDoorNight; varying vec4 vFace;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', STEEL)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = doorRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(.13,.72,polish);')
      .replace('#include <normal_fragment_maps>', RELIEF)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        // Indirect light from the stairwell only reaches the back of the
        // closed leaf. Its front and hinges face the daylight.
        float depthIn = dot(vFogWorld.xz - uBunA.zw, uBunA.yx);
        float inside = smoothstep(.04,.098,depthIn);
        vec3 spill = mix(vec3(.48,.59,.74),vec3(.90,.79,.64),smoothstep(.35,1.85,vMapUv.y*vFace.y));
        vec3 bounce = mix(vec3(.022,.030,.056), spill*(.14 + .32*grip), inside);
        reflectedLight.indirectDiffuse += bounce*diffuseColor.rgb/(1.+1.5*uDoorNight);
      `);
  };
  return paint;
}

const STEEL = /* glsl */ `
  vec2 size = vFace.xy, p = (vMapUv - .5)*size;
  float grip = vFace.z, sheet = step(.8,min(size.x,size.y));
  vec2 gap = .5*size - abs(p);
  float rim = min(gap.x,gap.y);
  float px = max(.0005, max(length(dFdx(p)),length(dFdy(p))));
  vec2 uv = mat2(1.18,.43,-.43,1.18)*p + vFace.w*vec2(.12,.16);
  vec3 oxide = texture2D(map,uv).rgb;
  float streak = texture2D(roughnessMap, p*vec2(6.42,.91)).g - .765;
  float flecks = dbNoise(mat2(142.,67.,-67.,142.)*p);
  float grain = (flecks-.5)*.235*(1.-smoothstep(.002,.009,px));
  // Rounded, pressed edge inside the row of fasteners.
  vec2 q = vec2(.136)-gap;
  float d = length(max(q,0.))+min(max(q.x,q.y),0.)-.06;
  float seam = sheet*(1.-smoothstep(.001,.007+px,abs(d)));
  float recess = sheet*(1.-smoothstep(-.012,.012,d));
  float wear = (1.-smoothstep(.001,.004+px,rim))*(1.-smoothstep(.003,.022,px));
  vec2 pitch = (size-.072)/max(vec2(1.),round((size-.072)/.26));
  vec2 offset = abs(fract((gap-.036)/max(pitch,vec2(.05))+.5)-.5)*pitch;
  float bolt = length(offset)-.009;
  float flange = sheet*(1.-smoothstep(.053,.06,rim));
  float pin = flange*(1.-smoothstep(-px,px,bolt));
  float collar = flange*(1.-smoothstep(.0,.01+px,abs(bolt)));
  // Flakes expose the steel along the pressed joint. Vertical runoff
  // and pitting break up the broad oxidation in the colour texture.
  float stain = oxide.r-oxide.g+.55*streak+.77*grain-.016*vFace.w;
  stain += .07*collar+.05*seam+.065*sheet*(1.-smoothstep(.0,.38,p.y+.5*size.y));
  float rust = smoothstep(.115,.223,stain);
  float polish = max(grip*.76,max(pin,wear));
  vec3 primer = mix(vec3(.128,.166,.142),vec3(.122,.053,.022),rust);
  vec3 bare = mix(vec3(.37,.38,.34),vec3(.66,.366,.105),grip);
  diffuseColor.rgb = mix(primer,bare,polish) * (1.+1.5*grain+.66*streak);
  diffuseColor.rgb *= (1.-.55*seam-.105*recess-.52*collar)*(1.-.32*rust*polish);
  float doorRough = clamp(.8-.45*polish+.7*grain+.14*rust,.25,1.);
  float relief = .0035*pin-.0018*seam-.004*recess-.0016*wear+.00048*grain-.00023*rust;
`;

// Surface gradient in view space. Filter the edges with the projected
// footprint so the bevels disappear cleanly through the telescope.
const RELIEF = /* glsl */ `
  vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
  vec3 tx = cross(dy, normal), ty = cross(normal, dx);
  float det = dot(tx, dx);
  vec3 slope = tx*dFdx(relief) + ty*dFdy(relief);
  normal = normalize(normal - slope * sign(det) / max(1e-10,abs(det)));
`;
