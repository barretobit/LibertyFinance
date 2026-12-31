/* ===== VAULTY in Max (game.html) =====
 *
 * The shell of the game: loads the rules, the market and the open game, switches between the
 * views, asks for news while the page is in sight and tells the player what happened.
 *
 *   GameApi       the calls to the server, which holds all rules
 *   GameStore     what the server answered last; tells the views when a part changed
 *   GameTrade …   the views: build(root) once, update(part) after a change, redraw() what update()
 *                 leaves alone when numbers are written in another way
 *   GameSettings  the window with the settings; works without the server
 */

const Game = (() => {
  const { make, toned, table, word, note, swap } = GameElements;
  const { state } = GameStore;
  const GAME_SECONDS = 30;
  const QUOTE_SECONDS = 20;
  const SEEN_KEY = 'liberty-finance-max-game-seen-';
  const VIEWS = [['trade', 'Trade', 'M4 18V9M4 13h0M9 20V6M14 17V8M19 14V4'], ['portfolio', 'Portfolio', 'M12 3v9h9A9 9 0 1 1 12 3z'], ['life', 'Life', 'M4 11l8-7 8 7M6 9.5V20h12V9.5'],
    ['ranking', 'Ranking', 'M4 20v-7h5v7M9 20V5h6v15M15 20v-10h5v10'], ['history', 'History', 'M5 6h14M5 12h14M5 18h9']];
  // Entries worth a message while the player looks, and in the list of what happened meanwhile.
  const NEWS = new Set(['buy', 'sell', 'short', 'cover', 'exchange', 'option', 'dividend', 'split', 'plan', 'salary', 'surprise', 'tax', 'margin', 'bankrupt']);

  const byId = (id) => document.getElementById(id);
  const views = { start: GameStart, trade: GameTrade, portfolio: GamePortfolio, life: GameLife, ranking: GameRanking, history: GameHistory };
  let current = null;
  let lastGameAt = 0;
  let lastQuotesAt = 0;
  let isBusy = false;

  // ----- Views -----

  function show(name) {
    current = name;
    for (const view of Object.keys(views)) byId('view-' + view).hidden = view !== name;
    for (const tab of byId('game-tabs').children) tab.setAttribute('aria-current', tab.dataset.view === name ? 'page' : 'false');
    byId('game-tabs').hidden = !state.game;
    byId('game-strip').hidden = !state.game;
    document.body.dataset.view = name;
    if (views[name].show) views[name].show();
    if (views[name].update) views[name].update('game');
  }

  function openTab(name) {
    if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
    scrollTo(0, 0);
    // The tab of TRADE leads back to the list on a phone.
    if (name === 'trade' && current === 'trade') byId('view-trade').dataset.pane = 'list';
    show(name);
  }

  function drawTabs() {
    byId('game-tabs').replaceChildren(...VIEWS.map(([name, label, path]) => make('button', { 'data-view': name, onclick: () => openTab(name) },
      GameElements.draw('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, GameElements.draw('path', { d: path })), make('span', { text: label }))));
  }

  // ----- The line on top -----

  function drawHeader() {
    const { game } = state;
    if (!game) {
      byId('game-place').textContent = '';
      return;
    }
    byId('game-place').textContent = GameStore.levelOf(game.level).name + ' · ' + GameStore.cityOf(game.city).name;
    const cell = (label, value, className) => make('div', { class: className }, make('dt', { text: label }), make('dd', {}, value));
    swap(byId('game-strip'),
      cell('Net Worth', GameFormat.money(game.netWorth, game.currency)),
      cell('Today', toned(GameFormat.money(game.todayChange, game.currency, { sign: true }), game.todayChange)),
      cell('Return', toned(GameFormat.signedShare(game.returnShare), game.returnShare)),
      cell('Available', GameFormat.money(game.availableFunds, game.currency), 'game-wide-only'),
      cell('Freedom', GameFormat.years(game.freedom), 'game-wide-only'));
    const over = byId('game-over');
    over.hidden = !game.bankrupt;
  }

  // ----- The settings: numbers in another style -----

  const numberStyle = ({ numbers, cents }) => numbers + ' ' + cents;
  let writtenAs = numberStyle(MaxPreferences.current());

  function follow(preferences) {
    if (numberStyle(preferences) === writtenAs) return;
    writtenAs = numberStyle(preferences);
    drawHeader();
    for (const view of Object.values(views)) if (view.redraw) view.redraw();
    if (current && views[current].update) views[current].update('game');
  }

  // ----- News -----

  function readSeen(gameId) {
    try {
      return Number(localStorage.getItem(SEEN_KEY + gameId)) || 0;
    } catch (storageError) {
      return 0;
    }
  }

  function writeSeen(gameId, id) {
    try {
      localStorage.setItem(SEEN_KEY + gameId, String(id));
    } catch (storageError) {
      // told again on the next visit
    }
  }

  // What happened since the player last looked. isVisit: as a list, for the first look of a visit.
  async function tellNews(isVisit) {
    const { gameId } = state;
    if (!gameId) return;
    const entries = await GameApi.activity(gameId, { count: 60 });
    if (gameId !== state.gameId || entries.length === 0) return;
    const seen = readSeen(gameId);
    writeSeen(gameId, entries[0].id);
    if (!seen) return;
    const news = entries.filter((entry) => entry.id > seen && NEWS.has(entry.kind));
    if (news.length === 0) return;
    if (!isVisit) {
      for (const entry of news.slice(0, 3).reverse()) GameActions.say(GameFormat.serverText(entry.text) + (entry.amount ? ': ' + GameFormat.money(entry.amount, entry.currency, { sign: true }) : ''), entry.amount ? GameFormat.tone(entry.amount) : 'flat');
      return;
    }
    if (document.querySelector('dialog[open]')) return;
    GameActions.openDialog('While you were away', make('div', { class: 'game-dialog-body' },
      make('div', { class: 'game-table-box' }, table([{ label: 'Day', class: 'game-cell-day' }, { label: 'What' }, { label: 'Money', class: 'game-cell-number' }], news.slice(0, 20).map((entry) => [
        GameFormat.day(entry.day, false), GameFormat.serverText(entry.text), entry.amount === null ? '' : toned(GameFormat.money(entry.amount, entry.currency, { sign: true }), entry.amount),
      ]), { caption: 'What happened' })),
      news.length > 20 ? note('And ' + (news.length - 20) + ' more in History.') : null));
  }

  // Orders that traded or a day that closed since the last look.
  function hasNews(before, after) {
    return before && after && (before.lastDay !== after.lastDay || before.orders.length !== after.orders.length || before.positions.length !== after.positions.length || before.options.length !== after.options.length);
  }

  // ----- Asking for news -----

  async function tick() {
    if (document.hidden || isBusy || !state.rules) return;
    const now = Date.now();
    isBusy = true;
    try {
      if (now - lastQuotesAt >= QUOTE_SECONDS * 1000 && current === 'trade') {
        lastQuotesAt = now;
        await GameStore.refreshQuotes(GameTrade.wantedSymbols());
      }
      if (state.game && now - lastGameAt >= GAME_SECONDS * 1000) {
        lastGameAt = now;
        const before = state.game;
        await GameStore.refreshGame();
        if (hasNews(before, state.game)) await tellNews(false);
      }
      byId('game-offline').hidden = true;
    } catch (error) {
      if (!GameActions.isSignedOut(error)) byId('game-offline').hidden = error.status !== 0;
    } finally {
      isBusy = false;
    }
  }

  // ----- The player's games -----

  function gamesList(dialog) {
    const names = { active: 'Playing', ended: 'Ended', bankrupt: 'Bankrupt' };
    return make('div', { class: 'game-dialog-body' },
      state.games.length === 0 ? note('No games yet.') : make('div', { class: 'game-games' }, state.games.map((game) => {
      // The list has the last settled day; the open game knows better.
      const isOpen = game.id === state.gameId;
      const netWorth = isOpen ? state.game.netWorth : GameStore.convert(game.netWorth, 'USD', game.currency);
      const returnShare = isOpen ? state.game.returnShare : game.returnIndex - 1;
      return make('div', { class: 'game-saved' },
        make('div', {}, make('strong', {}, word(GameStore.levelOf(game.level).name), ' · ' + GameStore.cityOf(game.city).name),
          make('small', { text: names[game.status] + ' since ' + GameFormat.day(game.startedOn) })),
        make('div', { class: 'game-saved-figures' }, make('span', { text: GameFormat.money(netWorth, game.currency) }), toned(GameFormat.signedShare(returnShare), returnShare)),
        make('div', { class: 'game-actions' },
          isOpen ? make('span', { class: 'game-saved-open', text: 'Open' }) : make('button', { class: 'game-button', text: 'Open', onclick: () => switchTo(game.id, dialog) }),
          game.status === 'active' ? make('button', { class: 'game-link game-link-danger', text: 'Give Up', onclick: () => giveUp(game, dialog) }) : null));
    })),
      make('div', { class: 'game-actions' }, make('button', { class: 'game-button game-button-primary', text: 'New Game', onclick: () => {
        dialog().close();
        show('start');
        scrollTo(0, 0);
      } })),
      note('One game per level at a time, and at most ' + state.rules.gamesPerLevelAndMonth + ' starts of a level in 30 days.'));
  }

  async function showGames() {
    try {
      await GameStore.loadGames();
    } catch (error) {
      if (GameActions.isSignedOut(error)) return;
    }
    let dialog = null;
    dialog = GameActions.openDialog('Your Games', gamesList(() => dialog));
  }

  async function switchTo(gameId, dialog) {
    try {
      await GameStore.openGame(gameId);
      dialog().close();
      GameRanking.follow(state.game.level);
      show('portfolio');
    } catch (error) {
      if (!GameActions.isSignedOut(error)) GameActions.say(error.message, 'problem');
    }
  }

  async function giveUp(game, dialog) {
    dialog().close();
    const agreed = await GameActions.ask({
      title: 'Give this game up?', action: 'Give Up', isDanger: true,
      text: 'It leaves the ranking and cannot be played on. It still counts as one of your ' + state.rules.gamesPerLevelAndMonth + ' starts of this level in 30 days.',
    });
    if (!agreed) return;
    try {
      await GameApi.end(game.id);
      await GameStore.loadGames();
      GameActions.say('Game ended.');
      const next = state.games.find((candidate) => candidate.status === 'active');
      if (game.id !== state.gameId) return;
      if (next) {
        await GameStore.openGame(next.id);
        show('portfolio');
      } else {
        state.game = null;
        state.gameId = null;
        drawHeader();
        show('start');
      }
    } catch (error) {
      if (!GameActions.isSignedOut(error)) GameActions.say(error.message, 'problem');
    }
  }

  // ----- How it works -----

  function showHelp() {
    const { broker, rankedAfterDays } = state.rules;
    const text = (title, body) => [make('h3', { class: 'game-subtitle', text: title }), note(body)];
    GameActions.openDialog('How it works', make('div', { class: 'game-dialog-body game-help' },
      text('Real prices', 'Orders trade at the next real price after you place them, while the exchange is open. When it is closed they wait for the opening. Live prices can come a few minutes late.'),
      text('No day trading', 'What you buy today can be sold from tomorrow on. A stop loss or a sale placed today waits until then.'),
      text('Costs', 'Every trade pays the broker\'s commission, the gap between buying and selling price and the taxes of its country. Changing currencies costs ' + GameFormat.share(broker.exchangeFee, 1) + '.'),
      text('Life', 'At the end of the month your salary comes in and the bills go out. Taxes on gains are paid at the end of the year, by the rules of your city.'),
      text('Two ways to win', 'Return is what your investments made. Freedom is how many years you could live from your wealth. Each level has a ranking for both, with a place after ' + rankedAfterDays + ' days.'),
      text('Try a strategy', 'Play several levels at the same time, start savings plans, use limits, stops and options. The ticket shows the costs and the outcome before you order.'),
      text('Keys', '/ searches, the up and down arrows go through the markets, left and right read the chart.'),
      note('A game with play money. Nothing here is investment advice.')), 'game-dialog-wide');
  }

  // ----- Start -----

  function showState(name) {
    byId('game-loading').hidden = name !== 'loading';
    byId('game-error').hidden = name !== 'error';
  }

  async function load() {
    if (!ApiClient.hasSession()) return location.replace('sign-in.html');
    showState('loading');
    try {
      await GameStore.load();
    } catch (error) {
      if (GameActions.isSignedOut(error)) return;
      byId('game-error-message').textContent = error.status === 404 ? 'The game is not on the server yet. Try again later.' : error.message;
      return showState('error');
    }
    showState('ready');
    const now = Date.now();
    lastGameAt = now;
    drawHeader();
    byId('game-menu').hidden = false;
    byId('game-help').hidden = false;
    const asked = location.hash.substring(1);
    show(!state.game ? 'start' : VIEWS.some(([name]) => name === asked) ? asked : 'trade');
    tellNews(true).catch(() => {});
    tick();
  }

  GameStore.onChange((part) => {
    if (part === 'game') drawHeader();
    if (current && views[current].update) views[current].update(part);
  });

  // The other scripts are there once this one runs last.
  function begin() {
    for (const [name, view] of Object.entries(views)) view.build(byId('view-' + name));
    drawTabs();
    byId('game-retry').addEventListener('click', load);
    byId('game-menu').addEventListener('click', showGames);
    byId('game-over-new').addEventListener('click', () => show('start'));
    byId('game-help').addEventListener('click', showHelp);
    byId('game-settings').addEventListener('click', GameSettings.open);
    MaxPreferences.onChange(follow);
    document.addEventListener('visibilitychange', tick);
    addEventListener('online', tick);
    addEventListener('hashchange', () => {
      const asked = location.hash.substring(1);
      if (state.game && asked !== current && VIEWS.some(([name]) => name === asked)) openTab(asked);
    });
    setInterval(tick, 5000);
    load();
  }

  begin();
  return { show, showHelp };
})();
