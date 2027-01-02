// Isolate the real terminal shell and touch UI for viewport changes.
// The expedition separately types the command in the packed game.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { openBrowser, phone } from './browser.mjs';

const browser = await openBrowser();
try {
  const page = await browser.newPage(phone);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(8000);
  const files = [
    'src/ui/threshold.css', 'src/ui/touchTerminal.js', 'src/ui/terminalKeys.js',
    'src/props/terminalShell.js', 'src/core/rng.js', 'fonts/interface.woff2', 'fonts/title.woff2',
  ];
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname.slice(1);
    if (!path) return route.fulfill({
      contentType: 'text/html',
      body: `<!DOCTYPE html><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
        <link rel="stylesheet" href="/src/ui/threshold.css"><div id="app"></div>`,
    });
    if (!files.includes(path)) return route.abort();
    return route.fulfill({ path: path.startsWith('fonts/') ? 'public/' + path : path });
  });
  await page.goto('http://127.0.0.1/');
  await page.evaluate(async () => {
    const { createShell } = await import('/src/props/terminalShell.js');
    const { mulberry32 } = await import('/src/core/rng.js');
    const { touchTerminal } = await import('/src/ui/touchTerminal.js');
    const { installTerminalKeys } = await import('/src/ui/terminalKeys.js');
    const shell = createShell({ random: mulberry32(73), now: () => Date.UTC(2026, 5, 25, 12) });
    const keypad = touchTerminal(document.querySelector('#app'));
    const terminal = { shell, key: shell.key, leave: shell.closeSheet, active: () => true };
    installTerminalKeys({ ctx: { bunker: { terminal } } });
    function update() {
      keypad.update(terminal);
      requestAnimationFrame(update);
    }
    update();
    window.shell = shell;
    await document.fonts.ready;
  });

  const key = label => page.locator('#keypad button[aria-label="' + label + '"]');
  const cell = address => page.locator('[data-cell="' + address + '"]');
  const snap = async name => {
    if (!process.env.OUT) return;
    await mkdir(process.env.OUT, { recursive: true });
    await page.screenshot({ path: process.env.OUT + '/' + name + '.png' });
  };
  async function check(address, minRows) {
    await page.waitForFunction(address => {
      const el = document.querySelector('.reverse[data-cell="' + address + '"]');
      if (!el || !shell.screen().rows[1].t.trim().startsWith(address + ' ')) return false;
      const rect = el.getBoundingClientRect();
      const panel = document.querySelector('#keypad .readout').getBoundingClientRect();
      const heading = document.querySelector('.sheet-head').getBoundingClientRect();
      const labels = [...document.querySelectorAll('.sheet-head > :nth-child(-n+2) span')];
      const visible = labels.every((node) => {
        const r = node.getBoundingClientRect();
        return r.left >= panel.left && r.right <= panel.right && r.top >= panel.top;
      });
      return visible && labels.length >= 4 && rect.left >= panel.left && rect.right <= panel.right &&
        rect.top >= heading.bottom - 1 && rect.bottom <= panel.bottom &&
        document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2) === el;
    }, address);
    if (!minRows) return;
    const layout = await page.evaluate(() => {
      const box = el => el.getBoundingClientRect();
      const top = box(document.querySelector('.sheet-head')).bottom;
      const bottom = box(document.querySelector('#keypad .readout')).bottom;
      const count = [...document.querySelectorAll('[data-cell^="B"]')].map(box)
        .filter(r => r.top >= top - 1 && r.bottom <= bottom).length;
      const keys = [...document.querySelectorAll('#keypad .keys button')].map(box).filter(r => r.width);
      const actions = [...document.querySelectorAll('#keypad .keybar button,.term-exit.on')].map(box);
      const clear = actions.every((r, i) =>
        r.left >= 0 && r.right <= innerWidth && r.width >= 36 && r.height >= 36 &&
        (!i || r.left > actions[i - 1].right));
      return { count, keys: keys.map(r => [r.width, r.height]), clear: actions.length === 4 && clear };
    });
    console.log(address, layout);
    assert.equal(layout.keys.length, 4);
    assert.ok(layout.keys.every(([w, h]) => w >= 44 && h >= 44));
    assert.ok(layout.clear, 'The page controls and exit must stay separate');
    assert.ok(layout.count >= minRows);
  }

  await page.keyboard.type('./Employees.xlsx');
  await page.keyboard.press('Enter');
  await page.locator('#keypad.sheet').waitFor();
  await key('ArrowDown').tap();
  await key('ArrowRight').tap();
  await check('B2', 7);
  await snap('first');
  await cell('D4').tap();
  await check('D4');
  await key('Scroll forward').tap();
  await check('D19');
  await snap('last');
  await key('Toggle keyboard').tap();
  assert.equal(await key('ArrowUp').isVisible(), false);
  await key('Toggle keyboard').tap();
  await check('D19');
  await page.setViewportSize({ width: 360, height: 760 });
  await check('D19', 16);
  await snap('portrait');
  await page.setViewportSize({ width: 320, height: 568 });
  await check('D19', 12);
  if (browser.browserType().name() === 'chromium') {
    // Drag the columns without selecting a new cell. Touch emulation
    // exercises the browser's handling of touch-action and the sticky bar.
    const cdp = await page.context().newCDPSession(page);
    const pan = (type, x) => cdp.send('Input.dispatchTouchEvent', {
      type: 'touch' + type, touchPoints: x ? [{ id: 1, x, y: 270 }] : [],
    });
    const scroll = () => page.locator('#keypad .readout').evaluate(el => el.scrollLeft);
    const before = await scroll();
    assert.ok(before > 100);
    await pan('Start', 60);
    for (let x = 80; x <= 260; x += 20) await pan('Move', x);
    await pan('End');
    await page.waitForFunction(before => document.querySelector('#keypad .readout').scrollLeft < before - 80, before);
    assert.ok(await page.evaluate(() => shell.screen().rows[1].t.trim().startsWith('D19 ')));
    await cdp.detach();
  }
  await page.keyboard.press('Home');
  await check('A19');
  await snap('narrow');
  await page.setViewportSize({ width: 568, height: 320 });
  await check('A19');
  await key('Scroll back').tap();
  await cell('C2').tap();
  await check('C2', 6);
  await page.keyboard.press('a');
  assert.match(await page.evaluate(() => shell.screen().rows.at(-1).t), /READ-ONLY/);
  await page.keyboard.press('Shift+Tab');
  await check('B2');
  await page.evaluate(() => document.body.classList.add('using-pad'));
  await key('q').waitFor();
  await page.evaluate(() => document.body.classList.remove('using-pad'));
  await check('B2');
  await page.locator('.term-exit.on').tap();
  await key('q').tap();
  assert.deepEqual(await page.evaluate(() => [shell.sheet, shell.input]), [false, 'q']);
  assert.deepEqual(errors, []);
  console.log('PASS workbook selection, last row, rotation, handoff and typing after Close');
} finally {
  await browser.close();
}
