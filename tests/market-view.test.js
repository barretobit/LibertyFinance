// Wall Street: the page opens in the currency of where the viewer is.
const { loadScripts, test, assert } = require('./helpers');

const { marketDefaultCurrency } = loadScripts(
  ['js/pages-wallstreet.js', 'js/market-view.js'],
  ['marketDefaultCurrency'],
  { Pages: {} },
);

test('Switzerland and Liechtenstein open in CHF', () => {
  assert.strictEqual(marketDefaultCurrency('Europe/Zurich', ['en-US']), 'CHF');
  assert.strictEqual(marketDefaultCurrency('Europe/Vaduz', []), 'CHF');
});

test('the rest of Europe opens in EUR', () => {
  ['Europe/Paris', 'Europe/Berlin', 'Europe/Lisbon', 'Europe/Helsinki', 'Europe/Warsaw', 'Atlantic/Canary', 'Atlantic/Azores'].forEach((zone) => {
    assert.strictEqual(marketDefaultCurrency(zone, ['en-US']), 'EUR', zone);
  });
});

test('the Americas open in USD, except Canada', () => {
  ['America/New_York', 'America/Los_Angeles', 'America/Sao_Paulo', 'America/Mexico_City', 'US/Eastern'].forEach((zone) => {
    assert.strictEqual(marketDefaultCurrency(zone, ['de-CH']), 'USD', zone);
  });
  assert.strictEqual(marketDefaultCurrency('America/Toronto', []), 'CAD');
  assert.strictEqual(marketDefaultCurrency('America/Vancouver', []), 'CAD');
});

test('places whose own currency the selector offers get it', () => {
  assert.strictEqual(marketDefaultCurrency('Europe/London', []), 'GBP');
  assert.strictEqual(marketDefaultCurrency('Europe/Stockholm', []), 'SEK');
  assert.strictEqual(marketDefaultCurrency('Asia/Tokyo', []), 'JPY');
  assert.strictEqual(marketDefaultCurrency('Australia/Sydney', []), 'AUD');
  assert.strictEqual(marketDefaultCurrency('Pacific/Auckland', []), 'NZD');
  assert.strictEqual(marketDefaultCurrency('Asia/Hong_Kong', []), 'HKD');
  assert.strictEqual(marketDefaultCurrency('Europe/Oslo', []), 'NOK');
  assert.strictEqual(marketDefaultCurrency('Europe/Copenhagen', []), 'DKK');
  assert.strictEqual(marketDefaultCurrency('Asia/Singapore', ['de-CH']), 'SGD');
  assert.strictEqual(marketDefaultCurrency('Asia/Taipei', []), 'TWD');
  assert.strictEqual(marketDefaultCurrency('Asia/Kolkata', []), 'INR');
});

test('a known place elsewhere opens in USD, whatever the browser language', () => {
  assert.strictEqual(marketDefaultCurrency('Asia/Dubai', ['de-CH']), 'USD');
  assert.strictEqual(marketDefaultCurrency('Africa/Lagos', ['fr-FR']), 'USD');
});

test('a time zone without a place falls back to the browser language region', () => {
  assert.strictEqual(marketDefaultCurrency('UTC', ['de-CH', 'en-US']), 'CHF');
  assert.strictEqual(marketDefaultCurrency('Etc/GMT', ['pt-PT']), 'EUR');
  assert.strictEqual(marketDefaultCurrency('', ['en-US']), 'USD');
  assert.strictEqual(marketDefaultCurrency('UTC', ['en', 'fr-FR']), 'EUR');
  assert.strictEqual(marketDefaultCurrency(undefined, undefined), 'USD');
});
