/* ===== The world map of the statistics page (js/stats-map.js) =====
 *
 * Draws on a canvas, back to front:
 *   - the countries (js/world-map.js): those with visits in the accent, where it is night now faded,
 *     and a beam that goes over them
 *   - a line from the busiest places to the server, with a light that travels along it
 *   - the places: a circle for visits, a diamond where only programs and bots came from. Hollow when
 *     only the country is known, and it is drawn in the middle of it
 *
 * Zoom: the mouse wheel, two fingers, a double click, + and - or the buttons of the page. Zoomed in,
 * a drag or the arrow keys move the map. At the whole world the wheel and a finger scroll the page.
 *
 * The colours come from the look picked in the settings. The land is kept as a picture and drawn again
 * when the view changes: only what moves is drawn for every frame. Nothing moves while the map is out
 * of view, or when the settings or the device ask for less movement.
 *
 *   MaxStatsMap.create(canvas, { onPoint, onView })
 *       onPoint(index of a place or null, its left, its top, whether it is in view)
 *       onView(zoom, whether it can go further in)
 *     .show(report)      js/stats-report.js
 *     .highlight(index)  marks a place; null: none
 *     .goTo(index)       marks a place and brings it close
 *     .zoomBy(isCloser)  a step in or out, around the middle
 *     .showWorld()       the whole world again
 */

const MaxStatsMap = (() => {
  // Where libertyfinance.runasp.net answers from (its IP address, looked up in December 2026).
  const SERVER = { name: 'Server', latitude: 50.48, longitude: 12.36 };
  const MAXIMUM_LINES = 24;
  const LABELS = 4;
  const LABELS_CLOSE = 12;
  const LABELS_FROM_WIDTH = 480;
  const BEAM_SECONDS = 9;
  const BEAM_WIDTH = 0.14;
  const NIGHT_LIGHT = 0.42;
  // The night is soft: a small picture, stretched over the map.
  const NIGHT_COLUMNS = 90;
  const NIGHT_ROWS = 44;
  const LAND_EVERY = 60000;
  const FULL_TURN = Math.PI * 2;

  const MAXIMUM_ZOOM = 16;
  // From here on more places have their name.
  const CLOSE_ZOOM = 3;
  const PLACE_ZOOM = 7;
  const ZOOM_STEP = 2;
  const FLIGHT_MILLISECONDS = 450;
  // A wheel that was scrolling the page goes on doing so when the map comes under it.
  const SCROLL_PAUSE = 300;
  const DRAG_FROM_PIXELS = 4;

  // ==================== The view ====================

  // A view is { zoom, x, y }: 1 shows the whole world, x and y are the point of js/world-map.js in the
  // middle. Pixels for a unit of the map:
  function scaleOf({ zoom }, width, height) {
    return Math.min(width / WorldMap.WIDTH, height / WorldMap.HEIGHT) * zoom;
  }

  // Without a border beyond the edge of the world, where the world is larger than the canvas.
  function limitView(view, width, height) {
    const zoom = Math.min(MAXIMUM_ZOOM, Math.max(1, view.zoom));
    const scale = scaleOf({ zoom }, width, height);
    const limit = (middle, half, length) => (half * 2 >= length ? length / 2 : Math.min(length - half, Math.max(half, middle)));
    return { zoom, x: limit(view.x, width / 2 / scale, WorldMap.WIDTH), y: limit(view.y, height / 2 / scale, WorldMap.HEIGHT) };
  }

  // The point of the map under `left` and `top` stays there.
  function zoomView(view, factor, left, top, width, height) {
    const zoom = Math.min(MAXIMUM_ZOOM, Math.max(1, view.zoom * factor));
    const before = scaleOf(view, width, height);
    const after = scaleOf({ zoom }, width, height);
    const shift = 1 / before - 1 / after;
    return limitView({ zoom, x: view.x + (left - width / 2) * shift, y: view.y + (top - height / 2) * shift }, width, height);
  }

  // On the way from one view to another, share 0 to 1.
  function viewBetween(from, to, share) {
    const zoom = from.zoom * (to.zoom / from.zoom) ** share;
    // So that what stays in place at the start and the end also does so in between.
    const way = Math.abs(to.zoom / from.zoom - 1) < 0.001 ? share : (1 / from.zoom - 1 / zoom) / (1 / from.zoom - 1 / to.zoom);
    return { zoom, x: from.x + (to.x - from.x) * way, y: from.y + (to.y - from.y) * way };
  }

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

  // The countries as paths, in units of the map: { path, left, right, top, bottom }.
  function countryShapes() {
    return WorldMap.outlines().map((parts) => {
      const path = new Path2D();
      const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
      for (const points of parts) {
        points.forEach(([x, y], index) => {
          if (index) path.lineTo(x, y);
          else path.moveTo(x, y);
          box.left = Math.min(box.left, x);
          box.right = Math.max(box.right, x);
          box.top = Math.min(box.top, y);
          box.bottom = Math.max(box.bottom, y);
        });
        path.closePath();
      }
      return { path, ...box };
    });
  }

  function create(canvas, { onPoint, onView }) {
    const context = canvas.getContext('2d');
    // The land as it is, and all of it in the accent for the beam.
    const land = document.createElement('canvas');
    const litLand = document.createElement('canvas');
    const night = document.createElement('canvas');
    let shapes = null;
    let report = null;
    let markers = [];
    let highlighted = null;
    let colors = {};
    let width = 0;
    let height = 0;
    let view = { zoom: 1, x: WorldMap.WIDTH / 2, y: WorldMap.HEIGHT / 2 };
    // { from, to, startedAt } while the view changes by itself.
    let flight = null;
    let landDrawnAt = 0;
    let isInView = true;
    let frame = 0;

    // ==================== Sizes and places ====================

    function readColors() {
      const style = getComputedStyle(document.documentElement);
      const read = (name) => style.getPropertyValue(name).trim();
      colors = { text: read('--auth-text'), accent: read('--auth-accent'), other: read('--look-order'), ground: read('--look-panel-solid'), font: read('--auth-font-body') };
    }

    // Pixels on the canvas.
    function pointOf({ latitude, longitude }) {
      const { x, y } = WorldMap.place(latitude, longitude);
      const scale = scaleOf(view, width, height);
      return { left: width / 2 + (x - view.x) * scale, top: height / 2 + (y - view.y) * scale };
    }

    const isVisible = ({ left, top }) => left >= 0 && left <= width && top >= 0 && top <= height;

    function placeMarkers() {
      const shown = report ? report.places.map((place, index) => ({ place, index })).filter(({ place }) => place.position) : [];
      const mostVisits = Math.max(1, ...shown.map(({ place }) => place.visits));
      const mostOthers = Math.max(1, ...shown.map(({ place }) => place.otherRequests));
      const scale = Math.min(1, Math.max(0.6, width / 900));
      markers = shown.map(({ place, index }) => {
        const hasVisits = place.visits > 0;
        const share = hasVisits ? place.visits / mostVisits : place.otherRequests / mostOthers;
        return { ...pointOf(place.position), index, place, hasVisits, size: (hasVisits ? 4 + 8 * Math.sqrt(share) : 3.5 + 4 * Math.sqrt(share)) * scale };
      });
    }

    // Tells the page where the marked place is now.
    function tellPoint() {
      const marker = markers.find((candidate) => candidate.index === highlighted);
      if (marker) onPoint(marker.index, marker.left, marker.top - marker.size, isVisible(marker));
      else onPoint(null, 0, 0, false);
    }

    function setView(newView) {
      view = limitView(newView, width, height);
      // A finger scrolls the page as long as there is nothing to move.
      canvas.style.touchAction = view.zoom > 1 ? 'none' : 'pan-y';
      placeMarkers();
      landDrawnAt = 0;
      if (highlighted !== null) tellPoint();
      onView(view.zoom, view.zoom < MAXIMUM_ZOOM);
    }

    // At once under a finger or the wheel, else as a flight.
    function show(newView, isDirect) {
      if (!width) return;
      flight = null;
      if (isDirect || MaxPreferences.isCalm()) setView(newView);
      else flight = { from: view, to: limitView(newView, width, height), startedAt: performance.now() };
      drawNow();
    }

    function resize() {
      const sharpness = Math.min(2, window.devicePixelRatio || 1);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      if (!width || !height) return void (width = 0);
      for (const surface of [canvas, land, litLand]) {
        surface.width = Math.round(width * sharpness);
        surface.height = Math.round(height * sharpness);
      }
      context.setTransform(sharpness, 0, 0, sharpness, 0, 0);
      setView(view);
      drawNow();
    }

    // ==================== The land ====================

    // How dark each part of the world is now, in the colour of the ground.
    function drawNight() {
      night.width = NIGHT_COLUMNS;
      night.height = NIGHT_ROWS;
      const nightContext = night.getContext('2d');
      const picture = nightContext.createImageData(NIGHT_COLUMNS, NIGHT_ROWS);
      const lightAt = daylight(new Date());
      for (let row = 0; row < NIGHT_ROWS; row++) {
        for (let column = 0; column < NIGHT_COLUMNS; column++) {
          const { latitude, longitude } = WorldMap.coordinates(((column + 0.5) / NIGHT_COLUMNS) * WorldMap.WIDTH, ((row + 0.5) / NIGHT_ROWS) * WorldMap.HEIGHT);
          picture.data[(row * NIGHT_COLUMNS + column) * 4 + 3] = Math.round((1 - lightAt(latitude, longitude)) * 255);
        }
      }
      nightContext.putImageData(picture, 0, 0);
      nightContext.globalCompositeOperation = 'source-in';
      nightContext.fillStyle = colors.ground;
      nightContext.fillRect(0, 0, NIGHT_COLUMNS, NIGHT_ROWS);
    }

    function drawLand() {
      landDrawnAt = Date.now();
      shapes = shapes || countryShapes();
      const landContext = land.getContext('2d');
      const litContext = litLand.getContext('2d');
      const scale = scaleOf(view, width, height);
      const sharpness = land.width / width;
      for (const surface of [landContext, litContext]) {
        surface.setTransform(1, 0, 0, 1, 0, 0);
        surface.clearRect(0, 0, land.width, land.height);
        // From here on in units of the map.
        surface.setTransform(sharpness * scale, 0, 0, sharpness * scale, sharpness * (width / 2 - view.x * scale), sharpness * (height / 2 - view.y * scale));
      }

      const half = { x: width / 2 / scale, y: height / 2 / scale };
      landContext.lineJoin = 'round';
      landContext.lineWidth = 0.7 / scale;
      landContext.strokeStyle = colors.ground;
      litContext.fillStyle = colors.accent;
      shapes.forEach(({ path, left, right, top, bottom }, country) => {
        if (right < view.x - half.x || left > view.x + half.x || bottom < view.y - half.y || top > view.y + half.y) return;
        const share = report ? report.countryShares.get(country) : undefined;
        landContext.fillStyle = share === undefined ? colors.text : colors.accent;
        landContext.globalAlpha = share === undefined ? 0.26 : 0.45 + 0.35 * Math.sqrt(share);
        landContext.fill(path, 'evenodd');
        landContext.globalAlpha = 1;
        landContext.stroke(path);
        litContext.fill(path, 'evenodd');
      });

      drawNight();
      landContext.globalCompositeOperation = 'source-atop';
      landContext.drawImage(night, 0, 0, WorldMap.WIDTH, WorldMap.HEIGHT);
      landContext.globalCompositeOperation = 'destination-over';
      drawGrid(landContext, scale);
      landContext.globalCompositeOperation = 'source-over';
    }

    // Every 30 degrees, behind the land.
    function drawGrid(landContext, scale) {
      landContext.strokeStyle = colors.text;
      landContext.globalAlpha = 0.06;
      landContext.lineWidth = 1 / scale;
      landContext.beginPath();
      for (let longitude = -150; longitude < 180; longitude += 30) {
        const { x } = WorldMap.place(0, longitude);
        landContext.moveTo(x, 0);
        landContext.lineTo(x, WorldMap.HEIGHT);
      }
      for (let latitude = -30; latitude <= 60; latitude += 30) {
        const { y } = WorldMap.place(latitude, 0);
        landContext.moveTo(0, y);
        landContext.lineTo(WorldMap.WIDTH, y);
      }
      landContext.stroke();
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
      const middleTop = (marker.top + server.top) / 2 - distance * 0.32;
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
        if (marker.place.isExact) {
          context.fill();
          context.strokeStyle = colors.ground;
        } else {
          context.strokeStyle = context.fillStyle;
          context.fillStyle = colors.ground;
          context.fill();
        }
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
        ...markers.filter((marker) => marker.hasVisits && isVisible(marker)).slice(0, view.zoom >= CLOSE_ZOOM ? LABELS_CLOSE : LABELS).map((marker) => ({ ...marker, text: marker.place.name })),
      ].filter(isVisible);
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

    function fly() {
      const share = Math.min(1, Math.max(0, (performance.now() - flight.startedAt) / FLIGHT_MILLISECONDS));
      const { from, to } = flight;
      if (share === 1) flight = null;
      setView(share === 1 ? to : viewBetween(from, to, 1 - (1 - share) ** 3));
    }

    function draw(milliseconds) {
      if (!width) return;
      if (flight) fly();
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
      highlighted = markers.some((marker) => marker.index === index) ? index : null;
      tellPoint();
      if (MaxPreferences.isCalm()) drawNow();
    }

    function pointTo(event) {
      const marker = markerAt(event);
      canvas.style.cursor = marker ? 'pointer' : view.zoom > 1 ? 'grab' : '';
      if ((marker ? marker.index : null) !== highlighted) highlight(marker ? marker.index : null);
    }

    // ==================== Zooming and moving ====================

    // The fingers, or the mouse with its button down: where each is now.
    const pointers = new Map();
    let pressedAt = null;
    let isDragging = false;
    let scrolledAt = -Infinity;

    const middleOf = (points) => ({ left: points.reduce((sum, point) => sum + point.left, 0) / points.length, top: points.reduce((sum, point) => sum + point.top, 0) / points.length });
    const spreadOf = ([one, other]) => (other ? Math.hypot(one.left - other.left, one.top - other.top) : 0);

    function positionOf(event) {
      const box = canvas.getBoundingClientRect();
      return { left: event.clientX - box.left, top: event.clientY - box.top };
    }

    function movedBy(from, left, top) {
      const scale = scaleOf(from, width, height);
      return { ...from, x: from.x - left / scale, y: from.y - top / scale };
    }

    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      // Also when it is lifted outside the map, it is told here.
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, positionOf(event));
      pressedAt = pointers.size === 1 ? positionOf(event) : null;
      isDragging = pointers.size > 1;
      pointTo(event);
    });

    canvas.addEventListener('pointermove', (event) => {
      if (!pointers.has(event.pointerId)) return pointTo(event);
      const before = [...pointers.values()];
      const position = positionOf(event);
      if (!isDragging) {
        if (view.zoom === 1 || Math.hypot(position.left - pressedAt.left, position.top - pressedAt.top) < DRAG_FROM_PIXELS) return;
        isDragging = true;
        canvas.style.cursor = 'grabbing';
      }
      pointers.set(event.pointerId, position);
      const now = [...pointers.values()];
      const [from, to] = [middleOf(before), middleOf(now)];
      const moved = movedBy(view, to.left - from.left, to.top - from.top);
      const factor = before.length > 1 ? spreadOf(now) / Math.max(1, spreadOf(before)) : 1;
      show(zoomView(moved, factor, to.left, to.top, width, height), true);
    });

    function release(event) {
      pointers.delete(event.pointerId);
      // The finger that stays goes on moving the map.
      if (pointers.size) return;
      isDragging = false;
      if (event.pointerType === 'mouse') canvas.style.cursor = view.zoom > 1 ? 'grab' : '';
    }
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', (event) => {
      // A finger that was lifted leaves the place marked.
      if (event.pointerType === 'mouse') highlight(null);
    });

    window.addEventListener('scroll', () => (scrolledAt = performance.now()), { passive: true });
    canvas.addEventListener(
      'wheel',
      (event) => {
        // Two fingers on a touchpad come as a wheel with CTRL, which would zoom the whole page.
        const isPinch = event.ctrlKey;
        if (!isPinch && (performance.now() - scrolledAt < SCROLL_PAUSE || (event.deltaY > 0 && view.zoom === 1) || !event.deltaY)) return;
        event.preventDefault();
        const { left, top } = positionOf(event);
        const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 33 : event.deltaY;
        show(zoomView(view, Math.exp(-pixels * (isPinch ? 0.01 : 0.002)), left, top, width, height), true);
      },
      { passive: false },
    );

    canvas.addEventListener('dblclick', (event) => {
      const { left, top } = positionOf(event);
      show(zoomView(view, ZOOM_STEP, left, top, width, height));
    });

    const target = () => (flight ? flight.to : view);
    const zoomBy = (factor) => show(zoomView(target(), factor, width / 2, height / 2, width, height));
    const showWorld = () => show({ zoom: 1, x: WorldMap.WIDTH / 2, y: WorldMap.HEIGHT / 2 });

    canvas.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const step = Math.min(width, height) / 4;
      const keys = {
        ArrowLeft: () => show(movedBy(target(), step, 0)),
        ArrowRight: () => show(movedBy(target(), -step, 0)),
        ArrowUp: () => show(movedBy(target(), 0, step)),
        ArrowDown: () => show(movedBy(target(), 0, -step)),
        '+': () => zoomBy(ZOOM_STEP),
        '-': () => zoomBy(1 / ZOOM_STEP),
        0: showWorld,
      };
      // At the whole world the arrow keys scroll the page.
      if (!Object.hasOwn(keys, event.key) || (event.key.startsWith('Arrow') && target().zoom === 1)) return;
      event.preventDefault();
      keys[event.key]();
    });

    new ResizeObserver(resize).observe(canvas);
    new IntersectionObserver(([entry]) => {
      isInView = entry.isIntersecting;
      if (isInView) drawNow();
    }).observe(canvas);
    const redress = () => {
      readColors();
      landDrawnAt = 0;
      drawNow();
    };
    MaxPreferences.onChange(redress);
    window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', drawNow);
    readColors();

    return {
      show: (newReport) => {
        report = newReport;
        if (!width) resize();
        if (!width) return;
        placeMarkers();
        highlight(null);
        landDrawnAt = 0;
        drawNow();
      },
      highlight,
      goTo: (index) => {
        highlight(index);
        const { position } = report.places[index];
        if (position) show({ zoom: Math.max(PLACE_ZOOM, view.zoom), ...WorldMap.place(position.latitude, position.longitude) });
      },
      zoomBy: (isCloser) => zoomBy(isCloser ? ZOOM_STEP : 1 / ZOOM_STEP),
      showWorld,
    };
  }

  return { create, daylight, limitView, zoomView, viewBetween, MAXIMUM_ZOOM };
})();
