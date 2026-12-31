/* ===== The preferences in the login (js/preferences-sync.js) =====
 *
 * js/preferences.js puts on what this browser has kept, before the page is drawn. This script then
 * asks the API what the login has, so that a change made on one device shows on all of them. The
 * account (/style) and the game (/game/style) each have their own.
 *
 *   - A change is on at once and is saved a moment later. Until the API has it, it counts as waiting:
 *     without a connection, or when the page is left too soon, the next page saves it.
 *   - Something waiting here goes before what the login has.
 *   - Choices from before version 2.35 were never in a login: the first device that has some saves them.
 *   - The language is one of the account's choices. The one of the login goes before what this browser
 *     had (js/language.js), except one that was picked in this visit, or before creating the account.
 *
 * Nothing here is worth a message: whatever fails, the page has the look this browser kept.
 */

const MaxPreferencesSync = (() => {
  const isGame = document.documentElement.dataset.app === 'game';
  const PATH = isGame ? '/game/style' : '/style';
  // There js/app.js calls signedIn().
  const isSignInPage = Boolean(document.getElementById('form-login'));
  // Somebody trying out looks makes many changes: the last one is saved.
  const SAVE_AFTER = 800;
  // Signing in waits this long for the look, not longer.
  const SIGN_IN_WAITS = 1500;

  let timer = 0;
  // One call after the other, so that an older change never arrives last.
  let queue = Promise.resolve();

  async function saveWaiting() {
    if (!ApiClient.hasSession() || !MaxPreferences.isWaiting()) return;
    const sent = MaxPreferences.current();
    await ApiClient.request('PUT', PATH, sent);
    // Changed again meanwhile: that is still waiting, for its own turn.
    if (MaxPreferences.current() === sent) MaxPreferences.markSaved();
  }

  // Answers once everything waiting was sent, or could not be.
  function save() {
    clearTimeout(timer);
    queue = queue.then(saveWaiting).catch(() => {});
    return queue;
  }

  // The page in the language of the login. isNewLogin: it was created a moment ago.
  async function matchLanguage(isNewLogin) {
    if (isGame) return;
    const { language } = MaxPreferences.current();
    const pickedHere = MaxLanguage.picked();
    if (pickedHere && pickedHere !== language && (isNewLogin || MaxLanguage.isWaiting())) {
      MaxPreferences.change({ language: pickedHere });
      await save();
    } else if (language && (await MaxLanguage.follow(language)) && !isSignInPage) {
      location.reload();
    }
    MaxLanguage.markSaved();
  }

  async function load(isNewLogin = false) {
    if (!ApiClient.hasSession()) return;
    if (MaxPreferences.isWaiting()) return save();
    try {
      const style = await ApiClient.request('GET', PATH);
      // Changed here while the answer was on its way.
      if (MaxPreferences.isWaiting()) return;
      const isNew = Object.keys(style || {}).length === 0;
      if (isNew && MaxPreferences.markNeverSaved()) await save();
      else MaxPreferences.takeOver(style);
      await matchLanguage(isNewLogin);
    } catch (error) {
      // as this browser kept it
    }
  }

  // Right after signing in: with the look of this login to the next page. What the login before
  // left waiting in this browser is not for this one.
  function signedIn(isNewLogin) {
    MaxPreferences.dropWaiting();
    return Promise.race([load(isNewLogin), new Promise((resolve) => setTimeout(resolve, SIGN_IN_WAITS))]);
  }

  MaxPreferences.onChange((preferences, isOwnChange) => {
    if (!isOwnChange) return;
    clearTimeout(timer);
    timer = setTimeout(save, SAVE_AFTER);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save();
  });
  window.addEventListener('online', save);

  if (!isSignInPage) load();

  return { save, signedIn };
})();
