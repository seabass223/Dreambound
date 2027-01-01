import * as THREE from 'three';
import { unpackModel } from '../core/unpack.js';
import { localMap } from './modelMaps.js';

// One 64 px cubemap, already convolved into Three's roughness levels.
// A four-byte RGB9_E5 texel retains highlights above 1 in linear space.
// No camera, convolution or added render pass runs during play.
export function roomAtlas(bytes) {
  const width = 336,
    height = 256;
  if (bytes.byteLength !== width * height * 4) throw new Error('Incomplete room reflection');
  const data = new Uint32Array(bytes);
  const map = new THREE.DataTexture(data, width, height, THREE.RGBFormat, THREE.UnsignedInt5999Type);
  map.name = 'observatory:interior';
  map.mapping = THREE.CubeUVReflectionMapping;
  map.colorSpace = THREE.LinearSRGBColorSpace;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export async function loadRoomAtlas(base) {
  const response = await fetch(base + 'observatory.bin');
  if (!response.ok) throw new Error('Missing room atlas');
  const body = await response.arrayBuffer();
  return localMap('mountain', roomAtlas(await (unpackModel(body) || body)));
}
