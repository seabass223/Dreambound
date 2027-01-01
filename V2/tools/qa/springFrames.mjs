// Run against the complete game. The moving debris and saved end state
// must hide the wet granite and its plants together.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser, waitForGame } from './browser.mjs';
const env = process.env;
const size = { width: Number(env.WIDTH || 960), height: Number(env.HEIGHT || 540) };
const browser = await openBrowser();
const page = await browser.newPage({ viewport: size });
const output = env.OUT || 'tools/qa/out/spring';
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
    errors.push(m.text().slice(0, 1300));
});
try {
  await mkdir(output, { recursive: true });
  const url = new URL(env.GAME_URL || 'http://localhost:5173/');
  url.search = '?dev&skip&nosave&speed=0&t=' + (env.PHASE || '.19');
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  const init = await page.evaluate((size) => {
    capture.begin(size);
    player.update = () => player.updateCamera(0);
    player.zone = 'surface';
    player.place(-309.38, 8.26, 174.25, 0);
    player.updateCamera(0);
    lookAtPt(-326.18, 11.45, 186.72);
    fx.setAA('fxaa');
    const b = ctx.torBlast;
    window.elapsed = 0;
    const plants = b.parts.intact.getObjectByName('spring shelves');
    return { lod: ctx.springPlants, names: plants.children.map((m) => m.name), info: b.timeline };
  }, size);
  console.log('Starting spring', init);
  assert.ok(init.lod.ferns > 20 && init.lod.vines >= 14);
  assert.equal(init.names.length, 2);
  assert.ok(init.info.drained > 0 && init.info.settled > 0);
  const last = Math.max(init.info.settled, init.info.fxGone, init.info.smokeGone) + 1;
  const report = [];
  for (const sec of ['wet', 0, 0.04, 0.2, 0.71, 1.42, 2.2, init.info.fxGone + 0.3, last, 'restored', 'rewind']) {
    const frame = await page.evaluate((sec) => {
      const b = ctx.torBlast;
      if (sec === 0) {
        if (!b.detonate({ sound: false }) || b.detonate({ sound: false })) throw Error('Doubled detonation');
      }
      if (sec === 'restored') {
        b.rewind();
        b.applyExploded();
      } else if (sec === 'rewind') {
        b.rewind();
      } else if (typeof sec === 'number') {
        let step = sec - window.elapsed;
        while (step > 1e-8) {
          const dt = Math.min(step, 1 / 45);
          b.update(dt);
          step -= dt;
        }
        window.elapsed = sec + 0.01;
      }
      capture.step(0.01);
      const { intact, broken, fxGroup, flying, debris } = b.parts;
      const names = [];
      ctx.surface.traverseVisible((o) => {
        if (o.name && /spring|cascade/.test(o.name)) names.push(o.name);
      });
      const cascade = ctx.surface.getObjectByName('cascade');
      return {
        sec,
        exploded: b.exploded(),
        wet: intact.visible,
        broken: broken.visible,
        smoke: fxGroup.visible,
        flying: flying.visible,
        rubble: debris.visible,
        dry: cascade.material.uniforms.uDry.value,
        names,
        photo: renderer.domElement.toDataURL('image/png').split(',')[1],
      };
    }, sec);
    const { photo, ...entry } = frame;
    console.log(sec, JSON.stringify(entry));
    report.push(entry);
    const wet = ['wet', 'rewind'].includes(sec);
    assert.equal(frame.exploded, !wet);
    assert.equal(frame.broken, !wet);
    assert.equal(frame.wet, wet);
    assert.equal(frame.names.includes('spring shelves'), wet);
    if (wet) {
      for (const name of ['spring ivy', 'spring ferns', 'cascade']) assert.ok(frame.names.includes(name), name);
      assert.equal(frame.dry, -1);
    }
    if (sec === 0 || sec === 0.04) assert.ok(frame.flying && !frame.rubble);
    if ((typeof sec === 'number' && sec > init.info.fxGone) || sec === 'restored')
      assert.ok(!frame.names.includes('cascade'));
    if (sec === last || sec === 'restored') assert.ok(!frame.smoke && !frame.flying && frame.rubble);
    await writeFile(output + '/' + String(sec) + '.png', Buffer.from(photo, 'base64'));
  }
  assert.deepEqual(errors, []);
  await writeFile(output + '/reports.json', JSON.stringify({ init, report }, null, 2));
  console.log('PASS detonation, drainage, restore, rewind', report.length);
} finally {
  await browser.close();
}
