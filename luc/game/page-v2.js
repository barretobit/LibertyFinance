/* ===== Vaulty v2: page =====
 *
 * The Wall Street layout for the game, side by side with game.html (v1) so the two can be compared: one toolbar
 * (period and currency) drives the page; four tiles show your figures; a screener lists your portfolio and the whole
 * market; the focus charts the selected row, and its buttons open a trade drawer to buy, sell, day trade or write
 * options on it. One details card below holds the allocation, months, balance sheet, investments, orders, budget and
 * history, a tab at a time.
 *
 * Saves, market data and every rule are those of v1 (game/saves.js, the Randata cache, game/engine.js): only the
 * board is drawn differently. This file started as a copy of game/page.js.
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

// The toolbar's periods: the screener's change column, the focus chart, the pulse and the net worth follow the one
// chosen. YTD runs from last year's close; ALL from the start of the game for your net worth, the whole history for
// an asset.
const GAME_PERIODS = [
  { key: '1W', days: 7 },
  { key: '1M', months: 1 },
  { key: '3M', months: 3 },
  { key: '6M', months: 6 },
  { key: 'YTD' },
  { key: '1Y', months: 12 },
  { key: '5Y', months: 60 },
  { key: 'ALL' },
];
// Cars, watches, art and houses have a simulated price on any day: their whole history is their last five years.
const GAME_REAL_ASSET_HISTORY_DAYS = 1826;
// The period and the currency are kept in this browser, so the page opens as it was left.
const GAME_PREFERENCE_KEYS = { period: 'liberty-finance-vaulty-period', currency: 'liberty-finance-vaulty-currency' };

// The close a period is measured from, or null for ALL.
function gamePeriodBaseDate(periodKey, today) {
  const period = GAME_PERIODS.find((item) => item.key === periodKey) || GAME_PERIODS[1];
  if (period.key === 'YTD') return (Number(today.slice(0, 4)) - 1) + '-12-31';
  if (period.key === 'ALL') return null;
  return period.days ? GameEngine.addDays(today, -period.days) : GameOverview.monthsBefore(today, period.months);
}

// The screener's three sections: what you hold, the market and the shop.
const GAME_SCREENER_SECTIONS = [
  { key: 'portfolio', label: 'PORTFOLIO' },
  { key: 'market', label: 'MARKET' },
  { key: 'shop', label: 'SHOP' },
];
// The sections' tabs: the market by class, the shop by store. A tab with groupOf can be narrowed to one group (named
// by groupLabel, in groupOrder, else in catalog order); heldLabel names its holdings in the portfolio.
const GAME_SCREENER_TABS = [
  { key: 'portfolio', section: 'portfolio', label: 'PORTFOLIO' },
  {
    key: 'stock', section: 'market', label: 'STOCKS', matches: (asset) => asset.class === 'stock', allLabel: 'ALL REGIONS',
    groupOf: (asset) => wallStreetStockRegion(asset.symbol), groupLabel: (code) => MARKET_REGION_NAMES[code] || code, groupOrder: MARKET_REGION_ORDER,
  },
  { key: 'etf', section: 'market', label: 'ETFS', matches: (asset) => asset.class === 'etf' },
  { key: 'crypto', section: 'market', label: 'CRYPTO', matches: (asset) => asset.class === 'crypto' },
  {
    key: 'metal', section: 'market', label: 'COMMODITIES', matches: (asset) => asset.class === 'metal', allLabel: 'ALL COMMODITIES',
    groupOf: (asset) => (GameTangibles.PRECIOUS_METALS[asset.symbol] ? 'PRECIOUS METALS' : 'FUTURES'), groupOrder: ['PRECIOUS METALS', 'FUTURES'],
  },
  { key: 'car', section: 'shop', label: 'AUTO STAND', heldLabel: 'CARS', matches: (asset) => asset.class === 'car', allLabel: 'ALL CARS', groupOf: gameRealAssetSubgroup },
  { key: 'art', section: 'shop', label: 'ART GALLERY', heldLabel: 'ART', matches: (asset) => asset.class === 'art' },
  {
    key: 'house', section: 'shop', label: 'REAL ESTATE AGENCY', heldLabel: 'HOMES', matches: (asset) => asset.class === 'house', allLabel: 'ALL CITIES',
    groupOf: gameRealAssetSubgroup,
  },
  { key: 'watch', section: 'shop', label: 'JEWELRY', heldLabel: 'WATCHES', matches: (asset) => asset.class === 'watch' },
];

// A real asset's kind or city: "CARS: SUV" gives "SUV"; '' for a catalog group without one ("WATCHES").
function gameRealAssetSubgroup(asset) {
  const group = String(asset.group || '');
  return group.includes(': ') ? group.replace(/^.*: /, '') : '';
}
// The trade drawer's desks: YOUR ACCOUNT for your portfolio as a whole, the others for what you can trade.
const GAME_DESKS = { account: 'YOUR ACCOUNT', invest: 'BUY &amp; SELL', day: 'DAY TRADE', options: 'OPTIONS' };
// The details card under the board: one tab at a time.
const GAME_DETAIL_TABS = [
  { key: 'allocation', label: 'ALLOCATION' },
  { key: 'months', label: 'MONTH BY MONTH' },
  { key: 'balance', label: 'BALANCE SHEET' },
  { key: 'investments', label: 'INVESTMENTS' },
  { key: 'orders', label: 'OPEN ORDERS' },
  { key: 'budget', label: 'BUDGET &amp; TAXES' },
  { key: 'history', label: 'HISTORY' },
];
// What an asset is, in its focus; the badge of a real asset, which has no flag or icon.
const GAME_CLASS_LABELS = { stock: 'STOCK', etf: 'ETF', crypto: 'CRYPTO', metal: 'COMMODITY', car: 'CAR', watch: 'WATCH', art: 'ART', house: 'HOME' };
const GAME_REAL_ASSET_BADGES = { car: 'CAR', watch: 'WATCH', art: 'ART', house: 'HOME' };
// Your trades on the focus chart (buys and sells) and its dashed levels: open orders and option strikes.
const GAME_SIDE_COLORS = { buy: '#00a5ff', sell: '#ffcc00' };
const GAME_ORDER_LINE_COLOR = '#ff66cc';
const GAME_STRIKE_LINE_COLOR = '#b388ff';

const GamePage = {
  market: null,
  // The assets you can trade, and the same by symbol.
  assets: [],
  assetIndex: new Map(),
  saves: [],
  saveFile: null,
  game: null,
  view: 'board',
  currency: 'CHF',
  // Day of the last market data sync (Randata), null when there is no data.
  marketDate: null,
  // The toolbar's period (a GAME_PERIODS key).
  period: '1M',
  // The screener: its tab (a GAME_SCREENER_TABS key), search, group, and sort ('' keeps the tab's own order); the tab
  // each section opens at, the last one opened there.
  screenerTab: 'portfolio',
  sectionTabs: { market: 'stock', shop: 'car' },
  query: '',
  group: '',
  sortKey: '',
  sortDescending: true,
  // The symbol in the focus and the ticket, null for your portfolio as a whole.
  selectedSymbol: null,
  // The trade drawer's desk (a GAME_DESKS key) and whether the drawer is open; the details card's tab (a GAME_DETAIL_TABS key).
  desk: 'invest',
  ticketOpen: false,
  detailTab: 'allocation',
  // The focus chart shows an asset's daily 'closes' or its simulated 'live' prices today.
  chartMode: 'closes',
  focusChart: null,
  monthsChart: null,
  // The portfolio focus shows the net worth in 'value' or as a 'return'; the allocation splits the holdings by
  // 'class', 'holding' or 'currency'.
  overviewView: 'value',
  allocationLens: 'class',
  // The screener's market rows, by symbol too, and the period, currency and day they were worked out for.
  marketRows: [],
  marketRowIndex: new Map(),
  marketRowsKey: '',
  // The last replay and its UTC date, the portfolio drawn from it ({ groups, total } rows) and the net worth over
  // the period (GameOverview.period).
  dayState: null,
  dayDate: null,
  portfolio: { groups: [], total: null },
  netWorthPeriod: null,
  buyMode: 'amount',
  // Simulated trading days by "symbol|date" (game/intraday.js), null when closed.
  tradingDays: new Map(),
  // What the live chart and the live focus's buttons were last drawn for, so they are redrawn only on a change.
  dayChartKey: '',
  liveToolsKey: '',
  dayZoom: '1H',
  // Day trades are bought by 'amount' (CHF) or 'quantity' (units).
  dayMode: 'amount',
  // The invest and day trade desks buy 'now' or place a 'limit' order, and buy ('long') or sell short ('short').
  buyKind: 'now',
  buyDirection: 'long',
  dayKind: 'now',
  dayDirection: 'long',
  // The options desk's strategy (a GAME_OPTION_STRATEGIES key).
  optionStrategy: 'buy-call',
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
    // Every daily bar of a symbol, oldest first, in its quote currency: for the screener and the focus chart.
    bars: (symbol) => data[symbol] || [],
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

// Grams from 1 kg up are shown in kilos.
function gameHoldingQuantity(position) {
  if (gameUnit(position) === 'G' && position.quantity >= 1000) return gameQuantity(position.quantity / 1000) + ' KG';
  return gameQuantityWithUnit(position, position.quantity);
}

// What a holding is, under its name in the portfolio: the ticker and how many shares, coins or grams; a real asset's
// kind or city, and how many when more than one.
function gameHoldingSubtitle(asset, quantity) {
  if (GameEngine.isTangible(asset.class)) {
    const kind = gameRealAssetSubgroup(gameAssetBySymbol(asset.symbol) || asset) || GameTangibles.CATEGORIES[asset.class] || '';
    return escapeHtml(kind) + (quantity > 1 ? (kind ? ' · ' : '') + gameQuantity(quantity) + ' OWNED' : '');
  }
  const amount = asset.class === 'stock' || asset.class === 'etf' ? quantity.toLocaleString('en-GB', { maximumFractionDigits: 2 }) + ' SHARES'
    : asset.class === 'crypto' ? gameQuantity(quantity) + ' ' + asset.symbol.replace(/-USD$/, '')
    : gameHoldingQuantity(Object.assign({}, asset, { quantity: quantity }));
  return escapeHtml(asset.symbol) + ' · ' + escapeHtml(amount);
}

function gameCarUnits(state) {
  return state.positions.filter((position) => position.class === 'car').reduce((sum, position) => sum + position.quantity, 0);
}

// ---------- Market rows ----------

// An asset by symbol, the SMI included; null for none.
function gameAssetBySymbol(symbol) {
  return (symbol && GamePage.assetIndex.get(symbol)) || null;
}

// Day trading is on stocks, ETFs, crypto and commodity futures; options on stocks and ETFs.
function gameDayTradable(asset) {
  return !!asset && ['stock', 'etf', 'crypto', 'metal'].includes(asset.class) && !GameTangibles.PRECIOUS_METALS[asset.symbol];
}

function gameOptionable(asset) {
  return !!asset && (asset.class === 'stock' || asset.class === 'etf');
}

// The badge in front of an asset's name: the flag of its country, its icon, or a short label.
function gameAssetBadge(asset) {
  if (asset.class === 'stock') return marketFlagHtml(wallStreetStockRegion(asset.symbol));
  const profile = asset.class === 'etf' && MARKET_ETF_PROFILE[asset.symbol];
  if (profile) return marketFlagHtml(profile.region);
  const icon = asset.class === 'crypto' && MARKET_CRYPTO_ICON[asset.symbol] ? 'icons/crypto/' + MARKET_CRYPTO_ICON[asset.symbol]
    : asset.class === 'metal' && MARKET_COMMODITY_ICON[asset.symbol] ? 'icons/commodities/' + MARKET_COMMODITY_ICON[asset.symbol] : '';
  if (icon) return '<img class="market-icon" src="' + icon + '.svg?v=1" alt="" loading="lazy"/>';
  const text = GAME_REAL_ASSET_BADGES[asset.class] || (asset.class === 'crypto' ? asset.symbol.replace(/-USD$/, '').slice(0, 4) : GAME_CLASS_LABELS[asset.class] || '');
  return '<span class="market-badge">' + escapeHtml(text) + '</span>';
}

// The line under an asset's name, as text: ticker and country or kind; the kind of a real asset.
function gameAssetSubtitle(asset) {
  const metal = GameTangibles.PRECIOUS_METALS[asset.symbol];
  if (metal) return 'PHYSICAL ' + metal + ' · PER GRAM';
  if (GameEngine.isTangible(asset.class)) {
    const subgroup = String(asset.group || '').replace(/^.*: /, '');
    return GameTangibles.CATEGORIES[asset.class] + (subgroup && subgroup !== asset.group ? ' · ' + subgroup : '');
  }
  const parts = [asset.symbol];
  if (asset.class === 'stock') {
    const region = wallStreetStockRegion(asset.symbol);
    parts.push(MARKET_REGION_NAMES[region] || region);
  }
  if (asset.class === 'etf' && MARKET_ETF_PROFILE[asset.symbol]) parts.push(MARKET_ETF_PROFILE[asset.symbol].kind);
  if (GAME_PRICE_UNITS[asset.symbol]) parts.push('PER ' + GAME_PRICE_UNITS[asset.symbol]);
  return parts.join(' · ');
}

// What an asset is: 'STOCK', 'PRECIOUS METAL', 'CAR'...
function gameAssetKind(asset) {
  return GameTangibles.PRECIOUS_METALS[asset.symbol] ? 'PRECIOUS METAL' : GAME_CLASS_LABELS[asset.class] || String(asset.class || '').toUpperCase();
}

// The market tab that lists an asset, null for the SMI.
function gameScreenerTabOf(asset) {
  return GAME_SCREENER_TABS.find((tab) => tab.matches && tab.matches(asset)) || null;
}

// A price as shown: in the display currency of that day.
function gameDisplayPrice(asset, priceChf, date) {
  return priceChf * gameCurrencyScale(date);
}

// A price in a list: two decimals (more under 1), none from 100,000 up, so a house fits its column.
function gamePriceText(value) {
  if (value != null && Math.abs(value) >= 100000) return value.toLocaleString('en-GB', { maximumFractionDigits: 0 });
  return marketFormatPrice(value);
}

// A change ratio as Wall Street prints it ("+1.23%", "—" for none) and its color.
function gameChangeText(change, decimals) {
  return marketFormatPercent(change == null ? null : change * 100, decimals);
}

function gameChangeClass(change) {
  return marketDirectionClass(change == null ? null : Number((change * 100).toFixed(2)));
}

// An amount in a list, in the display currency without its symbol (the column says it): two decimals, none from
// 100,000 up; `signed` adds a + to a gain.
function gameCellMoney(amountChf, date, signed) {
  const amount = amountChf * gameCurrencyScale(date);
  const shown = Math.abs(amount) < 0.005 ? 0 : amount;
  const text = shown.toLocaleString('en-GB', Math.abs(shown) >= 100000 ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (signed && shown > 0 ? '+' : '') + text;
}

// An asset's price as shown, oldest first, from the close on or before `fromDate` (null: its whole history) to
// today, in about `count` points at most: { points: [{ date, value }], partial (its history starts after fromDate) }.
// A market asset has its daily closes; a real asset a price on every day.
function gameAssetLine(asset, fromDate, today, count) {
  const market = GamePage.market;
  const dates = [];
  let partial = false;
  if (GameTangibles.isTangible(asset.symbol)) {
    const days = GameEngine.daysBetween(fromDate || GameEngine.addDays(today, -GAME_REAL_ASSET_HISTORY_DAYS), today);
    const stride = Math.max(1, Math.ceil(days / count));
    for (let offset = days; offset > 0; offset -= stride) dates.push(GameEngine.addDays(today, -offset));
    dates.push(today);
  } else {
    const bars = market.bars(asset.symbol);
    const lastIndex = marketBaseIndex(bars, today);
    let firstIndex = fromDate ? marketBaseIndex(bars, fromDate) : 0;
    if (firstIndex < 0) {
      firstIndex = 0;
      partial = true;
    }
    if (lastIndex >= firstIndex) {
      const stride = Math.max(1, Math.ceil((lastIndex - firstIndex) / count));
      for (let index = firstIndex; index < lastIndex; index += stride) dates.push(bars[index].date);
      dates.push(bars[lastIndex].date);
    }
  }
  const points = [];
  dates.forEach((date) => {
    const quote = market.quote(asset.symbol, date);
    if (quote && (!points.length || quote.date > points[points.length - 1].date)) {
      points.push({ date: quote.date, value: gameDisplayPrice(asset, quote.priceChf, quote.date) });
    }
  });
  return { points: points, partial: partial };
}

// The change of a line from its first point to its last, null with fewer than two.
function gameLineChange(points) {
  return points.length > 1 && points[0].value ? points[points.length - 1].value / points[0].value - 1 : null;
}

// The last move of an asset's price as shown: its last close against the close before, or for a real asset today
// against yesterday.
function gameDayChange(asset, today) {
  const market = GamePage.market;
  const last = market.quote(asset.symbol, today);
  const previous = last && market.quote(asset.symbol, GameEngine.addDays(last.date, -1));
  if (!previous || !previous.priceChf) return null;
  return gameDisplayPrice(asset, last.priceChf, last.date) / gameDisplayPrice(asset, previous.priceChf, previous.date) - 1;
}

// The screener's rows of the market and the shop, worked out again only when the period, the currency or the day
// changes. A shop row's subtitle is its kind or city: its store already says what it is.
function gameMarketRows(today) {
  const key = [GamePage.period, GamePage.currency, today].join('|');
  if (GamePage.marketRowsKey === key) return GamePage.marketRows;
  const fromDate = gamePeriodBaseDate(GamePage.period, today);
  GamePage.marketRows = GamePage.assets.map((asset) => {
    const tab = gameScreenerTabOf(asset);
    const line = gameAssetLine(asset, fromDate, today, 60);
    const points = line.points;
    const subtitle = GameEngine.isTangible(asset.class) ? gameRealAssetSubgroup(asset) : gameAssetSubtitle(asset);
    return {
      asset: asset,
      symbol: asset.symbol,
      name: asset.name || asset.symbol,
      tab: tab ? tab.key : '',
      group: tab && tab.groupOf ? tab.groupOf(asset) : '',
      subtitle: subtitle,
      price: points.length ? points[points.length - 1].value : null,
      dayChange: gameDayChange(asset, today),
      periodChange: gameLineChange(points),
      partial: line.partial,
      line: points.map((point) => point.value),
      searchText: [asset.name, asset.symbol, subtitle].join(' ').toUpperCase(),
    };
  });
  GamePage.marketRowIndex = new Map(GamePage.marketRows.map((row) => [row.symbol, row]));
  GamePage.marketRowsKey = key;
  return GamePage.marketRows;
}

// Rows in the screener's sort (`valueOf` reads each sort key's value), empty values last; as they are without one.
function gameSortRows(rows, valueOf) {
  const read = valueOf[GamePage.sortKey];
  if (!read) return rows;
  const direction = GamePage.sortDescending ? -1 : 1;
  return rows.slice().sort((first, second) => {
    const firstValue = read(first);
    const secondValue = read(second);
    if (firstValue == null || secondValue == null) return firstValue == null ? (secondValue == null ? 0 : 1) : -1;
    return (typeof firstValue === 'string' ? firstValue.localeCompare(secondValue) : firstValue - secondValue) * direction;
  });
}

// The portfolio tab's rows: one group per kind, in the screener's tab order (STOCKS ... WATCHES), then your open
// trades (SHORTS, OPTIONS, DAY TRADES) and last CASH, less the Lombard loan and the mortgages. The groups add up to
// your NET WORTH, the row that closes the table: a trade counts what closing it would leave you (a short its
// collateral less the buy back, an option its price, owed when written, and the cash securing it, a day trade the
// cash it holds). TODAY counts as the TODAY tile does, from the close before the last market day.
function gamePortfolioRows(state, today) {
  const game = GamePage.game;
  const last = state.days[state.days.length - 1];
  const todayBase = gameTodayBase(state, today);
  const sinceClose = GameOverview.sinceClose(state.days, todayBase.baseDate, game.startCash);
  const previousPositions = todayBase.baseDate >= game.startDate ? GameEngine.replay(game, GamePage.market, todayBase.baseDate).positions : [];
  const moves = GameOverview.holdingMoves(state.positions, previousPositions);
  const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] || 0), 0);
  const searchText = (item) => [item.name, item.symbol].join(' ').toUpperCase();
  const byValue = (first, second) => second.valueChf - first.valueChf;
  const tabOf = (position) => GAME_SCREENER_TABS.find((tab) => tab.matches && tab.matches(position)) || null;
  const positionRow = (position) => {
    const move = moves.get(position.symbol);
    return {
      kind: 'position', key: 'position-' + position.symbol, symbol: position.symbol, name: position.name, searchText: searchText(position),
      subtitle: gameHoldingSubtitle(position, position.quantity),
      valueChf: position.valueChf, todayChf: move.changeChf, todayBaseChf: move.baseChf,
      profitChf: position.valueChf - position.costChf, profitBaseChf: position.costChf,
    };
  };
  const groups = [];
  const addGroup = (key, label, members) => {
    if (members.length) groups.push({ key: key, row: { kind: 'group', key: 'group-' + key, name: label, valueChf: sum(members, 'valueChf') }, members: members });
  };
  GAME_SCREENER_TABS.filter((tab) => tab.matches).forEach((tab) => addGroup(tab.key, tab.heldLabel || tab.label,
    state.positions.filter((position) => tabOf(position) === tab).sort(byValue).map(positionRow)));
  addGroup('other', 'OTHER', state.positions.filter((position) => !tabOf(position)).sort(byValue).map(positionRow));
  addGroup('short', 'SHORTS', state.shorts.map((short) => ({
    kind: 'short', key: 'short-' + short.symbol, symbol: short.symbol, name: short.name, searchText: searchText(short),
    subtitle: gameHoldingSubtitle(short, short.quantity) + ' SOLD SHORT',
    valueChf: short.heldChf - short.valueChf,
    profitChf: short.soldChf - short.dutyChf - short.valueChf * (1 + GameEngine.stampDutyRate(short)), profitBaseChf: short.soldChf,
  })));
  addGroup('option', 'OPTIONS', state.options.map((option) => ({
    kind: 'option', key: 'option-' + option.at, symbol: option.symbol, name: option.name + ' ' + gameOptionContract(option, today), searchText: searchText(option),
    subtitle: (option.written ? 'WRITTEN' : 'BOUGHT') + ' · ENDS ' + formatDateShort(option.expiry).toUpperCase(),
    valueChf: (option.written ? -1 : 1) * option.priceChf * option.quantity + option.heldChf,
    profitChf: (option.written ? option.premiumChf - option.priceChf : option.priceChf - option.premiumChf) * option.quantity,
    profitBaseChf: option.premiumChf * option.quantity,
  })));
  addGroup('day', 'DAY TRADES', state.dayTrades.map((trade) => ({
    kind: 'day', key: 'day-' + trade.at, symbol: trade.symbol, lot: trade.at, name: trade.name, searchText: searchText(trade),
    subtitle: (trade.short ? 'SHORT' : 'LONG') + ' · CLOSES ' + gameClock(trade.closesAt),
    valueChf: trade.amountChf, profitChf: null, profitBaseChf: trade.costChf,
  })));
  // Cash and what you owe: a row picks your portfolio as a whole.
  const debt = (key, name, badge, amountChf) => (amountChf > 0.005
    ? [{ kind: 'debt', key: key, symbol: '', name: name, badge: badge, searchText: name, valueChf: -amountChf }] : []);
  const owed = debt('loan', 'LOMBARD LOAN', 'LOAN', state.loanChf).concat(debt('mortgage', 'MORTGAGES', 'HOME', state.mortgageChf));
  addGroup('cash', owed.length ? 'CASH &amp; DEBTS' : 'CASH',
    [{ kind: 'cash', key: 'cash', symbol: '', name: 'CASH', searchText: 'CASH', valueChf: state.cash }].concat(owed));
  return {
    groups: groups,
    total: {
      kind: 'total', key: 'total', symbol: '', name: 'NET WORTH',
      valueChf: last.netWorth, todayChf: sinceClose.gainChf, todayRate: sinceClose.returnRate,
      profitChf: last.netWorth - last.moneyIn, profitRate: last.moneyIn > 0 ? last.netWorth / last.moneyIn - 1 : null,
    },
  };
}

// Your holdings and open trades: the portfolio's rows but cash and debts.
function gamePortfolioMembers() {
  return GamePage.portfolio.groups.filter((group) => group.key !== 'cash').flatMap((group) => group.members);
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
  // The period drives the board, so it is shown with the board only.
  document.getElementById('vault-period-controls').style.display = game && GamePage.view === 'board' && GamePage.market ? '' : 'none';
  document.querySelectorAll('#vault-period [data-period]').forEach((button) => button.classList.toggle('active', button.dataset.period === GamePage.period));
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

// The strip above the board: your net worth, cash, today and the return over the period. NET WORTH and RETURN show
// your portfolio in the focus, in money or as a return against the SMI. Returns leave out what you saved from your
// salary; the money under them is what prices, dividends, fees and taxes did.
function gameRenderPulse(state, today) {
  const game = GamePage.game;
  const days = state.days;
  const last = days[days.length - 1];
  const period = GamePage.netWorthPeriod;
  const periodKey = GamePage.period;
  const todayBase = gameTodayBase(state, today);
  const sinceClose = GameOverview.sinceClose(days, todayBase.baseDate, game.startCash);
  // The wealth tax leaves the cash on 31 December: ahead of it an estimate on today's net worth, on the day what was taken.
  const paidTax = state.events.find((event) => event.type === 'tax' && event.date === today);
  const dueTaxChf = paidTax ? 0 : GameEngine.wealthTaxDue(game, last.netWorth, today);
  const cashNote = paidTax ? 'WEALTH TAX PAID ' + gameMoney(paidTax.amountChf, today)
    : dueTaxChf >= 0.005 ? 'WEALTH TAX 31 DEC ~' + gameMoney(dueTaxChf, today) : 'NO WEALTH TAX DUE';
  const versusSmi = period && period.benchmarkReturn != null ? period.timeWeightedReturn - period.benchmarkReturn : null;
  const tile = (options) => {
    const selected = !!options.view && !GamePage.selectedSymbol && GamePage.overviewView === options.view;
    // The app's stat card: a label, the figure and a line of context, with the period's line along the bottom.
    return '<div class="stat-card vault-pulse-tile' + (options.view ? ' vault-pulse-pick' : '') + (selected ? ' selected' : '') + '"' +
      (options.view ? ' data-pulse-view="' + options.view + '"' : '') + ' title="' + escapeHtml(options.title) + '">' +
      '<span class="stat-label">' + options.name + '</span>' +
      '<span class="stat-value ' + (options.valueClass || '') + '">' + options.value + '</span>' +
      '<span class="stat-note ' + (options.changeClass || '') + '">' + options.change + '</span>' +
      (options.line ? marketSparkline(options.line, 'vault-pulse-spark') : '') + '</div>';
  };
  document.getElementById('vault-pulse').innerHTML = [
    tile({
      name: 'NET WORTH', value: gameMoney(last.netWorth, today), valueClass: 'vault-pulse-accent', view: 'value',
      change: period ? gameSignedMoney(period.changeChf, today) + ' · ' + periodKey : '', changeClass: period ? gameSignClass(period.changeChf) : '',
      line: period ? period.series.map((point) => point.netWorthChf * gameCurrencyScale(point.date)) : null,
      title: 'Cash and holdings, less mortgages and loans. The change over the period counts what you saved too. Click to chart it.',
    }),
    tile({
      name: 'CASH', value: gameMoney(state.cash, today), valueClass: state.cash < 0 ? 'game-neg' : '',
      change: cashNote, changeClass: !paidTax && dueTaxChf > state.cash ? 'game-warn' : 'game-dim',
      title: 'Ready for your next buy. Cash earns nothing in the game. The wealth tax is taken from it on 31 December, on your net worth that day ' +
        'and for the days of the year in the game; until then the estimate is on your net worth today.',
    }),
    tile({
      name: 'TODAY', value: gamePercent(sinceClose.returnRate), valueClass: gameSignClass(sinceClose.returnRate, 4),
      change: gameSignedMoney(sinceClose.gainChf, today) + gameMarketDayNote(todayBase, today), changeClass: gameSignClass(sinceClose.gainChf),
      title: 'Your net worth since the close before the last market day, without the salary and bills paid since. Prices are daily ' +
        'closes: until today\'s close is in, this is the last market day\'s move.',
    }),
    tile({
      name: 'RETURN · ' + periodKey, value: period ? gamePercent(period.timeWeightedReturn) : '—', valueClass: period ? gameSignClass(period.timeWeightedReturn, 4) : '',
      view: 'return', change: versusSmi == null ? 'TIME-WEIGHTED' : gamePercent(versusSmi) + ' PTS VS SMI', changeClass: versusSmi == null ? 'game-dim' : gameSignClass(versusSmi, 4),
      line: period ? period.series.map((point) => point.return) : null,
      title: 'Time-weighted, day by day, on your whole net worth over the period: what you saved is left out. Against the SMI with its dividends. Click to chart it.',
    }),
  ].join('');
}

// What the game has paid you and cost you since you started, and your tax status this year, beside the budget.
function gameRenderCosts(state, today) {
  const trader = state.trader;
  const traderText = { private: 'PRIVATE INVESTOR', review: 'UNDER REVIEW', risk: 'PRO TRADER RISK' }[trader.status];
  document.getElementById('game-costs').innerHTML = '<div class="stat-card game-stat-group"><span class="stat-label">TAX STATUS THIS YEAR</span>' +
    '<div class="game-stat-grid">' + [
      gameStat('STATUS', traderText, 'game-trader-' + trader.status,
        'A professional trader pays income tax on gains. One sale held under 6 months is enough to put your status under review.'),
      gameStat('QUICK SALES · VOLUME', trader.shortSales + ' · ' + trader.volumeMultiple.toFixed(1) + '×', '',
        'Sales held under 6 months this year, and trade volume as a multiple of your wealth at the start of the year (limit 5×).'),
    ].join('') + '</div></div>' +
    '<div class="stat-card game-stat-group mt-3"><span class="stat-label">SINCE YOU STARTED</span>' +
    '<div class="game-stat-grid">' + [
      gameStat('SALARY RECEIVED', gameMoney(state.salaryReceived, today), '', 'Your salary after income tax and social charges.'),
      gameStat('DIVIDENDS', gameMoney(state.dividendsReceived, today), '', 'Dividends paid to you before income tax. The tax on them is in the taxes paid.'),
      gameStat('TAXES &amp; FEES PAID', gameMoney(state.taxesPaid + state.feesPaid, today), '',
        'Wealth tax, income tax on dividends, property gains tax, stamp duty, purchase costs, dealer cuts and Lombard interest.'),
      gameStat('EXPENSES PAID', gameMoney(state.expensesPaid, today)),
    ].join('') + '</div></div>';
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

// The net worth over the period in the focus: in money against the money put in and the same money in the SMI, or
// as a time-weighted return against the SMI.
function gameRenderNetWorthChart(period) {
  gameDestroyFocusChart();
  const returnView = GamePage.overviewView === 'return';
  const series = period ? period.series : [];
  // One day is a single dot in an empty frame: show a note until there is a line to draw.
  const enoughDays = series.length > 1;
  gameShowFocusChart(enoughDays, 'YOUR FIRST DAY: THE LINE STARTS TOMORROW.');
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
  GamePage.focusChart = new Chart(document.getElementById('vault-focus-chart'), {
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
          grid: { color: '#1c1c1c' }, ticks: Object.assign({}, MARKET_AXIS_TICKS, { maxTicksLimit: 7, maxRotation: 0, autoSkipPadding: 12 }),
        },
        // In the return view the zero line stands out: above it the net worth is up.
        y: returnView
          ? { position: 'right', grid: { color: (context) => (context.tick && context.tick.value === 0 ? '#555555' : '#1c1c1c') }, ticks: Object.assign({}, MARKET_AXIS_TICKS, { callback: (value) => Number(value.toFixed(2)) + '%' }) }
          : { position: 'right', grid: { color: '#1c1c1c' }, ticks: Object.assign({}, MARKET_AXIS_TICKS, { callback: (value) => gameCompactNumber(value) }) },
      },
      plugins: {
        legend: { align: 'start', labels: Object.assign({}, GAME_LINE_LEGEND, { boxHeight: 8, font: { size: 10 } }) },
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

// ---------- Screener ----------

// A row of the market or the shop: badge, name, price, last move (not in the shop: real asset prices barely move in
// a day), the period's change and its line.
function gameMarketRowHtml(row, held, kind) {
  return '<div class="market-row vault-columns-' + kind + (row.symbol === GamePage.selectedSymbol ? ' selected' : '') + '" data-symbol="' + escapeHtml(row.symbol) + '">' +
    '<span class="market-row-badge">' + gameAssetBadge(row.asset) + '</span>' +
    '<span class="market-row-name"><span class="market-row-title">' + (held ? '<span class="vault-held" title="You hold it">&#9679;</span>' : '') + escapeHtml(row.name) + '</span>' +
      (row.subtitle ? '<span class="market-row-subtitle">' + escapeHtml(row.subtitle) + '</span>' : '') + '</span>' +
    '<span class="market-number"><span>' + gamePriceText(row.price) + '</span></span>' +
    (kind === 'shop' ? '' : '<span class="market-number ' + gameChangeClass(row.dayChange) + '">' + gameChangeText(row.dayChange) + '</span>') +
    '<span class="market-number market-number-strong ' + gameChangeClass(row.periodChange) + '"' +
      (row.partial ? ' title="Its history starts later: the change since its first close"' : '') + '>' + gameChangeText(row.periodChange) + (row.partial ? '*' : '') + '</span>' +
    '<span class="market-row-trend">' + marketSparkline(row.line, 'market-spark') + '</span></div>';
}

// TODAY of a portfolio row as a ratio, null when it has none.
function gameRowTodayRate(row) {
  if (row.todayRate != null) return row.todayRate;
  return row.todayChf != null ? (row.todayBaseChf ? row.todayChf / row.todayBaseChf : 0) : null;
}

// P&L of a portfolio row as a ratio, null when it has none.
function gameRowProfitRate(row) {
  if (row.profitRate !== undefined) return row.profitRate;
  return row.profitChf != null ? (row.profitBaseChf ? row.profitChf / row.profitBaseChf : 0) : null;
}

// A row of the portfolio tab: a group heading with its total, a holding, an open trade, cash or a debt, and NET
// WORTH at the bottom. A row shows its value, its move today and its gain since bought, each as one figure (the
// money is in their tooltips). A day trade's gain is filled in every second (gameUpdateDayTrades).
function gamePortfolioRowHtml(row, today) {
  const kind = row.kind;
  if (kind === 'group') {
    return '<div class="market-row vault-columns-portfolio vault-row-group"><span></span>' +
      '<span class="market-row-name"><span class="market-row-title">' + row.name + '</span></span>' +
      '<span class="market-number">' + gameCellMoney(row.valueChf, today) + '</span><span></span><span></span></div>';
  }
  const asset = gameAssetBySymbol(row.symbol);
  const selected = kind === 'total' ? !GamePage.selectedSymbol : !!row.symbol && row.symbol === GamePage.selectedSymbol;
  const badge = kind === 'total' ? '<span class="market-badge">ALL</span>' : kind === 'cash' ? marketFlagHtml('CH')
    : kind === 'debt' ? '<span class="market-badge">' + row.badge + '</span>' : asset ? gameAssetBadge(asset) : '';
  const rateCell = (rate, amountChf, extraClass) => (rate == null ? '<span class="market-number market-flat ' + extraClass + '">—</span>'
    : '<span class="market-number ' + extraClass + ' ' + gameSignClass(rate, 4) + '" title="' + escapeHtml(gameSignedMoney(amountChf || 0, today)) + '">' + gamePercent(rate) + '</span>');
  const profitCell = kind === 'day' ? '<span class="market-number market-number-strong" data-day-cell="row-profit">—</span>'
    : rateCell(gameRowProfitRate(row), row.profitChf, 'market-number-strong');
  const rowClass = 'market-row vault-columns-portfolio' + (kind === 'total' ? ' vault-row-total' : '') + (selected ? ' selected' : '');
  return '<div class="' + rowClass + '" data-symbol="' + escapeHtml(row.symbol) + '"' + (kind === 'day' ? ' data-day-lot="' + escapeHtml(row.lot) + '"' : '') + '>' +
    '<span class="market-row-badge">' + badge + '</span>' +
    '<span class="market-row-name"><span class="market-row-title">' + escapeHtml(row.name) + '</span>' +
      (row.subtitle ? '<span class="market-row-subtitle">' + row.subtitle + '</span>' : '') + '</span>' +
    '<span class="market-number' + (row.valueChf < 0 ? ' vault-owed' : '') + '"' + (kind === 'day' ? ' data-day-cell="row-value"' : '') + '>' + gameCellMoney(row.valueChf, today) + '</span>' +
    rateCell(gameRowTodayRate(row), row.todayChf, '') + profitCell + '</div>';
}

// Whether the open screener tab lists a symbol, with its search and group.
function gameRowListed(symbol) {
  const query = GamePage.query.trim().toUpperCase();
  if (GamePage.screenerTab === 'portfolio') {
    return gamePortfolioMembers().some((row) => row.symbol === symbol && (!query || row.searchText.includes(query)));
  }
  const row = GamePage.marketRowIndex.get(symbol);
  return !!row && row.tab === GamePage.screenerTab && (!GamePage.group || row.group === GamePage.group) && (!query || row.searchText.includes(query));
}

// The screener: the three sections, the open section's tabs, the tab's group list, head and rows.
function gameRenderScreener(scrollToSelected) {
  const today = GamePage.dayDate;
  const marketRows = gameMarketRows(today);
  const query = GamePage.query.trim().toUpperCase();
  const matches = (row) => !query || row.searchText.includes(query);
  const tab = GAME_SCREENER_TABS.find((item) => item.key === GamePage.screenerTab) || GAME_SCREENER_TABS[0];
  const members = gamePortfolioMembers();
  document.getElementById('vault-tabs').innerHTML = GAME_SCREENER_SECTIONS.map((section) => '<button type="button" class="market-tab' +
    (section.key === tab.section ? ' active' : '') + '" data-screener-section="' + section.key + '">' + section.label + '</button>').join('');
  const sectionTabs = GAME_SCREENER_TABS.filter((item) => item.section === tab.section);
  const subtabs = document.getElementById('vault-subtabs');
  subtabs.hidden = sectionTabs.length < 2;
  subtabs.innerHTML = sectionTabs.length < 2 ? '' : sectionTabs.map((item) => '<button type="button" class="vault-subtab' + (item.key === tab.key ? ' active' : '') +
    '" data-screener-tab="' + item.key + '">' + item.label + '</button>').join('');

  const groupSelect = document.getElementById('vault-group');
  groupSelect.style.display = tab.groupOf ? '' : 'none';
  if (tab.groupOf) {
    const counts = new Map();
    marketRows.filter((row) => row.tab === tab.key).forEach((row) => counts.set(row.group, (counts.get(row.group) || 0) + 1));
    const order = tab.groupOrder || [];
    const rank = (group) => (order.includes(group) ? order.indexOf(group) : order.length);
    const groups = [...counts.keys()].sort((first, second) => rank(first) - rank(second));
    if (!counts.has(GamePage.group)) GamePage.group = '';
    groupSelect.innerHTML = '<option value="">' + tab.allLabel + '</option>' + groups.map((group) => '<option value="' + escapeHtml(group) + '">' +
      escapeHtml(tab.groupLabel ? tab.groupLabel(group) : group) + ' (' + counts.get(group) + ')</option>').join('');
    groupSelect.value = GamePage.group;
  }

  // The columns: the portfolio's value, today and gain since bought; the market's price, 1D, period and its line; the
  // shop's price, period and line.
  const kind = tab.section === 'portfolio' ? 'portfolio' : tab.section === 'shop' ? 'shop' : 'market';
  const sortHeader = (key, label, extraClass, title) => '<span class="market-sort' + (GamePage.sortKey === key ? ' active' : '') + (extraClass ? ' ' + extraClass : '') +
    '"' + (title ? ' title="' + title + '"' : '') + ' data-sort="' + key + '">' + label + (GamePage.sortKey === key ? (GamePage.sortDescending ? ' &#9660;' : ' &#9650;') : '') + '</span>';
  const head = document.getElementById('vault-table-head');
  head.className = 'market-table-head vault-columns-' + kind;
  head.innerHTML = '<span></span>' + sortHeader('name', 'NAME', 'market-sort-left') + (kind === 'portfolio'
    ? sortHeader('value', 'VALUE · ' + GamePage.currency) + sortHeader('today', 'TODAY', '', 'Since the close before the last market day') +
      sortHeader('profit', 'GAIN', '', 'Since you bought it, fees included; for your net worth, since you started')
    : sortHeader('price', 'PRICE · ' + GamePage.currency) + (kind === 'market' ? sortHeader('day', '1D') : '') + sortHeader('period', GamePage.period) +
      '<span class="market-head-trend">' + GamePage.period + '</span>');

  const body = document.getElementById('vault-table-body');
  let html = '';
  if (kind === 'portfolio') {
    // Each group keeps its heading over its rows in the chosen sort; NET WORTH stays at the bottom whatever the search.
    const sortable = { name: (row) => row.name, value: (row) => row.valueChf, today: gameRowTodayRate, profit: (row) => row.profitChf };
    const portfolio = GamePage.portfolio;
    html = portfolio.groups.map((group) => {
      const shown = gameSortRows(group.members.filter(matches), sortable);
      return shown.length ? gamePortfolioRowHtml(group.row, today) + shown.map((row) => gamePortfolioRowHtml(row, today)).join('') : '';
    }).join('');
    if (!members.length) html = '<div class="vault-empty-hint">NOTHING HELD YET. PICK SOMETHING IN THE MARKET OR THE SHOP, AND BUY IT FROM THE CHART.</div>' + html;
    else if (!html) html = '<div class="vault-empty-hint">NOTHING YOU HOLD MATCHES “' + escapeHtml(query) + '”.</div>';
    html += gamePortfolioRowHtml(portfolio.total, today);
  } else {
    const held = new Set(members.map((row) => row.symbol));
    const rows = gameSortRows(marketRows.filter((row) => row.tab === tab.key && (!GamePage.group || row.group === GamePage.group) && matches(row)),
      { name: (row) => row.name, price: (row) => row.price, day: (row) => row.dayChange, period: (row) => row.periodChange });
    html = rows.map((row) => gameMarketRowHtml(row, held.has(row.symbol), kind)).join('');
    if (!html) html = '<div class="empty-state" style="display:block">NO MATCHES' + (query ? ' FOR “' + escapeHtml(query) + '”' : '') + '.</div>';
  }
  body.innerHTML = html;
  if (members.some((row) => row.kind === 'day')) gameUpdateDayTrades(Date.now(), today);
  if (scrollToSelected) {
    const selectedRow = body.querySelector('.market-row.selected');
    if (selectedRow) body.scrollTop = selectedRow.offsetTop - body.clientHeight / 2 + selectedRow.offsetHeight / 2;
  }
}

// The sort of the screener: a new column sorts biggest first (names A to Z), the same column again turns it around.
function gameSetSort(key) {
  if (GamePage.sortKey === key) GamePage.sortDescending = !GamePage.sortDescending;
  else {
    GamePage.sortKey = key;
    GamePage.sortDescending = key !== 'name';
  }
  gameRenderScreener(false);
}

// Opens a screener tab, remembered for its section. The selection stays when the tab lists it; otherwise a market or
// shop tab picks its first row and the portfolio tab your portfolio as a whole.
function gameSetScreenerTab(key) {
  const tab = GAME_SCREENER_TABS.find((item) => item.key === key);
  if (!tab) return;
  GamePage.screenerTab = key;
  if (tab.section !== 'portfolio') GamePage.sectionTabs[tab.section] = key;
  GamePage.group = '';
  GamePage.sortKey = '';
  GamePage.sortDescending = true;
  if (GamePage.selectedSymbol && gameRowListed(GamePage.selectedSymbol)) {
    gameRenderScreener(true);
    return;
  }
  gameRenderScreener(false);
  const first = key === 'portfolio' ? null : document.querySelector('#vault-table-body .market-row[data-symbol]');
  gameSelect(first ? first.dataset.symbol : null, false);
}

// Shows a symbol in the focus and the ticket (null: your portfolio). `reveal` opens the screener tab that lists it
// when the open one does not.
function gameSelect(symbol, reveal) {
  const asset = gameAssetBySymbol(symbol);
  GamePage.selectedSymbol = asset ? asset.symbol : null;
  history.replaceState(null, '', '#' + (asset ? encodeURIComponent(asset.symbol) : 'portfolio'));
  const desks = gameDesks(asset);
  if (!desks.includes(GamePage.desk)) GamePage.desk = desks[0];
  // The live chart follows the day trade desk while the drawer is open.
  GamePage.chartMode = GamePage.ticketOpen && GamePage.desk === 'day' && gameDayTradable(asset) ? 'live' : 'closes';
  if (reveal && asset && !gameRowListed(asset.symbol)) {
    const held = gamePortfolioMembers().some((row) => row.symbol === asset.symbol);
    const tab = held ? GAME_SCREENER_TABS[0] : gameScreenerTabOf(asset);
    if (tab) {
      GamePage.screenerTab = tab.key;
      if (tab.section !== 'portfolio') GamePage.sectionTabs[tab.section] = tab.key;
      GamePage.group = '';
      GamePage.query = '';
      document.getElementById('vault-search').value = '';
    }
  }
  gameRenderScreener(!!reveal);
  gameRenderPulseMarks();
  gameRenderFocus();
  gameRenderTicket();
}

// Marks the pulse tile of what the focus shows, without drawing the pulse again.
function gameRenderPulseMarks() {
  document.querySelectorAll('#vault-pulse [data-pulse-view]').forEach((tile) => {
    tile.classList.toggle('selected', !GamePage.selectedSymbol && tile.dataset.pulseView === GamePage.overviewView);
  });
}

// The symbol in the address (#NESN.SW), or null for none or #portfolio.
function gameHashSymbol() {
  let symbol = '';
  try {
    symbol = decodeURIComponent(location.hash.slice(1));
  } catch (error) {
    return null;
  }
  return gameAssetBySymbol(symbol) ? symbol : null;
}

// A new period: the pulse, the screener and the focus follow it, without a new replay.
function gameSetPeriod(key) {
  if (!GAME_PERIODS.some((item) => item.key === key)) return;
  GamePage.period = key;
  gameSavePreference('period', key);
  gameRenderHeader();
  if (!GamePage.dayState) return;
  GamePage.netWorthPeriod = GameOverview.period(GamePage.dayState.days, GamePage.game.startCash, gamePeriodBaseDate(key, GamePage.dayDate));
  gameRenderPulse(GamePage.dayState, GamePage.dayDate);
  gameRenderScreener(false);
  gameRenderFocus();
}

// ---------- Focus ----------

function gameDestroyFocusChart() {
  if (GamePage.focusChart) GamePage.focusChart.destroy();
  GamePage.focusChart = null;
}

// Shows the focus chart, or a note in its place.
function gameShowFocusChart(show, emptyText) {
  document.getElementById('vault-focus-chart').style.display = show ? '' : 'none';
  const empty = document.getElementById('vault-focus-chart-empty');
  empty.style.display = show ? 'none' : 'block';
  empty.textContent = show ? '' : emptyText || '';
}

// One figure under the focus chart, with an optional line under it.
function gameFocusStat(label, value, valueClass, title, note) {
  return '<div class="market-stat"' + (title ? ' title="' + escapeHtml(title) + '"' : '') + '><span class="market-stat-label">' + label + '</span>' +
    '<span class="market-stat-value ' + (valueClass || '') + '">' + value + '</span>' + (note ? '<span class="vault-stat-note">' + note + '</span>' : '') + '</div>';
}

// One period of the RETURNS row: it opens that period; a star when it is shorter than the period.
function gameHorizon(key, change, shorterNote) {
  return '<span class="market-horizon' + (key === GamePage.period ? ' active' : '') + '" data-period="' + key + '" title="' + escapeHtml(shorterNote || 'Show ' + key) + '">' +
    '<span class="market-stat-label">' + key + '</span><span class="market-horizon-value ' + gameChangeClass(change) + '">' + gameChangeText(change, 1) + (shorterNote ? '*' : '') + '</span></span>';
}

// The focus: your portfolio when nothing is selected, else the selected asset on daily closes or live today.
function gameRenderFocus() {
  const asset = gameAssetBySymbol(GamePage.selectedSymbol);
  gameRenderFocusActions(asset);
  if (asset && GamePage.chartMode === 'live' && gameDayTradable(asset)) {
    gameRenderLiveFocus(asset, Date.now(), GamePage.dayDate);
    return;
  }
  // The live chart and its buttons are drawn again when the live focus comes back.
  GamePage.dayChartKey = '';
  GamePage.liveToolsKey = '';
  if (asset) gameRenderAssetFocus(asset);
  else gameRenderPortfolioFocus();
}

// Your net worth over the period, in money or as a return against the SMI, four figures and the return over every
// period. The buttons' tooltips say what each line is.
function gameRenderPortfolioFocus() {
  const state = GamePage.dayState;
  const today = GamePage.dayDate;
  const game = GamePage.game;
  const period = GamePage.netWorthPeriod;
  const last = state.days[state.days.length - 1];
  const since = period && period.baseDate ? 'SINCE ' + formatDate(period.baseDate).toUpperCase() : 'SINCE YOU STARTED';
  document.getElementById('vault-focus-head').innerHTML =
    '<div class="market-focus-identity">' +
      '<div class="market-focus-name"><span class="market-badge">ALL</span><span>' + escapeHtml(game.name) + '</span></div>' +
      '<div class="market-focus-meta">YOUR NET WORTH · ' + GameEngine.LOCATIONS[game.location].label + ' · ' + GameEngine.DIFFICULTIES[game.difficulty].label + '</div>' +
    '</div>' +
    '<div class="market-focus-quote">' +
      '<div class="market-focus-price">' + gameMoney(last.netWorth, today) + '</div>' +
      (period ? '<div class="market-focus-change"><span class="' + gameSignClass(period.changeChf) + '">' + gameSignedMoney(period.changeChf, today) + '</span> ' +
        '<span class="market-focus-since">' + GamePage.period + ' · ' + since + '</span></div>' : '') +
    '</div>';
  const view = GamePage.overviewView;
  document.getElementById('vault-focus-tools').innerHTML = '<div class="market-mode">' +
    '<span class="perf-btn' + (view === 'value' ? ' active' : '') + '" data-overview-view="value" title="Your net worth in money. Dashed: the same money put ' +
      'into the SMI on the same days. Dotted: the money you put in, your start cash plus what you saved.">VALUE</span>' +
    '<span class="perf-btn' + (view === 'return' ? ' active' : '') + '" data-overview-view="return" title="Time-weighted from the start of the period: what ' +
      'you saved is left out, so only prices, dividends, fees and taxes count. Dashed: the SMI with its dividends.">RETURN VS SMI</span></div>';
  gameRenderNetWorthChart(period);

  const horizons = GAME_PERIODS.map((item) => {
    const itemPeriod = GameOverview.period(state.days, game.startCash, gamePeriodBaseDate(item.key, today));
    const shorter = item.key !== 'ALL' && !!itemPeriod && !itemPeriod.baseDate;
    return gameHorizon(item.key, itemPeriod ? itemPeriod.timeWeightedReturn : null, shorter ? 'Since you started: the game is younger than ' + item.key : '');
  }).join('');
  const versusSmi = period && period.benchmarkReturn != null ? period.timeWeightedReturn - period.benchmarkReturn : null;
  const totalChange = last.moneyIn > 0 ? last.netWorth / last.moneyIn - 1 : null;
  document.getElementById('vault-focus-stats').innerHTML = '<div class="market-stat-grid vault-stat-grid">' +
    (!period ? '' :
      gameFocusStat('GAINS &amp; LOSSES', gameSignedMoney(period.gainChf, today), gameSignClass(period.gainChf),
        'The change of your net worth over the period without what you saved: prices, dividends, interest, fees and taxes.') +
      gameFocusStat('RETURN', gamePercent(period.timeWeightedReturn), gameSignClass(period.timeWeightedReturn, 4),
        'Time-weighted, day by day, on your whole net worth: what you saved is left out. Cash counts at no return.') +
      gameFocusStat('VS SMI', versusSmi == null ? '—' : gamePercent(versusSmi) + ' PTS', versusSmi == null ? '' : gameSignClass(versusSmi, 4),
        'Your return minus the return of the SMI with its dividends over the same days.')) +
    gameFocusStat('SINCE YOU STARTED', totalChange == null ? '—' : gamePercent(totalChange), totalChange == null ? '' : gameSignClass(totalChange, 4),
      'Your net worth against the money put in: your start cash plus what you saved from your salary.') +
    '</div>' +
    '<div class="market-horizons"><span class="market-horizons-label">RETURNS</span>' + horizons + '</div>';
}

// The bar under the focus head: what you hold of the selected asset (or your cash), and the buttons that open the
// trade drawer at a desk.
function gameRenderFocusActions(asset) {
  const state = GamePage.dayState;
  const today = GamePage.dayDate;
  const button = (desk, label, count) => '<button type="button" class="btn btn-gta btn-sm" data-open-desk="' + desk + '">' + label +
    (count ? '<span class="market-tab-count">' + count + '</span>' : '') + '</button>';
  const bar = document.getElementById('vault-focus-actions');
  if (!asset) {
    bar.innerHTML = '<span class="vault-actions-summary">CASH <strong>' + gameMoney(state.cash, today) + '</strong>' +
      (state.loanChf > 0.005 ? ' · LOMBARD LOAN <strong>' + gameMoney(state.loanChf, today) + '</strong>' : '') + '</span>' +
      '<span class="vault-actions-buttons">' + button('account', 'LOAN &amp; DIVIDENDS') + '</span>';
    return;
  }
  const position = state.positions.find((item) => item.symbol === asset.symbol);
  const short = state.shorts.find((item) => item.symbol === asset.symbol);
  const parts = [];
  if (position) {
    const profitChf = position.valueChf - position.costChf;
    parts.push('YOU HOLD ' + gameHoldingQuantity(position) + ' · <strong>' + gameMoney(position.valueChf, today) + '</strong> <span class="' +
      gameSignClass(profitChf) + '">' + gamePercent(position.costChf ? profitChf / position.costChf : 0) + '</span>');
  }
  if (short) {
    const profitChf = short.soldChf - short.dutyChf - short.valueChf * (1 + GameEngine.stampDutyRate(short));
    parts.push('SHORT ' + gameQuantityWithUnit(short, short.quantity) + ' <span class="' + gameSignClass(profitChf) + '">' + gamePercent(profitChf / short.soldChf) + '</span>');
  }
  const desks = gameDesks(asset);
  bar.innerHTML = '<span class="vault-actions-summary">' + (parts.length ? parts.join(' · ') : 'NOT IN YOUR PORTFOLIO · CASH <strong>' + gameMoney(state.cash, today) + '</strong>') + '</span>' +
    '<span class="vault-actions-buttons">' + button('invest', position || short ? 'BUY &amp; SELL' : 'BUY') +
    (desks.includes('day') ? button('day', 'DAY TRADE', state.dayTrades.filter((trade) => trade.symbol === asset.symbol).length) : '') +
    (desks.includes('options') ? button('options', 'OPTIONS', state.options.filter((option) => option.symbol === asset.symbol).length) : '') + '</span>';
}

// The levels drawn across an asset's chart: what you paid, where you shorted, your open orders and option strikes.
function gameAssetPriceLines(asset, state, today) {
  const shown = (priceChf) => gameDisplayPrice(asset, priceChf, today);
  const lines = [];
  const position = state.positions.find((item) => item.symbol === asset.symbol);
  if (position && position.quantity > 0) lines.push({ label: 'YOU PAID', value: shown(position.costChf / position.quantity), color: GAME_SIDE_COLORS.buy });
  const short = state.shorts.find((item) => item.symbol === asset.symbol);
  if (short) lines.push({ label: 'SHORTED AT', value: shown(short.priceChf), color: GAME_SIDE_COLORS.sell });
  (GamePage.game.orders || []).filter((order) => !order.intraday && order.symbol === asset.symbol).forEach((order) => {
    lines.push({ label: gameOrderLabel(order), value: shown(gameOrderLevel(order, Date.now())), color: GAME_ORDER_LINE_COLOR });
  });
  state.options.filter((option) => option.symbol === asset.symbol).forEach((option) => {
    lines.push({ label: option.kind.toUpperCase() + ' STRIKE', value: shown(option.strike), color: GAME_STRIKE_LINE_COLOR });
  });
  return lines;
}

// Dashed levels across a price chart, each with its label at the left edge.
function gamePriceLinesPlugin(lines) {
  return {
    id: 'gamePriceLines',
    afterDatasetsDraw(chart) {
      const { ctx, chartArea, scales } = chart;
      ctx.save();
      ctx.font = 'bold 10px ' + Chart.defaults.font.family;
      ctx.textBaseline = 'middle';
      lines.forEach((line) => {
        const y = scales.y.getPixelForValue(line.value);
        if (y < chartArea.top || y > chartArea.bottom) return;
        ctx.strokeStyle = line.color;
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(chartArea.left, y);
        ctx.lineTo(chartArea.right, y);
        ctx.stroke();
        ctx.setLineDash([]);
        const width = ctx.measureText(line.label).width + 8;
        ctx.fillStyle = line.color;
        ctx.fillRect(chartArea.left, y - 7, width, 14);
        ctx.fillStyle = '#0a0a0a';
        ctx.fillText(line.label, chartArea.left + 4, y);
      });
      ctx.restore();
    },
  };
}

// High, low, biggest fall from a high and yearly volatility of a price line.
function gameLineStatistics(points) {
  const values = points.map((point) => point.value);
  let peak = values[0];
  let maxDrawdown = 0;
  values.forEach((value) => {
    if (value > peak) peak = value;
    else if (peak > 0) maxDrawdown = Math.max(maxDrawdown, (peak - value) / peak);
  });
  const returns = [];
  for (let index = 1; index < values.length; index++) {
    if (values[index - 1]) returns.push(values[index] / values[index - 1] - 1);
  }
  // Scaled by how many points the line has a year, so sampled and calendar-day lines compare with daily closes.
  const years = points.length > 1 ? GameEngine.daysBetween(points[0].date, points[points.length - 1].date) / 365.25 : 0;
  let volatility = null;
  if (returns.length >= 2 && years > 0) {
    const mean = returns.reduce((total, value) => total + value, 0) / returns.length;
    const variance = returns.reduce((total, value) => total + (value - mean) * (value - mean), 0) / returns.length;
    volatility = Math.sqrt(variance * returns.length / years);
  }
  return { high: Math.max(...values), low: Math.min(...values), maxDrawdown: maxDrawdown, volatility: volatility };
}

// An asset over the period on daily closes: its price with your trades and levels, its figures and its returns.
function gameRenderAssetFocus(asset) {
  const state = GamePage.dayState;
  const today = GamePage.dayDate;
  const line = gameAssetLine(asset, gamePeriodBaseDate(GamePage.period, today), today, 800);
  const points = line.points;
  const first = points[0];
  const last = points[points.length - 1];
  const periodChange = gameLineChange(points);
  const dayChange = gameDayChange(asset, today);
  const quote = GamePage.market.quote(asset.symbol, today);
  const tangible = GameTangibles.isTangible(asset.symbol);
  const unit = gameUnit(asset);
  const priceUnit = GamePage.currency + (unit ? ' / ' + (unit === 'G' ? 'GRAM' : unit) : '');
  const note = tangible ? 'Simulated around a real price, the same for every player. Yours also wears with age.' : '';
  const since = !first ? '' : line.partial ? 'SINCE ITS FIRST CLOSE ' + formatDate(first.date).toUpperCase() : 'SINCE ' + formatDate(first.date).toUpperCase();
  document.getElementById('vault-focus-head').innerHTML =
    '<div class="market-focus-identity">' +
      '<div class="market-focus-name"' + (note ? ' title="' + escapeHtml(note) + '"' : '') + '>' + gameAssetBadge(asset) + '<span>' + escapeHtml(asset.name || asset.symbol) + '</span></div>' +
      '<div class="market-focus-meta">' + escapeHtml(gameAssetKind(asset) + ' · ' + gameAssetSubtitle(asset)) + '</div>' +
    '</div>' +
    '<div class="market-focus-quote">' +
      '<div class="market-focus-price">' + (last ? gamePriceText(last.value) : '—') + ' <small>' + priceUnit + '</small></div>' +
      '<div class="market-focus-change"><span class="' + gameChangeClass(periodChange) + '">' + marketArrow(periodChange) + gameChangeText(periodChange) + '</span> ' +
        '<span class="market-focus-since">' + GamePage.period + ' · ' + since + '</span></div>' +
      '<div class="market-focus-day">1D <span class="' + gameChangeClass(dayChange) + '">' + gameChangeText(dayChange) + '</span> · ' +
        (tangible ? 'PRICE TODAY' : quote ? 'LAST CLOSE ' + formatDate(quote.date).toUpperCase() : 'NO PRICE') + '</div>' +
    '</div>';

  // Your trades in the period as dots (day trades are on the live chart) and your levels as dashed lines.
  const lines = gameAssetPriceLines(asset, state, today);
  const markers = !first ? [] : state.events.filter((event) => event.symbol === asset.symbol && (event.type === 'buy' || event.type === 'sell') &&
    !event.option && !event.intraday && event.date >= first.date).map((event) => ({
    x: event.date, y: gameDisplayPrice(asset, event.priceChf, event.date), side: event.type,
    text: formatDate(event.date) + ': ' + gameTradeVerb(event) + ' ' + gameQuantityWithUnit(event, event.quantity) + ' @ ' + gameMoney(event.priceChf, event.date),
  }));
  document.getElementById('vault-focus-tools').innerHTML = gameDayTradable(asset)
    ? '<div class="market-mode"><span class="perf-btn active" data-chart="closes">DAILY CLOSES</span>' +
      '<span class="perf-btn" data-chart="live" title="Simulated prices while its market is open: a random walk from the last real close, the same for every player.">LIVE TODAY</span></div>'
    : '';
  gameRenderPriceChart(asset, points, lines, markers);

  const stats = document.getElementById('vault-focus-stats');
  const horizons = GAME_PERIODS.map((item) => {
    const horizonLine = gameAssetLine(asset, gamePeriodBaseDate(item.key, today), today, 1);
    return gameHorizon(item.key, gameLineChange(horizonLine.points), horizonLine.partial ? 'Its history is shorter than ' + item.key + ': since its first close' : '');
  }).join('');
  if (points.length < 2) {
    stats.innerHTML = '<div class="market-horizons"><span class="market-horizons-label">RETURNS</span>' + horizons + '</div>';
    return;
  }
  const statistics = gameLineStatistics(points);
  const yearValues = gameAssetLine(asset, GameEngine.addDays(today, -365), today, 400).points.map((point) => point.value);
  const yearLow = Math.min(...yearValues);
  const yearHigh = Math.max(...yearValues);
  let range = '';
  if (yearValues.length > 1 && yearHigh > yearLow) {
    const lastValue = yearValues[yearValues.length - 1];
    const position = Math.max(0, Math.min(100, (lastValue - yearLow) / (yearHigh - yearLow) * 100));
    const fromHigh = lastValue / yearHigh - 1;
    range = '<div class="market-range"><span class="market-stat-label">52-WEEK RANGE · ' + (fromHigh > -0.0005 ? 'AT THE HIGH' : gameChangeText(fromHigh, 1) + ' FROM HIGH') + '</span>' +
      '<div class="market-range-track"><span class="market-range-fill" style="width:' + position.toFixed(1) + '%"></span><span class="market-range-marker" style="left:' + position.toFixed(1) + '%"></span></div>' +
      '<div class="market-range-ends"><span>' + gamePriceText(yearLow) + '</span><span>' + gamePriceText(yearHigh) + '</span></div></div>';
  }
  stats.innerHTML = '<div class="market-stat-grid">' +
    gameFocusStat(GamePage.period + ' HIGH', gamePriceText(statistics.high)) +
    gameFocusStat(GamePage.period + ' LOW', gamePriceText(statistics.low)) +
    gameFocusStat('MAX DRAWDOWN', statistics.maxDrawdown > 0 ? '-' + (statistics.maxDrawdown * 100).toFixed(1) + '%' : '0.0%', statistics.maxDrawdown > 0 ? 'market-down' : '',
      'The biggest fall from a high to a later low in the period.') +
    gameFocusStat('VOLATILITY / YR', statistics.volatility == null ? '—' : (statistics.volatility * 100).toFixed(1) + '%', '',
      'How much the price swings, scaled to a year. The higher, the bumpier.') +
    range + '</div>' +
    '<div class="market-horizons"><span class="market-horizons-label">RETURNS</span>' + horizons + '</div>';
}

// The price line of an asset over the period, green when it ended up, red when down, with your trades as dots and
// your levels as dashed lines.
function gameRenderPriceChart(asset, points, lines, markers) {
  gameDestroyFocusChart();
  const enough = points.length > 1;
  gameShowFocusChart(enough, 'NOT ENOUGH PRICES IN THIS PERIOD.');
  if (!enough) return;
  const values = points.map((point) => point.value);
  const up = values[values.length - 1] >= values[0];
  const color = up ? MARKET_UP_COLOR : MARKET_DOWN_COLOR;
  const channels = up ? '51,255,51' : '255,51,51';
  // The levels widen the scale, so each one is in sight.
  const levels = values.concat(lines.map((item) => item.value), markers.map((marker) => marker.y));
  const unit = gameUnit(asset);
  const priceUnit = ' ' + GamePage.currency + (unit ? ' / ' + unit : '');
  const markerDataset = (label, side) => ({
    type: 'scatter', label: label, data: markers.filter((marker) => marker.side === side), order: -1, pointStyle: 'circle', pointRadius: 5, pointHoverRadius: 7,
    backgroundColor: GAME_SIDE_COLORS[side], borderColor: '#0a0a0a', borderWidth: 2, pointHoverBackgroundColor: GAME_SIDE_COLORS[side], pointHoverBorderColor: '#0a0a0a',
  });
  const longPeriod = GameEngine.daysBetween(points[0].date, points[points.length - 1].date) > 370;
  GamePage.focusChart = new Chart(document.getElementById('vault-focus-chart'), {
    type: 'line',
    data: {
      datasets: [
        {
          label: 'PRICE', data: points.map((point) => ({ x: point.date, y: point.value })), borderColor: color, borderWidth: 1.8, pointRadius: 0, pointHoverRadius: 3,
          tension: 0.15, fill: 'start',
          backgroundColor: (context) => {
            const area = context.chart.chartArea;
            if (!area) return 'transparent';
            const gradient = context.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
            gradient.addColorStop(0, 'rgba(' + channels + ',0.22)');
            gradient.addColorStop(1, 'rgba(' + channels + ',0)');
            return gradient;
          },
        },
        markerDataset('BUY', 'buy'),
        markerDataset('SELL', 'sell'),
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'nearest', axis: 'x', intersect: false },
      plugins: {
        legend: { display: false },
        marketBaseline: { value: values[0] },
        tooltip: {
          displayColors: false,
          callbacks: {
            title: (items) => (items.length && !items[0].raw.text ? formatDate(String(items[0].raw.x).slice(0, 10)) : ''),
            label: (item) => item.raw.text || gamePriceText(item.parsed.y) + priceUnit + '  (' + gameChangeText(item.parsed.y / values[0] - 1) + ')',
          },
        },
      },
      scales: {
        x: {
          type: 'time', time: { tooltipFormat: 'dd LLL yyyy', displayFormats: { day: 'dd LLL', week: 'dd LLL', month: longPeriod ? 'LLL yy' : 'dd LLL' } },
          ticks: Object.assign({}, MARKET_AXIS_TICKS, { maxRotation: 0, autoSkip: true, maxTicksLimit: 7 }), grid: { color: '#1c1c1c' },
        },
        y: {
          position: 'right', suggestedMin: Math.min(...levels), suggestedMax: Math.max(...levels),
          ticks: Object.assign({}, MARKET_AXIS_TICKS, { callback: (value) => marketFormatAxisPrice(value) }), grid: { color: '#1c1c1c' },
        },
      },
    },
    plugins: [marketBaselinePlugin, gamePriceLinesPlugin(lines)],
  });
}

// The live focus's buttons: back to daily closes and the zoom. Drawn again only when the zoom changes, so a hover
// or a click on them survives the tick.
function gameRenderLiveTools() {
  const key = 'live|' + GamePage.dayZoom;
  if (GamePage.liveToolsKey === key) return;
  GamePage.liveToolsKey = key;
  document.getElementById('vault-focus-tools').innerHTML =
    '<div class="market-mode"><span class="perf-btn" data-chart="closes">DAILY CLOSES</span>' +
    '<span class="perf-btn active" data-chart="live" title="Simulated live prices: a random walk from the last real close, the same for every player. ' +
      'Dots and dashed lines: your day trades today.">LIVE TODAY</span></div>' +
    '<div class="market-mode">' + Object.keys(GAME_DAY_ZOOMS).map((zoom) =>
      '<span class="perf-btn' + (zoom === GamePage.dayZoom ? ' active' : '') + '" data-day-zoom="' + zoom + '">' + zoom + '</span>').join('') + '</div>';
}

// A day-tradable asset at its simulated price today, drawn again every second: the head and the session's figures;
// the chart only when the price steps.
function gameRenderLiveFocus(asset, nowMs, today) {
  const day = gameTradingDay(asset, today);
  const marketKey = gameDayMarket(asset);
  const open = !!day && GameIntraday.isOpen(day.session, nowMs);
  const next = GameIntraday.currentOrNextSession(marketKey, nowMs);
  const opensText = next ? 'OPENS ' + new Date(next.opensAt).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }).toUpperCase() +
    ', IN ' + gameDuration(Date.parse(next.opensAt) - nowMs) : '';
  const status = open ? '<span class="game-pos">OPEN</span> · CLOSES IN ' + gameDuration(Date.parse(day.session.closesAt) - nowMs)
    : '<span class="game-neg">CLOSED</span>' + (opensText ? ' · ' + opensText : '');
  const unit = gameUnit(asset);
  const started = !!day && nowMs >= Date.parse(day.session.opensAt);
  let quote = '<div class="market-focus-price">—</div><div class="market-focus-day">' + (day ? 'THE MARKET OPENS AT ' + gameClock(day.session.opensAt) : 'NO SIMULATED PRICE TODAY') + '</div>';
  let stats = '';
  if (started) {
    const closesMs = Date.parse(day.session.closesAt);
    const priceChf = GameIntraday.priceAt(day, nowMs);
    // The change over the chosen zoom, up to now or the close; DAY and windows reaching back past the open use the last close.
    const windowMs = GAME_DAY_ZOOMS[GamePage.dayZoom];
    const referenceChf = windowMs ? GameIntraday.priceAt(day, Math.min(nowMs, closesMs) - windowMs) : day.anchorPriceChf;
    const change = priceChf / referenceChf - 1;
    const sinceClose = priceChf / day.anchorPriceChf - 1;
    const sessionPrices = day.prices.slice(0, GameIntraday.stepAt(day, nowMs) + 1);
    quote = '<div class="market-focus-price">' + gamePriceText(priceChf * gameCurrencyScale(today)) + ' <small>' + GamePage.currency + (unit ? ' / ' + unit : '') + '</small></div>' +
      '<div class="market-focus-change"><span class="' + gameChangeClass(change) + '">' + marketArrow(change) + gameChangeText(change) + '</span> ' +
        '<span class="market-focus-since">' + (windowMs ? 'IN THE LAST ' + GamePage.dayZoom : 'SINCE THE LAST CLOSE') + '</span></div>' +
      '<div class="market-focus-day">LAST CLOSE ' + gameMoney(day.anchorPriceChf, today) + (nowMs >= closesMs ? ' · FINAL PRICE TODAY' : '') + '</div>';
    stats = '<div class="market-stat-grid">' +
      gameFocusStat('SESSION HIGH', gameMoney(Math.max(...sessionPrices), today)) +
      gameFocusStat('SESSION LOW', gameMoney(Math.min(...sessionPrices), today)) +
      gameFocusStat('SINCE LAST CLOSE', gameChangeText(sinceClose), gameChangeClass(sinceClose)) +
      gameFocusStat('SESSION', gameClock(day.session.opensAt) + '–' + gameClock(day.session.closesAt), '', 'Your local time. Open day trades are reverted at the close.',
        open ? 'CLOSES IN ' + gameDuration(closesMs - nowMs) : 'CLOSED') +
      '</div>';
  }
  document.getElementById('vault-focus-head').innerHTML =
    '<div class="market-focus-identity">' +
      '<div class="market-focus-name">' + gameAssetBadge(asset) + '<span>' + escapeHtml(asset.name || asset.symbol) + '</span></div>' +
      '<div class="market-focus-meta">LIVE TODAY · ' + escapeHtml(GameIntraday.MARKETS[marketKey].label) + ' · ' + status + '</div>' +
    '</div>' +
    '<div class="market-focus-quote">' + quote + '</div>';
  gameRenderLiveTools();
  gameRenderDayChart(day, nowMs, today, day ? (opensText || 'THE MARKET IS CLOSED.') : 'NO SIMULATED PRICES TODAY: THE MARKET IS CLOSED. ' + opensText);
  document.getElementById('vault-focus-stats').innerHTML = stats;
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

// ---------- Ticket ----------

// The drawer's desks: YOUR ACCOUNT for your portfolio, BUY & SELL for everything you can buy, and DAY TRADE and
// OPTIONS where they are offered.
function gameDesks(asset) {
  if (!asset) return ['account'];
  return ['invest'].concat(gameDayTradable(asset) ? ['day'] : [], gameOptionable(asset) ? ['options'] : []);
}

// Opens a desk. The day trade desk trades at the live price, so the focus shows it; the other desks trade on closes.
function gameSetDesk(desk) {
  GamePage.desk = desk;
  GamePage.chartMode = desk === 'day' ? 'live' : 'closes';
  gameRenderFocus();
  gameRenderTicket();
}

// Opens the trade drawer at a desk.
function gameOpenTicket(desk) {
  gameSetDesk(desk);
  bootstrap.Offcanvas.getOrCreateInstance(document.getElementById('vault-drawer')).show();
}

// The trade drawer for the selected asset (or your account): its title, desks, your cash and the open desk; the
// other desks are not drawn. A single desk needs no tabs.
function gameRenderTicket() {
  const state = GamePage.dayState;
  const today = GamePage.dayDate;
  const asset = gameAssetBySymbol(GamePage.selectedSymbol);
  const desks = gameDesks(asset);
  if (!desks.includes(GamePage.desk)) GamePage.desk = desks[0];
  const desk = GamePage.desk;
  const counts = {
    day: state.dayTrades.length,
    options: asset ? state.options.filter((option) => option.symbol === asset.symbol).length : 0,
  };
  document.getElementById('vault-drawer-title').innerHTML = asset
    ? gameAssetBadge(asset) + '<span>' + escapeHtml(asset.name || asset.symbol) + '</span>'
    : '<span class="market-badge">ALL</span><span>YOUR ACCOUNT</span>';
  const tabs = document.getElementById('vault-desks');
  tabs.hidden = desks.length < 2;
  tabs.innerHTML = desks.length < 2 ? '' : desks.map((name) => '<button type="button" class="market-tab' + (name === desk ? ' active' : '') + '" data-desk="' + name + '">' +
    GAME_DESKS[name] + (counts[name] ? '<span class="market-tab-count">' + counts[name] + '</span>' : '') + '</button>').join('');
  document.getElementById('vault-ticket-cash').innerHTML = '<span>CASH</span><strong>' + gameMoney(state.cash, today) + '</strong>';
  Object.keys(GAME_DESKS).forEach((name) => { document.getElementById('vault-desk-' + name).hidden = name !== desk; });
  if (desk === 'account') gameRenderAccountDesk(state, today);
  else if (desk === 'invest') {
    gameRenderInvestHeld(state, today, asset);
    gameRenderBuyForm(state);
  } else if (desk === 'day') gameRenderDayDesk(state, today);
  else {
    gameRenderOptions(state, today);
    gameRenderOptionsForm(state);
  }
}

// Nothing selected: the Lombard loan and how dividends are paid.
function gameRenderAccountDesk(state, today) {
  gameRenderLoan(state, today);
  const reinvesting = GameEngine.reinvestsOn(GamePage.game, today);
  document.getElementById('vault-dividends-now').textContent = reinvesting ? 'REINVESTED' : 'PAID IN CASH';
  const button = document.getElementById('game-reinvest-btn');
  button.textContent = reinvesting ? 'PAY THEM IN CASH FROM TODAY' : 'REINVEST THEM FROM TODAY';
  button.setAttribute('aria-pressed', String(reinvesting));
}

// What you hold of the asset on the invest desk: the holding, the short and their open orders, each with its buttons.
function gameRenderInvestHeld(state, today, asset) {
  const position = state.positions.find((item) => item.symbol === asset.symbol);
  const short = state.shorts.find((item) => item.symbol === asset.symbol);
  const orders = (GamePage.game.orders || []).filter((order) => !order.intraday && order.symbol === asset.symbol);
  document.getElementById('vault-invest-held').innerHTML = (position ? gameHoldingBlock(position, today) : '') +
    (short ? gameShortBlock(short, today) : '') + gameOrdersBlock(orders, today);
}

// Under a holding with units bought less than six months ago: when they can be sold without a quick sale.
function gameWaitLine(position, today) {
  const holding = GameEngine.holdingWaits(position, today);
  if (!holding.waits.length) return '';
  const first = formatDate(holding.waits[0].date);
  const last = formatDate(holding.waits[holding.waits.length - 1].date);
  const text = holding.safeQuantity > 0
    ? gameHoldingQuantity(Object.assign({}, position, { quantity: holding.safeQuantity })) + ' SAFE TO SELL · ALL FROM ' + last
    : 'SAFE TO SELL FROM ' + first + (last !== first ? ' · ALL FROM ' + last : '');
  return '<span class="vault-wait game-warn" title="Sell before then and it is a sale held under 6 months: one is enough to put your tax status ' +
    'under review this year. Sales take the oldest units first.">' + text + '</span>';
}

// A holding on the invest desk: its figures and SELL buttons (whole units for real assets, never half a car).
function gameHoldingBlock(position, today) {
  const symbol = escapeHtml(position.symbol);
  const unit = gameUnit(position);
  const perUnit = unit ? ' / ' + unit : '';
  const profitChf = position.valueChf - position.costChf;
  const row = gamePortfolioMembers().find((member) => member.kind === 'position' && member.symbol === position.symbol);
  const rows = [
    ['QUANTITY', gameHoldingQuantity(position)],
    ['PRICE', gameMoney(position.unitValueChf, today) + perUnit],
    ['YOU PAID', gameMoney(position.quantity ? position.costChf / position.quantity : 0, today) + perUnit],
    ['VALUE', '<strong>' + gameMoney(position.valueChf, today) + '</strong>'],
  ];
  if (row) {
    const todayRate = gameRowTodayRate(row);
    rows.push(['TODAY', '<span class="' + gameSignClass(row.todayChf) + '">' + gameSignedMoney(row.todayChf, today) + ' · ' + gamePercent(todayRate || 0) + '</span>']);
  }
  rows.push(['P&amp;L', '<span class="' + gameSignClass(profitChf) + '">' + gameSignedMoney(profitChf, today) + ' · ' + gamePercent(position.costChf ? profitChf / position.costChf : 0) + '</span>']);
  if (position.mortgageChf > 0) rows.push(['MORTGAGE', '<span class="game-neg">-' + gameMoney(position.mortgageChf, today) + '</span>']);
  const partialSell = GameEngine.isTangible(position.class)
    ? '<button class="btn btn-gta btn-sm game-sell" data-symbol="' + symbol + '" data-quantity="1">SELL 1</button>'
    : '<button class="btn btn-gta btn-sm game-sell-order" data-symbol="' + symbol + '" title="Stop-loss, trailing stop or limit sell">ORDER</button>' +
      '<button class="btn btn-gta btn-sm game-sell" data-symbol="' + symbol + '" data-fraction="0.5">SELL 50%</button>';
  return '<div class="vault-block"><div class="vault-block-title"><span>YOU HOLD</span>' +
    (position.lots.length ? '<span class="game-dim">SINCE ' + formatDate(position.lots[0].date).toUpperCase() + '</span>' : '') + '</div>' +
    gamePreviewTable(rows) + gameWaitLine(position, today) +
    '<div class="vault-block-actions">' + partialSell +
    '<button class="btn btn-gta btn-sm btn-danger-del game-sell" data-symbol="' + symbol + '" data-fraction="1">SELL ALL</button></div></div>';
}

// A short on the invest desk: what buying it back costs and gains, and its BUY BACK buttons.
function gameShortBlock(short, today) {
  const symbol = escapeHtml(short.symbol);
  const profitChf = short.soldChf - short.dutyChf - short.valueChf * (1 + GameEngine.stampDutyRate(short));
  const buybackPriceChf = short.heldChf / GameEngine.SHORT_MAINTENANCE / short.quantity;
  return '<div class="vault-block"><div class="vault-block-title"><span>YOU SHORTED</span><span class="game-dim">BORROW FEE ' +
    gameRate(GameEngine.SHORT_BORROW_FEE_RATE) + ' A YEAR</span></div>' +
    gamePreviewTable([
      ['QUANTITY', gameQuantityWithUnit(short, short.quantity)],
      ['PRICE', gameMoney(short.valueChf / short.quantity, today)],
      ['SHORTED AT', gameMoney(short.priceChf, today)],
      ['TO BUY BACK', '<strong>' + gameMoney(short.valueChf, today) + '</strong>'],
      ['P&amp;L', '<span class="' + gameSignClass(profitChf) + '">' + gameSignedMoney(profitChf, today) + ' · ' + gamePercent(profitChf / short.soldChf) + '</span>'],
      ['BANK BUYS BACK AT', gameMoney(buybackPriceChf, today)],
    ]) +
    '<p class="game-note">THE SALE AMOUNT AND HALF OF IT AGAIN ARE HELD AS COLLATERAL. THE DIVIDENDS GO TO THE LENDER.</p>' +
    '<div class="vault-block-actions"><button class="btn btn-gta btn-sm game-cover" data-symbol="' + symbol + '" data-fraction="0.5">BUY BACK 50%</button>' +
    '<button class="btn btn-gta btn-sm btn-danger-del game-cover" data-symbol="' + symbol + '" data-fraction="1">BUY BACK ALL</button></div></div>';
}

// What an order buys or sells: an amount, units, or a share of a holding or of a day trade.
function gameOrderSize(order, today) {
  if (order.fraction != null) {
    return (order.fraction >= 1 ? 'ALL' : Math.round(order.fraction * 100) + '%') +
      (order.lotAt ? ' OF THE ' + gameClock(order.lotAt) + (order.side === 'buy' ? ' SHORT' : ' BUY') : '');
  }
  return order.quantity != null ? gameQuantityWithUnit(order, order.quantity) : gameMoney(order.amountChf, today);
}

// The asset's open orders on the invest desk, each with its CANCEL button.
function gameOrdersBlock(orders, today) {
  if (!orders.length) return '';
  return '<div class="vault-block"><div class="vault-block-title"><span>OPEN ORDERS · ' + orders.length + '</span><span class="game-dim">ON DAILY CLOSES</span></div>' +
    orders.map((order) => {
      const unit = gameUnit(order);
      return '<div class="vault-order"><span>' + gameOrderLabel(order) + ' · ' + gameOrderSize(order, today) + '</span>' +
        '<button class="btn btn-gta btn-sm btn-danger-del game-order-cancel" data-order="' + escapeHtml(order.at) + '">CANCEL</button>' +
        '<small>' + (order.type === 'trail' ? 'TRAILS ' + gameRate(order.trailPercent) + ' · ' : '') + gameOrderCondition(order) + ' ' +
          gameMoney(gameOrderLevel(order, Date.now()), today) + (unit ? ' / ' + unit : '') + '</small></div>';
    }).join('') + '</div>';
}

// The day trade desk's form: the market's status, the cost preview and the button, from the live price now. The
// preview uses the last replay's cash; the trade itself checks again.
function gameRenderDayTicket(nowMs, today) {
  const asset = gameDayAsset();
  if (!asset) return;
  const day = gameTradingDay(asset, today);
  const open = !!day && GameIntraday.isOpen(day.session, nowMs);
  const marketKey = gameDayMarket(asset);
  const next = GameIntraday.currentOrNextSession(marketKey, nowMs);
  document.getElementById('game-day-quote').innerHTML = escapeHtml(GameIntraday.MARKETS[marketKey].label) + ' · ' + (open
    ? '<span class="game-pos">OPEN</span> · CLOSES IN ' + gameDuration(Date.parse(day.session.closesAt) - nowMs) +
      '<br>LIVE PRICE <strong>' + gameMoney(GameIntraday.priceAt(day, nowMs), today) + '</strong>'
    : '<span class="game-neg">CLOSED</span>' + (next ? ' · OPENS ' + new Date(next.opensAt).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }).toUpperCase() +
      ', IN ' + gameDuration(Date.parse(next.opensAt) - nowMs) : ''));

  const byQuantity = GamePage.dayMode === 'quantity';
  const value = Number(document.getElementById('game-day-amount').value);
  gamePressed('data-day-mode', GamePage.dayMode);
  document.querySelectorAll('[data-day-preset]').forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.dayPreset) === value)));
  const assetUnit = gameUnit(asset);
  document.getElementById('game-day-amount-label').textContent = byQuantity ? 'QUANTITY' + (assetUnit ? ' (' + assetUnit + ')' : '') : 'AMOUNT (CHF)';
  // A limit order is previewed at its limit price: a buy below the live price, a short sale above it.
  const short = GamePage.dayDirection === 'short';
  const limit = GamePage.dayKind === 'limit';
  const limitChf = Number(document.getElementById('game-day-limit').value);
  const atLimit = limit ? ' AT THE LIMIT' : '';
  gamePressed('data-day-direction', GamePage.dayDirection);
  gamePressed('data-day-kind', GamePage.dayKind);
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
}

// The live price, value, P&L and time left of every open day trade, wherever it is shown (data-day-lot): the
// ticket's blocks and the portfolio's rows.
function gameUpdateDayTrades(nowMs, today) {
  if (!GamePage.dayState) return;
  GamePage.dayState.dayTrades.forEach((position) => {
    const positionDay = gameTradingDay(position, today);
    if (!positionDay) return;
    const priceChf = GameIntraday.priceAt(positionDay, nowMs);
    const valueChf = position.quantity * priceChf;
    // A short gains what it got (its amount less the duty paid) minus the buyback with its duty.
    const dutyRate = GameEngine.stampDutyRate(position);
    const profitChf = position.short ? 2 * position.amountChf - position.costChf - valueChf * (1 + dutyRate) : valueChf * (1 - dutyRate) - position.costChf;
    const profitRate = position.costChf ? profitChf / position.costChf : 0;
    const unit = gameUnit(position);
    document.querySelectorAll('[data-day-lot="' + CSS.escape(position.at) + '"]').forEach((element) => {
      const fill = (name, html, className) => {
        const cell = element.querySelector('[data-day-cell="' + name + '"]');
        if (!cell) return;
        cell.innerHTML = html;
        if (className != null) cell.className = className;
      };
      fill('price', gameMoney(priceChf, today) + (unit ? ' / ' + unit : ''));
      fill('value', gameMoney(valueChf, today));
      fill('closes', gameDuration(Date.parse(position.closesAt) - nowMs));
      fill('profit', gameSignedMoney(profitChf, today) + ' · ' + gamePercent(profitRate), gameSignClass(profitChf));
      fill('row-value', gameCellMoney(valueChf, today));
      fill('row-profit', gamePercent(profitRate), 'market-number market-number-strong ' + gameSignClass(profitChf));
    });
  });
}

// Presses the toggle button of every element with `attribute` whose value is `value`.
function gamePressed(attribute, value) {
  document.querySelectorAll('[' + attribute + ']').forEach((button) => button.setAttribute('aria-pressed', String(button.getAttribute(attribute) === String(value))));
}

// The details card's tabs, with the number of open orders, and its open panel.
function gameRenderDetailTabs() {
  const counts = { orders: (GamePage.game.orders || []).length };
  document.getElementById('vault-detail-tabs').innerHTML = GAME_DETAIL_TABS.map((tab) => '<button type="button" class="market-tab' +
    (tab.key === GamePage.detailTab ? ' active' : '') + '" data-detail-tab="' + tab.key + '">' + tab.label +
    (counts[tab.key] ? '<span class="market-tab-count">' + counts[tab.key] + '</span>' : '') + '</button>').join('');
  document.querySelectorAll('[data-detail-panel]').forEach((panel) => { panel.hidden = panel.dataset.detailPanel !== GamePage.detailTab; });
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

// The asset of the buy and sell desk: the selected one.
function gameSelectedAsset() {
  return gameAssetBySymbol(GamePage.selectedSymbol);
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

// The invest desk's order form for the selected asset: what it can do (shorts for stocks and ETFs, limit orders for
// market assets, whole units for real assets), the cost preview and what owning it costs.
function gameRenderBuyForm(state) {
  const today = todayIsoDate();
  if (!state) state = GamePage.dayState;
  const asset = gameSelectedAsset();
  if (!asset) return;
  const mode = gameBuyMode(asset);
  const wholeUnits = GameEngine.isTangible(asset.class);
  const preciousMetal = !!GameTangibles.PRECIOUS_METALS[asset.symbol];
  document.getElementById('game-mode-toggle').style.display = wholeUnits ? 'none' : '';
  gamePressed('data-buy-mode', mode);
  document.getElementById('game-amount').step = wholeUnits ? '1' : 'any';
  document.getElementById('game-unit').style.display = preciousMetal && mode === 'quantity' ? '' : 'none';
  document.getElementById('game-down-wrap').style.display = asset.class === 'house' ? '' : 'none';
  const unit = gameUnit(asset);
  document.getElementById('game-amount-label').textContent = mode === 'amount' ? 'AMOUNT (CHF)'
    : preciousMetal ? 'QUANTITY' : 'QUANTITY (' + (unit || 'UNITS') + ')';
  // Only stocks and ETFs can be shorted, at the last close; cars, watches, art and houses are bought now only.
  const canShort = asset.class === 'stock' || asset.class === 'etf';
  const short = canShort && GamePage.buyDirection === 'short';
  const limit = !wholeUnits && !short && GamePage.buyKind === 'limit';
  document.getElementById('game-direction-toggle').style.display = canShort ? '' : 'none';
  gamePressed('data-buy-direction', short ? 'short' : 'long');
  document.getElementById('game-kind-toggle').style.display = wholeUnits || short ? 'none' : '';
  gamePressed('data-buy-kind', limit ? 'limit' : 'now');
  document.getElementById('game-limit-wrap').style.display = limit ? '' : 'none';
  document.getElementById('game-limit-label').textContent = 'LIMIT PRICE (CHF' + (unit ? ' PER ' + (unit === 'G' ? 'GRAM' : unit) : '') + ')';
  document.getElementById('game-buy-btn').textContent = short ? 'SHORT' : limit ? 'PLACE LIMIT ORDER' : 'BUY';

  const quote = GamePage.market.quote(asset.symbol, today);
  document.getElementById('vault-invest-title').innerHTML = '<span>' + (short ? 'NEW SHORT SALE' : limit ? 'NEW LIMIT ORDER' : 'NEW ORDER') + '</span>' +
    '<span class="game-dim">' + (!quote ? 'NO PRICE' : gameMoney(quote.priceChf, today) + (unit ? ' / ' + (unit === 'G' ? 'GRAM' : unit) : '') + ' · ' +
      (wholeUnits ? 'TODAY' : 'CLOSE ' + formatDateShort(quote.date).toUpperCase())) + '</span>';
  document.getElementById('game-details').innerHTML = !quote ? '' : '<table class="w-100 game-details-table"><tbody>' +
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
  GamePage.dayState = state;
  GamePage.dayDate = today;
  GamePage.netWorthPeriod = GameOverview.period(state.days, GamePage.game.startCash, gamePeriodBaseDate(GamePage.period, today));
  GamePage.portfolio = gamePortfolioRows(state, today);
  gameRenderPulse(state, today);
  gameRenderScreener(false);
  // A replay can add or revert day trades: the live chart is drawn again with their dots.
  GamePage.dayChartKey = '';
  gameRenderFocus();
  gameRenderTicket();
  gameRenderBalance(state, today);
  gamePressed('data-allocation-lens', GamePage.allocationLens);
  gameRenderAllocation(state, today);
  gameRenderInvestments(state, today);
  gameRenderMonths(state);
  gameRenderOrders(today);
  gameRenderBudget(state, today);
  gameRenderCosts(state, today);
  gameRenderHistory(state);
  gameRenderDetailTabs();
  gameSettleOrders();
}

// Saves a trade from the rules and draws the board again; returns whether it was made.
async function gameTrade(trade) {
  if (trade.error) { gameToast(trade.error); return false; }
  GamePage.game.trades.push(trade);
  try {
    await gameWriteCurrent();
  } catch (error) {
    // Keep the page in line with the file: a trade that is not saved did not happen.
    GamePage.game.trades.pop();
    gameToast('COULD NOT SAVE, TRADE CANCELLED: ' + (error.message || error));
    return false;
  }
  if (trade.side === 'borrow' || trade.side === 'repay') gameToast((trade.side === 'borrow' ? 'BORROWED ' : 'PAID BACK ') + gameMoney(trade.amountChf));
  else {
    gameToast((trade.intraday ? 'DAY TRADE: ' : '') + gameTradeVerb(trade) + ' ' + (trade.option
      ? gameQuantity(trade.quantity) + ' ' + trade.option.kind.toUpperCase() + 'S ON ' + trade.name : gameQuantityWithUnit(trade, trade.quantity) + ' ' + trade.name));
  }
  gameRender();
  return true;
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

// The asset of the day trade desk: the selected one, when it can be day traded.
function gameDayAsset() {
  const asset = gameAssetBySymbol(GamePage.selectedSymbol);
  return gameDayTradable(asset) ? asset : null;
}

// The day trade desk: every open day trade (they are reverted at the close, so all are shown, the selected asset's
// first), the new trade form and what closed day trades made. Live figures are filled in by gameDayTick.
function gameRenderDayDesk(state, today) {
  const asset = gameDayAsset();
  const profitChf = state.dayTradeProfitChf;
  document.getElementById('game-day-summary').innerHTML = 'CLOSED DAY TRADES, ALL TIME <span class="' + gameSignClass(profitChf) + '">' +
    gameSignedMoney(profitChf, today) + '</span>';
  const trades = state.dayTrades.slice().sort((first, second) => Number(!!asset && second.symbol === asset.symbol) - Number(!!asset && first.symbol === asset.symbol));
  document.getElementById('game-day-positions').innerHTML = !trades.length ? '<div class="game-dim mb-3">NO OPEN DAY TRADES.</div>'
    : '<div class="vault-section-title"><span>OPEN DAY TRADES · ' + trades.length + '</span><span class="game-dim">P&amp;L IF CLOSED NOW, AFTER DUTY</span></div>' +
      trades.map((position) => {
        const symbol = escapeHtml(position.symbol);
        const at = escapeHtml(position.at);
        const unit = gameUnit(position);
        const mine = !!asset && position.symbol === asset.symbol;
        return '<div class="vault-block' + (mine ? ' vault-block-selected' : '') + '" data-day-lot="' + at + '">' +
          '<div class="vault-block-title">' + (mine ? '<span>' + escapeHtml(position.name) + '</span>'
            : '<button type="button" class="vault-link" data-pick-symbol="' + symbol + '">' + escapeHtml(position.name) + '</button>') +
            '<span class="game-dim">' + (position.short ? '<span class="game-neg">SHORTED</span> ' : 'BOUGHT ') + gameClock(position.at) + '</span></div>' +
          gamePreviewTable([
            ['QUANTITY', gameQuantityWithUnit(position, position.quantity)],
            [position.short ? 'SOLD AT' : 'PAID', gameMoney(position.priceChf, today) + (unit ? ' / ' + unit : '')],
            ['PRICE NOW', '<span data-day-cell="price"></span>'],
            ['VALUE', '<span data-day-cell="value"></span>'],
            ['P&amp;L', '<span data-day-cell="profit"></span>'],
            ['CLOSES IN', '<span data-day-cell="closes"></span> <span class="game-dim">AT ' + gameClock(position.closesAt) + '</span>'],
          ]) +
          '<div class="vault-block-actions"><button class="btn btn-gta btn-sm game-day-order" data-symbol="' + symbol + '" data-lot="' + at + '" title="Stop-loss, trailing stop or take profit">ORDER</button>' +
          '<button class="btn btn-gta btn-sm game-day-close" data-lot="' + at + '" data-fraction="0.5">CLOSE 50%</button>' +
          '<button class="btn btn-gta btn-sm btn-danger-del game-day-close" data-lot="' + at + '" data-fraction="1">CLOSE ALL</button></div></div>';
      }).join('');
  const nowMs = Date.now();
  gameRenderDayTicket(nowMs, today);
  gameUpdateDayTrades(nowMs, today);
}

// The asset's simulated price line today in the focus, from the open to now, in the display currency, with this
// asset's day trades; drawn again only when the price steps. `emptyText` stands in for it before the open.
function gameRenderDayChart(day, nowMs, today, emptyText) {
  const step = day && nowMs >= Date.parse(day.session.opensAt) ? GameIntraday.stepAt(day, nowMs) : -1;
  const key = [day ? day.symbol + '|' + day.session.date : '', step, GamePage.currency, GamePage.dayZoom].join('|');
  if (key === GamePage.dayChartKey) return;
  GamePage.dayChartKey = key;
  gameDestroyFocusChart();
  gameShowFocusChart(step >= 0, emptyText);
  if (step < 0) return;
  const scale = gameCurrencyScale(today);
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
        ctx.strokeStyle = GAME_SIDE_COLORS[event.type];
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
        ctx.fillStyle = GAME_SIDE_COLORS[event.type];
        ctx.fillRect(x, y, width, height);
        ctx.fillStyle = '#0a0a0a';
        ctx.fillText(text, x + 4, y + height / 2);
      });
      ctx.restore();
    },
  };
  // Green when the price is above the last close, red below, as on Wall Street.
  const up = day.prices[step] >= day.anchorPriceChf;
  const color = up ? MARKET_UP_COLOR : MARKET_DOWN_COLOR;
  const channels = up ? '51,255,51' : '255,51,51';
  GamePage.focusChart = new Chart(document.getElementById('vault-focus-chart'), {
    type: 'line',
    data: {
      datasets: [
        {
          label: 'PRICE', data: points, borderColor: color, pointRadius: 0, borderWidth: 1.8, fill: 'start',
          backgroundColor: (context) => {
            const area = context.chart.chartArea;
            if (!area) return 'transparent';
            const gradient = context.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
            gradient.addColorStop(0, 'rgba(' + channels + ',0.18)');
            gradient.addColorStop(1, 'rgba(' + channels + ',0)');
            return gradient;
          },
        },
        markerDataset('BUY', markers('buy'), GAME_SIDE_COLORS.buy),
        markerDataset('SELL', markers('sell'), GAME_SIDE_COLORS.sell),
      ],
    },
    plugins: [tradeLines, marketBaselinePlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'nearest', axis: 'x', intersect: false },
      scales: {
        x: {
          type: 'time', min: minMs, max: maxMs, time: { tooltipFormat: 'HH:mm:ss', displayFormats: { minute: 'HH:mm', hour: 'HH:mm' } },
          grid: { color: '#1c1c1c' }, ticks: Object.assign({}, MARKET_AXIS_TICKS, { maxTicksLimit: 8, maxRotation: 0 }),
        },
        // Room above and below the price for the BUY and SELL tags.
        y: { position: 'right', grace: tradesShown.length ? '15%' : 0, grid: { color: '#1c1c1c' }, ticks: Object.assign({}, MARKET_AXIS_TICKS, { callback: (value) => marketFormatAxisPrice(value) }) },
      },
      plugins: {
        legend: { display: false },
        // The dashed level of the last close: above it the day is up.
        marketBaseline: { value: day.anchorPriceChf * scale },
        tooltip: { displayColors: false, callbacks: { label: (item) => item.raw.text || gameCurrencySymbol() + ' ' + gamePriceText(item.parsed.y) } },
      },
    },
  });
}

// Every second: open day trades' figures, the live focus and the day trade desk. A new day, or an open trade's market
// closing, replays the game so reverted trades give their cash back.
function gameDayTick() {
  if (!GamePage.game || GamePage.view !== 'board' || !GamePage.dayState) return;
  const nowMs = Date.now();
  const today = new Date(nowMs).toISOString().slice(0, 10);
  if (today !== GamePage.dayDate || GamePage.dayState.dayTrades.some((position) => nowMs >= Date.parse(position.closesAt))) { gameRender(); return; }
  // The live price moves every step, so day orders are checked every second.
  if ((GamePage.game.orders || []).some((order) => order.intraday)) gameSettleOrders();
  gameUpdateDayTrades(nowMs, today);
  const asset = gameDayAsset();
  if (!asset) return;
  if (GamePage.chartMode === 'live') gameRenderLiveFocus(asset, nowMs, today);
  if (GamePage.ticketOpen && GamePage.desk === 'day') gameRenderDayTicket(nowMs, today);
}

// ---------- Options ----------

// The asset of the options desk: the selected one, when it is a stock or an ETF.
function gameOptionAsset() {
  const asset = gameAssetBySymbol(GamePage.selectedSymbol);
  return gameOptionable(asset) ? asset : null;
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

// The new option form: the selected stock's expiries and strikes, and what the option costs or brings in.
function gameRenderOptionsForm(state) {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  if (!state) state = GamePage.dayState;
  const strategy = GAME_OPTION_STRATEGIES[GamePage.optionStrategy];
  gamePressed('data-option-strategy', GamePage.optionStrategy);
  document.getElementById('game-option-strategy-note').textContent = strategy.note;
  const asset = gameOptionAsset();
  const chain = asset ? GameEngine.optionChain(GamePage.market, asset, today) : { error: 'PICK A STOCK OR AN ETF' };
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

// The open options on the selected asset with their value at the last close; each can be closed early at that price.
// Options on other assets are in the portfolio tab.
function gameRenderOptions(state, today) {
  const asset = gameOptionAsset();
  const options = asset ? state.options.filter((option) => option.symbol === asset.symbol) : [];
  const others = state.options.length - options.length;
  document.getElementById('game-options').innerHTML = options.map((option) => {
    const at = escapeHtml(option.at);
    const profitChf = (option.written ? option.premiumChf - option.priceChf : option.priceChf - option.premiumChf) * option.quantity;
    const held = option.written ? (option.kind === 'put' ? 'CASH HELD ' + gameMoney(option.heldChf, today) : 'COVERED BY YOUR UNITS') : '';
    const rows = [
      ['UNITS', gameQuantity(option.quantity)],
      ['PRICE', gameMoney(option.priceChf, today) + ' <span class="game-dim">' + (option.written ? 'GOT ' : 'PAID ') + gameMoney(option.premiumChf, today) + '</span>'],
      ['P&amp;L', '<span class="' + gameSignClass(profitChf) + '">' + gameSignedMoney(profitChf, today) + '</span>'],
      ['ENDS', formatDate(option.expiry) + ' <span class="game-dim">· ' + Math.max(0, GameEngine.daysBetween(today, option.expiry)) + ' DAYS</span>'],
    ];
    if (held) rows.push(['', held]);
    return '<div class="vault-block"><div class="vault-block-title"><span>' + gameOptionContract(option, today) + '</span>' +
      '<span class="game-dim">' + (option.written ? '<span class="game-neg">WRITTEN</span>' : 'BOUGHT') + '</span></div>' + gamePreviewTable(rows) +
      '<div class="vault-block-actions"><button class="btn btn-gta btn-sm game-option-close" data-option="' + at + '" data-fraction="0.5">CLOSE 50%</button>' +
      '<button class="btn btn-gta btn-sm btn-danger-del game-option-close" data-option="' + at + '" data-fraction="1">CLOSE ALL</button></div></div>';
  }).join('') + (options.length ? '<p class="game-note mb-3">P&amp;L AT THE LAST CLOSE. CLOSING SELLS A BOUGHT OPTION BACK, OR BUYS A WRITTEN ONE BACK, AT THAT PRICE.</p>' : '') +
    (others ? '<div class="game-dim mb-3">' + others + ' OPEN OPTION' + (others === 1 ? '' : 'S') + ' ON OTHER ASSETS: SEE THE PORTFOLIO TAB.</div>' : '');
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

// The open orders in the details card: on daily closes, and day orders, each with its asset (a click shows it) and CANCEL.
function gameRenderOrders(today) {
  const orders = GamePage.game.orders || [];
  [
    ['game-orders', false, 'NO OPEN ORDERS. PICK AN ASSET AND CHOOSE LIMIT ORDER IN THE TICKET, OR ORDER ON A HOLDING FOR A STOP-LOSS OR LIMIT SELL.'],
    ['game-day-orders', true, 'NO OPEN DAY ORDERS. ON THE DAY TRADE DESK, CHOOSE LIMIT ORDER, OR ORDER ON AN OPEN DAY TRADE FOR A STOP-LOSS OR TAKE PROFIT.'],
  ].forEach(([containerId, intraday, emptyText]) => {
    const container = document.getElementById(containerId);
    const list = orders.filter((order) => !!order.intraday === intraday);
    if (!list.length) { container.innerHTML = '<div class="game-dim">' + emptyText + '</div>'; return; }
    container.innerHTML = '<table class="table-gta w-100"><thead><tr><th>PLACED</th><th>ORDER</th><th>ASSET</th><th class="text-end">PRICE</th>' +
      '<th class="text-end">SIZE</th><th></th></tr></thead><tbody>' + list.map((order) => {
        const unit = gameUnit(order);
        return '<tr><td>' + (intraday ? gameClock(order.at) + '<br><small class="game-dim">ENDS ' + gameClock(order.closesAt) + '</small>' : formatDate(order.date)) + '</td>' +
          '<td><span class="game-badge game-badge-' + order.side + '">' + gameOrderLabel(order) + '</span></td>' +
          '<td><button type="button" class="vault-link" data-pick-symbol="' + escapeHtml(order.symbol) + '"><span class="game-symbol">' + escapeHtml(order.name) + '</span></button>' +
            '<span class="game-name">' + escapeHtml(order.symbol) + '</span></td>' +
          '<td class="text-end">' + (order.type === 'trail' ? 'TRAILS ' + gameRate(order.trailPercent) + ' · ' : '') + gameOrderCondition(order) + ' ' +
            gameMoney(gameOrderLevel(order, Date.now()), today) + (unit ? ' / ' + unit : '') + '</td>' +
          '<td class="text-end">' + gameOrderSize(order, today) + '</td>' +
          '<td class="text-end"><button class="btn btn-gta btn-sm btn-danger-del game-order-cancel" data-order="' + escapeHtml(order.at) + '">CANCEL</button></td></tr>';
      }).join('') + '</tbody></table>';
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
  currencySelect.value = GamePage.currency;
  currencySelect.onchange = () => {
    GamePage.currency = currencySelect.value;
    gameSavePreference('currency', GamePage.currency);
    if (GamePage.market) gameRender();
  };
  document.getElementById('vault-period').innerHTML = GAME_PERIODS.map((item) => '<span class="perf-btn" data-period="' + item.key + '">' + item.key + '</span>').join('');

  // The board's rows and buttons are drawn again on every render: one handler serves them all.
  document.getElementById('page-vaulty').addEventListener('click', gameBoardClick);
  const drawer = document.getElementById('vault-drawer');
  drawer.addEventListener('show.bs.offcanvas', () => { GamePage.ticketOpen = true; });
  drawer.addEventListener('hidden.bs.offcanvas', () => { GamePage.ticketOpen = false; });
  const search = document.getElementById('vault-search');
  search.oninput = () => { GamePage.query = search.value; gameRenderScreener(false); };
  document.getElementById('vault-group').onchange = (event) => { GamePage.group = event.target.value; gameRenderScreener(false); };
  // A symbol typed in the address (#NESN.SW) opens it.
  window.addEventListener('hashchange', () => { if (GamePage.dayState) gameSelect(gameHashSymbol(), true); });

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

  // The invest desk.
  const amountInput = document.getElementById('game-amount');
  amountInput.oninput = () => gameRenderBuyForm();
  document.getElementById('game-unit').onchange = () => gameRenderBuyForm();
  document.getElementById('game-down').oninput = () => gameRenderBuyForm();
  document.getElementById('game-limit').oninput = () => gameRenderBuyForm();
  document.querySelectorAll('[data-buy-mode]').forEach((button) => {
    // The same number means something else in the other mode, so it is cleared.
    button.onclick = () => { if (GamePage.buyMode !== button.dataset.buyMode) amountInput.value = ''; GamePage.buyMode = button.dataset.buyMode; gameRenderBuyForm(); };
  });
  document.querySelectorAll('[data-buy-kind]').forEach((button) => {
    button.onclick = () => { GamePage.buyKind = button.dataset.buyKind; gameRenderBuyForm(); };
  });
  document.querySelectorAll('[data-buy-direction]').forEach((button) => {
    button.onclick = () => { GamePage.buyDirection = button.dataset.buyDirection; gameRenderBuyForm(); };
  });
  document.getElementById('game-buy-btn').onclick = async () => {
    const asset = gameSelectedAsset();
    if (!asset) { gameToast('PICK AN ASSET'); return; }
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    let done;
    if (GamePage.buyDirection === 'short' && (asset.class === 'stock' || asset.class === 'etf')) {
      done = await gameTrade(GameEngine.openShort(GamePage.game, GamePage.market, asset, gameOrder(asset), today, now));
    } else if (GamePage.buyKind === 'limit' && !GameEngine.isTangible(asset.class)) {
      done = await gamePlaceOrder(GameEngine.placeOrder(GamePage.game, GamePage.market, asset, gameLimitFields(asset), today, now));
    } else {
      done = await gameTrade(GameEngine.buy(GamePage.game, GamePage.market, asset, gameOrder(asset), today, now));
    }
    if (done) {
      amountInput.value = '';
      document.getElementById('game-limit').value = '';
      gameRenderBuyForm();
    }
  };

  // The options desk.
  document.querySelectorAll('[data-option-strategy]').forEach((button) => {
    button.onclick = () => { GamePage.optionStrategy = button.dataset.optionStrategy; gameRenderOptionsForm(); };
  });
  ['game-option-expiry', 'game-option-strike'].forEach((id) => { document.getElementById(id).onchange = () => gameRenderOptionsForm(); });
  document.getElementById('game-option-quantity').oninput = () => gameRenderOptionsForm();
  document.getElementById('game-option-btn').onclick = async () => {
    const asset = gameOptionAsset();
    if (!asset) { gameToast('PICK A STOCK OR AN ETF'); return; }
    if (await gameTrade(GameEngine.openOption(GamePage.game, GamePage.market, asset, gameOptionOrder(), todayIsoDate(), new Date().toISOString()))) {
      document.getElementById('game-option-quantity').value = '';
      gameRenderOptionsForm();
    }
  };

  // The sell order dialog.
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

  // The day trade desk.
  const dayTicket = () => gameRenderDayTicket(Date.now(), todayIsoDate());
  const dayAmountInput = document.getElementById('game-day-amount');
  dayAmountInput.oninput = dayTicket;
  document.querySelectorAll('[data-day-mode]').forEach((button) => {
    // The same number means something else in the other mode, so it is cleared.
    button.onclick = () => { GamePage.dayMode = button.dataset.dayMode; dayAmountInput.value = ''; dayTicket(); };
  });
  document.querySelectorAll('[data-day-preset]').forEach((button) => {
    button.onclick = () => { dayAmountInput.value = button.dataset.dayPreset; dayTicket(); };
  });
  document.querySelectorAll('[data-day-kind]').forEach((button) => {
    button.onclick = () => { GamePage.dayKind = button.dataset.dayKind; dayTicket(); };
  });
  document.querySelectorAll('[data-day-direction]').forEach((button) => {
    button.onclick = () => { GamePage.dayDirection = button.dataset.dayDirection; dayTicket(); };
  });
  document.getElementById('game-day-limit').oninput = dayTicket;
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

// One click handler for the board and the trade drawer: rows, tabs, period and sort buttons, desks, and the buttons of
// holdings, shorts, orders, day trades and options. Their data attributes say what to do.
function gameBoardClick(event) {
  const target = event.target.closest('.game-sell, .game-sell-order, .game-cover, .game-order-cancel, .game-day-close, .game-day-order, .game-option-close, ' +
    '[data-period], [data-screener-section], [data-screener-tab], [data-sort], [data-pulse-view], [data-open-desk], [data-desk], [data-chart], [data-day-zoom], [data-overview-view], ' +
    '[data-allocation-lens], [data-detail-tab], [data-pick-symbol], .market-row[data-symbol]');
  if (!target || !GamePage.dayState) return;
  const data = target.dataset;
  const classes = target.classList;
  const game = GamePage.game;
  const market = GamePage.market;
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  if (classes.contains('game-sell')) {
    const order = data.quantity ? { quantity: Number(data.quantity) } : { fraction: Number(data.fraction) };
    gameTrade(GameEngine.sell(game, market, data.symbol, order, today, now));
  } else if (classes.contains('game-sell-order')) gameOpenSellOrder(data.symbol, null);
  else if (classes.contains('game-cover')) gameTrade(GameEngine.coverShort(game, market, data.symbol, { fraction: Number(data.fraction) }, today, now));
  else if (classes.contains('game-order-cancel')) gameCancelOrder(data.order);
  else if (classes.contains('game-day-close')) {
    const position = GamePage.dayState.dayTrades.find((item) => item.at === data.lot);
    const day = position && gameTradingDay(position, today);
    gameTrade(day ? GameEngine.closeDayTrade(game, market, position.symbol, { fraction: Number(data.fraction), lotAt: position.at },
      GameIntraday.priceAt(day, Date.parse(now)), now) : { error: 'MARKET CLOSED' });
  } else if (classes.contains('game-day-order')) gameOpenSellOrder(data.symbol, data.lot);
  else if (classes.contains('game-option-close')) gameTrade(GameEngine.closeOption(game, market, data.option, { fraction: Number(data.fraction) }, today, now));
  else if (data.period) gameSetPeriod(data.period);
  else if (data.screenerSection) gameSetScreenerTab(data.screenerSection === 'portfolio' ? 'portfolio' : GamePage.sectionTabs[data.screenerSection]);
  else if (data.screenerTab) gameSetScreenerTab(data.screenerTab);
  else if (data.sort) gameSetSort(data.sort);
  else if (data.pulseView) {
    GamePage.overviewView = data.pulseView;
    gameSelect(null, false);
  } else if (data.openDesk) gameOpenTicket(data.openDesk);
  else if (data.desk) gameSetDesk(data.desk);
  else if (data.chart) {
    GamePage.chartMode = data.chart;
    gameRenderFocus();
  } else if (data.dayZoom) {
    GamePage.dayZoom = data.dayZoom;
    gameRenderFocus();
  } else if (data.overviewView) {
    GamePage.overviewView = data.overviewView;
    gameRenderPulseMarks();
    gameRenderFocus();
  } else if (data.allocationLens) {
    GamePage.allocationLens = data.allocationLens;
    gamePressed('data-allocation-lens', GamePage.allocationLens);
    gameRenderAllocation(GamePage.dayState, GamePage.dayDate);
  } else if (data.detailTab) {
    GamePage.detailTab = data.detailTab;
    gameRenderDetailTabs();
    // A chart drawn while its tab was hidden takes its size now.
    if (data.detailTab === 'months' && GamePage.monthsChart) GamePage.monthsChart.resize();
  } else if (data.pickSymbol) {
    gameSelect(data.pickSymbol, true);
    document.querySelector('.vault-main').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else if (data.symbol != null) gameSelect(data.symbol || null, false);
}

// The period and the currency of the last visit, when this browser kept them.
function gameLoadPreferences() {
  try {
    const period = localStorage.getItem(GAME_PREFERENCE_KEYS.period);
    if (GAME_PERIODS.some((item) => item.key === period)) GamePage.period = period;
    const currency = localStorage.getItem(GAME_PREFERENCE_KEYS.currency);
    if (_WALL_STREET_CURRENCIES.includes(currency)) GamePage.currency = currency;
  } catch (error) {
    // Storage is off: the defaults stay.
  }
}

function gameSavePreference(name, value) {
  try {
    localStorage.setItem(GAME_PREFERENCE_KEYS[name], value);
  } catch (error) {
    // Only a convenience.
  }
}

// The nav wraps to two lines on narrower screens: the sticky toolbar sits right under it.
function gameFollowNavHeight() {
  const nav = document.querySelector('.gtanav');
  const page = document.getElementById('page-vaulty');
  if (!nav || !page || typeof ResizeObserver === 'undefined') return;
  new ResizeObserver(() => page.style.setProperty('--market-nav-height', nav.getBoundingClientRect().height + 'px')).observe(nav);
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
    .sort((first, second) => String(first.name || first.symbol).localeCompare(String(second.name || second.symbol)))
    .concat(GameTangibles.ITEMS.map((item) => ({ symbol: item.id, class: item.class, group: item.group, name: item.name })));
  if (!GamePage.assets.some((asset) => !GameTangibles.isTangible(asset.symbol))) {
    loading.textContent = 'NO MARKET DATA. CHECK YOUR CONNECTION AND RELOAD.';
    return;
  }
  GamePage.assetIndex = new Map(GamePage.assets.map((asset) => [asset.symbol, asset]));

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
  // A reload keeps the asset in the address.
  const symbol = gameHashSymbol();
  if (symbol && GamePage.dayState) gameSelect(symbol, true);
  setInterval(gameDayTick, 1000);
}

(async () => {
  document.documentElement.style.setProperty('--radius', '10px');
  gameLoadPreferences();
  gameBindControls();
  gameFollowNavHeight();
  if (await GameSaves.connect()) { gameBoot(); return; }
  // Folder mode without access yet: the browser only shows the folder picker after a click.
  gameShow('connect');
  document.getElementById('game-connect-btn').onclick = async () => {
    if (await GameSaves.connect()) gameBoot();
    else gameToast('NO FOLDER CHOSEN');
  };
})();
