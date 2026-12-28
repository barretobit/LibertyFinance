// The dashboard's UPDATE ACCOUNTS card in Max: the rules of js/quick-update.js (MaxQuickUpdate) and MaxForms.parseNumber().
const { loadScripts, test, assert } = require('./helpers');

const { MaxQuickUpdate, MaxValuation, MaxForms } = loadScripts(
  ['js/forms.js', 'js/valuation.js', 'js/transactions.js', 'js/quick-update.js'],
  ['MaxQuickUpdate', 'MaxValuation', 'MaxForms'],
  {},
);

const TODAY = '2026-12-22';
const account = (id, type, details = {}) => ({ id, portfolioId: 1, name: 'Account ' + id, type, currency: 'CHF', openingDate: '2026-01-01', openingValue: 1000, disabledOn: null, ...details });
const transaction = (id, accountId, type, date, amount, details = {}) => ({ id, accountId, type, date, amount, ...details });

function linesOf(accounts, transactions) {
  const data = { profile: { id: 1, mainCurrency: 'CHF' }, portfolios: [{ id: 1, name: 'Main' }], accounts, transactions };
  return MaxQuickUpdate.accountLines(data, MaxValuation.buildDashboard(data, null, TODAY), TODAY);
}

test('quick update: a line per open account updated by hand, with the day it was last updated', () => {
  const lines = linesOf(
    [
      account(1, 'Cash Account'),
      account(2, 'Investment Account'),
      account(3, 'Real Estate'),
      account(4, 'Cash Account', { disabledOn: '2026-06-01' }),
      account(5, 'Investment Account', { automaticValues: true }),
      account(6, 'Precious Metal', { openingQuantity: 10 }),
    ],
    [transaction(1, 1, 'deposit', '2026-12-03', 500), transaction(2, 1, 'deposit', '2026-11-03', 500), transaction(3, 1, 'deposit', '2027-01-03', 500)],
  );
  const byId = new Map(lines.map((line) => [line.account.id, line]));
  assert.deepStrictEqual([...byId.keys()].sort(), [1, 2]);
  assert.strictEqual(byId.get(1).updatedOn, '2026-12-03', 'the latest one up to today');
  assert.strictEqual(byId.get(1).isUpdated, true);
  assert.strictEqual(byId.get(1).value, 2000);
  assert.strictEqual(byId.get(1).portfolioName, 'Main');
  assert.strictEqual(byId.get(2).updatedOn, '2026-01-01', 'without a transaction: the opening day');
  assert.strictEqual(byId.get(2).isUpdated, false);
});

test('quick update: the accounts used last first, on the same day the one entered last, those without activity last', () => {
  const lines = linesOf(
    [account(1, 'Cash Account'), account(2, 'Cash Account'), account(3, 'Cash Account'), account(4, 'Cash Account')],
    [
      transaction(1, 1, 'deposit', '2026-08-01', 5000),
      transaction(2, 2, 'withdrawal', '2026-12-05', -100),
      transaction(3, 3, 'deposit', '2026-12-05', 50),
      transaction(4, 1, 'deposit', '2026-03-01', 50),
    ],
  );
  assert.deepStrictEqual([...MaxQuickUpdate.orderOf(lines)], [3, 2, 1, 4]);
});

test('quick update: the next account is the next one not updated this month, from the top after the last', () => {
  const lines = [1, 2, 3, 4].map((id) => ({ account: { id }, isUpdated: id === 2 }));
  assert.strictEqual(MaxQuickUpdate.nextAccountId(lines, 1), 3);
  assert.strictEqual(MaxQuickUpdate.nextAccountId(lines, 4), 1);
  assert.strictEqual(MaxQuickUpdate.nextAccountId([lines[0], lines[1]], 1), null, 'never the account itself');
});

test('quick update: the type used last comes first, else the usual one of the account', () => {
  const cash = account(1, 'Cash Account');
  assert.strictEqual(MaxQuickUpdate.firstTypeFor(cash, []), 'deposit');
  assert.strictEqual(MaxQuickUpdate.firstTypeFor(account(2, 'Investment Account'), []), 'valuation');
  assert.strictEqual(MaxQuickUpdate.firstTypeFor(cash, [transaction(1, 1, 'deposit', '2026-10-01', 5), transaction(2, 1, 'withdrawal', '2026-11-01', -5)]), 'withdrawal');
  assert.strictEqual(MaxQuickUpdate.firstTypeFor(cash, [transaction(1, 1, 'buy', '2026-10-01', 5)]), 'deposit', 'a type the account cannot have any more');
});

test('quick update: what a new transaction makes of the account', () => {
  const cash = account(1, 'Cash Account');
  const outcome = (details, transactions = []) => ({ ...MaxQuickUpdate.outcomeOf(cash, { accountId: 1, ...details }, transactions, TODAY) });
  assert.deepStrictEqual(outcome({ type: 'withdrawal', date: TODAY, amount: -300 }), { before: 1000, after: 700, isReplaced: false });
  assert.deepStrictEqual(outcome({ type: 'valuation', date: TODAY, amount: 1200 }, [transaction(1, 1, 'deposit', TODAY, 50)]), { before: 1050, after: 1200, isReplaced: false }, 'after the ones of the same day');
  assert.deepStrictEqual(outcome({ type: 'deposit', date: '2026-10-01', amount: 100 }, [transaction(1, 1, 'valuation', '2026-11-01', 900)]), { before: 900, after: 900, isReplaced: true });
});

test('forms: a number typed with a point or a comma, with thousands or without', () => {
  assert.strictEqual(MaxForms.parseNumber('1250.50', 4), 1250.5);
  assert.strictEqual(MaxForms.parseNumber("1'250,50", 4), 1250.5);
  assert.strictEqual(MaxForms.parseNumber('1,250.50', 4), 1250.5);
  assert.strictEqual(MaxForms.parseNumber('1.250,50', 4), 1250.5);
  assert.strictEqual(MaxForms.parseNumber(' ', 4), null);
  assert.strictEqual(MaxForms.parseNumber('1.250.000', 4), 1250000);
  assert.strictEqual(MaxForms.parseNumber('1,250,000', 4), 1250000);
  assert.strictEqual(MaxForms.parseNumber('12,5', 4), 12.5);
  assert.strictEqual(MaxForms.parseNumber('0,125', 6), 0.125);
  assert.ok(Number.isNaN(MaxForms.parseNumber('12a', 4)));
  assert.ok(Number.isNaN(MaxForms.parseNumber('-5', 4)));
});

test('forms: "12,500" and "12.500" are read the way numbers are shown', () => {
  const formsWith = (group, decimal) =>
    loadScripts(['js/forms.js'], ['MaxForms'], { MaxPreferences: { CHOICES: { numbers: [{ id: 'picked', group, decimal }] }, current: () => ({ numbers: 'picked' }) } }).MaxForms;
  const read = (forms, text, decimals = 4) => forms.parseNumber(text, decimals);
  assert.strictEqual(read(MaxForms, '12,500'), 12500, 'as the app comes: 1,234.56');
  assert.strictEqual(read(MaxForms, '12.500'), 12.5);

  const point = formsWith('.', ',');
  assert.strictEqual(read(point, '12.500'), 12500);
  assert.strictEqual(read(point, '12,500'), 12.5);
  const apostrophe = formsWith('’', '.');
  assert.strictEqual(read(apostrophe, '12,500'), 12500, 'no amount has three decimals');
  assert.strictEqual(read(apostrophe, '31,103', 6), 31.103, 'grams have');

  assert.strictEqual(MaxForms.parsePercent('2,125%', 4), 2.125, 'a percent has no thousands');
  // A stored number goes back in the field as it is read.
  [MaxForms, point, apostrophe, formsWith(' ', ',')].forEach((forms) => [31.103, 1250.5, 0.125, 12500].forEach((value) => assert.strictEqual(forms.parseNumber(forms.numberText(value), 6), value)));
});
