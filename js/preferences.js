/* ===== How somebody likes Max (js/preferences.js) =====
 *
 * Everything the settings change without the server: the look, how numbers are written, where the
 * menu is. Every page loads this in its head, before the styles, so the look is on before anything
 * is drawn. js/appearance.js turns the look into CSS variables; what is not a colour, a font or a
 * size is an attribute of the root element: data-letters, data-motion, data-scan-lines, data-menu,
 * data-width and, in the game, data-ticket.
 *
 * The profiles and the game (<html data-app="game">) offer the same choices, and each keeps its own:
 * another original, another key. Only what the other one has no place for is in one of them: the
 * dashboard's cards and the page after signing in, and the order ticket of the game. A new choice
 * belongs into BOTH, and then into js/preference-choices.js, which shows them in both.
 *
 * The sign in page (<html data-look="classic">) belongs to nobody yet: it always has that look, also
 * when this browser keeps another one for the pages after it.
 *
 * This browser keeps a copy, so the page never waits for its look. js/preferences-sync.js saves it in
 * the login and brings what was picked on another device.
 */

const MaxPreferences = (() => {
  const isGame = document.documentElement.dataset.app === 'game';
  // The look of a page that has its own, whatever was picked.
  const fixedLook = document.documentElement.dataset.look;
  const KEY = isGame ? 'liberty-finance-max-game-appearance' : 'liberty-finance-max-preferences';
  // Whether the login has what is kept here: 'saved', 'waiting' for that, or nothing: never tried.
  const STATE_KEY = KEY + '-state';
  // The same of the profiles and of the game, for a new login.
  const STATE_KEYS = ['liberty-finance-max-preferences-state', 'liberty-finance-max-game-appearance-state'];
  const { LISTS, LOOKS } = MaxAppearanceOptions;
  const surfacesOf = (scheme) => LISTS.surface.filter((surface) => surface.scheme === scheme);

  // What js/appearance.js takes as it is kept; the background depends on the theme.
  const LOOK_LISTS = ['accent', 'market', 'font', 'textSize', 'wallpaper', 'panels', 'density', 'corners', 'width'];

  // One id of each list is kept. A dark and a light background, so that the theme can follow the device.
  const BOTH = {
    theme: [{ id: 'system', name: 'Auto', title: 'As this device' }, { id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }],
    darkSurface: surfacesOf('dark'),
    lightSurface: surfacesOf('light'),
    ...Object.fromEntries([...LOOK_LISTS, 'scanLines', 'menu'].map((key) => [key, LISTS[key]])),
    letters: [{ id: 'sentence', name: 'Net worth' }, { id: 'capitals', name: 'NET WORTH' }],
    motion: [{ id: 'system', name: 'As this device' }, { id: 'calm', name: 'Still' }],
    numbers: [
      { id: 'comma', name: '1,234.56', group: ',', decimal: '.' },
      { id: 'apostrophe', name: '1’234.56', group: '’', decimal: '.' },
      { id: 'point', name: '1.234,56', group: '.', decimal: ',' },
      { id: 'space', name: '1 234,56', group: '\u202f', decimal: ',' },
    ],
    cents: [{ id: 'lists', name: 'In lists', title: 'Totals are always rounded' }, { id: 'never', name: 'Never' }],
  };
  const PROFILES_ONLY = {
    startPage: [{ id: 'profiles', name: 'Your profiles' }, { id: 'dashboard', name: 'Last profile' }],
    period: [{ id: 'ytd', name: 'YTD', title: 'This year' }, { id: '3m', name: '3M', title: 'Last 3 months' }, { id: '6m', name: '6M', title: 'Last 6 months' }, { id: '1y', name: '1Y', title: 'Last 12 months' }],
  };
  const GAME_ONLY = { ticket: LISTS.ticket };
  const CHOICES = { ...BOTH, ...(isGame ? GAME_ONLY : PROFILES_ONLY) };

  // The dashboard's cards below net worth, which always comes first.
  const CARDS = [
    { id: 'summary', name: 'Summary' },
    { id: 'portfolios', name: 'Portfolios' },
    { id: 'investments', name: 'Investments performance' },
    { id: 'goals', name: 'Goals' },
    { id: 'update', name: 'Update accounts' },
    { id: 'months', name: 'Earning performance' },
    { id: 'years', name: 'Yearly performance' },
    { id: 'trend', name: 'Surplus and saved trend' },
    { id: 'forecast', name: 'Forecast' },
  ];

  const choicesOfLook = (id) => LOOKS.find((look) => look.id === id).choices;
  const ORIGINAL = {
    ...choicesOfLook(isGame ? 'vaulty' : 'liberty'),
    theme: 'dark', market: 'classic', textSize: 'medium', density: 'cozy', motion: 'system', numbers: 'comma', cents: 'lists',
    ...(isGame ? { menu: 'top', width: 'wide', ticket: 'right' } : { menu: 'side', width: 'narrow', startPage: 'profiles', period: 'ytd', cards: CARDS.map((card) => card.id), hiddenCards: [] }),
  };

  // What the stylesheets read from the root element.
  const ATTRIBUTES = ['letters', 'motion', 'scanLines', 'menu', 'width', ...Object.keys(isGame ? GAME_ONLY : {})];

  const lightDevice = window.matchMedia('(prefers-color-scheme: light)');
  const calmDevice = window.matchMedia('(prefers-reduced-motion: reduce)');
  const listeners = new Set();

  // ==================== Keeping ====================

  function isKnown(key, value) {
    return CHOICES[key].some((option) => option.id === value) || (key === 'accent' && MaxColors.isColor(value));
  }

  // All the cards, each once: those kept in their order, then the ones this version added.
  function orderOf(kept) {
    const known = Array.isArray(kept) ? kept.filter((id, index) => ORIGINAL.cards.includes(id) && kept.indexOf(id) === index) : [];
    return [...known, ...ORIGINAL.cards.filter((id) => !known.includes(id))];
  }

  // Whatever was kept, by this or another version: what is not known becomes the original.
  function normalize(kept) {
    const preferences = {};
    for (const key of Object.keys(CHOICES)) preferences[key] = kept && isKnown(key, kept[key]) ? kept[key] : ORIGINAL[key];
    if (isGame) return preferences;
    preferences.cards = orderOf(kept && kept.cards);
    preferences.hiddenCards = preferences.cards.filter((id) => Boolean(kept) && Array.isArray(kept.hiddenCards) && kept.hiddenCards.includes(id));
    return preferences;
  }

  // Until version 2.33 the game kept one background and no theme.
  function withTheme(kept) {
    const surface = kept && !kept.theme && LISTS.surface.find((option) => option.id === kept.surface);
    return surface ? { ...kept, theme: surface.scheme, [surface.scheme + 'Surface']: surface.id } : kept;
  }

  function read() {
    try {
      return withTheme(JSON.parse(localStorage.getItem(KEY)));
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

  let current = normalize(read());

  // ----- In the login (js/preferences-sync.js) -----

  // For a browser that blocks storage.
  let stateInMemory = null;

  function readState() {
    try {
      return localStorage.getItem(STATE_KEY) || stateInMemory;
    } catch (storageError) {
      return stateInMemory;
    }
  }

  function keepState(state) {
    stateInMemory = state;
    try {
      localStorage.setItem(STATE_KEY, state);
    } catch (storageError) {
      // for this visit only
    }
  }

  const isOriginal = () => JSON.stringify(current) === JSON.stringify(normalize(ORIGINAL));

  // The login has none yet. True when this browser has some that were never saved: they wait now.
  function markNeverSaved() {
    const isWorthSaving = !readState() && !isOriginal();
    if (isWorthSaving) keepState('waiting');
    return isWorthSaving;
  }

  function dropWaiting() {
    stateInMemory = null;
    try {
      STATE_KEYS.filter((key) => localStorage.getItem(key) === 'waiting').forEach((key) => localStorage.setItem(key, 'saved'));
    } catch (storageError) {
      // nothing kept
    }
  }

  // What the login has, an empty object when nothing was ever picked.
  function takeOver(style) {
    const before = JSON.stringify(current);
    current = normalize(style);
    keepState('saved');
    if (JSON.stringify(current) === before) return;
    keep();
    tell();
  }

  // ==================== The look ====================

  function schemeOf(preferences) {
    if (preferences.theme !== 'system') return preferences.theme;
    return lightDevice.matches ? 'light' : 'dark';
  }

  const surfaceKey = (preferences) => schemeOf(preferences) + 'Surface';

  // As js/appearance.js takes it: one background, that of the theme.
  function appearanceOf(preferences) {
    return { ...Object.fromEntries(LOOK_LISTS.map((key) => [key, preferences[key]])), surface: preferences[surfaceKey(preferences)] };
  }

  // The look the preferences have with these choices: what a preview shows.
  function previewOf(choices) {
    return appearanceOf(normalize({ ...current, ...choices }));
  }

  // The ready-made look that is on, unless something of it was changed since.
  function lookOf(preferences) {
    return LOOKS.find(({ choices }) => Object.entries(choices).every(([key, value]) => preferences[key] === value));
  }

  // "Miami", or "Fuchsia on synthwave" for one that is nobody else's.
  function nameOf(preferences) {
    const look = lookOf(preferences);
    if (look) return look.name;
    const nameIn = (key, id) => LISTS[key].find((option) => option.id === id).name;
    const accent = MaxColors.isColor(preferences.accent) ? 'Your own color' : nameIn('accent', preferences.accent);
    return accent + ' on ' + nameIn('surface', preferences[surfaceKey(preferences)]).toLowerCase();
  }

  // Any colours, with the font, wallpaper and corners of one look, so that these go together.
  function surprise(random = Math.random) {
    const pick = (list) => list[Math.floor(random() * list.length)];
    const surface = pick(LISTS.surface.filter((option) => option.id !== current[surfaceKey(current)]));
    const accent = pick(LISTS.accent.filter((option) => option.id !== current.accent));
    change({ ...pick(LOOKS).choices, theme: surface.scheme, [surface.scheme + 'Surface']: surface.id, accent: accent.id });
  }

  // The two fonts that are files of Max (css/app.css): asked for before the text is drawn.
  function preloadFonts(fonts) {
    [['Oswald', 'fonts/oswald.woff2'], ['Share Tech Mono', 'fonts/share-tech-mono.woff2']].forEach(([name, file]) => {
      if (!fonts.includes(name) || document.querySelector('link[href="' + file + '"]')) return;
      const link = document.createElement('link');
      Object.assign(link, { rel: 'preload', as: 'font', type: 'font/woff2', crossOrigin: 'anonymous', href: file });
      document.head.append(link);
    });
  }

  function dressPage() {
    const shown = fixedLook ? { ...ORIGINAL, ...choicesOfLook(fixedLook) } : current;
    const appearance = appearanceOf(shown);
    const font = LISTS.font.find((option) => option.id === appearance.font);
    preloadFonts(font.text + font.title);
    MaxAppearance.dressPage(appearance);
    ATTRIBUTES.forEach((key) => {
      document.documentElement.dataset[key] = shown[key];
    });
  }

  // ==================== Changing ====================

  function tell(isOwnChange = false) {
    dressPage();
    listeners.forEach((listener) => listener(current, isOwnChange));
  }

  // choices: what changes, for example { theme: 'light' }.
  function change(choices) {
    current = normalize({ ...current, ...choices });
    keep();
    keepState('waiting');
    tell(true);
  }

  function readAgain() {
    current = normalize(read());
    tell();
  }

  // Changed on another tab, or on a later page before Back brought this one as it was left.
  window.addEventListener('storage', (event) => {
    if (event.key === KEY) readAgain();
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) readAgain();
  });
  lightDevice.addEventListener('change', () => {
    if (current.theme === 'system') tell();
  });

  dressPage();

  return {
    CHOICES, LOOKS, CARDS, ORIGINAL,
    normalize, lookOf, nameOf, previewOf,
    current: () => current,
    scheme: () => schemeOf(current),
    isCalm: () => current.motion === 'calm' || calmDevice.matches,
    change,
    reset: () => change(ORIGINAL),
    surprise,
    isWaiting: () => readState() === 'waiting',
    markSaved: () => keepState('saved'),
    markNeverSaved, dropWaiting, takeOver,
    // Runs listener(preferences, isOwnChange) after every change, for what CSS alone cannot redraw.
    // isOwnChange: picked on this page, not on another tab or device. Answers how to stop it.
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
})();
