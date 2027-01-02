// Deterministic render checks. Draw counts are independent of GPU speed.
// These single frames include camera cuts and are not FPS measurements.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { profileMemory } from './resources.js';
import { waitForGame, openBrowser, phone } from './browser.mjs';

const env = process.env;
function towerEye(x, y, z, dx, dy, dz) {
  const a = Math.atan2(335, -95) + Math.PI / 2,
    c = Math.cos(a),
    s = Math.sin(a);
  const world = (x, y, z) => [93 + x * c + z * s, 8.3 + y, -334 + z * c - x * s];
  return [...world(x, y, z), ...world(dx, dy, dz)];
}
const poses = {
  bed: [],
farA:[-302,6,168,-326.18,11.48,186.72],
  farB:[-292,7,172,-326.18,11.48,186.72],
  farC:[-283,11,154,-326.18,11.48,186.72],
  farD:[-273,16,147,-326.18,11.48,186.72],
  farE:[-233,15,120,-326.18,11.48,186.72],
  farF:[-212,29,131,-326.18,11.48,186.72],
  farG:[-251,28,205,-326.18,11.48,186.72],
  farH:[-289,38,242,-326.18,11.48,186.72],
  farI:[-344,33,234,-326.18,11.48,186.72],
  farJ:[-364,9,180,-326.18,11.48,186.72],
  farK:[-353,14,125,-326.18,11.48,186.72],
  farL:[-325,58,94,-326.18,11.48,186.72],
  plunge: [-316,6.6,178.8,-324.4,11.7,185.2],
  mouth: [-323.31,17.86,183.5,-327.1,17.44,188.3],
  basin: [-319.38,5.42,182.94,-323.95,6.13,184.63],
  shard: [-322.63,6.52,181.45,-326.31,9.83,182.07],
  guard: [-312.35,7.25,174.28,-326.23,10.48,186.74],
  downrush: [-322.86,10.9,180.68,-325.0,12,186.3],
  platform: [-316.98,10.26,188.11,-324.21,10.34,187.4],
  chute: [-323.21,8.2,183.05,-324.7,11.6,185.5],
  torrent: [-320.38,8.45,181.94,-324.11,9.13,184.86],
  plungeLow: [-320.21,4.7,182.26,-324.64,9.85,185.64],
  cress: [-320.55,6.21,184.71,-323.56,6.74,185.94],
  bend: [-318.35,5.81,180.96,-325.81,11.76,185.02],


  beaconHill: [-337.82, -8.15, 279.91, -342.86, -10, 293.48],
  causeway: [-339.68,-9.91,285.33,-342.5,-9.24,292.88],
  straw: [-342.07,-10.87,287.98,-343.61,-9.85,290.71],
  grain: [-339.06,-10.74,287.23,-337.95,-9.82,291.37],
  poppy: [-341.75,-11.01,288.67,-342.9,-9.74,290.81],
  islands: [-346.26,-9.88,302.37,-337.6,-9.76,281.84],
  headland: [-349.72,-4.02,305.24,-342.9,-10.32,292.68],
  fen: [-341.56,-10.02,292.7,-346.4,-9.7,296.42],
  iris: [-340.73, -10, 287.62, -342.86, -10, 293.48],
  landing: [-337.96, -9.72, 279.95, -342.86, -9.6, 293.48],
  steps: [-333.05, -4.5, 266.43, -342.86, -9.35, 293.48],
  source: [-315.32, 6.48, 183.62, -327.7, 9.4, 190.67],
  stream: [-300, 6.01, 172.7, -316, 7.56, 183.8],
  garden: [-1, 0.35, 12, 0, 2, 0],
  trail: [23, 0.6, 23, 0, 2, 0],
  vista: [-50, 0.7, 4, -300, 5, 175],
  river: [-281, 8, 162, -300, 9, 175],
  shoots: [105.45,9.67,-320.46,104.13,11.4,-322.7],
  newGrowth:[106.2,9.03,-319.05,107.65,10.64,-321.4],
  candles:[104.13,7.69,-320.45,104.35,9.2,-322.82],
  needles:[103.75,8.4,-318.8,105.78,11.15,-322.14],
  canopy:[104.17,7.29,-321.67,104.29,16,-323.01],
  halo:[104.54,7.8,-323.74,106.51,12.54,-319.38],
  timberline:[109.66,11.35,-314.68,102.18,13.1,-325.74],
  pines:[116.92,11.6,-309.35,103.4,14.1,-324.73],
  tower: [105, 10, -319, 95, 15, -335],
  sleepers: [269.1635, 21.1501, 228.425, 270.3786, 21.626, 227.9498],
  hairpin: [269.5266, 30.5969, 246.9175, 270.9467, 31.4976, 247.9595],
  descent: [276.8892, 23.4047, 224.3187, 273.0014, 22.6188, 225.8947],
  mineTrail: [233.4851, 2.0762, 219.7948, 232.762, 2.5711, 222.9115],
  shallows: [-273.5792, 5.3825, 169.2247, -275.7067, 6.0434, 172.7693],
  bankStone: [-273.5792, 5.3825, 169.2247, -272.7614, 5.3051, 169.93],
  whitewater: [-261.0671, 5.3543, 162.3939, -260.6577, 5.1686, 163.3933],
  creekBend: [-261.0671, 5.3543, 162.3939, -264.9526, 5.6418, 165.4738],
  // Feet and aim point in the bunker's frame, relative to the door sill.
  hatch: [0.76, 0.1, -2.12, 0, 1.24, 0.1],
  stairwell: [-0.17, -2.51, 4.94, 0, 1.2, 0.1],
  mountain: [295, 51, 262, 285, 44, 245],
  aerial: [-95, 30, 85, 0, -7, 0],
  redwood: [-251, 23, 112, -313, 28, 185],
  flume: [-223, -13, 157, -253, -14, 159],
  flank: [-224, 1, 88, -268, -18, 141],
  heights: [191, 22, 89, 259, -2, 218],
  buttress: [93,-60,82,27,-23,31],
  anvil: [-93,3,168, -300,-54,175],
  isle: [42, 21, -107, 95,-18,-335],
  village: [128,16,-78,0,-24,0],
  strait: [-140,20,24,-300,-23,175],
  moss: [-246,-36,132, -259,-26,146],
  current: [-233,-41,175,-263,-34,149],
  gorge: [-181, 6, 111, -296, -18, 171],
  reeds: [-292, 6.7, 170, -306, 6, 173],
  cottage: [4, 1, 20, 0, 2, 0],
  stepsDown: [-2.71, -6.1, -58.64, -14.26, -5.55, -56.89],
  scree: [-15.82,-6.67,-56.5, -24,-7.4,-54.2],
  ivy: [-25.2,-8.04,-53.92,-28,-6.4,-50.8],
  lip: [-26.28,-8.16,-53.74, -30.93,-8.76,-51.89],
  switchback: [-34.87,-9.71,-47.21,-23.52,-6.75,-54.24],
  shelter: [-36.9,-10.01,-45.49,-44.83,-9.3,-38.35],
  rim: [-16.35,-9.04,-61.2,-19.5,-7.4,-57.2],
  edgeVista: [-48,-11.5,-67,-24,-4.1,-51.5],
  path: [-6, -6, -62, -28, -7, -49],
  outpost: [272, 40, 240, 286, 44, 246],
  ridge: [247, 26, 266, 286, 33, 247],
  spur: [252, 15, 215, 274, 24, 234],
  overlook: [251, 28, 242, 285, 34, 247],
  living: [4, 0.65, 2, -4, 2, -3],
  ravine: [-246, -5, 158, -306, -25, 174],
  lookout: [-14, 0.4, 46, -285, 12, 180],
  study: [289, 40.3, 244, 285, 42, 248],
  signals: [101, 53, -299, 93, 53, -334],
  lower: [95, 11, -340, 93, 45, -334],
  crossbar: [95, 46, -327, 87, 47, -334],
  station: [110, 43, -315, 95, 44, -335],
  catwalk: towerEye(10.42, 37.37, -0.12, -5, 38.21, -0.04),
  armBox: towerEye(11.73, 37.37, -0.39, 11.83, 38.63, 0.45),
  panel: towerEye(0.05, 37.37, -0.41, 0, 38.55, 0.48),
  catwalkUp: towerEye(-9.72, 37.37, -0.31, -11.67, 40, 0.11),
  climb: towerEye(0.3, 14, -1.37, 0.3, 17.27, -0.98),
  rails: towerEye(0.13, 37.37, 0.05, 0.3, 37.4, -0.8),
  foot: towerEye(-7.5, 0, 5.3, -6.78, 0.53, 6.8),
  service: towerEye(10.72, 38.8, -3.3, 11.85, 38.97, -0.6),
  bench: towerEye(8.56, 37.37, -0.39, 11.86, 38.71, 0.09),
  needler: towerEye(-5, 37.37, 0.25, -10.4, 38.18, 0),
  junction: towerEye(-3.1, 37.37, 0.13, -1.6, 38.9, 1.86),
  climbIn: towerEye(0.3, 0.05, -3.3, 0.3, 5.2, -0.95),
  landingHigh: towerEye(0.4, 37.37, -0.17, -4.3, 34, -7.35),
  joints: towerEye(-4.86, 22, -6.67, -3.3, 22.29, -3.1),
  meadow: [-297, 6.6, 185, -305, 8, 173],
  hub: [0, -2403, 2, 0, -2400, -11],
  machinery: [1, -2403, 7, -1.7, -2401, 13.5],
  tunnel: [-9.8, -2403, -8.2, -15, -2402, -12.4],
  crystals: [0, -2403, 2, -9, -2395, 2],
  vault: [-5, -2403, -4, -8, -2396, 4],
  pools: [2, -2403, -0.6, -11, -2403, 3.5],
  vaultEast: [5.2, -2403, -2, 12, -2401.8, 2],
  domeLane: [-15.537, -2402.922, -13.522, -22.439, -2402.409, -14.738],
  mountainLane: [17.026, -2403.134, 11.664, 21.745, -2401.239, 17.017],
  rocksLane: [-28.478, -2402.953, 9.847, -35.665, -2401.353, 9.155],
  towerLane: [36.794, -2403.356, -41.302, 43.226, -2401.331, -43.992],
  gallery: [-4, -2403, -4, 8, -2400, 3],
  boulders: [-276, 6.4, 168, -299, 8, 179],
};
const shots = env.SHOTS?.split(',') || Object.keys(poses);
const size = { width: Number(env.WIDTH || 960), height: Number(env.HEIGHT || 540) };
const mobile = env.MOBILE === '1';
const output = env.OUT || 'tools/qa/out/views';
const browser = await openBrowser();
const page = await browser.newPage(mobile ? phone : { viewport: size });
const errors = [],
  result = {};
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  const s = m.text();
  if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(s)) errors.push(s.slice(0, 650));
  if (s.startsWith('[preload]')) console.log(s);
});
try {
  await mkdir(output, { recursive: true });
  const url = new URL(env.GAME_URL || 'http://localhost:5173/');
  url.search = '?dev&skip&nosave&t=' + (env.PHASE || '.478');
  if (env.FIXED_TIME === '1') url.searchParams.set('speed', '0');
  if (env.RAIN) url.searchParams.set('storm', env.RAIN);
  if (env.MEMORY) await page.addInitScript(profileMemory);
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  result.boot = await page.evaluate(
    (size) => {
      capture.begin(size);
      // In the paired gallery the camera is a tripod. Keep gravity and
      // head bob from moving either camera between temporal samples.
      const params = new URLSearchParams(location.search);
      if (params.get('speed') === '0') {
        clock.phase = Number(params.get('t'));
        clock.speed = 0;
        clock.update(0);
        player.update = () => player.updateCamera(0);
      }
      const gl = renderer.getContext(),
        ext = gl.getExtension('WEBGL_debug_renderer_info');
      const draw = renderer.renderBufferDirect.bind(renderer);
      // A material's first draw can render its PMREM synchronously inside
      // renderBufferDirect. The inner calls already have their own records.
      // Deduct them from the outer delta to count each primitive once.
      let accountedCalls = 0,
        accountedTriangles = 0;
      renderer.renderBufferDirect = (cam, world, g, m, o, group) => {
        const label =
          cam === camera
            ? 'scene'
            : m.isMeshDepthMaterial || m.isMeshDistanceMaterial
              ? 'shadow'
              : o.isMesh && o.geometry.attributes.position.count === 3
                ? 'post'
                : 'reflections';
        const pass = (window.census[label] ??= { calls: 0, triangles: 0, draws: {} });
        const name = o.name || m.name || o.parent?.name || m.type;
        const before = renderer.info.render.triangles,
          beforeCalls = renderer.info.render.calls,
          innerCalls = accountedCalls,
          innerTriangles = accountedTriangles;
        draw(cam, world, g, m, o, group);
        const submitted = renderer.info.render.triangles - before - (accountedTriangles - innerTriangles);
        const calls = renderer.info.render.calls - beforeCalls - (accountedCalls - innerCalls);
        if (submitted < 0 || calls < 0) throw Error('Renderer counters reset during ' + name);
        accountedTriangles += submitted;
        accountedCalls += calls;
        pass.triangles += submitted;
        pass.calls += calls;
        pass.draws[name] = (pass.draws[name] || 0) + submitted;
      };
      return {
        ...window.preloadStats,
        modelMaps: window.imageStats,
        shadowMeshes: ctx.shadowStats,
        device: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,
        width: renderer.domElement.width,
        height: renderer.domElement.height,
      };
    },
    mobile ? {} : size
  );
  for (const id of shots) {
    assert.ok(id in poses, 'Unknown camera ' + id);
    const shot = await page.evaluate(
      ({ pose, bunker, still, mode, atmosphere, compare, field, powered }) => {
        if (field) ctx.lod.fieldTarget = ctx.lod.field = Number(field);
        if (mode) fx.setAA(mode);
        if (atmosphere === '0') fx.atmosphere = false;
        fx.temporal?.reset();
        if (pose.length) {
          if (bunker) {
            const world = i => new THREE.Vector3().fromArray(pose, i).applyMatrix4(ctx.bunker.frame.m).toArray();
            pose = [...world(0), ...world(3)];
          }
          player.zone = pose[1] < -2000 ? 'tunnel' : 'surface';
          player.place(...pose.slice(0, 3), 0);
          player.updateCamera(0);
          lookAtPt(...pose.slice(3));
        }
        if (powered) {
          ctx.state.switches.fill(true);
          if (!window.powerReady) {
            window.census = {};
            for (let i = 0; i < 8; i++) capture.step(0.05);
            window.powerReady = true;
          }
        }
        const light = [];
        const render = () => {
          window.census = {};
          capture.step(0.01);
          if (compare) {
            const gl = renderer.getContext(),
              w = gl.drawingBufferWidth,
              h = gl.drawingBufferHeight;
            const pixels = new Uint8Array(w * h * 4);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
            let y = 0;
            for (let i = 0; i < pixels.length; i += 4)
              y += pixels[i] * 0.213 + pixels[i + 1] * 0.715 + pixels[i + 2] * 0.072;
            light.push(+(y / (w * h)).toFixed(3));
          }
          return {
            passes: window.census,
            total: { ...renderer.info.render },
            memory: { ...renderer.info.memory },
          };
        };
        const first = render();
        let repeat = null;
        for (let i = 0; i < still; i++) repeat = render();
        const canvas = renderer.domElement;
        const view = {
          position: camera.position.toArray(),
          orientation: camera.quaternion.toArray(),
          fov: camera.fov,
          phase: clock.phase,
          aa: fx.aa,
          samples: still + 1,
          width: canvas.width,
          height: canvas.height,
        };
        return { first, repeat, light, view, image: canvas.toDataURL().split(',')[1] };
      },
      {
        pose: poses[id],
        bunker: id === 'hatch' || id === 'stairwell',
        still: Number(env.REPEAT || 0),
        mode: env.AA,
        atmosphere: env.AIR,
        compare: env.LIGHT,
        powered: env.POWER,
        field: env.FIELD,
      }
    );
    const { image, ...stats } = shot;
    if (env.MEMORY) {
      stats.webgl = await page.evaluate(() => window.resources());
      if (browser.browserType().name() === 'chromium') {
        const cdp = await page.context().newCDPSession(page);
        stats.js = await cdp.send('Runtime.getHeapUsage');
        await cdp.detach();
      }
      console.log('Approx. storage', stats.webgl.bytes, 'Heap', stats.js);
    }
    result[id] = stats;
    if (env.LIGHT) {
      console.log('Frame mean', stats.light);
      assert.ok(Math.min(...stats.light) > 2, 'Empty or dark frame');
      assert.ok(Math.max(...stats.light) - Math.min(...stats.light) < 5, 'Unstable brightness');
    }
    console.log(
      id,
      stats.first.total,
      Object.fromEntries(Object.entries(stats.first.passes).map(([k, v]) => [k, v.triangles]))
    );
    await writeFile(output + '/' + id + '.png', Buffer.from(image, 'base64'));
    await writeFile(output + '/views.json', JSON.stringify(result, null, 2));
  }
  assert.deepEqual(errors, []);
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
