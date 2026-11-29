// Returns of the holdings tests: `node game/returns.test.js`
const { test, assert, assertNear, runRegisteredTests } = require('../tests/helpers');
global.GameEngine = require('./engine');
const GameReturns = require('./returns');

// A market where every symbol's CHF price is fixed per date, else the last earlier one, with optional tangible info
// and CHF dividends per unit by symbol and ex-dividend date.
function fakeMarket(pricesBySymbol, tangibleBySymbol = {}, dividendsBySymbol = {}) {
  const quote = (symbol, date) => {
    const dates = Object.keys(pricesBySymbol[symbol] || {}).filter((day) => day <= date).sort();
    const day = dates[dates.length - 1];
    return day ? { priceChf: pricesBySymbol[symbol][day], date: day } : null;
  };
  return {
    quote, benchmark: (date) => (quote('^SSMI', date) || {}).priceChf || null, tangible: (symbol) => tangibleBySymbol[symbol] || null,
    dividend: (symbol, date) => (dividendsBySymbol[symbol] || {})[date] || null,
  };
}

function newGame(startDate) {
  return GameEngine.newGame({ name: 'Test', location: 'zurich', difficulty: 'easy', startDate: startDate });
}

function performanceUntil(game, market, date) {
  return GameReturns.performance(GameEngine.replay(game, market, date).days);
}

const bitcoin = { symbol: 'BTC-USD', class: 'crypto', name: 'Bitcoin' };
const nestle = { symbol: 'NESN.SW', class: 'stock', name: 'Nestle' };

test('returns: nothing bought yet, nothing to show', () => {
  const market = fakeMarket({ '^SSMI': { '2026-01-05': 10000 } });
  assert.strictEqual(performanceUntil(newGame('2026-01-05'), market, '2026-01-08'), null);
});

test('returns: buying more does not move the time-weighted return, prices do', () => {
  const market = fakeMarket({
    '^SSMI': { '2026-01-05': 10000, '2026-01-08': 10500 },
    'BTC-USD': { '2026-01-05': 100, '2026-01-06': 110, '2026-01-07': 121, '2026-01-08': 108.9 },
  });
  const game = newGame('2026-01-05');
  game.trades.push(GameEngine.buy(game, market, bitcoin, { amountChf: 1000 }, '2026-01-05'));
  // Five times more, on a day the price rose, just before it falls.
  game.trades.push(GameEngine.buy(game, market, bitcoin, { amountChf: 5000 }, '2026-01-07'));
  const result = performanceUntil(game, market, '2026-01-08');
  assert.strictEqual(result.since, '2026-01-05');
  const dayReturns = result.series.map((point) => point.dayReturn);
  [0, 0.1, 0.1, -0.1].forEach((expected, index) => assertNear(dayReturns[index], expected, 'day ' + index));
  assertNear(result.timeWeightedReturn, 1.1 * 1.1 * 0.9 - 1, 'time-weighted');
  // In CHF the big buy before the fall loses: 10 units and 5000/121 units at 108.9 against 6000.
  assertNear(result.gainChf, 1089 + 4500 - 6000, 'gain');
  assertNear(result.unrealizedChf, -411, 'unrealized');
  assertNear(result.unrealizedReturn, 5589 / 6000 - 1, 'unrealized return');
  assert.strictEqual(result.realizedChf, 0);
  assertNear(result.bestDay.value, 0.1, 'best day');
  assert.deepStrictEqual([result.worstDay.date, Number(result.worstDay.value.toFixed(10))], ['2026-01-08', -0.1]);
  assertNear(result.maxDrawdown, -0.1, 'from 1.21 down to 1.089');
  assertNear(result.benchmarkReturn, 0.05, 'SMI');
  // The daily moves of the units held overnight: +10%, +10%, -10%.
  const mean = 0.1 / 3;
  const variance = (2 * Math.pow(0.1 - mean, 2) + Math.pow(-0.1 - mean, 2)) / 2;
  assertNear(result.volatility, Math.sqrt(variance) * Math.sqrt(365.25), 'volatility');
});

test('returns: stamp duty counts on both trades, the sale leaves a realized gain', () => {
  const market = fakeMarket({ '^SSMI': { '2026-01-05': 10000 }, 'NESN.SW': { '2026-01-05': 100, '2026-01-06': 105 } });
  const game = newGame('2026-01-05');
  game.trades.push(GameEngine.buy(game, market, nestle, { amountChf: 10000 }, '2026-01-05'));
  game.trades.push(GameEngine.sell(game, market, 'NESN.SW', { fraction: 1 }, '2026-01-06'));
  const result = performanceUntil(game, market, '2026-01-07');
  const buyDuty = 10000 * 0.00075;
  const saleDuty = 10500 * 0.00075;
  assertNear(result.series[0].dayReturn, -buyDuty / (10000 + buyDuty), 'buy day');
  assertNear(result.series[1].dayReturn, 1.05 * (1 - saleDuty / 10500) - 1, 'sale day: the move, then the duty');
  assert.strictEqual(result.series[2].dayReturn, 0, 'nothing held');
  assertNear(result.realizedChf, 10500 - saleDuty - (10000 + buyDuty), 'realized');
  assertNear(result.gainChf, result.realizedChf, 'all of it realized');
  assert.strictEqual(result.unrealizedChf, 0);
  assert.strictEqual(result.unrealizedReturn, null);
  assertNear(result.timeWeightedReturn, (1 - buyDuty / (10000 + buyDuty)) * 1.05 * (1 - saleDuty / 10500) - 1, 'time-weighted');
});

test('returns: dividends count after income tax', () => {
  const market = fakeMarket({ '^SSMI': { '2026-01-05': 10000 }, 'NESN.SW': { '2026-01-05': 100 } }, {}, { 'NESN.SW': { '2026-01-07': 3 } });
  const game = newGame('2026-01-05');
  game.trades.push(GameEngine.buy(game, market, nestle, { amountChf: 10000 }, '2026-01-05'));
  const result = performanceUntil(game, market, '2026-01-08');
  const salaryChf = GameEngine.yearlySalary('zurich', 'easy');
  const taxChf = GameEngine.incomeTax('zurich', salaryChf + 300) - GameEngine.incomeTax('zurich', salaryChf);
  assertNear(result.incomeChf, 300 - taxChf, 'dividends after tax');
  assertNear(result.series[2].dayReturn, (300 - taxChf) / 10000, 'ex-dividend day');
  assertNear(result.gainChf, 300 - taxChf - 10000 * 0.00075, 'gain');
});

test('returns: the SMI is measured from the close of the first buy', () => {
  const market = fakeMarket({
    '^SSMI': { '2026-01-05': 10000, '2026-01-07': 10200, '2026-01-09': 10404 },
    'BTC-USD': { '2026-01-05': 100 },
  });
  const game = newGame('2026-01-05');
  game.trades.push(GameEngine.buy(game, market, bitcoin, { amountChf: 1000 }, '2026-01-07'));
  const result = performanceUntil(game, market, '2026-01-09');
  assert.strictEqual(result.since, '2026-01-07');
  assert.strictEqual(result.series.length, 3);
  assertNear(result.benchmarkReturn, 0.02, 'SMI from 10200 to 10404');
  assert.strictEqual(result.timeWeightedReturn, 0);
  assert.strictEqual(result.bestDay, null);
  assert.strictEqual(result.worstDay, null);
});

test('returns: a house bought with a mortgage counts at its full price, so only its costs show', () => {
  const market = fakeMarket(
    { '^SSMI': { '2026-01-05': 10000 }, 'HOUSE-ZH': { '2026-01-05': 500000 } },
    { 'HOUSE-ZH': { location: 'zurich', depreciation: 0 } });
  const game = newGame('2026-01-05');
  const trade = GameEngine.buy(game, market, { symbol: 'HOUSE-ZH', class: 'house', name: 'Flat' }, { quantity: 1, downPayment: 0.5 }, '2026-01-05');
  assert.ok(trade.mortgageChf > 0, 'bought with a mortgage: ' + JSON.stringify(trade));
  game.trades.push(trade);
  const result = performanceUntil(game, market, '2026-01-06');
  assertNear(result.gainChf, -trade.purchaseCostsChf, 'only the purchase costs');
  assertNear(result.timeWeightedReturn, -trade.purchaseCostsChf / (500000 + trade.purchaseCostsChf), 'time-weighted');
});

runRegisteredTests().then((failures) => process.exit(failures ? 1 : 0));
