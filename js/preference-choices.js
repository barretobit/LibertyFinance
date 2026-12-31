/* ===== The choices of the settings (js/preference-choices.js) =====
 *
 * Draws the preferences of js/preferences.js as groups of buttons, on the settings page and in the
 * settings of the game: one list for both, so that neither has a choice the other one lacks.
 *
 *   <div data-choices="look"></div>   gets all of that part of PARTS
 *   <div data-choices="reset"></div>  gets the line that brings the original back
 *
 * A tap changes the preference at once; there is nothing to save. Every button shows what it does
 * with the preferences as they are now: a font in its letters, a look in its colours. Styles:
 * css/settings.css.
 */

const MaxPreferenceChoices = (() => {
  const { translate } = MaxLanguage;
  const { CHOICES, LOOKS } = MaxPreferences;
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

  // kind: how the options look: "segments" (words, one row), "chips" (words), "looks" (whole looks,
  // drawn small), "surfaces", "accents", "wallpapers". isWide: across both columns of a computer.
  // isComputerOnly: a phone has no room for it. Choices in an array of their own stand together.
  const PARTS = {
    look: [
      { key: 'look', name: translate('Ready-Made'), kind: 'looks', isWide: true },
      { key: 'theme', name: translate('Theme'), kind: 'segments', note: translate('Auto is light by day and dark by night, if this device is.') },
      { key: 'market', name: translate('Gains and Losses'), kind: 'chips' },
      { key: 'accent', name: translate('Accent'), kind: 'accents' },
      { key: 'surface', name: translate('Background'), kind: 'surfaces' },
      { key: 'wallpaper', name: translate('Wallpaper'), kind: 'wallpapers' },
      [
        { key: 'panels', name: translate('Cards'), kind: 'segments' },
        { key: 'corners', name: translate('Corners'), kind: 'segments' },
        { key: 'scanLines', name: translate('Scan Lines'), kind: 'segments', note: translate('Thin lines across the page, as on an old screen.') },
      ],
    ],
    reading: [
      { key: 'textSize', name: translate('Text Size'), kind: 'segments' },
      { key: 'font', name: translate('Font'), kind: 'chips' },
      { key: 'density', name: translate('Spacing'), kind: 'segments' },
      { key: 'letters', name: translate('Labels'), kind: 'segments' },
      { key: 'motion', name: translate('Movement'), kind: 'segments', note: translate('Still stops everything that moves.') },
      { key: 'menu', name: translate('Menu'), kind: 'segments', isComputerOnly: true },
      { key: 'width', name: translate('Page Width'), kind: 'segments', isComputerOnly: true },
      { key: 'ticket', name: 'Order Ticket', kind: 'segments', isComputerOnly: true },
    ],
    numbers: [
      { key: 'numbers', name: translate('Style'), kind: 'chips', note: translate('How numbers show, and how 12,500 or 12.500 is read when you type it.') },
      { key: 'cents', name: translate('Cents'), kind: 'segments' },
    ],
    dashboard: [
      { key: 'period', name: translate('Opens On'), kind: 'segments', note: translate('The period its cards show first.') },
    ],
  };

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(className, onClick, text) {
    const node = element('button', className, text);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
  }

  // ==================== Options drawn small ====================

  // A card with a chart, in the look of the element it is in.
  function smallCard() {
    const card = element('span', 'look-card');
    const chart = document.createElementNS(SVG_NAMESPACE, 'svg');
    chart.setAttribute('viewBox', '0 0 100 34');
    chart.setAttribute('preserveAspectRatio', 'none');
    const line = 'M0 28L14 22L26 25L40 14L54 18L70 8L84 11L100 3';
    [['look-card-area', line + 'V34H0Z'], ['look-card-line', line]].forEach(([className, path]) => {
      const drawn = document.createElementNS(SVG_NAMESPACE, 'path');
      drawn.setAttribute('class', className);
      drawn.setAttribute('d', path);
      chart.append(drawn);
    });
    card.append(element('span', 'look-card-figure', '4,280'), chart);
    return card;
  }

  // How the option of a kind is drawn: `picture` is the element that shows it, dressed in its look.
  const KINDS = {
    segments: { className: 'choice-segment' },
    chips: { className: 'choice-chip' },
    looks: { className: 'choice-tile', picture: () => { const picture = element('span', 'look-preview'); picture.append(smallCard()); return picture; } },
    surfaces: { className: 'choice-tile choice-tile-small', picture: () => { const picture = element('span', 'surface-preview'); picture.append(element('span', 'surface-preview-panel', 'Aa')); return picture; } },
    wallpapers: { className: 'choice-tile choice-tile-small', picture: () => element('span', 'look-preview wallpaper-preview') },
    accents: { className: 'choice-swatch' },
  };

  // ==================== Groups ====================

  // One group of buttons in `holder`; answers what shows the preferences in it. optionsNow(): the list
  // to pick from; choicesOf(option): what a tap changes; isPicked(option, preferences).
  function connectGroup(holder, { optionsNow, choicesOf, isPicked }) {
    const kind = KINDS[holder.dataset.kind];
    let shown = [];

    function build(options) {
      shown = options.map((option) => {
        const node = button(kind.className, () => MaxPreferences.change(choicesOf(option)));
        const picture = kind.picture ? kind.picture() : null;
        if (picture) {
          picture.dataset.option = option.id;
          node.append(picture);
        }
        if (holder.dataset.kind === 'accents') {
          node.style.setProperty('--swatch', option.color);
          node.setAttribute('aria-label', option.name);
          node.title = option.name;
        } else {
          node.append(element('span', 'choice-name', option.name));
          if (option.title) node.title = option.title;
          if (option.title && option.name.length <= 3) node.setAttribute('aria-label', option.title);
        }
        if (holder.dataset.preference === 'font') node.style.fontFamily = option.text;
        return { option, node, picture };
      });
      holder.replaceChildren(...shown.map(({ node }) => node));
    }

    return (preferences) => {
      const options = optionsNow();
      if (options.length !== shown.length || options.some((option, index) => option !== shown[index].option)) build(options);
      shown.forEach(({ option, node, picture }) => {
        node.setAttribute('aria-pressed', String(isPicked(option, preferences)));
        if (picture) MaxAppearance.dress(picture, MaxPreferences.previewOf(choicesOf(option)));
      });
    };
  }

  // The background is picked for the light or for the dark theme, whichever is on.
  const surfaceKey = () => MaxPreferences.scheme() + 'Surface';

  function connectChoice(holder, key) {
    if (key === 'look') {
      return connectGroup(holder, { optionsNow: () => LOOKS, choicesOf: (look) => look.choices, isPicked: (look, preferences) => MaxPreferences.lookOf(preferences) === look });
    }
    const keyNow = key === 'surface' ? surfaceKey : () => key;
    return connectGroup(holder, { optionsNow: () => CHOICES[keyNow()], choicesOf: (option) => ({ [keyNow()]: option.id }), isPicked: (option, preferences) => preferences[keyNow()] === option.id });
  }

  // ==================== What some choices have besides ====================

  // The name of the look that is on, and a new one by chance.
  function lookName() {
    const line = element('div', 'choice-line');
    const name = element('p', 'choice-note');
    name.setAttribute('role', 'status');
    line.append(name, button('home-panel-action', () => MaxPreferences.surprise(), translate('Surprise me')));
    return { node: line, show: (preferences) => { name.textContent = translate('Now: {look}', { look: MaxPreferences.nameOf(preferences) }); } };
  }

  function ownAccent() {
    const label = element('label', 'own-accent');
    const input = element('input');
    input.type = 'color';
    input.addEventListener('input', () => MaxPreferences.change({ accent: input.value }));
    label.append(input, element('span', null, translate('A color of your own')));
    return {
      node: label,
      show: ({ accent }) => {
        const listed = CHOICES.accent.find((option) => option.id === accent);
        input.value = listed ? listed.color : accent;
        label.classList.toggle('is-picked', !listed);
      },
    };
  }

  // Numbers as they will be written.
  function numberSample() {
    const node = element('p', 'number-sample');
    const { money, signedMoney, signedPercent } = MaxFormat;
    return { node, show: () => { node.textContent = [money(1234.56, 'CHF'), signedMoney(-98.7, 'CHF'), signedPercent(4.2)].join('   '); } };
  }

  // ==================== A choice, a part ====================

  // Each answers { node, shows }: the element, and what shows the preferences in it.
  function choice({ key, name, kind, note, isWide, isComputerOnly }) {
    const node = element('div', 'choice' + (isWide ? ' choice-wide' : '') + (isComputerOnly ? ' choice-computer' : ''));
    const heading = element('h3', 'setting-name', name);
    heading.id = 'choice-' + key;
    const holder = element('div', 'choice-options');
    Object.assign(holder.dataset, { preference: key, kind });
    holder.setAttribute('role', 'group');
    holder.setAttribute('aria-labelledby', heading.id);
    const before = key === 'look' ? lookName() : null;
    const after = key === 'accent' ? ownAccent() : null;
    node.append(heading, ...(note ? [element('p', 'choice-note', note)] : []), ...(before ? [before.node] : []), holder, ...(after ? [after.node] : []));
    return { node, shows: [connectChoice(holder, key), ...[before, after].filter(Boolean).map(({ show }) => show)] };
  }

  // Only what these preferences have: the order ticket is in the game, the dashboard is not.
  const isOffered = ({ key }) => key === 'look' || key === 'surface' || key in CHOICES;

  function part(name) {
    const parts = PARTS[name].map((entry) => {
      if (!Array.isArray(entry)) return isOffered(entry) ? choice(entry) : null;
      const together = entry.filter(isOffered).map(choice);
      const node = element('div', 'choice choice-group');
      node.append(...together.map((one) => one.node));
      return { node, shows: together.flatMap((one) => one.shows) };
    }).filter(Boolean);
    const sample = name === 'numbers' ? numberSample() : null;
    const node = element('div', 'choices');
    node.append(...parts.map((one) => one.node));
    return { nodes: sample ? [sample.node, node] : [node], shows: [...(sample ? [sample.show] : []), ...parts.flatMap((one) => one.shows)] };
  }

  // Back to how everything came, and back from there.
  function resetLine() {
    const node = element('div', 'setting');
    const line = element('div', 'setting-line');
    const text = element('div', 'setting-text');
    // The game has no dashboard, and is in English.
    const what = MaxPreferences.ORIGINAL.cards ? translate('Look, reading, numbers and dashboard, back to how they came.') : 'Look, reading and numbers, back to how they came.';
    const status = element('p', 'setting-value', what);
    status.setAttribute('role', 'status');
    text.append(element('h3', 'setting-name', translate('All Preferences')), status);
    let beforeReset = null;

    const reset = button('home-panel-action', () => {
      beforeReset = MaxPreferences.current();
      MaxPreferences.reset();
      say(true, translate('Everything is as it came.'));
    }, translate('Reset'));
    const undo = button('home-panel-action', () => {
      MaxPreferences.change(beforeReset);
      say(false, translate('Your preferences are back.'));
    }, translate('Undo'));
    undo.hidden = true;

    function say(isReset, message) {
      status.textContent = message;
      reset.hidden = isReset;
      undo.hidden = !isReset;
      (isReset ? undo : reset).focus();
    }

    line.append(text, reset, undo);
    node.append(line);
    return { nodes: [node], shows: [] };
  }

  // Fills every element with data-choices inside root. Answers:
  //   showPicked()   on a phone some groups are longer than the screen is wide: brings what is picked
  //                  into view. Works only once the page shows them.
  //   stop()         root goes away: nothing is shown in it any more.
  function fill(root) {
    const shows = [...root.querySelectorAll('[data-choices]')].flatMap((holder) => {
      const name = holder.dataset.choices;
      const { nodes, shows: own } = name === 'reset' ? resetLine() : part(name);
      holder.replaceChildren(...nodes);
      return own;
    });
    const show = (preferences) => shows.forEach((showOne) => showOne(preferences));
    const stop = MaxPreferences.onChange(show);
    show(MaxPreferences.current());

    function showPicked() {
      root.querySelectorAll('.choice-options').forEach((holder) => {
        const picked = holder.querySelector('[aria-pressed="true"]');
        if (!picked || holder.scrollWidth <= holder.clientWidth) return;
        const [outer, inner] = [holder.getBoundingClientRect(), picked.getBoundingClientRect()];
        holder.scrollLeft += inner.left + inner.width / 2 - (outer.left + outer.width / 2);
      });
    }

    return { showPicked, stop };
  }

  return { PARTS, fill };
})();
