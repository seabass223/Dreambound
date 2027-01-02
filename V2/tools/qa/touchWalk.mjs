// Translate the continuous walk's navigation decisions into Chromium
// touchscreen contacts. No game inputs are written here. Chromium handles
// hit testing, pointer capture, multi-touch and release, including when
// separate fingers operate a wheel and drag the scene at the same time.
import assert from 'node:assert/strict';

export async function driveTouch(page) {
  const client = await page.context().newCDPSession(page);
  const fingers = new Map();
  let packets = 0,
    backs = 0;
  await page.exposeFunction('touchContacts', async (batch) => {
    for (const [type, id, x, y] of batch) {
      if (type === 'back') {
        assert.equal(fingers.size, 0);
        await page.locator('.scope-exit.on').tap({ timeout: 30000 });
        backs++;
        continue;
      }
      const point = { id, x, y, radiusX: 3, radiusY: 3, force: 0.6 };
      assert.equal(fingers.has(id), type !== 'touchStart', 'Unbalanced finger ' + id);
      if (type === 'touchEnd') fingers.delete(id);
      else fingers.set(id, point);
      // With explicit IDs the end packet identifies just the finger to lift.
      await client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [point] : [...fingers.values()],
      });
      packets++;
    }
  });
  await page.evaluate(setupTouches);
  return async () => {
    const data = await page.evaluate(() => window.touchReport());
    console.log('Touch contacts', { ...data, packets, backs });
    assert.ok(data.walk > 100 && data.use > 40 && data.look > 100 && data.dual > 10);
    assert.ok(data.typing > 30 && data.moves > 500);
    assert.equal(backs, 1);
    assert.equal(data.untrusted + data.keys + data.down + fingers.size, 0);
    assert.equal(data.scale, 1);
    await client.detach();
  };
}

function setupTouches() {
  const stick = document.getElementById('stick');
  const use = document.getElementById('use');
  const canvas = renderer.domElement;
  const screen = document.getElementById('app');
  const down = new Map();
  const count = { walk: 0, use: 0, look: 0, dual: 0, typing: 0, moves: 0, keys: 0, untrusted: 0 };
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.isTrusted) count.keys++;
    },
    true
  );
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    document.addEventListener(
      type,
      (e) => {
        if (!e.isTrusted || e.pointerType !== 'touch') {
          count.untrusted++;
          return;
        }
        if (type === 'pointerdown') {
          down.set(e.pointerId, e.target);
          if (e.target === stick) count.walk++;
          if (e.target === use) count.use++;
          if (e.target.closest('#keypad button')) count.typing++;
          if (e.target === canvas) {
            count.look++;
            if ([...down.values()].includes(use)) count.dual++;
          }
        } else if (type === 'pointermove') count.moves++;
        else down.delete(e.pointerId);
      },
      true
    );
  }
  window.touchReport = () => ({ ...count, down: down.size, scale: visualViewport.scale });
  const queue = [];
  // Wait for the browser to deliver the whole gesture before advancing
  // the clock. A fixed-step journey also draws all three substeps. The
  // game would keep moving during event dispatch under a live clock.
  const clockDriver = window.pacedRun ?? capture;
  function send(type, id, x, y) {
    if (!(x > 0 && x < innerWidth && y > 0 && y < innerHeight))
      throw Error('Out-of-screen touch ' + [type, id, x, y]);
    queue.push([type, id, x, y]);
  }
  function box(element) {
    const b = element.getBoundingClientRect();
    if (!b.width || !b.height) throw Error('Control not visible ' + element.id + ' at ' + player.feet.toArray());
    return [b.x + b.width / 2, b.y + b.height / 2, b.width * 0.42];
  }
  let button = null,
    held = null;
  const input = {
    keys: new Set(),
    stick: null,
    dx: 0,
    dy: 0,
    _press() {
      if (document.querySelector('.scope-exit.on')) {
        queue.push(['back']);
        return;
      }
      button = box(use);
      send('touchStart', 21, button[0], button[1]);
    },
    _release() {
      if (button) send('touchEnd', 21, button[0], button[1]);
      button = null;
    },
  };
  function step(dt) {
    const movement = input.keys.has('KeyW') ? { x: 0, y: 1 } : input.stick;
    if (movement) {
      const [cx, cy, radius] = box(stick);
      const magnitude = Math.hypot(movement.x, movement.y);
      const length = radius * (movement.run ? 1 : 0.12 + magnitude / 1.5);
      const x = cx + (length * movement.x) / magnitude;
      const y = cy - (length * movement.y) / magnitude;
      if (!held || Math.abs(held[0] - x) + Math.abs(held[1] - y) > 0.001) {
        send(held ? 'touchMove' : 'touchStart', 22, x, y);
        held = [x, y];
      }
    } else if (held) {
      send('touchEnd', 22, held[0], held[1]);
      held = null;
    }
    const w = screen.clientWidth,
      h = screen.clientHeight;
    const pixels = Math.max(320, Math.min(w, h)) / 950;
    const dx = input.dx * pixels,
      dy = input.dy * pixels;
    input.dx = input.dy = 0;
    if (Math.hypot(dx, dy) > (movement ? 0.1 : 0.0001)) {
      // Large turns need multiple swipes. Keep each inside the unobstructed
      // middle of the screen and leave the joystick or button held down.
      const n = Math.ceil(Math.max(Math.abs(dx) / (w * 0.56), Math.abs(dy) / (h * 0.58)));
      for (let i = 0; i < n; ++i) {
        const x = w / 2 - dx / (2 * n),
          y = h / 2 - dy / (2 * n);
        send('touchStart', 23, x, y);
        send('touchMove', 23, x + dx / n, y + dy / n);
        send('touchEnd', 23, x + dx / n, y + dy / n);
      }
    }
    if (queue.length) return window.touchContacts(queue.splice(0)).then(() => clockDriver.step(dt));
    return clockDriver.step(dt);
  }
  window.touchRun = { step, input };
}
