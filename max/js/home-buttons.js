/* ===== What moves in the buttons of the home page (max/js/home-buttons.js) =====
 *
 *   - pulse(): the heartbeat behind the name of a profile (js/home.js puts one in every row)
 *   - fillGameButton(button): the market in the button of the game
 *
 * Decoration only: the candles are made up here and are no prices, and the page works the same
 * without them. The looks are in css/home-buttons.css.
 */

const MaxHomeButtons = (() => {
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

  function drawing(tagName, attributes, children = []) {
    const node = document.createElementNS(SVG_NAMESPACE, tagName);
    Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
    node.append(...children);
    return node;
  }

  function box(className, children) {
    const node = document.createElement('span');
    node.className = className;
    node.append(...children);
    return node;
  }

  // ==================== Profiles: a heartbeat ====================

  const BEAT = 'h9l3-7 4 10 5-26 6 42 5-24 3 5h13';
  const PULSE = 'M0 32h84' + BEAT + 'h22' + BEAT + 'h40';

  // As wide as the row lets it be, always with a line of the same thickness.
  function pulseLine() {
    return drawing('svg', { viewBox: '0 0 250 64', preserveAspectRatio: 'none' }, [drawing('path', { d: PULSE, 'vector-effect': 'non-scaling-stroke' })]);
  }

  function pulse() {
    const node = box('profile-pulse', [box('profile-pulse-line', [pulseLine()]), box('profile-pulse-window', [pulseLine()])]);
    node.setAttribute('aria-hidden', 'true');
    return node;
  }

  // ==================== The game: a market ====================

  const CANDLE_COUNT = 44;
  const CANDLE_STEP = 14;
  const CANDLE_WIDTH = 8;
  const CHART_WIDTH = CANDLE_COUNT * CANDLE_STEP;
  // As high as the button (css/home-buttons.css).
  const CHART_HEIGHT = 124;
  const SECONDS_PER_ROUND = 34;
  const SPEED_POINTED_AT = 4;
  const STEPS_PER_CANDLE = 4;

  // Where a candle closes, in pixels from the top. Waves that end where they start: after
  // CANDLE_COUNT candles the market goes round again without a jump.
  function closeAt(candle) {
    const turn = (candle / CANDLE_COUNT) * Math.PI * 2;
    return 62 + 19 * Math.sin(turn + 0.6) + 11 * Math.sin(turn * 3 + 1.1) + 9 * Math.sin(turn * 7 + 2) + 6 * Math.sin(turn * 13 + 0.3);
  }

  function middleOf(candle) {
    return candle * CANDLE_STEP + CANDLE_STEP / 2;
  }

  // The height of the chart, in pixels from the top, this many pixels from its left edge.
  function priceAt(left) {
    const position = (left - CANDLE_STEP / 2) / CANDLE_STEP;
    const candle = Math.floor(position);
    return closeAt(candle) + (closeAt(candle + 1) - closeAt(candle)) * (position - candle);
  }

  // Each opens where the one before closed. The wicks only have to look uneven.
  function candle(index) {
    const open = closeAt(index - 1);
    const close = closeAt(index);
    const top = Math.min(open, close);
    const height = Math.max(2, Math.abs(open - close));
    const wickTop = top - 3 - ((index * 37) % 11) * 0.7;
    const wickBottom = top + height + 3 + ((index * 53) % 13) * 0.6;
    const left = middleOf(index) - CANDLE_WIDTH / 2;
    return drawing('path', {
      class: close <= open ? 'game-button-up' : 'game-button-down',
      d: 'M' + left + ' ' + top.toFixed(1) + 'h' + CANDLE_WIDTH + 'v' + height.toFixed(1) + 'h-' + CANDLE_WIDTH + 'z'
        + 'M' + (middleOf(index) - 0.75) + ' ' + wickTop.toFixed(1) + 'h1.5v' + (wickBottom - wickTop).toFixed(1) + 'h-1.5z',
    });
  }

  // Two rounds, one after the other: while the first leaves at the left, the second fills the button.
  function marketChart() {
    const candles = Array.from({ length: CANDLE_COUNT * 2 }, (_, index) => index);
    const line = candles.map((index) => middleOf(index) + ' ' + closeAt(index).toFixed(1)).join('L');
    const area = drawing('path', { class: 'game-button-area', d: 'M' + line + 'V' + CHART_HEIGHT + 'H' + middleOf(0) + 'z' });
    const width = CHART_WIDTH * 2;
    return drawing('svg', { width, height: CHART_HEIGHT, viewBox: '0 0 ' + width + ' ' + CHART_HEIGHT }, [area, ...candles.map(candle)]);
  }

  // One round of the price where the chart leaves the button, which depends on how wide it is.
  function priceSteps(chartWidth) {
    const count = CANDLE_COUNT * STEPS_PER_CANDLE;
    return Array.from({ length: count + 1 }, (_, index) => ({ transform: 'translateY(' + priceAt(chartWidth + (index / count) * CHART_WIDTH).toFixed(2) + 'px)' }));
  }

  function fillGameButton(button) {
    const chart = button.querySelector('.game-button-chart');
    const price = button.querySelector('.game-button-price');
    const drawn = marketChart();
    chart.replaceChildren(drawn);

    const stands = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const round = { duration: SECONDS_PER_ROUND * 1000, iterations: Infinity };
    const market = drawn.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-' + CHART_WIDTH + 'px)' }], round);
    if (stands) market.pause();
    let ride = null;

    // Also when the page shows the button for the first time: until then it has no width.
    new ResizeObserver(() => {
      if (!chart.clientWidth) return;
      if (ride) ride.cancel();
      ride = price.animate(priceSteps(chart.clientWidth), round);
      if (stands) ride.pause();
      ride.currentTime = market.currentTime;
      ride.playbackRate = market.playbackRate;
    }).observe(chart);

    const setSpeed = (speed) => [market, ride].forEach((animation) => animation && animation.updatePlaybackRate(speed));
    ['pointerenter', 'focus'].forEach((name) => button.addEventListener(name, () => setSpeed(SPEED_POINTED_AT)));
    ['pointerleave', 'blur'].forEach((name) => button.addEventListener(name, () => setSpeed(1)));
  }

  return { pulse, fillGameButton, priceAt, priceSteps, CHART_WIDTH, CHART_HEIGHT };
})();
