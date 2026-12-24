// Exchange rates and metal prices from the Randata cache: js/market-rates.js
const { loadScripts, assertNear, test, assert } = require('./helpers');

// Randata quotes currencies in USD per unit and metals in USD per troy ounce.
const fxClass = {
  data: {
    'CHFUSD=X': [{ date: '2026-01-02', close: 1.25 }, { date: '2026-06-01', close: 1.20 }, { date: '2026-06-02', close: null }],
    'EURUSD=X': [{ date: '2026-01-02', close: 1.10 }, { date: '2026-06-01', close: 1.08 }],
    'JPYUSD=X': [{ date: '2026-01-02', close: 0.0064 }],
  },
};
const metalClass = {
  data: {
    // 100 and then 110 USD per gram
    'GC=F': [{ date: '2026-01-02', close: 3110.34768 }, { date: '2026-06-01', close: 3421.382448 }],
  },
};

const fakeRandata = { classes: { fx: fxClass, metal: metalClass }, async readClass(assetClass) { return this.classes[assetClass]; } };
const marketRates = loadScripts(['js/utils.js', 'js/market-rates.js'], [
  'createMarketRates', 'currencyRateTo', 'currenciesWithoutRate', 'metalSpotPerGram', 'metalAccountValue', 'loadMarketRates',
], { Randata: fakeRandata });
const rates = marketRates.createMarketRates(fxClass, metalClass);

test('CHF value of a currency on a date, through USD', () => {
  assertNear(rates.chfPerUnit('CHF', '2026-03-01'), 1, 'CHF is the base');
  assertNear(rates.chfPerUnit('EUR', '2026-03-01'), 1.10 / 1.25, 'latest close on or before the date');
  assertNear(rates.chfPerUnit('EUR', '2025-01-01'), 1.10 / 1.25, 'before every close: the earliest one');
  assertNear(rates.chfPerUnit('EUR', '2026-07-01'), 1.08 / 1.20, 'a bar without a close is skipped');
  assertNear(rates.chfPerUnit('USD', '2026-03-01'), 1 / 1.25, 'USD needs only the CHF pair');
  assert.strictEqual(rates.chfPerUnit('GBP', '2026-03-01'), null);
});

test('conversions go through CHF, whatever the main currency', () => {
  assertNear(marketRates.currencyRateTo(rates, 'EUR', 'CHF', '2026-03-01'), 0.88, 'EUR into CHF');
  assertNear(marketRates.currencyRateTo(rates, 'CHF', 'EUR', '2026-03-01'), 1 / 0.88, 'CHF into EUR');
  assertNear(marketRates.currencyRateTo(rates, 'EUR', 'JPY', '2026-03-01'), 1.10 / 0.0064, 'EUR into JPY');
  assertNear(marketRates.currencyRateTo(rates, 'EUR', 'EUR', '2026-03-01'), 1, 'same currency');
});

test('a currency without any rate counts 1:1 and is reported', () => {
  assertNear(marketRates.currencyRateTo(rates, 'GBP', 'CHF', '2026-03-01'), 1, 'missing rate');
  assertNear(marketRates.currencyRateTo(null, 'EUR', 'CHF', '2026-03-01'), 1, 'no market data at all');
  assert.deepStrictEqual(marketRates.currenciesWithoutRate(rates, ['GBP', 'EUR', 'CHF', 'USD', 'GBP', null]), ['GBP']);
  assert.deepStrictEqual(marketRates.currenciesWithoutRate(null, ['EUR', 'CHF']), ['EUR']);
});

test('metal prices per gram from the futures in USD per troy ounce', () => {
  assertNear(rates.metalChfPerGram('Gold', '2026-03-01'), 100 / 1.25, '100 USD a gram');
  assertNear(rates.metalChfPerGram('Gold', '2026-07-01'), 110 / 1.20, 'the latest close');
  assertNear(marketRates.metalSpotPerGram(rates, 'Gold', 'EUR', '2026-03-01'), 100 / 1.10, 'in the account currency');
  assert.strictEqual(marketRates.metalSpotPerGram(rates, 'Silver', 'CHF', '2026-03-01'), null);
  assert.strictEqual(marketRates.metalSpotPerGram(rates, 'Copper', 'CHF', '2026-03-01'), null);
});

test('a metal account is worth its grams at the market price, else at its last trade price', () => {
  assertNear(marketRates.metalAccountValue({ metalType: 'Gold', quantity: 10, currency: 'CHF' }, rates, '2026-03-01'), 800, '10 g at 80 CHF');
  assertNear(marketRates.metalAccountValue({ metalType: 'Silver', quantity: 10, pricePerGram: 2 }, rates, '2026-03-01'), 20, 'no silver price');
});

test('the rates are built again only when Randata replaced its cache', async () => {
  const first = await marketRates.loadMarketRates();
  assert.strictEqual(await marketRates.loadMarketRates(), first);
  fakeRandata.classes = { fx: { data: { 'EURUSD=X': [{ date: '2026-01-02', close: 2 }], 'CHFUSD=X': [{ date: '2026-01-02', close: 1 }] } }, metal: metalClass };
  const second = await marketRates.loadMarketRates();
  assert.notStrictEqual(second, first);
  assertNear(second.chfPerUnit('EUR', '2026-03-01'), 2, 'from the new cache');
});
