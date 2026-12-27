// Max status tab: what the errors and the unusual activity mean (js/status-report.js)
const { loadScripts, test, assert } = require('./helpers');

const { MaxStatus } = loadScripts(['js/status-report.js'], ['MaxStatus']);
const NOW = Date.parse('2026-12-27T12:00:00Z');

const NO_TOTALS = { requests: 900, crashes: 0, refusals: 0, wrongPasswords: 0, unknownLogins: 0, tooManyRequests: 0, signUps: 1, fullDays: 0 };

function reportOf({ totals, ...more } = {}) {
  const activity = { generatedAt: '2026-12-27T12:00:00Z', days: 7, timeline: [], crashes: [], refusals: [], accounts: [], clients: [], ...more };
  return MaxStatus.createReport({ ...activity, totals: { ...NO_TOTALS, ...totals } }, NOW);
}

const textsOf = (report) => report.reasons.map((reason) => reason.level + ': ' + reason.text);
const crash = (lastAt, more = {}) => ({ message: 'SqlException: timeout', statusCode: 500, method: 'GET', path: '/profiles/{id}', count: 2, users: 1, firstAt: '2026-12-22T10:00:00Z', lastAt, stackTrace: 'at Store', ...more });
const account = (username, wrongPasswords, lockedUntil = null) => ({ userId: 1, username, wrongPasswords, lastWrongAt: '2026-12-27T11:00:00Z', lockedUntil });
const client = (more) => ({ clientAddress: '203.0.113.1', country: 'Portugal', city: null, organization: 'Example', requests: 30, wrongPasswords: 0, tooManyRequests: 0, turnedAway: 0, firstAt: '2026-12-27T10:00:00Z', lastAt: '2026-12-27T11:00:00Z', ...more });

test('nothing happened: good, without reasons', () => {
  const report = reportOf();
  assert.strictEqual(report.level, 'good');
  assert.deepStrictEqual(report.reasons, []);
});

test('an error of the last 24 hours is a problem, an older one needs a look', () => {
  const recent = reportOf({ totals: { crashes: 2 }, crashes: [crash('2026-12-27T01:00:00Z')] });
  assert.deepStrictEqual(textsOf(recent), ['problem: 2 errors, the last one in the last 24 hours.']);
  const old = reportOf({ totals: { crashes: 1 }, crashes: [crash('2026-12-25T01:00:00Z', { count: 1 })] });
  assert.deepStrictEqual(textsOf(old), ['attention: 1 error, none in the last 24 hours.']);
});

test('where an error happened, also in the background', () => {
  const { crashes } = reportOf({ totals: { crashes: 3 }, crashes: [crash('2026-12-27T01:00:00Z'), crash('2026-12-27T01:00:00Z', { statusCode: null, method: null, path: null })] });
  assert.deepStrictEqual(crashes.map((error) => error.place), ['GET /profiles/{id}, 500', 'Background work']);
});

test('too many wrong passwords for one user need a look, a few do not', () => {
  const report = reportOf({
    totals: { wrongPasswords: 24 },
    accounts: [account('anna', 12, '2026-12-27T12:10:00Z'), account('ben', 5), account('carla', 4)],
  });
  assert.deepStrictEqual(textsOf(report), ['attention: 12 wrong passwords for anna, who is locked now.', 'attention: 5 wrong passwords for ben.']);
  assert.strictEqual(report.accounts[2].wrongPasswords, 4);
});

test('strangers: guessed users, many passwords and too many requests', () => {
  const report = reportOf({
    totals: { unknownLogins: 10, fullDays: 1 },
    clients: [client({ wrongPasswords: 9 }), client({ tooManyRequests: 3, turnedAway: 40 })],
  });
  assert.deepStrictEqual(textsOf(report), [
    'attention: 10 tries to sign in as somebody who has no login.',
    'attention: 1 address tried many passwords.',
    'attention: 1 address was stopped for too many requests.',
    'attention: So many requests on 1 day that not all were written down.',
  ]);
  assert.deepStrictEqual(report.clients.map(({ deeds, place }) => [deeds.join(', '), place]), [
    ['9 wrong passwords', 'Portugal'],
    ['stopped for too many requests, 40 requests turned away', 'Portugal'],
  ]);
});

test('an address that only tries out addresses is listed, and is no reason to look', () => {
  const report = reportOf({ clients: [client({ turnedAway: 60 })] });
  assert.strictEqual(report.level, 'good');
  assert.strictEqual(report.clients.length, 1);
});

test('only the days on which something happened, the latest first', () => {
  const day = (date, crashes, wrongPasswords) => ({ day: date, requests: 100, crashes, refusals: 5, wrongPasswords });
  const { eventfulDays } = reportOf({ timeline: [day('2026-12-24', 1, 0), day('2026-12-25', 0, 0), day('2026-12-26', 0, 2)] });
  assert.deepStrictEqual(eventfulDays.map(({ day: date }) => date), ['2026-12-26', '2026-12-24']);
});
