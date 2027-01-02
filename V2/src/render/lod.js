import { grassBuffer, bindGrass, storeGrass } from './grassBuffer.js';
import { registerFade } from './distanceGate.js';
import { rimFrustum } from './rimView.js';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import * as THREE from 'three';
import { atmo } from './atmosphere.js';
import { directionPlanes, changedView, meetsView, tuftBounds } from './plantBounds.js';
import { patchMaterial } from './materials.js';
await MeshoptSimplifier.ready;

// Distance culling and smooth level-of-detail for the whole world (what Unity calls LOD groups with cross-fade).
//
// Three.js already frustum-culls every object against the camera's field of view; this adds distance. Each
// registered object has distance bands in metres: it fades in across `in` and out across `out`. While any of
// it is inside a band its meshes switch to a dithered variant of their material that discards a growing share
// of pixels by distance (a screen-door fade, no transparency sorting). Once it's fully out it's hidden, so it
// costs no draw calls. A cheaper stand-in that fades in over the same band the detailed version fades out
// over gives a seamless cross-fade: the two dither patterns are exact complements.
//
// Distances are "effective": scaled by the camera's zoom relative to the normal field of view, so the telescope
// (a 3 degree view) sees the full-detail level of things hundreds of metres away, just as screen size would.

export const LOD_REF_FOV = 68;
const lodScale = { value: 1 };
const treeScale = { value: 1 };
const metres = { value: 1 };
const scales = [lodScale, treeScale, atmo.uPlantScale, metres];

export function lodScaleFor(camera) {
  return Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / Math.tan(THREE.MathUtils.degToRad(LOD_REF_FOV) / 2);
}

// Evaluate the same bands for a real camera and a future view without
// mutating the live object's visibility or switching its material.
export function lodState(e, eye, scale) {
  const d = e.sphere.center.distanceTo(eye), r = e.sphere.radius;
  const near = Math.max(0, d - r) * scale, far = (d + r) * scale;
  if ((e.out && near >= e.out[1]) || (e.fin && far <= e.fin[0])) return 0;
  if ((e.out && far > e.out[0]) || (e.fin && near < e.fin[1])) return 1;
  return 2;
}

const NO_IN = [-2, -1], NO_OUT = [1e7, 2e7];

function injectFade(sh, band, scale) {
  sh.uniforms.uLodBand = band;
  sh.uniforms.uLodScale = scale;
  sh.uniforms.uLodPhase = atmo.uLodPhase;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vLodW;')
    .replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 lodP = vec4( transformed, 1.0 );
      #ifdef USE_BATCHING
        lodP = batchingMatrix * lodP;
      #endif
      #ifdef USE_INSTANCING
        lodP = instanceMatrix * lodP;
      #endif
        vLodW = ( modelMatrix * lodP ).xyz; }`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vLodW;\nuniform vec4 uLodBand;\nuniform float uLodScale; uniform float uLodPhase;')
    .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      { float lodD = distance( vLodW, cameraPosition ) * uLodScale;
        float lodT = fract( uLodPhase + 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
        if ( smoothstep( uLodBand.x, uLodBand.y, lodD ) < 1.0 - lodT ) discard;
        if ( 1.0 - smoothstep( uLodBand.z, uLodBand.w, lodD ) <= lodT ) discard; }`);
}

const variants = new Map();

// The dithered twin of a material for one pair of bands (cached; shared by everything using both).
export function fadeVariant(base, { in: fin = null, out = null } = {}, scale = lodScale) {
  const b = [...(fin || NO_IN), ...(out || NO_OUT)];
  const key = base.uuid + ':' + scales.indexOf(scale) + ':' + b.join(',');
  let v = variants.get(key);
  if (v) return v;
  v = base.clone();
  v.userData = { lodBase: base };
  const band = { value: new THREE.Vector4(...b) };
  const prev = base.onBeforeCompile, prevKey = base.customProgramCacheKey;
  v.onBeforeCompile = (sh, r) => { prev.call(base, sh, r); injectFade(sh, band, scale); };
  v.customProgramCacheKey = () => prevKey.call(base) + '|lod';
  registerFade(v, band, scale);
  variants.set(key, v);
  return v;
}

// Materials whose look changes at run time (lamps, power, fire) keep their variant in step.
function sync(v) {
  const b = v.userData.lodBase;
  if (!b) return;
  if (b.color) v.color.copy(b.color);
  if (b.emissive) { v.emissive.copy(b.emissive); v.emissiveIntensity = b.emissiveIntensity; }
  if (v.map !== b.map) v.map = b.map;
  v.opacity = b.opacity;
}

// Conservative view cone. Only cull non-casters. A margin covers the
// distance and angular change until the next instance-list update.
const _forward = new THREE.Vector3();
const _box = new THREE.Box3(), _cam = new THREE.Vector3();

export class LodSystem {
  constructor(camera, rangeBook) {
    this.rangeBook = rangeBook;
    this.cachedIslands = 0;
    this.camera = camera;
    this.entries = [];
    this.instanced = [];
    this.terrain = [];
    this.rimView = rimFrustum();
    this.clipRims = true;
    this.field = this.fieldTarget = 1;
    this.scale = 1;
    this.plantPlanes = new Float64Array(12);
    this.clipPlants = true;
  }

  // Everything below `target` fades and hides together. Bands are [start, end] in metres at the normal FOV.
  // fade: false only hides it past the band (for shader materials that fade themselves, e.g. particles).
  add(target, { in: fin = null, out = null, dynamic = false, name = '', fade = true } = {}) {
    const meshes = [];
    target.traverse((o) => {
      if ((o.isMesh || o.isPoints) && o.material && !Array.isArray(o.material) && o.material.visible !== false) meshes.push(o);
    });
    // `stale`: measured again on the first update, once the whole world is assembled and placed: a prop registered
    // before its group was moved into position (the observatory's far stand-in was) would otherwise keep bounds at
    // the origin, and show or hide by its distance from there.
    const e = { target, fin, out, dynamic, name, fade, meshes, base: meshes.map((m) => m.material), sphere: new THREE.Sphere(), state: 2, stale: true };
    this.bounds(e);
    this.entries.push(e);
    return e;
  }

  // A far stand-in for a group of meshes: merged into one vertex-coloured mesh (see bakeFar) that cross-fades
  // in across `band` as the originals fade out. Returns the proxy mesh.
  addFarProxy(sources, { parent, band, material, name = 'far', keep = [], aoTexture = null }) {
    let geo = bakeFar(sources, parent, { keep, aoTexture, lod: this });
    if (keep.includes('aPart')) geo = reduceJoints(geo);
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    parent.add(mesh);
    for (const m of sources) this.add(m, { out: band, name });
    this.add(mesh, { in: band, name: name + ':far' });
    return mesh;
  }

  // Simplify the island plateau separately from its physics/BVH. Both
  // geometries share attributes, and the rim and cutouts keep their exact
  // boundaries. Telescope magnification selects the original even from afar.
  addTerrain(stack) {
    const mesh=stack.capMesh, full=stack.capGeo;
    if(!MeshoptSimplifier.supported || !full.index || full.index.count<6000)return;
    const index=full.index.array;
    const out = cachedSurface(this, full, 'rim', () =>
      MeshoptSimplifier.simplify(new Uint32Array(index), full.attributes.position.array,
      3, 3 * Math.floor(index.length * .043), .0023, ['LockBorder'])[0]);
    if(!out.length || out.length>index.length*.8)return;
    const proxy=new THREE.BufferGeometry();
    for(const [key,data] of Object.entries(full.attributes))proxy.setAttribute(key,data);
    // The loaded and fallback surfaces must use the same index format.
    const small = full.attributes.position.count <= 65535;
    const indices = small && !(out instanceof Uint16Array) ? new Uint16Array(out) : out;
    proxy.setIndex(new THREE.BufferAttribute(indices,1));
    if(!full.boundingSphere)full.computeBoundingSphere();
    proxy.boundingSphere=full.boundingSphere.clone();
    this.terrain.push({mesh,full,proxy,sphere:full.boundingSphere});
  }

  addInstanced(il) {
    il.eye = this.camera;
    this.instanced.push(il);
    return il;
  }

  // From now on, draw no instance of an instanced set where test(x, y, z) holds (world, the instance's origin), in the
  // sets whose name passes `sets` (the Rocks targets' bare earth clears its grass: world/rockTargets.js).
  hideInstancesWhere(test, sets = () => true) {
    for (const il of this.instanced) if (sets(il.name)) il.hideWhere(test);
  }

  bounds(e) {
    e.target.updateWorldMatrix(true, true);
    _box.setFromObject(e.target);
    if (_box.isEmpty()) _box.setFromCenterAndSize(e.target.getWorldPosition(_cam), _cam.set(0, 0, 0));
    _box.getBoundingSphere(e.sphere);
  }

  update(underground = false, dt = 0) {
    const cam = this.camera;
    const s = (this.scale = lodScale.value = lodScaleFor(cam));
    // Ease the transition over several seconds. Surveying distant clues
    // through the eyepiece should always bring back full tree silhouettes.
    const shift = this.fieldTarget - this.field;
    this.field += dt>0 ? THREE.MathUtils.clamp(shift, -dt*.26, dt*.26) : shift;
    const field = atmo.uPlantScale.value = this.field;
    treeScale.value = s * (1 + (field-1)*THREE.MathUtils.smoothstep(s,.13,.78));
    cam.updateMatrixWorld();
    _cam.setFromMatrixPosition(cam.matrixWorld);
    _forward.set(0,0,-1).transformDirection(cam.matrixWorld);
    const half = Math.atan(Math.hypot(1,cam.aspect)/cam.projectionMatrix.elements[5]);
    for (const e of this.entries) {
      if (e.dynamic || e.stale) { this.bounds(e); e.stale = false; }
      const st = lodState(e, _cam, s);  // 0 hidden, 1 fading, 2 solid
      if (st !== e.state) this.apply(e, st);
      if (st === 1 && e.fade) for (const m of e.meshes) sync(m.material);
    }
    // All instance grids and terrain meshes belong to the surface.
    // Elevators and the lounge above still need their distance bands.
    if(underground)return;
    const rimView = this.clipRims ? this.rimView(cam) : null;
    for (const {mesh,full,proxy,sphere,below,owner,rim} of this.terrain) {
      if (below) {
        mesh.visible = !this.horizon?.hides(below, owner);
        if (!mesh.visible) continue;
        if (rim && (!rimView || rimView.intersectsBox(below))) rim.update(rimView, this.clipRims ? this.horizon : null);
      }
      // Deep, narrow columns have very loose spheres. Both volumes
      // contain the geometry, so their larger distance is still safe.
      const distance=(below ? Math.max(below.distanceToPoint(_cam),sphere.distanceToPoint(_cam))
                            : sphere.distanceToPoint(_cam))*s;
      if(distance>108) mesh.geometry=proxy;
      else if(distance<90) mesh.geometry=full;
    }
    const sight = this.cabinSight?.(_cam);
    const planes = this.clipPlants && this.plantPlanes;
    if (planes) directionPlanes(cam, planes);
    for (const il of this.instanced)
      il.update(_cam,il.adaptive?treeScale.value:s,_forward,half,il.adaptive?field:1,sight,planes);
  }

  apply(e, st) {
    e.state = st;
    e.target.visible = st > 0;
    if (e.fade) e.meshes.forEach((m, i) => { m.material = st === 1 ? fadeVariant(e.base[i], { in: e.fin, out: e.out }) : e.base[i]; });
  }

  // The optional full preloader can also compile every dithered variant.

  // Dev: what's drawn and what isn't.
  report() {
    const by = { solid: 0, fading: 0, hidden: 0 };
    for (const e of this.entries) by[['hidden', 'fading', 'solid'][e.state]]++;
    return { ...by, instanced: this.instanced.map((il) => il.report()) };
  }
}

// Volumes no instanced scatter may be drawn in: elevator cars (grass sown over the Mountain shed's floor grew up through
// its car). Register them before the scatter is built (world/index.js builds it last).
const keepOut = [];
export function addKeepOut(matrixWorld, box) { keepOut.push({ inv: matrixWorld.clone().invert(), box }); }
const _ko = new THREE.Vector3();
const keptOut = (x, y, z) => keepOut.some((k) => k.box.containsPoint(_ko.set(x, y, z).applyMatrix4(k.inv)));

// Many small instanced things (grass, pebbles, trees). Each level keeps only the instances inside its distance
// range, re-gathered from a grid as the camera moves, so far instances cost nothing; a cheaper level can take
// over across a cross-fade band. A level is { parts: [{ geometry, material, colored }], in, out, max, zoom,
// castShadow, receiveShadow }: `max` culls without a fade (for materials that fade on their own), and
// `zoom: false` measures real distance instead of zoomed (grass never needs the telescope). sort: true draws the
// nearest instances first, so big overlapping ones (trees) fill the depth buffer near to far and the cards behind
// them fail the depth test before they are shaded.
// Maximum occupancy of any square covering this gather, including the
// re-use margin. A square of diameter D spans at most ceil(D/cell)+1
// cells per axis. Sum each occupied cell into every square containing
// it. Empty gaps between islands cost no storage. A zoomable level has
// no fixed upper radius, so it retains its full allocation.
export function localCapacity(grid, cell, radius, population) {
  const width = Math.ceil((2 * radius + 1e-6) / cell);
  if (width > 16 || population < 256) return population;
  const totals = new Map();
  let max = 1;
  for (const [k, ids] of grid) {
    for (let x = 0; x <= width; x++) for (let z = 0; z <= width; z++) {
      const lower = k - x * 65536 - z;
      const n = (totals.get(lower) || 0) + ids.length;
      totals.set(lower, n);
      if (n > max) max = n;
    }
  }
  return max;
}

export class InstancedLod {
  constructor(parent, { name = 'instances', matrices, colors = null, levels, step = 5, cell = 24, sort = false, tuft = null, staticCasters = false }) {
    this.name = name;
    this.n = matrices.length / 16;
    this.matrices = matrices;
    this.colors = colors;
    this.step = step;
    if (sort) { this.ids = new Uint32Array(this.n); this.d2 = new Float32Array(this.n); this.byDist = (a, b) => this.d2[a] - this.d2[b]; }
    this.pos = new Float32Array(this.n * 3);
    for (let i = 0; i < this.n; i++) { this.pos[i * 3] = matrices[i * 16 + 12]; this.pos[i * 3 + 1] = matrices[i * 16 + 13]; this.pos[i * 3 + 2] = matrices[i * 16 + 14]; }
    // Uniform grid over x/z for range queries.
    this.cell = cell;
    this.grid = new Map();
    this.skip = new Uint8Array(this.n);
    for (let i = 0; i < this.n; i++) {
      if (keepOut.length && keptOut(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2])) { this.skip[i] = 1; continue; }
      const k = this.key(Math.floor(this.pos[i * 3] / cell), Math.floor(this.pos[i * 3 + 2] / cell));
      let list = this.grid.get(k);
      if (!list) this.grid.set(k, (list = []));
      list.push(i);
    }
    this.cull = ['grass','blades','fern','tallgrass'].includes(name) || name.startsWith('trees:') || name.startsWith('floor:');
    this.adaptive = this.cull && name!=='floor:shale' && name!=='floor:shore';
    // A rock behind the player can shadow a path in front of them.
    // Keep these casters in a second, contiguous part of the same buffer.
    // No second mesh or per-frame allocation. The stones rotate about
    // Y only. Y scale is at least the horizontal scale, even on the
    // creek bed, so it bounds the whole stone in every direction.
    if (staticCasters) {
      this.cull = true;
      this.tail = new Uint32Array(this.n);
      let extent = 0;
      for (const l of levels) for (const {geometry:g} of l.parts) {
        if (!g.boundingSphere) g.computeBoundingSphere();
        extent = Math.max(extent, g.boundingSphere.center.length() + g.boundingSphere.radius);
      }
      this.radii = Float32Array.from({length:this.n}, (_,i) => Math.abs(matrices[i*16+5]) * extent + .025);
    }
    this.levels = levels.map((L) => {
      const scale = this.adaptive ? (L.zoom===false ? atmo.uPlantScale : treeScale)
                                  : (L.zoom===false ? metres : lodScale);
      const lo = L.in ? L.in[0] : 0;
      const hi = L.out ? L.out[1] : L.max ?? Infinity;
      const capacity = L.zoom !== false && !L.shadowOnly ? this.n :
        localCapacity(this.grid, cell, hi + 1.5 * step, this.n);
      const level = { ...L, lo, hi, selected:new Uint32Array(capacity),
        zoom:L.zoom !== false, count:0, prefix:0 };
      // A trunk and its crown always use the same selected instances.
      // One GPU allocation and one update per attribute for the whole level.
      const packet = tuft?.compact && colors && !L.castShadow && L.parts.length===1 && L.parts[0].colored
        ? grassBuffer(capacity) : null;
      let transforms, tints;
      const meshes = L.parts.map((p) => {
        const mat = L.in || L.out ? fadeVariant(p.material, { in: L.in, out: L.out }, scale) : p.material;
        const m = new THREE.InstancedMesh(p.geometry, mat, packet || transforms ? 0 : capacity);
        transforms ??= m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.instanceMatrix = transforms;
        m.count = 0;
        m.visible = false;
        m.castShadow = !!L.castShadow;
        if (L.shadowOnly) {
          // No triangles for the camera. Only the shadow pass requests
          // the complete circle of occluders, including behind the eye.
          m.onBeforeShadow=()=>{ m.count=m.userData.casters; };
          m.onAfterShadow=()=>{ m.count=0; };
        } else if (this.tail) {
          // Mirrors, reflection probes and shadow cameras see the full
          // set. Shorten the draw only while rendering the player's eye.
          m.onBeforeRender = (_r, _s, cam) => {
            if (cam === this.eye) m.count = level.prefix;
          };
          m.onAfterRender = () => { m.count = level.count; };
        }
        m.receiveShadow = L.receiveShadow ?? true;
        m.name = name;
        if (packet) {
          bindGrass(m,packet);
          transforms=packet.buffer;
        } else if (p.colored && colors) {
          tints ??= new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
          m.instanceColor = tints;
        }
        parent.add(m);
        return m;
      });
      return Object.assign(level, { meshes, transforms, tints, packet });
    });
    this.at = new THREE.Vector3(1e9, 0, 0);
    this.atScale = 0;
    this.facing = new THREE.Vector3();
    this.half = 0;
    this.height=name==='trees:pine' ? 6.2 : name==='trees:broadleaf' ? 4.6 : 0;
    this.reach=this.height ? this.height+2.4 : name==='trees:shrub'?3.7 : 2.5;
    this.atField=1;
    this.planes = new Float64Array(12);
    this.tuft = tuft;
    if (tuft) this.radii = tuftBounds(matrices, levels, tuft);
    // Grass is the densest level, with thousands of similar instances
    // per gather. Reject a whole occupied cell before testing individuals.
    // No sorting or regrouping of the draw data, including during a turn.
    if (tuft && this.n > 256) {
      for (const list of this.grid.values()) {
        if (list.length < 12) continue;
        const b = new THREE.Box3();
        let radius = 0;
        for (const i of list) {
          b.expandByPoint(_ko.fromArray(this.pos, i * 3));
          radius = Math.max(radius, this.radii[i]);
        }
        const sphere = b.getBoundingSphere(new THREE.Sphere());
        list.bound = { center: sphere.center, span: sphere.radius + 1e-4, radius };
      }
    }
  }

  key(ix, iz) { return (ix + 32768) * 65536 + (iz + 32768); }

  // The grid retains world-space origins even when every draw count is
  // zero. Use it to prepare nearby materials outside the current frustum.
  distanceWithin(eye, radius) {
    const { cell, grid, skip, pos } = this;
    let closest = Infinity;
    const x = Math.floor(eye.x / cell), z = Math.floor(eye.z / cell);
    const range = Math.ceil(radius / cell);
    for (let i = x - range; i <= x + range; i++)
      for (let j = z - range; j <= z + range; j++) {
        const list = grid.get(this.key(i, j));
        if (!list) continue;
        for (const k of list) {
          if (skip[k]) continue;
          const d = (eye.x - pos[3*k]) ** 2 + (eye.y - pos[3*k+1]) ** 2 + (eye.z - pos[3*k+2]) ** 2;
          if (d < closest) closest = d;
        }
      }
    return closest <= radius*radius ? Math.sqrt(closest) : Infinity;
  }

  // Skip every instance where test(x, y, z) holds, and gather again at the next update.
  hideWhere(test) {
    const P = this.pos;
    let n = 0;
    for (let i = 0; i < this.n; i++) if (!this.skip[i] && test(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], i)) { this.skip[i] = 1; n++; }
    if (n) this.at.set(1e9, 0, 0);
    return n;
  }

  update(cam, scale, forward, half, field=1, sight=null, planes=null) {
    const cull = this.cull && forward;
    const clip = cull && planes;
    const tuft = clip && this.tuft;
    const still = !cull || (clip ? !changedView(planes,this.planes) : this.facing.dot(forward) > .985 && this.half === half);
    const portal = cull && sight ? sight : null;
    const step = portal ? portal.step : tuft ? Math.min(this.step,tuft.step) : this.step;
    if (!!clip !== !!this.clipped) this.at.set(1e9,0,0);
    if (still && this.room === portal?.room && cam.distanceToSquared(this.at) < step*step &&
        Math.abs(scale - this.atScale) < this.atScale * .043 && Math.abs(field-this.atField)<.042) return;
    this.clipped = !!clip;
    if (clip) this.planes.set(planes);
    this.room = portal?.room;
    this.atField=field;
    this.at.copy(cam);
    this.atScale = scale;
    if (cull) { this.facing.copy(forward); this.half = half; }
    const angle = cull ? Math.min(Math.PI*.5,half+.18) : 0;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const P = this.pos;
    for (const L of this.levels) {
      const s = L.shadowOnly ? 1 : L.zoom ? scale : Math.max(1,field);
      const margin = this.step * 1.5;
      const lo = Math.max(0, L.lo / s - margin), hi = L.hi / s + margin;   // in real metres
      const lo2 = lo * lo, hi2 = hi * hi;
      // The shared fade can move back slightly as quality recovers.
      // Keep the widest visible extent over that interval. A smaller
      // detail band (e.g. tall grass 13-21m) retains its original margin.
      const edge = tuft ? tuft.fadeDist / Math.max(1,field-.043) + step : Infinity;
      let n = 0, tail = 0, first = this.n, last = 0;
      const put = (i, k) => {
        if (k < L.count && i === L.selected[k]) return;
        L.selected[k] = i;
        first = Math.min(first,k);
        last = k+1;
        if (L.packet) {
          storeGrass(L.transforms.array,k,this.matrices,this.colors,i);
          return;
        }
        // No temporary typed-array views on a camera turn.
        const dst=L.transforms.array;
        const src=this.matrices, a=16*k, b=16*i;
        dst[a]=src[b]; dst[a+1]=src[b+1]; dst[a+2]=src[b+2]; dst[a+3]=src[b+3];
        dst[a+4]=src[b+4]; dst[a+5]=src[b+5]; dst[a+6]=src[b+6]; dst[a+7]=src[b+7];
        dst[a+8]=src[b+8]; dst[a+9]=src[b+9]; dst[a+10]=src[b+10]; dst[a+11]=src[b+11];
        dst[a+12]=src[b+12]; dst[a+13]=src[b+13]; dst[a+14]=src[b+14]; dst[a+15]=src[b+15];
        if (L.tints) {
          const t=L.tints.array, col=this.colors, u=3*k, v=3*i;
          t[u]=col[v]; t[u+1]=col[v+1]; t[u+2]=col[v+2];
        }
      };
      const take = (i) => {
        if (this.skip[i]) return;
        const dx = P[i * 3] - cam.x, dy = P[i * 3 + 1] - cam.y, dz = P[i * 3 + 2] - cam.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < lo2 || d2 > hi2) return;
        if (this.tail && clip && !meetsView(planes,dx,dy,dz,this.radii[i]+step,d2)) {
          this.tail[tail++] = i;
          return;
        }
        if (cull && !L.castShadow) {
          // Test the centre of the crown, not the root. Include this
          // specimen's scale, wind and the distance to the next gather.
          const scale=this.height?this.matrices[i*16+5]:1;
          const reach=tuft?this.radii[i]:this.reach*scale;
          if (tuft && d2 > (edge+reach)*(edge+reach)) return;
          const radius=reach+step;
          const y=dy+this.height*scale;
          if (portal && !portal.contains(dx,y,dz,reach)) return;
          const dCenter2=dx*dx+y*y+dz*dz;
          if(clip) {
            if(!meetsView(planes,dx,y,dz,radius,dCenter2))return;
          } else {
            const along=dx*forward.x+y*forward.y+dz*forward.z;
            const side=along*sin+radius;
            if (along < -radius || side*side < (dCenter2-along*along)*cos*cos) return;
          }
        }
        if (this.ids) { this.d2[i] = d2; this.ids[n++] = i; return; }
        put(i, n++);
      };
      if (hi < 1e6 && hi / this.cell < 40) {
        const x0 = Math.floor((cam.x - hi) / this.cell), x1 = Math.floor((cam.x + hi) / this.cell);
        const z0 = Math.floor((cam.z - hi) / this.cell), z1 = Math.floor((cam.z + hi) / this.cell);
        for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
          const list = this.grid.get(this.key(ix, iz));
          if (!list) continue;
          if (tuft && !L.castShadow && list.bound) {
            const {center,span,radius}=list.bound;
            const dx=center.x-cam.x,dy=center.y-cam.y,dz=center.z-cam.z;
            const d2=dx*dx+dy*dy+dz*dz;
            const reach=Math.min(hi,edge+radius)+span;
            if (d2 > reach*reach) continue;
            // The side plane itself can rotate up to 7 degrees. Include
            // both its travel at the cell and at each instance.
            if(!meetsView(planes,dx,dy,dz,radius+step+span*1.13,d2))continue;
          }
          for (let i=0; i<list.length; ++i) take(list[i]);
        }
      } else {
        for (let i = 0; i < this.n; i++) take(i);
      }
      if (this.ids) {
        const ids = this.ids.subarray(0, n).sort(this.byDist);
        for (let k = 0; k < n; k++) put(ids[k], k);
      }
      L.prefix = n;
      for (let j = 0; j < tail; j++) put(this.tail[j], n++);
      L.count = n;
      if (first < last) {
        markRange(L.transforms,first,last);
        if(L.tints)markRange(L.tints,first,last);
      }
      for (const m of L.meshes) {
        m.count = L.shadowOnly ? 0 : n;
        if(L.shadowOnly)m.userData.casters=n;
        m.visible = n > 0;
        if (!n) continue;
        // Bounds: everything gathered lies within `hi` of the camera (cheaper than measuring every instance).
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
        const r = Math.min(hi, 5000) + m.geometry.boundingSphere.radius * 1.5;
        (m.boundingSphere ||= new THREE.Sphere()).set(cam, r);
      }
    }
  }

  report() {
    return { name: this.name, total: this.n, drawn: this.levels.map((L) => L.count) };
  }
}

// A mesh may have changed during a culled frame, before WebGL consumed its
// previous dirty region. Preserve the union until the next actual upload.
function markRange(attribute,first,last) {
  const stride=attribute.stride || attribute.itemSize;
  let a=first*stride, b=last*stride;
  for(const region of attribute.updateRanges) {
    a=Math.min(a,region.start);
    b=Math.max(b,region.start+region.count);
  }
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(a,b-a);
  attribute.needsUpdate=true;
}

// ---------------------------------------------------------------- far stand-ins
// Where far stand-ins take over (buildings, each stack's props).
export const FAR_BAND = [150, 190];

let farMat = null;
export function farMaterial() {
  return (farMat ||= patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, envMapIntensity: 0.6, name: 'far' })));
}

// Opaque, lit meshes can be merged into a stand-in; glass, glowing and shader-animated ones stay as they are.
export function mergeable(m) {
  const mat = m.material;
  return m.isMesh && !m.isInstancedMesh && mat && !Array.isArray(mat) && mat.visible !== false && !mat.transparent && !mat.alphaTest
    && (mat.isMeshStandardMaterial || mat.isMeshLambertMaterial || mat.isMeshPhongMaterial) && !mat.emissiveMap
    && !(mat.emissive && mat.emissiveIntensity * Math.max(mat.emissive.r, mat.emissive.g, mat.emissive.b) > 0.2);
}
// Average colour of a texture (linear), from a small downscaled copy. Cached per texture.
const avgCache = new WeakMap();
function averageColor(tex) {
  if (!tex || !tex.image || tex.userData?.neutralLuma) return null;
  let c = avgCache.get(tex);
  if (c) return c;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 16;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(tex.image, 0, 0, 16, 16);
  const d = g.getImageData(0, 0, 16, 16).data;
  let r = 0, gg = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
  const n = d.length / 4;
  c = new THREE.Color(r / n / 255, gg / n / 255, b / n / 255);
  if (tex.colorSpace === THREE.SRGBColorSpace) c.convertSRGBToLinear();
  avgCache.set(tex, c);
  return c;
}

// Pixels of a baked AO atlas, for sampling into vertex colours.
function atlasSampler(tex, size = 1024) {
  if (!tex || !tex.image || tex.userData?.neutralLuma) return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(tex.image, 0, 0, size, size);
  const d = g.getImageData(0, 0, size, size).data;
  // flipY is off for the atlases (glTF convention): v runs down the image.
  return (u, v) => d[(Math.min(size - 1, Math.max(0, Math.floor(v * size))) * size + Math.min(size - 1, Math.max(0, Math.floor(u * size)))) * 4] / 255;
}


// Only the surviving index stream comes from disk. Bake the material and
// lighting from the actual images on the device. Topology, frame and the
// island rim each participate in matching a stream to its mesh.
function cachedSurface(lod,g,kind,make) {
  const book = lod?.rangeBook;
  if (book) {
    try {
      const hit = book.read?.(g,kind);
      if(hit?.low) {
        lod.cachedIslands++;
        return hit.low;
      }
    } catch { /* Recompute from the original mesh. */ }
  }
  const out = make();
  if(out.length && out.length < g.index.count) book?.record?.(g,kind,out);
  return out;
}

// Merge meshes into one geometry in `parent`'s space, with each vertex coloured by what it looked like: vertex
// colour x material colour x average texture colour x baked AO. `keep` lists extra attributes to carry over
// (the observatory's part index, so the far dome still turns).
export function bakeFar(sources, parent, { keep = [], aoTexture = null, lod = null } = {}) {
  parent.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  const m4 = new THREE.Matrix4(),
    n3 = new THREE.Matrix3();
  const ao = atlasSampler(aoTexture);
  const merged = new THREE.BufferGeometry();
  const tmp = new THREE.Color(),
    v = new THREE.Vector3();

  // Build just one position/index pair for simplification. Avoid holding
  // both a duplicate of each source and a merged copy of the entire island.
  let n = 0,
    corners = 0;
  for (const { geometry: g } of sources) {
    n += g.attributes.position.count;
    corners += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(n * 3);
  let index = new Uint32Array(corners);
  let offset = 0,
    cursor = 0;
  for (const src of sources) {
    const {
      index: idx,
      attributes: { position: p },
    } = src.geometry;
    m4.multiplyMatrices(inv, src.matrixWorld);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i)
        .applyMatrix4(m4)
        .toArray(pos, (offset + i) * 3);
    }
    if (idx) {
      for (let i = 0; i < idx.count; i++) index[cursor++] = offset + idx.array[i];
    } else {
      for (let i = 0; i < p.count; i++) index[cursor++] = offset + i;
    }
    offset += p.count;
  }
  // Keep the old conservative crossfade volume. A simplifier may
  // discard a small detail that used to set one edge of the bounds.
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  let remap = null,
    count = n;
  // Preserve every joint boundary and part selector on the turning dome.
  if (!keep.length && index.length > 3600 && MeshoptSimplifier.supported) {
    const reduced = cachedSurface(lod, { index: { array: index, count: index.length }, attributes: merged.attributes }, 'vista',
      () => MeshoptSimplifier.simplify(index, pos, 3, 3 * Math.floor(index.length * 0.055), 0.002, [
        'Permissive',
        'Prune',
      ])[0]);
    if (reduced.length && reduced.length < index.length) {
      index = reduced instanceof Uint32Array ? reduced : new Uint32Array(reduced);
      // Reorder the surviving vertices by first use. Drop unused
      // vertices *before* evaluating the colors, normals and baked AO.
      [remap, count] = MeshoptSimplifier.compactMesh(index);
    }
  }
  // 0xffff is the WebGL 2 fixed primitive restart index.
  const indices = count <= 65535 ? new Uint16Array(index) : index;
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  const xyz = remap ? new Float32Array(count * 3) : pos;
  const nor = new Float32Array(count * 3),
    col = new Float32Array(count * 3);
  if (remap) merged.setAttribute('position', new THREE.BufferAttribute(xyz, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  for (const k of keep) {
    const a = sources[0].geometry.attributes[k];
    const data = new a.array.constructor(count * a.itemSize);
    merged.setAttribute(k, new THREE.BufferAttribute(data, a.itemSize, a.normalized));
  }
  offset = 0;
  for (const src of sources) {
    const { geometry: g, material: mat } = src;
    m4.multiplyMatrices(inv, src.matrixWorld);
    n3.getNormalMatrix(m4);
    const { position: P, normal: N } = g.attributes;
    const C = mat.vertexColors ? g.attributes.color : null;
    const U1 = mat.aoMap ? g.attributes.uv1 : null;
    const base = mat.color ? mat.color.clone() : new THREE.Color(1, 1, 1);
    const tex = averageColor(mat.map);
    if (tex) base.multiply(tex);
    if (mat.metalness > 0.3) base.multiplyScalar(1 - 0.5 * mat.metalness);
    for (const k of keep) {
      const a = g.attributes[k];
      merged.attributes[k].array.set(a.array, offset * a.itemSize);
    }
    for (let i = 0; i < P.count; i++) {
      const id = offset + i;
      const dest = remap ? remap[id] : id;
      // compactMesh stops the lookup table at the last referenced vertex.
      if (dest === undefined || dest >= count) continue;
      const at = dest * 3;
      if (remap) {
        xyz[at] = pos[id * 3];
        xyz[at + 1] = pos[id * 3 + 1];
        xyz[at + 2] = pos[id * 3 + 2];
      }
      if (N) v.fromBufferAttribute(N, i).applyMatrix3(n3).normalize().toArray(nor, at);
      tmp.copy(base);
      if (C) {
        tmp.r *= C.getX(i);
        tmp.g *= C.getY(i);
        tmp.b *= C.getZ(i);
      }
      if (ao && U1) tmp.multiplyScalar(ao(U1.getX(i), U1.getY(i)));
      tmp.toArray(col, at);
    }
    offset += P.count;
  }
  return merged;
}

// Keep rigid pieces separate while building a single camera mesh. The
// real joint indices are vertex attributes. Shared positions across
// moving parts (shutter, drum, wind vanes) are never weld candidates.

export function reduceJoints(g, limit = 0.01) {
  const { position: p, normal: n, color: c, aPart: a } = g.attributes;
  const indices = g.index.array;
  if (!a || !MeshoptSimplifier.supported || !indices.length) return g;
  const faces = new Map();
  for (let i = 0; i < indices.length; i += 3) {
    const k = a.getX(indices[i]);
    if (!Number.isInteger(k) || k < 0 || k > 255 || k !== a.getX(indices[i + 1]) || k !== a.getX(indices[i + 2]))
      return g;
    let f = faces.get(k);
    if (!f) {
      f = [];
      faces.set(k, f);
    }
    f.push(indices[i], indices[i + 1], indices[i + 2]);
  }
  const result = new Uint32Array(indices.length);
  let total = 0;
  for (const triangles of faces.values()) {
    if (triangles.length < 360) {
      result.set(triangles, total);
      total += triangles.length;
      continue;
    }
    const ids = new Uint32Array(triangles);
    const [local, count] = MeshoptSimplifier.compactMesh(ids);
    const points = new Float32Array(count * 3);
    const surface = new Float32Array(count * 6);
    const back = new Uint32Array(count);
    for (let i = 0; i < local.length; i++) {
      const k = local[i];
      if (k >= count) continue;
      back[k] = i;
      for (let j = 0; j < 3; j++) {
        points[k * 3 + j] = p.array[i * 3 + j];
        surface[k * 6 + j] = n.array[i * 3 + j];
        surface[k * 6 + 3 + j] = c.array[i * 3 + j];
      }
    }
    // Error in metres. Preserve hard edges and variations in the
    // baked light, including the contact under each rotating trim.
    const [pieces] = MeshoptSimplifier.simplifyWithAttributes(
      ids,
      points,
      3,
      surface,
      6,
      [0.032, 0.032, 0.032, 0.096, 0.096, 0.096],
      null,
      3 * Math.floor(ids.length * 0.042),
      limit,
      ['Permissive', 'Prune', 'ErrorAbsolute']
    );
    const keep = pieces.length ? pieces : ids;
    for (let j = 0; j < keep.length; j++) result[total++] = back[keep[j]];
  }
  if (total >= indices.length) return g;
  const out = new THREE.BufferGeometry();
  const list = result.slice(0, total);
  const [remap, count] = MeshoptSimplifier.compactMesh(list);
  out.setIndex(new THREE.BufferAttribute(count <= 65535 ? new Uint16Array(list) : list, 1));
  for (const [key, src] of Object.entries(g.attributes)) {
    const dst = key === 'aPart' ? new Uint8Array(count) : new src.array.constructor(count * src.itemSize);
    for (let i = 0; i < remap.length; i++) {
      const k = remap[i];
      if (k >= count) continue;
      for (let j = 0; j < src.itemSize; j++) dst[k * src.itemSize + j] = src.array[i * src.itemSize + j];
    }
    out.setAttribute(key, new THREE.BufferAttribute(dst, src.itemSize, src.normalized));
  }
  out.boundingSphere = g.boundingSphere.clone();
  out.boundingBox = g.boundingBox.clone();
  return out;
}
