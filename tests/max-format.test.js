// Max formatting: max/js/format.js
const { loadScripts, test, assert } = require('./helpers');

const { MaxFormat } = loadScripts(['max/js/format.js'], ['MaxFormat'], {});

test('money: the currency symbol, cents unless asked not to, never "-0"', () => {
  // Intl puts a no-break space between a currency code and the number.
  assert.strictEqual(MaxFormat.money(1234.5, 'CHF'), 'CHF\u00a01,234.50');
  assert.strictEqual(MaxFormat.money(1234.5, 'EUR', { cents: false }), '€1,235');
  assert.strictEqual(MaxFormat.money(-0.001, 'CHF'), 'CHF\u00a00.00');
  assert.strictEqual(MaxFormat.signedMoney(3000, 'CHF', { cents: false }), '+CHF\u00a03,000');
  assert.strictEqual(MaxFormat.signedMoney(0.2, 'CHF', { cents: false }), 'CHF\u00a00', 'rounds to zero: no sign');
  assert.strictEqual(MaxFormat.signedMoney(-50, 'CHF', { cents: false }), '-CHF\u00a050');
});

test('percent and dates', () => {
  assert.strictEqual(MaxFormat.signedPercent(12.345), '+12.3%');
  assert.strictEqual(MaxFormat.signedPercent(-0.04), '0%', 'rounds to zero: no "-0%"');
  assert.strictEqual(MaxFormat.signedPoints(2.46), '+2.5 pts');
  assert.strictEqual(MaxFormat.signedPoints(-5), '-5 pts');
  assert.strictEqual(MaxFormat.signedPoints(-0.04), '0 pts', 'rounds to zero: no sign');
  assert.strictEqual(MaxFormat.dayLabel('2026-12-25', '2026-12-18'), '25 Dec');
  assert.strictEqual(MaxFormat.dayLabel('2025-12-25', '2026-12-18'), '25 Dec 2025');
  assert.strictEqual(MaxFormat.rangeLabel('2026-01-01', '2026-12-18'), '1 Jan – 18 Dec 2026');
  assert.strictEqual(MaxFormat.rangeLabel('2025-10-01', '2026-01-18'), '1 Oct 2025 – 18 Jan 2026');
  assert.strictEqual(MaxFormat.shortDate('2026-09-05'), '5 Sep', 'three letters, not "Sept"');
  assert.strictEqual(MaxFormat.monthName(1), 'January');
  assert.strictEqual(MaxFormat.monthName(12), 'December');
  assert.match(MaxFormat.localToday(), /^\d{4}-\d{2}-\d{2}$/);
});

// ----- As the preferences ask for it -----

function formatWith(preferences) {
  const numbers = [{ id: 'comma' }, { id: 'apostrophe', group: '’', decimal: '.' }, { id: 'point', group: '.', decimal: ',' }];
  const MaxPreferences = { CHOICES: { numbers }, current: () => ({ numbers: 'comma', cents: 'lists', ...preferences }) };
  return loadScripts(['max/js/format.js'], ['MaxFormat'], { MaxPreferences }).MaxFormat;
}

test('numbers are written with the signs picked', () => {
  const swiss = formatWith({ numbers: 'apostrophe' });
  assert.strictEqual(swiss.money(1234567.5, 'CHF'), 'CHF\u00a01’234’567.50');
  const german = formatWith({ numbers: 'point' });
  assert.strictEqual(german.signedMoney(-1234.5, 'EUR'), '-€1.234,50');
  assert.strictEqual(german.signedPercent(2.46), '+2,5%');
  assert.strictEqual(german.number(12.5), '12,5');
});

test('without cents, an amount below half a unit is zero', () => {
  const rounded = formatWith({ cents: 'never' });
  assert.strictEqual(rounded.money(1234.5, 'CHF'), 'CHF\u00a01,235');
  assert.strictEqual(rounded.signedMoney(0.4, 'CHF'), 'CHF\u00a00');
  assert.strictEqual(rounded.smallestShown(true), 0.5);
});
