// Makes Max's app icons: a terminal prompt, a green dollar sign and a block cursor, on an old
// green screen with scanlines. The same look as Max's pages (css/app.css: #050505 background,
// a green glow behind, #33ff33 accent, CRT scanlines). No dependencies: the shapes are
// distance fields, written as PNG with node:zlib.
//   node max/tools/make-icons.mjs
//
// Each app icon is a full opaque square: iOS wants opaque touch icons, and Android crops
// "maskable" icons to its own shape (circle, squircle...). The prompt and its glow stay
// inside the maskable safe zone, a centered circle of 80% of the width.
// The favicon has its own round corners, see-through outside them: browsers show it as it is.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..');

const BACKGROUND = [5, 5, 5]; // #050505, the page background
const BACKGROUND_GLOW = [18, 46, 18]; // the green glow in the middle of the page
const ACCENT = [51, 255, 51]; // #33ff33, the accent

// Sizes are fractions of the icon's width.
const SIGN_CENTER_X = 0.42; // the dollar sign and the cursor together sit in the middle
const SIGN_SCALE = 0.9;
const STROKE_RADIUS = 0.037; // half the width of the sign's line
const CURSOR = { left: 0.664, top: 0.536, right: 0.776, bottom: 0.726, radius: 0.01 }; // on the sign's baseline
const GLOW_REACH = 0.042; // how far the glow fades out past the shapes
const GLOW_STRENGTH = 0.42; // the glow right beside a line
const SCANLINES = 40; // scanline pairs from top to bottom
const SCANLINE_DEPTH_BACKGROUND = 0.3; // how much darker the dark half of a scanline is
const SCANLINE_DEPTH_SIGN = 0.1; // less on the sign and cursor, so they stay sharp when small
const VIGNETTE_DEPTH = 0.45; // the corners of the screen, darker
const FAVICON_SIZE = 96; // sharp in a tab on any screen
const FAVICON_CORNERS = { left: 0, top: 0, right: 1, bottom: 1, radius: 0.24 };

// ==================== PNG ====================

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

// pixels: 3 bytes each (RGB, opaque), or 4 with hasAlpha (RGB and how solid it is).
export function encodePng(width, height, pixels, hasAlpha = false) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = hasAlpha ? 6 : 2; // RGBA or RGB
  const rowLength = width * (hasAlpha ? 4 : 3);
  const raw = Buffer.alloc((rowLength + 1) * height);
  for (let row = 0; row < height; row++) {
    raw[row * (rowLength + 1)] = 0; // filter: none
    pixels.copy(raw, row * (rowLength + 1) + 1, row * rowLength, (row + 1) * rowLength);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ==================== Shapes ====================

const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
const mix = (from, to, amount) => from.map((channel, index) => channel + (to[index] - channel) * amount);

function smoothStep(edgeFrom, edgeTo, value) {
  const amount = clamp((value - edgeFrom) / (edgeTo - edgeFrom), 0, 1);
  return amount * amount * (3 - 2 * amount);
}

// Points along an arc, in degrees, clockwise on screen (y grows downward).
function arcPoints(centerX, centerY, radius, startDegrees, endDegrees) {
  const points = [];
  const steps = Math.max(2, Math.ceil(Math.abs(endDegrees - startDegrees) / 4));
  for (let step = 0; step <= steps; step++) {
    const angle = ((startDegrees + ((endDegrees - startDegrees) * step) / steps) * Math.PI) / 180;
    points.push([centerX + radius * Math.cos(angle), centerY + radius * Math.sin(angle)]);
  }
  return points;
}

function toSegments(points) {
  const segments = [];
  for (let index = 1; index < points.length; index++) segments.push([points[index - 1], points[index]]);
  return segments;
}

// The dollar sign as line segments, in the same shape as the Liberty Finance logo: an S of
// straight lines and half circles, with short hooks at both ends, and a bar straight through it.
function dollarSign(centerX, centerY, scale) {
  const bowlRadius = 0.105 * scale;
  const halfStraight = 0.07 * scale; // the straight top, middle and bottom lines reach this far from the center
  const left = centerX - halfStraight;
  const right = centerX + halfStraight;
  const top = centerY - 2 * bowlRadius;
  const bottom = centerY + 2 * bowlRadius;

  const sLine = [
    ...arcPoints(right, top + bowlRadius, bowlRadius, 10, -90), // top right hook, up to the top line
    ...arcPoints(left, top + bowlRadius, bowlRadius, -90, -270), // top line, then the upper bowl round the left
    ...arcPoints(right, bottom - bowlRadius, bowlRadius, -90, 90), // middle line, then the lower bowl round the right
    ...arcPoints(left, bottom - bowlRadius, bowlRadius, 90, 190), // bottom line, then the bottom left hook
  ];
  const bar = [
    [centerX, top - 0.075 * scale],
    [centerX, bottom + 0.075 * scale],
  ];
  return [...toSegments(sLine), ...toSegments(bar)];
}

function distanceToSegment(x, y, [[startX, startY], [endX, endY]]) {
  const deltaX = endX - startX;
  const deltaY = endY - startY;
  const lengthSquared = deltaX * deltaX + deltaY * deltaY || 1;
  const along = clamp(((x - startX) * deltaX + (y - startY) * deltaY) / lengthSquared, 0, 1);
  return Math.hypot(x - startX - along * deltaX, y - startY - along * deltaY);
}

// Negative inside the rectangle.
function distanceToRoundRectangle(x, y, { left, top, right, bottom, radius }) {
  const halfWidth = (right - left) / 2 - radius;
  const halfHeight = (bottom - top) / 2 - radius;
  const offsetX = Math.abs(x - (left + right) / 2) - halfWidth;
  const offsetY = Math.abs(y - (top + bottom) / 2) - halfHeight;
  return Math.hypot(Math.max(offsetX, 0), Math.max(offsetY, 0)) + Math.min(Math.max(offsetX, offsetY), 0) - radius;
}

// ==================== Glow ====================

// The sign's glow is the light of points all along its lines, added up: it stays smooth where
// lines meet (a glow from the nearest line only shows creases there). The cursor is a convex
// block, so its distance alone gives a smooth glow.
const GLOW_SPACING = 0.004;

function pointsAlong(segments, spacing) {
  const points = [];
  for (const [[startX, startY], [endX, endY]] of segments) {
    const steps = Math.max(1, Math.round(Math.hypot(endX - startX, endY - startY) / spacing));
    for (let step = 0; step < steps; step++) points.push([startX + ((endX - startX) * step) / steps, startY + ((endY - startY) * step) / steps]);
  }
  return points;
}

function lightOfPoints(x, y, points) {
  let light = 0;
  for (const [pointX, pointY] of points) light += Math.exp(-Math.hypot(x - pointX, y - pointY) / GLOW_REACH);
  return light;
}

// The light of the points just outside a long straight line.
function lightBesideStraightLine() {
  let light = 0;
  for (let step = -400; step <= 400; step++) light += Math.exp(-Math.hypot(STROKE_RADIUS, step * GLOW_SPACING) / GLOW_REACH);
  return light;
}

// ==================== Painting ====================

// The icon as RGB bytes, `size` pixels square.
export function renderIcon(size) {
  const segments = dollarSign(SIGN_CENTER_X, 0.5, SIGN_SCALE);
  const lightPoints = pointsAlong(segments, GLOW_SPACING);
  // The glow is 1 - e^(-light): GLOW_STRENGTH beside a line or the cursor, never quite solid
  // where much light adds up (inside the bowls, where lines cross).
  const glowAtEdge = -Math.log(1 - GLOW_STRENGTH);
  const signLightScale = glowAtEdge / lightBesideStraightLine();

  const rgb = Buffer.alloc(size * size * 3);
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const x = (column + 0.5) / size;
      const y = (row + 0.5) / size;

      // The screen: dark, a soft green glow in the middle, darker corners.
      const fromCenter = Math.hypot(x - 0.5, y - 0.5);
      let color = mix(BACKGROUND_GLOW, BACKGROUND, smoothStep(0.04, 0.6, fromCenter));
      color = color.map((channel) => channel * (1 - VIGNETTE_DEPTH * smoothStep(0.42, 0.72, fromCenter)));

      let signDistance = Infinity;
      for (const segment of segments) signDistance = Math.min(signDistance, distanceToSegment(x, y, segment));
      signDistance -= STROKE_RADIUS;
      const cursorDistance = distanceToRoundRectangle(x, y, CURSOR);

      const light = signLightScale * lightOfPoints(x, y, lightPoints) + glowAtEdge * Math.exp(-Math.max(0, cursorDistance) / GLOW_REACH);
      color = mix(color, ACCENT, 1 - Math.exp(-light));

      // The shapes, anti-aliased over one pixel.
      const coverage = clamp(0.5 - Math.min(signDistance, cursorDistance) * size, 0, 1);
      color = mix(color, ACCENT, coverage);

      // Scanlines: a smooth wave rather than hard bands, so small icons show no stripes or moiré.
      const scanline = 0.5 - 0.5 * Math.cos(2 * Math.PI * SCANLINES * y);
      const scanlineDepth = SCANLINE_DEPTH_BACKGROUND + (SCANLINE_DEPTH_SIGN - SCANLINE_DEPTH_BACKGROUND) * coverage;
      color = color.map((channel) => channel * (1 - scanlineDepth * scanline));

      const offset = (row * size + column) * 3;
      for (let channel = 0; channel < 3; channel++) rgb[offset + channel] = Math.round(clamp(color[channel], 0, 255));
    }
  }
  return rgb;
}

// The icon as RGBA bytes with round corners, anti-aliased over one pixel.
export function renderFavicon(size) {
  const rgb = renderIcon(size);
  const rgba = Buffer.alloc(size * size * 4);
  for (let index = 0; index < size * size; index++) {
    const x = ((index % size) + 0.5) / size;
    const y = (Math.floor(index / size) + 0.5) / size;
    rgb.copy(rgba, index * 4, index * 3, index * 3 + 3);
    rgba[index * 4 + 3] = Math.round(255 * clamp(0.5 - distanceToRoundRectangle(x, y, FAVICON_CORNERS) * size, 0, 1));
  }
  return rgba;
}

// ==================== Write ====================

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const icons = [180, 192, 512].map((size) => ['icons/icon-' + size + '.png', encodePng(size, size, renderIcon(size))]);
  icons.push(['icons/favicon-' + FAVICON_SIZE + '.png', encodePng(FAVICON_SIZE, FAVICON_SIZE, renderFavicon(FAVICON_SIZE), true)]);
  for (const [relativePath, png] of icons) {
    const fullPath = join(MAX_FOLDER, relativePath);
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, png);
    console.log(relativePath + '  ' + png.length + ' bytes');
  }
}
