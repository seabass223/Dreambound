// Run the unchanged deterministic procedural recipes while the models load.
// Transfer RGBA buffers. This avoids premultiplication/flipY differences
// between ImageBitmap, CanvasTexture and the original DOM canvas.
import { Textures } from './textures.js';

self.onmessage = ({ data: keys }) => {
  for (const key of keys) {
    const maps = {},
      buffers = [];
    for (const [layer, t] of Object.entries(Textures[key]())) {
      const c = t.image;
      const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      maps[layer] = pixels;
      buffers.push(pixels.data.buffer);
    }
    self.postMessage({ key, maps }, buffers);
  }
  self.postMessage(null);
};
