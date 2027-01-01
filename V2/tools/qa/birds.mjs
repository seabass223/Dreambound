// Render the same model through both levels, from a perch to free flight.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';
const root = process.env.GAME_URL || 'http://localhost:5173/';
const out = process.env.OUT || '/tmp/songbirds';
await fs.mkdir(out, { recursive: true });
const errors = [];
const browser = await openBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 768, height: 432 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(m.text())) {
      errors.push(m.text().slice(0, 1800));
      console.log(errors.at(-1));
    }
  });
  await page.route('**/perch.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8">' })
  );
  await page.goto(new URL('perch.html', root).href);
  await page.exposeFunction('save', async (name, base64) =>
    fs.writeFile(out + '/' + name + '.png', Buffer.from(base64.split(',')[1], 'base64'))
  );
  const result = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { woodlandBirds } = await import('/src/world/birds.js');
    const { atmo } = await import('/src/render/atmosphere.js');
    const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(768, 432);
    renderer.toneMapping = T.ACESFilmicToneMapping;
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera(34, 16 / 9, 0.01, 200);
    scene.background = new T.Color(0x73857c);
    scene.add(new T.HemisphereLight(0xf3faff, 0xffd8b1, 1.8));
    const sun = new T.DirectionalLight(0xffdbac, 2.6);
    sun.position.set(7, 6, 4);
    scene.add(sun);
    const rim = new T.DirectionalLight(0xcfe5ff, 2.9);
    rim.position.set(-4, 2, -5);
    scene.add(rim);
    const branch = new T.Mesh(
      new T.CylinderGeometry(0.018, 0.023, 0.51, 8),
      new T.MeshStandardMaterial({ color: 0x745546 })
    );
    branch.rotation.z = 1.57;
    branch.position.y = -0.021;
    scene.add(branch);
    let clock = 0.45;
    const perch = { pos: new T.Vector3(), turn: 0, wind: new T.Vector4(0, 0, 0, 1), grade: 0 };
    const s = { kind: { name: 'carol' }, pos: perch.pos, born: 0, perch, notes: [[0.98, 1.22, 0.85]] };
    const ctx = {
      camera,
      lod: { field: 1 },
      forest: { roosts: [perch] },
      stacks: { dome: { cx: 99, cz: -20 } },
      house: { domeR: 10 },
      audio: { ctx: {}, now: () => clock, singers: [s] },
    };
    const birds = woodlandBirds(ctx, scene);
    const bird = birds.pool[0];
    const rows = [];
    for (const [name, eye, now, fly, dist = 1] of [
      ['rest', [0.41, 0.16, 0.175], 0.61, null],
      ['side', [0.46, 0.116, 0], 0.61, null],
      ['front', [0.09, 0.13, 0.43], 0.61, null],
      ['sing', [0.41, 0.16, 0.175], 1.08, null],
      ['near', [0.2, 0.35, -0.41], 0.47, null],
      ['middle', [0.41, 0.16, 0.175], 0.61, null, 7],
      ['spread', [0.4, 0.19, 0.56], 2, 0.104],
      ['glide', [0.1, 0.29, 0.72], 2.1, 0.27],
      ['up', [0.1, 0.19, 0.72], 2.2, 0.43],
      ['down', [0.12, 0.51, 0.65], 2.3, 0.49],
      ['back', [-0.4, 0.33, -0.61], 2.5, 0.73],
    ]) {
      clock = now;
      const call = bird.pose(now, s, fly, 1, dist);
      const focus = bird.mesh.position;
      camera.position.set(...eye).add(focus);
      camera.lookAt(focus.x, focus.y + 0.078, focus.z - 0.012);
      renderer.render(scene, camera);
      rows.push({ name, tris: bird.mesh.geometry.index.count / 3, call, calls: renderer.info.render.calls });
      await window.save(name, renderer.domElement.toDataURL());
    }
    camera.position.set(0.3, 0.2, 0.3);
    birds.update(false);
    if (!bird.mesh.visible) throw Error('Missing in view');
    birds.update(true);
    if (bird.mesh.visible) throw Error('Still underground');
    camera.position.set(50, 1, 0);
    birds.update(false);
    if (bird.mesh.visible) throw Error('Still in range');
    camera.position.set(0, 4, 6);
    clock += 1;
    ctx.audio.singers.pop();
    birds.update(false);
    if (!bird.mesh.visible || bird.launch == null) throw Error('Never left');
    clock += 2;
    birds.update(false);
    if (bird.s || bird.mesh.visible) throw Error('Failed to leave');
    return rows;
  });
  console.log(JSON.stringify(result));
  assert.deepEqual(errors, []);
  assert(result.every((r) => r.tris < 5000 && r.calls > 0 && r.calls < 3));
  assert(result.find((r) => r.name === 'sing').call > 0.78);
  assert(result.find((r) => r.name === 'middle').tris < 600);
  console.log('PASS two bird LODs, note pose, flight, removal, range and surface');
} finally {
  await browser.close();
}
