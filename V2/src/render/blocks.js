import {passage} from './passage.js';
import { distanceGate, fading } from './distanceGate.js';
import { furnishings } from './furnishings.js';
import { profileFaces, hidesFaces } from './wallFaces.js';
import { viewThroughDrum } from './drumSight.js';
import { sunStrips, facesLight } from './sunStrips.js';
import { poseOf } from './rig.js';
import { FrontSide, Frustum, Matrix4, Box3, Vector3, Sphere, BufferAttribute, DynamicDrawUsage } from 'three';

// A merged building can cover a whole island. Its parts share one material
// and one draw. Keep runs of nearby triangles in their original order and
// discard only runs completely outside a plane of this particular view.
// The original mesh and all raycast and shadow indices remain intact.
const frustum = new Frustum(),
  clip = new Matrix4();

// The land uses radial strips. Shorter runs keep the boxes close to
// the contour of each ring, especially on the steep inner slopes.
export function stripSize(mesh) {
  return mesh.name === 'cap' || mesh.name === 'cliff' ? 64 : 96;
}

export function divide(geo, run = 96, rig = null) {
  const { position: vertex, aPart } = geo.attributes;
  const { array: index } = geo.index;
  const size = Math.min(index.length, geo.drawRange.count);
  const span = 3 * run;
  const pieces = [];
  const p = new Vector3();
  // Split at a joint boundary. Siblings rotate independently, even
  // if the material and the index buffer happen to be shared.
  const driver =
    rig && aPart
      ? (i) => {
          const j = aPart.getX(index[i]);
          return j >= 0 && j < rig.parts.length && j === aPart.getX(index[i + 1]) && j === aPart.getX(index[i + 2])
            ? j
            : -1;
        }
      : null;
  for (let start = 0; start < size; ) {
    let stop = Math.min(size, start + span);
    const joint = driver ? driver(start) : 0;
    if (driver) {
      for (let i = start + 3; i < stop; i += 3) {
        if (driver(i) !== joint) {
          stop = i;
          break;
        }
      }
    }
    const box = new Box3();
    let bound = joint >= 0;
    for (let i = start; i < stop && bound; ++i) {
      const j = index[i];
      if (!driver && aPart && aPart.getX(j) > 0) {
        bound = false;
        break;
      }
      box.expandByPoint(p.fromBufferAttribute(vertex, j));
    }
    pieces.push({ joint, box: bound ? box.expandByScalar(0.025) : null, indices: index.subarray(start, stop) });
    start = stop;
  }
  return { size, pieces, index, rig };
}

export function select({ size, pieces, index, rig }, max = 0.7) {
  const visible = new Uint8Array(pieces.length);
  // Test rest boxes in joint space, using the very matrices sent
  // to the shader. Transform the planes once per joint, not each
  // box, and don't compute any poses for the static scenery.
  const ready = rig && new Uint8Array(rig.parts.length);
  const planeSets = rig && [];
  const posed = rig && new Matrix4();
  const capacity = 3 * Math.floor((size * max) / 3);
  let short;
  let dirty = true;
  const result = { count: size, upload: 0, short: null };
  return (cam, world, toLight = null, aperture = null, wallEye = null, range = null) => {
    clip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(world);
    frustum.setFromProjectionMatrix(clip);
    if (ready) ready.fill(0);
    let count = 0;
    result.upload = 0;
    result.short = null;
    result.count = size;
    for (let n = 0; n < pieces.length; n++) {
      const { box, indices, joint } = pieces[n];
      let planes = frustum;
      if (joint > 0) {
        planes = planeSets[joint] ??= new Frustum();
        if (!ready[joint]) {
          planes.setFromProjectionMatrix(posed.multiplyMatrices(clip, rig.transforms[joint]));
          ready[joint] = 1;
        }
      }
      const faces = toLight && pieces[n].faces;
      const keep =
        (faces && facesLight(faces, toLight)) ||
        (wallEye && pieces[n].facets && hidesFaces(pieces[n].facets, wallEye))
          ? 0
          : !box ||
              (planes.intersectsBox(box) && (!range || range(box)) && (!aperture || aperture(box, joint > 0 ? rig.transforms[joint] : null)))
            ? 1
            : 0;
      if (visible[n] !== keep) {
        visible[n] = keep;
        dirty = true;
      }
      count += keep * indices.length;
      if (count > capacity) return result;
    }
    result.count = count;
    if (count > 0 && dirty) {
      if (!short) short = new BufferAttribute(new index.constructor(capacity), 1).setUsage(DynamicDrawUsage);
      const array = short.array;
      let offset = 0;
      for (let n = 0; n < pieces.length; n++) {
        if (!visible[n]) continue;
        array.set(pieces[n].indices, offset);
        offset += pieces[n].indices.length;
      }
      short.clearUpdateRanges();
      short.addUpdateRange(0, count);
      short.needsUpdate = true;
      result.upload = count;
      dirty = false;
    }
    result.short = short;
    return result;
  };
}

// Opaque room geometry is merged by material. At close range most of a
// merge can be behind the eye, even for a small room. Use the existing
// shadow and intermediate ranges unchanged. Every saved draw keeps the
// source vertex attributes, baked maps, triangle order and shader.
export function cullBatches(scene, eye, observatory = null, rooms = null, house = null, caveRoot = null) {
  const rock=caveRoot?.getObjectByName('cave_rock');
  const shafts=rock && passage(rock.geometry);
  const furniture = house && furnishings(house);
  const identity = new Matrix4();
  const bounds = new Sphere(),
    point = new Vector3();
  const drum = viewThroughDrum();
  const state = {
    apertures: true,
    tunnels:true,
    furniture: true,
    bands: true,
    enabled: true,
    land: true,
    walls: true,
    articulated: true,
    sun: true,
    meshes: 0,
    runs: 0,
    triangles: 0,
  };
  scene.traverse((mesh) => {
    if (
      mesh.name === 'flowstone' ||
      !mesh.isMesh ||
      mesh.isInstancedMesh ||
      mesh.isSkinnedMesh ||
      mesh.isBatchedMesh
    )
      return;
    const geo = mesh.geometry,
      material = mesh.material;
    const index = geo.index;
    if (
      !index ||
      geo.groups.length ||
      geo.drawRange.start !== 0 ||
      Array.isArray(material) ||
      material.transparent ||
      material.alphaTest ||
      material.isShaderMaterial ||
      material.displacementMap ||
      geo.morphAttributes.position ||
      geo.attributes.position.isInterleavedBufferAttribute
    )
      return;
    const size = Math.min(index.count, geo.drawRange.count);
    if (size < 3 * 4000) return;
    const name = mesh.name || material.name || mesh.parent?.name;
    const terrain = mesh.name === 'cap' || mesh.name === 'cliff';
    if (!terrain && !geo.attributes.aPart && !/^(cabin_|(dome|rocks|mountain|tower|end)-props$|tor$)/.test(name))
      return;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    // Tall cliffs run well below the camera. Their spheres include
    // neighbours that are several islands away, even at ground level.
    if (terrain && !geo.boundingBox) geo.computeBoundingBox();
    const local = terrain ? new Box3() : null;
    const rig = geo.attributes.aPart && poseOf(material);
    const table = divide(geo, stripSize(mesh), rig);
    if (!table.pieces.some((entry) => entry.box)) return;
    if (mesh.name === 'cap' && mesh.castShadow) sunStrips(mesh, table, state, select);
    // Indoor meshes are authored directly in the static cabin frame.
    const fixture = furniture && mesh.parent === house.root && mesh.userData.layer === 'in'
      && mesh.matrix.equals(identity) && !rig;
    const tunnels=shafts && mesh.parent===caveRoot && mesh.matrix.equals(identity);
    const inDrum = !!(rig && observatory && mesh.parent === observatory && mesh.userData.instrumentRoom);
    // Only static pieces in their local frame. The moving drum has
    // its own joint bounds. Fading is camera-relative and is never used
    // in the depth, shadow or reflection passes here.
    const ranged = !terrain && !geo.attributes.aPart && !rig;
    const gate = ranged && distanceGate();
    const playerView = select(table);
    const indoorView = (fixture||tunnels) && select(table,.88);
    // Keep the 64-triangle layout for the unmodified path and the
    // dresser mirror. Only the main perspective view uses face cones.
    const skirt = mesh.name === 'cliff' ? select(profileFaces(divide(geo, 16), geo.attributes.position)) : null;
    const wallCamera = skirt && new Vector3();
    const inverse = skirt && new Matrix4();
    let mid,
      midStart = 0,
      midCount = 0,
      previousStart,
      previousCount;
    let reflection;
    const before = mesh.onBeforeRender;
    const after = mesh.onAfterRender;
    const full = geo.drawRange.count;
    let clipped = false;
    mesh.onBeforeRender = function (renderer, scene, camera) {
      before.apply(this, arguments);
      // The terrain LOD can replace this mesh's geometry with the
      // stand-in. Never apply the full surface's indices to that mesh.
      if (
        !state.enabled ||
        (terrain && !state.land) ||
        (rig && !state.articulated) ||
        mesh.geometry !== geo ||
        geo.index !== index
      )
        return;
      const normal = camera === eye;
      const shifted = geo.drawRange.start !== 0 || geo.drawRange.count !== full;
      let aperture = null;
      if (normal) {
        if(tunnels && state.tunnels) aperture=shafts.update(camera,mesh.matrixWorld);
        else if (inDrum && state.apertures) aperture = drum.forView(camera, mesh.matrixWorld);
        else if (!rig && rooms) aperture = rooms.forMesh(mesh);
        if (fixture && state.furniture) aperture = furniture(point.setFromMatrixPosition(camera.matrixWorld), aperture);
      }
      if (
        shifted &&
        (!aperture ||
          geo.drawRange.start < full ||
          geo.drawRange.count <= 0 ||
          geo.drawRange.start + geo.drawRange.count > index.count)
      )
        return;
      if (!normal && !camera.userData.cabinMirror) return;
      const wall =
        skirt &&
        state.walls &&
        normal &&
        camera.isPerspectiveCamera &&
        mesh.material.side === FrontSide &&
        !mesh.material.wireframe &&
        !shifted;
      if (wall)
        wallCamera.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse.copy(mesh.matrixWorld).invert());
      const range = normal && state.bands && !shifted && gate
        ? gate(fading(mesh.material),camera,mesh.matrixWorld) : null;
      if (normal && !wall && !range) {
        // Leave distant stand-ins and their much smaller draw ranges alone.
        bounds.copy(geo.boundingSphere).applyMatrix4(mesh.matrixWorld);
        point.setFromMatrixPosition(camera.matrixWorld);
        if (terrain) {
          if (
            bounds.distanceToPoint(point) > 95 ||
            local.copy(geo.boundingBox).applyMatrix4(mesh.matrixWorld).distanceToPoint(point) > 95
          )
            return;
        } else if (bounds.distanceToPoint(point) > 60) return;
      }
      let choose = wall ? skirt : normal ? ((fixture && state.furniture)||(tunnels && state.tunnels) ? indoorView : playerView) : (reflection ??= select(table));
      previousStart = geo.drawRange.start;
      previousCount = geo.drawRange.count;
      // The intermediate instrument meshes also draw from the shared
      // index pool. Their ranges have separate caches and bounds.
      if (shifted) {
        if (!mid || previousStart !== midStart || previousCount !== midCount) {
          midStart = previousStart;
          midCount = previousCount;
          const sub = {
            index: { array: index.array.subarray(midStart, midStart + midCount) },
            attributes: geo.attributes,
            drawRange: { count: midCount },
          };
          mid = select(divide(sub, stripSize(mesh), rig));
        }
        choose = mid;
      }
      const result = choose(camera, mesh.matrixWorld, null, aperture, wall ? wallCamera : null, range);
      if (result.count === (shifted ? midCount : size)) return;
      if (result.count) geo.setIndex(result.short);
      geo.setDrawRange(0, result.count);
      clipped = true;
    };
    mesh.onAfterRender = function () {
      if (clipped) {
        geo.setIndex(index);
        geo.setDrawRange(previousStart, previousCount);
        clipped = false;
      }
      after.apply(this, arguments);
    };
    state.meshes++;
    state.runs += table.pieces.length;
    state.triangles += size / 3;
  });
  return state;
}
