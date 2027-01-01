// Use the browser's standard mapping only. A controller becomes the active
// device on deliberate input. A resting stick never hides the touch overlay.
const FOCUSABLE = 'button, input, select, textarea, summary, [tabindex="0"]';
const visible = (el) => !el.disabled && !el.closest('[hidden], [inert]') && el.getClientRects().length;
const focus = (el) => {
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
};
function key(el, code) {
  for (const type of ['keydown', 'keyup'])
    el.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
}

function moveFocus(scope, dx, dy) {
  const items = [...scope.querySelectorAll(FOCUSABLE)].filter(visible);
  if (!items.length) return;
  const current = document.activeElement;
  const i = items.indexOf(current);
  if (i < 0) return focus(items[0]);
  if (dx && current.matches('input[type=range]')) {
    dx > 0 ? current.stepUp() : current.stepDown();
    current.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  if (dx && current.matches('select')) {
    current.selectedIndex = Math.min(current.options.length - 1, Math.max(0, current.selectedIndex + dx));
    current.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  if (dx && current.matches('[role=slider]')) return key(current, dx > 0 ? 'ArrowRight' : 'ArrowLeft');
  if (dy && scope.id === 'keypad') {
    // Rows have unequal lengths. Land on the visually nearest column.
    const rows = [...new Set(items.map((b) => b.parentElement))];
    const row = rows[(rows.indexOf(current.parentElement) + dy + rows.length) % rows.length];
    const x = (b) => b.offsetLeft + b.offsetWidth / 2;
    const dist = (b) => Math.abs(x(b) - x(current));
    return focus([...row.children].filter(visible).sort((a, b) => dist(a) - dist(b))[0]);
  }
  focus(items[(i + dx + dy + items.length) % items.length]);
}

function stick(pad, a, b, curve) {
  const x = pad.axes[a] || 0,
    y = pad.axes[b] || 0;
  const r = Math.hypot(x, y);
  if (r < 0.16) return null;
  const k = Math.pow(Math.min(1, (r - 0.16) / 0.82), curve) / r;
  return { x: x * k, y: y * k };
}

export function gamepad({ input, ctx, settings, active, playing, board, touching, onDrop }) {
  const title = document.getElementById('veil');
  const guide = document.getElementById('guide');
  const menu = document.getElementById('settings');
  const dialogs = document.getElementsByClassName('ui-dialog');
  let index = -1,
    previous = 0,
    held = false,
    waiting = false;
  let lastDir = 0,
    until = 0,
    blocked = false;
  const release = () => {
    if (held) input._release();
    held = false;
    input.pad = null;
  };
  const leave = () => {
    release();
    index = -1;
    previous = lastDir = 0;
    waiting = true;
    input.padMode = false;
    document.body.classList.remove('using-pad');
  };
  const dropped = () => {
    leave();
    if (playing()) settings.openPanel();
    onDrop();
  };
  addEventListener('gamepaddisconnected', (e) => {
    if (e.gamepad.index === index) dropped();
  });
  addEventListener('blur', () => {
    blocked = waiting = true;
    release();
  });
  addEventListener('focus', () => {
    blocked = false;
  });
  document.addEventListener('visibilitychange', () => {
    blocked = document.hidden;
    if (blocked) {
      waiting = true;
      release();
    }
  });
  const usable = (p) => p?.connected && p.mapping === 'standard';
  function poll(now, dt) {
    if (blocked || !navigator.getGamepads || document.hidden || touching()) return;
    let pads;
    try {
      pads = navigator.getGamepads();
    } catch {
      return;
    } // embedding policy
    if (index >= 0 && !usable(pads[index])) return dropped();
    let pad = pads[index],
      bits = 0;
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (!usable(p) || (pad && p !== pad)) continue;
      let b = 0;
      for (let j = 0; j < Math.min(16, p.buttons.length); j++) if (p.buttons[j].pressed) b |= 1 << j;
      if (pad || b || p.axes.some((v) => Math.abs(v) > 0.42)) {
        pad = p;
        bits = b;
        break;
      }
    }
    if (!pad) {
      waiting = false;
      return;
    }
    const left = stick(pad, 0, 1, 1),
      right = stick(pad, 2, 3, 1.8);
    if (waiting) {
      if (!bits && !left && !right) waiting = false;
      return;
    }
    if (index < 0) {
      index = pad.index;
      input.padMode = true;
      document.body.classList.add('using-pad');
      if (document.pointerLockElement) document.exitPointerLock();
    }
    const edge = bits & ~previous;
    previous = bits;
    const ok = edge & 1,
      cancel = edge & 2,
      start = edge & (1 << 9);
    const modal = dialogs[dialogs.length - 1];
    const scope = guide.open ? guide : modal || (!input.started ? title : settings.open ? menu : null);
    if (scope || !active() || !board.hidden || ctx.bunker?.terminal?.active()) {
      release();
      if (cancel && guide.open) {
        guide.close();
        return;
      }
      if (cancel && (settings.open || modal)) return key(window, 'Escape');
      if (start && settings.open && !modal) return settings.close();
      if (!scope && start && playing()) return settings.openPanel();
      if (!scope && !active()) return;
      if (!scope) {
        const term = ctx.bunker?.terminal;
        if (cancel || (ok && term?.picture)) return term?.leave();
        if (board.hidden) return;
        if (edge & 4) return board.querySelector('[aria-label=Backspace]').click();
        if (edge & 8) return board.querySelector('[aria-label=Enter]').click();
      }
      const root = scope || board;
      const current = document.activeElement;
      if (!root.contains(current) || current === root || !visible(current))
        focus([...root.querySelectorAll(FOCUSABLE)].find(visible));
      let dir = bits & 0xf000;
      if (!dir && left) {
        const { x, y } = left;
        if (Math.abs(y) > 0.45 && Math.abs(y) >= Math.abs(x)) dir = y < 0 ? 4096 : 8192;
        else if (Math.abs(x) > 0.45) dir = x < 0 ? 16384 : 32768;
      }
      if (dir && (dir !== lastDir || now >= until)) {
        const dy = dir & 4096 ? -1 : dir & 8192 ? 1 : 0;
        moveFocus(root, dy ? 0 : dir & 16384 ? -1 : 1, dy);
        until = now + (dir !== lastDir ? 350 : 115);
      }
      lastDir = dir;
      if (right && Math.abs(right.y) > 0.1) {
        const el =
          root === board
            ? board.querySelector('.readout')
            : root === guide
              ? guide
              : root.querySelector('.ui-nav-page:not([inert])') || root;
        el.scrollTop += right.y * dt * 600;
      }
      if (ok && root.contains(document.activeElement)) document.activeElement.click();
      return;
    }
    lastDir = 0;
    if (start) {
      release();
      settings.openPanel();
      return;
    }
    if (cancel && ctx.fx.scope > 0.5) {
      release();
      ctx.exitScope?.();
      return;
    }
    input.pad = left ? { x: left.x, y: -left.y, run: !!(bits & 0x430) } : null;
    if (right) {
      input.dx += right.x * dt * 1420;
      input.dy += right.y * dt * 1060;
    }
    const use = bits & 0x81; // A / right trigger
    if (!held && edge & 0x81) {
      held = true;
      input._press();
    }
    if (held && !use) {
      input._release();
      held = false;
    }
  }
  return { poll, leave };
}
