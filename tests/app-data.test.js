// Data rules in js/app.js: the balance replay run on every open, and deleting an account
const { loadScripts, assertNear, test, assert } = require('./helpers');

// Loads js/app.js on top of js/db.js with `profile` as the only file, and opens it.
// `market` holds the Randata classes ({ fx, metal }) the app reads prices from.
async function openApp(profile, market = {}) {
  const files = { 'profile.json': JSON.stringify(profile) };
  const adapter = {
    kind: 'dir',
    async read(name) { return name in files ? files[name] : null; },
    async write(name, content) { files[name] = content; },
    async backup() {},
  };
  const fakeStorage = { async get() { return adapter; }, consumePendingOpen() { return null; } };
  const fakeGlobals = {
    window: { location: { search: '?file=profile.json' } },
    document: { addEventListener() {} },
    Storage: fakeStorage,
    // Without market data every currency counts 1:1 and metals have no price
    Randata: { async readClass(assetClass) { return market[assetClass] || { data: {} }; } },
  };
  const { App, DB } = loadScripts(['js/utils.js', 'js/market-rates.js', 'js/valuation.js', 'js/db.js', 'js/app.js'], ['App', 'DB'], fakeGlobals);
  await DB.open();
  return { App, DB, savedProfile: () => JSON.parse(files['profile.json']) };
}

const account = (id, accountType, extra) => ({ id, portfolioId: 1, name: 'Account ' + id, currency: 'CHF', accountType, currentValue: 0, ...extra });

test('replay: balances follow date order, and a first valuation counts its amount, not a stale balance', async () => {
  const { App, savedProfile } = await openApp({
    accounts: [account(1, 'Cash Account', { currentValue: 999 })],
    transactions: [
      { id: 1, accountId: 1, type: 'deposit', amount: 100, date: '2026-03-01', balanceAfter: 999 },
      { id: 2, accountId: 1, type: 'valuation', amount: 500, date: '2026-01-01', balanceAfter: 999 },
      { id: 3, accountId: 1, type: 'withdrawal', amount: -50, date: '2026-04-01', balanceAfter: 999 },
    ],
  });
  await App._recomputeAllBalances();
  const profile = savedProfile();
  const balanceById = Object.fromEntries(profile.transactions.map((transaction) => [transaction.id, transaction.balanceAfter]));
  assert.deepStrictEqual(balanceById, { 1: 600, 2: 500, 3: 550 });
  assert.strictEqual(profile.accounts[0].currentValue, 550);
});

test('replay: metal quantities and values follow date order from the opening quantity', async () => {
  const { App, savedProfile } = await openApp({
    accounts: [account(1, 'Precious Metal', { metalType: 'Gold', quantity: 12, openingQuantity: 10, pricePerGram: 0 })],
    transactions: [
      { id: 1, accountId: 1, type: 'buy', amount: 300, quantity: 5, pricePerGram: 60, date: '2026-02-01', balanceAfter: 0 },
      { id: 2, accountId: 1, type: 'sell', amount: -210, quantity: 3, pricePerGram: 70, date: '2026-01-01', balanceAfter: 0 },
    ],
  });
  await App._recomputeAllBalances();
  const profile = savedProfile();
  const [buy, sell] = profile.transactions;
  assert.strictEqual(sell.quantityAfter, 7);
  assertNear(sell.balanceAfter, 490, 'sell balance');
  assert.strictEqual(buy.quantityAfter, 12);
  assertNear(buy.balanceAfter, 720, 'buy balance');
  assert.strictEqual(profile.accounts[0].quantity, 12);
  assertNear(profile.accounts[0].currentValue, 720, 'account value');
});

test('deleting an account removes it from goals, so a new account with its id is not funding them', async () => {
  const { App, DB, savedProfile } = await openApp({
    accounts: [account(1, 'Cash Account'), account(2, 'Cash Account')],
    goals: [{ id: 1, name: 'Car', target: 1000, order: 1, allocations: [{ accountId: 1, pct: 100 }, { accountId: 2, pct: 100 }] }],
  });
  await App._deleteAccountWithHistory(2);
  const newAccountId = await DB.add('accounts', account(null, 'Cash Account'));
  assert.strictEqual(newAccountId, 2);
  assert.deepStrictEqual(savedProfile().goals[0].allocations, [{ accountId: 1, pct: 100 }]);
});

// A watch bought for 1000 and sold for 1200, with its ADD and SELL rows
const soldWatchProfile = () => ({
  accounts: [account(1, 'Tangible Asset')],
  assets: [{ id: 1, accountId: 1, name: 'Watch', purchaseValue: 1000, depreciationPct: 0, purchaseDate: '2026-01-01', currency: 'CHF', accountType: 'Tangible Asset', sold: true, saleValue: 1200, saleDate: '2026-06-01' }],
  transactions: [
    { id: 1, accountId: 1, assetId: 1, type: 'asset-add', amount: 1000, date: '2026-01-01', balanceAfter: 1000 },
    { id: 2, accountId: 1, assetId: 1, type: 'asset-sell', amount: 1200, date: '2026-06-01', balanceAfter: 0 },
  ],
});

// Opens the app with the confirm dialog answered YES and no page to redraw
async function openAppConfirming(profile) {
  const opened = await openApp(profile);
  Object.assign(opened.App, { confirm: async () => true, toast() {}, route() {} });
  return opened;
}

test('deleting an asset SELL row un-sells the asset, which counts in the account again', async () => {
  const { App, savedProfile } = await openAppConfirming(soldWatchProfile());
  await App.deleteTransaction(2);
  const profile = savedProfile();
  assert.deepStrictEqual(profile.transactions.map((transaction) => transaction.type), ['asset-add']);
  const { sold, saleValue, saleDate } = profile.assets[0];
  assert.deepStrictEqual({ sold, saleValue, saleDate }, { sold: false, saleValue: null, saleDate: null });
  assertNear(profile.accounts[0].currentValue, 1000, 'account value');
});

test('deleting an asset ADD row deletes the asset with all its rows', async () => {
  const { App, savedProfile } = await openAppConfirming(soldWatchProfile());
  await App.deleteTransaction(1);
  const profile = savedProfile();
  assert.deepStrictEqual(profile.assets, []);
  assert.deepStrictEqual(profile.transactions, []);
  assert.strictEqual(profile.accounts[0].currentValue, 0);
});

test('metal accounts get one market value per ended month, kept in line with trades and prices', async () => {
  const today = new Date().toISOString().substring(0, 10);
  const monthEnd = (monthsBack) => {
    const date = new Date(Date.UTC(Number(today.substring(0, 4)), Number(today.substring(5, 7)) - 1 - monthsBack + 1, 0));
    return date.toISOString().substring(0, 10);
  };
  const threeMonthsAgo = monthEnd(3).substring(0, 8) + '05';
  // Gold at 100 CHF a gram since well before the buy
  const market = {
    fx: { data: { 'CHFUSD=X': [{ date: '2020-01-02', close: 1 }] } },
    metal: { data: { 'GC=F': [{ date: '2020-01-02', close: 3110.34768 }] } },
  };
  const { App, DB, savedProfile } = await openApp({
    accounts: [account(1, 'Precious Metal', { metalType: 'Gold', quantity: 10, openingQuantity: 0, pricePerGram: 90 })],
    transactions: [{ id: 1, accountId: 1, type: 'buy', amount: 900, quantity: 10, pricePerGram: 90, date: threeMonthsAgo, balanceAfter: 900 }],
  }, market);
  await DB.batch(() => App._recomputeAllBalances());
  const autoEntries = () => savedProfile().transactions.filter((transaction) => transaction.auto).sort((first, second) => first.date.localeCompare(second.date));
  assert.deepStrictEqual(autoEntries().map((entry) => [entry.date, entry.amount, entry.quantityAfter]),
    [[monthEnd(3), 1000, 10], [monthEnd(2), 1000, 10], [monthEnd(1), 1000, 10]], 'three ended months at 10 g x 100');
  assert.strictEqual(savedProfile().accounts[0].currentValue, 1000, 'the latest month-end price is the account price');

  const before = JSON.stringify(savedProfile());
  await DB.batch(() => App._recomputeAllBalances());
  assert.strictEqual(JSON.stringify(savedProfile()), before, 'a second recompute changes nothing');

  market.metal = { data: { 'GC=F': [{ date: '2020-01-02', close: 3110.34768 * 1.1 }] } };
  await DB.batch(() => App._recomputeAllBalances());
  assert.deepStrictEqual(autoEntries().map((entry) => entry.amount), [1100, 1100, 1100], 'a new price updates the entries');

  await DB.remove('transactions', 1);
  await DB.batch(() => App._recomputeAllBalances());
  assert.deepStrictEqual(autoEntries(), [], 'without the buy there is nothing to value');
});
