// Wall Street price conversion: London shares are quoted in pence (GBp), indexes in points.
const { loadScripts, assertNear, test, assert } = require('./helpers');

const fs = require('fs');
const path = require('path');

const {
  wallStreetStockRegion, wallStreetStockCurrency, wallStreetRateMap, wallStreetCurrencyScale, wallStreetUsdPerUnit,
  _WALL_STREET_FLAG_FILES, _WALL_STREET_CURRENCIES,
} = loadScripts(
  ['js/pages-wallstreet.js'],
  [
    'wallStreetStockRegion', 'wallStreetStockCurrency', 'wallStreetRateMap', 'wallStreetCurrencyScale', 'wallStreetUsdPerUnit',
    '_WALL_STREET_FLAG_FILES', '_WALL_STREET_CURRENCIES',
  ],
  { Pages: {} },
);

test('every listing venue in the Randata catalogue has its region and trading currency', () => {
  const expected = {
    'NESN.SW': ['CH', 'CHF'], 'SAP.DE': ['DE', 'EUR'], 'MC.PA': ['FR', 'EUR'], 'RACE.MI': ['IT', 'EUR'],
    'SAN.MC': ['ES', 'EUR'], 'INGA.AS': ['NL', 'EUR'], 'ABI.BR': ['BE', 'EUR'], 'NOVO-B.CO': ['DK', 'DKK'],
    'INVE-B.ST': ['SE', 'SEK'], 'EQNR.OL': ['NO', 'NOK'], 'HSBA.L': ['GB', 'GBp'],
    'RY.TO': ['CA', 'CAD'], 'BHP.AX': ['AU', 'AUD'], '7203.T': ['JP', 'JPY'], '005930.KS': ['KR', 'KRW'],
    '0700.HK': ['HK', 'HKD'], '600519.SS': ['CN', 'CNY'], '300750.SZ': ['CN', 'CNY'], '2454.TW': ['TW', 'TWD'],
    'TCS.NS': ['IN', 'INR'], 'D05.SI': ['SG', 'SGD'], '2222.SR': ['SA', 'SAR'],
    'NVDA': ['US', 'USD'], 'TSM': ['US', 'USD'], 'MELI': ['US', 'USD'],
  };
  Object.keys(expected).forEach((symbol) => {
    assert.strictEqual(wallStreetStockRegion(symbol), expected[symbol][0], symbol + ' region');
    assert.strictEqual(wallStreetStockCurrency(symbol), expected[symbol][1], symbol + ' currency');
  });
});

test('every listing region has a flag file', () => {
  ['CH', 'DE', 'FR', 'IT', 'ES', 'NL', 'BE', 'DK', 'SE', 'NO', 'GB', 'CA', 'AU', 'JP', 'KR', 'HK', 'CN', 'TW', 'IN', 'SG', 'SA', 'US'].forEach((region) => {
    const flagFile = _WALL_STREET_FLAG_FILES[region];
    assert.ok(flagFile, region + ' has no flag');
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'flags', flagFile + '.svg')), 'flags/' + flagFile + '.svg is missing');
  });
});

test('the display currencies include every currency with a Randata FX pair', () => {
  ['NOK', 'DKK', 'SGD', 'TWD', 'INR'].forEach((code) => assert.ok(_WALL_STREET_CURRENCIES.indexOf(code) !== -1, code));
});

const fxAssets = [{ symbol: 'GBPUSD=X', class: 'fx' }, { symbol: 'CHFUSD=X', class: 'fx' }];
const fxData = { 'GBPUSD=X': [{ date: '2026-11-20', close: 1.3 }], 'CHFUSD=X': [{ date: '2026-11-20', close: 1.25 }] };
const usdPerUnit = wallStreetRateMap(fxData, fxAssets);

test('London shares are quoted in pence, other listings keep their currency', () => {
  assert.strictEqual(wallStreetStockCurrency('HSBA.L'), 'GBp');
  assert.strictEqual(wallStreetStockCurrency('NESN.SW'), 'CHF');
  assert.strictEqual(wallStreetStockCurrency('AAPL'), 'USD');
});

test('a pence quote converts to a hundredth of the pound price', () => {
  // HSBA.L closes around 1280 pence: GBP 12.80, not GBP 1280.
  assertNear(1280 * wallStreetCurrencyScale(usdPerUnit, 'GBp', 'GBP'), 12.8, 'GBP');
  assertNear(1280 * wallStreetCurrencyScale(usdPerUnit, 'GBp', 'USD'), 12.8 * 1.3, 'USD');
  assertNear(1280 * wallStreetCurrencyScale(usdPerUnit, 'GBp', 'CHF'), 12.8 * 1.3 / 1.25, 'CHF');
});

test('pounds and other currencies convert as before', () => {
  assertNear(wallStreetCurrencyScale(usdPerUnit, 'GBP', 'USD'), 1.3, 'GBP to USD');
  assertNear(wallStreetCurrencyScale(usdPerUnit, 'CHF', 'GBP'), 1.25 / 1.3, 'CHF to GBP');
  assert.strictEqual(wallStreetCurrencyScale(usdPerUnit, 'KRW', 'USD'), null);
});

test('pence have no rate without a pound rate', () => {
  assert.strictEqual(wallStreetCurrencyScale({ USD: 1 }, 'GBp', 'USD'), null);
  assert.strictEqual(wallStreetUsdPerUnit(() => null, 'GBp'), null);
});
