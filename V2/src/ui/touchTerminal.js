import { INV, RED, BOLD } from '../props/terminalShell.js';

// The terminal's camera was composed for a desktop monitor. On phones, read
// the same 64x24 character cells and attributes above the keys. The sheet,
// picture, history and cursor all still belong to the original shell.
export function touchTerminal(app) {
  const board = document.createElement('section');
  board.id = 'keypad';
  board.hidden = true;
  board.innerHTML = `
    <div class="keybar">
      <button aria-label="Toggle keyboard">Hide keys</button>
      <button aria-label="Scroll back">PgUp</button>
      <button aria-label="Scroll forward">PgDn</button>
    </div>
    <div class="readout"><pre role="log" aria-label="Survey terminal"></pre></div>
    <div class="keys"></div>`;
  app.append(board);
  const [toggle, pgUp, pgDn] = board.querySelectorAll('button');
  const keyboard = board.querySelector('.keys'),
    panel = board.querySelector('.readout');
  const screen = board.querySelector('pre');
  let term,
    drawn = -1,
    shift = false;
  const rows = [
    '1234567890',
    'qwertyuiop',
    'asdfghjkl',
    'zxcvbnm./-',
    ['Shift', 'Tab', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight', '_', ' ', 'Backspace', 'Enter'],
  ];
  const labels = {
    Shift: '⇧',
    ArrowLeft: '←',
    ArrowRight: '→',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ' ': 'Space',
    Backspace: '⌫',
  };
  const shifted = {
    1: '!',
    2: '@',
    3: '#',
    4: '$',
    5: '%',
    6: '^',
    7: '&',
    8: '*',
    9: '(',
    0: ')',
    '.': ',',
    '/': '?',
    '-': '+',
    _: '=',
  };
  const caps = [];
  function refresh() {
    for (const { b, key } of caps) {
      b.textContent = labels[key] || (shift && key.length === 1 ? shifted[key] || key.toUpperCase() : key);
      if (key === 'Shift') b.setAttribute('aria-pressed', String(shift));
    }
  }
  function hit(key) {
    if (!term?.active() || term.shell.busy) return;
    if (key === 'Shift') {
      shift = !shift;
      refresh();
      return;
    }
    const actual = shift && key.length === 1 ? shifted[key] || key.toUpperCase() : key;
    term.key({ key: actual, code: key === ' ' ? 'Space' : actual, shiftKey: shift });
    if (shift && key === 'Enter') {
      shift = false;
      refresh();
    }
    redraw();
  }
  for (const row of rows) {
    const line = document.createElement('div');
    for (const key of row) {
      const b = document.createElement('button');
      b.setAttribute('aria-label', key === ' ' ? 'Space' : key);
      b.onclick = () => hit(key);
      line.append(b);
      caps.push({ b, key });
    }
    keyboard.append(line);
  }
  refresh();
  toggle.onclick = () => {
    const folded = board.classList.toggle('folded');
    toggle.textContent = folded ? 'Show keys' : 'Hide keys';
    if (!folded) {
      drawn = -1;
      redraw();
    }
  };
  pgUp.onclick = () => hit('PageUp');
  pgDn.onclick = () => hit('PageDown');

  function redraw() {
    const shell = term.shell;
    if (shell.version === drawn || board.hidden || board.classList.contains('folded')) return;
    drawn = shell.version;
    const { rows, cursor, scroll } = shell.screen();
    const lines = document.createDocumentFragment();
    let focus;
    rows.forEach(({ t, a }, row) => {
      const line = document.createElement('div');
      const caret = cursor.show && cursor.row === row ? cursor.col : -1;
      const text = t.padEnd(Math.max(1, caret + 1));
      let start = 0;
      const style = (i) => (i === caret ? 32 : (a[i] ?? 0) & (RED | INV | BOLD));
      while (start < text.length) {
        const attr = style(start);
        let end = start + 1;
        while (end < text.length && style(end) === attr) end++;
        const ch = document.createElement('span');
        ch.textContent = text.slice(start, end);
        if (attr & INV) {
          ch.classList.add('reverse');
          if (row > 2) focus = line;
        }
        if (attr & RED) ch.classList.add('red');
        if (attr & BOLD) ch.classList.add('bold');
        if (attr === 32) {
          ch.classList.add('caret');
          focus = line;
        }
        line.append(ch);
        start = end;
      }
      lines.append(line);
    });
    screen.replaceChildren(lines);
    panel.scrollTop = focus
      ? Math.max(0, focus.offsetTop + focus.offsetHeight + 6 - panel.clientHeight)
      : scroll
        ? 0
        : panel.scrollHeight;
  }

  return {
    board,
    update(live) {
      if (live !== term) {
        term = live;
        board.hidden = !term;
        app.classList.toggle('typing', !!term);
        board.classList.remove('folded');
        toggle.textContent = 'Hide keys';
        shift = false;
        drawn = -1;
        refresh();
      }
      if (term) redraw();
    },
  };
}
