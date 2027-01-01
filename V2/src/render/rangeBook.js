// Optional cooked levels of detail for the largest static models. They
// index the original vertices. A change in topology or position misses
// the cache and the game computes the normal ranges as it always does.
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { unpackModel } from '../core/unpack.js';

// Match exactly the same vertex order and winding in a meshopt GLB, where
// each triangle can start on any one of its three vertices. Allow tiny
// cross-platform differences in the final model-space transform.
export function identify(g, kind = 'shadow') {
  const { position: p, aPart: art } = g.attributes,
    ids = g.index.array;
  let at = 0,
    edges = 0;
  for (let i = 0; i < p.count; i++) {
    at = (Math.imul(31, at) + (Math.round(p.getX(i) * 1024) | 0)) | 0;
    at = (Math.imul(31, at) + (Math.round(p.getY(i) * 1024) | 0)) | 0;
    at = (Math.imul(31, at) + (Math.round(p.getZ(i) * 1024) | 0)) | 0;
    if (art) at = (Math.imul(31, at) + art.getX(i)) | 0;
  }
  for (let i = 0; i < ids.length; i += 3) {
    const a = ids[i],
      b = ids[i + 1],
      c = ids[i + 2];
    const k = a <= b && a <= c ? 0 : b <= c ? 1 : 2;
    edges = (Math.imul(31, edges) + ids[i + k]) | 0;
    edges = (Math.imul(31, edges) + ids[i + ((k + 1) % 3)]) | 0;
    edges = (Math.imul(31, edges) + ids[i + ((k + 2) % 3)]) | 0;
  }
  return [p.count, ids.length, at, edges, kind].join('/');
}

const VERSION = 2;
export function unpackRanges(bytes) {
  const view = new DataView(bytes);
  const length = view.getUint32(0, true);
  if (!length || length > bytes.byteLength - 4 || length > 262144) throw Error('Incomplete geometry directory');
  const table = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, length)));
  if (table.version !== VERSION || !Array.isArray(table.models)) throw Error('Geometry directory version');
  const models = new Map();
  let pos = 4 + length;
  for (const model of table.models) {
    const { points, full, levels, key } = model;
    if (
      !Number.isSafeInteger(points) ||
      points < 3 ||
      points > 500000 ||
      !Number.isSafeInteger(full) ||
      full < 3 ||
      full > 3000000 ||
      !Array.isArray(levels) ||
      !levels.length ||
      levels.length > 5 ||
      !key.startsWith(points + '/' + full + '/')
    )
      throw Error('Invalid geometry entry');
    const groups = models.get(full) || new Map();
    if (groups.has(key)) throw Error('Duplicate geometry entry');
    for (const level of levels) {
      const { count, span, metres } = level;
      if (
        !Number.isSafeInteger(count) ||
        count % 3 ||
        count < 3 ||
        count > full ||
        !Number.isSafeInteger(span) ||
        span < 1 ||
        !Number.isFinite(metres) ||
        metres < 0 ||
        metres > 1
      )
        throw Error('Invalid geometry detail');
      level.data = new Uint8Array(bytes, pos, span);
      pos += span;
    }
    groups.set(key, model);
    models.set(full, groups);
  }
  if (pos !== bytes.byteLength) throw Error('Unexpected trailing geometry');
  let used = 0;
  return {
    get used() {
      return used;
    },
    read(g, kind = 'shadow') {
      const group = models.get(g.index.count);
      if (!group) return;
      const id = identify(g, kind),
        record = group.get(id);
      if (!record) return;
      const { levels, points } = record;
      const data = levels.map((level) => {
        const indices = points <= 65535 ? new Uint16Array(level.count) : new Uint32Array(level.count);
        (record.ordered ? MeshoptDecoder.decodeIndexSequence : MeshoptDecoder.decodeIndexBuffer)(
          new Uint8Array(indices.buffer),
          indices.length,
          indices.BYTES_PER_ELEMENT,
          level.data
        );
        for (let i = 0; i < indices.length; i++) if (indices[i] >= points) throw Error('Invalid detail index');
        return { indices, metres: level.metres };
      });
      used++;
      return { low: data[0].indices, mid: data[1], wide: data[2] };
    },
  };
}

export async function loadRanges() {
  try {
    if (!MeshoptDecoder.supported) return null;
    const path = import.meta.env.BASE_URL + 'models/ranges.bin';
    const [response] = await Promise.all([fetch(path), MeshoptDecoder.ready]);
    if (!response.ok) return null;
    const raw = await response.arrayBuffer();
    return unpackRanges(await (unpackModel(raw) || raw));
  } catch {
    // Asset loading is optional: development builds can rebuild all levels.
    return null;
  }
}
