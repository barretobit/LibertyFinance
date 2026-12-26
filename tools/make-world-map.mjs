// Draws the world of the statistics page: js/world-map.js, a grid of dots on land.
//
//   node tools/make-world-map.mjs <world.geo.json>
//
// The input is the public domain map of https://github.com/johan/world.geo.json (180 countries, by
// name). It is needed only to make the grid again: with more dots, or with countries renamed.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const COLUMNS = 240;
const NORTH = 83.5;
const SOUTH = -56;

// As GeoJS, which tells the API where a request came from, names them.
const NAMES = {
  'The Bahamas': 'Bahamas',
  'Czech Republic': 'Czechia',
  'Democratic Republic of the Congo': 'DR Congo',
  'East Timor': 'Timor-Leste',
  'Guinea Bissau': 'Guinea-Bissau',
  Macedonia: 'North Macedonia',
  'Republic of Serbia': 'Serbia',
  'Republic of the Congo': 'Congo Republic',
  Swaziland: 'Eswatini',
  'United Republic of Tanzania': 'Tanzania',
  'United States of America': 'United States',
  'West Bank': 'Palestine',
};

// The Miller projection, in degrees: like Mercator, but the far north stays small.
const heightOf = (latitude) => (Math.log(Math.tan(Math.PI / 4 + (0.4 * latitude * Math.PI) / 180)) * 1.25 * 180) / Math.PI;
const latitudeOf = (height) => ((Math.atan(Math.exp((height * Math.PI) / 180 / 1.25)) - Math.PI / 4) * 180) / Math.PI / 0.4;

const cell = 360 / COLUMNS;
const top = heightOf(NORTH);
const rows = Math.ceil((top - heightOf(SOUTH)) / cell);

const countries = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  .features.filter((feature) => feature.id !== 'ATA')
  .map(({ properties, geometry }) => {
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    return { name: NAMES[properties.name] || properties.name, polygons, center: centerOf(polygons) };
  });

function isInside([longitude, latitude], ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [x, y] = ring[index];
    const [previousX, previousY] = ring[previous];
    if (y > latitude !== previousY > latitude && longitude < ((previousX - x) * (latitude - y)) / (previousY - y) + x) inside = !inside;
  }
  return inside;
}

// The middle of the largest part: for France the mainland, not a point in the Atlantic.
function centerOf(polygons) {
  const parts = polygons.map(([ring]) => {
    let area = 0;
    let x = 0;
    let y = 0;
    for (let index = 0; index < ring.length - 1; index++) {
      const cross = ring[index][0] * ring[index + 1][1] - ring[index + 1][0] * ring[index][1];
      area += cross / 2;
      x += (ring[index][0] + ring[index + 1][0]) * cross;
      y += (ring[index][1] + ring[index + 1][1]) * cross;
    }
    return { area: Math.abs(area), center: [y / (6 * area), x / (6 * area)] };
  });
  return parts.sort((one, other) => other.area - one.area)[0].center.map((degrees) => Math.round(degrees * 10) / 10);
}

const grid = Array.from({ length: rows }, (_, row) =>
  Array.from({ length: COLUMNS }, (_, column) => {
    const point = [-180 + (column + 0.5) * cell, latitudeOf(top - (row + 0.5) * cell)];
    return countries.findIndex(({ polygons }) => polygons.some(([outline, ...holes]) => isInside(point, outline) && !holes.some((hole) => isInside(point, hole))));
  }),
);

// A country too small for a dot of its own takes the nearest one to its middle that is sea, or that
// its neighbour can spare.
countries.forEach(({ center: [latitude, longitude] }, country) => {
  const all = grid.flat();
  if (all.includes(country)) return;
  const canGive = (owner) => owner === -1 || all.indexOf(owner) !== all.lastIndexOf(owner);
  const distanceTo = (index) => Math.hypot((index % COLUMNS) + 0.5 - (longitude + 180) / cell, Math.floor(index / COLUMNS) + 0.5 - (top - heightOf(latitude)) / cell);
  const nearest = [...all.keys()].filter((index) => canGive(all[index])).reduce((best, index) => (distanceTo(index) < distanceTo(best) ? index : best));
  grid[Math.floor(nearest / COLUMNS)][nearest % COLUMNS] = country;
});

// A row as runs: "5" is five times sea, "3:12" three dots of country 12.
const packed = grid.map((row) => {
  const runs = [];
  for (const country of row) {
    const last = runs[runs.length - 1];
    if (last && last.country === country) last.length++;
    else runs.push({ country, length: 1 });
  }
  if (runs[runs.length - 1].country === -1) runs.pop();
  return runs.map(({ country, length }) => (country === -1 ? String(length) : length + ':' + country)).join(' ');
});

const target = fileURLToPath(new URL('../js/world-map.js', import.meta.url));
writeFileSync(
  target,
  `/* ===== The world in dots (js/world-map.js) =====
 *
 * Made by tools/make-world-map.mjs: do not change it by hand. The dots sit on a square grid over a
 * map in the Miller projection, from ${NORTH}\u00b0 north to ${-SOUTH}\u00b0 south.
 *
 *   COUNTRIES  [name, latitude, longitude of its middle]
 *   dots       [{ column, row, country (index in COUNTRIES), latitude, longitude }]
 *   place(latitude, longitude)  where a point is, in columns and rows (with a fraction)
 *   coordinates(column, row)    the other way round: { latitude, longitude }
 */

const WorldMap = (() => {
  const COLUMNS = ${COLUMNS};
  const ROWS = ${rows};
  const CELL = 360 / COLUMNS;
  const DEGREES = 180 / Math.PI;

  const COUNTRIES = [
${countries.map(({ name, center }) => '    ' + JSON.stringify([name, ...center]) + ',').join('\n')}
  ];

  // A row as runs: "5" is five times sea, "3:12" three dots of country 12.
  const LAND = [
${packed.map((row) => "    '" + row + "',").join('\n')}
  ];

  function heightOf(latitude) {
    return Math.log(Math.tan(Math.PI / 4 + (0.4 * latitude) / DEGREES)) * 1.25 * DEGREES;
  }

  const TOP = heightOf(${NORTH});

  function place(latitude, longitude) {
    return { column: (longitude + 180) / CELL, row: (TOP - heightOf(latitude)) / CELL };
  }

  function coordinates(column, row) {
    const height = TOP - row * CELL;
    return { latitude: ((Math.atan(Math.exp(height / DEGREES / 1.25)) - Math.PI / 4) * DEGREES) / 0.4, longitude: column * CELL - 180 };
  }

  const dots = LAND.flatMap((runs, row) => {
    const found = [];
    let column = 0;
    for (const run of runs.split(' ')) {
      const [length, country] = run.split(':').map(Number);
      if (country !== undefined) {
        for (let step = 0; step < length; step++) found.push({ column: column + step, row, country, ...coordinates(column + step + 0.5, row + 0.5) });
      }
      column += length;
    }
    return found;
  });

  return { COLUMNS, ROWS, COUNTRIES, dots, place, coordinates };
})();
`,
);
console.log(target + ': ' + COLUMNS + ' x ' + rows + ', ' + grid.flat().filter((country) => country !== -1).length + ' dots, ' + countries.length + ' countries');
