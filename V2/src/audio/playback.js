// A standard gamepad event cannot always unlock Web Audio. Play immediately
// when permitted. A tap or key can grant sound later without restarting the
// game or replaying events from the silent portion of the session.
export function startPlayback(engine, parent, canvas) {
  if (engine.ctx) return; // offline capture provides its own context
  engine.unlock();
  const ac = engine.unlocked;
  if (!ac) return;
  const ask = document.createElement('button');
  ask.id = 'sound-permission';
  ask.textContent = 'Tap for sound';
  ask.hidden = true;
  parent.append(ask);
  let away = false,
    lost = false,
    finished = false,
    pausing = false;
  const foreground = () => !finished && !away && !lost && !document.hidden;
  function suspend() {
    ask.hidden = true;
    if (pausing || ac.state !== 'running') return;
    pausing = true;
    // On WebKit the state can still say "running" when the next pageshow
    // arrives. Recheck intent once this pause has actually finished.
    ac.suspend().catch(() => {}).then(() => {
      pausing = false;
      if (foreground()) resume();
    });
  }
  const sync = () => {
    // A delayed resume can also finish after a page or GPU went away.
    if (!foreground()) return suspend();
    if (ac.state === 'running' && !engine.ctx) engine.start();
    ask.hidden = pausing || ac.state === 'running' || ac.state === 'closed';
  };
  function resume() {
    if (foreground() && ac.state !== 'running' && ac.state !== 'closed') ac.resume().catch(() => {});
    sync();
  }
  function hide() {
    away = true;
    suspend();
  }
  function show() {
    away = false;
    resume();
  }
  // The final fade is permanent. Once the roll starts the browser can
  // retire the live graph without offering a misleading sound prompt.
  engine.finishPlayback = () => {
    finished = true;
    suspend();
  };
  ac.addEventListener('statechange', sync);
  document.addEventListener('visibilitychange', () => (document.hidden ? hide() : show()));
  canvas?.addEventListener('webglcontextlost', () => {
    lost = true;
    suspend();
  });
  canvas?.addEventListener('webglcontextrestored', () => {
    lost = false;
    resume();
  });
  addEventListener('pageshow', show);
  addEventListener('pagehide', hide);
  for (const name of ['pointerdown', 'pointerup', 'keydown'])
    addEventListener(
      name,
      () => {
        if (ac.state !== 'running') resume();
      },
      true
    );
  ask.onclick = resume;
  resume();
}
