import * as THREE from 'three';

// Root occlusion has a much shorter wavelength than the terrain (one
// vertex every 1-2 m). Rasterise the stamped footprints once, at about
// 20-30 cm per sample. All islands fit in a two-channel, mipmapped map.
// R is dark beneath the folded leaves, G grades the turf into the edge
// of each colony. Empty gutters prevent overlap in the distant mips.
const w = 1152,
  h = 1040;
const packing = {
  dome: [0, 0, 512],
  rocks: [512, 0, 464],
  mountain: [0, 512, 528],
  tower: [528, 512, 424],
  end: [956, 528, 192],
};

export function coverMap(stacks, meadow, forest, instances = []) {
  const pixels = new Uint8Array(w * h * 2);
  const frames = {};
  for (const [key, stack] of Object.entries(stacks)) {
    const [left, top, n] = packing[key];
    const pitch = (n - 10) / (stack.r * 2.27);
    const ox = left + n * 0.5 - stack.cx * pitch,
      oz = top + n * 0.5 - stack.cz * pitch;
    const window = new THREE.Vector4(pitch / w, pitch / h, ox / w, oz / h);
    frames[key] = { stack, window, pitch, ox, oz };
  }
  const regions = Object.values(frames);
  let current;
  const stamp = (x, z, rx, rz, ax, az, dark, green) => {
    if (
      !current ||
      Math.abs(current.stack.cx - x) > current.stack.r * 1.14 ||
      Math.abs(current.stack.cz - z) > current.stack.r * 1.14
    ) {
      current = regions.find((f) => Math.hypot(f.stack.cx - x, f.stack.cz - z) < f.stack.r * 1.14);
      if (!current) return;
    }
    const { pitch, ox, oz } = current;
    const u = x * pitch + ox - 0.5,
      v = z * pitch + oz - 0.5;
    const r = Math.max(rx, rz) * pitch;
    const sx = 1 / (rx * pitch),
      sz = 1 / (rz * pitch);
    const x0 = Math.max(0, Math.ceil(u - r)),
      x1 = Math.min(w - 1, Math.floor(u + r));
    for (let j = Math.max(0, Math.ceil(v - r)), end = Math.min(h - 1, Math.floor(v + r)); j <= end; j++) {
      const b = j - v;
      for (let i = x0; i <= x1; i++) {
        const a = i - u;
        const xx = (a * ax + b * az) * sx,
          zz = (b * ax - a * az) * sz;
        const t = 1 - xx * xx - zz * zz;
        if (t <= 0) continue;
        const k = (i + j * w) * 2;
        pixels[k] += Math.round((255 - pixels[k]) * (t * t * t * t) * dark);
        pixels[k + 1] += Math.round((255 - pixels[k + 1]) * t * t * green);
      }
    }
  };
  const a = meadow.matrices;
  for (let i = 0; i < meadow.n; i++) {
    if (meadow.skip[i]) continue;
    const p = i * 16;
    const size = Math.hypot(a[p], a[p + 2]);
    if (size < 0.042) continue;
    const s = Math.max(0.45, size);
    stamp(
      a[p + 12],
      a[p + 14],
      1.105 * s,
      0.965 * s,
      a[p] / size,
      a[p + 2] / size,
      0.92,
      Math.min(1, 0.4 + 0.51 * a[p + 5])
    );
  }
  for (const kind of ['broadleaf', 'pine', 'shrub']) {
    const bush = kind === 'shrub';
    for (const { x, z, scale } of forest.items[kind]) {
      const s = scale * (bush ? 1.47 : 1.3);
      stamp(x, z, s, s, 1, 0, bush ? 0.58 : 0.91, bush ? 0.22 : 0);
    }
  }
  // Include creek cobbles and field stones after the path clearances
  // have been applied. Gravel below the map's resolution can be skipped.
  for (const group of instances) {
    if (!/^stones\d/.test(group.name) && group.name !== 'floor:stone') continue;
    const m = group.matrices;
    for (let i = 0; i < group.n; i++) {
      if (group.skip[i]) continue;
      const p = 16*i;
      const s = Math.hypot(m[p], m[p+2]);
      if (s < .12) continue;
      stamp(m[p+12], m[p+14], 2.04*s, 1.85*s, m[p]/s, m[p+2]/s, .96, 0);
    }
  }
  const texture = new THREE.DataTexture(pixels, w, h, THREE.RGFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipMapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  texture.name = 'meadow shade';
  return { texture, frames };
}

export function applyCover(stacks, grass, forest, instances) {
  const { texture, frames } = coverMap(stacks, grass, forest, instances);
  for (const { stack, window } of Object.values(frames)) {
    const mesh = stack.capMesh,
      base = mesh.material,
      mat = base.clone();
    const key = base.customProgramCacheKey;
    mat.customProgramCacheKey = () => key.call(base) + '|meadow';
    mat.onBeforeCompile = (sh, r) => {
      base.onBeforeCompile(sh, r);
      sh.uniforms.uCover = { value: texture };
      sh.uniforms.uCoverWindow = { value: window };
      sh.fragmentShader =
        'uniform sampler2D uCover; uniform vec4 uCoverWindow;\n' +
        sh.fragmentShader
          .replace(
            'vec3 groundAlbedo = mix(turf,mulch,blend);',
            `
          vec2 colonies = texture2D(uCover,vFogWorld.xz*uCoverWindow.xy+uCoverWindow.zw).rg;
          // Fine damp moss takes over the litter at the roots.
          float green = smoothstep(.11,.93,colonies.y+.55*(grassSample.g-.16));
          blend *= 1.-.68*green;
          vec3 groundAlbedo = mix(turf,mulch,blend);
          groundAlbedo *= mix(vec3(.91,.852,.84),vec3(.69,.96,.84),green);`
          )
          .replace('fallen*.84', 'fallen*(.69-.51*green)')
          .replace(
            'diffuseColor.rgb*=groundAlbedo',
            `
            // At a distance the shade merges into a cooler undergrowth
            // colour. No distance discontinuity when a tuft fades out.
            float closeRoot=1.-smoothstep(19.,48.,length(vViewPosition));
            float penumbra=clamp((colonies.x*.81+.19*colonies.y)*(.59+.41*closeRoot),0.,1.);
            groundAlbedo*=mix(vec3(1.),vec3(.21,.28,.33),penumbra);
            diffuseColor.rgb*=groundAlbedo`
          );
    };
    mesh.material = mat;
  }
}
