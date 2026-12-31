/* ===== Getting around Max (js/navigation.js) =====
 *
 * <max-navigation>, in the HTML of the pages of an account: the places of Max. On a computer a rail
 * at the left, or a bar on top when picked in the settings (data-menu, css/navigation.css); on a
 * phone a bar at the bottom with the first ones, and a sheet (More) with all of them. Signing out is
 * at the end of the rail and of the sheet.
 *
 * Loaded in the head, so it is there as soon as the page is drawn.
 *
 * MaxNavigation.showUser(data): the page has loaded the user's data. Their name shows in the rail,
 * written with textContent only.
 */

const MaxNavigation = (() => {
  const { translate } = MaxLanguage;
  const LOGIN_ADDRESS = 'settings.html#login';
  const SIGN_IN_PAGE = 'sign-in.html';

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
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    theme: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>',
    'sign-out': '<path d="M10 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20H10M15 8l4 4-4 4M19 12H9.5"/>',
    user: '<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c.8-4 3.7-6 7.5-6s6.7 2 7.5 6"/>',
  };

  // isTab: in the bar of a phone too, which has room for four besides More.
  const PLACES = [
    { id: 'dashboard', name: translate('Dashboard', { context: 'menu' }), isTab: true },
    { id: 'portfolios', name: translate('Portfolios'), isTab: true },
    { id: 'wall-street', name: translate('Wall Street'), isTab: true },
    { id: 'incomes', name: translate('Incomes') },
    { id: 'expenses', name: translate('Expenses') },
    { id: 'goals', name: translate('Goals'), isTab: true },
    { id: 'debts', name: translate('Debts') },
    // The game: a page of its own, without this navigation, and always in English. title: says so.
    { id: 'game', name: 'Vaulty', title: MaxLanguage.isEnglish() ? null : translate('Vaulty, in English') },
    { id: 'settings', name: translate('Settings') },
  ].map((place) => ({ ...place, address: place.id + '.html' }));

  const currentPlace = location.pathname.split('/').pop().replace(/\.html$/, '');
  try {
    // Until version 2.51 a browser remembered the profile opened last. There are no profiles any more.
    localStorage.removeItem('liberty-finance-max-current-profile');
  } catch (storageError) {
    // nothing kept
  }
  let user = null;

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
    if (place.title) link.title = place.title;
    link.append(icon(place.id), element('span', 'place-name', place.name));
    return link;
  }

  // ==================== What can be done anywhere ====================

  function toggleTheme() {
    MaxPreferences.change({ theme: MaxPreferences.scheme() === 'dark' ? 'light' : 'dark' });
  }

  // This device only. Signs out even when the server cannot be reached (see ApiClient.logout).
  let isSigningOut = false;
  async function signOut() {
    if (isSigningOut) return;
    isSigningOut = true;
    document.querySelectorAll('.nav-sign-out').forEach((node) => {
      node.disabled = true;
    });
    await MaxPreferencesSync.save();
    await ApiClient.logout();
    location.replace(SIGN_IN_PAGE);
  }

  // ==================== The window of More ====================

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
    link.setAttribute('aria-label', translate('Your login'));
    link.append(element('span', 'nav-user-initial'), element('span', 'nav-user-name'));
    return link;
  }

  function fillUserLinks() {
    const name = user ? user.name : translate('Your Login');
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
      sheet = createWindow('nav-sheet', translate('All places'));
      const places = element('div', 'nav-sheet-places');
      places.append(...PLACES.map((place) => placeLink('nav-sheet-place', place)));
      const foot = element('div', 'nav-sheet-foot');
      foot.append(userLink('nav-user'), button('header-tool', 'theme', translate('Dark or Light'), toggleTheme), button('header-tool nav-sign-out', 'sign-out', translate('Sign Out'), signOut));
      sheet.append(places, foot);
      fillUserLinks();
    }
    sheet.showModal();
  }

  // Back to a page the browser kept as it was left: without the window that was open on it.
  window.addEventListener('pagehide', () => {
    if (sheet) sheet.close();
  });

  // ==================== The element ====================

  class Navigation extends HTMLElement {
    connectedCallback() {
      const rail = element('nav', 'nav-rail');
      rail.setAttribute('aria-label', translate('Places'));
      const places = element('div', 'nav-places');
      places.append(...PLACES.map((place) => placeLink('nav-place', place)));
      const signOutButton = button('nav-place nav-sign-out', 'sign-out', translate('Sign Out'), signOut);
      signOutButton.append(element('span', 'place-name', translate('Sign Out')));
      rail.append(userLink('nav-user'), places, signOutButton);

      const tabs = element('nav', 'nav-tabs');
      tabs.setAttribute('aria-label', translate('Places'));
      const more = button('nav-tab', 'more', translate('All places'), openSheet);
      more.append(element('span', 'place-name', translate('More')));
      // The page shown is one of those under More.
      if (PLACES.some((place) => place.id === currentPlace && !place.isTab)) more.classList.add('is-current');
      tabs.append(...PLACES.filter((place) => place.isTab).map((place) => placeLink('nav-tab', place)), more);

      this.append(rail, tabs);
      fillUserLinks();
    }
  }

  customElements.define('max-navigation', Navigation);

  // data: as ApiClient.loadData() answers.
  function showUser(data) {
    user = data.user;
    fillUserLinks();
  }

  return { PLACES, showUser };
})();
