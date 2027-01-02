import { MeshStandardMaterial, Vector2, Vector3 } from 'three';
import { atmo } from './atmosphere.js';
import { materials, patchMaterial } from './materials.js';
import { scans } from './scans.js';

// The shadow hulls share these vertices. Soften the fracture normals
// towards the crown without touching positions, indices or bounds.
export function erodeEdges(g, amount) {
  const { position, normal } = g.attributes;
  const radial = new Vector3(), n = new Vector3();
  for (let i = 0; i < position.count; i++) {
    radial.fromBufferAttribute(position, i);
    radial.y *= 1.85;
    radial.normalize();
    n.fromBufferAttribute(normal, i).lerp(radial, amount).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}

// The stone batches carry brightness, mineral tint and the local creek
// level in their existing RGB instance stream. Water height is in world
// metres, even on the sloping reaches. Dry land has no water plane.
export const DRY = -1000;
let stone;
export function looseStone() {
  if (!scans.rock) return materials().stone;
  if (stone) return stone;
  const { map, normal, rough } = scans.rock;
  stone = patchMaterial(new MeshStandardMaterial({
    name: 'loose stone', map, normalMap: normal, roughnessMap: rough,
    normalScale: new Vector2(.54,.54), roughness: .98, envMapIntensity: .77,
  }));
  const prior = stone.onBeforeCompile;
  stone.customProgramCacheKey = () => 'db:loose-stone';
  stone.onBeforeCompile = (sh, renderer) => {
    prior(sh, renderer);
    sh.uniforms.uRain = atmo.uStorm;
    sh.vertexShader = sh.vertexShader
      .replace('#include <uv_vertex>', `
        #include <uv_vertex>
        #ifdef USE_INSTANCING
          vec2 offset = fract(instanceMatrix[3].xz * vec2(.37,.61));
          vMapUv = vMapUv*.48 + offset;
          vNormalMapUv = vRoughnessMapUv = vMapUv;
        #endif
      `)
      .replace('#include <color_vertex>', `
        #include <color_vertex>
        #ifdef USE_INSTANCING_COLOR
          vColor.r *= mix(.47,1.05,smoothstep(-.56,.44,position.y));
        #endif
      `);
    sh.fragmentShader = 'uniform float uRain;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `
        float wet = .58*uRain;
        #ifdef USE_COLOR
          // Break up the capillary fringe with the same mineral pattern
          // as the stone. Leave the crown rough even beside fast water.
          float film = vFogWorld.y - vColor.b + .092*(diffuseColor.g-.14);
          wet = max(wet, 1.-smoothstep(.006,.078,film));
          vec3 tint = mix(vec3(.58,.92,1.54),vec3(.96,1.08,1.13),vColor.g);
          diffuseColor.rgb *= tint*vColor.r*mix(vec3(1.),vec3(.55,.61,.68),wet);
        #endif
      `)
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor,.12+.28*roughnessFactor,wet);
      `);
  };
  return stone;
}
