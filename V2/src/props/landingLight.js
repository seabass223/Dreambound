// Caged lights on the three exposed lift landings. Housing, enamel
// shade, porcelain socket and wire guards share the local prop batches.
// The lens replaces the original free-floating bulb. Only the closest
// site uses a lamp slot and cutting the lift circuit puts both out.
import * as T from 'three';
import { materials } from '../render/materials.js';
import { atmo } from '../render/atmosphere.js';
import { mat4 } from '../world/builders.js';
import { smoothstep } from '../core/rng.js';

export function landingLight(ctx, plate, heading, batcher, id) {
  const frame = mat4(plate.x, plate.y, plate.z, heading);
  const m = materials();
  const steel = m.darkMetal,
    brass = m.metal;
  const part = (g, mat, x, y, z, rx = 0, rz = 0, paint = 0xffffff) => {
    const pos = frame.clone().multiply(mat4(x, y, z, 0, 1, 1, 1, rx, rz));
    batcher.add(g, mat, pos, paint);
    g.dispose();
  };
  const plateBolt = (x, y) =>
    part(new T.CylinderGeometry(0.009, 0.009, 0.009, 6), brass, x, y, 0.113, Math.PI / 2);
  // Back plate bears on the lift's face at Z=.070. A pair of recessed
  // screws pins the socket arm to it. The shade rolls over at its lip.
  part(new T.BoxGeometry(0.143, 0.247, 0.028), steel, 0, 2.916, 0.083);
  part(new T.BoxGeometry(0.127, 0.214, 0.018), brass, 0, 2.918, 0.102);
  for (const x of [-0.045, 0.045]) for (const dy of [-0.083, 0.083]) plateBolt(x, 2.918 + dy);
  part(new T.CylinderGeometry(0.044, 0.044, 0.045, 16), brass, 0, 2.95, 0.127, Math.PI / 2);
  const path = new T.CurvePath();
  const p = (y, z) => new T.Vector3(0, y, z);
  path.add(new T.LineCurve3(p(2.95, 0.143), p(2.95, 0.277)));
  path.add(new T.QuadraticBezierCurve3(p(2.95, 0.277), p(2.95, 0.35), p(2.881, 0.35)));
  part(new T.TubeGeometry(path, 9, 0.021, 8), steel, 0, 0, 0);
  part(new T.CylinderGeometry(0.033, 0.065, 0.071, 16), brass, 0, 2.882, 0.35, 0, 0, 0xe1b585);
  const profile = [
    [0.057, 2.909],
    [0.066, 2.903],
    [0.072, 2.866],
    [0.082, 2.849],
    [0.158, 2.815],
    [0.164, 2.806],
    [0.163, 2.795],
    [0.157, 2.791],
    [0.15, 2.797],
    [0.148, 2.803],
    [0.068, 2.839],
    [0.055, 2.853],
    [0.052, 2.906],
    [0.057, 2.909],
  ].map((a) => new T.Vector2(...a));
  part(new T.LatheGeometry(profile, 24), brass, 0, 0, 0.35, 0, 0, 0xedc58e);
  const cross = (r, y, d = 0.006) => part(new T.TorusGeometry(r, d, 5, 22), steel, 0, y, 0.35, Math.PI / 2);
  cross(0.159, 2.8, 0.009);
  cross(0.095, 2.806);
  cross(0.091, 2.667);
  cross(0.082, 2.634);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI * 0.25;
    const wire = new T.CatmullRomCurve3(
      [
        [0.087, 2.815],
        [0.096, 2.761],
        [0.094, 2.686],
        [0.079, 2.627],
        [0.035, 2.611],
      ].map(([r, y]) => new T.Vector3(r * Math.sin(a), y, 0.35 + r * Math.cos(a)))
    );
    part(new T.TubeGeometry(wire, 6, 0.0045, 4), steel, 0, 0, 0);
  }
  part(new T.CylinderGeometry(0.05, 0.034, 0.018, 12), brass, 0, 2.612, 0.35);
  const lightPos = p(2.722, 0.35).applyMatrix4(frame);
  const lensMat = new T.MeshBasicMaterial({ color: new T.Color(3.2, 2.2, 1.1) });
  const lens = new T.Mesh(new T.SphereGeometry(0.076, 18, 10), lensMat);
  lens.name = 'lift lens: ' + id;
  lens.scale.y = 1.35;
  lens.position.copy(lightPos);
  ctx.surface.add(lens);
  ctx.lod?.add(lens, { out: [70, 95], name: 'lift lens: ' + id });
  const active = () => ctx.power?.[id] !== false;
  let power = -1;
  ctx.updaters.push(() => {
    const level = active() ? 1 : 0;
    if (level === power) return;
    power = level;
    if (power) lensMat.color.setRGB(3.45, 2.02, 0.88);
    else lensMat.color.setRGB(0.073, 0.061, 0.046);
  });
  // The two cliff passages already have a bulb and a fill sharing
  // a site at the middle of the tunnel (world/cliffCave.js).
  if (id !== 'rocks') return { lens };
  // Model the downward throw in the entrance. Move the approximation
  // outward to soften the spot on the steel header. Limit the range so
  // the lamp does not throw through the hillside or steal another room.
  const source = p(2.59, 0.64).applyMatrix4(frame);
  const lamp = {
    pos: source,
    color: new T.Color(1, 0.652, 0.335),
    distance: 5.65,
    intensity: () => {
      if (!active()) return 0;
      const point = ctx.viewFocus ?? ctx.player?.feet;
      const falloff = point ? 1 - smoothstep(7.1, 12.6, point.distanceTo(lightPos)) : 1;
      return (falloff * 3.75) / (1 + 1.65 * atmo.uNight.value);
    },
  };
  ctx.lightPool?.add({ center: lightPos, radius: 4, lights: [lamp] });
  return { lens, lamp };
}
