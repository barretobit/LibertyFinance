/* ===== What an option is worth on its last day (max/js/game-payoff.js) =====
 *
 * Plain arithmetic for the picture beside an option order: the result at every price of the share,
 * alone or together with shares held. The prices of options themselves come from the server.
 *
 * trade: { kind: 'Call'|'Put', strike, premium, units, isWritten, shares: { units, averagePrice } | null }
 * units: contracts × units per contract.
 */

const GamePayoff = (() => {
  const { make, draw } = GameElements;

  function resultAt(trade, price) {
    const intrinsic = Math.max(0, trade.kind === 'Call' ? price - trade.strike : trade.strike - price);
    const option = (intrinsic - trade.premium) * trade.units * (trade.isWritten ? -1 : 1);
    return option + (trade.shares ? (price - trade.shares.averagePrice) * trade.shares.units : 0);
  }

  // The result is a straight line on both sides of the strike: where it crosses zero, and its ends.
  // best and worst are null when there is no limit.
  function outcomes(trade) {
    const atZero = resultAt(trade, 0);
    const atStrike = resultAt(trade, trade.strike);
    const slope = resultAt(trade, trade.strike + 1) - atStrike;
    const breakEvens = [];
    if (atZero !== atStrike && atZero * atStrike < 0) breakEvens.push((trade.strike * atZero) / (atZero - atStrike));
    if (Math.abs(atStrike) < 1e-9) breakEvens.push(trade.strike);
    else if (Math.abs(slope) > 1e-9 && -atStrike / slope > 0) breakEvens.push(trade.strike - atStrike / slope);
    const isFlat = Math.abs(slope) < 1e-9;
    return {
      breakEvens,
      best: isFlat || slope < 0 ? Math.max(atZero, atStrike) : null,
      worst: isFlat || slope > 0 ? Math.min(atZero, atStrike) : null,
    };
  }

  // A picture of the results from 25% below to 25% above the price, wider for a far strike.
  function picture(trade, priceNow, currency) {
    const width = 300;
    const height = 132;
    const plot = { top: 10, bottom: 112 };
    const reach = Math.max(priceNow * 0.25, Math.abs(trade.strike - priceNow) * 1.5);
    const low = Math.max(0, priceNow - reach);
    const high = priceNow + reach;
    const prices = [low, ...[trade.strike, ...outcomes(trade).breakEvens].filter((price) => price > low && price < high), high].sort((first, second) => first - second);
    const results = prices.map((price) => resultAt(trade, price));
    const top = Math.max(0, ...results);
    const bottom = Math.min(0, ...results);
    const x = (price) => ((price - low) / (high - low)) * width;
    const y = (result) => plot.top + ((top - result) / (top - bottom || 1)) * (plot.bottom - plot.top);
    const area = (isGain) => 'M0 ' + y(0) + prices.map((price, index) => 'L' + x(price).toFixed(1) + ' ' + y(isGain ? Math.max(0, results[index]) : Math.min(0, results[index])).toFixed(1)).join('') + 'L' + width + ' ' + y(0) + 'Z';
    const label = (price, text, className) => draw('text', {
      class: className, x: Math.max(2, Math.min(width - 2, x(price))), y: height - 4, 'text-anchor': x(price) < 40 ? 'start' : x(price) > width - 40 ? 'end' : 'middle', text,
    });

    const cursor = draw('line', { class: 'game-payoff-cursor', y1: plot.top, y2: plot.bottom, visibility: 'hidden' });
    const svg = draw('svg', { viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': 'The result on the last day at every price of the share' },
      draw('path', { class: 'game-payoff-gain', d: area(true) }),
      draw('path', { class: 'game-payoff-loss', d: area(false) }),
      draw('line', { class: 'game-chart-grid', x1: 0, x2: width, y1: y(0), y2: y(0) }),
      draw('line', { class: 'game-payoff-now', x1: x(priceNow), x2: x(priceNow), y1: plot.top, y2: plot.bottom }),
      draw('path', { class: 'game-payoff-line', d: 'M' + prices.map((price, index) => x(price).toFixed(1) + ' ' + y(results[index]).toFixed(1)).join('L') }),
      label(priceNow, 'Now ' + GameFormat.price(priceNow), 'game-chart-axis game-label'),
      cursor);
    const readout = make('p', { class: 'game-payoff-readout', text: 'Point at the picture to read a result' });
    svg.addEventListener('pointermove', (event) => {
      const area = svg.getBoundingClientRect();
      const position = Math.max(0, Math.min(width, ((event.clientX - area.left) / area.width) * width));
      const price = low + (position / width) * (high - low);
      cursor.setAttribute('x1', position);
      cursor.setAttribute('x2', position);
      cursor.setAttribute('visibility', 'visible');
      const result = resultAt(trade, price);
      readout.replaceChildren('At ' + GameFormat.price(price) + ': ', GameElements.toned(GameFormat.money(result, currency, { sign: true }), result));
    });
    return make('div', { class: 'game-payoff' }, svg, readout);
  }

  return { resultAt, outcomes, picture };
})();
