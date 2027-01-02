import * as THREE from 'three';
import { resetMaps } from './modelMaps.js';
import { createLanding } from './landing.js';

// The car has a closed outer shell, opaque door leaves and overlapping seals.
// Test the eye, not the player. A cutaway can be on another island. Leave a
// generous margin for the near plane, and always draw both sides of an open
// door. No shadow casters, colliders, hitboxes or call buttons are hidden.
const local = new THREE.Vector3();
export function showInterior(end, eye) {
  const p = local.copy(eye).applyMatrix4(end.inv);
  const show = end.open !== 0 || (Math.abs(p.x) < 1.6 && p.y > -0.6 && p.y < 3.2 && p.z > -2.95 && p.z < 0.6);
  if (end.interior[0].visible !== show) for (const m of end.interior) m.visible = show;
}

// While both doors are fully shut only the occupied car and its lights can
// be seen. Keep the car's original materials, controls and collision active.
// No scene graph reparenting or geometry rebuild on either side of a ride.
const CAR_LAYER = 12,
  STARS = 13,
  CRT = 14;
export function createTransit(ctx, lighting, sky) {
  const { scene, camera, fx } = ctx;
  const landing = createLanding(ctx);
  let destination = null,
    cabin = null,
    mask = camera.layers.mask;
  const aboard = (o) => o.layers.enable(CAR_LAYER);
  const ashore = (o) => o.layers.disable(CAR_LAYER);
  // At a high telescope elevation only the sky and its survey stars
  // intersect the eyepiece. A seated terminal viewer sees just that room.
  // Use the ordinary world again for the camera relay and telescope below.
  sky.mesh.layers.enable(STARS);
  ctx.constellation?.points.layers.enable(STARS);
  ctx.bunker?.room?.group.traverse((o) => o.layers.enable(CRT));
  scene.traverse((o) => {
    if (o.isLight) for (const channel of [CAR_LAYER, STARS, CRT]) o.layers.enable(channel);
  });
  const direction = new THREE.Vector3();
  let restricted = false;

  const areaByEnd = new Map();
  for (const e of ctx.elevators)
    for (const [key, end] of Object.entries(e.ends)) {
      const area =
        end.def.zone === 'tunnel'
          ? key === 'lounge' || e.id === 'study'
            ? 'lounge'
            : 'cave'
          : e.id === 'study'
            ? 'tower'
            : e.id;
      areaByEnd.set(end, area);
    }

  ctx.onRide = (riding, end, origin) => {
    if (riding === ctx.riding) return;
    ctx.riding = riding;
    destination = riding ? end : null;
    if (riding) {
      mask = camera.layers.mask;
      cabin = origin.root;
      cabin.traverse(aboard);
      camera.layers.set(CAR_LAYER);
      landing.schedule(end, areaByEnd.get(end));
    } else {
      cabin.traverse(ashore);
      cabin = null;
      camera.layers.mask = mask;
      landing.cancel();
      lighting.sun.shadow.needsUpdate = true;
    }
  };
  return {
    prime: landing.prime,
    releaseMaps: resetMaps,
    reset() {
      landing.reset();
      if (destination) landing.schedule(destination, areaByEnd.get(destination));
    },
    get restricted() {
      return !!ctx.riding || restricted;
    },
    before() {
      for (const end of areaByEnd.keys()) showInterior(end, camera.position);
      fx.inLift = !!ctx.riding;
      if (ctx.riding) {
        lighting.sun.shadow.autoUpdate = false;
        return false;
      }
      const stars = fx.scope > 0.99 && camera.getWorldDirection(direction).y > 0.21;
      const crt =
        ctx.bunker?.terminal?.active() &&
        ctx.player.cameraControlled &&
        ctx.player.sitT > 0.995 &&
        !ctx.inSequence() &&
        !fx.feed;
      if (stars || crt) {
        if (!restricted) mask = camera.layers.mask;
        camera.layers.set(stars ? STARS : CRT);
        lighting.sun.shadow.autoUpdate = false;
        restricted = true;
        return false;
      }
      if (restricted) {
        camera.layers.mask = mask;
        restricted = false;
        lighting.sun.shadow.needsUpdate = true;
      }
      return true;
    },
    inspect: landing.inspect,
    after: landing.step,
  };
}
