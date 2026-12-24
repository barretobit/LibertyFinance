/* ===== PORTFOLIO: what the player has and how it went (max/js/game-portfolio.js) ===== */

const GamePortfolio = (() => {
  const { make, toned, picker, figures, table, panel, note, swap } = GameElements;
  const { state } = GameStore;
  const TYPE_NAMES = { Stock: 'Shares', Etf: 'Funds', Crypto: 'Crypto', Metal: 'Metals' };

  let view;
  let chart;
  let measure = 'netWorth';
  let days = [];
  let daysOf = null;
  const boxes = {};

  // ----- The line since the start -----

  async function loadDays() {
    const key = state.gameId + ' ' + state.game.lastDay;
    if (daysOf === key) return drawChart();
    daysOf = key;
    try {
      days = await GameApi.days(state.gameId);
      drawChart();
    } catch (error) {
      daysOf = null;
      if (!GameActions.isSignedOut(error)) GameActions.say(error.message, 'problem');
    }
  }

  function drawChart() {
    const { game } = state;
    const inAccount = 1 / state.market.dollars[game.currency];
    const measures = {
      netWorth: { of: (day) => day.netWorth * inAccount, now: game.netWorth, format: (value) => GameFormat.money(value, game.currency), axis: GameFormat.axisMoney },
      returnShare: { of: (day) => day.returnIndex - 1, now: game.returnShare, format: (value) => GameFormat.signedShare(value), axis: (value) => GameFormat.signedShare(value, 1), baseline: 0, changeOf: (value, before) => GameChart.growth(1 + value, 1 + before) },
      freedom: { of: (day) => day.freedom, now: game.freedom, format: GameFormat.years, axis: (value) => GameFormat.number(value, 1) },
    };
    const { of, now, format, axis, baseline, changeOf } = measures[measure];
    const points = days.map((day) => ({ day: day.day, close: of(day) }));
    if (points.length) points.push({ day: game.lastDay, isLive: true, close: now });
    chart.show({ points, format, axisFormat: axis, baseline, changeOf, emptyText: 'The line starts after your first day.' });
  }

  // ----- Bars -----

  // Shares of a whole, the largest first. entries: [[name, amount]].
  function shareBars(entries) {
    const positive = entries.filter(([, amount]) => amount > 0).sort((first, second) => second[1] - first[1]);
    const total = positive.reduce((sum, [, amount]) => sum + amount, 0);
    if (!total) return note('Nothing to show yet.');
    return make('div', { class: 'game-bars' }, positive.map(([name, amount]) => make('div', { class: 'game-bar', title: GameFormat.money(amount, state.game.currency) },
      make('span', { text: name }),
      make('span', { class: 'game-bar-track' }, make('i', { style: 'width:' + ((amount / positive[0][1]) * 100).toFixed(1) + '%' })),
      make('span', { class: 'game-bar-value', text: GameFormat.share(amount / total, 1) }))));
  }

  function wealthParts() {
    const { game } = state;
    const parts = new Map();
    const add = (name, amount) => parts.set(name, (parts.get(name) || 0) + amount);
    for (const position of game.positions.filter((entry) => !entry.short)) add(TYPE_NAMES[position.type], position.inAccount);
    for (const option of game.options.filter((entry) => !entry.written)) add('Options', option.inAccount);
    add('Cash', game.cash);
    for (const home of game.homes) add('Homes, less mortgage', (home.value - home.mortgage) * game.cityUnitInAccount);
    for (const car of game.cars) add('Cars', car.sellPrice * game.cityUnitInAccount);
    for (const watch of game.watches) add('Watches', watch.sellPrice * game.cityUnitInAccount);
    return [...parts];
  }

  function currencyParts() {
    const { game } = state;
    const parts = new Map();
    const add = (name, amount) => parts.set(name, (parts.get(name) || 0) + amount);
    for (const wallet of game.wallets) add(wallet.currency, wallet.inAccount);
    for (const position of game.positions) add(position.currency, position.inAccount);
    for (const option of game.options) add(option.currency, option.inAccount);
    return [...parts];
  }

  // ----- Cash -----

  function exchangeForm() {
    const { currencies } = state.rules.broker;
    const { game } = state;
    const choice = (label, chosen, codes) => make('select', { class: 'game-input', 'aria-label': label }, codes.map((code) => make('option', { value: code, selected: code === chosen, text: code })));
    const owned = game.wallets.filter((wallet) => wallet.balance > 0).map((wallet) => wallet.currency);
    const from = choice('From', game.currency, owned.length ? owned : [game.currency]);
    const to = choice('To', game.currency === 'USD' ? 'EUR' : 'USD', [...new Set([...currencies, ...Object.keys(state.market.dollars)])]);
    const amount = make('input', { class: 'game-input', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0', 'aria-label': 'Amount' });
    const form = make('form', { class: 'game-exchange', onsubmit: async (event) => {
      event.preventDefault();
      const units = MaxForms.parseNumber(amount.value, 2);
      if (!units) return amount.focus();
      const order = { side: 'Exchange', symbol: from.value, toCurrency: to.value, units };
      const button = form.querySelector('[type="submit"]');
      let preview;
      try {
        preview = await GameApi.preview(state.gameId, order);
      } catch (error) {
        if (!GameActions.isSignedOut(error)) GameActions.say(error.message, 'problem');
        return;
      }
      if (preview.problem) return GameActions.say(preview.problem, 'problem');
      const agreed = await GameActions.ask({
        title: 'EXCHANGE', action: 'EXCHANGE',
        rows: [['You give', GameFormat.money(units, from.value)], ['Rate', GameFormat.price(preview.price)], ['Fee', GameFormat.money(preview.commission, to.value)], ['You receive about', make('strong', { text: GameFormat.money(preview.total, to.value) })], ['When', preview.when]],
      });
      if (agreed && (await GameActions.perform(button, () => GameApi.placeOrder(state.gameId, order), 'Exchange ordered.'))) amount.value = '';
    } }, amount, from, make('span', { text: 'TO' }), to, make('button', { class: 'game-button', type: 'submit', text: 'EXCHANGE' }));
    return form;
  }

  function drawCash() {
    const { game } = state;
    // An amount being typed stays.
    if (boxes.cash.contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement.tagName)) return;
    swap(boxes.cash, make('h2', { class: 'game-panel-title', text: 'CASH' }),
      table([{ label: 'CURRENCY' }, { label: 'BALANCE', class: 'game-cell-number' }, { label: 'IN ' + game.currency, class: 'game-cell-number' }, { label: 'INTEREST', class: 'game-cell-number' }],
        game.wallets.map((wallet) => [wallet.currency, toned(GameFormat.amountOf(wallet.balance, wallet.currency), Math.min(0, wallet.balance)), GameFormat.number(wallet.inAccount, 0), GameFormat.share(wallet.interestRate)]), { caption: 'Cash per currency' }),
      note('What you buy in another currency is exchanged for you, for the same fee.'), exchangeForm());
  }

  // ----- The account -----

  function settingSwitch(name, label, text, details) {
    const { game } = state;
    const input = make('input', { type: 'checkbox', 'data-key': name, checked: game[name], onchange: async () => {
      const settings = { margin: game.margin, reinvestDividends: game.reinvestDividends, [name]: input.checked };
      const worked = await GameActions.perform(input, () => GameApi.updateSettings(state.gameId, settings), 'Saved.');
      if (!worked) input.checked = !input.checked;
    } });
    return make('label', { class: 'game-setting' }, input, make('span', {}, make('strong', { text: label }), make('small', { text })), details);
  }

  function drawAccount() {
    const { game } = state;
    const { broker } = state.rules;
    const share = (value) => GameFormat.share(value, 0);
    const room = game.brokerValue - game.maintenance;
    swap(boxes.account, make('h2', { class: 'game-panel-title', text: 'BROKER ACCOUNT' }),
      figures([
        ['Value of the account', GameFormat.money(game.brokerValue, game.currency)],
        ['Invested', GameFormat.money(game.invested, game.currency)],
        ['Available to trade', GameFormat.money(game.availableFunds, game.currency)],
        game.maintenance > 0 && ['Needed to keep positions', GameFormat.money(game.maintenance, game.currency)],
        game.maintenance > 0 && ['Room before a margin call', toned(GameFormat.money(room, game.currency), room)],
      ]),
      settingSwitch('margin', 'MARGIN ACCOUNT', 'Trade with borrowed money and sell short. The broker asks for ' + share(broker.shareInitialMargin) + ' of a share\'s price and ' + share(broker.etfInitialMargin)
        + ' of a fund\'s, and sells your positions when the account falls below what it needs. From USD ' + GameFormat.number(broker.marginMinimum, 0) + ' on.'),
      settingSwitch('reinvestDividends', 'REINVEST DIVIDENDS', 'Every dividend buys more of the same share at the close of the day.'));
  }

  function drawTaxes() {
    const { game } = state;
    const { taxes } = game;
    const city = GameStore.cityOf(game.city);
    const money = (amount) => GameFormat.money(amount, game.cityCurrency);
    swap(boxes.taxes, make('h2', { class: 'game-panel-title', text: 'TAXES THIS YEAR' }),
      figures([
        ['On gains', money(taxes.gains)], ['On dividends, interest and rent', money(taxes.income)], ['On wealth', money(taxes.wealth)],
        ['Due at the end of the year', make('strong', { text: money(taxes.total) }), 'game-figure-total'],
        taxes.lossesLeft > 0 && ['Losses kept for later gains', money(taxes.lossesLeft)],
      ]),
      taxes.isTrader ? make('p', { class: 'game-problem', text: 'You trade so much that ' + city.name + ' taxes your gains as income: ' + GameFormat.share(city.traderRate, 0) + '.' }) : null,
      make('ul', { class: 'game-notes' }, city.notes.map((text) => make('li', { text }))));
  }

  // ----- Set up -----

  function build(root) {
    view = root;
    const chartBox = make('div', { class: 'game-wealth-chart' });
    boxes.summary = make('div', { class: 'game-tiles' });
    for (const name of ['parts', 'currencies', 'account', 'taxes']) boxes[name] = make('div', {});
    for (const name of ['positions', 'orders', 'plans', 'cash']) boxes[name] = make('div', { class: 'game-table-box' });
    view.append(boxes.summary, make('div', { class: 'game-board' },
      make('div', { class: 'game-board-column' }, panel(null, { 'aria-label': 'Since the start' }, picker('What the line shows', [{ value: 'netWorth', label: 'NET WORTH' }, { value: 'returnShare', label: 'RETURN' }, { value: 'freedom', label: 'FREEDOM' }], measure, (value) => {
        measure = value;
        drawChart();
      }), chartBox),
      panel('POSITIONS', {}, boxes.positions),
      panel('OPEN ORDERS', {}, boxes.orders, make('h3', { class: 'game-subtitle', text: 'SAVINGS PLANS' }), boxes.plans),
      panel(null, { 'aria-label': 'Taxes' }, boxes.taxes)),
      make('div', { class: 'game-board-column' }, panel(null, { 'aria-label': 'Broker account' }, boxes.account),
        panel('WHAT YOU OWN', {}, boxes.parts, make('h3', { class: 'game-subtitle', text: 'AT THE BROKER, BY CURRENCY' }), boxes.currencies),
        panel(null, { 'aria-label': 'Cash' }, boxes.cash))));
    chart = GameChart.create(chartBox, 'Your game since the start');
  }

  function tile(label, value, detail) {
    return make('div', { class: 'game-tile' }, make('span', { text: label }), make('strong', {}, value), detail ? make('small', {}, detail) : null);
  }

  function update(part) {
    const { game } = state;
    if (!game || part === 'quotes') return;
    const invested = game.positions.reduce((sum, position) => sum + position.gain, 0) + game.options.reduce((sum, option) => sum + option.gain, 0);
    swap(boxes.summary,
      tile('NET WORTH', GameFormat.money(game.netWorth, game.currency), toned(GameFormat.money(game.todayChange, game.currency, { sign: true }) + ' today', game.todayChange)),
      tile('RETURN', toned(GameFormat.signedShare(game.returnShare), game.returnShare), 'of your investments, after costs'),
      tile('OPEN GAINS', toned(GameFormat.money(invested, game.currency, { sign: true }), invested), 'before taxes'),
      tile('FREEDOM', GameFormat.years(game.freedom), 'you could live without a salary'));
    swap(boxes.positions, GameTrade.positionsTable());
    swap(boxes.orders, GameTrade.ordersTable());
    swap(boxes.plans, game.plans.length ? GameTrade.plansTable(game.plans) : note('None yet. DETAILS below a chart starts one.'));
    swap(boxes.parts, shareBars(wealthParts()));
    swap(boxes.currencies, shareBars(currencyParts()));
    drawCash();
    drawAccount();
    drawTaxes();
    loadDays();
  }

  return { build, update };
})();
