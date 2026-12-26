/* ===== Small helpers to build the game's pages (js/game-elements.js) =====
 *
 * make('button', { class: 'game-button', text: 'Buy', onclick: buy }, ...children)
 * Text is always written as text, never as HTML, and labels in Title Case: a look with labels in
 * capitals gets them from css/game.css.
 */

const GameElements = (() => {
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

  function apply(node, attributes, children) {
    for (const [name, value] of Object.entries(attributes || {})) {
      if (value === undefined || value === null || value === false) continue;
      if (name === 'text') node.textContent = value;
      else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
      else node.setAttribute(name, value === true ? '' : String(value));
    }
    node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
    return node;
  }

  function make(tagName, attributes, ...children) {
    const node = apply(document.createElement(tagName), attributes, children);
    if (tagName === 'button' && !node.hasAttribute('type')) node.type = 'button';
    return node;
  }

  function draw(tagName, attributes, ...children) {
    return apply(document.createElementNS(SVG_NAMESPACE, tagName), attributes, children);
  }

  // A number coloured by its sign: the sign is in the text too, so colour is never the only hint.
  function toned(text, value, tagName = 'span', className = '') {
    return make(tagName, { class: (className + ' game-tone-' + GameFormat.tone(value)).trim(), text });
  }

  // A row of buttons of which one is picked. options: [{ value, label, title, disabled, style }].
  function picker(label, options, picked, onPick, className = 'game-picker') {
    const root = make('div', { class: className, role: 'group', 'aria-label': label });
    function show(value) {
      for (const button of root.children) button.setAttribute('aria-pressed', String(button.dataset.value === String(value)));
    }
    root.append(...options.map((option) => make('button', {
      class: 'game-pick', 'data-value': option.value, title: option.title, disabled: option.disabled, style: option.style, text: option.label,
      onclick: () => {
        show(option.value);
        onPick(option.value);
      },
    })));
    show(picked);
    root.show = show;
    return root;
  }

  // A label over its field.
  function field(label, input, hint) {
    return make('label', { class: 'game-field' }, make('span', { class: 'game-field-label', text: label }), input, hint ? make('small', { class: 'game-hint', text: hint }) : null);
  }

  // Name and value rows. rows: [[name, value or node, className]].
  function figures(rows, className = 'game-figures') {
    return make('dl', { class: className }, rows.filter(Boolean).map(([name, value, rowClass]) => make('div', { class: rowClass },
      make('dt', { text: name }), make('dd', {}, value))));
  }

  // columns: [{ label, title, class }], rows: arrays of cells (text or nodes) or { cells, class, onclick, current }.
  function table(columns, rows, { caption, className = '' } = {}) {
    return make('table', { class: ('game-table ' + className).trim() },
      caption ? make('caption', { class: 'visually-hidden', text: caption }) : null,
      make('thead', {}, make('tr', {}, columns.map((column) => make('th', { scope: 'col', class: column.class, title: column.title, text: column.label })))),
      make('tbody', {}, rows.map((row) => {
        const cells = Array.isArray(row) ? row : row.cells;
        return make('tr', { class: row.class, onclick: row.onclick, 'aria-current': row.current ? 'true' : null },
          cells.map((cell, index) => make('td', { class: columns[index].class }, cell)));
      })));
  }

  function panel(title, attributes, ...children) {
    return make('section', { ...attributes, class: ('game-panel ' + ((attributes && attributes.class) || '')).trim() },
      title ? make('h2', { class: 'game-panel-title', text: title }) : null, ...children);
  }

  // Replaces what a box holds and gives the keyboard focus back to the same button (its data-key).
  function swap(box, ...children) {
    const focused = box.contains(document.activeElement) ? document.activeElement.closest('[data-key]') : null;
    const key = focused && focused.dataset.key;
    box.replaceChildren(...children.flat().filter(Boolean));
    if (!key) return;
    const again = [...box.querySelectorAll('[data-key]')].find((node) => node.dataset.key === key);
    if (again) again.focus({ preventScroll: true });
  }

  // A word that is a label inside other text: in capitals where labels are.
  function word(text) {
    return make('span', { class: 'game-label', text });
  }

  function note(text) {
    return make('p', { class: 'game-note', text });
  }

  return { make, draw, toned, picker, field, figures, table, panel, word, note, swap };
})();
