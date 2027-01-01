import * as THREE from 'three';
import { patchMaterial } from '../render/materials.js';
import { makeInspectable } from './inspect.js';
import { paperCap } from './mineNotes.js';

// The sticky note in the bunker room (placed by props/bunkerRoom.js): a yellow square stuck on crooked, its lower half
// curling away, on the green locker beside the foot of the stair. On it in felt tip, "cd ../../opt": the way from the
// operator's home, where the terminal's shell starts, up to the top of its filesystem and into /opt, where survey/ (and
// rocks.exe in its bin/) can be found. Out in the open, but not where you look first: the locker faces into the room, so coming
// down the stair you walk past it with your back to it. Press it to hold it up (props/inspect.js), again to stick it
// back. Drawn on canvas.

const SIZE = 0.076;   // m: a 3-inch square
// Where it's stuck, in the room's frame: the middle of the locker's left door (bunker_design.py LOCKER and locker():
// the doors' faces 0.542 m out from the front wall, the left one's middle at x 1.275), between its upper louvres (from
// 1.48 m up) and its latch (1.05 m), level with the hazard sticker on the right door; facing into the room, turned a
// little (radians, clockwise as you face it).
const SPOT = { pos: [1.27, 1.3, 0.546], normal: [0, 0, 1], roll: 0.06 };
const YELLOW = '#efd765';

// parent: the room's frame. Returns the inspector, or null.
export function placeBunkerNote(ctx, { parent }) {
  if (typeof document === 'undefined') return null;
  const tex = noteTexture();
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, 8, 8);
  // The glue's at the top: the lower half lifts off the door, more toward its bottom edge.
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = p.getY(i) / SIZE + 0.5, k = Math.max(0, (0.55 - v) / 0.55);
    p.setZ(i, k * k * SIZE * 0.1);
  }
  geo.computeVertexNormals();
  const front = new THREE.Mesh(geo, paperCap(patchMaterial(new THREE.MeshStandardMaterial({
    name: 'bunker-note', map: tex, roughness: 0.82, metalness: 0, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0,
  }))));
  const back = new THREE.Mesh(geo.clone().rotateY(Math.PI).translate(0, 0, -0.0004),
    patchMaterial(new THREE.MeshStandardMaterial({ name: 'bunker-note-back', color: 0xd9bf4c, roughness: 0.9 })));
  const obj = new THREE.Group();
  obj.name = 'bunker-note';
  obj.add(front, back);
  parent.add(obj);

  // Flat to the door (its face along the normal, its top up), turned a little.
  const n = new THREE.Vector3(...SPOT.normal).normalize();
  const up = new THREE.Vector3(0, 1, 0).addScaledVector(n, -n.y).normalize();
  const right = new THREE.Vector3().crossVectors(up, n);
  const restP = new THREE.Vector3(...SPOT.pos);
  const restQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, n))
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -SPOT.roll));
  obj.position.copy(restP);
  obj.quaternion.copy(restQ);

  const note = makeInspectable(ctx, {
    object: obj, parent, meshes: [front, back], name: 'bunker:note', hold: 0.17,
    glow: { material: front.material, amount: 0.12 },
    rest: (outP, outQ) => { outP.copy(restP); outQ.copy(restQ); },
  });
  ctx.updaters.push((dt) => note.update(dt));
  return note;
}

// Its face: the yellow, a little paler under the glue strip and a shade deeper toward the curl, and the line in black
// felt tip, a hand's slope to it.
function noteTexture() {
  const W = 512, H = 512, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = YELLOW;
  g.fillRect(0, 0, W, H);
  const shade = g.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, 'rgba(255,250,215,0.22)');
  shade.addColorStop(0.2, 'rgba(255,250,215,0.05)');
  shade.addColorStop(0.55, 'rgba(120,90,10,0)');
  shade.addColorStop(1, 'rgba(120,90,10,0.16)');
  g.fillStyle = shade;
  g.fillRect(0, 0, W, H);
  let seed = 23;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 4000; i++) { const v = 170 + rnd() * 60; g.fillStyle = `rgba(${v},${v - 20},${v - 120},0.06)`; g.fillRect(rnd() * W, rnd() * H, 2, 2); }
  // The line: across nearly the whole note, written tall (a quick hand's narrow letters), gone over in one thick stroke.
  const text = 'cd ../../opt';
  g.save();
  g.translate(W / 2, H * 0.53);
  g.rotate(-0.05);
  g.scale(1, 1.35);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 100px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';
  const size = Math.min(150, Math.floor((100 * W * 0.85) / Math.max(1, g.measureText(text).width)));
  g.font = `bold ${size}px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive`;
  g.lineJoin = 'round'; g.lineCap = 'round';
  g.strokeStyle = 'rgba(22,20,30,0.9)'; g.lineWidth = Math.max(2, size * 0.035);
  g.fillStyle = 'rgba(22,20,30,0.92)';
  g.fillText(text, 0, 0);
  g.strokeText(text, 0, 0);
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
