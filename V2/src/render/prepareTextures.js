import { once, tex } from './textures.js';

function bake(keys) {
  const worker = new Worker(new URL('./textureBake.worker.js', import.meta.url), { type: 'module' });
  return new Promise((resolve) => {
    const finish = () => {
      worker.terminate();
      resolve();
    };
    worker.onerror = finish;
    worker.onmessageerror = finish;
    worker.onmessage = ({ data }) => {
      if (!data) return finish();
      const { key, maps } = data;
      const layers = {};
      for (const [layer, pixels] of Object.entries(maps)) {
        const c = document.createElement('canvas');
        c.width = pixels.width;
        c.height = pixels.height;
        c.getContext('2d').putImageData(pixels, 0, 0);
        layers[layer] = tex(c, { srgb: layer === 'map' });
      }
      once(key, () => layers);
    };
    worker.postMessage(keys);
  });
}

export async function prepareTextures() {
  // The original synchronous generators always remain available. Leave a
  // core for model decompression on lower-end devices.
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return;
  const keys = [
    'flagstone',
    'metal',
    'jute',
    'wood',
    'hexTile',
    'limewash',
    'concrete',
    'zellige',
    'domePanels',
    'marble',
    'weave',
    'treadPlate',
    'brushed',
  ];
  const n = navigator.hardwareConcurrency >= 4 ? 2 : 1;
  try {
    await Promise.all(Array.from({ length: n }, (_, i) => bake(keys.filter((_, j) => j % n === i))));
  } catch {
    /* Content security policy may prohibit workers. */
  }
}
