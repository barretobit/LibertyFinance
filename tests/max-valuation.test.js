// Max dashboard numbers: max/js/valuation.js (MaxValuation) and the rates of max/js/market.js (MaxMarket).
const { loadScripts, assertNear, test, assert } = require('./helpers');

const { MaxMarket, MaxValuation } = loadScripts(['max/js/market.js', 'max/js/valuation.js'], ['MaxMarket', 'MaxValuation'], { localStorage: {}, fetch: null });

const TODAY = '2026-12-17';

// 1 EUR = 1.10 USD, 1 CHF = 1.25 USD, gold 3110.34768 USD per ounce = 100 USD per gram.
const rates = MaxMarket.createRates({
  'EURUSD=X': { date: '2026-12-15', close: 1.1 },
  'CHFUSD=X': { date: '2026-12-16', close: 1.25 },
  'GC=F': { date: '2026-12-16', close: 3110.34768 },
});

let nextId = 1;
function account(details) {
  return {
    id: nextId++,
    portfolioId: 1,
    name: 'Account',
    type: 'Cash Account',
    currency: 'CHF',
    metalType: null,
    openingDate: '2026-01-01',
    openingValue: 0,
    openingQuantity: null,
    valueOnly: false,
    includeInNetWorth: true,
    includeInLiquidNetWorth: true,
    disabledOn: null,
    ...details,
  };
}

function transaction(accountId, type, date, amount, details = {}) {
  return { id: nextId++, accountId, type, date, amount, ...details };
}

function dashboardOf(data, withRates = rates) {
  return MaxValuation.buildDashboard({ profile: { id: 1, name: 'Personal', mainCurrency: 'CHF' }, portfolios: [{ id: 1, name: 'Main' }], ...data }, withRates, TODAY);
}

test('market: the latest close of each exchange rate and metal, nothing else', () => {
  const closes = MaxMarket.latestCloses([
    { symbol: 'EURUSD=X', date: '2026-12-15', close: 1.17 },
    { symbol: 'EURUSD=X', date: '2026-12-11', close: 1.16 },
    { symbol: 'GC=F', date: '2026-12-15', close: 3700 },
    { symbol: 'AAPL', date: '2026-12-15', close: 250 },
    { symbol: 'CHFUSD=X', date: '2026-12-16', close: 0 },
  ]);
  assert.deepStrictEqual(closes, { 'EURUSD=X': { date: '2026-12-15', close: 1.17 }, 'GC=F': { date: '2026-12-15', close: 3700 } });
});

test('market: rates go through the dollar, metals are priced per gram', () => {
  assertNear(rates.rate('EUR', 'CHF'), 1.1 / 1.25, 'EUR into CHF');
  assertNear(rates.rate('USD', 'CHF'), 1 / 1.25, 'USD into CHF');
  assert.strictEqual(rates.rate('CHF', 'CHF'), 1);
  assert.strictEqual(rates.rate('SEK', 'CHF'), null);
  assertNear(rates.metalPerGram('Gold', 'CHF'), 100 / 1.25, 'gold per gram in CHF');
  assert.strictEqual(rates.metalPerGram('Silver', 'CHF'), null);
  assert.strictEqual(rates.asOf, '2026-12-16');
});

test('market: the rates of a settled past day come from Randata once, then from this browser', async () => {
  const store = new Map();
  const fakeStorage = { getItem: (key) => (store.has(key) ? store.get(key) : null), setItem: (key, value) => store.set(key, String(value)) };
  const requests = [];
  const fakeFetch = async (url) => {
    requests.push(url);
    return { ok: true, json: async () => ({ data: [{ symbol: 'CHFUSD=X', date: '2026-09-30', close: 1.2 }, { symbol: 'AAPL', date: '2026-09-30', close: 250 }] }) };
  };
  const market = loadScripts(['max/js/market.js'], ['MaxMarket'], { localStorage: fakeStorage, fetch: fakeFetch }).MaxMarket;
  const pastRates = await market.loadOn('2026-09-30', TODAY);
  assertNear(pastRates.rate('USD', 'CHF'), 1 / 1.2, 'USD into CHF on 30 September');
  assert.ok(requests[0].endsWith('from=2026-09-20&to=2026-09-30'), requests[0]);
  await market.loadOn('2026-09-30', TODAY);
  assert.strictEqual(requests.length, 1, 'kept in this browser');
  await market.loadOn('2026-12-16', TODAY);
  await market.loadOn('2026-12-16', TODAY);
  assert.strictEqual(requests.length, 3, 'a day this recent may still change: asked again');
  const offline = loadScripts(['max/js/market.js'], ['MaxMarket'], { localStorage: fakeStorage, fetch: async () => ({ ok: false, status: 503 }) }).MaxMarket;
  assert.strictEqual(await offline.loadOn('2026-08-31', TODAY), null, 'Randata unreachable: null');
});

test('a cash account: opening value, deposits and withdrawals move it, a valuation sets it', () => {
  const savings = account({ openingValue: 1000 });
  const transactions = [
    transaction(savings.id, 'deposit', '2026-02-01', 500),
    transaction(savings.id, 'withdrawal', '2026-03-01', -200),
    transaction(savings.id, 'valuation', '2026-04-01', 2000),
    transaction(savings.id, 'deposit', '2026-05-01', 100),
    transaction(savings.id, 'deposit', '2027-01-01', 999),
  ];
  assert.strictEqual(MaxValuation.recordedBalance(savings, transactions, '2026-03-15'), 1300);
  assert.strictEqual(MaxValuation.recordedBalance(savings, transactions, TODAY), 2100);
});

test('before its opening date an account holds nothing: the opening value and grams count from that date on', () => {
  const savings = account({ openingDate: '2026-03-01', openingValue: 1000 });
  const transactions = [transaction(savings.id, 'deposit', '2026-04-01', 500)];
  assert.strictEqual(MaxValuation.recordedBalance(savings, transactions, '2026-02-28'), 0);
  assert.strictEqual(MaxValuation.recordedBalance(savings, transactions, '2026-03-01'), 1000);
  assert.strictEqual(MaxValuation.recordedBalance(savings, transactions, TODAY), 1500);
  const gold = account({ type: 'Precious Metal', metalType: 'Gold', openingDate: '2026-03-01', openingValue: 700, openingQuantity: 10 });
  assert.strictEqual(MaxValuation.metalGrams(gold, [], '2026-02-28'), 0);
  assert.strictEqual(MaxValuation.metalGrams(gold, [], '2026-03-01'), 10);
});

test('a share trade moves money inside the account: the value stays', () => {
  const broker = account({ type: 'Investment Account', openingValue: 5000 });
  const transactions = [transaction(broker.id, 'buy', '2026-06-01', 3000, { symbol: 'AAPL', quantity: 10, unitPrice: 300 })];
  assert.strictEqual(MaxValuation.recordedBalance(broker, transactions, TODAY), 5000);
});

test('a metal account is worth its grams at the market price, else at its last trade price', () => {
  const gold = account({ type: 'Precious Metal', metalType: 'Gold', openingValue: 700, openingQuantity: 10 });
  const transactions = [
    transaction(gold.id, 'buy', '2026-03-01', 1500, { quantity: 20, unitPrice: 75 }),
    transaction(gold.id, 'sell', '2026-09-01', -350, { quantity: 5, unitPrice: 70 }),
  ];
  assert.strictEqual(MaxValuation.metalGrams(gold, transactions, TODAY), 25);
  assertNear(dashboardOf({ accounts: [gold], transactions }).netWorth, 25 * 80, 'at the market price');
  const withoutRates = dashboardOf({ accounts: [gold], transactions }, null);
  assertNear(withoutRates.netWorth, 25 * 70, 'at the last trade price');
  assert.strictEqual(withoutRates.missingMetalPrice, false, 'no warning while the rates are not loaded');
  const withoutGold = dashboardOf({ accounts: [gold], transactions }, MaxMarket.createRates({ 'CHFUSD=X': { date: TODAY, close: 1.25 } }));
  assert.strictEqual(withoutGold.missingMetalPrice, true);
});

test('an asset: owned share of its depreciated value minus the mortgage, none once sold', () => {
  const car = { id: 1, accountId: 1, currency: 'CHF', purchaseDate: '2024-12-17', purchaseValue: 40000, mortgageAtPurchase: null, depreciationPercent: 10, ownershipPercent: 100, saleDate: null };
  assertNear(MaxValuation.assetOwnedValue(car, [], '2026-12-17'), 40000 * (1 - 0.1 * (730 / 365.25)), 'two years of 10%');
  assert.strictEqual(MaxValuation.assetOwnedValue(car, [], '2024-01-01'), 0, 'before the purchase');
  assert.strictEqual(MaxValuation.assetOwnedValue({ ...car, saleDate: '2026-06-01', saleValue: 30000 }, [], TODAY), 0, 'sold');

  const flat = { id: 2, accountId: 2, currency: 'CHF', purchaseDate: '2020-01-01', purchaseValue: 900000, mortgageAtPurchase: 600000, depreciationPercent: 0, ownershipPercent: 50, saleDate: null };
  const history = [
    { id: 1, kind: 'value', date: '2025-01-01', amount: 1000000 },
    { id: 2, kind: 'mortgage', date: '2025-06-01', amount: 500000 },
    { id: 3, kind: 'value', date: '2027-01-01', amount: 2000000 },
  ];
  assert.strictEqual(MaxValuation.assetOwnedValue(flat, history, TODAY), (1000000 - 500000) * 0.5);
  assert.strictEqual(MaxValuation.assetOwnedValue(flat, history, '2024-01-01'), (900000 - 600000) * 0.5);
});

test('net worth and liquid net worth follow the account flags; disabled accounts are left out', () => {
  const cash = account({ openingValue: 1000 });
  const pension = account({ type: 'Retirement Fund', openingValue: 5000, includeInLiquidNetWorth: false });
  const loanToFriend = account({ openingValue: 300, includeInNetWorth: false });
  const closed = account({ openingValue: 999, disabledOn: '2026-11-30' });
  const closingSoon = account({ openingValue: 50, disabledOn: '2026-12-31' });
  const dashboard = dashboardOf({ accounts: [cash, pension, loanToFriend, closed, closingSoon] });
  assert.strictEqual(dashboard.netWorth, 6050);
  assert.strictEqual(dashboard.liquidNetWorth, 1050);
  assert.strictEqual(dashboard.accountCount, 4);
  const portfolio = dashboard.portfolios[0];
  assert.strictEqual(portfolio.value, 6050, 'the portfolio counts only what is in net worth');
  assert.deepStrictEqual(portfolio.accounts.map((item) => item.value), [5000, 1000, 300, 50]);
  assert.strictEqual(portfolio.accounts.find((item) => item.id === loanToFriend.id).inNetWorth, false);
});

test('other currencies are converted into the main currency; a currency without a rate counts 1:1 and is named', () => {
  const euros = account({ currency: 'EUR', openingValue: 1000 });
  const kronor = account({ currency: 'SEK', openingValue: 500 });
  const dashboard = dashboardOf({ accounts: [euros, kronor] });
  assertNear(dashboard.netWorth, 1000 * (1.1 / 1.25) + 500, 'net worth');
  assert.deepStrictEqual(dashboard.missingRates, ['SEK']);
  assert.strictEqual(dashboard.needsRates, true);
  assert.strictEqual(dashboardOf({ accounts: [account({ openingValue: 1 })] }).needsRates, false, 'all in CHF: no rates needed');
});

test('portfolios and account types are sorted by value and share the net worth', () => {
  const cash = account({ portfolioId: 1, openingValue: 1000 });
  const broker = account({ portfolioId: 2, type: 'Investment Account', openingValue: 3000 });
  const dashboard = MaxValuation.buildDashboard(
    { profile: { mainCurrency: 'CHF' }, portfolios: [{ id: 1, name: 'Safety' }, { id: 2, name: 'Growth' }, { id: 3, name: 'Empty' }], accounts: [cash, broker] },
    rates,
    TODAY,
  );
  assert.deepStrictEqual(dashboard.portfolios.map((portfolio) => [portfolio.name, portfolio.share]), [['Growth', 75], ['Safety', 25]]);
  assert.deepStrictEqual(dashboard.accountTypes.map((group) => [group.type, group.share]), [['Investment Account', 75], ['Cash Account', 25]]);
});

function periodOf(data, period, startRates = null, today = TODAY, withRates = rates) {
  return MaxValuation.buildPeriod({ profile: { id: 1, name: 'Personal', mainCurrency: 'CHF' }, portfolios: [{ id: 1, name: 'Main' }], ...data }, period, withRates, startRates, today);
}

test('periods: YTD from 1 January, 3M, 6M and 1Y are calendar months with this one included', () => {
  assert.deepStrictEqual(
    MaxValuation.PERIODS.map((period) => MaxValuation.periodStart(period, '2026-12-17')),
    ['2026-01-01', '2026-10-01', '2026-07-01', '2026-01-01'],
  );
  assert.deepStrictEqual(
    MaxValuation.PERIODS.map((period) => MaxValuation.periodStart(period, '2027-01-05')),
    ['2027-01-01', '2026-11-01', '2026-08-01', '2026-02-01'],
  );
  assert.strictEqual(MaxValuation.periodStartDay('3m', '2026-12-17'), '2026-09-30');
  assert.strictEqual(MaxValuation.periodStartDay('ytd', '2027-01-05'), '2026-12-31');
});

test('period cash flow: income and planned expenses of its months, saved money and the savings rate', () => {
  const cash = account({ openingValue: 0 });
  const gold = account({ type: 'Precious Metal', metalType: 'Gold' });
  const pension = account({ type: 'Retirement Fund', valueOnly: true });
  const result = periodOf(
    {
      accounts: [cash, gold, pension],
      transactions: [
        transaction(cash.id, 'deposit', '2026-10-01', 1500),
        transaction(cash.id, 'withdrawal', '2026-11-05', -300),
        transaction(gold.id, 'buy', '2026-12-06', 400, { quantity: 5, unitPrice: 80 }),
        transaction(cash.id, 'valuation', '2026-12-10', 9999),
        transaction(pension.id, 'deposit', '2026-12-01', 900),
        transaction(cash.id, 'deposit', '2026-09-30', 7777),
        transaction(cash.id, 'deposit', '2026-12-28', 5555),
      ],
      incomes: [
        { id: 1, month: '2026-10', source: 'Salary', amount: 6000, currency: 'CHF' },
        { id: 2, month: '2026-11', source: 'Salary', amount: 6000, currency: 'CHF' },
        { id: 3, month: '2026-12', source: 'Bonus', amount: 1100, currency: 'EUR' },
        { id: 4, month: '2026-09', source: 'Salary', amount: 6000, currency: 'CHF' },
      ],
      expenses: [
        { id: 1, year: 2026, description: 'Rent', amount: 2000, currency: 'CHF', frequency: 'monthly', paymentMonth: null },
        { id: 2, year: 2026, description: 'Insurance', amount: 1200, currency: 'CHF', frequency: 'yearly', paymentMonth: null },
        { id: 3, year: 2026, description: 'Tax', amount: 3000, currency: 'CHF', frequency: 'yearly', paymentMonth: 12 },
        { id: 4, year: 2026, description: 'Holidays', amount: 5000, currency: 'CHF', frequency: 'yearly', paymentMonth: 7 },
        { id: 5, year: 2025, description: 'Old rent', amount: 1800, currency: 'CHF', frequency: 'monthly', paymentMonth: null },
      ],
    },
    '3m',
  );
  assert.strictEqual(result.startDate, '2026-10-01');
  assert.strictEqual(result.endDate, TODAY);
  assertNear(result.income, 6000 + 6000 + 1100 * (1.1 / 1.25), 'income of October to December, the bonus converted');
  assertNear(result.expenses, 3 * 2000 + 3 * 100 + 3000, 'planned for October to December');
  assert.strictEqual(result.saved, 1500 - 300 + 400, 'value-only money, other days and valuations are left out');
  assertNear(result.savingsRate, ((result.income - result.expenses) / result.income) * 100, '(income - expenses) ÷ income');
  assert.strictEqual(periodOf({ accounts: [cash] }, 'ytd').savingsRate, null, 'no income: no rate');
});

test('period expenses across a new year use each year\'s plan', () => {
  const result = periodOf(
    {
      expenses: [
        { id: 1, year: 2026, description: 'Rent', amount: 2000, currency: 'CHF', frequency: 'monthly', paymentMonth: null },
        { id: 2, year: 2027, description: 'Rent', amount: 2100, currency: 'CHF', frequency: 'monthly', paymentMonth: null },
        { id: 3, year: 2027, description: 'Insurance', amount: 1200, currency: 'CHF', frequency: 'yearly', paymentMonth: null },
      ],
    },
    '3m',
    null,
    '2027-01-15',
  );
  assertNear(result.expenses, 2000 + 2000 + 2100 + 100, 'November and December 2026, January 2027');
});

test('investment performance: value change minus the money added, on the start value plus that money', () => {
  const fund = account({ type: 'Investment Account', openingDate: '2025-06-01', openingValue: 10000 });
  const newFund = account({ type: 'Investment Account', openingDate: '2026-11-15', openingValue: 5000 });
  const pension = account({ type: 'Retirement Fund', valueOnly: true, openingValue: 40000 });
  const untracked = account({ type: 'Investment Account', trackPerformance: false, openingValue: 3000 });
  const houseAccount = account({ type: 'Tangible Asset' });
  const data = {
    accounts: [fund, newFund, pension, untracked, houseAccount],
    transactions: [
      transaction(fund.id, 'valuation', '2026-09-30', 11000),
      transaction(fund.id, 'deposit', '2026-11-01', 1000),
      transaction(fund.id, 'buy', '2026-11-02', 900, { symbol: 'VT', quantity: 9, unitPrice: 100 }),
      transaction(fund.id, 'valuation', '2026-12-15', 12500),
      transaction(newFund.id, 'valuation', '2026-12-10', 5200),
      transaction(pension.id, 'valuation', '2026-12-01', 45000),
      transaction(untracked.id, 'valuation', '2026-12-01', 9000),
    ],
    assets: [{ id: 900, accountId: houseAccount.id, name: 'House', currency: 'CHF', purchaseDate: '2026-11-01', purchaseValue: 500000, depreciationPercent: -2, ownershipPercent: 100, mortgageAtPurchase: 0 }],
  };
  const performance = periodOf(data, '3m').performance;
  assert.strictEqual(performance.accountCount, 2, 'value-only, untracked and asset accounts are left out');
  assert.strictEqual(performance.startValue, 11000 + 5000, 'value on 30 September, and the new account\'s opening value');
  assert.strictEqual(performance.moneyAdded, 1000, 'a share trade adds no money');
  assert.strictEqual(performance.endValue, 12500 + 5200);
  assert.strictEqual(performance.gain, 500 + 200);
  assertNear(performance.percent, (700 / 17000) * 100, 'gain ÷ (start value + money added)');
  assert.strictEqual(periodOf({ accounts: [pension] }, '3m').performance.accountCount, 0);
  assert.strictEqual(periodOf({ accounts: [pension] }, '3m').performance.percent, null);
});

test('investment performance of metal and other currencies uses the rates of the day before the period', () => {
  const gold = account({ type: 'Precious Metal', metalType: 'Gold', openingDate: '2026-05-01', openingValue: 0 });
  const transactions = [transaction(gold.id, 'buy', '2026-05-01', 700, { quantity: 10, unitPrice: 70 })];
  // On 30 September: 1 CHF = 1.25 USD, gold 90 USD per gram = 72 CHF per gram.
  const startRates = MaxMarket.createRates({
    'CHFUSD=X': { date: '2026-09-30', close: 1.25 },
    'GC=F': { date: '2026-09-30', close: 90 * 31.1034768 },
  });
  const withStartRates = periodOf({ accounts: [gold], transactions }, '3m', startRates);
  assertNear(withStartRates.performance.startValue, 720, '10 g at 72 CHF');
  assertNear(withStartRates.performance.endValue, 800, '10 g at 80 CHF');
  assertNear(withStartRates.performance.gain, 80, 'the gold price rose');
  assert.strictEqual(withStartRates.needsStartRates, true);
  assert.strictEqual(withStartRates.startRatesMissing, false);

  const withoutStartRates = periodOf({ accounts: [gold], transactions }, '3m');
  assertNear(withoutStartRates.performance.gain, 0, 'today\'s rates stand in');
  assert.strictEqual(withoutStartRates.startRatesMissing, true);

  const cash = account({ openingValue: 100 });
  assert.strictEqual(periodOf({ accounts: [cash] }, '3m').needsStartRates, false, 'all in CHF: no start rates needed');
});

test('latest transactions: newest first, the 10 most recent', () => {
  const cash = account({ name: 'Savings' });
  const transactions = [];
  for (let day = 1; day <= 12; day++) transactions.push(transaction(cash.id, 'deposit', '2026-11-' + String(day).padStart(2, '0'), day));
  const recent = dashboardOf({ accounts: [cash], transactions }).recentTransactions;
  assert.strictEqual(recent.length, 10);
  assert.strictEqual(recent[0].date, '2026-11-12');
  assert.strictEqual(recent[0].accountName, 'Savings');
  assert.strictEqual(recent[9].date, '2026-11-03');
});
