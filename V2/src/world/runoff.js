import * as T from 'three';
import { scans } from '../render/scans.js';
import { Rng } from '../core/rng.js';
import { patchMaterial, thinLeaf } from '../render/materials.js';

// Loose river gravel and the shallow fringe of watercress grow at the
// edge of the riffle. Fit stems to the *rendered* slope, then freeze:
// the camera culls these details independently of the resting animal.
export function bankMaterial() {
  const leaf = thinLeaf(
    patchMaterial(
      new T.MeshLambertMaterial({
        name: 'watercress and gravel',
        side: T.DoubleSide,
        vertexColors: true,
      }),
      { fadeDist: 6.9 }
    )
  );
  if (!scans.rock) return leaf;
  const shader = leaf.onBeforeCompile;
  leaf.customProgramCacheKey = () => 'db:watercress';
  leaf.onBeforeCompile = (sh, r) => {
    shader(sh, r);
    sh.uniforms.stone = { value: scans.rock.map };
    sh.vertexShader =
      'attribute vec3 mineral; varying vec3 vMineral;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
           vMineral=mineral;
       `
      );
    sh.fragmentShader =
      'uniform sampler2D stone; varying vec3 vMineral;\n' +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
           vec2 slope=vec2(vFogWorld.y*.34,-vFogWorld.y*.72);
           vec2 st=vFogWorld.xz*3.4+slope;
           vec2 dx=dFdx(st),dy=dFdy(st);
           float fade=1.-smoothstep(.06,.135,fwidth(vMineral.y));
           if(vMineral.z>.5) {
             vec3 rock=textureGrad(stone,st,dx,dy).rgb;
             diffuseColor.rgb *= min(vec3(1.42), .16+rock*3.04);
           } else {
             float vein=1.-smoothstep(.06,.135,abs(vMineral.x));
             float sideVeins=.5+.5*cos(45.*vMineral.y+abs(vMineral.x)*4.);
             diffuseColor.rgb*=1.+fade*(.18*vein+.13*sideVeins);
           }
       `
      );
  };
  return leaf;
}

export function littoral(s, height, material) {
  const rng = new Rng(82901 + s.i * 113);
  const p = [],
    mineral = [],
    colors = [],
    faces = [];
  const { shelf, nx, nz } = s;
  const v = (x, y, z, c, light = 1, lateral = 0, uv = 0) => {
    mineral.push(lateral, uv, c === rock ? 1 : 0);
    p.push(x, y, z);
    colors.push(c.r * light, c.g * light, c.b * light);
    return p.length / 3 - 1;
  };
  const point = (x, z) => height(shelf.x + nz * x + nx * z, shelf.z - nx * x + nz * z) - shelf.y;
  const green = new T.Color(),
    light = new T.Color(),
    rock = new T.Color();
  const palette = [0x77736a, 0x494139, 0x5e635b, 0x9c7c54, 0xb6a18c, 0x727477, 0x655453, 0x87796d];
  const gravel = (x, y, z, r, axis, cross) => {
    const a = rng.next() * 6.28,
      sn = Math.sin(a),
      cs = Math.cos(a);
    const ry = r * rng.float(0.35, 0.77),
      rz = r * rng.float(0.48, 1.08),
      base = p.length / 3;
    const glint = rng.float(0.57, 0.91);
    rock.setHex(rng.pick(palette)).multiplyScalar(glint);
    const tip = v(x, y + ry, z, rock, 1);
    for (let i = 0; i < 6; i++) {
      const t = (i * Math.PI) / 3,
        scale = rng.float(0.83, 1.12);
      const xx = scale * r * Math.cos(t),
        zz = scale * rz * Math.sin(t);
      const dx = xx * cs - zz * sn,
        dz = xx * sn + zz * cs;
      v(
        x + dx * 0.83,
        y + 0.57 * ry + rng.float(-0.1, 0.15) * ry + axis * dz + cross * dx,
        z + dz * 0.83,
        rock,
        rng.float(0.68, 0.99)
      );
      v(x + dx, y - ry * 0.78 + axis * dz + cross * dx, z + dz, rock, 0.25);
      const j = base + 1 + 2 * i,
        k = base + 1 + 2 * ((i + 1) % 6);
      faces.push(tip, k, j, j, k, k + 1, j, k + 1, j + 1);
    }
  };
  function leaf(x, y, z, angle, len, w, h, tip, seed) {
    const c = Math.cos(angle),
      sn = Math.sin(angle);
    const bend = rng.float(-0.23, 0.23);
    const begin = v(x, y, z, green, 0.37);
    let prev = begin;
    for (let j = 1; j <= 3; j++) {
      const t = [0, 0.39, 0.77, 0.983][j],
        dx = len * t,
        dz = dx * bend * t;
      const width = w * (seed ? [0, 0.65, 1, 0.54] : [0, 1, 0.54, 0.17])[j];
      const a = x + c * dx - sn * dz,
        b = z + sn * dx + c * dz;
      const up = y + h * t + t * (1 - t) * tip;
      const l = 0.43 + 0.54 * t;
      const edge = v(a + sn * width, up + width * 0.24, b - c * width, green, l, -1, t);
      v(a, up, b, light, l, 0, t);
      v(a - sn * width, up + width * 0.48, b + c * width, green, l * 1.02, 1, t);
      if (j === 1) faces.push(begin, edge + 1, edge, begin, edge + 2, edge + 1);
      else
        for (let i = 0; i < 2; i++)
          faces.push(prev + i, edge + i + 1, edge + i, prev + i, prev + i + 1, edge + i + 1);
      prev = edge;
    }
    const end = v(x + c * len - sn * len * bend, y + h, z + sn * len + c * len * bend, light, 1.08, 0, 1);
    faces.push(prev, end, prev + 1, prev + 1, end, prev + 2);
  }
  const sites = [];
  for (let i = 0; i < 143; i++) {
    const x = rng.float(-0.78, 0.78),
      z = rng.float(-0.47, 0.51);
    // Leave the centre, flight corridor and front of the ledge clear.
    const mask = x * x + z * z;
    if (mask < 0.033 || mask > 0.62 || (z > 0 && Math.abs(x) < 0.151)) continue;
    const y = point(x, z);
    if (!Number.isFinite(y) || Math.abs(y) > 0.58) continue;
    const radius = rng.float(0.009, 0.043);
    if (sites.some(([a, b, r]) => (a - x) ** 2 + (b - z) ** 2 < 0.71 * (r + radius) ** 2)) continue;
    const axis = T.MathUtils.clamp((point(x, z + radius) - y) / radius, -0.8, 0.8);
    const cross = T.MathUtils.clamp((point(x + radius, z) - y) / radius, -0.8, 0.8);
    gravel(x, y - 0.17 * radius, z, radius, axis, cross);
    sites.push([x, z, radius]);
  }
  for (let i = 0; i < 15; i++) {
    const sign = i % 2 ? -1 : 1;
    const baseX = sign * rng.float(0.173, 0.679),
      baseZ = rng.float(-0.495, 0.137);
    for (let j = 0; j < 4; j++) {
      const x = baseX + rng.float(-0.068, 0.068),
        z = baseZ + rng.float(-0.081, 0.081);
      const y = point(x, z);
      if (!Number.isFinite(y) || Math.abs(y) > 0.49 || x * x + z * z < 0.041 || y + shelf.y < s.water - 0.046)
        continue;
      const a = rng.next() * 6.28;
      const f = rng.float(0.49, 1.29);
      const rounded = i % 3 !== 2;
      const k = rounded ? 4 : 6;
      green.setHex(rng.pick(rounded ? [0x5b862f, 0x78a137, 0x586f24, 0x477633] : [0xa49b35, 0x92a040, 0x839837]));
      light.copy(green).multiplyScalar(1.54);
      for (let leafId = 0; leafId < k; leafId++) {
        const len = f * rng.float(0.025, 0.071),
          width = f * rng.float(0.008, 0.019);
        const turn = a + leafId * 2.4;
        const stem = f * rng.float(0.016, 0.038);
        leaf(
          x,
          y - 0.009,
          z,
          turn,
          len,
          rounded ? width : width * 0.18,
          rounded ? stem : stem * 2.21,
          0.034 * f,
          rounded
        );
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('mineral', new T.Float32BufferAttribute(mineral, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  g.setIndex(faces);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mesh = new T.Mesh(g, material);
  mesh.name = 'river margin';
  mesh.position.copy(s.shelf);
  mesh.rotation.y = s.angle;
  mesh.receiveShadow = true;
  mesh.visible = false;
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  return mesh;
}
