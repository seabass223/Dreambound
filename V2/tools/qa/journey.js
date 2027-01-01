// In a fresh ?dev tab, run with page.evaluate() after window.preloadStats.
// Starts at the real title button. Only transit between distant interaction
// points is repositioned. The lift, telescope, shell, boulders, descent and
// ending are advanced by the game loop. GPU draws are skipped during fast
// forward. Graphics verification runs in a separate unmodified browser.
export async function journey(phase) {
  const log = [];
  const assert = (ok, what) => {
    if (!ok) throw Error(what + ' at ' + player.feet.toArray() + ' (' + player.mode + ')');
    console.log('PASS', what);
    log.push(what);
  };
  const advance = (secs, until = () => false) => {
    for (let i = 0; i < Math.ceil(secs * 30) && !until(); i++) capture.step(1 / 30);
  };
  const place = (p, yaw = 0) => {
    player.zone = p.y < -1500 ? 'tunnel' : 'surface';
    player.place(p.x, p.y + 0.03, p.z, yaw);
    player.updateCamera(0);
  };
  const { settings, observatory: obs, bunker, gatehouse: gh, boulders: B } = ctx;
  if (!capture.input.started) document.querySelector('.begin').click();
  // Capture mode intentionally disables saving. The save/reload test
  // advances the normal game without enabling the recording mode.
  if (phase !== 'save') capture.begin({ width: 0 });
  const fxDraw = fx.render,
    draw = renderer.render;
  const survey = async (name) => {
    if (!window.surveyFrames?.includes(name)) return;
    renderer.render = draw;
    fx.render = fxDraw;
    capture.step(1 / 30);
    await window.survey(name, { ...renderer.info.render });
    renderer.render = fx.render = () => {};
  };
  fx.render = () => {};
  renderer.render = () => {};
  lighting.envHold = true;
  // The original release can receive an animation timestamp from before
  // the initial click after an expensive preload. Wait for the actual
  // sequence and landing instead of assuming a fixed start time.
  advance(13);
  if (ctx.inSequence() || !player.canMove || !player.onGround) {
    advance(120, () => !ctx.inSequence() && player.canMove && player.onGround);
    advance(0.3);
  }
  if (phase === 'resume') {
    assert(!ctx.inSequence() && player.canMove && player.onGround, 'Resumed the saved game');
    assert(
      saves.hasSave && ctx.state.tor.exploded && ctx.state.terminal.ran,
      'Loaded saved terminal and detonation state'
    );
  } else {
    assert(!ctx.inSequence() && player.canMove && player.onGround, 'Woke up in the cabin');
    await survey('bedroom');
    const ride = async (id, key, dest = key === 'top' ? 'bottom' : 'top') => {
      const el = ctx.elevators.find((e) => e.id === id);
      const stop = el.ends[key];
      if (el.at !== key) {
        el.call(key);
        advance(14);
      }
      el.call(key);
      const pt = stop.root.localToWorld(new THREE.Vector3(0, 0.05, -1.12));
      place(pt);
      advance(1.5);
      if (dest === 'lounge') {
        el.downPress(key);
        advance(1.1);
        el.downRelease(key);
        assert(!el.busy, 'Short press did not travel past the hub');
        el.downPress(key);
        advance(3.1);
        el.downRelease(key);
      } else el.press(key, key === 'lounge' ? 'top' : dest);
      advance(3);
      assert(ctx.riding, 'Started ride on ' + id + ' from ' + key);
      if (id === 'dome' && key === 'top') await survey('lift');
      advance(10);
      assert(
        !ctx.riding && !el.busy && el.at === dest && player.zone === el.ends[el.at].def.zone,
        'Arrived on ' + id + ' at ' + el.at
      );
    };
    ctx.warmRides = true;
    await ride('dome', 'top');
    ctx.warmRides = false;
    const sw = ctx.tunnels.cave.switches;
    place(ctx.tunnels.cave.genPos || ctx.tunnels.cave.center);
    advance(0.2);
    await survey('cavern');
    sw[1].onPress();
    await ride('mountain', 'bottom');
    place(obs.root.position);
    obs.hatch.align();
    advance(2.4);
    assert(obs.st.hatch > 0.99, 'Revealed the yellow plate behind the observatory hatch');
    await ride('mountain', 'top');
    sw[0].onPress();
    await ride('tower', 'bottom', 'lounge');
    const lounge = ctx.tunnels.lounge;
    place(lounge.center);
    advance(0.3);
    const globe = lounge.globe,
      ball = globe.spinNode.children.find((m) => m.name === 'lounge_globe_decal');
    globe.set(globe.restSpin + Math.PI);
    ball.updateWorldMatrix(true, false);
    const centre = globe.frame.getWorldPosition(new THREE.Vector3());
    const { position, uv } = ball.geometry.attributes;
    const pick = ctx.interact.items.find((it) => it.name === 'lounge:globe');
    // Aim from just outside the sphere at land in the postcard's map patch.
    // The game's own ray intersection and land-colour tests decide the click.
    for (let j = 0; j < uv.count && !lounge.secret.running(); j++) {
      const s = ((uv.getX(j) % 100) - 0.5) * 2,
        t = (0.5 - uv.getY(j)) * 2;
      if (s < 0.94 || s > 0.985 || t < 0.755 || t > 0.83) continue;
      const p = new THREE.Vector3().fromBufferAttribute(position, j).applyMatrix4(ball.matrixWorld);
      camera.position.copy(p).addScaledVector(p.clone().sub(centre).normalize(), 0.47);
      camera.lookAt(centre);
      camera.updateMatrixWorld(true);
      pick.onPress();
      pick.onRelease();
    }
    advance(9);
    assert(lounge.secret.isOpen(), 'Rotated the lounge globe and opened the bookcase');
    await survey('lounge');
    await ride('tower', 'lounge', 'bottom');
    await ride('tower', 'bottom');
    const { items, gripAt } = ctx.towerSwitches;
    for (const [b, row] of [
      ['center', 'bottom', 'top'],
      ['top', 'center', 'center'],
      ['top', 'bottom', 'top'],
    ].entries()) {
      for (const [j, target] of row.entries()) {
        const positions = ['top', 'center', 'bottom'];
        for (let i = 0; i < 2 && ctx.state.towerSwitches[b][j] !== target; i++) {
          const point = gripAt(b, j);
          point.y += positions.indexOf(target) < positions.indexOf(ctx.state.towerSwitches[b][j]) ? 0.02 : -0.02;
          const n = new THREE.Vector3(0, 0, 1).transformDirection(items[b].meshes[0].matrixWorld);
          camera.position.copy(point).addScaledVector(n, 0.68);
          camera.lookAt(point);
          camera.updateMatrixWorld(true);
          items[b].onPress();
        }
      }
    }
    advance(0.5);
    assert(ctx.towerSequence.active(), 'Solved all nine tower sliders and started the signal');
    await ride('tower', 'top');
    await ride('mountain', 'bottom');
    place(obs.root.position);
    obs.ladder.align();
    advance(0.4);
    assert(obs.ladder.aligned(), 'Aligned the roof station ladder');
    const buttons = ctx.interact.items.filter((i) => i.name.startsWith('station-button:'));
    for (const k of [2, 1, 1, 2, 0, 0, 0, 1, 2, 2, 2]) {
      buttons[k].onPress();
      advance(0.18);
    }
    advance(4);
    assert(obs.st.stationOpen, 'Opened the station iris with the tower signal');
    clock.phase = 0.73;
    obs.sky.align();
    obs.controls.viewer.onPress();
    advance(4);
    assert(obs.coordsSeen(), 'Validated the constellation at night');
    await survey('telescope');
    ctx.exitScope();
    advance(18);
    assert(!ctx.inSequence(), 'Finished the coordinate readout');
    await ride('mountain', 'top');
    for (const i of [1, 2, 3]) sw[i].onPress();
    await ride('tower', 'bottom', 'lounge');
    await ride('study', 'bottom');
    const t = bunker.terminal;
    assert(t.powered(), 'Generator powers the bunker');
    place(bunker.spawn.pos, bunker.spawn.yaw);
    t.item.onPress();
    advance(2);
    assert(t.active(), 'Seated at the terminal');
    await survey('terminal');
    const type = (line) => {
      for (const key of [...line, 'Enter']) t.key({ key, code: key });
    };
    type('cd /opt/survey/bin');
    type('./rocks.exe');
    advance(3.2);
    await survey('blast');
    advance(11.8);
    assert(
      ctx.state.tor.exploded && ctx.state.rocks.released && !t.shell.busy,
      'Fired charges and returned from CAM 07'
    );
    t.leave();
    advance(1.5);
    await ride('study', 'top');
    await ride('tower', 'lounge', 'bottom');
    await ride('rocks', 'bottom');
    if (phase === 'save') {
      settings.openPage('game');
      const save = [...document.querySelectorAll('#settings button')].find((b) => b.textContent === 'Save');
      save.click();
      assert(saves.hasSave && !saves.dirty(), 'Saved through the Game menu');
      return log;
    }
    const snap = saves.snapshot();
    saves.restore(snap);
  }
  assert(
    obs.coordsSeen() && ctx.state.rocks.released && B.rocks.every((r) => r.live),
    'Restored the released rocks and telescope state'
  );
  for (const rock of B.rocks) {
    const { col } = rock;
    const dist = (t) => Math.hypot(t.x - col.x, t.z - col.z);
    const target = B.targets.reduce((a, b) => (dist(a) < dist(b) ? a : b));
    const dx = (target.x - col.x) / dist(target),
      dz = (target.z - col.z) / dist(target);
    const x = col.x - dx * (col.hz + 0.56),
      z = col.z - dz * (col.hz + 0.56);
    place(new THREE.Vector3(x, ctx.stacks.rocks.heightAt(x, z), z), Math.atan2(-dx, -dz));
    advance(0.15);
    capture.input.keys.add('KeyW');
    advance(26, () => dist(target) < 1 || ctx.state.rocks.solved);
    capture.input.keys.clear();
    advance(0.12);
    assert(dist(target) < 2.51, 'Pushed rock ' + (B.rocks.indexOf(rock) + 1) + ' onto its target');
  }
  assert(ctx.state.rocks.solved, 'Solved the boulder puzzle');
  advance(95, () => !ctx.inSequence());
  assert(gh.doors() > 0.99 && gh.extended(gh.sections - 1) > 0.99, 'Deployed the final staircase');
  const { sill, out } = gh.frame;
  place(sill.clone().addScaledVector(out, -0.6), Math.atan2(-out.x, -out.z));
  await survey('storm');
  capture.input.keys.add('KeyW');
  advance(45, () => gh.along(player.feet) > gh.length + 0.5);
  capture.input.keys.clear();
  assert(
    ctx.state.endgame.descent && settings.travelLocked && gh.along(player.feet) > gh.length,
    'Walked the collapsing bridge in the storm'
  );
  advance(8);
  assert(gh.fallen(0), 'Stairs fell behind the player');
  const p = ctx.pedestal.buttonPos.clone();
  p.z += 1;
  p.y = ctx.stacks.end.heightAt(p.x, p.z);
  place(p);
  advance(0.35);
  await survey('pedestal');
  assert(audio.ctx?.state === 'running' && audio.master.gain.value > 0, 'Sound active at the final interaction');
  ctx.pedestal.item.onPress();
  advance(24);
  assert(ctx.endingProps.credits.rolling, 'Reached the credits');
  document.querySelector('.roll').dispatchEvent(new Event('transitionend'));
  assert(document.querySelector('.thanks')?.textContent === 'Thanks for playing', 'Reached the closing line');
  return log;
}
