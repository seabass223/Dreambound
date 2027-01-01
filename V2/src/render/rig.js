import * as THREE from 'three';

// Rigid pieces share a transform across all their vertices, materials,
// shadow draws and normal vectors. Update at most once per changed joint.
// A packed affine transform needs the same three vec4s as the old
// driver data. The authoring interface still uses pivots and slides.
export const RIG_N = 32;
export const RIG_VERT = /* glsl */ `
attribute float aPart;
uniform vec4 uJoint[${RIG_N * 3}];
vec3 rigPoint(vec3 p) {
  int id = int(aPart+.5)*3;
  if(id==0)return p;
  vec4 point=vec4(p,1.);
  return vec3(dot(uJoint[id],point),dot(uJoint[id+1],point),dot(uJoint[id+2],point));
}
vec3 rigDir(vec3 n) {
  int id = int(aPart+.5)*3;
  if(id==0)return n;
  return vec3(dot(uJoint[id].xyz,n),dot(uJoint[id+1].xyz,n),dot(uJoint[id+2].xyz,n));
}
`;

export function updateRig(rig) {
  const { parts, angles, moves, dirty, transforms } = rig;
  const data = rig.uJoint.value;
  for (let i = 1; i < parts.length; ++i) {
    const part = parts[i];
    const { axis, pivot, parent } = part;
    const angle = rig.uRigP.value[i].w;
    const shift = rig.uRigT.value[i];
    dirty[i] = 0;
    if (!dirty[parent] && angles[i] === angle && moves[i].equals(shift)) continue;
    dirty[i] = 1;
    angles[i] = angle;
    moves[i].copy(shift);
    const m = transforms[i].makeRotationAxis(axis, angle);
    const a = m.elements;
    // p' = R p + (pivot - R pivot) + slide. Premultiply by the
    // parent's completed transform, including its translation. The
    // glTF traversal visits each parent before its children.
    const { x, y, z } = pivot;
    a[12] = x - (a[0] * x + a[4] * y + a[8] * z) + shift.x;
    a[13] = y - (a[1] * x + a[5] * y + a[9] * z) + shift.y;
    a[14] = z - (a[2] * x + a[6] * y + a[10] * z) + shift.z;
    if (parent) m.premultiply(transforms[parent]);
    for (let j = 0; j < 3; j++) {
      const k = 12 * i + 4 * j;
      data[k] = a[j];
      data[k + 1] = a[j + 4];
      data[k + 2] = a[j + 8];
      data[k + 3] = a[j + 12];
    }
  }
}
// Keep the exact pose available to the CPU side of the same draw.
// This association must not be serialized into material.userData.
const poses = new WeakMap();
export function poseOf(material) {
  return poses.get(material);
}
export function rigged(mat, rig, extra = null) {
  poses.set(mat, rig);
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uJoint = rig.uJoint;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + RIG_VERT)
      .replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\nobjectNormal = rigDir(objectNormal);'
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = rigPoint(transformed);');
    if (extra) extra(sh);
  };
  const tag = extra ? mat.name || 'x' : '';
  mat.customProgramCacheKey = () => (prevKey ? prevKey.call(mat) : '') + '|rig' + tag;
  return mat;
}

// Shared varying for the animated materials: the model's UVs pack an id in the integer part.
// fragCode (the material's own functions) goes after these declarations.
export const UV_VERT = (sh, fragCode) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vObsUv;')
    .replace('#include <uv_vertex>', '#include <uv_vertex>\nvObsUv = vec2(uv.x, 1.0 - uv.y);');
  sh.fragmentShader = sh.fragmentShader.replace(
    '#include <common>',
    `#include <common>
varying vec2 vObsUv;
uniform float uObsTime;
uniform float uObsK;
float oh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float oh1(float x) { return oh(vec2(x, x * 0.37 + 11.3)); }
` + fragCode
  );
};

export function createRig() {
  const uJoint = { value: new Float32Array(12 * RIG_N) };
  uJoint.value[0] = uJoint.value[5] = uJoint.value[10] = 1;
  return {
    parts: [null],
    transforms: Array.from({ length: RIG_N }, () => new THREE.Matrix4()),
    angles: new Float64Array(RIG_N).fill(NaN),
    moves: Array.from({ length: RIG_N }, () => new THREE.Vector4()),
    dirty: new Uint8Array(RIG_N),
    uJoint,
    uRigP: { value: Array.from({ length: RIG_N }, () => new THREE.Vector4()) },
    uRigT: { value: Array.from({ length: RIG_N }, () => new THREE.Vector4()) },
  };
}
// Find the parts in a loaded glTF scene (nodes with a `driver` extra) and fill the rig. A part with a `slide` extra
// (a direction, game coords) slides along it instead of turning: its driver's value times ratio is the distance.
// Returns { parts: [null, {name, driver, ratio, pivot, axis, parent, slide}], partOf: Map(node -> index), nodes }.
export function collectParts(src, rig, label = 'model') {
  const parts = [null];
  const partOf = new Map();
  const nodes = {};
  src.traverse((o) => {
    if (o.name) nodes[o.name] = o;
    const ud = o.userData;
    if (!ud || !ud.driver) return;
    let p = o.parent,
      parent = 0;
    while (p) {
      if (partOf.has(p)) {
        parent = partOf.get(p);
        break;
      }
      p = p.parent;
    }
    const i = parts.length;
    const pivot = o.getWorldPosition(new THREE.Vector3());
    const axis = new THREE.Vector3(...(ud.axis ?? [0, 1, 0])).normalize();
    const slide = ud.slide ? new THREE.Vector3(...ud.slide).normalize() : null;
    parts.push({ name: o.name, driver: ud.driver, ratio: ud.ratio, pivot, axis, parent, slide });
    partOf.set(o, i);
    rig.uRigP.value[i].set(pivot.x, pivot.y, pivot.z, 0);
  });
  if (parts.length > RIG_N) throw new Error(label + ' exceeds the joint limit');
  rig.parts = parts;
  updateRig(rig);
  return { parts, partOf, nodes };
}

// The part a mesh node belongs to (0 = static).
export function partIndex(o, partOf) {
  let p = o.parent;
  while (p) {
    if (partOf.has(p)) return partOf.get(p);
    p = p.parent;
  }
  return 0;
}
