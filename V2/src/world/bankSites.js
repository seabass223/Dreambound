import * as T from 'three';
import { Rng } from '../core/rng.js';

// Keep the original, seeded sound positions. The nearest clear shelf
// and a pool deep enough for the hind feet are found independently, on
// the same triangulated stream and valley that receive the footsteps.
export function frogSpots(cfg, stream, start, stack, bedAt) {
  const fr = new Rng(cfg.seed * 17);
  const spots = [];
  for (let t = start + 2; t < stream.total * 0.72; t += fr.float(4, 7)) {
    const p = stream.pointAt(t),
      len = Math.hypot(p.dx, p.dz) || 1;
    const o = (fr.next() < 0.5 ? -1 : 1) * fr.float(2, 2.8);
    const x = p.x - (p.dz / len) * o,
      z = p.z + (p.dx / len) * o;
    const wy = bedAt(t) + 0.34;
    spots.push(new T.Vector3(x, Math.max(stack.heightAt(x, z) ?? wy, wy) + 0.05, z));
  }
  return spots;
}

const square = (x) => x * x;
const slope = (x, z, y, s) => Math.abs(s.heightAt(x, z) - y);

// Precompute dry launch pads and clear landing points once. No terrain
// queries or raycasts during play. The bank must not cross the arc even
// with the feet trailing it. Avoid stems, shore boulders and puzzle routes.
export function bankSites({ creek, spots, stack, stones, stream, bedAt, obstructed }) {
  const q = {},
    sites = [];
  function free(x, z, space) {
    for (const stone of stones)
      if (square(x - stone.x) + square(z - stone.z) < square(space + stone.r * 1.1)) return false;
    return !obstructed?.(x, z, space);
  }
  for (let i = 0; i < spots.length; i++) {
    const p = spots[i];
    stream.closest(p.x, p.z, q);
    const at = stream.pointAt(q.t);
    const c = Math.sign(-at.dz * (p.x - at.x) + at.dx * (p.z - at.z) || 1);
    let best = null;
    for (let k = 0; k < 17; k++) {
      const t = q.t + 0.105 * (k % 2 ? 1 : -1) * Math.ceil(k * 0.5);
      const a = stream.pointAt(t);
      const f = c / (Math.hypot(a.dx, a.dz) || 1),
        nx = a.dz * f,
        nz = -a.dx * f;
      const water = bedAt(t) + 0.34;
      for (let j = 0; j < 22; j++) {
        const off = 1.25 + 0.07 * j;
        const x = a.x - nx * off,
          z = a.z - nz * off;
        // Discard candidates whose minimum possible cost cannot beat
        // the best arc so far, before interpolating either mesh.
        const error = Math.hypot(x - p.x, z - p.z);
        if (best && error * 0.62 >= best.score) continue;
        const y = stack.heightAt(x, z);
        if (y == null || y < water + 0.006 || y > water + 0.42 || !free(x, z, 0.21)) continue;
        const grade = Math.max(
          slope(x - 0.14, z, y, stack),
          slope(x + 0.14, z, y, stack),
          slope(x, z - 0.14, y, stack),
          slope(x, z + 0.14, y, stack)
        );
        const floor = error * 0.62 + grade * 4;
        if (grade > 0.112 || (best && floor >= best.score)) continue;
        const shelf = new T.Vector3(x, y + 0.029 + grade * 0.72, z);
        for (const distance of [0.84, 0.95, 0.72, 1.08, 1.22, 0.61]) {
          if (best && floor + Math.abs(0.85 - distance) * 0.39 >= best.score) continue;
          const lx = x + nx * distance,
            lz = z + nz * distance;
          const bottom = stack.heightAt(lx, lz);
          if (bottom === null) continue;
          const depth = creek.immersed(lx, bottom, lz);
          if (depth < 0.166 || !free(lx, lz, 0.212)) continue;
          const target = new T.Vector3(lx, bottom + depth, lz);
          const drop = shelf.y - target.y;
          if (drop < 0.015 || drop > 0.47) continue;
          const score =
            floor +
            Math.abs(drop - 0.16) * 1.23 +
            Math.abs(0.85 - distance) * 0.39 +
            Math.max(0, 0.24 - depth) * 4;
          if (best && score >= best.score) continue;
          const apex = 0.165 + distance * 0.098;
          const rise = Math.sqrt(2 * GRAVITY * apex);
          const flight = (rise + Math.sqrt(rise * rise + 2 * GRAVITY * (drop + 0.026))) / GRAVITY;
          const site = {
            i,
            score,
            shelf,
            target,
            distance,
            drop,
            water,
            nx,
            nz,
            grade,
            depth,
            error,
            flight,
            rise,
            angle: Math.atan2(nx, nz),
          };
          const b = new T.Vector3();
          let clear = true;
          for (let j = 1; j <= 13; j++) {
            pathAt(site, j / 13, b);
            if ((j < 13 && b.y < stack.heightAt(b.x, b.z) + 0.015) || !free(b.x, b.z, 0.1)) {
              clear = false;
              break;
            }
          }
          if (clear) best = site;
        }
      }
    }
    if (best) sites.push(best);
  }
  return sites;
}

const GRAVITY = 9.81;
export function pathAt(site, u, out) {
  const t = u * site.flight;
  out.lerpVectors(site.shelf, site.target, u);
  out.y = site.shelf.y + t * (site.rise - 0.5 * GRAVITY * t);
  return out;
}
