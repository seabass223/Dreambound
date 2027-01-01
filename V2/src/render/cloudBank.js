import * as THREE from 'three';

// The broken layer of cumulus starts well above the observatory.
// Project the lower cloud bank into the sun, retaining the curvature
// of the sky near the horizon. Share anchor, scale and drift between
// the skydome, environment map, water and sunlit scene materials.
export const CLOUD_HEIGHT = 132;
const frequency = 0.183 / CLOUD_HEIGHT;
export const bank = {
  uWeather: { value: null },
  uCloudRay: { value: new THREE.Vector4() },
  uCloudCover: { value: 0 },
  uWeatherEye: { value: new THREE.Vector3() },
};

export function cloudProjection(eye, sun, elapsed, storm, underground) {
  const chord = 2 / (Math.sqrt(0.012 + sun.y * sun.y) + sun.y);
  const sx = sun.x * chord * frequency,
    sy = sun.z * chord * frequency;
  bank.uWeatherEye.value.copy(eye);
  bank.uCloudRay.value.set(
    sx,
    sy,
    0.82 + 0.00056 * 1.56 * elapsed + CLOUD_HEIGHT * sx,
    0.19 - 0.000219 * 1.56 * elapsed + CLOUD_HEIGHT * sy
  );
  // The later storm and lightning have their own incident lighting.
  // The moon, point lights and interior probes never see this mask.
  bank.uCloudCover.value =
    !underground && bank.uWeather.value?.isTexture
      ? THREE.MathUtils.smoothstep(sun.y, 0.16, 0.56) * (1 - storm)
      : 0;
}

export const BANK_SKY = /* glsl */ `
uniform vec3 uWeatherEye;
vec2 nearClouds(vec2 plane, vec2 drift) {
  vec2 projected = uWeatherEye.xz + plane * max(18., ${CLOUD_HEIGHT.toFixed(1)} - uWeatherEye.y);
  return projected * ${frequency.toFixed(12)} + drift*1.56 + vec2(.82,.19);
}
`;

export const BANK_LIGHT = /* glsl */ `
uniform sampler2D uWeather;
uniform vec4 uCloudRay;
uniform float uCloudCover;
float bankLight(vec3 p) {
  if(uCloudCover <= .001) return 1.;
  // One filtered sample on the surviving sunlit pixels. The coarse
  // mip averages the solar disc, smoothing the penumbra on small leaves
  // and preventing shimmering on distant islands.
  vec2 uv = p.xz * ${frequency.toFixed(12)} + uCloudRay.zw - uCloudRay.xy * p.y;
  vec2 mass = textureLod(uWeather,uv,2.24).gb;
  float cover = smoothstep(.395,.692,dot(mass,vec2(.75,.25)));
  return 1. + uCloudCover * (.061 - .64 * cover);
}
`;

// Inject after light selection. Keep Three's loop pragma and shadow
// evaluation intact. No new shader variants or render targets.
const solar = 'getDirectionalLightInfo( directionalLight, directLight );';
export const SOLAR_GLSL = THREE.ShaderChunk.lights_fragment_begin.replace(
  solar,
  solar + '\n        directLight.color *= projectedSun;'
);
