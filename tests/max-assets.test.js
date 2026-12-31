// The rules of an account's assets in Max: js/assets.js (MaxAssets).
const { loadScripts, assertNear, test, assert } = require('./helpers');

const { MaxAssets } = loadScripts(['js/valuation.js', 'js/assets.js'], ['MaxAssets'], {});

const TODAY = '2026-12-22';
const homes = { id: 1, type: 'Real Estate', currency: 'CHF' };
const things = { id: 2, type: 'Tangible Asset', currency: 'CHF' };
const flat = {
  id: 10, accountId: 1, name: 'Flat', currency: 'CHF', purchaseDate: '2020-01-01', purchaseValue: 800000, mortgageAtPurchase: 600000,
  depreciationPercent: 0, ownershipPercent: 50, saleDate: null, saleValue: null,
};
const history = [
  { id: 1, assetId: 10, kind: 'value', date: '2024-01-01', amount: 900000 },
  { id: 2, assetId: 10, kind: 'mortgage', date: '2025-01-01', amount: 500000 },
  { id: 3, assetId: 10, kind: 'value', date: '2022-01-01', amount: 850000 },
];

// Through JSON: the scripts run in their own context, with their own Object.
const plain = (value) => JSON.parse(JSON.stringify(value));

function build(account, details, options = {}) {
  const input = { name: 'Car', currency: 'CHF', purchaseDate: '2026-01-10', purchaseValue: 25000, buyingCosts: null, yearlyChange: 'same', yearlyPercent: null, ownership: 100, ...details };
  return plain(MaxAssets.build(account, input, { today: TODAY, ...options }));
}

function buildEntry(asset, kind, input, options = {}) {
  return plain(MaxAssets.buildEntry(asset, kind, input, { today: TODAY, ...options }));
}

const errorsOf = (result) => Object.keys(result.fieldErrors || {});

test('assets: a new one is made as the API stores it, unsold', () => {
  assert.deepStrictEqual(build(things, {}).asset, {
    accountId: 2, name: 'Car', currency: 'CHF', purchaseDate: '2026-01-10', purchaseValue: 25000, mortgageAtPurchase: null, buyingCosts: 0,
    depreciationPercent: 0, ownershipPercent: 100, saleDate: null, saleValue: null,
  });
  assert.strictEqual(build(homes, { buyingCosts: 5000 }).asset.buyingCosts, 5000);
  assert.strictEqual(build(homes, {}, { existing: flat }).asset.mortgageAtPurchase, 600000, 'the mortgage from before the loans stays as it is');
});

test('assets: a loss a year is stored positive, a gain negative, and read back the same', () => {
  assert.strictEqual(build(things, { yearlyChange: 'loses', yearlyPercent: 20 }).asset.depreciationPercent, 20);
  assert.strictEqual(build(things, { yearlyChange: 'gains', yearlyPercent: 2 }).asset.depreciationPercent, -2);
  assert.strictEqual(build(things, { yearlyChange: 'same', yearlyPercent: 20 }).asset.depreciationPercent, 0, 'a percent left over does not count');
  assert.deepStrictEqual(plain(MaxAssets.yearlyChange(20)), { choice: 'loses', percent: 20 });
  assert.deepStrictEqual(plain(MaxAssets.yearlyChange(-2)), { choice: 'gains', percent: 2 });
  assert.deepStrictEqual(plain(MaxAssets.yearlyChange(0)), { choice: 'same', percent: 0 });
});

test('assets: missing and wrong fields each get a message', () => {
  assert.deepStrictEqual(errorsOf(build(things, { name: '', purchaseValue: null, purchaseDate: '', ownership: null })), ['name', 'purchasevalue', 'purchasedate', 'ownership']);
  assert.deepStrictEqual(errorsOf(build(things, { purchaseValue: 0, purchaseDate: '2026-12-23', ownership: 101 })), ['purchasevalue', 'purchasedate', 'ownership']);
  assert.deepStrictEqual(errorsOf(build(homes, { buyingCosts: NaN, yearlyChange: 'loses' })), ['buyingcosts', 'yearlypercent']);
  assert.deepStrictEqual(errorsOf(build(things, { yearlyChange: 'loses', yearlyPercent: 101 })), ['yearlypercent']);
});

test('assets: a change keeps the sale, and the purchase stays before the sale and the history', () => {
  const sold = { ...flat, saleDate: '2026-06-01', saleValue: 950000 };
  const same = { purchaseDate: flat.purchaseDate };
  const changed = build(homes, same, { existing: sold }).asset;
  assert.strictEqual(changed.saleDate, '2026-06-01');
  assert.strictEqual(changed.saleValue, 950000);
  assert.deepStrictEqual(errorsOf(build(homes, { purchaseDate: '2026-07-01' }, { existing: sold })), ['purchasedate']);
  assert.deepStrictEqual(errorsOf(build(homes, { purchaseDate: '2023-01-01' }, { existing: flat, entries: history })), ['purchasedate']);
  assert.deepStrictEqual(errorsOf(build(homes, { purchaseDate: '2021-01-01' }, { existing: flat, entries: history })), []);
});

test('assets: worth takes the latest value and mortgage, and the share owned', () => {
  assert.deepStrictEqual(plain(MaxAssets.worth(flat, history, TODAY)), { fullValue: 900000, mortgage: 500000, ownedValue: 200000 });
  assert.deepStrictEqual(plain(MaxAssets.worth(flat, history, '2020-06-01')), { fullValue: 800000, mortgage: 600000, ownedValue: 100000 });
  const car = { ...flat, purchaseDate: '2025-12-22', purchaseValue: 25000, mortgageAtPurchase: null, depreciationPercent: 20, ownershipPercent: 100 };
  // 20% of the price in 365 days, of a year of 365.25
  assertNear(MaxAssets.worth(car, [], TODAY).fullValue, 25000 * (1 - (0.2 * 365) / 365.25), 'a year of loss');
});

test('assets: a sold one is worth nothing from the sale on', () => {
  const sold = { ...flat, saleDate: '2026-06-01', saleValue: 950000 };
  assert.strictEqual(MaxAssets.worth(sold, history, '2026-06-01').ownedValue, 0);
  assert.strictEqual(MaxAssets.worth(sold, history, '2026-05-31').ownedValue, 200000);
});

test('assets: owned ones first, then the sold, each the latest first', () => {
  const make = (id, purchaseDate, saleDate = null) => ({ id, accountId: 1, purchaseDate, saleDate });
  const assets = [make(1, '2020-01-01', '2024-01-01'), make(2, '2021-01-01'), make(3, '2019-01-01', '2025-01-01'), make(4, '2023-01-01'), { ...make(5, '2026-01-01'), accountId: 9 }];
  assert.deepStrictEqual(Array.from(MaxAssets.ofAccount(assets, 1, TODAY), (asset) => asset.id), [4, 2, 3, 1]);
  assert.deepStrictEqual(Array.from(MaxAssets.entriesOf(history, 10), (entry) => entry.id), [2, 1, 3]);
});

test('assets: mortgages show for real estate, or where there is one already', () => {
  assert.strictEqual(MaxAssets.takesMortgage(homes, null), true);
  assert.strictEqual(MaxAssets.takesMortgage(things, null), false);
  assert.strictEqual(MaxAssets.takesMortgage(things, flat), true);
});

test('assets: a value or mortgage lies between purchase and sale, one of a kind a day', () => {
  const options = { entries: history };
  const sold = { ...flat, saleDate: '2026-06-01', saleValue: 950000 };
  assert.deepStrictEqual(buildEntry(flat, 'value', { date: '2026-12-01', amount: 0 }, options), { date: '2026-12-01', amount: 0 });
  assert.deepStrictEqual(errorsOf(buildEntry(flat, 'value', { date: '', amount: null }, options)), ['amount', 'date']);
  assert.deepStrictEqual(errorsOf(buildEntry(flat, 'value', { date: '2026-12-23', amount: NaN }, options)), ['amount', 'date']);
  assert.deepStrictEqual(errorsOf(buildEntry(flat, 'value', { date: '2019-12-31', amount: 1 }, options)), ['date']);
  assert.deepStrictEqual(errorsOf(buildEntry(sold, 'value', { date: '2026-06-01', amount: 1 }, options)), ['date']);
  assert.deepStrictEqual(errorsOf(buildEntry(flat, 'value', { date: '2024-01-01', amount: 1 }, options)), ['date'], 'already one that day');
  assert.deepStrictEqual(errorsOf(buildEntry(flat, 'mortgage', { date: '2024-01-01', amount: 1 }, options)), [], 'another kind');
  assert.deepStrictEqual(errorsOf(buildEntry(flat, 'value', { date: '2024-01-01', amount: 1 }, { ...options, existing: history[0] })), [], 'itself');
  assert.deepStrictEqual(errorsOf(buildEntry(flat, 'value', { date: '2022-01-01', amount: 1 }, { ...options, existing: history[0] })), ['date'], 'moved onto another');
});

test('assets: a sale is not before the purchase nor after today', () => {
  assert.deepStrictEqual(errorsOf(buildEntry(flat, 'sale', { date: '2019-01-01', amount: 1 })), ['date']);
  assert.deepStrictEqual(errorsOf(buildEntry(flat, 'sale', { date: '2026-12-23', amount: 1 })), ['date']);
  assert.deepStrictEqual(buildEntry(flat, 'sale', { date: TODAY, amount: 950000 }), { date: TODAY, amount: 950000 });
});

const saron = { id: 1, assetId: 10, name: 'SARON', goesDown: false, ratePercent: null, monthlyPayment: null };
const fixed = { id: 2, assetId: 10, name: 'Fixed', goesDown: true, ratePercent: 1.2, monthlyPayment: 1000 };
const balance = (id, loanId, date, amount) => ({ id, assetId: 10, kind: 'mortgage', loanId, date, amount });
const loanHistory = [balance(1, 1, '2020-01-01', 400000), balance(2, 2, '2020-01-01', 200000), { id: 3, assetId: 10, kind: 'value', date: '2024-01-01', amount: 900000 }, balance(4, 2, '2026-12-01', 120000)];

function buildLoan(input, options = {}) {
  return plain(MaxAssets.buildLoan(flat, { name: 'Fixed', amount: 200000, date: '2020-01-01', goesDown: false, ratePercent: null, monthlyPayment: null, ...input }, { today: TODAY, ...options }));
}

test('assets: a home owes all its loans together, and the mortgage from before them no more', () => {
  assert.deepStrictEqual(plain(MaxAssets.worth(flat, loanHistory, TODAY, [saron, fixed])), { fullValue: 900000, mortgage: 520000, ownedValue: 190000 });
  assert.deepStrictEqual(Array.from(MaxAssets.loansOf([fixed, { ...fixed, id: 3, assetId: 11 }, saron], 10), (loan) => loan.id), [1, 2]);
});

test('assets: the gain counts the buying costs, and loan to value needs a mortgage', () => {
  assert.deepStrictEqual(plain(MaxAssets.gain({ ...flat, buyingCosts: 40000 }, 924000)), { amount: 84000, percent: 10 });
  assert.deepStrictEqual(plain(MaxAssets.gain({ ...flat, buyingCosts: null }, 600000)), { amount: -200000, percent: -25 });
  assert.strictEqual(MaxAssets.loanToValue({ fullValue: 800000, mortgage: 600000 }), 75);
  assert.strictEqual(MaxAssets.loanToValue({ fullValue: 800000, mortgage: 0 }), null);
  assert.strictEqual(MaxAssets.loanToValue({ fullValue: 0, mortgage: 600000 }), null);
});

test('assets: a new mortgage comes with its first balance; a changed one keeps its own', () => {
  assert.deepStrictEqual(buildLoan({ ratePercent: 3, monthlyPayment: 5 }), {
    loan: { assetId: 10, name: 'Fixed', goesDown: false, ratePercent: null, monthlyPayment: null },
    balance: { date: '2020-01-01', amount: 200000 },
  });
  const changed = buildLoan({ amount: null, date: '', goesDown: true, ratePercent: 0, monthlyPayment: 500 }, { existing: fixed, owed: 120000 });
  assert.deepStrictEqual(changed, { loan: { assetId: 10, name: 'Fixed', goesDown: true, ratePercent: 0, monthlyPayment: 500 }, balance: null });
  assert.deepStrictEqual(errorsOf(buildLoan({ name: '', amount: 0, date: '2019-12-31' })), ['name', 'amount', 'date']);
  assert.deepStrictEqual(errorsOf(buildLoan({ date: '2026-12-23' })), ['date']);
});

test('assets: a debt goes down only with a rate and a payment above the interest', () => {
  assert.deepStrictEqual(errorsOf(buildLoan({ goesDown: true })), ['rate', 'payment']);
  assert.deepStrictEqual(errorsOf(buildLoan({ goesDown: true, ratePercent: 101, monthlyPayment: NaN })), ['rate', 'payment']);
  // 1.2% of 200000 is 200 a month.
  assert.deepStrictEqual(errorsOf(buildLoan({ goesDown: true, ratePercent: 1.2, monthlyPayment: 200 })), ['payment']);
  assert.deepStrictEqual(errorsOf(buildLoan({ goesDown: true, ratePercent: 1.2, monthlyPayment: 201 })), []);
  assert.deepStrictEqual(errorsOf(buildLoan({ goesDown: true, ratePercent: 1.2, monthlyPayment: 130 }, { existing: fixed, owed: 120000 })), [], 'of what is owed now');
});

test('assets: one balance a day for each mortgage', () => {
  const options = { entries: loanHistory };
  assert.deepStrictEqual(errorsOf(buildEntry(flat, 'mortgage', { date: '2026-12-01', amount: 1, loanId: 2 }, options)), ['date']);
  assert.deepStrictEqual(errorsOf(buildEntry(flat, 'mortgage', { date: '2026-12-01', amount: 1, loanId: 1 }, options)), []);
  assert.deepStrictEqual(errorsOf(buildEntry(flat, 'mortgage', { date: '2026-12-01', amount: 1, loanId: 2 }, { ...options, existing: loanHistory[3] })), [], 'itself');
  assert.deepStrictEqual(errorsOf(buildEntry(flat, 'mortgage', { date: '2020-01-01', amount: 1, loanId: 2 }, { ...options, existing: loanHistory[3] })), ['date'], 'moved onto another');
});

test('assets: the mortgages a home was bought with move with its purchase, later entries stay', () => {
  assert.deepStrictEqual(Array.from(MaxAssets.balancesAtPurchase(flat, loanHistory), (entry) => entry.id), [1, 2]);
  const move = (purchaseDate) => errorsOf(build(homes, { purchaseDate }, { existing: flat, entries: loanHistory }));
  assert.deepStrictEqual(move('2019-06-01'), []);
  assert.deepStrictEqual(move('2023-12-31'), []);
  assert.deepStrictEqual(move('2024-01-02'), ['purchasedate'], 'after the first value');
  const onlyLoans = loanHistory.filter((entry) => entry.kind === 'mortgage');
  assert.deepStrictEqual(errorsOf(build(homes, { purchaseDate: '2026-12-01' }, { existing: flat, entries: onlyLoans })), ['purchasedate'], 'onto another balance of the same mortgage');
});
