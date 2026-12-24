/* ===== The look the player picked (max/js/appearance-store.js) =====
 *
 * Kept in this browser only. The page loads this file in its head, so the look is on before
 * anything is drawn. Keeping it in the account later means changing read() and keep() only.
 */

const MaxAppearanceStore = (() => {
  const KEY = 'liberty-finance-max-game-appearance';
  const listeners = new Set();
  let current = MaxAppearance.normalize(read());

  function read() {
    try {
      return JSON.parse(localStorage.getItem(KEY));
    } catch (storageError) {
      return null;
    }
  }

  function keep() {
    try {
      localStorage.setItem(KEY, JSON.stringify(current));
    } catch (storageError) {
      // for this visit only
    }
  }

  // choices: the ids that change, for example { corners: 'sharp' }.
  function change(choices) {
    current = MaxAppearance.normalize({ ...current, ...choices });
    keep();
    MaxAppearance.dressPage(current);
    for (const listener of listeners) listener(current);
  }

  // Called after every change, for what CSS alone cannot redraw.
  function onChange(listener) {
    listeners.add(listener);
  }

  MaxAppearance.dressPage(current);
  return { current: () => current, change, reset: () => change(MaxAppearanceOptions.DEFAULT), onChange };
})();
