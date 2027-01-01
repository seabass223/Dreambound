// Cosine-weighted contact shadows for furniture and plants without
// charts in the cabin's UV atlas. Run offline, after generating trim.
// The BVH only sees static surfaces. Glass, doors and lamps stay clear.
import * as T from 'three';
import { MeshBVH } from 'three-mesh-bvh';
const V = () => new T.Vector3();
const pos = V(),
  n = V(),
  x = V(),
  y = V(),
  ray = new T.Ray();
const north = V().set(0, 1, 0),
  right = V().set(1, 0, 0);
function kernel(samples) {
  const taps = [];
  for (let i = 0; i < samples; i++) {
    const r = Math.sqrt((i + 0.5) / samples),
      angle = i * 2.399963229728653;
    taps.push([Math.cos(angle) * r, Math.sin(angle) * r, Math.sqrt(1 - r * r)]);
  }
  return taps;
}
const many = kernel(56),
  few = kernel(24);
let rays = 0;
export function occlude(doc) {
  const nodes = doc
    .getRoot()
    .listNodes()
    .filter(
      (o) =>
        /^cabin_/.test(o.getName()) &&
        o.getMesh() &&
        !/(glass|emissive|mirror|embers|shade|dome_frame)/.test(o.getName())
    );
  const points = [],
    index = [];
  for (const node of nodes) {
    const prim = node.getMesh().listPrimitives()[0];
    const offset = points.length / 3;
    for (const p of prim.getAttribute('POSITION').getArray()) points.push(p);
    for (const i of prim.getIndices().getArray()) index.push(offset + i);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  geo.setIndex(index);
  const bvh = new MeshBVH(geo);
  let vertices = 0,
    sum = 0;
  for (const node of nodes) {
    const name = node.getName(),
      material = name.split('@')[0];
    const prim = node.getMesh().listPrimitives()[0];
    const position = prim.getAttribute('POSITION'),
      attrNormal = prim.getAttribute('NORMAL'),
      color = prim.getAttribute('COLOR_0');
    const uv1 = prim.getAttribute('TEXCOORD_1');
    const hasBaked = !!uv1;
    if (hasBaked && name !== 'cabin_painted@in' && name !== 'cabin_wood' && name !== 'cabin_wood@in') continue;
    const leaf = material === 'cabin_leaf',
      furniture = material === 'cabin_fabric' || material === 'cabin_leather';
    const taps = leaf ? few : many;
    const reach = leaf ? 0.141 : furniture ? 0.26 : 0.17;
    const k = leaf ? 0.68 : furniture ? 0.8 : 0.73;
    const tmp = [],
      ns = [],
      uv = [],
      base = [];
    for (let i = 0; i < position.getCount(); i++) {
      pos.fromArray(position.getElement(i, tmp));
      if (hasBaked) {
        // Do not attenuate the baked lighting twice. Only the chart-free
        // book blocks and newly cut end grain need a second calculation.
        uv1.getElement(i, uv);
        if (uv[0] !== 654.5 / 2048 || uv[1] !== 164.5 / 2048) continue;
      } else if (!/@in|@near/.test(name)) continue;
      n.fromArray(attrNormal.getElement(i, ns)).normalize();
      if (n.lengthSq() < 0.99) continue;
      x.crossVectors(Math.abs(n.y) < 0.91 ? north : right, n).normalize();
      y.crossVectors(n, x);
      ray.origin.copy(pos).addScaledVector(n, 0.0016);
      let occ = 0;
      for (const [a, b, c] of taps) {
        ray.direction.copy(x).multiplyScalar(a).addScaledVector(y, b).addScaledVector(n, c);
        const hit = bvh.raycastFirst(ray, T.DoubleSide, 0.0013, reach);
        if (!hit) continue;
        const d = hit.distance / reach;
        occ += (1 - d) * (1 - d);
      }
      rays += taps.length;
      const shade = 1 - (k * occ) / taps.length;
      color.getElement(i, base);
      base[0] *= shade;
      base[1] *= shade;
      base[2] *= shade;
      color.setElement(i, base);
      vertices++;
      sum += shade;
    }
  }
  console.log('Contacts', { vertices, rays, meanLighting: sum / vertices });
}
