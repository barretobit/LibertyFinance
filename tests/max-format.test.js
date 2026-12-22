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
  assert.strictEqual(MaxFormat.signedPoints(2.46), '+2.5 PTS');
  assert.strictEqual(MaxFormat.signedPoints(-5), '-5 PTS');
  assert.strictEqual(MaxFormat.signedPoints(-0.04), '0 PTS', 'rounds to zero: no sign');
  assert.strictEqual(MaxFormat.dayLabel('2026-12-25', '2026-12-18'), '25 Dec');
  assert.strictEqual(MaxFormat.dayLabel('2025-12-25', '2026-12-18'), '25 Dec 2025');
  assert.strictEqual(MaxFormat.rangeLabel('2026-01-01', '2026-12-18'), '1 Jan – 18 Dec 2026');
  assert.strictEqual(MaxFormat.rangeLabel('2025-10-01', '2026-01-18'), '1 Oct 2025 – 18 Jan 2026');
  assert.strictEqual(MaxFormat.shortDate('2026-09-05'), '5 Sep', 'three letters, not "Sept"');
  assert.strictEqual(MaxFormat.monthName(1), 'JANUARY');
  assert.strictEqual(MaxFormat.monthName(12), 'DECEMBER');
  assert.match(MaxFormat.localToday(), /^\d{4}-\d{2}-\d{2}$/);
});
