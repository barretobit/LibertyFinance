// Max Wall Street market data: max/js/wall-street-store.js
const { loadScripts, test, assert } = require('./helpers');

// Without IndexedDB the store keeps its data in memory. answers: what Randata sends, in order.
function storeWith(answers) {
  const fetch = async () => ({ ok: true, status: 200, json: async () => answers.shift() });
  return loadScripts(['max/js/wall-street-store.js'], ['MaxWallStreetStore'], { fetch, indexedDB: undefined }).MaxWallStreetStore;
}

const FULL = { as_of: '2026-12-21', assets: [{ symbol: '^GSPC', type: 'index', close: 5000, base: {} }] };
const EMPTY = { as_of: null, count: 0, assets: [] };

test('an overview is kept and read again', async () => {
  const store = storeWith([FULL]);
  assert.strictEqual(await store.savedOverview(), null);
  assert.deepStrictEqual((await store.fetchOverview()).overview, FULL);
  assert.deepStrictEqual((await store.savedOverview()).overview, FULL);
});

test('an overview without assets is refused, and the copy kept stays', async () => {
  const store = storeWith([EMPTY, FULL, EMPTY]);
  await assert.rejects(store.fetchOverview(), /no market data/);
  assert.strictEqual(await store.savedOverview(), null, 'nothing kept');
  await store.fetchOverview();
  await assert.rejects(store.fetchOverview(), /no market data/);
  assert.deepStrictEqual((await store.savedOverview()).overview, FULL, 'the last prices stay');
});
