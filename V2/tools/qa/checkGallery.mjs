// Verify the standalone, unpacked comparison without an HTTP server.
import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile, mkdir } from 'node:fs/promises';
import { openBrowser } from './browser.mjs';

const path = resolve(process.argv[2] || 'tools/qa/out/gallery');
const shots = JSON.parse(await readFile(join(path, 'cameras.json'), 'utf8'));
const earlier = shots[0].earlierBuild;
// Managed Chromium can prohibit all file: URLs. For that environment
// expose only the gallery files through an offline Playwright fixture.
const fixture = process.env.GALLERY_FIXTURE === '1';
const local = 'http://127.0.0.1:43210/comparison/';
const allow = new Set([
  'index.html',
  'fonts/title.woff2',
  'fonts/interface.woff2',
  ...shots.flatMap((s) => [s.original, s.remaster]),
]);
const browser = await openBrowser();
const errors = [];
try {
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
    [740, 380],
    [320, 568],
  ]) {
    const touch = width < 900;
    const page = await browser.newPage({
      viewport: { width, height },
      isMobile: touch,
      hasTouch: touch,
      offline: true,
    });
    page.setDefaultTimeout(120000);
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('request', (req) => {
      if (!req.url().startsWith(fixture ? local : pathToFileURL(path).href + '/')) errors.push(req.url());
    });
    if (fixture) {
      await page.route('**/*', (route) => {
        const url = route.request().url();
        const key = url.slice(local.length);
        if (!url.startsWith(local) || !allow.has(key) || key.includes('..')) {
          errors.push(url);
          return route.abort();
        }
        return route.fulfill({ path: join(path, key) });
      });
    }
    await page.goto(fixture ? local + 'index.html' : pathToFileURL(join(path, 'index.html')).href);
    const stage = page.locator('#stage');
    const loaded = async () => {
      await page.locator('#stage[aria-busy="false"]').waitFor();
      const status = await page.evaluate(async () => {
        await document.fonts.ready;
        const box = document.querySelector('#stage').getBoundingClientRect();
        return {
          fonts: [...document.fonts].every((face) => face.status !== 'error'),
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          ratio: Math.abs(box.width / box.height - 16 / 9),
          aligned: [...document.querySelectorAll('#stage img')].every((el) => {
            const bounds = el.getBoundingClientRect();
            return (
              el.complete &&
              el.naturalWidth > 0 &&
              Math.abs(box.x - bounds.x) < 1 &&
              Math.abs(box.y - bounds.y) < 1 &&
              Math.abs(box.width - bounds.width) < 1 &&
              Math.abs(box.height - bounds.height) < 1
            );
          }),
          file: document.querySelector('#newFrame').getAttribute('src'),
          right: document.querySelector('#location').getBoundingClientRect().right,
        };
      });
      assert.ok(
        status.fonts && status.overflow <= 1 && status.ratio < 0.01 && status.aligned && status.right <= width,
        JSON.stringify(status)
      );
      return status.file;
    };
    assert.equal(await loaded(), shots[0].remaster);
    if (earlier) {
      const details = await page.locator('#technical').textContent();
      assert.ok(details.includes(earlier) && details.includes(shots[0].remasterBuild));
      assert.equal(await page.locator('#hint').textContent(), shots[0].note);
    }
    if (process.env.OUT) {
      await mkdir(process.env.OUT, { recursive: true });
      await page.screenshot({ path: join(process.env.OUT, 'gallery-' + width + '.png'), animations: 'disabled' });
    }
    const slider = page.locator('#wipe');
    const press = (locator) => (touch ? locator.tap() : locator.click());
    const choose = (name) => press(page.getByRole('button', { name, exact: true }));
    for (const [mode, expected] of [
      [earlier ? 'V2 after' : 'Remaster', '0'],
      [earlier ? 'V2 before' : 'Original', '100'],
      ['Compare', '50'],
    ]) {
      await choose(mode);
      assert.equal(await slider.inputValue(), expected);
    }
    const rect = await stage.boundingBox();
    const target = { x: rect.x + rect.width * 0.81, y: rect.y + rect.height * 0.42 };
    if (touch) await page.touchscreen.tap(target.x, target.y);
    else {
      await page.mouse.move(rect.x + rect.width * 0.5, target.y);
      await page.mouse.down();
      await page.mouse.move(target.x, target.y, { steps: 6 });
      await page.mouse.up();
    }
    assert.ok(Math.abs(Number(await slider.inputValue()) - 81) <= 4, 'Divider should follow navigation');
    await choose('Previous location');
    assert.equal(await loaded(), shots.at(-1).remaster);
    await choose('Next location');
    assert.equal(await loaded(), shots[0].remaster);
    await page.locator('#location').selectOption(shots[1].id);
    assert.equal(await loaded(), shots[1].remaster);
    if (!touch) {
      await slider.focus();
      await page.keyboard.press('Home');
      assert.equal(await slider.inputValue(), '0');
      await page.keyboard.press('End');
      assert.equal(await slider.inputValue(), '100');
      await page.keyboard.press('PageUp');
      assert.equal(await loaded(), shots[0].remaster);
      for (const shot of shots) {
        await choose(shot.name);
        assert.equal(await loaded(), shot.remaster);
      }
    }
    await page.close();
    console.log('PASS gallery', width, height, fixture ? 'offline fixture' : 'file', 'aligned, split and single views, location controls');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
