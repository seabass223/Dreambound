import * as T from 'three';
import { mergeParts, mat4 } from '../world/builders.js';
import { patchMaterial } from '../render/materials.js';
import { atmo } from '../render/atmosphere.js';

// A cast socket, a compression ring and a sealed, moulded Fresnel
// beacon. The three lamps have identical dimensions. Their cable
// entries, mounting heights and outer radii match the switch leads.
// Red tags a dielectric lens, green and blue mark steel and bronze.
const glass = 0xff0000,
  iron = 0x00ff00,
  brass = 0x0000ff;
const tau = 2 * Math.PI;
function turn(profile, n) {
  const g = new T.LatheGeometry(
    profile.map(([r, h]) => new T.Vector2(r, h)),
    n
  );
  const normal = g.attributes.normal;
  const p = new T.Vector3();
  for (let i = 0; i < normal.count; i++) {
    p.fromBufferAttribute(normal, i).normalize();
    normal.setXYZ(i, p.x, p.y, p.z);
  }
  // A meridian ending on the axis has only a single triangle at its tip.
  const index = [],
    a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3(),
    v = g.attributes.position;
  for (let i = 0; i < g.index.count; i += 3) {
    const j = g.index.getX(i),
      k = g.index.getX(i + 1),
      l = g.index.getX(i + 2);
    a.fromBufferAttribute(v, j);
    b.fromBufferAttribute(v, k);
    c.fromBufferAttribute(v, l);
    if (b.sub(a).cross(c.sub(a)).lengthSq() > 1e-16) index.push(j, k, l);
  }
  g.setIndex(index);
  return g;
}

function make(level) {
  const near = level === 0,
    middle = level === 1;
  const parts = [],
    n = near ? 40 : middle ? 24 : 16;
  const shell = (p, col = iron, steps = n) => parts.push({ geo: turn(p, steps), color: col });
  shell(
    near
      ? [
          [0, 0.002],
          [1.141, 0.002],
          [1.182, 0.026],
          [1.186, 0.192],
          [1.169, 0.235],
          [1.105, 0.244],
          [1.093, 0.277],
          [1.076, 0.333],
          [1.05, 0.34],
          [0, 0.34],
        ]
      : [
          [0, 0.002],
          [1.18, 0.002],
          [1.18, 0.24],
          [1.049, 0.33],
          [0, 0.33],
        ]
  );
  const section = [
    [1.05, 0.296],
    [1.05, 2.2],
  ];
  const arc = near ? 10 : middle ? 7 : 5;
  for (let i = 1; i <= arc; i++) {
    const t = (0.5 * Math.PI * i) / arc;
    section.push([i === arc ? 0 : 1.05 * Math.cos(t), 2.2 + 1.05 * Math.sin(t)]);
  }
  shell(section, glass);
  if (middle) {
    // The retaining rings have a visible silhouette at medium distances.
    // Their bevels and the narrower meridian straps are subpixel there.
    for (const y of [0.45, 2.16])
      shell([
        [1.045, y - 0.031],
        [1.076, y],
        [1.045, y + 0.031],
      ]);
  }
  if (near) {
    // Step the bead into the glass. No coplanar faces, internal
    // covers or coincident end caps between the two materials.
    for (const [y, r, h, col] of [
      [0.32, 1.069, 0.042, brass],
      [0.45, 1.076, 0.028, iron],
      [2.16, 1.076, 0.034, iron],
      [2.215, 1.062, 0.014, brass],
    ]) {
      shell(
        [
          [1.036, y - h],
          [r - 0.005, y - 0.8 * h],
          [r, y + 0.6 * h],
          [1.04, y + h],
        ],
        col
      );
    }
    shell(
      [
        [1.19, 0.066],
        [1.19, 0.097],
      ],
      brass
    );
    // Four meridian straps connect to a spun rain cap.
    for (let j = 0; j < 4; j++) {
      const a = ((j + 0.5) * tau) / 4,
        c = Math.cos(a),
        s = Math.sin(a);
      const feet = new T.BoxGeometry(0.054, 1.78, 0.037);
      parts.push({ geo: feet, matrix: mat4(s * 1.05, 1.306, c * 1.05, a), color: iron });
      const points = [];
      for (let k = 0; k < 9; k++) {
        const theta = (k / 8) * 1.38,
          r = 1.055 * Math.cos(theta);
        points.push(new T.Vector3(r * s, 2.2 + 1.055 * Math.sin(theta), r * c));
      }
      parts.push({ geo: new T.TubeGeometry(new T.CatmullRomCurve3(points), 13, 0.022, 5, false), color: iron });
    }
    shell(
      [
        [0.265, 3.192],
        [0.26, 3.234],
        [0.237, 3.257],
        [0.136, 3.274],
        [0, 3.274],
      ],
      iron,
      24
    );
    shell(
      [
        [0.133, 3.269],
        [0.114, 3.295],
        [0, 3.301],
      ],
      brass,
      16
    );
    // Retaining bolts with recessed washers around the service flange.
    const bolt = new T.CylinderGeometry(0.043, 0.043, 0.043, 6, 1, false);
    const washer = new T.CylinderGeometry(0.059, 0.059, 0.018, 10, 1, true);
    for (let i = 0; i < 16; i++) {
      const a = (tau * i) / 16,
        x = Math.sin(a) * 1.135,
        z = Math.cos(a) * 1.135;
      parts.push({ geo: washer, color: iron, matrix: mat4(x, 0.245, z, a) });
      parts.push({ geo: bolt, color: brass, matrix: mat4(x, 0.263, z, a) });
    }
  }
  return mergeParts(parts);
}
export function beaconGeometry() {
  const levels = [make(0), make(1), make(2)];
  // Share ranges between the three lamps, keeping the expensive
  // fasteners out of the shadow map even at arm's length.
  const index = new Uint16Array(levels.reduce((n, g) => n + g.index.count, 0));
  let offset = 0,
    vertex = 0;
  const ranges = levels.map((g) => {
    const count = g.index.count;
    for (let i = 0; i < count; i++) index[offset + i] = g.index.array[i] + vertex;
    const r = { start: offset, count };
    offset += count;
    vertex += g.attributes.position.count;
    return r;
  });
  const geometry = new T.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const values = new Float32Array(vertex * 3);
    let k = 0;
    for (const g of levels) {
      const a = g.attributes[name].array;
      values.set(a, k);
      k += a.length;
    }
    geometry.setAttribute(name, new T.BufferAttribute(values, 3));
  }
  geometry.setIndex(new T.BufferAttribute(index, 1));
  geometry.setDrawRange(0, ranges[0].count);
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  for (const g of levels) g.dispose();
  return { geometry, ranges };
}

export function beaconLens({ geometry, ranges }, col, glow) {
  const mat = patchMaterial(
    new T.MeshPhysicalMaterial({
      name: 'signal-lens',
      color: col.clone().multiplyScalar(0.55),
      roughness: 0.18,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      emissive: glow,
      emissiveIntensity: 0,
      vertexColors: true,
    })
  );
  const patch = mat.onBeforeCompile;
  mat.customProgramCacheKey = () => 'db:signal-lens';
  mat.onBeforeCompile = (sh, renderer) => {
    patch(sh, renderer);
    sh.vertexShader =
      'varying vec3 vBeacon;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vBeacon=position;');
    sh.fragmentShader =
      'varying vec3 vBeacon;\n' +
      sh.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
       float lens=step(.5,vColor.r);
       float brass=step(.5,vColor.b);
       vec3 beaconMetal=mix(vec3(.133,.16,.177),vec3(.58,.318,.105),brass);
       // Keep the clue legible in the telescope. Fade the grooves
       // before individual ridges could land between pixels.
       float h=vBeacon.y;
       float stripe=h*7.55;
       float density=1.-smoothstep(.15,.51,fwidth(stripe));
       float ring=sin(6.283185*stripe);
       float groove=density*smoothstep(.32,.6,h)*(1.-smoothstep(1.98,2.23,h));
       float ribs=smoothstep(.72,.97,ring)*groove;
       float beam = 1. - smoothstep(1.37,2.31,abs(h-1.38)*1.18);
       float az = atan(vBeacon.x,vBeacon.z+.000001);
       float lamps=1.-smoothstep(.055,.32,fwidth(vBeacon.xz).x+fwidth(vBeacon.xz).y);
       float emitter=.5+.5*cos(az*24.);
       float diodes=pow(emitter,4.)*groove*lamps;
       vec3 clearColor=diffuseColor.rgb*(.72+.24*beam-.31*ribs+.09*ring*groove);
       diffuseColor.rgb=mix(beaconMetal,clearColor,lens);
       float daylight = 1.+.62*smoothstep(-.08,.31,uSunDir.y);
       totalEmissiveRadiance*=lens*(.80+.23*beam-.34*ribs+.44*diodes)*daylight;
      `
        )
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=.82*(1.-lens);')
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor=mix(.38-.076*brass,.178+.11*ribs,lens);'
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
       normal=normalize(normal+viewMatrix[1].xyz*(.295*ring*groove*lens));
      `
        )
        .replace(
          '#include <clearcoat_normal_fragment_maps>',
          `#include <clearcoat_normal_fragment_maps>
       clearcoatNormal=normalize(mix(clearcoatNormal,normal,.6));
      `
        )
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
       material.clearcoat*=mix(.07,1.,lens);
      `
        );
  };
  const mesh = new T.Mesh(geometry, mat),
    p = new T.Vector3(),
    eye = new T.Vector3();
  mesh.name = 'tower-signal';
  mesh.castShadow = true;
  const select = (i) => geometry.setDrawRange(ranges[i].start, ranges[i].count);
  let level = 0;
  mesh.onBeforeRender = (_r, _s, camera) => {
    p.copy(geometry.boundingSphere.center).applyMatrix4(mesh.matrixWorld);
    eye.setFromMatrixPosition(camera.matrixWorld);
    const pixels =
      0.53 * mesh.matrixWorld.getMaxScaleOnAxis() * camera.projectionMatrix.elements[5] * atmo.uPxH.value;
    const radius = pixels / Math.max(1, p.distanceTo(eye));
    if (radius > 44) level = 0;
    else if (radius < 6.3) level = 2;
    else if ((level === 0 && radius < 34) || (level === 2 && radius > 8.2)) level = 1;
    select(level);
  };
  mesh.onBeforeShadow = () => select(2);
  mesh.onAfterRender = mesh.onAfterShadow = () => select(0);
  return mesh;
}
