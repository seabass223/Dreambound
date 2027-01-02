import { FileLoader, ImageBitmapLoader, RedFormat, RGFormat, RGBAFormat, Texture, TextureLoader } from 'three';

// A texture's top mip for this device. Downloads, caches and saves always
// refer to the same full-size art. Keep data-dependent and readable charts
// intact, especially the island mask, elevator labels and wire diagrams.
const full =
  /^(lounge_(map|card|prints)|telescope_capture|bunker_decal|elevator_int_|tower_kit_albedo|cave_|.*_lm)/;
export const imageStats = { maps: 0, evictions: 0, reduced: 0, originalPixels: 0, loadedPixels: 0 };
let compact = false;
export function configureModelMaps(mobile) {
  compact = mobile;
}

// AO, bunker polish and elevator gloss read red only. Three's standard
// roughness maps and the terrain blends use green. Keep RG there so the
// native shader, custom blends and fallback materials use the same channel.
// Preserve the full source for CPU sampling and context restoration.
export function dataFormat(name) {
  if (/joinery\/.*-(?:finish|normal)\.webp$/.test(name)) return RGFormat;
  if (/_ao\.png$|bunker_floor_rough\.png$|elevator_int_specular\.png$/.test(name)) return RedFormat;
  // Three's tangent-space normal path reconstructs positive Z for
  // RGFormat. Use that path for unit-length paint, wood and metal
  // normals. The shed stores extra channels, the bunker uses length
  // for specular filtering, and terrain scans contain steep folds.
  // Those maps retain their full channels.
  if (
    /(?:^|\/)(?:deck_wood|elevator_ext|endprops_steel|gatehouse_(?:concrete|steel|paint)|mine_(?:wood|paint|rust)|tower_kit|walkstone)_normal\.png$/.test(
      name
    ) ||
    /(?:^|\/)(?:(?:landscape|painting)-normal\.webp|grey_plaster_nor_gl\.jpg|(?:astilbe|bracken|vinca)-normal\.jpg)$/.test(
      name
    ) ||
    /(?:^|\/)(?:gatehouse_grating_mask\.png|(?:astilbe|bracken|vinca)-mask\.jpg)$/.test(name)
  )
    return RGFormat;
  if (/_Rough\.webp$|walkstone_rough\.png$/.test(name)) return RGFormat;
  return RGBAFormat;
}

// These unflipped atlases took up to 77 ms to decode during texSubImage2D.
// Prepare desktop bitmaps in parallel with world loading. On phones leave
// the image backing stores reclaimable and prepare the local maps in transit.
const predecode =
  /^(?:cave_lm[01]|elevator_(?:ext|int)_albedo|shed_atlas|observatory_ao|mine_ao|lounge_(?:lm|map|rug|prints)|tower_kit_albedo|bunker_(?:lm|decal|floor|floor_rough))\.png$/;
const encoded = new WeakMap();
export class SurfaceMapLoader extends TextureLoader {
  async loadAsync(url, progress) {
    const file = url.split('/').pop();
    const papers = file === 'survey.webp';
    if ((papers || predecode.test(file)) && typeof createImageBitmap === 'function') {
      try {
        if (compact) {
          // Use one response for the ordinary image and later decodes.
          // The lift interior also passes through this queue at startup.
          if (!papers && !full.test(file)) return super.loadAsync(url, progress);
          const loader = new FileLoader(this.manager).setPath(this.path).setResponseType('blob');
          const blob = await loader.loadAsync(url, progress);
          const local = URL.createObjectURL(blob);
          try {
            const texture = await new TextureLoader(this.manager).loadAsync(local);
            encoded.set(texture.image, blob);
            return texture;
          } finally {
            URL.revokeObjectURL(local);
          }
        }
        const loader = new ImageBitmapLoader(this.manager).setPath(this.path);
        const texture = new Texture(await loader.loadAsync(url));
        texture.flipY = false;
        texture.needsUpdate = true;
        return texture;
      } catch {
        // Some browsers only support a subset of bitmap sources and options.
      }
    }
    return super.loadAsync(url, progress);
  }
}

// Limit simultaneous full-size decodes. Transfer resized bitmaps directly
// to WebGL where supported, saving canvas backing stores.
let jobs = 0;
const waiting = [];
export class ModelMapLoader extends SurfaceMapLoader {
  async loadAsync(url, progress) {
    if (compact && jobs >= 6) await new Promise((r) => waiting.push(r));
    jobs++;
    try {
      const file = url.split('/').pop();
      const t = await super.loadAsync(url, progress);
      const limit = full.test(file) ? Infinity : /normal|rough/.test(file) ? 512 : 1024;
      await fitMap(t, compact ? limit : Infinity);
      t.format = dataFormat(file);
      const group = owners.find(([, pattern]) => pattern.test(file));
      return group ? localMap(group[0], t) : t;
    } finally {
      jobs--;
      waiting.shift()?.();
    }
  }
}

// The head of the landing queue owns at most one temporary bitmap. A
// decode from an HTMLImageElement can block the calling thread even when
// the API returns a promise. Decode from the compressed response instead.
export function mapUpload(renderer) {
  let pending;
  function cancel() {
    pending?.bitmap?.close();
    pending = null;
  }
  async function decode(job, blob) {
    try {
      const image = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      if (pending === job && image.width === job.source.width && image.height === job.source.height)
        job.bitmap = image;
      else image.close();
    } catch {
      // Unsupported options or memory pressure leave the original usable.
    }
    job.ready = true;
  }
  function step(texture) {
    const source = texture.image;
    const blob = encoded.get(source);
    if (pending && (pending.source !== source || texture.flipY || texture.premultiplyAlpha)) cancel();
    if (!blob || texture.flipY || texture.premultiplyAlpha) {
      renderer.initTexture(texture);
      return true;
    }
    if (!pending) {
      pending = { source, start: performance.now(), frames: 0 };
      decode(pending, blob);
    }
    // Never hold up the rest of a short ride for a stalled decoder.
    if (!pending.ready && ++pending.frames <= 16 && performance.now() - pending.start < 250) return false;
    try {
      if (pending.bitmap) texture.image = pending.bitmap;
      renderer.initTexture(texture);
    } finally {
      // The GPU has its own copy. Keep the original for context restore.
      texture.image = source;
      cancel();
    }
    return true;
  }
  return { step, cancel };
}

async function resizedBitmap(src, width, height, flip = false) {
  if (typeof createImageBitmap !== 'function') return;
  try {
    const bm = await createImageBitmap(src, {
      resizeWidth: width,
      resizeHeight: height,
      imageOrientation: flip ? 'flipY' : 'none',
      premultiplyAlpha: 'none',
      resizeQuality: 'high',
    });
    if (bm.width === width && bm.height === height) return bm;
    bm.close();
  } catch {
    // Older Safari supports fewer bitmap options.
  }
}

// The same lettering is read at arm's length and seen from the next
// island. Give the telescope its own top mip on touch. Its GPU copy can
// leave with the observatory, independently of the full catwalk texture.
export async function telescopeMap(t) {
  if (!compact || t.image.width <= 1024) return;
  const image = await resizedBitmap(encoded.get(t.image) || t.image, 1024, 1024);
  if (!image) return;
  const map = new Texture(image);
  map.flipY = false;
  map.colorSpace = t.colorSpace;
  map.anisotropy = t.anisotropy;
  map.needsUpdate = true;
  return localMap('mountain', map);
}

export async function fitMap(t, limit, flip = false) {
  const src = t.image;
  imageStats.maps++;
  imageStats.originalPixels += src.width * src.height;
  if (Math.max(src.width, src.height) > limit) {
    const k = limit / Math.max(src.width, src.height);
    const width = Math.round(src.width * k),
      height = Math.round(src.height * k);
    let image = await resizedBitmap(src, width, height, flip);
    if (!image) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const g = c.getContext('2d');
      if (g) {
        g.imageSmoothingQuality = 'high';
        g.drawImage(src, 0, 0, width, height);
        image = c;
      }
    }
    if (image) {
      t.image = image;
      imageStats.reduced++;
    }
  }
  imageStats.loadedPixels += t.image.width * t.image.height;
  return t;
}

// Only local textures participate. The sky, floor, foliage, decals on
// distant proxies and lift interiors are shared and stay available. Keep
// the decoded source for an instant re-upload with no network dependency.
const groups = new Map(),
  live = new Set();
const owners = [
  ['cave', /^cave_/],
  ['lounge', /^lounge_/],
  ['tower', /^(tower_|bunker_)/],
  ['mountain', /^(telescope_|shed_|observatory_|mine_)/],
  ['rocks', /^(endprops_|gatehouse_)/],
  ['dome', /^(deck_|cabin_|postcard)/],
];
export function localMap(area, texture) {
  if (!compact || !texture || groups.has(texture)) return texture;
  groups.set(texture, area);
  const notify = texture.onUpdate;
  texture.onUpdate = function (t) {
    live.add(texture);
    notify?.call(this, t);
  };
  return texture;
}

// Release the old context's listeners before the next texture eviction.
// The CPU images and ownership groups survive for the return journey.
export function resetMaps() {
  for (const t of live) t.dispose();
  live.clear();
}

// A surface used in more than one area can stay resident between them.
// Owners still share the one WebGL texture and one restoration callback.
const shared = new WeakMap();
export function shareMap(area, t) {
  if (compact && groups.has(t)) {
    if (!shared.has(t)) shared.set(t, new Set());
    shared.get(t).add(area);
  }
  return t;
}
export function ownsMap(t, area) {
  return !groups.has(t) || groups.get(t) === area || !!shared.get(t)?.has(area);
}

export function stageMaps(area, seen, queue) {
  if (!compact) return;
  for (const t of live) {
    if (ownsMap(t, area)) continue;
    t.dispose();
    seen.delete(t);
    live.delete(t);
    imageStats.evictions++;
  }
  // Include lightmaps, overlays and atlases supplied by custom uniforms.
  // Upload only maps used during normal landing views in the first pass.
  // The remaining local textures are warmed later in the same ride.
  for (const t of groups.keys()) {
    if (!ownsMap(t, area) || live.has(t) || queue.includes(t) || !t.image) continue;
    queue.push(t);
  }
}
