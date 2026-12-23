/* ===== Max export (max/js/export.js) =====
 *
 * Everything a user has in Max as CSV files in one zip, for a spreadsheet or for safekeeping:
 *   - user.csv and profiles.csv: who is signed in, and the profiles.
 *   - a folder per profile with a file per list that is not empty: portfolios, custodians,
 *     accounts (closed ones too), transactions, assets, asset-history, incomes, expenses, debts,
 *     goals and goal-allocations.
 * A file has every field as the API stores it, one column each, in the API's order; where a field
 * points to another list (accountId), a column with its name follows (accountName).
 *
 * CSV as in RFC 4180: commas, a point for decimals, dates as YYYY-MM-DD, texts in quotes where
 * needed, lines ending in CR LF. The files start with a byte order mark, so Excel reads them as
 * UTF-8. The zip is written here, without compression: small files, and no library to load.
 * No page access: plain functions, tested in tests/max-export.test.js. Used by js/settings.js.
 */

const MaxExport = (() => {
  // ==================== CSV ====================

  function csvCell(value) {
    if (value == null) return '';
    const text = String(value);
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  // rows: objects; the columns are all their fields, in the order they first appear.
  function csvOf(rows) {
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    return [columns, ...rows.map((row) => columns.map((column) => row[column]))].map((cells) => cells.map(csvCell).join(',') + '\r\n').join('');
  }

  // ==================== Files ====================

  // A copy of the row with `name` right after the field `idField`.
  function withName(row, idField, nameField, name) {
    return Object.fromEntries(Object.entries(row).flatMap(([field, value]) => (field === idField ? [[field, value], [nameField, name]] : [[field, value]])));
  }

  // data: what ApiClient.loadProfileData() answers for all its collections.
  function profileFiles(data) {
    const nameIn = (items, id) => (items.find((item) => item.id === id) || {}).name;
    const withAccount = (row) => withName(row, 'accountId', 'accountName', nameIn(data.accounts, row.accountId));
    const lists = {
      portfolios: data.portfolios,
      custodians: data.custodians,
      accounts: data.accounts
        .map((account) => withName(account, 'portfolioId', 'portfolioName', nameIn(data.portfolios, account.portfolioId)))
        .map((account) => withName(account, 'custodianId', 'custodianName', nameIn(data.custodians, account.custodianId))),
      transactions: data.transactions.map(withAccount),
      assets: data.assets.map(withAccount),
      'asset-history': data.assetHistory.map((entry) => withName(entry, 'assetId', 'assetName', nameIn(data.assets, entry.assetId))),
      incomes: data.incomes,
      expenses: data.expenses,
      debts: data.debts,
      goals: data.goals.map(({ allocations, ...goal }) => goal),
      'goal-allocations': data.goals.flatMap((goal) => (goal.allocations || []).map((allocation) => withAccount({ goalId: goal.id, goalName: goal.name, ...allocation }))),
    };
    return Object.entries(lists)
      .filter(([, rows]) => rows.length > 0)
      .map(([name, rows]) => ({ name: name + '.csv', text: csvOf(rows) }));
  }

  // The name of a profile as a folder: without what file systems refuse, and never twice.
  function folderNames(profiles) {
    const taken = new Set();
    return profiles.map((profile) => {
      const cleaned = profile.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/[. ]+$/, '') || 'profile';
      const name = taken.has(cleaned.toLowerCase()) ? cleaned + ' ' + profile.id : cleaned;
      taken.add(name.toLowerCase());
      return name;
    });
  }

  // user: { name, email, username }; profilesData: one loadProfileData() answer per profile.
  // Answers [{ name: 'Personal/accounts.csv', text }].
  function filesOf(user, profilesData) {
    const profiles = profilesData.map((data) => data.profile);
    const folders = folderNames(profiles);
    return [
      { name: 'user.csv', text: csvOf([user]) },
      ...(profiles.length ? [{ name: 'profiles.csv', text: csvOf(profiles) }] : []),
      ...profilesData.flatMap((data, index) => profileFiles(data).map((file) => ({ ...file, name: folders[index] + '/' + file.name }))),
    ];
  }

  // ==================== Zip ====================

  const checksumTable = Array.from({ length: 256 }, (unused, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    return value >>> 0;
  });

  // CRC-32, as the zip format asks for.
  function checksum(bytes) {
    let value = 0xffffffff;
    bytes.forEach((byte) => {
      value = checksumTable[(value ^ byte) & 0xff] ^ (value >>> 8);
    });
    return (value ^ 0xffffffff) >>> 0;
  }

  // Numbers as the zip format stores them, the lowest byte first: fields is [[value, byteCount]].
  function record(fields) {
    return Uint8Array.from(fields.flatMap(([value, byteCount]) => Array.from({ length: byteCount }, (unused, index) => (value / 256 ** index) & 0xff)));
  }

  function joined(parts) {
    const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let position = 0;
    parts.forEach((part) => {
      bytes.set(part, position);
      position += part.length;
    });
    return bytes;
  }

  // The bytes of a zip with these files ([{ name, text }]), stored as they are; date: the time
  // they carry (a Date).
  function zipOf(files, date) {
    const encoder = new TextEncoder();
    const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
    const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    const bodies = [];
    const directory = [];
    let position = 0;
    files.forEach(({ name, text }) => {
      const nameBytes = encoder.encode(name);
      const content = encoder.encode('\ufeff' + text);
      // Version 2.0, names in UTF-8, stored; the same in both records.
      const details = [[20, 2], [0x0800, 2], [0, 2], [time, 2], [day, 2], [checksum(content), 4], [content.length, 4], [content.length, 4], [nameBytes.length, 2], [0, 2]];
      const body = joined([record([[0x04034b50, 4], ...details]), nameBytes, content]);
      directory.push(record([[0x02014b50, 4], [20, 2], ...details, [0, 2], [0, 2], [0, 2], [0, 4], [position, 4]]), nameBytes);
      bodies.push(body);
      position += body.length;
    });
    const directoryBytes = joined(directory);
    const end = record([[0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [directoryBytes.length, 4], [position, 4], [0, 2]]);
    return joined([...bodies, directoryBytes, end]);
  }

  return { csvOf, filesOf, zipOf };
})();
