import { shots } from './scenes.js';
import { rateText, readings, softwareDetected } from './readings.js';

const names = ['Cabin', 'Dome trail', 'Machinery', 'Summit', 'River', 'Falls'];
const warm = 1600,
  duration = 6400;
const byId = (id) => document.getElementById(id);
const bar = document.querySelector('#bar i');
const run = byId('run');
const save = byId('save');
let active, download;

function closeTest(message = '') {
  if (!active) return;
  const session = active;
  active = null;
  session.wake?.release().catch(() => {});
  session.frame.remove();
  document.body.classList.remove('live');
  byId('track').hidden = true;
  byId('menu').hidden = false;
  byId('warning').hidden = !message;
  byId('warning').textContent = message;
  run.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function present(result) {
  const table = document.querySelector('tbody');
  table.replaceChildren();
  for (const row of result.views) {
    const tr = table.insertRow();
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = row.name;
    tr.append(th);
    for (const value of [rateText(row.fps), row.p95Ms.toFixed(1), row.meanDraws, row.minBuffer.join('×')])
      tr.insertCell().textContent = value;
  }
  const stats = result.overall;
  byId('software').hidden = !result.softwareDetected;
  byId('few').hidden = result.views.every((row) => row.intervals >= 20);
  byId('summary').textContent =
    rateText(stats.fps) +
    ' FPS across six views at ' +
    result.viewport.join(' × ') +
    ' CSS pixels. The slowest measured interval lasted ' +
    stats.slowestMs.toFixed(1) +
    ' ms.' +
    (result.release ? ' Build ' + result.release + '.' : '');
  byId('report').hidden = false;
  byId('intro').hidden = true;
  run.textContent = 'Run again';
  if (download) URL.revokeObjectURL(download);
  download = URL.createObjectURL(new Blob([JSON.stringify(result)], { type: 'application/json' }));
  save.href = download;
  save.download = result.release ? 'Dreambound-device-' + result.release + '.json' : 'Dreambound-device.json';
  save.hidden = false;
  closeTest();
}

function drive(session, game) {
  const { capture, player, camera, renderer, clock, fx, lighting } = game;
  const canvas = renderer.domElement;
  const gl = renderer.getContext();
  const output = {
    format: 1,
    release: game.preloadStats.release,
    mode: 'Dreambound live adaptive camera test, no sound or player collision',
    viewport: [game.innerWidth, game.innerHeight],
    devicePixelRatio: game.devicePixelRatio,
    softwareDetected: softwareDetected(gl),
    touch: game.matchMedia('(pointer:coarse)').matches,
    readyMs: game.preloadStats.readyAt,
    warmupMs: warm,
    targetMs: duration,
    initialBuffer: [canvas.width, canvas.height],
    antiAliasing: fx.aa,
    views: [],
  };
  let index = 0,
    progress = 0,
    frames = 0,
    lastFrames = 0;
  let last = null,
    entered = null,
    started = null,
    lastLabel = -1000,
    maxWarm = 0;
  const rows = [];
  const cut = () => {
    const [, , [x, y, z]] = shots[index];
    player.zone = y < -2000 ? 'tunnel' : 'surface';
    player.place(x, y, z);
    fx.temporal.reset();
    lighting.sun.shadow.needsUpdate = true;
    started = entered = null;
    progress = maxWarm = 0;
    rows.length = 0;
    byId('place').textContent = index + 1 + ' / ' + shots.length + '  ·  ' + names[index];
    byId('metric').textContent = 'Settling the view';
  };
  // Enter the no-save camera session, then immediately give timing back
  // to the game's real animation loop and adaptive resolution controller.
  // Never call capture.step(), readPixels() or finish() during the test.
  capture.begin({ width: 0 });
  capture.end();
  clock.speed = 0;
  game.document.querySelector('#veil').hidden = true;
  const hud = game.document.getElementById('touch');
  if (hud) hud.style.visibility = 'hidden';
  cut();
  player.update = () => {
    const [, , a, b] = shots[index];
    const p = progress * progress * (3 - 2 * progress);
    const at = (axis) => a[axis] + p * (b[axis] - a[axis]);
    player.feet.set(at(0), at(1), at(2));
    player.updateCamera(0);
    game.lookAtPt(at(3), at(4), at(5));
    player.updateCamera(0);
    camera.updateMatrixWorld();
    frames++;
  };
  const tick = (now) => {
    if (session !== active) return;
    try {
      if (gl.isContextLost()) throw Error('Graphics were interrupted. Try the check again.');
      if (game.ctx.settings.open) throw Error('The game menu opened. Start a new check.');
      if (frames === lastFrames || now === last) return game.requestAnimationFrame(tick);
      lastFrames = frames;
      const interval = last === null ? 0 : now - last;
      last = now;
      entered ??= now;
      const elapsed = now - entered;
      if (started === null) {
        maxWarm = Math.max(maxWarm, interval);
        if (elapsed >= warm) started = now;
      } else {
        const { calls, triangles } = renderer.info.render;
        rows.push({
          intervalMs: Math.round(interval * 1000) / 1000,
          calls,
          triangles,
          width: canvas.width,
          height: canvas.height,
          economical: !!fx.economical,
          field: +game.ctx.lod.field.toFixed(3),
        });
        progress = Math.min(1, (now - started) / duration);
        if (now - lastLabel >= 400) {
          const fps = (1000 * rows.length) / (now - started);
          byId('metric').textContent = rateText(fps) + ' FPS  ·  ' + canvas.width + ' × ' + canvas.height;
          lastLabel = now;
        }
      }
      const partial = (Math.min(elapsed, warm) + duration * progress) / (warm + duration);
      bar.style.transform = 'scaleX(' + (index + partial) / shots.length + ')';
      if (progress >= 1 && rows.length >= 3) {
        output.views.push({
          name: names[index],
          warmupMaxMs: +maxWarm.toFixed(2),
          ...readings(rows),
          samples: rows.slice(),
        });
        if (++index === shots.length) {
          output.overall = readings(output.views.flatMap((view) => view.samples));
          present(output);
          return;
        }
        cut();
      }
      game.requestAnimationFrame(tick);
    } catch (err) {
      closeTest(err.message);
    }
  };
  game.requestAnimationFrame(tick);
}

function start() {
  if (active) return;
  const frame = document.createElement('iframe');
  frame.tabIndex = -1;
  frame.title = 'Dreambound scenes';
  const session = { frame, portrait: innerWidth < innerHeight };
  active = session;
  frame.src = '../Dreambound/?dev&nosave&skip&t=.478&speed=0';
  byId('menu').hidden = true;
  byId('track').hidden = false;
  byId('scene').replaceChildren(frame);
  byId('place').textContent = 'Loading the islands';
  byId('metric').textContent = 'Preparing the renderer';
  bar.style.transform = 'scaleX(0)';
  document.body.classList.add('live');
  byId('stop').focus({ preventScroll: true });
  navigator.wakeLock
    ?.request('screen')
    .then((lock) => {
      if (session === active) session.wake = lock;
      else lock.release().catch(() => {});
    })
    .catch(() => {});
  const wait = () => {
    if (session !== active) return;
    try {
      const game = frame.contentWindow;
      if (game.document.querySelector('#veil.failed'))
        throw Error('The game could not load. Check the game folder and WebGL 2 support.');
      if (game.preloadStats && game.capture && game.lookAtPt) return drive(session, game);
      if (
        game.location.href !== 'about:blank' &&
        game.document.readyState === 'complete' &&
        !game.document.getElementById('veil')
      )
        throw Error('Keep the Device and Dreambound folders together and serve their parent folder.');
      setTimeout(wait, 150);
    } catch (err) {
      closeTest(err.message);
    }
  };
  wait();
}

byId('stop').onclick = () => closeTest('Stopped. No readings from the interrupted run were saved.');
document.addEventListener('visibilitychange', () => {
  if (document.hidden) closeTest('The tab went into the background. Keep it visible for the full test.');
});
window.addEventListener('resize', () => {
  if (active && active.portrait !== innerWidth < innerHeight)
    closeTest('The screen rotated. Run again in the new orientation.');
});
run.onclick = start;
run.disabled = location.protocol === 'file:';
