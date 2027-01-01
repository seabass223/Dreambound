import { rings } from './endGrain.js';
// Each surface reuses the model’s vertex colours. The two narrow textures
// hold linear luminance/roughness and the tangent normal's XY. The latter
// uses Three's native packed-normal path. No third sampler for roughness.
export function finishMaterial(m, scan, sawn = false) {
  if (!scan) return;
  const { map, normal } = scan;
  m.map = map;
  m.normalMap = normal;
  const { name } = map;
  const style = {
    stone: [0.31, 0.262, 0.218, 0.74],
    boards: [0.78, 0.717, 0.66, 0.55],
    grain: [0.83, 0.766, 0.69, 0.48],
    hide: [0.81, 0.85, 0.88, 0.37],
  }[name];
  m.color.setRGB(style[0], style[1], style[2]);
  m.normalScale.setScalar(style[3]);
  const patch = m.onBeforeCompile,
    key = m.customProgramCacheKey;
  m.onBeforeCompile = function (sh, renderer) {
    patch.call(this, sh, renderer);
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <map_fragment>',
        `
    vec2 dbFinish = texture2D(map,vMapUv).rg * 2.0;
    ${sawn ? rings : ''}
    diffuseColor.rgb *= dbFinish.r;
   `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
    float roughnessFactor = clamp(roughness*dbFinish.g,0.175,1.0);
   `
      );
  };
  m.customProgramCacheKey = function () {
    return key.call(this) + (sawn ? '|sawn' : '|finish');
  };
}

export function finishWoodwork(materials, scans) {
  finishMaterial(materials.wood_floor, scans.boards);
  finishMaterial(materials.wood, scans.grain, !!materials.leather);
  finishMaterial(materials.stone, scans.stone);
  if (materials.leather) finishMaterial(materials.leather, scans.hide);
}
