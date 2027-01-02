import { fitMap, localMap, dataFormat, shareMap, SurfaceMapLoader } from './modelMaps.js';
import { GLTFLoader } from './gltf.js';
import * as THREE from 'three';

// Keep the old procedural materials as the offline dev / headless fallback.
// Data maps are linear, with OpenGL (+Y) tangent-space normals.
export const scans = {};
export async function loadScans(compact = false) {
  const loader = new SurfaceMapLoader().setPath(import.meta.env.BASE_URL + 'pbr/');
  async function load(file, srgb, repeat) {
    const t = await loader.loadAsync(file);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    else t.format = dataFormat(file);
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = repeat ? 4 : 2;
    // Apply the flip during ImageBitmap creation for these world-space
    // textures. Bitmap uploads ignore WebGL's UNPACK_FLIP_Y_WEBGL flag.
    if (compact && /nor_gl|_Rough|forest_floor|grey_plaster|japanese_hackberry|pine_bark/.test(file))
      await fitMap(t, 512, true);
    return t;
  }
  const pbr = async (key, asset) => {
    const [map, normal, rough] = await Promise.all([
      load(asset + '_Diffuse.jpg', true, true),
      load(asset + '_nor_gl.jpg', false, true),
      load(asset + '_Rough.webp', false, true),
    ]);
    scans[key] = { map, normal, rough };
  };
  const canvas = async (key) => {
    const l = new THREE.TextureLoader().setPath(import.meta.env.BASE_URL + 'canvas/');
    const [map, normal] = await Promise.all(
      ['map', 'normal'].map((layer) => l.loadAsync(key + '-' + layer + '.webp'))
    );
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = normal.anisotropy = 8;
    normal.format = dataFormat(key + '-normal.webp');
    if (compact) await fitMap(normal, 512, true);
    scans[key] = { map: localMap('dome', map), normal: localMap('dome', normal) };
  };
  await Promise.allSettled([
    ...['boards', 'grain', 'stone', 'hide'].map(async (key) => {
      const [map, normal] = await Promise.all(
        ['finish', 'normal'].map(async (layer) => {
          const t = await load('joinery/' + key + '-' + layer + '.webp', false, true);
          await fitMap(t, compact ? 512 : Infinity, true);
          localMap('dome', t);
          if (key !== 'hide') shareMap('mountain', t);
          return t;
        })
      );
      map.name = key;
      // Linear variation normalized to 1 in the encoder. Far geometry
      // carries only the tint, never the roughness in the green channel.
      map.userData.neutralLuma = true;
      if (key === 'stone') for (const t of [map, normal]) t.repeat.set(0.59, 0.59);
      if (key === 'boards') for (const t of [map, normal]) t.repeat.set(1.6, 1);
      scans[key] = { map, normal };
    }),
    loadWoodland(compact),
    load('survey.webp', true, false).then(async (map) => {
      map.anisotropy = 8;
      map.name = 'observatory papers';
      map.flipY = false;
      scans.survey = localMap('mountain', map);
    }),
    load('console.webp', false, false).then(async (map) => {
      // Full-width line art on the instrument used to operate the telescope.
      // Retain the three masks through the phone's mip chain as well.
      map.anisotropy = 4;
      map.name = 'observatory dial plate';
      scans.console = localMap('mountain', map);
    }),
    load('thatch.webp', true, false).then(async (map) => {
      if (compact) await fitMap(map, 768, true);
      scans.thatch = map;
    }),
    load('spruce.webp', true, false).then(async (map) => {
      if (compact) await fitMap(map, 1024, true);
      map.anisotropy = 4;
      scans.spruce = map;
    }),
    new THREE.TextureLoader().loadAsync(import.meta.env.BASE_URL + 'canvas/herbarium.webp').then((map) => {
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      scans.herbarium = { map: localMap('dome', map), normal: null };
    }),
    canvas('painting'),
    canvas('landscape'),
    pbr('ground', 'leafy_grass'),
    pbr('forest', 'forest_leaves_02'),
    pbr('rock', 'rock_face_03'),
    pbr('aspen', 'japanese_hackberry_bark'),
    pbr('river', 'ganges_river_pebbles'),
    load('forest_floor_Diffuse.jpg', true, true).then((map) => {
      scans.litter = map;
    }),
    pbr('bark', 'pine_bark'),
    pbr('plaster', 'grey_plaster'),
    ...['needles', 'leaves', 'grass', 'fern', 'pine-far', 'broadleaf-far'].map(async (k) => {
      scans[k] = await load(k + '.webp', true, false);
    }),
  ]);
}

// Models and texture sets are optional in developer checkouts. A failed
// download leaves the procedural woodland in place and the path unchanged.
async function loadWoodland(compact) {
  const { scene } = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'models/woodland.glb');
  const loader = new THREE.TextureLoader().setPath(import.meta.env.BASE_URL + 'pbr/woodland/');
  const kit = {};
  async function layer(key, type) {
    const texture = await loader.loadAsync(key + '-' + type + '.jpg');
    texture.flipY = false;
    texture.anisotropy = 2;
    if (type === 'map') texture.colorSpace = THREE.SRGBColorSpace;
    else texture.format = dataFormat(key + '-' + type + '.jpg');
    // Leaves subtend only a small part of a phone display. Keep full-size
    // detail on the rocks and avoid retaining two copies of each image.
    return fitMap(texture, compact && (key !== 'outcrop' || type === 'normal') ? 512 : Infinity);
  }
  await Promise.all(
    ['bracken', 'outcrop', 'stump', 'astilbe', 'vinca', 'roots'].map(async (name) => {
      const plant = ['bracken', 'astilbe', 'vinca'].includes(name);
      const [map, normalMap, alphaMap] = await Promise.all([
        layer(name, 'map'),
        layer(name, 'normal'),
        plant ? layer(name, 'mask') : null,
      ]);
      kit[name] = { geometry: scene.getObjectByName(name).geometry, map, normalMap, alphaMap };
    })
  );
  scans.woodland = kit;
}
