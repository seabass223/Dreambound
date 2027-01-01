import * as THREE from 'three';
import { fadeVariant } from './lod.js';
import { stageMaps, ownsMap } from './modelMaps.js';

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

// Skip instance levels whose entire scatter is on another island. The
// grid contains world-space origins even when a level's draw count is 0.
function scatterDistance(il, eye) {
  let closest = Infinity;
  const { cell, grid, skip, pos } = il;
  const x = Math.floor(eye.x / cell),
    z = Math.floor(eye.z / cell);
  const range = Math.ceil(95 / cell);
  for (let i = x - range; i <= x + range; i++)
    for (let j = z - range; j <= z + range; j++) {
      const list = grid.get(il.key(i, j));
      if (!list) continue;
      for (const k of list) {
        if (skip[k]) continue;
        const d = (eye.x - pos[3 * k]) ** 2 + (eye.y - pos[3 * k + 1]) ** 2 + (eye.z - pos[3 * k + 2]) ** 2;
        if (d < closest) closest = d;
        if (closest < 4) return 0;
      }
    }
  return Math.sqrt(closest);
}

function size(geometry) {
  let n = geometry.index?.array.byteLength || 0;
  for (const a of Object.values(geometry.attributes))
    if (!a.isInterleavedBufferAttribute || !a.offset) n += a.array.byteLength;
  return n;
}

export function createLanding(ctx) {
  const { lod, renderer, camera, scene, fx } = ctx;
  const upload = uploader(ctx);
  let seen = new WeakSet();
  const queue = [],
    programs = [];
  // Three tracks the resources already allocated by ordinary play. When a
  // device loses its context, Three recreates the property map as well.
  const hasProgram = (m) => renderer.properties.has(m) && renderer.properties.get(m).currentProgram;
  const resident = (t) => renderer.properties.has(t) && renderer.properties.get(t).__version === t.version;
  const scatter = new Set(lod.instanced.flatMap((il) => il.levels.flatMap((l) => l.meshes)));
  const arrivals = new THREE.Frustum(),
    view = new THREE.Matrix4(),
    viewProjection = new THREE.Matrix4();
  const ahead = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0);
  let linked = 0;
  let cursor = 0;
  const eye = new THREE.Vector3(),
    bounds = new THREE.Sphere();

  // Use the view at the new doors, without running a second world update
  // or disturbing any current fades or instance transforms during travel.
  function schedule(end, area) {
    linked = cursor = programs.length = queue.length = 0;
    end.root.localToWorld(eye.set(0, 1.6, -1.2));
    end.root.localToWorld(ahead.set(0, 1.5, 0));
    view.lookAt(eye, ahead, up).setPosition(eye).invert();
    arrivals.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, view));
    const outside = end.def.zone === 'surface';
    const root = outside ? ctx.surface : area === 'lounge' ? ctx.tunnels.lounge.root : ctx.tunnels.cave.root;
    const candidates = [],
      overrides = new Map(),
      hidden = new Set(),
      full = new Map();
    const scale = lod.scale;
    for (const e of lod.entries) {
      const c = e.sphere.center.distanceTo(eye),
        r = e.sphere.radius;
      const near = Math.max(0, c - r) * scale,
        far = (c + r) * scale;
      if ((e.out && near >= e.out[1]) || (e.fin && far <= e.fin[0])) {
        hidden.add(e.target);
      } else if (e.fade) {
        const fading = (e.out && far > e.out[0]) || (e.fin && near < e.fin[1]);
        e.meshes.forEach((m, i) =>
          overrides.set(m, fading ? fadeVariant(e.base[i], { in: e.fin, out: e.out }) : e.base[i])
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
        const d = scatterDistance(il, eye);
        if (d > 95) continue;
        for (const l of il.levels) {
          if ((l.zoom ? scale : 1) * d > l.hi + il.step * 2) continue;
          for (const o of l.meshes) add(o, o.geometry, o.material, Math.max(d, l.lo));
        }
      }
    candidates.sort((a, b) => a.d - b.d);
    const jobs = [],
      requested = new Set();
    function texture(t) {
      if (
        !t?.isTexture ||
        !t.image ||
        t.isRenderTargetTexture ||
        seen.has(t) ||
        resident(t) ||
        requested.has(t) ||
        !ownsMap(t, area)
      )
        return;
      requested.add(t);
      queue.push(t);
    }
    for (const job of candidates) {
      const { object: o, geometry: g, material: m } = job;
      const key = o.isInstancedMesh ? o : g;
      if (!requested.has(m)) {
        requested.add(m);
        for (const k of MAPS) texture(m[k]);
        if (m.uniforms) for (const u of Object.values(m.uniforms)) texture(u.value);
        if (!seen.has(m) && !hasProgram(m)) programs.push({ object: o, material: m });
      }
      if (seen.has(key) || requested.has(key)) continue;
      // A distant object can be visible from this landing through its
      // proxy. Do not pull a neighbouring island's detailed maps back in.
      if (MAPS.some((k) => m[k] && !ownsMap(m[k], area))) continue;
      requested.add(key);
      jobs.push({ ...job, key, bytes: size(g) });
    }
    stageMaps(area, seen, queue);
    queue.push(...jobs);
  }

  return {
    schedule,
    reset() {
      seen = new WeakSet();
      linked = cursor = programs.length = queue.length = 0;
    },
    cancel() {
      linked = cursor = programs.length = queue.length = 0;
    },
    // An inexpensive link request may share a frame with one upload.
    // The timer only bounds additional work. Drivers can still stall on
    // an individual program or buffer. Never spin or wait for the GPU.
    step() {
      if (linked === programs.length && cursor === queue.length) return;
      const t = performance.now();
      if (linked < programs.length) {
        const { object: o, material } = programs[linked++];
        if (!hasProgram(material)) {
          const prev = renderer.getRenderTarget(),
            original = o.material;
          try {
            renderer.setRenderTarget(fx.composer.readBuffer);
            o.material = material;
            renderer.compile(o, camera, scene);
            seen.add(material);
          } finally {
            o.material = original;
            renderer.setRenderTarget(prev);
          }
          if (performance.now() - t >= 1.2) return;
        }
      }
      if (cursor === queue.length) return;
      const job = queue[cursor++];
      if (job.isTexture) {
        renderer.initTexture(job);
        seen.add(job);
        return;
      }
      let bytes = 0,
        n = 0,
        next = job;
      do {
        upload(next);
        seen.add(next.key);
        bytes += next.bytes;
        if (
          cursor === queue.length ||
          ++n >= 4 ||
          bytes + queue[cursor].bytes > 1024 * 1024 ||
          performance.now() - t >= 1.2
        )
          break;
        next = queue[cursor++];
      } while (true);
    },
  };
}
