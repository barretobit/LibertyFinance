/* ===== The world map of the statistics page (js/stats-map.js) =====
 *
 * Draws on a canvas, back to front:
 *   - the land in dots (js/world-map.js): countries with visits in the accent, where it is night now
 *     darker, and a beam that goes over them
 *   - a line from the busiest places to the server, with a light that travels along it
 *   - the places: a circle for visits, a diamond where only programs and bots came from
 *
 * The colours come from the look picked in the settings. The land is drawn once and kept: only what
 * moves is drawn for every frame. Nothing moves while the map is out of view, or when the settings
 * or the device ask for less movement.
 *
 *   MaxStatsMap.create(canvas, { onPoint })  onPoint(index of a place or null, its left, its top)
 *     .show(report)      js/stats-report.js
 *     .highlight(index)  marks a place; null: none
 */

const MaxStatsMap = (() => {
  // Where libertyfinance.runasp.net answers from (its IP address, looked up in December 2026).
  const SERVER = { name: 'Server', latitude: 50.48, longitude: 12.36 };
  const MAXIMUM_LINES = 24;
  const LABELS = 4;
  const LABELS_FROM_WIDTH = 900;
  const BEAM_SECONDS = 9;
  const BEAM_WIDTH = 0.14;
  const NIGHT_LIGHT = 0.42;
  const LAND_EVERY = 60000;
  const FULL_TURN = Math.PI * 2;

  // How bright a point is, from NIGHT_LIGHT to 1. The sun is where it stands on that day of the
  // year at that time, to a few degrees.
  function daylight(date) {
    const dayOfYear = (date - Date.UTC(date.getUTCFullYear(), 0, 0)) / 86400000;
    const declination = ((-23.44 * Math.PI) / 180) * Math.cos((FULL_TURN * (dayOfYear + 10)) / 365);
    const sunLongitude = (12 - date.getUTCHours() - date.getUTCMinutes() / 60) * 15;
    return (latitude, longitude) => {
      const angle = (latitude * Math.PI) / 180;
      const height = Math.sin(angle) * Math.sin(declination) + Math.cos(angle) * Math.cos(declination) * Math.cos(((longitude - sunLongitude) * Math.PI) / 180);
      const light = Math.min(1, Math.max(0, (height + 0.12) / 0.24));
      return NIGHT_LIGHT + (1 - NIGHT_LIGHT) * light;
    };
  }

  function create(canvas, { onPoint }) {
    const context = canvas.getContext('2d');
    // The land as it is, and all of it in the accent for the beam.
    const land = document.createElement('canvas');
    const litLand = document.createElement('canvas');
    let report = null;
    let markers = [];
    let highlighted = null;
    let colors = {};
    let width = 0;
    let height = 0;
    let cell = 0;
    let landDrawnAt = 0;
    let isInView = true;
    let frame = 0;

    // ==================== Sizes and places ====================

    function readColors() {
      const style = getComputedStyle(document.documentElement);
      const read = (name) => style.getPropertyValue(name).trim();
      colors = { text: read('--auth-text'), accent: read('--auth-accent'), other: read('--look-order'), ground: read('--look-panel-solid'), font: read('--auth-font-body') };
    }

    function pointOf({ latitude, longitude }) {
      const { column, row } = WorldMap.place(latitude, longitude);
      return { left: column * cell, top: row * cell };
    }

    function placeMarkers() {
      const shown = report ? report.places.map((place, index) => ({ place, index })).filter(({ place }) => place.position) : [];
      const mostVisits = Math.max(1, ...shown.map(({ place }) => place.visits));
      const mostOthers = Math.max(1, ...shown.map(({ place }) => place.otherRequests));
      const scale = Math.min(1, Math.max(0.6, width / 1100));
      markers = shown.map(({ place, index }) => {
        const hasVisits = place.visits > 0;
        const share = hasVisits ? place.visits / mostVisits : place.otherRequests / mostOthers;
        return { ...pointOf(place.position), index, place, hasVisits, size: (hasVisits ? 4 + 9 * Math.sqrt(share) : 3.5 + 4 * Math.sqrt(share)) * scale };
      });
    }

    function resize() {
      const sharpness = Math.min(2, window.devicePixelRatio || 1);
      width = canvas.clientWidth;
      if (!width) return;
      cell = width / WorldMap.COLUMNS;
      height = cell * WorldMap.ROWS;
      for (const surface of [canvas, land, litLand]) {
        surface.width = Math.round(width * sharpness);
        surface.height = Math.round(height * sharpness);
        surface.getContext('2d').setTransform(sharpness, 0, 0, sharpness, 0, 0);
      }
      placeMarkers();
      drawLand();
      drawNow();
    }

    // ==================== The land ====================

    function drawLand() {
      landDrawnAt = Date.now();
      const landContext = land.getContext('2d');
      const litContext = litLand.getContext('2d');
      const lightAt = daylight(new Date());
      const radius = cell * 0.34;
      landContext.clearRect(0, 0, width, height);
      litContext.clearRect(0, 0, width, height);

      landContext.strokeStyle = colors.text;
      landContext.globalAlpha = 0.05;
      landContext.lineWidth = 1;
      landContext.beginPath();
      for (let longitude = -150; longitude < 180; longitude += 30) {
        const { left } = pointOf({ latitude: 0, longitude });
        landContext.moveTo(left, 0);
        landContext.lineTo(left, height);
      }
      for (let latitude = -30; latitude <= 60; latitude += 30) {
        const { top } = pointOf({ latitude, longitude: 0 });
        landContext.moveTo(0, top);
        landContext.lineTo(width, top);
      }
      landContext.stroke();

      litContext.fillStyle = colors.accent;
      for (const { column, row, country, latitude, longitude } of WorldMap.dots) {
        const left = (column + 0.5) * cell;
        const top = (row + 0.5) * cell;
        const share = report ? report.countryShares.get(country) : undefined;
        landContext.fillStyle = share === undefined ? colors.text : colors.accent;
        landContext.globalAlpha = (share === undefined ? 0.3 : 0.5 + 0.4 * Math.sqrt(share)) * lightAt(latitude, longitude);
        landContext.beginPath();
        landContext.arc(left, top, radius, 0, FULL_TURN);
        landContext.fill();
        litContext.beginPath();
        litContext.arc(left, top, radius, 0, FULL_TURN);
        litContext.fill();
      }
      landContext.globalAlpha = 1;
    }

    // The lit land shows through a window that is brightest at its front.
    function drawBeam(seconds) {
      const strips = 16;
      const front = ((seconds / BEAM_SECONDS) % 1) * (1 + BEAM_WIDTH) * width;
      const stripWidth = (BEAM_WIDTH * width) / strips;
      const sharpness = canvas.width / width;
      for (let strip = 0; strip < strips; strip++) {
        const left = front - (strip + 1) * stripWidth;
        if (left < 0 || left + stripWidth > width) continue;
        context.globalAlpha = 0.45 * (1 - strip / strips) ** 2;
        context.drawImage(litLand, left * sharpness, 0, stripWidth * sharpness, canvas.height, left, 0, stripWidth, height);
      }
      context.globalAlpha = 1;
    }

    // ==================== Lines, places and names ====================

    // A point of the curve from a place to the server, share 0 to 1 of the way.
    function curveOf(marker, server) {
      const distance = Math.hypot(server.left - marker.left, server.top - marker.top);
      const middleLeft = (marker.left + server.left) / 2;
      const middleTop = Math.max(4, (marker.top + server.top) / 2 - distance * 0.32);
      return (share) => ({
        left: (1 - share) ** 2 * marker.left + 2 * (1 - share) * share * middleLeft + share ** 2 * server.left,
        top: (1 - share) ** 2 * marker.top + 2 * (1 - share) * share * middleTop + share ** 2 * server.top,
      });
    }

    function drawLines(server, seconds, moves) {
      markers.slice(0, MAXIMUM_LINES).forEach((marker, order) => {
        const pointAt = curveOf(marker, server);
        const isHighlighted = marker.index === highlighted;
        context.strokeStyle = marker.hasVisits ? colors.accent : colors.other;
        context.lineWidth = isHighlighted ? 1.8 : 1;
        context.globalAlpha = isHighlighted ? 0.95 : 0.32;
        context.beginPath();
        for (let step = 0; step <= 40; step++) {
          const { left, top } = pointAt(step / 40);
          context.lineTo(left, top);
        }
        context.stroke();
        if (!moves) return;

        context.fillStyle = context.strokeStyle;
        const head = (seconds * 0.32 + order * 0.37) % 1.25;
        for (let tail = 0; tail < 10; tail++) {
          const share = head - tail * 0.014;
          if (share < 0 || share > 1) continue;
          const { left, top } = pointAt(share);
          context.globalAlpha = 1 - tail / 10;
          context.beginPath();
          context.arc(left, top, 2.2 - tail * 0.16, 0, FULL_TURN);
          context.fill();
        }
      });
      context.globalAlpha = 1;
    }

    function drawShape({ left, top, hasVisits }, size) {
      context.beginPath();
      if (hasVisits) context.arc(left, top, size, 0, FULL_TURN);
      else {
        context.moveTo(left, top - size);
        context.lineTo(left + size, top);
        context.lineTo(left, top + size);
        context.lineTo(left - size, top);
        context.closePath();
      }
    }

    function drawMarkers(seconds, moves) {
      // The busiest last, on top of the others.
      for (const marker of [...markers].reverse()) {
        const { size, index, hasVisits } = marker;
        const isHighlighted = index === highlighted;
        context.fillStyle = hasVisits ? colors.accent : colors.other;
        context.strokeStyle = context.fillStyle;

        context.globalAlpha = 0.16;
        drawShape(marker, size * 2.1);
        context.fill();

        if (hasVisits || isHighlighted) {
          const pulse = moves ? (seconds * 0.45 + index * 0.21) % 1 : 0.4;
          context.globalAlpha = (1 - pulse) * 0.7;
          context.lineWidth = 1.2;
          drawShape(marker, size * (1 + pulse * (isHighlighted ? 3.4 : 2.4)));
          context.stroke();
        }

        context.globalAlpha = 1;
        drawShape(marker, size);
        context.fill();
        context.strokeStyle = colors.ground;
        context.lineWidth = 1.5;
        context.stroke();
      }
    }

    function drawServer(server) {
      context.strokeStyle = colors.text;
      context.fillStyle = colors.text;
      context.lineWidth = 1.4;
      context.strokeRect(server.left - 5, server.top - 5, 10, 10);
      context.fillRect(server.left - 1.5, server.top - 1.5, 3, 3);
    }

    // The server and the busiest places by name, where there is room for the words.
    function drawNames(server) {
      if (width < LABELS_FROM_WIDTH) return;
      const taken = [];
      const named = [
        { ...server, size: 5, text: SERVER.name },
        ...markers.filter((marker) => marker.hasVisits).slice(0, LABELS).map((marker) => ({ ...marker, text: marker.place.name })),
      ];
      context.font = '12px ' + colors.font;
      context.textBaseline = 'middle';
      context.lineJoin = 'round';
      for (const { left, top, size, text } of named) {
        const textWidth = context.measureText(text).width;
        const isFree = (box) => box.left >= 0 && box.right <= width && !taken.some((other) => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top);
        const boxes = [left + size + 8, left - size - 8 - textWidth].flatMap((start) =>
          [top, top + 16, top - 16].map((middle) => ({ left: start, right: start + textWidth, top: middle - 8, bottom: middle + 8 })),
        );
        const box = boxes.find(isFree);
        if (!box) continue;
        taken.push(box);
        context.strokeStyle = colors.ground;
        context.lineWidth = 4;
        context.strokeText(text, box.left, box.top + 8);
        context.fillStyle = colors.text;
        context.fillText(text, box.left, box.top + 8);
      }
    }

    // ==================== Frames ====================

    function draw(milliseconds) {
      if (!width) return;
      const moves = !MaxPreferences.isCalm();
      const seconds = milliseconds / 1000;
      const server = pointOf(SERVER);
      if (Date.now() - landDrawnAt > LAND_EVERY) drawLand();
      context.clearRect(0, 0, width, height);
      context.drawImage(land, 0, 0, width, height);
      if (moves) drawBeam(seconds);
      drawLines(server, seconds, moves);
      drawMarkers(seconds, moves);
      drawServer(server);
      drawNames(server);
    }

    function drawNow() {
      cancelAnimationFrame(frame);
      const step = (milliseconds) => {
        draw(milliseconds);
        if (isInView && !MaxPreferences.isCalm()) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }

    // ==================== Pointing ====================

    function markerAt(event) {
      const box = canvas.getBoundingClientRect();
      const left = event.clientX - box.left;
      const top = event.clientY - box.top;
      const reach = event.pointerType === 'mouse' ? 12 : 24;
      const distanceTo = (marker) => Math.hypot(marker.left - left, marker.top - top) - marker.size;
      return markers.filter((marker) => distanceTo(marker) < reach).sort((one, other) => distanceTo(one) - distanceTo(other))[0] || null;
    }

    function highlight(index) {
      const marker = markers.find((candidate) => candidate.index === index) || null;
      highlighted = marker ? index : null;
      onPoint(highlighted, marker ? marker.left : 0, marker ? marker.top - marker.size : 0);
      if (MaxPreferences.isCalm()) drawNow();
    }

    function pointTo(event) {
      const marker = markerAt(event);
      canvas.style.cursor = marker ? 'pointer' : '';
      if ((marker ? marker.index : null) !== highlighted) highlight(marker ? marker.index : null);
    }

    canvas.addEventListener('pointermove', pointTo);
    canvas.addEventListener('pointerdown', pointTo);
    canvas.addEventListener('pointerleave', (event) => {
      // A finger that was lifted leaves the place marked.
      if (event.pointerType === 'mouse') highlight(null);
    });
    new ResizeObserver(resize).observe(canvas);
    new IntersectionObserver(([entry]) => {
      isInView = entry.isIntersecting;
      if (isInView) drawNow();
    }).observe(canvas);
    const redress = () => {
      readColors();
      if (width) drawLand();
      drawNow();
    };
    MaxPreferences.onChange(redress);
    window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', drawNow);
    readColors();

    return {
      show: (newReport) => {
        report = newReport;
        highlight(null);
        if (!width) return resize();
        placeMarkers();
        drawLand();
        drawNow();
      },
      highlight,
      // How far from the left a place is, 0 to 1: where a map wider than the screen opens.
      leftOf: (position) => WorldMap.place(position.latitude, position.longitude).column / WorldMap.COLUMNS,
    };
  }

  return { create, daylight };
})();
