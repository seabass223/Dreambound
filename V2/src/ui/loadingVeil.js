import { launchUI } from './launch.js';
import { storageKey } from '../core/storage.js';
// Measure the work done at each stage and use the last complete trip
// through the loader to smooth the next. During a synchronous section a
// compositor transition advances the fill as the work is being done.

const KEY = storageKey('dreambound.loadProfile.v2');
const N = 40;   // the stored curve: time fraction at progress 0, 1/N, ..., 1

// Stages by progress (main.js: models to 0.1, the build to 0.55, then render/preload.js's phases in its shares).
const STAGES = [
  [0.1, 'Loading models'],
  [0.55, 'Building the sea stacks'],
  [.61, 'Preparing the sky'],
  [.66, 'Tuning the soundscape'],
  [.85, 'Drawing the first view'],
  [.97, 'Capturing reflections'],
  [1.01, 'Waking up'],
];

// The controls, as [what, keys...] (a key "Click" or "Mouse" is a word, not a key cap).
const CONTROLS = [
  ['Move', 'W', 'A', 'S', 'D'],
  ['Look', 'Mouse'],
  ['Run', 'Shift'],
  ['Interact', 'Click', 'E', 'Space'],
  ['Menu', 'M'],
  ['Free the mouse', 'Esc'],
  ['Screenshot', 'F7'],
];

const load = () => {
  try {
    const p = JSON.parse(localStorage.getItem(KEY));
    if (p && Array.isArray(p.curve) && p.curve.length === N + 1 && p.total > 0) return p;
  } catch { /* none, or storage blocked */ }
  return null;
};

export function createLoadingVeil(veil, t0, resume, input) {
  const wrap = veil.querySelector('.load');
  const begin = veil.querySelector('.begin');
  const controls = document.createElement('div');
  controls.className = 'controls';
  controls.setAttribute('aria-label', 'Controls');
  for (const [what, ...keys] of CONTROLS) {
    const row = document.createElement('div');
    const label = document.createElement('span');
    label.textContent = what;
    const ks = document.createElement('p');
    ks.className = 'keys';
    ks.style.margin = '0';
    keys.forEach((k, i) => {
      if (i && what === 'Interact') { const sep = document.createElement('span'); sep.className = 'sep'; sep.textContent = '/'; ks.appendChild(sep); }
      const el = document.createElement(k === 'Mouse' || k === 'Click' ? 'b' : 'kbd');
      if (el.tagName === 'B') { el.className = 'word'; el.style.fontWeight = '500'; }
      el.textContent = k;
      ks.appendChild(el);
    });
    row.append(label, ks);
    controls.appendChild(row);
  }
  launchUI(controls, resume, input);
  const fill = wrap.querySelector('.fill'), stageEl = wrap.querySelector('.stage'), etaEl = wrap.querySelector('.eta');

  const prof = load();
  // Time fraction at progress p: the last load's curve, or (the first time) a guess from typical shares.
  const timeAt = (p) => {
    p = Math.min(1, Math.max(0, p));
    if (!prof) return p < 0.1 ? p * 1.2 : p < 0.55 ? 0.12 + (p - 0.1) / 0.45 * 0.18 : 0.3 + (p - 0.55) / 0.45 * 0.7;
    const x = p * N, i = Math.min(N - 1, Math.floor(x));
    return prof.curve[i] + (prof.curve[i + 1] - prof.curve[i]) * (x - i);
  };
  const marks = [[0, 0]];
  // The whole load's expected length: the last load's, leaning more on this one's own pace the further it gets. The
  // first time (no history) there is no honest estimate until the preload is under way.
  const expectTotal = (now, tf) => {
    if (prof) return tf > 0.02 ? prof.total * (1 - tf) + (now / tf) * tf : prof.total;
    return p >= 0.6 && tf > 0 ? now / tf : null;
  };
  let p = 0, eta = null, etaAt = 0, shown = 0;

  const stage = (q) => STAGES.find(([end]) => q < end)[1];
  const setFill = (f, secs = 0.35) => {
    shown = Math.max(shown, f);
    fill.style.transition = `transform ${secs.toFixed(2)}s linear`;
    fill.style.transform = `scaleX(${shown.toFixed(4)})`;
  };
  const writeEta = () => {
    if (eta == null) { etaEl.textContent = Math.round(shown * 100) + '%'; return; }
    const left = Math.max(0, eta - (performance.now() - etaAt) / 1000);
    etaEl.textContent = left < 1.5 ? 'almost ready' : `about ${Math.round(left)} s left`;
  };
  const timer = setInterval(writeEta, 250);

  const api = {
    // Real progress reached.
    progress(q, caption) {
      if (q < p) return;
      p = q;
      const now = performance.now() - t0;
      marks.push([p, now]);
      const tf = timeAt(p);
      setFill(tf);
      stageEl.textContent = caption || stage(p);
      const total = expectTotal(now, tf);
      // Driver link times vary widely. Show measured progress through
      // the materials until we have this device's own timing curve.
      if (caption && !prof) eta = null;
      else if (total) { eta = Math.max(0, (total - now) / 1000); etaAt = performance.now(); }
      writeEta();
    },
    // About to block the main thread until progress q: let the fill glide there over the expected time.
    glide(q, caption) {
      const now = performance.now() - t0, tf = timeAt(p);
      const total = expectTotal(now, tf) ?? 12000;
      setFill(timeAt(q), Math.max(0.2, (timeAt(q) - tf) * total / 1000));
      stageEl.textContent = caption || stage(q - 1e-6);
    },
    ready() {
      clearInterval(timer);
      api.progress(1);
      etaEl.textContent = '';
      veil.classList.add('ready');
      wrap.hidden = true; begin.hidden = false;
      // Keep this load's curve for the next one.
      const total = performance.now() - t0;
      const curve = [];
      for (let k = 0; k <= N; k++) {
        const q = k / N;
        let j = 1;
        while (j < marks.length - 1 && marks[j][0] < q) j++;
        const [p0, a] = marks[j - 1], [p1, b] = marks[j];
        curve.push(Math.min(1, (p1 > p0 ? a + (b - a) * (q - p0) / (p1 - p0) : b) / total));
      }
      for (let k = 1; k <= N; k++) curve[k] = Math.max(curve[k], curve[k - 1]);
      curve[N] = 1;
      try { localStorage.setItem(KEY, JSON.stringify({ total, curve })); } catch { /* storage blocked */ }
    },
  };
  stageEl.textContent = STAGES[0][1];
  if (prof) { eta = prof.total / 1000; etaAt = performance.now(); }
  writeEta();
  return api;
}
