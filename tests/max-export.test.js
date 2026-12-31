// The export of everything a user has, as CSV files in a zip: js/export.js (MaxExport).
const zlib = require('zlib');
const { loadScripts, test, assert } = require('./helpers');

const { MaxExport } = loadScripts(['js/export.js'], ['MaxExport'], { TextEncoder });

const emptyLists = { portfolios: [], custodians: [], accounts: [], transactions: [], assets: [], assetHistory: [], loans: [], incomes: [], expenses: [], debts: [], goals: [] };
const ANA = { id: 1, name: 'Ana', email: 'ana@example.com', username: 'ana', mainCurrency: 'CHF' };

test('export: a CSV has every field as a column, and quotes what needs it', () => {
  const csv = MaxExport.csvOf([
    { id: 1, notes: 'plain', amount: -12.5, on: true },
    { id: 2, notes: 'a "word", and\nmore', amount: null, extra: 0 },
  ]);
  assert.strictEqual(csv, 'id,notes,amount,on,extra\r\n1,plain,-12.5,true,\r\n2,"a ""word"", and\nmore",,,0\r\n');
});

test('export: a file per list with something in it, names beside the ids', () => {
  const files = MaxExport.filesOf({
    user: ANA,
    ...emptyLists,
    portfolios: [{ id: 5, name: 'Growth' }],
    accounts: [{ id: 7, portfolioId: 5, custodianId: null, name: 'Shares', disabledOn: '2026-03-01' }],
    transactions: [{ id: 9, accountId: 7, type: 'buy', amount: 100 }],
    goals: [{ id: 3, name: 'Car', target: 9000, allocations: [{ accountId: 7, sharePercent: 50 }] }],
  });
  const textOf = (name) => files.find((file) => file.name === name).text;
  assert.deepStrictEqual([...files.map((file) => file.name)], ['user.csv', 'portfolios.csv', 'accounts.csv', 'transactions.csv', 'goals.csv', 'goal-allocations.csv']);
  assert.strictEqual(textOf('user.csv'), 'name,email,username,mainCurrency\r\nAna,ana@example.com,ana,CHF\r\n');
  assert.strictEqual(textOf('accounts.csv'), 'id,portfolioId,portfolioName,custodianId,custodianName,name,disabledOn\r\n7,5,Growth,,,Shares,2026-03-01\r\n');
  assert.strictEqual(textOf('transactions.csv'), 'id,accountId,accountName,type,amount\r\n9,7,Shares,buy,100\r\n');
  assert.strictEqual(textOf('goals.csv'), 'id,name,target\r\n3,Car,9000\r\n');
  assert.strictEqual(textOf('goal-allocations.csv'), 'goalId,goalName,accountId,accountName,sharePercent\r\n3,Car,7,Shares,50\r\n');
});

test('export: mortgages and their balances name their home, and a balance its mortgage', () => {
  const files = MaxExport.filesOf({
    user: ANA,
    ...emptyLists,
    assets: [{ id: 5, accountId: 7, name: 'Flat' }],
    loans: [{ id: 2, assetId: 5, name: 'SARON', goesDown: false }],
    assetHistory: [{ id: 1, assetId: 5, kind: 'value', loanId: null, amount: 9 }, { id: 3, assetId: 5, kind: 'mortgage', loanId: 2, amount: 4 }],
  });
  const textOf = (name) => files.find((file) => file.name === name).text;
  assert.strictEqual(textOf('loans.csv'), 'id,assetId,assetName,name,goesDown\r\n2,5,Flat,SARON,false\r\n');
  assert.strictEqual(textOf('asset-history.csv'), 'id,assetId,assetName,kind,loanId,loanName,amount\r\n1,5,Flat,value,,,9\r\n3,5,Flat,mortgage,2,SARON,4\r\n');
});

test('export: the zip lists each file with its place, size and checksum', () => {
  const files = [{ name: 'user.csv', text: 'name\r\nJoão\r\n' }, { name: 'Família/debts.csv', text: 'id\r\n1\r\n' }];
  const zip = Buffer.from(MaxExport.zipOf(files, new Date(2026, 11, 23, 18, 30, 10)));
  const end = zip.length - 22;
  assert.strictEqual(zip.readUInt32LE(end), 0x06054b50, 'the end record');
  assert.strictEqual(zip.readUInt16LE(end + 10), 2, 'two files');
  let position = zip.readUInt32LE(end + 16);
  assert.strictEqual(position + zip.readUInt32LE(end + 12), end, 'the directory ends where the end record starts');
  files.forEach((file) => {
    assert.strictEqual(zip.readUInt32LE(position), 0x02014b50);
    const nameLength = zip.readUInt16LE(position + 28);
    assert.strictEqual(zip.toString('utf8', position + 46, position + 46 + nameLength), file.name);
    const start = zip.readUInt32LE(position + 42);
    assert.strictEqual(zip.readUInt32LE(start), 0x04034b50);
    const contentStart = start + 30 + zip.readUInt16LE(start + 26);
    const content = zip.subarray(contentStart, contentStart + zip.readUInt32LE(position + 24));
    assert.strictEqual(content.toString('utf8'), '\ufeff' + file.text);
    if (zlib.crc32) assert.strictEqual(zip.readUInt32LE(position + 16), zlib.crc32(content));
    position += 46 + nameLength;
  });
});
