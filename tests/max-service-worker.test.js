// Max offline copy: sw.js
const { loadScripts, test, assert } = require('./helpers');

const SITE = 'https://site.test';
const MAX = SITE + '/LibertyFinance/';
// network.answer when the server sends every address on to another website.
const MOVED = Symbol('moved');

// A browser's cache storage: the first file kept that matches, as browsers do.
function fakeCaches() {
  const stores = new Map();
  const addressOf = (request) => new URL(typeof request === 'string' ? request : request.url, MAX).href;
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const files = stores.get(name);
    return { put: async (request, response) => void files.set(addressOf(request), response) };
  };
  const match = async (request, { ignoreSearch = false } = {}) => {
    const compared = (address) => (ignoreSearch ? address.split('?')[0] : address);
    for (const files of stores.values()) {
      for (const [address, response] of files) if (compared(address) === compared(addressOf(request))) return response;
    }
    return undefined;
  };
  return { stores, open, match, keys: async () => [...stores.keys()], delete: async (name) => stores.delete(name) };
}

// The worker with a network that can be cut: network.answer is what the server sends (null: offline).
function startWorker() {
  const listeners = {};
  const caches = fakeCaches();
  const network = { answer: null };
  loadScripts(['sw.js'], ['CACHE'], {
    self: { addEventListener: (type, listener) => (listeners[type] = listener) },
    location: { origin: SITE, href: MAX + 'sw.js' },
    caches,
    Response: { error: () => 'NO ANSWER' },
    fetch: async (address, { redirect }) => {
      if (network.answer == null) throw new TypeError('offline');
      if (network.answer === MOVED) return redirect === 'manual' ? { ok: false, type: 'opaqueredirect' } : { ok: true, redirected: true, clone: () => ({}) };
      const text = network.answer;
      return { ok: true, text, clone: () => ({ text }) };
    },
  });
  async function ask(address, mode = 'no-cors') {
    let answer;
    listeners.fetch({ request: { method: 'GET', url: MAX + address, mode, destination: '' }, respondWith: (promise) => (answer = promise) });
    if (answer === undefined) return 'NOT HANDLED';
    const response = await answer;
    await new Promise((resolve) => setTimeout(resolve, 0));
    return response.text || response;
  }
  return { caches, network, ask };
}

test('offline, a file is the latest one fetched, whatever its version number', async () => {
  const { caches, network, ask } = startWorker();
  network.answer = 'old style';
  await ask('css/app.css?v=42');
  network.answer = 'new style';
  await ask('css/app.css?v=43');
  network.answer = null;
  assert.strictEqual(await ask('css/app.css?v=43'), 'new style');
  assert.strictEqual(await ask('css/app.css?v=42'), 'new style', 'a page from before the release too');
  const files = [...caches.stores.values()][0];
  assert.deepStrictEqual([...files.keys()], [MAX + 'css/app.css'], 'one copy per file');
});

test('offline, a page opens whatever follows its name; an unknown page opens the first one', async () => {
  const { network, ask } = startWorker();
  network.answer = 'dashboard page';
  await ask('dashboard.html?year=9', 'navigate');
  network.answer = 'first page';
  await ask('', 'navigate');
  network.answer = null;
  assert.strictEqual(await ask('dashboard.html', 'navigate'), 'dashboard page');
  assert.strictEqual(await ask('dashboard.html?year=4', 'navigate'), 'dashboard page');
  assert.strictEqual(await ask('nothing-here.html', 'navigate'), 'first page');
  assert.strictEqual(await ask('js/nothing.js'), 'NO ANSWER');
});

test('a page that moved to another website: the browser follows it itself, and nothing is kept', async () => {
  const { caches, network, ask } = startWorker();
  network.answer = MOVED;
  assert.strictEqual((await ask('dashboard.html?year=9', 'navigate')).type, 'opaqueredirect');
  assert.strictEqual(caches.stores.size, 0);
});

test("Luc's files are none of its business: not answered, not kept", async () => {
  const { caches, network, ask } = startWorker();
  network.answer = 'page of Luc';
  assert.strictEqual(await ask('luc/luc.html', 'navigate'), 'NOT HANDLED');
  assert.strictEqual(await ask('luc/js/app.js?v=44'), 'NOT HANDLED');
  assert.strictEqual(caches.stores.size, 0);
});
