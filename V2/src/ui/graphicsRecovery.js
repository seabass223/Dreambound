// Mobile browsers can reclaim a tab's WebGL resources without discarding
// its JS state. Keep the current puzzle, seat, held doors and camera alive.
// Three recreates buffers on demand. The game owns the content of render
// targets and has to regenerate that content after restoration.
export function watchGraphics(canvas) {
  let waiting = null,
    resolve,
    notice,
    timer;
  const state = {
    get lost() {
      return !!waiting;
    },
    get ready() {
      return waiting;
    },
    onLoss: null,
    onReturn: null,
  };

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    if (waiting) return;
    waiting = new Promise((done) => {
      resolve = done;
    });
    notice = document.createElement('div');
    notice.id = 'graphics-recovery';
    notice.setAttribute('role', 'status');
    notice.textContent = 'Restoring graphics…';
    document.body.appendChild(notice);
    // Recovery timing is at the discretion of the browser. Never reload
    // automatically, even when an offline player has no recent save.
    timer = setTimeout(() => {
      const action = document.createElement('button');
      action.textContent = 'Reload game';
      action.onclick = () => location.reload();
      notice.appendChild(action);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    }, 15000);
    state.onLoss?.();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (!waiting) return;
    clearTimeout(timer);
    notice.remove();
    notice = null;
    resolve();
    waiting = null;
    state.onReturn?.();
  });
  return state;
}
