const n = navigator;
const ios = /iPhone|iPad|iPod/i.test(n.userAgent) || (n.platform === 'MacIntel' && n.maxTouchPoints > 1);
export const mobile = !!(ios || n.userAgentData?.mobile || /Android|Mobi/.test(n.userAgent));
const installed =
  n.standalone ||
  ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].some(
    (m) => matchMedia('(display-mode: ' + m + ')').matches
  );
export const touch = mobile || matchMedia('(pointer:coarse)').matches;
export function launchUI(controls, resume, input) {
  const $ = (id) => document.getElementById(id);
  const dialog = $('guide'),
    body = dialog.firstElementChild;
  const show = (html) => {
    body.innerHTML = html;
    if (!dialog.open) dialog.showModal();
    body.firstElementChild.tabIndex = -1;
    body.firstElementChild.focus({ preventScroll: true });
    dialog.scrollTop = 0;
  };
  $('how').onclick = () => {
    show(
      '<h2>Controls</h2><p>Explore the five islands. Look for small details and keep notes. Save your progress in the Game menu.</p>'
    );
    if (touch)
      body.insertAdjacentHTML(
        'beforeend',
        '<p>Move with the left stick. Push to its edge to run. Drag the view to look around. Aim the centre dot and tap the diamond to interact. Hold it while dragging to turn a wheel.</p>'
      );
    else body.append(controls);
    body.insertAdjacentHTML(
      'beforeend',
      '<p><b>Controller</b> &nbsp;Move and look with the sticks. Hold either bumper to run. Use A or the right trigger to interact. Press Menu to pause. Navigate with the D-pad, A to select and B to go back. At the terminal, X deletes and Y submits.</p>'
    );
  };
  const expand = $('expand');
  expand.hidden = !mobile || installed;
  const active = () => document.fullscreenElement || document.webkitFullscreenElement;
  const sync = () => (expand.querySelector('span').textContent = active() ? 'Exit Full Screen' : 'Full Screen');
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('webkitfullscreenchange', sync);
  expand.onclick = async () => {
    try {
      const root = document.documentElement;
      if (active()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else {
        if (document.fullscreenEnabled === false && !document.webkitFullscreenEnabled) throw Error();
        await (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
      }
      sync();
    } catch {
      show(
        '<h2>Full Screen</h2>' +
          (input.padMode && (document.fullscreenEnabled || document.webkitFullscreenEnabled)
            ? '<p>Tap Full Screen directly on the title screen. This browser needs a touch to enter full screen.</p>'
            : ios
              ? '<p>In Safari, tap <svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="10" rx="2"/><path d="M3 17h18M3 21h18"/></svg> Page Menu beside the address bar. Choose Hide Toolbar, sometimes under ••• More. Turn sideways for a wider view.</p><details><summary>Add to Home Screen</summary>Tap Share, then Add to Home Screen. Enable Open as Web App if offered, then tap Add.</details>'
              : '<p>Open the game in a regular browser tab and tap Full Screen again. You can also play in this window.</p>')
      );
    }
  };
  const begin = document.querySelector('.begin');
  begin.textContent = resume ? 'Continue' : 'Begin dream';
  begin.onclick = () => input.begin(!touch && !input.padMode);
  addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !input.started && !dialog.open && e.target === document.body && !begin.hidden)
      begin.click();
  });
}
