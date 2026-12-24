/* ===== A year in twelve bars (max/js/year-chart.js) =====
 *
 * The incomes and expenses pages: a bar per month, as high as its amount. Pointing at the chart
 * (mouse, finger, or the arrow keys once it has focus) marks a month and tells the page which one.
 */

const MaxYearChart = (() => {
  const MONTHS = 12;

  function element(className, text = '') {
    const node = document.createElement('span');
    node.className = className;
    node.textContent = text;
    return node;
  }

  // The height of each bar in percent of the highest one. A small amount still shows as a line.
  function heightsOf(values) {
    const highest = Math.max(...values);
    return values.map((value) => (value > 0 && highest > 0 ? Math.max(2, (value / highest) * 100) : 0));
  }

  // onPoint(index): the month pointed at, 0 to 11, or null when none is any more.
  function create(container, onPoint) {
    const bars = Array.from({ length: MONTHS }, (_, index) => {
      const bar = element('year-bar');
      bar.append(element('year-bar-fill'), element('year-bar-name', MaxFormat.monthName(index + 1)[0]));
      return bar;
    });
    container.append(...bars);
    let shownIndex = null;

    function point(index) {
      if (index === shownIndex) return;
      shownIndex = index;
      bars.forEach((bar, barIndex) => bar.classList.toggle('is-shown', barIndex === index));
      container.classList.toggle('is-pointed', index !== null);
      onPoint(index);
    }

    function pointAt(event) {
      const { left, width } = container.getBoundingClientRect();
      point(Math.min(MONTHS - 1, Math.max(0, Math.floor(((event.clientX - left) / width) * MONTHS))));
    }

    container.addEventListener('pointerdown', pointAt);
    container.addEventListener('pointermove', pointAt);
    container.addEventListener('pointerleave', () => point(null));
    container.addEventListener('pointercancel', () => point(null));
    container.addEventListener('keydown', (event) => {
      const moves = { ArrowLeft: (shownIndex ?? MONTHS) - 1, ArrowRight: (shownIndex ?? -1) + 1, Home: 0, End: MONTHS - 1 };
      if (!(event.key in moves)) return;
      event.preventDefault();
      point(Math.min(MONTHS - 1, Math.max(0, moves[event.key])));
    });
    container.addEventListener('blur', () => point(null));

    // values: an amount per month; monthsPast: how many of them have begun, the others are drawn
    // paler; label: what a screen reader says of the chart.
    function draw(values, monthsPast, label) {
      heightsOf(values).forEach((height, index) => {
        bars[index].firstChild.style.setProperty('--bar-height', height + '%');
        bars[index].classList.toggle('is-ahead', index >= monthsPast);
      });
      container.setAttribute('aria-label', label);
      point(null);
    }

    return { draw };
  }

  return { create, heightsOf };
})();
