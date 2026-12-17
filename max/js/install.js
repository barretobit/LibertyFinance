/* ===== Install Max as an app =====
 *
 * Registers the service worker (sw.js: Max opens even without a connection) and offers
 * to install Max on the Home Screen or desktop:
 *   - Chrome, Edge, Samsung Internet (Android, Windows, macOS): an INSTALL APP button
 *     that opens the browser's own install dialog
 *   - iPhone and iPad: a tip, as Safari has no install dialog (Share, Add to Home Screen)
 * Once Max runs as an installed app, none of this shows, and neither does the link back
 * to the app chooser: the installed app is Max only.
 */

(() => {
  const IOS_TIP_HIDDEN_STORAGE = 'liberty-finance-max-ios-tip-hidden';
  const installButton = document.getElementById('install-button');
  const iosTip = document.getElementById('ios-install-hint');
  const changeAppLink = document.getElementById('change-app-link');

  // The browser's install dialog, kept until the button asks for it.
  let installPrompt = null;

  const isInstalledApp = () => navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;

  // iPadOS presents itself as a Mac; a Mac has no touch screen.
  const isIphoneOrIpad = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function readFlag(key) {
    try {
      return localStorage.getItem(key) === 'true';
    } catch (storageError) {
      return false;
    }
  }

  function saveFlag(key) {
    try {
      localStorage.setItem(key, 'true');
    } catch (storageError) {
      // shown again next time
    }
  }

  // ==================== Install button and tip ====================

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    installButton.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    installButton.hidden = true;
  });

  installButton.addEventListener('click', async () => {
    const prompt = installPrompt;
    if (!prompt) return;
    // A dialog can be shown only once: the browser sends a new event if it may ask again.
    installPrompt = null;
    installButton.hidden = true;
    await prompt.prompt();
  });

  document.getElementById('ios-install-dismiss').addEventListener('click', () => {
    iosTip.hidden = true;
    saveFlag(IOS_TIP_HIDDEN_STORAGE);
  });

  if (isInstalledApp()) {
    changeAppLink.hidden = true;
  } else if (isIphoneOrIpad && !readFlag(IOS_TIP_HIDDEN_STORAGE)) {
    iosTip.hidden = false;
  }

  // ==================== Service worker ====================

  // sw.js sits in max/, so it only ever handles Max's pages: Luc is outside its scope.
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {
        // Max still works online without it.
      });
    });
  }
})();
