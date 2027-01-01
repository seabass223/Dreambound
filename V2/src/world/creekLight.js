import * as T from 'three';
import { scans } from '../render/scans.js';
import { localMap } from '../render/modelMaps.js';

// A row follows the creek down the mountain. Columns wrap in azimuth,
// slices climb the sky in elevation. Interpolate between views on the
// stream centreline. Only coverage is baked. Sky, light and subsequent
// changes to the cliff, waterfall or player ripples remain live.
const COLUMNS = 192,
  ROWS = 48;
const TAU = Math.PI * 2;
const alt = (y, r) => Math.atan2(y, r) * ((ROWS * 4) / TAU);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

function mask(map) {
  if (!map) return;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const surface = c.getContext('2d');
  surface.drawImage(map.image, 0, 0, 256, 128);
  return surface.getImageData(0, 0, 256, 128).data;
}

export function creekCanopy({ stack, points, forest, masks, size = 2 }) {
  const levels = Math.ceil((points.length - 1) / size) + 1;
  const stride = 2 * COLUMNS * ROWS,
    pixels = new Uint8Array(stride * levels);
  const trees = [];
  for (const [kind, w, h] of [
    ['pine', 8.5, 13],
    ['broadleaf', 10.5, 10.6],
  ]) {
    const cover = masks[kind];
    if (!cover) continue;
    for (const { x, y, z, scale, rotY } of forest.items[kind]) {
      if (Math.hypot(x - stack.cx, z - stack.cz) > stack.r * 1.18) continue;
      const warm = kind !== 'pine' && Math.sin(x * 3.1 + z * 19) * 0.5 + Math.cos(z * 0.25) * 0.5 > 0.16;
      trees.push({ x, y: y - 0.1 - 0.25 * scale, z, w: w * scale, h: h * scale, rotY, warm, cover });
    }
  }
  const headings = Array.from({ length: COLUMNS }, (_, i) => {
    const a = ((i + 0.5) / COLUMNS - 0.5) * TAU;
    return { x: Math.cos(a), z: Math.sin(a) };
  });
  let filled = 0;
  for (let slice = 0; slice < levels; slice++) {
    const base = slice * stride;
    const p = points[Math.min(points.length - 1, size * slice)];
    // Capture the silhouette of the actual triangulated banks. In the
    // lee of hills a dark reflection can extend well above a level lip.
    for (let u = 0; u < COLUMNS; u++) {
      const direction = headings[u];
      let rise = 0;
      for (const d of [2.85, 4.6, 8.2, 17]) {
        const y = stack.heightAt(p.x + direction.x * d, p.z + direction.z * d);
        if (y !== null) rise = Math.max(rise, (y - p.y) / d);
      }
      const end = clamp(alt(rise, 1), 0, ROWS);
      for (let j = 0; j < end; j++) {
        const k = base + 2 * (j * COLUMNS + u);
        pixels[k] = Math.round(clamp(end - j, 0, 1) * 241);
        pixels[k + 1] = Math.round(pixels[k] * 0.22);
      }
    }
    for (const { x, y, z, w, h, rotY, warm, cover } of trees) {
      const dx = x - p.x,
        dz = z - p.z;
      const range = Math.hypot(dx, dz);
      if (range > 43 || range < 0.8) continue;
      const a = Math.atan2(dz, dx),
        centre = (a / TAU + 0.5) * COLUMNS;
      const side = Math.abs(Math.cos(a + rotY)) > 0.707 ? 128 : 0;
      const r = (Math.atan2(0.5 * w, range) * COLUMNS) / TAU;
      const strength = 1 - 0.73 * T.MathUtils.smoothstep(range, 22, 43);
      for (let col = Math.floor(centre - r); col < centre + r; col++) {
        const angle = ((col + 0.5 - centre) * TAU) / COLUMNS;
        const ix = 128 * (0.5 + (Math.tan(angle) * range) / w);
        if (ix < 0 || ix >= 128) continue;
        const d = range / Math.cos(angle);
        const u = (col + COLUMNS) % COLUMNS;
        const bottom = clamp(Math.floor(alt(y - p.y, d)), 0, ROWS);
        const top = clamp(Math.ceil(alt(y + h - p.y, d)), 0, ROWS);
        for (let j = bottom; j < top; j++) {
          const sample = p.y + d * Math.tan(((j + 0.5) * TAU) / (4 * ROWS));
          const iy = (128 * (y + h - sample)) / h;
          if (iy < 0 || iy >= 128) continue;
          const pixel = 4 * (256 * Math.floor(iy) + side + Math.floor(ix));
          const alpha = Math.round(strength * cover[pixel + 3]);
          const k = base + 2 * (j * COLUMNS + u);
          if (alpha > pixels[k]) {
            pixels[k] = alpha;
            pixels[k + 1] = warm ? alpha : 0;
            filled++;
          }
        }
      }
    }
  }
  const volume = new T.Data3DTexture(pixels, COLUMNS, ROWS, levels);
  volume.format = T.RGFormat;
  volume.wrapS = T.RepeatWrapping;
  volume.minFilter = volume.magFilter = T.LinearFilter;
  volume.needsUpdate = true;
  volume.name = 'creek reflection';
  return { volume, levels, trees: trees.length, filled };
}

export function shadeCreek(mesh, stack, points, forest) {
  const masks = { pine: mask(scans['pine-far']), broadleaf: mask(scans['broadleaf-far']) };
  const { volume, levels } = creekCanopy({ stack, points, forest, masks });
  const columns = mesh.geometry.userData.columns;
  const station = new Float32Array(columns * points.length);
  for (let i = 0; i < points.length; i++) station.fill((0.5 + i * 0.5) / levels, i * columns, (i + 1) * columns);
  mesh.geometry.setAttribute('aStation', new T.BufferAttribute(station, 1));
  const mat = mesh.material;
  const apply = mat.onBeforeCompile;
  localMap('rocks', volume);
  mat.onBeforeCompile = (sh, r) => {
    apply(sh, r);
    sh.uniforms.uTrees = { value: volume };
    sh.vertexShader =
      'attribute float aStation; varying float vStation;\n' +
      sh.vertexShader.replace('vWDepth = aDepth;', 'vStation=aStation; vWDepth = aDepth;');
    sh.fragmentShader =
      'uniform highp sampler3D uTrees; varying float vStation;\n' +
      sh.fragmentShader.replace(
        'float cover=max(max(rock,spray),tree);',
        `
        float cover=max(max(rock,spray),tree);
        // Compensate for the half width of the channel, projecting to
        // a treeline 9.5 m from the near pool. The map wraps in azimuth.
        vec3 bankDir=normalize(R+vec3(-vCurrent.y,0.,vCurrent.x)*vFlowUv.y*.23158);
        float azimuth=atan(bankDir.z,bankDir.x)*.159154943+.5;
        float elevation=asin(clamp(bankDir.y,-1.,1.))*.63661977;
        vec2 grove=texture(uTrees,vec3(azimuth,elevation,vStation)).rg;
        vec3 leaves=mix(vec3(.047,.092,.056),vec3(.147,.071,.029),grove.g);
        leaves*=.68+.52*smoothstep(0.,.52,elevation);
        colour=mix(colour,leaves,1.-cover);
        cover=max(cover,grove.r);
      `
      );
  };
  mat.customProgramCacheKey = () => 'db:creek-canopy';
}
