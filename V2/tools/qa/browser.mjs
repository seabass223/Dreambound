import { chromium, firefox, webkit } from 'playwright';
import { existsSync } from 'node:fs';

export async function openBrowser() {
  const headless = process.env.HEADED !== '1';
  const browser = await launch(headless);
  if (headless && process.platform === 'win32') {
    // Pointer lock in a headless browser can recenter the Windows desktop
    // cursor. Exercise the game's no-lock fallback in unattended tests.
    // Browser.newPage also creates its context through this method.
    const createContext = browser.newContext.bind(browser);
    browser.newContext = async (options) => {
      const context = await createContext(options);
      await context.addInitScript(() => {
        Object.defineProperty(Element.prototype, 'requestPointerLock', { value: undefined });
      });
      return context;
    };
  }
  return browser;
}

function launch(headless) {
  if (process.env.BROWSER === 'firefox')
    return firefox.launch({ headless, executablePath: process.env.FIREFOX || undefined });
  if (process.env.BROWSER === 'webkit')
    return webkit.launch({ headless, executablePath: process.env.WEBKIT || undefined });
  return chromium.launch({
    headless,
    executablePath: process.env.CHROMIUM || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    args: [
      '--disable-dev-shm-usage',
      '--enable-unsafe-swiftshader',
      ...(process.env.SOFTWARE_GPU ? ['--use-angle=swiftshader'] : []),
    ],
  });
}

export const phone = {
  viewport: { width: 740, height: 380 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',
};

// Surface the launcher's recovery screen immediately, including useful
// diagnostics if a pack failed integrity checks or WebGL could not start.
export async function waitForGame(page, offline = false) {
  const result = await page.waitForFunction(
    (offline) => {
      const fatal = document.querySelector('#veil.failed');
      if (fatal) return 'fatal';
      if (!offline) return !!window.preloadStats;
      const status = document.querySelector('#install')?.textContent || '';
      if (status.includes('Online only')) return 'online only';
      return status.includes('Offline ready');
    },
    offline,
    { timeout: Number(process.env.BOOT_TIMEOUT || 500000) }
  );
  const failed = await page.locator('#veil.failed').allTextContents();
  if (failed.length) throw new Error('Launcher failed. ' + failed[0].replace(/\s+/g, ' ').slice(-330));
  if ((await result.jsonValue()) === 'online only') throw new Error('The launcher could not install the offline game');
}

export async function beginGame(page, mobile, record, noWebAudio = false) {
  const supported = await page.evaluate(() => !!(window.AudioContext || window.webkitAudioContext));
  if (noWebAudio === supported)
    throw Error(supported ? 'Web Audio is available. Run the full sound checks.' : 'Browser has no Web Audio API');
  // Use a browser input gesture, since dispatching an element click from
  // JavaScript and tapping it can take different audio activation paths.
  // Keep the audio state checks independent of the render sampling.
  await page.evaluate(
    ({ record, trace }) => {
      const observe = (event) => {
        const ac = audio.ctx || audio.unlocked;
        if (
          !trace &&
          !['state', 'begin', 'closing line', 'visibilitychange', 'webglcontextlost', 'webglcontextrestored'].includes(
            event
          )
        )
          return;
        const now = Math.round(performance.now());
        console.log(
          'AUDIO ' +
            JSON.stringify({
              event,
              ms: now,
              state: ac?.state,
              seconds: ac?.currentTime,
              hidden: document.hidden,
              active: document.hasFocus(),
              prompt: !!document.querySelector('#sound-permission:not([hidden])'),
              lost: renderer.getContext().isContextLost(),
            })
        );
      };
      window.observeSound = observe;
      for (const name of ['visibilitychange', 'pagehide', 'pageshow', 'blur', 'focus'])
        window.addEventListener(name, () => observe(name), true);
      for (const name of ['webglcontextlost', 'webglcontextrestored'])
        renderer.domElement.addEventListener(name, () => observe(name));
      document.querySelector('.begin').addEventListener(
        'click',
        (event) => {
          window.trustedBegin = event.isTrusted;
          queueMicrotask(() => {
            (audio.ctx || audio.unlocked)?.addEventListener('statechange', () => observe('state'));
            observe('begin');
            if (record) capture.begin({ width: 0 });
          });
        },
        { once: true }
      );
    },
    { record, trace: process.env.SOUND_TRACE === '1' }
  );
  const start = page.locator('.begin');
  if (mobile) await start.tap({ timeout: 120000 });
  else await start.click({ timeout: 120000 });
  // Saving requires the live game loop. Software renderers can spend
  // several seconds on the first frame after Begin. Check the audio clock
  // independently of the next paint. Require a real input gesture in both modes.
  try {
    await page.waitForFunction(
      (silent) => window.trustedBegin && capture.input.started && (silent ? !audio.ctx : audio.ctx?.state === 'running'),
      noWebAudio,
      { polling: 50, timeout: Number(process.env.START_TIMEOUT || 90000) }
    );
  } catch (error) {
    await page.evaluate(() => window.observeSound?.('start timeout')).catch(() => {});
    throw error;
  }
}
