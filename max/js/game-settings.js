/* ===== The settings of the game (max/js/game-settings.js) =====
 *
 * A window at the side (below, on a phone), so that the game stays in sight while it changes. The
 * choices are those of the profiles (js/preference-choices.js); js/preferences.js keeps the game's own.
 * Works without the server.
 */

const GameSettings = (() => {
  const { make, note } = GameElements;

  function section(title, part) {
    return make('section', { class: 'game-settings-part' }, make('h3', { class: 'game-panel-title', text: title }), make('div', { 'data-choices': part }));
  }

  function open() {
    const content = make('div', { class: 'game-settings-body' },
      section('Look', 'look'),
      section('Reading and layout', 'reading'),
      section('Numbers', 'numbers'),
      make('div', { 'data-choices': 'reset' }),
      note('Saved in your login: the same on all your devices. Your profiles have the same choices, and keep their own.'));
    const dialog = GameActions.openDialog('Settings', content, 'game-settings');
    const { showPicked, stop } = MaxPreferenceChoices.fill(content);
    dialog.addEventListener('close', stop);
    showPicked();
  }

  return { open };
})();
