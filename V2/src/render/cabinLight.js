// Six prefiltered captures of the cabin made with the game's original
// room probe. WebGL's third texture axis interpolates light in linear
// space. A night-to-dawn transition can wrap without a seventh copy.
import * as THREE from 'three';
import { unpackModel } from '../core/unpack.js';
import { localMap } from './modelMaps.js';

export const CABIN_PHASES = [0.769, 0.992, 0.068, 0.267, 0.478, 0.539];
const width = 336,
  height = 256,
  count = CABIN_PHASES.length;

export function lightSlice(phase) {
  const p = phase < CABIN_PHASES[0] ? phase + 1 : phase;
  for (let i = 0; i < count; i++) {
    const left = CABIN_PHASES[i] + (i >= 2 ? 1 : 0);
    const right = i === count - 1 ? 1 + CABIN_PHASES[0] : CABIN_PHASES[i + 1] + (i >= 1 ? 1 : 0);
    if (p <= right) {
      // Keep the night key through astronomical darkness. Sunset lamps
      // should settle before exposure rises and stay steady till dawn.
      const from = i === 0 ? 0.92 : left;
      const to = i === count - 1 ? 1.611 : right;
      const t = Math.max(0, Math.min(1, (p - from) / (to - from)));
      return (i + 0.5 + t * t * (3 - 2 * t)) / count;
    }
  }
  return 0.5 / count;
}

export function cabinVolume(bytes) {
  if (bytes.byteLength !== width * height * count * 4) throw Error('Incomplete cabin illumination');
  const tex = new THREE.Data3DTexture(new Uint32Array(bytes), width, height, count);
  tex.name = 'cabin:interior';
  tex.mapping = THREE.CubeUVReflectionMapping;
  tex.format = THREE.RGBFormat;
  tex.type = THREE.UnsignedInt5999Type;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapR = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return localMap('dome', tex);
}

// Reuse the standard material's own cubemap layout, roughness code,
// inscattering and indirect-light paths. Modify only the sampler type
// and final lookup. Seam padding and shadows stay exactly as authored.
const layout = THREE.ShaderChunk.cube_uv_reflection_fragment
  .replaceAll('sampler2D envMap', 'sampler3D envMap')
  .replace(/texture2DGradEXT\( envMap, uv, .*? \)\.rgb/g, 'textureLod(envMap,vec3(uv,uRoom),0.).rgb')
  .replace('texture2D( envMap, uv )', 'textureLod(envMap,vec3(uv,uRoom),0.)');
const common = THREE.ShaderChunk.envmap_common_pars_fragment.replace('sampler2D envMap', 'sampler3D envMap');

export function bindCabinLight(root) {
  const seen = new Set();
  const slice = { value: lightSlice(0.478) };
  root.traverse(({ material: m }) => {
    if (!m?.envMap?.isData3DTexture || seen.has(m)) return;
    seen.add(m);
    const previous = m.onBeforeCompile;
    const key = m.customProgramCacheKey;
    m.onBeforeCompile = function (sh, renderer) {
      previous.call(this, sh, renderer);
      sh.uniforms.uRoom = slice;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <cube_uv_reflection_fragment>', 'uniform float uRoom;\n' + layout)
        .replace('#include <envmap_common_pars_fragment>', common);
    };
    m.customProgramCacheKey = function () {
      return key.call(this) + '|cabin-volume';
    };
  });
  return (clock) => {
    slice.value = lightSlice(clock.phase);
  };
}

export async function loadCabinVolume(base, renderer) {
  if (new URLSearchParams(globalThis.location?.search).has('live-cabin')) return null;
  const gl = renderer.getContext();
  if (gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) < width) return null;
  const response = await fetch(base + 'cabin-light.bin');
  if (!response.ok) throw Error('Cabin lighting unavailable');
  const bytes = await response.arrayBuffer();
  return cabinVolume(await (unpackModel(bytes) || bytes));
}
