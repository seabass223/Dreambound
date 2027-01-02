// Draw both paths at the same simulation instant, including reflections,
// shadow work and FXAA. A rejected cluster cannot change a visible pixel.
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { openBrowser, phone, waitForGame } from './browser.mjs';

const bands = process.env.BANDS === '1';
const furniture = process.env.FURNITURE === '1';
const rooms = furniture || process.env.ROOMS === '1';
const shade = process.env.SUN === '1';
const apertures = process.env.DRUM === '1';
const joints = apertures || process.env.JOINTS === '1';
const mobile = process.env.MOBILE === '1';
const plants = process.env.PLANTS === '1';
const walls = process.env.WALLS === '1';
const rims = process.env.RIMS === '1';
const stones = process.env.STONES === '1';
const terrain = bands || walls || rims || shade || stones || (!plants && process.env.LAND === '1');
const out = process.env.OUT || 'tools/qa/out/clusters';
const size = { width: 640, height: 360 };
const browser = await openBrowser();
const page = await browser.newPage(
  mobile ? { ...phone, viewport: size, deviceScaleFactor: 1 } : { viewport: size }
);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
    errors.push(m.text().slice(0, 300));
  if (m.text().startsWith('[preload]')) console.log(m.text());
});
const poses = {
  bedroom: [],
  dresser: [4.84, 0.65, 3.3, 3.68, 2.12, 3.35],
  kitchen: [4, 0.65, 2, -4, 2, -3],
  garden: [-1, 0.35, 12, 0, 2, 0],
  trail: [23, 0.6, 23, 0, 2, 0],
  study: [289, 40.3, 244, 285, 42, 248],
  summit: [295, 51, 262, 285, 44, 245],
  river: [-281, 8, 162, -300, 9, 175],
  redwood: [-251, 23, 112, -313, 28, 185],
  tunnel: [-9.8, -2403, -8.2, -15, -2402, -12.4],
  hub: [0, -2403, 2, 0, -2400, -11],
  generator: [1, -2403, 7, -1.7, -2401, 13.5],
};
if (terrain) {
  delete poses.tunnel;
  delete poses.hub;
  delete poses.generator;
  Object.assign(poses, {
    landing: [-337.96, -9.72, 279.95, -342.86, -9.6, 293.48],
    stairs: [-333.05, -4.5, 266.43, -342.86, -9.35, 293.48],
    tower: [105, 10, -319, 95, 15, -335],
    lookdown: [110, 43, -315, 95, 10, -335],
    ridge: [247, 26, 266, 286, 33, 247],
    ravine: [-246, -5, 158, -306, -25, 174],
    spur: [252, 15, 215, 274, 24, 234],
    mountainScope: [252, 15, 215, 274, 24, 234],
    crossing: [-50, 0.7, 4, -300, 5, 175],
  });
}
if (bands) {
  Object.assign(poses, {
    approach: [-193, 2, 98, -299, 11, 177],
    passage: [-185, 28, 61, -301, -4, 171],
    gorge: [-181, 6, 111, -296, -18, 171],
    air: [-205, 52, 53, -312, 9, 186],
    canopyEdge: [-143, 18, 97, -300, 34, 184],
    ground: [-167, 14, 13, 0, 8, 0],
    towardDome: [128, 6, 74, 1, 3, 0],
    fromEast: [160, 32, 110, -2, 0, 0],
    crest: [171, 62, 158, 267, 17, 274],
    mountainEye: [158, 35, 132, 282, 41, 244],
    standOff: [203, 5, 144, 282, 23, 251],
    wide: [180, 30, 168, 299, 18, 231],
    retreat: [-211, 31, 209, -344, -10, 290],
    weather: [56, 28, -202, 103, 23, -347],
    portrait: [40, 20, -155, 94, 11, -336],
    scopeRim: [287, 45, 248, -312, -32, 182],
    uphill: [264, 45, 239, -317, 8, 169],
  });
}
if (rims || walls) {
  Object.assign(poses, {
    cliff: [-130, 32, 82, -310, -44, 173],
    ...(walls
      ? {
          ledge: [-6, -6, -62, -28, -7, -49],
          outRain: [-25.2, -8.04, -53.92, -28, -6.4, -50.8],
          curtain: [-34.87, -9.71, -47.21, -23.52, -6.75, -54.24],
          low: [-48, -11.5, -67, -24, -4.1, -51.5],
          behind: [45, -180, 145, 0, 3, 0],
        }
      : {}),
    rimSpur: [-310, 6.2, 219, -290, -48, 211],
    vDrop: [46.5, 4.2, 23, 63, -87, 29],
    apron: [93, 32, -314, 98, -21, -333],
    bridge: [251, 11, 215, 286, -61, 249],
    cleft: [-281, -36, 223, -311, -55, 211],
    canopy: [17, 38, -49, -2, -72, 21],
    vista: [-50, 1.1, 4, -300, -20, 174],
    fallen: [-275, -148, 219, -295, -168, 189],
    skyTop: [315, 62, 230, -310, 2, 180],
    scopeRim: [287, 45, 248, -312, -32, 182],
  });
}
if (plants || stones) {
  delete poses.tunnel;
  delete poses.hub;
  delete poses.generator;
  Object.assign(poses, {
    reeds: [-292, 6.7, 170, -306, 6, 173],
    tower: [105, 10, -319, 95, 15, -335],
    fromRiver: [-307, 8.5, 178, -274, 9, 161],
    ground: [21, 0.55, 16, 26, 1.2, 20],
    bank: [-289, 7.5, 164, -291, 6.5, 168],
    uphill: [286, 18, 266, 285, 33, 245],
    portrait: [5, 1, 20, -2, 12, 0],
  });
}
if (joints) {
  for (const k of Object.keys(poses)) delete poses[k];
  // Eye and aim in the rotating observatory's fixed building frame,
  // followed by a dome offset and telescope pitch. The service hall
  // below the mountain uses world coordinates.
  Object.assign(poses, {
    rim: [163, 3.5, 1.85, 195, 0.05, 3.2, 0, 0.04],
    upright: [163, 3.5, 1.85, 195, 0.05, 3.2, 3.23, 1.14],
    wheel: [215, 3.94, 1.82, 215, 2.35, 1.41, 0, 0.22],
    turn: [215, 3.94, 1.82, 215, 2.35, 1.41, 1.22, 0.76],
    entry: [4, 4.9, 1.89, 190, 0.5, 4.3, 1.8, 0.44],
    east: [70, 3.9, 1.83, 80, 5.45, 2.37, 3.2, 0.63],
    west: [290, 4.1, 1.75, 310, 3.4, 2.4, 0.6, 0.72],
    crown: [18, 15, 10.9, 12, 0.4, 4.8, -0.68, 0.52],
    slit: [18, 15, 10.9, 12, 0.4, 4.8, 0.9, 0.16],
    ledge: [150, 17, -4, 177, 2, 4, 1.23, 1.24],
    ridge: [295, 31, -20, 12, 0.4, 4.8, 0.26, 0.2],
    below: [64, 22, -16, 12, 0.4, 4.8, 2.2, 0.99],
    roof: [126, 12, 38, 180, 0.2, 0, 2.25, 0.18],
    lowDoor: [2, 11, -0.3, 1, 0.5, 1.2, 0.5, 0.9],
    threshold: [4, 6.05, 1.65, 14, 0.1, 1.4, -0.5, 0.4],
    south: [180, 9, 2.2, 170, 2, 2, 1.1, 1.1],
    sunrise: [70, 8, 3, 73, 4, 2.6, 2.7, 0.32],
    blue: [200, 7.2, 3, 202, 3, 3, 1.8, 0.4],
    transom: [290, 6.48, 3, 290, 2.2, 3.3, 0, 0.25],
    scale: [257, 16, 2.1, 161, 1, 3, 0.7, 0.5],
    midFront: [9, 36, 2.1, 180, 0.5, 4, 0.3, 0.2],
    midRight: [89, 39, 4.1, 180, 0.5, 4, 1.3, 1.1],
    midTrail: [233, 46, -4, 197, 0.5, 3.4, 0.5, 0.5],
    chute: [30, 20, 15, 170, 2, 3, 2.1, 0.9],
    switchOff: [0, -2403, 9, -0.9, -2401, 13.5],
    switchOn: [0, -2403, 9, -0.9, -2401, 13.5],
    tunnel: [-9.8, -2403, -8.2, -15, -2402, -12.4],
    hub: [0, -2403, 2, 0, -2400, -11],
  });
}
if (rooms) {
  for (const key of Object.keys(poses)) delete poses[key];
  Object.assign(poses, {
    bedroom: [],
    dresser: [4.84, 0.65, 3.3, 3.68, 2.12, 3.35],
    pampas: [5.54, 0.67, 0.48, 3.92, 2.21, 3.78],
    mirror: [5.43, 0.67, 2.77, 3.69, 2.18, 3.41],
    linen: [6.63, 0.68, 2.66, 4.4, 2.43, 4.25],
    bed: [6.3, 0.67, 2, 4.1, 2.03, 1.4],
    high: [5.2, 0.67, 2, 7.52, 3.7, 1.8],
    leaves: [4.8, 0.67, 2.6, 5.4, 2.03, 4.26],
    leaf: [5.2, 0.67, 2.6, 5.4, 2.03, 4.26],
    portrait: [4.9, 0.67, 0.38, 3.58, 1.91, 1.15],
    pantry: [5.6, 0.67, 1.35, 6.7, 0.74, 0.1],
    warm: [5.7, 0.67, 2.35, 5.2, 4.58, 3.61],
    hall: [3.61, 0.67, 1.03, 0, 1.96, 0.92],
    kitchen: [4, 0.65, 2, -4, 2, -3],
    hearth: [-2, 0.66, -2, -4, 2, 3],
    front: [-0.4, 0.66, 1, -6, 2, 0],
    back: [-2.8, 0.66, 0, 4, 2, 1],
    wide: [-2, 0.66, 1.8, 0.2, 2.1, -3.1],
    door: [-0.06, 0.67, -3.65, -0.1, 2, -8],
    library: [1.56, 0.67, -2, 1.84, 1.8, -4.27],
    frontPane: [-2, 0.67, -1.05, -3.8, 1.64, -4.3],
    backPane: [-0.84, 0.67, 1.87, 0.42, 2.1, 4.32],
    tub: [5.9, 0.67, -1.52, 3.54, 1.28, -1.15],
    bathroom: [3.9, 0.66, -2, 6.25, 1.9, -2.1],
    tiles: [4.9, 0.67, -1.62, 5.14, 2.52, -4.29],
    bathHigh: [5.96, 0.67, -2.31, 7.52, 2.32, -2.74],
    garden: [-1, 0.35, 12, 0, 2, 0],
    forest: [23, 0.6, 23, 0, 2, 0],
    passage: [-9.8, -2403, -8.2, -15, -2402, -12.4],
    study: [289, 40.3, 244, 285, 42, 248],
    console: [283, 40.3, 242, 286, 42, 246],
    port: [284.8, 40.3, 246, 285, 42, 240],
    slit: [285, 40.3, 246, 285, 53, 244],
    rim: [163, 3.5, 1.85, 195, 0.05, 3.2, 0, 0.04],
    overhead: [163, 3.5, 1.85, 200, 0.2, 7, 1.8, 1.14],
    nearWheel: [215, 3.94, 1.82, 215, 2.35, 1.41, 1.22, 0.76],
    entry: [4, 4.84, 1.89, 190, 0.5, 4.3, 1.8, 0.44],
    doorstep: [11, 3.2, 1.95, 0, 5.5, 1.5, -0.52, 0.54],
    outside: [0, 6.4, 2, 0, 28, -2, -0.52, 0.85],
    sweep: [86, 4.5, 1.78, 242, 5.5, 2, 1, 0.93],
    hatch: [181, 4.25, 1.45, 180, 5.5, 1.35, 1.85, 0.34],
    aft: [196, 3.94, 1.84, 200, 18, 2, -1.3, 0.39],
    fore: [0, 4.1, 1.67, 0, 8, 0.16, 0, 0.62],
    plate: [230, 3.74, 1.62, 294, 3, 0.35, 2.74, 0.06],
    sky: [44, 1.5, 1.6, 0, 0.1, 9, 3.14, 0.4],
    southwest: [191, 4.42, 1.95, 200, 5.5, 2.59, 2.34, 0.46],
    southeast: [171, 4.1, 1.95, 160, 5.5, 2.83, 2.85, 1.13],
    east: [70, 4.1, 1.85, 70, 5.5, 2.75, 3.4, 0.52],
    west: [310, 3.8, 1.8, 290, 5.5, 3, 2.5, 0.5],
  });
}
try {
  await mkdir(out, { recursive: true });
  const url = new URL('?dev&skip&nosave&t=.478', process.env.GAME_URL || 'http://localhost:4173/');
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  const setup = await page.evaluate(
    ({ size, plants, terrain, stones, joints, shade, apertures, rooms, rims, walls, furniture, bands }) => {
      capture.begin(size);
      clock.speed = 0;
      player.update = () => player.updateCamera(0);
      lighting.envHold = true;
      fx.economical = false;
      fx.setAA('fxaa');
      fx.temporal?.reset();
      const gl = renderer.getContext();
      const draw = fx.render.bind(fx);
      let instant = 0;
      fx.render = (t) => {
        instant = t;
      };
      // Verify the scene itself as well as the final FXAA result. Read
      // before the composer reuses this target for postprocessing.
      const verifyScene = plants || !(terrain || joints || rooms);
      let scenePixels;
      if (verifyScene) {
        const pass = fx.composer.passes[0], original = pass.render;
        pass.render = function (r, write, read, ...args) {
          original.call(this, r, write, read, ...args);
          const saved = r.getRenderTarget();
          try {
            r.setRenderTarget(read);
            const type = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE);
            const ArrayType = type === gl.HALF_FLOAT ? Uint16Array : type === gl.FLOAT ? Float32Array : Uint8Array;
            scenePixels = new ArrayType(read.width * read.height * 4);
            gl.readPixels(0, 0, read.width, read.height, gl.RGBA, type, scenePixels);
            if (gl.getError()) throw Error('Failed scene readback');
          } finally {
            r.setRenderTarget(saved);
          }
        };
      }
      const alpha = ctx.batchCull;
      const paint = (enabled) => {
        if (bands) {
          alpha.bands = enabled;
          ctx.lod.update();
        } else if (furniture) alpha.furniture = enabled;
        else if (walls) alpha.walls = enabled;
        else if (rims) {
          ctx.lod.clipRims = enabled;
          ctx.lod.horizon.update(camera.position);
          ctx.lod.update();
        } else if (stones) {
          for (const il of ctx.lod.instanced) {
            if (il.tail) il.eye = enabled ? camera : null;
            il.at.setScalar(1e6);
          }
          ctx.lod.update();
        } else if (plants) {
          // Compare the previous, conservative view cone with the expanded
          // planes. Both use the same temporal phase and wind displacement.
          ctx.lod.clipPlants = enabled;
          for (const il of ctx.lod.instanced) il.at.setScalar(1e6);
          ctx.lod.update();
        } else if (rooms) ctx.rooms.enabled = enabled;
        else if (apertures) alpha.apertures = enabled;
        else if (joints) alpha.articulated = enabled;
        else if (shade) alpha.sun = enabled;
        else if (terrain) alpha.land = enabled;
        else alpha.enabled = enabled;
        ctx.house.resetMirror?.();
        lighting.sun.shadow.needsUpdate = true;
        renderer.info.reset();
        scenePixels = undefined;
        draw(instant);
        const { width, height } = size;
        const data = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
        if (gl.getError()) throw Error('Failed WebGL readback');
        const { triangles, calls } = renderer.info.render;
        return { data, scenePixels, triangles, calls, roomRejects: rooms ? ctx.rooms.rejected : undefined };
      };
      const obs = ctx.observatory,
        initial = obs?.st.yaw;
      const polar = (a, r, y) =>
        obs.root.localToWorld(
          new THREE.Vector3(Math.sin((a * Math.PI) / 180) * r, y, -Math.cos((a * Math.PI) / 180) * r)
        );
      window.compareDraws = (pose, name) => {
        if ((joints || rooms) && pose.length === 8) {
          const e = polar(...pose.slice(0, 3)),
            t = polar(...pose.slice(3, 6));
          obs.st.yaw = initial + pose[6];
          obs.st.pitch = pose[7];
          player.zone = 'surface';
          player.place(e.x, e.y - 1.6, e.z, 0);
          player.updateCamera(0);
          player.feet.y += e.y - camera.position.y;
          player.updateCamera(0);
          lookAtPt(...t.toArray());
          capture.step(0.05);
        } else if (pose.length) {
          if (joints) ctx.state.switches.fill(name !== 'switchOff');
          player.zone = pose[1] < -2000 ? 'tunnel' : 'surface';
          player.place(...pose.slice(0, 3), 0);
          player.updateCamera(0);
          lookAtPt(...pose.slice(3));
        }
        if (shade) {
          const at = {
            trail: 0.27,
            garden: 0.11,
            bedroom: 0.04,
            kitchen: 0.47,
            dresser: 0.2,
            lookdown: 0.45,
            river: 0.24,
            summit: 0.3,
            study: 0.28,
            stairs: 0.05,
            ridge: 0.13,
            spur: 0.42,
            mountainScope: 0.22,
            redwood: 0.1,
            ravine: 0.34,
            tower: 0.33,
            landing: 0.2,
            crossing: 0.18,
          };
          clock.phase = at[name] ?? 0.25;
          clock.update(0);
          lighting.setShadowQuality(
            ['garden', 'mountainScope'].includes(name)
              ? 'high'
              : ['bedroom', 'tower', 'ravine', 'study'].includes(name)
                ? 'low'
                : 'medium'
          );
        }
        capture.step(0.02);
        if (terrain || plants || rooms) {
          camera.aspect = name === 'portrait' ? 0.56 : size.width / size.height;
          camera.fov =
            name === 'mountainScope' || name === 'scopeRim'
              ? 3.2
              : name === 'uphill'
                ? 17
                : name === 'wide'
                  ? 90
                  : name === 'leaf'
                    ? 29
                    : 68;
          if (name === 'ground') camera.rotateZ(0.22);
          camera.updateProjectionMatrix();
          camera.updateMatrixWorld();
          ctx.lod.fieldTarget = name === 'reeds' || name === 'trail' ? 1.64 : 1;
        }
        // Repeated identical draws after a cut can vary in half-float
        // colour or in the final FXAA result alone. A fixed WebKit view
        // still changed on draw 13. Settle both paths at the same instant
        // before establishing each reference independently.
        // Never retry based on a difference between the two algorithms.
        if (verifyScene) for (let i = 0; i < 24; i++) paint(i % 2 === 1);
        const mismatch = (a, b) => {
          if (!a?.length || a.length !== b?.length) throw Error('Missing buffer at ' + name);
          for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return i;
          return -1;
        };
        const reference = (enabled) => {
          let frame = paint(enabled);
          if (!verifyScene) return frame;
          let repeats = 0;
          for (let count = 2; count <= 12; count++) {
            const next = paint(enabled);
            if (mismatch(frame.scenePixels, next.scenePixels) === -1 && mismatch(frame.data, next.data) === -1)
              repeats++;
            else repeats = 0;
            if (repeats === 2) return { ...next, renders: count };
            frame = next;
          }
          throw Error('Unstable reference at ' + name + ', culling=' + enabled);
        };
        const { data: a, scenePixels: sceneA, ...source } = reference(false);
        const { data: b, scenePixels: sceneB, ...culled } = reference(true);
        if (verifyScene) {
          const i = mismatch(sceneA, sceneB);
          if (i !== -1)
            throw Error('Scene changed at ' + name + ', channel ' + i + ', ' + sceneA[i] + ' vs ' + sceneB[i]);
          const j = mismatch(a, b);
          if (j !== -1) throw Error('Final frame changed at ' + name + ', channel ' + j);
        }
        let changed = 0,
          max = 0,
          total = 0,
          sum = 0;
        for (let i = 0; i < a.length; i += 4) {
          let d = 0;
          for (let k = i; k < i + 3; k++) {
            const error = Math.abs(a[k] - b[k]);
            sum += a[k];
            total += error;
            d = Math.max(d, error);
          }
          if (d) changed++;
          max = Math.max(max, d);
        }
        const denom = size.width * size.height * 3;
        return {
          source,
          culled,
          changed,
          max,
          error: total / denom,
          mean: sum / denom,
          aa: fx.activeAA,
          image: renderer.domElement.toDataURL().split(',')[1],
        };
      };
      capture.step(0.02);
      paint(true);
      let original = 0,
        reserved = 0,
        compact = 0;
      for (const { n, levels } of ctx.lod.instanced) {
        for (const l of levels) {
          original += n * (l.tints ? 76 : 64);
          reserved += l.transforms.array.byteLength + (l.tints?.array.byteLength || 0);
          if (l.transforms.count < n) compact++;
        }
      }
      return {
        size,
        plants,
        terrain,
        stones,
        joints,
        shade,
        apertures,
        rooms,
        rims,
        original,
        reserved,
        compact,
        ...alpha,
      };
    },
    { size, plants, terrain, stones, joints, shade, apertures, rooms, rims, walls, furniture, bands }
  );
  console.log('Culling setup', setup);
  const rows = {};
  if (furniture) {
    for (const [k, v] of Object.entries(poses)) if (v.length > 6 || (v[0] && Math.abs(v[0]) > 30)) delete poses[k];
    Object.assign(poses, {
      trail: [23, 0.6, 23, 0, 2, 0],
      garden: [-1, 0.35, 12, 0, 2.1, 0],
      camp: [-2, 0.54, 8, 0, 1.32, 0],
      intoBath: [14, 1, -2, 6, 2, -2],
      west: [-11, 0.4, 0, -1, 2.1, 1],
      throughGlass: [-10, 0.3, 3.42, -4.72, 2.16, 2.41],
      overhang: [0, 0.54, -5, 0, 2, 2],
      porch: [-3, 0.4, -6, 0, 2, 1],
      olive: [-2.24, 0.65, 1.38, -4.72, 2.13, 2.45],
      close: [-4.15, 0.65, 2.48, -4.72, 2.11, 2.45],
      rear: [4, 0.38, 6, 4.65, 2.11, 1],
      bedwindow: [8, 0.32, 6, 6, 1.8, 3.12],
      hallplant: [4.17, 0.65, 1, -4.89, 2.25, 2],
      side: [22, 0.5, -12, -3, 1, 3],
      trailEast: [34, 1, 6, 2, 1, 0],
      cliffEast: [39, 6, -16, 1, 3, 1],
      crest: [38, -1.2, 31, 1, 1, 0],
      counter: [3.19, 0.65, -0.34, -4.77, 2.22, 2.53],
      eaves: [-1, 2, -8, -4.68, 1.84, 2.1],
      throughDoor: [0.12, 0.55, -4.8, -2, 1.68, 2.4],
    });
  }
  const ids = process.env.SHOTS?.split(',') || Object.keys(poses);
  for (const name of ids) {
    assert.ok(Object.hasOwn(poses, name));
    const { image, ...info } = await page.evaluate(({ pose, name }) => window.compareDraws(pose, name), {
      pose: poses[name],
      name,
    });
    await writeFile(out + '/' + name + '.png', Buffer.from(image, 'base64'));
    console.log(name, JSON.stringify(info));
    rows[name] = info;
    await writeFile(out + '/draws.json', JSON.stringify({ setup, rows }, null, 2));
  }
  assert.deepEqual(errors, []);
  let before = 0,
    after = 0;
  for (const [name, sample] of Object.entries(rows)) {
    assert.equal(sample.aa, 'FXAA');
    assert.ok(sample.mean > 5 && sample.mean < 240, 'bad frame ' + name);
    assert.equal(sample.changed, 0, 'changed pixels in ' + name);
    if (!plants) {
      assert.ok(sample.culled.triangles <= sample.source.triangles, 'triangle increase ' + name);
      assert.ok(sample.culled.calls <= sample.source.calls, 'extra draws ' + name);
    }
    before += sample.source.triangles;
    after += sample.culled.triangles;
  }
  if (!process.env.SHOTS) assert.ok(after < before);
  console.log('PASS', ids.length, 'paired renders', { before, after, changed: 0 });
} finally {
  await browser.close();
}
