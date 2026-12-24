// Side card of the portfolio detail page, by portfolio kind: js/pages-portfolios.js
const { loadScripts, assertNear, test, assert } = require('./helpers');

const { riskAndConsistency, portfolioKind, monthlySpending, lowestInLastYear, propertyEquity, portfolioExposure } = loadScripts(
  ['js/utils.js', 'js/market-rates.js', 'js/valuation.js', 'js/pages-portfolios.js'],
  ['riskAndConsistency', 'portfolioKind', 'monthlySpending', 'lowestInLastYear', 'propertyEquity', 'portfolioExposure'],
  { Pages: {} },
);

// A monthlyValues()-shaped series from [month, total, percent, capitalAdded] rows
function series(rows) {
  const totals = {};
  const results = {};
  rows.forEach(([month, total, percent, capitalAdded]) => {
    totals[month] = total;
    results[month] = { percent, capitalAdded, profitLoss: 0 };
  });
  return { totals, results };
}

test('risk and consistency: whole months only, the opening month and the month in progress left out', () => {
  const portfolio = series([
    ['2026-01', 1000, 0, 1000],
    ['2026-02', 1200, 10, 100],
    ['2026-03', 1080, -10, 0],
    ['2026-04', 1170, -10, 200],
    ['2026-05', 1560, 25, 100],
    ['2026-06', 1640, 5, 500],
  ]);
  const { returns, money } = riskAndConsistency(portfolio, portfolio.results, '2026-06-15');

  assert.deepStrictEqual(returns.best, { month: '2026-05', percent: 25 });
  assert.deepStrictEqual(returns.worst, { month: '2026-03', percent: -10 });
  assert.strictEqual(returns.monthsUp, 2);
  assert.strictEqual(returns.monthCount, 4);
  assert.strictEqual(returns.firstMonth, '2026-02');
  assert.strictEqual(returns.volatility, null, 'no volatility below 12 whole months');

  assertNear(money.addedPerMonth, 100, 'average of February to May, not the opening balance nor June');
  assert.strictEqual(money.monthsWithMoneyAdded, 3);
  assert.strictEqual(money.monthCount, 4);
  assert.strictEqual(money.firstMonth, '2026-02');
});

test('risk and consistency: the biggest drop chains monthly returns, from its peak to its trough and back', () => {
  const portfolio = series([
    ['2026-01', 1000, 0, 1000],
    ['2026-02', 1100, 10, 0],
    ['2026-03', 990, -10, 0],
    ['2026-04', 891, -10, 0],
    ['2026-05', 1113.75, 25, 0],
    ['2026-06', 1169.44, 5, 0],
  ]);
  const { returns } = riskAndConsistency(portfolio, portfolio.results, '2026-06-15');

  assertNear(returns.biggestDrop.percent, -19, 'two falls of 10% from the February peak');
  assert.strictEqual(returns.biggestDrop.peakMonth, '2026-02');
  assert.strictEqual(returns.biggestDrop.troughMonth, '2026-04');
  assert.strictEqual(returns.biggestDrop.recoveredMonth, '2026-05');
  assert.strictEqual(returns.fromPeak.percent, 0, 'the month in progress sets a new high');
  assert.strictEqual(returns.fromPeak.peakMonth, '2026-06');
});

test('risk and consistency: a drop not made up yet, and volatility after 12 whole months', () => {
  const rows = [['2025-01', 1000, 0, 1000]];
  ['2025-02', '2025-03', '2025-04', '2025-05', '2025-06', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01']
    .forEach((month, index) => rows.push([month, 1000, index % 2 === 0 ? 1 : -1, 0]));
  const portfolio = series(rows);
  const { returns } = riskAndConsistency(portfolio, portfolio.results, '2026-02-10');

  const expectedDrop = (Math.pow(1.01 * 0.99, 6) / 1.01 - 1) * 100;
  assertNear(returns.biggestDrop.percent, expectedDrop, 'drop from the first month');
  assert.strictEqual(returns.biggestDrop.peakMonth, '2025-02');
  assert.strictEqual(returns.biggestDrop.troughMonth, '2026-01');
  assert.strictEqual(returns.biggestDrop.recoveredMonth, null);
  assertNear(returns.fromPeak.percent, expectedDrop, 'still as far below the peak');
  assertNear(returns.volatility, 12 / Math.sqrt(11), 'sample deviation of +1/-1 months times the root of 12');
  assert.strictEqual(returns.monthsUp, 6);
});

test('risk and consistency: a month starting from nothing has no return; no performance series, no returns', () => {
  const portfolio = series([
    ['2026-01', 1000, 0, 1000],
    ['2026-02', 0, 0, -1000],
    ['2026-03', 500, 0, 500],
    ['2026-04', 520, 4, 0],
  ]);
  const { returns } = riskAndConsistency(portfolio, portfolio.results, '2026-05-02');
  assert.strictEqual(returns.monthCount, 2, 'February and April, not March, which starts from nothing');

  const { returns: noReturns, money } = riskAndConsistency(null, portfolio.results, '2026-05-02');
  assert.strictEqual(noReturns, null);
  assertNear(money.addedPerMonth, -500 / 3, 'withdrawals count against money added');
  assert.strictEqual(money.monthsWithMoneyAdded, 1);
});

test('portfolio kind: from the types of all its accounts', () => {
  const account = accountType => ({ accountType });
  assert.strictEqual(portfolioKind([account('Cash Account'), account('Cash Account')]), 'cash');
  assert.strictEqual(portfolioKind([account('Real Estate'), account('Tangible Asset')]), 'property');
  assert.strictEqual(portfolioKind([account('Investment Account'), account('Retirement Fund'), account('Precious Metal'), account(undefined)]), 'investment',
    'an account without a type is an investment account');
  assert.strictEqual(portfolioKind([account('Investment Account'), account('Cash Account')]), 'mixed');
  assert.strictEqual(portfolioKind([account('Real Estate'), account('Retirement Fund')]), 'mixed');
});

test('monthly spending: monthly expenses once, yearly ones a twelfth, of the latest year up to today', () => {
  const rateOf = expense => (expense.currency === 'EUR' ? 2 : 1);
  const expenses = [
    { year: '2025', type: 'monthly', amount: 9999 },
    { year: '2026', type: 'monthly', amount: 1000 },
    { year: '2026', type: 'monthly', amount: 100, currency: 'EUR' },
    { year: '2026', type: 'annual', amount: 1200, paymentMonth: '03' },
    { year: '2027', type: 'monthly', amount: 5000 },
  ];
  assert.deepStrictEqual(monthlySpending(expenses, '2026-12-07', rateOf), { year: '2026', perMonth: 1000 + 200 + 100 });
  assert.deepStrictEqual(monthlySpending(expenses.slice(4), '2026-12-07', rateOf), { year: '2027', perMonth: 5000 }, 'only a year ahead: that one');
  assert.strictEqual(monthlySpending([], '2026-12-07', rateOf), null);
});

test('lowest in the last year: the last 12 month-ends only', () => {
  const totals = { '2025-11': 10, '2025-12': 500, '2026-01': 400, '2026-02': 300, '2026-03': 450, '2026-04': 460, '2026-05': 470,
    '2026-06': 480, '2026-07': 490, '2026-08': 500, '2026-09': 510, '2026-10': 520, '2026-11': 530 };
  assert.deepStrictEqual(lowestInLastYear(totals), { month: '2026-02', value: 300 });
  assert.strictEqual(lowestInLastYear({}), null);
});

test('property equity: owned share of value and mortgage, held assets only, in the main currency', () => {
  const house = {
    accountType: 'Real Estate', purchaseValue: 1000000, purchaseDate: '2020-01-01', ownershipPct: 50, debt: 400000,
    mortgageBalances: [{ date: '2025-01-01', amount: 350000 }], valuations: [{ date: '2026-01-01', value: 1100000 }],
  };
  const car = { accountType: 'Tangible Asset', purchaseValue: 30000, purchaseDate: '2026-01-01', currency: 'EUR' };
  const soldCar = { accountType: 'Tangible Asset', purchaseValue: 20000, purchaseDate: '2020-01-01', sold: true, saleDate: '2026-03-01' };
  const equity = propertyEquity([house, car, soldCar], '2026-06-01', asset => (asset.currency === 'EUR' ? 2 : 1));

  assert.strictEqual(equity.assetCount, 2);
  assertNear(equity.marketValue, 550000 + 60000, 'half the house at its valuation, and the car in the main currency');
  assertNear(equity.mortgage, 175000, 'half the mortgage owed now');
  assertNear(equity.equity, 435000, 'market value minus mortgage');
  assertNear(equity.loanToValue, (175000 / 610000) * 100, 'loan to value');
  assertNear(equity.mortgageAtStart, 200000, 'half the mortgage at purchase');
  assertNear(equity.paidDown, 25000, 'mortgage paid down');
  assertNear(equity.valueChange, 610000 - 560000, 'value change on the price paid');
});

test('property equity: without a mortgage entered at purchase, the first balance recorded counts', () => {
  const flat = {
    accountType: 'Real Estate', purchaseValue: 500000, purchaseDate: '2023-06-01', debt: '',
    mortgageBalances: [{ date: '2025-01-01', amount: 90000 }, { date: '2024-01-01', amount: 100000 }],
  };
  const equity = propertyEquity([flat], '2026-06-01', () => 1);
  assertNear(equity.mortgageAtStart, 100000, 'first balance by date');
  assertNear(equity.paidDown, 10000, 'paid down since');
});

test('exposure: shares by account type and by currency, biggest first, negative values as nothing', () => {
  const figures = (accountType, currency, valueInMain) => ({ account: { accountType }, currency, valueInMain });
  const exposure = portfolioExposure([
    figures('Cash Account', 'CHF', 100),
    figures('Investment Account', 'USD', 250),
    figures(undefined, 'USD', 50),
    figures('Real Estate', 'CHF', -40),
  ]);
  assert.deepStrictEqual(exposure.byType.map(group => [group.key, group.value]),
    [['Investment Account', 300], ['Cash Account', 100], ['Real Estate', 0]]);
  assertNear(exposure.byType[0].share, 75, 'investment share');
  assert.deepStrictEqual(exposure.byCurrency.map(group => [group.key, group.value]), [['USD', 300], ['CHF', 100]]);
});
