// The game in Max: figures, charts, option results and calls (max/js/game-*.js). The rules of the
// game are in the API and tested there.
const fs = require('fs');
const path = require('path');
const { loadScripts, assertNear, test, assert } = require('./helpers');

const FORMAT_FILES = ['max/js/format.js', 'max/js/game-format.js'];
const { GameFormat } = loadScripts(FORMAT_FILES, ['GameFormat']);
const { GameChart, GamePayoff } = loadScripts([...FORMAT_FILES, 'max/js/game-elements.js', 'max/js/game-chart.js', 'max/js/game-payoff.js'], ['GameChart', 'GamePayoff']);

test('years of living costs read as years, one year or months', () => {
  assert.strictEqual(GameFormat.years(8.44), '8.4 years');
  assert.strictEqual(GameFormat.years(0.998), '1 year');
  assert.strictEqual(GameFormat.years(1.04), '1 year');
  assert.strictEqual(GameFormat.years(0.42), '5 months');
  assert.strictEqual(GameFormat.years(0.08), '1 month');
});

test('a share too small to show has no sign', () => {
  assert.strictEqual(GameFormat.signedShare(0.0123), '+1.23%');
  assert.strictEqual(GameFormat.signedShare(0.000001), '0.00%');
});

test('ticks are round numbers inside the range', () => {
  assert.deepStrictEqual(GameChart.niceTicks(43700, 49400, 3), [44000, 46000, 48000]);
  assert.deepStrictEqual(GameChart.niceTicks(5, 5, 3), [5]);
});

test('an average starts once there are enough closes', () => {
  assert.deepStrictEqual(GameChart.movingAverage([1, 2, 3, 4], 3), [null, null, 2, 3]);
});

test('a line far from the prices does not flatten the chart', () => {
  const points = [{ close: 100 }, { close: 110 }];
  const near = GameChart.valueRange(points, false, [{ price: 114 }]);
  const far = GameChart.valueRange(points, false, [{ price: 300 }]);
  assert.ok(near.high > 114);
  assert.ok(far.high < 112);
});

const CALL = { kind: 'Call', strike: 100, premium: 4, units: 100, isWritten: false, shares: null };

test('a bought call loses the premium at most and gains without limit', () => {
  assertNear(GamePayoff.resultAt(CALL, 90), -400);
  assertNear(GamePayoff.resultAt(CALL, 110), 600);
  const { best, worst, breakEvens } = GamePayoff.outcomes(CALL);
  assert.strictEqual(best, null);
  assertNear(worst, -400);
  assert.strictEqual(breakEvens.length, 1);
  assertNear(breakEvens[0], 104);
});

test('a covered call has a best result, and the share can still fall to zero', () => {
  const { best, worst, breakEvens } = GamePayoff.outcomes({ ...CALL, isWritten: true, shares: { units: 100, averagePrice: 95 } });
  assertNear(best, 900);
  assertNear(worst, -9100);
  assert.strictEqual(breakEvens.length, 1);
  assertNear(breakEvens[0], 91);
});

test('a written put gains the premium at most', () => {
  const { best, worst, breakEvens } = GamePayoff.outcomes({ ...CALL, kind: 'Put', isWritten: true });
  assertNear(best, 400);
  assertNear(worst, -9600);
  assertNear(breakEvens[0], 96);
});

// answers: what each call does, in order: an answer, or an error to throw.
function gameApiWith(answers) {
  const calls = [];
  const ApiClient = { request: async (method, address, body) => {
    calls.push({ method, address, body });
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return answer;
  } };
  return { calls, GameApi: loadScripts(['max/js/game-api.js'], ['GameApi'], { ApiClient, crypto: globalThis.crypto }).GameApi };
}

const failure = (status) => Object.assign(new Error('failed'), { status });

test('an action that lost its connection is sent once more with the same id', async () => {
  const { calls, GameApi } = gameApiWith([failure(0), { id: 7 }]);
  assert.deepStrictEqual(await GameApi.cancelOrder(7, 3), { id: 7 });
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(calls[0].address, '/game/games/7/orders/3/cancel');
  assert.match(calls[0].body.requestId, /^[0-9a-f-]{36}$/);
  assert.strictEqual(calls[1].body.requestId, calls[0].body.requestId);
});

test('an action the server refused is not sent again, and the next one has its own id', async () => {
  const { calls, GameApi } = gameApiWith([failure(400), { id: 7 }]);
  await assert.rejects(GameApi.buyCar(7, 'dacia-sandero'));
  await GameApi.buyCar(7, 'dacia-sandero');
  assert.strictEqual(calls.length, 2);
  assert.notStrictEqual(calls[1].body.requestId, calls[0].body.requestId);
});

test('the game and the profiles do not know each other', () => {
  const folder = path.join(__dirname, '..', 'max', 'js');
  for (const file of fs.readdirSync(folder)) {
    const source = fs.readFileSync(path.join(folder, file), 'utf8');
    if (file.startsWith('game')) assert.ok(!/CurrentProfile|ApiClient\.(?!request\b|session|isSignedIn|logout)\w*(Profile|Portfolio|Account|Transaction|Goal|Debt)/.test(source), file + ' uses profile data');
    else assert.ok(!/\bGame(Api|Store|Trade)\b/.test(source), file + ' uses the game');
  }
});
