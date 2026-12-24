/* ===== The window to change the look of the game (max/js/game-appearance.js) =====
 *
 * Shows the lists of js/appearance-options.js. Every pick goes to MaxAppearanceStore, which dresses
 * the page at once; the window stands at the side (below, on a phone) so the game stays in sight.
 */

const GameAppearance = (() => {
  const { make, draw, picker, note } = GameElements;
  const { LISTS, LOOKS } = MaxAppearanceOptions;

  let groups;
  let cards;
  let ownColor;
  let nameLine;

  // ----- What is picked now -----

  function refresh() {
    const appearance = MaxAppearanceStore.current();
    const look = MaxAppearance.lookOf(appearance);
    for (const [key, group] of Object.entries(groups)) group.show(appearance[key]);
    for (const card of cards.children) card.setAttribute('aria-pressed', String(Boolean(look) && card.dataset.look === look.id));
    ownColor.value = MaxAppearance.accentColor(appearance);
    ownColor.parentElement.classList.toggle('appearance-own-picked', appearance.accent === ownColor.value);
    nameLine.textContent = MaxAppearance.nameOf(appearance);
  }

  function pick(choices) {
    MaxAppearanceStore.change(choices);
    refresh();
  }

  // ----- Looks -----

  // A chart as small as a stamp: a line in the accent, days that rose and fell.
  function preview() {
    const candle = (x, high, low, top, bottom, isUp) => draw('g', { class: isUp ? 'game-candle-up' : 'game-candle-down' },
      draw('line', { x1: x, x2: x, y1: high, y2: low }), draw('rect', { x: x - 3, y: top, width: 6, height: bottom - top }));
    return draw('svg', { viewBox: '0 0 104 40', 'aria-hidden': 'true' },
      draw('path', { class: 'game-chart-line', d: 'M2 31L16 25L28 28L42 16L54 20' }),
      candle(66, 14, 34, 19, 30, true), candle(78, 10, 28, 14, 24, false), candle(90, 4, 24, 8, 19, true));
  }

  // Each card wears its look, with the same variables as the page.
  function lookCard(look) {
    const card = make('button', { class: 'appearance-look', 'data-look': look.id, onclick: () => pick(look.choices) },
      preview(), make('span', { text: look.name }));
    MaxAppearance.dress(card, { ...MaxAppearanceOptions.DEFAULT, ...look.choices });
    return card;
  }

  // ----- Colours, type and layout -----

  // style: (option) => what one button shows of its option, as CSS.
  function group(key, label, { style, className = '', isOnlyWide = false, extra } = {}) {
    const buttons = picker(label, LISTS[key].map((option) => ({ value: option.id, label: option.name, title: option.title, style: style && style(option) })), null, (value) => pick({ [key]: value }), ('game-picker ' + className).trim());
    groups[key] = buttons;
    return make('div', { class: 'game-field' + (isOnlyWide ? ' game-wide-only' : '') }, make('span', { class: 'game-field-label', text: label }), buttons, extra);
  }

  function accents() {
    ownColor = make('input', {
      type: 'color', 'aria-label': 'A color of your own',
      // The page follows while the color is being moved; the window only once it is picked.
      oninput: () => MaxAppearanceStore.change({ accent: ownColor.value }),
      onchange: () => pick({ accent: ownColor.value }),
    });
    const field = group('accent', 'ACCENT', { className: 'appearance-swatches', style: (option) => 'background-color: ' + option.color });
    for (const [index, button] of [...groups.accent.children].entries()) {
      const { name } = LISTS.accent[index];
      button.textContent = '';
      button.title = name;
      button.setAttribute('aria-label', name);
    }
    field.append(make('label', { class: 'appearance-own' }, ownColor, make('span', { text: 'A color of your own' })));
    return field;
  }

  function section(title, action, ...children) {
    return make('section', { class: 'appearance-section' }, make('div', { class: 'appearance-section-head' }, make('h3', { class: 'game-subtitle', text: title }), action), ...children);
  }

  function open() {
    groups = {};
    nameLine = make('p', { class: 'appearance-name', role: 'status' });
    cards = make('div', { class: 'appearance-looks', role: 'group', 'aria-label': 'Looks' }, LOOKS.map(lookCard));
    const content = make('div', { class: 'game-dialog-body' },
      section('LOOKS', make('button', { class: 'game-link', text: 'SURPRISE ME', onclick: () => pick(MaxAppearance.surprise(MaxAppearanceStore.current())) }), nameLine, cards),
      section('COLORS', null,
        group('surface', 'BACKGROUND', { className: 'appearance-chips', style: (option) => 'background-color: ' + option.background + '; border-color: ' + option.line + '; color: ' + option.text }),
        accents(),
        group('market', 'GAINS AND LOSSES')),
      section('TYPE AND LAYOUT', null,
        group('font', 'FONT', { className: 'appearance-chips', style: (option) => 'font-family: ' + option.text }),
        group('textSize', 'TEXT SIZE'),
        group('wallpaper', 'WALLPAPER'),
        group('panels', 'PANELS'),
        group('density', 'SPACE'),
        group('corners', 'CORNERS'),
        group('scanLines', 'SCAN LINES'),
        group('menu', 'MENU', { isOnlyWide: true }),
        group('ticket', 'ORDER TICKET', { isOnlyWide: true }),
        group('width', 'PAGE WIDTH', { isOnlyWide: true })),
      make('div', { class: 'game-actions' }, make('button', { class: 'game-button', text: 'BACK TO THE ORIGINAL', onclick: () => {
        MaxAppearanceStore.reset();
        refresh();
      } })),
      note('Kept in this browser only.'));
    refresh();
    GameActions.openDialog('YOUR LOOK', content, 'appearance-window');
  }

  return { open };
})();
