// The preferences in the login (js/preferences-sync.js, with js/preferences.js): what is saved
// when, and which side wins. A made-up API keeps one style per login and address.
const fs = require('fs');
const path = require('path');
const { loadScripts, test, assert } = require('./helpers');

const FILES = ['colors', 'wallpapers', 'appearance-options', 'appearance', 'preferences', 'preferences-sync'].map((name) => 'js/' + name + '.js');
const KEY = 'liberty-finance-max-preferences';
const rest = () => new Promise((resolve) => setImmediate(resolve));

function makeApi(styles = {}) {
  const api = { styles, calls: [], isDown: false, login: 'first', hold: null };
  api.request = async (method, address, body) => {
    api.calls.push(method + ' ' + address);
    if (api.hold) await api.hold;
    if (api.isDown) throw Object.assign(new Error('Cannot reach the server.'), { status: 0 });
    const place = api.login + address;
    if (method === 'GET') return JSON.parse(JSON.stringify(api.styles[place] || {}));
    api.styles[place] = JSON.parse(JSON.stringify(body));
    return null;
  };
  api.hasSession = () => Boolean(api.login);
  return api;
}

// A page of a browser: `browser` is its storage. passTime() runs what was put off.
async function openPage(api, browser, { app, isSignIn = false } = {}) {
  const events = {};
  const timers = new Map();
  const root = { dataset: app ? { app } : {}, style: { setProperty() {} } };
  const listen = (name, listener) => { events[name] = listener; };
  const document = { documentElement: root, visibilityState: 'visible', head: { append() {} }, createElement: () => ({}), querySelector: () => ({}), getElementById: (id) => (isSignIn && id === 'form-login' ? {} : null), addEventListener: listen };
  const window = { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener: listen };
  const localStorage = { getItem: (key) => browser.get(key) ?? null, setItem: (key, value) => browser.set(key, String(value)) };
  const fakes = { document, window, localStorage, ApiClient: api, setTimeout: (run, time) => { timers.set(timers.size + 1, { run, time }); return timers.size; }, clearTimeout: (id) => timers.delete(id) };
  const { MaxPreferences, MaxPreferencesSync } = loadScripts(FILES, ['MaxPreferences', 'MaxPreferencesSync'], fakes);
  await rest();
  const passTime = async () => {
    const due = [...timers.values()];
    timers.clear();
    due.forEach(({ run }) => run());
    await rest();
  };
  return { preferences: MaxPreferences, sync: MaxPreferencesSync, events, document, passTime };
}

test('a change is saved once, a moment later, and shows on another device', async () => {
  const api = makeApi();
  const page = await openPage(api, new Map());
  page.preferences.change({ accent: 'cobalt' });
  page.preferences.change({ accent: 'rose' });
  assert.strictEqual(page.preferences.isWaiting(), true);
  assert.deepStrictEqual(api.calls, ['GET /style']);
  await page.passTime();
  assert.deepStrictEqual(api.calls, ['GET /style', 'PUT /style']);
  assert.strictEqual(page.preferences.isWaiting(), false);
  const other = new Map();
  assert.strictEqual((await openPage(api, other)).preferences.current().accent, 'rose');
  assert.strictEqual(JSON.parse(other.get(KEY)).accent, 'rose', 'kept, for the next page to have it at once');
  assert.ok(!api.calls.slice(2).some((call) => call.startsWith('PUT')), 'what came from the login is not sent back');
});

test('the account and the game are saved apart', async () => {
  const api = makeApi();
  const browser = new Map();
  const game = await openPage(api, browser, { app: 'game' });
  game.preferences.change({ ticket: 'left' });
  await game.passTime();
  await openPage(api, browser);
  assert.deepStrictEqual(Object.keys(api.styles), ['first/game/style']);
  assert.strictEqual(api.styles['first/game/style'].ticket, 'left');
});

test('choices from before they were in the login are saved by the first device that has some', async () => {
  const api = makeApi();
  await openPage(api, new Map());
  assert.deepStrictEqual(api.styles, {}, 'nothing was ever picked: nothing to save');
  await openPage(api, new Map([[KEY, JSON.stringify({ accent: 'cobalt' })]]));
  await rest();
  assert.strictEqual(api.styles['first/style'].accent, 'cobalt');
  const later = await openPage(api, new Map([[KEY, JSON.stringify({ accent: 'rose' })]]));
  assert.strictEqual(later.preferences.current().accent, 'cobalt', 'the login has one by now');
});

test('without a connection a change waits, and the next page saves it before it asks', async () => {
  const api = makeApi({ 'first/style': { accent: 'cobalt' } });
  const browser = new Map();
  const page = await openPage(api, browser);
  api.isDown = true;
  page.preferences.change({ accent: 'rose' });
  await page.passTime();
  assert.strictEqual(page.preferences.isWaiting(), true);
  assert.strictEqual((await openPage(api, browser)).preferences.current().accent, 'rose', 'the page has its look all the same');
  api.isDown = false;
  api.calls.length = 0;
  await openPage(api, browser);
  await rest();
  assert.deepStrictEqual(api.calls, ['PUT /style']);
  assert.strictEqual(api.styles['first/style'].accent, 'rose');
});

test('leaving the page, or the connection coming back, saves at once', async () => {
  const api = makeApi();
  const page = await openPage(api, new Map());
  page.preferences.change({ menu: 'top' });
  page.document.visibilityState = 'hidden';
  page.events.visibilitychange();
  await rest();
  assert.strictEqual(api.styles['first/style'].menu, 'top');
  api.isDown = true;
  page.preferences.change({ menu: 'side' });
  await page.passTime();
  api.isDown = false;
  page.events.online();
  await rest();
  assert.strictEqual(api.styles['first/style'].menu, 'side');
});

test('a change made while the login answers wins, and one made while saving is saved too', async () => {
  const api = makeApi({ 'first/style': { accent: 'cobalt' } });
  let answer;
  api.hold = new Promise((resolve) => { answer = resolve; });
  const page = await openPage(api, new Map());
  page.preferences.change({ accent: 'rose' });
  answer();
  await rest();
  assert.strictEqual(page.preferences.current().accent, 'rose');
  api.hold = new Promise((resolve) => { answer = resolve; });
  await page.passTime();
  page.preferences.change({ accent: 'amber' });
  answer();
  await rest();
  assert.strictEqual(page.preferences.isWaiting(), true, 'only the older one was saved');
  await page.passTime();
  assert.strictEqual(api.styles['first/style'].accent, 'amber');
  assert.strictEqual(page.preferences.isWaiting(), false);
});

test('signing in brings the look of that login, never the one of whoever used the browser before', async () => {
  const api = makeApi({ 'second/style': { accent: 'cobalt', startPage: 'dashboard' } });
  const browser = new Map();
  const page = await openPage(api, browser);
  page.preferences.change({ accent: 'rose' });
  await page.passTime();
  api.isDown = true;
  page.preferences.change({ accent: 'amber' });
  await page.passTime();
  api.isDown = false;
  for (const [login, accent] of [['second', 'cobalt'], ['third', page.preferences.ORIGINAL.accent]]) {
    api.login = null;
    const signIn = await openPage(api, browser, { isSignIn: true });
    api.login = login;
    await signIn.sync.signedIn();
    assert.strictEqual(signIn.preferences.current().accent, accent, login);
  }
  assert.deepStrictEqual(Object.keys(api.styles).sort(), ['first/style', 'second/style']);
  assert.strictEqual(api.styles['first/style'].accent, 'rose');
});

test('signing in does not wait for an API that does not answer', async () => {
  const api = makeApi();
  api.login = null;
  const signIn = await openPage(api, new Map(), { isSignIn: true });
  assert.deepStrictEqual(api.calls, [], 'nobody is signed in');
  api.login = 'first';
  api.hold = new Promise(() => {});
  const signedIn = signIn.sync.signedIn();
  await signIn.passTime();
  await signedIn;
});

// Not the landing page (index.html), the disclaimer, the privacy policy, the terms and the page for refused countries: they have a look of their own and call no API.
test('every page of Max saves its preferences, once it can reach the API', () => {
  const folder = path.join(__dirname, '..');
  for (const file of fs.readdirSync(folder).filter((name) => name.endsWith('.html') && !['404.html', 'index.html', 'disclaimer.html', 'privacy.html', 'terms.html', 'blocked.html'].includes(name))) {
    const page = fs.readFileSync(path.join(folder, file), 'utf8');
    const places = ['js/preferences.js', 'js/api-client.js', 'js/preferences-sync.js'].map((script) => page.indexOf('src="' + script));
    assert.ok(places[0] > 0 && places[0] < places[1] && places[1] < places[2], file);
  }
});
