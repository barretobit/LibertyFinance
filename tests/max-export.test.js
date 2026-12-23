// The export of everything a user has, as CSV files in a zip: max/js/export.js (MaxExport).
const zlib = require('zlib');
const { loadScripts, test, assert } = require('./helpers');

const { MaxExport } = loadScripts(['max/js/export.js'], ['MaxExport'], { TextEncoder });

const emptyLists = { portfolios: [], custodians: [], accounts: [], transactions: [], assets: [], assetHistory: [], incomes: [], expenses: [], debts: [], goals: [] };
const profileOf = (id, name, lists) => ({ profile: { id, name, mainCurrency: 'CHF' }, ...emptyLists, ...lists });

test('export: a CSV has every field as a column, and quotes what needs it', () => {
  const csv = MaxExport.csvOf([
    { id: 1, notes: 'plain', amount: -12.5, on: true },
    { id: 2, notes: 'a "word", and\nmore', amount: null, extra: 0 },
  ]);
  assert.strictEqual(csv, 'id,notes,amount,on,extra\r\n1,plain,-12.5,true,\r\n2,"a ""word"", and\nmore",,,0\r\n');
});

test('export: a folder per profile, a file per list with something in it, names beside the ids', () => {
  const personal = profileOf(1, 'Personal', {
    portfolios: [{ id: 5, name: 'Growth' }],
    accounts: [{ id: 7, portfolioId: 5, custodianId: null, name: 'Shares', disabledOn: '2026-03-01' }],
    transactions: [{ id: 9, accountId: 7, type: 'buy', amount: 100 }],
    goals: [{ id: 3, name: 'Car', target: 9000, allocations: [{ accountId: 7, sharePercent: 50 }] }],
  });
  const files = MaxExport.filesOf({ name: 'Ana', email: 'ana@example.com', username: 'ana' }, [personal, profileOf(2, 'Me/You', { debts: [{ id: 1 }] }), profileOf(3, 'Me:You', { debts: [{ id: 2 }] })]);
  const textOf = (name) => files.find((file) => file.name === name).text;
  assert.deepStrictEqual([...files.map((file) => file.name)], [
    'user.csv', 'profiles.csv', 'Personal/portfolios.csv', 'Personal/accounts.csv', 'Personal/transactions.csv', 'Personal/goals.csv', 'Personal/goal-allocations.csv',
    'Me-You/debts.csv', 'Me-You 3/debts.csv',
  ]);
  assert.strictEqual(textOf('Personal/accounts.csv'), 'id,portfolioId,portfolioName,custodianId,custodianName,name,disabledOn\r\n7,5,Growth,,,Shares,2026-03-01\r\n');
  assert.strictEqual(textOf('Personal/transactions.csv'), 'id,accountId,accountName,type,amount\r\n9,7,Shares,buy,100\r\n');
  assert.strictEqual(textOf('Personal/goals.csv'), 'id,name,target\r\n3,Car,9000\r\n');
  assert.strictEqual(textOf('Personal/goal-allocations.csv'), 'goalId,goalName,accountId,accountName,sharePercent\r\n3,Car,7,Shares,50\r\n');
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
