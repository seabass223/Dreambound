import { bankMaterial, littoral } from './runoff.js';
import { scans } from '../render/scans.js';
import * as T from 'three';
import { frog, frogSkin } from './frog.js';
import { pathAt } from './bankSites.js';
import { Rng } from '../core/rng.js';
import { atmo } from '../render/atmosphere.js';
import { patchMaterial } from '../render/materials.js';
import { lodScaleFor } from '../render/lod.js';

const { smoothstep: ramp, clamp } = T.MathUtils;

// The centre supports the feet while the lower laminations run into
// the sloping bank. The west and east edges break at different angles.
// Sites share one draw and reuse the rock face maps from the cliffs.
export function stones(sites) {
  const rng = new Rng(311);
  const points = [],
    colors = [],
    index = [],
    layers = [],
    uv = [];
  const k = 17;
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i],
      x = s.shelf.x,
      y = s.shelf.y,
      z = s.shelf.z;
    const base = points.length / 3;
    const scale = rng.float(0.96, 1.07),
      colour = rng.float(0.72, 1.09);
    const side = Array.from({ length: k }, () => rng.float(0.91, 1.09));
    const rotation = rng.next() * 6.28;
    const dipX = rng.float(-0.19, 0.12),
      dipZ = rng.float(-0.19, 0.08);
    const lean = rng.float(-0.29, 0.29);
    const rings = [
      [0.0001, 0, 0.87],
      [0.59, 0, 1],
      [0.713, -0.001, 1.01],
      [0.713, -0.001, 1.01],
      [0.86, -0.017, 1.23],
      [0.862, -0.023, 1.05],
      [0.77, -0.034, 0.59],
      [0.91, -0.044, 0.89],
      [0.973, -0.051, 1.12],
      [1, -0.065, 0.97],
      [0.84, -0.095, 0.66],
      [0.89, -0.121, 0.64],
      [0.69, -0.194, 0.5],
      [0.48, -0.277, 0.43],
      [0.001, -0.31, 0.4],
    ];
    let band = 0;
    for (let r = 0; r < rings.length; r++) {
      const stride = r <= 2 ? k : k + 1;
      if (r === 3) band = points.length / 3;
      const [rad, h, brightness] = rings[r];
      for (let j = 0; j < stride; ++j) {
        const idx = j % k;
        const source = r === 3 ? base + 2 * k + idx : band + (r - 3) * (k + 1);
        if (r === 3 || j === k) {
          points.push(...points.slice(source * 3, source * 3 + 3));
          colors.push(...colors.slice(source * 3, source * 3 + 3));
          layers.push(...layers.slice(source * 4, source * 4 + 4));
          uv.push((j / k) * 1.52 + i * 0.371, layers[source * 4 + 3] * 1.56 + i * 0.56);
          if (r > 3) {
            const a = source - stride + k;
            // Last edge shares positions, not UVs.
            index.push(a - 1, a, a - 1 + stride, a, a + stride, a - 1 + stride);
          }
          continue;
        }
        const t = (2 * Math.PI * j) / k;
        const c = Math.cos(t),
          sin = Math.sin(t);
        const edge = ramp(r, 1, 4);
        const radius =
          rad * scale * (1 + edge * (side[j] - 1 + 0.069 * Math.cos(3 * t + rotation) + rng.float(-0.032, 0.032)));
        const dx = radius * c * 0.168 + h * lean;
        const dz = radius * sin * 0.149;
        const seam = 0.0036 * Math.sin(4 * t + rotation) + 0.0031 * Math.cos(6 * t);
        const relief = edge * (seam + dx * dipX + dz * dipZ + rng.float(-0.0018, 0.0018));
        const dy = h + Math.min(0.003, relief);
        points.push(x + s.nz * dx + s.nx * dz, y + dy, z - s.nx * dx + s.nz * dz);
        layers.push(dx, dz, i, dy);
        const moss = ramp(Math.sin(4 * t + rotation) + side[j] * 0.7, 0.7, 1.6) * ramp(r, 1, 6);
        const light = colour * brightness * rng.float(0.89, 1.08);
        colors.push((0.77 + 0.21 * moss) * light, (0.83 + 0.65 * moss) * light, (0.9 - 0.49 * moss) * light);
        const a = dx + 0.04 * dz + dy * 0.68,
          b = dz - 0.125 * dx + dy * 0.35;
        if (r < 3) uv.push(a * 1.55 + 0.371 * i, b * 1.55 + 0.56 * i);
        else uv.push((j / k) * 1.52 + i * 0.371, dy * 1.56 + i * 0.56);
        if (r > 3 && j > 0) {
          const a = band + (r - 4) * stride + j;
          index.push(a - 1, a, a - 1 + stride, a, a + stride, a - 1 + stride);
        } else if (r > 0 && r < 3) {
          const a = base + (r - 1) * k + j,
            b = base + (r - 1) * k + ((j + 1) % k);
          index.push(a, b, a + k, b, b + k, a + k);
        }
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  g.setAttribute('ledge', new T.Float32BufferAttribute(layers, 4));
  g.setIndex(index);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  // Round outwards. sqrt(maxDistanceSq) can round below the extreme vertex.
  g.boundingSphere.radius += 0.001;
  return g;
}

function stoneFace(occupied) {
  const texture = scans.rock;
  const m = patchMaterial(
    new T.MeshStandardMaterial({
      name: 'wet slate',
      vertexColors: true,
      roughness: 0.7,
      metalness: 0.015,
      map: texture?.map ?? null,
      normalMap: texture?.normal ?? null,
      normalScale: new T.Vector2(0.8, 0.8),
      roughnessMap: texture?.rough ?? null,
    })
  );
  const prior = m.onBeforeCompile;
  m.customProgramCacheKey = () => 'db:slate';
  m.onBeforeCompile = (sh, r) => {
    prior(sh, r);
    sh.uniforms.occupied = { value: occupied };
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
     attribute vec4 ledge;
     uniform float occupied[16];
     varying vec4 vLedge;
    `
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
      vLedge=vec4(ledge.xy,occupied[int(ledge.z+.5)],ledge.w);`
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
     varying vec4 vLedge;
    `
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      // Soft foot and body contact open up as the legs leave the rock.
      vec2 q=vLedge.xy;
      float layer=-vLedge.w + .074*q.x+.057*q.y;
      float lamina=.58+.42*sin(215.*layer+11.*q.y+3.5*sin(27.*q.x));
      float wet=smoothstep(.017,.135,-vLedge.w);
      float contact=exp(-dot(q*vec2(412.,310.),q));
      float feet=length((vec2(abs(q.x),q.y)-vec2(.039,.033))*vec2(33.,25.));
      float shade=max(.79*contact,.51*exp(-feet*feet));
      diffuseColor.rgb*=vec3(.86,.973,1.11)*(.78+.39*lamina)*(1.-wet*.41)*(1.-vLedge.z*shade);
    `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
      roughnessFactor=clamp(roughnessFactor-wet*.16,.175,.79);
    `
      );
  };
  return m;
}

// An audio bout is only a handful of short notes with their own
// envelopes. Use the same audio clock as the real panners and the
// offline recorder rather than guessing the phase in world seconds.
export function volume(notes, time) {
  let value = 0;
  for (let j = 0; j < notes.length; j++) {
    const [t, end, k] = notes[j];
    if (time < t - 0.051 || time > end + 0.04) continue;
    const attack = ramp(time, t - 0.051, t + 0.007);
    value = Math.max(value, k * attack * (1 - ramp(time, t + 0.44 * (end - t), end + 0.04)));
  }
  return Math.min(1, value);
}

export function chorus(ctx, sites, emitter, height, quiet = false) {
  const { camera, creek, audio, surface } = ctx;
  const fine = frog(true),
    low = frog(false);
  const occupied = new Float32Array(16).fill(1);
  const pads = new T.Mesh(stones(sites), stoneFace(occupied));
  pads.receiveShadow = true;
  pads.name = 'schist by the creek';
  pads.visible = false;
  surface.add(pads);

  const bank = bankMaterial();
  const animals = sites.map((s, i) => {
    const pose = new T.Vector4();
    const hue = [0xc4e29e, 0xe6cf96, 0xdbc590, 0xf8eba5, 0xafe6ab][s.i % 5];
    const shade = new T.Color(hue).multiplyScalar(1.31);
    const mesh = new T.Mesh(i === 0 ? fine : low, frogSkin(pose, shade));
    mesh.name = 'leopard frog';
    mesh.scale.setScalar(0.845 + (0.342 * ((s.i * 17 + 8) % 11)) / 11);
    mesh.position.copy(s.shelf);
    mesh.rotation.order = 'YXZ';
    mesh.receiveShadow = true;
    mesh.visible = false;
    surface.add(mesh);
    const margin = littoral(s, height, bank);
    surface.add(margin);
    return { s, margin, slot: i, pose, mesh, notes: [], away: false, leap: null, ready: 0, phase: s.i * 1.6845 };
  });
  const P = pads.geometry.boundingSphere;
  const bySite = new Map(animals.map((a) => [a.s.i, a]));
  emitter.canCall = (i) => {
    const a = bySite.get(i);
    return !a || (!a.away && a.leap === null);
  };
  emitter.beginCall = (i) => {
    const a = bySite.get(i);
    if (a) a.notes.length = 0;
  };
  emitter.pulse = (i, t, d, k) => {
    const a = bySite.get(i);
    if (a && a.notes.length < 18) a.notes.push([t, t + d, k]);
  };
  const velocity = new T.Vector3();
  let active = false,
    wake = Infinity;
  function update(now, ear, feet) {
    // Observing the valley through glass can reveal a caller but
    // never startle it. Movement, jump timing and calls are independent.
    const scale = lodScaleFor(camera) * (1 + ((ctx.lod?.field ?? 1) - 1) * 0.68);
    const d0 = camera.position.distanceTo(P.center);
    const local = d0 < P.radius + 18 / scale;
    pads.visible = local;
    // When a player leaves the island during a jump, finish the
    // silent cooldown even if the camera comes back very close.
    if (!local && !active && now < wake) return;
    wake = Infinity;
    const squared = feet && feet.distanceToSquared(P.center);
    const canJump = !quiet && feet && squared < (P.radius + 3) ** 2;
    for (const a of animals) {
      const { mesh, s, pose, phase } = a;
      const dist = canJump ? feet.distanceToSquared(s.shelf) : Infinity;
      if (a.away && now >= a.ready && dist > 5.6 ** 2 && camera.position.distanceToSquared(s.shelf) > 8.7 ** 2) {
        a.away = false;
        a.notes.length = 0;
      }
      if (!a.away && a.leap === null && dist < 1.84 ** 2 && Math.abs(feet.y - s.shelf.y) < 1.0) {
        a.leap = now + 0.083;
        a.notes.length = 0;
      }
      const elapsed = a.leap === null ? -1 : now - a.leap;
      if (a.leap !== null && elapsed >= s.flight) {
        a.leap = null;
        a.away = true;
        a.ready = now + 7 + s.i * 0.27;
        if (local && elapsed - s.flight < 0.31) {
          velocity.subVectors(s.target, s.shelf).divideScalar(s.flight);
          const bottom = s.target.y - s.depth;
          if (creek.dive(s.target, bottom, now, velocity)) audio?.play?.('dive', { pos: s.target });
        }
      }
      if (a.away) wake = Math.min(wake, a.ready);
      if (a.leap !== null) wake = Math.min(wake, a.leap + s.flight);
      mesh.visible = false;
      const distance = camera.position.distanceTo(s.shelf) * scale;
      a.margin.visible = local && distance < 7.4;
      occupied[a.slot] = a.away ? 0 : (1 - ramp(elapsed, -0.008, 0.106)) * (1 - ramp(distance, 5, 8.62));
      if (!local || a.away) continue;
      if (distance > 8.62) continue;
      mesh.visible = true;
      mesh.geometry = distance < (ctx.fx?.economical ? 2.53 : 3.66) ? fine : low;
      const t = phase + now;
      const k = a.leap === null ? 0 : clamp(elapsed / s.flight, 0, 1);
      const squat = a.leap === null ? 0 : ramp(elapsed, -0.083, -0.01) * (1 - ramp(elapsed, -0.01, 0.063));
      const fly = ramp(k, 0, 0.25);
      const open = volume(a.notes, ear);
      const blink = ramp(Math.cos(2.41 * t + 0.35 * Math.sin(t)), 0.986, 0.999);
      const swing = quiet ? 0 : 0.098 * Math.sin(1.37 * t) + 0.088 * Math.sin(t * 0.46) + 0.19 * Math.sin(phase);
      pose.set(open, fly, 0.94 * Math.max(blink, ramp(k, 0.81, 0.96)), 0.0018 * Math.sin(t * 6.1) - 0.014 * squat);
      pathAt(s, k, mesh.position);
      mesh.rotation.set(
        fly * (-0.56 + 1.45 * ramp(k, 0.165, 1)),
        s.angle + (1 - fly) * swing,
        fly * 0.06 * Math.sin(phase),
        'YXZ'
      );
    }
    active = local;
  }
  ctx.updaters.push(() => {
    // No regular work on the other islands, except during
    // a magnified view or while retiring the last jump.
    const t = atmo.uTime.value;
    const near =
      ctx.player?.mode === 'walk' && ctx.player.zone === 'surface' && !ctx.riding && ctx.player.onGround;
    update(t, audio?.ctx ? audio.now() : t, near ? ctx.player.feet : null);
  });
  // A single pair warms every site. The actors and banks stay hidden
  // until the first wildlife update, even when restoring beside them.
  const warmMeshes = animals.length ? [pads, animals[0].mesh, animals[0].margin] : [pads];
  return { animals, sites, update, emitter, pads, fine, low, warmMeshes };
}
