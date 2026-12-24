/* ===== The chart of net worth (max/js/wealth-chart.js) =====
 *
 * A line over a soft area, from edge to edge of its card, drawn in the pixels it has: it is drawn
 * again when the card gets another size. Pointing at it (mouse, finger, or the arrow keys once it
 * has focus) marks a day and tells the page which one.
 */

const MaxWealthChart = (() => {
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
  const DAY_MILLISECONDS = 86400000;
  // Room for the dot on today at the right, and for the line's highest and lowest point.
  const RIGHT = 22;
  const TOP = 12;
  // The lowest value stays above this share of the height, so that the area under it shows.
  const FLOOR = 0.24;

  function drawing(tagName, attributes, children = []) {
    const node = document.createElementNS(SVG_NAMESPACE, tagName);
    Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, String(value)));
    node.append(...children);
    return node;
  }

  // Where each point sits: time across, the lowest value low and the highest at the top. A line
  // that moves by less than half a unit (amounts are shown whole) is flat, in the middle.
  function positionsOf(points, width, height) {
    const dayOf = (point) => Date.parse(point.date + 'T00:00:00Z') / DAY_MILLISECONDS;
    const firstDay = dayOf(points[0]);
    const daySpan = Math.max(1, dayOf(points[points.length - 1]) - firstDay);
    const values = points.map((point) => point.value);
    const lowest = Math.min(...values);
    const range = Math.max(...values) - lowest;
    const lineHeight = height * (1 - FLOOR) - TOP;
    return points.map((point) => ({
      x: ((dayOf(point) - firstDay) / daySpan) * (width - RIGHT),
      y: TOP + (range >= 0.5 ? 1 - (point.value - lowest) / range : 0.5) * lineHeight,
    }));
  }

  // onPoint(index): the day pointed at, or null for today again.
  function create(container, onPoint) {
    let points = [];
    let positions = [];
    let shownIndex = null;
    let hairline = null;
    let dot = null;

    function mark(index) {
      shownIndex = index;
      if (!positions.length) return;
      const position = positions[index == null ? positions.length - 1 : index];
      hairline.setAttribute('x1', position.x);
      hairline.setAttribute('x2', position.x);
      hairline.setAttribute('visibility', index == null ? 'hidden' : 'visible');
      dot.setAttribute('cx', position.x);
      dot.setAttribute('cy', position.y);
    }

    function point(index) {
      if (index === shownIndex) return;
      mark(index);
      onPoint(index);
    }

    function paint() {
      const width = container.clientWidth;
      const height = container.clientHeight;
      positions = points.length > 1 && width && height ? positionsOf(points, width, height) : [];
      if (!positions.length) return container.replaceChildren();
      const line = positions.map(({ x, y }, index) => (index ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1)).join('');
      const last = positions[positions.length - 1];
      hairline = drawing('line', { class: 'wealth-hairline', y1: 0, y2: height });
      dot = drawing('circle', { class: 'wealth-dot', r: 6 });
      const fade = drawing('linearGradient', { id: 'wealth-area', x1: 0, y1: 0, x2: 0, y2: 1 }, [
        drawing('stop', { class: 'wealth-area-top', offset: 0 }),
        drawing('stop', { class: 'wealth-area-end', offset: 1 }),
      ]);
      container.replaceChildren(
        drawing('svg', { viewBox: '0 0 ' + width + ' ' + height, 'aria-hidden': 'true', focusable: 'false' }, [
          fade,
          drawing('path', { d: line + 'V' + height + 'H0Z', fill: 'url(#wealth-area)' }),
          hairline,
          drawing('path', { class: 'wealth-line', d: line }),
          dot,
        ]),
      );
      mark(shownIndex != null && shownIndex < positions.length ? shownIndex : null);
    }

    // The day nearest to the pointer.
    function indexAt(clientX) {
      const x = clientX - container.getBoundingClientRect().left;
      return positions.reduce((nearest, position, index) => (Math.abs(position.x - x) < Math.abs(positions[nearest].x - x) ? index : nearest), 0);
    }

    const pointAt = (event) => positions.length && point(indexAt(event.clientX));
    container.addEventListener('pointerdown', pointAt);
    container.addEventListener('pointermove', pointAt);
    container.addEventListener('pointerleave', () => point(null));
    container.addEventListener('pointercancel', () => point(null));
    // A finger lifted: back to today. A mouse keeps showing the day under it.
    container.addEventListener('pointerup', (event) => {
      if (event.pointerType !== 'mouse') point(null);
    });
    container.addEventListener('keydown', (event) => {
      const lastIndex = positions.length - 1;
      const current = shownIndex == null ? lastIndex : shownIndex;
      const moves = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: lastIndex };
      if (!(event.key in moves) || lastIndex < 0) return;
      event.preventDefault();
      point(Math.min(lastIndex, Math.max(0, moves[event.key])));
    });
    container.addEventListener('blur', () => point(null));
    new ResizeObserver(paint).observe(container);

    // newPoints: [{ date, value }], the oldest first; label: what a screen reader says of it.
    function draw(newPoints, label) {
      points = newPoints;
      shownIndex = null;
      container.setAttribute('aria-label', label);
      container.hidden = points.length < 2;
      paint();
    }

    return { draw };
  }

  return { create, positionsOf };
})();
