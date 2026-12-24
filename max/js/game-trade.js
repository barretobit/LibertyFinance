/* ===== TRADE: markets, chart and order ticket (max/js/game-trade.js) =====
 *
 * On a computer the three columns stand side by side. On a phone the list comes first; an asset
 * picked from it opens its chart and ticket, with a way back (data-pane on the view).
 */

const GameTrade = (() => {
  const { make, draw, toned, picker, figures, table, note, swap } = GameElements;
  const { state } = GameStore;
  const CLASSES = [['favourites', '★'], ['held', 'Mine'], ['Stock', 'Shares'], ['Etf', 'Funds'], ['Crypto', 'Crypto'], ['Metal', 'Metals']];
  // In months. The game has the range of each day of the last months: candles. What starts before is a line of Randata's closes.
  const PERIODS = [['1M', 1], ['3M', 3], ['6M', 6], ['1Y', 12], ['5Y', 60], ['10Y', 120]];
  const CANDLE_PERIODS = new Set(['1M', '3M', '6M']);
  const AVERAGES = [{ length: 20, class: 'game-average-short' }, { length: 50, class: 'game-average-long' }];
  const SYMBOL_KEY = 'liberty-finance-max-game-symbol';
  const QUOTES_AT_ONCE = 50;

  let view;
  let list;
  let search;
  let classPicker;
  let headBox;
  let detailBox;
  let chart;
  let ticket;
  let symbol = null;
  let className = 'Stock';
  let period = '3M';
  let showsAverages = false;
  let detail = 'positions';
  let bars = [];
  let closes = null;
  let expiry = null;
  let chain = null;
  const rows = new Map();
  let listedDay = null;

  // ----- The list of markets -----

  function heldSymbols() {
    const { game } = state;
    return game ? [...new Set([...game.positions, ...game.options, ...game.orders.filter((order) => order.side !== 'Exchange')].map((entry) => entry.symbol))] : [];
  }

  function listed() {
    const words = search.value.trim().toLowerCase();
    const all = [...state.assets.values()];
    if (words) {
      const found = all.filter((asset) => asset.symbol.toLowerCase().includes(words) || asset.name.toLowerCase().includes(words) || asset.exchange.toLowerCase().includes(words));
      const rank = (asset) => (asset.symbol.toLowerCase().startsWith(words) ? 0 : asset.name.toLowerCase().startsWith(words) ? 1 : 2);
      return found.sort((first, second) => rank(first) - rank(second));
    }
    if (className === 'favourites') return GameStore.favourites().map((entry) => state.assets.get(entry)).filter(Boolean);
    if (className === 'held') return heldSymbols().map((entry) => state.assets.get(entry)).filter(Boolean);
    // Shares by their exchange, New York first; the rest by name.
    const place = (asset) => (asset.exchange === 'New York' ? '' : asset.exchange);
    return all.filter((asset) => asset.type === className).sort((first, second) => place(first).localeCompare(place(second)) || first.name.localeCompare(second.name));
  }

  function drawList() {
    rows.clear();
    listedDay = state.market.day;
    const assets = listed();
    const isGrouped = className === 'Stock' && !search.value.trim();
    let exchange = null;
    list.replaceChildren(...assets.flatMap((asset) => {
      const price = make('span', { class: 'game-market-price' });
      const change = make('span', { class: 'game-market-change' });
      const dot = make('i', { class: 'game-open-dot' });
      const flag = GameFlags.of(asset.exchange);
      const row = make('button', { class: 'game-market', 'aria-pressed': String(asset.symbol === symbol), onclick: () => choose(asset.symbol, true) },
        make('span', { class: 'game-market-symbol' }, dot, flag && make('img', { class: 'game-flag', src: flag.file, alt: flag.country, title: flag.country }), asset.symbol), price,
        make('span', { class: 'game-market-name', text: asset.name }), change);
      rows.set(asset.symbol, { row, price, change, dot });
      if (!isGrouped || asset.exchange === exchange) return [row];
      exchange = asset.exchange;
      return [make('h3', { class: 'game-market-group' }, asset.exchange, make('small', { text: asset.opens.substring(0, 5) + ' – ' + asset.closes.substring(0, 5) + ' there' })), row];
    }));
    if (assets.length === 0) list.append(note(search.value.trim() ? 'Nothing found.' : className === 'held' ? 'Nothing here yet. What you own and your open orders show up here.' : 'Tap the star of an asset to keep it here.'));
    drawPrices();
  }

  function drawPrices() {
    for (const [entry, { price, change, dot }] of rows) {
      const asset = state.assets.get(entry);
      const share = GameStore.changeOf(entry);
      price.replaceChildren(GameFormat.price(GameStore.priceOf(entry)), make('small', { text: ' ' + asset.currency }));
      change.className = 'game-market-change game-tone-' + GameFormat.tone(share);
      change.textContent = share === null ? '–' : GameFormat.signedShare(share);
      const isOpen = GameStore.isOpen(entry);
      dot.classList.toggle('game-is-open', isOpen);
      dot.title = isOpen ? 'Open now' : 'Closed now';
    }
  }

  function markChosen() {
    for (const [entry, { row }] of rows) row.setAttribute('aria-pressed', String(entry === symbol));
  }

  // The symbols whose live price matters now: the chosen one, what the player holds and the rows in sight.
  function wantedSymbols() {
    const wanted = new Set([symbol, ...heldSymbols()].filter(Boolean));
    if (view && !view.hidden) {
      const area = list.getBoundingClientRect();
      for (const [entry, { row }] of rows) {
        if (wanted.size >= QUOTES_AT_ONCE) break;
        const place = row.getBoundingClientRect();
        if (place.height && place.bottom > Math.max(0, area.top) && place.top < Math.min(innerHeight, area.bottom)) wanted.add(entry);
      }
    }
    return [...wanted].slice(0, QUOTES_AT_ONCE);
  }

  // ----- The asset -----

  function choose(chosen, opensPane = false, side) {
    if (!state.assets.has(chosen)) return;
    const isOther = chosen !== symbol;
    symbol = chosen;
    if (opensPane) {
      view.dataset.pane = 'asset';
      if (matchMedia('(max-width: 899px)').matches) scrollTo(0, 0);
    }
    try {
      localStorage.setItem(SYMBOL_KEY, chosen);
    } catch (storageError) {
      // for this visit only
    }
    markChosen();
    if (isOther) {
      bars = [];
      closes = null;
      chain = null;
      expiry = null;
      if (detail === 'options' && !state.assets.get(chosen).hasOptions) detail = 'positions';
      loadPrices();
      GameStore.refreshQuotes([chosen]).catch(() => {});
    }
    ticket.show(chosen, side);
    drawHead();
    drawDetail();
  }

  async function loadPrices() {
    const wanted = symbol;
    drawPeriod();
    try {
      const loaded = await GameApi.bars(wanted);
      if (wanted !== symbol) return;
      bars = loaded;
      drawPeriod();
      if (!hasCandles()) await loadCloses();
    } catch (error) {
      if (!GameActions.isSignedOut(error)) GameActions.say('No chart: ' + error.message, 'problem');
    }
  }

  async function loadCloses() {
    const wanted = symbol;
    if (closes) return;
    try {
      const loaded = await MaxWallStreetStore.closesOf(wanted);
      if (wanted !== symbol) return;
      // The prices traded, as in the shorter periods: the game pays dividends on their own.
      closes = loaded.date.map((day, index) => ({ day, close: loaded.realClose[index] > 0 ? loaded.realClose[index] : loaded.close[index] })).filter((point) => point.close > 0);
    } catch (error) {
      if (wanted !== symbol) return;
      closes = [];
    }
    drawPeriod();
  }

  function periodMonths() {
    return PERIODS.find(([name]) => name === period)[1];
  }

  // Randata's closes, kept for some hours, with the days the game knows since.
  function longCloses() {
    const last = closes.length ? closes[closes.length - 1].day : '';
    return [...closes, ...bars.filter((bar) => bar.day > last)];
  }

  // Candles need the game's days to reach back to the start of the period, or to the first day of a younger asset.
  function hasCandles() {
    if (!CANDLE_PERIODS.has(period)) return false;
    if (GameChart.periodStart(bars, periodMonths()).isWhole) return true;
    return Boolean(closes) && bars.length > 0 && bars[0].day <= longCloses()[0].day;
  }

  // What the chart shows: the points of the period, the closes before them, and whether they fill the period.
  function chartPoints() {
    const quote = state.quotes.get(symbol);
    const known = hasCandles() ? bars : closes ? longCloses() : [];
    const { index, isWhole } = GameChart.periodStart(known, periodMonths());
    const points = known.slice(index);
    const last = points[points.length - 1];
    if (last && quote && quote.price !== quote.previousPrice) {
      points.push({ day: last.day, isLive: true, open: quote.previousPrice, high: Math.max(quote.previousPrice, quote.price), low: Math.min(quote.previousPrice, quote.price), close: quote.price });
    }
    return { points, earlier: known.slice(0, index).map((point) => point.close), isWhole };
  }

  // The change since the day before and over the period picked, or since the first price of a younger asset.
  function changes() {
    const { points, isWhole } = chartPoints();
    const shares = [['1D', GameStore.changeOf(symbol)]];
    if (points.length > 1) shares.push([isWhole ? period : 'Since ' + GameFormat.day(points[0].day), GameChart.growth(points[points.length - 1].close, points[0].close)]);
    return make('div', { class: 'game-asset-changes' }, shares.filter(([, share]) => share !== null).map(([name, share]) => make('span', {}, make('small', { text: name + ' ' }), toned(GameFormat.signedShare(share), share))));
  }

  function drawHead() {
    const asset = state.assets.get(symbol);
    if (!asset) return;
    const isOpen = GameStore.isOpen(symbol);
    const isFavourite = GameStore.isFavourite(symbol);
    swap(headBox,
      make('button', { class: 'game-back-to-list', 'data-key': 'list', 'aria-label': 'Back to the markets', onclick: () => { view.dataset.pane = 'list'; } }, draw('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, draw('path', { d: 'M15 5l-7 7 7 7' }))),
      make('div', { class: 'game-asset-name' },
        make('h1', {}, asset.name),
        make('p', {}, asset.symbol + ' · ' + asset.exchange + ' · ', make('span', { class: isOpen ? 'game-open-word' : '', text: isOpen ? 'Open' : 'Closed' }))),
      make('div', { class: 'game-asset-price' },
        make('strong', { text: GameFormat.price(GameStore.priceOf(symbol)) + ' ' + asset.currency }),
        changes()),
      make('button', {
        class: 'game-star', 'data-key': 'star', 'aria-pressed': String(isFavourite), 'aria-label': (isFavourite ? 'Remove from' : 'Add to') + ' your favourites', text: isFavourite ? '★' : '☆',
        onclick: () => {
          GameStore.toggleFavourite(symbol);
          drawHead();
          if (className === 'favourites') drawList();
        },
      }));
  }

  // The average price paid, waiting orders and exits, as lines over the prices.
  function levels() {
    const lines = [];
    const { game } = state;
    for (const position of game.positions.filter((entry) => entry.symbol === symbol)) lines.push({ price: position.averagePrice, label: position.short ? 'Sold short at' : 'You paid', tone: 'own' });
    for (const order of game.orders.filter((entry) => entry.symbol === symbol && !entry.option)) {
      const { side } = order;
      if (order.stopPrice) lines.push({ price: order.stopPrice, label: side + ' stop', tone: 'order' });
      if (order.limitPrice) lines.push({ price: order.limitPrice, label: side + ' limit', tone: 'order' });
    }
    return lines;
  }

  // The chart, and above it the change over its period.
  function drawPeriod() {
    drawHead();
    drawChart();
  }

  function drawChart() {
    const isCandles = hasCandles();
    const { points, earlier } = chartPoints();
    chart.show({
      points, kind: isCandles ? 'candles' : 'line', averages: showsAverages ? AVERAGES : [], earlier, lines: state.game ? levels() : [],
      emptyText: (isCandles ? bars.length : closes) ? 'No prices for this period.' : 'Loading…',
    });
  }

  // ----- Below the chart -----

  function optionName(entry) {
    return GameFormat.price(entry.strike) + ' ' + entry.kind + ' ' + GameFormat.day(entry.expiry);
  }

  function describeOrder(order) {
    if (order.side === 'Exchange') return 'Exchange ' + GameFormat.money(order.units, order.symbol) + ' into ' + order.toCurrency;
    const parts = [order.side, GameFormat.units(order.units), order.symbol];
    if (order.option) parts.push(optionName(order.option));
    if (order.stopPrice) parts.push('stop ' + GameFormat.price(order.stopPrice));
    if (order.limitPrice) parts.push('limit ' + GameFormat.price(order.limitPrice));
    if (order.trailShare) parts.push('trailing ' + GameFormat.share(order.trailShare, 1));
    if (order.takeProfit) parts.push('· profit at ' + GameFormat.price(order.takeProfit));
    if (order.stopLoss) parts.push('· loss at ' + GameFormat.price(order.stopLoss));
    return parts.join(' ');
  }

  function ordersTable() {
    const { game, gameId } = state;
    if (game.orders.length === 0) return note('No open orders.');
    return table([{ label: 'Order' }, { label: 'Trades' }, { label: '', class: 'game-cell-action' }], game.orders.map((order) => [
      describeOrder(order),
      order.when + (order.goodUntil ? ', until ' + GameFormat.day(order.goodUntil) : '') + (order.twinId ? '. Cancels its twin once it trades' : ''),
      make('button', { class: 'game-link', 'data-key': 'cancel-' + order.id, text: 'Cancel', onclick: (event) => GameActions.perform(event.target, () => GameApi.cancelOrder(gameId, order.id), 'Order cancelled.') }),
    ]), { caption: 'Open orders' });
  }

  function positionsTable() {
    const { game } = state;
    if (game.positions.length === 0 && game.options.length === 0) return note('You own nothing yet. Pick an asset, enter an amount and press Buy.');
    const columns = [{ label: 'Asset' }, { label: 'Units', class: 'game-cell-number game-widest-only' }, { label: 'Paid', class: 'game-cell-number game-widest-only' }, { label: 'Price', class: 'game-cell-number game-wide-only' },
      { label: 'Value in ' + game.currency, class: 'game-cell-number' }, { label: 'Today', class: 'game-cell-number game-wide-only' }, { label: 'Gain', class: 'game-cell-number' }, { label: '', class: 'game-cell-action' }];
    const open = (chosen, side) => (event) => {
      event.stopPropagation();
      GameTrade.open(chosen, side);
    };
    const positions = game.positions.map((position) => ({
      current: position.symbol === symbol, class: 'game-row-link', onclick: open(position.symbol),
      cells: [
        make('span', { title: position.name }, position.symbol, position.short ? make('small', { class: 'game-label', text: ' short' }) : null),
        GameFormat.units(Number(position.units.toFixed(4))), GameFormat.price(position.averagePrice), GameFormat.price(position.price), GameFormat.number(position.inAccount, 0),
        toned(GameFormat.money(position.todayGain, game.currency, { sign: true }), position.todayGain),
        make('span', { class: 'game-cell-gain' }, toned(GameFormat.money(position.gain, game.currency, { sign: true }), position.gain), ' ',
          position.gainShare === null ? null : toned(GameFormat.signedShare(position.gainShare, 1), position.gainShare)),
        make('button', { class: 'game-link', 'data-key': 'close-' + position.symbol, text: position.short ? 'Cover' : 'Sell', onclick: open(position.symbol, position.short ? 'Cover' : 'Sell') }),
      ],
    }));
    const options = game.options.map((option) => ({
      class: 'game-row-link', onclick: open(option.symbol),
      cells: [
        make('span', {}, option.symbol + ' ' + optionName(option), option.written ? make('small', { class: 'game-label', text: ' written' }) : null),
        GameFormat.units(option.contracts), GameFormat.number(option.averagePrice, 2), GameFormat.number(option.price, 2), GameFormat.number(option.inAccount, 0), '',
        toned(GameFormat.money(option.gain, game.currency, { sign: true }), option.gain),
        make('button', { class: 'game-link', 'data-key': 'option-' + option.id, text: 'Close', onclick: (event) => {
          event.stopPropagation();
          closeOption(option);
        } }),
      ],
    }));
    return table(columns, [...positions, ...options], { caption: 'What you own' });
  }

  function closeOption(option) {
    GameTrade.open(option.symbol);
    ticket.showOption(option.symbol, {
      kind: option.kind, strike: option.strike, expiry: option.expiry, bid: option.price, ask: option.price, contracts: option.contracts,
      currency: option.currency, unitsPerContract: option.unitsPerContract, price: GameStore.priceOf(option.symbol),
    }, option.written ? 'Buy' : 'Sell');
  }

  async function loadChain() {
    const wanted = symbol;
    try {
      const loaded = await GameApi.options(state.gameId, wanted, expiry);
      if (wanted !== symbol || detail !== 'options') return;
      chain = loaded;
      expiry = loaded.expiry;
      drawDetail();
      // The strikes around today's price come into view first.
      const body = detailBox.querySelector('.game-detail-body');
      const nearest = detailBox.querySelector('.game-put-in');
      if (nearest) body.scrollTop += nearest.getBoundingClientRect().top - body.getBoundingClientRect().top - body.clientHeight / 2;
    } catch (error) {
      if (!GameActions.isSignedOut(error)) GameActions.say(error.message, 'problem');
    }
  }

  function optionsTable() {
    if (!chain || chain.symbol !== symbol) {
      loadChain();
      return make('p', { class: 'auth-status loading-message', text: 'Loading…' });
    }
    const pick = (quote, kind, side) => {
      const isCall = kind === 'Call';
      const price = (isCall ? { Buy: quote.callAsk, Sell: quote.callBid } : { Buy: quote.putAsk, Sell: quote.putBid })[side];
      return make('button', {
        class: 'game-option-price', 'data-key': kind + side + quote.strike, 'aria-label': side + ' the ' + quote.strike + ' ' + kind,
        // Nobody pays anything for an option that is worth less than a cent.
        text: price > 0 ? GameFormat.number(price, 2) : '–', disabled: !(price > 0),
        onclick: () => {
          ticket.showOption(symbol, {
            kind, strike: quote.strike, expiry: chain.expiry, bid: isCall ? quote.callBid : quote.putBid, ask: isCall ? quote.callAsk : quote.putAsk,
            currency: chain.currency, unitsPerContract: chain.unitsPerContract, price: chain.price,
          }, side);
          document.querySelector('.game-ticket').scrollIntoView({ block: 'nearest', behavior: MaxPreferences.isCalm() ? 'auto' : 'smooth' });
        },
      });
    };
    const select = make('select', { class: 'game-input', 'data-key': 'expiry', 'aria-label': 'Last day', onchange: () => {
      expiry = select.value;
      loadChain();
    } }, chain.expiries.map((day) => make('option', { value: day, selected: day === chain.expiry, text: GameFormat.day(day) })));
    const numbers = 'game-cell-number';
    return make('div', { class: 'game-chain' },
      make('div', { class: 'game-chain-head' }, make('label', { class: 'game-chain-expiry' }, make('span', { class: 'game-field-label', text: 'Last day' }), select),
        note('A call gains when the price rises, a put when it falls. One contract is ' + chain.unitsPerContract + ' units, settled in cash on the last day. Expected swing: ' + GameFormat.share(chain.volatility, 0) + ' a year.')),
      table([{ label: 'Sell call', class: numbers }, { label: 'Buy call', class: numbers }, { label: 'Delta', class: numbers + ' game-wide-only' }, { label: 'Strike', class: 'game-cell-strike' },
        { label: 'Delta', class: numbers + ' game-wide-only' }, { label: 'Sell put', class: numbers }, { label: 'Buy put', class: numbers }],
      chain.quotes.map((quote) => ({
        class: quote.strike <= chain.price ? 'game-call-in' : 'game-put-in',
        cells: [pick(quote, 'Call', 'Sell'), pick(quote, 'Call', 'Buy'), GameFormat.number(quote.callDelta, 2), GameFormat.price(quote.strike), GameFormat.number(quote.putDelta, 2), pick(quote, 'Put', 'Sell'), pick(quote, 'Put', 'Buy')],
      })), { caption: 'Options on ' + symbol, className: 'game-chain-table' }));
  }

  function planForm(asset) {
    const { game } = state;
    const amount = make('input', { class: 'game-input', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '100', 'aria-label': 'Amount in ' + game.currency });
    let isWeekly = false;
    const form = make('form', { class: 'game-plan-form', onsubmit: async (event) => {
      event.preventDefault();
      const value = MaxForms.parseNumber(amount.value, 2);
      if (!value) return amount.focus();
      const worked = await GameActions.perform(form.querySelector('[type="submit"]'), () => GameApi.addPlan(state.gameId, { symbol: asset.symbol, amount: value, weekly: isWeekly }), 'Savings plan started.');
      if (worked) amount.value = '';
    } },
    make('label', { class: 'game-field' }, make('span', { class: 'game-field-label', text: 'Amount in ' + game.currency }), amount),
    picker('How often', [{ value: 'monthly', label: 'Monthly' }, { value: 'weekly', label: 'Weekly' }], 'monthly', (value) => { isWeekly = value === 'weekly'; }),
    make('button', { class: 'game-button game-button-primary', type: 'submit', text: 'Start plan' }));
    return form;
  }

  function detailsPanel() {
    const asset = state.assets.get(symbol);
    const plans = state.game.plans.filter((plan) => plan.symbol === symbol);
    const percent = (share) => GameFormat.share(share, 2, 0);
    return make('div', { class: 'game-columns' },
      figures([
        ['Trades in', asset.currency],
        ['Hours there', asset.opens.substring(0, 5) + ' – ' + asset.closes.substring(0, 5)],
        ['Swing in a year', asset.volatility === null ? '–' : GameFormat.share(asset.volatility, 0)],
        ['Commission', percent(asset.commissionRate) + ', at least ' + GameFormat.money(asset.commissionMinimum, asset.currency) + (GameStore.levelOf(state.game.level).brokerFeeFactor !== 1 ? ' (× ' + GameStore.levelOf(state.game.level).brokerFeeFactor + ' on your level)' : '')],
        asset.buyTax > 0 && ['Tax on buying', percent(asset.buyTax)],
        asset.sellTax > 0 && ['Tax on selling', percent(asset.sellTax)],
        ['Can be sold short', asset.canBeShort ? 'Yes' : 'No'],
        ['Options', asset.hasOptions ? 'Yes' : 'No'],
      ]),
      make('div', {}, make('h3', { class: 'game-subtitle', text: 'Savings plan' }), note('Buys for the same amount on the first trading day of every month or week.'),
        plans.length ? plansTable(plans) : null, planForm(asset)));
  }

  function plansTable(plans) {
    return table([{ label: 'Plan' }, { label: 'Next' }, { label: '', class: 'game-cell-action' }], plans.map((plan) => [
      plan.symbol + ', ' + GameFormat.money(plan.amount, state.game.currency) + (plan.weekly ? ' a week' : ' a month'), GameFormat.day(plan.nextOn, false),
      make('button', { class: 'game-link', 'data-key': 'plan-' + plan.id, text: 'Stop', onclick: (event) => GameActions.perform(event.target, () => GameApi.stopPlan(state.gameId, plan.id), 'Savings plan stopped.') }),
    ]), { caption: 'Savings plans' });
  }

  function drawDetail() {
    if (!symbol || !state.game) return;
    // A plan being typed stays.
    if (detail === 'details' && detailBox.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
    const asset = state.assets.get(symbol);
    const { game } = state;
    const before = detailBox.querySelector('.game-detail-body');
    const scrolled = before && detailBox.dataset.shows === detail + symbol ? before.scrollTop : 0;
    detailBox.dataset.shows = detail + symbol;
    const tabs = [['positions', 'Positions', game.positions.length + game.options.length], ['orders', 'Orders', game.orders.length], ...(asset.hasOptions ? [['options', 'Options']] : []), ['details', 'Details']];
    swap(detailBox,
      make('div', { class: 'game-subtabs', role: 'group', 'aria-label': 'Below the chart' }, tabs.map(([value, label, count]) => make('button', {
        'data-key': 'tab-' + value, 'aria-pressed': String(detail === value), text: label + (count ? ' ' + count : ''),
        onclick: () => {
          detail = value;
          drawDetail();
        },
      }))),
      make('div', { class: 'game-detail-body' }, { positions: positionsTable, orders: ordersTable, options: optionsTable, details: detailsPanel }[detail]()));
    detailBox.querySelector('.game-detail-body').scrollTop = scrolled;
  }

  // ----- Set up -----

  function build(root) {
    view = root;
    view.dataset.pane = 'list';
    search = make('input', { class: 'game-input', type: 'search', placeholder: 'Search  /', 'aria-label': 'Search all markets', autocomplete: 'off', spellcheck: 'false', oninput: drawList });
    search.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && rows.size) choose(rows.keys().next().value, true);
      if (event.key !== 'Escape') return;
      search.value = '';
      drawList();
      search.blur();
    });
    classPicker = picker('Kind of asset', CLASSES.map(([value, label]) => ({ value, label, title: value === 'favourites' ? 'Your favourites' : null })), className, (value) => {
      className = value;
      search.value = '';
      drawList();
      list.scrollTop = 0;
      GameStore.refreshQuotes(wantedSymbols()).catch(() => {});
    }, 'game-picker game-class-picker');
    list = make('div', { class: 'game-market-list', role: 'group', 'aria-label': 'Markets' });
    let scrollTimer = null;
    list.addEventListener('scroll', () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => GameStore.refreshQuotes(wantedSymbols()).catch(() => {}), 500);
    }, { passive: true });
    headBox = make('div', { class: 'game-asset-head' });
    const chartBox = make('div', { class: 'game-price-chart' });
    detailBox = make('div', { class: 'game-detail' });
    const ticketBox = make('aside', { class: 'game-panel game-ticket', 'aria-label': 'Order' });
    const averages = make('button', { class: 'game-pick game-averages', 'aria-pressed': 'false', title: 'The average close of the last 20 and 50 days', text: 'Averages', onclick: () => {
      showsAverages = !showsAverages;
      averages.setAttribute('aria-pressed', String(showsAverages));
      drawChart();
    } });
    const periods = picker('Period', PERIODS.map(([value]) => ({ value, label: value })), period, (value) => {
      period = value;
      drawPeriod();
      if (!hasCandles()) loadCloses();
    });
    // On a phone the ticket is below the chart: two buttons lead to it.
    const jump = (side) => () => {
      ticket.show(symbol, side);
      ticketBox.scrollIntoView({ behavior: MaxPreferences.isCalm() ? 'auto' : 'smooth' });
    };
    const quickSides = make('div', { class: 'game-quick-sides' }, make('button', { class: 'game-button game-submit-buy', text: 'Buy', onclick: jump('Buy') }), make('button', { class: 'game-button game-submit-sell', text: 'Sell', onclick: jump('Sell') }));
    view.append(
      make('aside', { class: 'game-panel game-markets', 'aria-label': 'Markets' }, search, classPicker, list),
      make('div', { class: 'game-panel game-asset' }, headBox, make('div', { class: 'game-chart-tools' }, periods, averages), chartBox, quickSides, detailBox),
      ticketBox);
    chart = GameChart.create(chartBox, 'Price chart');
    ticket = GameTicket.create(ticketBox);

    document.addEventListener('keydown', (event) => {
      if (view.hidden || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) return;
      if (event.key === '/') {
        event.preventDefault();
        search.focus();
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const symbols = [...rows.keys()];
        const next = symbols[symbols.indexOf(symbol) + (event.key === 'ArrowDown' ? 1 : -1)];
        if (!next) return;
        event.preventDefault();
        choose(next);
        rows.get(next).row.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  // The first asset shown: the one of the last visit, or a fund of the whole world.
  function firstSymbol() {
    let kept = null;
    try {
      kept = localStorage.getItem(SYMBOL_KEY);
    } catch (storageError) {
      // the usual one
    }
    return [kept, 'VT', 'AAPL', ...state.assets.keys()].find((candidate) => state.assets.has(candidate));
  }

  function update(part) {
    if (!state.game) return;
    if (part === 'quotes') {
      drawPrices();
      if (symbol) drawPeriod();
      return;
    }
    const isNewDay = listedDay !== state.market.day;
    if (isNewDay || className === 'held') drawList();
    if (!symbol) choose(firstSymbol());
    if (isNewDay) loadPrices();
    else drawPeriod();
    drawDetail();
    ticket.refresh();
  }

  return {
    build, update, redraw: drawPrices, wantedSymbols, describeOrder, ordersTable, positionsTable, plansTable,
    // From another view, or a row of the table: shows the asset with its ticket.
    open: (chosen, side) => {
      Game.show('trade');
      choose(chosen, true, side);
    },
  };
})();
