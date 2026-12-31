// Max dashboard numbers: js/valuation.js (MaxValuation) and the rates of js/market.js (MaxMarket).
const { loadScripts, assertNear, test, assert } = require('./helpers');

const { MaxMarket, MaxValuation } = loadScripts(['js/market.js', 'js/valuation.js'], ['MaxMarket', 'MaxValuation'], { localStorage: {}, ApiClient: null });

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
  return MaxValuation.buildDashboard({ user: { id: 1, name: 'Personal', mainCurrency: 'CHF' }, portfolios: [{ id: 1, name: 'Main' }], ...data }, withRates, TODAY);
}

test('market: the latest close of each symbol, without the indexes', () => {
  const closes = MaxMarket.latestCloses([
    { symbol: 'EURUSD=X', date: '2026-12-15', close: 1.17 },
    { symbol: 'EURUSD=X', date: '2026-12-11', close: 1.16 },
    { symbol: 'GC=F', date: '2026-12-15', close: 3700 },
    { symbol: 'AAPL', date: '2026-12-15', close: 250 },
    { symbol: '^GSPC', date: '2026-12-15', close: 7000 },
    { symbol: 'CHFUSD=X', date: '2026-12-16', close: 0 },
  ]);
  assert.deepStrictEqual(closes, { 'EURUSD=X': { date: '2026-12-15', close: 1.17 }, 'GC=F': { date: '2026-12-15', close: 3700 }, AAPL: { date: '2026-12-15', close: 250 } });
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
  const answers = {
    'CHFUSD%3DX': { source: 'database', date: ['2026-08-31', '2026-09-29', '2026-10-01', '2026-12-16'], close: [1.1, 1.2, 9, 1.25] },
    'EURUSD%3DX': { source: 'database', date: ['2026-09-30'], close: [1.14] },
  };
  const loadMarket = async (path) => {
    const symbol = path.split('/overview/')[1];
    requests.push(symbol);
    return answers[symbol] || null;
  };
  // A page opened: what it keeps in memory starts empty.
  const openPage = () => loadScripts(['js/market.js'], ['MaxMarket'], { localStorage: fakeStorage, ApiClient: { loadMarket } }).MaxMarket;
  const page = openPage();
  const [september, august] = await Promise.all([page.loadOn('2026-09-30', TODAY, ['CHFUSD=X']), page.loadOn('2026-08-31', TODAY, ['CHFUSD=X'])]);
  assertNear(september.rate('USD', 'CHF'), 1 / 1.2, 'the latest close on or before 30 September');
  assertNear(august.rate('USD', 'CHF'), 1 / 1.1, 'USD into CHF on 31 August');
  assert.deepStrictEqual(requests, ['CHFUSD%3DX'], 'days asked together share one request per symbol');

  requests.length = 0;
  await openPage().loadOn('2026-09-30', TODAY, ['CHFUSD=X']);
  assert.deepStrictEqual(requests, [], 'kept in this browser');
  const both = await openPage().loadOn('2026-09-30', TODAY, ['CHFUSD=X', 'EURUSD=X']);
  assertNear(both.rate('EUR', 'CHF'), 1.14 / 1.2, 'a currency added later');
  assert.deepStrictEqual(requests, ['EURUSD%3DX'], 'only the new currency is asked for');

  requests.length = 0;
  await openPage().loadOn('2026-12-16', TODAY, ['CHFUSD=X']);
  await openPage().loadOn('2026-12-16', TODAY, ['CHFUSD=X']);
  assert.strictEqual(requests.length, 2, 'a day this recent may still change: asked again');

  const unknown = await openPage().loadOn('2026-09-30', TODAY, ['CHFUSD=X', 'XXXUSD=X']);
  assert.strictEqual(unknown.rate('XXX', 'CHF'), null, 'a currency Randata does not know has no rate');
  assertNear(unknown.rate('USD', 'CHF'), 1 / 1.2, 'the others have theirs');
  assert.strictEqual(await openPage().loadOn('2026-07-31', TODAY, ['CHFUSD=X']), null, 'no close in the days before: null');
});

test('market: past rates that could not be loaded are null, and asked again', async () => {
  const store = new Map();
  const fakeStorage = { getItem: (key) => (store.has(key) ? store.get(key) : null), setItem: (key, value) => store.set(key, String(value)) };
  let load = async () => { throw new Error('There are no market prices at the moment.'); };
  const market = loadScripts(['js/market.js'], ['MaxMarket'], { localStorage: fakeStorage, ApiClient: { loadMarket: () => load() } }).MaxMarket;
  assert.strictEqual(await market.loadOn('2024-08-30', TODAY, ['CHFUSD=X']), null, 'Randata unreachable');
  load = async () => ({ source: 'database', date: ['2024-08-30'], close: [1.18] });
  assertNear((await market.loadOn('2024-08-30', TODAY, ['CHFUSD=X'])).rate('USD', 'CHF'), 1 / 1.18, 'asked again');

  // Without its database Randata sends the last year only: an older day is not taken for one without a price.
  store.clear();
  const lastYear = { source: 'cache', date: ['2026-08-31'], close: [1.2] };
  const withoutDatabase = loadScripts(['js/market.js'], ['MaxMarket'], { localStorage: fakeStorage, ApiClient: { loadMarket: async () => lastYear } }).MaxMarket;
  assert.strictEqual(await withoutDatabase.loadOn('2024-08-30', TODAY, ['CHFUSD=X']), null);
  assertNear((await withoutDatabase.loadOn('2026-08-31', TODAY, ['CHFUSD=X'])).rate('USD', 'CHF'), 1 / 1.2, 'a day of the last year');
});

test('market: today’s rates are the latest closes up to today, else the copy kept', async () => {
  const store = new Map();
  const fakeStorage = { getItem: (key) => (store.has(key) ? store.get(key) : null), setItem: (key, value) => store.set(key, String(value)) };
  const asked = [];
  const bar = (date, close) => ({ symbol: 'CHFUSD=X', date, close });
  let answer = { data: [bar('2026-12-16', 1.2), bar(TODAY, 1.25), bar('2027-01-01', 9)] };
  const loadMarket = async (path) => {
    asked.push(path);
    return answer;
  };
  const { MaxMarket: market } = loadScripts(['js/market.js'], ['MaxMarket'], { localStorage: fakeStorage, ApiClient: { loadMarket } });
  assertNear((await market.load(TODAY)).rate('CHF', 'USD'), 1.25, 'not the price of a later day');
  assert.deepStrictEqual(asked, ['/recent']);
  answer = null;
  assertNear((await market.load(TODAY)).rate('CHF', 'USD'), 1.25, 'the copy kept');
});

test('market: the symbols a user needs: main currency, accounts, assets and metals, without the dollar', () => {
  const data = {
    user: { mainCurrency: 'CHF' },
    accounts: [{ currency: 'EUR', metalType: null }, { currency: 'USD', metalType: null }, { currency: 'CHF', metalType: 'Gold' }],
    assets: [{ currency: 'GBP' }, { currency: 'EUR' }],
  };
  assert.deepStrictEqual(MaxMarket.symbolsOf(data), ['CHFUSD=X', 'EURUSD=X', 'GBPUSD=X', 'GC=F']);
  assert.deepStrictEqual(MaxMarket.symbolsOf({ user: { mainCurrency: 'USD' } }), []);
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

test('a loan: nothing before its first balance, then the latest one', () => {
  const loan = { id: 1, assetId: 2, goesDown: false };
  const history = [
    { id: 1, kind: 'mortgage', loanId: 1, date: '2025-01-15', amount: 300000 },
    { id: 2, kind: 'mortgage', loanId: 1, date: '2026-06-15', amount: 280000 },
    { id: 3, kind: 'mortgage', loanId: 9, date: '2025-01-15', amount: 7 },
    { id: 4, kind: 'value', date: '2025-01-15', amount: 900000 },
  ];
  assert.strictEqual(MaxValuation.loanOwed(loan, history, '2025-01-14'), 0);
  assert.strictEqual(MaxValuation.loanOwed(loan, history, '2026-06-14'), 300000, 'it stays the same in between');
  assert.strictEqual(MaxValuation.loanOwed(loan, history, '2036-06-15'), 280000, 'and for good after the last one');
});

test('a loan that goes down: by its rate and payment every month, by the bank when there is a balance', () => {
  // 200000 over 20 years at 3%: the annuity of a bank.
  const payment = (200000 * 0.0025) / (1 - Math.pow(1.0025, -240));
  const loan = { id: 1, assetId: 2, goesDown: true, ratePercent: 3, monthlyPayment: payment };
  const first = { id: 1, kind: 'mortgage', loanId: 1, date: '2020-01-31', amount: 200000 };
  const owed = (date, history = [first], changed = loan) => MaxValuation.loanOwed(changed, history, date);
  assert.strictEqual(owed('2020-02-28'), 200000, 'no payment yet');
  assertNear(owed('2020-02-29'), 200000 * 1.0025 - payment, 'the last day of a shorter month');
  assertNear(owed('2020-03-30'), owed('2020-02-29'), 'the day before the second payment');
  assert.ok(Math.abs(owed('2040-01-31')) < 0.01, 'paid off after 20 years');
  assert.strictEqual(owed('2050-01-31'), 0, 'and never below 0');
  assertNear(owed('2021-01-31', [first], { ...loan, ratePercent: 0, monthlyPayment: 1000 }), 188000, 'without interest');
  assert.strictEqual(owed('2030-01-31', [first], { ...loan, monthlyPayment: 100 }), 200000, 'a payment below the interest makes no debt grow');

  // Two balances: a straight line between them whatever the terms, the terms after the second.
  const history = [first, { id: 2, kind: 'mortgage', loanId: 1, date: '2022-01-31', amount: 180000 }];
  assertNear(owed('2021-01-31', history), 200000 - 20000 * (366 / 731));
  assert.strictEqual(owed('2021-01-31', history), owed('2021-01-31', history, { ...loan, ratePercent: 9, monthlyPayment: 5000 }));
  assertNear(owed('2022-02-28', history), 180000 * 1.0025 - payment);
  assert.strictEqual(owed('2021-01-31', [first, { ...history[1], amount: 250000 }]), 200000, 'one that was raised stays until then');
});

test('a home with several loans: all count, also in net worth and its forecast', () => {
  const property = account({ type: 'Real Estate', currency: 'CHF' });
  const flat = { id: 5, accountId: property.id, currency: 'CHF', purchaseDate: '2024-01-01', purchaseValue: 900000, mortgageAtPurchase: 600000, depreciationPercent: 0, ownershipPercent: 50, saleDate: null };
  const loans = [{ id: 1, assetId: 5, goesDown: false }, { id: 2, assetId: 5, goesDown: true, ratePercent: 0, monthlyPayment: 1000 }];
  const assetHistory = [
    { id: 1, assetId: 5, kind: 'mortgage', loanId: 1, date: '2024-01-01', amount: 400000 },
    { id: 2, assetId: 5, kind: 'mortgage', loanId: 2, date: '2026-12-01', amount: 100000 },
  ];
  assert.strictEqual(dashboardOf({ accounts: [property], assets: [flat], assetHistory, loans }).netWorth, (900000 - 500000) * 0.5);
  assert.strictEqual(dashboardOf({ accounts: [property], assets: [flat], assetHistory: [], loans: [] }).netWorth, (900000 - 600000) * 0.5, 'without loans: the mortgage from before them');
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
    { user: { mainCurrency: 'CHF' }, portfolios: [{ id: 1, name: 'Safety' }, { id: 2, name: 'Growth' }, { id: 3, name: 'Empty' }], accounts: [cash, broker] },
    rates,
    TODAY,
  );
  assert.deepStrictEqual(dashboard.portfolios.map((portfolio) => [portfolio.name, portfolio.share]), [['Growth', 75], ['Safety', 25]]);
  assert.deepStrictEqual(dashboard.accountTypes.map((group) => [group.type, group.share]), [['Investment Account', 75], ['Cash Account', 25]]);
});

function periodOf(data, period, startRates = null, today = TODAY, withRates = rates) {
  return MaxValuation.buildPeriod({ user: { id: 1, name: 'Personal', mainCurrency: 'CHF' }, portfolios: [{ id: 1, name: 'Main' }], ...data }, period, withRates, startRates, today);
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
  return MaxValuation.buildPortfolioHistory({ user: { id: 1, name: 'Personal', mainCurrency: 'CHF' }, portfolios, transactions: [], ...data }, period, withRates, TODAY);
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

test('portfolio history: a new account starts with what it held, no change; net worth flags and disabled accounts as on the dashboard', () => {
  const opened = account({ openingDate: '2026-04-01', openingValue: 800 });
  const loanToFriend = account({ openingDate: '2025-01-01', openingValue: 300, includeInNetWorth: false });
  const closed = account({ openingDate: '2025-01-01', openingValue: 400, disabledOn: '2026-06-01' });

  const main = historyOf({ accounts: [opened, loanToFriend, closed] }).get(1);
  assertNear(main.startValue, 400, 'the closed account counts until it is disabled; the loan never');
  assertNear(main.points.find((point) => point.date >= '2026-06-01').value, 800, 'only the new account once the other is closed');
  assertNear(main.endValue, 800);

  const onlyNew = historyOf({ accounts: [opened] }).get(1);
  assertNear(onlyNew.startValue, 0);
  assertNear(onlyNew.started, 800);
  assertNear(onlyNew.change, 0, 'what the account already held is no rise');
  assertNear(onlyNew.percent, 0);
  assertNear(onlyNew.points.find((point) => point.date >= '2026-03-01' && point.date < '2026-04-01').started, 0, 'nothing before it was opened');

  assert.strictEqual(historyOf({ accounts: [closed] }).has(1), false, 'no active account today: no history, as on the dashboard');
  assert.strictEqual(historyOf({ accounts: [opened] }).has(2), false, 'a portfolio without accounts');
});

function investmentsOf(data, period, startRates = null) {
  return MaxValuation.buildInvestmentPerformance({ user: { id: 1, name: 'Personal', mainCurrency: 'CHF' }, portfolios: [{ id: 1, name: 'Main' }], transactions: [], ...data }, period, rates, startRates, TODAY);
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

test('gains per portfolio: its tracked accounts added up in the main currency, money moved is no gain', () => {
  const accounts = [
    account({ portfolioId: 1, type: 'Investment Account', openingDate: '2025-06-01', openingValue: 1000 }),
    account({ portfolioId: 1, type: 'Investment Account', currency: 'EUR', openingDate: '2025-06-01', openingValue: 1000 }),
    account({ portfolioId: 1, type: 'Cash Account', trackPerformance: false, openingDate: '2025-06-01', openingValue: 500 }),
    account({ portfolioId: 2, type: 'Cash Account', trackPerformance: false, openingDate: '2025-06-01', openingValue: 500 }),
  ];
  const transactions = [
    transaction(accounts[0].id, 'withdrawal', '2026-11-01', 900),
    transaction(accounts[0].id, 'valuation', '2026-12-01', 150),
    transaction(accounts[1].id, 'valuation', '2026-12-01', 1100),
    transaction(accounts[3].id, 'deposit', '2026-11-01', 5000),
  ];
  const data = { accounts, transactions };
  const gains = MaxValuation.portfolioGains(data, investmentsOf(data, '3m'));
  assertNear(gains.get(1).gain, 50 + 100 * (1.1 / 1.25), 'the withdrawal is no loss; EUR at today\'s rate');
  assertNear(gains.get(1).base, 100 + 1000 * (1.1 / 1.25));
  assert.deepStrictEqual(gains.get(1).accounts.map((item) => item.id).sort(), [accounts[0].id, accounts[1].id]);
  assert.strictEqual(gains.has(2), false, 'no account tracks its performance');
});

// ==================== Incomes and expenses of a year ====================

const CHF_USER = { id: 1, name: 'Test', mainCurrency: 'CHF' };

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
  const result = MaxValuation.buildIncomeYear({ user: CHF_USER, incomes }, 2026, rates, TODAY);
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
  const inProgress = MaxValuation.buildIncomeYear({ user: CHF_USER, incomes }, 2026, rates, '2026-05-10');
  assert.strictEqual(inProgress.comparedMonths, 5);
  assert.deepStrictEqual(inProgress.change, { amount: 3000, percent: 50 }, 'July 2025 is after May: left out');

  const finished = MaxValuation.buildIncomeYear({ user: CHF_USER, incomes }, 2025, rates, '2026-05-10');
  assert.strictEqual(finished.comparedMonths, 12);
  assert.strictEqual(finished.change, null, '2024 has no income');
  assert.strictEqual(finished.needsRates, false);

  assert.strictEqual(MaxValuation.buildIncomeYear({ user: CHF_USER, incomes }, 2027, rates, TODAY).change, null, '2027 has no income: no change, not -100%');

  const empty = MaxValuation.buildIncomeYear({ user: CHF_USER, incomes: [] }, 2026, rates, TODAY);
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
  const result = MaxValuation.buildExpenseYear({ user: CHF_USER, expenses }, 2026, rates);
  assert.deepStrictEqual(result.expenses.map((item) => item.description), ['Rent', 'Insurance', 'Streaming']);
  assert.strictEqual(result.expenses[0].yearlyCost, 24000);
  assertNear(result.expenses[2].yearlyCost, 100 * (1.1 / 1.25));
  assertNear(result.total, 24000 + 3000 + 88);
  assertNear(result.perMonth, result.total / 12);
  assertNear(result.change.amount, result.total - 21600);
  assertNear(result.change.percent, ((result.total - 21600) / 21600) * 100);
  assert.strictEqual(MaxValuation.buildExpenseYear({ user: CHF_USER, expenses }, 2025, rates).change, null, '2024 has no plan');
  assert.strictEqual(MaxValuation.buildExpenseYear({ user: CHF_USER, expenses }, 2028, rates).change, null, '2028 has no plan: no change, not -100%');
  assert.strictEqual(MaxValuation.yearlyCost(expenses[0]), 3000);
  assert.strictEqual(MaxValuation.yearlyCost(expenses[1]), 24000);
});

test('a one-off expense costs its amount once, in its payment month', () => {
  const expenses = [expense(2026, 'Rent', 2000, 'monthly'), expense(2026, 'New laptop', 1800, 'once', { paymentMonth: 9 })];
  assert.strictEqual(MaxValuation.yearlyCost(expenses[1]), 1800);
  const year = MaxValuation.buildExpenseYear({ user: CHF_USER, expenses }, 2026, rates);
  assert.deepStrictEqual(year.expenses.map((item) => item.description), ['Rent', 'New laptop']);
  assertNear(year.total, 24000 + 1800);
  const period = (name) => MaxValuation.buildPeriod({ user: CHF_USER, expenses }, name, rates, null, TODAY).expenses;
  assertNear(period('3m'), 3 * 2000, 'October to December: September is not in it');
  assertNear(period('6m'), 6 * 2000 + 1800, 'July to December: September is in it');
});

test('the year of incomes and expenses agrees with the period card: a whole year of planned expenses', () => {
  const expenses = [expense(2026, 'Rent', 2000, 'monthly'), expense(2026, 'Insurance', 1200, 'yearly')];
  const year = MaxValuation.buildExpenseYear({ user: CHF_USER, expenses }, 2026, rates);
  const period = MaxValuation.buildPeriod({ user: CHF_USER, expenses }, 'ytd', rates, null, TODAY);
  assertNear(year.total, period.expenses, 'YTD in December covers the twelve months');
});

// ==================== Monthly and yearly performance ====================

// The cards start at the first month with both an income and an expense: these say 2020, at no amount.
const CASH_FLOW_SINCE_2020 = { incomes: [income('2020-01', null, 'Salary', 0)], expenses: [expense(2020, 'Rent', 0, 'monthly')] };

function monthlyOf(data, ratesByDay = new Map(), today = TODAY) {
  return MaxValuation.buildMonthlyPerformance({ user: CHF_USER, ...CASH_FLOW_SINCE_2020, ...data }, rates, ratesByDay, today);
}

function yearlyOf(data, ratesByDay = new Map(), today = TODAY) {
  return MaxValuation.buildYearlyPerformance({ user: CHF_USER, ...CASH_FLOW_SINCE_2020, ...data }, rates, ratesByDay, today);
}

function monthOf(result, month) {
  return result.months.find((item) => item.month === month);
}

test('monthly card: the last 12 months, none before both incomes and expenses are registered', () => {
  const months = monthlyOf({ accounts: [account({ openingDate: '2024-03-01', openingValue: 100 })] }).months;
  assert.deepStrictEqual(
    months.map((month) => month.month),
    ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'],
  );
  assert.deepStrictEqual([months[0].startDay, months[0].startDate, months[0].endDate, months[0].isRunning], ['2025-12-31', '2026-01-01', '2026-01-31', false]);
  assert.deepStrictEqual([months[11].startDate, months[11].endDate, months[11].isRunning], ['2026-12-01', TODAY, true], 'the month in progress runs to today');

  const accounts = [account({ openingDate: '2024-03-01', openingValue: 100 })];
  const monthsOf = (incomes, expenses) => monthlyOf({ accounts, incomes, expenses }).months.map((month) => month.month);
  const salary = income('2026-10', null, 'Salary', 5000);
  assert.deepStrictEqual(monthsOf([salary], [expense(2026, 'Rent', 900, 'monthly')]), ['2026-10', '2026-11', '2026-12'], 'the first income came after the first expense');
  assert.deepStrictEqual(monthsOf([salary], [expense(2026, 'Tax', 900, 'once', { paymentMonth: 11 })]), ['2026-11', '2026-12'], 'the first expense came after the first income');
  assert.deepStrictEqual(monthsOf([salary], []), [], 'no expenses: no month');
  assert.deepStrictEqual(monthsOf([], [expense(2026, 'Rent', 900, 'monthly')]), [], 'no incomes: no month');
  assert.deepStrictEqual(monthsOf([income('2027-01', null, 'Salary', 5000)], [expense(2026, 'Rent', 900, 'monthly')]), [], 'only a coming income: no month yet');
});

test('monthly card: a month\'s cash flow, what was saved and the share of the surplus saved', () => {
  const cash = account({ openingDate: '2026-01-01' });
  const pension = account({ type: 'Retirement Fund', valueOnly: true });
  const result = monthlyOf({
    accounts: [cash, pension],
    transactions: [
      transaction(cash.id, 'deposit', '2026-11-03', 2500),
      transaction(cash.id, 'withdrawal', '2026-11-20', -500),
      transaction(pension.id, 'deposit', '2026-11-10', 800),
      transaction(cash.id, 'deposit', '2026-12-01', 999),
    ],
    incomes: [income('2026-09', null, 'Salary', 6000), income('2026-11', '2026-11-25', 'Salary', 6000), income('2026-11', null, 'Freelance', 1100, 'EUR'), income('2026-12', null, 'Salary', 6000)],
    expenses: [expense(2026, 'Rent', 2000, 'monthly'), expense(2026, 'Insurance', 1200, 'yearly'), expense(2026, 'Tax', 3000, 'yearly', { paymentMonth: 12 })],
  });
  const november = monthOf(result, '2026-11');
  assertNear(november.income, 6000 + 1100 * (1.1 / 1.25), 'EUR at today\'s rate');
  assertNear(november.expenses, 2000 + 100, 'the rent and a twelfth of the insurance; the tax is paid in December');
  assertNear(november.surplus, november.income - 2100);
  assertNear(november.surplusRate, (november.surplus / november.income) * 100, 'surplus ÷ income');
  assert.strictEqual(november.saved, 2000, 'value-only money and other months are left out');
  assertNear(november.surplusSaved, (2000 / november.surplus) * 100, 'saved ÷ surplus');

  const december = monthOf(result, '2026-12');
  assertNear(december.expenses, 2000 + 100 + 3000);
  assertNear(december.surplusSaved, (999 / 900) * 100, 'above 100%: money from before was saved too');

  const october = monthOf(result, '2026-10');
  assert.strictEqual(october.surplusRate, null, 'no income: no rate');
  assert.strictEqual(october.surplusSaved, null, 'no surplus: no share');
});

test('monthly card: a month\'s gain and return, which add up to the period card\'s', () => {
  const fund = account({ type: 'Investment Account', openingDate: '2025-06-01', openingValue: 10000 });
  const newFund = account({ type: 'Investment Account', openingDate: '2026-11-15', openingValue: 5000 });
  const pension = account({ type: 'Retirement Fund', valueOnly: true, openingValue: 40000 });
  const data = {
    accounts: [fund, newFund, pension],
    transactions: [
      transaction(fund.id, 'valuation', '2026-10-31', 11000),
      transaction(fund.id, 'deposit', '2026-11-05', 1000),
      transaction(fund.id, 'valuation', '2026-11-30', 12300),
      transaction(newFund.id, 'valuation', '2026-11-28', 5100),
    ],
  };
  const result = monthlyOf(data);
  const november = monthOf(result, '2026-11').performance;
  assert.strictEqual(november.accountCount, 2, 'the value-only account is left out');
  assert.strictEqual(november.startValue, 11000, 'on 31 October');
  assert.strictEqual(november.moneyAdded, 1000 + 5000, 'the deposit, and the opening value of the account opened in November');
  assert.strictEqual(november.endValue, 12300 + 5100);
  assert.strictEqual(november.gain, 300 + 100);
  assertNear(november.percent, (400 / 17000) * 100, 'gain ÷ (start value + money added)');
  assert.strictEqual(monthOf(result, '2026-12').performance.gain, 0);

  const quarterGain = ['2026-10', '2026-11', '2026-12'].reduce((sum, month) => sum + monthOf(result, month).performance.gain, 0);
  assert.strictEqual(quarterGain, periodOf(data, '3m').performance.gain, 'October to December, as the 3M period');
});

test('monthly card: net worth at each month\'s end and its change since the month before', () => {
  const cash = account({ openingDate: '2026-10-10', openingValue: 1000 });
  const locked = account({ type: 'Retirement Fund', openingDate: '2026-10-10', openingValue: 2000, includeInLiquidNetWorth: false });
  const closed = account({ openingDate: '2026-10-10', openingValue: 300, disabledOn: '2026-11-20' });
  const result = monthlyOf({ accounts: [cash, locked, closed], transactions: [transaction(cash.id, 'deposit', '2026-11-12', 500)] });

  const october = monthOf(result, '2026-10');
  assert.deepStrictEqual([october.netWorth, october.liquidNetWorth], [3300, 1300]);
  assert.strictEqual(october.netWorthChange, null, 'nothing was tracked on 30 September');

  const november = monthOf(result, '2026-11');
  assert.deepStrictEqual([november.netWorth, november.liquidNetWorth], [3500, 1500], 'the closed account is left out');
  assert.strictEqual(november.netWorthChange.amount, 200);
  assertNear(november.netWorthChange.percent, (200 / 3300) * 100);
  assertNear(november.liquidNetWorthChange.percent, (200 / 1300) * 100);
  assert.strictEqual(monthOf(result, '2026-12').netWorthChange.amount, 0);

  const debt = account({ openingDate: '2026-10-10', openingValue: -1000 });
  const shrinking = monthOf(monthlyOf({ accounts: [debt], transactions: [transaction(debt.id, 'deposit', '2026-11-05', 500)] }), '2026-11');
  assertNear(shrinking.netWorthChange.percent, 50, 'a negative net worth that shrinks is a rise');
});

test('monthly card: each day is valued with its own rates, today\'s standing in until they load', () => {
  const gold = account({ type: 'Precious Metal', metalType: 'Gold', openingDate: '2026-05-01', openingValue: 0 });
  const data = { accounts: [gold], transactions: [transaction(gold.id, 'buy', '2026-05-01', 700, { quantity: 10, unitPrice: 70 })] };
  // 1 CHF = 1.25 USD; gold 90 USD per gram on 31 October (72 CHF), 95 on 30 November (76 CHF), 100 today (80 CHF).
  const goldOn = (date, usdPerGram) => MaxMarket.createRates({ 'CHFUSD=X': { date, close: 1.25 }, 'GC=F': { date, close: usdPerGram * 31.1034768 } });
  const ratesByDay = new Map([
    ['2026-10-31', goldOn('2026-10-31', 90)],
    ['2026-11-30', goldOn('2026-11-30', 95)],
  ]);
  const result = monthlyOf(data, ratesByDay);
  assert.strictEqual(result.needsDayRates, true);
  const november = monthOf(result, '2026-11');
  assertNear(november.performance.startValue, 720, '10 g at 72 CHF');
  assertNear(november.performance.endValue, 760, '10 g at 76 CHF');
  assertNear(november.performance.gain, 40, 'the gold price rose');
  assertNear(november.netWorthChange.amount, 40);
  assert.deepStrictEqual(november.ratesDays, ['2026-10-31', '2026-11-30']);
  assert.deepStrictEqual(november.missingDays, []);
  const december = monthOf(result, '2026-12');
  assertNear(december.performance.gain, 40, 'to 80 CHF today');
  assert.deepStrictEqual(december.ratesDays, ['2026-11-30'], 'today uses today\'s rates');

  const waiting = monthOf(monthlyOf(data, new Map([['2026-10-31', null]])), '2026-11');
  assertNear(waiting.performance.gain, 0, 'today\'s rates stand in');
  assert.deepStrictEqual(waiting.missingDays, ['2026-10-31', '2026-11-30'], 'could not be loaded, or not loaded yet');

  const chfOnly = monthlyOf({ accounts: [account({ openingValue: 100 })] });
  assert.strictEqual(chfOnly.needsDayRates, false);
  assert.deepStrictEqual(chfOnly.months[0].ratesDays, [], 'all in CHF: no rates of past days needed');
});

test('yearly card: from the first year with both incomes and expenses, 5 at most; the year in progress runs to today', () => {
  assert.deepStrictEqual(yearlyOf({ accounts: [account({ openingDate: '2020-02-01', openingValue: 100 })] }).years.map((year) => year.year), [2022, 2023, 2024, 2025, 2026]);
  const accounts = [account({ openingDate: '2020-02-01' })];
  const salary = income('2024-06', null, 'Salary', 5000);
  assert.deepStrictEqual(yearlyOf({ accounts, incomes: [salary], expenses: [] }).years, [], 'no expenses: no year');
  const years = yearlyOf({ accounts, incomes: [salary], expenses: [expense(2025, 'Rent', 900, 'monthly')] }).years;
  assert.deepStrictEqual(years.map((year) => year.year), [2025, 2026]);
  assert.deepStrictEqual([years[0].startDay, years[0].endDate, years[0].isRunning, years[0].monthCount], ['2024-12-31', '2025-12-31', false, 12]);
  assert.deepStrictEqual([years[1].endDate, years[1].isRunning], [TODAY, true]);
});

test('yearly card: the year in progress compares its months so far with the same months of the year before', () => {
  const data = {
    accounts: [account({ openingDate: '2024-01-01' })],
    incomes: [
      income('2025-03', null, 'Salary', 6000),
      income('2025-05', null, 'Salary', 6000),
      income('2025-09', null, 'Salary', 6000),
      income('2026-03', null, 'Salary', 6600),
      income('2026-05', null, 'Salary', 6600),
      income('2026-08', null, 'Salary', 6600),
    ],
    expenses: [expense(2025, 'Rent', 900, 'monthly'), expense(2026, 'Rent', 1100, 'monthly')],
  };
  const years = yearlyOf(data, new Map(), '2026-06-15').years;
  assert.deepStrictEqual(years.map((year) => year.year), [2025, 2026]);

  const thisYear = years[1];
  assert.strictEqual(thisYear.monthCount, 6);
  assert.strictEqual(thisYear.income, 13200, 'January to June: the August income is not in yet');
  assert.strictEqual(thisYear.expenses, 6600);
  assertNear(thisYear.surplusRate, 50);
  const change = thisYear.cashFlowChange;
  assert.deepStrictEqual([change.year, change.firstMonth, change.monthCount], [2025, 3, 6], 'from the first income on');
  assert.strictEqual(change.income.amount, 1200, 'against March to June 2025');
  assertNear(change.income.percent, 10);
  assert.strictEqual(change.expenses.amount, 4400 - 3600);
  assertNear(change.surplusRatePoints, (8800 / 13200) * 100 - 70, '70% in March to June 2025');

  const lastYear = years[0];
  assert.strictEqual(lastYear.income, 18000, 'the whole year');
  assert.strictEqual(lastYear.expenses, 9000, 'the rent of January and February came before the first income');
  assert.strictEqual(lastYear.cashFlowChange, null, '2024 had no incomes and expenses: nothing to compare with');

  const incomeOnlyIn2025 = { ...data, incomes: data.incomes.filter((item) => item.month.startsWith('2025')) };
  assert.strictEqual(yearlyOf(incomeOnlyIn2025, new Map(), '2026-06-15').years[1].cashFlowChange.surplusRatePoints, null, 'no income this year: no rate to compare');
});

test('yearly card: the market (time-weighted) and your (money-weighted) return', () => {
  const fund = account({ type: 'Investment Account', openingDate: '2025-01-01', openingValue: 1000 });
  const data = {
    accounts: [fund],
    transactions: [
      transaction(fund.id, 'valuation', '2026-06-30', 1100),
      transaction(fund.id, 'deposit', '2026-07-01', 1000),
      transaction(fund.id, 'valuation', '2026-12-15', 2310),
    ],
  };
  const [lastYear, thisYear] = yearlyOf(data).years.slice(-2);
  assert.strictEqual(thisYear.performance.gain, 310);
  assertNear(thisYear.performance.timeWeightedReturn, 21, '+10% before the deposit, +10% after it');
  // The deposit counts from the evening of 30 June: 181 of the 351 days from 31 December 2025 to today.
  const rate = thisYear.performance.moneyWeightedReturn / 100;
  assert.ok(Math.abs(-1000 - 1000 / Math.pow(1 + rate, 181 / 351) + 2310 / (1 + rate)) < 1e-6, 'the rate at which the flows add up');
  assert.strictEqual(thisYear.netWorthChange.amount, 1310, 'since 31 December 2025');

  assertNear(lastYear.performance.timeWeightedReturn, 0, 'opened on 1 January, no change since');
  assertNear(lastYear.performance.moneyWeightedReturn, 0);

  const untracked = yearlyOf({ accounts: [account({ trackPerformance: false, openingValue: 500 })] }).years.at(-1).performance;
  assert.strictEqual(untracked.accountCount, 0);
  assert.strictEqual(untracked.timeWeightedReturn, null, 'nothing invested: no return');
  assert.strictEqual(untracked.moneyWeightedReturn, null);
});

// ==================== Portfolios page ====================

test('holdings: shares bought minus sold, at the average price paid; sold-out symbols left out', () => {
  const broker = account({ type: 'Investment Account' });
  const holdings = MaxValuation.holdingsOf(
    [
      transaction(broker.id, 'buy', '2026-02-01', 1010, { symbol: 'VT', quantity: 10, unitPrice: 100, fee: 10 }),
      transaction(broker.id, 'buy', '2026-03-01', 1210, { symbol: 'VT', quantity: 10, unitPrice: 120, fee: 10 }),
      transaction(broker.id, 'sell', '2026-04-01', -650, { symbol: 'VT', quantity: 5, unitPrice: 130 }),
      transaction(broker.id, 'buy', '2026-05-01', 3000, { symbol: 'AAPL', quantity: 15, unitPrice: 200 }),
      transaction(broker.id, 'buy', '2026-05-01', 500, { symbol: 'GONE', quantity: 5, unitPrice: 100 }),
      transaction(broker.id, 'sell', '2026-06-01', -600, { symbol: 'GONE', quantity: 5, unitPrice: 120 }),
      transaction(broker.id, 'buy', '2026-12-31', 900, { symbol: 'LATER', quantity: 9, unitPrice: 100 }),
      transaction(broker.id, 'deposit', '2026-01-15', 9000),
    ],
    TODAY,
  );
  assert.deepStrictEqual(
    holdings.map((holding) => holding.symbol),
    ['AAPL', 'VT'],
    'the costliest first; sold out and future trades left out',
  );
  const vt = holdings[1];
  assert.strictEqual(vt.shares, 15);
  assertNear(vt.cost, 2220 * 0.75, 'a sell takes out the average cost of the shares sold');
  assertNear(vt.averagePrice, 111, 'fees included in the price paid');
});

test('portfolios page: each portfolio with its accounts, custodians, shares and splits', () => {
  const cash = account({ portfolioId: 1, name: 'Bank', openingValue: 1000, custodianId: 7 });
  const euroBroker = account({ portfolioId: 2, name: 'Broker', type: 'Investment Account', currency: 'EUR', openingValue: 2500 });
  const gold = account({ portfolioId: 2, name: 'Gold', type: 'Precious Metal', metalType: 'Gold', openingValue: 0, openingQuantity: 10 });
  const hidden = account({ portfolioId: 2, name: 'Not counted', openingValue: 5000, includeInNetWorth: false });
  const result = MaxValuation.buildPortfolios(
    {
      user: { mainCurrency: 'CHF' },
      portfolios: [{ id: 1, name: 'Safety', description: 'Rainy days' }, { id: 2, name: 'Growth' }, { id: 3, name: 'Empty' }],
      custodians: [{ id: 7, name: 'Local bank' }],
      accounts: [cash, euroBroker, gold, hidden],
      transactions: [transaction(euroBroker.id, 'buy', '2026-03-01', 500, { symbol: 'VT', quantity: 5, unitPrice: 100 })],
    },
    rates,
    TODAY,
  );
  // Broker: 2500 EUR = 2200 CHF; gold: 10 g at 100 USD = 800 CHF.
  assertNear(result.total, 1000 + 2200 + 800, 'total: net worth');
  assert.deepStrictEqual(result.portfolios.map((portfolio) => portfolio.name), ['Growth', 'Safety', 'Empty'], 'the largest first, a portfolio without accounts last');
  const empty = result.portfolios[2];
  assert.strictEqual(empty.value, 0);
  assert.deepStrictEqual(empty.accounts, []);
  assert.deepStrictEqual(empty.byType, []);

  const [growth, safety] = result.portfolios;
  assert.strictEqual(safety.description, 'Rainy days');
  assertNear(growth.share, 75, 'share of all portfolios');
  assert.strictEqual(safety.accounts[0].custodianName, 'Local bank');
  assert.deepStrictEqual(growth.accounts.map((item) => item.name), ['Not counted', 'Broker', 'Gold']);
  const [notCounted, broker, metal] = growth.accounts;
  assert.strictEqual(notCounted.shareOfPortfolio, null, 'outside net worth: no share');
  assertNear(broker.shareOfPortfolio, 2200 / 3000 * 100);
  assert.deepStrictEqual(broker.holdings.map((holding) => [holding.symbol, holding.shares]), [['VT', 5]]);
  assert.strictEqual(metal.grams, 10);
  assert.strictEqual(metal.metalType, 'Gold');
  assert.deepStrictEqual(metal.holdings, []);
  assert.deepStrictEqual(growth.byType.map((group) => group.name), ['Investment Account', 'Precious Metal'], 'accounts outside net worth not counted');
  assertNear(growth.byCurrency.find((group) => group.name === 'EUR').share, 2200 / 3000 * 100);
});

test('investment performance per account: the base of the percent in the main currency', () => {
  const euroBroker = account({ type: 'Investment Account', currency: 'EUR', openingDate: '2025-01-01', openingValue: 1000 });
  const result = investmentsOf({ accounts: [euroBroker], transactions: [transaction(euroBroker.id, 'valuation', '2026-12-01', 1100)] }, 'ytd', rates);
  assertNear(result.accounts[0].baseInMain, 1000 * (1.1 / 1.25));
  assertNear((result.accounts[0].gainInMain / result.accounts[0].baseInMain) * 100, result.accounts[0].percent);
});

test('long periods: 3Y and 5Y are calendar months with this one included; MAX starts on the first day of the accounts', () => {
  assert.deepStrictEqual(MaxValuation.LONG_PERIODS, ['3y', '5y', 'max']);
  assert.strictEqual(MaxValuation.periodStart('3y', '2026-12-17'), '2024-01-01');
  assert.strictEqual(MaxValuation.periodStart('5y', '2026-12-17'), '2022-01-01');
  const old = account({ openingDate: '2023-04-10', openingValue: 100 });
  const data = { accounts: [old, account({ openingDate: '2025-01-01' })], transactions: [transaction(old.id, 'deposit', '2023-03-02', 50)] };
  assert.strictEqual(MaxValuation.periodStart('max', '2026-12-17', data), '2023-03-02', 'the earliest opening date or transaction');
  assert.strictEqual(MaxValuation.periodStartDay('max', '2026-12-17', data), '2023-03-01');
  assert.strictEqual(MaxValuation.periodStart('max', '2026-12-17', { accounts: [] }), '2026-01-01', 'no accounts: 1 January');

  const history = MaxValuation.buildPortfolioHistory({ user: { mainCurrency: 'CHF' }, portfolios: [{ id: 1, name: 'Main' }], ...data }, 'max', rates, TODAY).get(1);
  assert.strictEqual(history.points[0].date, '2023-03-01', 'the chart starts the day before');
  assert.ok(history.points.length <= MaxValuation.HISTORY_POINTS);
  assert.strictEqual(history.endValue, 150);
});

test('goals: funded in priority order, each taking its share of what the goals before it left', () => {
  const savings = account({ name: 'Savings', openingValue: 10000 });
  const brokerage = account({ name: 'Brokerage', currency: 'EUR', openingValue: 5000 });
  const closed = account({ name: 'Old account', openingValue: 3000, disabledOn: '2026-06-01' });
  const goals = [
    // Saved second, but priority 1: funded first.
    { id: 2, name: 'Emergency fund', target: 6000, priority: 1, allocations: [{ accountId: savings.id, sharePercent: 100 }] },
    {
      id: 1,
      name: 'House',
      target: 20000,
      priority: 2,
      allocations: [
        { accountId: savings.id, sharePercent: 50 },
        { accountId: brokerage.id, sharePercent: 100 },
        { accountId: closed.id, sharePercent: 100 },
      ],
    },
    { id: 3, name: 'Car', target: 1000, priority: 3, allocations: [{ accountId: savings.id, sharePercent: 100 }] },
  ];
  const result = MaxValuation.buildGoals({ user: { id: 1, name: 'Personal', mainCurrency: 'CHF' }, accounts: [savings, brokerage, closed], goals }, rates, TODAY);

  assert.deepStrictEqual(result.goals.map((goal) => goal.name), ['Emergency fund', 'House', 'Car']);
  const [emergency, house, car] = result.goals;
  assertNear(emergency.available, 10000);
  assertNear(emergency.funded, 6000);
  assert.strictEqual(emergency.reached, true);
  assertNear(emergency.difference, 4000);
  assertNear(emergency.percent, 100);

  // Savings has 4000 left: half of it is 2000. EUR 5000 at 1.10 / 1.25 = CHF 4400. The closed account gives nothing.
  assertNear(house.allocations[0].accountValue, 4000);
  assertNear(house.allocations[0].taken, 2000);
  assertNear(house.allocations[1].taken, 4400);
  assertNear(house.allocations[2].taken, 0);
  assert.strictEqual(house.allocations[2].closed, true);
  assertNear(house.available, 6400);
  assertNear(house.funded, 6400);
  assertNear(house.difference, -13600);
  assertNear(house.percent, 32);
  assert.strictEqual(house.reached, false);

  // What is left of Savings: 4000 - 2000.
  assertNear(car.allocations[0].accountValue, 2000);
  assertNear(car.funded, 1000);
  assertNear(car.allocations[0].left, 1000);
  assert.strictEqual(car.reached, true);

  assertNear(result.totalTarget, 27000);
  assertNear(result.totalFunded, 13400);
  assert.strictEqual(result.reachedCount, 2);
  assert.strictEqual(result.needsRates, true);
});

test('goals: without other currencies, metals or foreign assets no rates are needed; no goals is no total', () => {
  const savings = account({ openingValue: 500 });
  const user = { id: 1, name: 'Personal', mainCurrency: 'CHF' };
  const result = MaxValuation.buildGoals({ user, accounts: [savings], goals: [{ id: 1, name: 'Trip', target: 1000, priority: 1, allocations: [{ accountId: savings.id, sharePercent: 100 }] }] }, null, TODAY);
  assert.strictEqual(result.needsRates, false);
  assertNear(result.goals[0].percent, 50);
  const empty = MaxValuation.buildGoals({ user, accounts: [savings], goals: [] }, null, TODAY);
  assert.strictEqual(empty.goals.length, 0);
  assert.strictEqual(empty.totalTarget, 0);
});

function trendOf(data, today = TODAY) {
  return MaxValuation.buildSurplusTrend({ user: CHF_USER, ...data }, rates, today);
}

test('surplus trend: each month with income over the last 5 years, its surplus and what was saved', () => {
  const cash = account({ openingDate: '2020-01-01' });
  const pension = account({ type: 'Retirement Fund', valueOnly: true });
  const result = trendOf({
    accounts: [cash, pension],
    transactions: [
      transaction(cash.id, 'deposit', '2026-11-03', 2500),
      transaction(cash.id, 'withdrawal', '2026-11-20', -500),
      transaction(pension.id, 'deposit', '2026-11-10', 800),
      transaction(cash.id, 'deposit', '2026-12-30', 999),
    ],
    incomes: [
      income('2021-11', null, 'Salary', 4000),
      income('2021-12', null, 'Salary', 4000),
      income('2026-10', null, 'Refund', 0),
      income('2026-11', null, 'Salary', 6000),
      income('2026-11', null, 'Freelance', 1100, 'EUR'),
      income('2026-12', null, 'Salary', 6000),
    ],
    expenses: [expense(2026, 'Rent', 2000, 'monthly'), expense(2026, 'Tax', 3000, 'yearly', { paymentMonth: 12 })],
  });
  assert.deepStrictEqual(
    result.months.map((item) => item.month),
    ['2021-12', '2026-11', '2026-12'],
    'from 60 months before the month in progress; a month without income is left out',
  );
  const november = result.months[1];
  assertNear(november.income, 6000 + 1100 * (1.1 / 1.25));
  assert.strictEqual(november.expenses, 2000);
  assertNear(november.surplus, november.income - 2000);
  assert.strictEqual(november.saved, 2000, 'value-only money is left out');
  assert.deepStrictEqual([result.months[2].surplus, result.months[2].saved], [1000, 0], 'a deposit after today is not saved yet');
  assert.deepStrictEqual([result.months[0].expenses, result.months[0].saved], [0, 0], 'no plan for 2021, nothing saved');
  assert.deepStrictEqual(trendOf({}).months, []);
});

test('surplus trend: ranges count back from the latest month; statistics of the months counted', () => {
  const months = ['2023-06', '2024-12', '2025-01', '2025-12', '2026-01', '2026-02'].map((month, index) => ({ month, surplus: (index - 2) * 100, saved: index * 10 }));
  const range = (name) => MaxValuation.trendRange(months, name).map((item) => item.month);
  assert.deepStrictEqual(MaxValuation.TREND_RANGES, ['ytd', '1y', '2y', '3y', 'max']);
  assert.deepStrictEqual(range('ytd'), ['2026-01', '2026-02'], 'the year of the latest month');
  assert.deepStrictEqual(range('1y'), ['2025-12', '2026-01', '2026-02'], 'March 2025 to February 2026');
  assert.deepStrictEqual(range('2y'), ['2024-12', '2025-01', '2025-12', '2026-01', '2026-02']);
  assert.deepStrictEqual(range('max'), months.map((item) => item.month));
  assert.deepStrictEqual(MaxValuation.trendRange([], '1y'), []);

  const statistics = MaxValuation.trendStatistics(months.slice(1, 4));
  assert.deepStrictEqual(statistics.surplus, { min: -100, average: 0, max: 100 });
  assert.deepStrictEqual(statistics.saved, { min: 10, average: 20, max: 30 });
  assert.strictEqual(MaxValuation.trendStatistics([]), null, 'every month left out: no statistics');
});

function forecastOf(data, ratesByDay = new Map(), today = TODAY) {
  return MaxValuation.buildForecast({ user: CHF_USER, ...data }, rates, ratesByDay, today);
}

const monthEnd = (month) => new Date(Date.UTC(Number(month.substring(0, 4)), Number(month.substring(5, 7)), 0)).toISOString().substring(0, 10);

test('forecast: the investments grow by their compound average return since the start, the spread grows with the square root of time', () => {
  const fund = account({ type: 'Investment Account', openingDate: '2025-01-01', openingValue: 10000 });
  const cash = account({ trackPerformance: false, openingDate: '2025-01-01', openingValue: 1000 });
  const house = account({ type: 'Retirement Fund', openingDate: '2025-01-01', openingValue: 50000, includeInLiquidNetWorth: false });
  // From January 2025 to November 2026 (23 months) the fund gains 2% one month and nothing the next.
  const transactions = [];
  let value = 10000;
  for (let index = 0; index < 23; index++) {
    if (index % 2 === 0) value *= 1.02;
    const month = (2025 + Math.floor(index / 12)) + '-' + String((index % 12) + 1).padStart(2, '0');
    transactions.push(transaction(fund.id, 'valuation', monthEnd(month), value));
  }
  // A salary seen as a new value of the cash account is no return.
  transactions.push(transaction(cash.id, 'valuation', '2026-06-30', 5000));
  const result = forecastOf({ accounts: [fund, cash, house], transactions });

  assert.strictEqual(result.hasForecast, true);
  assert.strictEqual(result.hasSurplus, false, 'no incomes nor expenses: the investments alone');
  assert.deepStrictEqual([result.returns[0].month, result.returns.length], ['2025-01', 23], 'every whole month since the start');
  const logMean = (12 / 23) * Math.log(1.02);
  assertNear(result.meanReturn, (Math.exp(logMean) - 1) * 100);
  assertNear(result.currentValue, value + 5000, 'liquid net worth today');
  assertNear(result.investedShare, value / (value + 5000));
  assert.deepStrictEqual([result.history.length, result.history[0].date, result.history[11].date], [12, '2026-01-31', TODAY]);

  assert.deepStrictEqual([result.projections.length, result.projections[0].month, result.projections[11].month], [12, '2027-01', '2027-12']);
  const last = result.projections[11];
  assertNear(last.neutral, result.currentValue * Math.pow(1 + result.investedShare * (Math.exp(logMean) - 1), 12), 'cash does not grow');
  assert.ok(last.pessimistic < last.neutral && last.neutral < last.optimistic);
  assertNear(result.projections[0].optimistic, result.currentValue * (1 + result.investedShare * (Math.exp(logMean + result.spread / 100) - 1)), 'one spread after a month');
  assertNear(result.totals.gain, last.neutral - result.currentValue);
  assertNear(result.growth.amount, last.neutral - result.currentValue);
  assert.deepStrictEqual(result.ratesDays, [], 'all in CHF: no rates of past days needed');
});

test('forecast: emptying an account does not blow up its return', () => {
  const fund = account({ type: 'Investment Account', openingDate: '2026-10-01', openingValue: 10000 });
  const cash = account({ trackPerformance: false, openingDate: '2026-10-01', openingValue: 1000 });
  const result = forecastOf({ accounts: [fund, cash], transactions: [transaction(fund.id, 'withdrawal', '2026-11-10', 9990), transaction(fund.id, 'valuation', '2026-11-30', 110)] });
  assertNear(result.returns[1].percent, 1, '100 on the 10000 at work');
});

// Salary 5000 every month of 2026, 8000 in April; planned: 3000 a month and 1200 in September.
function cashFlowData(details = {}) {
  const months = Array.from({ length: 12 }, (unused, index) => '2026-' + String(index + 1).padStart(2, '0'));
  const cash = account({ trackPerformance: false, openingDate: '2026-01-01', openingValue: 10000 });
  return {
    accounts: [cash],
    transactions: months.slice(0, 11).map((month) => transaction(cash.id, 'deposit', month + '-25', 1000)),
    incomes: months.map((month) => income(month, null, 'Salary', month === '2026-04' ? 8000 : 5000)),
    expenses: [expense(2026, 'Living', 3000, 'monthly'), expense(2026, 'Tax', 1200, 'yearly', { paymentMonth: 9 })],
    ...details,
  };
}

test('forecast: adds the share usually saved of the usual income minus the expenses planned for each month', () => {
  const data = cashFlowData();
  data.expenses.push(expense(2027, 'Living', 2500, 'monthly'), expense(2027, 'Tax', 1000, 'yearly', { paymentMonth: 9 }));
  const result = forecastOf(data);
  const projectionOf = (month) => result.projections.find((item) => item.month === month);
  assert.strictEqual(result.hasSurplus, true);
  assert.deepStrictEqual([projectionOf('2027-01').income, projectionOf('2027-01').expenses], [5000, 2500]);
  assert.strictEqual(projectionOf('2027-04').income, 8000, 'the bonus of April comes again');
  assert.strictEqual(projectionOf('2027-09').expenses, 3500, 'the tax in its month');
  assert.deepStrictEqual([result.totals.income, result.totals.expenses, result.totals.surplus], [63000, 31000, 32000]);
  assert.strictEqual(result.assumedPlanYear, null);

  // January to November 2026: 11000 kept of a surplus of 11 × 2000 + 3000 - 1200.
  assertNear(result.savedShare, 11000 / 23800);
  assert.strictEqual(result.savingMonths, 11);
  assertNear(result.totals.saved, 32000 * (11000 / 23800));
  assertNear(result.projectedValue, 21000 + result.totals.saved, 'cash earns nothing');
  assertNear(result.currentValue + result.totals.saved + result.totals.gain, result.projectedValue);
});

test('forecast: a one-off such as buying a home does not change the share saved', () => {
  const data = cashFlowData();
  data.transactions = [...data.transactions, transaction(data.accounts[0].id, 'withdrawal', '2026-10-05', 9000)];
  const result = forecastOf(data);
  assert.deepStrictEqual(result.oneOffMonths, ['2026-10']);
  assertNear(result.savedShare, 10000 / 21800);
});

test('forecast: a year without a plan takes that of the year before, without its one-off expenses', () => {
  const data = cashFlowData();
  data.expenses.push(expense(2026, 'Sofa', 4000, 'once', { paymentMonth: 2 }));
  const result = forecastOf(data);
  assert.strictEqual(result.assumedPlanYear, 2026);
  assert.strictEqual(result.projections[1].expenses, 3000, 'no sofa in February 2027');
  assert.strictEqual(result.projections[8].expenses, 4200);
});

test('forecast: expected income follows the current salary, not an old one or a one-off', () => {
  const incomeFor = (incomes) => forecastOf(cashFlowData({ incomes })).projections.map((item) => item.income);
  const old = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05'].map((month) => income(month, null, 'Old job', 4000));
  const current = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map((month) => income(month, null, 'New job', 6000));
  const oneOff = income('2026-10', null, 'Refund', 900);
  const thirteenth = income('2026-12', null, 'New job', 12000);
  const expected = incomeFor([...old, ...current, oneOff, thirteenth]);
  assert.deepStrictEqual(expected, [...Array(11).fill(6000), 12000], 'the double salary of December comes in December only');

  const entered = incomeFor([...current, income('2026-12', null, 'New job', 6000), income('2027-02', null, 'New job', 6500), income('2027-03', null, 'Gift', 300)]);
  assert.deepStrictEqual(entered.slice(0, 4), [6000, 6500, 6300, 6000], 'income already entered counts');

  const irregular = incomeFor([income('2026-10', null, 'Client A', 1000), income('2026-11', null, 'Client B', 2000), income('2026-12', null, 'Client C', 3000)]);
  assert.deepStrictEqual(irregular, Array(12).fill(2000), 'no regular source: the average');

  assert.strictEqual(forecastOf(cashFlowData({ incomes: [income('2026-03', null, 'Salary', 5000)] })).hasSurplus, false, 'no recent income');
  assert.strictEqual(forecastOf(cashFlowData({ expenses: [] })).hasSurplus, false, 'no expenses planned');
});

test('forecast: a deficit is taken in full', () => {
  const data = cashFlowData();
  data.expenses.push(expense(2027, 'Living', 6000, 'monthly'));
  const result = forecastOf(data);
  assert.strictEqual(result.savedShare, 1);
  assert.strictEqual(result.totals.surplus, 63000 - 72000);
  assertNear(result.projectedValue, 21000 - 9000);
});

test('forecast of net worth: property by its yearly percent, the mortgage and the pensions by their own trend', () => {
  const asset = (id, accountId, details) => ({ id, accountId, currency: 'CHF', purchaseDate: '2025-12-17', purchaseValue: 0, mortgageAtPurchase: null, depreciationPercent: 0, ownershipPercent: 100, saleDate: null, ...details });
  const cash = account({ trackPerformance: false, openingDate: '2025-12-17', openingValue: 1000 });
  const property = account({ type: 'Real Estate', openingDate: '2025-12-17', includeInLiquidNetWorth: false });
  const cars = account({ type: 'Tangible Asset', openingDate: '2025-12-17', includeInLiquidNetWorth: false });
  const employer = account({ type: 'Retirement Fund', valueOnly: true, openingDate: '2025-12-17', openingValue: 10000, includeInLiquidNetWorth: false });
  const own = account({ type: 'Retirement Fund', trackPerformance: false, openingDate: '2025-12-17', openingValue: 5000, includeInLiquidNetWorth: false });
  const left = account({ type: 'Retirement Fund', valueOnly: true, openingDate: '2025-12-17', openingValue: 9000, includeInNetWorth: false });
  const data = {
    accounts: [cash, property, cars, employer, own, left],
    assets: [
      asset(1, property.id, { purchaseValue: 200000, mortgageAtPurchase: 150000, depreciationPercent: -2, ownershipPercent: 50 }),
      asset(2, cars.id, { purchaseValue: 20000, depreciationPercent: 10 }),
      asset(3, cars.id, { purchaseValue: 9000, depreciationPercent: 10, saleDate: '2026-06-01' }),
    ],
    assetHistory: [{ id: 1, assetId: 1, kind: 'mortgage', date: TODAY, amount: 144000 }],
    transactions: [
      transaction(employer.id, 'deposit', '2026-06-17', 1000),
      transaction(employer.id, 'valuation', TODAY, 12400),
      transaction(own.id, 'deposit', '2026-06-17', 3000),
      transaction(own.id, 'valuation', TODAY, 8600),
    ],
  };
  const result = MaxValuation.buildForecast({ user: CHF_USER, ...data }, rates, new Map(), TODAY, 'netWorth');
  assert.deepStrictEqual([result.hasForecast, result.hasProperty, result.hasPensions], [true, true, true]);
  const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < Math.abs(expected) * 0.002, message + ': ' + actual + ' is not about ' + expected);
  near(result.currentValue, 1000 + (204000 - 144000) / 2 + 18000 + 12400 + 8600, 'net worth today');
  // To the end of December 2027 (379 days): the home 4000 a year and the mortgage 6000 a year, half
  // of them owned; the car -2000 a year.
  near(result.totals.property, ((4000 + 6000) / 2 - 2000) * (379 / 365.25), 'property');
  near(result.totals.pensions, 2400 + 600, 'contributions of others count, the user\'s own deposit is saving');
  assertNear(result.totals.gain, 0, 'nothing invested');
  assertNear(result.currentValue + result.totals.property + result.totals.pensions, result.projectedValue);

  const liquid = forecastOf(data);
  assert.deepStrictEqual([liquid.currentValue, liquid.hasForecast, liquid.hasProperty, liquid.hasPensions], [1000, false, false, false], 'cash alone: nothing to project');

  data.assetHistory = [];
  data.transactions = [transaction(employer.id, 'withdrawal', '2026-11-01', 10000), transaction(own.id, 'withdrawal', '2026-11-01', 5000)];
  const flat = MaxValuation.buildForecast({ user: CHF_USER, ...data }, rates, new Map(), TODAY, 'netWorth');
  assert.ok(Math.abs(flat.totals.property) < 1, 'without entries the mortgage stays: +2000 of the home, -2000 of the car');
  assert.strictEqual(flat.totals.pensions, 0, 'an empty pension does not change');

  // With loans, their own terms count: 12 payments of 500 to the end of December 2027, half of them the user's.
  data.assetHistory = [{ id: 1, assetId: 1, kind: 'mortgage', loanId: 7, date: '2025-12-17', amount: 150000 }, { id: 2, assetId: 1, kind: 'mortgage', loanId: 7, date: TODAY, amount: 144000 }];
  const withLoan = (terms) => MaxValuation.buildForecast({ user: CHF_USER, ...data, loans: [{ id: 7, assetId: 1, ...terms }] }, rates, new Map(), TODAY, 'netWorth').totals.property;
  assert.ok(Math.abs(withLoan({ goesDown: false })) < 1, 'one that stays the same, whatever it did before');
  assert.ok(Math.abs(withLoan({ goesDown: true, ratePercent: 0, monthlyPayment: 500 }) - 3000) < 1);
});

test('forecast of net worth: money moved to a pension or a home counts as saved, in liquid it is gone', () => {
  const data = cashFlowData();
  const pension = account({ type: 'Retirement Fund', trackPerformance: false, openingDate: '2026-01-01', includeInLiquidNetWorth: false });
  const property = account({ type: 'Real Estate', openingDate: '2026-01-01', includeInLiquidNetWorth: false });
  data.accounts.push(pension, property);
  data.transactions.push(
    transaction(data.accounts[0].id, 'withdrawal', '2026-05-26', 1500),
    transaction(pension.id, 'deposit', '2026-05-26', 1500),
    transaction(data.accounts[0].id, 'withdrawal', '2026-06-26', 2000),
  );
  data.assets = [{ id: 1, accountId: property.id, currency: 'CHF', purchaseDate: '2026-06-26', purchaseValue: 2000, mortgageAtPurchase: null, depreciationPercent: 0, ownershipPercent: 100, saleDate: null }];
  assertNear(forecastOf(data).savedShare, (11000 - 3500) / 23800);
  assertNear(MaxValuation.buildForecast({ user: CHF_USER, ...data }, rates, new Map(), TODAY, 'netWorth').savedShare, 11000 / 23800);
});

test('forecast: 6 or 12 months ahead, or as many as there are past months to tell from', () => {
  const rangeOf = (data, range) => MaxValuation.buildForecast({ user: CHF_USER, ...data }, rates, new Map(), TODAY, 'liquid', range);
  assert.deepStrictEqual(MaxValuation.FORECAST_RANGES, ['6m', '12m', 'max']);

  // A fund since June 2024, incomes and expenses since January 2025: 23 whole months with both.
  const fund = account({ type: 'Investment Account', openingDate: '2024-06-01', openingValue: 10000 });
  const months = Array.from({ length: 24 }, (unused, index) => (index < 12 ? '2025-' : '2026-') + String((index % 12) + 1).padStart(2, '0'));
  const data = {
    accounts: [fund],
    transactions: months.slice(0, 23).map((month) => transaction(fund.id, 'deposit', month + '-25', 1000)),
    incomes: months.map((month) => income(month, null, 'Salary', month.endsWith('-04') ? 8000 : 5000)),
    expenses: [2025, 2026, 2027].map((year) => expense(year, 'Living', 3000, 'monthly')),
  };
  const six = rangeOf(data, '6m');
  assert.deepStrictEqual([six.monthCount, six.projections.length, six.projections[5].month, six.history.length], [6, 6, '2027-06', 6]);
  assert.strictEqual(six.totals.income, 5 * 5000 + 8000);
  assert.deepStrictEqual(rangeOf(data, '12m').projections.slice(0, 6), six.projections, 'the same months, whatever the range');
  assert.strictEqual(rangeOf(data, '12m').assumedPlanYear, null);

  const max = rangeOf(data, 'max');
  assert.deepStrictEqual([max.range, max.maxMonths, max.monthCount, max.projections.length], ['max', 23, 23, 23]);
  assert.deepStrictEqual([max.projections[22].month, max.history.length, max.history[0].month], ['2028-11', 23, '2025-02']);
  assert.deepStrictEqual(max.projections.filter((item) => item.income === 8000).map((item) => item.month), ['2027-04', '2028-04'], 'the bonus every year');
  assert.deepStrictEqual([max.assumedPlanYear, max.yearsWithoutPlan], [2027, [2028]]);
  assertNear(max.currentValue + max.totals.saved + max.totals.gain, max.projectedValue);

  const short = rangeOf(cashFlowData(), 'max');
  assert.deepStrictEqual([short.maxMonths, short.range, short.monthCount], [11, '12m', 12], 'too little past for more than 12 months');
});

test('forecast: none in the first 3 months, nor without data or liquid net worth', () => {
  const openedOn = (openingDate) => forecastOf({ accounts: [account({ openingDate, openingValue: 1000 })] });
  assert.strictEqual(openedOn('2026-12-01').hasForecast, false, 'one good month would go on for a year');
  assert.strictEqual(openedOn('2026-12-01').forecastFrom, '2027-03');
  assert.strictEqual(openedOn('2026-10-20').hasForecast, false);
  assert.strictEqual(openedOn('2026-10-20').forecastFrom, '2027-01');
  assert.strictEqual(openedOn('2026-09-30').hasForecast, true);
  assert.strictEqual(openedOn('2026-09-30').forecastFrom, null);

  assert.strictEqual(forecastOf({}).hasForecast, false, 'no data');
  const locked = account({ type: 'Retirement Fund', openingDate: '2025-01-01', openingValue: 5000, includeInLiquidNetWorth: false });
  assert.strictEqual(forecastOf({ accounts: [locked] }).hasForecast, false, 'no liquid account');
});

test('forecast: month ends are valued with their own rates, those of liquid accounts only', () => {
  const gold = account({ type: 'Precious Metal', metalType: 'Gold', openingDate: '2026-10-01' });
  const goldOn = (date, usdPerGram) => MaxMarket.createRates({ 'CHFUSD=X': { date, close: 1.25 }, 'GC=F': { date, close: usdPerGram * 31.1034768 } });
  const data = { accounts: [gold], transactions: [transaction(gold.id, 'buy', '2026-10-01', 720, { quantity: 10, unitPrice: 72 })] };
  const loaded = forecastOf(data, new Map([['2026-10-31', goldOn('2026-10-31', 90)], ['2026-11-30', goldOn('2026-11-30', 95)]]));
  assert.deepStrictEqual(loaded.ratesDays, ['2026-09-30', '2026-10-31', '2026-11-30']);
  assert.deepStrictEqual(loaded.missingDays, ['2026-09-30']);
  assertNear(loaded.history[0].value, 720, '10 g at 72 CHF on 31 October');
  assertNear(loaded.returns[1].percent, (40 / 720) * 100, 'November: 72 to 76 CHF a gram');

  const cash = account({ openingDate: '2026-10-01', openingValue: 1000 });
  const lockedGold = { ...gold, includeInLiquidNetWorth: false };
  assert.deepStrictEqual(forecastOf({ ...data, accounts: [lockedGold, cash] }).ratesDays, [], 'gold out of liquid net worth needs no rates');
});

test('incomes and expenses of a year by month add up to its total', () => {
  const user = { id: 1, name: 'Personal', mainCurrency: 'CHF' };
  const incomes = [{ id: 1, month: '2026-01', amount: 100, currency: 'CHF' }, { id: 2, month: '2026-03', amount: 50, currency: 'CHF' }, { id: 3, month: '2026-03', amount: 25, currency: 'CHF' }, { id: 4, month: '2025-03', amount: 9, currency: 'CHF' }];
  const income = MaxValuation.buildIncomeYear({ user, incomes }, 2026, null, '2026-06-15');
  assert.deepStrictEqual(income.byMonth, [100, 0, 75, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const expense = (id, frequency, amount, paymentMonth = null) => ({ id, year: 2026, description: 'Expense ' + id, frequency, amount, currency: 'CHF', paymentMonth });
  const expenses = [expense(1, 'monthly', 10), expense(2, 'yearly', 24), expense(3, 'yearly', 100, 9), expense(4, 'once', 30, 2)];
  const plan = MaxValuation.buildExpenseYear({ user, expenses }, 2026, null);
  assert.deepStrictEqual(plan.byMonth, [12, 42, 12, 12, 12, 12, 12, 12, 112, 12, 12, 12]);
  assert.strictEqual(plan.byMonth.reduce((sum, amount) => sum + amount, 0), plan.total);
});

test('net worth through a period: the accounts in it together, of every portfolio, as today\'s net worth', () => {
  const first = account({ openingValue: 100, includeInNetWorth: true });
  const second = account({ portfolioId: 2, openingValue: 200, includeInNetWorth: true });
  const data = {
    user: { id: 1, name: 'Personal', mainCurrency: 'CHF' },
    portfolios: [{ id: 1, name: 'First' }, { id: 2, name: 'Second' }],
    accounts: [first, second, account({ portfolioId: 2, openingValue: 300, includeInNetWorth: false })],
    transactions: [{ id: 1, accountId: first.id, type: 'deposit', date: '2026-05-01', amount: 50 }],
  };
  const today = '2026-06-15';
  const history = MaxValuation.buildNetWorthHistory(data, '3m', null, today);
  assert.strictEqual(history.startValue, 300);
  assert.strictEqual(history.endValue, 350);
  assert.strictEqual(history.endValue, MaxValuation.buildDashboard(data, null, today).netWorth);
  assert.strictEqual(MaxValuation.buildNetWorthHistory({ ...data, accounts: [] }, '3m', null, today), null);
});

const NEWCOMER = { id: 1, name: 'Personal', mainCurrency: 'CHF' };

test('starting in December: the rent before the first salary does not count against it', () => {
  const data = { user: NEWCOMER, incomes: [income('2026-12', null, 'Salary', 5000)], expenses: [expense(2026, 'Rent', 1500, 'monthly')] };
  const period = MaxValuation.buildPeriod(data, 'ytd', rates, null, TODAY);
  assert.strictEqual(period.expenses, 1500);
  assertNear(period.savingsRate, 70);
  assert.strictEqual(MaxValuation.buildPeriod({ ...data, incomes: [] }, 'ytd', rates, null, TODAY).expenses, 18000, 'without incomes, the whole plan');
  assert.strictEqual(yearlyOf(data, new Map(), TODAY).years[0].expenses, 1500);
});

test('a new year without a plan goes on with the last one, without its one-off expenses', () => {
  const data = {
    user: NEWCOMER,
    incomes: [income('2026-11', null, 'Salary', 5000), income('2027-01', null, 'Salary', 5000)],
    expenses: [expense(2026, 'Rent', 1500, 'monthly'), expense(2026, 'Sofa', 900, 'once', { paymentMonth: 1 }), expense(2026, 'Tax', 600, 'yearly', { paymentMonth: 1 })],
  };
  const january = MaxValuation.buildPeriod(data, 'ytd', rates, null, '2027-01-15');
  assert.strictEqual(january.expenses, 2100);
  assert.deepStrictEqual([january.planYear, january.yearWithoutPlan], [2026, 2027]);
  const trend = MaxValuation.buildSurplusTrend(data, rates, '2027-01-15').months;
  assert.strictEqual(trend[trend.length - 1].expenses, 2100);
  assert.strictEqual(MaxValuation.buildExpenseYear(data, 2027, rates).total, 0, 'the page of 2027 shows its own plan');

  const planned = { ...data, expenses: [...data.expenses, expense(2027, 'Rent', 1600, 'monthly')] };
  const own = MaxValuation.buildPeriod(planned, 'ytd', rates, null, '2027-01-15');
  assert.deepStrictEqual([own.expenses, own.planYear], [1600, null], 'its own plan replaces it');
  assert.strictEqual(MaxValuation.buildPeriod({ ...data, expenses: [data.expenses[1]] }, 'ytd', rates, null, '2027-01-15').planYear, null, 'nothing goes on from one-off expenses');
});

test('net worth: what was already there when an account was opened is no rise', () => {
  const old = account({ openingDate: '2025-01-01', openingValue: 1000 });
  const added = account({ openingDate: '2026-12-05', openingValue: 12500 });
  const deposit = transaction(added.id, 'deposit', '2026-12-10', 200);
  const data = { user: NEWCOMER, portfolios: [{ id: 1, name: 'Main' }], accounts: [old, added], transactions: [deposit] };
  const history = MaxValuation.buildNetWorthHistory(data, 'ytd', rates, TODAY);
  assertNear(history.started, 12500);
  assertNear(history.change, 200);
  assertNear(history.percent, (200 / 13500) * 100);

  const months = MaxValuation.buildMonthlyPerformance({ ...data, incomes: [income('2026-12', null, 'Salary', 5000)], expenses: [expense(2026, 'Rent', 1500, 'monthly')] }, rates, new Map(), TODAY).months;
  assertNear(months[months.length - 1].netWorthChange.amount, 200);
});

test('net worth: a car bought before the first account was already there, one bought after it was not', () => {
  const garage = account({ type: 'Tangible Asset', openingDate: '2026-12-01' });
  const car = { id: 900, accountId: garage.id, name: 'Car', currency: 'CHF', purchaseDate: '2026-03-01', purchaseValue: 20000, mortgageAtPurchase: null, depreciationPercent: 0, ownershipPercent: 100, saleDate: null };
  const changeOf = (accounts) => MaxValuation.buildNetWorthHistory({ user: NEWCOMER, portfolios: [], accounts, assets: [car], assetHistory: [] }, 'ytd', rates, TODAY).change;
  assertNear(changeOf([garage]), 0);
  assertNear(changeOf([garage, account({ openingDate: '2025-01-01', openingValue: 1000 })]), 20000);
});

test('metal: a gift is worth its market value that day, no saving and no gain; its cost is known when all of it is', () => {
  const box = account({ type: 'Precious Metal', metalType: 'Gold', openingDate: '2026-01-01', trackPerformance: true });
  const gift = transaction(box.id, 'buy', '2026-12-10', 0, { quantity: 10, unitPrice: 80 });
  const data = { user: NEWCOMER, portfolios: [{ id: 1, name: 'Main' }], accounts: [box], transactions: [gift] };
  const period = MaxValuation.buildPeriod(data, 'ytd', rates, null, TODAY);
  assertNear(period.saved, 0);
  assertNear(period.performance.moneyAdded, 800);
  assertNear(period.performance.gain, 0, 'gold is at 80 CHF a gram');

  const costOf = (details, transactions = []) => MaxValuation.buildPortfolios({ ...data, accounts: [{ ...box, ...details }], transactions }, rates, TODAY).portfolios[0].accounts[0].metalCost;
  assertNear(costOf({}, [gift]), 0);
  assertNear(costOf({ openingQuantity: 10, openingValue: 800, openingCostBasis: 300 }, [gift]), 300);
  assert.strictEqual(costOf({ openingQuantity: 10, openingValue: 800, openingCostBasis: null }), null, 'not remembered');
  assertNear(costOf({ openingQuantity: 10, openingValue: 800, openingCostBasis: 300 }, [transaction(box.id, 'sell', '2026-12-11', -400, { quantity: 5, unitPrice: 80 })]), 150);

  const noGrams = MaxValuation.buildPeriod({ ...data, accounts: [{ ...box, openingValue: 5000, openingQuantity: 0 }], transactions: [] }, 'ytd', rates, null, TODAY);
  assertNear(noGrams.performance.gain, 0, 'a value without grams is no loss');
});
