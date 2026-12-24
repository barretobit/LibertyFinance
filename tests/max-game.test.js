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

test('an amount drops its cents from 10,000 on, and where a currency has none', () => {
  assert.strictEqual(GameFormat.amountOf(1234.5, 'EUR'), '1,234.50');
  assert.strictEqual(GameFormat.amountOf(-12345.67, 'EUR'), '-12,346');
  assert.strictEqual(GameFormat.amountOf(1234.5, 'JPY'), GameFormat.money(1234.5, 'JPY').replace('JPY ', ''));
});

// The formats with these settings on.
function formatsWith(settings) {
  const MaxPreferences = { current: () => settings, CHOICES: { numbers: [{ id: 'apostrophe', group: '’', decimal: '.' }, { id: 'point', group: '.', decimal: ',' }] } };
  return loadScripts(FORMAT_FILES, ['GameFormat'], { MaxPreferences }).GameFormat;
}

test('the numbers of the game follow the settings', () => {
  const format = formatsWith({ numbers: 'point', cents: 'never' });
  assert.strictEqual(format.money(1234.56, 'EUR'), 'EUR 1.235');
  assert.strictEqual(format.money(0.4, 'EUR', { sign: true }), 'EUR 0');
  assert.strictEqual(format.price(1234.5), '1.234,50', 'a price keeps its decimals');
  assert.strictEqual(format.years(1.01), '1 year');
  assert.strictEqual(format.share(0.28, 1, 0), '28%');
  assert.strictEqual(GameFormat.money(1234.56, 'EUR', { sign: true }), '+EUR 1,234.56');
  assert.strictEqual(GameFormat.money(1234.56, 'EUR', { cents: false }), 'EUR 1,235');
});

test('the texts of the server follow the settings too', () => {
  const texts = ['Bought 1.5 VT at USD 1,103.07, costs USD 4.00', 'Sold short 40 SHEL.L at GBP 25.00, gain EUR 12.50', 'Order placed: sell 10 IBM 21 Jan 2028 200 put', 'Order placed: buy 5 AAPL, stop USD 190.00 limit USD 193.61', 'Exchanged USD 1,500.00 into EUR', 'Expired worthless: 2 AAPL 21 Jan 2028 200 put', 'Bought: First flat, to live in'];
  for (const text of texts) assert.strictEqual(GameFormat.serverText(text), text);
  assert.strictEqual(formatsWith({ numbers: 'apostrophe' }).serverText(texts[0]), 'Bought 1.5 VT at USD 1’103.07, costs USD 4.00');
  assert.strictEqual(formatsWith({ numbers: 'point', cents: 'never' }).serverText(texts[0]), 'Bought 1,5 VT at USD 1.103,07, costs USD 4');
});

test('labels of the game are written as in a sentence: the look decides about capitals', () => {
  const folder = path.join(__dirname, '..', 'max', 'js');
  for (const file of fs.readdirSync(folder).filter((name) => /^game.*\.js$/.test(name))) {
    const text = fs.readFileSync(path.join(folder, file), 'utf8');
    assert.ok(!text.includes('.toUpperCase()'), file + ' writes capitals');
    const shouted = [...text.matchAll(/(?:text|label|title|action): '([^'a-z]*[A-Z]{3,}[^'a-z]*)'/g)].map((match) => match[1]);
    assert.deepStrictEqual(shouted, [], file);
  }
});

test('every table of the game is in a box that scrolls, so that none leaves its panel', () => {
  const folder = path.join(__dirname, '..', 'max', 'js');
  const styles = fs.readFileSync(path.join(folder, '..', 'css', 'game.css'), 'utf8');
  assert.match(styles, /\.game-table-box \{[^}]*overflow-x: auto/);
  const using = fs.readdirSync(folder).filter((file) => /^game.*\.js$/.test(file) && file !== 'game-elements.js' && /[\s(,]table\(\[/.test(fs.readFileSync(path.join(folder, file), 'utf8')));
  assert.deepStrictEqual(using, ['game-portfolio.js', 'game-ranking.js', 'game-trade.js', 'game.js']);
  // The tables of game-trade.js go into the detail of an asset, which scrolls by itself, and into the portfolio.
  for (const file of using.filter((name) => name !== 'game-trade.js')) assert.ok(fs.readFileSync(path.join(folder, file), 'utf8').includes('game-table-box'), file);
});

test('ticks are round numbers inside the range', () => {
  assert.deepStrictEqual(GameChart.niceTicks(43700, 49400, 3), [44000, 46000, 48000]);
  assert.deepStrictEqual(GameChart.niceTicks(5, 5, 3), [5]);
});

test('an average starts once there are enough closes', () => {
  assert.deepStrictEqual(GameChart.movingAverage([1, 2, 3, 4], 3), [null, null, 2, 3]);
});

test('every exchange has a flag that exists and is kept for offline, crypto and metals have none', () => {
  const { GameFlags } = loadScripts(['max/js/game-flags.js'], ['GameFlags']);
  const serviceWorker = fs.readFileSync(path.join(__dirname, '..', 'max/sw.js'), 'utf8');
  const files = GameFlags.exchanges.map((exchange) => GameFlags.of(exchange).file);
  for (const file of files) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'max', file)), file + ' does not exist');
    assert.ok(serviceWorker.includes("'" + file + "'"), 'sw.js does not list ' + file);
  }
  assert.strictEqual(GameFlags.of('Tokyo').country, 'Japan');
  assert.strictEqual(GameFlags.of('Around the clock'), null);
});

test('a period starts on the same day of an earlier month, or on its last day', () => {
  assert.strictEqual(GameChart.monthsBefore('2026-12-23', 1), '2026-11-23');
  assert.strictEqual(GameChart.monthsBefore('2026-05-31', 3), '2026-02-28');
  assert.strictEqual(GameChart.monthsBefore('2024-02-29', 12), '2023-02-28');
  assert.strictEqual(GameChart.monthsBefore('2026-01-15', 120), '2016-01-15');
});

test('a period is measured from the last close on or before its first day', () => {
  const points = ['2026-11-19', '2026-11-20', '2026-11-24', '2026-12-23'].map((day) => ({ day }));
  // 23 November had no price: the close of the 20th counts.
  assert.deepStrictEqual({ ...GameChart.periodStart(points, 1) }, { index: 1, isWhole: true });
  assert.deepStrictEqual({ ...GameChart.periodStart(points, 3) }, { index: 0, isWhole: false });
  assert.deepStrictEqual({ ...GameChart.periodStart([], 3) }, { index: 0, isWhole: false });
});

test('a value that is zero or a debt has no growth', () => {
  assertNear(GameChart.growth(110, 100), 0.1);
  assert.strictEqual(GameChart.growth(-90, -100), null);
  assert.strictEqual(GameChart.growth(5, 0), null);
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
