/* ===== The game's charts (max/js/game-chart.js) =====
 *
 * One chart for prices (candles or a line, with averages and lines for orders) and for the net
 * worth. Drawn as SVG at the size of its box, again whenever the box changes. The mouse, a finger
 * or the arrow keys read the values day by day.
 */

const GameChart = (() => {
  const { make, draw } = GameElements;
  const MARGIN = { top: 12, bottom: 22, left: 6 };
  // Room for the values on the right: about this wide per letter.
  const LETTER = 6.4;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // Round numbers from low to high, about `count` of them.
  function niceTicks(low, high, count) {
    if (!(high > low)) return [low];
    const rough = (high - low) / Math.max(1, count);
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= rough) * magnitude;
    const ticks = [];
    for (let index = Math.ceil(low / step); index * step <= high + step * 1e-9; index++) ticks.push(Number((index * step).toPrecision(12)));
    return ticks;
  }

  // The average of the last `length` closes at each point; null until there are enough.
  function movingAverage(closes, length) {
    let sum = 0;
    return closes.map((close, index) => {
      sum += close;
      if (index >= length) sum -= closes[index - length];
      return index >= length - 1 ? sum / length : null;
    });
  }

  // Where labels of the time axis go: the first point of each month, or of each year in a long chart.
  function timeLabels(points, x, smallestGap = 56) {
    const isLong = points.length > 300;
    const labels = [];
    let previous = null;
    points.forEach((point, index) => {
      if (point.isLive) return;
      const period = point.day.substring(0, isLong ? 4 : 7);
      const isNew = previous !== null && period !== previous;
      previous = period;
      if (!isNew) return;
      const position = x(index);
      if (labels.length && position - labels[labels.length - 1].x < smallestGap) return;
      const month = Number(point.day.substring(5, 7));
      labels.push({ x: position, text: isLong || month === 1 ? point.day.substring(0, 4) : MONTHS[month - 1] });
    });
    return labels;
  }

  // The lowest and highest value shown, with some air. Lines close to the prices count too.
  function valueRange(points, isCandles, lines) {
    let low = Infinity;
    let high = -Infinity;
    for (const point of points) {
      low = Math.min(low, isCandles ? point.low : point.close);
      high = Math.max(high, isCandles ? point.high : point.close);
    }
    const reach = Math.max((high - low) * 0.6, high * 0.02);
    for (const line of lines) {
      if (line.price < low && line.price > low - reach) low = line.price;
      if (line.price > high && line.price < high + reach) high = line.price;
    }
    const air = (high - low || Math.abs(high) * 0.02 || 1) * 0.06;
    return { low: low - air, high: high + air };
  }

  function path(positions) {
    let started = false;
    return positions.map((position) => {
      if (!position) return '';
      const command = (started ? 'L' : 'M') + position[0].toFixed(1) + ' ' + position[1].toFixed(1);
      started = true;
      return command;
    }).join('');
  }

  // box: an empty element with a height of its own. label: what the chart shows, for screen readers.
  function create(box, label) {
    const readout = make('div', { class: 'game-chart-readout', 'aria-live': 'off' });
    const canvas = make('div', { class: 'game-chart-canvas' });
    box.classList.add('game-chart');
    box.append(readout, canvas);
    let settings = null;
    let pointed = null;
    let layout = null;
    let cursor = null;

    function describe(index) {
      const { points, kind, format, averages } = settings;
      const point = points[index];
      const before = points[index - 1];
      const change = before && before.close ? point.close / before.close - 1 : null;
      const parts = [make('span', { class: 'game-chart-day', text: point.isLive ? 'NOW' : GameFormat.day(point.day) })];
      if (kind === 'candles') {
        for (const [name, value] of [['O', point.open], ['H', point.high], ['L', point.low], ['C', point.close]]) {
          parts.push(make('span', {}, make('span', { class: 'game-chart-key', text: name + ' ' }), format(value)));
        }
      } else {
        parts.push(make('span', { text: format(point.close) }));
      }
      if (change !== null) parts.push(GameElements.toned(GameFormat.signedShare(change), change));
      for (const average of averages) {
        if (average.values[index] !== null) parts.push(make('span', { class: 'game-chart-average ' + average.class }, make('i', { 'aria-hidden': 'true' }), average.name + ' ' + format(average.values[index])));
      }
      readout.replaceChildren(...parts);
    }

    function point(index) {
      pointed = index;
      const shown = index === null ? settings.points.length - 1 : index;
      describe(shown);
      if (!cursor) return;
      cursor.root.toggleAttribute('hidden', index === null);
      cursor.root.style.display = index === null ? 'none' : '';
      if (index === null) return;
      const x = layout.x(index);
      const y = layout.y(settings.points[index].close);
      cursor.vertical.setAttribute('x1', x);
      cursor.vertical.setAttribute('x2', x);
      cursor.dot.setAttribute('cx', x);
      cursor.dot.setAttribute('cy', y);
    }

    function render() {
      if (!settings) return;
      const { points, kind, lines, averages, format, axisFormat, baseline } = settings;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width < 80 || height < 60) return;
      if (points.length < 2) {
        readout.replaceChildren();
        canvas.replaceChildren(make('p', { class: 'game-chart-empty', text: settings.emptyText }));
        cursor = null;
        return;
      }

      const plotHeight = height - MARGIN.top - MARGIN.bottom;
      const isCandles = kind === 'candles';
      const range = valueRange(points, isCandles, lines);
      if (baseline !== null) {
        range.low = Math.min(range.low, baseline);
        range.high = Math.max(range.high, baseline);
      }
      const last = points[points.length - 1];
      const ticks = niceTicks(range.low, range.high, Math.max(2, Math.floor(plotHeight / 56)));
      const marginRight = 16 + LETTER * Math.max(...[...ticks, last.close].map((value) => axisFormat(value).length));
      const plotWidth = width - MARGIN.left - marginRight;
      // Candles stand in the middle of their share of the width, a line runs from edge to edge.
      const step = isCandles ? plotWidth / points.length : plotWidth / (points.length - 1);
      const x = (index) => MARGIN.left + (isCandles ? index + 0.5 : index) * step;
      const y = (value) => MARGIN.top + (1 - (value - range.low) / (range.high - range.low)) * plotHeight;
      layout = { x, y, step };
      const right = MARGIN.left + plotWidth;
      const svg = draw('svg', { viewBox: '0 0 ' + width + ' ' + height, width, height, role: 'img', 'aria-label': label + '. Use the arrow keys to read it.', tabindex: '0' });

      for (const tick of ticks) {
        svg.append(draw('line', { class: 'game-chart-grid', x1: MARGIN.left, x2: right, y1: y(tick), y2: y(tick) }),
          draw('text', { class: 'game-chart-axis', x: right + 8, y: y(tick) + 4, text: axisFormat(tick) }));
      }
      for (const time of timeLabels(points, x)) {
        if (time.x < right - 24) svg.append(draw('text', { class: 'game-chart-axis', x: time.x, y: height - 6, 'text-anchor': 'middle', text: time.text }));
      }

      if (isCandles) {
        const bodyWidth = Math.max(1, Math.min(13, step * 0.68));
        points.forEach((candle, index) => {
          const isUp = candle.close >= candle.open;
          const top = y(Math.max(candle.open, candle.close));
          const bottom = y(Math.min(candle.open, candle.close));
          svg.append(draw('g', { class: 'game-candle ' + (isUp ? 'game-candle-up' : 'game-candle-down') + (candle.isLive ? ' game-candle-live' : '') },
            draw('line', { x1: x(index), x2: x(index), y1: y(candle.high), y2: y(candle.low) }),
            draw('rect', { x: x(index) - bodyWidth / 2, y: top, width: bodyWidth, height: Math.max(1, bottom - top), rx: bodyWidth > 5 ? 1 : 0 })));
        });
      } else {
        const positions = points.map((entry, index) => [x(index), y(entry.close)]);
        const floor = baseline !== null ? y(baseline) : MARGIN.top + plotHeight;
        svg.append(draw('path', { class: 'game-chart-area', d: path(positions) + 'L' + positions[positions.length - 1][0].toFixed(1) + ' ' + floor.toFixed(1) + 'L' + positions[0][0].toFixed(1) + ' ' + floor.toFixed(1) + 'Z' }),
          draw('path', { class: 'game-chart-line', d: path(positions) }));
      }
      for (const average of averages) {
        svg.append(draw('path', { class: 'game-chart-average-line ' + average.class, d: path(average.values.map((value, index) => (value === null || value < range.low || value > range.high ? null : [x(index), y(value)]))) }));
      }
      for (const line of lines) {
        if (line.price < range.low || line.price > range.high) continue;
        svg.append(draw('line', { class: 'game-chart-level game-chart-level-' + line.tone, x1: MARGIN.left, x2: right, y1: y(line.price), y2: y(line.price) }),
          draw('text', { class: 'game-chart-level-label', x: MARGIN.left + 4, y: y(line.price) - 5, text: line.label }));
      }

      const lastY = y(last.close);
      svg.append(draw('g', { class: 'game-chart-last' },
        draw('rect', { x: right + 2, y: lastY - 9, width: marginRight - 2, height: 18, rx: 4 }),
        draw('text', { x: right + 8, y: lastY + 4, text: axisFormat(last.close) })));

      cursor = {
        root: draw('g', { class: 'game-chart-cursor' }),
        vertical: draw('line', { y1: MARGIN.top, y2: MARGIN.top + plotHeight }),
        dot: draw('circle', { r: 4 }),
      };
      cursor.root.append(cursor.vertical, cursor.dot);
      svg.append(cursor.root);

      const indexAt = (event) => Math.max(0, Math.min(points.length - 1, Math.round((event.clientX - svg.getBoundingClientRect().left - x(0)) / step)));
      svg.addEventListener('pointermove', (event) => point(indexAt(event)));
      svg.addEventListener('pointerdown', (event) => point(indexAt(event)));
      svg.addEventListener('pointerleave', () => point(null));
      svg.addEventListener('blur', () => point(null));
      svg.addEventListener('keydown', (event) => {
        const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!move) return;
        event.preventDefault();
        event.stopPropagation();
        point(Math.max(0, Math.min(points.length - 1, (pointed === null ? points.length : pointed) + move)));
      });
      const hadFocus = canvas.contains(document.activeElement);
      canvas.replaceChildren(svg);
      if (hadFocus) svg.focus({ preventScroll: true });
      point(pointed !== null && pointed < points.length ? pointed : null);
    }

    // points: [{ day, open, high, low, close, isLive }], a line needs only day and close.
    // averages: [{ length, class }]; earlier: closes before the first point, so that the averages start there too. lines: [{ price, label, tone }]. baseline: a value always in view, or null.
    function show({ points, kind = 'line', averages = [], earlier = [], lines = [], format = GameFormat.price, axisFormat, baseline = null, emptyText = 'Not enough days yet.' }) {
      const closes = [...earlier, ...points.map((entry) => entry.close)];
      settings = {
        points, kind, lines, format, baseline, emptyText,
        axisFormat: axisFormat || ((value) => (Math.abs(value) >= 100000 ? GameFormat.axisMoney(value) : format(value))),
        averages: averages.map((average) => ({ ...average, name: 'AVG ' + average.length, values: movingAverage(closes, average.length).slice(earlier.length) })),
      };
      pointed = null;
      render();
    }

    new ResizeObserver(render).observe(canvas);
    return { show };
  }

  return { create, niceTicks, movingAverage, timeLabels, valueRange };
})();
