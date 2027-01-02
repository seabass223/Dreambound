// A continuous fresh playthrough. Use the normal game simulation, physical
// movement and interaction raycasts from the waking camera to the credits.
// This is an input driver with knowledge of the puzzles. No placement,
// state writes, fast travel, skipped sequences or puzzle solve hooks.
// By default only sampled scenes render. The paced run draws every step.
export async function expedition(noWebAudio = false) {
  const log = [];
  if (!capture.input.started) document.querySelector('.begin').click();
  const controls = window.controllerRun || window.touchRun || window.pacedRun;
  const driver = controls || capture;
  if (!controls) capture.begin({ width: 0 });
  const fxDraw = fx.render,
    draw = renderer.render;
  // Allow asynchronous browser events such as pointer lock and menu
  // dismissal to finish before the next interaction. Thousands of input
  // frames can otherwise run inside a single JavaScript task.
  const settle = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await settle();
  const survey = async (name) => {
    if (!window.surveyFrames?.includes(name)) return;
    // Let the DOM hints retire before capturing the next location.
    await settle();
    renderer.render = draw;
    fx.render = fxDraw;
    await driver.step(1 / 30);
    await window.survey(name, { ...renderer.info.render });
    renderer.render = onlyStaging;
    fx.render = () => {};
  };
  function onlyStaging(scene, camera) {
    if (scene.userData?.prepareLanding) return draw.call(renderer, scene, camera);
  }
  if (!window.pacedRun && !window.controllerRun?.rendered) {
    renderer.render = onlyStaging;
    fx.render = () => {};
    lighting.envHold = true;
  }
  if (window.resources || window.pacedRun?.fixed) ctx.warmRides = true;
  const r = (v) => Math.round(v * 100) / 100;
  const v = (p) => p?.toArray()?.map(r);
  const pt = (obj) => new THREE.Box3().setFromObject(obj).getCenter(new THREE.Vector3());

  const state = () => [
    ...v(player.feet),
    r(player.yaw),
    r(player.pitch),
    player.mode,
    ctx.interact.pick()?.item.name,
  ];
  const input = driver.input;
  const say = (s) => {
    window.pacedRun?.checkpoint(s);
    if (window.observeSound) window.observeSound(s);
    console.log('PASS', s);
    log.push(s);
  };
  const check = (ok, msg) => {
    if (!ok) throw Error(msg + ' @ ' + state());
  };
  const frames = async (n) => {
    for (let i = 0; i < n; i++) {
      // Browser-dispatched touches complete asynchronously. The other
      // drivers can keep their fast synchronous fixed-step loop.
      const pending = driver.step(0.05);
      if (pending) await pending;
    }
  };
  const wait = async (t) => frames(Math.ceil(t * 20));
  const turn = (yaw, pitch = 0) => {
    let a = player.yaw - yaw;
    input.dx += Math.atan2(Math.sin(a), Math.cos(a)) / player.sensitivity;
    input.dy += (player.pitch - pitch) / player.sensitivity;
  };
  const aim = async (p) => {
    const d = p.clone().sub(camera.position);
    turn(Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z)));
    await frames(2);
  };
  // Steer in camera space. Moving into a blocker or taking a fall must fail the run.
  const go = async (x, z, eps = 0.13, run = true) => {
    let stale = 0,
      best = 1e6;
    for (let i = 0; i < 700; i++) {
      const dx = x - player.feet.x,
        dz = z - player.feet.z;
      const d = Math.hypot(dx, dz);
      if (d < eps) break;
      if (d < best - 0.005) {
        best = d;
        stale = 0;
      } else if (++stale > 10) break;
      if (player.mode !== 'walk' || ctx.inSequence()) break;
      turn(Math.atan2(-dx, -dz));
      input.stick = { x: 0, y: Math.min(d / 0.18, 1), run: run && d > 0.6 };
      await frames(1);
    }
    input.stick = null;
    await frames(1);
    check(Math.hypot(x - player.feet.x, z - player.feet.z) <= eps + 0.06, 'stuck going to ' + x + ',' + z);
  };
  const path = async (...ps) => {
    for (const p of ps) await go(...p);
  };
  const item = (name) => ctx.interact.items.find((it) => it.name === name);
  const use = async (name, hold = 0.1, p = null) => {
    const o = item(name);
    check(!!o, 'missing ' + name);
    await aim(p || pt(o.meshes[0]));
    check(ctx.interact.pick()?.item === o, 'cannot hit ' + name + ' at ' + v(p || pt(o.meshes[0])));
    input._press();
    await wait(hold);
    input._release();
    await frames(1);
  };
  const ladder = async (id, up = true) => {
    const l = ctx.physics.ladders[id];
    turn(Math.atan2(l.n.x, l.n.z) + (up ? 0 : Math.PI), up ? 0.23 : -0.85);
    input.stick = { x: 0, y: 1, run: false };
    for (let i = 0; i < 24 && player.mode !== 'ladder'; i++) await frames(1);
    if (player.mode !== 'ladder') {
      input.stick = null;
      throw Error('missed ladder ' + id + ' @ ' + state());
    }
    for (let i = 0; i < 800 && player.mode === 'ladder'; i++) await frames(1);
    input.stick = null;
    await frames(5);
    check(player.mode === 'walk', 'ladder ' + id);
    say((up ? 'Climbed' : 'Descended') + ' ladder ' + id);
  };
  const lift = (name, stop, x = 0, z = 1.1) =>
    ctx.elevators.find((e) => e.id === name).ends[stop].root.localToWorld(new THREE.Vector3(x, 0, z));
  const walk = async (p) => go(p.x, p.z);
  const ride = async (name, from, to = from === 'top' ? 'bottom' : 'top') => {
    const car = ctx.elevators.find((e) => e.id === name);
    const key = 'elevator:' + name + ':' + from + ':';
    await walk(lift(name, from));
    await use(key + 'call');
    await wait(car.at === from ? 2 : 13);
    check(car.at === from, 'call ' + key);
    await walk(lift(name, from, 0, -1.12));
    await use(key + (to === 'top' || from === 'lounge' ? 'up' : 'down'), to === 'lounge' ? 3.1 : 0.12);
    await wait(13);
    check(!car.busy && car.at === to, 'ride ' + key + ' -> ' + to + ' (at ' + car.at + ')');
    await walk(lift(name, to));
    check(player.zone === car.ends[to].def.zone, 'landing zone');
    say(name + ' lift to ' + to);
    if (window.resources) console.log('VRAM', name, to, JSON.stringify(window.resources().bytes));
  };
  // Centre lines from the Blender cave design, in world metres.
  const spokes = {
    dome: [
      [-5.362, -4.5],
      [-10.188, -8.549],
      [-17.192, -14.426],
      [-28.08, -15.674],
      [-32.693, -24.401],
      [-35.529, -35.244],
      [-40.356, -43.716],
      [-49.85, -46.624],
      [-59.215, -49.687],
    ],
    rocks: [
      [-6.344, 2.958],
      [-12.054, 5.621],
      [-22.153, 10.33],
      [-34.998, 9.15],
      [-46.872, 10.053],
      [-54.58, 19.888],
      [-60.121, 34.372],
      [-68.115, 43.595],
      [-82.746, 38.585],
    ],
    mountain: [
      [5.734, 4.015],
      [10.895, 7.629],
      [19.32, 13.528],
      [25.926, 22.028],
      [38.11, 22.559],
      [49.527, 24.187],
      [55.147, 34.093],
      [59.812, 45.362],
      [69.874, 48.926],
    ],
    tower: [
      [4.015, -5.734],
      [7.629, -10.895],
      [13.037, -18.618],
      [11.371, -31.295],
      [20.016, -36.751],
      [31.468, -40.243],
      [43.028, -43.659],
      [43.91, -54.551],
      [45.485, -64.959],
    ],
  };
  const tube = async (name, toHub = false) => {
    const knots = spokes[name].map(([x, z]) => new THREE.Vector3(x, 0, z));
    const end = knots.at(-1),
      d = knots.at(-2).clone().sub(end).normalize();
    end.addScaledVector(d, 2.24);
    const pts = new THREE.CatmullRomCurve3(knots, false, 'catmullrom').getSpacedPoints(25);
    if (toHub) pts.reverse();
    for (const p of pts) await walk(p);
  };
  const trail = async (up = true) => {
    const pts = ctx.mountainTrail.pts.filter((p, i, a) => i % 3 === 0 || i === a.length - 1);
    if (!up) pts.reverse();
    for (const p of pts) await walk(p);
  };
  // Drag the real handwheels until the target is in the reticle.
  const wheels = async (target) => {
    const st = ctx.observatory.st;
    for (const [name, axis] of [
      ['az', 'yaw'],
      ['alt', 'pitch'],
    ]) {
      if (target[axis] == null) continue;
      const o = item('observatory:' + name + '-wheel');
      await aim(pt(o.meshes[0]));
      check(ctx.interact.pick()?.item === o, 'aim ' + name);
      input._press();
      for (let i = 0; i < 160; i++) {
        let d = st[axis] - target[axis];
        if (axis === 'yaw') d = Math.atan2(Math.sin(d), Math.cos(d));
        if (Math.abs(d) < 0.00008) break;
        const v = Math.max(-49, Math.min(49, d / (axis === 'yaw' ? 0.0016 : 0.0012)));
        if (axis === 'yaw') input.dx += v;
        else input.dy += v;
        await frames(1);
      }
      input._release();
      await frames(2);
    }
    await wait(2.4);
  };
  // Spin the globe and aim at individual points on the postcard's landmass.
  const globeClick = async () => {
    const { globe, secret } = ctx.tunnels.lounge;
    const ball = globe.spinNode.children.find((m) => m.name === 'lounge_globe_decal');
    const { position, uv } = ball.geometry.attributes;
    await aim(pt(item('lounge:globe').meshes[0]));
    check(ctx.interact.pick()?.item.name === 'lounge:globe', 'aim globe');
    input._press();
    for (let i = 0; i < 20; i++) {
      input.dx += Math.PI / 0.12;
      await frames(1);
    }
    await wait(0.85);
    input._release();
    await wait(0.55);
    ball.updateWorldMatrix(true, false);
    let n = 0;
    for (let j = 0; j < uv.count && !secret.running(); j++) {
      const s = ((uv.getX(j) % 100) - 0.5) * 2,
        t = (0.5 - uv.getY(j)) * 2;
      if (s < 0.94 || s > 0.985 || t < 0.755 || t > 0.83) continue;
      const p = new THREE.Vector3().fromBufferAttribute(position, j).applyMatrix4(ball.matrixWorld);
      await use('lounge:globe', 0.1, p);
      n++;
    }
    await wait(9);
    check(secret.isOpen(), 'globe, ' + n + ' presses');
    say('Opened the hidden bookcase');
  };
  // Follow the narrow carved ledges to the two outdoor ladders.
  const rim = async (tower, up = true) => {
    const st = ctx.stacks[tower ? 'tower' : 'dome'];
    const lim = tower ? 0.22 : 0.9;
    const start = tower ? Math.atan2(335, -95) + 0.22 : -Math.PI / 2;
    const count = tower ? 8 : 13;
    const list = Array.from({ length: count }, (_, i) => {
      const t = ((i + 1) * lim) / count,
        a = start - t;
      const R = st.cliffRadius(a, 6.1 + ((tower ? 3.2 : 4.4) * t) / lim, st.edgeR(a)) + (tower ? 1.23 : 1.51);
      return [st.cx + R * Math.cos(a), st.cz + R * Math.sin(a)];
    });
    if (up) list.reverse();
    if (up) {
      const l = ctx.physics.ladders[Number(tower)];
      list.push([l.base.x + l.n.x * 0.97, l.base.z + l.n.z * 0.97]);
    }
    return path(...list);
  };
  const towerFoot = async (up = true) => {
    const n = ctx.physics.ladders[1].n,
      l = ctx.physics.ladders[2];
    const pts = [
      [95 + n.x * 30 + 4, -335 + n.z * 30 - 3],
      [95 + n.x * 16 - 3, -335 + n.z * 16 + 2],
      [93 + n.x * 7, -334 + n.z * 7],
      [l.base.x + l.n.x * 1.68, l.base.z + l.n.z * 1.68],
    ];
    return path(...(up ? pts : pts.reverse()));
  };
  const panel = async (b) => {
    const dir = new THREE.Vector3(0, 0, 1).transformDirection(ctx.towerSwitches.items[b].meshes[0].matrixWorld);
    const stand = ctx.towerSwitches.gripAt(b, 1).addScaledVector(dir, 0.55);
    await walk(stand);
    // A long turn takes many frames. Let the last walking
    // head bob settle before aiming 22 mm above or below a real grip.
    if (controls) await wait(0.65);
    const solution = [
      ['center', 'bottom', 'top'],
      ['top', 'center', 'center'],
      ['top', 'bottom', 'top'],
    ];
    for (let j = 0; j < 3; j++) {
      const target = solution[b][j];
      if (target === ctx.state.towerSwitches[b][j]) continue;
      const aim = ctx.towerSwitches.gripAt(b, j);
      aim.y += target === 'top' ? 0.022 : -0.022;
      await use('tower-switches:' + b, 0.12, aim);
      check(ctx.state.towerSwitches[b][j] === target, 'slider ' + b + ' ' + j + ' ' + ctx.state.towerSwitches[b]);
    }
  };
  // The tor releases the boulders at random. Plan a route around their
  // new positions with A* over a local grid. Query the real collision
  // geometry using a scratch capsule, then walk each straight segment.
  const cross = async (x, z, stack = ctx.stacks.rocks) => {
    const delta = 0.52,
      nodes = new Map(),
      open = [];
    const cell = (a, b) => {
      const id = a * 1000 + b;
      if (nodes.has(id)) return nodes.get(id);
      const X = x + a * delta,
        Z = z + b * delta,
        h = stack.heightAt(X, Z);
      let blocked = h == null || stack.edgeDist(X, Z) < 0.94;
      if (!blocked) {
        const p = new THREE.Vector3(X, h + 0.075, Z);
        ctx.physics.resolveCapsule(p, 0.47, 1.78, player.zone);
        blocked =
          Math.hypot(p.x - X, p.z - Z) > 0.05 ||
          p.y - h > 0.18 ||
          ctx.boulders.rocks.some(({ col: c }) => Math.hypot(c.x - X, c.z - Z) < c.hz + 0.75);
      }
      const u = { a, b, x: X, z: Z, h, cost: Infinity, blocked };
      nodes.set(id, u);
      return u;
    };
    const start = cell(Math.round((player.feet.x - x) / delta), Math.round((player.feet.z - z) / delta));
    start.cost = start.f = 0;
    open.push(start);
    while (open.length) {
      open.sort((a, b) => b.f - a.f);
      const u = open.pop();
      if (!u.a && !u.b) {
        const route = [];
        for (let node = u; node.last; node = node.last) route.push(node);
        route.reverse();
        for (let i = 0; i < route.length; i++) {
          const n = route[i],
            p = n.last,
            q = route[i + 1];
          if (q && n.a - p.a === q.a - n.a && n.b - p.b === q.b - n.b) continue;
          await go(n.x, n.z, 0.11);
        }
        return go(x, z, 0.045, false);
      }
      u.closed = true;
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++) {
          const w = cell(u.a + a, u.b + b);
          if (w.closed || w.blocked || Math.abs(w.h - u.h) > 0.42) continue;
          const cost = u.cost + Math.hypot(a, b) + 0.3 * Math.abs(w.h - u.h);
          if (w.cost <= cost) continue;
          if (w.cost === Infinity) open.push(w);
          w.last = u;
          w.cost = cost;
          w.f = cost + 1.18 * Math.hypot(w.a, w.b);
        }
    }
    throw Error('no route from ' + state() + ' to ' + x + ',' + z + ' ' + nodes.size);
  };
  const shove = async (i) => {
    const B = ctx.boulders,
      { col, r } = B.rocks[i];
    const dist = (t) => Math.hypot(t.x - col.x, t.z - col.z);
    const t = B.targets.reduce((a, b) => (dist(a) < dist(b) ? a : b));
    const dx = (t.x - col.x) / dist(t),
      dz = (t.z - col.z) / dist(t);
    await cross(col.x - dx * (r + 0.8), col.z - dz * (r + 0.8));
    turn(Math.atan2(-dx, -dz));
    await frames(2);
    input.keys.add('KeyW');
    for (let k = 0; k < 480 && dist(t) > 1 && !ctx.state.rocks.solved; k++) await frames(1);
    input.keys.delete('KeyW');
    await wait(0.15);
    for (let t = 0; t < 1900 && ctx.inSequence(); t++) await frames(1);
    await go(player.feet.x - dx * 1.1, player.feet.z - dz * 1.1);
    check(dist(t) < 2.51, 'shove ' + i + ' ' + dist(t));
    say('Pushed boulder ' + (i + 1));
  };

  const lip = async (i) => {
    const l = ctx.physics.ladders[i];
    return walk(l.base.clone().addScaledVector(l.n, -0.86));
  };
  await wait(14);
  check(!ctx.inSequence() && player.onGround && player.canMove, 'opening sequence');
  say('Woke up in the cabin');
  await survey('bedroom');
  await path([3.04, 0.98], [2.4, 0.1], [2, -0.25], [0, -0.25], [0, -3.3]);
  await use('cabin:FrontDoor');
  await wait(1.6);
  await path([0, -5.3], [0, -12.6]);
  await use('cabin:DomeDoor');
  await wait(1.6);
  await path([0, -15.7], [1.4, -19.5], [-2.8, -28], [1.8, -39], [0, -56.45]);
  await ladder(0, false);
  await rim(false, false);
  await ride('dome', 'top');
  await tube('dome', true);
  await go(-1.6, 12.14);
  await use('generator-switch:1');
  await survey('generator');
  await path([0, 6], [0, 0]);
  await tube('mountain');
  await ride('mountain', 'bottom');
  await trail();
  scene.updateMatrixWorld(true);
  await use('observatory:door');
  await wait(2);
  // Both hands reach from the instrument side. The arcing walk avoids
  // the desk chairs and takes the viewer from the left of the cabinet.
  const gearPath = [
    [285.2, 245.1],
    [288.8, 245.2],
    [290.58, 246.8],
    [290.92, 248.51],
    [290.38, 249.92],
    [289.14, 250.62],
  ];
  const exitPath = [...gearPath.slice(0, -1)].reverse().concat([[282.64, 242.85]]);
  const viewerPath = [
    [287.84, 250.56],
    [286.97, 250.21],
  ];
  await path(...gearPath);
  await wheels(ctx.observatory.hatch.target());
  check(ctx.observatory.st.hatch > 0.99, 'opened rear hatch');
  say('Revealed the yellow plate');
  await wheels({ yaw: ctx.observatory.ladder.target });
  check(ctx.observatory.ladder.aligned(), 'observatory targets');
  say('Lined up the roof ladder');
  await survey('observatory');
  await path(...exitPath);
  await trail(false);
  await ride('mountain', 'top');
  await tube('mountain', true);
  await path([0, 5], [-1.6, 12.14]);
  await use('generator-switch:0');
  await path([0, 6], [0, 0]);
  await tube('tower');
  await ride('tower', 'bottom', 'lounge');
  await go(46.55, -61.87);
  await globeClick();
  await ride('tower', 'lounge', 'bottom');
  await ride('tower', 'bottom');
  await rim(true);
  await ladder(1);
  await towerFoot();
  await ladder(2);
  await panel(0);
  await panel(1);
  await panel(2);
  check(ctx.towerSequence.active(), 'tower switches');
  say('Solved the tower and started its signal');
  await survey('tower');
  await lip(2);
  await ladder(2, false);
  await towerFoot(false);
  await lip(1);
  await ladder(1, false);
  await rim(true, false);
  await ride('tower', 'top');
  await tube('tower', true);
  await tube('mountain');
  await ride('mountain', 'bottom');
  await trail();
  await path([281.4, 245], [281.2, 249], [283, 252.5], [286.36, 254.3]);
  await ladder(3);
  await wait(1.5);
  scene.updateMatrixWorld(true);
  for (const k of [2, 1, 1, 2, 0, 0, 0, 1, 2, 2, 2]) {
    await use('station-button:' + ['green', 'yellow', 'red'][k]);
    await wait(0.13);
  }
  await wait(4);
  check(ctx.observatory.st.stationOpen, 'station iris');
  say('Entered the signal and opened the iris');
  await ladder(4, false);
  await path([283, 252.5], [281.2, 249], [281.4, 245], [282.64, 242.85]);
  await path(...gearPath);
  await wheels(ctx.observatory.sky.target);
  if (controls) {
    let ticks = 0;
    window.pacedRun?.nightBoundary();
    while ((clock.phase < 0.73 || clock.phase > 0.75) && ticks++ < 16000) await frames(1);
    window.pacedRun?.nightBoundary();
    check(clock.phase >= 0.73 && clock.phase <= 0.75, 'night cycle');
    console.log('PASS waited for night without changing the time', ticks);
  } else {
    // Opening Settings releases pointer lock asynchronously. In a real
    // run the player sees the menu before closing it. In an accelerated
    // run Firefox can still be processing that release at the terminal.
    const released = document.pointerLockElement
      ? new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('Settings did not release pointer lock')), 20000);
          document.addEventListener(
            'pointerlockchange',
            () => {
              clearTimeout(timeout);
              resolve();
            },
            { once: true }
          );
        })
      : null;
    ctx.settings.openPage('gameplay');
    if (released) await released;
    await settle();
    check(!document.pointerLockElement, 'mouse released in Settings');
    const slider = document.querySelector('#settings input[step="0.0005"]');
    slider.value = 0.73;
    slider.dispatchEvent(new Event('input'));
    ctx.settings.close();
  }
  await settle();
  await wait(1);
  await path(...viewerPath);
  await use('observatory:eyepiece');
  await wait(4);
  check(ctx.observatory.coordsSeen(), 'coords');
  await survey('telescope');
  input._press();
  input._release();
  await wait(18);
  check(!ctx.inSequence(), 'coordinate readout');
  say('Read the constellation coordinates');
  await path(viewerPath[0], gearPath.at(-1), ...exitPath);
  await trail(false);
  await ride('mountain', 'top');
  await tube('mountain', true);
  await path([0, 5], [-1.7, 12.13]);
  for (const k of [1, 2, 3]) await use('generator-switch:' + k);
  await path([0, 6], [0, 0]);
  await tube('tower');
  await ride('tower', 'bottom', 'lounge');
  await path([46.57, -62.35], [46.63, -60], [46.7, -58], [46.72, -56.16]);
  await ride('study', 'bottom');
  scene.updateMatrixWorld(true);
  await walk(ctx.bunker.spawn.pos);
  await use('bunker:terminal');
  await wait(2);
  check(ctx.bunker.terminal.active() && ctx.bunker.terminal.powered(), 'terminal');
  // Give the terminal overlay time to paint before typing, including
  // when there is no screenshot requested at this location.
  await settle();
  check(!ctx.uiOpen() && ctx.bunker.terminal.active(), 'terminal ready for input');
  say('Sat at the powered survey terminal');
  await survey('terminal');
  const shell = ctx.bunker.terminal.shell;
  await window.surveyTerminal('./Employees.xlsx');
  check(shell.sheet, 'open workbook');
  await window.surveyTerminal(['ArrowDown', 'ArrowRight']);
  check(shell.sheet && shell.screen().rows[1].t.trim().startsWith('B2'), 'navigate to B2');
  await survey('sheet');
  if (window.surveyCell) {
    const visible = (address) => {
      const cell = document.querySelector('#keypad.sheet .reverse[data-cell="' + address + '"]');
      if (!cell) return false;
      const bounds = cell.getBoundingClientRect();
      const head = document.querySelector('.sheet-head').getBoundingClientRect();
      const view = document.querySelector('#keypad .readout').getBoundingClientRect();
      return bounds.top >= head.bottom - 1 && bounds.bottom <= view.bottom &&
        bounds.left >= view.left && bounds.right <= view.right;
    };
    check(visible('B2'), 'workbook keyboard selection');
    await window.surveyCell('D3');
    check(visible('D3') && shell.screen().rows[1].t.trim().startsWith('D3'), 'tap a salary');
    await window.surveyTerminal(['Scroll forward']);
    check(visible('D19'), 'last workbook row below pinned headers');
    await window.surveyTerminal(['Scroll back', 'ArrowDown', 'ArrowLeft']);
    check(visible('C2'), 'return to first workbook row');
    await window.surveyTerminal(null);
    await frames(1);
    check(document.querySelector('#keypad [aria-label="q"]').offsetWidth > 0, 'restored typing keys');
  } else await window.surveyTerminal(['q']);
  check(!shell.sheet && ctx.bunker.terminal.active(), 'close workbook');
  say('Opened, navigated and closed the workbook');
  await window.surveyTerminal('cd /opt/survey/bin');
  check(ctx.bunker.terminal.active(), 'terminal still seated after changing directory');
  await window.surveyTerminal('./rocks.exe');
  check(ctx.bunker.terminal.shell.busy, 'shell accepted command');
  await wait(15);
  check(ctx.state.tor.exploded && ctx.state.rocks.released && !ctx.bunker.terminal.shell.busy, 'rocks released');
  say('Ran rocks.exe and returned from the blast');
  await window.surveyTerminal(null);
  await wait(1.6);
  await settle();
  const leave = document.querySelector('.term-exit');
  await Promise.allSettled(leave.getAnimations().map((a) => a.finished));
  check(
    !ctx.bunker.terminal.active() && Number(getComputedStyle(leave).opacity) === 0,
    'terminal and exit hint both dismissed'
  );
  say('Left the chair and dismissed the terminal controls');
  await ride('study', 'top');
  await path([46.72, -56.16], [46.7, -58], [46.63, -60], [46.57, -62.35]);
  await ride('tower', 'lounge', 'bottom');
  await tube('tower', true);
  await tube('rocks');
  await ride('rocks', 'bottom');
  say('Walked to Rocks');
  for (let i = 0; i < 5; i++) await shove(i);
  check(ctx.state.rocks.solved, 'rocks');
  const gh = ctx.gatehouse;

  check(gh.doors() > 0.99 && gh.extended(gh.sections - 1) > 0.99, 'deployed');
  const way = (d) => gh.frame.sill.clone().addScaledVector(gh.frame.out, d);
  await cross(way(-10).x, way(-10).z);
  await walk(way(-0.6));
  turn(Math.atan2(-gh.frame.out.x, -gh.frame.out.z));
  await survey('bridge');
  input.keys.add('KeyW');
  for (let t = 0; t < 900 && gh.along(player.feet) < gh.length + 0.5; t++) {
    await frames(1);
    if (t === 307) await survey('storm');
  }
  input.keys.clear();
  await wait(8);
  scene.updateMatrixWorld(true);
  check(gh.fallen(0) && ctx.state.endgame.descent && gh.along(player.feet) > gh.length, 'bridge');
  await walk(ctx.pedestal.buttonPos.clone().addScaledVector(gh.frame.out, -1.25));
  say('Crossed the falling staircase');
  await survey('pedestal');
  if (noWebAudio) check(!audio.ctx && !audio.unlocked, 'unexpected audio in a browser without Web Audio');
  else check(
    audio.ctx?.state === 'running' && audio.ctx.currentTime > 0 && audio.master.gain.value > 0,
    'active audio before the final interaction'
  );
  await use('end:pedestal', 0.1, ctx.pedestal.buttonPos);
  await wait(24);
  check(ctx.endingProps.credits.rolling, 'credit');
  say('Started the credits');
  return log;
}
