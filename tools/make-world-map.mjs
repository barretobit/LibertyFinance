// Draws the world of the statistics page: js/world-map.js, the outlines of all countries.
//
//   node tools/make-world-map.mjs <countries-50m.json>
//
// The input is https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json: the public domain map
// of Natural Earth (1:50 million) as TopoJSON, where neighbours share the line between them. It is
// needed only to make the outlines again: finer, or with countries renamed.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const NORTH = 83.7;
const SOUTH = -56;
// All in degrees of longitude, as wide as they are on the map. The grid the points sit on, how far a
// line may be off, and the smallest island that is drawn.
const GRID = 0.04;
const TOLERANCE = 0.045;
const SMALLEST_ISLAND = 0.03;
// Half the size of a country that is smaller than that.
const SMALLEST_COUNTRY = 0.12;

// As GeoJS, which tells the API where a request came from, names them.
const NAMES = {
  'Antigua and Barb.': 'Antigua and Barbuda',
  'Ashmore and Cartier Is.': 'Ashmore and Cartier Islands',
  'Bosnia and Herz.': 'Bosnia and Herzegovina',
  'Br. Indian Ocean Ter.': 'British Indian Ocean Territory',
  'British Virgin Is.': 'British Virgin Islands',
  'Cayman Is.': 'Cayman Islands',
  'Central African Rep.': 'Central African Republic',
  Congo: 'Congo Republic',
  'Cook Is.': 'Cook Islands',
  "Côte d'Ivoire": 'Ivory Coast',
  'Dem. Rep. Congo': 'DR Congo',
  'Dominican Rep.': 'Dominican Republic',
  'Eq. Guinea': 'Equatorial Guinea',
  eSwatini: 'Eswatini',
  'Faeroe Is.': 'Faroe Islands',
  'Falkland Is.': 'Falkland Islands',
  'Fr. Polynesia': 'French Polynesia',
  'Fr. S. Antarctic Lands': 'French Southern Territories',
  'Heard I. and McDonald Is.': 'Heard and McDonald Islands',
  'Indian Ocean Ter.': 'Indian Ocean Territories',
  Macedonia: 'North Macedonia',
  'Marshall Is.': 'Marshall Islands',
  'N. Cyprus': 'Northern Cyprus',
  'N. Mariana Is.': 'Northern Mariana Islands',
  'Pitcairn Is.': 'Pitcairn Islands',
  'S. Geo. and the Is.': 'South Georgia and the South Sandwich Islands',
  'S. Sudan': 'South Sudan',
  'Solomon Is.': 'Solomon Islands',
  'St-Barthélemy': 'Saint Barthélemy',
  'St-Martin': 'Saint Martin',
  'St. Kitts and Nevis': 'St Kitts and Nevis',
  'St. Pierre and Miquelon': 'Saint Pierre and Miquelon',
  'St. Vin. and Gren.': 'St Vincent and Grenadines',
  'Turks and Caicos Is.': 'Turks and Caicos Islands',
  'U.S. Virgin Is.': 'U.S. Virgin Islands',
  'United States of America': 'United States',
  Vatican: 'Vatican City',
  'W. Sahara': 'Western Sahara',
  'Wallis and Futuna Is.': 'Wallis and Futuna',
  Åland: 'Åland Islands',
};

// The Miller projection, in degrees: like Mercator, but the far north stays small.
const heightOf = (latitude) => (Math.log(Math.tan(Math.PI / 4 + (0.4 * latitude * Math.PI) / 180)) * 1.25 * 180) / Math.PI;
const latitudeOf = (height) => ((Math.atan(Math.exp((height * Math.PI) / 180 / 1.25)) - Math.PI / 4) * 180) / Math.PI / 0.4;
const TOP = heightOf(NORTH);

// ==================== The lines ====================

const topology = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { scale, translate } = topology.transform;

// The next points where the previous one left off: past the edge of the map (180 degrees), not at its
// other side.
function unroll(points, whole) {
  let shift = 0;
  return points.map(([x, y], index) => {
    if (index) shift -= Math.round((x - points[index - 1][0]) / whole) * whole;
    return [x + shift, y];
  });
}

// Every line as points of the map: from the left, from the top.
const lines = topology.arcs.map((arc) => {
  let x = 0;
  let y = 0;
  const points = arc.map(([stepX, stepY]) => {
    x += stepX;
    y += stepY;
    return [x * scale[0] + translate[0] + 180, TOP - heightOf(y * scale[1] + translate[1])];
  });
  return unroll(points, 360);
});

function distanceToLine([x, y], [startX, startY], [endX, endY]) {
  const length = (endX - startX) ** 2 + (endY - startY) ** 2;
  const share = length ? Math.min(1, Math.max(0, ((x - startX) * (endX - startX) + (y - startY) * (endY - startY)) / length)) : 0;
  return Math.hypot(x - startX - share * (endX - startX), y - startY - share * (endY - startY));
}

// Leaves out the points that are hardly off the line between their neighbours (Douglas and Peucker).
function simplify(points) {
  if (points.length < 3) return points;
  let farthest = 0;
  let distance = 0;
  for (let index = 1; index < points.length - 1; index++) {
    const candidate = distanceToLine(points[index], points[0], points[points.length - 1]);
    if (candidate > distance) [farthest, distance] = [index, candidate];
  }
  if (distance <= TOLERANCE) return [points[0], points[points.length - 1]];
  return [...simplify(points.slice(0, farthest + 1)).slice(0, -1), ...simplify(points.slice(farthest))];
}

const onGrid = (points) => points.map(([x, y]) => [Math.round(x / GRID), Math.round(y / GRID)]).filter(([x, y], index, all) => !index || x !== all[index - 1][0] || y !== all[index - 1][1]);
const simpleLines = lines.map((points) => onGrid(simplify(points)));

const lineAt = (source, reference) => (reference < 0 ? [...source[~reference]].reverse() : source[reference]);
const ringOf = (source, references, whole) => unroll(references.flatMap((reference, index) => lineAt(source, reference).slice(index ? 1 : 0)), whole);
const WHOLE = 360 / GRID;

// What of a closed line is left (side 1) or right (side -1) of an upright one, closed again.
function cut(ring, edge, side) {
  const isKept = ([x]) => (edge - x) * side >= 0;
  const kept = [];
  for (let index = 1; index < ring.length; index++) {
    const [from, to] = [ring[index - 1], ring[index]];
    if (isKept(from)) kept.push(from);
    if (isKept(from) !== isKept(to)) kept.push([edge, Math.round(from[1] + ((to[1] - from[1]) * (edge - from[0])) / (to[0] - from[0]))]);
  }
  return kept.length > 2 ? [...kept, kept[0]] : [];
}

// A part over the edge of the map (the east of Russia, Fiji) as pieces on both sides; null: it is not.
function piecesOf(ring) {
  const all = ring.map(([x]) => x);
  if (Math.min(...all) >= 0 && Math.max(...all) <= WHOLE) return null;
  return [-WHOLE, 0, WHOLE].map((shift) => cut(cut(ring.map(([x, y]) => [x + shift, y]), 0, -1), WHOLE, 1)).filter((piece) => piece.length);
}

// ==================== The countries ====================

function measure(ring) {
  let area = 0;
  let x = 0;
  let y = 0;
  for (let index = 0; index < ring.length - 1; index++) {
    const cross = ring[index][0] * ring[index + 1][1] - ring[index + 1][0] * ring[index][1];
    area += cross / 2;
    x += (ring[index][0] + ring[index + 1][0]) * cross;
    y += (ring[index][1] + ring[index + 1][1]) * cross;
  }
  return { area: Math.abs(area), middle: area ? [x / (6 * area), y / (6 * area)] : ring[0] };
}

function partsOf({ type, arcs }) {
  return (type === 'Polygon' ? [arcs] : arcs).map((rings) => ({ rings, ...measure(ringOf(lines, rings[0], 360)) }));
}

const parts = [];
for (const geometry of topology.objects.countries.geometries) {
  const { name } = geometry.properties;
  if (name === 'Antarctica') continue;
  const all = partsOf(geometry);
  // On this map a part of France, but GeoJS has it apart.
  const isGuiana = ({ middle: [x], area }) => name === 'France' && x > 125 && x < 130 && area > 1;
  if (name === 'France') parts.push({ name: 'French Guiana', all: all.filter(isGuiana) });
  parts.push({ name: NAMES[name] || name, all: all.filter((part) => !isGuiana(part)) });
}

const usedLines = [];
const newNumbers = new Map();
function useLine(reference) {
  const old = reference < 0 ? ~reference : reference;
  if (!newNumbers.has(old)) newNumbers.set(old, usedLines.push(simpleLines[old]) - 1);
  return reference < 0 ? ~newNumbers.get(old) : newNumbers.get(old);
}

const countries = parts
  .sort((one, other) => one.name.localeCompare(other.name, 'en'))
  .map(({ name, all }) => {
    const [largest] = [...all].sort((one, other) => other.area - one.area);
    const isDrawn = (references) => measure(ringOf(simpleLines, references, WHOLE)).area * GRID * GRID >= SMALLEST_ISLAND;
    const rings = all.flatMap((part) => part.rings.filter(isDrawn)).flatMap((references) => {
      const pieces = piecesOf(ringOf(simpleLines, references, WHOLE));
      return pieces ? pieces.map((piece) => [usedLines.push(piece) - 1]) : [references.map(useLine)];
    });
    const [x, y] = largest.middle;
    if (!rings.length) {
      const corners = [[-1, 0], [0, -1], [1, 0], [0, 1], [-1, 0]].map(([left, top]) => [x + left * SMALLEST_COUNTRY, y + top * SMALLEST_COUNTRY]);
      rings.push([usedLines.push(onGrid(corners)) - 1]);
    }
    // The middle of the largest part: for France the mainland, not a point in the Atlantic.
    return { name, latitude: latitudeOf(TOP - y), longitude: ((x + 360) % 360) - 180, rings };
  });

// ==================== The file ====================

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

// A number as letters, as in source maps: 5 bits each, the lowest first, the sign in the first one.
function lettersOf(number) {
  let rest = number < 0 ? (-number << 1) | 1 : number << 1;
  let letters = '';
  do {
    const bits = rest & 31;
    rest >>>= 5;
    letters += LETTERS[rest ? bits | 32 : bits];
  } while (rest);
  return letters;
}

const packedLines = usedLines.map((points) => points.map(([x, y], index) => lettersOf(x - (index ? points[index - 1][0] : 0)) + lettersOf(y - (index ? points[index - 1][1] : 0))).join(''));

// Lines of the file that are not endless.
const packedText = [];
for (const packed of packedLines) {
  if (!packedText.length || packedText[packedText.length - 1].length + packed.length > 160) packedText.push(packed);
  else packedText[packedText.length - 1] += ' ' + packed;
}

const round = (degrees) => Math.round(degrees * 100) / 100;
const target = fileURLToPath(new URL('../js/world-map.js', import.meta.url));
writeFileSync(
  target,
  `/* ===== The outlines of all countries (js/world-map.js) =====
 *
 * Made by tools/make-world-map.mjs from the public domain map of Natural Earth: do not change it by
 * hand. A map in the Miller projection, from ${NORTH}\u00b0 north to ${-SOUTH}\u00b0 south. Its unit is a degree of
 * longitude: it is WIDTH wide and HEIGHT high, 0 and 0 in the top left corner.
 *
 *   COUNTRIES  [name, latitude, longitude of its middle, ...]
 *   outlines() by country (as in COUNTRIES) its parts, each a closed line: [[[x, y], ...], ...].
 *              A part inside another one is a hole.
 *   place(latitude, longitude)  where a point is: { x, y }
 *   coordinates(x, y)           the other way round: { latitude, longitude }
 */

const WorldMap = (() => {
  const WIDTH = 360;
  const GRID = ${GRID};
  const DEGREES = 180 / Math.PI;
  const LETTERS = '${LETTERS}';

  // Then its parts, each as the LINES around it, one after the other. ~3: line 3 backwards.
  const COUNTRIES = [
${countries.map(({ name, latitude, longitude, rings }) => '    ' + JSON.stringify([name, round(latitude), round(longitude), rings]) + ',').join('\n')}
  ];

  // Neighbours share a line. Each is its first point and the steps to the next ones, on the GRID, in
  // letters of 5 bits as in source maps.
  const LINES = [
${packedText.map((text) => "    '" + text + "',").join('\n')}
  ];

  function heightOf(latitude) {
    return Math.log(Math.tan(Math.PI / 4 + (0.4 * latitude) / DEGREES)) * 1.25 * DEGREES;
  }

  const TOP = heightOf(${NORTH});
  const HEIGHT = TOP - heightOf(${SOUTH});

  function place(latitude, longitude) {
    return { x: longitude + 180, y: TOP - heightOf(latitude) };
  }

  function coordinates(x, y) {
    return { latitude: ((Math.atan(Math.exp((TOP - y) / DEGREES / 1.25)) - Math.PI / 4) * DEGREES) / 0.4, longitude: x - 180 };
  }

  function numbersOf(letters) {
    const numbers = [];
    let number = 0;
    let shift = 0;
    for (const letter of letters) {
      const bits = LETTERS.indexOf(letter);
      number |= (bits & 31) << shift;
      shift += 5;
      if (bits & 32) continue;
      numbers.push(number & 1 ? -(number >> 1) : number >> 1);
      number = 0;
      shift = 0;
    }
    return numbers;
  }

  function pointsOf(letters) {
    const steps = numbersOf(letters);
    const points = [];
    let x = 0;
    let y = 0;
    for (let index = 0; index < steps.length; index += 2) {
      x += steps[index];
      y += steps[index + 1];
      points.push([x * GRID, y * GRID]);
    }
    return points;
  }

  let known = null;

  function outlines() {
    if (known) return known;
    const lines = LINES.join(' ').split(' ').map(pointsOf);
    const lineAt = (number) => (number < 0 ? [...lines[~number]].reverse() : lines[number]);
    // Each line starts where the one before it ends.
    known = COUNTRIES.map(([, , , parts]) => parts.map((numbers) => numbers.flatMap((number, index) => lineAt(number).slice(index ? 1 : 0))));
    return known;
  }

  return { WIDTH, HEIGHT, COUNTRIES, outlines, place, coordinates };
})();
`,
);
console.log(target + ': ' + countries.length + ' countries, ' + usedLines.length + ' lines, ' + usedLines.reduce((sum, points) => sum + points.length, 0) + ' points');
