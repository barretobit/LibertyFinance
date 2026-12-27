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

const isInside = ({ x, y }, points) =>
  points.reduce((inside, [endX, endY], index) => {
    const [startX, startY] = points[index ? index - 1 : points.length - 1];
    return endY > y !== startY > y && x < ((startX - endX) * (y - endY)) / (startY - endY) + endX ? !inside : inside;
  }, false);

// Inside an odd number of parts: one in a hole is not in the country.
function countryAt(latitude, longitude) {
  const point = WorldMap.place(latitude, longitude);
  const country = WorldMap.outlines().findIndex((parts) => parts.filter((points) => isInside(point, points)).length % 2 === 1);
  return country === -1 ? null : WorldMap.COUNTRIES[country][0];
}

test('the map has every country, each with an outline that is closed', () => {
  const outlines = WorldMap.outlines();
  assert.strictEqual(outlines.length, WorldMap.COUNTRIES.length);
  outlines.forEach((parts, country) => {
    assert.ok(parts.length > 0, WorldMap.COUNTRIES[country][0]);
    for (const points of parts) assert.deepStrictEqual(points[0], points[points.length - 1], WorldMap.COUNTRIES[country][0]);
  });
});

test('no outline runs across the map: Russia and Fiji are cut where the world ends', () => {
  for (const [x, y] of WorldMap.outlines().flat(2)) assert.ok(x >= -0.001 && x <= WorldMap.WIDTH + 0.001 && y >= -0.1, x + ' ' + y);
  WorldMap.outlines().forEach((parts, country) => {
    for (const points of parts) points.slice(1).forEach(([x], index) => assert.ok(Math.abs(x - points[index][0]) < 100, WorldMap.COUNTRIES[country][0]));
  });
  assert.strictEqual(countryAt(66, -173), 'Russia');
  assert.strictEqual(countryAt(66, 178), 'Russia');
  assert.strictEqual(countryAt(66.5, -110), 'Canada');
  assert.strictEqual(countryAt(68, 0), null);
});

test('cities are in their country, also near a border', () => {
  const cities = [
    ['Switzerland', 46.95, 7.45], // Bern
    ['Switzerland', 47.55, 7.58], // Basel
    ['Switzerland', 46.2, 6.15], // Geneva
    ['Liechtenstein', 47.14, 9.52],
    ['Portugal', 41.15, -8.61], // Porto
    ['United Kingdom', 51.5, -0.13],
    ['United States', 25.8, -80.2], // Miami
    ['Japan', 35.7, 139.7],
    ['Singapore', 1.35, 103.8],
    ['Russia', 55.75, 37.6], // Moscow
    ['Fiji', -17.8, 178],
    ['Lesotho', -29.5, 28.2],
    ['South Africa', -26.2, 28.05],
    ['French Guiana', 4.6, -52.6],
  ];
  for (const [country, latitude, longitude] of cities) assert.strictEqual(countryAt(latitude, longitude), country);
  assert.strictEqual(countryAt(35, -40), null, 'the Atlantic');
});

test('a point on the map leads back to its coordinates', () => {
  const { x, y } = WorldMap.place(47.37, 8.55);
  const { latitude, longitude } = WorldMap.coordinates(x, y);
  assertNear(latitude, 47.37);
  assertNear(longitude, 8.55);
});

test('zooming keeps the point under the pointer, and stays inside the world', () => {
  const [width, height] = [720, 354];
  const world = { zoom: 1, x: WorldMap.WIDTH / 2, y: WorldMap.HEIGHT / 2 };
  const pointUnder = (view, left, top) => {
    const scale = Math.min(width / WorldMap.WIDTH, height / WorldMap.HEIGHT) * view.zoom;
    return [view.x + (left - width / 2) / scale, view.y + (top - height / 2) / scale];
  };
  const near = MaxStatsMap.zoomView(world, 4, 300, 120, width, height);
  assert.strictEqual(near.zoom, 4);
  pointUnder(world, 300, 120).forEach((value, index) => assertNear(pointUnder(near, 300, 120)[index], value));
  assert.deepStrictEqual(MaxStatsMap.zoomView(near, 0.01, 0, 0, width, height), world);
  assert.strictEqual(MaxStatsMap.zoomView(near, 1000, 0, 0, width, height).zoom, MaxStatsMap.MAXIMUM_ZOOM);
  const corner = MaxStatsMap.limitView({ zoom: 4, x: -500, y: 9999 }, width, height);
  assertNear(pointUnder(corner, 0, 0)[0], 0);
  assertNear(pointUnder(corner, 0, height)[1], WorldMap.HEIGHT);
});

test('a flight starts and ends where it should', () => {
  const from = { zoom: 1, x: 180, y: 88 };
  const to = { zoom: 8, x: 188, y: 60 };
  for (const [share, view] of [[0, from], [1, to]]) {
    const between = MaxStatsMap.viewBetween(from, to, share);
    for (const name of ['zoom', 'x', 'y']) assertNear(between[name], view[name]);
  }
  assertNear(MaxStatsMap.viewBetween(to, { ...to, x: 200 }, 0.5).x, 194);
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

test('of a place that is only a country the coordinates are not used, and it says so', () => {
  const { places } = MaxStatsReport.create(
    answer({
      places: [
        place({ country: 'France', latitude: 48.86, longitude: 2.34 }),
        place({ country: 'France', city: 'Lyon', latitude: 45.76, longitude: 4.84 }),
        place({ country: 'Atlantis', latitude: 31, longitude: -24 }),
      ],
    }),
    0,
  );
  assert.ok(Math.abs(places[0].position.latitude - 46.6) < 1);
  assert.deepStrictEqual(places[1].position, { latitude: 45.76, longitude: 4.84 });
  assert.deepStrictEqual(places[2].position, { latitude: 31, longitude: -24 }, 'better than nowhere');
  assert.deepStrictEqual(places.map(({ isExact }) => isExact), [false, true, false]);
});

test('zero degrees are coordinates too', () => {
  const { places } = MaxStatsReport.create(answer({ places: [place({ country: 'Ghana', city: 'Tema', latitude: 5.6, longitude: 0 })] }), 0);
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
