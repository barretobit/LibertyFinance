/* ===== Install Max as an app =====
 *
 * Registers the service worker (sw.js: Max opens even without a connection) and, on
 * phones and tablets only, offers to install Max on the Home Screen. Only the sign in
 * page (index.html) has the offer:
 *   - Android (Chrome, Edge, Samsung Internet): an INSTALL APP button that opens the
 *     browser's own install dialog
 *   - iPhone and iPad: a tip, as Safari has no install dialog (Share, Add to Home Screen)
 * Computers get no offer (their browser menu still has one).
 * Once Max runs as an installed app, none of this shows, and neither does the link back
 * to the app chooser: the installed app is Max only.
 */

(() => {
  const IOS_TIP_HIDDEN_STORAGE = 'liberty-finance-max-ios-tip-hidden';
  // On the sign in page only; home and dashboard have the change app link alone.
  const installButton = document.getElementById('install-button');
  const iosTip = document.getElementById('ios-install-hint');
  const iosTipDismiss = document.getElementById('ios-install-dismiss');
  const changeAppLink = document.getElementById('change-app-link');

  // The browser's install dialog, kept until the button asks for it.
  let installPrompt = null;

  const isInstalledApp = () => navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;

  // iPadOS presents itself as a Mac; a Mac has no touch screen.
  const isIphoneOrIpad = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  // Android phones and tablets name Android; other phone browsers say Mobile. A computer
  // with a touch screen (Windows, Chromebook) names neither, so it counts as a computer.
  const isPhoneOrTablet =
    isIphoneOrIpad || /Android|Mobi/i.test(navigator.userAgent) || Boolean(navigator.userAgentData && navigator.userAgentData.mobile);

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

  if (isInstalledApp() && changeAppLink) changeAppLink.hidden = true;

  // ==================== Install button and tip: phones and tablets ====================

  if (isPhoneOrTablet) {
    window.addEventListener('beforeinstallprompt', (event) => {
      // No browser banner on any page: the sign in page offers installing with its button.
      event.preventDefault();
      installPrompt = event;
      if (installButton) installButton.hidden = false;
    });

    window.addEventListener('appinstalled', () => {
      installPrompt = null;
      if (installButton) installButton.hidden = true;
    });

    if (installButton) {
      installButton.addEventListener('click', async () => {
        const prompt = installPrompt;
        if (!prompt) return;
        // A dialog can be shown only once: the browser sends a new event if it may ask again.
        installPrompt = null;
        installButton.hidden = true;
        await prompt.prompt();
      });
    }

    if (iosTip && iosTipDismiss) {
      iosTipDismiss.addEventListener('click', () => {
        iosTip.hidden = true;
        saveFlag(IOS_TIP_HIDDEN_STORAGE);
      });
      if (isIphoneOrIpad && !isInstalledApp() && !readFlag(IOS_TIP_HIDDEN_STORAGE)) iosTip.hidden = false;
    }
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
