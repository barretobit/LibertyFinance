/* ===== Max asset picker (js/asset-picker.js) =====
 *
 * A field that picks a stock or fund from a list, by its symbol or its name. Tapping the field opens
 * the whole list under it; typing leaves what fits, the best first. The arrow keys and Enter pick
 * too, Escape closes the list. What is picked is written into the field as its symbol.
 * The list pushes down what is under it: nothing can cut it off, also on a phone with its keyboard open.
 *
 * search() has no page access and is tested in tests/max-asset-picker.test.js; connect() runs a field,
 * for js/portfolios.js. Which symbols a trade can have: js/transactions.js.
 */

const MaxAssetPicker = (() => {
  // How well an asset fits what was typed, 0 the best; null when it does not.
  function rank(asset, words) {
    const symbol = asset.symbol.toLowerCase();
    const name = (asset.name || '').toLowerCase();
    const text = words.join(' ');
    if (symbol === text) return 0;
    if (symbol.startsWith(text)) return 1;
    if (name.startsWith(text)) return 2;
    const nameWords = name.split(/[^\p{L}\p{N}&]+/u);
    if (words.every((word) => nameWords.some((nameWord) => nameWord.startsWith(word)))) return 3;
    return words.every((word) => symbol.includes(word) || name.includes(word)) ? 4 : null;
  }

  // The assets ({ symbol, name }) that fit `text`, the best first, else in the order given; all of
  // them for an empty text.
  function search(assets, text) {
    const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [...assets];
    return assets
      .map((asset, index) => ({ asset, index, rank: rank(asset, words) }))
      .filter((found) => found.rank !== null)
      .sort((first, second) => first.rank - second.rank || first.index - second.index)
      .map((found) => found.asset);
  }

  // input: the text field; list: the empty element under it. onPick(): after one was picked.
  // Answers { setAssets(assets, emptyText), close() }; an asset is { symbol, name, kind }, and
  // emptyText is what an empty list says.
  function connect({ input, list, onPick }) {
    let assets = [];
    let emptyText = '';
    let found = [];
    let marked = -1;
    // Since the list opened. While typing, only what fits shows.
    let isTyping = false;

    list.hidden = true;
    list.classList.add('asset-options');
    list.setAttribute('role', 'listbox');
    Object.entries({ role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': list.id }).forEach(([name, value]) => input.setAttribute(name, value));

    function element(tagName, className, text) {
      const node = document.createElement(tagName);
      node.className = className;
      node.textContent = text;
      return node;
    }

    function mark(index) {
      marked = index;
      [...list.children].forEach((row, rowIndex) => row.setAttribute('aria-selected', String(rowIndex === index)));
      const row = found[index] ? list.children[index] : null;
      if (!row) return input.removeAttribute('aria-activedescendant');
      input.setAttribute('aria-activedescendant', row.id);
      // Only the list scrolls, never the page.
      if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
      else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
    }

    function close() {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
    }

    function pick(asset) {
      input.value = asset.symbol;
      close();
      onPick();
    }

    function optionRow(asset, index) {
      const row = element('div', 'asset-option', '');
      row.id = list.id + '-' + index;
      row.setAttribute('role', 'option');
      row.append(element('span', 'asset-option-symbol', asset.symbol), element('span', 'asset-option-name', asset.name || ''), element('span', 'asset-option-kind', asset.kind || ''));
      row.addEventListener('click', () => pick(asset));
      return row;
    }

    function show() {
      const text = input.value.trim().toUpperCase();
      // Opened on what was picked before: the whole list, at that place, as a dropdown does.
      const pickedIndex = isTyping ? -1 : assets.findIndex((asset) => asset.symbol.toUpperCase() === text);
      found = pickedIndex >= 0 ? assets : search(assets, text);
      list.replaceChildren(...found.map(optionRow));
      if (!found.length) list.append(element('p', 'asset-option-none', assets.length ? MaxLanguage.translate('Nothing in the list has this symbol or name.') : emptyText));
      list.hidden = false;
      list.scrollTop = 0;
      input.setAttribute('aria-expanded', 'true');
      mark(pickedIndex >= 0 ? pickedIndex : text ? 0 : -1);
    }

    function open() {
      isTyping = false;
      show();
    }

    input.addEventListener('focus', open);
    input.addEventListener('click', () => {
      if (list.hidden) open();
    });
    input.addEventListener('input', () => {
      isTyping = true;
      show();
    });
    input.addEventListener('blur', close);
    // The field keeps the keyboard while the list is tapped or scrolled.
    list.addEventListener('mousedown', (event) => event.preventDefault());
    input.addEventListener('keydown', (event) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (step) {
        event.preventDefault();
        if (list.hidden) open();
        else if (found.length) mark(marked < 0 && step < 0 ? found.length - 1 : (marked + step + found.length) % found.length);
      } else if (event.key === 'Enter' && !list.hidden && found[marked]) {
        event.preventDefault();
        pick(found[marked]);
      } else if (event.key === 'Escape' && !list.hidden) {
        event.preventDefault();
        close();
      }
    });

    return {
      setAssets(newAssets, newEmptyText = '') {
        const isSame = newEmptyText === emptyText && JSON.stringify(newAssets) === JSON.stringify(assets);
        assets = newAssets;
        emptyText = newEmptyText;
        if (!isSame && !list.hidden) show();
      },
      close,
    };
  }

  return { search, connect };
})();
