// How somebody likes Max (js/preferences.js), the dashboard's cards, the chart of net worth and
// getting around (js/dashboard-cards.js, wealth-chart.js, year-chart.js, navigation.js)
const fs = require('fs');
const path = require('path');
const { loadScripts, assertNear, test, assert } = require('./helpers');

const LOOK_FILES = ['js/colors.js', 'js/wallpapers.js', 'js/appearance-options.js', 'js/appearance.js'];
const KEY = 'liberty-finance-max-preferences';
const GAME_KEY = 'liberty-finance-max-game-appearance';
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

// light, calm: what the device asks for. app: 'game' for the page of the game. look: the one a page always has.
function preferencesWith(kept, { isBlocked = false, light = false, calm = false, app, look } = {}) {
  const storage = new Map(kept === undefined ? [] : [[app === 'game' ? GAME_KEY : KEY, kept]]);
  const refuse = () => { throw new Error('blocked'); };
  const localStorage = isBlocked ? { getItem: refuse, setItem: refuse } : { getItem: (key) => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => storage.set(key, value) };
  const root = { dataset: { ...(app && { app }), ...(look && { look }) }, style: { variables: {}, setProperty: (name, value) => { root.style.variables[name] = value; } } };
  const preloaded = [];
  const metas = { 'meta[name="color-scheme"]': {}, 'meta[name="theme-color"]': {} };
  const document = { documentElement: root, head: { append: (link) => preloaded.push(link.href) }, createElement: () => ({}), querySelector: (selector) => metas[selector] || null };
  const events = {};
  const window = {
    matchMedia: (query) => ({ matches: query.includes('light') ? light : calm, addEventListener() {} }),
    addEventListener: (name, listener) => { events[name] = listener; },
  };
  const { MaxPreferences } = loadScripts([...LOOK_FILES, 'js/preferences.js'], ['MaxPreferences'], { localStorage, document, window });
  return { MaxPreferences, storage, root, preloaded, events };
}

const { MaxPreferences } = preferencesWith();
const { CHOICES, LOOKS, CARDS, ORIGINAL } = MaxPreferences;
const { MaxPreferences: Game } = preferencesWith(undefined, { app: 'game' });

test('preferences: whatever a browser kept becomes complete and known', () => {
  for (const kept of [null, 'text', 7, [], {}, { theme: 'gone', accent: 'red', cards: 'all', hiddenCards: 3 }]) assert.deepStrictEqual(MaxPreferences.normalize(kept), ORIGINAL);
  const own = MaxPreferences.normalize({ accent: '#a1b2c3', numbers: 'apostrophe', later: 'unknown' });
  assert.deepStrictEqual(own, { ...ORIGINAL, accent: '#a1b2c3', numbers: 'apostrophe' });
});

test('preferences: the original and every look use only known choices, and no two looks are the same', () => {
  for (const { CHOICES: known, ORIGINAL: original } of [MaxPreferences, Game]) {
    for (const [key, id] of Object.entries(original)) if (known[key]) assert.ok(known[key].some((option) => option.id === id), key + ' has no ' + id);
    for (const { name, choices } of LOOKS) {
      for (const [key, id] of Object.entries(choices)) assert.ok(known[key].some((option) => option.id === id), name + ': ' + key + ' has no ' + id);
    }
  }
  assert.strictEqual(new Set(LOOKS.map((look) => JSON.stringify(look.choices))).size, LOOKS.length);
});

test('preferences: the account and the game have the same choices and looks, but for what the other one has no place for', () => {
  const only = (one, other) => Object.keys(one.CHOICES).filter((key) => !(key in other.CHOICES));
  assert.deepStrictEqual(only(MaxPreferences, Game), ['period']);
  assert.deepStrictEqual(only(Game, MaxPreferences), ['ticket']);
  for (const [key, options] of Object.entries(CHOICES)) if (key in Game.CHOICES) assert.deepStrictEqual(Game.CHOICES[key], options, key);
  assert.deepStrictEqual(Game.LOOKS, LOOKS);
  assert.ok(!('cards' in Game.ORIGINAL), 'the game has no dashboard');
});

test('preferences: the account and the game each keep their own, and start with their own look', () => {
  assert.deepStrictEqual([MaxPreferences.nameOf(ORIGINAL), Game.nameOf(Game.ORIGINAL)], ['Liberty', 'Vaulty']);
  const game = preferencesWith(undefined, { app: 'game' });
  game.MaxPreferences.change({ corners: 'sharp' });
  assert.deepStrictEqual([...game.storage.keys()], [GAME_KEY, GAME_KEY + '-state']);
  assert.strictEqual(game.root.dataset.ticket, 'right');
  assert.ok(!('ticket' in preferencesWith().root.dataset));
});

test('preferences: the sign in page always has the classic look, and the choices wait for the next page', () => {
  const own = JSON.stringify({ theme: 'light', lightSurface: 'paper', accent: 'cobalt', font: 'mono', letters: 'capitals', textSize: 'large', period: '1y' });
  const look = 'classic';
  const untouched = preferencesWith(undefined, { look }).root;
  const classic = preferencesWith(JSON.stringify(LOOKS.find(({ id }) => id === look).choices)).root;
  assert.deepStrictEqual([untouched.style.variables, untouched.dataset], [classic.style.variables, { ...classic.dataset, look }]);
  const { MaxPreferences: signIn, root, storage } = preferencesWith(own, { look, light: true });
  assert.notDeepStrictEqual(preferencesWith(own).root.style.variables, untouched.style.variables, 'another page has the own look');
  assert.deepStrictEqual([root.style.variables, root.dataset], [untouched.style.variables, untouched.dataset]);
  assert.deepStrictEqual([signIn.current().accent, signIn.current().period], ['cobalt', '1y']);
  signIn.takeOver({ accent: 'rose', theme: 'light' });
  assert.deepStrictEqual([root.style.variables, root.dataset], [untouched.style.variables, untouched.dataset], 'also once signed in');
  assert.strictEqual(JSON.parse(storage.get(KEY)).accent, 'rose', 'kept for the next page');
  const pages = fs.readdirSync(path.join(__dirname, '..')).filter((file) => file.endsWith('.html') && read(file).includes('data-look="'));
  assert.deepStrictEqual(pages, ['sign-in.html']);
  assert.ok(read('sign-in.html').includes('<html lang="en" data-look="classic">'));
});

test('preferences: a look the game kept until version 2.33 stays as it was', () => {
  const { root, MaxPreferences: { current } } = preferencesWith(JSON.stringify({ surface: 'paper', accent: 'cobalt', menu: 'side', width: 'full' }), { app: 'game' });
  assert.deepStrictEqual([current().theme, current().lightSurface, current().accent, current().letters], ['light', 'paper', 'cobalt', 'capitals']);
  assert.strictEqual(root.style.variables['--auth-background'], '#f3f3f5');
  assert.deepStrictEqual([root.dataset.menu, root.dataset.width, root.dataset.scanLines], ['side', 'full', 'on']);
  const dark = preferencesWith(JSON.stringify({ surface: 'ocean' }), { app: 'game', light: true }).MaxPreferences.current();
  assert.deepStrictEqual([dark.theme, dark.darkSurface], ['dark', 'ocean']);
});

test('preferences: a choice an older version kept, such as the page after signing in, is left out', () => {
  assert.deepStrictEqual(MaxPreferences.normalize({ ...ORIGINAL, startPage: 'dashboard' }), ORIGINAL);
});

test('preferences: a look has a name of its own once something of it changes', () => {
  const miami = MaxPreferences.normalize(LOOKS.find((look) => look.id === 'miami').choices);
  assert.strictEqual(MaxPreferences.nameOf({ ...miami, textSize: 'large', menu: 'top', market: 'clear' }), 'Miami');
  assert.strictEqual(MaxPreferences.nameOf({ ...miami, corners: 'sharp' }), 'Fuchsia on synthwave');
  assert.strictEqual(MaxPreferences.nameOf({ ...miami, accent: '#a1b2c3' }), 'Your Own Color on synthwave');
});

test('preferences: a surprise always changes the colors, and leaves how somebody works alone', () => {
  for (const random of [0, 0.3, 0.7, 0.9999]) {
    const page = preferencesWith();
    page.MaxPreferences.surprise(() => random);
    const now = page.MaxPreferences.current();
    assert.notStrictEqual(page.root.style.variables['--auth-background'], preferencesWith().root.style.variables['--auth-background']);
    assert.notStrictEqual(now.accent, ORIGINAL.accent);
    for (const key of ['market', 'textSize', 'density', 'menu', 'width', 'motion', 'numbers', 'cents', 'period', 'cards']) assert.deepStrictEqual(now[key], ORIGINAL[key], key + ' changes');
  }
});

test('preferences: a look is recognized, in the light and in the dark, until something of it changes', () => {
  assert.strictEqual(MaxPreferences.lookOf(ORIGINAL).id, 'liberty');
  assert.strictEqual(MaxPreferences.lookOf({ ...ORIGINAL, theme: 'light', textSize: 'large' }).id, 'liberty');
  assert.strictEqual(MaxPreferences.lookOf({ ...ORIGINAL, corners: 'sharp' }), undefined);
  for (const look of LOOKS) assert.strictEqual(MaxPreferences.lookOf(MaxPreferences.normalize({ ...ORIGINAL, ...look.choices })), look);
});

test('preferences: cards keep their order, each once; one that a new version adds comes last', () => {
  const { cards, hiddenCards } = MaxPreferences.normalize({ cards: ['forecast', 'goals', 'forecast', 'gone'], hiddenCards: ['goals', 'gone'] });
  assert.deepStrictEqual(cards.slice(0, 2), ['forecast', 'goals']);
  assert.deepStrictEqual([...cards].sort(), CARDS.map((card) => card.id).sort());
  assert.deepStrictEqual(hiddenCards, ['goals']);
});

test('preferences: the look is on as soon as the script has run, with the fonts it needs', () => {
  const { root, preloaded } = preferencesWith();
  assert.strictEqual(root.style.colorScheme, 'dark');
  assert.deepStrictEqual([root.dataset.letters, root.dataset.motion], ['sentence', 'system']);
  assert.deepStrictEqual(preloaded, [], 'the fonts of the device need no file');
  const classic = LOOKS.find((look) => look.id === 'classic').choices;
  assert.deepStrictEqual(preferencesWith(JSON.stringify(classic)).preloaded, ['fonts/oswald.woff2', 'fonts/share-tech-mono.woff2']);
});

test('preferences: Auto follows the device, a theme picked does not', () => {
  const schemeOf = (theme, light) => preferencesWith(JSON.stringify({ theme }), { light }).root.style.colorScheme;
  assert.strictEqual(schemeOf('system', true), 'light');
  assert.strictEqual(schemeOf('system', false), 'dark');
  assert.strictEqual(schemeOf('dark', true), 'dark');
  assert.strictEqual(preferencesWith(undefined, { calm: true }).MaxPreferences.isCalm(), true);
  assert.strictEqual(preferencesWith(JSON.stringify({ motion: 'calm' })).MaxPreferences.isCalm(), true);
  assert.strictEqual(MaxPreferences.isCalm(), false);
});

test('preferences: a change is kept, shown and told; a reset brings the original back; another tab or a later page is followed', () => {
  const page = preferencesWith();
  const told = [];
  page.MaxPreferences.onChange((preferences) => told.push(preferences.letters));
  page.MaxPreferences.change({ letters: 'capitals' });
  assert.strictEqual(page.root.dataset.letters, 'capitals');
  assert.strictEqual(JSON.parse(page.storage.get(KEY)).letters, 'capitals');
  page.MaxPreferences.reset();
  assert.deepStrictEqual(page.MaxPreferences.current(), ORIGINAL);
  page.storage.set(KEY, JSON.stringify({ letters: 'capitals' }));
  page.events.storage({ key: KEY });
  page.storage.set(KEY, JSON.stringify({ letters: 'sentence' }));
  page.events.pageshow({ persisted: false });
  assert.strictEqual(page.MaxPreferences.current().letters, 'capitals', 'a page just loaded has read them already');
  page.events.pageshow({ persisted: true });
  assert.deepStrictEqual(told, ['capitals', 'sentence', 'capitals', 'sentence']);
});

test('preferences: broken or blocked storage gives the original, and changes work for the visit', () => {
  assert.deepStrictEqual(preferencesWith('{broken').MaxPreferences.current(), ORIGINAL);
  const blocked = preferencesWith(undefined, { isBlocked: true }).MaxPreferences;
  blocked.change({ cents: 'never' });
  assert.strictEqual(blocked.current().cents, 'never');
});

test('settings: the page and the window of the game show every choice, and every address of the search exists', () => {
  const page = read('settings.html');
  const { PARTS } = loadScripts(['js/preference-choices.js'], ['MaxPreferenceChoices'], { MaxPreferences }).MaxPreferenceChoices;
  // What a page shows: the keys of the parts it has a place for, those it has a choice for.
  const shownIn = (text, { CHOICES: known }) => {
    const names = [...text.matchAll(/data-choices="(\w+)"|section\('[^']+', '(\w+)'\)/g)].map((match) => match[1] || match[2]);
    assert.ok(names.includes('reset') || text.includes("'data-choices': 'reset'"), 'no way back to the original');
    return names.filter((name) => name !== 'reset').flatMap((name) => PARTS[name].flat()).map(({ key }) => key).filter((key) => ['look', 'surface'].includes(key) || key in known);
  };
  const expectedOf = ({ CHOICES: known }) => [...Object.keys(known).filter((key) => !key.endsWith('Surface')), 'surface', 'look'].sort();
  assert.deepStrictEqual(shownIn(page, MaxPreferences).sort(), expectedOf(MaxPreferences));
  assert.deepStrictEqual(shownIn(read('js/game-settings.js'), Game).sort(), expectedOf(Game));
  const ids = new Set([...page.matchAll(/ id="([\w-]+)"/g)].map((match) => match[1]));
  for (const [, part] of page.matchAll(/href="#([\w-]+)"/g)) assert.ok(ids.has(part), 'no part ' + part);
  for (const { address } of loadNavigation().SETTINGS) assert.ok(ids.has(address.split('#')[1]), address);
});

// ----- The dashboard -----

const { MaxDashboardCards, MaxWealthChart } = loadScripts(['js/dashboard-cards.js', 'js/wealth-chart.js'], ['MaxDashboardCards', 'MaxWealthChart']);

// Each row of the dashboard on a computer: the ids in it.
function rowsOf(cards, isShown = () => true) {
  const places = MaxDashboardCards.arrange(cards, isShown);
  const rows = [['wealth']];
  let hasRoom = false;
  for (const { id, isWide, isBeside } of places) {
    if (isBeside) rows[0].push(id);
    else if (isWide) {
      assert.ok(!hasRoom, 'an empty half before ' + id);
      rows.push([id]);
    } else if (hasRoom) {
      rows.at(-1).push(id);
      hasRoom = false;
    } else {
      rows.push([id]);
      hasRoom = true;
    }
  }
  assert.ok(!hasRoom, 'an empty half at the end');
  return rows;
}

test('dashboard: the cards as they came', () => {
  assert.deepStrictEqual(rowsOf(ORIGINAL.cards), [['wealth', 'summary'], ['portfolios', 'investments'], ['goals'], ['update'], ['months', 'years'], ['trend'], ['forecast']]);
});

test('dashboard: no half of a row stays empty, whatever is hidden or moved', () => {
  const ids = ORIGINAL.cards;
  for (let mask = 0; mask < 2 ** ids.length; mask++) {
    const isShown = (id) => Boolean(mask & (2 ** ids.indexOf(id)));
    for (const cards of [ids, [...ids].reverse(), [...ids.slice(4), ...ids.slice(0, 4)]]) rowsOf(cards, isShown);
  }
});

test('dashboard: every card of the preferences is on the page, and no other', () => {
  const onPage = [...read('dashboard.html').matchAll(/data-card="([\w-]+)"/g)].map((match) => match[1]);
  assert.deepStrictEqual([...onPage].sort(), ['wealth', 'notes', ...CARDS.map((card) => card.id)].sort());
});

test('chart of net worth: time goes across, the highest value is on top, a flat line in the middle', () => {
  const points = [{ date: '2026-01-01', value: 100 }, { date: '2026-01-02', value: 300 }, { date: '2026-01-11', value: 200 }];
  const [first, highest, last] = MaxWealthChart.positionsOf(points, 1022, 200);
  assert.strictEqual(first.x, 0);
  assertNear(highest.x, 100, 'a tenth of the days');
  assertNear(last.x, 1000, 'room for the dot');
  assert.ok(highest.y < last.y && last.y < first.y && first.y < 200);
  const flat = MaxWealthChart.positionsOf(points.map((point) => ({ ...point, value: 5 })), 1022, 200);
  assert.strictEqual(new Set(flat.map((position) => position.y)).size, 1);
});

test('a year in bars: as high as the amounts, a small one still shows, none leaves no bar', () => {
  const { MaxYearChart } = loadScripts(['js/year-chart.js'], ['MaxYearChart']);
  assert.deepStrictEqual(MaxYearChart.heightsOf([200, 100, 1, 0]), [100, 50, 2, 0]);
  assert.deepStrictEqual(MaxYearChart.heightsOf([0, 0]), [0, 0]);
});

// ----- Getting around -----

function loadNavigation() {
  const fakes = {
    location: { pathname: '/dashboard.html' }, navigator: { platform: 'Win32' }, document: { addEventListener() {} }, window: { addEventListener() {} },
    HTMLElement: class {}, customElements: { define() {} },
  };
  return loadScripts(['js/navigation.js'], ['MaxNavigation'], fakes).MaxNavigation;
}

test('navigation: every place is a page, and each but the game has the navigation', () => {
  const { PLACES } = loadNavigation();
  for (const { id, address } of PLACES) assert.strictEqual(read(address).includes('<max-navigation></max-navigation>'), id !== 'game', address);
  assert.strictEqual(PLACES.filter((place) => place.isTab).length, 4, 'a phone has room for four besides More');
});

test('navigation: the search finds by any words, names that start with them first', () => {
  const { PLACES, SETTINGS, findTargets } = loadNavigation();
  const namesOf = (query) => findTargets([...PLACES, ...SETTINGS], query).map((target) => target.name);
  assert.strictEqual(namesOf('').length, PLACES.length + SETTINGS.length);
  assert.strictEqual(namesOf('Go')[0], 'Goals');
  assert.strictEqual(namesOf('salary')[0], 'Incomes');
  assert.deepStrictEqual(namesOf('text size'), ['Reading and Layout']);
  assert.deepStrictEqual(namesOf('nothing like it'), []);
});
