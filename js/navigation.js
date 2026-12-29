/* ===== Getting around Max (js/navigation.js) =====
 *
 * Two elements that the pages of an account have in their HTML:
 *
 *   <max-navigation>    the places of Max: on a computer a rail at the left, or a bar on top when
 *                       picked in the settings (data-menu, css/navigation.css); on a phone a bar at
 *                       the bottom with the first ones, and a sheet (More) with all of them
 *   <max-header-tools>  at the right of a page's header on a phone: search
 *
 * Loaded in the head, so both are there as soon as the page is drawn. Search (Ctrl K, or ⌘ K) goes
 * to a place, a portfolio or a setting by typing a few letters of it.
 *
 * MaxNavigation.showUser(data): the page has loaded the user's data. Their name shows in the rail,
 * and the search finds their portfolios. Names are written with textContent only.
 */

const MaxNavigation = (() => {
  const LOGIN_ADDRESS = 'settings.html#login';

  // 24 units square, drawn with lines.
  const ICONS = {
    dashboard: '<path d="M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-3H4zM14 7h6V4h-6z"/>',
    portfolios: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 13h18"/>',
    'wall-street': '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
    incomes: '<path d="M12 3v12M7 10l5 5 5-5M5 20h14"/>',
    expenses: '<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>',
    goals: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    debts: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/>',
    game: '<rect x="2.5" y="7" width="19" height="11" rx="5.5"/><path d="M7 12.5h4M9 10.5v4"/><circle cx="16" cy="12.5" r="1"/>',
    settings: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20.5 20.5L16 16"/>',
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    theme: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>',
    user: '<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c.8-4 3.7-6 7.5-6s6.7 2 7.5 6"/>',
  };

  // isTab: in the bar of a phone too, which has room for four besides More.
  const PLACES = [
    { id: 'dashboard', name: 'Dashboard', isTab: true, words: 'net worth summary forecast trend home' },
    { id: 'portfolios', name: 'Portfolios', isTab: true, words: 'accounts transactions assets' },
    { id: 'wall-street', name: 'Wall Street', isTab: true, words: 'markets stocks etf crypto prices shares' },
    { id: 'incomes', name: 'Incomes', words: 'salary money in' },
    { id: 'expenses', name: 'Expenses', words: 'bills budget money out' },
    { id: 'goals', name: 'Goals', isTab: true, words: 'targets savings' },
    { id: 'debts', name: 'Debts', words: 'loans owe' },
    // The game: a page of its own, without this navigation.
    { id: 'game', name: 'Vaulty', words: 'game play money' },
    { id: 'settings', name: 'Settings', words: 'preferences' },
  ].map((place) => ({ ...place, address: place.id + '.html' }));

  // What the search finds besides the places: parts of the settings page, by their id there.
  const SETTINGS = [
    { name: 'Look', address: 'settings.html#look', words: 'theme dark light appearance accent colors background wallpaper' },
    { name: 'Reading and Layout', address: 'settings.html#reading', words: 'font text size large small spacing labels capitals movement menu top side page width' },
    { name: 'Numbers', address: 'settings.html#numbers', words: 'amounts cents decimal format' },
    { name: 'Dashboard Cards', address: 'settings.html#cards', words: 'order hide start period' },
    { name: 'Main Currency', address: 'settings.html#currency', words: 'closed accounts chf eur usd gbp jpy' },
    { name: 'Custodians', address: 'settings.html#custodians', words: 'banks brokers' },
    { name: 'Your Login', address: 'settings.html#login', words: 'password email username sign out devices' },
    { name: 'Export Your Data', address: 'settings.html#data', words: 'csv download delete' },
  ];

  const currentPlace = location.pathname.split('/').pop().replace(/\.html$/, '');
  try {
    // Until version 2.51 a browser remembered the profile opened last. There are no profiles any more.
    localStorage.removeItem('liberty-finance-max-current-profile');
  } catch (storageError) {
    // nothing kept
  }
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  let user = null;
  let portfolios = [];

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(id) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    node.setAttribute('viewBox', '0 0 24 24');
    node.setAttribute('aria-hidden', 'true');
    node.setAttribute('focusable', 'false');
    node.innerHTML = ICONS[id];
    return node;
  }

  function button(className, iconId, label, onClick) {
    const node = element('button', className);
    node.type = 'button';
    node.append(icon(iconId));
    node.setAttribute('aria-label', label);
    node.addEventListener('click', onClick);
    return node;
  }

  function placeLink(className, place) {
    const link = element('a', className);
    link.href = place.address;
    if (place.id === currentPlace) link.setAttribute('aria-current', 'page');
    link.append(icon(place.id), element('span', 'place-name', place.name));
    return link;
  }

  // ==================== What can be done anywhere ====================

  function toggleTheme() {
    MaxPreferences.change({ theme: MaxPreferences.scheme() === 'dark' ? 'light' : 'dark' });
  }

  // ==================== Windows: More, and the search ====================

  // A dialog that closes by a click beside it. It is made when it is first opened.
  function createWindow(className, label) {
    const node = element('dialog', className);
    node.setAttribute('aria-label', label);
    node.addEventListener('click', (event) => {
      if (event.target === node) node.close();
    });
    document.body.append(node);
    return node;
  }

  function userLink(className) {
    const link = element('a', className);
    link.href = LOGIN_ADDRESS;
    link.setAttribute('aria-label', 'Your Login');
    link.append(element('span', 'nav-user-initial'), element('span', 'nav-user-name'));
    return link;
  }

  function fillUserLinks() {
    const name = user ? user.name : 'Your Login';
    document.querySelectorAll('.nav-user-initial').forEach((node) => {
      if (user) node.textContent = (Array.from(name.trim())[0] || '?').toUpperCase();
      else node.replaceChildren(icon('user'));
    });
    document.querySelectorAll('.nav-user-name').forEach((node) => {
      node.textContent = name;
    });
  }

  let sheet = null;
  function openSheet() {
    if (!sheet) {
      sheet = createWindow('nav-sheet', 'All Places');
      const places = element('div', 'nav-sheet-places');
      places.append(...PLACES.map((place) => placeLink('nav-sheet-place', place)));
      const foot = element('div', 'nav-sheet-foot');
      const searchFromHere = () => {
        sheet.close();
        openSearch();
      };
      foot.append(userLink('nav-user'), button('header-tool', 'search', 'Search', searchFromHere), button('header-tool', 'theme', 'Dark or Light', toggleTheme));
      sheet.append(places, foot);
      fillUserLinks();
    }
    sheet.showModal();
  }

  // Where every word typed is found, those whose name starts with it first.
  function findTargets(targets, query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const textOf = (target) => (target.name + ' ' + (target.words || '')).toLowerCase();
    const isStart = (target) => target.name.toLowerCase().startsWith(words[0]);
    const found = targets.filter((target) => words.every((word) => textOf(target).includes(word)));
    return words.length ? [...found.filter(isStart), ...found.filter((target) => !isStart(target))] : found;
  }

  function searchTargets() {
    return [
      ...PLACES.map((place) => ({ ...place, icon: place.id })),
      ...portfolios.map(({ id, name }) => ({ name, kind: 'Portfolio', icon: 'portfolios', address: 'portfolios.html?portfolio=' + id })),
      { name: MaxPreferences.scheme() === 'dark' ? 'Light Theme' : 'Dark Theme', kind: 'Action', icon: 'theme', words: 'look color night day', run: toggleTheme },
      ...SETTINGS.map((setting) => ({ ...setting, kind: 'Setting', icon: 'settings' })),
    ];
  }

  let search = null;
  function createSearch() {
    const dialog = createWindow('nav-search', 'Search');
    const input = element('input', 'nav-search-input');
    Object.assign(input, { type: 'text', placeholder: 'Go To…', autocomplete: 'off', spellcheck: false });
    const list = element('div', 'nav-search-list');
    list.id = 'nav-search-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Found');
    Object.entries({ role: 'combobox', 'aria-label': 'Go To', 'aria-expanded': 'true', 'aria-controls': list.id, enterkeyhint: 'go' }).forEach(([name, value]) => input.setAttribute(name, value));
    const field = element('div', 'nav-search-field');
    field.append(icon('search'), input);
    dialog.append(field, list);

    let found = [];
    let picked = 0;

    function pick(index) {
      picked = index;
      [...list.children].forEach((row, rowIndex) => row.setAttribute('aria-selected', String(rowIndex === index)));
      const row = found.length ? list.children[index] : null;
      if (row) {
        input.setAttribute('aria-activedescendant', row.id);
        row.scrollIntoView({ block: 'nearest' });
      } else input.removeAttribute('aria-activedescendant');
    }

    function go(target) {
      dialog.close();
      if (target.run) target.run();
      else location.assign(target.address);
    }

    function show() {
      found = findTargets(searchTargets(), input.value);
      list.replaceChildren(
        ...found.map((target, index) => {
          const row = element('div', 'nav-search-row');
          row.id = 'nav-search-' + index;
          row.setAttribute('role', 'option');
          row.append(icon(target.icon), element('span', 'nav-search-name', target.name), element('span', 'nav-search-kind', target.kind || ''));
          row.addEventListener('click', () => go(target));
          row.addEventListener('pointermove', () => {
            if (picked !== index) pick(index);
          });
          return row;
        }),
      );
      if (!found.length) list.append(element('p', 'nav-search-none', 'Nothing has this name.'));
      pick(0);
    }

    input.addEventListener('input', show);
    input.addEventListener('keydown', (event) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (step && found.length) {
        event.preventDefault();
        pick((picked + step + found.length) % found.length);
      } else if (event.key === 'Enter' && found[picked]) {
        event.preventDefault();
        go(found[picked]);
      }
    });

    return {
      dialog,
      open: () => {
        input.value = '';
        show();
        dialog.showModal();
        input.focus();
      },
    };
  }

  function openSearch() {
    if (!search) search = createSearch();
    if (search.dialog.open) search.dialog.close();
    else search.open();
  }

  // Back to a page the browser kept as it was left: without the windows that were open on it.
  window.addEventListener('pagehide', () => {
    document.querySelectorAll('dialog.nav-sheet[open], dialog.nav-search[open]').forEach((dialog) => dialog.close());
  });

  document.addEventListener('keydown', (event) => {
    // A field the browser fills in by itself sends keys without a name.
    if (String(event.key).toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    event.preventDefault();
    openSearch();
  });

  // ==================== The two elements ====================

  class Navigation extends HTMLElement {
    connectedCallback() {
      const rail = element('nav', 'nav-rail');
      rail.setAttribute('aria-label', 'Places');
      const searchButton = button('nav-search-button', 'search', 'Search', openSearch);
      searchButton.append(element('span', 'place-name', 'Search'), element('kbd', 'nav-key', isMac ? '⌘K' : 'Ctrl K'));
      const places = element('div', 'nav-places');
      places.append(...PLACES.map((place) => placeLink('nav-place', place)));
      rail.append(userLink('nav-user'), searchButton, places);

      const tabs = element('nav', 'nav-tabs');
      tabs.setAttribute('aria-label', 'Places');
      const more = button('nav-tab', 'more', 'All Places', openSheet);
      more.append(element('span', 'place-name', 'More'));
      // The page shown is one of those under More.
      if (PLACES.some((place) => place.id === currentPlace && !place.isTab)) more.classList.add('is-current');
      tabs.append(...PLACES.filter((place) => place.isTab).map((place) => placeLink('nav-tab', place)), more);

      this.append(rail, tabs);
      fillUserLinks();
    }
  }

  class HeaderTools extends HTMLElement {
    connectedCallback() {
      this.classList.add('header-tools');
      this.append(button('header-tool', 'search', 'Search', openSearch));
    }
  }

  customElements.define('max-navigation', Navigation);
  customElements.define('max-header-tools', HeaderTools);

  // data: as ApiClient.loadData() answers; portfolios only on the pages that load them.
  function showUser(data) {
    user = data.user;
    portfolios = data.portfolios || [];
    fillUserLinks();
  }

  return { PLACES, SETTINGS, findTargets, showUser };
})();
