/* ===== Max management page (mgmt.html) =====
 *
 * Three tabs: the status of Liberty Finance (js/status.js), its statistics (js/stats.js) and the
 * status of Randata (js/randata.js). The address says which one is open (mgmt.html#stats), so a
 * reload or a bookmark opens the same; without it, the first. A tab asks for its data when it is
 * first opened. Without a session: the sign in page.
 */

(() => {
  const SIGN_IN_PAGE = 'sign-in.html';
  const TABS = { status: MaxStatusTab, stats: MaxStatsTab, randata: MaxRandataTab };

  const buttons = [...document.querySelectorAll('[data-tab]')];
  let openName = null;

  function open(name) {
    if (name === openName) return;
    openName = name;
    for (const button of buttons) {
      const isOpen = button.dataset.tab === name;
      button.setAttribute('aria-selected', String(isOpen));
      button.tabIndex = isOpen ? 0 : -1;
      document.getElementById('panel-' + button.dataset.tab).hidden = !isOpen;
    }
    TABS[name].open();
  }

  function openFromAddress() {
    const name = location.hash.slice(1);
    open(Object.hasOwn(TABS, name) ? name : 'status');
  }

  // Tabs do not add to the browser's history: Back leaves the page.
  function pick(name) {
    history.replaceState(null, '', '#' + name);
    open(name);
  }

  if (!ApiClient.hasSession()) return location.replace(SIGN_IN_PAGE);

  buttons.forEach((button, index) => {
    button.addEventListener('click', () => pick(button.dataset.tab));
    button.addEventListener('keydown', (event) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const next = buttons[(index + step + buttons.length) % buttons.length];
      next.focus();
      pick(next.dataset.tab);
    });
  });
  window.addEventListener('hashchange', openFromAddress);
  MaxPullRefresh.enable({ refresh: () => TABS[openName].refresh(), isBusy: () => TABS[openName].isBusy() });

  openFromAddress();
})();
