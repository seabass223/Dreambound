// Playwright Chromium and WebKit touch emulation with the actual launch, input, shell,
// menu and touch modules. A canvas stand-in keeps these layout and lifecycle
// tests independent of the much heavier 3D integration run.
import assert from 'node:assert/strict';
import { openBrowser, phone } from './browser.mjs';
import { mkdir } from 'node:fs/promises';
const origin = process.env.GAME_URL || 'http://localhost:5173/';
const browser = await openBrowser();
const webkit = process.env.BROWSER === 'webkit';
const out = process.env.OUT;
if (out) await mkdir(out, { recursive: true });
const shots = async (p, k) => {
  if (out) await p.screenshot({ path: out + '/' + k + '.png', timeout: 90000 });
};
const fixture = `
import { Input } from '/src/core/input.js';
import { createSettings } from '/src/ui/settings.js';
import { createShell } from '/src/props/terminalShell.js';
import { playSurface } from '/src/ui/touch.js';
import { createLoadingVeil } from '/src/ui/loadingVeil.js';

const canvas=document.createElement('canvas');
document.querySelector('#app').append(canvas);
const input=new Input(canvas);
const fx={scope:0,setAA(){},grade:{shadows:{setRGB(){}},highs:{setRGB(){}},mids:{setRGB(){}}}};
const shell=createShell({});
const term={active:()=>window.typing,leave:()=>window.typing=false,shell,key:e=>shell.key(e)};
const ctx={fx,bunker:{terminal:term}};
const settings=createSettings({input,canvas,player:{},clock:{phase:.4,altDeg:15,update(){}},fx});
const veil=document.getElementById('veil');
const loader=createLoadingVeil(veil,performance.now(),null,input);
const playing=()=>input.started&&!settings.open;
const sync=playSurface({input,ctx,settings,playing,active:playing});
input.on('firstClick',()=>{veil.hidden=true;sync();});
window.nPress=0;
input.on('press',()=>window.nPress++);
loader.ready();
function frame(now){sync.poll(now,1/60);sync();requestAnimationFrame(frame);}
frame();
Object.assign(window,{settings,ctx,input,term,sync});
`;
const errors = [];
const make = async (opt = {}, profile = {}) => {
  const page = await browser.newPage({ ...phone, ...opt });
  page.setDefaultTimeout(60000);
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.warn(e.message);
  });
  await page.addInitScript((profile) => {
    if (profile.installed) Object.defineProperty(navigator, 'standalone', { value: true });
    if (profile.ipad) {
      Object.defineProperty(navigator, 'platform', { value: 'MacIntel' });
      Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
    }
    Object.defineProperty(document, 'fullscreenEnabled', { value: !profile.denied });
    if (!profile.native) {
      let el = null;
      Object.defineProperty(document, 'fullscreenElement', { get: () => el });
      HTMLElement.prototype.requestFullscreen = async function () {
        if (profile.denied) throw Error('Denied');
        el = this;
        document.dispatchEvent(new Event('fullscreenchange'));
      };
      document.exitFullscreen = async function () {
        el = null;
        document.dispatchEvent(new Event('fullscreenchange'));
      };
    }
    window.locks = 0;
    window.releases = 0;
    Object.defineProperty(navigator, 'wakeLock', {
      value: {
        request: async () => {
          window.locks++;
          if (window.delayLock) await new Promise((resolve) => (window.triggerLock = resolve));
          if (window.denyLock) throw Error('Denied');
          const token = new EventTarget();
          token.release = async () => {
            window.releases++;
            token.dispatchEvent(new Event('release'));
          };
          return token;
        },
      },
    });
  }, profile);
  await page.route('**/src/main.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: fixture }));
  await page.goto(origin, { timeout: 30000, waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.sync !== undefined);
  return page;
};
const bounds = async (p, selector) => {
  const { width, height } = p.viewportSize();
  const r = await p.locator(selector).boundingBox();
  assert.ok(
    r && r.x >= -1 && r.y >= -1 && r.x + r.width <= width + 1 && r.y + r.height <= height + 1,
    selector + ' offscreen ' + JSON.stringify(r)
  );
  return r;
};
const cover = async (p) => {
  const r = await bounds(p, '#app canvas');
  const { width, height } = p.viewportSize();
  assert.ok(Math.abs(r.width - width) < 1 && Math.abs(r.height - height) < 1);
  assert.equal(await p.evaluate(() => visualViewport.scale), 1);
};

try {
  for (const [label, options, profile, visible] of [
    [
      'iPad desktop',
      { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit Safari/605.1.15' },
      { ipad: true },
      true,
    ],
    ['Android', { userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/130 Mobile' }, {}, true],
    [
      'narrow desktop',
      {
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130',
        isMobile: false,
        viewport: { width: 375, height: 760 },
      },
      {},
      false,
    ],
    ['standalone', {}, { installed: true }, false],
  ]) {
    const p = await make(options, profile);
    assert.equal(await p.locator('#expand').isVisible(), visible, label);
    if (label === 'Android') {
      await p.tap('#expand');
      await p.waitForFunction(() => document.querySelector('#expand').textContent.includes('Exit Full Screen'));
      await p.tap('#expand');
      await p.waitForFunction(() => !document.querySelector('#expand').textContent.includes('Exit'));
    }
    await p.close();
  }
  console.log('PASS mobile eligibility, installed launch, full screen entry and exit events');
  const p = await make({ viewport: { width: 402, height: 812 } }, { denied: true });
  await p.addStyleTag({ content: ':root{--safe-t:62px;--safe-b:34px}' });
  await cover(p);
  await p.evaluate(
    () =>
      (document.querySelector('#install').innerHTML =
        '<span>Update 12.4 KB · Offline 96 MB</span><button>v2026-12-30</button><button>Install</button><button>Later</button>')
  );
  await shots(p, 'portrait-title');
  await p.tap('#expand');
  await p.getByText('Page Menu', { exact: false }).first().waitFor({ state: 'visible' });
  await p.setViewportSize({ width: 710, height: 325 });
  await p.addStyleTag({ content: ':root{--safe-t:10px;--safe-b:18px;--safe-l:42px;--safe-r:42px}' });
  await shots(p, 'short-guide');
  await p.getByText('Done', { exact: true }).tap();
  await cover(p);
  await shots(p, 'short-title');
  const nav = await bounds(p, '#veil nav');
  const status = await bounds(p, '#install');
  assert.ok(nav.y + nav.height <= status.y || nav.x + nav.width <= status.x, 'update controls overlap');
  await p.tap('#how');
  await p.getByText('Done', { exact: true }).tap();
  await p.setViewportSize({ width: 402, height: 812 });
  await p.addStyleTag({ content: ':root{--safe-t:62px;--safe-b:34px;--safe-l:18px;--safe-r:18px}' });
  await p.tap('.begin');
  await p.waitForFunction(() => locks === 1);
  await cover(p);
  await p.setViewportSize({ width: 402, height: 874 });
  await cover(p);
  const r = await bounds(p, '#stick'),
    a = await bounds(p, '#use');
  assert.ok(r.y + r.height < 874 - 34 && a.y + a.height < 874 - 34);
  assert.ok((await bounds(p, '#pause')).y >= 62);
  if (webkit) {
    // Playwright exposes simultaneous touch points only through CDP.
    for (let i = 0; i < 2; i++) {
      await p.tap('#stick');
      await p.tap('#use');
    }
    await p.waitForFunction(() => nPress === 2);
    assert.ok(await p.evaluate(() => !input.interactHeld && !input.axis().run && !input.axis().y));
  } else {
    const session = await p.context().newCDPSession(p);
    const points = async (t, ...touchPoints) =>
      session.send('Input.dispatchTouchEvent', { type: 'touch' + t, touchPoints });
    const thumb = { x: r.x + r.width / 2, y: r.y + r.height / 2, id: 1 };
    const action = { x: a.x + a.width / 2, y: a.y + a.height / 2, id: 2 };
    for (let i = 0; i < 2; i++) {
      await points('Start', thumb, action);
      await points('Move', { ...thumb, y: thumb.y - r.height * 0.48 }, action);
      assert.ok(await p.evaluate(() => input.interactHeld && input.axis().run && input.axis().y > 0.8));
      await points('End');
      assert.ok(await p.evaluate(() => !input.interactHeld && !input.axis().run && !input.axis().y));
      await p.touchscreen.tap(thumb.x, thumb.y);
      await p.touchscreen.tap(thumb.x + r.width * 0.48, thumb.y);
      await p.touchscreen.tap(thumb.x + r.width * 0.65, thumb.y);
    }
    assert.equal(await p.evaluate(() => nPress), 2);
    // The DevTools command may resolve while the compositor is still
    // delivering touch cancellation. Inspect the same task as each event.
    await p.evaluate(() => {
      window.cancelled = [];
      addEventListener('pointercancel', (e) =>
        cancelled.push({
          target: e.target.id,
          held: input.interactHeld,
          moving: !!input.stick,
        })
      );
    });
    await points('Start', thumb, action);
    await points('Move', { ...thumb, x: thumb.x + 75 }, { ...action, x: action.x - 75 });
    await points('Cancel');
    await p.waitForFunction(() => cancelled.length >= 2);
    const cancelled = await p.evaluate(() => cancelled);
    assert.deepEqual(cancelled.map((e) => e.target).sort(), ['stick', 'use']);
    assert.ok(cancelled.every((e) => (e.target === 'use' ? !e.held : !e.moving)));
  }
  await cover(p);
  console.log(
    'PASS 402×812 to 402×874, short landscape, help, safe insets and repeated actions',
    webkit ? '(WebKit)' : 'plus pinch, two fingers and cancellation'
  );
  await p.tap('#pause');
  await p.waitForFunction(() => releases === 1);
  await shots(p, 'portrait-pause');
  await p.setViewportSize({ width: 708, height: 320 });
  await p.addStyleTag({ content: ':root{--safe-t:8px;--safe-b:20px;--safe-l:42px;--safe-r:42px}' });
  await bounds(p, '#settings>.ui-card');
  await p.getByText('Graphics', { exact: true }).tap();
  await p.waitForFunction(() => document.querySelector('.ui-nav').dataset.depth === '1');
  await p
    .locator('.ui-nav-page')
    .last()
    .evaluate((el) => (el.scrollTop = el.scrollHeight));
  await shots(p, 'short-settings');
  await p.evaluate(() => (window.delayLock = true));
  await p.getByText('Resume', { exact: true }).tap();
  await p.waitForFunction(() => locks === 2);
  await p.evaluate(() => {
    settings.openPanel();
    sync();
    triggerLock();
  });
  await p.waitForFunction(() => releases === 2);
  await p.evaluate(() => {
    window.delayLock = false;
    window.denyLock = true;
    settings.close();
    sync();
  });
  await p.waitForFunction(() => locks === 3);
  await p.evaluate(() => {
    window.denyLock = false;
    settings.openPanel();
    sync();
    settings.close();
    sync();
  });
  await p.waitForFunction(() => locks === 4);
  await p.evaluate(() => {
    window.typing = true;
    sync();
  });
  for (const key of ['l', 's', 'Enter']) await p.tap('#keypad [aria-label="' + key + '"]');
  await p.waitForFunction(() => document.querySelector('.readout').textContent.includes('notes.txt'));
  await shots(p, 'short-shell');
  await p.tap('[aria-label="Toggle keyboard"]');
  await p.locator('#keypad .keys').waitFor({ state: 'hidden' });
  await p.tap('[aria-label="Toggle keyboard"]');
  await p.setViewportSize({ width: 402, height: 874 });
  await bounds(p, '#keypad .keys');
  await shots(p, 'portrait-shell');
  await cover(p);
  const padPage = await make();
  await padPage.evaluate(() => {
    const pad = {
      connected: true,
      mapping: 'standard',
      index: 2,
      axes: [0.05, 0.03, 0, 0],
      buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
    };
    window.pads = [null, null, pad, null];
    Object.defineProperty(navigator, 'getGamepads', { value: () => pads });
    const widget = document.querySelector('#install');
    widget.innerHTML = '<button>v1</button><button>Install</button><button>Later</button>';
    widget.lastChild.onclick = () => {
      window.defer = true;
    };
    window.push = (b, axes = [0, 0, 0, 0]) => {
      pad.axes = axes;
      pad.buttons.forEach((v, i) => (v.pressed = b.includes(i)));
      sync.poll(performance.now(), 0.016);
      sync();
    };
    window.pressPad = (b) => {
      push([b]);
      push([]);
    };
    push([], pad.axes);
  });
  const simulate = (...buttons) => padPage.evaluate((buttons) => buttons.forEach(pressPad), buttons);
  assert.equal(await padPage.evaluate(() => !!input.padMode), false);
  await simulate(12, 0);
  assert.equal(await padPage.evaluate(() => window.defer), true);
  await simulate(13, 0); // begin
  assert.ok(
    await padPage.evaluate(
      () => input.started && input.padMode && document.querySelector('#touch').hidden && locks === 1
    )
  );
  await padPage.evaluate(() => {
    push([4, 7], [0, -1, 1, 0.05]);
    push([4, 7], [0, -1, 1, 0.05]);
  });
  assert.ok(
    await padPage.evaluate(
      () => input.interactHeld && nPress === 1 && input.axis().y === 1 && input.axis().run && input.dx > 0
    )
  );
  await padPage.evaluate(() => push([]));
  await simulate(9, 0, 13, 1); // menu, graphics, quality control, back
  assert.equal(await padPage.evaluate(() => settings.open && document.querySelector('.ui-nav').dataset.depth), '0');
  await shots(padPage, 'pad-settings');
  await padPage.getByText('Resume', { exact: true }).tap();
  assert.ok(await padPage.evaluate(() => input.padMode && document.querySelector('#touch').hidden));
  await padPage.evaluate(() => {
    window.typing = true;
    sync();
    push([]);
  });
  await simulate(13, 13, 13, 0, 2, 3); // insert, backspace and enter
  assert.equal(await padPage.evaluate(() => document.activeElement.getAttribute('aria-label')), 'a');
  await shots(padPage, 'pad-terminal');
  await simulate(1);
  await padPage.evaluate(() => {
    push([0], [0.7, 0.4, 0, 0]);
    pads[2] = null;
  });
  await padPage.waitForFunction(() => settings.open && !input.padMode);
  assert.ok(await padPage.evaluate(() => !input.interactHeld && !input.axis().x && !input.axis().y));
  await padPage.getByText('Resume', { exact: true }).tap();
  await padPage.waitForFunction(() => !document.querySelector('#touch').hidden);
  await padPage.evaluate(() => {
    pads[2] = { connected: true, mapping: 'standard', index: 2, axes: [0, 0, 0, 0], buttons: [{ pressed: false }] };
    sync.poll(performance.now(), 0.016);
    pads[2].axes = [1, 0, 0, 0];
  });
  await padPage.waitForFunction(() => input.padMode && document.querySelector('#touch').hidden);
  await padPage.tap('#app canvas');
  await padPage.waitForFunction(() => !input.padMode && !document.querySelector('#touch').hidden);
  await padPage.close();
  console.log(
    'PASS standard pad, empty slots, Later, controller start, held use, analog movement, menu, terminal, disconnect pause and touch handoff'
  );
  assert.deepEqual(errors, []);
  console.log('PASS wake lock denial and late release, pause, settings, terminal command and keyboard toggle');
} finally {
  await browser.close();
}
