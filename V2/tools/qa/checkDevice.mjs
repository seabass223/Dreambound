// Point DEVICE_URL at Device/ alongside Dreambound/ from the game archive.
// The default tests the UI and statistics with a synthetic frame clock.
// REAL=1 runs the packed game and records its actual callback intervals.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { openBrowser, phone } from './browser.mjs';
import { rateText, readings, softwareDetected } from './device/readings.js';

const base = new URL(process.env.DEVICE_URL || 'http://127.0.0.1:4182/Device/');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname));
const real = process.env.REAL === '1';
const out = process.env.OUT || 'tools/qa/out/device';
const timeout = +process.env.BOOT_TIMEOUT || 1200000;
await mkdir(out, { recursive: true });
const intervals = Array(19).fill(10).concat(50);
const test = readings(
  intervals.map((intervalMs) => ({ intervalMs, calls: 42, triangles: 100, width: 400, height: 250 }))
);
assert.equal(test.p95Ms, 10);
assert.equal(test.p99Ms, 50);
assert.equal(test.fps, 83.33);
assert.equal(test.over20_8ms, 1);
assert.equal(rateText(0.028), '0.03');
assert.equal(rateText(0.003), '<0.01');
assert.equal(rateText(60), '60.0');
assert.equal(softwareDetected({ getExtension: () => null, getParameter: () => 'WebKit WebGL' }), false);
assert.ok(softwareDetected({ getExtension: () => null, getParameter: () => 'llvmpipe, or similar' }));
assert.throws(() => readings([]));
assert.throws(() => readings([{ intervalMs: 0 }]));

let slow = false;
const mock = () => `<!doctype html><div id="veil"></div><script>
  const idle = () => {};
  window.preloadStats = {readyAt: 230, release: '1700000000123'};
  window.ctx = {settings: {open:false}, lod: {field: 1}};
  window.capture = {begin: idle, end: idle};
  window.clock = {};
  window.player = {feet:{set:idle}, updateCamera:idle, place:idle};
  window.camera = {updateMatrixWorld:idle};
  const gl={isContextLost:()=>false,getExtension:()=>({UNMASKED_RENDERER_WEBGL:5}),
    getParameter:key=>key===5?'${slow ? 'ANGLE SwiftShader' : 'Test adapter'}':null};
  window.renderer = {getContext:()=>gl,domElement:{width:960,height:540},info:{render:{calls:50, triangles:27000}}};
  window.fx = {aa:'test', temporal:{reset:idle}};
  window.lighting = {sun:{shadow:{}}};
  window.lookAtPt = idle;
  let t=0, n=0;
  window.requestAnimationFrame=fn=>setTimeout(()=>{
    if(!player.update) return;
    player.update();
    t+=${slow ? '50000' : '(++n%5===0?180:80)'};
    renderer.domElement.width=n%2===0?960:720;
    fn(t);
  },2);
</script>`;

const browser = await openBrowser();
const mobile = real && process.env.MOBILE === '1';
const size = mobile ? phone.viewport : { width: 704, height: 396 };
const viewport = real
  ? { width: +(process.env.WIDTH || size.width), height: +(process.env.HEIGHT || size.height) }
  : { width: 1280, height: 720 };
const page = await browser.newPage(mobile ? { ...phone, viewport } : { viewport });
page.setDefaultTimeout(120000);
const problems = [];
page.on('pageerror', (e) => problems.push(e.message));
page.on('console', (e) => {
  if (e.text().startsWith('[preload]')) console.log(e.text());
  if (/Shader Error|GL_INVALID|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(e.text()))
    problems.push(e.text().slice(0, 220));
});
const external = [];
page.on('request', (request) => {
  if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== base.origin) external.push(request.url());
});
async function screenshot(name) {
  const fit = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(fit <= 1, 'Page extends ' + fit + 'px beyond the viewport');
  await page.screenshot({ path: out + '/' + name + '.png', fullPage: true });
}
try {
  if (!real)
    await page.route('**/Dreambound/?dev*', (route) => route.fulfill({ contentType: 'text/html', body: mock() }));
  await page.goto(base.href);
  await page.evaluate(() => localStorage.setItem('dreambound.save.v1', 'unchanged'));
  await page.locator('#run:enabled').waitFor();
  if (!real) {
    await screenshot('intro');
    await page.click('#run');
    await page.click('#stop');
    await page.locator('#warning').waitFor();
    assert.match(await page.locator('#warning').textContent(), /Stopped/);
    await page.click('#run');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#warning').waitFor();
    assert.match(await page.locator('#warning').textContent(), /rotated/);
  }
  await measure('readings');
  if (real && process.env.WARM === '1') await measure('warm');
  assert.deepEqual(external, []);
  assert.deepEqual(problems, []);
  console.log(
    'PASS six views, readings, no external requests, no save writes and clean shutdown',
    real ? 'in the packed game' : 'with a simulated clock'
  );
} finally {
  await browser.close();
}

async function measure(name) {
  await page.click('#run');
  await page.waitForFunction(
    () => !document.getElementById('track').hidden || !document.getElementById('warning').hidden
  );
  await page.locator('#menu').waitFor({ timeout });
  assert.equal(await page.locator('#warning').textContent(), '');
  assert.equal(await page.locator('tbody tr').count(), 6);
  assert.equal(await page.evaluate(() => localStorage.getItem('dreambound.save.v1')), 'unchanged');
  assert.equal(await page.locator('iframe').count(), 0);
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#save').click()]);
  const path = out + '/' + name + '.json';
  await file.saveAs(path);
  const data = JSON.parse(await readFile(path));
  const expectedRelease = real ? process.env.EXPECTED_RELEASE : '1700000000123';
  if (expectedRelease) assert.equal(data.release, expectedRelease);
  if (data.release) {
    assert.ok((await page.locator('#summary').textContent()).endsWith('Build ' + data.release + '.'));
    assert.equal(file.suggestedFilename(), 'Dreambound-device-' + data.release + '.json');
  }
  assert.equal(data.views.length, 6);
  assert.equal(await page.locator('#software').isVisible(), data.softwareDetected);
  if (!real) assert.equal(data.softwareDetected, false);
  for (const view of data.views) {
    const expected = readings(view.samples);
    for (const key of Object.keys(expected)) assert.deepEqual(view[key], expected[key]);
    assert.ok(view.meanTriangles > 1000 && view.meanDraws > 5 && view.intervals >= 3);
    if (!real) {
      assert.ok(view.fps >= 9.7 && view.fps <= 10.3 && view.p95Ms === 180);
      assert.deepEqual(view.minBuffer, [720, 540]);
      assert.deepEqual(view.maxBuffer, [960, 540]);
    }
  }
  assert.deepEqual(data.overall, readings(data.views.flatMap((view) => view.samples)));
  if (real) {
    console.log(name, browser.version(), data.viewport, data.softwareDetected ? 'software' : 'no software flag', data.overall);
    await screenshot(name);
  }
  else {
    for (const [width, height] of [
      [390, 844],
      [708, 320],
      [320, 560],
      [1280, 720],
    ]) {
      await page.setViewportSize({ width, height });
      await screenshot('readings-' + width);
    }
    slow = true;
    await page.setViewportSize({ width: 320, height: 568 });
    await page.click('#run');
    await page.locator('#software').waitFor();
    assert.match(await page.locator('#summary').textContent(), /^0\.02 FPS/);
    assert.equal(await page.locator('tbody tr:first-child td').first().textContent(), '0.02');
    assert.ok(await page.locator('#few').isVisible());
    await screenshot('software-fixture');
  }
}
