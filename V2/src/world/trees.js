import { thicket } from './thicket.js';
import { rootGrass } from './grassSlope.js';
import { spruceTips, tipMaterial } from './spruceTips.js';
import { placeRoots, spruceStem, buttressRoots, spruce, leafClusters, aspen, treeProxy } from './canopy.js';
import { perchList } from './perches.js';
import { understory, turf, sedge } from './understory.js';
import { scans } from '../render/scans.js';
import * as THREE from 'three';
import { Rng } from '../core/rng.js';
import { materials, foliageMaterial, patchMaterial, thinLeaf } from '../render/materials.js';
import { Textures } from '../render/textures.js';
import { mergeParts, mat4 } from './builders.js';
import { InstancedLod } from '../render/lod.js';

// Bend foliage normals outward from the crown so alpha cards shade like a volume.
function roundNormals(geo, cy, upBias = 0.35) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i), p.getY(i) - cy, p.getZ(i)).normalize();
    v.y += upBias;
    v.normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
}

function pine(seed, lo = false) {
  const r = new Rng(seed);
  const H = 12;
  const trunk = [];
  trunk.push({ geo: new THREE.CylinderGeometry(0.07, 0.3, H, lo ? 4 : 7, lo ? 1 : 4), matrix: mat4(0, H / 2, 0) });
  if (!lo) trunk.push({ geo: new THREE.CylinderGeometry(0.3, 0.45, 0.6, 7), matrix: mat4(0, 0.3, 0) });
  const cards = [];
  const card = new THREE.PlaneGeometry(1, 1);
  card.translate(0, -0.5, 0); // hinge at the top edge
  for (let y = 2.4; y < H - 0.3; y += lo ? r.float(1.3, 1.6) : r.float(0.45, 0.65)) {
    const f = (y - 2.6) / (H - 2.6);
    const len = (3.2 * (1 - f) + 0.6) * (lo ? 1.12 : 1);
    const n = lo ? Math.round(4 + (1 - f) * 2) : Math.round(7 + (1 - f) * 4);
    const off = r.float(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = off + (i / n) * Math.PI * 2 + r.float(-0.2, 0.2);
      const droop = r.float(0.95, 1.25);
      const m = mat4(0, y, 0, a, 1, 1, 1, 0, 0);
      const local = new THREE.Matrix4().makeScale(len * (lo ? 1.1 : 0.75), len, 1).premultiply(new THREE.Matrix4().makeRotationX(-droop));
      m.multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)).multiply(local);
      cards.push({ geo: card, matrix: m });
    }
  }
  // Leader at the top.
  for (let i = 0; i < 2; i++) cards.push({ geo: card, matrix: mat4(0, H + 0.6, 0, i * Math.PI / 2, 1.0, 1.6, 1) });
  const fol = mergeParts(cards);
  roundNormals(fol, H * 0.45, 0.4);
  return { trunk: mergeParts(trunk), foliage: fol, height: H, radius: 0.3, map: 'needles' };
}

export function broadleaf(seed, lo = false) {
  const r = new Rng(seed);
  const H = 7.5;
  const trunk = [];
  const clusters = [];
  trunk.push({ geo: new THREE.CylinderGeometry(0.16, 0.26, H * 0.75, 7, 3), matrix: mat4(0, H * 0.375, 0) });
  const quad = new THREE.PlaneGeometry(1.25, 1.25);
  const nB = 6;
  for (let b = 0; b < nB; b++) {
    const a = (b / nB) * Math.PI * 2 + r.float(-0.3, 0.3);
    const y0 = H * r.float(0.35, 0.65);
    const len = r.float(1.8, 2.9);
    const tilt = r.float(0.6, 1.0);
    const ex = Math.cos(a) * Math.sin(tilt) * len, ez = -Math.sin(a) * Math.sin(tilt) * len, ey = Math.cos(tilt) * len;
    const mid = new THREE.Vector3(ex / 2, y0 + ey / 2, ez / 2);
    if (!lo) trunk.push({ geo: new THREE.CylinderGeometry(0.04, 0.1, len, 5), matrix: mat4(mid.x, mid.y, mid.z, a, 1, 1, 1, 0, -tilt).premultiply(new THREE.Matrix4()) });
    clusters.push(new THREE.Vector3(ex, y0 + ey + 0.3, ez));
    clusters.push(new THREE.Vector3(ex * 0.55, y0 + ey * 0.6 + 0.4, ez * 0.55));
  }
  clusters.push(new THREE.Vector3(0, H * 0.95, 0), new THREE.Vector3(0.5, H * 0.8, -0.4));
  const leaves = [];
  for (const c of clusters) {
    const n = lo ? 8 : 11;
    const k = lo ? 1.35 : 1;
    for (let i = 0; i < n; i++) {
      const p = new THREE.Vector3(r.float(-1, 1), r.float(-0.7, 0.8), r.float(-1, 1)).normalize().multiplyScalar(r.float(0.3, 1.25));
      leaves.push({ geo: quad, matrix: mat4(c.x + p.x, c.y + p.y, c.z + p.z, r.float(0, 6.28), r.float(0.8, 1.3) * k, r.float(0.8, 1.3) * k, 1, r.float(-1, 1), r.float(-0.6, 0.6)) });
    }
  }
  const fol = mergeParts(leaves);
  roundNormals(fol, H * 0.62, 0.3);
  return { trunk: mergeParts(trunk), foliage: fol, height: H, radius: 0.26, map: 'leaves', clusters, scaffold: trunk.slice(1) };
}

function shrub(seed) {
  const r = new Rng(seed);
  const quad = new THREE.PlaneGeometry(0.9, 0.9);
  const leaves = [];
  for (let i = 0; i < 16; i++) {
    const p = new THREE.Vector3(r.float(-1, 1), r.float(0, 1), r.float(-1, 1)).multiplyScalar(0.7);
    leaves.push({ geo: quad, matrix: mat4(p.x, 0.45 + p.y * 0.6, p.z, r.float(0, 6.28), r.float(0.8, 1.2), 1, 1, r.float(-0.8, 0.8)) });
  }
  const fol = mergeParts(leaves);
  roundNormals(fol, 0.2, 0.5);
  const trunk = mergeParts([{ geo: new THREE.CylinderGeometry(0.03, 0.05, 0.5, 4), matrix: mat4(0, 0.25, 0) }]);
  return { trunk, foliage: fol, height: 1.2, radius: 0, map: 'leaves' };
}

// Trees swap to a stand-in with a quarter of the cards across FAR; shrubs just fade out across SHRUB.
const FAR = [37, 54], SHRUB = [31, 46];
const SPECIES = {
  pine: { make: () => pine(3), makeLo: () => pine(3, true), sway: 0.0011, flutter: 0.004, tint: 0xd8e8d0 },
  broadleaf: { make: () => broadleaf(7), makeLo: () => broadleaf(7, true), sway: 0.002, flutter: 0.012, tint: 0xffffff },
  shrub: { make: () => shrub(9), sway: 0.05, flutter: 0.02, tint: 0xe0f0c8 },
};

// Collects tree placements from every stack, then builds one level-of-detail set per species: full trees (which
// cast shadows) near the camera, low-card stand-ins further out, cross-faded.
export class Forest {
  constructor() {
    this.items = { pine: [], broadleaf: [], shrub: [] };
    this.rng = new Rng(404);
  }

  // rotY and tint (the instance colour, [r, g, b]) default to draws from the forest's own stream (the tint's at build).
  // A placement that brings both draws nothing from it, so it moves no other tree's rotation or colour.
  add(species, x, y, z, scale = 1, rotY = this.rng.float(0, Math.PI * 2), tint = null) {
    this.items[species].push({ x, y, z, scale, rotY, tint });
  }

  // A tint drawn as build() draws its own, from another stream.
  static tint(rng) {
    const h = rng.float(0.8, 1.15);
    return [h * rng.float(0.92, 1.05), h, h * rng.float(0.85, 1.0)];
  }

  radiusOf(species) { return species === 'pine' ? 0.3 : species === 'broadleaf' ? 0.26 : 0; }

  // The foliage's reach at scale 1: for each 0.5 m of height, the widest the crown gets there (from the actual cards,
  // plus a margin for the sway), as [{ y0, y1, r }]. For keeping crowns clear of things, e.g. the dome's glass.
  footprint(species) {
    const cache = (this._footprints ||= {});
    if (cache[species]) return cache[species];
    const p = SPECIES[species].make().foliage.attributes.position, bands = [];
    for (let i = 0; i < p.count; i++) {
      const k = Math.max(0, Math.floor(p.getY(i) / 0.5)), r = Math.hypot(p.getX(i), p.getZ(i));
      bands[k] = Math.max(bands[k] ?? 0, r);
    }
    return (cache[species] = bands.map((r, k) => ({ y0: k * 0.5, y1: k * 0.5 + 0.5, r: r + 0.25 })).filter((b) => b.r > 0));
  }

  build(parent, lod, stacks = []) {
    const M = materials();
    const dummy = new THREE.Object3D();
    const stemMaterials = {};
    for (const [name, list] of Object.entries(this.items)) {
      if (!list.length) continue;
      const sp = SPECIES[name];
      const g = sp.make();
      const map = Textures[g.map]();
      const lo = sp.makeLo?.();
      if (scans.bark && name !== 'shrub') {
        shapeBark(g.trunk);
        shapeBark(lo.trunk);
      }
      if (scans[g.map]) {
        if (name === 'pine') {
          g.foliage=spruce(false);
          lo.foliage=spruce(true, false, !!scans.spruce);
        } else {
          leafClusters(g.foliage,13);
          if(lo)leafClusters(lo.foliage,7,.934);
        }
      }
      const folMat = foliageMaterial(map, sp.sway, sp.flutter, scans[g.map] ?
        (name === 'pine' ? 0xeaffec : 0xbfdaca) : sp.tint, false, name==='shrub' && !!scans.leaves);
      if (name === 'pine' && scans.spruce && scans.needles) {
        // One pigment and alpha contour through the three mesh levels.
        // The crown facing the light also supplies the shadow cutout.
        folMat.map=scans.spruce;
        folMat.color.multiply(new THREE.Color(1.06,1.18,1.04));
      }
      folMat.vertexColors = true;
      folMat.alphaToCoverage = true;
      if (scans[g.map]) folMat.alphaTest=name==='pine' && scans.spruce ? .256 : .34;
      // No leaves indoors: crowns growing close round a building reach through its walls and roof (the Tower stand
      // round the bunker's hood; the dome garden's broadleaf at the cabin's bedroom corner). Inside the cabin, the
      // observatory and the bunker (materials.js interiorMask) they're discarded; outside, over the roofs, they're
      // left alone.
      const fol0 = folMat.onBeforeCompile, key0 = folMat.customProgramCacheKey;
      folMat.onBeforeCompile = (sh, r) => {
        fol0(sh, r);
        // Alpha-tested transparency rejects most of the leaf quad. Only
        // surviving texels need to test rooms and the roof. Reuse the result
        // for ambient lighting later in the same fragment.
        sh.fragmentShader = sh.fragmentShader.replace("vec2 interior = roomLighting(vFogWorld);","vec2 interior = leafRoom;").replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
          vec2 leafRoom = roomLighting(vFogWorld);
          if (leafRoom.x > 0.001) discard;   // (anywhere past the wall line: the mask fades in over its last 12 cm)
          // and inside the cabin's walls and roof too (0.25 m into their ~0.5 m): leaves there glint through the
          // hairline seams between wall and ceiling.
          if (uIntA.z > uIntA.x && vFogWorld.x > uIntA.x - 0.25 && vFogWorld.x < uIntA.z + 0.25) {
            vec3 q = vFogWorld;
            float hd = (uIntA.w - uIntA.y) * 0.5;
            float roofY = mix(uIntB.z, uIntB.y, clamp(abs(q.z - uIntB.w) / hd, 0.0, 1.0));
            if (q.x > uIntA.x - 0.25 && q.x < uIntA.z + 0.25 && q.z > uIntA.y - 0.25 && q.z < uIntA.w + 0.25 && q.y > uIntB.x - 0.3 && q.y < roofY + 0.25) discard;
          }`);
      };
      folMat.customProgramCacheKey = () => key0() + '|indoors';
      const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: folMat.map, alphaTest: folMat.alphaTest });
      const matrices = new Float32Array(list.length * 16), colors = new Float32Array(list.length * 3);
      list.forEach((t, i) => {
        dummy.position.set(t.x, t.y - 0.1, t.z);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        dummy.matrix.toArray(matrices, i * 16);
        const tint = t.tint ?? Forest.tint(this.rng);
        // Pockets of early autumn, consistent across crown detail levels.
        const warm = Math.sin(t.x*3.1 + t.z*19)*.5 + Math.cos(t.z*.25)*.5;
        if (name !== 'pine' && warm > .16) {
          const red = warm > .55;
          colors.set([tint[0]*1.56,tint[1]*(red ? .16 : .49),tint[2]*(red ? .27 : .44)], i*3);
        } else colors.set(tint,i*3);
      });
      const bark=(name==='broadleaf' && scans.aspen)
        ? patchMaterial(new THREE.MeshStandardMaterial({
          map:scans.aspen.map,normalMap:scans.aspen.normal,normalScale:new THREE.Vector2(.76,.76),
          roughnessMap:scans.aspen.rough,roughness:1,vertexColors:true,
        }),{wind:{sway:.0011}}) : M.bark;
      stemMaterials[name]=bark;
      const parts = (t) => [{ geometry: t.trunk, material: bark }, { geometry: t.foliage, material: folMat, colored: true }];
      const levels = sp.makeLo
        ? [{ parts: parts(g), out: FAR, castShadow: true }, { parts: parts(lo), in: FAR, castShadow: false, receiveShadow: false }]
        : [{ parts: parts(g), out: SHRUB, castShadow: true }];
      if(name==='pine' && scans.needles) {
        // Spend the extra branch geometry on the handful of near trees.
        // The stable 110-face shadow version remains independent.
        const close=scans.spruce?[9,14.5]:[16,25];
        levels[0].parts[0].geometry=spruceStem(g.foliage);
        if (scans.spruce) {
          levels[0].parts[1].geometry=spruceTips(g.foliage);
          levels[0].parts[1].material=tipMaterial(folMat,scans.spruce);
        }
        levels[0].out=close;
        levels.splice(1,0,{parts:parts({trunk:g.trunk,foliage:spruce(false,true,!!scans.spruce)}),in:close,out:FAR,castShadow:true});
      }
      if(name==='broadleaf' && scans.leaves) {
        const close=[13,20];
        levels[0].in=close;
        const closeTree = aspen(g);
        if (scans.aspen) this.roosts = perchList(closeTree, matrices);
        levels.unshift({parts:parts(closeTree),out:close,castShadow:true});
      }
      const atlas=scans[name+'-far'];
      if(atlas && lo) {
        const far=[69,90];
        const proxy=new THREE.MeshLambertMaterial({
          map:atlas,alphaTest:name==='pine' ? .254 : .473,side:THREE.DoubleSide,
          color:name==='pine' ? 0xe6fbee : 0xecf1f4,
        });
        // Masks are coverage weighted by the hardware's mip filter.
        // Recover their colour at small scales without a dark fringe.
        proxy.onBeforeCompile=sh=>{
          sh.fragmentShader=sh.fragmentShader.replace('#include <map_fragment>',`
            vec4 canopy=texture2D(map,vMapUv);
            float golden=1.-smoothstep(.08,.51,uSunDir.y);
            vec2 dx=dFdx(vMapUv), dy=dFdy(vMapUv);
            float width2=max(dot(dx,dx),dot(dy,dy));
            float small=smoothstep(.000022,.000265,width2);
            // A diffuse stand-in has no specular lobe. Preserve the
            // green, backlit fraction of the close sprays under low sun.
            vec3 match=mix(vec3(1.01,.97,1.31),vec3(2.06,1.7,2.47),golden);
            diffuseColor.rgb*=canopy.rgb*match/max(.63,canopy.a);
            diffuseColor.a*=canopy.a*(1.-small*.27);
          `).replace('#include <color_fragment>',`
            #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
              // The atlas contains a trunk as well as a crown. Only the
              // foliage should change colour when the season changes.
              float leafMask=smoothstep(.16,.41,vMapUv.y);
              diffuseColor.rgb*=mix(vec3(1.),vColor.rgb,leafMask);
            #endif
          `);
        };
        // Reduce the diameter slightly to account for the union of two
        // views. The trunk centre stays exactly on the original axis.
        thinLeaf(patchMaterial(proxy,{wind:{sway:sp.sway}}));
        const key=proxy.customProgramCacheKey;
        proxy.customProgramCacheKey=()=>key()+'|tree';
        levels.at(-1).out=far;
        const standIn=treeProxy(name==='pine');
        if (name==='broadleaf') standIn.scale(.919,1,.919);
        levels.push({parts:[{geometry:standIn,material:proxy,colored:true}],
          in:far,castShadow:false,receiveShadow:false});
      }
      if(lo && atlas) {
        // Outside the view, a tree can still shade a window or a path.
        // Sun and moon share one stable silhouette across LOD transitions.
        // The shadow map is centred on the player even through a telescope.
        for(const level of levels)level.castShadow=false;
        levels.push({parts:parts(lo),max:55,zoom:false,castShadow:true,shadowOnly:true,receiveShadow:false});
      }
      if(name==='shrub' && scans.leaves){
        const { cane,near,far } = thicket();
        const close=[5.5,9.5];
        const stem=patchMaterial(new THREE.MeshStandardMaterial({
          vertexColors:true,map:bark.map,roughness:.92,color:0xcaa178,
          side:THREE.DoubleSide,
        }),{wind:{sway:sp.sway,brush:true}});
        const coarse={geometry:far,material:folMat,colored:true};
        levels.length=0;
        levels.push(
          { parts:[{geometry:cane, material:stem},{geometry:near,material:folMat,colored:true}],out:close },
          { parts:[coarse],in:close,out:SHRUB },
          { parts:[coarse],max:SHRUB[1],zoom:false,castShadow:true,shadowOnly:true,receiveShadow:false }
        );
      }
      const il = lod.addInstanced(new InstancedLod(parent, { name: 'trees:' + name, matrices, colors, levels, step: 3, cell: 32, sort: true }));
      for(const level of il.levels)if(level.castShadow)level.meshes.at(-1).customDepthMaterial = depthMat;
    }
    if (!scans.bark || !stacks.length) return;
    // Roots follow the local tangent plane while the tree grows straight
    // up. Keep their silhouette stable across the two nearest crown LODs.
    for (const species of ['pine', 'broadleaf']) {
      const roots = [];
      const geometry = buttressRoots(species === 'pine' ? 31 : 53);
      for (const t of this.items[species]) {
        const st = stacks.find((s) => Math.hypot(t.x - s.cx, t.z - s.cz) < s.r);
        if (!st) continue;
        const a = placeRoots(st, t, geometry);
        if (a) roots.push(...a);
      }
      if (!roots.length) continue;
      const material = stemMaterials[species];
      lod.addInstanced(new InstancedLod(parent, {
        name: 'floor:buttress:' + species, matrices: new Float32Array(roots), step: 3, cell: 16,
        levels: [{ parts: [{ geometry, material }], out: [16, 24] }],
      }));
    }
  }
}

// Instanced grass tufts that fade out with distance from the camera; only the tufts within reach are drawn.
export class Meadow {
  constructor() { this.items = []; this.fringe = []; this.banks = []; this.rng = new Rng(77); }

  add(x, y, z, s = 1) { this.items.push(x, y, z, s); }

  build(parent, lod, stacks) {
    const groundCount=this.items.length/4;
    const fringeCount=groundCount+this.fringe.length/4;
    const n=fringeCount+this.banks.length/4;
    if (!n) return;
    // A folded fringe fills the gaps between true blades. Upright normals
    // and a gradient from the dark root keep the far grass visually solid.
    const atlas = !!scans.thatch;
    const geo = turf(atlas);
    const mat = new THREE.MeshLambertMaterial({
      map: scans.thatch || sedge(), vertexColors: true, side: THREE.DoubleSide,
      alphaTest: atlas ? .32 : .265, color: 0xe4dec6,
    });
    // A coverage texture stores a black transparent border. Correct
    // colour darkening in the small mip levels by using the mask for
    // coverage and a soil-to-seed gradient for albedo.
    mat.onBeforeCompile = shader => {
      if (atlas) {
        shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `
          #include <uv_vertex>
          #ifdef USE_INSTANCING
            // Dark and ripe drifts select different pairs of grasses.
            // This uses the existing per-instance tints. No noise or
            // dynamic branch is needed in the fragment shader.
            float ribbon = floor(vMapUv.x);
            float ripe = step(instanceColor.y*1.046,instanceColor.r);
            float seed = step(.0,instanceMatrix[0].x);
            float variety = mod(ribbon+seed,2.)+2.*abs(ripe-step(1.5,ribbon));
            vMapUv = vec2(fract(vMapUv.x),.25*(3.-variety+vMapUv.y));
          #endif
        `);
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
          vec4 straw = texture2D(map,vMapUv);
          // Restore the tint of narrow blades when the mip contains
          // mostly empty space. Preserve the darker leaf bases.
          vec3 blade = straw.rgb/(.62+.38*straw.a);
          diffuseColor.rgb *= mix(blade,vec3(.15,.186,.075),.22);
          diffuseColor.a *= straw.a;
        `);
        return;
      }
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
        vec4 straw = texture2D(map,vMapUv);
        vec3 blade = straw.rgb/max(.72,straw.a);
        float glint = clamp(blade.r*1.61+.23,.18,1.);
        vec3 stem = mix(vec3(.102,.154,.067),vec3(.30,.29,.127),glint);
        diffuseColor.rgb *= mix(stem,blade,.65);
        diffuseColor.a *= straw.a;
      `);
    };
    const wind={brush:true,rooted:atlas,sway:.43,flutter:.014}, fadeDist=39;
    patchMaterial(mat,{wind,fadeDist});
    const dummy = new THREE.Object3D();
    const matrices = new Float32Array(n * 16), colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const bank=i>=fringeCount;
      const values = i<groundCount ? this.items : bank ? this.banks : this.fringe;
      const k0=4*(i<groundCount ? i : i-(bank?fringeCount:groundCount));
      const x=values[k0],y=values[k0+1],z=values[k0+2],s=values[k0+3];
      dummy.position.set(x, y - 0.03, z);
      dummy.rotation.set(0, this.rng.float(0, 6.28), 0);
      const swathe = Math.sin(x*.43+z*.17)+Math.cos(z*.68-Math.sin(x*.36));
      dummy.scale.set(s, s * this.rng.float(.53, 1.22) * (1+.13*swathe), s);
      dummy.updateMatrix();
      dummy.matrix.toArray(matrices, i * 16);
      const k = this.rng.float(.89, 1.24);
      colors.set([k * (this.rng.float(0.9, 1.2)+swathe*.095)*(bank?.78:1), k, k * (bank?.92:.85)], i * 3);
    }
    if(atlas && stacks) rootGrass(matrices,stacks,geo);
    thinLeaf(mat);
    const key=mat.customProgramCacheKey;
    mat.customProgramCacheKey=()=>key()+(atlas?'|thatch':'|turf');
    // Exposed fringes fill only the low cutout layer. Extra ferns
    // and their ground cover would overwhelm the sparse seed heads.
    understory(parent,lod,matrices.subarray(0,16*groundCount),colors.subarray(0,3*groundCount));
    // Gather an extra margin to cover movement between grid updates.
    return lod.addInstanced(new InstancedLod(parent, {
      name: 'grass', matrices, colors, step: 4, cell: 16, tuft: {compact:true,...wind,fadeDist,step:1.4},
      levels: [{ parts: [{ geometry: geo, material: mat, colored: true }], max: 42, zoom: false, castShadow: false }],
    }));
  }
}

// Tall seeding grass, 0.6-1.1 m: three crossed cards per clump that bend much harder in the wind than the tufts.
// Like the tufts they fade out on their own (by TALL_FAR m) and aren't drawn past it, cast no shadows and have no collision.
const TALL_FAR = 55;
export class TallGrass {
  constructor() { this.items = []; this.rng = new Rng(91); }

  // h: height in metres; gold: 0 green to 1 ripe straw. keep: false drops the clump after its random draws (here and
  // in build), so every other clump keeps its rotation, width and tint.
  add(x, y, z, h = 0.9, gold = 0.5, keep = true) { this.items.push(x, y, z, h, gold, keep ? 1 : 0); }

  build(parent, lod) {
    const N = this.items.length / 6;
    let n = 0;
    for (let i = 0; i < N; i++) n += this.items[i * 6 + 5];
    if (!n) return;
    const tex = Textures.tallGrass();
    // A unit-tall clump; two rows of quads up each card so the bend curves.
    const cards = [0, 1, 2].map((k) => {
      const q = new THREE.PlaneGeometry(1.05, 1, 1, 2);
      q.translate(0, 0.5, 0);
      return { geo: q.rotateY((k * Math.PI) / 3) };
    });
    const geo = mergeParts(cards);
    const mid=mergeParts([0,Math.PI*.5].map(angle=>({
      geo:new THREE.PlaneGeometry(1.2,1,1,1).translate(0,.5,0).rotateY(angle),
    })));
    for(const g of [geo,mid]){
      const nrm=g.attributes.normal;
      for(let i=0;i<nrm.count;i++) nrm.setXYZ(i,0,1,0);
    }
    // Lambert: about half the cost of standard shading here, and fill is what tall cards cost.
    const mat = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, color: 0xa9a58f });
    mat.alphaToCoverage = true;
    // Both faces keep the upward normal: a flipped back face would light the clump from below and turn it dark.
    mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize( vNormal );\nnonPerturbedNormal = normal;');
    };
    // The tip moves 0.3 m per unit of wind push (a gust is about 1.5), 2.4x the tufts'. Dithered out across 41-55 m.
    const far = TALL_FAR;
    const wind={brush:true,sway:.3};
    patchMaterial(mat, { wind, fadeDist: far });
    const key = mat.customProgramCacheKey;
    mat.customProgramCacheKey = () => key() + '|up';
    const dummy = new THREE.Object3D();
    const matrices = new Float32Array(n * 16), colors = new Float32Array(n * 3);
    const green = [0.84, 0.96, 0.7], straw = [1.08, 0.96, 0.7];
    for (let j = 0, i = 0; j < N; j++) {
      const [x, y, z, h, gold, keep] = this.items.slice(j * 6, j * 6 + 6);
      const ry = this.rng.float(0, 6.28), w = h * this.rng.float(0.85, 1.25), k = this.rng.float(0.8, 1.1);
      if (!keep) continue;
      dummy.position.set(x, y - 0.04, z);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(w, h, w);
      dummy.updateMatrix();
      dummy.matrix.toArray(matrices, i * 16);
      for (let c = 0; c < 3; c++) colors[i * 3 + c] = k * (green[c] + (straw[c] - green[c]) * gold);
      i++;
    }
    return lod.addInstanced(new InstancedLod(parent, {
      name: 'tallgrass', matrices, colors, step: 4, cell: 16, tuft: {compact:true,...wind,fadeDist:far,step:1.6},
      levels: [
        {parts:[{geometry:geo,material:mat,colored:true}],out:[13,21],zoom:false,castShadow:false},
        {parts:[{geometry:mid,material:mat,colored:true}],in:[13,21],max:far+2,zoom:false,castShadow:false},
      ],
    }));
  }
}

// Longitudinal furrows and a buttressed foot. Work on the render mesh after
// computing collision / canopy clearance so the authored paths stay stable.
function shapeBark(g) {
  const {position:p,uv,color} = g.attributes;
  for (let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const theta = Math.atan2(z,x);
    const k = 1 + .046*Math.sin(3*theta+y*.7) + Math.exp(-Math.max(y,0)*4)*(.31+.19*Math.cos(theta*5));
    // Embed the trunk skirt even on the steep face below the summit.
    const h = y < .001 ? y-.84 : y;
    p.setXYZ(i,x*k,h,z*k);
    uv.setY(i,h*.47);
    const foot=.56+.44*Math.min(1,y*.75);
    color.setXYZ(i,foot,foot,foot);
  }
}
