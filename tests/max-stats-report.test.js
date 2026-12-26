// Max statistics: js/stats-report.js, and the map it needs (js/world-map.js, js/stats-map.js)
const { loadScripts, test, assert, assertNear } = require('./helpers');

const { MaxStatsReport, WorldMap, MaxStatsMap } = loadScripts(['js/world-map.js', 'js/stats-report.js', 'js/stats-map.js'], ['MaxStatsReport', 'WorldMap', 'MaxStatsMap']);

const NO_HOURS = Array(24).fill(0);

function place(details) {
  return { country: null, region: null, city: null, latitude: null, longitude: null, visits: 0, visitors: 0, requests: 0, otherRequests: 0, ...details };
}

function answer(details) {
  return { generatedAt: '2026-12-26T12:00:00Z', days: 1, totals: {}, timeline: [], hours: NO_HOURS, places: [], areas: [], systems: [], browsers: [], ...details };
}

function countryAt(latitude, longitude) {
  const { column, row } = WorldMap.place(latitude, longitude);
  const dot = WorldMap.dots.find((candidate) => candidate.column === Math.floor(column) && candidate.row === Math.floor(row));
  return dot ? WorldMap.COUNTRIES[dot.country][0] : null;
}

test('the map has every country, each with a dot, where it belongs', () => {
  const withDots = new Set(WorldMap.dots.map((dot) => dot.country));
  assert.deepStrictEqual(WorldMap.COUNTRIES.filter((_, index) => !withDots.has(index)), []);
  assert.strictEqual(countryAt(39.5, -99), 'United States');
  assert.strictEqual(countryAt(-15, -53), 'Brazil');
  assert.strictEqual(countryAt(-25, 134), 'Australia');
  assert.strictEqual(countryAt(46.8, 8.2), 'Switzerland');
  assert.strictEqual(countryAt(35, -40), null, 'the Atlantic');
});

test('a point on the map leads back to its coordinates', () => {
  const { column, row } = WorldMap.place(47.37, 8.55);
  const { latitude, longitude } = WorldMap.coordinates(column, row);
  assertNear(latitude, 47.37);
  assertNear(longitude, 8.55);
});

test('a place is on its coordinates, else in the middle of its country, else nowhere', () => {
  const { places } = MaxStatsReport.create(
    answer({
      places: [
        place({ country: 'Switzerland', region: 'Zurich', city: 'Zurich', latitude: 47.37, longitude: 8.55, visits: 3 }),
        place({ country: 'The Netherlands', visits: 1 }),
        place({ country: 'Atlantis' }),
        place({ otherRequests: 2 }),
      ],
    }),
    0,
  );
  assert.deepStrictEqual(places.map(({ name, detail }) => [name, detail]), [['Zurich', 'Switzerland'], ['The Netherlands', ''], ['Atlantis', ''], ['Unknown Place', '']]);
  assert.deepStrictEqual(places[0].position, { latitude: 47.37, longitude: 8.55 });
  assert.ok(Math.abs(places[1].position.latitude - 52.3) < 1);
  assert.strictEqual(places[2].position, null);
  assert.strictEqual(places[3].position, null);
});

test('zero degrees are coordinates too', () => {
  const { places } = MaxStatsReport.create(answer({ places: [place({ country: 'Ghana', latitude: 5.6, longitude: 0 })] }), 0);
  assert.deepStrictEqual(places[0].position, { latitude: 5.6, longitude: 0 });
});

test('a country counts the visits of all its cities; one with bots only does not light up', () => {
  const { countryShares } = MaxStatsReport.create(
    answer({
      places: [
        place({ country: 'Switzerland', city: 'Zurich', visits: 3 }),
        place({ country: 'Switzerland', city: 'Bern', visits: 1 }),
        place({ country: 'Portugal', city: 'Porto', visits: 2 }),
        place({ country: 'China', otherRequests: 90 }),
      ],
    }),
    0,
  );
  const byName = Object.fromEntries([...countryShares].map(([index, share]) => [WorldMap.COUNTRIES[index][0], share]));
  assert.deepStrictEqual(byName, { Switzerland: 1, Portugal: 0.5 });
});

test('hours are in the time of the user', () => {
  const hours = [...NO_HOURS];
  hours[23] = 5;
  assert.strictEqual(MaxStatsReport.busiestHour(MaxStatsReport.localHours(hours, -60)), 0, 'Zurich in winter');
  assert.strictEqual(MaxStatsReport.busiestHour(MaxStatsReport.localHours(hours, 300)), 18, 'New York in winter');
  assert.strictEqual(MaxStatsReport.busiestHour(NO_HOURS), null);
});

test('shares add up, and the last ones are put together', () => {
  const entries = [{ name: 'a', count: 5 }, { name: 'b', count: 3 }, { name: 'c', count: 1 }, { name: 'd', count: 1 }];
  assert.deepStrictEqual(MaxStatsReport.sharesOf(entries, 3), [{ name: 'a', count: 5, share: 0.5 }, { name: 'b', count: 3, share: 0.3 }, { name: 'Others', count: 2, share: 0.2 }]);
  assert.strictEqual(MaxStatsReport.sharesOf(entries, 4).length, 4);
  assert.deepStrictEqual(MaxStatsReport.sharesOf([]), []);
});

test('areas have the names Max gives them', () => {
  const { areas } = MaxStatsReport.create(answer({ areas: [{ name: 'game', count: 2 }, { name: 'accounts', count: 1 }] }), 0);
  assert.deepStrictEqual(areas.map(({ name }) => name), ['VAULTY', 'Accounts']);
});

test('at noon in London it is day there and night in the Pacific; the North Pole is dark in December', () => {
  const lightAt = MaxStatsMap.daylight(new Date('2026-12-21T12:00:00Z'));
  assert.strictEqual(lightAt(51.5, 0), 1);
  assert.ok(lightAt(0, 180) < 0.5);
  assert.ok(lightAt(83, 0) < 0.5);
  assert.strictEqual(MaxStatsMap.daylight(new Date('2026-06-21T00:00:00Z'))(80, 0), 1, 'midnight sun');
});
