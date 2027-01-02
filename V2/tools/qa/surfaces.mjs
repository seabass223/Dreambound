// Same short walks and pans on two releases. Back-to-back throughput,
// with one readback per batch. This does not measure display cadence.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser, phone, waitForGame } from './browser.mjs';

const mobile = process.env.MOBILE === '1';
const size = mobile ? { width: 1280, height: 720 } : { width: 1920, height: 1080 };
const out = process.env.OUT || 'tools/qa/out/surfaces';
const browser = await openBrowser();
try {
  const page = await browser.newPage(mobile ? phone : { viewport: size });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (/shader error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text()))
      errors.push(m.text().slice(0, 1500));
  });
  const url = new URL(process.env.GAME_URL || 'http://127.0.0.1:4173/');
  url.search = '?dev&skip&nosave&t=.43&speed=0';
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  const data = await page.evaluate(async size => {
    capture.begin(size);
    clock.phase = .43;
    clock.speed = 0;
    clock.update(0);
    player.zone = 'surface';
    player.update = () => player.updateCamera(0);
    const gl = renderer.getContext(), pixels = new Uint8Array(4);
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const route = (trail, start, dir, reach, pitch) => t => {
      const s = start + dir*8*t;
      const p = trail.path.pointAt(s), aim = trail.path.pointAt(s + dir*reach);
      return [p.x, p.y + .03, p.z, aim.x, aim.y + pitch, aim.z];
    };
    const path = ctx.mountainTrail;
    const flight = path.steps.reduce((a,b) => a.sb-a.sa > b.sb-b.sa ? a : b);
    const views = {
      climb: route(path, flight.sa + 2, 1, 5.6, .45),
      ties: route(path, flight.sa + 2, 1, 1.46, .11),
      descent: route(path, flight.sa + 11, -1, 4.2, .20),
      spur: route(ctx.mountainSpur, .38*ctx.mountainSpur.total, 1, 3.2, .45),
      valley: t => [-300.627, 6.145, 174.948, -305.987, 6.119, 171 + t*5],
      bank: t => [-273.579, 5.382, 169.225, -274.6 - t*2.2, 5.48 + t*.58, 172.769],
      rapids: t => [-261.067, 5.354, 162.394, -261.26 + t*1.2, 5.169, 163.393],
    };
    const cases = {}, frames = 32, batches = 8;
    for (const [key, pose] of Object.entries(views)) {
      const draw = t => {
        const [x,y,z,a,b,c] = pose(t);
        player.place(x, y, z, 0);
        player.updateCamera(0);
        lookAtPt(a, b, c);
        capture.step(1 / 60);
      };
      // First visit, shadow refresh, program links and image uploads
      // are outside this steady-state sample. See live.mjs for those.
      for (let i = 0; i < 48; i++) draw(i/47);
      for (let i = 0; i < 24; i++) draw(0);
      sync();
      const ms = [], calls = [], triangles = [];
      for (let k = 0; k < batches; k++) {
        let draws = 0, tris = 0;
        const start = performance.now();
        for (let i = 0; i < frames; i++) {
          draw((k*frames+i)/(frames*batches-1));
          // The game resets these before each complete frame.
          draws += renderer.info.render.calls;
          tris += renderer.info.render.triangles;
        }
        sync();
        ms.push((performance.now()-start)/frames);
        calls.push(draws / frames);
        triangles.push(tris / frames);
      }
      cases[key] = { from: pose(0), to: pose(1), ms, calls, triangles };
      if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw Error('GL error at ' + key);
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    return {
      device: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
      width: gl.drawingBufferWidth, height: gl.drawingBufferHeight, aa: fx.aa, phase: clock.phase,
      frames, batches, cases,
    };
  }, size);
  // Inspect actual instance geometry after the timed walks. Include both
  // banks and the bed, even for stones outside the camera's last view.
  const contacts = await page.evaluate(() => {
    const groups = ctx.lod.instanced;
    const bank = groups.find(g => g.name === 'floor:stone');
    const field = groups.filter(g => /^stones\d/.test(g.name));
    // Older comparison builds have no per-instance water level.
    if (!field[0]?.colors) return null;
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    const terrain = ctx.stacks.rocks;
    function measure(g, i, water) {
      const vertices = g.levels[0].parts[0].geometry.attributes.position;
      m.fromArray(g.matrices, i * 16);
      let min = Infinity, max = -Infinity, bottom = Infinity, top = -Infinity;
      for (let j = 0; j < vertices.count; j++) {
        p.fromBufferAttribute(vertices, j).applyMatrix4(m);
        const soil = terrain.heightAt(p.x, p.z);
        if (soil == null || !Number.isFinite(water + soil)) throw Error('Missing bed ' + g.name + ' ' + i);
        min = Math.min(min, p.y - soil);
        max = Math.max(max, p.y - soil);
        bottom = Math.min(bottom, p.y - water);
        top = Math.max(top, p.y - water);
      }
      if (min >= 0 || max <= 0) throw Error('Bad ground contact ' + g.name + ' ' + i);
      return { min, max, bottom, top };
    }
    const shore = { submerged: 0, crossing: 0, exposed: 0, foot: Infinity, crown: Infinity };
    for (let i = 0; i < bank.n; i++) {
      if (bank.skip[i]) continue;
      const { min, max, bottom, top } = measure(bank, i, bank.colors[3 * i + 2]);
      shore.foot = Math.min(shore.foot, -min);
      shore.crown = Math.min(shore.crown, max);
      if (top < 0) shore.submerged++;
      else if (bottom > 0) shore.exposed++;
      else shore.crossing++;
    }
    const stream = { wet: 0, dry: 0, exposed: 0, foot: Infinity };
    for (const g of field) {
      for (let i = 0; i < g.n; i++) {
        if (g.skip[i]) continue;
        p.setFromMatrixPosition(m.fromArray(g.matrices, i * 16));
        const level = g.colors[i * 3 + 2], probe = p.y - .34;
        const depth = ctx.creek.immersed(p.x, probe, p.z);
        if (depth ? Math.abs(level - probe - depth) > .001 : level !== -1000)
          throw Error('Wrong water level ' + g.name + ' ' + i);
        if (!depth) { stream.dry++; continue; }
        const { min, top } = measure(g, i, level);
        stream.wet++;
        if (top > 0) stream.exposed++;
        stream.foot = Math.min(stream.foot, -min);
      }
    }
    return { shore, stream };
  });
  if (process.env.LEGACY !== '1') {
    const { shore, stream } = contacts;
    assert.ok(shore.foot > .02 && shore.crown > .01);
    assert.ok(shore.submerged > 25 && shore.crossing > 100 && shore.exposed > 100);
    assert.ok(stream.wet > 200 && stream.dry > 500 && stream.foot > .005);
    assert.equal(stream.exposed, 16);
    console.log('Stone contacts', contacts);
  }
  const report = await page.request.get(new URL('release.json', url).href);
  const version = report.ok() && /json/.test(report.headers()['content-type'])
    ? String((await report.json()).version) : 'development';
  if (process.env.EXPECTED_RELEASE) assert.equal(version, process.env.EXPECTED_RELEASE);
  assert.deepEqual(errors, []);
  assert.equal(data.width, size.width);
  assert.equal(data.height, size.height);
  assert.equal(data.phase, .43);
  const mean = a => a.reduce((s,x) => s+x, 0)/a.length;
  console.log(version, data.device, data.width, data.height, data.aa);
  for (const [key, v] of Object.entries(data.cases)) {
    assert.ok(v.ms.every(t => t > 0 && Number.isFinite(t)) && Math.min(...v.triangles) > 10000);
    console.log(key, mean(v.ms).toFixed(3), 'ms', mean(v.calls).toFixed(1), 'draws', Math.round(mean(v.triangles)), 'triangles');
  }
  await mkdir(out, { recursive: true });
  await writeFile(out+'/surfaces.json', JSON.stringify({ version, mobile, contacts, ...data }, null, 2)+'\n');
} finally {
  await browser.close();
}
