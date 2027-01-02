// Exercise the real elevator timers and GPU staging at the slowest supported
// physics rate. This test places the eye inside each car and supplies power.
// The continuous input-driven expedition separately verifies access and puzzles.
// Count WebGL allocations. These counts are independent of elapsed wall time.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser, waitForGame, phone } from './browser.mjs';
import { profileMemory } from './resources.js';

const root = process.env.GAME_URL || 'http://localhost:5173/';
const out = process.env.OUT || 'tools/qa/out/transit';
const mobile = process.env.MOBILE !== '0';
const hz = Number(process.env.HZ || 20);
const cycles = Number(process.env.CYCLES || 1);
const render = process.env.PAINT !== '0';
assert.ok(Number.isInteger(hz) && hz >= 20 && hz <= 240);
assert.ok(Number.isSafeInteger(cycles) && cycles > 0);
const browser = await openBrowser();
const faults = [];
try {
  await mkdir(out, { recursive: true });
  const page = await browser.newPage(mobile ? phone : { viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => {
    faults.push(e.message);
    console.error(e);
  });
  page.on('console', (e) => {
    const line = e.text();
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(line))
      faults.push(line.slice(0, 400));
    if (/^(RIDE |\[preload\])/.test(line)) console.log(line);
  });
  await page.addInitScript(profileMemory);
  const url = new URL('?dev&nosave&skip&speed=0&t=.436', root);
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  await page.exposeFunction('still', async (name, base64) => {
    const bytes = Buffer.from(base64, 'base64');
    assert.ok(bytes.length > 4096);
    await writeFile(out + '/' + name + '.png', bytes);
  });
  const data = await page.evaluate(
    async ({ hz, render, cycles }) => {
      capture.begin({ width: 640, height: 360 });
      const gl = renderer.getContext(),
        T = THREE;
      clock.speed = 0;
      ctx.warmRides = true;
      ctx.state.switches.fill(true);
      for (const id of Object.keys(ctx.power)) ctx.power[id] = true;
      // The coordinates enable advance preparation of the terminal's
      // remote feed. Include it on every lap of a residency test.
      if (cycles > 1) ctx.observatory.st.coords = true;
      const fail = (value, detail) => {
        if (!value) throw Error(window.hitchLabel + ' ' + detail);
      };
      // Preparing a fade must reuse the carving texture. Serializing the
      // entire atlas during Material.clone used to freeze this departure.
      for (const glyph of ctx.glyphs) {
        const base = glyph.material.userData.lodBase || glyph.material;
        const texture = base.userData.carve;
        fail(texture?.isTexture, 'missing carving ' + glyph.name);
        texture.toJSON = () => { throw Error('Serialized carving on ' + glyph.name); };
      }
      // Group allocations by the authored buffer, including uploads
      // in projectObject before there is a material or a draw name.
      const owners = new WeakMap(),
        delayed = {};
      const identify = (o, g = o.geometry) => {
        if (!g) return;
        for (const a of [g.index, ...Object.values(g.attributes), o.instanceMatrix, o.instanceColor]) {
          if (!a?.array) continue;
          owners.set(a.array, o.name || o.parent?.name || o.material?.name || o.type);
        }
      };
      scene.traverse((o) => identify(o));
      for (const { mesh, full, proxy } of ctx.lod.terrain) {
        identify(mesh, full);
        identify(mesh, proxy);
      }
      const allocate = gl.bufferData;
      gl.bufferData = function (target, data, ...args) {
        if (window.hitchLabel?.endsWith('-shut')) {
          const area = (delayed[window.hitchLabel] ??= {});
          const owner = owners.get(data) || 'unassigned';
          area[owner] = (area[owner] || 0) + (data?.byteLength || Number(data) || 0);
        }
        return allocate.call(this, target, data, ...args);
      };
      const fxRender = fx.render,
        renderWorld = renderer.render;
      const dt = 1 / hz,
        noop = () => {};
      function staging(scene, camera) {
        if (scene.userData?.prepareLanding) return traced.call(renderer, scene, camera);
      }
      renderer.render = function trace(scene, camera) {
        if (scene.userData?.prepareLanding) record('geometry', scene.children.at(-1).name);
        return renderWorld.call(renderer, scene, camera);
      };
      const traced = renderer.render;
      const step = (phase, paint = false) => {
        window.hitchLabel = phase;
        renderer.render = paint ? traced : staging;
        fx.render = paint ? fxRender : noop;
        capture.step(dt);
      };
      const initialMask = camera.layers.mask;
      const w = window;
      let lap = 1;
      const startImage = async (phase) => {
        step(phase, true);
        fail(renderer.info.render.triangles > 1000, 'empty picture');
        fail(gl.getError() === gl.NO_ERROR, 'WebGL error');
        const { calls, triangles } = renderer.info.render;
        fail(!gl.isContextLost(), 'context lost');
        if (lap === 1) await w.still(phase, renderer.domElement.toDataURL().split(',')[1]);
        return { calls, triangles };
      };
      const rows = [];
      let tick = 0,
        current = null;
      const record = (op, details) => {
        if (!current) return;
        fail(ctx.riding, op + ' while not riding');
        fail(camera.layers.mask !== initialMask, op + ' without car layers');
        if (current.staging.at(-1)?.tick === tick) {
          const last = current.staging.at(-1).op;
          fail(
            (last === 'compile' && op !== 'compile') || (last === 'geometry' && op === 'geometry'),
            'multiple uploads'
          );
          fail(current.staging.at(-5)?.tick !== tick, 'geometry burst');
        }
        current.staging.push({ tick, op, details });
      };
      const oldCompile = renderer.compile;
      renderer.compile = function (o, ...args) {
        record('compile', o.material?.name || o.name || o.type);
        return oldCompile.call(this, o, ...args);
      };
      const oldInit = renderer.initTexture;
      renderer.initTexture = function (t, ...args) {
        const image = t.image;
        const file = image?.src?.startsWith('blob:') ? undefined : image?.src?.split('/').pop()?.slice(-48);
        record('texture', {
          name: file || t.name,
          source: image?.constructor.name,
          width: image?.width,
          height: image?.height,
        });
        return oldInit.call(this, t, ...args);
      };
      const ride = async (id, from, to) => {
        const el = ctx.elevators.find((e) => e.id === id);
        const a = el.ends[from],
          b = el.ends[to];
        const name = [id, from, to].join('-');
        w.hitchLabel = name;
        fail(!el.busy && el.at === from, 'wrong stop ' + el.at);
        const start = a.root.localToWorld(new T.Vector3(0.12, 0.05, -1.22));
        player.zone = a.def.zone;
        player.place(start.x, start.y, start.z, a.root.rotation.y + Math.PI);
        player.pitch = -0.11;
        el.call(from);
        for (let k = 0; k < hz * 2; k++) step(name + '-boarding');
        fail(a.open === 1, 'closed boarding door');
        const row = {
          lap,
          name,
          from: a.def.zone,
          to: b.def.zone,
          staging: [],
          frames: {},
          evicted: -imageStats.evictions,
        };
        // Both cabins must show the same continuous pointer position during
        // a transfer. Read the real per-lift uniform, including on faded variants.
        const pointer = (end) => {
          const lens = end.root.children.find((m) => m.material?.name === 'elevator_lamp');
          fail(!!lens, 'missing travel indicator');
          const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' };
          lens.material.onBeforeCompile(shader, renderer);
          return shader.uniforms.uDial;
        };
        const dial = pointer(a);
        fail(dial === pointer(b), 'unlinked indicators');
        const sweep = [dial.value];
        if (render) row.frames.board = await startImage(name + '-boarding');
        const down = from === 'top' || to === 'lounge';
        if (down) el.downPress(from);
        else el.press(from, 'top');
        tick = 0;
        current = row;
        while (!ctx.riding && ++tick < hz * 6) step(name + '-depart');
        fail(ctx.riding && a.open === 0 && a.door.enabled, 'invalid departure');
        fail(camera.layers.mask !== initialMask, 'missing restricted camera');
        for (const lift of ctx.elevators)
          for (const end of Object.values(lift.ends))
            fail(end.root.layers.test(camera.layers) === (end === a), 'the wrong car remained visible');
        if (down) el.downRelease(from);
        tick = 0;
        let sampled = false;
        while (ctx.riding && tick < hz * 10) {
          tick++;
          if (render && tick === hz) {
            row.frames.trip = await startImage(name + '-sealed');
            sampled = true;
          } else step(name + '-staging');
          sweep.push(dial.value);
        }
        current = null;
        row.ticks = tick;
        row.evicted += imageStats.evictions;
        fail(!ctx.riding && (!render || sampled), 'did not arrive');
        const dir = down ? -1 : 1;
        fail(dir * (sweep.at(-1) - sweep[0]) > 0.4, 'missing pointer travel');
        for (let i = 1; i < sweep.length; i++) {
          const change = dir * (sweep[i] - sweep[i - 1]);
          fail(change >= -1e-6 && change < 1 / hz, 'pointer jump ' + change);
        }
        row.indicator = [sweep[0], sweep[tick >> 1], sweep.at(-1)];
        fail(camera.layers.mask === initialMask, 'did not restore layers');
        fail(!a.root.layers.isEnabled(12), 'car layer left on');
        fail(el.at === to && player.zone === b.def.zone && b.open === 0 && b.door.enabled, 'bad landing');
        const local = player.feet.clone().applyMatrix4(b.inv);
        fail(Math.abs(local.x - 0.12) < 0.1 && Math.abs(local.z + 1.22) < 0.1, 'moved off car ' + local.toArray());
        if (render) row.frames.shut = await startImage(name + '-shut');
        let k = 0;
        while (b.open < 1 && ++k < hz * 3) step(name + '-opening');
        fail(b.open === 1 && !b.door.enabled && !el.busy, 'could not leave car');
        if (render) row.frames.open = await startImage(name + '-open');
        const { tex, buffers, samples, peak } = w.resources().bytes;
        Object.assign(row, { tex, buffers, samples, peak, resident: tex + buffers + samples,
          ...renderer.info.memory, programs: renderer.info.programs.length });
        console.log(
          'RIDE ' +
            name +
            ' ' +
            row.staging.length +
            ' operations, ' +
            row.evicted +
            ' evicted, ' +
            tick +
            ' steps'
        );
        rows.push(row);
      };
      const circuit = [
        ['dome', ['top', 'bottom']],
        ['mountain', ['bottom', 'top', 'bottom']],
        ['tower', ['bottom', 'lounge']],
        ['study', ['bottom', 'top', 'bottom']],
        ['tower', ['lounge', 'bottom', 'top', 'bottom']],
        ['rocks', ['bottom', 'top', 'bottom']],
        ['dome', ['bottom', 'top']],
      ];
      for (; lap <= cycles; lap++) {
        for (const [id, path] of circuit)
          for (let i = 1; i < path.length; i++) await ride(id, path[i - 1], path[i]);
      }
      const r = hitchReport();
      fail(gl.getError() === gl.NO_ERROR, 'WebGL error on return');
      return {
        release: window.preloadStats.release,
        cycles,
        hz,
        render,
        rows,
        delayed,
        byArea: r.byArea,
        events: r.events,
        maps: imageStats,
        peak: w.resources().bytes.peak,
      };
    },
    { hz, render, cycles }
  );
  await writeFile(out + '/rides.json', JSON.stringify(data, null, 2));
  if (process.env.EXPECTED_RELEASE) assert.equal(data.release, process.env.EXPECTED_RELEASE);
  assert.equal(data.rows.length, 12 * cycles);
  for (let lap = 1; lap <= cycles; lap++) {
    const rides = data.rows.filter(r => r.lap === lap);
    assert.equal(new Set(rides.map(r => r.name)).size, 12);
    const { resident, peak, textures, geometries, programs } = rides.at(-1);
    const evicted = rides.reduce((n, r) => n + r.evicted, 0);
    if (mobile) assert.ok(evicted > 0, 'Textures should be evicted on every circuit');
    console.log('Circuit', lap, { resident, peak, textures, geometries, programs, evicted });
  }
  const transfers = data.rows.flatMap((r) => r.staging);
  assert.ok(
    transfers.some((r) => r.op === 'compile') &&
      transfers.some((r) => r.op === 'texture') &&
      transfers.some((r) => r.op === 'geometry')
  );
  if (mobile) assert.ok(data.maps.reduced > 0 && data.maps.evictions > 0);
  else assert.equal(data.maps.evictions, 0);
  assert.deepEqual(faults, []);
  const phases = {};
  for (const { area, kind } of data.events) {
    const phase = area.split('-').at(-1);
    const row = (phases[phase] ||= {});
    row[kind] = (row[kind] || 0) + 1;
  }
  console.log('Allocations', JSON.stringify(phases));
  console.log(
    'PASS all 12 directions, shut doors, restoration, location, texture and shader preparation',
    data.peak
  );
} finally {
  await browser.close();
}
