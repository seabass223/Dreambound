import { applyCover } from './groundCover.js';
import { scans } from '../render/scans.js';
import { stoneShadows } from './pebbleShadows.js';
import { woodlandBirds } from './birds.js';
import { leafFall } from './leafFall.js';
import { bakeGroundShade, shore } from './scree.js';
import { plantWoodland } from './woodland.js';
import { dressRims } from './rim.js';
import * as THREE from 'three';
import { Rng } from '../core/rng.js';
import { DRY, erodeEdges, looseStone } from '../render/looseStone.js';
import { ColliderBuilder } from './builders.js';
import { Forest, Meadow, TallGrass } from './trees.js';
import { makeRockGeometry, scatter } from './features.js';
import { buildTunnels } from './tunnels.js';
import { buildDome } from './stacks/dome.js';
import { buildRocks } from './stacks/rocks.js';
import { buildEnd } from './stacks/end.js';
import { buildTower } from './stacks/tower.js';
import { buildMountain } from './stacks/mountain.js';
import { LightPool, shareZoneLamp } from '../render/lightpool.js';
import { LodSystem, InstancedLod } from '../render/lod.js';
import { createConstellation } from '../render/constellation.js';

class Pebbles {
  constructor() {
    this.geometries = [0, 1, 2].map((i) => makeRockGeometry(300 + i, 1));
    this.items = this.geometries.map(() => []);
    this.rng = new Rng(9);
  }
  // ry: the stone's turn; given, it draws nothing from the shared stream (so the stones added after it keep theirs).
  addAt(x, y, z, s, geo = this.geometries[0], ry = this.rng.float(0, 6.28)) {
    const stone = { x, y, z, s, ry, sy: s };
    this.items[this.geometries.indexOf(geo)].push(stone);
    return stone;
  }
  // Keep the exposed crown and its wake in place. The shallower shapes
  // need a deeper foot to meet the bed under clear water. Stretch only
  // downwards so sy remains a conservative bound for caster culling.
  addInStream(x, y, z, s, geo, bed) {
    const stone = this.addAt(x, y, z, s, geo);
    if (!geo.boundingBox) geo.computeBoundingBox();
    const { min, max } = geo.boundingBox;
    const top = y + s * max.y;
    stone.sy = Math.max(s, (top - bed + .055) / (max.y - min.y));
    stone.y = top - stone.sy * max.y;
  }
  // keep(x, z): false drops a stone after its random draws, so the others stay where they were.
  scatter(stack, n, rng, accept, keep = null) {
    for (const p of scatter(stack, n, rng, accept, { margin: 1.5 })) {
      const s = Math.pow(rng.next(), 3) * 0.45 + 0.08;
      const geo = this.geometries[rng.int(0, 2)];
      if (!keep || keep(p.x, p.z)) this.addAt(p.x, p.y + s * 0.2, p.z, s, geo);
      else this.rng.float(0, 6.28);   // (its rotation's draw)
    }
  }
  // Pebbles fade out close by; the big stones (dry-stone walls, river boulders) carry further.
  build(parent, lod, creek) {
    const material = looseStone();
    const d = new THREE.Object3D();
    this.geometries.forEach((g, gi) => {
      if (scans.rock) erodeEdges(g, .46);
      for (const [big, out] of [[false, [45, 60]], [true, [110, 140]]]) {
        const list = this.items[gi].filter((p) => (p.sy > 0.26) === big);
        if (!list.length) continue;
        const matrices = new Float32Array(list.length * 16);
        const colors = scans.rock ? new Float32Array(list.length * 3) : null;
        list.forEach((p, i) => {
          d.position.set(p.x, p.y, p.z); d.rotation.set(0, p.ry, 0); d.scale.set(p.s, p.sy, p.s); d.updateMatrix();
          d.matrix.toArray(matrices, i * 16);
          if (colors) {
            // Use the creek's triangle interpolation, including the
            // waterfall lip. Query below the stone so dry tops count.
            const base = p.y - .34, depth = creek.immersed(p.x, base, p.z);
            colors.set([.93 + .19*Math.cos(p.ry), .45 + .39*Math.sin(p.ry*3), depth ? base + depth : DRY], i * 3);
          }
        });
        const group = new InstancedLod(parent, {
          name: 'stones' + gi + (big ? ':big' : ''), staticCasters: true, matrices, colors, step: 5, cell: 32,
          levels: [{ parts: [{ geometry: g, material, colored: !!colors }], out, castShadow: true }],
        });
        if (!big) stoneShadows(group, gi);
        lod.addInstanced(group);
      }
    });
  }
}

// Builds every stack, the tunnels, and all colliders. Returns the context used by the game loop.
// The regression tools need a synchronous build. The browser walks the
// same iterator, yielding to input and paint between expensive sections.
export function buildWorld(base) {
  const phases=worldStages(base);
  let phase;
  do { phase=phases.next(); } while (!phase.done);
  return phase.value;
}

export async function loadWorld(base, loader, pause) {
  const phases=worldStages(base);
  let phase=phases.next();
  while(!phase.done) {
    const [end,caption]=phase.value;
    loader.glide(end,caption);
    await pause();
    phase=phases.next();
    loader.progress(end);
  }
  return phase.value;
}

function* worldStages(base) {
  const surface = new THREE.Group();
  surface.name = 'surface';
  base.scene.add(surface);
  const deferred = [];
  const ctx = {
    ...base,
    surface,
    lightPool: new LightPool(base.scene, 4),
    lod: new LodSystem(base.camera, base.rangeBook),
    stacks: {},
    state: {},
    forest: new Forest(),
    meadow: new Meadow(),
    tallGrass: new TallGrass(),
    pebbles: new Pebbles(),
    deferCollider: (builder, zone) => deferred.push({ builder, zone }),
    lateCollider: (name, zone = 'surface') => { const b = new ColliderBuilder(name); deferred.push({ builder: b, zone }); return b; },
  };

  yield [.14, 'Joining the tunnels'];
  const tunnels = buildTunnels(ctx);
  ctx.tunnels = tunnels;
  ctx.tunnelStation = (name) => ({ ...tunnels.stations[name] });

  yield [.23, 'Lighting the cabin'];
  buildDome(ctx);
  ctx.updateZoneLamp = shareZoneLamp(ctx.scene, ctx.house.hearthLight, ctx.hubLight);
  yield [.32, 'Shaping the river valley'];
  buildRocks(ctx);
  ctx.constellation = createConstellation(ctx);   // the Rocks star map, for the observatory's telescope
  yield [.34, 'Raising the sea stacks'];
  buildEnd(ctx);
  yield [.39, 'Building the tower'];
  buildTower(ctx);
  yield [.46, 'Setting the observatory'];
  buildMountain(ctx);
  tunnels.lounge?.finish();      // its collision and sound after everything else's (props/lounge.js)

  yield [.49, 'Carving the cliffs'];
  for (const s of Object.values(ctx.stacks)) ctx.lod.addTerrain(s);
  // Even the unsculpted wall profile has some projecting lips.
  ctx.physics.reliefWalls=Object.values(ctx.stacks);
  dressRims(ctx);
  shore(ctx,ctx.stacks.end);
  bakeGroundShade(ctx);
  yield [.52, 'Planting the forest'];
  ctx.forest.build(surface, ctx.lod, Object.values(ctx.stacks));
  if (ctx.renderer?.isWebGLRenderer && ctx.forest.roosts?.length) ctx.roost = woodlandBirds(ctx, surface);
  const grass=ctx.meadow.build(surface, ctx.lod, Object.values(ctx.stacks));
  plantWoodland(ctx);
  leafFall(ctx);
  ctx.tallGrass.build(surface, ctx.lod);
  ctx.pebbles.build(surface, ctx.lod, ctx.creek);
  ctx.stacks.mountain.finish();  // no grass through its spur's pebbles, now that the scatter is built (stacks/mountain.js)
  if(grass && scans.thatch && scans.ground && scans.forest) applyCover(ctx.stacks,grass,ctx.forest,ctx.lod.instanced);
  yield [.545, 'Opening the pathways'];
  for (const d of deferred) ctx.physics.addCollider(d.builder.build(), d.zone);
  // Builders contain unmerged copies of the collision meshes. The BVHs
  // above own the final geometry and the builders are never used again.
  deferred.length=0;
  ctx.observatory?.finish();     // the roof station's deck, last: it is switched on only while its ladders meet
  // The lit interior nearest what's in view: the player's feet, or a cutscene's focus far away (main.js ctx.viewFocus).
  ctx.updaters.push(() => { if (ctx.player) ctx.lightPool.update(ctx.viewFocus ?? ctx.player.feet); });
  return ctx;
}
