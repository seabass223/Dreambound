// Vite only. Pose a singing visitor on actual forest leaders under
// the real wind and shadow maps, then render a departure.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { openBrowser, waitForGame } from './browser.mjs';
const out = process.env.OUT || '/tmp/roost';
await fs.mkdir(out, { recursive: true });
const width = +(process.env.WIDTH || 960),
  height = (width * 9) / 16;
const browser = await openBrowser(),
  errors = [];
try {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    const msg = m.text();
    if (/Shader Error|WebGL.*(INVALID|ERROR)|GL_OUT_OF_MEMORY|CONTEXT_LOST/i.test(msg)) {
      errors.push(msg.slice(0, 1800));
      console.log(errors.at(-1));
    }
    if (msg.startsWith('[preload]')) console.log(msg);
  });
  const root = process.env.GAME_URL || 'http://localhost:5173/';
  const url = new URL('?dev&skip&nosave&speed=0&t=' + (process.env.PHASE || '.443'), root);
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitForGame(page);
  const start = await page.evaluate(
    ({ width, height }) => {
      capture.begin({ width, height });
      clock.speed = 0;
      clock.phase = Number(new URLSearchParams(location.search).get('t'));
      clock.update(0);
      const { tree, pool } = ctx.roost;
      const sorted = tree.filter((p) => p.pos.y > 2.2).sort((a, b) => a.pos.y - b.pos.y);
      window.sites = sorted.filter((p, i) => i === 0 || p.wind.x !== sorted[i - 1].wind.x);
      window.sites = window.sites.filter((p, i) => window.sites.findIndex((o) => o.wind.x === p.wind.x) === i);
      const top = new THREE.Vector3();
      let draws = 0;
      const draw = pool[0].mesh.onBeforeRender;
      pool[0].mesh.onBeforeRender = function (...args) {
        draw.apply(this, args);
        draws++;
      };
      window.draws = () => draws;
      ctx.roost.update = () => {}; // pose exact note time independently of wall clock
      player.update = () => camera.lookAt(top);
      window.target = top;
      return {
        count: tree.length,
        sites: window.sites.length,
        examples: window.sites.slice(0, 5).map((p) => p.pos.toArray()),
      };
    },
    { width, height }
  );
  console.log(start);
  assert(start.sites > 8);
  const shots = (process.env.SHOTS || '0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15').split(',');
  for (const key of shots) {
    const frame = await page.evaluate(
      ({ key, repeat }) => {
        const [index, yaw, dist, high, fly] = key.split('_').map(Number);
        const bird = ctx.roost.pool[0];
        const perch = window.sites[index];
        const s = { pos: perch.pos, perch, born: 0, kind: { name: 'whistle' }, notes: [[1, 1.32, 0.84]] };
        const angle = perch.turn + (yaw ?? 0.93);
        const d = dist || 0.81;
        const pos = new THREE.Vector3(Math.sin(angle) * d, high ?? -0.13, Math.cos(angle) * d).add(perch.pos);
        bird.pose(1.2, s, fly ?? null, 1, d);
        window.target.copy(bird.mesh.position).y += 0.074;
        player.feet.copy(pos).y -= 1.67;
        player.zone = 'surface';
        camera.position.copy(pos);
        camera.lookAt(target);
        camera.fov = 34;
        camera.updateProjectionMatrix();
        fx.temporal?.reset();
        const before = window.draws();
        for (let n = 0; n <= repeat; n++) capture.step(0.01);
        return {
          image: renderer.domElement.toDataURL().split(',')[1],
          actual: window.draws() - before,
          eye: camera.position.toArray(),
          anchor: perch.pos.toArray(),
          fov: camera.fov,
          mesh: bird.mesh.name,
        };
      },
      { key, repeat: +(process.env.REPEAT || 0) }
    );
    const { image, ...row } = frame;
    console.log(key, JSON.stringify(row));
    assert(row.actual > 0);
    await fs.writeFile(out + '/' + key + '.png', Buffer.from(image, 'base64'));
  }
  assert.deepEqual(errors, []);
  console.log('PASS', shots.length, 'canopy views');
} finally {
  await browser.close();
}
