// Max status page: the key, the questions to Randata and the rules (max/js/status-report.js)
const { loadScripts, test, assert } = require('./helpers');

const NOW = Date.parse('2026-12-23T08:00:00Z');
const DAY_MS = 24 * 3600000;

function fakeStorage() {
  const items = {};
  return {
    items,
    getItem: (key) => (key in items ? items[key] : null),
    setItem: (key, value) => void (items[key] = String(value)),
    removeItem: (key) => void delete items[key],
  };
}

// answers: { '/health': [200, {...}] }; an address without one does not answer.
function loadStatus(answers = {}, files = ['max/js/status-report.js'], names = ['MaxStatus']) {
  const calls = [];
  const local = fakeStorage();
  const session = fakeStorage();
  const fetch = async (url, options) => {
    const path = url.replace(/^https:\/\/[^/]+/, '');
    calls.push({ path, key: options.headers['X-Admin-Key'] });
    if (!answers[path]) throw new TypeError('Failed to fetch');
    const [status, body] = answers[path];
    return { ok: status < 300, status, headers: { get: () => 'application/json' }, json: async () => JSON.parse(JSON.stringify(body)) };
  };
  const location = { origin: 'https://site.test' };
  return { ...loadScripts(files, names, { fetch, localStorage: local, sessionStorage: session, location }), calls, local, session };
}

const { MaxStatus } = loadStatus();

function log(recordedAt, level, message, more = {}) {
  return { recorded_at: recordedAt, level, message, symbol: null, duration_ms: null, rows_written: null, success: level === 'INFO', ...more };
}

function finished(day, failures = '0 failed', time = '21:38:41') {
  const message = 'Daily ingestion finished in 8.7 minutes: 262 symbols, 35624 rows written, ' + failures + '; 241 old rows deleted.';
  return log(day + ' ' + time, failures === '0 failed' ? 'INFO' : 'WARNING', message, { duration_ms: 521041, rows_written: 35624 });
}

const EVERY_NIGHT = ['22', '21', '20', '19', '18', '17', '16'].map((day) => finished('2026-12-' + day));

function answersWith({ logs = EVERY_NIGHT, health, prices, logsAnswer, databaseCheck = null } = {}) {
  return {
    health: health || { status: 200, seconds: 0.2, body: { status: 'ok', version: '2.4.0', commit: '64510d5' } },
    prices: prices || {
      status: 200,
      seconds: 0.2,
      body: { status: 'ok', newest_date: '2026-12-23', loaded_at: '2026-12-22T21:38:41.2+00:00', assets: 262, outdated_assets: [] },
    },
    logs: logsAnswer || { status: 200, seconds: 0.3, body: { count: logs.length, logs } },
    databaseCheck,
  };
}

const reportOf = (parts, now = NOW) => MaxStatus.createReport(answersWith(parts), now);
const textsOf = (report) => report.reasons.map((reason) => reason.level + ': ' + reason.text);

test('everything works: good, without reasons', () => {
  const report = reportOf();
  assert.strictEqual(report.level, 'good');
  assert.deepStrictEqual(report.reasons, []);
  assert.deepStrictEqual(report.nights.map((night) => night.state), Array(7).fill('finished'));
  assert.deepStrictEqual(report.server, { version: '2.4.0', commit: '64510d5', seconds: 0.2 });
  assert.strictEqual(report.prices.newestDate, '2026-12-23');
  assert.strictEqual(report.lastRun.finishedAt, Date.parse('2026-12-22T21:38:41Z'));
  assert.strictEqual(report.lastRun.assets, 262);
  assert.strictEqual(report.lastRun.rows, 35624);
  assert.strictEqual(report.lastRun.failedCount, 0);
  assert.ok(Math.abs(report.lastRun.minutes - 8.684) < 0.001);
});

test('an asset that failed in the last run needs a look, one in an earlier run does not', () => {
  const lastFailed = reportOf({ logs: [finished('2026-12-22', '2 failed (3861.T, BRK-B)'), ...EVERY_NIGHT.slice(1)] });
  assert.strictEqual(lastFailed.level, 'attention');
  assert.deepStrictEqual(textsOf(lastFailed), ['attention: 2 assets failed in the last run: 3861.T, BRK-B.']);
  assert.strictEqual(lastFailed.nights[6].state, 'failures');

  const earlierFailed = reportOf({ logs: [EVERY_NIGHT[0], finished('2026-12-21', '1 failed (3861.T)'), ...EVERY_NIGHT.slice(2)] });
  assert.strictEqual(earlierFailed.level, 'good');
  assert.strictEqual(earlierFailed.nights[5].state, 'failures');
});

test('the last run did not finish: a problem, with the nights before it apart', () => {
  const report = reportOf({ logs: [finished('2026-12-20'), finished('2026-12-16')] });
  assert.strictEqual(report.level, 'problem');
  assert.deepStrictEqual(textsOf(report), ['problem: The last nightly run did not finish.', 'attention: No finished run on 4 of the 6 nights before the last.']);
  assert.deepStrictEqual(report.nights.map((night) => night.state), ['finished', 'missing', 'missing', 'missing', 'finished', 'missing', 'missing']);
});

test('no logs at all: every night is missing', () => {
  const report = reportOf({ logs: [] });
  assert.strictEqual(report.level, 'problem');
  assert.strictEqual(report.lastRun, null);
  assert.ok(report.nights.every((night) => night.state === 'missing'));
});

test('a run made up for after midnight, or the next morning, counts for its night', () => {
  const report = reportOf({ logs: [finished('2026-12-23', '0 failed', '07:10:00'), ...EVERY_NIGHT.slice(1)] });
  assert.strictEqual(report.level, 'good');
  assert.strictEqual(report.nights[6].state, 'finished');
  assert.strictEqual(report.nights[6].plannedAt, Date.parse('2026-12-22T21:30:00Z'));
});

test('during the run, and until it is late, the night waits', () => {
  const running = [log('2026-12-23 21:30:00', 'INFO', 'Daily ingestion started.'), ...EVERY_NIGHT];
  const early = reportOf({ logs: running }, Date.parse('2026-12-23T22:00:00Z'));
  assert.strictEqual(early.level, 'good');
  assert.strictEqual(early.nights[6].state, 'waiting');
  assert.strictEqual(early.nights.length, 7);
  assert.strictEqual(early.runningSince, Date.parse('2026-12-23T21:30:00Z'));

  const tooLate = reportOf({ logs: running }, Date.parse('2026-12-24T00:31:00Z'));
  assert.strictEqual(tooLate.runningSince, null);
  assert.strictEqual(tooLate.nights[6].state, 'missing');
  assert.deepStrictEqual(textsOf(tooLate), ['problem: The last nightly run did not finish.']);
});

test('a run that started late needs a look only', () => {
  const report = reportOf({ logs: [log('2026-12-23 07:50:00', 'INFO', 'Daily ingestion started.'), ...EVERY_NIGHT.slice(1)] });
  assert.deepStrictEqual(textsOf(report), ['attention: The last nightly run is late. It is running now.']);
});

test('a run that failed or was stopped is not running', () => {
  for (const [level, message] of [['ERROR', 'Daily ingestion failed after 2.0 minutes: YahooException: blocked'], ['WARNING', 'Daily ingestion stopped after 2.0 minutes: the app shuts down.']]) {
    const report = reportOf({ logs: [log('2026-12-23 07:52:00', level, message), log('2026-12-23 07:50:00', 'INFO', 'Daily ingestion started.'), ...EVERY_NIGHT.slice(1)] });
    assert.strictEqual(report.runningSince, null, message);
    assert.strictEqual(report.level, 'problem', message);
  }
});

test('outdated prices are a problem, single outdated assets need a look', () => {
  const body = { status: 'ok', newest_date: '2026-12-23', loaded_at: '2026-12-22T21:38:41+00:00', assets: 262, outdated_assets: [{ symbol: '3861.T', last_date: '2026-12-01' }] };
  assert.deepStrictEqual(textsOf(reportOf({ prices: { status: 200, body } })), ['attention: 1 asset has no price of the last days.']);
  // Randata answers 503 with the same body.
  const outdated = reportOf({ prices: { status: 503, body: { ...body, status: 'outdated', newest_date: '2026-12-15', outdated_assets: [] } } });
  assert.deepStrictEqual(textsOf(outdated), ['problem: The prices are outdated: the newest is of 2026-12-15.']);
});

test('no prices in memory, as on the day the table lacked a column', () => {
  const report = reportOf({ prices: { status: 503, body: { detail: 'The database is unavailable right now.' } } });
  assert.strictEqual(report.prices, null);
  assert.deepStrictEqual(textsOf(report), ['problem: Randata has no prices to give: The database is unavailable right now.']);
});

test('the database is away: the check says why, and nothing is said about the nights', () => {
  const logsAnswer = { status: 503, body: { detail: 'The database is unavailable right now.' } };
  const conclusion = "The database server answers, but Randata's login fails: see the randata_login error.";
  const checked = reportOf({ logsAnswer, databaseCheck: { status: 200, body: { conclusion } } });
  assert.strictEqual(checked.nights, null);
  assert.deepStrictEqual(textsOf(checked), ['problem: The logs cannot be read from the database. ' + conclusion]);
  const unchecked = reportOf({ logsAnswer, databaseCheck: { status: 0, body: null } });
  assert.deepStrictEqual(textsOf(unchecked), ['problem: The logs cannot be read from the database. The database is unavailable right now.']);
});

test('no server: one reason, not three', () => {
  const silent = { status: 0, body: null, seconds: 0 };
  const report = reportOf({ health: silent, prices: silent, logsAnswer: silent });
  assert.strictEqual(report.level, 'problem');
  assert.deepStrictEqual(textsOf(report), ['problem: Randata does not answer, or this device has no connection.']);
  // A page of the host instead of Randata.
  const hostError = { status: 502, body: null, seconds: 1 };
  assert.deepStrictEqual(textsOf(reportOf({ health: hostError, prices: hostError, logsAnswer: hostError })), ['problem: Randata has an error: status 502.']);
});

test('errors are shown in full, warnings are counted by kind', () => {
  const skipped = (symbol, count) => log('2026-12-22 21:35:00', 'WARNING', 'Skipped ' + count + ' invalid bars for ' + symbol + ': 2017-04-18 (open 0.26).', { symbol });
  const report = reportOf({
    logs: [
      skipped('SARUSD=X', 2),
      log('2026-12-22 21:34:00', 'ERROR', 'Failed to fetch/store 3861.T: YahooException: HTTP 500', { symbol: '3861.T' }),
      log('2026-12-22 21:33:00', 'WARNING', 'Could not store the dividends or details of NESN.SW: timeout', { symbol: 'NESN.SW' }),
      skipped('^VIX', 14),
      log('2026-12-22 21:31:00', 'WARNING', 'Daily ingestion stopped after 2.1 minutes: the app shuts down.'),
      ...EVERY_NIGHT,
      finished('2026-12-15', '1 failed (3861.T)'),
    ],
  });
  assert.deepStrictEqual(report.errors, [{ at: Date.parse('2026-12-22T21:34:00Z'), message: 'Failed to fetch/store 3861.T: YahooException: HTTP 500' }]);
  assert.deepStrictEqual(report.warnings.map(({ kind, count }) => count + ' ' + kind), [
    '2 Skipped invalid bars',
    '1 Could not store the dividends or details',
    '1 Daily ingestion stopped',
  ]);
  assert.strictEqual(report.warnings[0].latest, 'Skipped 2 invalid bars for SARUSD=X: 2017-04-18 (open 0.26).');
});

test('the kind of a message ends before its symbol, also one of a single letter', () => {
  const kindOf = (symbol, message) => reportOf({ logs: [log('2026-12-22 21:35:00', 'WARNING', message, { symbol }), ...EVERY_NIGHT] }).warnings[0].kind;
  assert.strictEqual(kindOf('C', 'Skipped invalid OHLC bar for C on 2026-12-22 (open missing).'), 'Skipped invalid OHLC bar');
  assert.strictEqual(kindOf('V', 'Yahoo did not confirm 31 stored bars of V. That is too many, so they were kept.'), 'Yahoo did not confirm stored bars');
  assert.strictEqual(kindOf('3861.T', 'Skipped 3 price spikes for 3861.T: 2020-01-02 (open 1).'), 'Skipped price spikes');
});

test('the key is sent to the addresses that need it only', async () => {
  const body = { count: 0, logs: [] };
  const { MaxStatus: status, calls } = loadStatus({ '/health': [200, {}], '/health/data': [200, {}], '/finance/logs': [200, body] });
  const answers = await status.load('test-key');
  assert.deepStrictEqual(calls, [{ path: '/health', key: undefined }, { path: '/health/data', key: undefined }, { path: '/finance/logs', key: 'test-key' }]);
  assert.strictEqual(answers.logs.status, 200);
  assert.strictEqual(answers.databaseCheck, null);
});

test('the database is checked only when the server answers and the logs do not', async () => {
  const checksIn = async (answers) => {
    const { MaxStatus: status, calls } = loadStatus(answers);
    await status.load('test-key');
    return calls.filter((call) => call.path === '/finance/admin/database/check').length;
  };
  assert.strictEqual(await checksIn({ '/health': [200, {}], '/finance/logs': [503, {}] }), 1);
  assert.strictEqual(await checksIn({ '/health': [200, {}], '/finance/logs': [403, {}] }), 0, 'a refused key');
  assert.strictEqual(await checksIn({}), 0, 'no server');
});

test('an answer that breaks off counts as none', async () => {
  const { MaxStatus: status } = loadStatus({ '/health': [200, {}], '/health/data': [200, {}], '/finance/logs': [200, undefined] });
  const answers = await status.load('test-key');
  assert.strictEqual(answers.logs.status, 0);
  assert.strictEqual(status.createReport(answers, NOW).level, 'problem');
});

test('Randata says whether a key is valid', async () => {
  const check = (answers, key = 'test-key') => loadStatus(answers).MaxStatus.checkKey(key);
  assert.strictEqual(await check({ '/finance/admin/cache/details': [200, {}] }), 'valid');
  assert.strictEqual(await check({ '/finance/admin/cache/details': [403, {}] }), 'invalid');
  assert.strictEqual(await check({ '/finance/admin/cache/details': [503, {}] }), 'unknown');
  assert.strictEqual(await check({}), 'unknown');
  const { MaxStatus: status, calls } = loadStatus({ '/finance/admin/cache/details': [200, {}] });
  assert.strictEqual(await status.checkKey('clé with spaces'), 'invalid');
  assert.strictEqual(calls.length, 0, 'a key that cannot be sent is not sent');
});

test('the key is kept until the tab is closed, or on the device when asked for', () => {
  const { MaxStatus: status, local, session } = loadStatus();
  assert.strictEqual(status.readKey(), null);
  status.saveKey('one', false);
  assert.strictEqual(status.readKey(), 'one');
  assert.deepStrictEqual([Object.values(session.items), Object.values(local.items)], [['one'], []]);
  status.saveKey('two', true);
  assert.strictEqual(status.readKey(), 'two');
  assert.deepStrictEqual([Object.values(session.items), Object.values(local.items)], [[], ['two']]);
  status.forgetKey();
  assert.strictEqual(status.readKey(), null);
});

test('signing out forgets the key', async () => {
  for (const remember of [true, false]) {
    const { MaxStatus: status, ApiClient } = loadStatus({ '/auth/logout': [204, null] }, ['max/js/api-client.js', 'max/js/status-report.js'], ['ApiClient', 'MaxStatus']);
    status.saveKey('test-key', remember);
    await ApiClient.logout();
    assert.strictEqual(status.readKey(), null, remember ? 'on the device' : 'in the tab');
  }
});
