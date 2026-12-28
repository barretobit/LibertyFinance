/* ===== The order ticket (js/game-ticket.js) =====
 *
 * Buy, sell, sell short or cover a share, fund, coin or metal; or trade an option picked from the
 * option list. While the player types, the server works out what the order would cost and whether
 * it is allowed (POST …/orders/preview): this file knows no fee, no tax and no margin rule.
 */

const GameTicket = (() => {
  const { make, picker, field, figures, swap } = GameElements;
  const { parseNumber, parsePercent, numberText } = MaxForms;
  const PREVIEW_WAIT = 350;
  const ORDER_TYPES = [
    ['Market', 'Market', 'Trades at the next price.'],
    ['Limit', 'Limit', 'Trades only at your price or a better one.'],
    ['Stop', 'Stop', 'Becomes a market order once the price reaches your stop.'],
    ['StopLimit', 'Stop Limit', 'Becomes a limit order once the price reaches your stop.'],
    ['TrailingStop', 'Trailing Stop', 'The stop follows the best price at a fixed distance and never moves back.'],
  ];

  function numberInput(name, onInput, label) {
    return make('input', { class: 'game-input', name, type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': label, oninput: onInput });
  }

  // Digits a price needs in a field: 342.43, 0.0123.
  function priceText(price) {
    return numberText(Number(price.toPrecision(price >= 1000 ? 7 : 6)));
  }

  function create(root) {
    const ticket = { symbol: null, side: 'Buy', type: 'Market', isAmount: true, option: null, withShares: true };
    let previewTimer = null;
    let previewCount = 0;
    let preview = null;

    const changed = () => {
      describe();
      schedulePreview();
    };

    // ----- The fields, built once so that a refresh never takes away what is typed -----

    const title = make('div', { class: 'game-ticket-title' });
    const sides = make('div', { class: 'game-sides', role: 'group', 'aria-label': 'Buy or Sell' });
    const typeSelect = make('select', { class: 'game-input', name: 'type', onchange: () => {
      ticket.type = typeSelect.value;
      suggestPrices();
      layout();
      changed();
    } }, ORDER_TYPES.map(([value, label]) => make('option', { value, text: label })));
    const typeHint = make('small', { class: 'game-hint' });
    const quantity = numberInput('quantity', changed, 'How Much');
    const byPicker = picker('Count In', [{ value: 'amount', label: 'Money' }, { value: 'units', label: 'Units' }], 'amount', (value) => {
      const before = parseNumber(quantity.value, 8);
      const price = GameStore.priceOf(ticket.symbol);
      ticket.isAmount = value === 'amount';
      if (before) quantity.value = ticket.isAmount ? numberText(Math.round(before * price * 100) / 100) : trimUnits(before / price);
      layout();
      changed();
    });
    const quantityLabel = make('span', { class: 'game-field-label' });
    const shares = make('div', { class: 'game-shares', role: 'group', 'aria-label': 'Part of What Is Available' });
    const limitPrice = numberInput('limitPrice', changed);
    const stopPrice = numberInput('stopPrice', changed);
    const trail = numberInput('trail', changed);
    const limitField = field('Limit Price', limitPrice);
    const stopField = field('Stop Price', stopPrice);
    const trailField = field('Distance In %', trail);
    const todayOnly = make('input', { type: 'checkbox', onchange: changed });
    const todayField = make('label', { class: 'game-check' }, todayOnly, make('span', { text: 'Only for the Next Trading Day' }));
    const protect = make('input', { type: 'checkbox', onchange: () => {
      if (protect.checked && !takeProfit.value && !stopLoss.value) suggestExits();
      layout();
      changed();
    } });
    const protectField = make('label', { class: 'game-check' }, protect, make('span', { text: 'Take Profit and Stop Loss' }));
    const takeProfit = numberInput('takeProfit', changed);
    const stopLoss = numberInput('stopLoss', changed);
    const takeProfitHint = make('small', { class: 'game-hint' });
    const stopLossHint = make('small', { class: 'game-hint' });
    const exits = make('div', { class: 'game-field-pair' },
      make('div', {}, field('Take Profit At', takeProfit), takeProfitHint), make('div', {}, field('Stop Loss At', stopLoss), stopLossHint));
    const withShares = make('input', { type: 'checkbox', onchange: () => {
      ticket.withShares = withShares.checked;
      describe();
    } });
    const withSharesText = make('span', {});
    const withSharesField = make('label', { class: 'game-check' }, withShares, withSharesText);
    const payoff = make('div', { class: 'game-ticket-payoff' });
    const costs = make('div', { class: 'game-ticket-costs', 'aria-live': 'polite' });
    const problem = make('p', { class: 'game-problem', role: 'alert', hidden: true });
    const submit = make('button', { class: 'game-button game-submit', type: 'submit' });
    const form = make('form', { class: 'game-ticket-form', novalidate: true, onsubmit: place },
      title, sides,
      make('div', { class: 'game-field game-type-field' }, make('label', {}, make('span', { class: 'game-field-label', text: 'Order' }), typeSelect), typeHint),
      make('div', { class: 'game-field' }, make('div', { class: 'game-field-row' }, quantityLabel, byPicker), quantity, shares),
      limitField, stopField, trailField, protectField, exits, todayField, withSharesField, payoff, costs, problem, submit);
    root.replaceChildren(form);

    // ----- What the ticket is about -----

    const asset = () => GameStore.state.assets.get(ticket.symbol);
    const position = () => GameStore.state.game && GameStore.state.game.positions.find((candidate) => candidate.symbol === ticket.symbol);
    const isBuying = () => ticket.side === 'Buy' || ticket.side === 'Cover';
    const takesAmount = () => ticket.side === 'Buy' && !ticket.option;
    const isNewPosition = () => !ticket.option && (ticket.side === 'Buy' || ticket.side === 'Short');

    function trimUnits(units) {
      const decimals = asset() && asset().type === 'Crypto' ? 8 : 4;
      return numberText(Math.floor(units * 10 ** decimals) / 10 ** decimals);
    }

    // side: optional. A share that is sold short already can only be covered.
    function show(symbol, side) {
      if (symbol !== ticket.symbol || ticket.option) {
        for (const input of [quantity, limitPrice, stopPrice, takeProfit, stopLoss]) input.value = '';
        protect.checked = false;
        ticket.type = 'Market';
      }
      ticket.symbol = symbol;
      ticket.option = null;
      const held = position();
      ticket.side = side || (held && held.short ? 'Cover' : 'Buy');
      suggestPrices();
      layout();
      changed();
    }

    // option: { kind, strike, expiry, bid, ask, currency, unitsPerContract, price }.
    function showOption(symbol, option, side) {
      ticket.symbol = symbol;
      ticket.option = option;
      ticket.side = side;
      ticket.type = 'Market';
      ticket.withShares = true;
      withShares.checked = true;
      quantity.value = option.contracts ? String(option.contracts) : '1';
      layout();
      changed();
    }

    function pickSide(side) {
      ticket.side = side;
      if (!takesAmount() || !ticket.isAmount) {
        const typed = parseNumber(quantity.value, 8);
        if (typed && !ticket.option && ticket.isAmount && side !== 'Buy') quantity.value = '';
      }
      suggestPrices();
      if (protect.checked) suggestExits();
      layout();
      changed();
    }

    // Starting points around the last price; the player changes them.
    function suggestPrices() {
      const price = ticket.symbol && GameStore.priceOf(ticket.symbol);
      if (!price) return;
      const direction = isBuying() ? 1 : -1;
      if (ticket.type === 'Limit') limitPrice.value = priceText(price * (1 - direction * 0.01));
      if (ticket.type === 'Stop' || ticket.type === 'StopLimit') stopPrice.value = priceText(price * (1 + direction * 0.03));
      if (ticket.type === 'StopLimit') limitPrice.value = priceText(price * (1 + direction * 0.035));
      if (ticket.type === 'TrailingStop' && !trail.value) trail.value = '5';
    }

    function entryPrice() {
      const typed = ticket.type === 'Limit' || ticket.type === 'StopLimit' ? parseNumber(limitPrice.value, 8) : ticket.type === 'Stop' ? parseNumber(stopPrice.value, 8) : null;
      return typed || GameStore.priceOf(ticket.symbol);
    }

    function suggestExits() {
      const direction = ticket.side === 'Short' ? -1 : 1;
      takeProfit.value = priceText(entryPrice() * (1 + direction * 0.1));
      stopLoss.value = priceText(entryPrice() * (1 - direction * 0.05));
    }

    // A part of the money available, or of the units held.
    function fillShare(share) {
      const { game } = GameStore.state;
      const { currency } = asset();
      const held = position();
      if (ticket.option) return;
      if (isNewPosition()) {
        // All of it leaves a little room for the costs, which only the server knows.
        const funds = GameStore.convert(Math.max(0, game.availableFunds), game.currency, currency) * (share === 1 ? 0.997 : share);
        if (ticket.side === 'Buy') {
          ticket.isAmount = true;
          byPicker.show('amount');
          quantity.value = numberText(Math.floor(funds * 100) / 100);
        } else {
          quantity.value = trimUnits(funds / entryPrice());
        }
      } else if (held) {
        const free = held.sellable > 0 ? held.sellable : held.units;
        quantity.value = share === 1 ? numberText(free) : trimUnits(free * share);
      }
      layout();
      changed();
    }

    // ----- Drawing -----

    // Which fields this order has.
    function layout() {
      const current = asset();
      if (!current) return;
      const { option } = ticket;
      const sideOptions = option ? [['Buy', 'Buy'], ['Sell', 'Sell']] : [['Buy', 'Buy'], ['Sell', 'Sell'], ...(current.canBeShort ? [['Short', 'Short'], ['Cover', 'Cover']] : [])];
      swap(sides, sideOptions.map(([value, label]) => make('button', {
        class: 'game-side game-side-' + (value === 'Buy' || value === 'Cover' ? 'buy' : 'sell'), 'data-key': value, 'aria-pressed': String(ticket.side === value), text: label, onclick: () => pickSide(value),
        title: value === 'Short' ? 'Sell borrowed shares, to buy them back cheaper later' : value === 'Cover' ? 'Buy back shares sold short' : null,
      })));
      swap(title, option
        ? [make('div', { class: 'game-label' }, make('strong', { text: ticket.symbol + ' ' + GameFormat.price(option.strike) + ' ' + option.kind.toLowerCase() }), make('span', { text: 'Last Day ' + GameFormat.day(option.expiry) })),
          make('button', { class: 'game-link', 'data-key': 'shares', text: 'Back to ' + (current.type === 'Etf' ? 'the Fund' : 'the Share'), onclick: () => show(ticket.symbol) })]
        : make('div', {}, make('strong', { text: current.symbol }), make('span', { text: current.name })));

      typeSelect.value = ticket.type;
      typeHint.textContent = ORDER_TYPES.find(([value]) => value === ticket.type)[2];
      form.querySelector('.game-type-field').hidden = Boolean(option);
      const inMoney = takesAmount() && ticket.isAmount;
      byPicker.hidden = !takesAmount();
      quantityLabel.textContent = option ? 'Contracts of ' + option.unitsPerContract : inMoney ? 'Amount in ' + current.currency : 'Units';
      shares.hidden = Boolean(option);
      swap(shares, [0.1, 0.25, 0.5, 1].map((share) => make('button', { 'data-key': share, text: share === 1 ? 'All' : share * 100 + '%', onclick: () => fillShare(share) })));
      limitField.hidden = option || !(ticket.type === 'Limit' || ticket.type === 'StopLimit');
      stopField.hidden = option || !(ticket.type === 'Stop' || ticket.type === 'StopLimit');
      trailField.hidden = option || ticket.type !== 'TrailingStop';
      protectField.hidden = !isNewPosition();
      exits.hidden = !isNewPosition() || !protect.checked;
      todayField.hidden = Boolean(option) || ticket.type === 'Market';
      submit.className = 'game-button game-submit game-submit-' + (isBuying() ? 'buy' : 'sell');
    }

    function order() {
      const request = { side: ticket.side, type: ticket.type, symbol: ticket.symbol };
      const count = parseNumber(quantity.value, 8);
      if (ticket.option) {
        const { kind, strike, expiry } = ticket.option;
        return { ...request, units: count, option: { kind, strike, expiry } };
      }
      if (takesAmount() && ticket.isAmount) request.amount = count;
      else request.units = count;
      if (!limitField.hidden) request.limitPrice = parseNumber(limitPrice.value, 8);
      if (!stopField.hidden) request.stopPrice = parseNumber(stopPrice.value, 8);
      if (!trailField.hidden) request.trailShare = (parsePercent(trail.value, 4) || 0) / 100;
      if (!exits.hidden) {
        request.takeProfit = parseNumber(takeProfit.value, 8);
        request.stopLoss = parseNumber(stopLoss.value, 8);
      }
      if (!todayField.hidden) request.todayOnly = todayOnly.checked;
      return request;
    }

    // Everything that can be said without the server: names, the option picture, the exits.
    function describe() {
      const current = asset();
      if (!current) return;
      const { option } = ticket;
      const count = parseNumber(quantity.value, 8) || 0;
      const isAmount = takesAmount() && ticket.isAmount;
      submit.textContent = option ? ticket.side + ' ' + GameFormat.units(count) + (count === 1 ? ' Contract' : ' Contracts')
        : ticket.side + ' ' + (isAmount ? 'for ' + GameFormat.money(count, current.currency) : GameFormat.units(count) + ' ' + current.symbol);

      const held = position();
      const hasShares = Boolean(option && held && !held.short);
      withSharesField.hidden = !hasShares;
      if (hasShares) withSharesText.textContent = 'Count My ' + GameFormat.units(held.units) + ' ' + ticket.symbol + ' Too';
      if (!option || !count) return payoff.replaceChildren();
      const trade = {
        kind: option.kind, strike: option.strike, premium: ticket.side === 'Buy' ? option.ask : option.bid, units: count * option.unitsPerContract, isWritten: ticket.side === 'Sell',
        shares: hasShares && ticket.withShares ? { units: held.units, averagePrice: held.averagePrice } : null,
      };
      const { best, worst, breakEvens } = GamePayoff.outcomes(trade);
      swap(payoff, make('h3', { class: 'game-field-label', text: 'Result on the Last Day' }), GamePayoff.picture(trade, option.price, option.currency), figures([
        ['Best', best === null ? 'No Limit' : GameElements.toned(GameFormat.money(best, option.currency, { sign: true }), best)],
        ['Worst', worst === null ? 'No Limit' : GameElements.toned(GameFormat.money(worst, option.currency, { sign: true }), worst)],
        ['Even At', breakEvens.length ? breakEvens.map((price) => GameFormat.price(price)).join(' and ') : '–'],
      ]));
    }

    // Before the server answers, and for orders without a quantity.
    function schedulePreview() {
      clearTimeout(previewTimer);
      previewCount++;
      const request = order();
      const count = request.amount || request.units;
      if (!count || Number.isNaN(count)) {
        preview = null;
        problem.hidden = !Number.isNaN(count);
        problem.textContent = Number.isNaN(count) ? 'Enter a number.' : '';
        submit.disabled = true;
        costs.replaceChildren(GameElements.note(ticket.option ? 'Enter how many contracts.' : 'Enter how much, and see here what it costs.'));
        return;
      }
      costs.setAttribute('aria-busy', 'true');
      previewTimer = setTimeout(loadPreview, PREVIEW_WAIT);
    }

    async function loadPreview() {
      const { gameId } = GameStore.state;
      const number = ++previewCount;
      try {
        const answer = await GameApi.preview(gameId, order());
        if (number !== previewCount) return;
        preview = answer;
        showPreview();
      } catch (error) {
        if (number !== previewCount || GameActions.isSignedOut(error)) return;
        preview = null;
        problem.textContent = GameFormat.serverText(error.message);
        problem.hidden = false;
        submit.disabled = true;
      } finally {
        if (number === previewCount) costs.removeAttribute('aria-busy');
      }
    }

    function exitHint(price, node) {
      const entry = preview.price;
      const value = parseNumber(price.value, 8);
      if (!value || !entry) return node.replaceChildren();
      const result = (value - entry) * preview.units * (ticket.side === 'Short' ? -1 : 1);
      const share = ((value - entry) / entry) * (ticket.side === 'Short' ? -1 : 1);
      node.replaceChildren(GameElements.toned(GameFormat.money(result, preview.currency, { sign: true }) + ' (' + GameFormat.signedShare(share, 1) + ')', result));
    }

    function showPreview() {
      const { game } = GameStore.state;
      const { currency } = preview;
      problem.textContent = GameFormat.serverText(preview.problem || '');
      problem.hidden = !preview.problem;
      submit.disabled = Boolean(preview.problem);
      if (!preview.price) return costs.replaceChildren();
      const row = (label, amount) => amount > 0 && [label, GameFormat.money(amount, currency)];
      swap(costs, figures([
        [ticket.option ? 'Contracts' : 'Units', GameFormat.units(preview.units)],
        ['Expected Price', ticket.option ? GameFormat.number(preview.price, 2) : GameFormat.price(preview.price)],
        ['Value', GameFormat.money(preview.value, currency)],
        row('Commission', preview.commission),
        row('Tax on the Trade', preview.tax),
        row('Currency Exchange', preview.exchangeCost),
        [isBuying() ? 'You Pay' : 'You Receive', make('strong', { text: GameFormat.money(preview.total, currency) }), 'game-figure-total'],
        currency !== game.currency && ['In ' + game.currency, GameFormat.money(GameStore.convert(preview.total, currency, game.currency), game.currency)],
        ['Available After It', GameElements.toned(GameFormat.money(preview.fundsAfter, game.currency), Math.min(0, preview.fundsAfter))],
        ['Trades', preview.when],
      ]));
      if (!exits.hidden) {
        exitHint(takeProfit, takeProfitHint);
        exitHint(stopLoss, stopLossHint);
      }
    }

    // ----- Placing -----

    async function place(event) {
      event.preventDefault();
      if (submit.disabled || !preview) return;
      const { when } = preview;
      const request = order();
      const worked = await GameActions.perform(submit, () => GameApi.placeOrder(GameStore.state.gameId, request), 'Order placed. It trades ' + when.charAt(0).toLowerCase() + when.slice(1) + '.');
      if (!worked) return schedulePreview();
      quantity.value = ticket.option ? '1' : '';
      changed();
    }

    // The game or the prices changed: the same order may cost something else now.
    function refresh() {
      if (!asset()) return;
      layout();
      if (document.activeElement !== submit) schedulePreview();
      describe();
    }

    return { show, showOption, refresh, symbol: () => ticket.symbol };
  }

  return { create };
})();
