/* ===== Starting a game (max/js/game-start.js) =====
 *
 * Nickname, level, city and currency, then Start. The cities come with the figures of their
 * taxes, salaries and homes from the server; money shows in the currency the player prefers.
 */

const GameStart = (() => {
  const { make, toned, picker, figures, panel, word, note, swap } = GameElements;
  const { state } = GameStore;
  const SORTS = {
    name: { label: 'Name', of: (city) => city.name },
    left: { label: 'Left a month', of: (city) => -city.left * city.dollarsPerUnit },
    tax: { label: 'Tax on gains', of: (city) => city.longGainsRate },
    home: { label: 'First home', of: (city) => city.firstHomePrice * city.dollarsPerUnit },
  };
  let root;
  let levelBox;
  let cityBox;
  let cityDetail;
  let summary;
  let nicknameInput;
  let nicknameError;
  const chosen = { level: 'normal', city: null, currency: null, sort: 'name' };

  const percent = (share) => GameFormat.share(share, 1, 0);
  const times = (factor) => (factor === 1 ? null : '× ' + GameFormat.number(factor, 2, 0));

  function inPreferred(amount, city) {
    const currency = chosen.currency || city.currency;
    return GameFormat.money((amount * city.dollarsPerUnit) / state.market.dollars[currency], currency, { cents: false });
  }

  // ----- Level -----

  function drawLevels() {
    const { levels } = state.rules;
    const running = new Set(state.games.filter((game) => game.status === 'active').map((game) => game.level));
    const yearsOrMonths = (years) => (years >= 1 ? GameFormat.number(years, 1, 0) + (years === 1 ? ' year' : ' years') : Math.round(years * 12) + (Math.round(years * 12) === 1 ? ' month' : ' months'));
    if (running.has(chosen.level)) chosen.level = (levels.find((level) => !running.has(level.id)) || levels[0]).id;
    swap(levelBox, levels.map((level, index) => make('button', {
      class: 'game-level', 'data-key': level.id, 'aria-pressed': String(level.id === chosen.level), disabled: running.has(level.id),
      onclick: () => {
        chosen.level = level.id;
        drawLevels();
        drawSummary();
      },
    },
    make('span', { class: 'game-level-name' }, make('strong', { text: level.name }), make('span', { class: 'game-stars', role: 'img', 'aria-label': 'Difficulty ' + (index + 1) + ' of ' + levels.length, text: '●'.repeat(index + 1) + '○'.repeat(levels.length - index - 1) })),
    make('span', { class: 'game-level-title' }, running.has(level.id) ? word('You are playing this one') : level.title),
    make('span', { class: 'game-level-story', text: level.story }),
    figures([
      ['Money for', yearsOrMonths(level.startYears)],
      level.debtYears > 0 && ['Debt', yearsOrMonths(level.debtYears) + ' of living'],
      times(level.salaryFactor) && ['Salary', times(level.salaryFactor)],
      times(level.lifestyleFactor) && ['Living costs', times(level.lifestyleFactor)],
      times(level.brokerFeeFactor) && ['Broker fees', times(level.brokerFeeFactor)],
      level.wealthLevy > 0 && ['Levy on wealth', percent(level.wealthLevy) + ' a year'],
    ]))));
  }

  // ----- City -----

  function drawCities() {
    const sort = SORTS[chosen.sort];
    const cities = [...state.rules.cities].sort((first, second) => {
      const [a, b] = [sort.of(first), sort.of(second)];
      return typeof a === 'string' ? a.localeCompare(b) : a - b;
    });
    swap(cityBox, cities.map((city) => make('button', {
      class: 'game-city', 'data-key': city.id, 'aria-pressed': String(city.id === chosen.city),
      onclick: () => chooseCity(city.id),
    },
    make('span', { class: 'game-city-name' }, make('strong', { text: city.name }), make('small', { text: city.country })),
    make('span', {}, make('small', { text: 'Left a month' }), inPreferred(city.left, city)),
    make('span', {}, make('small', { text: 'Tax on gains' }), percent(city.longGainsRate)),
    make('span', {}, make('small', { text: 'First home' }), inPreferred(city.firstHomePrice, city)))));
  }

  function chooseCity(id) {
    const before = chosen.city && GameStore.cityOf(chosen.city).currency;
    chosen.city = id;
    const city = GameStore.cityOf(id);
    // The city's own money, until the player picks another one.
    if (!chosen.currency || chosen.currency === before) {
      chosen.currency = city.currency;
      root.querySelector('[name="currency"]').value = city.currency;
    }
    drawCities();
    drawCityDetail();
    drawSummary();
  }

  function drawCityDetail() {
    const city = GameStore.cityOf(chosen.city);
    const own = (amount) => GameFormat.money(amount, city.currency, { cents: false });
    const rate = (short, long) => (short === long ? percent(long) : percent(short) + ', ' + percent(long) + ' after ' + (city.longAfterDays >= 365 ? GameFormat.number(city.longAfterDays / 365, 1, 0) + ' years' : city.longAfterDays + ' days').replace(/^1 years$/, '1 year'));
    swap(cityDetail,
      make('h3', { class: 'game-city-title' }, city.name, make('small', { text: ' ' + city.country })),
      make('div', { class: 'game-columns' },
        figures([
          ['Salary a year', own(city.salaryPerYear)], ['After taxes, a month', own(city.netSalary)], ['Living', '-' + own(city.living)], city.healthInsurance > 0 && ['Health insurance', '-' + own(city.healthInsurance)],
          ['Rent', '-' + own(city.rent)], ['Left a month', make('strong', {}, toned(own(city.left), city.left)), 'game-figure-total'],
        ]),
        figures([
          ['Tax on gains', rate(city.shortGainsRate, city.longGainsRate)], ['On crypto', rate(city.cryptoShortGainsRate, city.cryptoLongGainsRate)],
          city.gainsAllowance > 0 && ['Free of tax a year', own(city.gainsAllowance)], ['On dividends', percent(city.dividendsRate)], ['On wealth', city.wealthTax || 'None'],
          ['First home, ' + GameFormat.number(city.firstHomeArea, 0) + ' m²', own(city.firstHomePrice)], ['Home prices a year', '+' + percent(city.homeGrowth)], ['Mortgage', percent(city.mortgageRate)],
        ])),
      make('ul', { class: 'game-notes' }, city.notes.map((text) => make('li', { text }))));
  }

  // ----- The end of the form -----

  function drawSummary() {
    const level = GameStore.levelOf(chosen.level);
    const city = GameStore.cityOf(chosen.city);
    const start = level.startYears * city.livingCostsPerYear * level.lifestyleFactor;
    swap(summary, make('p', {}, make('strong', { text: level.name + ' · ' + city.name }), ' You start with about ' + inPreferred(start, city) + '. The ranking counts from day 1, a place needs ' + state.rules.rankedAfterDays + ' days.'));
  }

  function validNickname() {
    const nickname = nicknameInput.value.trim();
    if (/^[\p{L}\p{N}][\p{L}\p{N} .-]{1,18}[\p{L}\p{N}]$/u.test(nickname)) return nickname;
    showNicknameError('3 to 20 letters or digits.');
    return null;
  }

  function showNicknameError(message) {
    nicknameError.textContent = message;
    nicknameError.hidden = !message;
    if (message) nicknameInput.focus();
  }

  async function start(event) {
    event.preventDefault();
    const button = event.target.querySelector('.game-start-button');
    const nickname = validNickname();
    if (!nickname) return;
    button.disabled = true;
    try {
      if (nickname !== state.nickname) {
        try {
          await GameApi.saveNickname(nickname);
          state.nickname = nickname;
        } catch (error) {
          if (error.status === 400) return showNicknameError(error.message);
          throw error;
        }
      }
      const { id } = await GameApi.start(chosen.city, chosen.level, chosen.currency);
      await GameStore.loadGames();
      await GameStore.openGame(id);
      Game.show('trade');
      Game.showHelp();
    } catch (error) {
      if (!GameActions.isSignedOut(error)) GameActions.say(error.message, 'problem');
    } finally {
      button.disabled = false;
    }
  }

  function build(box) {
    root = box;
  }

  function show() {
    if (!levelBox) {
      levelBox = make('div', { class: 'game-levels', role: 'group', 'aria-label': 'Level' });
      cityBox = make('div', { class: 'game-cities', role: 'group', 'aria-label': 'City' });
      cityDetail = make('div', { class: 'game-city-detail' });
      summary = make('div', { class: 'game-start-summary' });
      nicknameInput = make('input', { class: 'game-input', name: 'nickname', maxlength: 20, autocomplete: 'off', spellcheck: 'false', oninput: () => showNicknameError('') });
      nicknameInput.value = state.nickname || '';
      nicknameError = make('small', { class: 'game-problem', role: 'alert', hidden: true });
      const currency = make('select', { class: 'game-input', name: 'currency', onchange: () => {
        chosen.currency = currency.value;
        drawCities();
        drawSummary();
      } }, state.rules.broker.currencies.map((code) => make('option', { value: code, text: code })));
      root.append(make('form', { class: 'game-start', novalidate: true, onsubmit: start },
        make('div', { class: 'game-start-hello' }, make('h1', { text: 'A life, a salary, a broker' }),
          make('p', { text: 'Real markets, real prices, play money. Live in one of ' + state.rules.cities.length + ' cities with its real taxes, rents and salaries, invest what is left, and climb the ranking of your level.' })),
        panel('1. Your nickname', {}, make('label', { class: 'game-field game-nickname' }, make('span', { class: 'visually-hidden', text: 'Nickname' }), nicknameInput), nicknameError,
          note('Every player sees it in the ranking. Do not use your real name or the name you sign in with.')),
        panel('2. Level', {}, note('More money at the start comes with a more expensive life, higher fees and a levy on wealth. Every level has a ranking of its own.'), levelBox),
        panel('3. City and currency', {}, note('Low taxes usually come with high rents. The figures are for a normal life; your level changes them.'),
          make('div', { class: 'game-city-tools' }, make('label', { class: 'game-field' }, make('span', { class: 'game-field-label', text: 'Your currency' }), currency),
            make('div', { class: 'game-field' }, make('span', { class: 'game-field-label', text: 'Order by' }), picker('Order by', Object.entries(SORTS).map(([value, sort]) => ({ value, label: sort.label })), chosen.sort, (value) => {
              chosen.sort = value;
              drawCities();
            }))),
          make('div', { class: 'game-city-choice' }, cityBox, cityDetail)),
        make('div', { class: 'game-start-end' }, summary, make('button', { class: 'game-button game-button-primary game-start-button', type: 'submit', text: 'Start' }))));
      chooseCity(state.rules.cities[0].id);
    }
    drawLevels();
    drawSummary();
  }

  function redraw() {
    if (!levelBox) return;
    drawLevels();
    drawCities();
    drawCityDetail();
    drawSummary();
  }

  return { build, show, redraw };
})();
