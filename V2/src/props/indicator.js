// Mechanical car indicator. Include the dial in the existing ceiling
// lamp mesh. Its diffuse, tinted brass, glass and travelling pointer
// share that one draw even on a sealed ride. Units are metres.
import * as T from 'three';
import { patchMaterial } from '../render/materials.js';

const centre = new T.Vector3(-0.825, 1.749, -0.1601);
const sweep = 1.23;
const needleId = 4,
  lensId = 5;

export function carIndicator(lamp) {
  const positions = [],
    normals = [],
    indices = [],
    surface = [],
    tint = [];
  const m = new T.Matrix4().makeRotationY(Math.PI);
  m.setPosition(centre);
  const colour = new T.Color(),
    v = new T.Vector3(),
    n = new T.Vector3();
  const add = (g, kind, paint, matrix = m, scale = 1) => {
    const { position, normal } = g.attributes;
    const offset = positions.length / 3;
    colour.set(paint);
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(matrix);
      n.fromBufferAttribute(normal, i).transformDirection(matrix);
      positions.push(v.x, v.y, v.z);
      normals.push(n.x, n.y, n.z);
      surface.push(kind);
      tint.push(colour.r * scale, colour.g * scale, colour.b * scale);
    }
    for (let j = 0; j < (g.index ? g.index.count : position.count); j++)
      indices.push(offset + (g.index ? g.index.getX(j) : j));
    g.dispose();
  };
  add(lamp.clone(), 0, 0xffffff, new T.Matrix4());
  const lampCount = indices.length;
  const matrix = (x, y, z, rz = 0, rx = 0) =>
    m
      .clone()
      .multiply(new T.Matrix4().makeTranslation(x, y, z))
      .multiply(new T.Matrix4().makeRotationZ(rz))
      .multiply(new T.Matrix4().makeRotationX(rx));
  const box = (x, y, z, w, h, d, type, paint, rz = 0) =>
    add(new T.BoxGeometry(w, h, d), type, paint, matrix(x, y, z, rz));
  const disc = (x, y, z, r, d, type, paint, steps = 40) =>
    add(new T.CylinderGeometry(r, r, d, steps), type, paint, matrix(x, y, z, 0, Math.PI * 0.5));
  const ring = (r, z, width, paint, type = 2) =>
    add(new T.TorusGeometry(r, width, 6, 48), type, paint, matrix(0, 0, z));
  // Dark gasket, spun rim, knurled band, enamel face and internal lip.
  disc(0, 0, 0.007, 0.137, 0.015, 1, 0x282521);
  disc(0, 0, 0.019, 0.131, 0.02, 2, 0x9e7140, 48);
  disc(0, 0, 0.031, 0.126, 0.009, 1, 0x372d29, 48);
  disc(0, 0, 0.036, 0.111, 0.005, 1, 0x122225, 48);
  ring(0.128, 0.023, 0.005, 0xd4aa6e);
  ring(0.116, 0.036, 0.008, 0xc39250);
  ring(0.104, 0.04, 0.0021, 0x89643e);
  ring(0.074, 0.0393, 0.00083, 0xd0ad78, 1);
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI * i) / 3 + Math.PI / 6;
    const x = 0.116 * Math.sin(a),
      y = 0.116 * Math.cos(a);
    disc(x, y, 0.044, 0.0046, 0.003, 2, 0xe1c290, 10);
    box(x, y, 0.0457, 0.007, 0.00135, 0.0006, 1, 0x28211b, a * 3.1);
  }
  // Locally the pointer starts at twelve o'clock. Its sweep goes from
  // low on the left to high on the right without revealing hidden stops.
  for (let i = 0; i <= 30; i++) {
    const a = (i / 15 - 1) * sweep,
      major = i % 5 === 0;
    const r = major ? 0.087 : 0.091;
    box(
      r * Math.sin(a),
      r * Math.cos(a),
      0.0392,
      major ? 0.0028 : 0.0015,
      major ? 0.017 : 0.009,
      0.001,
      major ? 3 : 1,
      major ? 0xffdda1 : 0xd0b586,
      -a
    );
  }
  // Two small enamel chevrons and horizontal engraved rules.
  for (const side of [-1, 1]) {
    const x = 0.087 * side,
      y = 0.013;
    for (const d of [-1, 1]) box(x + 0.004 * d, y, 0.04, 0.011, 0.002, 0.001, 3, 0xffcf73, -side * d * 0.72);
  }
  for (let i = 0; i < 3; i++) box(0, -0.038 - i * 0.006, 0.039, 0.05 - i * 0.013, 0.001, 0.0007, 1, 0xc59853);
  // Counterweight, hot pointer tip and domed hub.
  disc(0, -0.023, 0.042, 0.009, 0.002, needleId, 0xb67c40, 12);
  box(0, 0.026, 0.043, 0.005, 0.102, 0.002, needleId, 0xff923f);
  box(0, 0.08, 0.043, 0.0032, 0.023, 0.002, needleId, 0xffe2a1);
  disc(0, 0, 0.045, 0.014, 0.005, 2, 0xdea75a, 24);
  disc(0, 0, 0.048, 0.007, 0.003, 1, 0x48301a, 16);
  disc(0, 0, 0.0503, 0.003, 0.002, 2, 0xd8ad78, 12);
  // Catch light only inside a shallow polished arc. Keep the markings
  // themselves opaque to avoid a second transparent draw and sorting.
  add(new T.TorusGeometry(0.102, 0.00145, 4, 28, 0.92), lensId, 0xedd3a9, matrix(0, 0, 0.043, 0.66));
  const g = new T.BufferGeometry();
  for (const [name, values, count] of [
    ['position', positions, 3],
    ['normal', normals, 3],
    ['paint', tint, 3],
    ['surface', surface, 1],
  ]) {
    g.setAttribute(name, new T.Float32BufferAttribute(values, count));
  }
  g.setIndex(indices);
  g.computeBoundingSphere();
  const dialBox = new T.Box3();
  for (let i = lampCount; i < indices.length; i++) {
    dialBox.expandByPoint(v.fromBufferAttribute(g.attributes.position, indices[i]));
  }
  // Every position the rotating pointer can reach lies inside the outer rim.
  if (!lamp.boundingBox) lamp.computeBoundingBox();
  g.userData.regions = {
    lampCount,
    lamp: lamp.boundingBox.clone().expandByScalar(0.003),
    dial: dialBox.expandByScalar(0.003),
  };
  return g;
}

// The lamp and dial sit on different walls. Preserve the single draw,
// including during shader preparation, but submit just two triangles
// when only the ceiling light is in frame. Geometry is shared between
// every end. Restore the original range before the next object.
const mvp = new T.Matrix4(),
  clip = new T.Frustum();
export function limitIndicator(mesh) {
  const g = mesh.geometry;
  const { lampCount, lamp, dial } = g.userData.regions;
  let selected = false;
  mesh.onBeforeRender = function (_r, _s, eye) {
    if (!mesh.frustumCulled || mesh.geometry !== g || g.drawRange.start || g.drawRange.count !== Infinity) return;
    mvp.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse).multiply(mesh.matrixWorld);
    clip.setFromProjectionMatrix(mvp);
    const begin = clip.intersectsBox(lamp) ? 0 : lampCount;
    const end = clip.intersectsBox(dial) ? g.index.count : lampCount;
    g.setDrawRange(begin, end - begin);
    selected = true;
  };
  mesh.onAfterRender = function () {
    if (!selected) return;
    g.setDrawRange(0, Infinity);
    selected = false;
  };
}

export function lampWithIndicator() {
  const motion = { value: sweep };
  const mat = new T.MeshBasicMaterial({ name: 'elevator_lamp', color: new T.Color(2.4, 2, 1.4) });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDial = motion;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
      attribute float surface;
      attribute vec3 paint;
      uniform float uDial;
      varying vec3 vDial;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
      vDial=vec3(1.);
      if(surface>.5){
        vec3 nn=normal;
        if(surface>3.5 && surface<4.5){
          vec2 hub=vec2(${centre.x},${centre.y});
          float c=cos(uDial),s=sin(uDial);
          mat2 spin=mat2(c,s,-s,c);
          transformed.xy=hub+spin*(transformed.xy-hub);
          nn.xy=spin*nn.xy;
        }
        vec3 eye=normalize(-(modelViewMatrix*vec4(transformed,1.)).xyz);
        vec3 lamp=normalize(mat3(modelViewMatrix)*vec3(.83,.80,-1.09));
        vec3 N=normalize(normalMatrix*nn);
        float direct=clamp(dot(N,lamp),0.,1.);
        float spec=pow(max(0.,dot(N,normalize(lamp+eye))),26.);
        vec3 R=reflect(-eye,N);
        float shine=pow(max(0.,1.-abs(R.y-.41)),7.);
        vec3 lit=paint*(.28+.66*direct);
        float mellow=1.-.33*smoothstep(.04,.13,length(position.xy-vec2(-.825,1.749)));
        lit+=vec3(.016,.024,.025)*smoothstep(1.68,1.85,position.y);
        if(surface>1.5)lit=paint*(.19+.57*direct+shine*.89)+vec3(.71,.57,.32)*spec;
        if(surface>2.5)lit=paint*1.46;
        if(surface>4.5)lit=paint*(.41+shine+spec);
        float grain=fract(sin(dot(position.xy,vec2(429.23,921.74)))*753.917);
        vDial=lit*mellow*(.85+.26*grain)/vec3(2.4,2.,1.4);
      }`
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDial;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= vDial;');
  };
  patchMaterial(mat);
  mat.customProgramCacheKey = () => 'db:indicator';
  // Sharing closures keeps the LOD variant in sync with power and position.
  return { material: mat, angle: motion };
}

// Accelerate off the stop and brake before the cab settles. Both ends
// use the same material and pivot, including on the transfer frame.
export function travelAngle(from, to = from, t = 0) {
  const p = Math.max(0, Math.min(1, t));
  return sweep * (from + (to - from) * p * p * (3 - 2 * p));
}
