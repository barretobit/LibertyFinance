/* ===== Pull to refresh (dashboard.html and the other pages) =====
 *
 * A browser tab on a phone has its own pull to refresh, which loads the page again. The
 * installed app (Android and iPhone) has none: there, pulling the page down from the top
 * calls the page's refresh, like the browser would. A page turns it on with
 * MaxPullRefresh.enable({ refresh, isBusy }):
 *   - refresh: fetches the data again; a promise that settles once the page is drawn
 *   - isBusy: true while the page loads or saves; a pull does nothing then
 *
 * A round badge (.pull-refresh in css/app.css) slides down from the top edge with the
 * finger, half as far as the finger moves. Let go once it has travelled PULL_TRIGGER
 * pixels and it spins until refresh settles; let go before and it slides back.
 */

const MaxPullRefresh = (() => {
  const PULL_RESISTANCE = 0.5;
  const PULL_TRIGGER = 70;
  const PULL_MAX = 110;

  function isInstalledApp() {
    return navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  }

  function createIndicator() {
    const indicator = document.createElement('div');
    indicator.className = 'pull-refresh';
    indicator.setAttribute('aria-hidden', 'true');
    const icon = document.createElement('span');
    icon.className = 'pull-refresh-icon';
    icon.textContent = '\u21bb';
    indicator.append(icon);
    document.body.append(indicator);
    return indicator;
  }

  function enable({ refresh, isBusy = () => false }) {
    const indicator = createIndicator();
    // While a finger pulls the page down from the top: where it started and how far the
    // badge has travelled. null otherwise.
    let pull = null;
    let refreshing = false;

    // Moves the badge `distance` pixels down; 0 hides it. dragging: follows the finger with no easing.
    function showPull(distance, { dragging = false } = {}) {
      indicator.style.setProperty('--pull-distance', distance + 'px');
      indicator.style.setProperty('--pull-rotation', distance * 3 + 'deg');
      indicator.classList.toggle('pull-refresh-active', distance > 0);
      indicator.classList.toggle('pull-refresh-dragging', dragging);
      indicator.classList.toggle('pull-refresh-ready', distance >= PULL_TRIGGER);
    }

    function onPullStart(event) {
      pull = null;
      if (refreshing || isBusy() || event.touches.length !== 1 || window.scrollY > 0 || !isInstalledApp()) return;
      const touch = event.touches[0];
      pull = { startX: touch.clientX, startY: touch.clientY, distance: 0 };
    }

    function onPullMove(event) {
      if (!pull) return;
      const touch = event.touches[0];
      const down = touch.clientY - pull.startY;
      const across = Math.abs(touch.clientX - pull.startX);
      if (pull.distance === 0) {
        // Before the badge shows: a finger moving up scrolls the page, one moving sideways
        // is not a pull, and the page may have scrolled since the touch began.
        if (down < 0 || across > down || window.scrollY > 0) {
          pull = null;
          return;
        }
        if (down === 0) return;
      }
      // The page stays still (no bounce or stretch at the top) while the badge moves.
      if (event.cancelable) event.preventDefault();
      pull.distance = Math.min(PULL_MAX, Math.max(0, down * PULL_RESISTANCE));
      showPull(pull.distance, { dragging: true });
    }

    async function onPullEnd() {
      if (!pull) return;
      const ready = pull.distance >= PULL_TRIGGER && !refreshing && !isBusy();
      pull = null;
      if (!ready) return showPull(0);
      // The badge stays in view and spins until the page has loaded.
      refreshing = true;
      showPull(PULL_TRIGGER);
      indicator.classList.add('pull-refresh-loading');
      try {
        await refresh();
      } finally {
        refreshing = false;
        indicator.classList.remove('pull-refresh-loading');
        showPull(0);
      }
    }

    function onPullCancel() {
      if (!pull) return;
      pull = null;
      showPull(0);
    }

    document.addEventListener('touchstart', onPullStart, { passive: true });
    // Not passive: a pull stops the page from scrolling.
    document.addEventListener('touchmove', onPullMove, { passive: false });
    document.addEventListener('touchend', onPullEnd);
    document.addEventListener('touchcancel', onPullCancel);
  }

  return { enable, PULL_TRIGGER };
})();
