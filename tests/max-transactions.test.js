// The rules of an account's transactions in Max: js/transactions.js (MaxTransactions).
const { loadScripts, test, assert } = require('./helpers');

const { MaxTransactions } = loadScripts(['js/format.js', 'js/valuation.js', 'js/transactions.js'], ['MaxTransactions'], {});

const TODAY = '2026-12-22';
const cash = { id: 1, type: 'Cash Account', currency: 'CHF', openingDate: '2026-01-01', openingValue: 1000 };
const broker = { id: 2, type: 'Investment Account', currency: 'USD', openingDate: '2026-01-01', openingValue: 0 };
const gold = { id: 3, type: 'Precious Metal', currency: 'CHF', metalType: 'Gold', openingDate: '2026-01-01', openingValue: 800, openingQuantity: 10 };
const shares = { id: 5, type: 'Investment Account', currency: 'USD', automaticValues: true, openingDate: '2026-01-01', openingValue: 0 };
const flat = { id: 4, type: 'Real Estate', currency: 'CHF', openingDate: '2026-01-01', openingValue: 0 };

// The form's fields: empty ones are null.
function fields(details) {
  return { type: 'deposit', date: '2026-12-01', amount: null, symbol: '', quantity: null, unitPrice: null, fee: null, notes: '', ...details };
}

function build(account, details, options = {}) {
  // Through JSON: the scripts run in their own context, with their own Object.
  return JSON.parse(JSON.stringify(MaxTransactions.build(account, fields(details), { today: TODAY, ...options })));
}

function typesFor(account, existing, transactions = []) {
  return [...MaxTransactions.typesFor(account, transactions, existing)];
}

test('transactions: the types that fit each account', () => {
  assert.deepStrictEqual(typesFor(cash), ['deposit', 'withdrawal', 'valuation']);
  assert.deepStrictEqual(typesFor(broker), ['deposit', 'withdrawal', 'valuation'], 'updated by hand: what is bought would look worth nothing');
  assert.deepStrictEqual(typesFor(broker, null, [{ accountId: 2, type: 'buy' }]), ['deposit', 'withdrawal', 'valuation', 'buy', 'sell'], 'one with trades goes on with them');
  assert.deepStrictEqual(typesFor(broker, null, [{ accountId: 9, type: 'buy' }]), ['deposit', 'withdrawal', 'valuation'], 'the trades of another account');
  assert.deepStrictEqual(typesFor(gold), ['buy', 'sell']);
  assert.deepStrictEqual(typesFor(shares), ['buy', 'sell'], 'the market says what its shares are worth');
  assert.deepStrictEqual(typesFor(shares, { type: 'valuation' }), ['buy', 'sell', 'valuation'], 'one typed before stays as it is');
  assert.deepStrictEqual(typesFor(flat), []);
  assert.deepStrictEqual(typesFor(gold, { type: 'valuation' }), ['buy', 'sell', 'valuation'], 'one being changed keeps its type');
});

test('transactions: the sign of the amount follows the type', () => {
  assert.strictEqual(build(cash, { type: 'deposit', amount: 50 }).transaction.amount, 50);
  assert.strictEqual(build(cash, { type: 'withdrawal', amount: 50 }).transaction.amount, -50);
  assert.strictEqual(build(cash, { type: 'valuation', amount: 0 }).transaction.amount, 0);
  assert.strictEqual(build(cash, { type: 'valuation', amount: -20 }).transaction.amount, -20, 'an overdrawn account');
});

test('transactions: a trade amount includes the fee', () => {
  const buy = build(broker, { type: 'buy', symbol: ' aapl ', quantity: 4, unitPrice: 250, fee: 5 }).transaction;
  assert.deepStrictEqual(buy, { accountId: 2, type: 'buy', date: '2026-12-01', amount: 1005, symbol: 'AAPL', quantity: 4, unitPrice: 250, fee: 5, notes: '' });
  assert.strictEqual(build(broker, { type: 'sell', symbol: 'AAPL', quantity: 4, unitPrice: 250, fee: 5 }).transaction.amount, -995);
  assert.strictEqual(build(gold, { type: 'buy', quantity: 2, unitPrice: 80, symbol: 'left over' }).transaction.symbol, null, 'metal has no symbol');
});

test('transactions: changing the notes of a trade keeps its stored amount, changing its price does not', () => {
  const existing = { id: 9, accountId: 2, type: 'buy', date: '2026-12-01', amount: 1005.03, symbol: 'AAPL', quantity: 4, unitPrice: 250, fee: 5, notes: '' };
  const same = { type: 'buy', symbol: 'AAPL', quantity: 4, unitPrice: 250, fee: 5 };
  assert.strictEqual(build(broker, { ...same, notes: 'First' }, { existing }).transaction.amount, 1005.03);
  assert.strictEqual(build(broker, { ...same, unitPrice: 251 }, { existing }).transaction.amount, 1009);
});

test('transactions: missing and wrong fields each get a message', () => {
  const errorsOf = (account, details, options) => Object.keys(build(account, details, options).fieldErrors || {});
  assert.deepStrictEqual(errorsOf(cash, { date: '', amount: null }), ['date', 'amount']);
  assert.deepStrictEqual(errorsOf(cash, { amount: 0 }), ['amount']);
  // NaN: not a number
  assert.deepStrictEqual(errorsOf(cash, { type: 'valuation', amount: NaN }), ['amount']);
  assert.deepStrictEqual(errorsOf(broker, { type: 'buy' }), ['symbol', 'quantity', 'unitprice']);
  assert.deepStrictEqual(errorsOf(broker, { type: 'buy', symbol: 'AAPL', quantity: 1, unitPrice: 10, fee: NaN }), ['fee']);
  assert.deepStrictEqual(errorsOf(broker, { type: 'sell', symbol: 'AAPL', quantity: 1, unitPrice: 10, fee: 11 }), ['fee']);
});

test('transactions: no date after today, nor before what the opening value covers', () => {
  assert.ok(build(cash, { amount: 5, date: '2026-12-23' }).fieldErrors.date);
  assert.ok(build(cash, { amount: 5, date: '2025-12-31' }).fieldErrors.date);
  assert.ok(build(cash, { amount: 5, date: '2026-01-01' }).transaction);
  assert.ok(build(broker, { amount: 5, date: '2020-05-01' }).transaction, 'no opening value: older history can be added');
  const existing = { id: 9, accountId: 1, type: 'deposit', date: '2025-12-31', amount: 5 };
  assert.ok(build(cash, { amount: 6, date: '2025-12-31' }, { existing }).transaction, 'a stored date can stay');
});

test('transactions: an account that follows its shares cannot sell more than it holds that day', () => {
  const transactions = [
    { id: 1, accountId: 5, type: 'buy', date: '2026-03-01', symbol: 'AAPL', quantity: 10, amount: 2000 },
    { id: 2, accountId: 5, type: 'buy', date: '2026-06-01', symbol: 'AAPL', quantity: 5, amount: 1000 },
  ];
  const sell = (details) => build(shares, { type: 'sell', symbol: 'aapl', quantity: 12, unitPrice: 250, total: 2990, ...details }, { transactions });
  assert.strictEqual(sell({ date: '2026-07-01' }).transaction.quantity, 12);
  assert.strictEqual(sell({ date: '2026-04-01' }).fieldErrors.quantity, 'The account held 10 of AAPL that day.');
  assert.strictEqual(sell({ date: '2026-07-01', symbol: 'MSFT' }).fieldErrors.quantity, 'The account held 0 of MSFT that day.');
  assert.ok(build(broker, { type: 'sell', symbol: 'AAPL', quantity: 12, unitPrice: 250 }).transaction, 'one updated by hand may not have every buy');
});

test('transactions: metal sold cannot be more than the grams held that day', () => {
  const transactions = [
    { id: 5, accountId: 3, type: 'buy', date: '2026-06-01', quantity: 5, unitPrice: 80 },
    { id: 6, accountId: 3, type: 'sell', date: '2026-07-01', quantity: 3, unitPrice: 90 },
  ];
  const sell = (quantity, date, existing) => build(gold, { type: 'sell', quantity, unitPrice: 90, date }, { transactions, existing });
  assert.ok(sell(12, '2026-12-01').transaction);
  assert.match(sell(12.1, '2026-12-01').fieldErrors.quantity, /12 g/);
  assert.match(sell(11, '2026-03-01').fieldErrors.quantity, /10 g/);
  assert.ok(sell(15, '2026-07-01', transactions[1]).transaction, 'the sale being changed does not count against itself');
});

test('transactions: the latest first, and which way the money goes', () => {
  const transactions = [
    { id: 1, accountId: 1, date: '2026-01-05' },
    { id: 2, accountId: 1, date: '2026-03-05' },
    { id: 3, accountId: 1, date: '2026-03-05' },
    { id: 4, accountId: 2, date: '2026-04-05' },
  ];
  assert.deepStrictEqual([...MaxTransactions.latestFirst(transactions, 1)].map((transaction) => transaction.id), [3, 2, 1]);
  const movement = (account, type, amount) => ({ ...MaxTransactions.movement(account, { type, amount }) });
  assert.deepStrictEqual(movement(cash, 'withdrawal', -50), { amount: -50, direction: -1 });
  assert.deepStrictEqual(movement(gold, 'buy', 160), { amount: 160, direction: 1 });
  assert.deepStrictEqual(movement(shares, 'sell', -995), { amount: -995, direction: -1 });
  assert.deepStrictEqual(movement(broker, 'sell', -995), { amount: 995, direction: 0 }, 'a share trade stays inside the account');
});

// ----- An account worth its stocks and funds: the total paid says what the fee was -----

const KNOWN_SYMBOLS = new Set(['AAPL', 'NESN.SW']);
const trade = (details, options = {}) => build(shares, { type: 'buy', symbol: 'aapl', quantity: 10, unitPrice: 100, total: null, ...details }, options.symbols === null ? {} : { knownSymbols: KNOWN_SYMBOLS, ...options });

test('transactions: the fee of a stock or fund comes from the total paid', () => {
  const { transaction } = trade({ total: 1005.5, date: '2019-05-02' });
  assert.deepStrictEqual(transaction, { accountId: 5, type: 'buy', date: '2019-05-02', amount: 1005.5, symbol: 'AAPL', quantity: 10, unitPrice: 100, fee: 5.5, notes: '' });
  const sold = trade({ type: 'sell', total: 990 }, { transactions: [{ id: 1, accountId: 5, type: 'buy', date: '2026-01-02', symbol: 'AAPL', quantity: 10, amount: 900 }] });
  assert.strictEqual(sold.transaction.amount, -990);
  assert.strictEqual(sold.transaction.fee, 10);
});

test('transactions: a rounding of the bank is no fee; a total that cannot be right is refused', () => {
  const { tradeFee } = MaxTransactions;
  assert.strictEqual(tradeFee('buy', 3, 33.3333, 100, 'CHF'), 0);
  assert.strictEqual(tradeFee('buy', 7, 142.86, 1000, 'CHF'), 0, 'the printed price is rounded up');
  assert.strictEqual(tradeFee('buy', 3, 1234.5, 3703, 'JPY'), 0, 'no cents');
  assert.strictEqual(tradeFee('buy', 10, 100, 900, 'CHF'), null);
  assert.strictEqual(tradeFee('sell', 10, 100, 1100, 'CHF'), null);
  assert.match(trade({ total: 900 }).fieldErrors.total, /Less than the shares cost/);
  assert.deepStrictEqual(Object.keys(trade({ total: null }).fieldErrors), ['total']);
  assert.deepStrictEqual(Object.keys(trade({ total: NaN }).fieldErrors), ['total']);
  assert.deepStrictEqual(Object.keys(trade({ total: 0 }).fieldErrors), ['total']);
});

test('transactions: a stock or fund is bought from the list only, unless the account had it already', () => {
  assert.match(trade({ total: 1000, symbol: 'XYZ' }).fieldErrors.symbol, /no market price for XYZ/);
  assert.match(trade({ total: 1000 }, { symbols: null }).fieldErrors.symbol, /could not be loaded/);
  assert.match(trade({ total: 1000, symbol: '' }).fieldErrors.symbol, /Pick a stock or fund/);
  const transactions = [{ id: 1, accountId: 5, type: 'buy', date: '2026-01-02', symbol: 'XYZ', quantity: 1, amount: 9 }];
  assert.ok(trade({ total: 1000, symbol: 'xyz' }, { transactions }).transaction);
});

test('transactions: metal that was a gift, or whose price is not remembered, takes the market price', () => {
  const ring = { type: 'buy', quantity: 7.5, unitPrice: null, fee: null };
  const gift = build(gold, { ...ring, origin: 'gift', marketPrice: 100 }).transaction;
  assert.deepStrictEqual([gift.type, gift.amount, gift.unitPrice, gift.fee], ['buy', 0, 100, null], 'it cost nothing');
  assert.strictEqual(MaxTransactions.typeName(gift), 'Gift');
  assert.deepStrictEqual({ ...MaxTransactions.movement(gold, gift) }, { amount: 750, direction: 1 }, 'it comes in with what it was worth');

  const forgotten = build(gold, { ...ring, origin: 'unknown', marketPrice: 100 }).transaction;
  assert.deepStrictEqual([forgotten.amount, forgotten.unitPrice], [750, 100]);
  assert.strictEqual(MaxTransactions.typeName(forgotten), 'Buy');

  assert.deepStrictEqual(Object.keys(build(gold, { ...ring, origin: 'gift', marketPrice: null }).fieldErrors), ['origin'], 'no market price');
  assert.deepStrictEqual(Object.keys(build(gold, { ...ring, origin: 'bought' }).fieldErrors), ['unitprice']);
  const bought = build(gold, { ...ring, origin: 'bought', unitPrice: 100 }, { existing: { ...gift, id: 9 } }).transaction;
  assert.strictEqual(bought.amount, 750, 'a gift changed into a buy costs its price');
});
