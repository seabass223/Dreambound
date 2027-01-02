import * as THREE from 'three';
import { fadeVariant, lodScaleFor, lodState } from './lod.js';
import { SCOPE_FOV } from '../world/skyTarget.js';
import { mapUpload, stageMaps, ownsMap } from './modelMaps.js';

// A buffer allocation happens when something enters the render list. compile()
// alone doesn't do it. Use the actual attributes and material on a scratch
// mesh. Zero indices give us a VAO and upload, without any scene fragments,
// object hooks, mirrors, reprojection history, or changes to the live graph.
function uploader({ renderer, scene, camera, fx }) {
  const stage = new THREE.Scene();
  stage.userData.prepareLanding = true;
  stage.matrixWorldAutoUpdate = false;
  scene.traverse((o) => {
    if (o.isLight) stage.children.push(o);
  });
  const slot = stage.children.length;
  const mesh = new THREE.Mesh(),
    points = new THREE.Points(),
    lines = new THREE.LineSegments();
  const instances = new THREE.InstancedMesh(new THREE.BufferGeometry(), mesh.material, 0);
  instances.boundingSphere = new THREE.Sphere();
  for (const o of [mesh, points, lines, instances]) {
    o.frustumCulled = false;
    o.layers.enableAll();
  }
  let target;
  return ({ object, geometry, material }) => {
    if (!target) {
      const t = fx.composer.readBuffer.texture;
      target = new THREE.WebGLRenderTarget(1, 1, {
        type: t.type,
        format: t.format,
        colorSpace: t.colorSpace,
        depthBuffer: false,
      });
    }
    const probe = object.isInstancedMesh ? instances : object.isPoints ? points : object.isLine ? lines : mesh;
    if (probe === instances) {
      probe.instanceMatrix = object.instanceMatrix;
      probe.instanceColor = object.instanceColor;
    }
    probe.name = object.name;
    probe.geometry = geometry;
    probe.material = material;
    probe.receiveShadow = object.receiveShadow;
    stage.children[slot] = probe;
    stage.fog = scene.fog;
    stage.environment = scene.environment;
    const { start, count } = geometry.drawRange;
    const { shadowMap } = renderer;
    const { autoUpdate, needsUpdate } = shadowMap;
    const saved = renderer.getRenderTarget();
    try {
      shadowMap.autoUpdate = false;
      shadowMap.needsUpdate = false;
      geometry.setDrawRange(0, 0);
      renderer.setRenderTarget(target);
      renderer.render(stage, camera);
    } finally {
      geometry.setDrawRange(start, count);
      stage.children.length = slot;
      renderer.setRenderTarget(saved);
      shadowMap.autoUpdate = autoUpdate;
      shadowMap.needsUpdate = needsUpdate;
    }
  };
}

const MAPS = [
  'map',
  'normalMap',
  'envMap',
  'aoMap',
  'emissiveMap',
  'roughnessMap',
  'metalnessMap',
  'alphaMap',
  'lightMap',
  'bumpMap',
];

function size(geometry) {
  let n = geometry.index?.array.byteLength || 0;
  for (const a of Object.values(geometry.attributes))
    if (!a.isInterleavedBufferAttribute || !a.offset) n += a.array.byteLength;
  return n;
}

export function createLanding(ctx) {
  const { lod, renderer, camera, scene, fx } = ctx;
  const upload = uploader(ctx);
  const maps = mapUpload(renderer);
  let seen = new WeakSet();
  const queue = [],
    programs = [];
  // Three tracks the resources already allocated by ordinary play. When a
  // device loses its context, Three recreates the property map as well.
  const programOf = (m) => renderer.properties.has(m) && renderer.properties.get(m).currentProgram;
  const resident = (t) => renderer.properties.has(t) && renderer.properties.get(t).__version === t.version;
  const scatter = new Set(lod.instanced.flatMap((il) => il.levels.flatMap((l) => l.meshes)));
  // These rooms inject extra samplers in onBeforeCompile. They aren't
  // visible in the material's map slots before that first compilation.
  const blueprint = ctx.mine?.notes?.blueprint;
  const rooms = {
    cave: ctx.caveAsset,
    // Both sides of the print can enter the shadow pass on first zoom.
    mountain: { ...ctx.shedAsset, front: blueprint?.front.material.map, back: blueprint?.back.material.map },
    lounge: ctx.loungeAsset,
    tower: ctx.bunkerAsset,
  };
  const arrivals = new THREE.Frustum(),
    view = new THREE.Matrix4(),
    viewProjection = new THREE.Matrix4();
  const ahead = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0);
  let linked = 0, reflected = 0;
  let cursor = 0;
  const eye = new THREE.Vector3(),
    bounds = new THREE.Sphere();
  const island = ctx.stacks.end;
  const headland = new THREE.Vector3(island.cx, island.top, island.cz);

  function texture(t, requested, area) {
    if (
      !t?.isTexture ||
      !t.image ||
      t.isRenderTargetTexture ||
      seen.has(t) ||
      resident(t) ||
      requested.has(t) ||
      (area && !ownsMap(t, area))
    )
      return;
    requested.add(t);
    queue.push(t);
  }

  function materialMaps(m, requested, area) {
    for (const k of MAPS) texture(m[k], requested, area);
    if (m.uniforms) for (const u of Object.values(m.uniforms)) texture(u.value, requested, area);
    // The carvings add this sampler only when the shader is compiled.
    texture((m.userData.lodBase || m).userData.carve, requested, area);
  }

  // A landing view can see the shell of a building while its controls
  // are still beyond their LOD cutoff. Link both sides of nearby fades
  // before the player walks up to them. Do not upload their maps or meshes.
  // Synchronous drivers already linked the scene at startup. They still
  // need the targeted uploads for the telescope and terminal cameras.
  function surroundings(requested, nearby) {
    // The tower switches share their material with static steel, and
    // falling chunks share theirs with resting debris. Those draws need
    // instancing or batching even when a plain mesh has linked first.
    const variants = new Set();
    const link = (object, material = object.material) => {
      const variant = object.isBatchedMesh || (object.isInstancedMesh && !scatter.has(object));
      if (!material?.visible || (variant ? variants.has(material) : requested.has(material) || programOf(material))) return;
      (variant ? variants : requested).add(material);
      programs.push({ object, material, variant });
    };
    // Birds are hidden until the audio scheduler gives them a perch.
    if (ctx.roost?.pool.length) link(ctx.roost.pool[0].mesh);
    if (ctx.constellation) link(ctx.constellation.points);
    const vegetation = (il) => {
      for (const level of il.levels) for (const o of level.meshes) link(o);
    };
    for (const il of nearby) vegetation(il);
    for (const e of lod.entries) {
      if (e.sphere.distanceToPoint(eye) > 125) continue;
      e.meshes.forEach((o, i) => {
        link(o, e.base[i]);
        if (e.fade) link(o, fadeVariant(e.base[i], { in: e.fin, out: e.out }));
      });
    }
    // Visible proxies on the other side of the camera can come into
    // view just by turning around, even from the starting position.
    ctx.surface.traverseVisible(o => {
      if (o.isMesh && !scatter.has(o)) link(o);
    });
    // Like the birds, these can appear at any time without an LOD
    // transition. Request just the shared programs, after local work.
    if (ctx.chorus) for (const o of ctx.chorus.warmMeshes) link(o);

    // The gatehouse is the last stop before the final island. Nothing
    // on the descent should have to link the storm or the meadow.
    const rocks = ctx.stacks.rocks;
    if (eye.distanceTo(headland) < 95 || rocks.torTop?.distanceTo(eye) < 125) {
      link(ctx.storm.rain);
      link(ctx.storm.bolt);
      for (const il of lod.instanced) if (il.distanceWithin(headland, 48) <= 48) vegetation(il);
    }

    const scope = ctx.observatory?.root.position;
    if (scope && rocks.torTop && scope.distanceTo(eye) < 125) {
      prepareView(requested, link, scope, rocks.torTop);
    } else if (rocks.hiddenCam && ctx.observatory?.st.coords && !ctx.state.tor.exploded &&
      ctx.bunker?.spawn?.pos.distanceTo(eye) < 15) {
      // CAM 07 cuts straight from the terminal to the tree on Rocks.
      // Its shot includes the dormant blast and the far bank beyond.
      const pos = rocks.hiddenCam.pos;
      for (const il of lod.instanced) if (il.distanceWithin(pos, 95) <= 95) vegetation(il);
      prepareView(requested, link, pos);
      const parts = ctx.torBlast?.parts;
      // These effects stay hidden until the charges fire. Compiling the
      // debris alone still leaves three particle shaders on that frame.
      parts?.fxGroup.traverse(o => {
        if (o.isMesh) link(o);
      });
      const chunks = parts?.flying;
      if (chunks) {
        link(chunks);
        link(chunks, chunks.customDepthMaterial);
      }
    }
  }

  // An eyepiece sweep can reveal any island, but only the sightline
  // to the hatch target needs its buffers all at once. The terminal
  // camera has a wide view and follows moving rocks after the blast.
  function prepareView(requested, link, from, peak) {
    const zoom = peak ? lodScaleFor({ fov: SCOPE_FOV }) : 1;
    const sight = peak && new THREE.Ray(from, peak.clone().sub(from).normalize());
    const cone = Math.tan(THREE.MathUtils.degToRad(SCOPE_FOV / 2)) * Math.hypot(1, camera.aspect);
    const jobs = [];
    for (const e of lod.entries) {
      const state = lodState(e, from, zoom);
      if (sight ? !state : e.sphere.distanceToPoint(from) > 150) continue;
      let root = e.target;
      while (root && root !== ctx.surface) root = root.parent;
      if (!root) continue;
      // Include the offset of the lens from the dome axis.
      const { center, radius } = e.sphere;
      const inSight = sight ? sight.distanceToPoint(center) <= radius + 6 + from.distanceTo(center) * cone
        : e.sphere.distanceToPoint(from) <= 95;
      e.meshes.forEach((o, i) => {
        const base = e.base[i];
        const material = state === 1 && e.fade ? fadeVariant(base, { in: e.fin, out: e.out }) : base;
        link(o, material);
        if (!sight && e.fade) {
          link(o, base);
          link(o, fadeVariant(base, { in: e.fin, out: e.out }));
        }
        if (o.customDepthMaterial) link(o, o.customDepthMaterial);
        if (!inSight || !state || !material.visible || o.isSkinnedMesh || o.isBatchedMesh || !o.geometry?.attributes.position) return;
        materialMaps(material, requested);
        const key = o.isInstancedMesh ? o : o.geometry;
        if (seen.has(key) || requested.has(key)) return;
        requested.add(key);
        jobs.push({ object: o, geometry: o.geometry, material, key, bytes: size(o.geometry) });
      });
    }
    queue.push(...jobs);
  }

  // Use the view at the new doors, without running a second world update
  // or disturbing any current fades or instance transforms during travel.
  function schedule(end, area) {
    maps.cancel();
    linked = cursor = programs.length = queue.length = 0;
    end.root.localToWorld(eye.set(0, 1.6, -1.2));
    end.root.localToWorld(ahead.set(0, 1.5, 0));
    view.lookAt(eye, ahead, up).setPosition(eye).invert();
    arrivals.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, view));
    const outside = end.def.zone === 'surface';
    const root = outside ? ctx.surface : area === 'lounge' ? ctx.tunnels.lounge.root : ctx.tunnels.cave.root;
    const candidates = [], nearby = [],
      overrides = new Map(),
      hidden = new Set(),
      full = new Map();
    const scale = lod.scale;
    for (const e of lod.entries) {
      const state = lodState(e, eye, scale);
      if (!state) {
        hidden.add(e.target);
      } else if (e.fade) {
        e.meshes.forEach((m, i) =>
          overrides.set(m, state === 1 ? fadeVariant(e.base[i], { in: e.fin, out: e.out }) : e.base[i])
        );
      }
    }
    if (outside) {
      for (const t of lod.terrain) {
        if (Math.max(t.sphere.distanceToPoint(eye), t.below?.distanceToPoint(eye) ?? 0) * scale < 90)
          full.set(t.mesh, t.full);
      }
    }
    const add = (object, geometry, material, d) => {
      if (!material?.visible || !geometry?.attributes.position) return;
      candidates.push({ object, geometry, material, d });
    };
    function collect(o) {
      if (hidden.has(o)) return;
      if ((o.isMesh || o.isPoints || o.isLine) && !scatter.has(o) && !o.isSkinnedMesh) {
        const g = full.get(o) || o.geometry;
        const bound = o.isInstancedMesh ? o : g;
        if (!bound.boundingSphere) bound.computeBoundingSphere();
        bounds.copy(bound.boundingSphere).applyMatrix4(o.matrixWorld);
        const distance = bounds.distanceToPoint(eye);
        const facesDoor = arrivals.intersectsSphere(bounds);
        if (distance <= 95 || (facesDoor && outside && (o.visible || overrides.has(o))))
          add(o, g, overrides.get(o) || o.material, distance + (facesDoor ? 0 : 60));
      }
      for (const child of o.children) collect(child);
    }
    collect(root);
    if (outside)
      for (const il of lod.instanced) {
        const d = il.distanceWithin(eye, 95);
        if (d > 95) continue;
        nearby.push(il);
        for (const l of il.levels) {
          if ((l.zoom ? scale : 1) * d > l.hi + il.step * 2) continue;
          for (const o of l.meshes) add(o, o.geometry, o.material, Math.max(d, l.lo));
        }
      }
    candidates.sort((a, b) => a.d - b.d);
    const jobs = [],
      requested = new Set();
    // Give each its own upload before a draw can request several at once.
    if (rooms[area]) for (const t of Object.values(rooms[area])) texture(t, requested, area);
    for (const job of candidates) {
      const { object: o, geometry: g, material: m } = job;
      const key = o.isInstancedMesh ? o : g;
      if (!requested.has(m)) {
        requested.add(m);
        materialMaps(m, requested, area);
        if (!programOf(m)) programs.push({ object: o, material: m });
      }
      if (seen.has(key) || requested.has(key)) continue;
      // A distant object can be visible from this landing through its
      // proxy. Do not pull a neighbouring island's detailed maps back in.
      if (MAPS.some((k) => m[k] && !ownsMap(m[k], area))) continue;
      requested.add(key);
      jobs.push({ ...job, key, bytes: size(g) });
    }
    stageMaps(area, seen, queue);
    for (const t of queue) requested.add(t);
    queue.push(...jobs);
    if (outside) surroundings(requested, nearby);
  }

  return {
    schedule,
    prime(restoring) {
      eye.copy(camera.position);
      // A turn in the bedroom can reveal both sides of the first lift.
      // Upload its shared maps one at a time before that first turn.
      const requested = new Set();
      for (const t of Object.values(ctx.elevatorAsset)) texture(t, requested);
      const nearby = [];
      for (const il of lod.instanced) {
        const d = il.distanceWithin(eye, 95);
        if (d > 95) continue;
        nearby.push(il);
        // The bedroom overlooks the woods. A first turn through the
        // window can request all three leaf maps in the same frame.
        if (!restoring && d <= 48 && il.name.startsWith('floor:'))
          for (const o of il.levels[0].meshes) materialMaps(o.material, requested);
      }
      surroundings(requested, nearby);
    },
    reset() {
      maps.cancel();
      seen = new WeakSet();
      reflected = linked = cursor = programs.length = queue.length = 0;
    },
    cancel() {
      maps.cancel();
      linked = cursor = programs.length = queue.length = 0;
    },
    // Three queries uniform locations and shader diagnostics on first
    // use, even for a linked shader. Inspect one ready program before
    // submitting this frame, while the previous draw has had time to
    // finish. Unchecked entries initialise normally on first use.
    inspect() {
      if (cursor !== queue.length || !renderer.extensions.has('KHR_parallel_shader_compile')) return;
      const list = renderer.info.programs;
      reflected = Math.min(reflected, list.length);
      const p = list[reflected];
      if (p?.isReady()) {
        p.getUniforms();
        reflected++;
      }
    },
    // An inexpensive link request may share a frame with one upload.
    // The timer only bounds additional work. Drivers can still stall on
    // an individual program or buffer. Never spin or wait for the GPU.
    step() {
      if (linked === programs.length && cursor === queue.length) return;
      const t = performance.now();
      if (linked < programs.length) {
        const { object: o, material, variant } = programs[linked++];
        if (variant || !programOf(material)) {
          const prev = renderer.getRenderTarget(),
            original = o.material;
          try {
            renderer.setRenderTarget(fx.composer.readBuffer);
            o.material = material;
            renderer.compile(o, camera, scene);
          } finally {
            o.material = original;
            renderer.setRenderTarget(prev);
          }
          if (performance.now() - t >= 1.2) return;
        }
      }
      if (cursor === queue.length) return;
      const job = queue[cursor];
      if (job.isTexture) {
        if (resident(job)) maps.cancel();
        else if (!maps.step(job)) return;
        cursor++;
        seen.add(job);
        return;
      }
      let bytes = 0,
        n = 0,
        next = job;
      do {
        // Even a zero-index draw asks the driver for shader uniforms.
        // Defer it while a parallel link is pending instead of stalling
        // the moving car. Link requests above keep advancing each frame.
        const program = programOf(next.material);
        if (program ? !program.isReady() : linked < programs.length) return;
        cursor++;
        upload(next);
        seen.add(next.key);
        bytes += next.bytes;
        if (
          cursor === queue.length ||
          queue[cursor].isTexture ||
          ++n >= 4 ||
          bytes + queue[cursor].bytes > 1024 * 1024 ||
          performance.now() - t >= 1.2
        )
          break;
        next = queue[cursor];
      } while (true);
    },
  };
}
