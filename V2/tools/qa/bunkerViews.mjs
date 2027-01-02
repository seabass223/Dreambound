// Check the picture at the relay, the car and all along the stairs.
// Only the main camera's room culling changes within each comparison.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser, waitForGame, phone } from './browser.mjs';

const out = process.env.OUT || 'tools/qa/out/bunker';
const size = { width: +(process.env.WIDTH || 640), height: +(process.env.HEIGHT || 360) };
const browser = await openBrowser();
try {
  const page = await browser.newPage(process.env.MOBILE === '1' ? phone : { viewport: size });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (/Shader Error|GL_OUT_OF_MEMORY|CONTEXT_LOST|WebGL.*(ERROR|INVALID)/i.test(m.text()))
      errors.push(m.text().slice(0, 240));
  });
  const url = new URL('?dev&skip&nosave&t=.426&speed=0', process.env.GAME_URL || 'http://127.0.0.1:4173/');
  if (process.env.NIGHT === '1') url.searchParams.set('t', '0.77');
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await waitForGame(page);
  await mkdir(out, { recursive: true });
  const angles = process.env.ANGLES === '1';
  const { rows, images, error } = await page.evaluate(({ width, height, angles }) => {
    const { bunker, rooms } = ctx, { m, plan } = bunker.frame;
    capture.begin({ width, height });
    let liningDraws = 0;
    const lining = ctx.surface.getObjectByName('bunker-lining');
    if (lining) {
      const previous = lining.onBeforeRender;
      lining.onBeforeRender = function (...args) {
        liningDraws++;
        previous.apply(this, args);
      };
    }
    for (const id of Object.keys(ctx.power)) ctx.power[id] = id !== 'dome' && id !== 'mountain';
    const gl = renderer.getContext();
    const read = () => {
      const frame = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, frame);
      return frame;
    };
    function render(enabled) {
      rooms.enabled = enabled;
      lighting.sun.shadow.needsUpdate = true;
      fx.temporal.reset();
      renderer.info.reset();
      liningDraws = 0;
      fx.render(0);
      const { calls, triangles } = renderer.info.render;
      return { calls, triangles, liningDraws, rejected: rooms.rejected, pixels: read() };
    }
    const rows = [], images = {};
    player.update = () => {};
    player.zone = 'surface';
    const local = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(m);
    const { floor, zRoom, zBack } = plan;
    function check(label, at, yaw, pitch) {
      player.place(at.x, at.y, at.z, yaw);
      player.pitch = pitch;
      player.updateCamera(0);
      capture.step(1 / 60);
      const { pixels: a, ...before } = render(false);
      const { pixels: b, ...after } = render(true);
      let diff = 0, peak = 0, green = 0;
      for (let i = 0; i < a.length; i += 4) {
        const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i+1] - b[i+1]), Math.abs(a[i+2] - b[i+2]));
        if (d) diff++;
        peak = Math.max(peak, d);
        green += b[i + 1];
      }
      if (label.endsWith('-0') || ['open-landing', 'landing-4', 'steps-4', 'lever', 'locked'].includes(label) || (diff && Object.keys(images).length < 15))
        images[label] = renderer.domElement.toDataURL().split(',')[1];
      rows.push({ label, before, after, diff, peak, green: +(green / (width * height)).toFixed(2) });
    }
    const yaw = bunker.frame.ry;
    const poses = {
      relay: bunker.spawn.pos,
      car: local(0, floor, zBack + 1.45),
      foot: local(0, floor, zRoom + 0.35),
      steps: local(0, floor / 2, (1.3 + zRoom) / 2),
      landing: local(0, 0.15, 0.85),
    };
    for (const [id, p] of Object.entries(poses)) {
      for (let i = 0; i < 8; i++) check(id + '-' + i, p, yaw + i * Math.PI / 4, i === 0 ? 0.5 : i === 4 ? -0.6 : 0);
    }
    if (angles) {
      // Probe the ceiling seams, plate, drains and door clearances at
      // oblique angles. Use the same rays on every browser and build.
      let seed = 6260121;
      const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      for (let j = 0; j < 84; j++) {
        const n = j % 4;
        const t = .04 + .92 * random();
        const p = n < 2 ? local((random() - .5) * .82, floor * t + .15 * (1 - t), 1.3 + (zRoom - 1.3) * t)
          : n === 2 ? local((random() - .5) * 1.5, floor, zRoom + t * (zBack - zRoom))
          : local((random() - .5) * .9, floor, zBack + .9 + t * 1.4);
        const turn = n === 0 ? (random() - .5) * 1.15 + (j % 8 ? Math.PI : 0) : random() * Math.PI * 2;
        check('oblique-' + j, p, yaw + turn, (random() - .5) * 2.14);
      }
    }
    function press(expected) {
      const pick = ctx.interact.pick();
      if (pick?.item.name !== 'bunker:door') throw Error('Missed the steel door');
      pick.item.onPress(pick.hit);
      if (bunker.door.isOpen() !== expected) throw Error('Incorrect lock state');
    }
    check('locked', local(0, .1, -1.6), yaw + Math.PI, -.25);
    press(false);
    for (let i = 0; i < 10; i++) capture.step(.05);
    check('lever', local(0, .15, 1.22), yaw + .23, -.48);
    press(true);
    for (let i = 0; i < 30; i++) capture.step(.05);
    for (const [id, p] of Object.entries(poses)) check('open-' + id, p, yaw, id === 'landing' ? 0 : 0.6);
    return { rows, images, error: gl.getError() };
  }, { ...size, angles });
  for (const [name, data] of Object.entries(images))
    await writeFile(out + '/' + name + '.png', Buffer.from(data, 'base64'));
  const release = await page.evaluate(() => preloadStats.release);
  await writeFile(out + '/views.json', JSON.stringify({ browser: browser.version(), release, size, rows, error }));
  const totals = {};
  for (const { label, before, after, diff, peak } of rows) {
    const t = totals[label.split('-')[0]] ??= { draws: 0, triangles: 0, rejected: 0, diff: 0, peak: 0 };
    t.draws += before.calls - after.calls;
    t.triangles += before.triangles - after.triangles;
    t.rejected += after.rejected;
    t.diff += diff;
    t.peak = Math.max(t.peak, peak);
  }
  console.log(totals);
  assert.equal(error, 0);
  assert.deepEqual(errors, []);
  assert.equal(rows.length, angles ? 131 : 47);
  assert.ok(rows.every(r => r.green > 1 && !r.diff));
  assert.ok(totals.relay.draws > 0 && totals.car.draws > 0);
  assert.equal(totals.open.rejected, 0);
  if (process.env.CHECK_LINING) {
    const locked = rows.find(r => r.label === 'locked');
    assert.equal(locked.before.liningDraws + locked.after.liningDraws, 0);
    assert.ok(rows.filter(r => r.label.startsWith('relay-')).every(r =>
      r.before.liningDraws === 1 && r.after.liningDraws === 1), 'Missing or duplicated bunker lining');
  }
  console.log('PASS', rows.length, 'bunker views with matching pixels');
} finally {
  await browser.close();
}
