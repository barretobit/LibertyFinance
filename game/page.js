/* ===== Vaulty: page =====
 *
 * Public page, no profile. Saves are files in the Game/ folder of the data
 * folder (game/saves.js); market data is the Randata cache in Resources/ of
 * the same folder, synced on load. All rules live in game/engine.js; this
 * file only builds the market, draws the board and turns clicks into trades.
 */

const GAME_BENCHMARK_SYMBOL = '^SSMI';
// shortcut: the SMI is a price index, so the benchmark gets the SMI's usual dividend yield as a fixed rate; refresh it by hand when it drifts.
const GAME_BENCHMARK_DIVIDEND_YIELD = 0.03;
const GAME_MARKET_CLASSES = ['stock', 'etf', 'crypto', 'metal'];
// Units of the commodity futures; precious metals are counted in grams.
const GAME_PRICE_UNITS = { 'HG=F': 'LB', 'CL=F': 'BARREL' };
// Stock regions in the buy list, from the listing venue (wallStreetStockRegion reads the exchange suffix).
const GAME_STOCK_REGIONS = [
  { label: 'SWITZERLAND', codes: ['CH'] },
  { label: 'EUROPE', codes: ['DE', 'FR', 'GB', 'IT', 'ES', 'NL', 'BE', 'DK', 'SE', 'NO'] },
  { label: 'UNITED STATES', codes: ['US'] },
  { label: 'ASIA', codes: ['JP', 'HK', 'CN', 'KR', 'TW', 'IN', 'SG'] },
];
function gameStockRegion(asset) {
  const code = wallStreetStockRegion(asset.symbol);
  const region = GAME_STOCK_REGIONS.find((item) => item.codes.includes(code));
  return region ? region.label : 'OTHER';
}
// The buy panel's two tabs, each split into categories. A category's list can be split into option groups
// (groupOf, in groupOrder or catalog order) and sorted cheapest first (byPrice).
const GAME_BUY_CATEGORIES = {
  market: [
    { label: 'STOCKS', matches: (asset) => asset.class === 'stock', groupOf: gameStockRegion, groupOrder: GAME_STOCK_REGIONS.map((region) => region.label) },
    { label: 'ETFS', matches: (asset) => asset.class === 'etf' },
    { label: 'CRYPTO', matches: (asset) => asset.class === 'crypto' },
    { label: 'COMMODITIES', matches: (asset) => asset.class === 'metal' && !GameTangibles.PRECIOUS_METALS[asset.symbol] },
  ],
  // Precious metals, then cars by type, watches, art and houses by city ("CARS: SUV" groups as "SUV").
  tangible: [{ label: 'PRECIOUS METALS', matches: (asset) => asset.class === 'metal' && !!GameTangibles.PRECIOUS_METALS[asset.symbol], byPrice: true }]
    .concat(Object.keys(GameTangibles.CATEGORIES).map((assetClass) => ({
      label: GameTangibles.CATEGORIES[assetClass], matches: (asset) => asset.class === assetClass,
      groupOf: (asset) => asset.group.replace(/^.*: /, ''), byPrice: true,
    }))),
};
// Options are on stocks and ETFs.
const GAME_OPTION_CATEGORIES = GAME_BUY_CATEGORIES.market.filter((category) => category.label === 'STOCKS' || category.label === 'ETFS');
// The strategies of the options tab: the option each opens and what it means for the player.
const GAME_OPTION_STRATEGIES = {
  'buy-call': { kind: 'call', written: false, note: 'THE RIGHT TO BUY AT THE STRIKE: GAINS WHAT THE PRICE ENDS ABOVE IT, LOSES AT MOST THE PREMIUM.' },
  'buy-put': { kind: 'put', written: false, note: 'THE RIGHT TO SELL AT THE STRIKE: GAINS WHAT THE PRICE ENDS BELOW IT, LOSES AT MOST THE PREMIUM.' },
  'protective-put': { kind: 'put', written: false, protective: true, note: 'A PUT ON UNITS YOU HOLD: INSURANCE THAT PAYS WHAT THE PRICE ENDS BELOW THE STRIKE.' },
  'covered-call': { kind: 'call', written: true, note: 'SELLS A CALL ON UNITS YOU HOLD: YOU KEEP THE PREMIUM, BUT YOUR UNITS GO AT THE STRIKE IF THE PRICE ENDS ABOVE IT.' },
  'secured-put': { kind: 'put', written: true, note: 'SELLS A PUT WITH CASH SET ASIDE: YOU KEEP THE PREMIUM, BUT BUY THE UNITS AT THE STRIKE IF THE PRICE ENDS BELOW IT.' },
};
// Who takes the cut when a tangible is sold.
const GAME_SELLER_LABELS = { car: 'DEALER', watch: 'DEALER', art: 'AUCTION HOUSE', house: 'ESTATE AGENT' };

const GamePage = {
  market: null,
  assets: [],
  saves: [],
  saveFile: null,
  game: null,
  view: 'board',
  currency: 'CHF',
  // Day of the last market data sync (Randata), null when there is no data.
  marketDate: null,
  // The portfolio tab's net worth chart and month by month chart.
  chart: null,
  monthsChart: null,
  // The net worth card's period (a GameOverview.RANGES key) and whether it shows the net worth in 'value' or as a
  // 'return'; how the allocation splits the holdings: by 'class', 'holding' or 'currency'.
  overviewRange: 'ALL',
  overviewView: 'value',
  allocationLens: 'class',
  // The replay and day the portfolio tab was last drawn from, so its buttons redraw it without a new replay.
  overview: null,
  buyTab: 'market',
  buyCategory: { market: 'STOCKS', tangible: 'PRECIOUS METALS' },
  buyMode: 'amount',
  dayCategory: 'STOCKS',
  // Simulated trading days by "symbol|date" (game/intraday.js), null when closed.
  tradingDays: new Map(),
  // The replay the day trading panel was drawn from, and its UTC date.
  dayState: null,
  dayDate: null,
  dayChart: null,
  dayChartKey: '',
  dayZoom: '1H',
  // Day trades are bought by 'amount' (CHF) or 'quantity' (units).
  dayMode: 'amount',
  // The buy dialog and the day trading panel buy 'now' or place a 'limit' order.
  buyKind: 'now',
  // The buy dialog buys ('long') or shorts a stock or ETF ('short').
  buyDirection: 'long',
  dayKind: 'now',
  // The day trading panel buys ('long') or sells short ('short').
  dayDirection: 'long',
  // The options tab's strategy (a GAME_OPTION_STRATEGIES key) and category.
  optionStrategy: 'buy-call',
  optionCategory: 'STOCKS',
  // What the sell order dialog is for: { symbol, lotAt (an open day trade's buy, else null), type, fraction }.
  sellOrder: null,
  // True while reached orders are being saved as trades.
  settlingOrders: false,
  // The findings of the save file check (GameValidation.inspect) of the open game, null until CHECK FILE is pressed.
  fileCheck: null,
};
// Day trading chart zooms: how much time the chart shows, null for the whole session.
const GAME_DAY_ZOOMS = { '15M': 15 * 60000, '1H': 60 * 60000, '4H': 4 * 60 * 60000, DAY: null };

function gameToast(message) {
  document.getElementById('toast-body').textContent = message;
  bootstrap.Toast.getOrCreateInstance(document.getElementById('toast-msg')).show();
}

// Last bar with a close on or before `date`, by binary search over date-ascending bars.
function gameBarOnOrBefore(bars, date) {
  if (!bars || !bars.length) return null;
  let low = 0;
  let high = bars.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (bars[middle].date <= date) { found = middle; low = middle + 1; } else high = middle - 1;
  }
  for (let index = found; index >= 0; index--) {
    if (bars[index].close != null) return bars[index];
  }
  return null;
}

function gameAssetCurrency(asset) {
  if (asset.class === 'index') return _WALL_STREET_INDEX_CURRENCY[asset.symbol] || 'USD';
  if (asset.class === 'stock' || asset.class === 'etf') return wallStreetStockCurrency(asset.symbol);
  return 'USD';
}

// The engine's market: CHF closes per symbol and date, from the Randata cache,
// and CHF dividends per unit by ex-dividend date (Randata.readDividends()).
function gameBuildMarket(file, dividends) {
  const data = file.data || {};
  const dividendByDate = {};
  Object.keys(dividends || {}).forEach((symbol) => {
    dividendByDate[symbol] = {};
    dividends[symbol].forEach((payment) => { dividendByDate[symbol][payment.date] = payment.amount; });
  });
  const assetBySymbol = {};
  const fxBars = {};
  (file.assets || []).forEach((asset) => {
    if (!asset || !asset.symbol) return;
    assetBySymbol[asset.symbol] = asset;
    if (asset.class === 'fx' && asset.symbol.endsWith('USD=X')) fxBars[asset.symbol.slice(0, 3)] = data[asset.symbol];
  });
  const usdPerUnit = (currency, date) => {
    if (currency === 'USD') return 1;
    const bar = gameBarOnOrBefore(fxBars[currency], date);
    return bar ? bar.close : null;
  };
  const rate = (fromCurrency, toCurrency, date) => {
    const usdPerUnitOn = (currency) => usdPerUnit(currency, date);
    const fromUsd = wallStreetUsdPerUnit(usdPerUnitOn, fromCurrency);
    const toUsd = wallStreetUsdPerUnit(usdPerUnitOn, toCurrency);
    return fromUsd && toUsd ? fromUsd / toUsd : null;
  };
  const quote = (symbol, date) => {
    if (GameTangibles.isTangible(symbol)) return GameTangibles.quote(symbol, date);
    const asset = assetBySymbol[symbol];
    const bar = asset && gameBarOnOrBefore(data[symbol], date);
    const toChf = bar && rate(gameAssetCurrency(asset), 'CHF', date);
    const unitsPerQuote = GameTangibles.PRECIOUS_METALS[symbol] ? GameTangibles.GRAMS_PER_TROY_OUNCE : 1;
    return toChf ? { priceChf: bar.close * toChf / unitsPerQuote, date: bar.date } : null;
  };
  // Yahoo reports dividends in the same unit as the prices, so they convert exactly like the quote, on the ex-date.
  const dividend = (symbol, date) => {
    const amount = dividendByDate[symbol] && dividendByDate[symbol][date];
    const asset = amount && assetBySymbol[symbol];
    const toChf = asset && rate(gameAssetCurrency(asset), 'CHF', date);
    return toChf ? amount * toChf : null;
  };
  // Every daily close on or before `date`, oldest first, in the quote currency: for the day trading volatility.
  const closes = (symbol, date) => (data[symbol] || []).filter((bar) => bar.date <= date && bar.close != null).map((bar) => bar.close);
  // The yearly volatility of the daily closes up to `date`, for pricing options; a day's closes never change, so it is kept.
  const volatilities = new Map();
  const volatility = (symbol, date) => {
    const key = symbol + '|' + date;
    if (!volatilities.has(key)) volatilities.set(key, GameIntraday.dailyVolatility(closes(symbol, date)) * Math.sqrt(252));
    return volatilities.get(key);
  };
  return {
    quote: quote,
    closes: closes,
    volatility: volatility,
    benchmark: (date) => { const benchmarkQuote = quote(GAME_BENCHMARK_SYMBOL, date); return benchmarkQuote ? benchmarkQuote.priceChf : null; },
    benchmarkDividendYield: GAME_BENCHMARK_DIVIDEND_YIELD,
    dividend: dividend,
    tangible: GameTangibles.item,
    rate: rate,
  };
}

function gameMoney(amountChf, date) {
  const code = GamePage.currency;
  const scale = code === 'CHF' ? 1 : GamePage.market.rate('CHF', code, date || todayIsoDate());
  const symbol = scale == null ? 'CHF' : _WALL_STREET_CURRENCY_SYMBOL[code] || code;
  const amount = scale == null ? amountChf : amountChf * scale;
  // Rounding noise such as -0.0000001 would print as "-0.00".
  return symbol + ' ' + (Math.abs(amount) < 0.005 ? 0 : amount).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function gameSignedMoney(amountChf, date) {
  return (Number(amountChf.toFixed(2)) > 0 ? '+' : '') + gameMoney(amountChf, date);
}

function gamePercent(value) {
  const percent = Number((value * 100).toFixed(2)) || 0; // || 0 turns -0 into 0
  return (percent > 0 ? '+' : '') + percent.toFixed(2) + '%';
}

// A rate as a short percentage: 0.0015 -> "0.15%", 0.035 -> "3.5%".
function gameRate(value) {
  return Number((value * 100).toFixed(3)) + '%';
}

// Green for a gain, red for a loss, grey when it shows as zero. Ratios shown as percentages need 4 decimals.
function gameSignClass(value, decimals = 2) {
  const rounded = Number(value.toFixed(decimals));
  return rounded > 0 ? 'game-pos' : rounded < 0 ? 'game-neg' : 'game-zero';
}

function gameQuantity(quantity) {
  return quantity.toLocaleString('en-GB', { maximumFractionDigits: quantity < 1 ? 6 : 4 });
}

// The unit an asset is counted in: grams for precious metals, the futures unit for commodities, else none.
function gameUnit(asset) {
  if (GameTangibles.PRECIOUS_METALS[asset.symbol]) return 'G';
  return GAME_PRICE_UNITS[asset.symbol] || '';
}

function gameQuantityWithUnit(asset, quantity) {
  const unit = gameUnit(asset);
  return gameQuantity(quantity) + (unit ? ' ' + unit : '');
}

// Second line under an asset name: the category for tangibles, the ticker otherwise.
function gameClassLabel(asset) {
  return GameTangibles.CATEGORIES[asset.class] || escapeHtml(asset.symbol);
}

// Holdings are grouped like the buy panel: stocks, ETFs, crypto, commodities, then metals, cars, watches, art, houses.
const GAME_HOLDING_CATEGORIES = GAME_BUY_CATEGORIES.market.concat(GAME_BUY_CATEGORIES.tangible);

// Holdings in the buy panel's categories, in the same order; what fits none goes last as OTHER.
function gameHoldingGroups(positions) {
  const groups = GAME_HOLDING_CATEGORIES.map((category) => ({ label: category.label, positions: positions.filter(category.matches) }))
    .filter((group) => group.positions.length);
  const grouped = new Set(groups.flatMap((group) => group.positions));
  const others = positions.filter((position) => !grouped.has(position));
  if (others.length) groups.push({ label: 'OTHER', positions: others });
  return groups;
}

// Second line under a holding: ticker (and region for stocks), car type or city, and since when it is held.
function gameHoldingDetail(position) {
  const parts = [];
  const item = GameTangibles.item(position.symbol);
  if (item) {
    const subgroup = item.group.replace(/^.*: /, '');
    if (subgroup !== item.group) parts.push(subgroup);
  } else if (!GameTangibles.PRECIOUS_METALS[position.symbol]) {
    parts.push(escapeHtml(position.symbol));
    if (position.class === 'stock') parts.push(gameStockRegion(position));
  }
  if (position.lots.length) parts.push('SINCE ' + formatDate(position.lots[0].date));
  return parts.join(' · ');
}

// Grams from 1 kg up are shown in kilos.
function gameHoldingQuantity(position) {
  if (gameUnit(position) === 'G' && position.quantity >= 1000) return gameQuantity(position.quantity / 1000) + ' KG';
  return gameQuantityWithUnit(position, position.quantity);
}

function gameCarUnits(state) {
  return state.positions.filter((position) => position.class === 'car').reduce((sum, position) => sum + position.quantity, 0);
}

// ---------- Saves ----------

async function gameWriteCurrent() {
  await GameSaves.write(GamePage.saveFile, GamePage.game);
  const save = GamePage.saves.find((item) => item.file === GamePage.saveFile);
  if (save) save.game = GamePage.game;
}

async function gameOpenSave(file) {
  const game = await GameSaves.read(file);
  if (!game) { gameToast('THIS SAVE FILE CANNOT BE READ'); gameRender(); return; }
  GamePage.game = game;
  GamePage.saveFile = file;
  GamePage.view = 'board';
  GameSaves.setLastFile(file);
  gameRender();
}

async function gameStartNew(difficulty) {
  const game = GameEngine.newGame({
    name: document.getElementById('game-name').value,
    location: document.getElementById('game-location').value,
    difficulty: difficulty,
    startDate: todayIsoDate(),
  });
  let file;
  try {
    file = await GameSaves.create(game);
  } catch (error) {
    gameToast('COULD NOT WRITE THE SAVE FILE: ' + (error.message || error));
    return;
  }
  GamePage.saves.push({ file: file, game: game });
  GamePage.saves.sort((a, b) => String(a.game.name).localeCompare(String(b.game.name)));
  GamePage.game = game;
  GamePage.saveFile = file;
  GamePage.view = 'board';
  GameSaves.setLastFile(file);
  document.getElementById('game-name').value = '';
  gameRender();
}

// ---------- Save file check ----------

// What the last check found, grouped: fixes first, each with how many and which, then the warnings.
function gameRenderFileCheck() {
  const container = document.getElementById('game-check-result');
  const findings = GamePage.fileCheck;
  if (!findings) { container.innerHTML = ''; return; }
  if (!findings.length) { container.innerHTML = '<div class="game-check-clean">NOTHING FOUND: THIS FILE IS CLEAN</div>'; return; }
  const shownDetails = 5;
  const lines = GameValidation.summarize(findings).map((group) => {
    const details = group.details.slice(0, shownDetails).map(escapeHtml).join(' · ') +
      (group.details.length > shownDetails ? ' · ' + (group.details.length - shownDetails) + ' MORE' : '');
    return '<li class="game-check-' + group.kind + '"><span class="game-check-count">' + group.count + '×</span> ' + escapeHtml(group.text) +
      (group.changesResults ? ' <span class="game-check-moves">CHANGES YOUR NUMBERS</span>' : '') +
      '<div class="game-check-details">' + details + '</div></li>';
  });
  const fixes = findings.filter((finding) => finding.kind === 'fix').length;
  container.innerHTML = '<ul class="game-check-list">' + lines.join('') + '</ul>' + (fixes
    ? '<button class="btn btn-gta btn-sm" id="game-clean-btn">CLEAN FILE</button>' +
      '<div class="game-check-details mt-1">APPLIES THE ' + fixes + ' FIXES. A COPY OF THE FILE IS KEPT FIRST. WARNINGS STAY AS THEY ARE.</div>'
    : '<div class="game-check-details">NOTHING TO CLEAN: THE WARNINGS NEED A LOOK FROM YOU.</div>');
  if (fixes) document.getElementById('game-clean-btn').onclick = gameCleanFile;
}

function gameCheckFile() {
  GamePage.fileCheck = GameValidation.inspect(GamePage.game, GamePage.market, new Date().toISOString());
  gameRenderFileCheck();
}

// Applies the fixes to the open save, checked again now so orders filled since are counted, after keeping a copy.
async function gameCleanFile() {
  const game = GamePage.game;
  const findings = GameValidation.inspect(game, GamePage.market, new Date().toISOString());
  const fixes = findings.filter((finding) => finding.kind === 'fix').length;
  if (!fixes) { gameCheckFile(); return; }
  const fixed = GameValidation.repair(game, findings);
  let backupFile;
  try {
    backupFile = await GameSaves.backup(GamePage.saveFile, game);
    await GameSaves.write(GamePage.saveFile, fixed);
  } catch (error) {
    gameToast('COULD NOT CLEAN THE FILE: ' + (error.message || error));
    return;
  }
  GamePage.game = fixed;
  const save = GamePage.saves.find((item) => item.file === GamePage.saveFile);
  if (save) save.game = fixed;
  gameToast('FILE CLEANED: ' + fixes + ' FIXES. COPY KEPT AS ' + GameSaves.FOLDER + '/' + backupFile);
  gameRender();
  gameCheckFile();
}

// ---------- Rendering ----------

function gameShow(view) {
  ['loading', 'connect', 'start', 'board'].forEach((name) => {
    document.getElementById('game-' + name).style.display = name === view ? '' : 'none';
  });
}

function gameRenderHeader() {
  const game = GamePage.game;
  document.getElementById('game-saves-btn').style.display = GamePage.saves.length ? '' : 'none';
  const select = document.getElementById('game-save');
  select.innerHTML = GamePage.saves.map((save) => {
    const label = save.game.name + ' (' + GameEngine.LOCATIONS[save.game.location].label + ')';
    return '<option value="' + escapeHtml(save.file) + '">' + escapeHtml(label) + '</option>';
  }).join('');
  if (GamePage.saveFile) select.value = GamePage.saveFile;
  const folder = GameSaves.folderName();
  select.title = 'Saved as ' + (folder ? folder + '/' : '') + GameSaves.FOLDER + '/' + (GamePage.saveFile || '');
  document.getElementById('game-reset-btn').style.display = game && GamePage.view === 'board' ? '' : 'none';
  document.getElementById('game-check-btn').style.display = game && GamePage.view === 'board' ? '' : 'none';
  document.getElementById('game-save-details').textContent = game
    ? GameEngine.DIFFICULTIES[game.difficulty].label + ' · SINCE ' + formatDate(game.startDate)
    : '';
  const today = todayIsoDate();
  const parts = game && GamePage.view === 'board'
    ? [escapeHtml(game.name), GameEngine.LOCATIONS[game.location].label, 'DAY ' + (GameEngine.daysBetween(game.startDate, today) + 1)]
    : [];
  parts.push(gameMarketDataAge(today));
  const player = document.getElementById('game-player');
  player.innerHTML = parts.join(' · ');
  player.title = GamePage.marketDate ? 'Market data synced on ' + formatDate(GamePage.marketDate) : '';
}

function gameMarketDataAge(today) {
  if (!GamePage.marketDate) return 'NO MARKET DATA';
  const age = GameEngine.daysBetween(GamePage.marketDate, today);
  return 'MARKET DATA FROM ' + (age <= 0 ? 'TODAY' : age === 1 ? '1 DAY AGO' : age + ' DAYS AGO');
}

function gameRenderStart() {
  const locationSelect = document.getElementById('game-location');
  if (!locationSelect.options.length) {
    locationSelect.innerHTML = Object.keys(GameEngine.LOCATIONS).map((key) =>
      '<option value="' + key + '">' + GameEngine.LOCATIONS[key].label + '</option>').join('');
    locationSelect.onchange = gameRenderStart;
  }
  const location = locationSelect.value;
  document.getElementById('game-start-back').style.display = GamePage.game ? '' : 'none';
  document.getElementById('game-difficulty-grid').innerHTML = Object.keys(GameEngine.DIFFICULTIES).map((key) => {
    const level = GameEngine.DIFFICULTIES[key];
    const budget = GameEngine.monthlyBudget({ location: location, difficulty: key }, GamePage.market, []);
    return '<div class="col-12 col-md-4 mb-3"><button class="game-level" data-level="' + key + '">' +
      '<span class="game-level-name">' + level.label + '</span>' +
      '<span class="game-level-story">' + escapeHtml(level.story) + '</span>' +
      '<span class="game-level-cash">CHF ' + level.startCash.toLocaleString('en-GB') + '</span>' +
      '<span class="game-level-salary">GROSS SALARY CHF ' + GameEngine.yearlySalary(location, key).toLocaleString('en-GB') + ' A YEAR<br>' +
      'TAKE HOME ' + gameMoney(budget.netSalaryChf) + ' · COSTS ' + gameMoney(budget.expensesChf) + ' A MONTH</span></button></div>';
  }).join('');
  document.querySelectorAll('.game-level').forEach((button) => {
    button.onclick = () => gameStartNew(button.dataset.level);
  });
}

// One figure of a stat card: its label, its value and an optional line under the value (note).
function gameStat(label, value, extraClass, title, note) {
  return '<div class="game-stat"' + (title ? ' title="' + escapeHtml(title) + '"' : '') + '>' +
    '<span class="game-stat-label">' + label + '</span><span class="game-stat-value ' + (extraClass || '') + '">' + value + '</span>' +
    (note ? '<span class="game-stat-note">' + note + '</span>' : '') + '</div>';
}

// One card of the bar above the tabs: its label, its value and an optional line under it (note).
function gameTopCard(label, value, valueClass, title, note, noteClass) {
  return '<div class="stat-card game-top-card"' + (title ? ' title="' + escapeHtml(title) + '"' : '') + '>' +
    '<span class="stat-label">' + label + '</span><span class="game-top-value ' + (valueClass || '') + '">' + value + '</span>' +
    (note ? '<span class="game-top-note ' + (noteClass || '') + '">' + note + '</span>' : '') + '</div>';
}

// The day TODAY is measured from (GameOverview.todayBaseDate) and the last market day after it. Only the market
// holdings, shorts and options count: real assets have a price every day.
function gameTodayBase(state, today) {
  const symbols = state.positions.map((position) => position.symbol)
    .concat(state.shorts.map((short) => short.symbol), state.options.map((option) => option.symbol))
    .filter((symbol) => !GameTangibles.isTangible(symbol));
  const closeDates = symbols.map((symbol) => GamePage.market.quote(symbol, today)).filter(Boolean).map((quote) => quote.date);
  const baseDate = GameOverview.todayBaseDate(closeDates, today);
  return { baseDate: baseDate, marketDate: GameEngine.addDays(baseDate, 1) };
}

// Under the TODAY figures when today's close is not in yet: the last market day they show.
function gameMarketDayNote(todayBase, today) {
  return todayBase.marketDate === today ? '' : ' · CLOSE ' + formatDateShort(todayBase.marketDate).toUpperCase();
}

function gameRenderStats(state, today) {
  const days = state.days;
  const last = days[days.length - 1];
  const startCash = GamePage.game.startCash;
  const totalChange = last.moneyIn > 0 ? last.netWorth / last.moneyIn - 1 : null;
  // Since the close before the last market day; a base before the first day is the start cash, so the first trades
  // show up in TODAY too. Salary and bills paid since are not a gain or a loss.
  const todayBase = gameTodayBase(state, today);
  const sinceClose = GameOverview.sinceClose(days, todayBase.baseDate, startCash);
  const dayChange = sinceClose.gainChf;
  const dayReturn = sinceClose.returnRate;
  // This month so far, from the close of the month before (from the start cash in the first month).
  const month = GameOverview.months(days, startCash).pop();
  const madeChf = last.netWorth - last.moneyIn;
  // The wealth tax leaves the cash on 31 December: ahead of it an estimate on today's net worth, on the day what was taken.
  const paidTax = state.events.find((event) => event.type === 'tax' && event.date === today);
  const dueTaxChf = paidTax ? 0 : GameEngine.wealthTaxDue(GamePage.game, last.netWorth, today);
  const amount = (text) => '<span class="text-nowrap">' + text + '</span>';
  const cashNote = paidTax ? 'WEALTH TAX PAID TODAY ' + amount(gameMoney(paidTax.amountChf, today))
    : dueTaxChf >= 0.005 ? 'WEALTH TAX ON 31 DEC ' + amount('~' + gameMoney(dueTaxChf, today)) : '';
  const cashNoteClass = !paidTax && dueTaxChf > state.cash ? 'game-warn' : 'game-dim';
  const group = (label, stats) =>
    '<div class="stat-card game-stat-group"><span class="stat-label">' + label + '</span>' +
    '<div class="game-stat-grid">' + stats.join('') + '</div></div>';
  // Above the tabs, a card each: what you have, then how it did today, this month and since you started. A return
  // leaves out what you saved from your salary; the money under it is what prices, dividends, fees and taxes did.
  document.getElementById('game-stats').innerHTML = '<div class="game-top">' + [
    gameTopCard('NET WORTH', gameMoney(last.netWorth, today), 'game-top-accent', 'Cash and holdings, less mortgages and loans.'),
    gameTopCard('CASH', gameMoney(state.cash, today), state.cash < 0 ? 'game-neg' : '',
      'Ready for your next buy. Cash earns nothing in the game. The wealth tax is taken from it on 31 December, on your net worth that day ' +
      'and for the days of the year in the game; until then the estimate is on your net worth today.', cashNote, cashNoteClass),
    gameTopCard('TODAY', gamePercent(dayReturn), gameSignClass(dayReturn, 4),
      'Your net worth since the close before the last market day, without the salary and bills paid since. Prices are daily ' +
      'closes: until today\'s close is in, this is the last market day\'s move.',
      gameSignedMoney(dayChange, today) + gameMarketDayNote(todayBase, today), gameSignClass(dayChange)),
    gameTopCard('THIS MONTH', gamePercent(month.timeWeightedReturn), gameSignClass(month.timeWeightedReturn, 4),
      'Your net worth since the close of last month, time-weighted day by day, without what you saved from your salary.',
      gameSignedMoney(month.gainChf, today), gameSignClass(month.gainChf)),
    gameTopCard('TOTAL RETURN', totalChange == null ? '—' : gamePercent(totalChange), totalChange == null ? '' : gameSignClass(totalChange, 4),
      'Your net worth against the money put in: your start cash plus what you saved from your salary.',
      gameSignedMoney(madeChf, today) + ' MADE', gameSignClass(madeChf)),
  ].join('') + '</div>';
  // What is invested and owed is in the portfolio's balance sheet, the tax status in its holdings. Saved per month is in
  // the budget table beside this card.
  document.getElementById('game-costs').innerHTML = group('SINCE YOU STARTED', [
    gameStat('DIVIDENDS', gameMoney(state.dividendsReceived, today), '', 'Dividends paid to you before income tax. The tax on them is in the taxes paid.'),
    gameStat('TAXES &amp; FEES PAID', gameMoney(state.taxesPaid + state.feesPaid, today), '',
      'Wealth tax, income tax on dividends, property gains tax, stamp duty, purchase costs, dealer cuts and Lombard interest.'),
    gameStat('EXPENSES PAID', gameMoney(state.expensesPaid, today)),
  ]);
}

// The board's tabs; the open one is kept in the URL hash so a reload stays on it. The overview is now part of the
// portfolio tab, so an old #overview link opens it.
const GAME_TABS = ['portfolio', 'day-trading', 'options', 'budget', 'history'];
function gameShowTab(tab) {
  const open = GAME_TABS.includes(tab) ? tab : 'portfolio';
  history.replaceState(null, '', '#' + open);
  GAME_TABS.forEach((name) => {
    document.getElementById('game-tab-' + name).setAttribute('aria-selected', String(name === open));
    document.getElementById('game-panel-' + name).hidden = name !== open;
  });
}

// ---------- Portfolio ----------

// The balance sheet's parts: label, and for what can be owned a fixed color (one categorical palette, checked
// for color blindness on the card surface) that follows the part whatever else is there.
const GAME_BALANCE_PARTS = {
  cash: { label: 'CASH', owedLabel: 'OVERDRAWN CASH', color: '#338ced' },
  investments: { label: 'INVESTMENTS', color: '#e76624', title: 'Stocks, ETFs, crypto, commodities and precious metals at the last close.' },
  'real-assets': { label: 'REAL ASSETS', color: '#00a888', title: 'Cars, watches, art and homes at their price today.' },
  'open-trades': { label: 'OPEN TRADES', color: '#d28e05', title: 'Day trades at what they hold, shorts at their collateral less the cost to buy back, options at their price.' },
  mortgages: { label: 'MORTGAGES' },
  loan: { label: 'LOMBARD LOAN' },
};
const GAME_MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const GAME_GAIN_COLOR = '#33ff33';
const GAME_LOSS_COLOR = '#ff3333';
const GAME_BENCHMARK_COLOR = '#4da6ff';
const GAME_MONEY_IN_COLOR = '#888888';
// The card surface: the gap between stacked bars and the ring around a hovered point.
const GAME_CHART_SURFACE = '#161616';
const GAME_CHART_GRID = '#1f1f1f';

// The chosen currency per CHF on `date`.
function gameCurrencyScale(date) {
  return GamePage.currency === 'CHF' ? 1 : GamePage.market.rate('CHF', GamePage.currency, date) || 1;
}

function gameCurrencySymbol() {
  return _WALL_STREET_CURRENCY_SYMBOL[GamePage.currency] || GamePage.currency;
}

// Axis ticks, short: 1.05M, 250K (en-US: en-GB writes 1.05m).
function gameCompactNumber(value) {
  return Number(value).toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 2 });
}

// A share as a short percentage: 0.4651 -> "46.5%".
function gameShare(value) {
  return (value * 100).toFixed(1) + '%';
}

// A vertical hairline at the hovered day, so the lines can be read against each other.
const GAME_CROSSHAIR = {
  id: 'gameCrosshair',
  afterDatasetsDraw(chart) {
    const active = chart.tooltip ? chart.tooltip.getActiveElements() : [];
    if (!active.length) return;
    const x = active[0].element.x;
    const area = chart.chartArea;
    const context = chart.ctx;
    context.save();
    context.strokeStyle = '#555555';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(x, area.top);
    context.lineTo(x, area.bottom);
    context.stroke();
    context.restore();
  },
};

// Legend keys drawn as short lines, dashed like their line, so a line is told apart by more than its color.
const GAME_LINE_LEGEND = { color: '#d0d0d0', usePointStyle: true, pointStyle: 'line', pointStyleWidth: 28 };

// The PORTFOLIO tab's figures and charts: the net worth over the chosen period, what it is made of today, how the
// holdings did and how they are spread, and month by month. Each figure is shown once on the tab.
function gameRenderOverview(state, today) {
  GamePage.overview = { state: state, today: today };
  const pressed = (attribute, value) => document.querySelectorAll('[' + attribute + ']').forEach((button) =>
    button.setAttribute('aria-pressed', String(button.getAttribute(attribute) === value)));
  pressed('data-overview-range', GamePage.overviewRange);
  pressed('data-overview-view', GamePage.overviewView);
  pressed('data-allocation-lens', GamePage.allocationLens);
  const baseDate = GameOverview.rangeBaseDate(GamePage.overviewRange, today);
  const period = GameOverview.period(state.days, GamePage.game.startCash, baseDate);
  document.getElementById('game-overview-period').textContent = period && period.baseDate
    ? 'FROM THE CLOSE OF ' + formatDate(period.baseDate).toUpperCase() + ' TO TODAY'
    : 'SINCE YOU STARTED ON ' + formatDate(GamePage.game.startDate).toUpperCase();
  gameRenderPeriodStats(period, today);
  gameRenderNetWorthChart(period);
  gameRenderBalance(state, today);
  gameRenderInvestments(state, today);
  gameRenderAllocation(state, today);
  gameRenderMonths(state);
}

function gameRenderOverviewAgain() {
  if (GamePage.overview) gameRenderOverview(GamePage.overview.state, GamePage.overview.today);
}

// The period's figures above the net worth chart: what changed, split into what was saved and what the money made.
function gameRenderPeriodStats(period, today) {
  const container = document.getElementById('game-period-stats');
  if (!period) { container.innerHTML = ''; return; }
  const versusSmi = period.benchmarkReturn == null ? null : period.timeWeightedReturn - period.benchmarkReturn;
  container.innerHTML = [
    gameStat('CHANGE', gameSignedMoney(period.changeChf, today), gameSignClass(period.changeChf),
      'Your net worth now against the start of the period.', 'FROM ' + gameMoney(period.startNetWorthChf, today)),
    gameStat('SAVED', gameSignedMoney(period.savedChf, today), '',
      'Your salary after tax, rent and bills: money you put in, not money your investments made.', 'FROM YOUR SALARY'),
    gameStat('GAINS &amp; LOSSES', gameSignedMoney(period.gainChf, today), gameSignClass(period.gainChf),
      'The change without what you saved: prices, dividends, interest, fees and taxes.', 'AFTER FEES AND TAXES'),
    gameStat('RETURN', gamePercent(period.timeWeightedReturn), gameSignClass(period.timeWeightedReturn, 4),
      'Time-weighted, day by day, on your whole net worth: what you saved is left out, so only prices, dividends, fees and taxes move it. Cash counts at no return.',
      'TIME-WEIGHTED'),
    gameStat('VS SMI', versusSmi == null ? '—' : gamePercent(versusSmi) + ' PTS', versusSmi == null ? '' : gameSignClass(versusSmi, 4),
      'Your return minus the return of the SMI with its dividends over the same days.',
      period.benchmarkReturn == null ? '' : 'SMI ' + gamePercent(period.benchmarkReturn)),
  ].join('');
}

// The net worth over the period: in money against the money put in and the same money in the SMI, or as a
// time-weighted return against the SMI.
function gameRenderNetWorthChart(period) {
  if (GamePage.chart) GamePage.chart.destroy();
  GamePage.chart = null;
  const returnView = GamePage.overviewView === 'return';
  document.getElementById('game-chart-note').textContent = returnView
    ? 'TIME-WEIGHTED FROM THE START OF THE PERIOD: WHAT YOU SAVED IS LEFT OUT, SO ONLY PRICES, DIVIDENDS, FEES AND TAXES COUNT. THE SMI WITH ITS DIVIDENDS.'
    : 'DASHED: THE SAME MONEY PUT INTO THE SMI ON THE SAME DAYS · DOTTED: THE MONEY YOU PUT IN, YOUR START CASH PLUS WHAT YOU SAVED.';
  const series = period ? period.series : [];
  // One day is a single dot in an empty frame: show a note until there is a line to draw.
  const enoughDays = series.length > 1;
  document.getElementById('game-chart-empty').style.display = enoughDays ? 'none' : '';
  document.querySelector('.game-chart-wrap').style.display = enoughDays ? '' : 'none';
  if (!enoughDays) return;
  const accent = readAccent();
  const accentRgb = hexToRgb(accent);
  const byDate = new Map(series.map((point) => [point.date, point]));
  const money = (key) => series.filter((point) => point[key] != null).map((point) => ({ x: point.date, y: point[key] * gameCurrencyScale(point.date) }));
  const percent = (key) => series.filter((point) => point[key] != null).map((point) => ({ x: point.date, y: point[key] * 100 }));
  // The net worth area is a faint wash of the accent, fading towards the bottom of the chart.
  const wash = (context) => {
    const area = context.chart.chartArea;
    if (!area) return 'transparent';
    const gradient = context.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
    const rgb = accentRgb.red + ', ' + accentRgb.green + ', ' + accentRgb.blue;
    gradient.addColorStop(0, 'rgba(' + rgb + ', 0.18)');
    gradient.addColorStop(1, 'rgba(' + rgb + ', 0)');
    return gradient;
  };
  const line = (label, data, color, extra) => Object.assign({
    label: label, data: data, borderColor: color, backgroundColor: color, borderWidth: 1.5,
    pointRadius: series.length < 3 ? 3 : 0, pointHoverRadius: 5, pointHoverBorderWidth: 2, pointHoverBorderColor: GAME_CHART_SURFACE,
  }, extra);
  const datasets = returnView ? [
    line('YOUR NET WORTH', percent('return'), accent, { borderWidth: 2 }),
    line('SMI', percent('benchmarkReturn'), GAME_BENCHMARK_COLOR, { borderDash: [6, 4] }),
  ] : [
    line('NET WORTH', money('netWorthChf'), accent, { borderWidth: 2, fill: 'start', backgroundColor: wash }),
    line('THE SAME MONEY IN THE SMI', money('benchmarkChf'), GAME_BENCHMARK_COLOR, { borderDash: [6, 4] }),
    line('MONEY PUT IN', money('moneyInChf'), GAME_MONEY_IN_COLOR, { borderDash: [2, 3] }),
  ];
  const footer = (items) => {
    const point = items.length ? byDate.get(items[0].raw.x) : null;
    if (!point) return [];
    if (returnView) return point.benchmarkReturn == null ? [] : ['VS SMI: ' + gamePercent(point.return - point.benchmarkReturn) + ' PTS'];
    return ['AHEAD OF THE MONEY PUT IN: ' + gameSignedMoney(point.netWorthChf - point.moneyInChf, point.date)];
  };
  GamePage.chart = new Chart(document.getElementById('game-chart'), {
    type: 'line',
    data: { datasets: datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: {
          type: 'time',
          time: { tooltipFormat: 'dd LLL yyyy', displayFormats: { day: 'dd LLL', week: 'dd LLL', month: 'LLL yy' } },
          // Fewer dates on a phone, so they never run into each other.
          grid: { color: GAME_CHART_GRID }, ticks: { color: '#888', maxTicksLimit: window.innerWidth < 576 ? 4 : 8, maxRotation: 0, autoSkipPadding: 12 },
        },
        // In the return view the zero line stands out: above it the net worth is up.
        y: returnView
          ? { grid: { color: (context) => (context.tick && context.tick.value === 0 ? '#555555' : GAME_CHART_GRID) }, ticks: { color: '#888', callback: (value) => Number(value.toFixed(2)) + '%' } }
          : { grid: { color: GAME_CHART_GRID }, ticks: { color: '#888', callback: (value) => gameCompactNumber(value) } },
      },
      plugins: {
        legend: { labels: GAME_LINE_LEGEND },
        tooltip: {
          callbacks: {
            label: (item) => item.dataset.label + ': ' + (returnView ? gamePercent(item.parsed.y / 100)
              : gameCurrencySymbol() + ' ' + item.parsed.y.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })),
            footer: footer,
          },
        },
      },
    },
    plugins: [GAME_CROSSHAIR],
  });
}

// What was saved and what the money made in each month of the game (stacked), then every month's return.
function gameRenderMonths(state) {
  if (GamePage.monthsChart) GamePage.monthsChart.destroy();
  GamePage.monthsChart = null;
  const months = GameOverview.months(state.days, GamePage.game.startCash);
  gameRenderMonthReturns(months);
  // The values of the three bars of a month, in CHF: saved, then the gain or the loss.
  const valuesChf = (item) => [item.savedChf, Math.max(0, item.gainChf), Math.min(0, item.gainChf)];
  // Bars of nothing (a game started today) leave an empty frame: show a note instead.
  const anyBar = months.some((item) => valuesChf(item).some((valueChf) => Math.abs(valueChf) >= 0.005));
  document.getElementById('game-months-chart-empty').style.display = anyBar ? 'none' : '';
  document.querySelector('.game-months-chart-wrap').style.display = anyBar ? '' : 'none';
  if (!anyBar) return;
  const bar = (label, color, index) => ({
    label: label, backgroundColor: color, borderColor: GAME_CHART_SURFACE, borderWidth: 1, maxBarThickness: 24, stack: 'month',
    data: months.map((item) => valuesChf(item)[index] * gameCurrencyScale(item.lastDate)),
  });
  const monthLabel = (item) => GAME_MONTH_NAMES[Number(item.month.slice(5, 7)) - 1] + ' ' + item.month.slice(2, 4);
  GamePage.monthsChart = new Chart(document.getElementById('game-months-chart'), {
    type: 'bar',
    data: {
      labels: months.map(monthLabel),
      datasets: [bar('SAVED', GAME_MONEY_IN_COLOR, 0), bar('GAINS', GAME_GAIN_COLOR, 1), bar('LOSSES', GAME_LOSS_COLOR, 2)],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { stacked: true, grid: { display: false }, ticks: { color: '#888', maxRotation: 0, autoSkip: true } },
        y: {
          stacked: true,
          grid: { color: (context) => (context.tick && context.tick.value === 0 ? '#555555' : GAME_CHART_GRID) },
          ticks: { color: '#888', callback: (value) => gameCompactNumber(value) },
        },
      },
      plugins: {
        legend: { labels: { color: '#d0d0d0', boxWidth: 12, boxHeight: 12 } },
        tooltip: {
          // A month has a gain or a loss, never both: the empty one is left out.
          filter: (item) => item.datasetIndex === 0 || item.parsed.y !== 0,
          callbacks: {
            title: (items) => (items.length ? monthLabel(months[items[0].dataIndex]).replace(' ', ' 20') : ''),
            label: (item) => {
              const month = months[item.dataIndex];
              return item.dataset.label + ': ' + gameSignedMoney(valuesChf(month)[item.datasetIndex], month.lastDate);
            },
            footer: (items) => {
              const month = items.length ? months[items[0].dataIndex] : null;
              if (!month) return [];
              return ['CHANGE: ' + gameSignedMoney(month.changeChf, month.lastDate), 'RETURN: ' + gamePercent(month.timeWeightedReturn)]
                .concat(month.benchmarkReturn == null ? [] : ['SMI: ' + gamePercent(month.benchmarkReturn)]);
            },
          },
        },
      },
    },
  });
}

// Every month's time-weighted return of the net worth, a row per year (newest first) and the year's return last.
// Green for a gain and red for a loss, stronger the bigger the move; the signed figure is always printed.
function gameRenderMonthReturns(months) {
  const container = document.getElementById('game-month-returns');
  if (!months.length) { container.innerHTML = '<div class="game-dim">NO MONTH YET.</div>'; return; }
  const biggest = Math.max(0.01, ...months.map((item) => Math.abs(item.timeWeightedReturn)));
  const shortPercent = (value) => {
    const percent = Number((value * 100).toFixed(1)) || 0; // || 0 turns -0 into 0
    return (percent > 0 ? '+' : '') + percent.toFixed(1) + '%';
  };
  const cell = (value, title, extraClass) => {
    const rounded = Number((value * 100).toFixed(1));
    const strength = 0.08 + 0.5 * Math.min(1, Math.abs(value) / biggest);
    const background = rounded === 0 ? '' : ' style="background: rgba(' + (rounded > 0 ? '51, 255, 51' : '255, 51, 51') + ', ' + strength.toFixed(3) + ')"';
    return '<td class="game-month-cell ' + (extraClass || '') + '"' + background + ' title="' + escapeHtml(title) + '">' + shortPercent(value) + '</td>';
  };
  const monthTitle = (item) => {
    const name = GAME_MONTH_NAMES[Number(item.month.slice(5, 7)) - 1] + ' ' + item.month.slice(0, 4);
    return name + ' · RETURN ' + gamePercent(item.timeWeightedReturn) + (item.benchmarkReturn == null ? '' : ' · SMI ' + gamePercent(item.benchmarkReturn)) +
      ' · SAVED ' + gameSignedMoney(item.savedChf, item.lastDate) + ' · GAINS & LOSSES ' + gameSignedMoney(item.gainChf, item.lastDate);
  };
  const rows = GameOverview.years(months).map((year) => '<tr><th>' + year.year + '</th>' +
    year.months.map((item) => (item ? cell(item.timeWeightedReturn, monthTitle(item)) : '<td class="game-month-cell game-month-none">·</td>')).join('') +
    cell(year.timeWeightedReturn, year.year + ' · RETURN ' + gamePercent(year.timeWeightedReturn) + ' · THE MONTHS OF THE GAME IN THAT YEAR', 'game-month-year') + '</tr>').join('');
  container.innerHTML = '<table class="table-gta w-100 game-month-table"><thead><tr><th></th>' +
    GAME_MONTH_NAMES.map((name) => '<th class="game-month-cell">' + name + '</th>').join('') +
    '<th class="game-month-cell game-month-year">YEAR</th></tr></thead><tbody>' + rows + '</tbody></table>';
}

// What you own and owe today: a bar of what you own, then each part, the debts and the net worth.
function gameRenderBalance(state, today) {
  const sheet = GameOverview.balanceSheet(state, GameEngine.isTangible);
  const owned = sheet.parts.filter((part) => part.valueChf > 0.005);
  const owed = sheet.parts.filter((part) => part.valueChf < -0.005);
  const share = (valueChf) => (sheet.assetsChf > 0 ? valueChf / sheet.assetsChf : 0);
  const info = (part) => GAME_BALANCE_PARTS[part.key];
  const label = (part) => (part.valueChf < 0 && info(part).owedLabel ? info(part).owedLabel : info(part).label);
  // A block prints its share only where the figure fits.
  const bar = !owned.length ? '' : '<div class="game-balance-bar mb-3" role="img" aria-label="' +
    escapeHtml('What you own: ' + owned.map((part) => label(part) + ' ' + gameShare(share(part.valueChf))).join(', ')) + '">' +
    owned.map((part) => {
      const partShare = share(part.valueChf);
      return '<div class="game-balance-block" style="flex-grow: ' + partShare.toFixed(5) + '; background: ' + info(part).color + '" title="' +
        escapeHtml(label(part) + ' · ' + gameMoney(part.valueChf, today) + ' · ' + gameShare(partShare)) + '">' + (partShare >= 0.12 ? gameShare(partShare) : '') + '</div>';
    }).join('') + '</div>';
  const row = (part) => {
    const swatch = part.valueChf > 0 ? '<span class="game-swatch" style="background: ' + info(part).color + '"></span>' : '';
    const value = part.valueChf > 0
      ? gameMoney(part.valueChf, today) + '<span class="game-name">' + gameShare(share(part.valueChf)) + '</span>'
      : '<span class="game-neg">-' + gameMoney(-part.valueChf, today) + '</span>';
    return '<tr' + (info(part).title ? ' title="' + escapeHtml(info(part).title) + '"' : '') + '><td>' + swatch + label(part) + '</td><td class="text-end">' + value + '</td></tr>';
  };
  const total = (text, valueText, extraClass) => '<tr class="game-balance-total ' + (extraClass || '') + '"><td>' + text + '</td><td class="text-end">' + valueText + '</td></tr>';
  const rows = owned.map(row).join('') + total('YOU OWN', gameMoney(sheet.assetsChf, today)) +
    (owed.length ? owed.map(row).join('') + total('YOU OWE', '<span class="game-neg">-' + gameMoney(sheet.debtsChf, today) + '</span>') : '') +
    total('NET WORTH', gameMoney(sheet.netWorthChf, today), 'game-balance-net');
  const debtShare = share(sheet.debtsChf);
  const debt = sheet.assetsChf > 0 && sheet.debtsChf > 0 ? '<div class="mt-3">' + gameMeterList([{
    name: 'DEBT · SHARE OF WHAT YOU OWN', figure: gameShare(debtShare), share: Math.min(1, debtShare),
    tone: debtShare > 0.8 ? 'loss' : debtShare > 0.5 ? 'warning' : null,
    title: 'Mortgages and loans against everything you own. The higher, the more a fall in prices hits your net worth.',
  }]) + '</div>' : '';
  document.getElementById('game-balance').innerHTML = bar +
    '<table class="table-gta w-100 game-balance"><tbody>' + rows + '</tbody></table>' + debt;
}

// The holdings (and open day trades) split by class, by holding or by the currency they are priced in, largest
// first. Cash is left out: the balance sheet shows its share of what you own. Nine rows at most: the smallest fold
// into one OTHER row.
function gameAllocationParts(state, lens) {
  const sumValue = (positions) => positions.reduce((total, position) => total + position.valueChf, 0);
  let parts;
  if (lens === 'currency') {
    // Real assets are in francs; metals, ETFs and crypto in dollars; a stock in its exchange's currency.
    const byCurrency = new Map();
    const add = (currency, valueChf) => byCurrency.set(currency, (byCurrency.get(currency) || 0) + valueChf);
    state.positions.forEach((position) => add(GameEngine.isTangible(position.class) ? 'CHF' : gameAssetCurrency(position), position.valueChf));
    state.dayTrades.forEach((trade) => add(gameAssetCurrency(trade), trade.amountChf));
    parts = Array.from(byCurrency, (entry) => ({ name: entry[0], valueChf: entry[1] }));
  } else {
    parts = lens === 'holding'
      ? state.positions.map((position) => ({ name: escapeHtml(position.name), valueChf: position.valueChf }))
      : gameHoldingGroups(state.positions).map((group) => ({ name: group.label, valueChf: sumValue(group.positions) }));
    parts.push({ name: 'DAY TRADES', valueChf: state.dayTrades.reduce((total, trade) => total + trade.amountChf, 0) });
  }
  parts = parts.filter((part) => part.valueChf > 0).sort((first, second) => second.valueChf - first.valueChf);
  if (parts.length > 9) {
    const rest = parts.slice(8);
    parts = parts.slice(0, 8).concat([{ name: 'OTHER (' + rest.length + ')', valueChf: rest.reduce((total, part) => total + part.valueChf, 0) }]);
  }
  return parts;
}

// The share of each part of the holdings; its value is in the holdings table, and here on hover.
function gameRenderAllocation(state, today) {
  const parts = gameAllocationParts(state, GamePage.allocationLens);
  const totalChf = parts.reduce((total, part) => total + part.valueChf, 0);
  const share = (valueChf) => (totalChf > 0 ? valueChf / totalChf : 0);
  document.getElementById('game-allocation-title').textContent = parts.length ? 'SHARE OF YOUR HOLDINGS · ' + gameMoney(totalChf, today) : '';
  document.getElementById('game-allocation').innerHTML = !parts.length ? '<div class="game-dim">NOTHING HELD YET.</div>' : gameMeterList(parts.map((part) => ({
    name: part.name, figure: gameShare(share(part.valueChf)), share: share(part.valueChf), title: gameMoney(part.valueChf, today),
  })));
}

function gameRenderHoldings(state, today) {
  const container = document.getElementById('game-holdings');
  const reinvesting = GameEngine.reinvestsOn(GamePage.game, today);
  const reinvestButton = document.getElementById('game-reinvest-btn');
  reinvestButton.textContent = 'DIVIDENDS: ' + (reinvesting ? 'REINVEST' : 'CASH');
  reinvestButton.setAttribute('aria-pressed', String(reinvesting));
  const inProfit = state.positions.filter((position) => position.valueChf > position.costChf).length;
  // The tax status sits with the holdings, as selling them is what moves it.
  const trader = state.trader;
  const traderText = { private: 'PRIVATE INVESTOR', review: 'UNDER REVIEW', risk: 'PRO TRADER RISK' }[trader.status];
  const traderTitle = 'Tax status this year: ' + trader.shortSales + ' sale(s) held under 6 months, trade volume ' +
    trader.volumeMultiple.toFixed(1) + 'x your wealth at the start of the year (limit 5x).';
  document.getElementById('game-holdings-note').innerHTML = (state.positions.length ? inProfit + ' OF ' + state.positions.length + ' IN PROFIT · ' : '') +
    '<span title="' + escapeHtml(traderTitle) + '">TAX STATUS <span class="game-trader-' + trader.status + '">' + traderText + '</span></span>';
  if (!state.positions.length) {
    container.innerHTML = '<div class="empty-state">NO HOLDINGS YET. BUY SOMETHING.</div>';
    return;
  }
  // Their share is in the allocation, their total in the balance sheet and their gain in INVESTMENTS.
  const sum = (positions, key) => positions.reduce((total, position) => total + position[key], 0);
  const changeCell = (changeChf, baseChf) => '<td class="text-end ' + gameSignClass(changeChf) + '">' + gameSignedMoney(changeChf, today) +
    '<br><small>' + gamePercent(baseChf ? changeChf / baseChf : 0) + '</small></td>';
  const profitCell = (valueChf, costChf) => changeCell(valueChf - costChf, costChf);
  // Since the close before the last market day, as the TODAY card counts it: a base before the first day has no
  // holdings, so all counts from its cost.
  const todayBase = gameTodayBase(state, today);
  const previousPositions = todayBase.baseDate >= GamePage.game.startDate
    ? GameEngine.replay(GamePage.game, GamePage.market, todayBase.baseDate).positions : [];
  const moves = GameOverview.holdingMoves(state.positions, previousPositions);
  const todayCell = (positions) => changeCell(
    positions.reduce((total, position) => total + moves.get(position.symbol).changeChf, 0),
    positions.reduce((total, position) => total + moves.get(position.symbol).baseChf, 0));
  // Under a holding with units bought less than six months ago: when they can be sold without a quick sale.
  const waitLine = (position) => {
    const holding = GameEngine.holdingWaits(position, today);
    if (!holding.waits.length) return '';
    const first = formatDate(holding.waits[0].date);
    const last = formatDate(holding.waits[holding.waits.length - 1].date);
    const text = holding.safeQuantity > 0
      ? gameHoldingQuantity(Object.assign({}, position, { quantity: holding.safeQuantity })) + ' SAFE TO SELL · ALL FROM ' + last
      : 'SAFE TO SELL FROM ' + first + (last !== first ? ' · ALL FROM ' + last : '');
    return '<span class="game-name game-warn" title="Sell before then and it is a sale held under 6 months: one is enough to put your tax status ' +
      'under review this year. Sales take the oldest units first.">' + text + '</span>';
  };

  const groups = gameHoldingGroups(state.positions);

  const row = (position) => {
    const symbol = escapeHtml(position.symbol);
    const unit = gameUnit(position);
    const perUnit = unit ? ' / ' + unit : '';
    // Whole units for cars, watches, art and houses: sell one at a time, never half a car.
    const partialSell = GameEngine.isTangible(position.class)
      ? '<button class="btn btn-gta btn-sm game-sell" data-symbol="' + symbol + '" data-quantity="1">SELL 1</button> '
      : '<button class="btn btn-gta btn-sm game-sell-order" data-symbol="' + symbol + '">ORDER</button> ' +
        '<button class="btn btn-gta btn-sm game-sell" data-symbol="' + symbol + '" data-fraction="0.5">SELL 50%</button> ';
    const mortgage = position.mortgageChf > 0 ? '<br><small class="game-neg">MORTGAGE -' + gameMoney(position.mortgageChf, today) + '</small>' : '';
    return '<tr><td><span class="game-symbol">' + escapeHtml(position.name) + '</span><span class="game-name">' + gameHoldingDetail(position) + '</span>' +
        waitLine(position) + '</td>' +
      '<td class="text-end">' + gameHoldingQuantity(position) + '</td>' +
      '<td class="text-end">' + gameMoney(position.unitValueChf, today) + perUnit +
        '<br><small class="game-dim">PAID ' + gameMoney(position.quantity ? position.costChf / position.quantity : 0, today) + perUnit + '</small></td>' +
      todayCell([position]) +
      '<td class="text-end">' + gameMoney(position.valueChf, today) + mortgage + '</td>' +
      profitCell(position.valueChf, position.costChf) +
      '<td class="text-end text-nowrap">' + partialSell +
      '<button class="btn btn-gta btn-sm btn-danger-del game-sell" data-symbol="' + symbol + '" data-fraction="1">SELL ALL</button></td></tr>';
  };
  const rows = groups.map((group) => {
    const valueChf = sum(group.positions, 'valueChf');
    return '<tr class="game-holdings-group"><td colspan="3">' + group.label + ' <span class="game-dim">· ' + group.positions.length + '</span></td>' +
      todayCell(group.positions) +
      '<td class="text-end">' + gameMoney(valueChf, today) + '</td>' +
      profitCell(valueChf, sum(group.positions, 'costChf')) + '<td></td></tr>' +
      group.positions.slice().sort((first, second) => second.valueChf - first.valueChf).map(row).join('');
  }).join('');
  container.innerHTML = '<table class="table-gta w-100"><thead><tr><th>ASSET</th><th class="text-end">QUANTITY</th><th class="text-end">PRICE</th>' +
    '<th class="text-end" title="Since the close before the last market day, as in the TODAY card: what you held then moved with its price, ' +
    'what you bought since counts from what it cost with its fees.' +
    (todayBase.marketDate === today ? '' : ' Today\'s close is not in yet: this is the move of ' + formatDate(todayBase.marketDate) + '.') + '">TODAY</th><th class="text-end">VALUE</th><th class="text-end">P&amp;L</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
  container.querySelectorAll('.game-sell').forEach((button) => {
    const order = button.dataset.quantity ? { quantity: Number(button.dataset.quantity) } : { fraction: Number(button.dataset.fraction) };
    button.onclick = () => gameTrade(GameEngine.sell(GamePage.game, GamePage.market, button.dataset.symbol, order, todayIsoDate(), new Date().toISOString()));
  });
  container.querySelectorAll('.game-sell-order').forEach((button) => {
    button.onclick = () => gameOpenSellOrder(button.dataset.symbol, null);
  });
}

// The short holdings under the holdings table: what each would gain or lose if bought back at the last close.
function gameRenderShorts(state, today) {
  const container = document.getElementById('game-shorts');
  if (!state.shorts.length) { container.innerHTML = ''; return; }
  container.innerHTML = '<table class="table-gta w-100 mt-3"><thead><tr><th>SHORTS · ' + state.shorts.length + '</th><th class="text-end">QUANTITY</th>' +
    '<th class="text-end">PRICE</th><th class="text-end">TO BUY BACK</th><th class="text-end">P&amp;L</th><th></th></tr></thead><tbody>' +
    state.shorts.map((short) => {
      const symbol = escapeHtml(short.symbol);
      const profitChf = short.soldChf - short.dutyChf - short.valueChf * (1 + GameEngine.stampDutyRate(short));
      const buybackPriceChf = short.heldChf / GameEngine.SHORT_MAINTENANCE / short.quantity;
      return '<tr><td><span class="game-symbol">' + escapeHtml(short.name) + '</span><span class="game-name">' + symbol + ' · <span class="game-neg">SHORT</span></span></td>' +
        '<td class="text-end">' + gameQuantityWithUnit(short, short.quantity) + '</td>' +
        '<td class="text-end">' + gameMoney(short.valueChf / short.quantity, today) + '<br><small class="game-dim">SOLD AT ' + gameMoney(short.priceChf, today) + '</small></td>' +
        '<td class="text-end">' + gameMoney(short.valueChf, today) + '<br><small class="game-dim">BANK BUYS BACK AT ' + gameMoney(buybackPriceChf, today) + '</small></td>' +
        '<td class="text-end ' + gameSignClass(profitChf) + '">' + gameSignedMoney(profitChf, today) + '<br><small>' + gamePercent(profitChf / short.soldChf) + '</small></td>' +
        '<td class="text-end text-nowrap"><button class="btn btn-gta btn-sm game-cover" data-symbol="' + symbol + '" data-fraction="0.5">BUY BACK 50%</button> ' +
        '<button class="btn btn-gta btn-sm btn-danger-del game-cover" data-symbol="' + symbol + '" data-fraction="1">BUY BACK ALL</button></td></tr>';
    }).join('') + '</tbody></table><p class="game-note">THE SALE AMOUNT AND HALF OF IT AGAIN ARE HELD AS COLLATERAL. A ' +
    gameRate(GameEngine.SHORT_BORROW_FEE_RATE) + ' BORROW FEE IS PAID EVERY MONTH, AND THE DIVIDENDS GO TO THE LENDER.</p>';
  container.querySelectorAll('.game-cover').forEach((button) => {
    button.onclick = () => gameTrade(GameEngine.coverShort(GamePage.game, GamePage.market, button.dataset.symbol, { fraction: Number(button.dataset.fraction) },
      todayIsoDate(), new Date().toISOString()));
  });
}

// A list of labeled bars: name, figure and a thin bar per row. Every value is printed, so the list is its own table view.
// A row's `share` (0..1) fills the bar from the left, in the accent or in its `tone` ('gain', 'loss' or 'warning').
function gameMeterList(rows) {
  return '<div class="game-meters">' + rows.map((row) => {
    const fill = '<div class="game-meter-fill' + (row.tone ? ' game-meter-tone-' + row.tone : '') + '" style="width:' + (Math.max(0, row.share) * 100).toFixed(2) + '%"></div>';
    return '<div class="game-meter"' + (row.title ? ' title="' + escapeHtml(row.title) + '"' : '') + '>' +
      '<div class="game-meter-text"><span class="game-meter-name">' + row.name + '</span><span class="game-meter-figure ' + (row.figureClass || '') + '">' + row.figure + '</span></div>' +
      '<div class="game-meter-track' + (row.tone ? ' game-meter-track-neutral' : '') + '">' + fill + '</div></div>';
  }).join('') + '</div>';
}

// The INVESTMENTS card: what the holdings made since the first buy (GameReturns), then how they did. Each half leads
// with its main figure, then lists the figures behind it, one to a row with what it means under its name.
function gameRenderInvestments(state, today) {
  const performance = GameReturns.performance(state.days);
  const container = document.getElementById('game-investments');
  const note = document.getElementById('game-investments-note');
  if (!performance) {
    note.textContent = '';
    container.innerHTML = '<div class="game-dim">NO HOLDINGS YET: THIS CARD STARTS WITH YOUR FIRST BUY.</div>';
    return;
  }
  note.textContent = 'YOUR HOLDINGS SINCE ' + formatDate(performance.since).toUpperCase() + ', AFTER FEES AND TAXES';
  const best = performance.bestDay;
  const worst = performance.worstDay;
  const versusSmi = performance.benchmarkReturn == null ? null : performance.timeWeightedReturn - performance.benchmarkReturn;
  const lead = (label, value, valueClass, title, leadNote) => '<div class="game-investment-lead" title="' + escapeHtml(title) + '">' +
    '<span class="game-stat-label">' + label + '</span><span class="game-investment-lead-value ' + valueClass + '">' + value + '</span>' +
    '<span class="game-stat-note">' + leadNote + '</span></div>';
  const row = (label, rowNote, value, valueClass, title) => '<tr title="' + escapeHtml(title) + '"><td>' + label +
    (rowNote ? '<span class="game-name">' + rowNote + '</span>' : '') + '</td><td class="text-end ' + (valueClass || '') + '">' + value + '</td></tr>';
  const table = (rows) => '<table class="table-gta w-100 game-investment-table"><tbody>' + rows.join('') + '</tbody></table>';
  const made = '<div class="game-returns-title">WHAT THEY MADE</div>' +
    lead('TOTAL GAIN', gameSignedMoney(performance.gainChf, today), gameSignClass(performance.gainChf),
      'What your holdings made: their value over what they cost, the gains of what you sold and the dividends after tax. Fees and taxes are taken off.',
      'UNREALIZED + REALIZED + DIVIDENDS') +
    table([
      row('UNREALIZED', performance.unrealizedReturn == null ? 'NOTHING HELD' : gamePercent(performance.unrealizedReturn) + ' ON COST',
        gameSignedMoney(performance.unrealizedChf, today), gameSignClass(performance.unrealizedChf), 'What you hold now against what it cost, fees included.'),
      row('REALIZED', 'WHAT YOU SOLD', gameSignedMoney(performance.realizedChf, today), gameSignClass(performance.realizedChf),
        'What you sold against what it cost, after stamp duty, dealer fees and property gains tax.'),
      row('DIVIDENDS', 'AFTER TAX', gameMoney(performance.incomeChf, today), '', 'Dividends of your holdings after income tax.'),
    ]);
  const did = '<div class="game-returns-title">HOW THEY DID</div>' +
    lead('RETURN', gamePercent(performance.timeWeightedReturn), gameSignClass(performance.timeWeightedReturn, 4),
      'Time-weighted on your holdings only: worked out day by day, so how much you buy or sell does not move it. Prices, wear, dividends, fees and taxes do. ' +
      'Against the SMI with its dividends from the close of your first buy.',
      versusSmi == null ? 'TIME-WEIGHTED' : 'SMI ' + gamePercent(performance.benchmarkReturn) + ' · <span class="' + gameSignClass(versusSmi, 4) + '">' +
        gamePercent(versusSmi) + ' PTS VS SMI</span>') +
    table([
      row('MAX DRAWDOWN', 'HIGH TO LATER LOW', gamePercent(performance.maxDrawdown), gameSignClass(performance.maxDrawdown, 4),
        'The biggest fall of your return from a high to a later low.'),
      row('VOLATILITY', performance.volatility == null ? 'AFTER TWO DAYS HELD' : 'A YEAR',
        performance.volatility == null ? '—' : (performance.volatility * 100).toFixed(1) + '%', '', 'How much the daily moves swing, scaled to a year. The higher, the bumpier.'),
      row('BEST DAY', best ? formatDate(best.date).toUpperCase() : 'NO DAY UP YET', best ? gamePercent(best.value) : '—', best ? 'game-pos' : '',
        'The biggest rise of your holdings in one day.'),
      row('WORST DAY', worst ? formatDate(worst.date).toUpperCase() : 'NO DAY DOWN YET', worst ? gamePercent(worst.value) : '—', worst ? 'game-neg' : '',
        'The biggest fall of your holdings in one day.'),
    ]);
  container.innerHTML = '<div class="row g-4"><div class="col-12 col-md-6">' + made + '</div><div class="col-12 col-md-6">' + did + '</div></div>';
}

// The Lombard loan card: what the holdings let you borrow and the interest on what is owed (the balance sheet shows the debt).
function gameRenderLoan(state, today) {
  const rate = GameEngine.LOMBARD_INTEREST_RATE;
  const ratios = GameEngine.LOMBARD_LOAN_TO_VALUE;
  document.getElementById('game-loan-note').textContent = gameRate(rate) + ' A YEAR';
  const availableChf = Math.max(0, state.lendingValueChf - state.loanChf);
  document.getElementById('game-loan').innerHTML = gamePreviewTable([
    ['LENDING VALUE', gameMoney(state.lendingValueChf, today)],
    ['YOU CAN BORROW', gameMoney(availableChf, today)],
    ['INTEREST A MONTH', gameMoney(state.loanChf * rate / 12, today)],
  ]) + '<div class="game-dim mt-1">THE BANK LENDS ' + gameRate(ratios.stock) + ' OF YOUR STOCKS, ' + gameRate(ratios.etf) + ' OF YOUR ETFS AND ' +
    gameRate(ratios.metal) + ' OF YOUR METALS. IF PRICES FALL AND YOU OWE MORE THAN THAT, YOUR CASH PAYS IT DOWN FIRST, THEN YOUR HOLDINGS ARE SOLD.</div>';
}

function gameRenderBudget(state, today) {
  const budget = state.budget;
  document.getElementById('game-budget-title').textContent = 'MONTHLY BUDGET · ' + GameEngine.LOCATIONS[GamePage.game.location].label;
  const line = (label, amountChf, note, extraClass) =>
    '<tr class="' + (extraClass || '') + '"><td>' + escapeHtml(label) + (note ? '<span class="game-name">' + escapeHtml(note) + '</span>' : '') + '</td>' +
    '<td class="text-end text-nowrap">' + gameMoney(amountChf, today) + '</td></tr>';
  const heading = (label) => '<tr class="game-budget-heading"><td colspan="2">' + label + '</td></tr>';
  const yearlySalary = '<tr class="game-budget-note"><td colspan="2">GROSS SALARY CHF ' +
    GameEngine.yearlySalary(GamePage.game.location, GamePage.game.difficulty).toLocaleString('en-GB') + ' A YEAR</td></tr>';
  const rows = [heading('INCOME'), yearlySalary]
    .concat(budget.income.map((item) => line(item.label, item.amountChf)))
    .concat([line('TAKE HOME', budget.netSalaryChf, '', 'game-budget-total'), heading('EXPENSES')])
    .concat(budget.expenses.map((item) => line(item.label, -item.amountChf, item.note)))
    .concat([line('TOTAL EXPENSES', -budget.expensesChf, '', 'game-budget-total')])
    .concat([line('SAVED PER MONTH', budget.savingsChf, '', 'game-budget-total ' + gameSignClass(budget.savingsChf))]);
  if (budget.amortizationChf > 0) rows.push(line('MORTGAGE PAYBACK', -budget.amortizationChf, 'PAYS DOWN THE DEBT, NOT AN EXPENSE'));
  document.getElementById('game-budget').innerHTML = '<table class="table-gta w-100 game-budget"><tbody>' + rows.join('') + '</tbody></table>' +
    '<p class="game-note">Paid on the last day of each month, pro rata for the days you own things. Rent stops while you own a home.</p>';
}

function gameRenderHistory(state) {
  const container = document.getElementById('game-history');
  const events = state.events.slice().reverse();
  if (!events.length) {
    container.innerHTML = '<div class="empty-state">NO TRADES YET.</div>';
    return;
  }
  const rows = events.map((event) => {
    if (event.type === 'tax') {
      return '<tr><td>' + formatDate(event.date) + '</td><td><span class="game-badge game-badge-tax">WEALTH TAX ' + event.year + '</span></td>' +
        '<td colspan="3">ON NET WORTH ' + gameMoney(event.wealthChf, event.date) + '</td><td class="text-end game-neg">-' + gameMoney(event.amountChf, event.date) + '</td></tr>';
    }
    if (event.type === 'dividend') {
      const cashChange = event.amountChf - event.taxChf;
      // A short pays the dividend to the lender of its units, without tax.
      return '<tr><td>' + formatDate(event.date) + '</td><td><span class="game-badge game-badge-dividend">DIVIDEND' + (event.short ? ' PAID' : '') + '</span></td>' +
        '<td><span class="game-symbol">' + escapeHtml(event.name) + '</span><span class="game-name">' + gameClassLabel(event) + '</span></td>' +
        '<td class="text-end">' + gameQuantityWithUnit(event, event.quantity) + ' × ' + gameMoney(event.perUnitChf, event.date) + '</td>' +
        '<td class="text-end">' + (event.short ? 'TO THE LENDER' : 'INCOME TAX ' + gameMoney(event.taxChf, event.date)) + '</td>' +
        '<td class="text-end ' + gameSignClass(cashChange) + '">' + gameSignedMoney(cashChange, event.date) + '</td></tr>';
    }
    if (event.type === 'expiry') {
      const option = event.option;
      const inTheMoney = option.kind === 'call' ? event.spotChf > option.strike : event.spotChf < option.strike;
      const result = !inTheMoney ? (option.written ? 'WORTHLESS, PREMIUM KEPT' : 'WORTHLESS') : option.written ? 'ASSIGNED AT THE STRIKE' : 'PAID OUT';
      return '<tr><td>' + formatDate(event.date) + '</td><td><span class="game-badge game-badge-month">OPTION ENDED</span></td>' +
        '<td><span class="game-symbol">' + escapeHtml(event.name) + ' ' + gameOptionContract(option, event.date) + '</span><span class="game-name">' +
          (option.written ? 'WRITTEN' : 'BOUGHT') + ' · CLOSE ' + gameMoney(event.spotChf, event.date) + '</span></td>' +
        '<td class="text-end">' + gameQuantity(event.quantity) + ' UNITS · ' + result + '</td>' +
        '<td class="text-end"><span class="' + gameSignClass(event.profitChf) + '">P&amp;L ' + gameSignedMoney(event.profitChf, event.date) + '</span></td>' +
        '<td class="text-end ' + gameSignClass(event.cashChf) + '">' + gameSignedMoney(event.cashChf, event.date) + '</td></tr>';
    }
    if (event.type === 'borrow' || event.type === 'repay') {
      const cashChange = event.type === 'borrow' ? event.amountChf : -event.amountChf;
      return '<tr><td>' + formatDate(event.date) + '</td><td><span class="game-badge game-badge-month">LOMBARD ' + event.type.toUpperCase() + '</span></td>' +
        '<td colspan="3">' + (event.type === 'borrow' ? 'BORROWED AGAINST YOUR HOLDINGS' : 'PAID BACK') + '</td>' +
        '<td class="text-end ' + gameSignClass(cashChange) + '">' + gameSignedMoney(cashChange, event.date) + '</td></tr>';
    }
    if (event.type === 'margin') {
      // The sales show their proceeds on their own rows; both those and the cash go to the bank here.
      return '<tr><td>' + formatDate(event.date) + '</td><td><span class="game-badge game-badge-tax">MARGIN CALL</span></td>' +
        '<td colspan="3">LOAN ABOVE THE LENDING VALUE: ' + gameMoney(event.fromCashChf, event.date) + ' PAID FROM CASH' +
        (event.fromSalesChf > 0 ? ', ' + gameMoney(event.fromSalesChf, event.date) + ' FROM SELLING HOLDINGS' : '') + '</td>' +
        '<td class="text-end game-neg">-' + gameMoney(event.fromCashChf + event.fromSalesChf, event.date) + '</td></tr>';
    }
    if (event.type === 'month') {
      const cashChange = event.salaryChf - event.expensesChf - event.amortizationChf - (event.lombardInterestChf || 0) - (event.borrowFeeChf || 0);
      const parts = ['SALARY ' + gameSignedMoney(event.salaryChf, event.date), 'EXPENSES -' + gameMoney(event.expensesChf, event.date)];
      if (event.amortizationChf > 0) parts.push('MORTGAGE PAYBACK -' + gameMoney(event.amortizationChf, event.date));
      if (event.lombardInterestChf > 0) parts.push('LOMBARD INTEREST -' + gameMoney(event.lombardInterestChf, event.date));
      if (event.borrowFeeChf > 0) parts.push('BORROW FEE ON SHORTS -' + gameMoney(event.borrowFeeChf, event.date));
      return '<tr><td>' + formatDate(event.date) + '</td><td><span class="game-badge game-badge-month">MONTH</span></td>' +
        '<td colspan="3">' + parts.join(' · ') + '</td><td class="text-end ' + gameSignClass(cashChange) + '">' + gameSignedMoney(cashChange, event.date) + '</td></tr>';
    }
    // A short sale holds its amount like a buy; a closed day trade carries its own cash change.
    const cashChange = event.cashChf != null ? event.cashChf
      : event.type === 'buy' || event.short ? -(event.amountChf - event.mortgageChf + event.stampDutyChf + event.purchaseCostsChf)
      : event.amountChf - event.stampDutyChf - event.dealerFeeChf - event.gainsTaxChf - event.mortgageRepaidChf;
    const fees = [];
    if (event.stampDutyChf) fees.push('DUTY ' + gameMoney(event.stampDutyChf, event.date));
    if (event.purchaseCostsChf) fees.push('TRANSFER TAX &amp; NOTARY ' + gameMoney(event.purchaseCostsChf, event.date));
    if (event.mortgageChf) fees.push('MORTGAGE ' + gameMoney(event.mortgageChf, event.date));
    if (event.dealerFeeChf) fees.push((GAME_SELLER_LABELS[event.class] || 'DEALER') + ' ' + gameMoney(event.dealerFeeChf, event.date));
    if (event.gainsTaxChf) fees.push('GAINS TAX ' + gameMoney(event.gainsTaxChf, event.date));
    if (event.profitChf != null) fees.push('<span class="' + gameSignClass(event.profitChf) + '">P&amp;L ' + gameSignedMoney(event.profitChf, event.date) + '</span>');
    if (event.mortgageRepaidChf) fees.push('MORTGAGE PAID BACK ' + gameMoney(event.mortgageRepaidChf, event.date));
    const orderType = { limit: 'LIMIT ', stop: 'STOP ', trail: 'TRAILING STOP ' }[event.orderType] || '';
    const action = event.option ? (event.optionAt ? 'CLOSE ' : event.option.written ? 'WRITE ' : 'BUY ') + event.option.kind.toUpperCase()
      : event.short ? (event.type === 'sell' ? 'SHORT' : 'BUY BACK') : event.type.toUpperCase();
    return '<tr><td>' + formatDate(event.date) + (event.at ? ' ' + gameClock(event.at) : '') + '</td><td><span class="game-badge game-badge-' + event.type + '">' +
      (event.intraday ? 'DAY ' : '') + (event.reinvested ? 'DIVIDEND ' : '') + (event.marginCall ? 'MARGIN CALL ' : '') + (event.assigned ? 'ASSIGNED ' : '') +
      orderType + action + '</span></td>' +
      '<td><span class="game-symbol">' + escapeHtml(event.name) + (event.option ? ' ' + gameOptionContract(event.option, event.date) : '') + '</span>' +
      '<span class="game-name">' + gameClassLabel(event) + (event.option ? ' · ENDS ' + formatDate(event.option.expiry) : '') + '</span></td>' +
      '<td class="text-end">' + gameQuantityWithUnit(event, event.quantity) + ' @ ' + gameMoney(event.priceChf, event.date) + '</td>' +
      '<td class="text-end">' + (fees.length ? fees.join('<br>') : '—') + '</td>' +
      '<td class="text-end ' + gameSignClass(cashChange) + '">' + gameSignedMoney(cashChange, event.date) + '</td></tr>';
  }).join('');
  container.innerHTML = '<table class="table-gta w-100"><thead><tr><th>DATE</th><th>TYPE</th><th>ASSET</th><th class="text-end">QUANTITY</th>' +
    '<th class="text-end">FEES</th><th class="text-end">CASH</th></tr></thead><tbody>' + rows + '</tbody></table>';
}

// The asset list of one buy category: today's price on every option, in option groups when the category has several.
function gameAssetOptions(category, today) {
  const groups = new Map();
  GamePage.assets.filter(category.matches).forEach((asset) => {
    const label = category.groupOf ? category.groupOf(asset) : '';
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push({ asset: asset, quote: GamePage.market.quote(asset.symbol, today) });
  });
  // Groups keep the catalog order (compact cars before supercars); only the items inside a group go cheapest first.
  const priceOf = (entry) => (entry.quote ? entry.quote.priceChf : 0);
  if (category.byPrice) groups.forEach((entries) => entries.sort((first, second) => priceOf(first) - priceOf(second)));
  const order = category.groupOrder || [];
  const rank = (label) => (order.includes(label) ? order.indexOf(label) : order.length);
  const labels = [...groups.keys()].sort((first, second) => rank(first) - rank(second));
  const option = (entry) => {
    const asset = entry.asset;
    const physical = GameTangibles.isTangible(asset.symbol) || GameTangibles.PRECIOUS_METALS[asset.symbol];
    const name = physical ? asset.name || asset.symbol : (asset.name || asset.symbol) + ' (' + asset.symbol + ')';
    const unit = gameUnit(asset);
    const price = entry.quote ? gameMoney(entry.quote.priceChf, today) + (unit ? ' / ' + unit : '') : 'NO PRICE';
    return '<option value="' + escapeHtml(asset.symbol) + '">' + escapeHtml(name + ' · ' + price) + '</option>';
  };
  if (labels.length === 1) return groups.get(labels[0]).map(option).join('');
  return labels.map((label) => '<optgroup label="' + escapeHtml(label) + '">' + groups.get(label).map(option).join('') + '</optgroup>').join('');
}

function gameSelectedAsset() {
  return GamePage.assets.find((item) => item.symbol === document.getElementById('game-asset').value);
}

// Cars, watches, art and houses come in whole units, so they are always bought by quantity.
function gameBuyMode(asset) {
  return asset && GameEngine.isTangible(asset.class) ? 'quantity' : GamePage.buyMode;
}

function gameOrder(asset) {
  const value = Number(document.getElementById('game-amount').value);
  if (gameBuyMode(asset) === 'amount') return { amountChf: value };
  const kilos = GameTangibles.PRECIOUS_METALS[asset.symbol] && document.getElementById('game-unit').value === 'kg';
  const order = { quantity: kilos ? value * 1000 : value };
  if (asset.class === 'house') order.downPayment = Number(document.getElementById('game-down').value) / 100;
  return order;
}

// What the selected asset is and what owning it costs, before any amount is typed, as [label, value, note] rows.
function gameAssetDetails(asset, state, priceChf, today) {
  const rows = [];
  const metal = GameTangibles.PRECIOUS_METALS[asset.symbol];
  if (metal) return [['MARKET', 'PHYSICAL ' + metal + ' AT THE REAL PRICE, PER GRAM'], ['TAX', 'NO STAMP DUTY, GAINS ARE TAX FREE']];
  if (!GameEngine.isTangible(asset.class)) {
    const dutyRate = GameEngine.stampDutyRate(asset);
    rows.push(['STAMP DUTY', dutyRate ? gameRate(dutyRate) + (asset.symbol.toUpperCase().endsWith('.SW') ? ' (SWISS)' : ' (FOREIGN)') + ' ON EVERY BUY AND SELL' : 'NONE']);
    rows.push(['GAINS', 'TAX FREE WHILE YOU STAY A PRIVATE INVESTOR']);
    return rows;
  }
  const item = GameTangibles.item(asset.symbol);
  rows.push(['MARKET', (item.trend >= 0 ? 'RISES' : 'FALLS') + ' ABOUT ' + gameRate(Math.abs(item.trend)) + ' A YEAR']);
  if (asset.class === 'car') {
    const carsAfter = gameCarUnits(state) + 1;
    if (!item.depreciation) rows.push(['YOURS', 'NO EXTRA VALUE LOSS, A CLASSIC FOLLOWS THE MARKET PRICE']);
    else {
      rows.push(['YOURS', 'LOSES ABOUT ' + gameRate(-item.depreciation) + ' A YEAR AS YOUR ONLY CAR',
        'HALF FROM AGE AND HALF FROM ' + GameEngine.CAR_KM_PER_YEAR.toLocaleString('en-GB') + ' KM A YEAR']);
      if (carsAfter > 1) {
        rows.push(['WITH ' + carsAfter + ' CARS', 'LOSES ABOUT ' + gameRate(-GameEngine.ownedYearlyChange(GamePage.market, asset.symbol, 'car', carsAfter)) + ' A YEAR',
          'EACH CAR DRIVES ' + Math.round(GameEngine.CAR_KM_PER_YEAR / carsAfter).toLocaleString('en-GB') + ' KM A YEAR']);
      }
    }
    const costs = GameEngine.carMonthlyCosts(GamePage.game.location, item, priceChf, carsAfter);
    rows.push(['RUNNING COSTS', gameMoney(costs.totalChf, today) + ' A MONTH', 'INSURANCE ' + gameMoney(costs.insuranceChf, today) + ', ROAD TAX ' +
      gameMoney(costs.roadTaxChf, today) + ', PARKING ' + gameMoney(costs.parkingChf, today) + ', FUEL &amp; SERVICE ' + gameMoney(costs.fuelAndServiceChf, today)]);
  } else if (asset.class === 'house') {
    const city = GameEngine.HOUSE_LOCATIONS[item.location];
    const costs = GameEngine.houseMonthlyCosts(item.location, priceChf);
    rows.push(['YOURS', 'FOLLOWS THE MARKET PRICE']);
    rows.push(['PURCHASE COSTS', gameRate(GameEngine.housePurchaseCostRate(item.location)) + ' OF THE PRICE', 'TRANSFER TAX ' + gameRate(city.transferTaxRate) +
      ' (' + city.label + '), NOTARY &amp; LAND REGISTRY ' + gameRate(city.notaryRate)]);
    rows.push(['RUNNING COSTS', gameMoney(costs.totalChf, today) + ' A MONTH', 'UPKEEP ' + gameMoney(costs.maintenanceChf, today) + ', ENERGY &amp; INSURANCE ' +
      gameMoney(costs.utilitiesChf, today) + ', PROPERTY TAX ' + gameMoney(costs.propertyTaxChf, today) + '. NO RENT WHILE YOU OWN A HOME']);
    rows.push(['MORTGAGE', gameRate(GameEngine.MORTGAGE_INTEREST_RATE) + ' A YEAR, AT LEAST 20% DOWN', 'THE PART ABOVE 2/3 OF THE PRICE IS PAID BACK EVERY MONTH OVER 15 YEARS. ' +
      'THE BANK CHECKS THAT 5% INTEREST, 1% UPKEEP AND THE PAYBACK STAY UNDER 1/3 OF YOUR GROSS SALARY']);
  } else {
    rows.push(['YOURS', item.depreciation ? 'LOSES ABOUT ' + gameRate(-item.depreciation) + ' A YEAR ON TOP OF THE MARKET PRICE' : 'FOLLOWS THE MARKET PRICE, NO EXTRA VALUE LOSS']);
  }
  rows.push(['WHEN YOU SELL', GAME_SELLER_LABELS[asset.class] + ' KEEPS ' + Math.round(GameEngine.dealerFeeRate(asset.class) * 100) + '%']);
  if (asset.class === 'house') rows.push(['GAINS TAX', 'ON THE PROFIT: HIGHER IF SOLD WITHIN 2 YEARS, LOWER AFTER 5']);
  return rows;
}

// The cost preview of the order being typed; returns whether it can be bought.
function gameRenderPreview(asset, today) {
  const container = document.getElementById('game-preview');
  const value = Number(document.getElementById('game-amount').value);
  if (!asset || !(value > 0)) {
    container.innerHTML = '<span class="game-dim">' + (gameBuyMode(asset) === 'quantity' ? 'ENTER A QUANTITY' : 'ENTER AN AMOUNT') + ' TO SEE THE COSTS</span>';
    return false;
  }
  const preview = GameEngine.previewBuy(GamePage.game, GamePage.market, asset, gameOrder(asset), today, new Date().toISOString());
  const errorLine = preview.error ? '<div class="game-neg game-preview-error">' + escapeHtml(preview.error) + '</div>' : '';
  if (!preview.trade) { container.innerHTML = errorLine; return false; }
  const trade = preview.trade;
  const unit = gameUnit(asset);
  const rows = [
    ['PRICE PER ' + (unit === 'G' ? 'GRAM' : unit || 'UNIT'), gameMoney(trade.priceChf, today)],
    ['QUANTITY', gameQuantityWithUnit(asset, trade.quantity)],
    ['SUBTOTAL', gameMoney(trade.amountChf, today)],
  ];
  if (trade.stampDutyChf) rows.push(['STAMP DUTY ' + gameRate(GameEngine.stampDutyRate(asset)), gameMoney(trade.stampDutyChf, today)]);
  if (trade.purchaseCostsChf) rows.push(['TRANSFER TAX &amp; NOTARY', gameMoney(trade.purchaseCostsChf, today)]);
  if (trade.mortgageChf) rows.push(['MORTGAGE ' + gameRate(trade.mortgageChf / trade.amountChf), '-' + gameMoney(trade.mortgageChf, today)]);
  rows.push(['<strong>CASH NEEDED</strong>', '<strong>' + gameMoney(preview.cashNeededChf, today) + '</strong>']);
  const cashAfter = preview.cashChf - preview.cashNeededChf;
  rows.push(['CASH LEFT', '<span class="' + (cashAfter < 0 ? 'game-neg' : '') + '">' + gameMoney(cashAfter, today) + '</span>']);
  if (trade.mortgageChf) {
    rows.push(['INTEREST A MONTH', gameMoney(trade.mortgageChf * GameEngine.MORTGAGE_INTEREST_RATE / 12, today)]);
    rows.push(['PAYBACK A MONTH', gameMoney(trade.amortizationChf, today)]);
  }
  if (preview.affordability) {
    rows.push(['BANK CHECK', '<span class="' + (preview.affordability.yearlyChf > preview.affordability.limitChf ? 'game-neg' : 'game-pos') + '">' +
      gameMoney(preview.affordability.yearlyChf, today) + ' / ' + gameMoney(preview.affordability.limitChf, today) + ' A YEAR</span>']);
  }
  const savingsBefore = preview.budgetBefore.savingsChf;
  const savingsAfter = preview.budgetAfter.savingsChf;
  if (Math.abs(savingsAfter - savingsBefore) > 0.005) {
    rows.push(['SAVED PER MONTH', gameMoney(savingsBefore, today) + ' &rarr; <span class="' + gameSignClass(savingsAfter) + '">' + gameMoney(savingsAfter, today) + '</span>']);
  }
  container.innerHTML = '<table class="w-100 game-preview-table"><tbody>' +
    rows.map((row) => '<tr><td>' + row[0] + '</td><td class="text-end">' + row[1] + '</td></tr>').join('') + '</tbody></table>' + errorLine;
  return !preview.error;
}

// The preview of a short sale being typed, at the last close; returns whether it can be made.
function gameRenderShortPreview(asset, today) {
  const container = document.getElementById('game-preview');
  const order = gameOrder(asset);
  const quote = GamePage.market.quote(asset.symbol, today);
  const byQuantity = order.quantity != null;
  if (!quote || !((byQuantity ? order.quantity : order.amountChf) > 0)) {
    container.innerHTML = '<span class="game-dim">' + (byQuantity ? 'ENTER A QUANTITY' : 'ENTER AN AMOUNT') + ' TO SEE THE COSTS</span>';
    return false;
  }
  const trade = GameEngine.openShort(GamePage.game, GamePage.market, asset, order, today, new Date().toISOString());
  const amountChf = byQuantity ? order.quantity * quote.priceChf : order.amountChf;
  const dutyRate = GameEngine.stampDutyRate(asset);
  const rows = [
    ['PRICE PER UNIT', gameMoney(quote.priceChf, today)],
    byQuantity ? ['AMOUNT SHORTED', gameMoney(amountChf, today)] : ['QUANTITY', gameQuantityWithUnit(asset, amountChf / quote.priceChf)],
  ];
  if (dutyRate) rows.push(['STAMP DUTY ' + gameRate(dutyRate), gameMoney(amountChf * dutyRate, today)]);
  rows.push(['COLLATERAL HELD', gameMoney(amountChf * GameEngine.SHORT_COLLATERAL, today)]);
  rows.push(['<strong>CASH NEEDED</strong>', '<strong>' + gameMoney(amountChf * (GameEngine.SHORT_COLLATERAL - 1 + dutyRate), today) + '</strong>']);
  rows.push(['BORROW FEE A MONTH', gameMoney(amountChf * GameEngine.SHORT_BORROW_FEE_RATE / 12, today)]);
  rows.push(['BOUGHT BACK BY THE BANK AT', gameMoney(quote.priceChf * GameEngine.SHORT_COLLATERAL / GameEngine.SHORT_MAINTENANCE, today)]);
  container.innerHTML = gamePreviewTable(rows) +
    '<div class="game-dim mt-1">SELLS UNITS YOU BORROW: YOU GAIN WHAT THE PRICE FALLS AND LOSE WHAT IT RISES. YOU PAY THE DIVIDENDS TO THE LENDER. ' +
    'THE SALE AMOUNT AND THE CASH ABOVE ARE HELD UNTIL YOU BUY BACK.</div>' +
    (trade.error ? '<div class="game-neg game-preview-error">' + escapeHtml(trade.error) + '</div>' : '');
  return !trade.error;
}

// The limit buy typed in the buy dialog, as GameEngine.placeOrder fields.
function gameLimitFields(asset) {
  return Object.assign({ side: 'buy', type: 'limit', priceChf: Number(document.getElementById('game-limit').value) }, gameOrder(asset));
}

// The preview of the limit buy being typed, at its limit price; returns whether it can be placed.
function gameRenderLimitPreview(asset, today) {
  const container = document.getElementById('game-preview');
  const fields = asset && gameLimitFields(asset);
  const byQuantity = !!fields && fields.quantity != null;
  if (!fields || !(fields.priceChf > 0) || !((byQuantity ? fields.quantity : fields.amountChf) > 0)) {
    container.innerHTML = '<span class="game-dim">ENTER A LIMIT PRICE AND ' + (gameBuyMode(asset) === 'quantity' ? 'A QUANTITY' : 'AN AMOUNT') + '</span>';
    return false;
  }
  const order = GameEngine.placeOrder(GamePage.game, GamePage.market, asset, fields, today, new Date().toISOString());
  const amountChf = byQuantity ? fields.quantity * fields.priceChf : fields.amountChf;
  const dutyChf = amountChf * GameEngine.stampDutyRate(asset);
  const rows = [byQuantity ? ['AMOUNT AT THE LIMIT', gameMoney(amountChf, today)] : ['QUANTITY AT THE LIMIT', gameQuantityWithUnit(asset, amountChf / fields.priceChf)]];
  if (dutyChf) rows.push(['STAMP DUTY ' + gameRate(GameEngine.stampDutyRate(asset)), gameMoney(dutyChf, today)]);
  rows.push(['<strong>CASH NEEDED AT THE LIMIT</strong>', '<strong>' + gameMoney(amountChf + dutyChf, today) + '</strong>']);
  container.innerHTML = gamePreviewTable(rows) +
    '<div class="game-dim mt-1">BUYS AT THE FIRST NEW CLOSE AT OR BELOW THE LIMIT, IF YOU HAVE THE CASH THEN. OPEN UNTIL IT FILLS OR YOU CANCEL IT.</div>' +
    (order.error ? '<div class="game-neg game-preview-error">' + escapeHtml(order.error) + '</div>' : '');
  return !order.error;
}

// Fills a category list from `categoryList` (one tab of GAME_BUY_CATEGORIES) and the asset list of the
// `chosenLabel` category, or the first one, keeping the picked asset.
function gameFillAssetLists(categorySelect, assetSelect, categoryList, chosenLabel, today) {
  const categories = categoryList.map((category) => Object.assign({ count: GamePage.assets.filter(category.matches).length }, category))
    .filter((category) => category.count > 0);
  const category = categories.find((item) => item.label === chosenLabel) || categories[0];
  // Rebuilt only when the list changes: prices move with the day and the display currency.
  const listKey = [categories.map((item) => item.label).join(','), category && category.label, GamePage.currency, today].join('|');
  if (assetSelect.dataset.key === listKey) return;
  assetSelect.dataset.key = listKey;
  categorySelect.innerHTML = categories.map((item) =>
    '<option value="' + escapeHtml(item.label) + '">' + escapeHtml(item.label) + ' (' + item.count + ')</option>').join('');
  if (category) categorySelect.value = category.label;
  const selected = assetSelect.value;
  assetSelect.innerHTML = category ? gameAssetOptions(category, today) : '';
  if ([...assetSelect.options].some((option) => option.value === selected)) assetSelect.value = selected;
}

function gameRenderBuyForm(state) {
  const today = todayIsoDate();
  if (!state) state = GameEngine.replay(GamePage.game, GamePage.market, today, new Date().toISOString());
  document.querySelectorAll('[data-buy-tab]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.buyTab === GamePage.buyTab)));
  gameFillAssetLists(document.getElementById('game-category'), document.getElementById('game-asset'),
    GAME_BUY_CATEGORIES[GamePage.buyTab], GamePage.buyCategory[GamePage.buyTab], today);

  const asset = gameSelectedAsset();
  const mode = gameBuyMode(asset);
  const wholeUnits = !!asset && GameEngine.isTangible(asset.class);
  const preciousMetal = !!asset && !!GameTangibles.PRECIOUS_METALS[asset.symbol];
  document.getElementById('game-mode-toggle').style.display = wholeUnits ? 'none' : '';
  document.querySelectorAll('[data-buy-mode]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.buyMode === mode)));
  document.getElementById('game-amount').step = wholeUnits ? '1' : 'any';
  document.getElementById('game-unit').style.display = preciousMetal && mode === 'quantity' ? '' : 'none';
  document.getElementById('game-down-wrap').style.display = asset && asset.class === 'house' ? '' : 'none';
  const unit = asset ? gameUnit(asset) : '';
  document.getElementById('game-amount-label').textContent = mode === 'amount' ? 'AMOUNT (CHF)'
    : preciousMetal ? 'QUANTITY' : 'QUANTITY (' + (unit || 'UNITS') + ')';
  // Only stocks and ETFs can be shorted, at the last close; cars, watches, art and houses are bought now only.
  const canShort = !!asset && (asset.class === 'stock' || asset.class === 'etf');
  const short = canShort && GamePage.buyDirection === 'short';
  const limit = !wholeUnits && !short && GamePage.buyKind === 'limit';
  document.getElementById('game-direction-toggle').style.display = canShort ? '' : 'none';
  document.querySelectorAll('[data-buy-direction]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.buyDirection === (short ? 'short' : 'long'))));
  document.getElementById('game-kind-toggle').style.display = wholeUnits || short ? 'none' : '';
  document.querySelectorAll('[data-buy-kind]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.buyKind === (limit ? 'limit' : 'now'))));
  document.getElementById('game-limit-wrap').style.display = limit ? '' : 'none';
  document.getElementById('game-limit-label').textContent = 'LIMIT PRICE (CHF' + (unit ? ' PER ' + (unit === 'G' ? 'GRAM' : unit) : '') + ')';
  document.getElementById('game-buy-btn').textContent = short ? 'SHORT' : limit ? 'PLACE LIMIT ORDER' : 'BUY';

  const quote = asset && GamePage.market.quote(asset.symbol, today);
  document.getElementById('game-quote').innerHTML = !quote ? 'NO PRICE'
    : 'PRICE ' + gameMoney(quote.priceChf, today) + (unit ? ' PER ' + (unit === 'G' ? 'GRAM' : unit) : '') +
      ' <span class="game-dim">(' + (wholeUnits ? 'TODAY' : 'CLOSE ' + formatDate(quote.date)) + ')</span>';
  document.getElementById('game-details').innerHTML = !asset || !quote ? '' : '<table class="w-100 game-details-table"><tbody>' +
    gameAssetDetails(asset, state, quote.priceChf, today).map((row) => '<tr><th>' + row[0] + '</th><td>' + row[1] +
      (row[2] ? '<span class="game-details-note">' + row[2] + '</span>' : '') + '</td></tr>').join('') + '</tbody></table>';
  document.getElementById('game-buy-btn').disabled = !(short ? gameRenderShortPreview(asset, today) : limit ? gameRenderLimitPreview(asset, today) : gameRenderPreview(asset, today));
}

function gameRender() {
  gameRenderHeader();
  if (!GamePage.game || GamePage.view === 'start') {
    gameShow('start');
    gameRenderStart();
    return;
  }
  gameShow('board');
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const state = GameEngine.replay(GamePage.game, GamePage.market, today, now);
  gameRenderStats(state, today);
  gameRenderOverview(state, today);
  gameRenderBuyForm(state);
  gameRenderDayTrading(state, today);
  gameRenderOptionsForm(state);
  gameRenderOptions(state, today);
  gameRenderHoldings(state, today);
  gameRenderShorts(state, today);
  gameRenderLoan(state, today);
  gameRenderBudget(state, today);
  gameRenderHistory(state);
  gameRenderOrders(today);
  gameSettleOrders();
}

async function gameTrade(trade) {
  if (trade.error) { gameToast(trade.error); return; }
  GamePage.game.trades.push(trade);
  try {
    await gameWriteCurrent();
  } catch (error) {
    // Keep the page in line with the file: a trade that is not saved did not happen.
    GamePage.game.trades.pop();
    gameToast('COULD NOT SAVE, TRADE CANCELLED: ' + (error.message || error));
    return;
  }
  if (trade.side === 'borrow' || trade.side === 'repay') gameToast((trade.side === 'borrow' ? 'BORROWED ' : 'PAID BACK ') + gameMoney(trade.amountChf));
  else {
    gameToast((trade.intraday ? 'DAY TRADE: ' : '') + gameTradeVerb(trade) + ' ' + (trade.option
      ? gameQuantity(trade.quantity) + ' ' + trade.option.kind.toUpperCase() + 'S ON ' + trade.name : gameQuantityWithUnit(trade, trade.quantity) + ' ' + trade.name));
  }
  if (!trade.intraday) bootstrap.Modal.getOrCreateInstance(document.getElementById('game-buy-modal')).hide();
  gameRender();
}

// 'BOUGHT' or 'SOLD'; for a short 'SHORTED' or 'BOUGHT BACK'; for an option also 'WROTE'.
function gameTradeVerb(trade) {
  if (trade.option) return trade.optionAt ? (trade.option.written ? 'BOUGHT BACK' : 'SOLD') : (trade.option.written ? 'WROTE' : 'BOUGHT');
  if (trade.short) return trade.side === 'sell' ? 'SHORTED' : 'BOUGHT BACK';
  return trade.side === 'buy' ? 'BOUGHT' : 'SOLD';
}

// ---------- Day trading ----------

// Local clock time of an ISO time: "14:05".
function gameClock(isoTime) {
  return new Date(isoTime).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

// "1D 7H", "3H 12M", "12M", "45S".
function gameDuration(milliseconds) {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  if (seconds < 60) return seconds + 'S';
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return Math.floor(hours / 24) + 'D ' + (hours % 24) + 'H';
  return minutes < 60 ? minutes + 'M' : hours + 'H ' + (minutes % 60) + 'M';
}

function gameDayMarket(asset) {
  return GameIntraday.marketOf(asset.class, wallStreetStockRegion(asset.symbol));
}

// The simulated trading day of an asset on a UTC date, from its last real close before that day; null when
// its market is closed that day or the close is too old.
function gameTradingDay(asset, date) {
  const key = asset.symbol + '|' + date;
  if (!GamePage.tradingDays.has(key)) {
    const dayBefore = GameEngine.addDays(date, -1);
    const anchor = GamePage.market.quote(asset.symbol, dayBefore);
    const fresh = anchor && GameEngine.daysBetween(anchor.date, date) <= GameEngine.MAX_QUOTE_AGE_DAYS;
    GamePage.tradingDays.set(key, fresh
      ? GameIntraday.tradingDay(asset.symbol, gameDayMarket(asset), date, anchor.priceChf, GamePage.market.closes(asset.symbol, dayBefore))
      : null);
  }
  return GamePage.tradingDays.get(key);
}

function gameDayAsset() {
  return GamePage.assets.find((item) => item.symbol === document.getElementById('game-day-asset').value);
}

// The panel's lists and open trades; the live parts are drawn by gameDayTick.
function gameRenderDayTrading(state, today) {
  GamePage.dayState = state;
  GamePage.dayDate = today;
  gameFillAssetLists(document.getElementById('game-day-category'), document.getElementById('game-day-asset'),
    GAME_BUY_CATEGORIES.market, GamePage.dayCategory, today);

  // Open day trades are reverted at the close, so the tab shows them while another tab is open.
  document.getElementById('game-tab-day-trading').textContent = 'DAY TRADING' + (state.dayTrades.length ? ' · ' + state.dayTrades.length + ' OPEN' : '');
  const container = document.getElementById('game-day-positions');
  const profitChf = state.dayTradeProfitChf;
  document.getElementById('game-day-summary').innerHTML = 'CLOSED DAY TRADES, ALL TIME <span class="' + gameSignClass(profitChf) + '">' +
    gameSignedMoney(profitChf, today) + '</span>';
  if (!state.dayTrades.length) {
    container.innerHTML = '<div class="game-dim">NO OPEN DAY TRADES. PICK AN ASSET WHOSE MARKET IS OPEN AND BUY OR SHORT IT ABOVE.</div>';
  } else {
    // Price, value, P&L and time left are filled in every second by gameDayTick.
    container.innerHTML = '<table class="table-gta w-100"><thead><tr><th>ASSET</th><th class="text-end">QUANTITY</th><th class="text-end">PRICE</th>' +
      '<th class="text-end">VALUE</th><th class="text-end">P&amp;L</th><th class="text-end">CLOSES IN</th><th></th></tr></thead><tbody>' +
      // One row per buy or short sale, so the same asset traded at different prices shows each; a close closes that one only.
      state.dayTrades.map((position) => {
        const symbol = escapeHtml(position.symbol);
        const at = escapeHtml(position.at);
        const unit = gameUnit(position);
        return '<tr data-day-row="' + symbol + '" data-day-lot="' + at + '"><td><button type="button" class="game-day-pick" data-symbol="' + symbol + '">' +
          '<span class="game-symbol">' + escapeHtml(position.name) + '</span><span class="game-name">' + symbol + ' · ' +
          (position.short ? '<span class="game-neg">SHORTED</span> ' : 'BOUGHT ') + gameClock(position.at) + '</span></button></td>' +
          '<td class="text-end">' + gameQuantityWithUnit(position, position.quantity) + '</td>' +
          '<td class="text-end"><span data-day-cell="price"></span><br><small class="game-dim">' + (position.short ? 'SOLD AT ' : 'PAID ') +
            gameMoney(position.priceChf, today) + (unit ? ' / ' + unit : '') + '</small></td>' +
          '<td class="text-end" data-day-cell="value"></td><td class="text-end" data-day-cell="profit"></td>' +
          '<td class="text-end"><span data-day-cell="closes"></span><br><small class="game-dim">AT ' + gameClock(position.closesAt) + '</small></td>' +
          '<td class="text-end text-nowrap"><button class="btn btn-gta btn-sm game-day-order" data-symbol="' + symbol + '" data-lot="' + at + '">ORDER</button> ' +
          '<button class="btn btn-gta btn-sm game-day-close" data-lot="' + at + '" data-fraction="0.5">CLOSE 50%</button> ' +
          '<button class="btn btn-gta btn-sm btn-danger-del game-day-close" data-lot="' + at + '" data-fraction="1">CLOSE ALL</button></td></tr>';
      }).join('') + '</tbody></table><p class="game-note">P&amp;L if you close now, after stamp duty. Still open when its market closes, a trade is reverted.</p>';
    container.querySelectorAll('.game-day-close').forEach((button) => {
      button.onclick = () => {
        const now = new Date().toISOString();
        const position = GamePage.dayState.dayTrades.find((item) => item.at === button.dataset.lot);
        const day = position && gameTradingDay(position, now.slice(0, 10));
        gameTrade(day ? GameEngine.closeDayTrade(GamePage.game, GamePage.market, position.symbol, { fraction: Number(button.dataset.fraction), lotAt: position.at },
          GameIntraday.priceAt(day, Date.parse(now)), now) : { error: 'MARKET CLOSED' });
      };
    });
    container.querySelectorAll('.game-day-pick').forEach((button) => {
      button.onclick = () => gameDaySelect(button.dataset.symbol);
    });
    container.querySelectorAll('.game-day-order').forEach((button) => {
      button.onclick = () => gameOpenSellOrder(button.dataset.symbol, button.dataset.lot);
    });
  }
  GamePage.dayChartKey = '';
  gameDayTick();
}

// Shows an asset in the panel's lists and chart, switching to its category.
function gameDaySelect(symbol) {
  const asset = GamePage.assets.find((item) => item.symbol === symbol);
  const category = asset && GAME_BUY_CATEGORIES.market.find((item) => item.matches(asset));
  if (!category) return;
  GamePage.dayCategory = category.label;
  const assetSelect = document.getElementById('game-day-asset');
  gameFillAssetLists(document.getElementById('game-day-category'), assetSelect, GAME_BUY_CATEGORIES.market, GamePage.dayCategory, todayIsoDate());
  assetSelect.value = symbol;
  gameDayTick();
  // The chart sits above the open trades.
  document.getElementById('game-day-quote').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// The selected asset's price line, from the open to now, in the display currency.
function gameRenderDayChart(day, nowMs, today) {
  const step = day && nowMs >= Date.parse(day.session.opensAt) ? GameIntraday.stepAt(day, nowMs) : -1;
  const key = [day ? day.symbol + '|' + day.session.date : '', step, GamePage.currency, GamePage.dayZoom].join('|');
  document.querySelectorAll('[data-day-zoom]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.dayZoom === GamePage.dayZoom)));
  if (key === GamePage.dayChartKey) return;
  GamePage.dayChartKey = key;
  if (GamePage.dayChart) GamePage.dayChart.destroy();
  GamePage.dayChart = null;
  document.getElementById('game-day-chart-empty').style.display = step < 0 ? '' : 'none';
  document.querySelector('.game-day-chart-wrap').style.display = step < 0 ? 'none' : '';
  document.querySelector('.game-day-zoom').style.display = step < 0 ? 'none' : '';
  if (step < 0) return;
  const scale = GamePage.currency === 'CHF' ? 1 : GamePage.market.rate('CHF', GamePage.currency, today) || 1;
  const opensMs = Date.parse(day.session.opensAt);
  const closesMs = Date.parse(day.session.closesAt);
  const stepMs = GameIntraday.STEP_SECONDS * 1000;
  // A zoom window ends a little after the current step, so little future time is shown; DAY shows the whole session.
  const windowMs = GAME_DAY_ZOOMS[GamePage.dayZoom];
  const nowStepMs = opensMs + step * stepMs;
  const maxMs = windowMs ? Math.min(closesMs, nowStepMs + windowMs * 0.05) : closesMs;
  const minMs = windowMs ? Math.max(opensMs, maxMs - windowMs) : opensMs;
  const firstStep = Math.ceil((minMs - opensMs) / stepMs);
  // A trade fills at the price of its 10 second step, so it is drawn at the start of that step, where the line has that price.
  const tradeStep = (event) => GameIntraday.stepAt(day, Date.parse(event.at));
  const tradeX = (event) => opensMs + tradeStep(event) * stepMs;
  // This asset's day trades today; reverted ones are gone from the events.
  const tradesShown = GamePage.dayState.events.filter((event) => event.intraday && event.symbol === day.symbol && event.date === day.session.date &&
    tradeX(event) >= minMs && tradeX(event) <= maxMs);
  // At most about 360 points, so a 24 hour crypto day stays light; the current price and every trade's step are always
  // points, so the trade dots sit on the line.
  const stride = Math.max(1, Math.ceil((step - firstStep) / 360));
  const indexes = new Set([step]);
  for (let index = firstStep; index <= step; index += stride) indexes.add(index);
  tradesShown.forEach((event) => indexes.add(tradeStep(event)));
  const points = [...indexes].sort((first, second) => first - second).map((index) => ({ x: opensMs + index * stepMs, y: day.prices[index] * scale }));
  const markers = (side) => tradesShown.filter((event) => event.type === side).map((event) => ({
    x: tradeX(event), y: event.priceChf * scale,
    text: gameTradeVerb(event) + ' ' + gameQuantityWithUnit(event, event.quantity) + ' @ ' + gameMoney(event.priceChf, today),
  }));
  const sideColors = { buy: '#00a5ff', sell: '#ffcc00' };
  // A small solid dot on the exact price, ringed in the background color so it stands out from the line.
  // Order -1 draws it over the price line, which Chart.js otherwise draws on top as the first dataset.
  const markerDataset = (label, data, color) => ({
    type: 'scatter', label: label, data: data, order: -1, pointStyle: 'circle', pointRadius: 5, pointHoverRadius: 7,
    backgroundColor: color, borderColor: '#0a0a0a', borderWidth: 2, pointHoverBackgroundColor: color, pointHoverBorderColor: '#0a0a0a',
  });
  // Each trade also gets a dashed line across the chart, behind the price, and a BUY tag at the top or a SELL tag at the bottom.
  const tradeLines = {
    id: 'gameDayTradeLines',
    beforeDatasetsDraw(chart) {
      const { ctx, chartArea } = chart;
      ctx.save();
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      tradesShown.forEach((event) => {
        const x = chart.scales.x.getPixelForValue(tradeX(event));
        ctx.strokeStyle = sideColors[event.type];
        ctx.beginPath();
        ctx.moveTo(x, chartArea.top);
        ctx.lineTo(x, chartArea.bottom);
        ctx.stroke();
      });
      ctx.restore();
    },
    afterDatasetsDraw(chart) {
      const { ctx, chartArea } = chart;
      ctx.save();
      ctx.font = 'bold 10px ' + Chart.defaults.font.family;
      ctx.textBaseline = 'middle';
      tradesShown.forEach((event) => {
        const text = event.type === 'buy' ? 'BUY' : 'SELL';
        const width = ctx.measureText(text).width + 8;
        const height = 14;
        const x = Math.min(chartArea.right - width, Math.max(chartArea.left, chart.scales.x.getPixelForValue(tradeX(event)) - width / 2));
        const y = event.type === 'buy' ? chartArea.top : chartArea.bottom - height;
        ctx.fillStyle = sideColors[event.type];
        ctx.fillRect(x, y, width, height);
        ctx.fillStyle = '#0a0a0a';
        ctx.fillText(text, x + 4, y + height / 2);
      });
      ctx.restore();
    },
  };
  const accent = readAccent();
  GamePage.dayChart = new Chart(document.getElementById('game-day-chart'), {
    type: 'line',
    data: {
      datasets: [
        { label: 'PRICE', data: points, borderColor: accent, backgroundColor: accent, pointRadius: 0, borderWidth: 2 },
        markerDataset('BUY', markers('buy'), sideColors.buy),
        markerDataset('SELL', markers('sell'), sideColors.sell),
      ],
    },
    plugins: [tradeLines],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'nearest', axis: 'x', intersect: false },
      scales: {
        x: {
          type: 'time', min: minMs, max: maxMs, time: { tooltipFormat: 'HH:mm:ss', displayFormats: { minute: 'HH:mm', hour: 'HH:mm' } },
          grid: { color: '#1f1f1f' }, ticks: { color: '#888', maxTicksLimit: 9 },
        },
        // Room above and below the price for the BUY and SELL tags.
        y: { grace: tradesShown.length ? '15%' : 0, grid: { color: '#1f1f1f' }, ticks: { color: '#888' } },
      },
      plugins: {
        // Only the trade markers get a legend entry, and only when there are some.
        legend: { display: tradesShown.length > 0, labels: { color: '#d0d0d0', usePointStyle: true, filter: (item, data) => item.datasetIndex > 0 && data.datasets[item.datasetIndex].data.length > 0 } },
        tooltip: { callbacks: { label: (item) => item.raw.text || (_WALL_STREET_CURRENCY_SYMBOL[GamePage.currency] || GamePage.currency) + ' ' + item.parsed.y.toLocaleString('en-GB', { maximumFractionDigits: 2 }) } },
      },
    },
  });
}

// Every second: the live price, market status, chart, order preview and the open trades' P&L. A new day, or an
// open trade's market closing, replays the game so reverted trades give their cash back.
function gameDayTick() {
  if (!GamePage.game || GamePage.view !== 'board' || !GamePage.dayState) return;
  const nowMs = Date.now();
  const today = new Date(nowMs).toISOString().slice(0, 10);
  if (today !== GamePage.dayDate || GamePage.dayState.dayTrades.some((position) => nowMs >= Date.parse(position.closesAt))) { gameRender(); return; }
  // The live price moves every step, so day orders are checked every second.
  if ((GamePage.game.orders || []).some((order) => order.intraday)) gameSettleOrders();

  const asset = gameDayAsset();
  const day = asset ? gameTradingDay(asset, today) : null;
  const open = !!day && GameIntraday.isOpen(day.session, nowMs);
  const quote = document.getElementById('game-day-quote');
  if (!asset) quote.innerHTML = 'PICK AN ASSET';
  else {
    const market = GameIntraday.MARKETS[gameDayMarket(asset)];
    const next = GameIntraday.currentOrNextSession(gameDayMarket(asset), nowMs);
    const status = open ? '<span class="game-pos">OPEN</span> · CLOSES IN ' + gameDuration(Date.parse(day.session.closesAt) - nowMs)
      : '<span class="game-neg">CLOSED</span>' + (next ? ' · OPENS ' + new Date(next.opensAt).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }).toUpperCase() +
        ', IN ' + gameDuration(Date.parse(next.opensAt) - nowMs) : '');
    const unit = gameUnit(asset);
    const priceLine = !day ? '<span class="game-dim">NO SIMULATED PRICE TODAY</span>' : (() => {
      const priceChf = GameIntraday.priceAt(day, nowMs);
      // The change over the chosen zoom, up to now or the close; DAY and windows reaching back past the open use the last close.
      const windowMs = GAME_DAY_ZOOMS[GamePage.dayZoom];
      const referenceChf = windowMs ? GameIntraday.priceAt(day, Math.min(nowMs, Date.parse(day.session.closesAt)) - windowMs) : day.anchorPriceChf;
      const change = priceChf / referenceChf - 1;
      return '<span class="game-day-price">' + gameMoney(priceChf, today) + (unit ? ' / ' + unit : '') + '</span> ' +
        '<span class="' + gameSignClass(change, 4) + '">' + gamePercent(change) + '</span> <span class="game-dim">' +
        (windowMs ? 'IN THE LAST ' + GamePage.dayZoom + ', FROM ' : 'SINCE THE LAST CLOSE, ') + gameMoney(referenceChf, today) +
        (nowMs >= Date.parse(day.session.closesAt) ? ' · FINAL PRICE TODAY' : '') + '</span>';
    })();
    quote.innerHTML = '<div>' + escapeHtml(market.label) + ' · ' + status + '</div><div>' + priceLine + '</div>';
  }
  gameRenderDayChart(day, nowMs, today);

  // Preview from the last replay's cash; the buy itself checks again.
  const byQuantity = GamePage.dayMode === 'quantity';
  const value = Number(document.getElementById('game-day-amount').value);
  document.querySelectorAll('[data-day-mode]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.dayMode === GamePage.dayMode)));
  document.querySelectorAll('[data-day-preset]').forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.dayPreset) === value)));
  const assetUnit = asset ? gameUnit(asset) : '';
  document.getElementById('game-day-amount-label').textContent = byQuantity ? 'QUANTITY' + (assetUnit ? ' (' + assetUnit + ')' : '') : 'AMOUNT (CHF)';
  // A limit order is previewed at its limit price: a buy below the live price, a short sale above it.
  const short = GamePage.dayDirection === 'short';
  const limit = GamePage.dayKind === 'limit';
  const limitChf = Number(document.getElementById('game-day-limit').value);
  const atLimit = limit ? ' AT THE LIMIT' : '';
  document.querySelectorAll('[data-day-direction]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.dayDirection === GamePage.dayDirection)));
  document.querySelectorAll('[data-day-kind]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.dayKind === GamePage.dayKind)));
  document.getElementById('game-day-limit-wrap').style.display = limit ? '' : 'none';
  document.getElementById('game-day-limit-label').textContent = 'LIMIT PRICE (CHF' + (assetUnit ? ' PER ' + assetUnit : '') + ')';
  document.getElementById('game-day-buy-btn').textContent = limit ? 'PLACE LIMIT ORDER' : short ? 'SHORT AT THE LIVE PRICE' : 'BUY AT THE LIVE PRICE';
  const preview = document.getElementById('game-day-preview');
  let canBuy = false;
  if (!open) preview.innerHTML = '<span class="game-dim">THE MARKET IS CLOSED</span>';
  else if (!(value > 0) || (limit && !(limitChf > 0))) {
    preview.innerHTML = '<span class="game-dim">' + (limit ? 'ENTER A LIMIT PRICE AND ' : 'ENTER ') + (byQuantity ? 'A QUANTITY' : 'AN AMOUNT') + ' TO SEE THE COSTS</span>';
  } else {
    const livePriceChf = GameIntraday.priceAt(day, nowMs);
    const priceChf = limit ? limitChf : livePriceChf;
    const amountChf = byQuantity ? value * priceChf : value;
    const dutyChf = amountChf * GameEngine.stampDutyRate(asset);
    const cashLeftChf = GamePage.dayState.cash - amountChf - dutyChf;
    const limitReached = limit && GameEngine.orderReached({ side: short ? 'sell' : 'buy', type: 'limit', priceChf: limitChf }, livePriceChf);
    const error = limitReached ? (short ? 'A LIMIT SHORT MUST BE ABOVE THE PRICE' : 'A LIMIT BUY MUST BE BELOW THE PRICE')
      : cashLeftChf < -0.005 ? 'NOT ENOUGH CASH' : '';
    canBuy = !error;
    const rows = [byQuantity ? ['AMOUNT' + atLimit, gameMoney(amountChf, today)] : ['QUANTITY' + atLimit, gameQuantityWithUnit(asset, amountChf / priceChf)]];
    if (dutyChf) rows.push(['STAMP DUTY ' + gameRate(GameEngine.stampDutyRate(asset)), gameMoney(dutyChf, today)]);
    rows.push(['<strong>' + (short ? 'CASH HELD' : 'CASH NEEDED') + atLimit + '</strong>', '<strong>' + gameMoney(amountChf + dutyChf, today) + '</strong>']);
    rows.push(['CASH LEFT', '<span class="' + (cashLeftChf < -0.005 ? 'game-neg' : '') + '">' + gameMoney(cashLeftChf, today) + '</span>']);
    const notes = [];
    if (short) notes.push('SELLS UNITS YOU DO NOT OWN: YOU GAIN WHAT THE PRICE FALLS BEFORE YOU BUY THEM BACK, AND LOSE WHAT IT RISES. THE CASH IS HELD UNTIL THEN.');
    if (limit) notes.push((short ? 'SHORTS AT THE FIRST LIVE PRICE AT OR ABOVE' : 'BUYS AT THE FIRST LIVE PRICE AT OR BELOW') + ' THE LIMIT, IF YOU HAVE THE CASH THEN. ENDS AT THE CLOSE.');
    preview.innerHTML = gamePreviewTable(rows) + notes.map((note) => '<div class="game-dim mt-1">' + note + '</div>').join('') +
      (error ? '<div class="game-neg game-preview-error">' + error + '</div>' : '');
  }
  document.getElementById('game-day-buy-btn').disabled = !canBuy;

  // The open trade whose chart is shown is highlighted.
  document.querySelectorAll('[data-day-row]').forEach((row) => row.classList.toggle('game-day-selected', !!asset && row.dataset.dayRow === asset.symbol));
  GamePage.dayState.dayTrades.forEach((position) => {
    const positionDay = gameTradingDay(position, today);
    const row = document.querySelector('[data-day-lot="' + CSS.escape(position.at) + '"]');
    if (!positionDay || !row) return;
    const priceChf = GameIntraday.priceAt(positionDay, nowMs);
    const valueChf = position.quantity * priceChf;
    // A short gains what it got (its amount less the duty paid) minus the buyback with its duty.
    const dutyRate = GameEngine.stampDutyRate(position);
    const profitChf = position.short ? 2 * position.amountChf - position.costChf - valueChf * (1 + dutyRate) : valueChf * (1 - dutyRate) - position.costChf;
    const positionUnit = gameUnit(position);
    row.querySelector('[data-day-cell="price"]').textContent = gameMoney(priceChf, today) + (positionUnit ? ' / ' + positionUnit : '');
    row.querySelector('[data-day-cell="value"]').textContent = gameMoney(valueChf, today);
    row.querySelector('[data-day-cell="closes"]').textContent = gameDuration(Date.parse(position.closesAt) - nowMs);
    const profitCell = row.querySelector('[data-day-cell="profit"]');
    profitCell.className = 'text-end ' + gameSignClass(profitChf);
    profitCell.innerHTML = gameSignedMoney(profitChf, today) + '<br><small>' + gamePercent(profitChf / position.costChf) + '</small>';
  });
}

// ---------- Options ----------

function gameOptionAsset() {
  return GamePage.assets.find((item) => item.symbol === document.getElementById('game-option-asset').value);
}

// 'CALL 65.00' with the strike in the display currency.
function gameOptionContract(option, date) {
  return option.kind.toUpperCase() + ' ' + gameMoney(option.strike, date);
}

// The option the form describes, as GameEngine.openOption's order.
function gameOptionOrder() {
  const strategy = GAME_OPTION_STRATEGIES[GamePage.optionStrategy];
  return {
    kind: strategy.kind, written: strategy.written, expiry: document.getElementById('game-option-expiry').value,
    strike: Number(document.getElementById('game-option-strike').value), quantity: Number(document.getElementById('game-option-quantity').value),
  };
}

// The new option form: the chosen stock's expiries and strikes, and what the option costs or brings in.
function gameRenderOptionsForm(state) {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  if (!state) state = GameEngine.replay(GamePage.game, GamePage.market, today, now);
  const strategy = GAME_OPTION_STRATEGIES[GamePage.optionStrategy];
  document.querySelectorAll('[data-option-strategy]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.optionStrategy === GamePage.optionStrategy)));
  document.getElementById('game-option-strategy-note').textContent = strategy.note;
  gameFillAssetLists(document.getElementById('game-option-category'), document.getElementById('game-option-asset'), GAME_OPTION_CATEGORIES, GamePage.optionCategory, today);
  const asset = gameOptionAsset();
  const chain = asset ? GameEngine.optionChain(GamePage.market, asset, today) : { error: 'PICK A STOCK' };
  const quote = document.getElementById('game-option-quote');
  const preview = document.getElementById('game-option-preview');
  const button = document.getElementById('game-option-btn');
  button.textContent = (strategy.written ? 'SELL THE ' : 'BUY THE ') + strategy.kind.toUpperCase();
  button.disabled = true;
  if (chain.error) { quote.textContent = chain.error; preview.innerHTML = ''; return; }

  // The lists are rebuilt for another stock, day or strategy; a strategy picks its usual strike: at the price, above it
  // for a covered call, below it for a protective or cash-secured put.
  const expirySelect = document.getElementById('game-option-expiry');
  const strikeSelect = document.getElementById('game-option-strike');
  const listKey = [asset.symbol, today, GamePage.optionStrategy, GamePage.currency].join('|');
  if (strikeSelect.dataset.key !== listKey) {
    strikeSelect.dataset.key = listKey;
    const expiry = expirySelect.value;
    expirySelect.innerHTML = chain.expiries.map((item) => '<option value="' + item + '">' + formatDate(item) + '</option>').join('');
    if (chain.expiries.includes(expiry)) expirySelect.value = expiry;
    strikeSelect.innerHTML = chain.strikes.map((item) => '<option value="' + item + '">' + gameMoney(item, today) + '</option>').join('');
    const nearest = chain.strikes.reduce((best, item) => (Math.abs(item - chain.priceChf) < Math.abs(best - chain.priceChf) ? item : best));
    const above = chain.strikes.find((item) => item > chain.priceChf);
    const below = chain.strikes.filter((item) => item < chain.priceChf).pop();
    strikeSelect.value = String(strategy.written && strategy.kind === 'call' ? above || nearest : strategy.kind === 'put' && strategy.written || strategy.protective ? below || nearest : nearest);
  }
  const position = state.positions.find((item) => item.symbol === asset.symbol);
  quote.innerHTML = 'LAST CLOSE ' + gameMoney(chain.priceChf, today) + ' · VOLATILITY ' + gameRate(Number(chain.volatility.toFixed(3))) + ' A YEAR' +
    (position ? '<br><span class="game-dim">YOU HOLD ' + gameQuantity(position.quantity) + ' UNITS</span>' : '');

  const order = gameOptionOrder();
  if (!(order.quantity > 0)) {
    preview.innerHTML = '<span class="game-dim">ENTER THE UNITS' + (strategy.protective || strategy.written && strategy.kind === 'call' ? ', UP TO THE UNITS YOU HOLD' : '') + '</span>';
    return;
  }
  const trade = GameEngine.openOption(GamePage.game, GamePage.market, asset, order, today, now);
  const premiumChf = GameEngine.optionPrice(order.kind, chain.priceChf, order.strike, GameEngine.daysBetween(today, order.expiry) / 365, chain.volatility);
  const totalChf = premiumChf * order.quantity;
  const breakEvenChf = order.kind === 'call' ? order.strike + premiumChf : order.strike - premiumChf;
  const rows = [
    ['PREMIUM PER UNIT', gameMoney(premiumChf, today)],
    ['<strong>' + (order.written ? 'YOU GET' : 'YOU PAY') + '</strong>', '<strong>' + gameMoney(totalChf, today) + '</strong>'],
    ['BREAK-EVEN AT', gameMoney(breakEvenChf, today)],
    ['DAYS LEFT', String(GameEngine.daysBetween(today, order.expiry))],
  ];
  if (order.written && order.kind === 'put') rows.push(['CASH HELD UNTIL IT ENDS', gameMoney(order.strike * order.quantity, today)]);
  if (order.written && order.kind === 'call') rows.push(['UNITS LOCKED UNTIL IT ENDS', gameQuantity(order.quantity)]);
  if (strategy.protective && !position) rows.push(['<span class="game-neg">YOU HOLD NONE</span>', 'A PLAIN PUT THEN']);
  preview.innerHTML = gamePreviewTable(rows) + '<div class="game-dim mt-1">IT ENDS AT THE CLOSE OF ' + formatDate(order.expiry) +
    (order.written ? '. IN THE MONEY THEN, THE UNITS CHANGE HANDS AT THE STRIKE.' : ', PAYING WHAT IT IS IN THE MONEY IN CASH.') + '</div>' +
    (trade.error ? '<div class="game-neg game-preview-error">' + escapeHtml(trade.error) + '</div>' : '');
  button.disabled = !!trade.error;
}

// The open options with their value at the last close; each can be closed early at that price.
function gameRenderOptions(state, today) {
  const container = document.getElementById('game-options');
  if (!state.options.length) {
    container.innerHTML = '<div class="game-dim">NO OPEN OPTIONS. PICK A STRATEGY AND A STOCK ON THE LEFT.</div>';
    return;
  }
  container.innerHTML = '<table class="table-gta w-100"><thead><tr><th>OPTION</th><th class="text-end">UNITS</th><th class="text-end">PRICE</th>' +
    '<th class="text-end">P&amp;L</th><th class="text-end">ENDS</th><th></th></tr></thead><tbody>' +
    state.options.map((option) => {
      const at = escapeHtml(option.at);
      const profitChf = (option.written ? option.premiumChf - option.priceChf : option.priceChf - option.premiumChf) * option.quantity;
      const held = option.written ? (option.kind === 'put' ? 'CASH HELD ' + gameMoney(option.heldChf, today) : 'COVERED BY YOUR UNITS') : 'BOUGHT';
      return '<tr><td><span class="game-symbol">' + escapeHtml(option.name) + ' ' + gameOptionContract(option, today) + '</span>' +
        '<span class="game-name">' + escapeHtml(option.symbol) + ' · ' + (option.written ? '<span class="game-neg">WRITTEN</span> · ' + held : held) + '</span></td>' +
        '<td class="text-end">' + gameQuantity(option.quantity) + '</td>' +
        '<td class="text-end">' + gameMoney(option.priceChf, today) + '<br><small class="game-dim">' + (option.written ? 'GOT ' : 'PAID ') + gameMoney(option.premiumChf, today) + '</small></td>' +
        '<td class="text-end ' + gameSignClass(profitChf) + '">' + gameSignedMoney(profitChf, today) + '</td>' +
        '<td class="text-end">' + formatDate(option.expiry) + '<br><small class="game-dim">' + Math.max(0, GameEngine.daysBetween(today, option.expiry)) + ' DAYS</small></td>' +
        '<td class="text-end text-nowrap"><button class="btn btn-gta btn-sm game-option-close" data-option="' + at + '" data-fraction="0.5">CLOSE 50%</button> ' +
        '<button class="btn btn-gta btn-sm btn-danger-del game-option-close" data-option="' + at + '" data-fraction="1">CLOSE ALL</button></td></tr>';
    }).join('') + '</tbody></table><p class="game-note">P&amp;L AT THE LAST CLOSE. CLOSING SELLS A BOUGHT OPTION BACK, OR BUYS A WRITTEN ONE BACK, AT THAT PRICE.</p>';
  container.querySelectorAll('.game-option-close').forEach((button) => {
    button.onclick = () => gameTrade(GameEngine.closeOption(GamePage.game, GamePage.market, button.dataset.option, { fraction: Number(button.dataset.fraction) },
      todayIsoDate(), new Date().toISOString()));
  });
}

// ---------- Orders ----------

// 'LIMIT BUY', 'LIMIT SELL', 'LIMIT SHORT', 'STOP-LOSS' or 'TRAILING STOP'.
function gameOrderLabel(order) {
  if (order.type === 'stop') return 'STOP-LOSS';
  return order.type === 'trail' ? 'TRAILING STOP' : 'LIMIT ' + (order.short ? 'SHORT' : order.side.toUpperCase());
}

// An order's level now: its price, or for a trailing stop how far it has followed the price since it was placed.
function gameOrderLevel(order, nowMs) {
  if (order.type !== 'trail') return order.priceChf;
  const trigger = GameEngine.orderTrigger(order);
  if (!order.intraday) GameEngine.newCloses(GamePage.market, order, new Date(nowMs).toISOString().slice(0, 10)).forEach((close) => trigger(close.priceChf));
  const day = order.intraday && gameTradingDay(order, order.date);
  if (day) day.prices.slice(GameIntraday.stepAt(day, Date.parse(order.at)) + 1, GameIntraday.stepAt(day, nowMs) + 1).forEach(trigger);
  return trigger.level();
}

// When an order fills (GameEngine.orderReached): 'AT OR BELOW' or 'AT OR ABOVE' its price.
function gameOrderCondition(order) {
  return (order.type === 'limit') === (order.side === 'buy') ? 'AT OR BELOW' : 'AT OR ABOVE';
}

// A cost preview of [label, value] rows.
function gamePreviewTable(rows) {
  return '<table class="w-100 game-preview-table"><tbody>' +
    rows.map((row) => '<tr><td>' + row[0] + '</td><td class="text-end">' + row[1] + '</td></tr>').join('') + '</tbody></table>';
}

// Writes the game; if that fails, the lists in `before` ({ orders, trades }) are put back, so the page matches the file.
async function gameSaveOrUndo(before, failText) {
  try {
    await gameWriteCurrent();
    return true;
  } catch (error) {
    Object.assign(GamePage.game, before);
    gameToast(failText + ': ' + (error.message || error));
    return false;
  }
}

// Keeps an order from GameEngine.placeOrder or placeDayOrder in the save; returns whether it was placed.
async function gamePlaceOrder(order) {
  if (order.error) { gameToast(order.error); return false; }
  const before = { orders: GamePage.game.orders || [] };
  GamePage.game.orders = before.orders.concat(order);
  if (!(await gameSaveOrUndo(before, 'COULD NOT SAVE, ORDER NOT PLACED'))) return false;
  gameToast(gameOrderLabel(order) + ' PLACED: ' + order.name + ' ' + gameOrderCondition(order) + ' ' + gameMoney(order.priceChf));
  gameRender();
  return true;
}

async function gameCancelOrder(at) {
  const before = { orders: GamePage.game.orders };
  GamePage.game.orders = before.orders.filter((order) => order.at !== at);
  if (!(await gameSaveOrUndo(before, 'COULD NOT SAVE, ORDER STILL OPEN'))) return;
  gameToast('ORDER CANCELLED');
  gameRender();
}

// Open orders whose price was reached become their trades, earliest first, at the price that reached it. Orders that
// cannot trade any more are dropped: one whose holding or day trade is gone (quietly), a day order after its close,
// or a fill the rules refuse, such as a buy without the cash. Reads the last render's replay (GamePage.dayState).
async function gameSettleOrders() {
  const game = GamePage.game;
  const state = GamePage.dayState;
  if (!game || !state || !(game.orders || []).length || GamePage.settlingOrders) return;
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const kept = [];
  const fills = [];
  const messages = [];
  game.orders.forEach((order) => {
    if (!order.intraday) {
      // Only a close that comes in late could fill a sell after its holding was sold by hand, so that one is dropped first.
      if (order.side === 'sell' && !state.positions.some((position) => position.symbol === order.symbol)) return;
      const fill = GameEngine.orderFill(GamePage.market, order, now.slice(0, 10));
      if (fill) fills.push({ order: order, time: fill.date });
      else kept.push(order);
      return;
    }
    // An order closing a day trade (lotAt) is checked even when that trade is gone: the page may have been closed
    // when the price was reached.
    const day = gameTradingDay(order, order.date);
    const fill = day && GameIntraday.firstStepReaching(day, Date.parse(order.at), Math.min(nowMs, Date.parse(order.closesAt) - 1), GameEngine.orderTrigger(order));
    if (fill) fills.push({ order: order, time: fill.at, priceChf: fill.priceChf, session: day.session });
    else if (order.lotAt && !state.dayTrades.some((lot) => lot.at === order.lotAt)) return;
    else if (nowMs < Date.parse(order.closesAt)) kept.push(order);
    else messages.push(gameOrderLabel(order) + ' ' + order.name + ' ENDED AT THE CLOSE');
  });
  if (kept.length === game.orders.length) return;

  const before = { orders: game.orders, trades: game.trades.slice() };
  game.orders = kept;
  fills.sort((first, second) => (first.time < second.time ? -1 : first.time > second.time ? 1 : 0)).forEach((fill, index) => {
    const order = fill.order;
    // The order is its own asset and order for the trade. Day orders reached at the same step get their own
    // millisecond, so each day trade keeps its own time.
    const at = fill.session && new Date(Date.parse(fill.time) + index).toISOString();
    const market = GamePage.market;
    let trade;
    if (!fill.session) trade = order.side === 'buy' ? GameEngine.buy(game, market, order, order, fill.time, now) : GameEngine.sell(game, market, order.symbol, order, fill.time, now);
    else if (order.lotAt) trade = GameEngine.closeDayTrade(game, market, order.symbol, order, fill.priceChf, at);
    else trade = GameEngine.openDayTrade(game, market, order, order, fill.priceChf, fill.session, at);
    if (trade.error) { messages.push(gameOrderLabel(order) + ' ' + order.name + ' DROPPED: ' + trade.error); return; }
    trade.orderType = order.type;
    game.trades.push(trade);
    messages.push(gameOrderLabel(order) + ': ' + gameTradeVerb(trade) + ' ' + gameQuantityWithUnit(trade, trade.quantity) + ' ' + trade.name);
  });
  GamePage.settlingOrders = true;
  const saved = await gameSaveOrUndo(before, 'COULD NOT SAVE THE FILLED ORDERS');
  GamePage.settlingOrders = false;
  if (!saved) return;
  if (messages.length) gameToast(messages.join(' · '));
  gameRender();
}

// The open orders: regular ones on the portfolio tab, day orders on the day trading tab, each with a cancel button.
function gameRenderOrders(today) {
  const orders = GamePage.game.orders || [];
  [
    ['game-orders', false, 'NO OPEN ORDERS. PICK LIMIT ORDER IN THE BUY DIALOG, OR ORDER ON A HOLDING FOR A STOP-LOSS OR LIMIT SELL.'],
    ['game-day-orders', true, 'NO OPEN DAY ORDERS. PICK LIMIT ORDER ABOVE, OR ORDER ON AN OPEN DAY TRADE FOR A STOP-LOSS OR TAKE PROFIT.'],
  ].forEach(([containerId, intraday, emptyText]) => {
    const container = document.getElementById(containerId);
    const list = orders.filter((order) => !!order.intraday === intraday);
    if (!list.length) { container.innerHTML = '<div class="game-dim">' + emptyText + '</div>'; return; }
    container.innerHTML = '<table class="table-gta w-100"><thead><tr><th>PLACED</th><th>ORDER</th><th>ASSET</th><th class="text-end">PRICE</th>' +
      '<th class="text-end">SIZE</th><th></th></tr></thead><tbody>' + list.map((order) => {
        const unit = gameUnit(order);
        const size = order.fraction != null
          ? (order.fraction >= 1 ? 'ALL' : Math.round(order.fraction * 100) + '%') + (order.lotAt ? ' OF THE ' + gameClock(order.lotAt) + (order.side === 'buy' ? ' SHORT' : ' BUY') : '')
          : order.quantity != null ? gameQuantityWithUnit(order, order.quantity) : gameMoney(order.amountChf, today);
        return '<tr><td>' + (intraday ? gameClock(order.at) + '<br><small class="game-dim">ENDS ' + gameClock(order.closesAt) + '</small>' : formatDate(order.date)) + '</td>' +
          '<td><span class="game-badge game-badge-' + order.side + '">' + gameOrderLabel(order) + '</span></td>' +
          '<td><span class="game-symbol">' + escapeHtml(order.name) + '</span><span class="game-name">' + escapeHtml(order.symbol) + '</span></td>' +
          '<td class="text-end">' + (order.type === 'trail' ? 'TRAILS ' + gameRate(order.trailPercent) + ' · ' : '') + gameOrderCondition(order) + ' ' +
            gameMoney(gameOrderLevel(order, Date.now()), today) + (unit ? ' / ' + unit : '') + '</td>' +
          '<td class="text-end">' + size + '</td>' +
          '<td class="text-end"><button class="btn btn-gta btn-sm btn-danger-del game-order-cancel" data-order="' + escapeHtml(order.at) + '">CANCEL</button></td></tr>';
      }).join('') + '</tbody></table>';
    container.querySelectorAll('.game-order-cancel').forEach((button) => {
      button.onclick = () => gameCancelOrder(button.dataset.order);
    });
  });
}

// The holding, or the open day trade (GamePage.sellOrder.lotAt), the sell order dialog is for; undefined once it is gone.
function gameSellOrderTarget() {
  const choice = GamePage.sellOrder;
  return choice.lotAt ? GamePage.dayState.dayTrades.find((lot) => lot.at === choice.lotAt)
    : GamePage.dayState.positions.find((position) => position.symbol === choice.symbol);
}

// The dialog's order: a sale, or for a short day trade a buyback.
function gameSellOrderFields() {
  const choice = GamePage.sellOrder;
  // The one number is the price, or for a trailing stop the trail in percent.
  const value = Number(document.getElementById('game-order-price').value);
  const fields = { side: choice.short ? 'buy' : 'sell', type: choice.type, fraction: choice.fraction };
  if (choice.type === 'trail') fields.trailPercent = value / 100;
  else fields.priceChf = value;
  if (choice.lotAt) fields.lotAt = choice.lotAt;
  return fields;
}

// The dialog's order from the rules, against the last close or, for a day trade, the live price: the order, or { error }.
function gameSellOrderResult(target, nowMs) {
  const now = new Date(nowMs).toISOString();
  if (!GamePage.sellOrder.lotAt) return GameEngine.placeOrder(GamePage.game, GamePage.market, target, gameSellOrderFields(), now.slice(0, 10), now);
  const day = gameTradingDay(target, now.slice(0, 10));
  return day ? GameEngine.placeDayOrder(GamePage.game, GamePage.market, target, gameSellOrderFields(), GameIntraday.priceAt(day, nowMs), day.session, now)
    : { error: 'MARKET CLOSED' };
}

function gameOpenSellOrder(symbol, lotAt) {
  const shortLot = !!lotAt && GamePage.dayState.dayTrades.some((lot) => lot.at === lotAt && lot.short);
  GamePage.sellOrder = { symbol: symbol, lotAt: lotAt || null, short: shortLot, type: 'stop', fraction: 1 };
  document.getElementById('game-order-price').value = '';
  gameRenderSellOrder();
  bootstrap.Modal.getOrCreateInstance(document.getElementById('game-order-modal')).show();
}

// The sell order dialog: the price now, and what the order sells when.
function gameRenderSellOrder() {
  const choice = GamePage.sellOrder;
  const target = gameSellOrderTarget();
  const nowMs = Date.now();
  const today = new Date(nowMs).toISOString().slice(0, 10);
  document.getElementById('game-order-title').textContent = choice.lotAt ? 'DAY TRADE ORDER' : 'SELL ORDER';
  document.querySelectorAll('[data-order-type]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.orderType === choice.type)));
  document.getElementById('game-order-limit-btn').textContent = choice.short ? 'LIMIT BUY' : 'LIMIT SELL';
  document.querySelectorAll('[data-order-fraction]').forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.orderFraction) === choice.fraction)));
  const quote = document.getElementById('game-order-quote');
  const preview = document.getElementById('game-order-preview');
  const button = document.getElementById('game-order-btn');
  const day = target && choice.lotAt ? gameTradingDay(target, today) : null;
  const lastClose = target && !choice.lotAt ? GamePage.market.quote(target.symbol, today) : null;
  const priceNowChf = day ? GameIntraday.priceAt(day, nowMs) : lastClose ? lastClose.priceChf : null;
  if (!target || !priceNowChf) {
    quote.textContent = target ? 'NO PRICE NOW' : 'NOTHING LEFT TO SELL';
    preview.innerHTML = '';
    button.disabled = true;
    return;
  }
  const unit = gameUnit(target);
  const perUnit = unit ? ' / ' + unit : '';
  const fields = gameSellOrderFields();
  const trail = choice.type === 'trail';
  document.getElementById('game-order-price-label').textContent = trail ? 'TRAIL (%)'
    : (choice.short ? 'BUY BACK ' : 'SELL ') + gameOrderCondition(fields) + ' (CHF' + (unit ? ' PER ' + unit : '') + ')';
  quote.innerHTML = '<span class="game-symbol">' + escapeHtml(target.name) + '</span> ' +
    (choice.lotAt ? (choice.short ? 'SHORTED ' : 'BOUGHT ') + gameClock(choice.lotAt) + ' · LIVE PRICE ' : 'LAST CLOSE ') + gameMoney(priceNowChf, today) + perUnit;
  if (!((trail ? fields.trailPercent : fields.priceChf) > 0)) {
    preview.innerHTML = '<span class="game-dim">' + (trail ? 'ENTER HOW FAR IT TRAILS, IN %' : 'ENTER A PRICE') + '</span>';
    button.disabled = true;
    return;
  }
  const result = gameSellOrderResult(target, nowMs);
  const quantity = target.quantity * choice.fraction;
  // A trailing stop starts at its trail from the price now.
  const levelChf = trail ? priceNowChf * (choice.short ? 1 + fields.trailPercent : 1 - fields.trailPercent) : fields.priceChf;
  const priceName = choice.lotAt ? 'LIVE PRICE' : 'CLOSE';
  preview.innerHTML = gamePreviewTable([
    [choice.short ? 'BUYS BACK' : 'SELLS', gameQuantityWithUnit(target, quantity) + (choice.fraction < 1 ? ' (50%)' : ' (ALL)')],
    trail ? ['WHEN THE ' + priceName, (choice.short ? 'RISES ' : 'FALLS ') + gameRate(fields.trailPercent) + ' FROM ITS ' + (choice.short ? 'LOWEST' : 'HIGHEST') + ' SINCE NOW']
      : ['WHEN THE ' + priceName + ' IS', gameOrderCondition(fields) + ' ' + gameMoney(levelChf, today) + perUnit],
    [trail ? 'LEVEL NOW' : 'FROM NOW', trail ? gameMoney(levelChf, today) + perUnit + ', MOVING WITH THE PRICE' : gamePercent(levelChf / priceNowChf - 1)],
    [choice.short ? 'COST AT THAT PRICE' : 'VALUE AT THAT PRICE', gameMoney(quantity * levelChf, today)],
  ]) + '<div class="game-dim mt-1">' + (choice.lotAt ? 'ENDS AT THE CLOSE IF THE PRICE IS NOT REACHED.'
    : 'OPEN UNTIL IT FILLS OR YOU CANCEL IT. A CLOSE CAN JUMP PAST YOUR PRICE: IT THEN SELLS AT THAT CLOSE.') + '</div>' +
    (result.error ? '<div class="game-neg game-preview-error">' + escapeHtml(result.error) + '</div>' : '');
  button.disabled = !!result.error;
}

// ---------- Boot ----------

function gameBindControls() {
  const currencySelect = document.getElementById('game-currency');
  currencySelect.innerHTML = _WALL_STREET_CURRENCIES.map((code) => '<option value="' + code + '">' + code + '</option>').join('');
  currencySelect.value = 'CHF';
  currencySelect.onchange = () => { GamePage.currency = currencySelect.value; if (GamePage.market) gameRender(); };

  document.querySelectorAll('[data-game-tab]').forEach((button) => {
    button.onclick = () => gameShowTab(button.dataset.gameTab);
  });
  gameShowTab(location.hash.slice(1));
  window.addEventListener('hashchange', () => gameShowTab(location.hash.slice(1)));

  document.querySelectorAll('[data-overview-range]').forEach((button) => {
    button.onclick = () => { GamePage.overviewRange = button.dataset.overviewRange; gameRenderOverviewAgain(); };
  });
  document.querySelectorAll('[data-overview-view]').forEach((button) => {
    button.onclick = () => { GamePage.overviewView = button.dataset.overviewView; gameRenderOverviewAgain(); };
  });
  document.querySelectorAll('[data-allocation-lens]').forEach((button) => {
    button.onclick = () => { GamePage.allocationLens = button.dataset.allocationLens; gameRenderOverviewAgain(); };
  });

  ['borrow', 'repay'].forEach((side) => {
    document.getElementById('game-' + side + '-btn').onclick = () => {
      const amountChf = Number(document.getElementById('game-loan-amount').value);
      const trade = GameEngine.loanTrade(GamePage.game, GamePage.market, side, amountChf, todayIsoDate(), new Date().toISOString());
      if (!trade.error) document.getElementById('game-loan-amount').value = '';
      gameTrade(trade);
    };
  });
  // Dividends from today on are reinvested, or paid in cash again; earlier ones stay as they were.
  document.getElementById('game-reinvest-btn').onclick = async () => {
    const game = GamePage.game;
    const today = todayIsoDate();
    const before = { reinvestPeriods: game.reinvestPeriods || [] };
    const periods = before.reinvestPeriods.map((period) => Object.assign({}, period));
    if (GameEngine.reinvestsOn(game, today)) periods[periods.length - 1].to = today;
    else periods.push({ from: today });
    game.reinvestPeriods = periods;
    if (await gameSaveOrUndo(before, 'COULD NOT SAVE')) {
      gameToast(GameEngine.reinvestsOn(game, today) ? 'DIVIDENDS ARE REINVESTED FROM TODAY' : 'DIVIDENDS ARE PAID IN CASH FROM TODAY');
      gameRender();
    }
  };
  document.getElementById('game-open-buy').onclick = () => {
    gameRenderBuyForm();
    bootstrap.Modal.getOrCreateInstance(document.getElementById('game-buy-modal')).show();
  };
  document.getElementById('game-category').onchange = (event) => { GamePage.buyCategory[GamePage.buyTab] = event.target.value; gameRenderBuyForm(); };
  document.getElementById('game-asset').onchange = () => gameRenderBuyForm();
  document.getElementById('game-amount').oninput = () => gameRenderBuyForm();
  document.getElementById('game-unit').onchange = () => gameRenderBuyForm();
  document.getElementById('game-down').oninput = () => gameRenderBuyForm();
  document.querySelectorAll('[data-buy-tab]').forEach((button) => {
    button.onclick = () => { GamePage.buyTab = button.dataset.buyTab; gameRenderBuyForm(); };
  });
  document.querySelectorAll('[data-buy-mode]').forEach((button) => {
    button.onclick = () => { GamePage.buyMode = button.dataset.buyMode; gameRenderBuyForm(); };
  });
  document.querySelectorAll('[data-buy-kind]').forEach((button) => {
    button.onclick = () => { GamePage.buyKind = button.dataset.buyKind; gameRenderBuyForm(); };
  });
  document.getElementById('game-limit').oninput = () => gameRenderBuyForm();
  document.querySelectorAll('[data-buy-direction]').forEach((button) => {
    button.onclick = () => { GamePage.buyDirection = button.dataset.buyDirection; gameRenderBuyForm(); };
  });

  document.querySelectorAll('[data-option-strategy]').forEach((button) => {
    button.onclick = () => { GamePage.optionStrategy = button.dataset.optionStrategy; gameRenderOptionsForm(); };
  });
  document.getElementById('game-option-category').onchange = (event) => { GamePage.optionCategory = event.target.value; gameRenderOptionsForm(); };
  ['game-option-asset', 'game-option-expiry', 'game-option-strike'].forEach((id) => { document.getElementById(id).onchange = () => gameRenderOptionsForm(); });
  document.getElementById('game-option-quantity').oninput = () => gameRenderOptionsForm();
  document.getElementById('game-option-btn').onclick = () => {
    const asset = gameOptionAsset();
    if (!asset) { gameToast('PICK A STOCK'); return; }
    gameTrade(GameEngine.openOption(GamePage.game, GamePage.market, asset, gameOptionOrder(), todayIsoDate(), new Date().toISOString()));
  };
  document.getElementById('game-buy-btn').onclick = async () => {
    const asset = gameSelectedAsset();
    if (!asset) { gameToast('PICK AN ASSET'); return; }
    if (GamePage.buyDirection === 'short' && (asset.class === 'stock' || asset.class === 'etf')) {
      gameTrade(GameEngine.openShort(GamePage.game, GamePage.market, asset, gameOrder(asset), todayIsoDate(), new Date().toISOString()));
      return;
    }
    if (GamePage.buyKind === 'limit' && !GameEngine.isTangible(asset.class)) {
      const order = GameEngine.placeOrder(GamePage.game, GamePage.market, asset, gameLimitFields(asset), todayIsoDate(), new Date().toISOString());
      if (await gamePlaceOrder(order)) bootstrap.Modal.getOrCreateInstance(document.getElementById('game-buy-modal')).hide();
      return;
    }
    gameTrade(GameEngine.buy(GamePage.game, GamePage.market, asset, gameOrder(asset), todayIsoDate(), new Date().toISOString()));
  };

  document.querySelectorAll('[data-order-type]').forEach((button) => {
    button.onclick = () => { GamePage.sellOrder.type = button.dataset.orderType; gameRenderSellOrder(); };
  });
  document.querySelectorAll('[data-order-fraction]').forEach((button) => {
    button.onclick = () => { GamePage.sellOrder.fraction = Number(button.dataset.orderFraction); gameRenderSellOrder(); };
  });
  document.getElementById('game-order-price').oninput = () => gameRenderSellOrder();
  document.getElementById('game-order-btn').onclick = async () => {
    const target = gameSellOrderTarget();
    const order = target ? gameSellOrderResult(target, Date.now()) : { error: 'NOTHING LEFT TO SELL' };
    if (await gamePlaceOrder(order)) bootstrap.Modal.getOrCreateInstance(document.getElementById('game-order-modal')).hide();
  };

  document.getElementById('game-day-category').onchange = (event) => {
    GamePage.dayCategory = event.target.value;
    gameFillAssetLists(document.getElementById('game-day-category'), document.getElementById('game-day-asset'), GAME_BUY_CATEGORIES.market, GamePage.dayCategory, todayIsoDate());
    gameDayTick();
  };
  document.getElementById('game-day-asset').onchange = () => gameDayTick();
  document.querySelectorAll('[data-day-zoom]').forEach((button) => {
    button.onclick = () => { GamePage.dayZoom = button.dataset.dayZoom; gameDayTick(); };
  });
  const dayAmountInput = document.getElementById('game-day-amount');
  dayAmountInput.oninput = () => gameDayTick();
  document.querySelectorAll('[data-day-mode]').forEach((button) => {
    // The same number means something else in the other mode, so it is cleared.
    button.onclick = () => { GamePage.dayMode = button.dataset.dayMode; dayAmountInput.value = ''; gameDayTick(); };
  });
  document.querySelectorAll('[data-day-preset]').forEach((button) => {
    button.onclick = () => { dayAmountInput.value = button.dataset.dayPreset; gameDayTick(); };
  });
  document.querySelectorAll('[data-day-kind]').forEach((button) => {
    button.onclick = () => { GamePage.dayKind = button.dataset.dayKind; gameDayTick(); };
  });
  document.querySelectorAll('[data-day-direction]').forEach((button) => {
    button.onclick = () => { GamePage.dayDirection = button.dataset.dayDirection; gameDayTick(); };
  });
  document.getElementById('game-day-limit').oninput = () => gameDayTick();
  document.getElementById('game-day-buy-btn').onclick = () => {
    const asset = gameDayAsset();
    if (!asset) { gameToast('PICK AN ASSET'); return; }
    const now = new Date().toISOString();
    const day = gameTradingDay(asset, now.slice(0, 10));
    const value = Number(dayAmountInput.value);
    const short = GamePage.dayDirection === 'short';
    const order = Object.assign(GamePage.dayMode === 'quantity' ? { quantity: value } : { amountChf: value }, short ? { short: true } : {});
    if (!day) { gameToast('MARKET CLOSED'); return; }
    const priceChf = GameIntraday.priceAt(day, Date.parse(now));
    if (GamePage.dayKind === 'limit') {
      const fields = Object.assign({ side: short ? 'sell' : 'buy', type: 'limit', priceChf: Number(document.getElementById('game-day-limit').value) }, order);
      gamePlaceOrder(GameEngine.placeDayOrder(GamePage.game, GamePage.market, asset, fields, priceChf, day.session, now));
      return;
    }
    gameTrade(GameEngine.openDayTrade(GamePage.game, GamePage.market, asset, order, priceChf, day.session, now));
  };

  const savesDialog = () => bootstrap.Modal.getOrCreateInstance(document.getElementById('game-saves-modal'));
  document.getElementById('game-save').onchange = (event) => { savesDialog().hide(); gameOpenSave(event.target.value); };
  document.getElementById('game-new-btn').onclick = () => { savesDialog().hide(); GamePage.view = 'start'; gameRender(); };
  document.getElementById('game-start-back').onclick = () => { GamePage.view = 'board'; gameRender(); };
  // A check is about the file as it was when it ran, so the dialog opens without one.
  document.getElementById('game-saves-modal').addEventListener('show.bs.modal', () => { GamePage.fileCheck = null; gameRenderFileCheck(); });
  document.getElementById('game-check-btn').onclick = gameCheckFile;
  document.getElementById('game-reset-btn').onclick = async () => {
    const game = GamePage.game;
    if (!confirm('Start "' + game.name + '" again from today? All its trades and history are deleted.')) return;
    savesDialog().hide();
    // Orders and dividend settings belong to the old game too: kept, an order could fill into the new one.
    const before = { startDate: game.startDate, trades: game.trades, orders: game.orders, reinvestPeriods: game.reinvestPeriods };
    game.startDate = todayIsoDate();
    game.trades = [];
    game.orders = [];
    delete game.reinvestPeriods;
    try {
      await gameWriteCurrent();
    } catch (error) {
      Object.assign(game, before);
      gameToast('COULD NOT SAVE: ' + (error.message || error));
      return;
    }
    gameRender();
  };
}

async function gameBoot() {
  gameShow('loading');
  const loading = document.getElementById('game-loading');
  try {
    await GameSaves.importLegacy();
  } catch (error) {
    gameToast('COULD NOT MOVE YOUR OLD GAME TO A SAVE FILE: ' + (error.message || error));
  }

  const player = document.getElementById('game-player');
  player.textContent = 'SYNCING MARKET DATA...';
  loading.textContent = 'SYNCING MARKET DATA INTO RESOURCES...';
  const result = await Randata.sync();
  const file = await Randata.readFile();
  GamePage.marketDate = file.synced_date || null;
  gameRenderHeader();
  if (result && result.status === 'offline') gameToast('MARKET DATA OFFLINE');

  GamePage.market = gameBuildMarket(file, await Randata.readDividends());
  const today = todayIsoDate();
  GamePage.assets = (file.assets || [])
    .filter((asset) => asset && GAME_MARKET_CLASSES.includes(asset.class) && GamePage.market.quote(asset.symbol, today))
    .sort((a, b) => String(a.name || a.symbol).localeCompare(String(b.name || b.symbol)))
    .concat(GameTangibles.ITEMS.map((item) => ({ symbol: item.id, class: item.class, group: item.group, name: item.name })));
  if (!GamePage.assets.some((asset) => !GameTangibles.isTangible(asset.symbol))) {
    loading.textContent = 'NO MARKET DATA. CHECK YOUR CONNECTION AND RELOAD.';
    return;
  }

  try {
    GamePage.saves = await GameSaves.list();
  } catch (error) {
    loading.textContent = 'COULD NOT READ THE GAME FOLDER: ' + (error.message || error);
    return;
  }
  const last = GamePage.saves.find((save) => save.file === GameSaves.lastFile()) || GamePage.saves[0];
  if (last) {
    GamePage.game = last.game;
    GamePage.saveFile = last.file;
  }
  gameRender();
  setInterval(gameDayTick, 1000);
}

(async () => {
  document.documentElement.style.setProperty('--radius', '10px');
  gameBindControls();
  if (await GameSaves.connect()) { gameBoot(); return; }
  // Folder mode without access yet: the browser only shows the folder picker after a click.
  gameShow('connect');
  document.getElementById('game-connect-btn').onclick = async () => {
    if (await GameSaves.connect()) gameBoot();
    else gameToast('NO FOLDER CHOSEN');
  };
})();
