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

function historyOf(data, period = 'ytd', withRates = rates) {
  const portfolios = [
    { id: 1, name: 'Main' },
    { id: 2, name: 'Growth' },
  ];
  return MaxValuation.buildPortfolioHistory({ profile: { id: 1, name: 'Personal', mainCurrency: 'CHF' }, portfolios, transactions: [], ...data }, period, withRates, TODAY);
}

test('portfolio history: the days run from the day before the period to today, 60 at most', () => {
  const days = MaxValuation.historyDays('2025-12-31', TODAY);
  assert.strictEqual(days[0], '2025-12-31');
  assert.strictEqual(days[days.length - 1], TODAY);
  assert.ok(days.length <= MaxValuation.HISTORY_POINTS, days.length + ' days');
  assert.deepStrictEqual(days, [...days].sort(), 'in date order');
  assert.strictEqual(new Set(days).size, days.length, 'each day once');
  assert.deepStrictEqual(MaxValuation.historyDays('2026-11-30', '2026-12-03'), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'], 'a short period: every day');
});

test('portfolio history: each portfolio from the day before the period to today, and its change', () => {
  const cash = account({ openingDate: '2025-06-01', openingValue: 1000 });
  const euros = account({ portfolioId: 2, currency: 'EUR', openingDate: '2025-01-01', openingValue: 1250 });
  const transactions = [
    transaction(cash.id, 'deposit', '2025-12-31', 200),
    transaction(cash.id, 'deposit', '2026-03-10', 500),
    transaction(cash.id, 'withdrawal', TODAY, 100),
  ];
  const histories = historyOf({ accounts: [cash, euros], transactions });

  const main = histories.get(1);
  assert.strictEqual(main.points[0].date, '2025-12-31');
  assertNear(main.startValue, 1200, 'a deposit on the day before the period is in the start value');
  assertNear(main.points.find((point) => point.date >= '2026-03-10').value, 1700, 'after the March deposit');
  assertNear(main.endValue, 1600, 'today');
  assertNear(main.change, 400);
  assertNear(main.percent, (400 / 1200) * 100);
  assertNear(main.endValue, dashboardOf({ accounts: [cash], transactions }).portfolios[0].value, 'ends on the dashboard value');

  const growth = histories.get(2);
  assertNear(growth.startValue, 1250 * (1.1 / 1.25), 'today\'s rate on every day');
  assertNear(growth.change, 0, 'no rate moves in the line');
});

test('portfolio history: a new account starts at zero with no percent; net worth flags and disabled accounts as on the dashboard', () => {
  const opened = account({ openingDate: '2026-04-01', openingValue: 800 });
  const loanToFriend = account({ openingDate: '2025-01-01', openingValue: 300, includeInNetWorth: false });
  const closed = account({ openingDate: '2025-01-01', openingValue: 400, disabledOn: '2026-06-01' });

  const main = historyOf({ accounts: [opened, loanToFriend, closed] }).get(1);
  assertNear(main.startValue, 400, 'the closed account counts until it is disabled; the loan never');
  assertNear(main.points.find((point) => point.date >= '2026-06-01').value, 800, 'only the new account once the other is closed');
  assertNear(main.endValue, 800);

  const onlyNew = historyOf({ accounts: [opened] }).get(1);
  assertNear(onlyNew.startValue, 0);
  assertNear(onlyNew.change, 800);
  assert.strictEqual(onlyNew.percent, null, 'no percent on a start of zero');

  assert.strictEqual(historyOf({ accounts: [closed] }).has(1), false, 'no active account today: no history, as on the dashboard');
  assert.strictEqual(historyOf({ accounts: [opened] }).has(2), false, 'a portfolio without accounts');
});

function investmentsOf(data, period, startRates = null) {
  return MaxValuation.buildInvestmentPerformance({ profile: { id: 1, name: 'Personal', mainCurrency: 'CHF' }, portfolios: [{ id: 1, name: 'Main' }], transactions: [], ...data }, period, rates, startRates, TODAY);
}

test('investment performance per account: each tracked account in its own currency, highest gain first', () => {
  const fund = account({ name: 'Fund', type: 'Investment Account', openingDate: '2025-06-01', openingValue: 10000 });
  const newFund = account({ name: 'New fund', type: 'Investment Account', openingDate: '2026-11-15', openingValue: 5000 });
  const euroBroker = account({ name: 'Euro broker', type: 'Investment Account', currency: 'EUR', openingDate: '2025-01-01', openingValue: 20000 });
  const pension = account({ type: 'Retirement Fund', valueOnly: true, openingValue: 40000 });
  const untracked = account({ type: 'Investment Account', trackPerformance: false, openingValue: 3000 });
  const closed = account({ type: 'Investment Account', openingValue: 1000, disabledOn: '2026-12-01' });
  const transactions = [
    transaction(fund.id, 'valuation', '2026-09-30', 11000),
    transaction(fund.id, 'deposit', '2026-11-01', 1000),
    transaction(fund.id, 'buy', '2026-11-02', 900, { symbol: 'VT', quantity: 9, unitPrice: 100 }),
    transaction(fund.id, 'valuation', '2026-12-15', 12500),
    transaction(newFund.id, 'valuation', '2026-12-10', 5200),
    transaction(euroBroker.id, 'withdrawal', '2026-10-15', 2000),
    transaction(euroBroker.id, 'valuation', '2026-12-01', 17100),
    transaction(pension.id, 'valuation', '2026-12-01', 45000),
  ];
  const result = investmentsOf({ accounts: [fund, newFund, euroBroker, pension, untracked, closed], transactions }, '3m');
  assert.deepStrictEqual(
    result.accounts.map((item) => item.name),
    ['Fund', 'New fund', 'Euro broker'],
    'value-only, untracked and disabled accounts left out; highest gain in CHF first, a loss last',
  );

  const [fundResult, newFundResult, euros] = result.accounts;
  assertNear(euros.gainInMain, -900 * (1.1 / 1.25), 'compared in CHF at today\'s rate');
  assert.strictEqual(euros.currency, 'EUR');
  assert.strictEqual(euros.gain, 17100 - 20000 + 2000, 'in euros: a withdrawal is money taken out, not a loss');
  assertNear(euros.percent, (-900 / 18000) * 100);
  assert.strictEqual(fundResult.gain, 500, 'value change minus the deposit; a share trade adds no money');
  assertNear(fundResult.percent, (500 / 12000) * 100);
  assert.strictEqual(newFundResult.startValue, 5000, 'opened during the period: the opening value is its start value');
  assert.strictEqual(newFundResult.gain, 200);

  const together = periodOf({ accounts: [fund, newFund], transactions }, '3m').performance;
  assert.strictEqual(fundResult.gain + newFundResult.gain, together.gain, 'in the main currency, the lines add up to the period card\'s return');
  assert.strictEqual(result.needsStartRates, false, 'no metal: no start rates needed');
});

test('investment performance per account: metal uses the price of the day before the period, no percent without a base', () => {
  const gold = account({ name: 'Gold', type: 'Precious Metal', metalType: 'Gold', openingDate: '2026-05-01', openingValue: 0 });
  const transactions = [transaction(gold.id, 'buy', '2026-05-01', 700, { quantity: 10, unitPrice: 70 })];
  const startRates = MaxMarket.createRates({
    'CHFUSD=X': { date: '2026-09-30', close: 1.25 },
    'GC=F': { date: '2026-09-30', close: 90 * 31.1034768 },
  });
  const withStartRates = investmentsOf({ accounts: [gold], transactions }, '3m', startRates);
  assertNear(withStartRates.accounts[0].gain, 80, '10 g from 72 to 80 CHF a gram');
  assertNear(withStartRates.accounts[0].percent, (80 / 720) * 100);
  assert.strictEqual(withStartRates.needsStartRates, true);
  assert.strictEqual(withStartRates.startRatesMissing, false);

  const withoutStartRates = investmentsOf({ accounts: [gold], transactions }, '3m');
  assertNear(withoutStartRates.accounts[0].gain, 0, 'today\'s price stands in');
  assert.strictEqual(withoutStartRates.startRatesMissing, true);

  const empty = account({ name: 'Empty', type: 'Investment Account', openingValue: 0 });
  assert.strictEqual(investmentsOf({ accounts: [empty] }, 'ytd').accounts[0].percent, null, 'nothing invested: no percent');
});

// ==================== Incomes and expenses of a year ====================

const CHF_PROFILE = { id: 1, name: 'Test', mainCurrency: 'CHF' };

function income(month, date, source, amount, currency = 'CHF') {
  return { id: nextId++, month, date, source, amount, currency, notes: '' };
}

function expense(year, description, amount, frequency, details = {}) {
  return { id: nextId++, year, description, amount, currency: 'CHF', frequency, paymentMonth: null, notes: '', ...details };
}

test('income year: monthly totals in the main currency, the latest month and income first', () => {
  const incomes = [
    income('2026-11', '2026-11-25', 'Salary', 8000),
    income('2026-12', '2026-12-05', 'Freelance', 1100, 'EUR'),
    income('2026-12', null, 'Bonus', 500),
    income('2026-12', '2026-12-25', 'Salary', 8000),
    income('2025-12', '2025-12-25', 'Salary', 7000),
  ];
  const result = MaxValuation.buildIncomeYear({ profile: CHF_PROFILE, incomes }, 2026, rates, TODAY);
  assert.deepStrictEqual(result.months.map((month) => month.month), ['2026-12', '2026-11']);
  assert.deepStrictEqual(result.months[0].incomes.map((item) => item.source), ['Salary', 'Freelance', 'Bonus'], 'by date, the one without a date last');
  assertNear(result.months[0].total, 8000 + 1100 * (1.1 / 1.25) + 500, 'EUR at today\'s rate');
  assertNear(result.total, 16000 + 968 + 500);
  assertNear(result.perMonth, result.total / 2, 'spread over the 2 months that have an income');
  assert.strictEqual(result.needsRates, true);
  assert.deepStrictEqual(result.missingRates, []);
});

test('income year: the year in progress compares only its months so far with the year before', () => {
  const incomes = [
    income('2025-03', '2025-03-25', 'Salary', 6000),
    income('2025-07', '2025-07-25', 'Salary', 6000),
    income('2026-03', '2026-03-25', 'Salary', 9000),
  ];
  const inProgress = MaxValuation.buildIncomeYear({ profile: CHF_PROFILE, incomes }, 2026, rates, '2026-05-10');
  assert.strictEqual(inProgress.comparedMonths, 5);
  assert.deepStrictEqual(inProgress.change, { amount: 3000, percent: 50 }, 'July 2025 is after May: left out');

  const finished = MaxValuation.buildIncomeYear({ profile: CHF_PROFILE, incomes }, 2025, rates, '2026-05-10');
  assert.strictEqual(finished.comparedMonths, 12);
  assert.strictEqual(finished.change, null, '2024 has no income');
  assert.strictEqual(finished.needsRates, false);

  assert.strictEqual(MaxValuation.buildIncomeYear({ profile: CHF_PROFILE, incomes }, 2027, rates, TODAY).change, null, '2027 has no income: no change, not -100%');

  const empty = MaxValuation.buildIncomeYear({ profile: CHF_PROFILE, incomes: [] }, 2026, rates, TODAY);
  assert.strictEqual(empty.total, 0);
  assert.strictEqual(empty.perMonth, 0);
  assert.deepStrictEqual(empty.months, []);
});

test('expense year: monthly ones count twelve times, the costliest first, against the plan of the year before', () => {
  const expenses = [
    expense(2026, 'Insurance', 3000, 'yearly', { paymentMonth: 3 }),
    expense(2026, 'Rent', 2000, 'monthly'),
    expense(2026, 'Streaming', 100, 'yearly', { currency: 'EUR' }),
    expense(2025, 'Rent', 1800, 'monthly'),
    expense(2027, 'Rent', 2100, 'monthly'),
  ];
  const result = MaxValuation.buildExpenseYear({ profile: CHF_PROFILE, expenses }, 2026, rates);
  assert.deepStrictEqual(result.expenses.map((item) => item.description), ['Rent', 'Insurance', 'Streaming']);
  assert.strictEqual(result.expenses[0].yearlyCost, 24000);
  assertNear(result.expenses[2].yearlyCost, 100 * (1.1 / 1.25));
  assertNear(result.total, 24000 + 3000 + 88);
  assertNear(result.perMonth, result.total / 12);
  assertNear(result.change.amount, result.total - 21600);
  assertNear(result.change.percent, ((result.total - 21600) / 21600) * 100);
  assert.strictEqual(MaxValuation.buildExpenseYear({ profile: CHF_PROFILE, expenses }, 2025, rates).change, null, '2024 has no plan');
  assert.strictEqual(MaxValuation.buildExpenseYear({ profile: CHF_PROFILE, expenses }, 2028, rates).change, null, '2028 has no plan: no change, not -100%');
  assert.strictEqual(MaxValuation.yearlyCost(expenses[0]), 3000);
  assert.strictEqual(MaxValuation.yearlyCost(expenses[1]), 24000);
});

test('a one-off expense costs its amount once, in its payment month', () => {
  const expenses = [expense(2026, 'Rent', 2000, 'monthly'), expense(2026, 'New laptop', 1800, 'once', { paymentMonth: 9 })];
  assert.strictEqual(MaxValuation.yearlyCost(expenses[1]), 1800);
  const year = MaxValuation.buildExpenseYear({ profile: CHF_PROFILE, expenses }, 2026, rates);
  assert.deepStrictEqual(year.expenses.map((item) => item.description), ['Rent', 'New laptop']);
  assertNear(year.total, 24000 + 1800);
  const period = (name) => MaxValuation.buildPeriod({ profile: CHF_PROFILE, expenses }, name, rates, null, TODAY).expenses;
  assertNear(period('3m'), 3 * 2000, 'October to December: September is not in it');
  assertNear(period('6m'), 6 * 2000 + 1800, 'July to December: September is in it');
});

test('the year of incomes and expenses agrees with the period card: a whole year of planned expenses', () => {
  const expenses = [expense(2026, 'Rent', 2000, 'monthly'), expense(2026, 'Insurance', 1200, 'yearly')];
  const year = MaxValuation.buildExpenseYear({ profile: CHF_PROFILE, expenses }, 2026, rates);
  const period = MaxValuation.buildPeriod({ profile: CHF_PROFILE, expenses }, 'ytd', rates, null, TODAY);
  assertNear(year.total, period.expenses, 'YTD in December covers the twelve months');
});
