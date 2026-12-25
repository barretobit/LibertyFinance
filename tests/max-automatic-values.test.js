// Accounts priced by the market in Max (automatic values), closed accounts and the goals' outlook:
// js/market.js (MaxMarket) and js/valuation.js (MaxValuation).
const { loadScripts, assertNear, test, assert } = require('./helpers');

const { MaxMarket, MaxValuation, MaxWallStreetFigures } = loadScripts(
  ['js/market.js', 'js/valuation.js', 'js/wall-street-figures.js'],
  ['MaxMarket', 'MaxValuation', 'MaxWallStreetFigures'],
  { localStorage: {}, fetch: null },
);

const TODAY = '2026-12-17';
const close = (value) => ({ date: '2026-12-16', close: value });
// 1 CHF = 1.25 USD, 1 GBP = 1.5 USD, gold 100 USD per gram.
const CLOSES = { 'CHFUSD=X': close(1.25), 'GBPUSD=X': close(1.5), 'GC=F': close(3110.34768), AAPL: close(250), 'NESN.SW': close(80), 'BP.L': close(500) };
const rates = MaxMarket.createRates(CLOSES);

let nextId = 1;
const account = (details) => ({
  id: nextId++, portfolioId: 1, name: 'Account', type: 'Investment Account', currency: 'CHF', metalType: null, openingDate: '2026-01-01', openingValue: 0,
  openingQuantity: null, trackPerformance: true, valueOnly: false, automaticValues: true, includeInNetWorth: true, includeInLiquidNetWorth: true, disabledOn: null, ...details,
});
const transaction = (accountId, type, date, amount, details = {}) => ({ id: nextId++, accountId, type, date, amount, ...details });
const buy = (accountId, date, symbol, quantity, unitPrice) => transaction(accountId, 'buy', date, quantity * unitPrice, { symbol, quantity, unitPrice });
const sell = (accountId, date, symbol, quantity, unitPrice) => transaction(accountId, 'sell', date, -quantity * unitPrice, { symbol, quantity, unitPrice });
const dataOf = (accounts, transactions, more = {}) => ({ profile: { id: 1, name: 'Personal', mainCurrency: 'CHF' }, portfolios: [{ id: 1, name: 'Main' }], accounts, transactions, ...more });
const netWorthOf = (accounts, transactions, withRates = rates) => MaxValuation.buildDashboard(dataOf(accounts, transactions), withRates, TODAY).netWorth;

test('market: a share is priced in the currency of its exchange, turned into the account’s', () => {
  assertNear(rates.sharePrice('NESN.SW', 'CHF'), 80, 'Swiss');
  assertNear(rates.sharePrice('AAPL', 'CHF'), 200, 'American');
  assertNear(rates.sharePrice('BP.L', 'USD'), 7.5, 'London quotes pence');
  assert.strictEqual(rates.sharePrice('MSFT', 'CHF'), null, 'no price');
  assert.strictEqual(rates.sharePrice('AAPL', 'SEK'), null, 'no rate');
});

test('market: the quote currencies are those of the Wall Street page', () => {
  ['AAPL', 'BRK-B', 'BTC-USD', 'NESN.SW', 'SAP.DE', '7203.T', '005930.KS', '0700.HK', 'MC.PA', 'BP.L', 'ENI.MI', 'TCS.NS', 'SAN.MC', 'NOVO-B.CO', 'ASML.AS', 'ABI.BR', 'ATCO-A.ST', 'EQNR.OL', 'RY.TO', 'BHP.AX', '2330.TW', '600519.SS', '300750.SZ', '2222.SR', 'D05.SI'].forEach((symbol) => {
    assert.deepStrictEqual({ ...MaxMarket.quoteOf(symbol) }, { ...MaxWallStreetFigures.priceCurrencyOf({ symbol, type: 'stock' }) }, symbol);
  });
});

test('market: past days need the metals, the shares of automatic accounts and their currencies', () => {
  const automatic = account();
  const manual = account({ automaticValues: false });
  const gold = account({ type: 'Precious Metal', metalType: 'Gold' });
  const data = dataOf([automatic, manual, gold], [buy(automatic.id, '2026-02-01', 'BP.L', 1, 1), sell(automatic.id, '2026-03-01', 'BP.L', 1, 1), buy(manual.id, '2026-02-01', 'AAPL', 1, 1)]);
  assert.deepStrictEqual([...MaxMarket.pricedSymbolsOf(data)], ['BP.L', 'GC=F'], 'one sold too: it counted on earlier days');
  assert.deepStrictEqual([...MaxMarket.symbolsOf(data)], ['BP.L', 'CHFUSD=X', 'GBPUSD=X', 'GC=F']);
});

test('automatic values: an account is worth its shares at today’s price', () => {
  const shares = account();
  const transactions = [buy(shares.id, '2026-02-01', 'NESN.SW', 10, 70), buy(shares.id, '2026-03-01', 'AAPL', 5, 180), sell(shares.id, '2026-05-01', 'AAPL', 2, 190)];
  assertNear(netWorthOf([shares], transactions), 10 * 80 + 3 * 200, 'shares held');
  assertNear(netWorthOf([shares], transactions, null), 10 * 70 + 3 * 190, 'without prices: the latest trade of each');
  assertNear(netWorthOf([shares], []), 0, 'nothing yet');
  const dashboard = MaxValuation.buildDashboard(dataOf([shares], [buy(shares.id, '2026-02-01', 'XYZ', 10, 7)]), rates, TODAY);
  assertNear(dashboard.netWorth, 70, 'a share without a price counts at its latest trade');
  assert.deepStrictEqual([...dashboard.missingSharePrices], ['XYZ']);
  assert.strictEqual(dashboard.needsRates, true);
});

test('automatic values: what is bought is money in, what is sold money out', () => {
  const shares = account();
  const transactions = [buy(shares.id, '2026-02-01', 'NESN.SW', 10, 70), sell(shares.id, '2026-05-01', 'NESN.SW', 4, 75)];
  const period = MaxValuation.buildPeriod(dataOf([shares], transactions), 'ytd', rates, rates, TODAY);
  assertNear(period.saved, 700 - 300, 'saved');
  assertNear(period.performance.gain, 6 * 80 - 400, 'gain');
  const [holding] = MaxValuation.buildPortfolios(dataOf([shares], transactions), rates, TODAY).portfolios[0].accounts[0].holdings;
  assertNear(holding.value, 480, 'value of the shares');
  assertNear(holding.gain, 480 - 420, 'against what they cost');
});

test('automatic values: an account of stocks and funds shows the fees it paid', () => {
  const [withFees, byHand] = [account(), account({ automaticValues: false })];
  const paid = (accountId, type, fee, date = '2026-02-01') => ({ ...transaction(accountId, type, date, type === 'buy' ? 700 + fee : fee - 70), symbol: 'NESN.SW', quantity: type === 'buy' ? 10 : 1, unitPrice: 70, fee });
  const transactions = [paid(withFees.id, 'buy', 5), paid(withFees.id, 'sell', 2.5), paid(withFees.id, 'buy', 100, '2027-01-01'), paid(byHand.id, 'buy', 9)];
  const { accounts } = MaxValuation.buildPortfolios(dataOf([withFees, byHand], transactions), rates, TODAY).portfolios[0];
  assertNear(accounts.find((item) => item.id === withFees.id).fees, 7.5, 'up to today');
  assertNear(accounts.find((item) => item.id === byHand.id).fees, 0, 'an account updated by hand shows none');
});

test('automatic values: the values typed before the switch stay as its history', () => {
  const shares = account({ openingValue: 500 });
  const transactions = [transaction(shares.id, 'deposit', '2026-02-01', 200), transaction(shares.id, 'valuation', '2026-06-30', 760), buy(shares.id, '2026-02-02', 'NESN.SW', 10, 70), buy(shares.id, '2026-09-01', 'NESN.SW', 1, 78)];
  assert.strictEqual(MaxValuation.sharesCountFrom(shares, transactions), '2026-06-30');
  const history = MaxValuation.buildPortfolioHistory(dataOf([shares], transactions), 'ytd', rates, TODAY).get(1);
  const valueOn = (date) => history.points.filter((point) => point.date <= date).pop().value;
  assertNear(valueOn('2026-01-15'), 500, 'the opening value');
  assertNear(valueOn('2026-05-01'), 700, 'with the deposit; the buy moved money inside');
  assertNear(valueOn('2026-08-01'), 800, 'its shares');
  assertNear(history.endValue, 880, 'today');
  assertNear(MaxValuation.buildPeriod(dataOf([shares], transactions), 'ytd', rates, rates, TODAY).saved, 200 + 78, 'only the deposit and the later buy are money in');
  assertNear(netWorthOf([shares], transactions.slice(0, 2)), 760, 'without a buy the last value stays');
  assert.strictEqual(MaxValuation.sharesCountFrom(shares, [buy(shares.id, '2026-07-01', 'NESN.SW', 1, 1), transactions[0]]), '2026-07-01', 'the first buy, when it is later');
});

test('automatic values: a chart counts metal and shares at the price of each day', () => {
  const shares = account();
  const gold = account({ type: 'Precious Metal', metalType: 'Gold', openingQuantity: 1, openingValue: 50 });
  const data = dataOf([shares, gold], [buy(shares.id, '2026-01-01', 'NESN.SW', 10, 70)]);
  const closesOn = (date) => (date < '2026-07-01' ? { 'NESN.SW': close(60), 'GC=F': close(3110.34768 / 2) } : {});
  const { points } = MaxValuation.buildPortfolioHistory(data, 'ytd', rates, TODAY, closesOn).get(1);
  assertNear(points.find((point) => point.date > '2026-02-01').value, 600 + 40, 'the prices of that day');
  assertNear(points.find((point) => point.date > '2026-08-01').value, 800 + 80, 'today’s when there are none');
});

// ----- Real closing prices: Randata lowers `close` for every dividend paid later -----

// A page opened with what the browser keeps (store) and a Randata that has these histories.
function openMarket(store, histories, requests = []) {
  const localStorage = { getItem: (key) => (store.has(key) ? store.get(key) : null), setItem: (key, value) => store.set(key, String(value)) };
  const fetch = async (url) => {
    const symbol = decodeURIComponent(url.split('/finance/overview/')[1]);
    requests.push(symbol);
    return histories[symbol] ? { ok: true, status: 200, json: async () => histories[symbol] } : { ok: false, status: 404 };
  };
  return loadScripts(['js/market.js'], ['MaxMarket'], { localStorage, fetch }).MaxMarket;
}
const NESTLE = { source: 'database', date: ['2025-12-30', '2026-06-30', '2026-12-16'], close: [75, 78, 80], real_close: [79, 81, null] };

test('real closes: today’s price is the one traded, or `close` while there is no real one yet', () => {
  const closes = MaxMarket.latestCloses([
    { symbol: 'NESN.SW', date: '2026-12-15', close: 77, real_close: 79 },
    { symbol: 'NESN.SW', date: '2026-12-16', close: 78, real_close: 80 },
    { symbol: 'TCS.NS', date: '2026-12-16', close: 2500, real_close: null },
    { symbol: 'GC=F', date: '2026-12-16', close: 4300 },
  ]);
  assert.deepStrictEqual(Object.entries(closes).map(([symbol, quote]) => symbol + ' ' + quote.close), ['NESN.SW 80', 'TCS.NS 2500', 'GC=F 4300']);
});

test('real closes: past days and charts count shares at the price traded that day', async () => {
  const market = openMarket(new Map(), { 'NESN.SW': NESTLE });
  assertNear((await market.loadOn('2025-12-31', TODAY, ['NESN.SW'])).sharePrice('NESN.SW', 'CHF'), 79, 'the day before the year');
  assertNear((await market.loadOn('2026-12-16', TODAY, ['NESN.SW'])).sharePrice('NESN.SW', 'CHF'), 80, 'no real close yet');
  const shares = account({ openingDate: '2025-01-01' });
  const data = dataOf([shares], [buy(shares.id, '2025-02-01', 'NESN.SW', 10, 70)]);
  const closesOn = await market.loadPriceHistory(data, TODAY);
  assertNear(closesOn('2026-07-02')['NESN.SW'].close, 81, 'chart');
  const startRates = await market.loadOn('2025-12-31', TODAY, ['NESN.SW']);
  assertNear(MaxValuation.buildPeriod(data, 'ytd', rates, startRates, TODAY).performance.gain, 10 * (80 - 79), 'the gain of the year is the change in price');
});

test('real closes: days this browser kept before are asked again, once', async () => {
  const store = new Map([['liberty-finance-max-market-history', JSON.stringify({ '2025-12-31': { 'NESN.SW': { date: '2025-12-30', close: 75 } } })]]);
  const requests = [];
  const priceOn = async () => (await openMarket(store, { 'NESN.SW': NESTLE }, requests).loadOn('2025-12-31', TODAY, ['NESN.SW'])).sharePrice('NESN.SW', 'CHF');
  assertNear(await priceOn(), 79, 'not the lower price kept');
  assertNear(await priceOn(), 79, 'kept');
  assert.deepStrictEqual(requests, ['NESN.SW']);
});

test('closed accounts: listed with their last value, the last closed first', () => {
  const first = account({ name: 'First', automaticValues: false, openingValue: 100, disabledOn: '2026-03-01' });
  const second = account({ name: 'Second', automaticValues: false, openingValue: 200, disabledOn: TODAY });
  const later = account({ name: 'Later', automaticValues: false, openingValue: 200, disabledOn: '2027-01-01' });
  const closed = MaxValuation.buildClosedAccounts(dataOf([first, second, later], [transaction(first.id, 'withdrawal', '2026-02-01', -40)]), rates, TODAY);
  assert.deepStrictEqual(closed.map(({ name, value, closedOn, portfolioName }) => [name, value, closedOn, portfolioName].join(' ')), ['Second 200 2026-12-17 Main', 'First 60 2026-03-01 Main']);
});

// ----- Goals -----

const monthly = (accountId, amount, months = ['06', '07', '08', '09', '10', '11']) => months.map((month) => transaction(accountId, amount < 0 ? 'withdrawal' : 'deposit', '2026-' + month + '-05', amount));
const goal = (name, target, priority, ...accountIds) => ({ id: nextId++, name, target, priority, allocations: accountIds.map((accountId) => ({ accountId, sharePercent: 100 })) });
const outlooks = (accounts, transactions, goals) =>
  MaxValuation.buildGoalForecast(dataOf(accounts, transactions, { goals }), rates, null, TODAY).goals.map((item) => [item.name, item.outlook, item.reachedMonth].filter(Boolean).join(' '));

test('goals: the month each is reached at the usual pace of its accounts, in priority order', () => {
  const cash = account({ type: 'Cash Account', automaticValues: false, openingDate: '2026-05-01', openingValue: 1000 });
  const transactions = monthly(cash.id, 500);
  // 4000 today, 500 more every month.
  const goals = [goal('Buffer', 3000, 1, cash.id), goal('Trip', 2000, 2, cash.id), goal('Car', 6000, 3, cash.id), goal('House', 900000, 4, cash.id)];
  assert.deepStrictEqual(outlooks([cash], transactions, goals), ['Buffer reached', 'Trip predicted 2027-02', 'Car predicted 2028-02', 'House tooFar']);
  assertNear(MaxValuation.buildGoalForecast(dataOf([cash], transactions, { goals }), rates, null, TODAY).changePerMonth, 500, 'the pace');
});

test('goals: a one-off does not count as the usual pace', () => {
  const cash = account({ type: 'Cash Account', automaticValues: false, openingDate: '2026-03-01', openingValue: 1000 });
  const transactions = [...monthly(cash.id, 100), transaction(cash.id, 'deposit', '2026-08-20', 20000)];
  const forecast = MaxValuation.buildGoalForecast(dataOf([cash], transactions, { goals: [goal('Car', 30000, 1, cash.id)] }), rates, null, TODAY);
  assertNear(forecast.changePerMonth, 500 / 7, 'eight months, one of them left out');
});

test('goals: no prediction without a pace or without history', () => {
  const shrinking = account({ type: 'Cash Account', automaticValues: false, openingDate: '2026-03-01', openingValue: 9000 });
  const fresh = account({ type: 'Cash Account', automaticValues: false, openingDate: '2026-11-01', openingValue: 100 });
  const once = account({ type: 'Cash Account', automaticValues: false, openingDate: '2026-03-01', openingValue: 100 });
  const transactions = [...monthly(shrinking.id, -100), transaction(once.id, 'deposit', '2026-08-01', 100)];
  const goals = [goal('Shrinking', 10000, 1, shrinking.id), goal('Fresh', 10000, 2, fresh.id), goal('Once', 10000, 3, once.id), goal('None', 10000, 4)];
  assert.deepStrictEqual(outlooks([shrinking, fresh, once], transactions, goals), ['Shrinking notAtThisPace', 'Fresh tooEarly', 'Once notAtThisPace', 'None tooEarly']);
});

test('goals: shares grow at the pace of their prices and buys, with the prices of each month', () => {
  const shares = account({ openingDate: '2026-08-01' });
  const goals = [goal('Freedom', 1200, 1, shares.id)];
  const data = dataOf([shares], [buy(shares.id, '2026-08-01', 'NESN.SW', 10, 40)], { goals });
  const prices = { '2026-08-31': 50, '2026-09-30': 60, '2026-10-31': 70, '2026-11-30': 80 };
  const ratesByDay = new Map(Object.entries(prices).map(([day, price]) => [day, rates.withCloses({ 'NESN.SW': close(price) })]));
  const forecast = MaxValuation.buildGoalForecast(data, rates, ratesByDay, TODAY);
  assertNear(forecast.changePerMonth, 100, 'ten shares, 10 francs more each month');
  assert.strictEqual(forecast.goals[0].reachedMonth, '2027-04');
  assert.deepStrictEqual([...forecast.ratesDays], Object.keys(prices));
  assert.strictEqual(forecast.missingDays.length, 0);
});
