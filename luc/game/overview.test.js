// Overview figures tests: `node game/overview.test.js`
const { test, assert, assertNear, runRegisteredTests } = require('../tests/helpers');
global.GameEngine = require('./engine');
const GameOverview = require('./overview');

// A day of a replay with only the fields the overview reads.
function day(date, netWorth, moneyIn, benchmarkIndex = null, benchmark = null) {
  return { date: date, netWorth: netWorth, moneyIn: moneyIn, benchmarkIndex: benchmarkIndex, benchmark: benchmark };
}

// A market where every symbol's CHF price is fixed per date, else the last earlier one, with optional tangible info.
function fakeMarket(pricesBySymbol, tangibleBySymbol = {}) {
  const quote = (symbol, date) => {
    const dates = Object.keys(pricesBySymbol[symbol] || {}).filter((item) => item <= date).sort();
    const last = dates[dates.length - 1];
    return last ? { priceChf: pricesBySymbol[symbol][last], date: last } : null;
  };
  return {
    quote, benchmark: (date) => (quote('^SSMI', date) || {}).priceChf || null, tangible: (symbol) => tangibleBySymbol[symbol] || null,
    dividend: () => null,
  };
}

test('overview: a period starts a month back on the month\'s last day when it is shorter', () => {
  assert.strictEqual(GameOverview.monthsBefore('2026-03-31', 1), '2026-02-28');
  assert.strictEqual(GameOverview.monthsBefore('2026-01-15', 3), '2025-10-15');
  assert.strictEqual(GameOverview.monthsBefore('2028-03-30', 1), '2028-02-29');
  assert.strictEqual(GameOverview.monthsBefore('2026-12-07', 12), '2025-12-07');
  assert.strictEqual(GameOverview.rangeBaseDate('YTD', '2026-12-07'), '2025-12-31');
  assert.strictEqual(GameOverview.rangeBaseDate('6M', '2026-12-07'), '2026-06-07');
  assert.strictEqual(GameOverview.rangeBaseDate('ALL', '2026-12-07'), null);
});

test('overview: money put in is not a return, price moves are', () => {
  const days = [
    day('2026-01-30', 1000, 1000),
    day('2026-01-31', 1600, 1500), // 500 saved, 100 gained
    day('2026-02-01', 1440, 1500), // -10%
  ];
  const returns = GameOverview.dailyReturns(days, 1000);
  assertNear(returns[0], 0, 'first day from the start cash');
  assertNear(returns[1], 0.1, 'salary day');
  assertNear(returns[2], -0.1, 'fall');
});

test('overview: a whole-game period starts from the start cash', () => {
  const days = [
    day('2026-01-05', 990, 1000, 100, 1000), // fees on the first day
    day('2026-01-06', 1089, 1000, 110, 1100),
    day('2026-01-31', 1589, 1500, 110, 1600),
  ];
  const result = GameOverview.period(days, 1000, null);
  assert.strictEqual(result.baseDate, null);
  assert.strictEqual(result.series.length, 3);
  assertNear(result.startNetWorthChf, 1000, 'start');
  assertNear(result.changeChf, 589, 'change');
  assertNear(result.savedChf, 500, 'saved');
  assertNear(result.gainChf, 89, 'gain');
  assertNear(result.timeWeightedReturn, 0.99 * 1.1 - 1, 'time-weighted');
  assertNear(result.benchmarkReturn, 0.1, 'SMI from its first close');
  assertNear(result.series[0].return, -0.01, 'first point after the fees');
  assertNear(result.series[1].benchmarkReturn, 0.1, 'SMI point');
});

test('overview: a period is measured from the last close on or before its base date', () => {
  const days = [
    day('2026-01-05', 1000, 1000, 100),
    day('2026-01-06', 1100, 1000, 102),
    day('2026-01-07', 1210, 1000, 105.06),
    day('2026-01-08', 1331, 1000, 105.06),
  ];
  const result = GameOverview.period(days, 1000, '2026-01-06');
  assert.strictEqual(result.baseDate, '2026-01-06');
  assert.deepStrictEqual(result.series.map((point) => point.date), ['2026-01-06', '2026-01-07', '2026-01-08']);
  assertNear(result.series[0].return, 0, 'the base point');
  assertNear(result.timeWeightedReturn, 0.21, 'two days of +10%');
  assertNear(result.changeChf, 231, 'change');
  assertNear(result.benchmarkReturn, 0.03, 'SMI from 102');
  // A base before the game starts measures the whole game.
  assert.strictEqual(GameOverview.period(days, 1000, '2025-12-31').baseDate, null);
  // A base on the last day still leaves one day to measure.
  assert.strictEqual(GameOverview.period(days, 1000, '2026-01-08').baseDate, '2026-01-07');
  assert.strictEqual(GameOverview.period([], 1000, null), null);
});

test('overview: months split what was saved from what was gained', () => {
  const days = [
    day('2026-01-30', 1000, 1000, 100),
    day('2026-01-31', 1600, 1500, 100), // salary in, +100
    day('2026-02-01', 1440, 1500, 95),
    day('2026-02-28', 2040, 2100, 99.75), // salary in, -60
    day('2026-03-01', 2244, 2100, 99.75),
  ];
  const result = GameOverview.months(days, 1000);
  assert.deepStrictEqual(result.map((item) => item.month), ['2026-01', '2026-02', '2026-03']);
  assertNear(result[0].savedChf, 500, 'january saved');
  assertNear(result[0].gainChf, 100, 'january gain');
  assertNear(result[0].timeWeightedReturn, 0.1, 'january');
  assertNear(result[1].savedChf, 600, 'february saved');
  assertNear(result[1].gainChf, -160, 'february loss');
  assertNear(result[1].timeWeightedReturn, 0.9 * (1 + (2040 - 1440 - 600) / 1440) - 1, 'february');
  assertNear(result[1].benchmarkReturn, -0.0025, 'SMI in february');
  assertNear(result[2].timeWeightedReturn, 0.1, 'march so far');

  const years = GameOverview.years(result.concat([{ month: '2025-12', timeWeightedReturn: 0.5 }]));
  assert.deepStrictEqual(years.map((item) => item.year), ['2026', '2025']);
  assert.strictEqual(years[0].months[0], result[0]);
  assert.strictEqual(years[0].months[3], null);
  assertNear(years[0].timeWeightedReturn, 1.1 * (1 + result[1].timeWeightedReturn) * 1.1 - 1, '2026');
  assertNear(years[1].timeWeightedReturn, 0.5, '2025');
});

test('overview: the balance sheet adds up to the net worth of the replay', () => {
  const market = fakeMarket(
    { '^SSMI': { '2026-01-05': 10000 }, 'NESN.SW': { '2026-01-05': 100, '2026-01-07': 90 }, 'HOUSE-ZH': { '2026-01-05': 500000 } },
    { 'HOUSE-ZH': { location: 'zurich', depreciation: 0 } });
  const game = GameEngine.newGame({ name: 'Test', location: 'zurich', difficulty: 'easy', startDate: '2026-01-05' });
  const buys = [
    GameEngine.buy(game, market, { symbol: 'NESN.SW', class: 'stock', name: 'Nestle' }, { amountChf: 100000 }, '2026-01-05'),
    GameEngine.buy(game, market, { symbol: 'HOUSE-ZH', class: 'house', name: 'Flat' }, { quantity: 1, downPayment: 0.5 }, '2026-01-05'),
  ];
  buys.forEach((trade) => { assert.ok(!trade.error, JSON.stringify(trade)); game.trades.push(trade); });
  const loan = GameEngine.loanTrade(game, market, 'borrow', 20000, '2026-01-06');
  assert.ok(!loan.error, JSON.stringify(loan));
  game.trades.push(loan);
  const state = GameEngine.replay(game, market, '2026-01-08');
  const sheet = GameOverview.balanceSheet(state, GameEngine.isTangible);
  const part = (key) => sheet.parts.find((item) => item.key === key).valueChf;
  assertNear(part('investments'), 1000 * 90, 'the stock at its last close');
  assertNear(part('real-assets'), 500000, 'the flat');
  assertNear(part('mortgages'), -250000, 'half of the flat');
  assertNear(part('loan'), -20000, 'the Lombard loan');
  assertNear(sheet.debtsChf, 270000, 'debts');
  assertNear(sheet.netWorthChf, state.days[state.days.length - 1].netWorth, 'net worth');
});

test('overview: a holding\'s day counts held units from the close before and bought ones from their cost', () => {
  const market = fakeMarket({
    '^SSMI': { '2026-01-05': 10000 },
    'NESN.SW': { '2026-01-05': 100, '2026-01-06': 110, '2026-01-07': 99 },
    'BTC-USD': { '2026-01-05': 1000, '2026-01-06': 1200 },
  });
  const game = GameEngine.newGame({ name: 'Test', location: 'zurich', difficulty: 'easy', startDate: '2026-01-05' });
  const record = (trade) => { assert.ok(!trade.error, JSON.stringify(trade)); game.trades.push(trade); };
  const nestle = { symbol: 'NESN.SW', class: 'stock', name: 'Nestle' };
  record(GameEngine.buy(game, market, nestle, { quantity: 100 }, '2026-01-05'));
  record(GameEngine.buy(game, market, { symbol: 'BTC-USD', class: 'crypto', name: 'Bitcoin' }, { quantity: 4 }, '2026-01-05'));
  record(GameEngine.sell(game, market, 'BTC-USD', { quantity: 1 }, '2026-01-06'));
  record(GameEngine.buy(game, market, nestle, { quantity: 50 }, '2026-01-07'));
  const movesOn = (date, previousDate) => GameOverview.holdingMoves(GameEngine.replay(game, market, date).positions,
    previousDate ? GameEngine.replay(game, market, previousDate).positions : []);

  const first = movesOn('2026-01-05', null);
  assertNear(first.get('NESN.SW').baseChf, 100 * 100 * 1.00075, 'first day: from the cost with its stamp duty');
  assertNear(first.get('NESN.SW').changeChf, -100 * 100 * 0.00075, 'first day: the stamp duty');
  const second = movesOn('2026-01-06', '2026-01-05');
  assertNear(second.get('NESN.SW').changeChf, 100 * 10, 'held units move with the price');
  assertNear(second.get('NESN.SW').baseChf, 100 * 100, 'from the close before');
  assertNear(second.get('BTC-USD').changeChf, 3 * 200, 'units sold today are left out');
  assertNear(second.get('BTC-USD').baseChf, 3 * 1000, 'what is left, from the close before');
  const third = movesOn('2026-01-07', '2026-01-06');
  assertNear(third.get('NESN.SW').changeChf, 100 * -11 - 50 * 99 * 0.00075, 'held units fall, bought ones pay their duty');
  assertNear(third.get('NESN.SW').baseChf, 100 * 110 + 50 * 99 * 1.00075, 'held units at the close before, bought ones at cost');
});

test('overview: TODAY is measured from the close before the last market day', () => {
  assert.strictEqual(GameOverview.todayBaseDate(['2026-12-04', '2026-12-07', '2026-12-04'], '2026-12-08'), '2026-12-06',
    'before today\'s close: the latest close is the last market day');
  assert.strictEqual(GameOverview.todayBaseDate(['2026-12-08', '2026-12-04'], '2026-12-08'), '2026-12-07', 'with today\'s close in: the day before');
  assert.strictEqual(GameOverview.todayBaseDate([], '2026-12-01'), '2026-11-30', 'without market holdings: the day before today');
});

test('overview: TODAY\'s net worth move leaves out the money put in since its base', () => {
  const days = [day('2026-11-29', 1000, 1000), day('2026-11-30', 1100, 1000), day('2026-12-01', 1400, 1200), day('2026-12-02', 1420, 1200)];
  const since = GameOverview.sinceClose(days, '2026-11-30', 1000);
  assertNear(since.gainChf, 1420 - 1100 - 200, 'the salary of 1 December is not a gain');
  assertNear(since.returnRate, 120 / 1100, 'over the net worth at the base close');
  const fromStart = GameOverview.sinceClose(days, '2026-11-28', 1000);
  assertNear(fromStart.gainChf, 1420 - 1000 - 200, 'a base before the first day is the start cash');
  assert.strictEqual(GameOverview.sinceClose([day('2026-12-02', -50, 1000), day('2026-12-03', 10, 1000)], '2026-12-02', 1000).returnRate, 0,
    'a base at or below zero is no move');
});

test('overview: before today\'s close a holding shows the last market day\'s move, not nothing', () => {
  // Friday 2026-01-09 is the last close: on Sunday and on Monday before its close, TODAY is Friday's move.
  const market = fakeMarket({
    'NESN.SW': { '2026-01-05': 100, '2026-01-08': 100, '2026-01-09': 104 },
    '^SSMI': { '2026-01-05': 10000 },
  });
  const game = GameEngine.newGame({ name: 'Test', location: 'zurich', difficulty: 'easy', startDate: '2026-01-05' });
  const trade = GameEngine.buy(game, market, { symbol: 'NESN.SW', class: 'stock', name: 'Nestle' }, { quantity: 10 }, '2026-01-05');
  assert.ok(!trade.error, JSON.stringify(trade));
  game.trades.push(trade);
  ['2026-01-11', '2026-01-12'].forEach((today) => {
    const baseDate = GameOverview.todayBaseDate([market.quote('NESN.SW', today).date], today);
    assert.strictEqual(baseDate, '2026-01-08', today);
    const moves = GameOverview.holdingMoves(GameEngine.replay(game, market, today).positions, GameEngine.replay(game, market, baseDate).positions);
    assertNear(moves.get('NESN.SW').changeChf, 10 * 4, today + ': Friday\'s move');
    assertNear(GameOverview.sinceClose(GameEngine.replay(game, market, today).days, baseDate, game.startCash).gainChf, 10 * 4, today + ': the net worth too');
  });
});

runRegisteredTests().then((failures) => process.exit(failures ? 1 : 0));
