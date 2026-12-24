/* ===== LIFE: salary and bills, homes, cars and watches (max/js/game-life.js) =====
 *
 * All money here is in the city's currency, as on a real payslip.
 */

const GameLife = (() => {
  const { make, draw, toned, figures, panel, note, swap } = GameElements;
  const { state } = GameStore;
  const boxes = {};
  // The mortgage chosen for each kind of home: kept while the page is redrawn.
  const loans = new Map();
  const CAR = 'M3 15v-3l2-1 3-4h7l4 4 2 1v3h-2M9 15h6M3 15h2M7 17.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4M17 17.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4';
  const WATCH = 'M9 7l.7-4h4.6l.7 4M9 17l.7 4h4.6l.7-4M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12M12 9v3l2 1.5';
  const HOME = 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6';

  const money = (amount, options) => GameFormat.money(amount, state.game.cityCurrency, options);
  const whole = (amount) => state.game.cityCurrency + ' ' + GameFormat.number(amount, 0);
  const icon = (path) => draw('svg', { class: 'game-icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, draw('path', { d: path }));
  const stars = (count) => make('span', { class: 'game-stars', role: 'img', 'aria-label': count + ' of 5 stars', text: '★'.repeat(count) + '☆'.repeat(5 - count) });
  const act = (key, text, run, className = 'game-button') => make('button', { class: className, 'data-key': key, text, onclick: (event) => run(event.target) });

  // ----- The month -----

  function drawBudget() {
    const { budget } = state.game;
    const { game } = state;
    const minus = (label, amount) => amount > 0 && [label, '-' + money(amount)];
    swap(boxes.budget, make('h2', { class: 'game-panel-title', text: 'EVERY MONTH' }),
      figures([
        ['Salary before taxes', money(budget.grossSalary)],
        minus('Social insurance', budget.contributions),
        minus('Income tax', budget.incomeTax),
        ['Salary you get', make('strong', { text: money(budget.netSalary) }), 'game-figure-total'],
        minus('Food, transport, going out', budget.living),
        minus('Health insurance', budget.healthInsurance),
        minus('Rent', budget.rent),
        minus('Upkeep and property tax', budget.homes),
        minus('Mortgages', budget.mortgages),
        budget.rentsReceived > 0 && ['Rents received', '+' + money(budget.rentsReceived)],
        minus('Cars', budget.cars),
        minus('Loan', budget.loan),
        ['Left to invest', make('strong', {}, toned(money(budget.left, { sign: true }), budget.left)), 'game-figure-total'],
      ]),
      note('Paid on the last day of the month. The first month counts from the day you started. Surprises come on top, good ones and bad ones: the same for every player.'),
      game.loan ? loanPanel(game.loan) : null);
  }

  function repayForm(label, largest, send, done) {
    const amount = make('input', { class: 'game-input', type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': label, placeholder: GameFormat.number(largest, 0) });
    const form = make('form', { class: 'game-inline-form', onsubmit: (event) => {
      event.preventDefault();
      const value = MaxForms.parseNumber(amount.value, 2);
      if (!value) return amount.focus();
      amount.blur();
      GameActions.perform(form.querySelector('[type="submit"]'), () => send(Math.min(value, largest)), done);
    } }, amount, make('button', { class: 'game-button', type: 'submit', text: 'PAY BACK' }));
    return form;
  }

  function loanPanel(loan) {
    return make('div', { class: 'game-loan' }, make('h3', { class: 'game-subtitle', text: 'PERSONAL LOAN' }),
      figures([['Still owed', money(loan.balance)], ['Interest', GameFormat.share(loan.rate, 1) + ' a year'], ['Payment a month', money(loan.payment)]]),
      repayForm('Pay back the loan', loan.balance, (amount) => GameApi.repayLoan(state.gameId, amount), 'Loan paid down.'));
  }

  // ----- Homes -----

  const homeName = (type) => state.rules.homes.find((home) => home.id === type).name;

  function ownedHome(home) {
    const { gameId } = state;
    const gain = home.value - home.paid;
    return make('article', { class: 'game-card game-card-owned' },
      make('header', {}, icon(HOME), make('div', {}, make('h3', { text: homeName(home.type) }), make('p', { text: home.livedIn ? 'YOU LIVE HERE' : 'RENTED OUT' })), make('strong', { text: whole(home.value) })),
      figures([
        ['Since you bought it', toned(money(gain, { sign: true }), gain)],
        home.mortgage > 0 && ['Mortgage left', money(home.mortgage)],
        home.mortgage > 0 && ['Payment a month', money(home.monthlyPayment)],
        ['Upkeep and tax a month', money(home.upkeepPerMonth)],
        !home.livedIn && ['Rent you receive', '+' + money(home.rentPerMonth)],
      ]),
      home.mortgage > 0 ? repayForm('Pay back the mortgage', home.mortgage, (amount) => GameApi.repayMortgage(gameId, home.id, amount), 'Mortgage paid down.') : null,
      make('div', { class: 'game-actions' },
        home.livedIn ? null : act('move-' + home.id, 'MOVE IN', (button) => GameActions.perform(button, () => GameApi.moveInto(gameId, home.id), 'Welcome home.')),
        act('sell-home-' + home.id, 'SELL', async (button) => {
          const agreed = await GameActions.ask({
            title: 'SELL THIS HOME?', action: 'SELL', isDanger: true, rows: [['Value', money(home.value)], home.mortgage > 0 && ['Mortgage to pay back', money(home.mortgage)]].filter(Boolean),
            text: 'The costs of the sale and the taxes of ' + GameStore.cityOf(state.game.city).name + ' come off the price.',
          });
          if (agreed) GameActions.perform(button, () => GameApi.sellHome(gameId, home.id), 'Home sold.');
        })));
  }

  function homeOffer(offer) {
    const { gameId, game } = state;
    const mortgageOf = () => Math.round(offer.largestMortgage * (loans.has(offer.type) ? loans.get(offer.type) : 1));
    const downPayment = make('dd', {});
    const payment = make('dd', {});
    const describe = () => {
      const mortgage = mortgageOf();
      const share = offer.largestMortgage > 0 ? mortgage / offer.largestMortgage : 0;
      downPayment.textContent = whole(offer.price - mortgage + offer.buyingCosts);
      payment.textContent = money(offer.largestPayment * share);
    };
    const slider = offer.largestMortgage > 0 ? make('input', {
      type: 'range', class: 'game-slider', min: 0, max: 100, step: 1, value: Math.round((loans.has(offer.type) ? loans.get(offer.type) : 1) * 100), 'data-key': 'mortgage-' + offer.type, 'aria-label': 'Mortgage for the ' + homeName(offer.type),
      oninput: () => {
        loans.set(offer.type, Number(slider.value) / 100);
        describe();
      },
    }) : null;
    describe();
    const rent = game.budget.rent;
    return make('article', { class: 'game-card' },
      make('header', {}, icon(HOME), make('div', {}, make('h3', { text: homeName(offer.type) }), make('p', { text: GameFormat.number(offer.area, 0) + ' M²' })), make('strong', { text: whole(offer.price) })),
      slider ? make('label', { class: 'game-field' }, make('span', { class: 'game-field-row' }, make('span', { class: 'game-field-label', text: 'LESS MORTGAGE' }), make('span', { class: 'game-field-label', text: 'MORE' })), slider) : null,
      make('dl', { class: 'game-figures' },
        make('div', {}, make('dt', { text: 'You pay now, with costs' }), downPayment),
        make('div', {}, make('dt', { text: 'Mortgage a month, ' + GameFormat.share(offer.mortgageRate) }), payment),
        make('div', {}, make('dt', { text: 'Upkeep and tax a month' }), make('dd', { text: money(offer.upkeepPerMonth) })),
        make('div', {}, make('dt', { text: rent > 0 ? 'Rent you save, if you move in' : 'Rent it brings' }), make('dd', { text: '+' + money(rent > 0 ? rent : offer.rentPerMonth) }))),
      make('div', { class: 'game-actions' }, act('buy-home-' + offer.type, 'BUY', async (button) => {
        const mortgage = mortgageOf();
        const agreed = await GameActions.ask({
          title: 'BUY THE ' + homeName(offer.type).toUpperCase() + '?', action: 'BUY',
          rows: [['Price', money(offer.price)], ['Taxes, notary and agent', money(offer.buyingCosts)], ['Mortgage', money(mortgage)], ['You pay now', make('strong', { text: money(offer.price - mortgage + offer.buyingCosts) }), 'game-figure-total']],
          text: 'You need this much cash. The bank decides by your salary how much it lends.',
        });
        if (agreed) GameActions.perform(button, () => GameApi.buyHome(gameId, offer.type, mortgage), 'The keys are yours.');
      }, 'game-button game-button-primary')));
  }

  function drawHomes() {
    const { game } = state;
    const city = GameStore.cityOf(game.city);
    swap(boxes.homes, make('h2', { class: 'game-panel-title', text: 'HOMES IN ' + city.name.toUpperCase() }),
      note('Prices here rise about ' + GameFormat.share(city.homeGrowth, 1) + ' a year, the average of the last years. A home you live in ends the rent; any other is rented out.'),
      make('div', { class: 'game-cards' }, game.homes.map(ownedHome), game.homeOffers.map(homeOffer)));
  }

  // ----- Cars and watches -----

  function belongingCard({ kind, item, model, path }) {
    const { gameId } = state;
    const isCar = kind === 'car';
    return make('article', { class: 'game-card game-card-owned' },
      make('header', {}, icon(path), make('div', {}, make('p', { text: model.brand }), make('h3', { text: model.name })), make('strong', { text: whole(item.value) })),
      make('div', { class: 'game-card-line' }, stars(model.status), make('span', {}, 'Since bought ', toned(money(item.value - item.paid, { sign: true }), item.value - item.paid))),
      make('div', { class: 'game-actions' }, act('sell-' + kind + '-' + item.id, 'SELL FOR ' + whole(item.sellPrice), async (button) => {
        const agreed = await GameActions.ask({ title: 'SELL THE ' + (model.brand + ' ' + model.name).toUpperCase() + '?', action: 'SELL', isDanger: true, rows: [['You paid', money(item.paid)], ['You get', make('strong', { text: money(item.sellPrice) })]] });
        if (agreed) GameActions.perform(button, () => (isCar ? GameApi.sellCar(gameId, item.id) : GameApi.sellWatch(gameId, item.id)), 'Sold.');
      })));
  }

  function shopCard({ kind, offer, model, path }) {
    const { gameId, game } = state;
    const isCar = kind === 'car';
    // How much money that is, in a measure that hurts.
    const months = game.budget.left > 0 ? offer.price / game.budget.left : null;
    return make('article', { class: 'game-card' },
      make('header', {}, icon(path), make('div', {}, make('p', { text: model.brand + (model.electric ? ' · ELECTRIC' : '') }), make('h3', { text: model.name })), make('strong', { text: whole(offer.price) })),
      make('div', { class: 'game-card-line' }, stars(model.status), make('small', { text: isCar ? whole(offer.costPerMonth) + ' a month' : '' })),
      make('div', { class: 'game-actions' }, act('buy-' + model.id, 'BUY', async (button) => {
        const agreed = await GameActions.ask({
          title: (model.brand + ' ' + model.name).toUpperCase(), action: 'BUY',
          rows: [['Price', make('strong', { text: money(offer.price) })], isCar && ['Costs a month', money(offer.costPerMonth)], months !== null && ['That is', GameFormat.number(months, 1) + ' months of what you have left']].filter(Boolean),
          text: isCar ? 'A car loses value from the first day on.' : 'Some watches keep their price, most do not.',
        });
        if (agreed) GameActions.perform(button, () => (isCar ? GameApi.buyCar(gameId, model.id) : GameApi.buyWatch(gameId, model.id)), 'It is yours. Enjoy it.');
      })));
  }

  function drawShop(kind) {
    const { game, rules } = state;
    const isCar = kind === 'car';
    const models = isCar ? rules.cars : rules.watches;
    const owned = isCar ? game.cars : game.watches;
    const shop = isCar ? game.carShop : game.watchShop;
    const path = isCar ? CAR : WATCH;
    const modelOf = (id) => models.find((model) => model.id === id);
    swap(isCar ? boxes.cars : boxes.watches, make('h2', { class: 'game-panel-title', text: isCar ? 'CARS' : 'WATCHES' }),
      note(isCar ? 'With the taxes and prices of your country. Your best one shows in the ranking.' : 'Your best one shows in the ranking.'),
      make('div', { class: 'game-cards game-cards-small' },
        owned.map((item) => belongingCard({ kind, item, model: modelOf(item.model), path })),
        shop.map((offer) => shopCard({ kind, offer, model: modelOf(offer.model), path }))));
  }

  // ----- Set up -----

  function build(root) {
    for (const name of ['budget', 'homes', 'cars', 'watches']) boxes[name] = make('div', {});
    root.append(make('div', { class: 'game-board game-board-life' },
      panel(null, { 'aria-label': 'Every month' }, boxes.budget),
      panel(null, { class: 'game-board-wide', 'aria-label': 'Homes' }, boxes.homes),
      panel(null, { class: 'game-board-all', 'aria-label': 'Cars' }, boxes.cars),
      panel(null, { class: 'game-board-all', 'aria-label': 'Watches' }, boxes.watches)));
  }

  // While an amount is typed, its panel stays as it is.
  const isTyping = (box) => box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT';

  function update(part) {
    if (!state.game || part === 'quotes') return;
    if (!isTyping(boxes.budget)) drawBudget();
    if (!isTyping(boxes.homes)) drawHomes();
    drawShop('car');
    drawShop('watch');
  }

  return { build, update };
})();
