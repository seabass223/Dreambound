import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser } from './browser.mjs';

const browser = await openBrowser();
const errors = [];
const out = process.env.OUT || 'tools/qa/out/sky';
const width = Number(process.env.WIDTH || 1024);
const height = Math.round((width * 9) / 16);
const origin = process.env.GAME_URL || 'http://localhost:5173/';
const times = Number(process.env.MEASURE || 0);
async function setup(root) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Shader Error|WebGL.*(ERROR|INVALID)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text())) {
      console.error(m.text().slice(0, 500));
      errors.push(m.text().slice(0, 350));
    }
  });
  const url = new URL('sky-test.html', root);
  await page.route(url.href, (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta charset="utf-8"><title>Cloud check</title>',
    })
  );
  await page.goto(url.href, { timeout: 160000 });
  const ids = await page.evaluate(
    async ({ w, h }) => {
      const view = await import('./tools/qa/cloudCamera.js');
      return view.initialize(w, h);
    },
    { w: width, h: height }
  );
  return { page, ids };
}
try {
  await mkdir(out, { recursive: true });
  const { page, ids } = await setup(origin);
  if (times) {
    const control = await setup(process.env.COMPARE_URL);
    const onlySea = process.env.SEA_ONLY !== '0';
    const bench = {};
    for (const k of (process.env.SHOTS || 'pass,down,ship').split(',')) {
      const list = (bench[k] = [[], []]);
      for (let seq = -2; seq < times; seq++) {
        for (const i of seq % 2 === 0 ? [0, 1] : [1, 0]) {
          const sample = await [control.page, page][i].evaluate(
            ({ k, seq, onlySea }) => window.cloudView.time(k, seq, onlySea),
            { k, seq, onlySea }
          );
          assert.equal(sample.error, 0);
          if (seq >= 0) list[i].push(sample.ms);
        }
      }
      await writeFile(out + '/timings.json', JSON.stringify(bench));
      console.log(k, JSON.stringify(list));
    }
  } else {
    for (const k of process.env.SHOTS?.split(',') || ids) {
      const { image, ...info } = await page.evaluate((k) => window.cloudView.check(k), k);
      console.log(k, JSON.stringify(info));
      await writeFile(out + '/' + k + '.png', Buffer.from(image, 'base64'));
      assert.equal(info.error, 0);
      assert.ok(info.mean > 5 && info.mean < 248 && info.spread > 2 && info.triangles > 1000);
    }
  }
  assert.deepEqual(errors, []);
  console.log('PASS cloud shelf and sky');
} finally {
  await browser.close();
}
