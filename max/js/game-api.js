/* ===== The game's calls to the API (max/js/game-api.js) =====
 *
 * Everything under /game of the LibertyFinance API, over ApiClient's session. The pages send
 * wishes only ("buy 10 AAPL"): prices, times, costs and results are worked out by the server.
 *
 * Every action carries an id made here. When the connection breaks, the action is sent once
 * more with the same id, and the server counts it once.
 */

const GameApi = (() => {
  const { request } = ApiClient;

  function newRequestId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const digits = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return [digits.slice(0, 8), digits.slice(8, 12), digits.slice(12, 16), digits.slice(16, 20), digits.slice(20)].join('-');
  }

  function gamePath(gameId, rest = '') {
    return '/game/games/' + encodeURIComponent(String(gameId)) + rest;
  }

  // Answers with the whole game as it is afterwards.
  async function act(gameId, path, details = {}, method = 'POST') {
    const body = { requestId: newRequestId(), ...details };
    try {
      return await request(method, gamePath(gameId, path), body);
    } catch (error) {
      if (error.status !== 0) throw error;
      return request(method, gamePath(gameId, path), body);
    }
  }

  return {
    newRequestId,
    rules: () => request('GET', '/game/rules'),
    player: () => request('GET', '/game/player'),
    saveNickname: (nickname) => request('PUT', '/game/player', { nickname }),
    games: () => request('GET', '/game/games'),
    start: (city, level, currency) => request('POST', '/game/games', { city, level, currency }),
    game: (gameId) => request('GET', gamePath(gameId)),
    end: (gameId) => request('POST', gamePath(gameId, '/end')),
    days: (gameId) => request('GET', gamePath(gameId, '/days')),
    activity: (gameId, { before, count = 50 } = {}) => request('GET', gamePath(gameId, '/activity?count=' + count + (before ? '&before=' + before : ''))),
    market: () => request('GET', '/game/market'),
    quotes: (symbols) => request('GET', '/game/market/quotes?symbols=' + encodeURIComponent(symbols.join(','))),
    bars: (symbol) => request('GET', '/game/market/' + encodeURIComponent(symbol) + '/bars'),
    scoreboard: (level, period, by) => request('GET', '/game/scoreboard?level=' + encodeURIComponent(level) + '&period=' + encodeURIComponent(period) + '&by=' + encodeURIComponent(by)),
    options: (gameId, symbol, expiry) => request('GET', gamePath(gameId, '/options/' + encodeURIComponent(symbol) + (expiry ? '?expiry=' + expiry : ''))),
    preview: (gameId, order) => request('POST', gamePath(gameId, '/orders/preview'), order),
    placeOrder: (gameId, order) => act(gameId, '/orders', { order }),
    cancelOrder: (gameId, orderId) => act(gameId, '/orders/' + orderId + '/cancel'),
    addPlan: (gameId, plan) => act(gameId, '/plans', plan),
    stopPlan: (gameId, planId) => act(gameId, '/plans/' + planId + '/stop'),
    updateSettings: (gameId, settings) => act(gameId, '/settings', settings, 'PUT'),
    buyHome: (gameId, type, mortgage) => act(gameId, '/homes', { type, mortgage }),
    sellHome: (gameId, homeId) => act(gameId, '/homes/' + homeId + '/sell'),
    moveInto: (gameId, homeId) => act(gameId, '/homes/' + homeId + '/move-in'),
    repayMortgage: (gameId, homeId, amount) => act(gameId, '/homes/' + homeId + '/repay', { amount }),
    buyCar: (gameId, model) => act(gameId, '/cars', { model }),
    sellCar: (gameId, carId) => act(gameId, '/cars/' + carId + '/sell'),
    buyWatch: (gameId, model) => act(gameId, '/watches', { model }),
    sellWatch: (gameId, watchId) => act(gameId, '/watches/' + watchId + '/sell'),
    repayLoan: (gameId, amount) => act(gameId, '/loan/repay', { amount }),
  };
})();
