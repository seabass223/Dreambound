import { touchTerminal } from './touchTerminal.js';
import { gamepad } from './gamepad.js';
import { touch } from './launch.js';

// All touch actions use the same input state as the keyboard, including
// press/hold/release. A second pointer can aim while the first holds a wheel.
export function playSurface({ input, settings, ctx, active, playing }) {
  const app = document.querySelector('#app');
  const canvas = input.canvas;
  const hud = document.createElement('div');
  hud.id = 'touch';
  hud.hidden = true;
  hud.innerHTML = `
    <button id="pause" aria-label="Menu"><svg viewBox="0 0 32 32"><path d="M11 8v16m10-16v16" stroke-width="3"/></svg></button>
    <div id="stick"><i></i><svg viewBox="0 0 100 100" aria-hidden="true">
      <path d="M43 13 50 6 57 13 M15 45 10 50 15 55 M85 45 90 50 85 55 M45 85 50 90 55 85"/>
    </svg></div>
    <button id="use" aria-label="Interact"><svg viewBox="0 0 32 32"><path d="M16 2 27.5 16 16 30 4.5 16Z"/><path fill="currentColor" d="M16 8 18 14 23 16 18 18 16 24 14 18 9 16 14 14Z"/></svg></button>`;
  app.append(hud);
  const keypad = touchTerminal(app);
  const { board } = keypad;
  const stick = hud.querySelector('#stick'),
    knob = stick.firstChild,
    use = hud.querySelector('#use');
  const pointers = new Map();
  let enabled = touch,
    lock = null,
    pending = false,
    awake = false;

  const pad = gamepad({
    input,
    ctx,
    settings,
    board,
    playing,
    active,
    touching: () => pointers.size > 0,
    onDrop: () => {
      enabled = touch;
      clear();
    },
  });

  function wake(want) {
    if (awake === want) return;
    awake = want;
    if (!want) {
      const old = lock;
      lock = null;
      old?.release().catch(() => {});
      return;
    }
    if (!navigator.wakeLock || pending || lock) return;
    pending = true;
    navigator.wakeLock
      .request('screen')
      .then((token) => {
        if (!awake) {
          token.release().catch(() => {});
          return;
        }
        lock = token;
        token.addEventListener('release', () => {
          if (lock === token) lock = null;
        });
      })
      .catch(() => {})
      .finally(() => {
        pending = false;
      });
  }
  function release(id) {
    const p = pointers.get(id);
    if (!p) return;
    pointers.delete(id);
    if (p.el === stick) {
      input.stick = null;
      knob.style.transform = '';
      stick.classList.remove('down', 'running');
    }
    if (p.el === use) {
      input._release();
      use.classList.remove('down');
    }
  }
  function clear() {
    for (const id of pointers.keys()) release(id);
    input.dx = input.dy = 0;
  }
  function move(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    if (p.el === stick) {
      const x = (e.clientX - p.x) / p.r,
        y = (p.y - e.clientY) / p.r;
      const d = Math.hypot(x, y),
        s = Math.min(1, Math.max(0, (d - 0.12) * 1.5)) / Math.max(d, 0.001);
      // A little snap for straight ladder climbs and boulder pushes.
      input.stick = { x: Math.abs(x) < Math.abs(y) * 0.2 ? 0 : x * s, y: y * s, run: d > 0.93 };
      stick.classList.toggle('running', input.stick.run);
      knob.style.transform =
        'translate(' + (x * p.r) / Math.max(1, d) + 'px,' + (-y * p.r) / Math.max(1, d) + 'px)';
    } else {
      const k = 950 / Math.max(320, Math.min(app.clientHeight, app.clientWidth));
      input.dx += (e.clientX - p.x) * k;
      input.dy += (e.clientY - p.y) * k;
      p.x = e.clientX;
      p.y = e.clientY;
    }
  }
  for (const el of [canvas, stick, use]) {
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && (input.locked || el !== canvas)) return;
      if (!active() || !board.hidden) return;
      pad.leave();
      if (e.pointerType !== 'mouse') {
        e.preventDefault();
        enabled = true;
      }
      if ([...pointers.values()].some((p) => p.el === el)) return;
      const r = el.getBoundingClientRect();
      pointers.set(
        e.pointerId,
        el === stick
          ? { el, x: r.x + r.width / 2, y: r.y + r.height / 2, r: r.width * 0.42 }
          : { el, x: e.clientX, y: e.clientY }
      );
      el.setPointerCapture(e.pointerId);
      if (el === stick) {
        stick.classList.add('down');
        move(e);
      }
      if (el === use) {
        input._press();
        use.classList.add('down');
      }
    });
    el.addEventListener('pointermove', move);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      el.addEventListener(type, (e) => release(e.pointerId));
    for (const type of ['touchstart', 'touchmove', 'touchend'])
      el.addEventListener(type, cancel, { capture: true, passive: false });
  }
  function cancel(e) {
    if (e.cancelable) e.preventDefault();
  }
  for (const type of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick'])
    document.addEventListener(type, cancel, { passive: false });
  document.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey) cancel(e);
    },
    { passive: false }
  );
  document.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length > 1) cancel(e);
    },
    { passive: false }
  );
  hud.querySelector('#pause').onclick = () => {
    clear();
    settings.openPanel();
  };
  document.addEventListener('pointerlockchange', () => {
    if (input.locked) {
      enabled = false;
      clear();
    }
  });
  addEventListener('blur', clear);
  function sleep() {
    clear();
    wake(false);
  }
  addEventListener('pagehide', sleep);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) sleep();
  });

  const sync = () => {
    const live = active();
    wake(playing() && !document.hidden);
    const terminal = ctx.bunker?.terminal;
    const typing = !!(live && (enabled || input.padMode) && terminal?.active() && !terminal.shell.busy);
    keypad.update(typing && !terminal.picture ? terminal : null);
    const scope = ctx.fx.scope > 0.5;
    if (hud.classList.contains('at-scope') !== scope) hud.classList.toggle('at-scope', scope);
    const show = enabled && !input.padMode && live && !typing;
    if (hud.hidden === show) {
      hud.hidden = !show;
      if (!show) clear();
    }
  };
  sync.poll = pad.poll;
  sync.clear = clear;
  return sync;
}
