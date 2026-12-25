// The field that picks a stock or fund: js/asset-picker.js (MaxAssetPicker).
const { loadScripts, test, assert } = require('./helpers');

const { MaxAssetPicker } = loadScripts(['js/asset-picker.js'], ['MaxAssetPicker'], {});

const ASSETS = [
  { symbol: 'AAPL', name: 'Apple' },
  { symbol: 'NESN.SW', name: 'Nestlé' },
  { symbol: 'VOO', name: 'Vanguard S&P 500 ETF' },
  { symbol: 'V', name: 'Visa' },
  { symbol: 'VT', name: 'Vanguard Total World Stock ETF' },
  { symbol: 'APP', name: 'AppLovin' },
];
const found = (text) => MaxAssetPicker.search(ASSETS, text).map((asset) => asset.symbol).join(' ');

test('asset picker: nothing typed shows all, in the order given', () => {
  assert.strictEqual(found('  '), 'AAPL NESN.SW VOO V VT APP');
});

test('asset picker: the symbol typed comes first, then what starts with it', () => {
  assert.strictEqual(found('v'), 'V VOO VT APP', 'AppLovin has its v inside: last');
  assert.strictEqual(found('app'), 'APP AAPL');
  assert.strictEqual(found('nesn'), 'NESN.SW');
});

test('asset picker: words of a name are found in any order', () => {
  assert.strictEqual(found('world vanguard'), 'VT');
  assert.strictEqual(found('s&p 500'), 'VOO');
  assert.strictEqual(found('zzz'), '');
});
