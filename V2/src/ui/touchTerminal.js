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
    compact = false,
    selection,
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

  // Preserve a player's scroll position until the selection moves out
  // of view. A rotation can change both axes without a new shell frame.
  function revealCell() {
    if (!selection?.isConnected || !panel.clientHeight) return;
    const head = screen.firstElementChild;
    const view = panel.getBoundingClientRect();
    const cell = selection.getBoundingClientRect();
    const top = head.getBoundingClientRect().bottom;
    if (head.contains(selection)) panel.scrollTop = 0;
    else if (cell.top < top) panel.scrollTop += Math.floor(cell.top - top);
    else if (cell.bottom > view.top + panel.clientHeight - 6)
      panel.scrollTop += Math.ceil(cell.bottom - view.top - panel.clientHeight + 6);
    if (cell.left < view.left + 8) panel.scrollLeft += Math.floor(cell.left - view.left - 8);
    else if (cell.right > view.left + panel.clientWidth - 8)
      panel.scrollLeft += Math.ceil(cell.right - view.left - panel.clientWidth + 8);
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(revealCell).observe(panel);

  function redraw() {
    const shell = term.shell;
    const sheet = shell.sheet && !document.body.classList.contains('using-pad');
    if ((shell.version === drawn && sheet === compact) || board.hidden || board.classList.contains('folded')) return;
    if (sheet !== compact) {
      compact = sheet;
      board.classList.toggle('sheet', sheet);
      panel.scrollTop = panel.scrollLeft = 0;
    }
    selection = null;
    drawn = shell.version;
    const { rows, cursor, scroll } = shell.screen();
    const lines = document.createDocumentFragment();
    // Keep the filename, formula and column headers above the rows.
    const head = sheet && document.createElement('div');
    if (head) {
      head.className = 'sheet-head';
      lines.append(head);
    }
    let focus;
    rows.forEach(({ t, a, cells }, row) => {
      const line = document.createElement('div');
      // Keep the filename and sheet name together when the columns pan.
      // The status row refers to the keys available on this panel.
      if (sheet && (row === 0 || row === rows.length - 1)) {
        const title = row === 0;
        const [left, right] = t.trim().split(/ {2,}/);
        line.className = title ? 'sheet-bar reverse' : 'sheet-bar';
        const label = document.createElement('span'), hint = document.createElement('span');
        label.textContent = left;
        if (a[0] & RED) label.className = 'red bold';
        hint.textContent = title ? right : 'Tap a cell';
        line.append(label, hint);
        (title ? head : lines).append(line);
        return;
      }
      const caret = cursor.show && cursor.row === row ? cursor.col : -1;
      const text = t.padEnd(Math.max(1, caret + 1));
      let start = 0;
      const style = (i) => (i === caret ? 32 : (a[i] ?? 0) & (RED | INV | BOLD));
      while (start < text.length) {
        const attr = style(start);
        const cell = sheet && cells?.find(c => c.start === start);
        let end = cell ? cell.end : start + 1;
        if (!cell) while (end < text.length && style(end) === attr && !cells?.some(c => c.start === end)) end++;
        const ch = document.createElement('span');
        ch.textContent = text.slice(start, end);
        if (cell) {
          ch.dataset.cell = 'ABCD'[cell.col] + (cell.row + 1);
          ch.onclick = () => {
            if (!term?.active() || term.shell !== shell) return;
            shell.selectCell(cell.row, cell.col);
            redraw();
          };
          if (attr & INV) selection = ch;
        }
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
      (head && row <= 4 ? head : lines).append(line);
    });
    screen.replaceChildren(lines);
    if (sheet) return revealCell();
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
        selection = null;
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
