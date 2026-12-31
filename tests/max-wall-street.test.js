// Max Wall Street figures: js/wall-street-figures.js
const { loadScripts, test, assert, assertNear } = require('./helpers');

const { MaxWallStreetFigures: Figures } = loadScripts(['js/format.js', 'js/wall-street-figures.js'], ['MaxWallStreetFigures'], {});
const { MaxValuation } = loadScripts(['js/valuation.js'], ['MaxValuation'], {});

// An overview asset as Randata sends it: every base the same unless given.
function asset(symbol, type, close, base, extra = {}) {
  const bases = {};
  Figures.RETURN_PERIODS.forEach(({ key }) => {
    bases[key] = typeof base === 'object' ? (base[key] !== undefined ? base[key] : null) : base;
  });
  return { symbol, name: symbol, type, close, base: bases, ...extra };
}

// Dollars per franc 1.25 today, 1.00 at every period's start: the franc rose 25%.
const FRANC = asset('CHFUSD=X', 'fx', 1.25, 1);
const EURO = asset('EURUSD=X', 'fx', 1.1, 1.1);
const YEN_INVERSE = asset('USDJPY=X', 'fx', 150, 100);

test('a dollar share in francs: its price at today\'s rate, its change with both rates', () => {
  const converter = Figures.createConverter([FRANC, EURO]);
  const share = asset('NVDA', 'stock', 100, 80, { currency: 'USD' });
  const price = Figures.priceOf(share, 'CHF', converter);
  assertNear(price.value, 80, 'price');
  assert.strictEqual(price.currency, 'CHF');
  assert.strictEqual(price.converted, true);
  // +25% in dollars, but the franc rose 25%: 0% in francs.
  assertNear(Figures.changeOf(share, '1w', 'USD', converter), 25, 'in dollars');
  assertNear(Figures.changeOf(share, '1w', 'CHF', converter), 0, 'in francs');
});

test('rates quoted the other way round (USDJPY=X) are turned over', () => {
  const converter = Figures.createConverter([YEN_INVERSE]);
  assertNear(converter.rate('USD', 'JPY', null), 150, 'today');
  assertNear(converter.rate('USD', 'JPY', '1y'), 100, 'a year ago');
});

test('indexes and FX rates are never converted; a currency without a rate keeps its own', () => {
  const converter = Figures.createConverter([FRANC]);
  const index = asset('^GSPC', 'index', 5000, 4000);
  assert.deepStrictEqual(Figures.priceOf(index, 'CHF', converter), { value: 5000, currency: null, converted: false });
  assertNear(Figures.changeOf(index, '1y', 'CHF', converter), 25, 'native change');
  const swedish = asset('VOLV-B.ST', 'stock', 250, 200, { currency: 'SEK' });
  assert.deepStrictEqual(Figures.priceOf(swedish, 'CHF', converter), { value: 250, currency: 'SEK', converted: false });
  assertNear(Figures.changeOf(swedish, '1y', 'CHF', converter), 25, 'no rate: its own change');
});

test('London pence become pounds; the region comes from the catalogue, else the symbol', () => {
  assert.deepStrictEqual(Figures.priceCurrencyOf({ symbol: 'SHEL.L', type: 'stock', currency: 'GBp' }), { currency: 'GBP', scale: 0.01 });
  assert.deepStrictEqual(Figures.priceCurrencyOf({ symbol: 'NESN.SW', type: 'stock' }), { currency: 'CHF', scale: 1 });
  assert.strictEqual(Figures.regionOf({ symbol: 'NESN.SW' }), 'CH');
  assert.strictEqual(Figures.regionOf({ symbol: 'ASML' }), 'US');
  assert.strictEqual(Figures.regionOf({ symbol: 'X', region: 'de' }), 'DE');
});

test('names and units: the name, not Randata\'s short code; the unit after "per"', () => {
  assert.strictEqual(Figures.nameOf({ symbol: 'ETH-USD', name: 'Ethereum', display: 'ETH' }), 'Ethereum');
  assert.strictEqual(Figures.nameOf({ symbol: '^GSPC', name: 'S&P 500 index' }), 'S&P 500');
  assert.strictEqual(Figures.unitOf({ unit: 'USD per troy ounce' }), 'troy ounce');
  assert.strictEqual(Figures.unitOf({ unit: 'USD per barrel' }), 'barrel');
  assert.strictEqual(Figures.unitOf({}), null);
});

test('a period without a base has no change', () => {
  const young = asset('NEW', 'stock', 10, { '1d': 9, '10y': null }, { currency: 'USD' });
  const converter = Figures.createConverter([]);
  assert.strictEqual(Figures.changeOf(young, '10y', 'USD', converter), null);
  assertNear(Figures.changeOf(young, '1d', 'USD', converter), (10 / 9 - 1) * 100, '1d');
});

test('lists: search, order, regions, movers without stablecoins, and how many rose per class', () => {
  const overview = {
    assets: [
      asset('AAA', 'stock', 110, 100, { currency: 'USD', name: 'Alpha' }),
      asset('BBB.SW', 'stock', 90, 100, { currency: 'CHF', name: 'Beta' }),
      asset('CCC', 'stock', 100, 100, { currency: 'USD', name: 'Gamma' }),
      asset('USDT-USD', 'crypto', 1.01, 1, { currency: 'USD' }),
      asset('^VIX', 'index', 30, 15),
      asset('^GSPC', 'index', 5000, 4900),
    ],
  };
  const items = Figures.buildItems(overview, '1d', 'USD');
  assert.deepStrictEqual(Figures.sortItems(items.filter((item) => item.type === 'stock'), 'rise').map((item) => item.symbol), ['AAA', 'CCC', 'BBB.SW']);
  assert.deepStrictEqual(Figures.sortItems(items.filter((item) => item.type === 'stock'), 'fall').map((item) => item.symbol), ['BBB.SW', 'CCC', 'AAA']);
  assert.ok(Figures.matches(items[0], 'alp'));
  assert.ok(Figures.matches(items[1], 'bbb'));
  assert.ok(!Figures.matches(items[0], 'beta'));
  assert.deepStrictEqual(Figures.regionsOf(items.filter((item) => item.type === 'stock')), ['US', 'CH']);
  const { rises, falls } = Figures.movers(items, 5);
  assert.deepStrictEqual(rises.map((item) => item.symbol), ['AAA'], 'no stablecoin, no index');
  assert.deepStrictEqual(falls.map((item) => item.symbol), ['BBB.SW']);
  const breadth = Figures.breadth(items);
  assert.deepStrictEqual(breadth.find((row) => row.key === 'stock'), { key: 'stock', label: 'Stocks', rose: 1, fell: 1, flat: 1 });
  assert.deepStrictEqual(breadth.find((row) => row.key === 'index'), { key: 'index', label: 'Indexes', rose: 1, fell: 0, flat: 0 }, 'the VIX is not a market');
});

test('the fear gauge and the 52-week range', () => {
  assert.strictEqual(Figures.fearZone(12).label, 'Calm');
  assert.strictEqual(Figures.fearZone(18).label, 'Normal');
  assert.strictEqual(Figures.fearZone(25).label, 'Nervous');
  assert.strictEqual(Figures.fearZone(35).label, 'Fearful');
  assert.strictEqual(Figures.fearZone(null), null);
  assertNear(Figures.rangePosition({ close: 75, low_52w: 50, high_52w: 100 }), 0.5, 'middle');
  assert.strictEqual(Figures.rangePosition({ close: 75, low_52w: null, high_52w: 100 }), null);
});

test('your shares: summed over open accounts, valued in the currency picked with their gain', () => {
  const accounts = [
    { id: 1, type: 'Investment Account' },
    { id: 2, type: 'Investment Account' },
    { id: 3, type: 'Investment Account', disabledOn: '2026-01-01' },
  ];
  const transactions = [
    { id: 1, accountId: 1, type: 'buy', symbol: 'aaa', quantity: 10, amount: 1000, date: '2026-01-05' },
    { id: 2, accountId: 2, type: 'buy', symbol: 'AAA', quantity: 5, amount: 500, date: '2026-02-05' },
    { id: 3, accountId: 2, type: 'buy', symbol: 'ZZZ', quantity: 1, amount: 50, date: '2026-02-05' },
    { id: 4, accountId: 3, type: 'buy', symbol: 'AAA', quantity: 100, amount: 1, date: '2025-02-05' },
  ];
  const holdings = Figures.userHoldings(accounts, transactions, '2026-12-21', MaxValuation.holdingsOf);
  assert.deepStrictEqual(holdings, [
    { symbol: 'AAA', shares: 15, accountCount: 2 },
    { symbol: 'ZZZ', shares: 1, accountCount: 1 },
  ]);
  const overview = { assets: [FRANC, asset('AAA', 'stock', 100, 80, { currency: 'USD' })] };
  const items = Figures.buildItems(overview, '1y', 'CHF');
  const converter = Figures.createConverter(overview.assets);
  const valued = Figures.valueHoldings(holdings, new Map(items.map((item) => [item.symbol, item])), '1y', 'CHF', converter);
  // 15 shares at 100 dollars, 0.8 francs a dollar: CHF 1,200; a year ago 15 x 80 x 1 = CHF 1,200.
  assertNear(valued.total, 1200, 'total');
  assertNear(valued.gain, 0, 'gain');
  assert.strictEqual(valued.rows[0].symbol, 'AAA');
  assert.strictEqual(valued.rows[1].item, null, 'ZZZ is not tracked by Randata');
  assert.strictEqual(valued.rows[1].value, null);
});

test('one asset\'s chart: its window, change, high, low, drawdown and volatility', () => {
  const series = {
    date: ['2025-12-30', '2025-12-31', '2026-06-01', '2026-09-01', '2026-12-18'],
    close: [90, 100, 120, 90, 110],
  };
  assert.strictEqual(Figures.chartStart('ytd', '2026-12-18', '2025-12-30'), '2025-12-31');
  assert.strictEqual(Figures.chartStart('1m', '2026-12-18', '2025-12-30'), '2026-11-18');
  assert.strictEqual(Figures.chartStart('max', '2026-12-18', '2025-12-30'), '2025-12-30');
  const yearToDate = Figures.chartWindow(series, 'ytd', 'stock');
  assert.strictEqual(yearToDate.points.length, 4, 'from the close of 31 December');
  assertNear(yearToDate.change, 10, 'change');
  assert.strictEqual(yearToDate.high, 120);
  assert.strictEqual(yearToDate.low, 90);
  assertNear(yearToDate.drawdown, 25, 'from 120 to 90');
  assert.ok(yearToDate.volatility > 0);
  // A month back reaches past the last close but one: it starts from that one.
  assert.strictEqual(Figures.chartWindow(series, '1m', 'stock').points[0].date, '2026-09-01');
  assert.strictEqual(Figures.chartWindow({ date: ['2026-12-18'], close: [1] }, 'max', 'stock'), null);
});

test('the laptop table: four periods, the picked one always among them', () => {
  assert.deepStrictEqual([...Figures.tablePeriods('1d')], ['1d', '1m', 'ytd', '1y']);
  assert.deepStrictEqual([...Figures.tablePeriods('1w')], ['1d', '1w', 'ytd', '1y']);
  assert.deepStrictEqual([...Figures.tablePeriods('10y')], ['1d', '1m', 'ytd', '10y']);
  Figures.PERIODS.forEach((period) => assert.ok(Figures.tablePeriods(period.key).includes(period.key), period.key));
});

test('the chart\'s price axis: round values inside the range, with the decimals of their step', () => {
  const large = Figures.priceTicks(6343, 7818, 6);
  assert.deepStrictEqual([...large.ticks], [6500, 6750, 7000, 7250, 7500, 7750]);
  assert.strictEqual(large.decimals, 0);
  const small = Figures.priceTicks(1.04, 1.11, 3);
  assert.strictEqual(small.decimals, 3);
  assert.ok(small.ticks.every((tick) => tick >= 1.04 && tick <= 1.11));
  assert.strictEqual(Figures.priceTicks(5, 5, 4).ticks.length, 0);
});

test('the chart\'s days: days for a month, months for a year, else years, never too many', () => {
  const daily = (first, count) => Array.from({ length: count }, (unused, index) => ({ date: new Date(Date.parse(first) + index * 86400000).toISOString().substring(0, 10), value: 1 }));
  const labels = (points, count) => Figures.dateTicks(points, count).map((tick) => tick.label);
  assert.deepStrictEqual(labels(daily('2026-06-01', 30), 3), ['1 Jun', '11 Jun', '21 Jun']);
  assert.deepStrictEqual(labels(daily('2025-12-20', 365), 12), ['2026', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
  assert.deepStrictEqual(labels(daily('2025-12-20', 365), 4), ['2026', 'Apr', 'Jul', 'Oct']);
  assert.deepStrictEqual(labels(daily('2021-12-20', 1826), 5), ['2022', '2023', '2024', '2025', '2026']);
  assert.ok(labels(daily('2016-12-20', 3650), 3).length <= 3);
});
