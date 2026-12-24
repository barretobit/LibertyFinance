/* ===== What the game's pages know (max/js/game-store.js) =====
 *
 * The rules, the market, the player's games and the one that is open, as the API sent them. The
 * views read it and are told when a part changed: 'game', 'market' or 'quotes'.
 */

const GameStore = (() => {
  const OPEN_GAME_KEY = 'liberty-finance-max-game';
  const FAVOURITES_KEY = 'liberty-finance-max-game-favourites';
  const FIRST_FAVOURITES = ['VT', 'AAPL', 'NVDA', 'BTC-USD', 'GC=F'];
  const listeners = new Set();
  const state = { rules: null, market: null, assets: new Map(), nickname: null, games: [], gameId: null, game: null, quotes: new Map() };

  function onChange(listener) {
    listeners.add(listener);
  }

  function changed(part) {
    for (const listener of listeners) listener(part);
  }

  // ----- This device -----

  function readStored(key) {
    try {
      return localStorage.getItem(key);
    } catch (storageError) {
      return null;
    }
  }

  function store(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (storageError) {
      // for this visit only
    }
  }

  let favourites = new Set(FIRST_FAVOURITES);
  try {
    const kept = JSON.parse(readStored(FAVOURITES_KEY));
    if (Array.isArray(kept)) favourites = new Set(kept);
  } catch (parseError) {
    // the first ones stay
  }

  function toggleFavourite(symbol) {
    if (!favourites.delete(symbol)) favourites.add(symbol);
    store(FAVOURITES_KEY, JSON.stringify([...favourites]));
  }

  // ----- Loading -----

  async function loadMarket() {
    const market = await GameApi.market();
    // Live prices from before the last close say nothing any more.
    if (state.market && state.market.day !== market.day) state.quotes.clear();
    state.market = market;
    state.assets = new Map(market.assets.map((asset) => [asset.symbol, asset]));
    changed('market');
  }

  async function loadGames() {
    state.games = await GameApi.games();
  }

  async function load() {
    const [rules, player] = await Promise.all([GameApi.rules(), GameApi.player(), loadMarket(), loadGames()]);
    state.rules = rules;
    state.nickname = player.nickname;
    const kept = Number(readStored(OPEN_GAME_KEY));
    const running = state.games.filter((game) => game.status === 'active');
    const chosen = running.find((game) => game.id === kept) || running[0];
    if (chosen) await openGame(chosen.id);
  }

  async function openGame(gameId) {
    const game = await GameApi.game(gameId);
    state.gameId = gameId;
    setGame(game);
    store(OPEN_GAME_KEY, String(gameId));
  }

  function setGame(game) {
    state.game = game;
    changed('game');
  }

  // Asks again, as orders may have been filled or a day settled meanwhile.
  async function refreshGame() {
    const gameId = state.gameId;
    if (!gameId) return;
    const game = await GameApi.game(gameId);
    if (gameId !== state.gameId) return;
    const isNewDay = game.lastDay !== state.game.lastDay;
    setGame(game);
    if (isNewDay) await loadMarket();
  }

  async function refreshQuotes(symbols) {
    if (symbols.length === 0) return;
    for (const quote of await GameApi.quotes(symbols)) state.quotes.set(quote.symbol, quote);
    changed('quotes');
  }

  // ----- Reading -----

  function priceOf(symbol) {
    const quote = state.quotes.get(symbol);
    if (quote) return quote.price;
    const asset = state.assets.get(symbol);
    return asset ? asset.price : null;
  }

  // Since the last close when there is a newer price, else the change of the last day.
  function changeOf(symbol) {
    const quote = state.quotes.get(symbol);
    if (quote && quote.price !== quote.previousPrice) return quote.price / quote.previousPrice - 1;
    const asset = state.assets.get(symbol);
    return asset && asset.previousPrice ? asset.price / asset.previousPrice - 1 : null;
  }

  function isOpen(symbol) {
    const quote = state.quotes.get(symbol);
    if (quote) return quote.isOpen;
    const asset = state.assets.get(symbol);
    return Boolean(asset && asset.isOpen);
  }

  function convert(amount, from, to) {
    if (from === to) return amount;
    const { dollars } = state.market;
    return (amount * dollars[from]) / dollars[to];
  }

  const cityOf = (id) => state.rules.cities.find((city) => city.id === id);
  const levelOf = (id) => state.rules.levels.find((level) => level.id === id);

  return {
    state, onChange, load, loadMarket, loadGames, openGame, setGame, refreshGame, refreshQuotes, priceOf, changeOf, isOpen, convert, cityOf, levelOf, toggleFavourite,
    isFavourite: (symbol) => favourites.has(symbol),
    favourites: () => [...favourites],
  };
})();
