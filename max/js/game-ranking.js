/* ===== RANKING and HISTORY (max/js/game-ranking.js) ===== */

const GameRanking = (() => {
  const { make, toned, picker, table, panel, word, note, swap } = GameElements;
  const { state } = GameStore;
  let view;
  let box;
  let levelPicker = null;
  const wanted = { level: null, period: 'start', by: 'return' };
  let asked = 0;
  let shown = null;

  const modelName = (models, id) => {
    const model = models.find((candidate) => candidate.id === id);
    return model ? (model.brand ? model.brand + ' ' : '') + model.name : null;
  };

  function draw(board) {
    shown = board;
    const { rules } = state;
    const isReturn = wanted.by === 'return';
    if (board.entries.length === 0) return swap(box, note('Nobody plays this level yet. Be the first.'));
    const numbers = 'game-cell-number';
    swap(box,
      table([{ label: '#', class: 'game-cell-rank' }, { label: 'Player' }, { label: isReturn ? 'Return' : 'Freedom won', class: numbers }, { label: 'Freedom', class: numbers }, { label: 'Days', class: numbers + ' game-wide-only' },
        { label: 'Starts', class: numbers + ' game-wide-only', title: 'How often this player started the level' }, { label: 'Shows off with', class: 'game-wide-only' }],
      board.entries.map((entry) => ({
        class: entry.isYou ? 'game-row-you' : null,
        cells: [
          entry.rank === null ? '–' : entry.rank,
          make('span', { class: 'game-ranking-player' }, make('strong', { text: entry.nickname }), make('small', {}, ' ', entry.isYou ? [word('you'), ' · '] : null, GameStore.cityOf(entry.city).name)),
          isReturn ? toned(GameFormat.signedShare(entry.returnShare), entry.returnShare) : toned((entry.freedomChange > 0 ? '+' : '') + GameFormat.years(entry.freedomChange), entry.freedomChange),
          GameFormat.years(entry.freedom), entry.daysPlayed, entry.gamesStarted,
          [entry.home && modelName(rules.homes, entry.home), entry.car && modelName(rules.cars, entry.car), entry.watch && modelName(rules.watches, entry.watch)].filter(Boolean).join(', ') || '–',
        ],
      })), { caption: 'Ranking', className: 'game-ranking' }),
      note(board.players + (board.players === 1 ? ' player' : ' players') + '. A place needs ' + board.rankedAfterDays + ' days of play; younger games show without one. Return is what the investments made after costs, measured in dollars for everybody, so salary, start money and the currency of the account do not count. '
        + 'Freedom is the wealth in years of the city\'s living costs.'));
  }

  async function load() {
    const number = ++asked;
    if (!box.firstChild) box.append(make('p', { class: 'auth-status loading-message', text: 'Loading…' }));
    try {
      const board = await GameApi.scoreboard(wanted.level, wanted.period, wanted.by);
      if (number === asked) draw(board);
    } catch (error) {
      if (number === asked && !GameActions.isSignedOut(error)) swap(box, make('p', { class: 'game-problem', text: error.message }));
    }
  }

  function build(root) {
    view = root;
    box = make('div', { class: 'game-table-box' });
  }

  function show() {
    if (!levelPicker) {
      wanted.level = state.game ? state.game.level : 'normal';
      const choose = (name) => (value) => {
        wanted[name] = value;
        load();
      };
      levelPicker = picker('Level', state.rules.levels.map((level) => ({ value: level.id, label: level.name, title: level.title })), wanted.level, choose('level'));
      view.append(panel('Ranking', {}, make('div', { class: 'game-ranking-choices' }, levelPicker,
        picker('By', [{ value: 'return', label: 'Return' }, { value: 'freedom', label: 'Freedom' }], wanted.by, choose('by')),
        picker('Period', [{ value: 'month', label: '30 days' }, { value: 'quarter', label: '3 months' }, { value: 'year', label: '1 year' }, { value: 'start', label: 'All' }], wanted.period, choose('period'))), box));
    }
    load();
  }

  // Another game was opened: its level comes first.
  function follow(level) {
    if (!levelPicker || wanted.level === level) return;
    wanted.level = level;
    levelPicker.show(level);
  }

  return { build, show, follow, redraw: () => shown && draw(shown) };
})();

const GameHistory = (() => {
  const { make, toned, picker, panel, note, swap } = GameElements;
  const { state } = GameStore;
  const PAGE = 100;
  const GROUPS = {
    all: null,
    trades: ['order', 'buy', 'sell', 'short', 'cover', 'exchange', 'option', 'plan', 'split', 'margin', 'settings', 'start'],
    money: ['dividend', 'interest', 'tax', 'salary', 'rent', 'living', 'loan', 'margin'],
    life: ['home', 'car', 'watch', 'surprise', 'salary', 'living', 'rent', 'loan', 'start', 'bankrupt'],
  };
  let list;
  let more;
  let group = 'all';
  let entries = [];
  let entriesOf = null;

  function draw() {
    const kinds = GROUPS[group];
    const shown = kinds ? entries.filter((entry) => kinds.includes(entry.kind)) : entries;
    let day = null;
    const nodes = [];
    for (const entry of shown) {
      if (entry.day !== day) {
        day = entry.day;
        nodes.push(make('li', { class: 'game-history-day', text: GameFormat.day(day) }));
      }
      nodes.push(make('li', { class: 'game-history-entry' },
        make('span', { class: 'game-history-kind', text: entry.kind }),
        make('span', { class: 'game-history-text', text: GameFormat.serverText(entry.text) }),
        entry.amount === null ? make('span', {}) : toned(GameFormat.money(entry.amount, entry.currency, { sign: true }), entry.amount, 'span', 'game-history-amount')));
    }
    swap(list, nodes.length ? nodes : make('li', {}, note('Nothing here yet.')));
  }

  async function load(isMore) {
    const { gameId } = state;
    if (!gameId) return;
    try {
      const last = isMore && entries.length ? entries[entries.length - 1].id : undefined;
      const page = await GameApi.activity(gameId, { before: last, count: PAGE });
      if (gameId !== state.gameId) return;
      entries = isMore && entriesOf === gameId ? [...entries, ...page] : page;
      entriesOf = gameId;
      more.hidden = page.length < PAGE;
      draw();
    } catch (error) {
      if (!GameActions.isSignedOut(error)) GameActions.say(error.message, 'problem');
    }
  }

  function build(root) {
    list = make('ul', { class: 'game-history' });
    more = make('button', { class: 'game-button', hidden: true, text: 'Show older', onclick: () => load(true) });
    root.append(panel('History', {}, picker('Show', [{ value: 'all', label: 'All' }, { value: 'trades', label: 'Trades' }, { value: 'money', label: 'Income and costs' }, { value: 'life', label: 'Life' }], group, (value) => {
      group = value;
      draw();
    }), list, more));
  }

  return { build, show: () => load(false), redraw: draw };
})();
